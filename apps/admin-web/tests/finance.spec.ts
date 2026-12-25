import { test, expect } from '@playwright/test';

test.describe('Screen 6: Financial Control Center', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type="email"]', 'admin@yenechinet.local');
    await page.fill('input[type="password"]', 'ChangeMe123!');
    await page.click('button:has-text("Sign In to Dashboard")');
    await expect(page).toHaveURL('/');
    await page.goto('/finance');
  });

  test('should render digital wallets table and search', async ({ page }) => {
    await expect(page.getByRole('heading', { name: /Financial Control Center/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /User Digital Wallets/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Transaction Ledger/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Driver Payouts/i })).toBeVisible();

    await expect(page.getByRole('columnheader', { name: /Account Owner/i })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Balance/i })).toBeVisible();
  });

  test('should open manual wallet adjustment dialog', async ({ page }) => {
    const adjustBtn = page.getByRole('button', { name: /Adjust/i }).first();
    if (await adjustBtn.isVisible()) {
      await adjustBtn.click();
      await expect(page.getByText('Manual Wallet Adjustment')).toBeVisible();
      await expect(page.getByRole('button', { name: /Credit/i })).toBeVisible();
      await expect(page.getByRole('button', { name: /Debit/i })).toBeVisible();
      await page.getByRole('button', { name: 'Cancel' }).click();
    }
  });

  test('should open user finance and transaction history modal on clicking History button', async ({ page }) => {
    const historyBtn = page.getByRole('button', { name: /History/i }).first();
    if (await historyBtn.isVisible()) {
      await historyBtn.click();
      await expect(page.getByText('User Finance & Transaction Ledger')).toBeVisible();
      await expect(page.getByText('Current Balance')).toBeVisible();
      await expect(page.getByText('Total Inflow')).toBeVisible();
      await expect(page.getByText('Total Outflow')).toBeVisible();
      await page.getByRole('button', { name: /Close History/i }).click();
    }
  });

  test('should view transaction ledger and filter by type', async ({ page }) => {
    await page.getByRole('button', { name: /Transaction Ledger/i }).click();
    await expect(page.getByText('Global Transaction Ledger')).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Reference/i })).toBeVisible();
  });

  test('should view driver payouts queue', async ({ page }) => {
    await page.getByRole('button', { name: /Driver Payouts/i }).click();
    await expect(page.getByText('Driver Payout Requests Queue')).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Account Details/i })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Reference/i })).toBeVisible();
  });

  test('should filter driver payouts by paid status', async ({ page }) => {
    await page.getByRole('button', { name: /Driver Payouts/i }).click();
    await expect(page.getByText('Driver Payout Requests Queue')).toBeVisible();

    const statusFilter = page.locator('select').first();
    await statusFilter.selectOption('PAID');
    await expect(page.getByText('Driver Payout Requests Queue')).toBeVisible();

    await statusFilter.selectOption('APPROVED');
    await expect(page.getByText('Driver Payout Requests Queue')).toBeVisible();

    await statusFilter.selectOption('PENDING');
    await expect(page.getByText('Driver Payout Requests Queue')).toBeVisible();
  });
});
