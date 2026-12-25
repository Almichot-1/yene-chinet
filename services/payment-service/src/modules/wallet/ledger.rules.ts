/**
 * Money rules — pure functions, no I/O (design 5.10 "Money rules", 6.4, 7.3, 9.4).
 *
 * Double entry: every posting is a list of lines whose debits equal credits.
 * Amounts are positive integer santim; the direction says which side.
 * Wallet accounts are liabilities to the user: CREDIT increases the balance,
 * DEBIT decreases it. Entries are append-only; corrections are reversals.
 */
import { assertSantim } from '@yc/contracts';

export type Direction = 'DEBIT' | 'CREDIT';

export const PlatformAccounts = {
  /** Money received from Chapa and not yet paid out (asset). */
  CASH: 'PLATFORM_CASH',
  /** Customer money held until delivery (liability). */
  CLEARING: 'PLATFORM_CLEARING',
  /** Platform fee earned (revenue). */
  REVENUE: 'PLATFORM_REVENUE',
  /** VAT collected and owed to the tax authority (liability). */
  VAT: 'VAT_PAYABLE',
  /** Agent commissions paid by the platform (expense). */
  COMMISSION_EXPENSE: 'PLATFORM_COMMISSION_EXPENSE',
  /** Refunds paid after a delivery was credited, net of driver reversals (expense). */
  REFUNDS: 'PLATFORM_REFUNDS',
  /** Withdrawals paid out to drivers/agents (asset reduction counterpart). */
  PAYOUTS: 'PLATFORM_PAYOUTS',
  /** Manual adjustments by a Super Admin (expense/contra). */
  ADJUSTMENTS: 'PLATFORM_ADJUSTMENTS',
} as const;

export type PlatformAccount = (typeof PlatformAccounts)[keyof typeof PlatformAccounts];

export const PLATFORM_ACCOUNT_TYPES: Record<PlatformAccount, 'ASSET' | 'LIABILITY' | 'REVENUE' | 'EXPENSE'> = {
  PLATFORM_CASH: 'ASSET',
  PLATFORM_CLEARING: 'LIABILITY',
  PLATFORM_REVENUE: 'REVENUE',
  VAT_PAYABLE: 'LIABILITY',
  PLATFORM_COMMISSION_EXPENSE: 'EXPENSE',
  PLATFORM_REFUNDS: 'EXPENSE',
  PLATFORM_PAYOUTS: 'ASSET',
  PLATFORM_ADJUSTMENTS: 'EXPENSE',
};

export const walletAccountCode = (userId: string): string => `WALLET:${userId}`;

export interface LedgerLine {
  account: string;
  direction: Direction;
  amountSantim: number;
}

export class LedgerRuleError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'LedgerRuleError';
  }
}

const positive = (v: number, label: string): number => {
  assertSantim(v, label);
  if (v <= 0) throw new LedgerRuleError(`${label} must be greater than zero`, 'AMOUNT_NOT_POSITIVE');
  return v;
};

const nonNegative = (v: number, label: string): number => {
  assertSantim(v, label);
  if (v < 0) throw new LedgerRuleError(`${label} must not be negative`, 'AMOUNT_NEGATIVE');
  return v;
};

export function sumSide(lines: LedgerLine[], direction: Direction): number {
  return lines.filter((l) => l.direction === direction).reduce((acc, l) => acc + l.amountSantim, 0);
}

/** Throws unless every amount is a positive integer and debits equal credits. */
export function assertBalanced(lines: LedgerLine[]): LedgerLine[] {
  if (!lines.length) throw new LedgerRuleError('A ledger transaction needs at least two lines', 'EMPTY_TRANSACTION');
  for (const l of lines) positive(l.amountSantim, `amount for ${l.account}`);
  const debits = sumSide(lines, 'DEBIT');
  const credits = sumSide(lines, 'CREDIT');
  if (debits !== credits) {
    throw new LedgerRuleError(`Unbalanced transaction: debits ${debits} != credits ${credits}`, 'UNBALANCED');
  }
  return lines;
}

/** Zero lines are dropped (e.g. an order with no VAT) before balancing. */
const compact = (lines: LedgerLine[]): LedgerLine[] => assertBalanced(lines.filter((l) => l.amountSantim !== 0));

// ---------------------------------------------------------------- postings

/** Payment succeeded: money arrives from Chapa and is held for the customer until delivery. */
export function paymentCapturePosting(totalSantim: number): LedgerLine[] {
  positive(totalSantim, 'totalSantim');
  return compact([
    { account: PlatformAccounts.CASH, direction: 'DEBIT', amountSantim: totalSantim },
    { account: PlatformAccounts.CLEARING, direction: 'CREDIT', amountSantim: totalSantim },
  ]);
}

export interface QuoteSnapshot {
  totalSantim: number;
  subtotalSantim: number;
  vatSantim: number;
  platformFeeSantim: number;
}

export interface DeliverySplit {
  driverEarningSantim: number;
  vatSantim: number;
  platformRevenueSantim: number;
}

/**
 * Split of an order total on delivery (old rule kept: the driver earns the freight
 * subtotal; VAT is owed; the platform keeps the fee). Any rounding difference
 * (the quote total is rounded to whole ETB) goes to platform revenue, so the
 * split always adds up to the amount actually charged.
 */
export function deliverySplit(q: QuoteSnapshot): DeliverySplit {
  positive(q.totalSantim, 'totalSantim');
  nonNegative(q.subtotalSantim, 'subtotalSantim');
  nonNegative(q.vatSantim, 'vatSantim');
  nonNegative(q.platformFeeSantim, 'platformFeeSantim');
  const platformRevenueSantim = q.totalSantim - q.subtotalSantim - q.vatSantim;
  if (platformRevenueSantim < 0) {
    throw new LedgerRuleError('Quote subtotal + VAT exceed the charged total', 'QUOTE_INCONSISTENT');
  }
  return { driverEarningSantim: q.subtotalSantim, vatSantim: q.vatSantim, platformRevenueSantim };
}

/**
 * When part of the payment was already refunded before delivery, only the rest
 * is in clearing. VAT and driver earning shrink in the same proportion (rounded
 * down); platform revenue takes the remainder so the split equals what is left.
 */
export function scaleQuote(q: QuoteSnapshot, effectiveTotalSantim: number): QuoteSnapshot {
  nonNegative(effectiveTotalSantim, 'effectiveTotalSantim');
  if (effectiveTotalSantim > q.totalSantim) {
    throw new LedgerRuleError('Effective total exceeds the charged total', 'QUOTE_INCONSISTENT');
  }
  if (effectiveTotalSantim === q.totalSantim) return { ...q };
  const subtotalSantim = Math.floor((q.subtotalSantim * effectiveTotalSantim) / q.totalSantim);
  const vatSantim = Math.floor((q.vatSantim * effectiveTotalSantim) / q.totalSantim);
  return {
    totalSantim: effectiveTotalSantim,
    subtotalSantim,
    vatSantim,
    platformFeeSantim: effectiveTotalSantim - subtotalSantim - vatSantim,
  };
}

/**
 * On trip.delivered (design 5.10):
 *  Debit  PLATFORM_CLEARING (order total)
 *  Credit PLATFORM_REVENUE  (platform fee)
 *  Credit VAT_PAYABLE       (VAT)
 *  Credit driver wallet     (driver earning)
 * Agent commissions are posted separately on supply.agent_commission_created.
 */
export function deliveryPosting(q: QuoteSnapshot, driverUserId: string): LedgerLine[] {
  const s = deliverySplit(q);
  return compact([
    { account: PlatformAccounts.CLEARING, direction: 'DEBIT', amountSantim: q.totalSantim },
    { account: PlatformAccounts.REVENUE, direction: 'CREDIT', amountSantim: s.platformRevenueSantim },
    { account: PlatformAccounts.VAT, direction: 'CREDIT', amountSantim: s.vatSantim },
    { account: walletAccountCode(driverUserId), direction: 'CREDIT', amountSantim: s.driverEarningSantim },
  ]);
}

/** Refund while the money is still in clearing (before any delivery credit). */
export function refundFromClearingPosting(refundSantim: number): LedgerLine[] {
  positive(refundSantim, 'refundSantim');
  return compact([
    { account: PlatformAccounts.CLEARING, direction: 'DEBIT', amountSantim: refundSantim },
    { account: PlatformAccounts.CASH, direction: 'CREDIT', amountSantim: refundSantim },
  ]);
}

/**
 * Refund after the delivery was credited (dispute decided for the customer).
 * The customer gets `refundSantim` back from cash; the driver gives back
 * `driverAdjustmentSantim` of their earning; the platform carries the difference.
 *  Debit  PLATFORM_REFUNDS (refund)          Credit PLATFORM_CASH    (refund)
 *  Debit  driver wallet    (adjustment)      Credit PLATFORM_REFUNDS (adjustment)
 */
export function refundAfterDeliveryPosting(refundSantim: number, driverAdjustmentSantim: number, driverUserId: string): LedgerLine[] {
  nonNegative(refundSantim, 'refundSantim');
  nonNegative(driverAdjustmentSantim, 'driverAdjustmentSantim');
  if (refundSantim === 0 && driverAdjustmentSantim === 0) {
    throw new LedgerRuleError('Nothing to post', 'EMPTY_TRANSACTION');
  }
  return compact([
    { account: PlatformAccounts.REFUNDS, direction: 'DEBIT', amountSantim: refundSantim },
    { account: PlatformAccounts.CASH, direction: 'CREDIT', amountSantim: refundSantim },
    { account: walletAccountCode(driverUserId), direction: 'DEBIT', amountSantim: driverAdjustmentSantim },
    { account: PlatformAccounts.REFUNDS, direction: 'CREDIT', amountSantim: driverAdjustmentSantim },
  ]);
}

/**
 * Driver adjustment for a partial refund when the admin did not set one:
 * the driver gives back the same share of their earning as the customer gets
 * back of the total (rounded down so the driver is never charged more).
 */
export function proportionalDriverAdjustment(refundSantim: number, totalSantim: number, driverEarningSantim: number): number {
  nonNegative(refundSantim, 'refundSantim');
  positive(totalSantim, 'totalSantim');
  nonNegative(driverEarningSantim, 'driverEarningSantim');
  if (refundSantim > totalSantim) throw new LedgerRuleError('Refund exceeds the amount charged', 'REFUND_EXCEEDS_PAYMENT');
  return Math.floor((driverEarningSantim * refundSantim) / totalSantim);
}

/** Exact mirror of a posting (corrections never edit entries — design 5.10). */
export function reversalOf(lines: LedgerLine[]): LedgerLine[] {
  return assertBalanced(
    lines.map((l) => ({ account: l.account, amountSantim: l.amountSantim, direction: l.direction === 'DEBIT' ? 'CREDIT' : 'DEBIT' })),
  );
}

/** Agent commission (design 4.3): paid by the platform into the agent wallet. */
export function commissionPosting(amountSantim: number, agentUserId: string): LedgerLine[] {
  positive(amountSantim, 'amountSantim');
  return compact([
    { account: PlatformAccounts.COMMISSION_EXPENSE, direction: 'DEBIT', amountSantim },
    { account: walletAccountCode(agentUserId), direction: 'CREDIT', amountSantim },
  ]);
}

/** Withdrawal paid out (manual transfer recorded by an admin). */
export function withdrawalPayoutPosting(amountSantim: number, userId: string): LedgerLine[] {
  positive(amountSantim, 'amountSantim');
  return compact([
    { account: walletAccountCode(userId), direction: 'DEBIT', amountSantim },
    { account: PlatformAccounts.PAYOUTS, direction: 'CREDIT', amountSantim },
  ]);
}

/** Super Admin manual adjustment with a reason (design 5.10). */
export function adjustmentPosting(amountSantim: number, type: 'credit' | 'debit', userId: string): LedgerLine[] {
  positive(amountSantim, 'amountSantim');
  const wallet = walletAccountCode(userId);
  return type === 'credit'
    ? compact([
        { account: PlatformAccounts.ADJUSTMENTS, direction: 'DEBIT', amountSantim },
        { account: wallet, direction: 'CREDIT', amountSantim },
      ])
    : compact([
        { account: wallet, direction: 'DEBIT', amountSantim },
        { account: PlatformAccounts.ADJUSTMENTS, direction: 'CREDIT', amountSantim },
      ]);
}

// ---------------------------------------------------------------- balances

/** Wallet (liability) balance from its entries: credits minus debits. */
export function walletBalance(entries: Array<{ direction: string; amountSantim: number }>): number {
  return entries.reduce((acc, e) => acc + (e.direction === 'CREDIT' ? e.amountSantim : -e.amountSantim), 0);
}

/** Change a posting makes to one account, from that account's (wallet) point of view. */
export function walletDelta(lines: LedgerLine[], account: string): number {
  return walletBalance(lines.filter((l) => l.account === account));
}

export interface AvailableBalanceInput {
  balanceSantim: number;
  pendingWithdrawalSantim: number;
  heldSantim: number;
}

/** Spendable amount: balance minus pending withdrawals and dispute holds (old pending-hold rule + design hold). */
export function availableBalance(i: AvailableBalanceInput): number {
  return i.balanceSantim - i.pendingWithdrawalSantim - i.heldSantim;
}

export interface WithdrawalCheckInput extends AvailableBalanceInput {
  amountSantim: number;
}

export function assertCanWithdraw(i: WithdrawalCheckInput): void {
  positive(i.amountSantim, 'amountSantim');
  const available = availableBalance(i);
  if (i.amountSantim > available) {
    throw new LedgerRuleError(
      `Insufficient available wallet balance. Available: ${available} santim, requested: ${i.amountSantim} santim`,
      'INSUFFICIENT_BALANCE',
    );
  }
}

export interface TrialBalance {
  debitsSantim: number;
  creditsSantim: number;
  balanced: boolean;
  accounts: Array<{ code: string; debitsSantim: number; creditsSantim: number; netSantim: number }>;
}

/** Trial balance: total debits must equal total credits (design 5.10 GET /admin/ledger/trial-balance). */
export function trialBalance(rows: Array<{ code: string; direction: string; amountSantim: number }>): TrialBalance {
  const byAccount = new Map<string, { debitsSantim: number; creditsSantim: number }>();
  let debits = 0;
  let credits = 0;
  for (const r of rows) {
    const a = byAccount.get(r.code) ?? { debitsSantim: 0, creditsSantim: 0 };
    if (r.direction === 'DEBIT') {
      a.debitsSantim += r.amountSantim;
      debits += r.amountSantim;
    } else {
      a.creditsSantim += r.amountSantim;
      credits += r.amountSantim;
    }
    byAccount.set(r.code, a);
  }
  return {
    debitsSantim: debits,
    creditsSantim: credits,
    balanced: debits === credits,
    accounts: [...byAccount.entries()]
      .map(([code, v]) => ({ code, ...v, netSantim: v.debitsSantim - v.creditsSantim }))
      .sort((a, b) => a.code.localeCompare(b.code)),
  };
}
