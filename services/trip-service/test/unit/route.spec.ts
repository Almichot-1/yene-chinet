import { fallbackEtaMinutes, hasTraversedLeg, haversineRoute, needsPickupWaypoint } from '../../src/modules/tracking/route';
import { checkArrival } from '../../src/modules/trip/trip.service';

const addis = { lat: 9.0108, lng: 38.7613 };
const bole = { lat: 8.9806, lng: 38.7578 };
const adama = { lat: 8.54, lng: 39.27 };

describe('route fallback (old getTripRoute)', () => {
  it('builds a straight-line route with duration = 2 min per km', () => {
    const r = haversineRoute(addis, adama);
    expect(r.source).toBe('haversine_fallback');
    expect(r.polyline).toEqual([[addis.lat, addis.lng], [adama.lat, adama.lng]]);
    expect(r.distanceKm).toBeGreaterThan(70);
    expect(r.durationMin).toBe(Math.round(r.distanceKm * 2));
  });
  it('routes through the pickup when pre-pickup', () => {
    const r = haversineRoute(bole, adama, addis);
    expect(r.polyline).toHaveLength(3);
    expect(needsPickupWaypoint(true, bole, addis)).toBe(true);
    expect(needsPickupWaypoint(false, bole, addis)).toBe(false);
    expect(needsPickupWaypoint(true, addis, addis)).toBe(false);
  });
  it('has a traversed leg only after pickup with a known driver position', () => {
    expect(hasTraversedLeg(true, bole, addis)).toBe(true);
    expect(hasTraversedLeg(true, null, addis)).toBe(false);
    expect(hasTraversedLeg(false, bole, addis)).toBe(false);
  });
  it('estimates ETA with a road factor', () => {
    expect(fallbackEtaMinutes(addis, adama, 40)).toBeGreaterThan(100);
    expect(fallbackEtaMinutes(addis, addis, 40)).toBe(1);
  });
});

describe('arrive-pickup GPS rule', () => {
  it('accepts within the radius', () => {
    expect(checkArrival({ lat: 9.011, lng: 38.7615 }, addis, 500, false)).toMatchObject({ ok: true, unverified: false });
  });
  it('rejects far away unless allowed (then flags)', () => {
    expect(checkArrival(bole, addis, 500, false).ok).toBe(false);
    expect(checkArrival(bole, addis, 500, true)).toMatchObject({ ok: true, unverified: true });
  });
  it('allows a missing GPS fix with the unverified flag', () => {
    expect(checkArrival(null, addis, 500, false)).toEqual({ ok: true, unverified: true });
  });
});
