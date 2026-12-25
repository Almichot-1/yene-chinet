import { test, expect } from '@playwright/test';

// Live-backend spec: needs the docker compose stack (gateway + identity + supply + admin services)
// and the local seed admin from services/identity-service/compose.env.
test.describe('Screen 4: KYC Verification Hub (KYC cases)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type="email"]', 'admin@yenechinet.local');
    await page.fill('input[type="password"]', 'ChangeMe123!');
    await page.click('button:has-text("Sign In to Dashboard")');
    await expect(page).toHaveURL('/');
    await page.goto('/verification');
  });

  test('should render KYC Hub tabs and case table', async ({ page }) => {
    await expect(page.getByRole('heading', { name: /KYC & Document Verification Hub/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Driver & Agent Identity/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Vehicle Registration & Insurance/i })).toBeVisible();

    await expect(page.getByRole('columnheader', { name: /Applicant/i })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Case Type/i })).toBeVisible();
  });

  test('should change the case status filter without errors', async ({ page }) => {
    const select = page.locator('select').first();
    for (const value of ['all', 'APPROVED', 'REJECTED', 'INFO_REQUESTED', 'OPEN']) {
      await select.selectOption(value);
      await expect(page.getByRole('columnheader', { name: /Case Type/i })).toBeVisible();
    }
  });

  test('should switch to the vehicle tab and change filter', async ({ page }) => {
    await page.getByRole('button', { name: /Vehicle Registration & Insurance/i }).click();
    await expect(page.getByText('Vehicle & Organization KYC Queue')).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Owner \/ Vehicle/i })).toBeVisible();

    const select = page.locator('select').first();
    await select.selectOption('all');
    await expect(page.getByRole('columnheader', { name: /Case Type/i })).toBeVisible();
    await select.selectOption('UNDER_REVIEW');
    await expect(page.getByRole('columnheader', { name: /Last Decision/i })).toBeVisible();
  });
});
