// Phelim Birch's per-map descriptions and numbered sources on a map's Details page, under its row's,
// credited "Description: Phelim Birch" (owner, 10 Dec 2026). The texts are his, word for word, from
// data/catalogue/descriptions.json `maps`; a source that is another Civgraph map opens its page.
// They are not in /maps/'s first load: the first Details page asks for them (?view=map-about).
const { test, expect } = require('../browser/helpers/no-tile-network.cjs');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const descriptions = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalogue/descriptions.json'), 'utf8'));
const words = (/** @type {string | { text: string }[]} */ p) => (typeof p === 'string' ? p : p.map((s) => s.text).join(''));
const detail = (page) => page.evaluate(() => window.__civgraphTest2?.app?.currentDetailMapId);

/** Open a map's Details page once the catalogue has loaded (the page is drawn again with it). */
async function openDetails(page, id) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`/maps/#detail=${id}`);
  await expect(page.locator('#catalogueDetailView')).toBeVisible({ timeout: 45000 });
  await expect.poll(() => page.evaluate(() => Boolean(window.uiController?._catalogueNext?.data)), { timeout: 45000 }).toBe(true);
  await expect.poll(() => detail(page), { timeout: 45000 }).toBe(id);
  return errors;
}

test('M01 a map\'s own description, its numbered sources and its credit show under its row\'s description', async ({ page }) => {
  const id = 'counties-ireland-1957';
  const own = descriptions.maps[id];
  const errors = await openDetails(page, id);
  const view = page.locator('#catalogueDetailView');
  const about = view.locator('[data-map-about]');
  await expect(about).toBeVisible();
  // The row's description comes first, the map's under it.
  await expect(view.locator('.catalogue-detail__description .cn-about').first()).toContainText(descriptions.rows['counties-counties'].text[0]);
  await expect(about.locator('.cn-label')).toHaveText('1957');
  await expect(about.locator('p').first()).toHaveText(words(own.text[0]));
  const items = about.locator('.cn-about__list li');
  await expect(items).toHaveCount(own.sources[0].items.length);
  await expect(items.nth(0)).toHaveText(`[1] ${own.sources[0].items[0].text}`);
  // A source with a link opens it in a new tab; one that is a Civgraph map opens that map's page.
  await expect(items.nth(1).locator('a')).toHaveAttribute('href', own.sources[0].items[1].text[0].url);
  await expect(items.nth(1).locator('a')).toHaveAttribute('target', '_blank');
  await expect(about.locator('.cn-about__by')).toHaveText('Description: Phelim Birch');
  await items.nth(0).locator('a[data-detail-map]').click();
  await expect.poll(() => detail(page)).toBe('counties-ireland');
  await expect(view.locator('.catalogue-detail__name')).toContainText('1977');
  expect(errors).toEqual([]);
});

test('M02 the NUTS maps published on 9 Dec and the electoral divisions carry their descriptions; a map with none shows only its row\'s', async ({ page }) => {
  for (const id of ['nuts-1-1995', 'eds-1997']) {
    await openDetails(page, id);
    const about = page.locator('#catalogueDetailView [data-map-about]');
    await expect(about).toContainText(words(descriptions.maps[id].text[0]));
    await expect(about.locator('.cn-about__by')).toHaveText('Description: Phelim Birch');
    await page.goto('about:blank');
  }
  // A map his document gives no text of its own: its row's description, and nothing else. (Heath has
  // a text in his 17 Dec document, matched by hand and held until he confirms the match; his
  // "Peatlands" heading names no certain map: w59-catalogue.)
  const none = 'ni-priority-habitats-peatland';
  expect(descriptions.maps[none]).toBeUndefined();
  await openDetails(page, none);
  await expect(page.locator('#catalogueDetailView [data-map-about-loading]')).toHaveCount(0);
  await expect(page.locator('#catalogueDetailView .catalogue-detail__description .cn-about')).toHaveCount(1);
  await expect(page.locator('#catalogueDetailView [data-map-about]')).toHaveCount(0);
});

const ABOUT = '**/_api/catalogue?view=map-about*';

test('M03 the first load does not ask for the descriptions; the first Details page does, once, showing "Loading..." until they come', async ({ page }) => {
  const asked = [];
  page.on('request', (r) => { if (r.url().includes('view=map-about')) asked.push(r.url()); });
  /** @type {() => void} */
  let release = () => {};
  const held = new Promise((resolve) => { release = () => resolve(undefined); });
  await page.route(ABOUT, async (route) => { await held; await route.continue(); });
  await page.goto('/maps/');
  await expect.poll(() => page.evaluate(() => Boolean(window.uiController?._catalogueNext?.data)), { timeout: 45000 }).toBe(true);
  await page.waitForLoadState('networkidle');
  expect(asked).toEqual([]);
  await page.evaluate(() => window.uiController.showCatalogueDetailView('nuts-1-1995'));
  const view = page.locator('#catalogueDetailView');
  await expect(view.locator('[data-map-about-loading]')).toHaveText('Loading...');
  await expect(view.locator('[data-map-about]')).toHaveCount(0);
  release();
  await expect(view.locator('[data-map-about]')).toContainText(words(descriptions.maps['nuts-1-1995'].text[0]));
  await expect(view.locator('[data-map-about-loading]')).toHaveCount(0);
  // Kept: the next Details page draws its description at once, without asking again.
  await page.evaluate(() => window.uiController.showCatalogueDetailView('eds-1997'));
  await expect(view.locator('[data-map-about]')).toContainText(words(descriptions.maps['eds-1997'].text[0]));
  await expect(view.locator('[data-map-about-loading]')).toHaveCount(0);
  expect(asked).toHaveLength(1);
});

test("M04 when the descriptions cannot be had, the Details page shows its row's description and nothing more, no error", async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route(ABOUT, (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false}' }));
  await openDetails(page, 'nuts-1-1995');
  const view = page.locator('#catalogueDetailView');
  await expect(view.locator('[data-map-about-loading]')).toHaveCount(0);
  await expect(view.locator('[data-map-about]')).toHaveCount(0);
  await expect(view.locator('.catalogue-detail__description .cn-about')).toHaveCount(1);
  await expect(view.locator('.catalogue-detail__description')).not.toContainText(/error|failed/i);
  expect(errors).toEqual([]);
});
