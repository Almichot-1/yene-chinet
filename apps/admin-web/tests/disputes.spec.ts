import { test, expect, Page } from '@playwright/test';

const DRIVER = { id: 'driver-1', fullName: 'Dawit Bekele', phone: '0911000001', email: 'dawit@yenechinet.et' };
const CUSTOMER = { id: 'customer-1', fullName: 'Sara Girma', phone: '0922000002', email: 'sara@yenechinet.et' };

type MockDisputeRow = {
  status: string;
  openedByRole: string | null;
  [key: string]: unknown;
};

type DisputeOverrides = Record<string, unknown>;

function makeDispute(overrides: DisputeOverrides = {}): MockDisputeRow {
  return {
    id: 'dispute-11111111-1111-1111-1111-111111111111',
    tripId: 'trip-1',
    driverId: DRIVER.id,
    customerId: CUSTOMER.id,
    openedById: null,
    openedByRole: null,
    reason: 'payment',
    description: null,
    status: 'OPEN',
    resolutionNotes: null,
    resolvedAt: null,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
    trip: null,
    driver: DRIVER,
    customer: CUSTOMER,
    openedBy: null,
    ...overrides,
  };
}

/**
 * Signs in via localStorage only. `initialize()` in the auth store reads
 * localStorage and makes no API call, so these tests need no live backend.
 */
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

async function mockDisputes(page: Page, disputes: MockDisputeRow[]) {
  // Everything else (name lookups via /admin/users/:id, overview, ...) is stubbed so no
  // request reaches a real backend: a 401 would clear the seeded token.
  await page.route('**/api/v1/**', (route) =>
    route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { code: 'NOT_FOUND', message: 'stub' } }) }),
  );
  await page.route('**/api/v1/admin/disputes**', async (route) => {
    const url = new URL(route.request().url());
    const status = url.searchParams.get('status');
    const complainant = url.searchParams.get('complainant');

    let rows = disputes;
    if (status) rows = rows.filter((d) => d.status === status);
    if (complainant === 'DRIVER') rows = rows.filter((d) => d.openedByRole === 'DRIVER');
    if (complainant === 'CUSTOMER') rows = rows.filter((d) => d.openedByRole === 'CUSTOMER');

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: rows,
        meta: { page: 1, limit: 10, total: rows.length, totalPages: 1 },
      }),
    });
  });
}

async function gotoDisputes(page: Page, disputes: MockDisputeRow[]) {
  await seedAuth(page);
  await mockDisputes(page, disputes);
  await page.goto('/disputes');
  await expect(page.getByRole('heading', { name: /Dispute Resolution Center/i })).toBeVisible();
}

async function openFirstDetails(page: Page) {
  await page.getByRole('button', { name: 'Details' }).first().click();
  await expect(page.getByText(/Dispute Case/i)).toBeVisible();
  return page.getByRole('dialog');
}

test.describe('Dispute complainant attribution (mocked)', () => {
  test('legacy dispute with no attribution renders Unknown, never Customer', async ({ page }) => {
    await gotoDisputes(page, [makeDispute()]);

    const row = page.getByRole('row').nth(1);
    await expect(row.getByText('Unknown').first()).toBeVisible();
    await expect(row.getByText('Customer')).toHaveCount(0);

    const dlg = await openFirstDetails(page);
    await expect(dlg.getByText('Reported By', { exact: true })).toBeVisible();
    await expect(dlg.getByText('Trip Participants')).toBeVisible();
    // The regression this suite exists to prevent.
    await expect(dlg.getByText('Reported By (Customer)')).toHaveCount(0);
  });

  test('driver-filed dispute shows the driver as complainant', async ({ page }) => {
    await gotoDisputes(page, [
      makeDispute({
        openedById: DRIVER.id,
        openedByRole: 'DRIVER',
        openedBy: DRIVER,
        reason: 'service',
        description: 'Customer was not at the pickup point.',
      }),
    ]);

    await expect(page.getByRole('row').nth(1).getByText('Driver')).toBeVisible();

    const dlg = await openFirstDetails(page);
    await expect(dlg.getByText('Reported By (Driver)')).toBeVisible();
    await expect(dlg.getByText('Trip Participants')).toBeVisible();
    // Both parties stay reachable for context; the complainant appears twice,
    // so count rather than assert a single unique match.
    await expect(dlg.getByText('Dawit Bekele')).toHaveCount(2);
    await expect(dlg.getByText('Sara Girma')).toHaveCount(1);
    // A service complaint is against the other party, not the platform.
    await expect(dlg.getByText('Responsible Party')).toHaveCount(0);
  });

  test('customer-filed dispute shows the customer as complainant', async ({ page }) => {
    await gotoDisputes(page, [
      makeDispute({ openedById: CUSTOMER.id, openedByRole: 'CUSTOMER', openedBy: CUSTOMER }),
    ]);

    const dlg = await openFirstDetails(page);
    await expect(dlg.getByText('Reported By (Customer)')).toBeVisible();
    await expect(dlg.getByText('Trip Participants')).toBeVisible();
    // The complainant appears in both the reporter card and the party list.
    await expect(dlg.getByText('Sara Girma')).toHaveCount(2);
    await expect(dlg.getByText('Dawit Bekele')).toHaveCount(1);
    // A customer claiming a payment problem is still a claim about the driver.
    await expect(dlg.getByText('Responsible Party')).toHaveCount(0);
  });

  test('driver-filed payment claim attributes the debt to the platform', async ({ page }) => {
    // The reported bug: a driver disputing unpaid fare showed the customer as
    // "Respondent", sending the admin after someone who does not owe the money.
    await gotoDisputes(page, [
      makeDispute({
        openedById: DRIVER.id,
        openedByRole: 'DRIVER',
        openedBy: DRIVER,
        reason: 'payment',
        description: 'Completed the trip but the fare was never credited.',
      }),
    ]);

    const dlg = await openFirstDetails(page);
    await expect(dlg.getByText('Reported By (Driver)')).toBeVisible();
    await expect(dlg.getByText('Responsible Party')).toBeVisible();
    await expect(dlg.getByText('YENE-CHINET Platform')).toBeVisible();

    // The customer stays listed as a trip party, but is never named respondent.
    await expect(dlg.getByText('Trip Participants')).toBeVisible();
    await expect(dlg.getByText('Sara Girma')).toHaveCount(1);
    await expect(dlg.getByText(/Respondent/)).toHaveCount(0);
    await expect(dlg.getByText(/Complainant/)).toHaveCount(0);
  });

  test('legacy packed reason text is shown verbatim', async ({ page }) => {
    await gotoDisputes(page, [
      makeDispute({ reason: 'Payment: goods were crushed on arrival' }),
    ]);

    await expect(page.getByText('Payment: goods were crushed on arrival')).toBeVisible();
  });

  test('description is displayed as the detailed claim', async ({ page }) => {
    await gotoDisputes(page, [
      makeDispute({
        reason: 'damage',
        description: 'Two crates were water damaged.',
      }),
    ]);

    const dlg = await openFirstDetails(page);
    await expect(dlg.getByText('Claim Category')).toBeVisible();
    await expect(dlg.getByText('Damaged Cargo')).toBeVisible();
    await expect(dlg.getByText('Detailed Claim')).toBeVisible();
    await expect(dlg.getByText('Two crates were water damaged.')).toBeVisible();
  });

  test('complainant filter is sent to the API and narrows the table', async ({ page }) => {
    await gotoDisputes(page, [
      makeDispute({ id: 'd-driver', openedById: DRIVER.id, openedByRole: 'DRIVER', openedBy: DRIVER }),
      makeDispute({ id: 'd-customer', openedById: CUSTOMER.id, openedByRole: 'CUSTOMER', openedBy: CUSTOMER }),
    ]);

    await expect(page.getByRole('row')).toHaveCount(3);

    const requests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/admin/disputes')) requests.push(req.url());
    });

    await page.getByLabel('Filter by complainant').selectOption('driver');

    await expect(page.getByRole('row')).toHaveCount(2);
    await expect
      .poll(() => requests.some((u) => u.includes('complainant=DRIVER')))
      .toBe(true);
  });
});

test.describe('Screen 6: Dispute Resolution Center (live)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type="email"]', 'admin@yenechinet.local');
    await page.fill('input[type="password"]', 'ChangeMe123!');
    await page.click('button:has-text("Sign In to Dashboard")');
    await expect(page).toHaveURL('/');
    await page.goto('/disputes');
  });

  test('should render dispute tickets table', async ({ page }) => {
    await expect(page.getByRole('heading', { name: /Dispute Resolution Center/i })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Dispute ID/i })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Opened By/i })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Customer/i })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Claim Reason/i })).toBeVisible();
  });

  test('should open dispute detail modal', async ({ page }) => {
    const detailsBtn = page.getByRole('button', { name: 'Details' }).first();
    if (await detailsBtn.isVisible()) {
      await detailsBtn.click();
      await expect(page.getByText(/Dispute Case/i)).toBeVisible();
      // Attribution may be unknown on legacy tickets, so accept either framing.
      await expect(page.getByText(/Reported By/)).toBeVisible();
      await page.getByRole('button', { name: 'Close' }).first().click();
    }
  });
});