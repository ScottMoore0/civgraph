// Phelim Birch's per-map descriptions and numbered sources on a map's Details page, under its row's,
// credited "Description: Phelim Birch" (owner, 10 Dec 2026), and the page's one list of sources and the facts of their
// details lists (owner, 23 Dec 2026). The texts are his, word for word, from
// data/catalogue/descriptions.json `maps`; a source that is another Civgraph map opens its page.
// They are not in /maps/'s first load: the first Details page asks for them (?view=map-about).
const { test, expect } = require('../browser/helpers/no-tile-network.cjs');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const descriptions = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalogue/descriptions.json'), 'utf8'));
const about = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalogue/map-about.json'), 'utf8')).maps;
const records = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/database/maps.json'), 'utf8')).maps.map((m) => [m.id, m]));
const references = (/** @type {string} */ id) => records.get(id).references || [];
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
  const sources = view.locator('[data-map-sources]');
  await expect(sources.locator('.catalogue-detail__section-title').first()).toHaveText('Sources');
  const items = sources.locator('.cn-about__list li');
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
  // A map his document gives no text of its own: its row's description, and nothing else.
  const none = 'oda-map-00571-fossit-3-town';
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
  await openDetails(page, 'lgd-1984');
  const view = page.locator('#catalogueDetailView');
  await expect(view.locator('[data-map-about-loading]')).toHaveCount(0);
  await expect(view.locator('[data-map-about]')).toHaveCount(0);
  await expect(view.locator('.catalogue-detail__description .cn-about')).toHaveCount(1);
  await expect(view.locator('.catalogue-detail__description')).not.toContainText(/error|failed/i);
  // Our own references stand in for the list.
  await expect(view.locator('[data-map-sources] .catalogue-detail__section-title')).toHaveText('Sources');
  await expect(view.locator('[data-map-sources] .catalogue-detail__ref')).toHaveCount(references('lgd-1984').length);
  expect(errors).toEqual([]);
});

test('M05 one list of sources: theirs, then ours that add something; our own alone where there are none of theirs', async ({ page }) => {
  const id = 'lgd-1984';
  expect(about[id].further.length).toBeGreaterThan(0);
  await openDetails(page, id);
  const box = page.locator('#catalogueDetailView [data-map-sources]');
  await expect(box.locator('.catalogue-detail__section-title')).toHaveText(['Sources', 'Further sources']);
  await expect(box.locator('.cn-about__list li')).toHaveCount(about[id].sources[0].items.length);
  await expect(box.locator('[data-further-sources] .catalogue-detail__ref')).toHaveCount(about[id].further.length);
  // A reference of ours that repeats one of theirs is not shown twice.
  await expect(box.locator('a[href*="thegazette.co.uk/Belfast/issue/4253"]')).toHaveCount(1);
  await expect(page.locator('#catalogueDetailView')).not.toContainText('References');
  const alone = 'pc-2008';
  expect(about[alone]?.sources).toBeUndefined();
  await page.evaluate((x) => window.uiController.showCatalogueDetailView(x), alone);
  await expect(box.locator('.catalogue-detail__section-title')).toHaveText(['Sources']);
  // Its links to the publisher's files are in the Download menu (owner, 23 Dec 2026, item 1h), the rest here.
  const files = new Set((about[alone]?.downloads || []).map((/** @type {{ url: string }} */ d) => d.url));
  expect(files.size).toBeGreaterThan(0);
  await expect(box.locator('.catalogue-detail__ref')).toHaveCount(references(alone).filter((r) => !files.has(r.url)).length);
  await expect(box).not.toContainText(/GeoJSON download|KML download/);
});

test('M06 a version of a map shows only its own sources and details; the opened row has the whole list', async ({ page }) => {
  await openDetails(page, 'townlands-in-fcc3');
  const view = page.locator('#catalogueDetailView');
  await expect(view.locator('[data-map-sources] .cn-about__list li')).toHaveCount(1);
  await expect(view.locator('[data-map-sources]')).toContainText('Fingal County Council - data.gov.ie - Townlands in FCC');
  await expect(view.locator('[data-map-sources]')).not.toContainText('Mid Ulster');
  const fact = (/** @type {string} */ label) => view.locator('.catalogue-detail__meta-row', { has: page.locator('.catalogue-detail__meta-label', { hasText: new RegExp(`^${label}$`) }) }).locator('.catalogue-detail__meta-value');
  await expect(fact('Creator')).toHaveText('Fingal County Council');
  await expect(fact('Geographical extent')).toHaveText('Fingal');
  await expect(fact('Feature count')).toHaveText('574 Townlands');
  await expect(fact('ID')).toHaveText('townlands-in-fcc3');
  await expect(fact('Licence').locator('a')).toHaveText('CC BY 4.0');
  // A map with no details list keeps the facts it had.
  await page.evaluate(() => window.uiController.showCatalogueDetailView('nuts-1-1995'));
  await expect(fact('Provider')).toHaveCount(1);
  await expect(fact('Feature count')).toHaveCount(0);
  await page.goto('about:blank');
  await page.goto('/maps/#cat=series/townlands-townlands');
  const row = page.locator('#catalogueFlatView [data-cn-series="townlands-townlands"]');
  await row.locator('.cn-row-sources > summary').click({ timeout: 45000 });
  await expect(row.locator('.cn-row-sources .cn-about__sources-title')).toHaveText(descriptions.rows['townlands-townlands'].sources.map((g) => `Sources (${g.label})`));
});

test('M07 the links to a publisher\'s files are in the Download menu, not among the sources', async ({ page }) => {
  const id = 'counties-ireland';
  await openDetails(page, id);
  const view = page.locator('#catalogueDetailView');
  await expect(view.locator('[data-map-sources]')).not.toContainText('GeoJSON download');
  await view.getByRole('button', { name: 'Download' }).click();
  const links = page.locator('.cn-menu a[role="menuitem"][target="_blank"]');
  await expect(links).toHaveText(about[id].downloads.map((d) => d.label));
  await expect(links.first()).toHaveAttribute('rel', 'noopener');
});
