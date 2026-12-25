/** Small geo helpers shared by Supply, Matching, Order and Trip. */
export interface LatLng {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_KM = 6371;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in km. */
export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Road factor used when OSRM is unavailable (design Section 5.7: mark estimated: true). */
export const ROAD_FACTOR = 1.3;

export const estimatedRoadKm = (a: LatLng, b: LatLng): number => haversineKm(a, b) * ROAD_FACTOR;
