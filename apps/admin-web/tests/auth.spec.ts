import { test, expect } from '@playwright/test';

test.describe('Admin Authentication & RBAC Flow', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.goto('/login');
  });

  test('should successfully log in with valid admin credentials', async ({ page }) => {
    await expect(page.getByText('Yene Chinet Admin')).toBeVisible();

    await page.fill('input[type="email"]', 'admin@yenechinet.local');
    await page.fill('input[type="password"]', 'ChangeMe123!');
    await page.click('button:has-text("Sign In to Dashboard")');

    // Should redirect to Dashboard
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('heading', { name: /Operations Overview/i })).toBeVisible();
  });

  test('should display error message on invalid credentials', async ({ page }) => {
    await page.fill('input[type="email"]', 'admin@yenechinet.local');
    await page.fill('input[type="password"]', 'WrongPassword123!');
    await page.click('button:has-text("Sign In to Dashboard")');

    // Error banner should appear
    await expect(page.getByText(/Invalid/i)).toBeVisible();
    await expect(page).toHaveURL('/login');
  });

  test('should redirect unauthenticated users away from protected routes', async ({ page }) => {
    await page.goto('/users');
    // Should be redirected to /login
    await expect(page).toHaveURL(/\/login/);
  });

  test('should log out admin and return to login screen', async ({ page }) => {
    await page.locator('input[type="email"]').fill('admin@yenechinet.local');
    await page.locator('input[type="password"]').fill('ChangeMe123!');
    await page.click('button:has-text("Sign In to Dashboard")');
    await expect(page).toHaveURL('/', { timeout: 15000 });

    // Click profile dropdown and logout
    await page.getByRole('button', { name: /System Admin|admin@yenechinet.local|Administrator/i }).first().click();
    await page.getByText('Sign Out').click();

    await expect(page).toHaveURL('/login');
  });

  test('should toggle password visibility when clicking eye icon', async ({ page }) => {
    const passwordInput = page.locator('input[autoComplete="current-password"]');
    await expect(passwordInput).toHaveAttribute('type', 'password');

    const toggleButton = page.getByRole('button', { name: /Show password|Hide password/i });
    await expect(toggleButton).toBeVisible();

    // Click to show password
    await toggleButton.click();
    await expect(passwordInput).toHaveAttribute('type', 'text');

    // Click to hide password
    await toggleButton.click();
    await expect(passwordInput).toHaveAttribute('type', 'password');
  });
});
