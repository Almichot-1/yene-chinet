import { reviewEligibility, summarize } from '../../src/modules/review/review.service';

const trip = { customerId: 'c1', driverId: 'd1', status: 'DELIVERED' };

describe('review rules', () => {
  it('customer reviews the driver and vice versa', () => {
    expect(reviewEligibility(trip, 'c1', 'DELIVERED')).toEqual({ ok: true, side: 'CUSTOMER', reviewedUserId: 'd1' });
    expect(reviewEligibility(trip, 'd1', 'COMPLETED')).toEqual({ ok: true, side: 'DRIVER', reviewedUserId: 'c1' });
  });
  it('rejects non-parties and orders not yet delivered', () => {
    expect(reviewEligibility(trip, 'x', 'COMPLETED')).toMatchObject({ ok: false, status: 403 });
    expect(reviewEligibility(trip, 'c1', 'IN_TRANSIT')).toMatchObject({ ok: false, code: 'NOT_REVIEWABLE' });
    expect(reviewEligibility(trip, 'c1', 'DISPUTED')).toMatchObject({ ok: false });
  });
  it('falls back to the trip status when the order service is unavailable', () => {
    expect(reviewEligibility(trip, 'c1', null).ok).toBe(true);
    expect(reviewEligibility({ ...trip, status: 'IN_TRANSIT' }, 'c1', null).ok).toBe(false);
  });
  it('summarizes ratings', () => {
    expect(summarize([5, 4, 5])).toEqual({ ratingAvg: 4.67, ratingCount: 3, distribution: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 2 } });
    expect(summarize([])).toMatchObject({ ratingAvg: 0, ratingCount: 0 });
  });
});
