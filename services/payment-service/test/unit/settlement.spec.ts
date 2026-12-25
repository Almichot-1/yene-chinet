import { createEnvelope } from '@yc/events';
import { EventConsumer, KafkaBus, memoryProcessedStore } from '@yc/kafka-kit';
import { createLogger } from '@yc/observability';
import { PaymentEventsConsumer } from '../../src/events/consumers/payment-events.consumer';
import { AGENT, CUSTOMER, DRIVER, ORDER, QUOTE, build, events, paidOrder } from '../helpers/fixtures';

const DISPUTE = '55555555-5555-4555-8555-555555555555';

describe('SettlementService', () => {
  describe('trip.delivered', () => {
    it('credits the driver once even when trip.delivered arrives twice; ledger balances (acceptance 6)', async () => {
      const ctx = build();
      await paidOrder(ctx);
      expect(await ctx.settlement.postDelivery(ORDER, DRIVER, 'trip-1')).toBe('POSTED');
      expect(await ctx.settlement.postDelivery(ORDER, DRIVER, 'trip-1')).toBe('DUPLICATE');
      const w = await ctx.wallet.getWallet(DRIVER);
      expect(w.balanceSantim).toBe(100000);
      expect(ctx.prisma.tables.wallet.find((x: any) => x.userId === DRIVER)!.balanceSantim).toBe(100000);
      expect(events(ctx.prisma, 'wallet.credited')).toHaveLength(1);
      const tb = await ctx.ledger.trialBalance();
      expect(tb.balanced).toBe(true);
      expect(tb.debitsSantim).toBe(tb.creditsSantim);
      const acc = (code: string) => tb.accounts.find((a) => a.code === code)!;
      expect(acc('PLATFORM_CLEARING').netSantim).toBe(0);
      expect(acc('PLATFORM_REVENUE').creditsSantim).toBe(5000);
      expect(acc('VAT_PAYABLE').creditsSantim).toBe(15000);
    });

    it('also stays single through the idempotent consumer', async () => {
      const ctx = build();
      await paidOrder(ctx);
      const logger = createLogger({ service: 't', level: 'silent' });
      const bus = new KafkaBus({ clientId: 't', brokers: [], enabled: false, logger });
      const handlers = new PaymentEventsConsumer(bus, { registerConsumer: jest.fn(), processedStore: memoryProcessedStore } as any, ctx.settlement).handlers();
      const consumer = new EventConsumer({ bus, groupId: 'payment-service', topics: [], processed: memoryProcessedStore(), logger, handlers });
      const env = createEnvelope('trip.delivered', { tripId: 'trip-1', orderId: ORDER, driverId: DRIVER, proofIds: [] }, { producer: 'trip-service', aggregateId: 'trip-1', aggregateType: 'trip' });
      expect(await consumer.handle(env)).toBe('processed');
      expect(await consumer.handle(env)).toBe('duplicate');
      // a re-published copy with a new eventId is still caught by the posting reference
      const copy = { ...env, eventId: '66666666-6666-4666-8666-666666666666' };
      expect(await consumer.handle(copy)).toBe('processed');
      expect((await ctx.wallet.getWallet(DRIVER)).balanceSantim).toBe(100000);
    });

    it('does nothing for an unpaid order', async () => {
      const ctx = build();
      expect(await ctx.settlement.postDelivery(ORDER, DRIVER)).toBe('NO_PAYMENT');
    });
  });

  describe('disputes', () => {
    it('holds the driver credit while a dispute is open', async () => {
      const ctx = build();
      await paidOrder(ctx);
      await ctx.settlement.postDelivery(ORDER, DRIVER);
      await ctx.settlement.onDisputeOpened(ORDER);
      const w = await ctx.wallet.getWallet(DRIVER);
      expect(w).toMatchObject({ balanceSantim: 100000, heldSantim: 100000, availableSantim: 0 });
      await expect(ctx.wallet.requestWithdrawal(DRIVER, 'DRIVER', { amountSantim: 1, method: 'mobile_money', phone: '0911' })).rejects.toMatchObject({ status: 422 });
    });

    it('a dispute opened before delivery makes the later credit held', async () => {
      const ctx = build();
      await paidOrder(ctx);
      await ctx.settlement.onDisputeOpened(ORDER);
      await ctx.settlement.postDelivery(ORDER, DRIVER);
      expect((await ctx.wallet.getWallet(DRIVER)).heldSantim).toBe(100000);
    });

    it('REFUND_CUSTOMER after delivery refunds the customer and reverses the driver credit (acceptance 7)', async () => {
      const ctx = build();
      await paidOrder(ctx);
      await ctx.settlement.postDelivery(ORDER, DRIVER);
      await ctx.settlement.onDisputeOpened(ORDER);
      await ctx.settlement.onDisputeResolved({ disputeId: DISPUTE, orderId: ORDER, decision: 'REFUND_CUSTOMER', refundSantim: 0 });
      const p = ctx.prisma.tables.payment[0];
      expect(p).toMatchObject({ status: 'REFUNDED', refundedSantim: 120000, disputeHold: false });
      const w = await ctx.wallet.getWallet(DRIVER);
      expect(w).toMatchObject({ balanceSantim: 0, heldSantim: 0, availableSantim: 0 });
      const tb = await ctx.ledger.trialBalance();
      expect(tb.balanced).toBe(true);
      // platform carries the VAT + fee it had booked; cash is back to zero
      expect(tb.accounts.find((a) => a.code === 'PLATFORM_CASH')!.netSantim).toBe(0);
      expect(events(ctx.prisma, 'payment.refunded')).toHaveLength(1);
      // repeated resolution event changes nothing
      await ctx.settlement.onDisputeResolved({ disputeId: DISPUTE, orderId: ORDER, decision: 'REFUND_CUSTOMER', refundSantim: 0 });
      expect(ctx.chapa.calls.refund).toBe(1);
      expect((await ctx.wallet.getWallet(DRIVER)).balanceSantim).toBe(0);
    });

    it('PARTIAL refund takes back a proportional share of the driver earning', async () => {
      const ctx = build();
      await paidOrder(ctx);
      await ctx.settlement.postDelivery(ORDER, DRIVER);
      await ctx.settlement.onDisputeOpened(ORDER);
      await ctx.settlement.onDisputeResolved({ disputeId: DISPUTE, orderId: ORDER, decision: 'PARTIAL', refundSantim: 30000 });
      expect(ctx.prisma.tables.payment[0]).toMatchObject({ status: 'PARTIALLY_REFUNDED', refundedSantim: 30000 });
      expect(await ctx.wallet.getWallet(DRIVER)).toMatchObject({ balanceSantim: 75000, heldSantim: 0, availableSantim: 75000 });
      expect((await ctx.ledger.trialBalance()).balanced).toBe(true);
    });

    it('PARTIAL refund honours an explicit driver adjustment', async () => {
      const ctx = build();
      await paidOrder(ctx);
      await ctx.settlement.postDelivery(ORDER, DRIVER);
      await ctx.settlement.onDisputeResolved({ disputeId: DISPUTE, orderId: ORDER, decision: 'PARTIAL', refundSantim: 30000, driverAdjustmentSantim: 10000 });
      expect((await ctx.wallet.getWallet(DRIVER)).balanceSantim).toBe(90000);
    });

    it('REFUND_CUSTOMER before delivery refunds from clearing; no driver credit is ever made', async () => {
      const ctx = build();
      await paidOrder(ctx);
      await ctx.settlement.onDisputeOpened(ORDER);
      await ctx.settlement.onDisputeResolved({ disputeId: DISPUTE, orderId: ORDER, decision: 'REFUND_CUSTOMER', refundSantim: 120000 });
      expect(await ctx.settlement.postDelivery(ORDER, DRIVER)).toBe('NO_PAYMENT');
      expect((await ctx.wallet.getWallet(DRIVER)).balanceSantim).toBe(0);
    });

    it('PAY_DRIVER releases the hold, and credits the driver when the delivery was never posted', async () => {
      const ctx = build();
      await paidOrder(ctx);
      await ctx.settlement.onDisputeOpened(ORDER);
      await ctx.settlement.onDisputeResolved({ disputeId: DISPUTE, orderId: ORDER, decision: 'PAY_DRIVER', refundSantim: 0 });
      expect(await ctx.wallet.getWallet(DRIVER)).toMatchObject({ balanceSantim: 100000, heldSantim: 0, availableSantim: 100000 });
      expect(ctx.peers.getOrder).toHaveBeenCalledWith(ORDER);
    });

    it('CLOSE releases the hold on an existing credit', async () => {
      const ctx = build();
      await paidOrder(ctx);
      await ctx.settlement.postDelivery(ORDER, DRIVER);
      await ctx.settlement.onDisputeOpened(ORDER);
      await ctx.settlement.onDisputeResolved({ disputeId: DISPUTE, orderId: ORDER, decision: 'CLOSE', refundSantim: 0 });
      expect((await ctx.wallet.getWallet(DRIVER)).availableSantim).toBe(100000);
    });

    it('partial refund before delivery reduces what is paid out on delivery, keeping the ledger balanced', async () => {
      const ctx = build();
      await paidOrder(ctx);
      await ctx.settlement.onDisputeResolved({ disputeId: DISPUTE, orderId: ORDER, decision: 'PARTIAL', refundSantim: 60000 });
      await ctx.settlement.postDelivery(ORDER, DRIVER);
      expect((await ctx.wallet.getWallet(DRIVER)).balanceSantim).toBe(50000);
      const tb = await ctx.ledger.trialBalance();
      expect(tb.balanced).toBe(true);
      expect(tb.accounts.find((a) => a.code === 'PLATFORM_CLEARING')!.netSantim).toBe(0);
    });
  });

  describe('order.cancelled', () => {
    it('refunds a paid order once', async () => {
      const ctx = build();
      await paidOrder(ctx);
      await ctx.settlement.onOrderCancelled({ orderId: ORDER, paid: true, refundNeeded: true, reason: 'customer cancel' });
      await ctx.settlement.onOrderCancelled({ orderId: ORDER, paid: true, refundNeeded: true });
      expect(ctx.prisma.tables.payment[0].status).toBe('REFUNDED');
      expect(ctx.chapa.calls.refund).toBe(1);
    });
    it('ignores orders without a payment', async () => {
      const ctx = build();
      await expect(ctx.settlement.onOrderCancelled({ orderId: ORDER, paid: false, refundNeeded: false })).resolves.toBeUndefined();
    });
  });

  it('credits an agent commission once (supply.agent_commission_created)', async () => {
    const ctx = build();
    const c = { commissionId: 'c-1', agentUserId: AGENT, amountSantim: 5000, driverId: DRIVER };
    expect(await ctx.settlement.creditCommission(c)).toBe('POSTED');
    expect(await ctx.settlement.creditCommission(c)).toBe('DUPLICATE');
    expect((await ctx.wallet.getWallet(AGENT)).balanceSantim).toBe(5000);
    expect(events(ctx.prisma, 'wallet.credited')[0].payload.payload).toMatchObject({ userId: AGENT, amountSantim: 5000, reason: 'agent_commission' });
    expect((await ctx.ledger.trialBalance()).balanced).toBe(true);
  });

  it('daily reconciliation records a clean run', async () => {
    const ctx = build();
    await paidOrder(ctx);
    await ctx.settlement.postDelivery(ORDER, DRIVER);
    const run = await ctx.recon.dailyReconciliation();
    expect(run).toMatchObject({ kind: 'DAILY', status: 'COMPLETED', mismatchCount: 0 });
    const report = await ctx.recon.report();
    expect(report.totals.collectedSantim).toBe(QUOTE.amountSantim);
    expect(report.trialBalance.balanced).toBe(true);
    const stats = await ctx.recon.stats();
    expect(stats.todayRevenueSantim).toBe(120000);
    expect(stats.todayPlatformRevenueSantim).toBe(5000);
    void CUSTOMER;
  });
});
