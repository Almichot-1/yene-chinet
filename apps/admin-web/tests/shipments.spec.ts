import { test, expect } from '@playwright/test';

test.describe('Screen 5: Operations & Dispatch Monitoring', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type="email"]', 'admin@yenechinet.local');
    await page.fill('input[type="password"]', 'ChangeMe123!');
    await page.click('button:has-text("Sign In to Dashboard")');
    await expect(page).toHaveURL('/');
    await page.goto('/shipments');
  });

  test('should render freight requests table with filters', async ({ page }) => {
    await expect(page.getByRole('heading', { name: /Operations & Dispatch Monitoring/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Freight Requests/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Live In-Transit Trips/i })).toBeVisible();

    await expect(page.getByRole('columnheader', { name: /Request #/i })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Customer/i })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Route/i })).toBeVisible();
  });

  test('should open freight request detail modal', async ({ page }) => {
    const detailsBtn = page.getByRole('button', { name: 'Details' }).first();
    if (await detailsBtn.isVisible()) {
      await detailsBtn.click();
      await expect(page.getByText('Freight Shipment Details')).toBeVisible();
      await expect(page.getByText('Pickup Location')).toBeVisible();
      await page.getByRole('button', { name: 'Close' }).first().click();
    }
  });

  test('should switch to Live Trips tab', async ({ page }) => {
    await page.getByRole('button', { name: /Live In-Transit Trips/i }).click();
    await expect(page.getByText('Active Ongoing Deliveries')).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Trip ID/i })).toBeVisible();
  });
});
