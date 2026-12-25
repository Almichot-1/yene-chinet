import { test, expect } from '@playwright/test';

test.describe('App Layout Navigation & Session', () => {
  test.beforeEach(async ({ page }) => {
    // Go to login page first to authenticate
    await page.goto('/login');
    await page.fill('input[type="email"]', 'admin@yenechinet.local');
    await page.fill('input[type="password"]', 'ChangeMe123!');
    await page.click('button:has-text("Sign In to Dashboard")');
    // Redirects to overview
    await expect(page).toHaveURL('/');
  });

  test('should render sidebar with brand and navigation items', async ({ page }) => {
    await expect(page.getByText('Yene Chinet').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Overview' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Users & Orgs' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Drivers & Fleet' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'KYC Hub' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Operations & Trips' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Financial Control' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Dispute Center' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Settings & Audit' })).toBeVisible();
  });

  test('should navigate between different sections when clicking links', async ({ page }) => {
    // Navigate to Users
    await page.getByRole('link', { name: 'Users & Orgs' }).click();
    await expect(page).toHaveURL(/\/users/);
    await expect(page.getByRole('heading', { name: /User & Organization/i })).toBeVisible();

    // Navigate to Drivers
    await page.getByRole('link', { name: 'Drivers & Fleet' }).click();
    await expect(page).toHaveURL(/\/drivers/);
    await expect(page.getByRole('heading', { name: /Driver & Fleet Operations/i })).toBeVisible();

    // Navigate to Verification
    await page.getByRole('link', { name: 'KYC Hub' }).click();
    await expect(page).toHaveURL(/\/verification/);
    await expect(page.getByRole('heading', { name: /KYC & Document/i })).toBeVisible();

    // Navigate to Shipments
    await page.getByRole('link', { name: 'Operations & Trips' }).click();
    await expect(page).toHaveURL(/\/shipments/);
    await expect(page.getByRole('heading', { name: /Operations & Dispatch/i })).toBeVisible();

    // Navigate to Finance
    await page.getByRole('link', { name: 'Financial Control' }).click();
    await expect(page).toHaveURL(/\/finance/);
    await expect(page.getByRole('heading', { name: /Financial Control/i })).toBeVisible();

    // Navigate to Disputes
    await page.getByRole('link', { name: 'Dispute Center' }).click();
    await expect(page).toHaveURL(/\/disputes/);
    await expect(page.getByRole('heading', { name: /Dispute Resolution/i })).toBeVisible();

    // Navigate to Settings
    await page.getByRole('link', { name: 'Settings & Audit' }).click();
    await expect(page).toHaveURL(/\/settings/);
    await expect(page.getByRole('heading', { name: /System Settings/i })).toBeVisible();
  });

  test('should toggle dark/light theme', async ({ page }) => {
    const themeToggle = page.getByTitle('Toggle theme');
    await expect(themeToggle).toBeVisible();
    await themeToggle.click();
    // Verify html tag class toggle
    await expect(page.locator('html')).toHaveClass(/dark/);
  });
});
