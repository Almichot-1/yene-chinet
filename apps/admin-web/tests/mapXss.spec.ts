import { test, expect } from '@playwright/test';
import { escapeHtml } from '../src/lib/sanitizeHtml';

/**
 * Regression coverage for the stored-XSS fix in the admin tracking map.
 *
 * Leaflet assigns popup/divIcon strings via `innerHTML`
 * (leaflet-src.js: `node.innerHTML = content` and `div.innerHTML = options.html`),
 * so untrusted values interpolated into those template literals execute in the
 * admin origin. This spec drives the real DOM sink using the actual
 * escapeHtml implementation imported from src/lib/sanitizeHtml.ts.
 */

const PAYLOADS: Record<string, string> = {
  imgOnerror: `<img src=x onerror="window.__xss=1">`,
  scriptTag: `<script>window.__xss=1</script>`,
  attributeBreakout: `" onmouseover="window.__xss=1`,
  svgOnload: `<svg/onload=window.__xss=1>`,
  closingDivBreakout: `</div><script>window.__xss=1</script>`,
};

const INJECTION_EXPECTED = Object.keys(PAYLOADS);

test.describe('Leaflet innerHTML sink (stored XSS regression)', () => {
  test('escaping neutralises every payload in a real DOM innerHTML sink', async ({ page }) => {
    await page.goto('/login');

    for (const name of INJECTION_EXPECTED) {
      const escaped = escapeHtml(PAYLOADS[name]);

      const result = await page.evaluate((html) => {
        (window as unknown as { __xss?: number }).__xss = undefined;
        const host = document.createElement('div');
        host.innerHTML = html;
        document.body.appendChild(host);
        const fired = (window as unknown as { __xss?: number }).__xss !== undefined;
        const injected = host.querySelectorAll('img, svg, script, iframe').length;
        host.remove();
        return { fired, injected };
      }, escaped);

      expect(result.fired, `${name}: script executed in the admin origin`).toBe(false);
      expect(result.injected, `${name}: injected a live element`).toBe(0);
    }
  });

  test('control: the unescaped payloads DO inject, proving the sink is live', async ({ page }) => {
    await page.goto('/login');

    const result = await page.evaluate(() => {
      const host = document.createElement('div');
      // Deliberately unescaped — mirrors the pre-fix template literals.
      host.innerHTML = `<img src=x onerror="window.__xss=1">`;
      document.body.appendChild(host);
      const injected = host.querySelectorAll('img').length;
      host.remove();
      return { injected };
    });

    expect(result.injected).toBeGreaterThan(0);
  });

  test('escaping the real popup/driverName interpolation keeps text legible', async ({ page }) => {
    await page.goto('/login');

    const text = await page.evaluate((escaped) => {
      const host = document.createElement('div');
      host.innerHTML = escaped;
      document.body.appendChild(host);
      const out = host.textContent ?? '';
      host.remove();
      return out;
    }, `<p>${escapeHtml('Kazanchis')}</p><p>${escapeHtml('Addis Ababa')}</p>`);

    expect(text).toBe('KazanchisAddis Ababa');
  });

  test('nullish values fall through to the literal fallback label', () => {
    expect(escapeHtml(undefined) || 'Origin Point').toBe('Origin Point');
    expect(escapeHtml(null) || 'Origin Point').toBe('Origin Point');
    expect(escapeHtml('') || 'Origin Point').toBe('Origin Point');
  });

  test('falsy non-null values are preserved rather than blanked', () => {
    // Plate numbers and driver names are strings in practice, but guard the
    // `escapeHtml(x) || fallback` pattern against numeric 0 being lost.
    expect(escapeHtml(0)).toBe('0');
    expect(escapeHtml(false)).toBe('false');
  });

  test('ampersands and angle brackets render as visible text, not markup', async ({ page }) => {
    await page.goto('/login');

    const result = await page.evaluate((escaped) => {
      const host = document.createElement('div');
      host.innerHTML = escaped;
      document.body.appendChild(host);
      const out = { text: host.textContent ?? '', children: host.children.length };
      host.remove();
      return out;
    }, escapeHtml('Bob & Sons <Ltd>'));

    expect(result.text).toBe('Bob & Sons <Ltd>');
    expect(result.children).toBe(0);
  });
});