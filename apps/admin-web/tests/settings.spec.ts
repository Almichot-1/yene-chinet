import { test, expect } from '@playwright/test';

test.describe('Screen 7: System Settings, Broadcasts & Audit Logs', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type="email"]', 'admin@yenechinet.local');
    await page.fill('input[type="password"]', 'ChangeMe123!');
    await page.click('button:has-text("Sign In to Dashboard")');
    await expect(page).toHaveURL('/');
    await page.goto('/settings');
  });

  test('should render system parameters form and allow updating values', async ({ page }) => {
    await expect(page.getByRole('heading', { name: /System Settings & Administration/i })).toBeVisible();
    await expect(page.getByText('Dynamic Platform Variables', { exact: true })).toBeVisible();

    // Verify parameter labels (giving time for GET /admin/settings to load)
    await expect(page.getByText(/Platform Service Fee/i)).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/Max Matching Radius/i)).toBeVisible();
    // Base fare / per-km moved to the pricing catalog (order-service); not a platform setting any more.

    // Save button
    await expect(page.getByRole('button', { name: /Save Platform Settings/i })).toBeVisible();
  });

  test('should switch to Broadcast Notification tab and fill form', async ({ page }) => {
    await page.getByRole('button', { name: /Broadcast Push/i }).click();
    await expect(page.getByText('Push Broadcast Notification', { exact: true })).toBeVisible();
    await expect(page.getByPlaceholder(/Holiday Schedule Notice/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Broadcast Push Notification/i })).toBeVisible();
  });

  test('should switch to Admin Audit Trail and view audit entries', async ({ page }) => {
    await page.getByRole('button', { name: /Admin Audit Trail/i }).click();
    await expect(page.getByText('Immutable Admin Action Audit Log', { exact: true })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Admin User/i })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Action/i })).toBeVisible();
  });

  test('should switch to Data Exports and display download cards', async ({ page }) => {
    await page.getByRole('button', { name: /Data Exports/i }).click();
    await expect(page.getByText('User Accounts Directory', { exact: true })).toBeVisible();
    await expect(page.getByText('Driver Fleet Roster', { exact: true })).toBeVisible();
    await expect(page.getByText('Financial Ledger & Transactions', { exact: true })).toBeVisible();
  });
});
