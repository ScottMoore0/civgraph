/**
 * The suite's tile guard (tests/browser/helpers/no-tile-network.cjs) works: the base map's hosts
 * get a stand-in tile, and a test whose page asks a tile server the code does not name fails.
 *
 *   npx playwright test --config config/playwright.config.cjs tests/browser/no-tile-network.spec.cjs
 */
const { test, expect } = require('./helpers/no-tile-network.cjs');

test('every base map host is answered with a stand-in, not by its server', async ({ page }) => {
  const { basemapHosts } = await import('../../packages/map/src/renderer/basemap.mjs');
  await page.goto('/pages/privacy.html');
  for (const host of basemapHosts()) {
    const answer = await page.evaluate((h) => fetch(`https://${h}/1/0/0.png`).then((r) => `${r.status} ${r.headers.get('content-type')}`, (e) => String(e)), host);
    expect(answer, host).toBe('200 image/png');
  }
  const style = await page.evaluate(() => fetch('https://tiles.openfreemap.org/styles/bright').then((r) => r.json()));
  expect(style).toEqual({ version: 8, sources: {}, layers: [] });
});

test('a page asking a tile server the code does not name fails its test', async ({ page }) => {
  // Expected to fail: the guard's teardown finds the refused request.
  test.fail();
  await page.goto('/pages/privacy.html');
  const answer = await page.evaluate(() => fetch('https://tile.example.invalid/1/0/0.png').then(() => 'answered', () => 'refused'));
  expect(answer).toBe('refused');
});

test('a context the spec makes itself is guarded too', async ({ browser }) => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto('/pages/privacy.html');
    const answer = await page.evaluate(() => fetch('https://tile.openstreetmap.org/1/0/0.png').then((r) => r.headers.get('content-type'), (e) => String(e)));
    expect(answer).toBe('image/png');
  } finally {
    await context.close();
  }
});
