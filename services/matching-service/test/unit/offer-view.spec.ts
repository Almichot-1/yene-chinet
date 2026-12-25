import { mapStatusFilter } from '../../src/modules/matching/offer-view';

describe('mapStatusFilter (old driver-app filters)', () => {
  it.each([
    ['pending', ['PENDING']],
    ['accepted', ['ACCEPTED']],
    ['rejected', ['REJECTED']],
    ['withdrawn', ['CANCELLED']],
    ['PENDING,EXPIRED', ['PENDING', 'EXPIRED']],
  ])('%s', (raw, expected) => expect(mapStatusFilter(raw)).toEqual(expected));
  it('returns null for empty or unknown', () => {
    expect(mapStatusFilter(undefined)).toBeNull();
    expect(mapStatusFilter('bogus')).toBeNull();
  });
});
