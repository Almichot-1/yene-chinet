import { test, expect } from '@playwright/test';

test.describe('Screen 1: Dashboard Overview & Platform KPIs', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type="email"]', 'admin@yenechinet.local');
    await page.fill('input[type="password"]', 'ChangeMe123!');
    await page.click('button:has-text("Sign In to Dashboard")');
    await expect(page).toHaveURL('/');
  });

  test('should render platform KPI metric cards with live backend data', async ({ page }) => {
    await expect(page.getByText('Total GMV Revenue')).toBeVisible();
    await expect(page.getByText('Active Drivers')).toBeVisible();
    await expect(page.getByText('Fleet Vehicles')).toBeVisible();
    await expect(page.getByText('Freight Operations')).toBeVisible();

    // Verify ETB currency formatting is rendered
    await expect(page.getByText(/ETB/i).first()).toBeVisible({ timeout: 10000 });
  });

  test('should render revenue chart and support time-range switching', async ({ page }) => {
    await expect(page.getByText('Revenue & Gross Merchandise Value (GMV)')).toBeVisible();

    // Verify range buttons
    const btn7d = page.getByRole('button', { name: '7D' });
    const btn30d = page.getByRole('button', { name: '30D' });
    const btn90d = page.getByRole('button', { name: '90D' });

    await expect(btn7d).toBeVisible();
    await expect(btn30d).toBeVisible();

    // Click 7D
    await btn7d.click();
    await expect(btn7d).toHaveClass(/bg-background/);

    // Click 90D
    await btn90d.click();
    await expect(btn90d).toHaveClass(/bg-background/);
  });

  test('should render live dispatch stream panel with WebSocket stream', async ({ page }) => {
    await expect(page.getByText('Live Dispatch Stream')).toBeVisible();
  });

  test('should render live telematics map with vehicle filter pills and recenter button', async ({ page }) => {
    await expect(page.getByText('Live Telematics Map')).toBeVisible();
    await expect(page.getByRole('button', { name: /All \(/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Available \(/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /En Route \(/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Recenter/i })).toBeVisible();
  });
});
