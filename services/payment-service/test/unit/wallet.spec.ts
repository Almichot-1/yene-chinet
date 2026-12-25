import { parsePage } from '@yc/contracts';
import { categoryOf } from '../../src/modules/wallet/wallet.service';
import { AGENT, DRIVER, ORDER, build, events, paidOrder } from '../helpers/fixtures';

const ADMIN = '77777777-7777-4777-8777-777777777777';
const page = parsePage({});

async function fundedDriver(amount = 100000) {
  const ctx = build();
  await paidOrder(ctx);
  await ctx.settlement.postDelivery(ORDER, DRIVER);
  if (amount !== 100000) throw new Error('fixture pays 1000 ETB');
  return ctx;
}

describe('WalletService', () => {
  it('a new wallet is empty', async () => {
    const ctx = build();
    expect(await ctx.wallet.getWallet(AGENT)).toMatchObject({ balanceSantim: 0, availableSantim: 0, heldSantim: 0, pendingWithdrawalSantim: 0, currency: 'ETB' });
  });

  describe('withdrawal hold and release', () => {
    it('holds the amount at request; available drops, balance does not', async () => {
      const ctx = await fundedDriver();
      const r = await ctx.wallet.requestWithdrawal(DRIVER, 'DRIVER', { amountSantim: 30000, method: 'mobile_money', phone: '0911223344' });
      expect(r).toMatchObject({ pendingWithdrawalSantim: 30000, availableSantim: 70000 });
      expect(await ctx.wallet.getWallet(DRIVER)).toMatchObject({ balanceSantim: 100000, pendingWithdrawalSantim: 30000, availableSantim: 70000 });
      expect(events(ctx.prisma, 'withdrawal.requested')).toHaveLength(1);
    });

    it('cannot over-reserve with several requests', async () => {
      const ctx = await fundedDriver();
      await ctx.wallet.requestWithdrawal(DRIVER, 'DRIVER', { amountSantim: 60000, method: 'mobile_money', phone: '0911' });
      await expect(ctx.wallet.requestWithdrawal(DRIVER, 'DRIVER', { amountSantim: 40001, method: 'mobile_money', phone: '0911' })).rejects.toMatchObject({ status: 422, code: 'INSUFFICIENT_BALANCE' });
      await expect(ctx.wallet.requestWithdrawal(DRIVER, 'DRIVER', { amountSantim: 40000, method: 'mobile_money', phone: '0911' })).resolves.toBeDefined();
    });

    it('approve records the reference, pays out through the ledger and marks PAID', async () => {
      const ctx = await fundedDriver();
      const { withdrawal } = await ctx.wallet.requestWithdrawal(DRIVER, 'DRIVER', { amountSantim: 30000, method: 'bank_transfer', bankName: 'CBE', accountNumber: '1000', accountHolder: 'A' });
      await expect(ctx.wallet.approveWithdrawal(withdrawal.id, ADMIN, {})).rejects.toMatchObject({ code: 'PAYOUT_REFERENCE_REQUIRED' });
      const paid = await ctx.wallet.approveWithdrawal(withdrawal.id, ADMIN, { reference: 'FT123' });
      expect(paid).toMatchObject({ status: 'PAID', bankReference: 'FT123' });
      expect(await ctx.wallet.getWallet(DRIVER)).toMatchObject({ balanceSantim: 70000, pendingWithdrawalSantim: 0, availableSantim: 70000 });
      expect(events(ctx.prisma, 'withdrawal.approved')).toHaveLength(1);
      expect(events(ctx.prisma, 'withdrawal.paid')).toHaveLength(1);
      expect((await ctx.ledger.trialBalance()).balanced).toBe(true);
      await expect(ctx.wallet.approveWithdrawal(withdrawal.id, ADMIN, { reference: 'FT123' })).rejects.toMatchObject({ status: 409 });
    });

    it('old two-step flow: approved (money leaves) then paid; mobile money needs a transaction id', async () => {
      const ctx = await fundedDriver();
      const { withdrawal } = await ctx.wallet.requestWithdrawal(DRIVER, 'DRIVER', { amountSantim: 10000, method: 'mobile_money', phone: '0911' });
      await expect(ctx.wallet.approveWithdrawal(withdrawal.id, ADMIN, { bankReference: 'X' }, 'APPROVED')).rejects.toMatchObject({ code: 'PAYOUT_REFERENCE_REQUIRED' });
      const approved = await ctx.wallet.approveWithdrawal(withdrawal.id, ADMIN, { transactionId: 'TB-1' }, 'APPROVED');
      expect(approved).toMatchObject({ status: 'APPROVED', transactionId: 'TB-1' });
      expect((await ctx.wallet.getWallet(DRIVER)).balanceSantim).toBe(90000);
      const paid = await ctx.wallet.markPaid(withdrawal.id, ADMIN, {});
      expect(paid.status).toBe('PAID');
      await expect(ctx.wallet.markPaid(withdrawal.id, ADMIN, {})).rejects.toMatchObject({ status: 409 });
    });

    it('reject releases the hold and needs a reason', async () => {
      const ctx = await fundedDriver();
      const { withdrawal } = await ctx.wallet.requestWithdrawal(DRIVER, 'DRIVER', { amountSantim: 50000, method: 'mobile_money', phone: '0911' });
      await expect(ctx.wallet.rejectWithdrawal(withdrawal.id, ADMIN, ' ')).rejects.toMatchObject({ code: 'REASON_REQUIRED' });
      const r = await ctx.wallet.rejectWithdrawal(withdrawal.id, ADMIN, 'Wrong account');
      expect(r).toMatchObject({ status: 'REJECTED', rejectionReason: 'Wrong account' });
      expect(await ctx.wallet.getWallet(DRIVER)).toMatchObject({ balanceSantim: 100000, availableSantim: 100000, pendingWithdrawalSantim: 0 });
      expect(events(ctx.prisma, 'withdrawal.rejected')).toHaveLength(1);
      await expect(ctx.wallet.rejectWithdrawal(withdrawal.id, ADMIN, 'again')).rejects.toMatchObject({ status: 409 });
    });

    it('blocks unverified drivers and checks payout details', async () => {
      const ctx = await fundedDriver();
      ctx.peers.getDriver.mockResolvedValueOnce({ driverId: DRIVER, approved: false } as any);
      await expect(ctx.wallet.requestWithdrawal(DRIVER, 'DRIVER', { amountSantim: 100, method: 'mobile_money', phone: '0911' })).rejects.toMatchObject({ status: 403, code: 'DRIVER_NOT_VERIFIED' });
      await expect(ctx.wallet.requestWithdrawal(DRIVER, 'DRIVER', { amountSantim: 100, method: 'mobile_money' })).rejects.toMatchObject({ status: 400 });
      await expect(ctx.wallet.requestWithdrawal(DRIVER, 'DRIVER', { amountSantim: 100, method: 'bank_transfer', bankName: 'CBE' })).rejects.toMatchObject({ status: 400 });
    });

    it('uses a saved payout method', async () => {
      const ctx = await fundedDriver();
      const m = await ctx.wallet.addMethod(DRIVER, { method: 'mobile_money', phone: '0911223344', isDefault: true });
      const r = await ctx.wallet.requestWithdrawal(DRIVER, 'DRIVER', { amountSantim: 100, method: 'bank_transfer', methodId: m.id });
      expect(r.withdrawal).toMatchObject({ method: 'mobile_money', phone: '0911223344' });
      await expect(ctx.wallet.requestWithdrawal(AGENT, 'AGENT', { amountSantim: 100, method: 'mobile_money', methodId: m.id })).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('admin', () => {
    it('ledger adjustment credits/debits with a reason and keeps the ledger balanced', async () => {
      const ctx = build();
      await expect(ctx.wallet.adjust({ userId: AGENT, amountSantim: 100, type: 'credit', reason: '' }, ADMIN)).rejects.toMatchObject({ code: 'REASON_REQUIRED' });
      await ctx.wallet.adjust({ userId: AGENT, amountSantim: 2500, type: 'credit', reason: 'Bonus', category: 'bonus', idempotencyKey: 'k1' }, ADMIN);
      const again = await ctx.wallet.adjust({ userId: AGENT, amountSantim: 2500, type: 'credit', reason: 'Bonus', idempotencyKey: 'k1' }, ADMIN);
      expect(again.duplicate).toBe(true);
      await expect(ctx.wallet.adjust({ userId: AGENT, amountSantim: 9999, type: 'debit', reason: 'Fix' }, ADMIN)).rejects.toMatchObject({ code: 'INSUFFICIENT_BALANCE' });
      await ctx.wallet.adjust({ userId: AGENT, amountSantim: 500, type: 'debit', reason: 'Fix' }, ADMIN);
      expect((await ctx.wallet.getWallet(AGENT)).balanceSantim).toBe(2000);
      expect((await ctx.ledger.trialBalance()).balanced).toBe(true);
    });

    it('lists wallets, entries and withdrawals', async () => {
      const ctx = await fundedDriver();
      await ctx.wallet.requestWithdrawal(DRIVER, 'DRIVER', { amountSantim: 100, method: 'mobile_money', phone: '0911' });
      expect((await ctx.wallet.listWallets({}, page)).total).toBe(1);
      const entries = await ctx.wallet.listEntries({ userId: DRIVER }, page);
      expect(entries.items[0]).toMatchObject({ type: 'credit', category: 'trip_earning', amountSantim: 100000 });
      expect((await ctx.wallet.listEntries({ kind: 'delivery_payout' }, page)).total).toBe(1);
      expect((await ctx.wallet.listWithdrawals({ status: 'pending' }, page)).total).toBe(1);
      const mine = await ctx.wallet.transactions(DRIVER, page, { type: 'credit' });
      expect(mine.items[0]).toMatchObject({ kind: 'DELIVERY_PAYOUT', category: 'trip_earning', held: false });
      expect((await ctx.wallet.transactions(DRIVER, page, { type: 'debit' })).total).toBe(0);
    });

    it('nightly rebuild repairs a drifted cached balance', async () => {
      const ctx = await fundedDriver();
      ctx.prisma.tables.wallet[0].balanceSantim = 1;
      expect(await ctx.ledger.rebuildWalletBalances()).toEqual({ checked: 1, fixed: 1 });
      expect(ctx.prisma.tables.wallet[0].balanceSantim).toBe(100000);
    });
  });

  it('summary reports earnings from the ledger and trip counts when available', async () => {
    const ctx = await fundedDriver();
    const s = await ctx.wallet.summary(DRIVER);
    expect(s).toMatchObject({ todayEarningsSantim: 100000, weekEarningsSantim: 100000, monthEarningsSantim: 100000, completedTrips: null });
  });

  it('maps ledger kinds to old categories', () => {
    expect(categoryOf('WITHDRAWAL_PAYOUT')).toBe('withdrawal');
    expect(categoryOf('REFUND')).toBe('refund');
    expect(categoryOf('ADJUSTMENT')).toBe('adjustment');
    expect(categoryOf('COMMISSION')).toBe('commission');
    expect(categoryOf(undefined)).toBeNull();
  });
});
