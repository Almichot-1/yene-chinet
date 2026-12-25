import { DEFAULT_MATCH_CONFIG, mergeConfig, normalizeConfig } from '../../src/modules/matching/match-config';
import { distanceScore, idleTimeScore, rankDrivers, ratingScore, scoreDriver, vehicleFitScore } from '../../src/modules/matching/scoring';

const base = { driverId: 'd', distanceKm: 2, ratingAvg: 4, ratingCount: 10, completedTrips: 25, capacityKg: 2000, capacityM3: 10, idleSince: null };
const ctx = { searchRadiusKm: 5, weightKg: 1500, volumeM3: 3, now: new Date('2027-01-01T12:00:00Z') };
const cfg = { ...DEFAULT_MATCH_CONFIG, boosts: { newDriver: 0, preferredDriver: 0.3 } };

describe('scoring factors', () => {
  it('distance: 1 at pickup, 0 at radius edge', () => {
    expect(distanceScore(0, 5)).toBe(1);
    expect(distanceScore(5, 5)).toBe(0);
    expect(distanceScore(2.5, 5)).toBeCloseTo(0.5);
    expect(distanceScore(9, 5)).toBe(0);
  });
  it('rating: /5, neutral 0.5 without ratings', () => {
    expect(ratingScore(5, 3)).toBe(1);
    expect(ratingScore(0, 0)).toBe(0.5);
  });
  it('vehicle fit: smallest vehicle that fits wins; overweight is 0; unknown is neutral', () => {
    expect(vehicleFitScore({ capacityKg: 1500 }, { searchRadiusKm: 5, weightKg: 1500 })).toBe(1);
    expect(vehicleFitScore({ capacityKg: 15000 }, { searchRadiusKm: 5, weightKg: 1500 })).toBeCloseTo(0.1);
    expect(vehicleFitScore({ capacityKg: 1000 }, { searchRadiusKm: 5, weightKg: 1500 })).toBe(0);
    expect(vehicleFitScore({}, { searchRadiusKm: 5 })).toBe(0.5);
  });
  it('idle time saturates', () => {
    const now = new Date('2027-01-01T12:00:00Z');
    expect(idleTimeScore('2027-01-01T11:00:00Z', 120, now)).toBeCloseTo(0.5);
    expect(idleTimeScore('2027-01-01T06:00:00Z', 120, now)).toBe(1);
    expect(idleTimeScore(null, 120, now)).toBe(0.5);
  });
});

describe('scoreDriver uses the design weights (40/20/15/15/10)', () => {
  it('weights are the design defaults', () => {
    expect(DEFAULT_MATCH_CONFIG.weights).toEqual({ distance: 0.4, rating: 0.2, completedTrips: 0.15, vehicleFit: 0.15, idleTime: 0.1 });
  });
  it('raw score is the weighted sum of factors', () => {
    const r = scoreDriver(base, ctx, cfg);
    const expected = 0.4 * (1 - 2 / 5) + 0.2 * (4 / 5) + 0.15 * (25 / 50) + 0.15 * (1500 / 2000) + 0.1 * 0.5;
    expect(r.rawScore).toBeCloseTo(expected, 6);
    expect(r.factors.distance.weight).toBe(0.4);
  });
  it('distance dominates: a closer equal driver ranks first', () => {
    const near = scoreDriver({ ...base, driverId: 'near', distanceKm: 1 }, ctx, cfg);
    const far = scoreDriver({ ...base, driverId: 'far', distanceKm: 4 }, ctx, cfg);
    expect(near.score).toBeGreaterThan(far.score);
  });
  it('a 1 km distance gap (0.08) beats a 0.5-star rating gap (0.02)', () => {
    const a = scoreDriver({ ...base, driverId: 'a', distanceKm: 1, ratingAvg: 4 }, ctx, cfg);
    const b = scoreDriver({ ...base, driverId: 'b', distanceKm: 2, ratingAvg: 4.5 }, ctx, cfg);
    expect(a.score).toBeGreaterThan(b.score);
  });
  it('boosts and penalties: preferred driver up, recent cancellation and cooldown down', () => {
    const plain = scoreDriver(base, ctx, cfg).score;
    expect(scoreDriver(base, { ...ctx, preferredDriverId: 'd' }, cfg).score).toBeGreaterThan(plain);
    expect(scoreDriver({ ...base, cancelledRecently: true }, ctx, cfg).score).toBeLessThan(plain);
    expect(scoreDriver({ ...base, inCooldown: true }, ctx, cfg).score).toBeLessThan(plain);
  });
  it('new drivers get the old engine boost', () => {
    const c = { ...cfg, boosts: { newDriver: 0.15, preferredDriver: 0.3 } };
    expect(scoreDriver({ ...base, completedTrips: 2 }, ctx, c).boost).toBeCloseTo(0.15);
  });
  it('rankDrivers sorts by score, then distance, then id', () => {
    const r = rankDrivers([
      { driverId: 'b', score: 0.5, distanceKm: 1 },
      { driverId: 'a', score: 0.5, distanceKm: 1 },
      { driverId: 'c', score: 0.9, distanceKm: 3 },
      { driverId: 'd', score: 0.5, distanceKm: 0.5 },
    ]);
    expect(r.map((x) => x.driverId)).toEqual(['c', 'd', 'a', 'b']);
  });
});

describe('match config', () => {
  it('merges a partial admin patch and sorts radii', () => {
    const next = mergeConfig(DEFAULT_MATCH_CONFIG, { radiiKm: [20, 5, 10], weights: { distance: 0.5 } });
    expect(next.radiiKm).toEqual([5, 10, 20]);
    expect(next.weights.distance).toBe(0.5);
    expect(next.weights.rating).toBe(0.2);
  });
  it('rejects invalid values', () => {
    expect(() => mergeConfig(DEFAULT_MATCH_CONFIG, { topN: 0 } as any)).toThrow();
  });
  it('fills missing stored keys from defaults', () => {
    expect(normalizeConfig({ topN: 7 }).radiiKm).toEqual([5, 10, 20]);
    expect(normalizeConfig(null).topN).toBe(5);
  });
});
