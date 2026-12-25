import { Injectable } from '@nestjs/common';
import { ApiError, PaymentStatus } from '@yc/contracts';
import { Outbox } from '@yc/kafka-kit';
import { PeerClients } from '../../infra/clients';
import { PrismaService } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import { PaymentsService } from '../payments/payments.service';
import { LedgerService } from './ledger.service';
import { commissionPosting, deliveryPosting, deliverySplit, scaleQuote, walletAccountCode } from './ledger.rules';

const PAID_STATES = [PaymentStatus.SUCCEEDED, PaymentStatus.PARTIALLY_REFUNDED];

/**
 * Money reactions to domain events (design 5.10 "Money rules", 6.5 steps 9–10).
 * Each posting has a business reference, so a repeated event never pays twice.
 */
@Injectable()
export class SettlementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly outbox: Outbox,
    private readonly payments: PaymentsService,
    private readonly peers: PeerClients,
  ) {}

  /** trip.delivered → balanced split into revenue, VAT and the driver wallet, in one transaction. */
  async postDelivery(orderId: string, driverUserId: string, tripId?: string): Promise<'POSTED' | 'DUPLICATE' | 'NO_PAYMENT'> {
    const payment = await this.prisma.payment.findUnique({ where: { orderId } });
    if (!payment || !PAID_STATES.includes(payment.status as any)) {
      logger.warn({ orderId, status: payment?.status }, 'trip.delivered for an order without a settled payment — nothing to credit');
      return 'NO_PAYMENT';
    }
    const effectiveTotal = payment.amountSantim - payment.refundedSantim;
    if (effectiveTotal <= 0) return 'NO_PAYMENT';
    const quote = scaleQuote(
      { totalSantim: payment.amountSantim, subtotalSantim: payment.subtotalSantim, vatSantim: payment.vatSantim, platformFeeSantim: payment.platformFeeSantim },
      effectiveTotal,
    );
    const split = deliverySplit(quote);

    return this.prisma.$transaction(async (tx) => {
      const res = await this.ledger.post(tx, {
        kind: 'DELIVERY_PAYOUT',
        reference: `delivery:${orderId}`,
        lines: deliveryPosting(quote, driverUserId),
        orderId,
        paymentId: payment.id,
        holdStatus: payment.disputeHold ? 'HELD' : null,
        description: `Delivery payout${tripId ? ` for trip ${tripId}` : ''}`,
      });
      if (res.duplicate) return 'DUPLICATE' as const;
      if (split.driverEarningSantim > 0) {
        const wallet = await tx.wallet.findUnique({ where: { userId: driverUserId } });
        await this.outbox.add(
          tx,
          'wallet.credited',
          { walletId: wallet!.id, userId: driverUserId, amountSantim: split.driverEarningSantim, ref: tripId ?? orderId, reason: 'trip_earning' },
          { aggregateId: wallet!.id, aggregateType: 'wallet' },
        );
      }
      return 'POSTED' as const;
    });
  }

  /** admin.dispute_opened → hold the driver credit for this order (design 6.5 step 9). */
  async onDisputeOpened(orderId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.payment.updateMany({ where: { orderId }, data: { disputeHold: true } });
      await tx.ledgerTransaction.updateMany({ where: { reference: `delivery:${orderId}`, holdStatus: null }, data: { holdStatus: 'HELD' } });
    });
  }

  private async releaseHold(orderId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.payment.updateMany({ where: { orderId }, data: { disputeHold: false } });
      await tx.ledgerTransaction.updateMany({ where: { reference: `delivery:${orderId}`, holdStatus: 'HELD' }, data: { holdStatus: 'RELEASED' } });
    });
  }

  /**
   * admin.dispute_resolved:
   *  REFUND_CUSTOMER → refund (default: all that is left) and take back the driver credit.
   *  PARTIAL         → refund refundSantim; driver gives back driverAdjustmentSantim or a proportional share.
   *  PAY_DRIVER      → release the hold; credit the driver now if the delivery was never posted.
   *  CLOSE           → release the hold.
   */
  async onDisputeResolved(p: {
    disputeId: string;
    orderId: string;
    decision: 'REFUND_CUSTOMER' | 'PAY_DRIVER' | 'PARTIAL' | 'CLOSE';
    refundSantim: number;
    driverAdjustmentSantim?: number;
  }): Promise<void> {
    const payment = await this.prisma.payment.findUnique({ where: { orderId: p.orderId } });
    if (!payment) {
      logger.warn({ orderId: p.orderId }, 'Dispute resolved for an order without payment');
      return;
    }
    if (p.decision === 'REFUND_CUSTOMER' || p.decision === 'PARTIAL') {
      const remaining = payment.amountSantim - payment.refundedSantim;
      const amount = p.decision === 'REFUND_CUSTOMER' && !p.refundSantim ? remaining : Math.min(p.refundSantim, remaining);
      if (amount > 0) {
        await this.payments.refund(payment.id, {
          source: `DISPUTE:${p.disputeId}`,
          amountSantim: amount,
          reason: `Dispute ${p.disputeId} resolved: ${p.decision}`,
          driverAdjustmentSantim: p.driverAdjustmentSantim ?? null,
          fullReversal: p.decision === 'REFUND_CUSTOMER',
        });
      }
      await this.releaseHold(p.orderId);
      return;
    }
    if (p.decision === 'PAY_DRIVER') {
      const delivery = await this.prisma.ledgerTransaction.findUnique({ where: { reference: `delivery:${p.orderId}` } });
      if (!delivery) {
        const order = await this.peers.getOrder(p.orderId);
        if (!order?.driverId) throw ApiError.unprocessable('Order has no driver to pay', 'NO_DRIVER_ON_ORDER');
        await this.prisma.payment.updateMany({ where: { orderId: p.orderId }, data: { disputeHold: false } });
        await this.postDelivery(p.orderId, order.driverId, order.tripId ?? undefined);
      }
    }
    await this.releaseHold(p.orderId);
  }

  /** order.cancelled → refund when paid; remember unpaid cancellations so a late success is refunded. */
  async onOrderCancelled(p: { orderId: string; paid: boolean; refundNeeded: boolean; reason?: string | null }): Promise<void> {
    const payment = await this.prisma.payment.findUnique({ where: { orderId: p.orderId } });
    if (!payment) return;
    await this.prisma.payment.update({ where: { id: payment.id }, data: { orderCancelledAt: new Date() } });
    const paid = PAID_STATES.includes(payment.status as any);
    if (paid && (p.refundNeeded || p.paid)) {
      await this.payments.refund(payment.id, { source: 'ORDER_CANCELLED', reason: p.reason ?? 'Order cancelled' });
    }
  }

  /** supply.agent_commission_created → credit the agent wallet from platform commission expense. */
  async creditCommission(p: { commissionId: string; agentUserId: string; amountSantim: number; driverId?: string }): Promise<'POSTED' | 'DUPLICATE'> {
    return this.prisma.$transaction(async (tx) => {
      const res = await this.ledger.post(tx, {
        kind: 'COMMISSION',
        reference: `commission:${p.commissionId}`,
        lines: commissionPosting(p.amountSantim, p.agentUserId),
        description: `Agent commission${p.driverId ? ` for driver ${p.driverId}` : ''}`,
      });
      if (res.duplicate) return 'DUPLICATE' as const;
      const wallet = await tx.wallet.findUnique({ where: { userId: p.agentUserId } });
      await this.outbox.add(
        tx,
        'wallet.credited',
        { walletId: wallet!.id, userId: p.agentUserId, amountSantim: p.amountSantim, ref: p.commissionId, reason: 'agent_commission' },
        { aggregateId: wallet!.id, aggregateType: 'wallet' },
      );
      return 'POSTED' as const;
    });
  }

  walletCode(userId: string): string {
    return walletAccountCode(userId);
  }
}
