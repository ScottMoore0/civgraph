/**
 * The search apps stand on their own (owner, 28 Nov 2026): the Independent PRONI Search
 * (/apps/proni-search/, served at /proni) and the Independent QUB Library Search
 * (/apps/qub-catalogue/, served at /qub), and the Irish University Libraries Search
 * (/apps/library-search/, served at /libraries; 28 Nov 2026). For each, at a phone width and a desktop width, with
 * the reader's preference light and then dark (the system's prefers-color-scheme AND the site's
 * saved theme both dark), it checks that
 *   - the page is light: <html data-theme="light"> and the page background the light one;
 *   - there is no site header, footer or support dialog;
 *   - the "Return to the main Civgraph site" link is visible, near the top, and goes to /;
 *   - the skip link is the first focusable element and its target is there;
 *   - nothing is wider than the screen;
 * and that the QUB app draws in its self-hosted font (Civgraph Sans 3, the Source Sans 3 subset).
 * The API answers are stubbed, so no database is needed. Screenshots go to
 * test-results/search-apps-standalone/ for review.
 *
 *   npx playwright test --config config/playwright.config.cjs <this file>
 */
const { test, expect } = require('./helpers/no-tile-network.cjs');
const path = require('path');

const OUT = path.join(__dirname, '..', '..', 'test-results', 'search-apps-standalone');
const json = (body) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

const APPS = [
  { name: 'proni', url: '/apps/proni-search/' },
  { name: 'qub', url: '/apps/qub-catalogue/' },
  // The Irish University Libraries Search (28 Nov 2026), on the same shared search app.
  { name: 'libraries', url: '/apps/library-search/' },
];
const SIZES = [{ width: 375, height: 812 }, { width: 1280, height: 900 }];

/** Empty answers for both apps' API calls. @param {import('@playwright/test').Page} page */
async function stubApis(page) {
  await page.route('**/_api/proni/count?**', (route) => route.fulfill(json({ count: 0 })));
  await page.route('**/_api/proni/search?**', (route) => route.fulfill(json({ results: [] })));
  await page.route('**/_api/proni/node**', (route) => route.fulfill(json({ roots: [], count: 0 })));
  await page.route('**/_api/qub/search?**', (route) => route.fulfill(json({ query: '', scope: 'in', tags: [], results: [], count: 0, total: 0, totalCapped: false })));
  await page.route('**/_api/qub/record', (route) => route.fulfill(json({ total: 10, inScope: 5, outOfScope: 5, credit: 'Credit', tags: [] })));
  await page.route('**/_api/libraries/search?**', (route) => route.fulfill(json({ query: '', tags: [], libraries: [], results: [], count: 0, total: 0, totalCapped: false, libraryCounts: [] })));
  await page.route('**/_api/libraries/record', (route) => route.fulfill(json({ records: 0, works: 0, multiHeld: 0, libraries: [], tags: [] })));
}

for (const app of APPS) {
  for (const size of SIZES) {
    for (const preference of ['light', 'dark']) {
      test(`${app.name} ${size.width}px, ${preference} preference: light, no site chrome, a way back to Civgraph`, async ({ browser }) => {
        const context = await browser.newContext({ viewport: size, colorScheme: preference, reducedMotion: 'reduce' });
        await context.addInitScript((t) => { try { localStorage.setItem('theme', t); } catch (e) { /* private mode */ } }, preference);
        const page = await context.newPage();
        await stubApis(page);
        await page.goto(app.url, { waitUntil: 'load' });

        const look = await page.evaluate(() => ({
          theme: document.documentElement.dataset.theme,
          scheme: getComputedStyle(document.documentElement).colorScheme,
          background: getComputedStyle(document.body).backgroundColor,
        }));
        expect(look.theme).toBe('light');
        expect(look.scheme).toBe('light');
        // The light page backgrounds (PRONI's near-white, QUB's light grey), never a dark one.
        const [r, g, b] = (look.background.match(/\d+/g) || []).map(Number);
        expect(Math.min(r, g, b)).toBeGreaterThan(200);

        await expect(page.locator('header.app-header')).toHaveCount(0);
        await expect(page.locator('footer.ftr')).toHaveCount(0);
        await expect(page.locator('#supportModal')).toHaveCount(0);

        const back = page.locator('[data-civgraph-return]');
        await expect(back).toHaveCount(1);
        await expect(back).toBeVisible();
        await expect(back).toHaveAttribute('href', '/');
        await expect(back).toHaveText(/Return to the main Civgraph site/);
        const box = await back.boundingBox();
        expect(box && box.y).toBeLessThan(80);

        const first = await page.evaluate(() => {
          const el = document.querySelector('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])');
          return el && el.matches('.cg-skip-link[href="#main-content"]');
        });
        expect(first).toBe(true);
        await expect(page.locator('main#main-content')).toHaveCount(1);

        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);

        if (app.name === 'qub') {
          const family = await page.evaluate(async () => {
            await document.fonts.ready;
            return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, ''));
          });
          expect(family).toContain('Civgraph Sans 3');
        }

        await page.screenshot({ path: path.join(OUT, `${app.name}-${size.width}-${preference}.png`) });
        await context.close();
      });
    }
  }
}
