import { assertCanOpenDispute, computeResolution, isAllowedEvidenceKey, mapLegacyDisputeStatus, OpenDisputeCheck } from '../../src/modules/dispute/dispute.policy';

const base = (over: Partial<OpenDisputeCheck> = {}): OpenDisputeCheck => ({
  orderStatus: 'IN_TRANSIT',
  deliveredAt: null,
  now: new Date('2027-03-10T12:00:00Z'),
  windowHours: 48,
  isCustomer: true,
  isDriver: false,
  hasOpenDisputeByOpener: false,
  reasonCode: 'damage',
  validReasons: ['payment', 'service', 'damage', 'other'],
  ...over,
});

describe('assertCanOpenDispute', () => {
  it.each(['PICKED_UP', 'IN_TRANSIT', 'DISPUTED'])('allows %s', (s) => {
    expect(assertCanOpenDispute(base({ orderStatus: s }))).toBe('CUSTOMER');
  });

  it.each(['DRAFT', 'QUOTED', 'AWAITING_PAYMENT', 'SEARCHING', 'ASSIGNED', 'COMPLETED', 'CANCELLED', 'REFUNDED'])('rejects %s with 422', (s) => {
    expect(() => assertCanOpenDispute(base({ orderStatus: s }))).toThrow(expect.objectContaining({ status: 422, code: 'DISPUTE_NOT_ALLOWED' }));
  });

  it('allows DELIVERED inside the 48 h window', () => {
    const deliveredAt = new Date('2027-03-08T12:30:00Z'); // 47.5 h before now
    expect(assertCanOpenDispute(base({ orderStatus: 'DELIVERED', deliveredAt }))).toBe('CUSTOMER');
  });

  it('allows DELIVERED exactly at the window edge', () => {
    const deliveredAt = new Date('2027-03-08T12:00:00Z'); // exactly 48 h
    expect(assertCanOpenDispute(base({ orderStatus: 'DELIVERED', deliveredAt }))).toBe('CUSTOMER');
  });

  it('rejects DELIVERED after the window with 410', () => {
    const deliveredAt = new Date('2027-03-08T11:59:00Z');
    expect(() => assertCanOpenDispute(base({ orderStatus: 'DELIVERED', deliveredAt }))).toThrow(
      expect.objectContaining({ status: 410, code: 'DISPUTE_WINDOW_CLOSED' }),
    );
  });

  it('prevents a duplicate open dispute by the same opener', () => {
    expect(() => assertCanOpenDispute(base({ hasOpenDisputeByOpener: true }))).toThrow(expect.objectContaining({ status: 409, code: 'DISPUTE_ALREADY_OPEN' }));
  });

  it('rejects a non-party with 403', () => {
    expect(() => assertCanOpenDispute(base({ isCustomer: false, isDriver: false }))).toThrow(expect.objectContaining({ status: 403 }));
  });

  it('rejects an unknown reason with 400', () => {
    expect(() => assertCanOpenDispute(base({ reasonCode: 'weather' }))).toThrow(expect.objectContaining({ status: 400, code: 'INVALID_DISPUTE_REASON' }));
  });

  it('reports DRIVER when the driver opens', () => {
    expect(assertCanOpenDispute(base({ isCustomer: false, isDriver: true }))).toBe('DRIVER');
  });
});

describe('computeResolution', () => {
  const order = { totalSantim: 1_850_000, driverEarningSantim: 1_500_000 };

  it('REFUND_CUSTOMER defaults to a full refund and a full driver reversal', () => {
    expect(computeResolution({ decision: 'REFUND_CUSTOMER' }, order)).toEqual({ decision: 'REFUND_CUSTOMER', refundSantim: 1_850_000, driverAdjustmentSantim: -1_500_000 });
  });
  it('REFUND_CUSTOMER cannot exceed the total', () => {
    expect(() => computeResolution({ decision: 'REFUND_CUSTOMER', refundSantim: 1_850_001 }, order)).toThrow(expect.objectContaining({ code: 'REFUND_EXCEEDS_TOTAL' }));
  });
  it('PARTIAL needs 0 < refund < total', () => {
    expect(computeResolution({ decision: 'PARTIAL', refundSantim: 500_000, driverAdjustmentSantim: -400_000 }, order)).toEqual({ decision: 'PARTIAL', refundSantim: 500_000, driverAdjustmentSantim: -400_000 });
    expect(() => computeResolution({ decision: 'PARTIAL' }, order)).toThrow(expect.objectContaining({ code: 'REFUND_AMOUNT_REQUIRED' }));
    expect(() => computeResolution({ decision: 'PARTIAL', refundSantim: 1_850_000 }, order)).toThrow(expect.objectContaining({ code: 'REFUND_EXCEEDS_TOTAL' }));
  });
  it('PAY_DRIVER and CLOSE never refund', () => {
    expect(computeResolution({ decision: 'PAY_DRIVER' }, order)).toEqual({ decision: 'PAY_DRIVER', refundSantim: 0, driverAdjustmentSantim: 0 });
    expect(computeResolution({ decision: 'CLOSE' }, order).refundSantim).toBe(0);
    expect(() => computeResolution({ decision: 'PAY_DRIVER', refundSantim: 10 }, order)).toThrow();
    expect(() => computeResolution({ decision: 'PAY_DRIVER', driverAdjustmentSantim: -1 }, order)).toThrow();
  });
  it('rejects float santim and unknown decisions', () => {
    expect(() => computeResolution({ decision: 'PARTIAL', refundSantim: 10.5 }, order)).toThrow();
    expect(() => computeResolution({ decision: 'MAYBE' }, order)).toThrow(expect.objectContaining({ code: 'INVALID_DECISION' }));
  });
});

describe('helpers', () => {
  it('maps old admin-web statuses', () => {
    expect(mapLegacyDisputeStatus('investigating')).toBe('assign');
    expect(mapLegacyDisputeStatus('resolved')).toBe('close');
    expect(mapLegacyDisputeStatus('rejected')).toBe('close');
    expect(mapLegacyDisputeStatus('open')).toBe('reopen');
    expect(mapLegacyDisputeStatus('weird')).toBe('noop');
  });
  it('accepts only evidence keys from the right prefix', () => {
    const userId = '11111111-1111-1111-1111-111111111111';
    expect(isAllowedEvidenceKey(`disputes/pending/${userId}/a.jpg`, { userId })).toBe(true);
    expect(isAllowedEvidenceKey('disputes/d1/x/a.jpg', { userId, disputeId: 'd1' })).toBe(true);
    expect(isAllowedEvidenceKey('kyc/other/a.jpg', { userId })).toBe(false);
    expect(isAllowedEvidenceKey(`disputes/pending/${userId}/../x`, { userId })).toBe(false);
  });
});
