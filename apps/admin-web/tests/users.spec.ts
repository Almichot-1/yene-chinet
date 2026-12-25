import { test, expect } from '@playwright/test';

test.describe('Screen 2: User & Organization Management', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type="email"]', 'admin@yenechinet.local');
    await page.fill('input[type="password"]', 'ChangeMe123!');
    await page.click('button:has-text("Sign In to Dashboard")');
    await expect(page).toHaveURL('/');
    await page.goto('/users');
  });

  test('should render user directory with search and filters', async ({ page }) => {
    await expect(page.getByRole('heading', { name: /User & Organization Management/i })).toBeVisible();
    await expect(page.getByPlaceholder(/Search by name, phone/i)).toBeVisible();

    // Verify user table headers
    await expect(page.getByRole('columnheader', { name: 'User' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Role' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Status' })).toBeVisible();
  });

  test('should switch between tabs: Users, Organizations, Companies', async ({ page }) => {
    // Switch to Organizations
    await page.getByRole('button', { name: /Fleet Organizations/i }).click();
    await expect(page.getByText('Fleet Organizations & Carrier Companies')).toBeVisible();

    // Switch to Companies
    await page.getByRole('button', { name: /Enterprise Companies/i }).click();
    await expect(page.getByText('Enterprise Client Profiles')).toBeVisible();

    // Switch back to Users
    await page.getByRole('button', { name: /User Directory/i }).click();
    await expect(page.getByPlaceholder(/Search by name, phone/i)).toBeVisible();
  });

  test('should open user detail modal on clicking View button', async ({ page }) => {
    const viewBtn = page.getByRole('button', { name: 'View' }).first();
    if (await viewBtn.isVisible()) {
      await viewBtn.click();
      await expect(page.getByText('User Profile Details')).toBeVisible();
      await page.getByRole('button', { name: 'Close' }).first().click();
    }
  });

  test('should open status switcher modal on clicking Suspend/Activate', async ({ page }) => {
    const actionBtn = page.getByRole('button', { name: /Suspend|Activate/i }).first();
    if (await actionBtn.isVisible()) {
      await actionBtn.click();
      await expect(page.getByText('Update Account Status')).toBeVisible();
      await page.getByRole('button', { name: 'Cancel' }).click();
    }
  });
});
