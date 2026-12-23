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

// The heading stays for screen readers only (owner, 21 Dec 2026: Phelim Birch's question C-O90).
// Above the search row is his introduction, word for word, which its x closes for good (his Doc,
// "Maps", a closeable header; owner, 23 Dec 2026, item 1h); closed, the page opens at its search row.
const PHELIM_INTRO = 'This is our collection of maps organised by format and category. Use the search bar below to search the entire collection or browse/filter the categories below that. Each map has a description and details page to find more information, and series of chronological maps have a comparison tool to view changes made over time. The section on the right is for viewing maps, and you can view as many as you want simultaneously.';
test('the page opens with his introduction above the search row; closed, at its search row, the heading for screen readers only', async ({ page }) => {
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
  await expect(page.locator('p.catalogue-heading')).toHaveCount(0);

  const intro = page.locator('#mapsIntro');
  await expect(intro).toBeVisible();
  await expect(intro.locator('.maps-intro__text')).toHaveText(PHELIM_INTRO);
  const above = await page.evaluate(() => document.querySelector('#mapsIntro').getBoundingClientRect().bottom <= document.querySelector('.search-input').getBoundingClientRect().top);
  expect(above, 'the introduction is above the search bar').toBe(true);

  await page.getByRole('button', { name: 'Hide this introduction' }).click();
  await expect(intro).toBeHidden();
  const box = await page.evaluate(() => {
    const rect = (sel) => document.querySelector(sel).getBoundingClientRect().toJSON();
    return { shell: rect('.catalogue-sticky-shell'), search: rect('.search-input'), nav: rect('#catalogueNav') };
  });
  // The search row is the first row of the shell; search and nav share it (a two-column grid).
  expect(box.search.top - box.shell.top, 'the search row starts the shell').toBeLessThan(40);
  expect(Math.abs(box.search.top - box.nav.top)).toBeLessThan(40);

  // Closed for good: not shown again on the next visit.
  await page.reload();
  await page.waitForFunction(() => window.__civgraphTest2?.app, null, { timeout: 60000 });
  await expect(page.locator('#mapsIntro')).toBeHidden();
});
