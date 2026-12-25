export type LatLng = [number, number];

export interface RouteGeometryInput {
  /** Remaining-route geometry from the API. */
  polyline: LatLng[];
  source?: string;
  /** Geometry for the pickup -> driver leg already driven, when the server has it. */
  traversedPolyline?: LatLng[];
  traversedSource?: string;
  hasPickup: boolean;
  hasDropoff: boolean;
  hasDriverGps: boolean;
  pickup: LatLng;
  dropoff: LatLng;
  driver: LatLng;
}

export interface RouteLine {
  points: LatLng[];
  color: string;
  weight: number;
  opacity: number;
  dashArray?: string;
}

export const ROUTE_COLORS = {
  remaining: '#3b82f6',
  traversed: '#10b981',
} as const;

const APPROXIMATION_DASH = '6, 6';
const REMAINING_APPROXIMATION_DASH = '8, 8';

/**
 * Decides which lines the tracking map should draw.
 *
 * The traversed (pickup -> driver) leg is only ever drawn from geometry the
 * server supplied. It used to be drawn as a straight two-point line whenever a
 * live driver position existed, which drew a bogus direct line right across a
 * real road-following route. Before the cargo is picked up the server omits
 * this geometry, and nothing is drawn because nothing has been driven yet.
 */
export function buildRouteLines(input: RouteGeometryInput): RouteLine[] {
  const {
    polyline,
    source,
    traversedPolyline,
    traversedSource,
    hasPickup,
    hasDropoff,
    hasDriverGps,
    pickup,
    dropoff,
    driver,
  } = input;

  if (!hasPickup || !hasDropoff) return [];

  const lines: RouteLine[] = [];

  // The haversine fallback also returns two or three points, so a length check
  // alone would treat a straight line as real road geometry.
  const usesRoadGeometry = source === 'osrm_driving' && polyline.length > 1;

  if (usesRoadGeometry) {
    lines.push({
      points: polyline,
      color: ROUTE_COLORS.remaining,
      weight: 5,
      opacity: 0.85,
    });
  } else if (hasDriverGps) {
    // No road geometry: approximate legs stay dashed so they cannot be read as
    // roads the truck actually drove.
    lines.push({
      points: [driver, dropoff],
      color: ROUTE_COLORS.remaining,
      weight: 4,
      opacity: 0.85,
      dashArray: REMAINING_APPROXIMATION_DASH,
    });
  } else {
    lines.push({
      points: [pickup, dropoff],
      color: ROUTE_COLORS.remaining,
      weight: 4,
      opacity: 0.85,
      dashArray: APPROXIMATION_DASH,
    });
  }

  if (traversedPolyline && traversedPolyline.length > 1) {
    lines.push({
      points: traversedPolyline,
      color: ROUTE_COLORS.traversed,
      weight: 4,
      opacity: 0.8,
      // A straight approximation stays dashed so it is not mistaken for a road.
      ...(traversedSource === 'haversine_fallback' ? { dashArray: APPROXIMATION_DASH } : {}),
    });
  }

  return lines;
}
