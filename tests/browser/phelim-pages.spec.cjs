/**
 * Phelim Birch's page texts (owner approval, 18 Dec 2026; stream w59-pages): each rewritten page
 * shows his words, laid out as he asked, at a desktop width and at 375 px, with nothing wider
 * than the screen.
 *
 *   npx playwright test --config config/playwright.config.cjs tests/browser/phelim-pages.spec.cjs
 */
const { test, expect } = require('./helpers/no-tile-network.cjs');

const SIZES = [{ width: 1280, height: 900 }, { width: 375, height: 812 }];

/** @param {import('@playwright/test').Page} page */
async function noSidewaysScroll(page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'nothing is wider than the screen').toBeLessThanOrEqual(0);
}

for (const size of SIZES) {
  test.describe(`${size.width}px`, () => {
    test.use({ viewport: size });

    test('API: his text, laid out like Browse, no visible heading', async ({ page }) => {
      await page.goto('/pages/api.html');
      const h1 = page.locator('main h1');
      await expect(h1).toHaveText('Civgraph API');
      await expect(h1).toHaveClass(/visually-hidden/);
      await expect(page.locator('.hero')).toHaveCount(0);
      const main = page.locator('main');
      await expect(main).toContainText('Our API includes our map catalogue, elections, political parties/labels, registers of interests, parliamentary divisions/votes, our catalogued sources, our semantic graph, a map feature search and the Public Record Office of Northern Ireland eCatalogue.');
      await expect(main).toContainText('The API is currently in version 1, and will remain so unless a breaking change happens.');
      await expect(main.getByRole('link', { name: 'here' }).first()).toHaveAttribute('href', '/api/v1/');
      await expect(main.getByRole('link', { name: 'here' }).nth(1)).toHaveAttribute('href', '/api/v1/openapi.json');
      const row = page.locator('.plain-row', { has: page.getByRole('heading', { name: 'Fair use' }) });
      await expect(row).toContainText('When using, please identify your client via User-Agent.');
      // The row's name beside its text on a desktop, above it on a phone.
      const [name, text] = await Promise.all([row.locator('h2').boundingBox(), row.locator('div').boundingBox()]);
      if (size.width > 640) expect(text?.x).toBeGreaterThan((name?.x || 0) + 100);
      else expect(text?.y).toBeGreaterThan(name?.y || 0);
      await noSidewaysScroll(page);
    });
  });
}
