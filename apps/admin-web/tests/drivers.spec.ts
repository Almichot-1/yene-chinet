import { test, expect } from '@playwright/test';

test.describe('Screen 3: Driver & Fleet Operations', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type="email"]', 'admin@yenechinet.local');
    await page.fill('input[type="password"]', 'ChangeMe123!');
    await page.click('button:has-text("Sign In to Dashboard")');
    await expect(page).toHaveURL('/');
    await page.goto('/drivers');
  });

  test('should render driver roster table and vehicle fleet tab', async ({ page }) => {
    await expect(page.getByRole('heading', { name: /Driver & Fleet Operations/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Driver Roster/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Vehicle Fleet/i })).toBeVisible();

    // Table column headers
    await expect(page.getByRole('columnheader', { name: 'Driver' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'KYC Status' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Matching Eligible' })).toBeVisible();
  });

  test('should open driver stats analytics modal', async ({ page }) => {
    const statsBtn = page.getByRole('button', { name: 'Stats' }).first();
    if (await statsBtn.isVisible()) {
      await statsBtn.click();
      await expect(page.getByText('Driver Performance Analytics')).toBeVisible();
      await expect(page.getByText('Rating Average')).toBeVisible();
      await expect(page.getByText('Completed Trips')).toBeVisible();
      await page.getByRole('button', { name: 'Close' }).first().click();
    }
  });

  test('should open driver controls modal', async ({ page }) => {
    const controlsBtn = page.getByRole('button', { name: 'Controls' }).first();
    if (await controlsBtn.isVisible()) {
      await controlsBtn.click();
      await expect(page.getByText('Driver Dispatch & Penalty Controls')).toBeVisible();
      await expect(page.getByText('Matching Engine Eligibility')).toBeVisible();
      await page.getByRole('button', { name: 'Cancel' }).click();
    }
  });

  test('should switch to Vehicle Fleet and view vehicles', async ({ page }) => {
    await page.getByRole('button', { name: /Vehicle Fleet/i }).click();
    await expect(page.getByText('Fleet Vehicle Register')).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Plate/i })).toBeVisible();
  });
});
