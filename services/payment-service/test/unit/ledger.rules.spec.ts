import {
  LedgerRuleError,
  PlatformAccounts as A,
  adjustmentPosting,
  assertBalanced,
  assertCanWithdraw,
  availableBalance,
  commissionPosting,
  deliveryPosting,
  deliverySplit,
  paymentCapturePosting,
  proportionalDriverAdjustment,
  refundAfterDeliveryPosting,
  refundFromClearingPosting,
  reversalOf,
  scaleQuote,
  sumSide,
  trialBalance,
  walletAccountCode,
  walletBalance,
  walletDelta,
  withdrawalPayoutPosting,
} from '../../src/modules/wallet/ledger.rules';

const D = 'driver-1';
const Q = { totalSantim: 120000, subtotalSantim: 100000, vatSantim: 15000, platformFeeSantim: 5000 };
const balanced = (lines: any[]) => expect(sumSide(lines, 'DEBIT')).toBe(sumSide(lines, 'CREDIT'));

describe('ledger rules', () => {
  describe('assertBalanced', () => {
    it('accepts balanced lines', () => {
      expect(() => assertBalanced([{ account: 'A', direction: 'DEBIT', amountSantim: 5 }, { account: 'B', direction: 'CREDIT', amountSantim: 5 }])).not.toThrow();
    });
    it('rejects unbalanced lines', () => {
      expect(() => assertBalanced([{ account: 'A', direction: 'DEBIT', amountSantim: 5 }, { account: 'B', direction: 'CREDIT', amountSantim: 4 }])).toThrow(/Unbalanced/);
    });
    it('rejects floats, zero, negatives and empty', () => {
      expect(() => assertBalanced([{ account: 'A', direction: 'DEBIT', amountSantim: 1.5 }, { account: 'B', direction: 'CREDIT', amountSantim: 1.5 }])).toThrow();
      expect(() => assertBalanced([{ account: 'A', direction: 'DEBIT', amountSantim: 0 }, { account: 'B', direction: 'CREDIT', amountSantim: 0 }])).toThrow(LedgerRuleError);
      expect(() => assertBalanced([{ account: 'A', direction: 'DEBIT', amountSantim: -1 }, { account: 'B', direction: 'CREDIT', amountSantim: -1 }])).toThrow();
      expect(() => assertBalanced([])).toThrow(/at least two/);
    });
  });

  it('payment capture moves cash into clearing', () => {
    const lines = paymentCapturePosting(120000);
    balanced(lines);
    expect(lines).toEqual([
      { account: A.CASH, direction: 'DEBIT', amountSantim: 120000 },
      { account: A.CLEARING, direction: 'CREDIT', amountSantim: 120000 },
    ]);
    expect(() => paymentCapturePosting(0)).toThrow();
  });

  describe('delivery split (design 5.10)', () => {
    it('debits clearing and credits revenue, VAT and the driver', () => {
      const lines = deliveryPosting(Q, D);
      balanced(lines);
      expect(lines).toEqual([
        { account: A.CLEARING, direction: 'DEBIT', amountSantim: 120000 },
        { account: A.REVENUE, direction: 'CREDIT', amountSantim: 5000 },
        { account: A.VAT, direction: 'CREDIT', amountSantim: 15000 },
        { account: walletAccountCode(D), direction: 'CREDIT', amountSantim: 100000 },
      ]);
    });
    it('puts the whole-ETB rounding difference into platform revenue', () => {
      // total rounded up from 1199.80 to 1200 ETB: fee 4980 + 20 rounding
      expect(deliverySplit({ totalSantim: 120000, subtotalSantim: 100000, vatSantim: 15000, platformFeeSantim: 4980 })).toEqual({
        driverEarningSantim: 100000,
        vatSantim: 15000,
        platformRevenueSantim: 5000,
      });
    });
    it('drops zero lines (no VAT, no fee)', () => {
      const lines = deliveryPosting({ totalSantim: 1000, subtotalSantim: 1000, vatSantim: 0, platformFeeSantim: 0 }, D);
      expect(lines).toHaveLength(2);
      balanced(lines);
    });
    it('refuses an inconsistent quote', () => {
      expect(() => deliverySplit({ totalSantim: 100, subtotalSantim: 90, vatSantim: 20, platformFeeSantim: 0 })).toThrow(/exceed/);
      expect(() => deliverySplit({ ...Q, vatSantim: -1 })).toThrow();
    });
  });

  describe('scaleQuote (partial refund before delivery)', () => {
    it('keeps the quote when nothing was refunded', () => expect(scaleQuote(Q, 120000)).toEqual(Q));
    it('shrinks earning and VAT proportionally and stays consistent', () => {
      const s = scaleQuote(Q, 60000);
      expect(s).toEqual({ totalSantim: 60000, subtotalSantim: 50000, vatSantim: 7500, platformFeeSantim: 2500 });
      balanced(deliveryPosting(s, D));
    });
    it('rounds down for odd amounts and never exceeds the effective total', () => {
      const s = scaleQuote({ totalSantim: 100001, subtotalSantim: 77777, vatSantim: 11667, platformFeeSantim: 10557 }, 33333);
      expect(s.subtotalSantim + s.vatSantim + s.platformFeeSantim).toBe(33333);
      expect(s.platformFeeSantim).toBeGreaterThanOrEqual(0);
    });
    it('rejects an effective total above the charge', () => expect(() => scaleQuote(Q, 130000)).toThrow());
  });

  describe('refunds', () => {
    it('refund from clearing', () => {
      const l = refundFromClearingPosting(120000);
      balanced(l);
      expect(l[0]).toEqual({ account: A.CLEARING, direction: 'DEBIT', amountSantim: 120000 });
    });
    it('full refund after delivery takes the full earning back from the driver', () => {
      const l = refundAfterDeliveryPosting(120000, 100000, D);
      balanced(l);
      expect(walletDelta(l, walletAccountCode(D))).toBe(-100000);
      // platform expense = refund - driver give-back = VAT + fee it already booked
      const expense = walletBalance(l.filter((x) => x.account === A.REFUNDS).map((x) => ({ ...x, direction: x.direction === 'DEBIT' ? 'CREDIT' : 'DEBIT' })));
      expect(expense).toBe(20000);
    });
    it('refund with no driver adjustment has only cash lines', () => {
      const l = refundAfterDeliveryPosting(500, 0, D);
      expect(l).toHaveLength(2);
    });
    it('rejects an empty refund', () => expect(() => refundAfterDeliveryPosting(0, 0, D)).toThrow(/Nothing/));
    it('proportional driver adjustment rounds down', () => {
      expect(proportionalDriverAdjustment(60000, 120000, 100000)).toBe(50000);
      expect(proportionalDriverAdjustment(1, 3, 2)).toBe(0);
      expect(() => proportionalDriverAdjustment(130000, 120000, 100000)).toThrow(/exceeds/);
    });
  });

  it('reversal mirrors every line', () => {
    const l = deliveryPosting(Q, D);
    const r = reversalOf(l);
    balanced(r);
    expect(walletDelta([...l, ...r], walletAccountCode(D))).toBe(0);
    expect(trialBalance([...l, ...r].map((x) => ({ code: x.account, direction: x.direction, amountSantim: x.amountSantim }))).balanced).toBe(true);
  });

  it('commission, payout and adjustments are balanced and move the wallet the right way', () => {
    const c = commissionPosting(5000, 'agent');
    balanced(c);
    expect(walletDelta(c, walletAccountCode('agent'))).toBe(5000);
    const w = withdrawalPayoutPosting(3000, 'agent');
    balanced(w);
    expect(walletDelta(w, walletAccountCode('agent'))).toBe(-3000);
    expect(walletDelta(adjustmentPosting(100, 'credit', 'u'), walletAccountCode('u'))).toBe(100);
    expect(walletDelta(adjustmentPosting(100, 'debit', 'u'), walletAccountCode('u'))).toBe(-100);
    expect(() => commissionPosting(0, 'a')).toThrow();
    expect(() => withdrawalPayoutPosting(-5, 'a')).toThrow();
  });

  describe('available balance and withdrawal hold', () => {
    it('subtracts pending withdrawals and dispute holds', () => {
      expect(availableBalance({ balanceSantim: 10000, pendingWithdrawalSantim: 3000, heldSantim: 2000 })).toBe(5000);
    });
    it('allows up to the available amount and no more', () => {
      expect(() => assertCanWithdraw({ amountSantim: 5000, balanceSantim: 10000, pendingWithdrawalSantim: 3000, heldSantim: 2000 })).not.toThrow();
      expect(() => assertCanWithdraw({ amountSantim: 5001, balanceSantim: 10000, pendingWithdrawalSantim: 3000, heldSantim: 2000 })).toThrow(/Insufficient/);
      expect(() => assertCanWithdraw({ amountSantim: 0, balanceSantim: 10000, pendingWithdrawalSantim: 0, heldSantim: 0 })).toThrow();
    });
  });

  it('trial balance totals per account', () => {
    const rows = [...paymentCapturePosting(120000), ...deliveryPosting(Q, D)].map((l) => ({ code: l.account, direction: l.direction, amountSantim: l.amountSantim }));
    const tb = trialBalance(rows);
    expect(tb.balanced).toBe(true);
    expect(tb.debitsSantim).toBe(240000);
    expect(tb.accounts.find((a) => a.code === A.CLEARING)!.netSantim).toBe(0);
    expect(trialBalance([{ code: 'X', direction: 'DEBIT', amountSantim: 1 }]).balanced).toBe(false);
  });
});
