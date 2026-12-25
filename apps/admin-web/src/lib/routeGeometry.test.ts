import { describe, it, expect } from 'vitest';
import { buildRouteLines, ROUTE_COLORS, type RouteGeometryInput } from './routeGeometry';

const PICKUP: [number, number] = [9.015, 38.765];
const DRIVER: [number, number] = [9.03, 38.78];
const DROPOFF: [number, number] = [9.05, 38.73];

const ROAD_ROUTE: [number, number][] = [
  DRIVER,
  [9.04, 38.76],
  [9.045, 38.745],
  DROPOFF,
];

const CURVED_TRAVERSED: [number, number][] = [
  PICKUP,
  [9.02, 38.772],
  [9.025, 38.777],
  DRIVER,
];

const base = {
  hasPickup: true,
  hasDropoff: true,
  pickup: PICKUP,
  dropoff: DROPOFF,
  driver: DRIVER,
};

const input = (overrides: Partial<RouteGeometryInput> = {}): RouteGeometryInput => ({
  polyline: [],
  ...base,
  hasDriverGps: true,
  ...overrides,
});

const green = (lines: ReturnType<typeof buildRouteLines>) =>
  lines.filter((l) => l.color === ROUTE_COLORS.traversed);
const blue = (lines: ReturnType<typeof buildRouteLines>) =>
  lines.filter((l) => l.color === ROUTE_COLORS.remaining);

describe('buildRouteLines', () => {
  it('draws nothing when either endpoint is unknown', () => {
    expect(buildRouteLines(input({ hasPickup: false }))).toEqual([]);
    expect(buildRouteLines(input({ hasDropoff: false }))).toEqual([]);
  });

  describe('remaining route', () => {
    it('uses OSRM geometry when the source says so', () => {
      const lines = buildRouteLines(input({ polyline: ROAD_ROUTE, source: 'osrm_driving' }));
      expect(blue(lines)).toHaveLength(1);
      expect(blue(lines)[0].points).toEqual(ROAD_ROUTE);
      expect(blue(lines)[0].dashArray).toBeUndefined();
    });

    it('treats a haversine fallback as an approximation, even though it has two points', () => {
      // The old bug: `polyline.length > 1` alone made the straight fallback
      // look like real road geometry.
      const lines = buildRouteLines(
        input({ polyline: [PICKUP, DROPOFF], source: 'haversine_fallback', hasDriverGps: false }),
      );
      expect(blue(lines)).toHaveLength(1);
      expect(blue(lines)[0].dashArray).toBeTruthy();
      expect(blue(lines)[0].points).toEqual([PICKUP, DROPOFF]);
    });

    it('draws an approximated driver -> dropoff leg when the driver position is known', () => {
      const lines = buildRouteLines(input({ source: 'haversine_fallback' }));
      expect(blue(lines)[0].points).toEqual([DRIVER, DROPOFF]);
      expect(blue(lines)[0].dashArray).toBeTruthy();
    });

    it('ignores a single-point road polyline as degenerate', () => {
      const lines = buildRouteLines(input({ polyline: [PICKUP], source: 'osrm_driving' }));
      expect(blue(lines)[0].dashArray).toBeTruthy();
      expect(blue(lines)[0].points).not.toEqual([PICKUP]);
    });
  });

  describe('traversed leg (pickup -> driver)', () => {
    // This is the regression that produced the straight duplicate line: with a
    // live driver position AND a valid road route, the old code drew a
    // straight pickup -> driver line on top of the real road polyline.
    it('never draws a straight pickup -> driver line, even with a live driver position', () => {
      const lines = buildRouteLines(input({ polyline: ROAD_ROUTE, source: 'osrm_driving' }));
      expect(lines).toHaveLength(1);
      expect(green(lines)).toHaveLength(0);
      expect(lines.some((l) => l.points.length === 2 && l.color === ROUTE_COLORS.traversed)).toBe(false);
    });

    it('draws the traversed leg from server geometry when provided', () => {
      const lines = buildRouteLines(
        input({
          polyline: ROAD_ROUTE,
          source: 'osrm_driving',
          traversedPolyline: CURVED_TRAVERSED,
          traversedSource: 'osrm_driving',
        }),
      );
      expect(green(lines)).toHaveLength(1);
      expect(green(lines)[0].points).toEqual(CURVED_TRAVERSED);
      expect(green(lines)[0].dashArray).toBeUndefined();
    });

    it('keeps an approximated traversed leg dashed', () => {
      const lines = buildRouteLines(
        input({
          polyline: ROAD_ROUTE,
          source: 'osrm_driving',
          traversedPolyline: [PICKUP, DRIVER],
          traversedSource: 'haversine_fallback',
        }),
      );
      expect(green(lines)).toHaveLength(1);
      expect(green(lines)[0].dashArray).toBeTruthy();
    });

    it('draws nothing before pickup, when the server omits the geometry', () => {
      const lines = buildRouteLines(
        input({
          polyline: [PICKUP, [9.03, 38.76], DROPOFF],
          source: 'osrm_driving',
          traversedPolyline: undefined,
        }),
      );
      expect(green(lines)).toHaveLength(0);
    });

    it('ignores a degenerate single-point traversed polyline', () => {
      const lines = buildRouteLines(
        input({
          polyline: ROAD_ROUTE,
          source: 'osrm_driving',
          traversedPolyline: [PICKUP],
          traversedSource: 'osrm_driving',
        }),
      );
      expect(green(lines)).toHaveLength(0);
    });

    it('still renders the traversed leg when road geometry is unavailable', () => {
      const lines = buildRouteLines(
        input({
          polyline: [DRIVER, DROPOFF],
          source: 'haversine_fallback',
          traversedPolyline: CURVED_TRAVERSED,
          traversedSource: 'osrm_driving',
        }),
      );
      expect(blue(lines)).toHaveLength(1);
      expect(green(lines)).toHaveLength(1);
    });
  });
});
