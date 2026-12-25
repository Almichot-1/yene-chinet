import { haversineKm, LatLng, ROAD_FACTOR } from '@yc/contracts';

export type RouteSource = 'osrm_driving' | 'haversine_fallback';

export interface RouteResult {
  polyline: [number, number][];
  distanceKm: number;
  durationMin: number;
  source: RouteSource;
}

export const round1 = (n: number) => Math.round(n * 10) / 10;

const isValid = (p?: LatLng | null): p is LatLng =>
  !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && !(p.lat === 0 && p.lng === 0);

/**
 * Straight-line fallback used when OSRM fails (ported from the old getTripRoute):
 * distance = haversine (through the optional waypoint), duration = distance × 2 min.
 */
export function haversineRoute(origin: LatLng, destination: LatLng, via?: LatLng | null): RouteResult {
  const pts = via ? [origin, via, destination] : [origin, destination];
  let km = 0;
  for (let i = 1; i < pts.length; i += 1) km += haversineKm(pts[i - 1], pts[i]);
  const distanceKm = round1(km);
  return {
    polyline: pts.map((p) => [p.lat, p.lng]),
    distanceKm,
    durationMin: Math.round(distanceKm * 2),
    source: 'haversine_fallback',
  };
}

/** ETA fallback: road factor × straight line at an average speed. */
export function fallbackEtaMinutes(from: LatLng, to: LatLng, speedKmh: number): number {
  const km = haversineKm(from, to) * ROAD_FACTOR;
  return Math.max(1, Math.round((km / Math.max(5, speedKmh)) * 60));
}

/** Route via the pickup only while the trip is pre-pickup and the driver is not already at the pickup. */
export function needsPickupWaypoint(prePickup: boolean, origin: LatLng | null, pickup: LatLng | null): boolean {
  if (!prePickup || !isValid(origin) || !isValid(pickup)) return false;
  return Math.abs(origin.lat - pickup.lat) > 0.0001 || Math.abs(origin.lng - pickup.lng) > 0.0001;
}

/** The leg already driven (pickup → driver) exists only after pickup and when the driver moved away. */
export function hasTraversedLeg(postPickup: boolean, origin: LatLng | null, pickup: LatLng | null): boolean {
  if (!postPickup || !isValid(origin) || !isValid(pickup)) return false;
  return Math.abs(origin.lat - pickup.lat) > 0.0001 || Math.abs(origin.lng - pickup.lng) > 0.0001;
}

export function distanceMeters(a: LatLng, b: LatLng): number {
  return haversineKm(a, b) * 1000;
}

export { isValid as isValidPoint };
