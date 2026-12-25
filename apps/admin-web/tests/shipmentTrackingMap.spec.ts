import { test, expect, Page } from '@playwright/test';

const PICKUP = { latitude: 9.015, longitude: 38.765 };
const DRIVER = { latitude: 9.03, longitude: 38.78 };
const DROPOFF = { latitude: 9.05, longitude: 38.73 };

const TRIP_ID = 'trip-22222222-2222-2222-2222-222222222222';

type RoutePayload = Record<string, unknown>;

/** trip-service trip view (wire shape); the admin app adapts it for the tracking modal. */
const TRIP = {
  id: TRIP_ID,
  orderId: 'fr-33333333-3333-3333-3333-333333333333',
  requestNo: 'REQ-1001',
  status: 'IN_TRANSIT',
  driverId: 'driver-1',
  driverName: 'Dawit Bekele',
  vehicleId: 'vehicle-1',
  pickup: { addressLine1: 'Bole', city: 'Addis Ababa' },
  dropoff: { addressLine1: 'Merkato', city: 'Addis Ababa' },
  pickupLat: PICKUP.latitude,
  pickupLng: PICKUP.longitude,
  dropoffLat: DROPOFF.latitude,
  dropoffLng: DROPOFF.longitude,
  createdAt: '2026-10-01T08:00:00.000Z',
  updatedAt: '2026-10-01T08:00:00.000Z',
};

/**
 * A realistically winding road path. Leaflet simplifies polylines when zoomed
 * out, so short fixtures get collapsed to a straight line and would make the
 * geometry assertions meaningless.
 */
function wigglyPath(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number },
  steps = 16,
): [number, number][] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const lat = from.latitude + (to.latitude - from.latitude) * t;
    const lng =
      from.longitude + (to.longitude - from.longitude) * t + Math.sin(t * Math.PI * 3) * 0.004;
    return [Number(lat.toFixed(6)), Number(lng.toFixed(6))];
  });
}

const CURVED_TRAVERSED = wigglyPath(PICKUP, DRIVER);
const ROAD_ROUTE = wigglyPath(DRIVER, DROPOFF);
const STRAIGHT_PICKUP_TO_DROPOFF: [number, number][] = [
  [PICKUP.latitude, PICKUP.longitude],
  [DROPOFF.latitude, DROPOFF.longitude],
];

async function seedAuth(page: Page) {
  await page.addInitScript(
    ([token, user]) => {
      localStorage.setItem('admin_access_token', token as string);
      localStorage.setItem('admin_refresh_token', 'refresh-token');
      localStorage.setItem('admin_user', user as string);
    },
    ['mock-admin-token', JSON.stringify({ id: 'admin-1', fullName: 'Admin', role: 'ADMIN' })] as const,
  );
}

async function stubApi(page: Page, route: RoutePayload) {
  // Registered first so the specific routes below take precedence. Anything the
  // page fetches that we do not care about must not reach the real backend: a
  // 401 would clear the seeded token and bounce the run back to /login.
  await page.route('**/api/v1/**', (r) =>
    r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: [],
        meta: { page: 1, limit: 10, total: 0, totalPages: 1 },
      }),
    }),
  );

  await page.route('**/api/v1/trips/*/route**', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: route }) }),
  );

  await page.route('**/api/v1/admin/trips**', (r) => {
    // List and single-trip share a prefix; the modal needs the bare object,
    // the table needs the paginated array.
    const { pathname } = new URL(r.request().url());
    const isDetail = /\/admin\/trips\/[^/]+$/.test(pathname);
    return r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        isDetail
          ? { success: true, data: TRIP }
          : { success: true, data: [TRIP], meta: { page: 1, limit: 10, total: 1, totalPages: 1 } },
      ),
    });
  });
}

async function openTrackingModal(page: Page, route: RoutePayload) {
  await seedAuth(page);
  await stubApi(page, route);
  await page.goto('/shipments');
  await page.getByRole('button', { name: /Trips/i }).click();
  await page.getByRole('button', { name: 'Track' }).first().click();
  await expect(page.getByText(/Close Tracking/i)).toBeVisible();
  await expect(page.locator('.leaflet-container')).toBeVisible();
  // Leaflet builds the overlay on the next frame after the route resolves.
  await page.waitForTimeout(400);
}

const greenPaths = (page: Page) => page.locator('.leaflet-overlay-pane path[stroke="#10b981"]');
const bluePaths = (page: Page) => page.locator('.leaflet-overlay-pane path[stroke="#3b82f6"]');

const segmentCount = async (locator: ReturnType<typeof greenPaths>) => {
  const d = (await locator.first().getAttribute('d')) ?? '';
  return (d.match(/L/g) ?? []).length;
};

test.describe('Shipment tracking map route geometry (Phase 4)', () => {
  test('draws the traversed leg along road geometry, not a straight line', async ({ page }) => {
    await openTrackingModal(page, {
      polyline: ROAD_ROUTE,
      distanceKm: 6.1,
      durationMin: 14,
      source: 'osrm_driving',
      traversedPolyline: CURVED_TRAVERSED,
      traversedSource: 'osrm_driving',
    });

    await expect(greenPaths(page)).toHaveCount(1);
    // A straight 2-point line collapses to a single L segment.
    expect(await segmentCount(greenPaths(page))).toBeGreaterThan(3);
  });

  test('draws no traversed line at all before pickup', async ({ page }) => {
    await openTrackingModal(page, {
      polyline: STRAIGHT_PICKUP_TO_DROPOFF,
      distanceKm: 6.1,
      durationMin: 14,
      source: 'osrm_driving',
    });

    // Nothing has been driven yet, so a green "traversed" line would be a lie.
    await expect(greenPaths(page)).toHaveCount(0);
  });

  test('does not draw a straight pickup-to-driver line beside a real road route', async ({ page }) => {
    await openTrackingModal(page, {
      polyline: ROAD_ROUTE,
      distanceKm: 6.1,
      durationMin: 14,
      source: 'osrm_driving',
      // Approximate traversed leg: still only one line, and it must stay dashed.
      traversedPolyline: [
        [PICKUP.latitude, PICKUP.longitude],
        [DRIVER.latitude, DRIVER.longitude],
      ],
      traversedSource: 'haversine_fallback',
    });

    await expect(greenPaths(page)).toHaveCount(1);
    expect(await segmentCount(greenPaths(page))).toBe(1);
    await expect(greenPaths(page).first()).toHaveAttribute('stroke-dasharray', /.+/);
  });

  test('treats a haversine fallback route as approximate, not as road geometry', async ({ page }) => {
    await openTrackingModal(page, {
      polyline: STRAIGHT_PICKUP_TO_DROPOFF,
      distanceKm: 6.1,
      durationMin: 14,
      source: 'haversine_fallback',
    });

    const blue = bluePaths(page);
    await expect(blue).toHaveCount(1);
    // The fallback must stay visually marked as an estimate.
    await expect(blue.first()).toHaveAttribute('stroke-dasharray', /.+/);
    expect(await segmentCount(blue)).toBe(1);
  });

  test('draws a solid road polyline with no dash when OSRM is authoritative', async ({ page }) => {
    await openTrackingModal(page, {
      polyline: ROAD_ROUTE,
      distanceKm: 6.1,
      durationMin: 14,
      source: 'osrm_driving',
    });

    const blue = bluePaths(page);
    await expect(blue).toHaveCount(1);
    expect(await segmentCount(blue)).toBeGreaterThan(3);
    await expect(blue.first()).not.toHaveAttribute('stroke-dasharray', /.+/);
  });

  test('ignores a degenerate single-point traversed polyline', async ({ page }) => {
    await openTrackingModal(page, {
      polyline: ROAD_ROUTE,
      distanceKm: 6.1,
      durationMin: 14,
      source: 'osrm_driving',
      traversedPolyline: [[PICKUP.latitude, PICKUP.longitude]],
      traversedSource: 'osrm_driving',
    });

    await expect(greenPaths(page)).toHaveCount(0);
  });
});