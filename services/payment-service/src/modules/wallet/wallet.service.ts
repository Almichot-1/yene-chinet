import { Injectable } from '@nestjs/common';
import { ApiError, PageParams, WithdrawalStatus, assertSantim } from '@yc/contracts';
import { Outbox } from '@yc/kafka-kit';
import { PeerClients } from '../../infra/clients';
import { PrismaService } from '../../infra/prisma.service';
import { LedgerService } from './ledger.service';
import { LedgerRuleError, adjustmentPosting, assertCanWithdraw, availableBalance, withdrawalPayoutPosting } from './ledger.rules';

export interface WithdrawalInput {
  amountSantim: number;
  method: 'bank_transfer' | 'mobile_money';
  bankName?: string | null;
  accountNumber?: string | null;
  accountHolder?: string | null;
  phone?: string | null;
  methodId?: string | null;
}

const startOf = (unit: 'day' | 'week' | 'month', now = new Date()): Date => {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  if (unit === 'week') d.setDate(d.getDate() - d.getDay());
  if (unit === 'month') d.setDate(1);
  return d;
};

const toLedgerError = (err: unknown): never => {
  if (err instanceof LedgerRuleError) {
    if (err.code === 'INSUFFICIENT_BALANCE') throw ApiError.unprocessable(err.message, err.code);
    throw ApiError.badRequest(err.message, undefined, err.code);
  }
  throw err;
};

@Injectable()
export class WalletService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly outbox: Outbox,
    private readonly peers: PeerClients,
  ) {}

  // ------------------------------------------------------------------ wallet views

  async ensure(userId: string) {
    return this.ledger.ensureWallet(this.prisma, userId);
  }

  async pendingWithdrawalSantim(db: any, userId: string): Promise<number> {
    const agg = await db.withdrawal.aggregate({ where: { userId, status: WithdrawalStatus.PENDING }, _sum: { amountSantim: true } });
    return agg._sum.amountSantim ?? 0;
  }

  /** GET /wallet/me: balance (sum of entries), held and pending amounts, available. */
  async getWallet(userId: string) {
    const wallet = await this.ensure(userId);
    const [balanceSantim, heldSantim, pendingWithdrawalSantim] = await Promise.all([
      this.ledger.walletBalanceFromEntries(this.prisma, userId),
      this.ledger.heldSantim(this.prisma, userId),
      this.pendingWithdrawalSantim(this.prisma, userId),
    ]);
    return {
      walletId: wallet.id,
      userId,
      currency: wallet.currency,
      balanceSantim,
      heldSantim,
      pendingWithdrawalSantim,
      availableSantim: availableBalance({ balanceSantim, heldSantim, pendingWithdrawalSantim }),
      updatedAt: new Date(wallet.updatedAt).toISOString(),
    };
  }

  /** GET /wallet/me/transactions: the wallet's ledger entries, newest first. */
  async transactions(userId: string, page: PageParams, filter: { type?: string } = {}) {
    const wallet = await this.ensure(userId);
    const where: any = { accountId: wallet.ledgerAccountId };
    if (filter.type === 'credit') where.direction = 'CREDIT';
    if (filter.type === 'debit') where.direction = 'DEBIT';
    const [entries, total] = await Promise.all([
      this.prisma.ledgerEntry.findMany({ where, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.ledgerEntry.count({ where }),
    ]);
    const items = [];
    for (const e of entries) {
      const tx = await this.prisma.ledgerTransaction.findUnique({ where: { id: e.transactionId } });
      items.push({
        id: e.id,
        transactionId: e.transactionId,
        type: e.direction === 'CREDIT' ? 'credit' : 'debit',
        kind: tx?.kind ?? null,
        category: categoryOf(tx?.kind),
        amountSantim: e.amountSantim,
        currency: 'ETB',
        description: tx?.description ?? null,
        reference: tx?.reference ?? null,
        orderId: tx?.orderId ?? null,
        held: tx?.holdStatus === 'HELD',
        createdAt: new Date(e.createdAt).toISOString(),
      });
    }
    return { items, total };
  }

  /** Old driver earnings summary (GET /drivers/me/earnings/summary), now from the ledger. */
  async summary(userId: string) {
    const w = await this.getWallet(userId);
    const wallet = await this.ensure(userId);
    const credits = await this.prisma.ledgerEntry.findMany({ where: { accountId: wallet.ledgerAccountId, direction: 'CREDIT' } });
    const earningTx = new Set<string>();
    for (const c of credits) {
      const tx = await this.prisma.ledgerTransaction.findUnique({ where: { id: c.transactionId } });
      if (tx?.kind === 'DELIVERY_PAYOUT' || tx?.kind === 'COMMISSION') earningTx.add(c.id);
    }
    const sumSince = (since: Date) =>
      credits.filter((c: any) => earningTx.has(c.id) && new Date(c.createdAt) >= since).reduce((a: number, c: any) => a + c.amountSantim, 0);
    const trips = await this.peers.getDriverTripStats(userId);
    return {
      ...w,
      todayEarningsSantim: sumSince(startOf('day')),
      weekEarningsSantim: sumSince(startOf('week')),
      monthEarningsSantim: sumSince(startOf('month')),
      completedTrips: trips?.completedTrips ?? null,
      todayCompletedTrips: trips?.todayCompletedTrips ?? null,
      activeTrips: trips?.activeTrips ?? null,
      scheduledTrips: trips?.scheduledTrips ?? null,
      totalTrips: trips?.totalTrips ?? null,
    };
  }

  async addMethod(userId: string, input: Omit<WithdrawalInput, 'amountSantim' | 'methodId'> & { isDefault?: boolean }) {
    validateMethod(input);
    return this.prisma.$transaction(async (tx) => {
      if (input.isDefault) await tx.withdrawalMethod.updateMany({ where: { userId }, data: { isDefault: false } });
      return tx.withdrawalMethod.create({
        data: {
          userId,
          method: input.method,
          bankName: input.bankName ?? null,
          accountNumber: input.accountNumber ?? null,
          accountHolder: input.accountHolder ?? null,
          phone: input.phone ?? null,
          isDefault: !!input.isDefault,
        },
      });
    });
  }

  // ------------------------------------------------------------------ withdrawals

  /**
   * Request a withdrawal: the amount is held (counted as pending) until an admin
   * pays or rejects it. Serialized per user with an advisory lock so concurrent
   * requests cannot over-reserve (old rule).
   */
  async requestWithdrawal(userId: string, role: string, input: WithdrawalInput) {
    assertSantim(input.amountSantim, 'amountSantim');
    if (role === 'DRIVER') {
      const driver = await this.peers.getDriver(userId).catch(() => {
        throw ApiError.unavailable('Could not confirm driver verification. Try again later.', 'DEPENDENCY_UNAVAILABLE');
      });
      if (!driver?.approved) throw ApiError.forbidden('Your account must be verified to withdraw funds', 'DRIVER_NOT_VERIFIED');
    }
    let details = { ...input };
    if (input.methodId) {
      const m = await this.prisma.withdrawalMethod.findUnique({ where: { id: input.methodId } });
      if (!m || m.userId !== userId) throw ApiError.notFound('Payout method not found', 'METHOD_NOT_FOUND');
      details = { ...details, method: m.method as any, bankName: m.bankName, accountNumber: m.accountNumber, accountHolder: m.accountHolder, phone: m.phone };
    }
    validateMethod(details);

    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
      const wallet = await this.ledger.ensureWallet(tx, userId);
      const [balanceSantim, heldSantim, pendingWithdrawalSantim] = await Promise.all([
        this.ledger.walletBalanceFromEntries(tx, userId),
        this.ledger.heldSantim(tx, userId),
        this.pendingWithdrawalSantim(tx, userId),
      ]);
      try {
        assertCanWithdraw({ amountSantim: input.amountSantim, balanceSantim, heldSantim, pendingWithdrawalSantim });
      } catch (err) {
        toLedgerError(err);
      }
      const withdrawal = await tx.withdrawal.create({
        data: {
          userId,
          walletId: wallet.id,
          amountSantim: input.amountSantim,
          method: details.method,
          bankName: details.bankName ?? null,
          accountNumber: details.accountNumber ?? null,
          accountHolder: details.accountHolder ?? null,
          phone: details.phone ?? null,
          status: WithdrawalStatus.PENDING,
        },
      });
      await this.outbox.add(
        tx,
        'withdrawal.requested',
        { withdrawalId: withdrawal.id, userId, amountSantim: input.amountSantim },
        { aggregateId: withdrawal.id, aggregateType: 'withdrawal' },
      );
      const newPending = pendingWithdrawalSantim + input.amountSantim;
      return {
        withdrawal: withdrawalView(withdrawal),
        availableSantim: availableBalance({ balanceSantim, heldSantim, pendingWithdrawalSantim: newPending }),
        pendingWithdrawalSantim: newPending,
      };
    });
  }

  async listWithdrawals(filter: { userId?: string; status?: string }, page: PageParams) {
    const where: any = {};
    if (filter.userId) where.userId = filter.userId;
    if (filter.status) where.status = String(filter.status).toUpperCase();
    const [rows, total] = await Promise.all([
      this.prisma.withdrawal.findMany({ where, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.withdrawal.count({ where }),
    ]);
    return { items: rows.map(withdrawalView), total };
  }

  /**
   * Admin payout. Bank transfers need a bank reference; mobile money needs the
   * provider transaction id (old rule). The money leaves the wallet here
   * (WITHDRAWAL_PAYOUT posting). `finalStatus` APPROVED keeps the old two-step
   * PATCH flow; the design approve endpoint goes straight to PAID.
   */
  async approveWithdrawal(id: string, adminId: string, ref: { bankReference?: string | null; transactionId?: string | null; reference?: string | null }, finalStatus: 'APPROVED' | 'PAID' = 'PAID') {
    const w = await this.prisma.withdrawal.findUnique({ where: { id } });
    if (!w) throw ApiError.notFound('Withdrawal request not found', 'WITHDRAWAL_NOT_FOUND');
    if (w.status !== WithdrawalStatus.PENDING) {
      throw ApiError.conflict(`Only pending withdrawals can be approved (current status: ${w.status})`, 'INVALID_WITHDRAWAL_STATE');
    }
    const { bankReference, transactionId } = resolveReferences(w, ref);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${w.userId}))`;
      const balance = await this.ledger.walletBalanceFromEntries(tx, w.userId);
      if (balance < w.amountSantim) throw ApiError.unprocessable('Insufficient wallet balance to approve this withdrawal', 'INSUFFICIENT_BALANCE');
      const posted = await this.ledger.post(tx, {
        kind: 'WITHDRAWAL_PAYOUT',
        reference: `withdrawal:${w.id}`,
        lines: withdrawalPayoutPosting(w.amountSantim, w.userId),
        description: `Withdrawal payout ${bankReference ?? transactionId ?? ''}`.trim(),
        createdBy: adminId,
      });
      const claim = await tx.withdrawal.updateMany({
        where: { id, status: WithdrawalStatus.PENDING },
        data: { status: finalStatus, bankReference, transactionId, rejectionReason: null, processedAt: new Date(), processedBy: adminId, ledgerTxId: posted.transactionId },
      });
      if (claim.count === 0) throw ApiError.conflict('Withdrawal was already processed by another request', 'INVALID_WITHDRAWAL_STATE');
      const payload = { withdrawalId: w.id, userId: w.userId, amountSantim: w.amountSantim };
      await this.outbox.add(tx, 'withdrawal.approved', payload, { aggregateId: w.id, aggregateType: 'withdrawal' });
      if (finalStatus === 'PAID') {
        await this.outbox.add(tx, 'withdrawal.paid', { ...payload, reference: bankReference ?? transactionId }, { aggregateId: w.id, aggregateType: 'withdrawal' });
      }
      return withdrawalView(await tx.withdrawal.findUnique({ where: { id } }));
    });
  }

  /** Old second step: APPROVED → PAID (references may be completed here). */
  async markPaid(id: string, adminId: string, ref: { bankReference?: string | null; transactionId?: string | null }) {
    const w = await this.prisma.withdrawal.findUnique({ where: { id } });
    if (!w) throw ApiError.notFound('Withdrawal request not found', 'WITHDRAWAL_NOT_FOUND');
    if (w.status !== WithdrawalStatus.APPROVED) {
      throw ApiError.conflict(`Only approved withdrawals can be marked as paid (current status: ${w.status})`, 'INVALID_WITHDRAWAL_STATE');
    }
    const { bankReference, transactionId } = resolveReferences(w, ref);
    return this.prisma.$transaction(async (tx) => {
      const claim = await tx.withdrawal.updateMany({
        where: { id, status: WithdrawalStatus.APPROVED },
        data: { status: WithdrawalStatus.PAID, bankReference, transactionId, processedAt: new Date(), processedBy: adminId },
      });
      if (claim.count === 0) throw ApiError.conflict('Only approved withdrawals can be marked as paid', 'INVALID_WITHDRAWAL_STATE');
      await this.outbox.add(
        tx,
        'withdrawal.paid',
        { withdrawalId: w.id, userId: w.userId, amountSantim: w.amountSantim, reference: bankReference ?? transactionId },
        { aggregateId: w.id, aggregateType: 'withdrawal' },
      );
      return withdrawalView(await tx.withdrawal.findUnique({ where: { id } }));
    });
  }

  /** Reject: releases the hold (the amount stops counting as pending). */
  async rejectWithdrawal(id: string, adminId: string, reason: string) {
    if (!reason?.trim()) throw ApiError.badRequest('A rejection reason is required', undefined, 'REASON_REQUIRED');
    const w = await this.prisma.withdrawal.findUnique({ where: { id } });
    if (!w) throw ApiError.notFound('Withdrawal request not found', 'WITHDRAWAL_NOT_FOUND');
    return this.prisma.$transaction(async (tx) => {
      const claim = await tx.withdrawal.updateMany({
        where: { id, status: WithdrawalStatus.PENDING },
        data: { status: WithdrawalStatus.REJECTED, rejectionReason: reason.trim(), processedAt: new Date(), processedBy: adminId },
      });
      if (claim.count === 0) throw ApiError.conflict(`Only pending withdrawals can be rejected (current status: ${w.status})`, 'INVALID_WITHDRAWAL_STATE');
      await this.outbox.add(
        tx,
        'withdrawal.rejected',
        { withdrawalId: w.id, userId: w.userId, amountSantim: w.amountSantim, reason: reason.trim() },
        { aggregateId: w.id, aggregateType: 'withdrawal' },
      );
      return withdrawalView(await tx.withdrawal.findUnique({ where: { id } }));
    });
  }

  // ------------------------------------------------------------------ admin

  /** Super Admin manual adjustment with a reason (design 5.10; old POST /admin/wallets/:userId/adjust). */
  async adjust(input: { userId: string; amountSantim: number; type: 'credit' | 'debit'; reason: string; category?: string | null; idempotencyKey?: string | null }, adminId: string) {
    assertSantim(input.amountSantim, 'amountSantim');
    if (!input.reason?.trim()) throw ApiError.badRequest('A reason is required for ledger adjustments', undefined, 'REASON_REQUIRED');
    let lines;
    try {
      lines = adjustmentPosting(input.amountSantim, input.type, input.userId);
    } catch (err) {
      toLedgerError(err);
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.userId}))`;
      const wallet = await this.ledger.ensureWallet(tx, input.userId);
      if (input.type === 'debit') {
        const balance = await this.ledger.walletBalanceFromEntries(tx, input.userId);
        if (balance < input.amountSantim) {
          throw ApiError.unprocessable(`Insufficient wallet balance. Current balance is ${balance} santim`, 'INSUFFICIENT_BALANCE');
        }
      }
      const reference = `adjustment:${input.idempotencyKey ?? `${adminId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`}`;
      const posted = await this.ledger.post(tx, {
        kind: 'ADJUSTMENT',
        reference,
        lines: lines!,
        description: `${input.category ? `[${input.category}] ` : ''}${input.reason.trim()}`,
        createdBy: adminId,
      });
      if (!posted.duplicate && input.type === 'credit') {
        await this.outbox.add(
          tx,
          'wallet.credited',
          { walletId: wallet.id, userId: input.userId, amountSantim: input.amountSantim, ref: posted.transactionId, reason: 'admin_adjustment' },
          { aggregateId: wallet.id, aggregateType: 'wallet' },
        );
      }
      const fresh = await tx.wallet.findUnique({ where: { userId: input.userId } });
      return { transactionId: posted.transactionId, duplicate: posted.duplicate, wallet: { id: fresh!.id, userId: input.userId, balanceSantim: fresh!.balanceSantim } };
    });
  }

  async listWallets(filter: { userId?: string; search?: string }, page: PageParams) {
    const where: any = {};
    if (filter.userId) where.userId = filter.userId;
    else if (filter.search && /^[0-9a-f-]{36}$/i.test(filter.search)) where.userId = filter.search;
    const [rows, total] = await Promise.all([
      this.prisma.wallet.findMany({ where, orderBy: { updatedAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.wallet.count({ where }),
    ]);
    const items = [];
    for (const w of rows) {
      const pending = await this.pendingWithdrawalSantim(this.prisma, w.userId);
      items.push({ id: w.id, userId: w.userId, currency: w.currency, balanceSantim: w.balanceSantim, pendingWithdrawalSantim: pending, createdAt: w.createdAt, updatedAt: w.updatedAt });
    }
    return { items, total };
  }

  /** Old admin transactions list: wallet ledger entries with filters. */
  async listEntries(filter: { userId?: string; type?: string; kind?: string; walletId?: string }, page: PageParams) {
    const where: any = {};
    if (filter.walletId || filter.userId) {
      const wallet = filter.walletId
        ? await this.prisma.wallet.findUnique({ where: { id: filter.walletId } })
        : await this.prisma.wallet.findUnique({ where: { userId: filter.userId! } });
      if (!wallet) return { items: [], total: 0 };
      where.accountId = wallet.ledgerAccountId;
    } else {
      const walletAccounts = await this.prisma.wallet.findMany({});
      where.accountId = { in: walletAccounts.map((w: any) => w.ledgerAccountId) };
    }
    if (filter.type === 'credit') where.direction = 'CREDIT';
    if (filter.type === 'debit') where.direction = 'DEBIT';
    if (filter.kind) {
      const txs = await this.prisma.ledgerTransaction.findMany({ where: { kind: String(filter.kind).toUpperCase() } });
      where.transactionId = { in: txs.map((t: any) => t.id) };
    }
    const [rows, total] = await Promise.all([
      this.prisma.ledgerEntry.findMany({ where, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.ledgerEntry.count({ where }),
    ]);
    const items = [];
    for (const e of rows) {
      const [tx, account] = await Promise.all([
        this.prisma.ledgerTransaction.findUnique({ where: { id: e.transactionId } }),
        this.prisma.ledgerAccount.findUnique({ where: { id: e.accountId } }),
      ]);
      items.push({
        id: e.id,
        userId: account?.ownerUserId ?? null,
        type: e.direction === 'CREDIT' ? 'credit' : 'debit',
        kind: tx?.kind,
        category: categoryOf(tx?.kind),
        amountSantim: e.amountSantim,
        description: tx?.description ?? null,
        reference: tx?.reference ?? null,
        orderId: tx?.orderId ?? null,
        createdAt: e.createdAt,
      });
    }
    return { items, total };
  }
}

/** Old transaction categories, kept for the apps. */
export function categoryOf(kind?: string | null): string | null {
  switch (kind) {
    case 'DELIVERY_PAYOUT':
      return 'trip_earning';
    case 'WITHDRAWAL_PAYOUT':
      return 'withdrawal';
    case 'COMMISSION':
      return 'commission';
    case 'REFUND':
    case 'REVERSAL':
      return 'refund';
    case 'ADJUSTMENT':
      return 'adjustment';
    default:
      return null;
  }
}

function validateMethod(i: { method: string; bankName?: string | null; accountNumber?: string | null; accountHolder?: string | null; phone?: string | null }) {
  if (i.method === 'bank_transfer') {
    if (!i.accountNumber || !i.bankName) throw ApiError.badRequest('Bank name and account number are required for bank transfers');
  } else if (i.method === 'mobile_money') {
    if (!i.phone) throw ApiError.badRequest('A phone number is required for mobile money payouts');
  } else {
    throw ApiError.badRequest('method must be bank_transfer or mobile_money');
  }
}

function resolveReferences(w: any, ref: { bankReference?: string | null; transactionId?: string | null; reference?: string | null }) {
  const isMobile = w.method === 'mobile_money';
  const provided = (isMobile ? ref.transactionId : ref.bankReference)?.trim() || ref.reference?.trim() || null;
  const existing = isMobile ? w.transactionId : w.bankReference;
  if (!provided && !existing) {
    throw ApiError.badRequest(
      `${isMobile ? 'Transaction ID' : 'Bank reference number'} is required for a ${isMobile ? 'mobile money' : 'bank'} payout`,
      undefined,
      'PAYOUT_REFERENCE_REQUIRED',
    );
  }
  return {
    bankReference: isMobile ? w.bankReference : provided ?? w.bankReference,
    transactionId: isMobile ? provided ?? w.transactionId : w.transactionId,
  };
}

export function withdrawalView(w: any) {
  return {
    id: w.id,
    userId: w.userId,
    amountSantim: w.amountSantim,
    currency: w.currency,
    status: w.status,
    method: w.method,
    bankName: w.bankName,
    accountNumber: w.accountNumber,
    accountHolder: w.accountHolder,
    phone: w.phone,
    bankReference: w.bankReference,
    transactionId: w.transactionId,
    rejectionReason: w.rejectionReason,
    processedAt: w.processedAt ? new Date(w.processedAt).toISOString() : null,
    createdAt: new Date(w.createdAt).toISOString(),
    updatedAt: new Date(w.updatedAt).toISOString(),
  };
}
