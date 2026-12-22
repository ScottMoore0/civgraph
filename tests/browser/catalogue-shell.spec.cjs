const { test, expect } = require('./helpers/no-tile-network.cjs');

// The catalogue pane's sticky shell: basemap, and the search row at its top.
// All three regressed together and none had a test.

test('the basemap is OpenStreetMap in both themes', async ({ page }) => {
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.app, null, { timeout: 60000 });
  await page.waitForTimeout(1500);

  expect(await page.evaluate(() => window.__civgraphTest2.app.baseMapId)).toBe('osm-standard');

  // Dark mode used to switch to cartodb-dark (T1-06). CARTO now requires an API key and
  // serves tiles with "API KEY REQUIRED" printed across them at HTTP 200 -- so nothing
  // could detect the failure and the map simply rendered the watermark.
  await page.locator('#themeToggle').click();
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  expect(await page.evaluate(() => window.__civgraphTest2.app.baseMapId)).toBe('osm-standard');
});

test('no basemap option points at a source that needs a key or is gone', async ({ page }) => {
  await page.goto('/maps/');
  await page.waitForSelector('#baseMapSelect', { state: 'attached', timeout: 60000 });
  const values = await page.evaluate(() =>
    [...document.querySelectorAll('#baseMapSelect option')].map((o) => o.value));
  expect(values.length).toBeGreaterThan(3);
  // CARTO watermarks every tile without a key; Stamen's host returns 503.
  for (const value of values) {
    expect(value, `${value} is a dead or keyed basemap`).not.toMatch(/^cartodb-|^stamen-/);
  }
});

// The introduction box (heading, sentence and x) went on 21 Dec 2026: the owner's decision on
// Phelim Birch's question C-O90. A heading and a line stay for screen readers, in his words.
test('the page opens at its search row, its heading and line kept for screen readers only', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.app, null, { timeout: 60000 });
  await page.waitForTimeout(2000);

  // In the accessibility tree, one pixel in size to the eye.
  const heading = page.getByRole('heading', { level: 1, name: 'Maps', exact: true });
  await expect(heading).toHaveCount(1);
  const size = await heading.boundingBox();
  expect(size.width).toBeLessThanOrEqual(1);
  expect(size.height).toBeLessThanOrEqual(1);
  const line = page.locator('p.catalogue-heading');
  await expect(line).toHaveText("Civgraph's collection of maps.");
  const lineSize = await line.boundingBox();
  expect(lineSize.width).toBeLessThanOrEqual(1);
  expect(lineSize.height).toBeLessThanOrEqual(1);

  const box = await page.evaluate(() => {
    const rect = (sel) => document.querySelector(sel).getBoundingClientRect().toJSON();
    return { shell: rect('.catalogue-sticky-shell'), search: rect('.search-input'), nav: rect('#catalogueNav') };
  });
  // The search row is the first row of the shell; search and nav share it (a two-column grid,
  // in which the heading, placed absolutely, takes no cell).
  expect(box.search.top - box.shell.top, 'the search row starts the shell').toBeLessThan(40);
  expect(Math.abs(box.search.top - box.nav.top)).toBeLessThan(40);
});
