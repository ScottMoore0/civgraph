// The rebuilt catalogue in the browser, against the local test site (tools/dev-site/), which
// switches it on. C01-C23 are the capability checklist (CAPABILITIES.md): every capability of the
// current pane, kept or deliberately replaced. N01-N07 cover what is new.
const { test, expect } = require('../browser/helpers/no-tile-network.cjs');
const { emptyFlatGeobuf, emptyPmtiles, fulfillBytes } = require('../browser/helpers/layer-data-stand-ins.cjs');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

// The base map's tile servers are never asked (no-tile-network.cjs answers
// them with a blank tile and blocks the service worker, which would fetch tiles out of the routes'
// reach): these tests are about the catalogue, not the base map (basemap.spec.cjs).
const catalogue = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalogue/catalogue.json'), 'utf8'));
const books = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/database/books.json'), 'utf8')).books || [];
const LGD = 'local-government-local-government-districts';
const lgd = catalogue.series.find((s) => s.id === LGD);
const LGD_NEWEST = lgd.members[0].id;

const ofKind = (kind) => catalogue.series.filter((s) => s.kind === kind);
/** The rows with no maps, by the rule the pane uses: every map still to be added. */
const NO_MAPS = catalogue.series.filter((s) => !s.local?.length && s.members.every((m) => catalogue.maps[m.id].status === 'placeholder'));
/** The rows of Surfaces & Scans, merged into the Scanned section (owner, 18 Dec 2026). */
const SURFACES_AND_SCANS = ['aerial-imagery-and-elevation-elevation-models', 'ireland-3d-terrain', 'lidar-point-clouds', 'geophysics-and-geochemical-survey-tellus-radiometric', 'water-quality-pollution-risk'];
const SECTION_TABS = [['boundaries', 'Boundary', 'Boundaries'], ['places', 'Places', 'Places'], ['statistics', 'Statistics', 'Statistics'], ['historic', 'Historic', 'Scanned']];
const mapsOf = (kind) => ofKind(kind).reduce((n, s) => n + s.members.length + (s.local?.length || 0), 0);
const pane = (page) => page.locator('#catalogueFlatView [data-cn-root]');
const row = (page, id) => pane(page).locator(`[data-cn-series="${id}"]`);
const menuItem = (page, text) => page.locator('.cn-menu [role="menuitem"]', { hasText: text });
// An opened row of several maps: its "Details for" menu, and the button that opens or closes the
// chosen map's facts, versions and parts (Phelim Birch, 25 Nov 2026: the strip of chips, open or closed).
const picker = (r) => r.locator('.cn-panel [data-cn-pick-edition]');
const pickMore = (r) => r.locator('.cn-panel .cn-picker__more');
const chosenLabel = (r) => picker(r).evaluate((el) => /** @type {HTMLSelectElement} */ (el).selectedOptions[0]?.textContent || '');
/** The map chosen in an opened row, its facts open. */
const expectPicked = async (r, label) => {
  await expect(pickMore(r)).toHaveAttribute('aria-label', `${label}: facts, versions and parts`);
  await expect(pickMore(r)).toHaveAttribute('aria-expanded', 'true');
  expect(await chosenLabel(r)).toBe(label);
};
/** Choose a map in an opened row and open its facts: the open one's button closes it (N59), so click only when it is closed. */
const openPick = async (r, label) => {
  if ((await chosenLabel(r)) !== label) await picker(r).selectOption({ label });
  await expect(pickMore(r)).toHaveAttribute('aria-label', `${label}: facts, versions and parts`);
  if ((await pickMore(r).getAttribute('aria-expanded')) !== 'true') await pickMore(r).click();
  await expectPicked(r, label);
};
const route = (page) => page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get('cat'));
const loaded = (page) => page.evaluate(() => window.__civgraphTest2.app.getLoadedLayerIds());

// Shelves start closed; most tests work inside them, so they start with every shelf open
// (as a reader who had opened them this session) unless a test asks for the default.
const ELECTION_SHELVES = ['dail', 'westminster', 'ni-devolved', 'ni-local', 'irish-local', 'pre-partition-local', 'european', 'referendum', 'presidential'];
// Every shelf's id, and every theme's: the Statistics section has a shelf for each (icons.js themeShelfId).
const STATISTIC_CATEGORIES = catalogue.subjects.find((s) => s.id === 'census-statistics').categories;
/** The rows of the Statistics section, in its order: each series is one (Phelim Birch, 21 Dec 2026). */
const STATISTIC_ROWS = STATISTIC_CATEGORIES.flatMap((c) => c.series.map((id) => catalogue.series.find((s) => s.id === id)));
const SHELF_IDS = [...catalogue.shelves.map((s) => s.id), 'environment', ...ELECTION_SHELVES.map((g) => `e-${g}`), ...STATISTIC_CATEGORIES.map((c) => `statistics-${c.id}`)];
const generals = catalogue.elections.filter((e) => e.kind !== 'by-election');
// An election the election-bodies registry also lists under a second body has a row on that body's
// shelf too (groups.alsoListed: the 1918 election on the Dáil and Westminster shelves).
const ALSO_LISTED = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/registries/election-bodies.json'), 'utf8')).groups.alsoListed || [];
const rowsOf = (list) => list.length + ALSO_LISTED.filter((a) => list.some((e) => e.key === a.election)).length;
// A grouped entry (groups.groupedElections: the European elections of a year in the Republic and
// Northern Ireland, the 2019 mayoral plebiscites) is one row standing for its members, held in
// each of their places.
const GROUPED = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/registries/election-bodies.json'), 'utf8')).groups.groupedElections || [];
const heldIn = (e, scope) => e.scope === scope || Boolean(e.scopes?.includes(scope));
async function open(page, hash = '', { shelves = 'open' } = {}) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  if (shelves === 'open') {
    await page.addInitScript((ids) => {
      const KEY = 'civgraph.catalogueNext.v2';
      if (!sessionStorage.getItem(KEY)) sessionStorage.setItem(KEY, JSON.stringify({ opened: ids }));
    }, SHELF_IDS);
  }
  await page.goto(`/maps/${hash ? `#${hash}` : ''}`);
  await expect(pane(page).locator('[data-cn-results]')).toBeVisible({ timeout: 45000 });
  await page.waitForFunction(() => window.__civgraphTest2?.app?.mapController?.map?.loaded?.(), null, { timeout: 30000 }).catch(() => {});
  return errors;
}

// The filter box is hidden behind the filter button right of the Elections tab (owner, 28 Nov 2026).
async function openFilters(page) {
  const button = pane(page).locator('.cn-tabs [data-cn-act="filters"]');
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
  await expect(pane(page).locator('[data-cn-toolbar]')).toBeVisible();
}

async function search(page, q) {
  await page.fill('#searchInput', q);
  await expect.poll(() => page.evaluate(() => window.uiController._catalogueNext?.query || '')).toBe(q);
  await page.waitForTimeout(300);
}

/* ------------------------------------------------------------------ the checklist */

test('C01 every series is listed, with thumbnail, years and jurisdiction', async ({ page }) => {
  const errors = await open(page);
  // Each series in the section of what it draws; together the sections hold every one, those with no
  // maps left out until the reader asks for them (W63a).
  for (const [id, kind] of SECTION_TABS) {
    await pane(page).locator(`[data-cn-tab="${id}"]`).click();
    await expect(pane(page).locator('.cn-row')).toHaveCount(ofKind(kind).filter((s) => !NO_MAPS.includes(s)).length);
  }
  expect(SECTION_TABS.reduce((n, [, kind]) => n + ofKind(kind).length, 0)).toBe(catalogue.series.length);
  await pane(page).locator('[data-cn-tab="boundaries"]').click();
  await expect(row(page, LGD).locator('.catalogue-flat__toc-thumbwrap')).toHaveCount(1);
  await expect(row(page, LGD).locator('.cn-row__meta')).toContainText('NI');
  await expect(row(page, LGD).locator('.cn-row__meta')).toContainText('1973–present');
  expect(errors).toEqual([]);
});

test('C02 one click adds a map from the list, and a second removes it', async ({ page }) => {
  // A second click while the map is loading is acted on when the load is done (toggleMap), so on a
  // slow line the 5-second wait below timed the real file's download: 4 to 6 s on 28 December 2026.
  // The map's own files are stood in for, as in N42; the clicks and the app's work are the same.
  const fgb = emptyFlatGeobuf({ LGDNAME: 'Stand-in' });
  const archive = emptyPmtiles();
  await page.route((url) => url.hostname === 'data.civgraph.net' && url.pathname.includes(LGD_NEWEST), (r) => fulfillBytes(r, r.request().url().includes('.pmtiles') ? archive : fgb));
  await open(page);
  const chip = row(page, LGD).locator(`.cn-chips [data-cn-toggle="${LGD_NEWEST}"]`);
  await chip.scrollIntoViewIfNeeded();
  await chip.click();
  await expect.poll(() => loaded(page)).toContain(LGD_NEWEST);
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await chip.click();
  await expect.poll(() => loaded(page)).not.toContain(LGD_NEWEST);
  const single = pane(page).locator('.cn-row__end .cn-add[data-cn-toggle]').first();
  const id = await single.getAttribute('data-cn-toggle');
  await single.click();
  await expect.poll(() => loaded(page)).toContain(id);
  await expect(single).toHaveAttribute('aria-pressed', 'true');
});

test('C03 a loaded map can be hidden and shown from the loaded-layers panel', async ({ page }) => {
  await open(page);
  await row(page, LGD).locator(`.cn-chips [data-cn-toggle="${LGD_NEWEST}"]`).click();
  await expect.poll(() => loaded(page)).toContain(LGD_NEWEST);
  // The row has no Hide since Phelim Birch's notes (19 Nov 2026): the panel of loaded layers does it.
  await page.evaluate(() => document.getElementById('activeLayers')?.classList.remove('hidden'));
  const eye = page.locator(`#activeLayersList .visibility-btn[data-map-id="${LGD_NEWEST}"]`);
  await eye.click();
  await expect.poll(() => page.evaluate((id) => window.uiController.onCheckMapVisible(id), LGD_NEWEST)).toBe(false);
  await page.locator(`#activeLayersList .visibility-btn[data-map-id="${LGD_NEWEST}"]`).click();
  await expect.poll(() => page.evaluate((id) => window.uiController.onCheckMapVisible(id), LGD_NEWEST)).toBe(true);
});

test('C03b a 3D map tilts the view where the reader is, its Zoom button tilts it too, and a flat map after it is flat again', async ({ page }) => {
  // Phelim Birch, 7 Dec 2026: "The 3D maps aren't rendering in 3D anymore".
  const YORK = 'ni-lidar-york-street-pointcloud';
  const camera = () => page.evaluate(() => { const { map } = window.__civgraphTest2.app.mapController; const c = map.getCenter(); return { lng: c.lng, zoom: map.getZoom(), pitch: map.getPitch(), moving: map.isMoving() }; });
  const pitch = async () => { const c = await camera(); return c.moving ? -1 : Math.round(c.pitch); };
  const jump = (zoom) => page.evaluate((z) => window.__civgraphTest2.app.mapController.map.jumpTo({ center: [-5.9275, 54.609], zoom: z, pitch: 0, bearing: 0 }), zoom);
  // 3D Scans (LiDAR) lists under Scanned (the section id historic) since Surfaces & Scans moved there (18 Dec 2026).
  await open(page, 'cat=historic');
  const r = row(page, 'lidar-point-clouds');
  const more = r.locator('[data-cn-more]');
  if (await more.count()) await more.click();
  const chip = r.locator(`:scope > .cn-chips [data-cn-toggle="${YORK}"]`);

  // Too small to see from the whole island: the view stays flat, and Zoom goes there tilted.
  await jump(7);
  await chip.click();
  await expect.poll(() => loaded(page)).toContain(YORK);
  await page.waitForTimeout(1000);
  expect(await pitch()).toBe(0);
  await r.locator(`:scope > .cn-chips [data-cn-act="zoom"][data-map="${YORK}"]`).click();
  await expect.poll(pitch).toBe(60);
  expect((await camera()).zoom).toBeGreaterThan(13);

  // Off, then on again from a flat view over it: tilted in place.
  await chip.click();
  await expect.poll(() => loaded(page)).not.toContain(YORK);
  await jump(15);
  await chip.click();
  await expect.poll(pitch).toBe(60);
  const there = await camera();
  expect(there.zoom).toBeCloseTo(15, 1);
  expect(there.lng).toBeCloseTo(-5.9275, 3);

  // A flat map once no 3D map is left: the tilt is undone.
  await chip.click();
  await expect.poll(() => loaded(page)).not.toContain(YORK);
  await page.evaluate((id) => window.uiController.onMapLoad(id), LGD_NEWEST);
  await expect.poll(pitch).toBe(0);
});

test('C04 a row\'s link and a map\'s link can be copied', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  // A row of several maps links to itself.
  await row(page, LGD).locator('.cn-row__end [data-cn-act="row-link"]').click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/maps\/local-government-districts$/); // the short link, by the document's ID (owner, 26 Dec 2026)
  // A map's own link is on its Details page.
  await page.evaluate((id) => window.uiController.showCatalogueDetailView(id, true), LGD_NEWEST);
  await page.locator('[data-cn-detail-actions] [data-cn-act="copy-link"]').click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(new URL(`/maps/${catalogue.maps[LGD_NEWEST].shortId}`, page.url()).href);
});

test('C04b Cite offers citation styles, a row\'s and a map\'s, and copies the one chosen (owner approval, 18 Dec 2026)', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  const styles = ['Plain', 'APA', 'MLA', 'Chicago', 'Harvard', 'BibTeX', 'RIS'];
  // A row of several maps: its Cite menu, then APA copied.
  await row(page, LGD).locator('.cn-row__end [data-cn-act="row-cite"]').click();
  const menu = page.locator('.cn-menu');
  await expect(menu.locator('[role="menuitem"]')).toHaveText(styles);
  await menu.getByRole('menuitem', { name: 'APA' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/\[Map series\]\. Civgraph\. .*\/maps\/local-government-districts/);
  // A map's Details page: its Cite menu, then RIS copied.
  await page.evaluate((id) => window.uiController.showCatalogueDetailView(id, true), LGD_NEWEST);
  await page.locator('[data-cn-detail-actions] [data-cn-act="cite"]').click();
  await expect(menu.locator('[role="menuitem"]')).toHaveText(styles);
  await menu.getByRole('menuitem', { name: 'RIS' }).click();
  // Windows' clipboard gives the lines back with CRLF.
  const ris = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');
  expect(ris.startsWith('TY  - MAP\n'), ris).toBe(true);
  expect(ris).toContain(`/maps/${catalogue.maps[LGD_NEWEST].shortId}`);
  expect(ris.trimEnd().endsWith('ER  -'), ris).toBe(true);
});

test('C05 C06 FlatGeobuf, the provider\'s files and the original GeoJSON are offered for download', async ({ page }) => {
  await open(page);
  const found = await page.evaluate(() => {
    const ui = window.uiController;
    const n = ui._catalogueNext;
    for (const s of n.data.series) {
      if (s.members.filter((m) => !m.of).length !== 1) continue;
      const full = n.full(s.members[0].id);
      const src = full ? ui.getSourceDownloads(full) : [];
      if (src.length >= 2) return { series: s.id, labels: src.slice(0, 3).map((d) => d.label) };
    }
    return null;
  });
  expect(found).not.toBeNull();
  // A row of one map has its Download beside Add (the row may be in another section: go to it).
  await page.evaluate((id) => { location.hash = `cat=series/${id}`; }, found.series);
  const r = row(page, found.series);
  await expect(r).toBeVisible({ timeout: 20000 });
  await r.scrollIntoViewIfNeeded();
  await r.locator('.cn-row__end [data-cn-act="downloads"]').click();
  for (const label of found.labels) await expect(menuItem(page, label).first()).toBeVisible();
  await page.keyboard.press('Escape');
  // A row of several: each map on its strip has its own, open or closed (Phelim Birch, 25 Nov 2026).
  await page.evaluate((id) => { location.hash = `cat=series/${id}`; }, LGD);
  await expect(row(page, LGD).locator('[data-cn-expand]')).toHaveAttribute('aria-expanded', 'true', { timeout: 20000 });
  await row(page, LGD).locator(`:scope > .cn-chips [data-cn-act="downloads"][data-map="${LGD_NEWEST}"]`).click();
  await expect(menuItem(page, 'FlatGeobuf')).toBeVisible();
});

test('C06b a map made of one layer per province offers the whole map as one FlatGeobuf, and each province its own (Phelim Birch, Dec 2026)', async ({ page }) => {
  await open(page);
  // The labels of each map's downloads, and the files they start.
  const labelsOf = (ids) => page.evaluate((list) => list.map((id) => window.uiController._catalogueNext.downloadsFor(id, { images: false }).map((d) => d.label)), ids);
  const filesOf = (ids) => page.evaluate(async (list) => {
    const n = window.uiController._catalogueNext;
    const got = [];
    const orig = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { got.push(this.href); };
    try { for (const id of list) for (const d of n.downloadsFor(id, { images: false })) await d.onSelect?.(); } finally { HTMLAnchorElement.prototype.click = orig; }
    return got.map((u) => u.split('/').pop());
  }, ids);
  // Electoral-division maps drawn from province layers: one entry, for the file of the whole map.
  const maps = ['eds-roi-1954', 'eds-roi-1946', 'eds-1983', 'eds-roi-1985'];
  expect(await labelsOf(maps)).toEqual(maps.map(() => ['FlatGeobuf (.fgb)']));
  expect(await filesOf(maps)).toEqual(['1954', '1946', '1983', '1985'].map((y) => `whole-wards-deds-${y}_2026-12-28.fgb?name=wards-deds-${y}`));
  // Each province still starts the download of its own file.
  const provinces = ['connacht', 'leinster', 'munster', 'ulster'].map((p) => `eds-roi-1954-${p}`);
  expect(await labelsOf(provinces)).toEqual(provinces.map(() => ['FlatGeobuf (.fgb)']));
  expect(await filesOf(provinces)).toEqual(['DEDs_Connacht_1919.fgb', 'Wards_DEDs_Leinster_1954_2026-12-28.fgb', 'Wards_DEDs_Munster_1950.fgb', 'DEDs_Ulster_1921.fgb']);
  // A map with no file of the whole offers its provinces one by one.
  expect((await labelsOf(['eds-roi-1921-06-28']))[0]).toEqual(['Connacht', 'Leinster', 'Munster', 'Ulster (outside Northern Ireland)'].map((p) => `${p}: FlatGeobuf (.fgb)`));
});

test('C07 other versions of an edition and a map\'s parts are reachable', async ({ page }) => {
  await open(page);
  await row(page, LGD).locator('[data-cn-expand]').click();
  await openPick(row(page, LGD), '1993');
  const versions = row(page, LGD).locator('.cn-sub', { hasText: 'Versions' });
  await expect(versions).toContainText('1:50,000');
  // Each version has its own chip, Zoom, Download and Details.
  await expect(versions.locator('.cn-chip[data-cn-toggle]')).toHaveCount(await versions.locator('.cn-vlist__item').count());
  await expect(versions.locator('[data-cn-act="details"]')).toHaveCount(await versions.locator('.cn-vlist__item').count());
  const town = row(page, 'townlands-townlands');
  await town.scrollIntoViewIfNeeded();
  await town.locator('[data-cn-expand]').click();
  await expect(town.locator('.cn-sub', { hasText: 'Parts' })).toContainText('Republic of Ireland');
  await expect(town.locator('.cn-sub', { hasText: 'By county' })).toContainText('Antrim');
});

test('N12 Townlands is one all-island map, like Civil Parishes; its parts and county maps wait in the opened row', async ({ page }) => {
  await open(page);
  const town = row(page, 'townlands-townlands');
  await expect(town.locator('.cn-row__end [data-cn-toggle="all-ireland-townlands"]')).toHaveCount(1);
  await expect(town.locator('.cn-chips [data-cn-toggle]')).toHaveCount(0);
  await expect(pane(page).locator('[data-cn-toggle="ni-townlands-1844"]')).toHaveCount(0);
  await town.locator('[data-cn-expand]').click();
  const panel = town.locator('.cn-panel');
  await expect(panel).toContainText('Northern Ireland');
  await expect(panel).toContainText('Republic of Ireland');
  await expect(panel).toContainText('By county · 32');
  await expect(panel).not.toContainText('1844');
  await panel.locator('[data-cn-more-parts$=":counties"]').click();
  await expect(town.locator('.cn-panel [data-cn-toggle="tyrone-townlands"]')).toHaveCount(1);
  await town.locator('.cn-panel [data-cn-toggle="cork-townlands"]').click();
  await expect.poll(() => loaded(page)).toEqual(expect.arrayContaining([expect.stringContaining('cork-townlands')]));
});

test('N13 council maps (one council\'s copy of a national map) wait in the opened row, beside the county maps', async ({ page }) => {
  await open(page);
  const town = row(page, 'townlands-townlands');
  const local = catalogue.series.find((s) => s.id === 'townlands-townlands').local;
  await expect(pane(page).locator('[data-cn-local]')).toHaveCount(0);
  await expect(town.locator('.cn-row__credit')).toContainText(`${local.length} council maps`);
  await expect(town.locator(`[data-cn-toggle="${local[0].id}"]`)).toHaveCount(0);
  await town.locator('[data-cn-expand]').click();
  const council = town.locator('.cn-sub', { hasText: 'Council maps' });
  for (const m of local) await expect(council.locator(`[data-cn-toggle="${m.id}"]`)).toHaveCount(1);
  await council.locator(`[data-cn-toggle="${local[0].id}"]`).click();
  await expect.poll(() => loaded(page)).toEqual(expect.arrayContaining([expect.stringContaining(local[0].id)]));
  // A row with one national map (Westmeath's municipal districts beside it) lists it too.
  await row(page, 'local-government-municipal-districts').locator('[data-cn-expand]').click();
  await expect(row(page, 'local-government-municipal-districts').locator('.cn-sub', { hasText: 'Council maps' })).toContainText('Westmeath');
  // Every row with several maps credits all their providers.
  await expect(row(page, 'counties-counties').locator('.cn-row__credit')).toContainText('Birch');
});

test('C08 a map\'s details page opens', async ({ page }) => {
  await open(page);
  await row(page, LGD).locator('[data-cn-expand]').click();
  await row(page, LGD).locator(`[data-cn-act="details"][data-map="${LGD_NEWEST}"]`).click();
  await expect(page.locator('#catalogueDetailView')).toBeVisible();
  await expect(page.locator('#catalogueDetailView')).toContainText('2022');
});

test('C09 provider and feature count are shown', async ({ page }) => {
  await open(page);
  await row(page, LGD).locator('[data-cn-expand]').click();
  // The opened row leaves out the title, authors and geometry (user, 2026-10-05).
  await expect(row(page, LGD).locator('.cn-panel .cn-mapdesc')).toBeVisible();
  await expect(row(page, LGD).locator('.cn-panel')).not.toContainText('Local Government Boundary Commission');
  // The opened row keeps its strip of chips (N54); a chip's hover names the provider.
  await expect(row(page, LGD).locator(`:scope > .cn-chips [data-cn-toggle="${LGD_NEWEST}"]`)).toHaveAttribute('title', /Local Government Boundary Commission/);
  await expect(row(page, 'electoral-divisions-wards').locator('.cn-row__credit')).toContainText(/462 Wards/);
});

test('C10 each chip takes the colour of its row (the loaded-layers panel shows the colour a map is drawn in: N56)', async ({ page }) => {
  await open(page);
  const colour = lgd.color;
  expect(colour).toMatch(/^#[0-9a-f]{6}$/);
  await expect(row(page, LGD).locator(`.cn-chips [data-cn-toggle="${LGD_NEWEST}"]`)).toHaveAttribute('style', new RegExp(`--c:${colour}`));
});

test('C11 thumbnails preview on hover', async ({ page }) => {
  await open(page);
  await row(page, LGD).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await row(page, LGD).locator('.catalogue-flat__toc-thumbwrap').hover();
  await expect(page.locator('.catalogue-flat__toc-thumbzoom--visible')).toHaveCount(1);
});

test('C12 each series shows its maps still to be added on request', async ({ page }) => {
  await open(page);
  const ded = catalogue.series.find((s) => s.id === 'electoral-divisions-district-electoral-divisions');
  const toggles = pane(page).locator('[data-cn-todo]');
  await expect(toggles).toHaveCount(ofKind('Boundary').filter((s) => s.todo?.length && !NO_MAPS.includes(s)).length);
  const r = row(page, ded.id);
  await expect(r.locator('.cn-chip--todo')).toHaveCount(0);
  await r.locator('[data-cn-todo]').click();
  await expect(r.locator('.cn-chip--todo')).toHaveCount(ded.todo.length);
  await expect(r.locator('[data-cn-todo]')).toHaveText(`Hide ${ded.todo.length} to be added`);
  await r.locator('[data-cn-todo]').click();
  await expect(r.locator('.cn-chip--todo')).toHaveCount(0);
  await expect(pane(page).locator('[data-cn-filter="toAdd"]')).toHaveCount(0);
});

test('C13 the contents panel jumps to any shelf or subject', async ({ page }) => {
  await open(page, 'cat=places');
  const btn = page.locator('#catalogueContents');
  await expect(btn).toBeVisible();
  await btn.click();
  const drawer = page.locator('.cn-drawer');
  await expect(drawer.locator('[role="dialog"]')).toBeVisible();
  await expect(drawer.locator('.cn-toc__link', { hasText: 'Water' }).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await btn.click();
  await page.locator('.cn-drawer__scrim').click({ position: { x: 10, y: 300 } });
  await expect(page.locator('.cn-drawer')).toHaveCount(0);
  await btn.click();
  await page.locator('.cn-drawer .cn-toc__link[data-cn-goto-section="cn-shelf-water"]').click();
  await expect(page.locator('.cn-drawer')).toHaveCount(0);
  await expect.poll(async () => {
    const [tabs, shelf] = await Promise.all([pane(page).locator('.cn-tabs').boundingBox(), pane(page).locator('#cn-shelf-water').boundingBox()]);
    return Math.abs(shelf.y - (tabs.y + tabs.height)) < 90;
  }).toBe(true);
  await expect(pane(page).locator('.cn-jump')).toHaveCount(0);
});

test('C14 elections on a shelf per body, with thumbnails, open in one click and link to their results', async ({ page }) => {
  // The previews come from the repository's own copy of what R2 serves, not over the network (one took
  // over 5 s on 28 December 2026); one missing there still fails the test.
  await page.route('https://data.civgraph.net/assets/thumbnails/**', (r) => {
    const file = path.join(ROOT, 'site', decodeURIComponent(new URL(r.request().url()).pathname));
    return fs.existsSync(file) ? r.fulfill({ path: file }) : r.fulfill({ status: 404, body: '' });
  });
  await open(page, 'cat=elections');
  const first = pane(page).locator('.cn-erow').first();
  await expect(first.locator('.catalogue-flat__toc-thumbwrap')).toHaveCount(1);
  await expect.poll(() => first.locator('img.catalogue-flat__toc-thumb').evaluate((img) => img.naturalWidth > 1)).toBe(true);
  await expect(first.locator('a.cn-iconbtn')).toHaveAttribute('href', /^\/browse\/elections\/[a-z0-9-]+$/);
  await expect(pane(page).locator('.cn-shelf__name').first()).toHaveText('Dáil');
  await first.locator('[data-cn-election-toggle]').click();
  await expect.poll(() => page.evaluate(() => Boolean(window.__civgraphTest2.app.elections?.activeEntry)), { timeout: 30000 }).toBe(true);
  await expect(first.locator('[data-cn-election-toggle]')).toHaveAttribute('aria-pressed', 'true');
});

test('C15 by-elections are one filter away', async ({ page }) => {
  await open(page, 'cat=elections');
  await openFilters(page);
  await pane(page).locator('[data-cn-filter="ekind"][data-value="by-election"]').click();
  const expected = catalogue.elections.filter((e) => e.kind === 'by-election').length;
  await expect(pane(page).locator('.cn-erow')).toHaveCount(expected);
  await expect(pane(page).locator('.cn-erow').first()).toContainText(/bye?-election/i);
});

test('C16 books keep their covers, View, Markdown and Archive.org, readable in both themes', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => { try { localStorage.setItem('theme', 'dark'); } catch { /* private */ } });
  await open(page, 'cat=books');
  const contrast = await pane(page).locator('.book-card [data-book-format="markdown"]').first().evaluate((btn) => {
    const rgb = (c) => (c.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);
    const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    let el = btn; let bg = 'rgba(0, 0, 0, 0)';
    while (el && /rgba\(0, 0, 0, 0\)|transparent/.test(bg)) { bg = getComputedStyle(el).backgroundColor; el = el.parentElement; }
    const a = lum(rgb(getComputedStyle(btn).color)); const b = lum(rgb(bg));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  expect(contrast).toBeGreaterThan(4.5);
  await expect(pane(page).locator('.book-card')).toHaveCount(books.length);
  const card = pane(page).locator('.book-card').filter({ has: page.locator('a', { hasText: 'Archive.org' }) }).first();
  await expect(card.locator('img').first()).toBeAttached();
  await pane(page).locator('.book-card [data-book-format="markdown"]').first().click();
  await expect(page.locator('#catalogueFlatView [data-cn-root]')).toHaveCount(0);
  await expect(page.locator('#catalogueFlatView')).not.toContainText('Failed to load', { timeout: 15000 });
});

test('C17 search finds places, each with its own buttons', async ({ page }) => {
  await open(page);
  await search(page, 'dungannon');
  await expect(pane(page).locator('.cn-place').first()).toBeVisible({ timeout: 20000 });
  await pane(page).locator('.cn-place summary').first().click();
  const strip = pane(page).locator('.cn-place__item .catalogue-search__action-strip[data-search-kind="feature"]').first();
  await expect(strip.locator('[data-catalogue-search-action="toggle-feature-load"]')).toBeVisible();
  await expect(strip.locator('[data-catalogue-search-action="copy-feature-url"]')).toBeAttached();
  await expect(strip.locator('[data-catalogue-search-action="download-feature"]')).toBeAttached();
  await expect(pane(page).locator('.cn-place__thumb img, .cn-place__thumb svg').first()).toBeAttached();
});

test('N69 places group by name and kind: a point shows a pin, a district lists its editions by year', async ({ page }) => {
  // The owner's choices of 28 Nov 2026: the gazetteer's LISBURN (a point) is a row of its own, apart
  // from the Local Government District of that name, whose row lists its editions by year.
  await open(page);
  await search(page, 'lisburn');
  const named = pane(page).locator('.cn-place', { has: page.locator('.cn-place__name', { hasText: /^LISBURN$/ }) });
  const town = named.filter({ has: page.locator('[data-map-id="place-names-gazetteer"]') });
  const lgd = named.filter({ has: page.locator('[data-map-id="lgd-1993"]') });
  await expect(town).toHaveCount(1, { timeout: 20000 });
  await expect(lgd).toHaveCount(1);
  // Named as searched, they lead the list: the district (more editions) first.
  await expect(pane(page).locator('.cn-place').first()).toHaveAttribute('data-cn-place-kind', 'Local Government District');
  await expect(lgd.locator('summary .cn-place__kind')).toHaveText('Local Government District · 3 editions');
  await expect(town.locator('summary .cn-place__kind')).toHaveText('Urban Place Name · 2015');
  // The district's closed row shows a shape; the town's its pin, an icon's size in the gazetteer's colour.
  await expect(lgd.locator('summary .cn-place__thumb--pin')).toHaveCount(0);
  const pin = town.locator('summary .cn-place__thumb--pin svg');
  await expect(pin).toBeVisible();
  const look = await pin.evaluate((svg) => ({ width: svg.getBoundingClientRect().width, fill: getComputedStyle(svg).fill }));
  expect(look.width).toBeLessThan(30);
  expect(look.fill).toBe('rgb(255, 102, 0)');
  // Opened, the district lists its editions oldest first, each with its shape and its own buttons.
  await lgd.locator('summary').click();
  await expect(lgd.locator('.cn-place__map')).toHaveText(['Local Government Districts 1973', 'Local Government Districts 1984', 'Local Government Districts 1993']);
  await expect(lgd.locator('.cn-place__item .cn-place__thumb--pin')).toHaveCount(0);
  await expect(lgd.locator('.cn-place__item .catalogue-search__action-strip')).toHaveCount(3);
});

test('N70 the section tabs and the filter button share one line at every desktop pane width, both themes', async ({ page }) => {
  // A live bug (owner, 28 Nov 2026): at a 760px pane the filter button dropped to a line of its own.
  test.setTimeout(240000);
  const VW = 1600;
  await page.setViewportSize({ width: VW, height: 900 });
  await open(page);
  for (const theme of ['light', 'dark']) {
    for (const width of [340, 380, 480, 564, 640, 707, 760, 1000]) {
      // The split keeps a dragged width as a share of the page (split.js); the theme is the reader's.
      await page.evaluate(([pct, t]) => {
        localStorage.setItem('civgraph.catalogueNext.split.v1', JSON.stringify({ manual: pct }));
        localStorage.setItem('theme', t);
      }, [(width / VW) * 100, theme]);
      await page.reload();
      await expect(pane(page).locator('[data-cn-results]')).toBeVisible({ timeout: 45000 });
      const tabs = pane(page).locator('.cn-tabs');
      const at = await tabs.evaluate((row) => {
        const box = (/** @type {Element | null} */ el) => /** @type {Element} */ (el).getBoundingClientRect();
        const elections = box(row.querySelector('[data-cn-tab="elections"]'));
        const filter = box(row.querySelector('[data-cn-act="filters"]'));
        const pane = box(document.querySelector('.pane--info'));
        return {
          pane: Math.round(pane.width),
          tops: [...row.querySelectorAll('.cn-tab, [data-cn-act="filters"]')].map((el) => Math.round(box(el).top)),
          electionsTop: Math.round(elections.top),
          filterTop: Math.round(filter.top),
          between: Math.round(filter.left - elections.right),
          inView: filter.right <= box(row).right + 1,
          clipped: [...row.querySelectorAll('.cn-tab')].filter((t) => t.scrollWidth > t.clientWidth + 1).length,
          overflow: row.scrollWidth - row.clientWidth,
        };
      });
      const label = `${theme} ${width}px pane (${at.pane}px)`;
      expect(Math.abs(at.pane - width), label).toBeLessThanOrEqual(2);
      expect(at.filterTop, label).toBe(at.electionsTop);
      expect(new Set(at.tops).size, label).toBe(1);
      expect(at.between, label).toBeGreaterThanOrEqual(0);
      expect(at.between, label).toBeLessThanOrEqual(8);
      expect(at.inView, label).toBe(true);
      expect(at.clipped, label).toBe(0);
      expect(at.overflow, label).toBeLessThanOrEqual(0);
    }
  }
});

test('C18 search finds maps (despite typos, by year) and elections (by constituency)', async ({ page }) => {
  await open(page);
  await search(page, 'townlnds');
  await expect(row(page, 'townlands-townlands')).toBeVisible();
  await search(page, 'wards 1992');
  await expect(pane(page).locator('.cn-chip--hit').first()).toContainText('1992');
  await search(page, 'dungannon');
  await expect(pane(page).locator('.cn-tabs [data-cn-tab="elections"] .cn-tab__count')).not.toHaveText('0');
  await pane(page).locator('.cn-tabs [data-cn-tab="elections"]').click();
  await expect(pane(page).locator('.cn-erow').first()).toContainText(/Dungannon/);
});

test('C19 search finds parties', async ({ page }) => {
  await open(page);
  await search(page, 'sinn fein');
  await expect(pane(page).locator('#cn-people-h')).toContainText('Parties', { timeout: 20000 });
  const parties = pane(page).locator('section[aria-labelledby="cn-people-h"]');
  await expect(parties.locator('.cn-person__name').first()).toHaveAttribute('href', /\/browse\/parties\//);
});

test('C20 Books and Tables leave the pane: both are in Browse (Phelim Birch, 2026-10-08)', async ({ page }) => {
  await open(page);
  await expect(pane(page).locator('[data-cn-act="tables"]')).toHaveCount(0);
  await expect(pane(page).locator('[data-cn-tab="books"]')).toHaveCount(0);
});

test('C21 an old card link lands on its series, opened', async ({ page }) => {
  await open(page, 'flat-card-flat-lgds');
  await expect(row(page, LGD).locator('[data-cn-expand]')).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(() => route(page)).toBe(`series/${LGD}`);
});

test('C22 the History, Back and Home controls are still there', async ({ page }) => {
  await open(page);
  await expect(page.locator('#catalogueHistory')).toBeAttached();
  await expect(page.locator('#catalogueHome')).toBeAttached();
});

test('C23 the sections are what a map draws, then Elections; Boundaries first', async ({ page }) => {
  await open(page);
  // The five sections; the filter button after them takes a tab's look but is not one (N66).
  const tabs = pane(page).locator('.catalogue-flat__sections .catalogue-flat__section-tab[data-cn-tab]');
  await expect(tabs).toHaveCount(5);
  await expect(tabs).toContainText(['Boundaries', 'Places', 'Statistics', 'Scanned', 'Elections']);
  await expect(tabs.first()).toHaveAttribute('aria-current', 'true');
  // Each section counts its maps, not its rows (Phelim Birch, 2026-10-10); Statistics its
  // topics (owner, 9 Dec 2026), which are inside its series' rows since 21 Dec 2026: a series
  // without topics of its own lists its maps.
  for (const [id, kind] of SECTION_TABS) await expect(pane(page).locator(`[data-cn-tab="${id}"] .cn-tab__count`)).toHaveText((id === 'statistics' ? ofKind(kind).reduce((n, s) => n + (s.topics?.length || s.members.length), 0) : mapsOf(kind)).toLocaleString('en-GB'));
  // The line under the tabs gives the same map count as the tab (QA 2026-11-11, M3: it said
  // "324 maps" beside "Boundaries 343"), in Phelim Birch's words since 18 Dec 2026.
  await expect(pane(page).locator('.cn-summary--count')).toContainText(`series with ${mapsOf('Boundary').toLocaleString('en-GB')} total maps`);
  // Among the boundaries, People & Places is called Census & Statistical Areas.
  await expect(pane(page).locator('#cn-shelf-people-and-places .cn-shelf__name')).toHaveText('Census & Statistical Areas');
  // Government & Administration and Elections & Representation split into Current and Former;
  // every other shelf lists its series without subject headings.
  await expect(pane(page).locator('#cn-shelf-government-and-administration .cn-subject__head')).toContainText(['Current', 'Former']);
  await expect(pane(page).locator('#cn-shelf-land-divisions .cn-subject__head')).toHaveCount(0);
});

/* ------------------------------------------------------------------ new */

test('N01 filters narrow the list in place: where, kind, years', async ({ page }) => {
  await open(page);
  await openFilters(page);
  const all = await pane(page).locator('.cn-row').count();
  await pane(page).locator('[data-cn-filter="scope"][data-value="Northern Ireland"]').click();
  const ni = await pane(page).locator('.cn-row').count();
  expect(ni).toBeLessThan(all);
  for (const meta of (await pane(page).locator('.cn-row__meta').allTextContents()).slice(0, 25)) expect(meta).toContain('NI');
  await pane(page).locator('[data-cn-filter="scope"][data-value=""]').click();
  await expect(pane(page).locator('[data-cn-filter="scope"]')).toHaveText(['All', 'NI', 'ROI', 'All-island']);
  // The kind is the section now, not a filter.
  await expect(pane(page).locator('[data-cn-filter="kind"]')).toHaveCount(0);
  await pane(page).locator('[data-cn-tab="places"]').click();
  await expect(pane(page).locator('.cn-row')).toHaveCount(ofKind('Places').length);
  await expect.poll(() => route(page)).toBe('places');
  await pane(page).locator('[data-cn-tab="boundaries"]').click();
  await expect(pane(page).locator('.cn-row')).toHaveCount(all);
  const from = pane(page).locator('[data-cn-range="from"][data-key="maps"]');
  await from.focus();
  await page.keyboard.press('End');
  // No readout under the slider now: the line above the list says what the years leave.
  await expect(pane(page).locator('[data-cn-years-out]')).toHaveCount(0);
  await expect(pane(page).locator('.cn-summary__filtered')).toContainText('from 2020 on');
  await expect.poll(() => pane(page).locator('.cn-row').count()).toBeLessThan(all);
  // With years chosen, maps with no date leave unless the reader includes them.
  await expect(row(page, 'civil-parishes-civil-parishes')).toHaveCount(0);
  await pane(page).locator('[data-cn-undated]').check();
  await expect(row(page, 'civil-parishes-civil-parishes')).toHaveCount(1);
  await expect(row(page, 'civil-parishes-baronies')).toHaveCount(1);
  await pane(page).locator('[data-cn-undated]').uncheck();
  await pane(page).locator('[data-cn-act="years-reset"]').click();
  await expect(pane(page).locator('.cn-row')).toHaveCount(all);
});

test('N14 with years chosen, the maps in those years lead their row', async ({ page }) => {
  await open(page);
  await openFilters(page);
  const to = pane(page).locator('[data-cn-year="to"][data-key="maps"]');
  await to.fill('1930');
  await to.press('Enter');
  await to.blur();
  const chips = row(page, 'counties-counties').locator('.cn-chips [data-cn-toggle]');
  await expect(chips.first()).toHaveText('1927');
  await expect(chips.nth(1)).toHaveText('1922');
});

test('N15 the 1911 County Electoral Divisions (Paddy Matthews) are listed and draw', async ({ page }) => {
  await open(page);
  const r = row(page, 'electoral-divisions-county-electoral-divisions--ireland');
  await expect(r.locator('.cn-row__credit')).toContainText('Matthews');
  await r.locator('[data-cn-toggle="county-ed-1911"]').click();
  await expect.poll(() => loaded(page)).toEqual(expect.arrayContaining([expect.stringContaining('county-ed-1911')]));
});

test('N15b a row whose maps are all still to be added says so, lists them on request and offers nothing to load', async ({ page }) => {
  // The six rows of 21 Nov 2026 (Administrative Counties (Ireland), Superintendent Registrars' Districts, the three
  // Poor Law Unions rows, Towns under the Towns Improvement Act): every edition is to be added. Hidden by default since
  // 23 Dec 2026 (W63): the switch in the filter box shows them.
  await open(page);
  await pane(page).locator('[data-cn-act="filters"]').click();
  await pane(page).locator('[data-cn-without-maps]').check();
  const r = row(page, 'local-government-towns-improvement-act-towns');
  await expect(r.locator('.cn-badge--todo')).toHaveText('To be added');
  await expect(r.locator('[data-cn-toggle]')).toHaveCount(0);
  await expect(r.locator('[data-cn-expand]')).toHaveCount(0);
  await r.locator('[data-cn-todo]').click();
  await expect(r.locator('.cn-chip--todo').first()).toBeVisible();
});

test('the Poor Law Unions are shown again (27 Dec 2026): no edition is to be added, and those of 1851 to 1901 say Incomplete', async ({ page }) => {
  await open(page);
  for (const id of ['local-government-poor-law-unions--roi', 'local-government-poor-law-unions', 'local-government-poor-law-unions--ireland']) {
    await expect(row(page, id).locator('.cn-badge--todo')).toHaveCount(0);
  }
  const { maps } = JSON.parse(require('node:fs').readFileSync('data/catalogue/catalogue.json', 'utf8'));
  for (const id of ['1851', '1871', '1881', '1885-09-30', '1886-09-30', '1891', '1891-09-30', '1901']) expect(maps[`plu-${id}`].status, id).toBe('incomplete');
  for (const id of ['1911', '1921']) expect(maps[`plu-${id}`].status, id).toBe('ready');
});

test('W63a categories with no maps are left out until asked for; the choice is kept, and is not a filter', async ({ page }) => {
  // Owner, 23 Dec 2026: "Can we make it so the visibility of categories with no maps can be toggled on and off, with
  // these categories not visible by default?"
  const bare = NO_MAPS.filter((s) => s.kind === 'Boundary');
  test.skip(!bare.length, 'every category has a map');
  const all = ofKind('Boundary').length;
  await open(page);
  for (const s of bare) await expect(row(page, s.id)).toHaveCount(0);
  await expect(pane(page).locator('.cn-row')).toHaveCount(all - bare.length);
  const line = pane(page).locator('.cn-summary--count');
  await expect(line).toContainText(`${all - bare.length} series with`);
  const maps = (await line.textContent()).match(/with ([\d,]+) total maps/)[1];
  await pane(page).locator('[data-cn-act="filters"]').click();
  const box = pane(page).getByRole('checkbox', { name: `Show categories with no maps ${bare.length}` });
  await expect(box).not.toBeChecked();
  // By the keyboard; the focus stays on it.
  await box.focus();
  await page.keyboard.press('Space');
  await expect(box).toBeChecked();
  await expect(box).toBeFocused();
  for (const s of bare) await expect(row(page, s.id).locator('.cn-badge--todo')).toHaveText('To be added');
  // They are series, and no maps.
  await expect(line).toContainText(`${all} series with ${maps} total maps`);
  await expect(pane(page).locator('[data-cn-act="filters"]')).toHaveAttribute('aria-label', 'Filters');
  // Kept for the session, on a reload and in another section and back.
  await page.reload();
  await expect(pane(page).locator('.cn-row').first()).toBeVisible({ timeout: 45000 });
  await expect(pane(page).locator('.cn-row')).toHaveCount(all);
  // A section where every category has a map has nothing to switch.
  await pane(page).locator('[data-cn-act="filters"]').click();
  await pane(page).locator('[data-cn-tab="historic"]').click();
  await expect(pane(page).locator('[data-cn-without-maps-wrap]')).toBeHidden();
  await pane(page).locator('[data-cn-tab="boundaries"]').click();
  await pane(page).locator('[data-cn-without-maps]').uncheck();
  await expect(pane(page).locator('.cn-row')).toHaveCount(all - bare.length);
});

test('W63b a search finds a category with no maps and says it has none; a link opens it', async ({ page }) => {
  test.skip(!NO_MAPS.some((s) => s.id === 'local-government-towns-improvement-act-towns'), 'it has a map now');
  const id = 'local-government-towns-improvement-act-towns';
  await open(page);
  await page.locator('#searchInput').fill('towns improvement act');
  await expect(row(page, id)).toBeVisible();
  await expect(row(page, id).locator('.cn-badge--todo')).toHaveText('To be added');
  await expect(pane(page).locator('.cn-summary--count')).toContainText('1 category found with no maps yet.');
  // From another section, which has nothing for it, the way across.
  await pane(page).locator('[data-cn-tab="places"]').click();
  await expect(pane(page).locator('.cn-empty')).toContainText('1 category in boundaries found with no maps yet.');
  await pane(page).locator('.cn-empty [data-cn-tab="boundaries"]').click();
  await expect(row(page, id)).toBeVisible();
  await page.locator('#searchInput').fill('');
  await expect(row(page, id)).toHaveCount(0);
  const otherEmpty = NO_MAPS.find((s) => s.kind === 'Boundary' && s.id !== id)?.id;
  // Its address, and one of its maps' (from Browse): the row, with the maps to come hidden until asked for; the others stay out.
  for (const hash of [`cat=series/${id}`, 'cat=map/tia-towns-ni-1937-04-01']) {
    await page.goto('about:blank');
    await page.evaluate(() => {});
    await open(page, hash, { shelves: 'closed' });
    await expect(row(page, id)).toBeInViewport();
    await expect(row(page, id).locator('.cn-chip--todo')).toHaveCount(0);
    await expect(row(page, id).locator('[data-cn-todo]')).toHaveAttribute('aria-pressed', 'false');
    await row(page, id).locator('[data-cn-todo]').click();
    await expect(row(page, id).locator('.cn-chip--todo')).toHaveCount(6);
    if (otherEmpty) await expect(row(page, otherEmpty)).toHaveCount(0);
    await expect(pane(page).locator('[data-cn-without-maps]')).not.toBeChecked();
  }
});

test('N16 a row keeps its chips to one line; "+N more" shows the rest and "Hide" puts them back', async ({ page }) => {
  await open(page);
  const r = row(page, 'local-government-local-authorities');
  const chips = r.locator('.cn-chips [data-cn-toggle]:visible');
  const top = async () => new Set(await chips.evaluateAll((els) => els.map((el) => el.offsetTop))).size;
  expect(await top()).toBe(1);
  const short = await chips.count();
  await r.locator('[data-cn-more]').click();
  await expect.poll(() => chips.count()).toBeGreaterThan(short);
  await expect(r.locator('[data-cn-fewer]')).toHaveText('Hide');
  await r.locator('[data-cn-fewer]').click();
  await expect(chips).toHaveCount(short);
  await expect(r.locator('[data-cn-more]:visible')).toHaveCount(1);
});

test('N17 council maps follow their edition; hovers name the unit; parts download; compare keeps the place', async ({ page }) => {
  await open(page);
  // Hover text: date · providers · count in the map's own unit.
  await expect(row(page, 'counties-counties').locator('.cn-chips [data-cn-toggle]').first()).toHaveAttribute('title', /· 32 Counties$/);
  // The 2019 ED council maps show with the 2019 edition only.
  const ed = row(page, 'electoral-divisions-electoral-divisions');
  await ed.locator('[data-cn-expand]').click();
  await openPick(ed, '2019 (current)');
  await expect(ed.locator('.cn-sub', { hasText: 'Council maps' })).toContainText('Dublin City & County');
  await openPick(ed, '1997');
  await expect(ed.locator('.cn-sub', { hasText: 'Council maps' })).toHaveCount(0);
  // Parts have their own download.
  const town = row(page, 'townlands-townlands');
  await town.locator('[data-cn-expand]').click();
  await expect(town.locator('.cn-sub', { hasText: 'Parts' }).locator('[data-cn-act="downloads"]').first()).toBeVisible();
  await expect(town.locator('.cn-sub', { hasText: 'Parts' })).toContainText('Cork, Dublin and Galway cities and islands');
  // Starting a comparison leaves the list where it was.
  const scroller = await page.evaluate(() => { const el = document.querySelector('#catalogueFlatView [data-cn-root]').closest('.pane__content, .catalogue-flat, .pane') ; return !!el; });
  expect(scroller).toBe(true);
  const before = await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)).map((e) => e.scrollTop));
  await page.evaluate(() => window.uiController._catalogueNext.startCompare('counties-ireland-1955', 'counties-ireland-1957'));
  await page.waitForTimeout(800);
  const after = await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)).map((e) => e.scrollTop));
  expect(after).toEqual(before);
});

test('N18 shelves start closed; a link to a set opens its section, shelf and row', async ({ page }) => {
  await open(page, '', { shelves: 'closed' });
  const toggles = pane(page).locator('[data-cn-shelf]');
  expect(await toggles.count()).toBeGreaterThan(3);
  for (const v of await toggles.evaluateAll((els) => els.map((e) => e.getAttribute('aria-expanded')))) expect(v).toBe('false');
  // Boundaries gathers its environment rows on one shelf; the key explains the chip dots.
  await expect(pane(page).locator('.cn-shelf__name', { hasText: /^Environment$/ })).toHaveCount(1);
  await expect(pane(page).locator('.cn-key')).toContainText('Incomplete');
  // Scanned (the section id historic) lists its rows straight.
  await pane(page).locator('[data-cn-tab="historic"]').click();
  await expect(pane(page).locator('.cn-shelf__head, .cn-subject__head')).toHaveCount(0);
  await expect(pane(page).locator('.cn-row').first()).toBeVisible();
  // Surfaces & Scans is merged into it (Phelim Birch, 15 Nov 2026; owner, 18 Dec 2026): its rows are here, not under Places.
  for (const id of SURFACES_AND_SCANS) await expect(row(page, id)).toHaveCount(1);
  await pane(page).locator('[data-cn-tab="places"]').click();
  for (const id of SURFACES_AND_SCANS) await expect(row(page, id)).toHaveCount(0);
  await pane(page).locator('[data-cn-tab="historic"]').click();
  // Orthophotography Coverage, line maps and not scans, is under Places (Phelim Birch, Dec 2026); Road Traffic
  // Collisions are under Statistics (15 Nov 2026).
  await expect(row(page, 'aerial-imagery-and-elevation-osni-orthophoto-coverage')).toHaveCount(0);
  await pane(page).locator('[data-cn-tab="statistics"]').click();
  // Statistics has a row for each series under its two categories, the collisions among Other's
  // (Phelim Birch, 13, 14 and 21 Dec 2026).
  await expect(pane(page).locator('.cn-shelf__head')).toHaveCount(0);
  await expect(pane(page).locator('.cn-category')).toHaveText(STATISTIC_CATEGORIES.map((c) => c.name));
  await expect(pane(page).locator('.cn-row__name')).toHaveText(STATISTIC_ROWS.map((s) => s.name));
  const collisions = row(page, 'roads-and-traffic-psni-road-traffic-collisions');
  await expect(collisions).toBeVisible();
  await expect(collisions.locator('.cn-chip__label')).toHaveText(['2018 (Northern Ireland)', '2017 (Northern Ireland)', '2016 (Northern Ireland)', '2015 (Northern Ireland)', '2014 (Northern Ireland)', 'Rates 2014–2016 (Republic of Ireland)', '2013 (Northern Ireland)', 'Rates 2011–2013 (Republic of Ireland)']);
  // From there, a link to Provinces goes to Boundaries with its shelf and row open.
  await page.evaluate(() => { location.hash = 'cat=series/counties-provinces'; });
  await expect(pane(page).locator('[data-cn-tab="boundaries"]')).toHaveAttribute('aria-current', 'true');
  await expect(row(page, 'counties-provinces').locator('[data-cn-expand]')).toHaveAttribute('aria-expanded', 'true');
  await expect(row(page, 'counties-provinces')).toBeVisible();
  await expect(row(page, 'counties-provinces')).toBeInViewport();
});

test('N19 a link that opens one map (Browse) opens its row at that map', async ({ page }) => {
  await open(page, 'layers=eds-1983', { shelves: 'closed' });
  const ed = row(page, 'electoral-divisions-electoral-divisions');
  await expect(ed.locator('[data-cn-expand]')).toHaveAttribute('aria-expanded', 'true');
  await expect(ed).toBeVisible();
  await expectPicked(ed, '1983');
});

test('N20 placeholders, transport order, constituency hovers and dates', async ({ page }) => {
  await open(page);
  // Every Statistics row whose maps are all still to come says so. Since the census statistics
  // became map overlays (src/census-overlay.mjs, 2026-11-01) there may be none left to come.
  await pane(page).locator('[data-cn-tab="statistics"]').click();
  const stats = ofKind('Statistics').filter((s) => s.members.every((m) => catalogue.maps[m.id].status === 'placeholder'));
  for (const s of stats.slice(0, 5)) await expect(row(page, s.id).locator('.cn-badge--todo')).toHaveCount(1);
  // Transport: routes and networks first, and road defects last (Phelim Birch's reviews, 11 Nov and
  // Dec 2026).
  await pane(page).locator('[data-cn-tab="places"]').click();
  const names = await pane(page).locator('#cn-shelf-transport .cn-row__name').allTextContents();
  expect(names[0]).toBe('Roads');
  // The collision rows are one since Phelim Birch's review of 12 Nov 2026 (#46/#47), listed under
  // Statistics since his comment of 15 Nov 2026; and "NI" left the defects row (#49).
  expect(names.slice(-4)).toEqual(['Potholes', 'Surface Defects', 'Way Points', 'GDF2s']); // the document's order (owner, 26 Dec 2026)
  expect(names).not.toContain('Road Traffic Collisions');
  // Water runs in the document's order (the shelf's `first` list; the coast opened it before 26 Dec 2026).
  expect((await pane(page).locator('#cn-shelf-water .cn-row__name').allTextContents())[0]).toBe('Coast');
  // A constituency map's hover gives no election-day date; its label keeps the year.
  await pane(page).locator('[data-cn-tab="boundaries"]').click();
  // Boundaries has a Water shelf of its own, as Places & routes does (Phelim Birch, 15 Nov 2026).
  await expect(pane(page).locator('#cn-shelf-water')).toHaveCount(1);
  await expect(pane(page).locator('#cn-shelf-water [data-cn-series="water-quality-water-bodies"]').first()).toHaveCount(1);
  const wm = row(page, 'constituencies-parliamentary-constituencies').locator('.cn-chips [data-cn-toggle="pc-2023"]');
  // In force 29 Nov 2023 (S.I. 2023/1230, art. 1(2); B17 C-O101, owner 22 Dec 2026), not an election day.
  await expect(wm).toHaveText(/2023/);
  expect(await wm.getAttribute('title')).not.toMatch(/July/);
  // Exact dates; Fingal's polling stations count in both their years; Gaeltacht's generalised map is a version.
  expect(catalogue.maps['dublin-electoral-counties-1985'].date).toBe('1985-04-03');
  expect(catalogue.maps['eds-1986'].date).toBe('1986-04-12');
  expect(catalogue.maps['fingal-polling-station-data'].years).toEqual([2011, 2016]);
  const g = catalogue.series.find((s) => s.id === 'language-and-gaeltacht-gaeltacht-areas');
  expect(g.members.find((m) => m.id === 'tailte-gaeltacht-boundaries-generalised-20m').of).toBe('tailte-gaeltacht-boundaries-ungeneralised'); // the full-detail map leads (owner's decision 5, 21 Dec 2026)
  // Every main map with other versions says how it differs: none is "<row> (main)".
  for (const s of catalogue.series) for (const m of s.members) if (s.members.some((v) => v.of === m.id)) expect(m.version, `${s.id} ${m.id}`).toBeTruthy();
  // Pre-partition Westminster maps are one all-island map each, with no parts.
  expect(catalogue.maps['pc-1885-ireland'].parts).toBeUndefined();
  expect(catalogue.maps['pc-1918-ireland'].parts).toBeUndefined();
  // The 2001 copy of the 1993 wards is off the list (Phelim Birch, 30 Nov 2026); its address leads to them.
  await expect(pane(page).locator('[data-cn-toggle="wards-2001"]')).toHaveCount(0);
  expect(catalogue.mapLinks['wards-2001'] ?? catalogue.redirects['wards-2001']).toBeTruthy();
});

test('N28 live planning maps show their snapshot date alone (Phelim Birch, 29 Dec 2026)', async ({ page }) => {
  // data.gov.ie's national extract (ETL) of 20 Apr 2026; Roscommon's live layer, fetched 8 Jul 2026.
  const national = catalogue.maps['roi-national-planning-applications'];
  const roscommon = catalogue.maps['oda-map-00115-planning-application-boundaries-roscommon'];
  expect([national.date, national.dateAsAt]).toEqual(['2026-04-20', true]);
  expect([roscommon.date, roscommon.dateAsAt]).toEqual(['2026-12-20', true]);
  expect(roscommon.dateNote).toMatch(/20 Dec 2026/);
  // Maps not dated that way read as before.
  expect(catalogue.maps['pc-2023'].dateAsAt).toBeUndefined();
  await open(page);
  await pane(page).locator('[data-cn-tab="boundaries"]').click();
  const r = row(page, 'planning-applications-and-registers-planning-application-boundaries');
  await r.scrollIntoViewIfNeeded();
  // A one-map row carries its map's hover line on the row title (its Add button has none).
  const title = r.locator('[data-cn-expand="planning-applications-and-registers-planning-application-boundaries"]');
  expect(await title.getAttribute('title')).toMatch(/^20 Apr 2026/);
});

test('N02 every view has an address; Back and Forward move between them', async ({ page }) => {
  await open(page, `cat=series/${LGD}`);
  await expect(row(page, LGD).locator('[data-cn-expand]')).toHaveAttribute('aria-expanded', 'true');
  await expect(row(page, LGD)).toBeInViewport();
  await pane(page).locator('.cn-tabs [data-cn-tab="elections"]').click();
  await expect.poll(() => route(page)).toBe('elections');
  await page.goBack();
  await expect.poll(() => route(page)).toBe(`series/${LGD}`);
  await expect(row(page, LGD).locator('[data-cn-expand]')).toHaveAttribute('aria-expanded', 'true');
  await page.goForward();
  await expect.poll(() => route(page)).toBe('elections');
  await expect(pane(page).locator('.cn-erow').first()).toBeVisible();
});

test('N03 arrow keys move along a row\'s editions', async ({ page }) => {
  await open(page);
  const chips = row(page, LGD).locator('.cn-chips button.cn-chip:visible');
  await chips.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(chips.nth(1)).toBeFocused();
  await page.keyboard.press('End');
  await expect(chips.last()).toBeFocused();
});

test('N04 two editions can be compared, chosen in turn from the row\'s Compare', async ({ page }) => {
  await open(page);
  await row(page, LGD).locator('.cn-row__end [data-cn-act="row-compare"]').click();
  await menuItem(page, lgd.members[0].label).first().click();
  await expect(page.locator('.cn-menu')).toContainText(`Compare ${lgd.members[0].label} with`);
  await menuItem(page, '1993').first().click();
  // One line under the map: no card over the list or the map.
  const controls = page.locator('#statisticStrip .compare-controls');
  await expect(controls).toBeVisible({ timeout: 30000 });
  await expect(controls.locator('[data-compare-fade]')).toBeFocused();
  // Only the map in front names its areas.
  const named = () => page.evaluate(() => [...window.__civgraphTest2.app.mapController.renderer.layers.values()].map((r) => Boolean(r.labelsBehind)));
  expect(await named()).toEqual([true, false]);
  await controls.locator('[data-compare-flip]').click();
  await controls.locator('[data-compare-flip]').click();
  await expect(controls.locator('[data-compare-fade]')).toHaveValue('100');
  await controls.locator('[data-compare-end]').click();
  // Both are still on the map: their key takes the compare line's place.
  await expect(controls).toHaveCount(0);
  await expect(page.locator('#statisticStrip .map-key__map')).toHaveCount(2);
  expect(await named()).toEqual([false, false]);
});

test('N05 What\'s here? (button hidden for now) still answers by address', async ({ page }) => {
  await open(page, 'cat=here/-6.66/54.5');
  await expect(pane(page).locator('.cn-here__head h3')).toHaveText("What's here");
  await expect(pane(page).locator('.cn-row').first()).toBeVisible();
  await expect(pane(page).locator('[data-cn-act="pick-here"]')).toHaveCount(0);
  await expect(pane(page).locator('[data-cn-filter="onMap"]')).toHaveCount(0);
});

test('N06 opening a row keeps its strip of chips; "Details for" chooses a map, by its name on the strip, and opens its facts', async ({ page }) => {
  await open(page);
  await row(page, LGD).locator('[data-cn-expand]').click();
  const r = row(page, LGD);
  // No timeline in the row: the slider under the map is the timeline (Phelim Birch's notes, 19 Nov 2026).
  await expect(r.locator('.cn-tl, .cn-tick')).toHaveCount(0);
  // The menu lists the strip's maps in the strip's order, by the chips' own names (Phelim Birch, 25 Nov 2026).
  const stripLabels = await r.locator(':scope > .cn-chips .cn-chip[data-cn-toggle] .cn-chip__label').allTextContents();
  const options = await picker(r).locator('option').allTextContents();
  expect(options).toEqual(stripLabels);
  expect(options).toEqual(lgd.members.filter((m) => !m.of).map((m) => m.label));
  // The chosen map has its Zoom, Download and Details beside the menu.
  await expect(r.locator('.cn-picker [data-cn-act="details"]')).toHaveCount(1);
  await openPick(r, '1985');
  // Its description, in place of its date (owner, 26 Dec 2026).
  await expect(r.locator('.cn-panel .cn-mapdesc')).toContainText('1985');
  await expect(r.locator('.cn-panel dt', { hasText: 'Date' })).toHaveCount(0);
  await expect(r.locator('.cn-ed__title')).toHaveCount(0);
  await expect.poll(() => route(page)).toMatch(new RegExp(`^series/${LGD}/`));
});

test("N06b a map's note is not in the first load: the first opened row asks for the notes, once, and shows them with the facts", async ({ page }) => {
  const noted = catalogue.series.flatMap((s) => (s.members.length === 1 ? [] : s.members.filter((m) => !m.of && catalogue.maps[m.id]?.note).map((m) => ({ s, m }))));
  // A row whose maps Phelim Birch has not described: a described map's note is not shown (owner, 26 Dec 2026).
  const NOTED = 'electoral-divisions-district-electoral-divisions';
  const [first] = noted.filter(({ s }) => s.id === NOTED);
  const other = first.s.members.find((m) => !m.of && m.id !== first.m.id);
  const asked = [];
  page.on('request', (r) => { if (r.url().includes('view=map-notes')) asked.push(r.url()); });
  /** @type {() => void} */
  let release = () => {};
  const held = new Promise((resolve) => { release = () => resolve(undefined); });
  await page.route('**/_api/catalogue?view=map-notes*', async (r) => { await held; await r.continue(); });
  await open(page);
  expect(asked).toEqual([]);
  await row(page, NOTED).locator('[data-cn-expand]').click();
  await openPick(row(page, NOTED), first.m.label);
  const facts = row(page, NOTED).locator('.cn-panel .cn-facts');
  await expect(facts).toBeVisible();
  await expect(facts.locator('dt', { hasText: 'Note' })).toHaveCount(0);
  release();
  // The note comes last, whole, and once.
  await expect(facts.locator('dt').last()).toHaveText('Note');
  await expect(facts.locator('dt', { hasText: 'Note' })).toHaveCount(1);
  await expect(facts.locator('dd').last()).toHaveText(catalogue.maps[first.m.id].note.replace(/\s+/g, ' ').trim());
  // Kept: another map chosen, then this one again, and its note is drawn with no second request.
  await openPick(row(page, NOTED), other.label);
  await expect(facts.locator('dt', { hasText: 'Note' })).toHaveCount(0);
  await openPick(row(page, NOTED), first.m.label);
  await expect(facts.locator('dd').last()).toHaveText(catalogue.maps[first.m.id].note.replace(/\s+/g, ' ').trim());
  expect(asked).toHaveLength(1);
});

test('N07 the archived classic catalogue (/maps/classic/) is unchanged', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(window, 'CIVGRAPH_CATALOGUE', { value: 'classic', writable: false }); });
  await page.goto('/maps/');
  await expect(page.locator('#catalogueFlatView .catalogue-flat__sections')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('#catalogueFlatView')).toHaveAttribute('data-rendered', 'true');
  await expect(page.locator('[data-cn-root]')).toHaveCount(0);
});

test('N08 elections: grouped bodies, and where they were held', async ({ page }) => {
  await open(page, 'cat=elections');
  const devolved = ['northern-ireland-assembly', 'parliament-of-northern-ireland', 'northern-ireland-constitutional-convention', 'northern-ireland-forum-for-political-dialogue'];
  // One shelf per body group, in order; no body filter any more.
  await expect(pane(page).locator('.cn-shelf__name')).toHaveText(['Dáil', 'Seanad', 'Westminster', 'NI Devolved', 'NI local', 'Irish local', 'Pre-partition local', 'European', 'Referendum', 'Presidential']);
  await expect(pane(page).locator('[data-cn-filter="body"]')).toHaveCount(0);
  await expect(pane(page).locator('#cn-shelf-e-ni-devolved .cn-erow')).toHaveCount(generals.filter((e) => devolved.includes(e.bodySlug)).length);
  const ni = pane(page).locator('[data-cn-filter="escope"][data-value="Northern Ireland"]');
  await openFilters(page);
  await ni.click();
  // The 1921 Northern Ireland general election is on the Dáil shelf too (alsoListed), so it is two rows.
  await expect(pane(page).locator('.cn-erow')).toHaveCount(rowsOf(generals.filter((e) => heldIn(e, 'Northern Ireland'))));
  await ni.click();
  await expect(pane(page).locator('.cn-erow')).toHaveCount(rowsOf(generals));
  await expect(pane(page).locator('.cn-jump, .cn-hist')).toHaveCount(0);
});

test('W16 an election also listed under a second body is on both shelves, one record turned on from either', async ({ page }) => {
  await open(page, 'cat=elections');
  const key = 'dail-eireann__1918-12-14';
  await expect(pane(page).locator(`#cn-shelf-e-dail [data-cn-election="${key}"]`)).toHaveCount(1);
  const westminster = pane(page).locator(`#cn-shelf-e-westminster [data-cn-election="${key}"]`);
  await expect(westminster).toHaveCount(1);
  // No tag names its body (Phelim Birch, Dec 2026); the Westminster shelf's count includes it.
  await expect(westminster.locator('.cn-badge')).toHaveCount(0);
  const onShelf = catalogue.elections.filter((e) => e.kind !== 'by-election' && e.bodySlug === 'house-of-commons-of-the-united-kingdom').length + 1;
  await expect(pane(page).locator('#cn-shelf-e-westminster .cn-erow')).toHaveCount(onShelf);
  // Turned on from one shelf, both rows show it on the map.
  await westminster.locator('[data-cn-election-toggle]').click();
  await expect(pane(page).locator(`#cn-shelf-e-dail [data-cn-election="${key}"] [data-cn-election-toggle]`)).toHaveAttribute('aria-pressed', 'true', { timeout: 30000 });
});

test('W19 the European shelf lists each year 1979-2019 as one entry for both elections; 2024 alone', async ({ page }) => {
  await open(page, 'cat=elections');
  const shelf = pane(page).locator('#cn-shelf-e-european');
  const european = generals.filter((e) => ['ireland-european', 'european-parliament'].includes(e.bodySlug));
  // Nine entries and the Republic's 2024 election, which Northern Ireland, out of the EU, did not hold.
  await expect(shelf.locator('.cn-erow')).toHaveCount(european.length);
  await expect(shelf.locator('.cn-erow--group')).toHaveCount(9);
  await expect(shelf.locator('[data-cn-election="ireland-european__2024-06-07"]')).toHaveCount(1);
  await expect(shelf.locator('[data-cn-election="european-parliament__2019-05-23"], [data-cn-election="ireland-european__2019-05-24"]')).toHaveCount(0);
  const y2019 = shelf.locator('[data-cn-election="european-parliament-2019"]');
  await expect(y2019.locator('.cn-erow__title')).toHaveText('2019 European Parliament election');
  await expect(y2019.locator('.cn-badge')).toHaveCount(0);
  // Each election keeps its own results page.
  await expect(y2019.locator('.cn-erow__members a')).toHaveText(['Republic of Ireland', 'Northern Ireland']);
  await expect(y2019.locator('.cn-erow__members a').first()).toHaveAttribute('href', '/browse/elections/ireland-european-2019-05-24');
  await expect(y2019.locator('.cn-erow__members a').last()).toHaveAttribute('href', '/browse/elections/european-parliament-2019-05-23');
  // Held in both places: each Where filter keeps it.
  await openFilters(page);
  for (const scope of ['Northern Ireland', 'Republic of Ireland']) {
    const chip = pane(page).locator(`[data-cn-filter="escope"][data-value="${scope}"]`);
    await chip.click();
    await expect(pane(page).locator('[data-cn-election="european-parliament-2019"]')).toHaveCount(1);
    await chip.click();
  }
});

/** The group open on the map: its key, the member shown and the members' maps, as the manager holds them. */
const groupState = (page) => page.evaluate(() => {
  const el = window.__civgraphTest2?.elections;
  return el?.activeGroup ? { key: el.activeGroup.entry.key, shown: el.activeEntry?.key, members: el.activeGroup.members.map((m) => m.entry.key) } : null;
});

for (const group of GROUPED) {
  test(`W19 ${group.id}: one Open draws every election, each in its own colours, with a tab each; Open again takes it off`, async ({ page }) => {
    const errors = await open(page, 'cat=elections');
    const row = pane(page).locator(`[data-cn-election="${group.id}"]`).first();
    const toggle = row.locator('[data-cn-election-toggle]');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true', { timeout: 60000 });
    await expect.poll(() => groupState(page), { timeout: 30000 }).toEqual({ key: group.id, shown: group.members[0].election, members: group.members.map((m) => m.election) });
    // Every member's map is drawn, styled by its own election.
    const maps = await page.evaluate((keys) => keys.map((key) => window.__civgraphTest2.elections.catalogue.elections.find((e) => e.key === key)?.sourceMapId), group.members.map((m) => m.election));
    const layers = await loaded(page);
    for (const id of new Set(maps)) expect(layers).toContain(id);
    // The pane names the entry; its tabs name the members, the first shown.
    await expect(page.locator('#electionPaneTitle')).toHaveText(group.title);
    const tabs = page.locator('#electionPaneContent [data-election-group-member]');
    await expect(tabs).toHaveText(group.members.map((m) => m.label));
    await expect(tabs.first()).toHaveAttribute('aria-pressed', 'true');
    // The party strip above the timeline has a group a member.
    await expect(page.locator('#electionPartyStrip .test2-party-strip__group-label')).toHaveText(group.members.map((m) => m.label));
    // Another tab shows that member's results; the address says which.
    await tabs.nth(1).click();
    await expect.poll(async () => (await groupState(page))?.shown).toBe(group.members[1].election);
    await expect(tabs.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get('electionMember'))).toBe(group.members[1].election);
    expect(await page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get('layers'))).toBe(`election-group-${group.id}`);
    // Open again: off, every member's map with it.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false', { timeout: 30000 });
    await expect.poll(() => groupState(page)).toBe(null);
    await expect.poll(() => loaded(page)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('W19 a grouped entry\'s address opens it, at the member it names; the timeline steps through the entries', async ({ page }) => {
  const group = GROUPED.find((g) => g.id === 'european-parliament-2014');
  const member = group.members[1].election;
  await open(page, `electionBody=Group&electionDate=${group.id}&electionMember=${member}&cat=elections`);
  await expect.poll(() => groupState(page), { timeout: 60000 }).toEqual({ key: group.id, shown: member, members: group.members.map((m) => m.election) });
  await expect(page.locator(`#electionPaneContent [data-election-group-member="${member}"]`)).toHaveAttribute('aria-pressed', 'true');
  await expect(pane(page).locator(`[data-cn-election="${group.id}"] [data-cn-election-toggle]`).first()).toHaveAttribute('aria-pressed', 'true');
  // The layer form of the address (as a copied link or the History list writes it) opens it too.
  await page.goto('about:blank');
  await open(page, `layers=election-group-${group.id}&cat=elections`);
  await expect.poll(async () => (await groupState(page))?.key, { timeout: 60000 }).toBe(group.id);
  // The timeline's stops are the entries (and the Republic's 2024 election), not their members.
  const stops = await page.evaluate(() => (window.__civgraphTest2.app.timelineItems || []).map((item) => item.date));
  expect(stops).toContain('european-parliament-2019');
  expect(stops).toContain('2024-06-07');
  expect(stops).not.toContain('2014-05-22');
});

test('W19 a member\'s own address still opens that election alone', async ({ page }) => {
  // Browse's "Open map" link for the 2019 European election in Northern Ireland.
  await open(page, 'layers=election-european-parliament-2019-05-23');
  await expect.poll(() => page.evaluate(() => window.__civgraphTest2?.elections?.activeEntry?.key || null), { timeout: 60000 }).toBe('european-parliament__2019-05-23');
  expect(await groupState(page)).toBe(null);
  await expect(page.locator('#electionPaneContent [data-election-group-member]')).toHaveCount(0);
  // The pane's own title for one election ("European - 23 May 2019"), not the entry's.
  await expect(page.locator('#electionPaneTitle')).toHaveText('European - 23 May 2019');
  // And by body and date, as an election-history link names it.
  await page.goto('about:blank');
  await open(page, 'electionBody=Referendum%20(Ireland)&electionDate=2019-05-24-directly-elected-mayor-cork-city');
  await expect.poll(() => page.evaluate(() => window.__civgraphTest2?.elections?.activeEntry?.key || null), { timeout: 60000 }).toBe('ireland-referendum__2019-05-24-directly-elected-mayor-cork-city');
  expect(await groupState(page)).toBe(null);
});

test('N09 rows put their details beside the name; no blurbs, no histogram', async ({ page }) => {
  await open(page);
  const r = row(page, 'electoral-divisions-wards');
  const [name, meta] = await Promise.all([r.locator('.cn-row__name').boundingBox(), r.locator('.cn-row__meta').boundingBox()]);
  expect(Math.abs(name.y - meta.y)).toBeLessThan(8);
  expect(meta.x).toBeGreaterThan(name.x + name.width - 1);
  await expect(pane(page).locator('.cn-shelf__blurb')).toHaveCount(0);
  await expect(pane(page).locator('.cn-hist')).toHaveCount(0);
});

test('N10 the catalogue takes the width it needs: about 36%, 400-560px; wider for wide things', async ({ page }) => {
  const width = () => page.evaluate(() => Math.round(document.querySelector('.pane--info').getBoundingClientRect().width));
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  await expect.poll(width).toBe(461);
  // Wider for wide things: the Tables pane (now reached from Browse) still takes more room.
  await page.evaluate(() => window.uiController.showTab('tables'));
  await expect.poll(width).toBe(704);
  await page.evaluate(() => window.uiController.showTab('catalogue'));
  await expect.poll(width).toBe(461);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect.poll(width).toBe(560);
  const handle = await page.locator('#splitDrag').boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 300);
  await page.mouse.down();
  await page.mouse.move(800, handle.y + 300, { steps: 6 });
  await page.mouse.up();
  await expect.poll(width).toBeGreaterThan(760);
  await page.reload();
  await expect(pane(page).locator('[data-cn-results]')).toBeVisible({ timeout: 45000 });
  await expect.poll(width).toBeGreaterThan(760);
  await page.dblclick('#splitDrag');
  await expect.poll(width).toBe(560);
});

test('N11 search finds people; their elections show where they stood and whether elected', async ({ page }) => {
  await open(page);
  await search(page, 'sammy wilson');
  const person = pane(page).locator('.cn-person--row').first();
  await expect(person.locator('.cn-person__name')).toHaveText('Sammy Wilson', { timeout: 20000 });
  await expect(person.locator('.cn-person__name')).toHaveAttribute('href', '/browse/persons/sammy-wilson-96356');
  await expect(person).toContainText('DUP');
  await person.locator('[data-cn-person]').click();
  await expect.poll(() => route(page)).toBe('elections/person/96356');
  await expect(pane(page).locator('.cn-person-banner')).toContainText('Sammy Wilson');
  const people = JSON.parse(require('node:fs').readFileSync(require('node:path').join(ROOT, 'data/catalogue/people.json'), 'utf8'));
  const row = people.people.find((r) => r[0] === '96356');
  await expect(pane(page).locator('.cn-erow')).toHaveCount(new Set(row[8].map((c) => c[0])).size);
  await expect(pane(page).locator('.cn-erow .cn-person-note').first()).toContainText(/Elected|Not elected/);
  await expect(page.locator('#searchInput')).toHaveValue('');
  await page.reload();
  await expect(pane(page).locator('.cn-person-banner')).toContainText('Sammy Wilson', { timeout: 45000 });
  await pane(page).locator('[data-cn-act="clear-person"]').click();
  await expect(pane(page).locator('.cn-erow')).toHaveCount(rowsOf(generals));
  await expect.poll(() => route(page)).toBe('elections');
});

test('N21 links to maps without a row: to be added, hidden, and results listed under Elections', async ({ page }) => {
  // A map still to be added opens its row with the maps to come hidden until the reader asks for them.
  await open(page, 'layers=admin-areas-1924-04-01', { shelves: 'closed' });
  const admin = row(page, 'local-government-administrative-areas');
  await expect(admin.locator('[data-cn-expand]')).toHaveAttribute('aria-expanded', 'true');
  await expect(admin.locator('[data-cn-todo]')).toHaveAttribute('aria-pressed', 'false');
  await expect(admin.locator('.cn-chip--todo')).toHaveCount(0);
  await expect(admin).toBeVisible();
  await admin.locator('[data-cn-todo]').click();
  await expect(admin.locator('[data-cn-todo]')).toHaveAttribute('aria-pressed', 'true');
  await expect(admin.locator('.cn-chip--todo').first()).toBeVisible();
  // A hidden part opens the row of the map it belongs to.
  await page.goto('about:blank'); // links arrive as a fresh page load, as from Browse
  await open(page, 'layers=pc-1884', { shelves: 'closed' });
  await expect.poll(() => route(page)).toBe('series/constituencies-parliamentary-constituencies/pc-1885-ireland');
  await expect(row(page, 'constituencies-parliamentary-constituencies')).toBeVisible();
  // Roscommon's local results files go to the Irish local elections.
  await page.goto('about:blank'); // links arrive as a fresh page load, as from Browse
  await open(page, 'layers=oda-map-00154-local-election-results-2014-roscommon', { shelves: 'closed' });
  await expect(pane(page).locator('#cn-shelf-e-irish-local [data-cn-shelf]')).toHaveAttribute('aria-expanded', 'true');
});

test('N21b the old address of a merged row opens the row it went into', async ({ page }) => {
  // Phelim Birch's review (#59/#60): Ringfort went into Monuments (seriesRedirects).
  await open(page, 'cat=series/archaeology-and-monuments-ringfort', { shelves: 'closed' });
  await expect.poll(() => route(page)).toBe('series/archaeology-and-monuments-monument-types');
  await expect(row(page, 'archaeology-and-monuments-monument-types').locator('[data-cn-expand]')).toHaveAttribute('aria-expanded', 'true');
});

test('N22 a copied map link opens its row, even one that named only the section', async ({ page }) => {
  // Phelim Birch's link (2026-10-11), copied while the row was closed: it says only cat=boundaries.
  await open(page, 'layers=eds-2019&lng=-8.05000&lat=53.50197&zoom=5.86&cat=boundaries', { shelves: 'closed' });
  const ed = row(page, 'electoral-divisions-electoral-divisions');
  await expect(ed.locator('[data-cn-expand]')).toHaveAttribute('aria-expanded', 'true');
  await expectPicked(ed, '2019 (current)');
  await expect(ed).toBeInViewport();
  // The row's title starts below the sticky section tabs, not under them.
  const [tabsBottom, titleTop] = await page.evaluate(() => [document.querySelector('[data-cn-tabs]').getBoundingClientRect().bottom, document.querySelector('[data-cn-series="electoral-divisions-electoral-divisions"] .cn-row__name').getBoundingClientRect().top]);
  expect(titleTop).toBeGreaterThanOrEqual(tabsBottom);
  // "Copy link" now names the row and edition, whatever the pane is showing (a map with no short link).
  expect(catalogue.maps['dail-2013'].shortId).toBeUndefined();
  await pane(page).locator('[data-cn-tab="historic"]').click();
  const link = await page.evaluate(() => window.uiController._catalogueNext.shareUrl('dail-2013'));
  expect(new URLSearchParams(new URL(link).hash.slice(1)).get('cat')).toBe('series/constituencies-d-il-ireann-constituencies/dail-2013');
  // A map with an ID in Phelim Birch's document has a short link; the server sends it on to its row (site/_redirects).
  const brief = await page.evaluate((id) => window.uiController._catalogueNext.shareUrl(id), LGD_NEWEST);
  expect(new URL(brief).pathname).toBe(`/maps/${catalogue.maps[LGD_NEWEST].shortId}`);
});

test('N23 elections: shelves start closed, general elections by default, by-elections one click away', async ({ page }) => {
  await open(page, 'cat=elections', { shelves: 'closed' });
  for (const v of await pane(page).locator('[data-cn-shelf]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-expanded')))) expect(v).toBe('false');
  await expect(pane(page).locator('[data-cn-filter="ekind"][data-value="general"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(pane(page).locator('.cn-erow')).toHaveCount(rowsOf(generals));
  // The default is no filter set: the filter button carries no count.
  await expect(pane(page).locator('.cn-filter-btn__count')).toHaveCount(0);
  // The summary offers the by-elections the default leaves out.
  const by = catalogue.elections.length - generals.length;
  const show = pane(page).locator('.cn-summary [data-cn-filter="ekind"][data-value=""]');
  await expect(show).toHaveText(`Click here to show ${by.toLocaleString('en-GB')} bye-elections too`) /* Phelim Birch's words and spelling (owner, 18 Dec 2026) */;
  await show.click();
  await expect(pane(page).locator('.cn-erow')).toHaveCount(rowsOf(catalogue.elections));
  // A link to a body opens its shelf.
  await page.goto('about:blank');
  await open(page, 'cat=elections/irish-local', { shelves: 'closed' });
  await expect(pane(page).locator('#cn-shelf-e-irish-local [data-cn-shelf]')).toHaveAttribute('aria-expanded', 'true');
  await expect(pane(page).locator('#cn-shelf-e-dail [data-cn-shelf]')).toHaveAttribute('aria-expanded', 'false');
});

test('N24 a county townland map downloads its own file, as every part does', async ({ page }) => {
  await open(page);
  const wrong = await page.evaluate(() => {
    const c = window.uiController._catalogueNext;
    const out = [];
    for (const s of c.data.series) for (const m of s.members) for (const x of [...(c.rec(m.id).parts || []), ...(c.rec(m.id).counties || [])]) {
      const f = c.full(x.id);
      const own = f?.files?.fgb;
      const url = f && (f.downloads?.fgb || f.files?.fgb || f.sourceFile);
      if (own && url !== own) out.push(x.id);
    }
    return out;
  });
  expect(wrong).toEqual([]);
});

test('N25 descriptions: an opened row, an election and a map Details page say what they are', async ({ page }) => {
  const desc = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalogue/descriptions.json'), 'utf8'));
  await open(page);
  // The opened row starts with its description and links.
  const town = row(page, 'townlands-townlands');
  await town.locator('[data-cn-expand]').click();
  await expect(town.locator('.cn-about').first()).toContainText(desc.rows['townlands-townlands'].text[0]);
  await expect(town.locator('.cn-about a', { hasText: 'Wikipedia: Townland' })).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Townland');
  // A map's Details page shows its row's description.
  await page.evaluate(() => window.uiController.showCatalogueDetailView('counties-ireland-1957'));
  await expect(page.locator('.catalogue-detail__description')).toContainText(desc.rows['counties-counties'].text[0].slice(0, 60));
  // An election with a description can be expanded in the Elections tab.
  await page.goto('about:blank');
  await open(page, 'cat=elections');
  const ge = pane(page).locator('[data-cn-election="dail-eireann__2024-11-29"] .cn-erow__about');
  await ge.locator('summary').click();
  await expect(ge).toContainText('Election for the 34th Dáil');
  // A results text the program wrote is read when it is opened, and credited to the records.
  const texts = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalogue/election-results-texts.json'), 'utf8'));
  const ni = pane(page).locator('[data-cn-election="northern-ireland-assembly__2022-05-05"] .cn-erow__about').first();
  await expect(ni).not.toContainText('Generated from');
  await ni.locator('summary').click();
  await expect(ni).toContainText(texts.elections['northern-ireland-assembly__2022-05-05']);
  await expect(ni.locator('.cn-about__by')).toHaveText("Generated from Civgraph's records");
  // Counted by election: a row listed on two shelves is one election. A grouped entry is one row
  // for its members: its own description, else its members'.
  // By-elections (the fifteen of January 1986 have a text) are one filter away.
  const byElections = new Set(catalogue.elections.filter((e) => e.kind === 'by-election').map((e) => e.key));
  const memberOf = new Map(GROUPED.flatMap((g) => g.members.map((m) => [m.election, g.id])));
  // A Context text alone also makes the fold (the European elections in Northern Ireland).
  const contexts = { elections: Object.assign({}, ...['election-contexts', 'election-context-quotations'].map((file) => JSON.parse(fs.readFileSync(path.join(ROOT, `data/catalogue/${file}.json`), 'utf8')).elections)) };
  // The presidential elections with one candidate have a page and a Context section, and no row here.
  const unlisted = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalogue/catalogue.source.json'), 'utf8')).electionsHidden);
  const described = new Set([...Object.keys(desc.elections), ...Object.keys(texts.elections), ...Object.keys(contexts.elections)].filter((key) => !byElections.has(key) && !unlisted.has(key)).map((key) => memberOf.get(key) || key));
  for (const g of GROUPED) if (g.about) described.add(g.id);
  await expect.poll(() => pane(page).locator('.cn-erow:has(.cn-erow__about)').evaluateAll((rows) => new Set(rows.map((r) => r.getAttribute('data-cn-election'))).size)).toBe(described.size);
  // A grouped European year opens what both of its elections say, each under its label.
  const quoted = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalogue/election-context-quotations.json'), 'utf8')).elections;
  const european = pane(page).locator('[data-cn-election="european-parliament-1979"] .cn-erow__about');
  await european.locator('summary').click();
  await expect(european.locator('.cn-about')).toHaveCount(2);
  for (const [n, label, key] of [[0, 'Republic of Ireland', 'ireland-european__1979-06-07'], [1, 'Northern Ireland', 'european-parliament__1979-06-07']]) {
    await expect(european.locator('.cn-about').nth(n).locator('.cn-label').first()).toHaveText(label);
    for (const q of quoted[key]) await expect(european.locator('.cn-about').nth(n)).toContainText(q.text);
  }
  // The plebiscites' entry carries Phelim Birch's description.
  const plebiscites = pane(page).locator('[data-cn-election="mayoral-plebiscites-2019"] .cn-erow__about');
  await plebiscites.locator('summary').click();
  await expect(plebiscites.locator('summary')).toHaveText('About these plebiscites');
  await expect(plebiscites).toContainText(GROUPED.find((g) => g.id === 'mayoral-plebiscites-2019').about.text[0].slice(0, 80));
});

// The site's service worker answers /_api requests itself, out of reach of page.route: block it here.
test('N27 an open election gets more of the screen: a narrower catalogue, results that fold away', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const paneWidth = () => page.evaluate(() => Math.round(document.querySelector('.pane--info').getBoundingClientRect().width));
  const resultsHeight = () => page.evaluate(() => Math.round(document.getElementById('electionResultsPane').getBoundingClientRect().height));
  await open(page, 'cat=elections');
  await expect.poll(paneWidth).toBe(461);
  await pane(page).locator('.cn-erow').first().locator('[data-cn-election-toggle]').click();
  await expect.poll(() => page.evaluate(() => Boolean(window.__civgraphTest2.app.elections?.activeEntry)), { timeout: 30000 }).toBe(true);
  // The catalogue gives the map room while the election is open (28% of 1280 = 358px)...
  await expect.poll(paneWidth).toBe(358);
  // ...and the results open at a readable height: 46% of the window and at least 380px (owner,
  // 18 Dec 2026, in place of the 30% of N27), which at 1280x800 is the 380px floor.
  await expect.poll(resultsHeight).toBe(380);
  // The results fold down to their header, and open again.
  const fold = page.locator('#electionPaneCollapse');
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(resultsHeight).toBe(40);
  await fold.click();
  await expect.poll(resultsHeight).toBe(380);
});

test('N27 the language control: typing the phrase shows it, nothing else does, and an ordinary visit loads none of it', async ({ page }) => {
  const i18n = [];
  // The map itself loads place-name-fields.json for the Irish second line on labels, shown to every
  // reader (owner, 24 Nov 2026); the language control's own files must still stay unloaded.
  page.on('request', (r) => { if (r.url().includes('/assets/i18n/') && !r.url().includes('/assets/i18n/place-name-fields.json')) i18n.push(r.url()); });
  const flag = () => page.evaluate(() => localStorage.getItem('civgraph.langPreview'));
  await open(page);
  await expect(page.locator('[data-lang-switch]')).toHaveCount(0);
  for (const q of ['language', 'toggle', 'irish', 'toggle language']) {
    await search(page, q);
    await expect(pane(page).locator('[data-cn-lang-notice]')).toHaveCount(0);
  }
  await expect(page.locator('[data-lang-switch]')).toHaveCount(0);
  expect(i18n).toEqual([]);
  expect(await flag()).toBeNull();

  await page.fill('#searchInput', 'Language toggle!');
  await expect(pane(page).locator('[data-cn-lang-notice]')).toHaveText('Language options are now shown.', { timeout: 15000 });
  await expect(pane(page).locator('.cn-empty, .cn-shelf')).toHaveCount(0);
  await expect(page.locator('[data-lang-switch] select')).toBeVisible();
  expect(await flag()).toBe('1');

  // It persists: the next visit loads the runtime by itself. Hide clears it again.
  await page.reload();
  await expect(page.locator('[data-lang-switch] select')).toBeVisible({ timeout: 20000 });
  await page.locator('[data-lang-switch] [data-lang-hide]').click();
  await expect(page.locator('[data-lang-switch]')).toHaveCount(0);
  expect(await flag()).toBeNull();
});

test.describe('contributor editing', () => {
test.use({ serviceWorkers: 'block' });
test('N26 a contributor suggests an edit to a map from the catalogue; others are sent to sign in', async ({ page }) => {
  let sent = null;
  await page.route('**/_api/auth/status', (r) => r.fulfill({ json: { ok: true, auth: { authenticated: false, allowed: false } } }));
  await page.route('**/_api/contributions/whoami', (r) => r.fulfill({ json: { ok: true, auth: { authenticated: true, allowed: true, email: 'editor@example.org' } } }));
  await page.route('**/_api/contributions/submit', async (r) => { sent = JSON.parse(r.request().postData()); await r.fulfill({ json: { ok: true, submission: { id: 'sub_test' } } }); });
  await open(page, `cat=series/${LGD}`);
  await expect.poll(() => page.evaluate(() => Boolean(window.uiController._catalogueNext.auth?.allowed))).toBe(true);
  // Suggest an edit is on the map's Details page (Phelim Birch's notes, 19 Nov 2026), not in its row.
  await expect(row(page, LGD).locator('[data-cn-act="edit"]')).toHaveCount(0);
  await page.evaluate((id) => window.uiController.showCatalogueDetailView(id, true), LGD_NEWEST);
  const btn = page.locator('[data-cn-detail-actions] [data-cn-act="edit"]');
  await expect(btn).toBeVisible();
  await btn.click();
  const dialog = page.locator('dialog.cn-edit');
  await expect(dialog).toBeVisible();
  // Keywords are no longer offered.
  await expect(dialog.locator('[name="keywords"]')).toHaveCount(0);
  const name = await dialog.locator('input[name="name"]').inputValue();
  expect(name.length).toBeGreaterThan(0);
  await dialog.locator('textarea[name="description"]').fill('A clearer description.');
  await dialog.locator('textarea[name="summary"]').fill('Rewrote the description.');
  await dialog.locator('[data-edit-submit]').click();
  await expect(dialog.locator('.cn-edit__status')).toContainText('Sent for review (sub_test)');
  expect(sent.kind).toBe('metadata-edit');
  expect(sent.entityType).toBe('map');
  expect(sent.entityId).toBe(LGD_NEWEST);
  expect(sent.patch).toEqual({ description: 'A clearer description.' });
});
});

/* ------------------------------------------------------------------ Phelim Birch's notes, 19 Nov 2026 */

test('N40 rows act by their shape: several maps link, cite and compare; one map adds, zooms, downloads and opens its Details', async ({ page }) => {
  await open(page);
  // No ⋯ menu any more.
  await expect(pane(page).locator('[data-cn-menu]')).toHaveCount(0);
  const multi = row(page, LGD).locator('.cn-row__end');
  await expect(multi.locator('[data-cn-act]')).toHaveCount(3);
  for (const [act, name] of [['row-link', `Copy a link to ${lgd.name}`], ['row-cite', `Cite ${lgd.name}`], ['row-compare', `Compare two editions of ${lgd.name}`]]) {
    await expect(multi.locator(`[data-cn-act="${act}"]`)).toHaveAttribute('aria-label', name);
  }
  const town = row(page, 'townlands-townlands').locator('.cn-row__end');
  await expect(town.locator('.cn-add[data-cn-toggle]')).toHaveCount(1);
  for (const act of ['zoom', 'downloads', 'details']) await expect(town.locator(`[data-cn-act="${act}"]`)).toHaveCount(1);
  // Every icon button has a name and a tooltip.
  const unnamed = await pane(page).locator('.cn-iconbtn').evaluateAll((els) => els.filter((b) => !b.getAttribute('aria-label') || !b.getAttribute('title')).length);
  expect(unnamed).toBe(0);
  // Tab order: the row's title, then its actions, then its chips.
  const order = await row(page, LGD).evaluate((li) => [...li.querySelectorAll('button')].slice(0, 5).map((b) => b.dataset.cnAct || (b.dataset.cnExpand ? 'title' : 'chip')));
  expect(order.slice(0, 4)).toEqual(['title', 'row-link', 'row-cite', 'row-compare']);
});

test('N41 a row of dated editions counts its latest complete edition\'s features and its editions', async ({ page }) => {
  await open(page);
  const counties = catalogue.series.find((s) => s.id === 'counties-counties');
  const editions = counties.members.filter((m) => !m.of).length;
  const latest = catalogue.maps[counties.members[0].id];
  await expect(row(page, 'counties-counties').locator('.cn-row__credit')).toContainText(`${latest.features} ${latest.unit} · ${editions} editions`);
});

test('N42 the Details page: its actions, and no Style, Data File or Keywords', async ({ page }) => {
  // The layer's files come from stand-ins, not data.civgraph.net: the Details page read the whole
  // 35 MB FlatGeobuf for its attribute table and Add read the PMTiles archive, and under parallel
  // load the wait for the layer ran out (28 Nov 2026). What is tested is the page and that Add
  // puts the map on, not the files.
  const archive = emptyPmtiles();
  const fgb = emptyFlatGeobuf({ COUNTY: 'Stand-in' });
  await page.route('https://data.civgraph.net/data/maps/test/pmtiles/generated/counties-ireland-vector-test.pmtiles*', (r) => fulfillBytes(r, archive));
  await page.route('https://data.civgraph.net/data/maps/baronies-parishes/Counties_Ireland.fgb*', (r) => fulfillBytes(r, fgb));
  await page.route('https://data.civgraph.net/data/maps/labels/counties-ireland-vector*.labels.geojson*', (r) => r.fulfill({ contentType: 'application/geo+json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"type":"FeatureCollection","features":[]}' }));
  // A stand-in's response has no server address; one from the network has.
  const answered = [];
  page.on('response', (response) => {
    if (/^https:\/\/data\.civgraph\.net\/data\/maps\/.*(counties-ireland|Counties_Ireland)/.test(response.url())) answered.push(response.serverAddr().then((addr) => (addr ? response.url() : null), () => null));
  });
  await open(page);
  await page.evaluate(() => window.uiController.showCatalogueDetailView('counties-ireland', true));
  const strip = page.locator('[data-cn-detail-actions]');
  await expect(strip).toBeVisible();
  for (const text of ['Add to map', 'Zoom to', 'Download', 'Copy link', 'Cite', 'Map image']) await expect(strip).toContainText(text);
  const view = page.locator('#catalogueDetailView');
  await expect(view.locator('.catalogue-detail__meta')).not.toContainText('Style');
  await expect(view.locator('.catalogue-detail__meta')).not.toContainText('Data File');
  await expect(view).not.toContainText('Keywords');
  // Download lists every format, the source's files too; Map image the two pictures of the view.
  await strip.locator('[data-cn-act="downloads-data"]').click();
  await expect(menuItem(page, 'FlatGeobuf')).toBeVisible();
  await expect(menuItem(page, 'Map image of this view')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await strip.locator('[data-cn-act="map-image"]').click();
  await expect(menuItem(page, 'Map image of this view (SVG)')).toBeVisible();
  await expect(menuItem(page, 'Map image of this view (PNG)')).toBeVisible();
  await page.keyboard.press('Escape');
  // Add puts the map on, and the button says so.
  await strip.locator('[data-cn-toggle]').click();
  await expect.poll(() => loaded(page)).toContain('counties-ireland');
  await expect(strip.locator('[data-cn-toggle]')).toHaveAttribute('aria-pressed', 'true');
  expect(answered.length, 'the layer files were asked for').toBeGreaterThan(0);
  expect((await Promise.all(answered)).filter(Boolean), 'the layer files came from the stand-ins').toEqual([]);
});

test('N43 load-order colours, the legend\'s names in the loaded-layers panel, and a colour of the reader\'s own', async ({ page }) => {
  await page.addInitScript(() => { try { for (const k of Object.keys(localStorage)) if (k.startsWith('civgraph:test:controls:')) localStorage.removeItem(k); } catch { /* private */ } });
  await open(page, 'layers=counties-ireland-1922,civil-parishes-all-island,baronies-roi-20m');
  await expect.poll(() => loaded(page)).toHaveLength(3);
  const palette = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/registries/colours.json'), 'utf8')).palettes.map.colours.loadOrder.values;
  const colours = await page.evaluate(() => ['counties-ireland-1922', 'civil-parishes-all-island', 'baronies-roi-20m'].map((id) => window.mapController.getLayerColour(id)));
  expect(colours.map((c) => c.toLowerCase())).toEqual(palette.slice(0, 3).map((c) => c.toLowerCase()));
  // The panel names each layer as the legend does.
  const names = await page.locator('#activeLayersList .active-layer-item__name').allTextContents();
  expect(names.sort()).toEqual(['Baronies (Republic of Ireland) (Generalised 20m)', 'Civil Parishes', 'Counties, 1922'].sort());
  // A reader's colour, kept with the layer's preferences; Reset brings back the load-order colour.
  await page.evaluate(() => document.getElementById('activeLayers')?.classList.remove('hidden'));
  await page.locator('#activeLayersList .opacity-toggle-btn[data-map-id="baronies-roi-20m"]').click();
  const input = page.locator('#activeLayersList .layer-colour-input[data-map-id="baronies-roi-20m"]');
  await expect(input).toHaveAttribute('aria-label', 'Colour, Baronies (Republic of Ireland) (Generalised 20m)');
  await input.evaluate((el) => { el.value = '#123456'; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await expect.poll(() => page.evaluate(() => window.mapController.getLayerColour('baronies-roi-20m'))).toBe('#123456');
  await page.locator('#activeLayersList .layer-colour-reset[data-map-id="baronies-roi-20m"]').click();
  await expect.poll(() => page.evaluate(() => window.mapController.getLayerColour('baronies-roi-20m').toLowerCase())).toBe(palette[2].toLowerCase());
  // A map taken off frees its colour for the next.
  await page.evaluate(() => window.uiController.onMapUnload('civil-parishes-all-island'));
  await page.evaluate(() => window.uiController.onMapLoad('provinces-1955'));
  await expect.poll(() => page.evaluate(() => window.mapController.getLayerColour('provinces-1955').toLowerCase())).toBe(palette[1].toLowerCase());
});

test('N44 the Provider filter: several providers, with counts, combined with Where', async ({ page }) => {
  await open(page);
  const box = pane(page).locator('[data-cn-providers]');
  await openFilters(page);
  await box.locator('[data-cn-act="providers"]').click();
  const osni = box.locator('[data-cn-provider="osni"]');
  const count = Number(await box.locator('[data-cn-provider-count="osni"]').textContent());
  expect(count).toBeGreaterThan(5);
  await osni.check();
  await expect(pane(page).locator('.cn-row')).toHaveCount(count);
  await expect(box.locator('[data-cn-provider-summary]')).toHaveText('LPS (OSNI)');
  // A second provider widens the list; Where narrows it.
  await box.locator('[data-cn-provider="cso"]').check();
  await expect.poll(() => pane(page).locator('.cn-row').count()).toBeGreaterThan(count);
  await pane(page).locator('[data-cn-filter="scope"][data-value="Northern Ireland"]').click();
  const ni = Number(await box.locator('[data-cn-provider-count="osni"]').textContent());
  expect(ni).toBeLessThanOrEqual(count);
  await expect(pane(page).locator('.cn-row .cn-row__meta', { hasText: 'ROI' })).toHaveCount(0);
  // Kept with the other filters.
  expect(await page.evaluate(() => window.uiController._catalogueNext.filters.providers)).toEqual(['osni', 'cso']);
  await box.locator('[data-cn-act="clear-providers"]').click();
  expect(await page.evaluate(() => window.uiController._catalogueNext.filters.providers)).toEqual([]);
});

test('N66 the filter box: hidden behind the filter button right of Elections, held under the tabs while open', async ({ page }) => {
  await open(page);
  const button = pane(page).locator('.cn-tabs [data-cn-act="filters"]');
  const box = pane(page).locator('[data-cn-toolbar="maps"]');
  // The button follows the Elections tab, last in the bar; the box starts hidden.
  await expect(pane(page).locator('.cn-tabs > button').last()).toHaveAttribute('data-cn-act', 'filters');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(button).toHaveAttribute('aria-controls', 'cn-filterbox');
  await expect(box).toBeHidden();
  // Keyboard: Enter opens it, and it shows Where (no label), Provider and Years.
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(box).toBeVisible();
  await expect(box.locator('[data-cn-filter="scope"]')).toHaveText(['All', 'NI', 'ROI', 'All-island']);
  await expect(box.locator('[data-cn-filter="scope"] svg.cn-scope-icon')).toHaveCount(4);
  await expect(box.locator('.cn-label', { hasText: /^Where$/ })).toHaveCount(0);
  // Years: the slider and the boxes on the label's right, no readout line.
  const label = await box.locator('.cn-years > .cn-label').boundingBox();
  const range = await box.locator('.cn-years .cn-range').boundingBox();
  expect(range.x).toBeGreaterThan(label.x + label.width - 1);
  expect(Math.abs((range.y + range.height / 2) - (label.y + label.height / 2))).toBeLessThan(14);
  await expect(box.locator('[data-cn-years-out]')).toHaveCount(0);
  // The key to the chip dots sits with the count above the list, not in the box.
  await expect(box.locator('.cn-key')).toHaveCount(0);
  await expect(pane(page).locator('.cn-summary-row .cn-key')).toContainText(['Incomplete']);
  // Open, it stays under the tabs while the list scrolls; an open shelf's heading stops below it.
  await pane(page).locator('.cn-shelf__head').nth(1).scrollIntoViewIfNeeded();
  await page.evaluate(() => { const el = document.querySelector('#catalogueFlatView [data-cn-root]'); let s = el; while (s && !/(auto|scroll)/.test(getComputedStyle(s).overflowY)) s = s.parentElement; if (s) s.scrollTop += 1500; });
  await page.waitForTimeout(300);
  const tabs = await pane(page).locator('.cn-tabs').boundingBox();
  const held = await box.boundingBox();
  expect(Math.abs(held.y - (tabs.y + tabs.height))).toBeLessThan(12);
  // Shelves already scrolled past let go of their headings; one still under the box holds its own below it.
  const heads = await pane(page).locator('.cn-shelf__body:not([hidden])').evaluateAll((els) => els.map((b) => [b.parentElement.querySelector('.cn-shelf__head').getBoundingClientRect().top, b.parentElement.getBoundingClientRect().bottom]));
  const under = heads.filter(([, bottom]) => bottom > held.y + held.height + 80);
  expect(under.length).toBeGreaterThan(0);
  for (const [top] of under) expect(top).toBeGreaterThanOrEqual(held.y + held.height - 2);
  // A filter set while it is closed stays shown on the button.
  await box.locator('[data-cn-filter="scope"][data-value="Northern Ireland"]').click();
  await button.click();
  await expect(box).toBeHidden();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(pane(page).locator('.cn-filter-btn__count')).toHaveText('1');
  await expect(button).toHaveAttribute('aria-label', 'Filters (1 set)');
});

test('N67 the Provider list: beside its button, most credited first, reorderable, with NI and ROI chips', async ({ page }) => {
  await open(page);
  await openFilters(page);
  const prov = pane(page).locator('[data-cn-providers]');
  const button = prov.locator('[data-cn-act="providers"]');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  const panel = prov.locator('#cn-prov-panel');
  await expect(panel).toBeVisible();
  // Beside the button, not under it.
  const b = await button.boundingBox();
  const p = await panel.boundingBox();
  expect(p.x).toBeGreaterThanOrEqual(b.x + b.width - 1);
  expect(p.y).toBeLessThan(b.y + b.height);
  const counts = async () => (await prov.locator('[data-cn-provider-count]').allTextContents()).map(Number);
  const names = () => prov.locator('.cn-prov__item').evaluateAll((els) => els.map((el) => el.querySelector('.cn-prov__name').firstChild.textContent.trim()));
  const desc = await counts();
  expect(desc).toEqual([...desc].sort((x, y) => y - x));
  // The arrow turns the count round; A–Z orders by name, from A, and the arrow turns that round too.
  await prov.locator('[data-step="flip"]').click();
  const asc = await counts();
  expect(asc).toEqual([...asc].sort((x, y) => x - y));
  await prov.locator('[data-step="by-name"]').click();
  await expect(prov.locator('[data-step="by-name"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(prov.locator('[data-step="by-name"]')).toBeFocused();
  const az = await names();
  expect(az).toEqual([...az].sort((x, y) => x.localeCompare(y, undefined, { sensitivity: 'base' })));
  await prov.locator('[data-step="flip"]').click();
  expect(await names()).toEqual([...az].reverse());
  expect(await page.evaluate(() => window.uiController._catalogueNext.providerOrder)).toEqual({ by: 'name', dir: 'desc' });
  await prov.locator('[data-step="by-count"]').click();
  expect(await counts()).toEqual(desc);
  // A body of one jurisdiction carries its chip instead of saying it in its name; others carry none.
  const osni = prov.locator('.cn-prov__item', { has: page.locator('[data-cn-provider="osni"]') });
  await expect(osni.locator('.cn-prov__name')).toContainText('Land & Property Services (OSNI)');
  await expect(osni.locator('.cn-prov__name')).not.toContainText('Northern Ireland');
  await expect(osni.locator('.cn-prov__juris')).toHaveText('NI');
  await expect(prov.locator('.cn-prov__item', { has: page.locator('[data-cn-provider="tailte"]') }).locator('.cn-prov__juris')).toHaveText('ROI');
  await expect(prov.locator('.cn-prov__item', { has: page.locator('[data-cn-provider="osm"]') }).locator('.cn-prov__juris')).toHaveCount(0);
  const hed = prov.locator('.cn-prov__item', { has: page.locator('[data-cn-provider="dfc-hed"]') });
  if (await hed.count()) await expect(hed.locator('.cn-prov__name')).toContainText('Historic Environment Division (HED)');
  if (await hed.count()) await expect(hed.locator('.cn-prov__name')).not.toContainText('Department for Communities');
  // Escape closes the list, back to its button.
  await prov.locator('[data-cn-provider]').first().focus();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(button).toBeFocused();
});

test('N68 the count line says what the filters leave, beside the section\'s own count', async ({ page }) => {
  await open(page);
  const line = pane(page).locator('.cn-summary--count');
  const total = `series with ${mapsOf('Boundary').toLocaleString('en-GB')} total maps`;
  await expect(line).toContainText(total);
  await expect(pane(page).locator('.cn-summary__filtered')).toHaveCount(0);
  await openFilters(page);
  await pane(page).locator('[data-cn-filter="scope"][data-value="Northern Ireland"]').click();
  // The section's count stays; the filtered one follows it.
  await expect(line).toContainText(total);
  await expect(pane(page).locator('.cn-summary__filtered')).toHaveText(/^\d+ series, [\d,]+ maps? currently filtered to NI\.$/);
  const from = pane(page).locator('[data-cn-year="from"][data-key="maps"]');
  await from.fill('1900');
  await from.press('Enter');
  const to = pane(page).locator('[data-cn-year="to"][data-key="maps"]');
  await to.fill('1950');
  await to.press('Enter');
  await expect(pane(page).locator('.cn-summary__filtered')).toHaveText(/^\d+ series, [\d,]+ maps? currently filtered to NI, between 1900 and 1950\.$/);
  const rows = await pane(page).locator('.cn-row').count();
  expect(Number((await pane(page).locator('.cn-summary__filtered').textContent()).match(/^(\d+) series/)[1])).toBe(rows);
});

test('N45 the map\'s timeline: the date above, the catalogue category under it', async ({ page }) => {
  await open(page, 'layers=counties-ireland-1922');
  await expect(page.locator('#timelineSlider')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('#timelineSublabel')).toHaveText('Counties');
  await expect(page.locator('#timelineLabel')).toHaveText(/^\d{4}$|\d{4}$/);
});

test('N46 the section names are Places and Scanned at every width', async ({ page }) => {
  await open(page);
  const tabs = () => pane(page).locator('.cn-tab').evaluateAll((els) => els.filter((el) => el.offsetParent).map((el) => el.querySelector('.cn-tab__label')?.textContent));
  // "Historic" is called Scanned (Phelim Birch; owner, 18 Dec 2026).
  expect(await tabs()).toEqual(['Boundaries', 'Places', 'Statistics', 'Scanned', 'Elections']);
  // A phone shows the same names under the icons: there is no shortened form to switch to.
  await expect(pane(page).locator('.cn-tab__short, .cn-tab__long')).toHaveCount(0);
  expect(await pane(page).locator('.cn-tab .cn-tab__label').allTextContents()).toEqual(['Boundaries', 'Places', 'Statistics', 'Scanned', 'Elections']);
});

test('W59a the old address of the section, #cat=historic, opens Scanned; a Surfaces & Scans row\'s address opens it there', async ({ page }) => {
  await open(page, 'cat=historic');
  await expect(pane(page).locator('[data-cn-tab="historic"]')).toHaveAttribute('aria-current', 'true');
  await expect(pane(page).locator('[data-cn-tab="historic"] .cn-tab__label')).toHaveText('Scanned');
  await page.evaluate(() => { location.hash = 'cat=series/lidar-point-clouds'; });
  await expect(pane(page).locator('[data-cn-tab="historic"]')).toHaveAttribute('aria-current', 'true');
  await expect(row(page, 'lidar-point-clouds')).toBeVisible();
});

test('W59b at 375px: the tab reads Scanned and the Statistics icons are whole', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  // A phone opens on the map: the catalogue is a button away.
  await page.goto('/maps/#cat=statistics');
  await page.getByRole('button', { name: 'Open the catalogue' }).click({ timeout: 45000 });
  await expect(pane(page).locator('[data-cn-results]')).toBeVisible({ timeout: 45000 });
  await expect(pane(page).locator('[data-cn-tab="historic"] .cn-tab__label')).toHaveText('Scanned');
  const sizes = (sel) => pane(page).locator(sel).evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; }));
  expect(await sizes('.cn-row__thumb svg')).toEqual(STATISTIC_ROWS.map(() => '28x28'));
  expect(await sizes('.cn-category__icon svg')).toEqual(['22x22', '22x22']);
});

test('W59, W63c each series of statistics has its subject\'s icon in place of a small map, and there are no shortcuts above', async ({ page }) => {
  // Phelim Birch, Dec 2026; owner, 23 Dec 2026: the icons go where the small maps were, and the four shortcuts at the top go.
  await open(page, 'cat=statistics');
  const heads = pane(page).locator('.cn-row__thumb > .cn-thumb-none--subject > svg');
  await expect(heads).toHaveCount(STATISTIC_ROWS.length);
  await expect(pane(page).locator('.cn-row__thumb img, .cn-row__name svg, .cn-picks')).toHaveCount(0);
  const looks = await heads.evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), box: el.getAttribute('viewBox'), stroke: el.getAttribute('stroke') }; }));
  for (const l of looks) expect(l).toEqual({ w: 28, h: 28, box: '0 0 24 24', stroke: 'currentColor' });
  // No row falls back on the plain map icon.
  const plain = await heads.evaluateAll((els) => els.filter((el) => el.innerHTML.includes('M14.106 5.553')).length);
  expect(plain).toBe(0);
  const cats = pane(page).locator('.cn-category .cn-category__icon svg');
  await expect(cats).toHaveCount(2);
  for (const b of await cats.evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }))) expect(b).toEqual([22, 22]);
});

/* ------------------------------------------------------------------ Phelim Birch's review, 20 Nov 2026 */

test('a link to a scanned sheet in the row it was a part of opens it in its row under Scanned', async ({ page }) => {
  await open(page, 'cat=series/electoral-divisions-wards/wards-1993-wards92-castlereagh-2-raster');
  const row = page.locator('[data-cn-series="historic-and-printed-maps-osni-wards-1992"] [data-cn-expand]').first();
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  await expect(page).toHaveURL(/historic-and-printed-maps-osni-wards-1992/);
});

test('W63d the seven rows Phelim Birch moved are under Statistics › Other, and nowhere else; their addresses open them', async ({ page }) => {
  // Phelim Birch, Dec 2026: "They should all be moved to Statistics under Other"; owner, 23 Dec 2026.
  const moved = ['water-quality-wfd-status--boundaries', 'water-quality-pollution-risk--boundaries', 'geophysics-and-geochemical-survey-tellus-rural-soil', 'municipal-services-and-utilities-authorised-waste-sites', 'water-quality-river-water-quality', 'water-quality-river-water-quality-south-dublin', 'flooding-and-coastal-risk-extreme-sea-levels'];
  await open(page, 'cat=statistics');
  const other = pane(page).locator('#cn-shelf-statistics-other');
  for (const id of moved) await expect(other.locator(`[data-cn-series="${id}"]`)).toHaveCount(1);
  const topics = STATISTIC_ROWS.reduce((n, s) => n + (s.topics?.length || s.members.length), 0);
  await expect(pane(page).locator('.cn-summary--count')).toContainText(`${STATISTIC_ROWS.length} series with ${topics} total topics`);
  for (const section of ['boundaries', 'places']) {
    await pane(page).locator(`[data-cn-tab="${section}"]`).click();
    for (const id of moved) await expect(row(page, id)).toHaveCount(0);
  }
  for (const hash of ['cat=series/water-quality-wfd-status--boundaries', 'cat=map/rivers-coastal-flood-2018']) {
    await page.evaluate((h) => { location.hash = h; }, hash);
    await expect(pane(page).locator('[data-cn-tab="statistics"]')).toHaveAttribute('aria-current', 'true');
  }
  await expect(row(page, 'flooding-and-coastal-risk-extreme-sea-levels')).toBeInViewport();
});

test('N47 "+N" (other versions) marks the collapsed row only, not the opened row\'s lists', async ({ page }) => {
  await open(page);
  const base = lgd.members.find((m) => lgd.members.some((x) => x.of === m.id));
  const versions = lgd.members.filter((x) => x.of === base.id).length;
  await expect(row(page, LGD).locator(`:scope > .cn-chips [data-cn-toggle="${base.id}"] .cn-chip__more`)).toHaveText(`+${versions}`);
  await row(page, LGD).locator('[data-cn-expand]').click();
  await openPick(row(page, LGD), base.label);
  await expect(row(page, LGD).locator('.cn-sub', { hasText: 'Versions' })).toBeVisible();
  await expect(row(page, LGD).locator('.cn-panel .cn-chip__more')).toHaveCount(0);
});

test('N48 parts and county maps have no Details of their own; their Zoom and Download stay', async ({ page }) => {
  await open(page);
  const town = row(page, 'townlands-townlands');
  await town.scrollIntoViewIfNeeded();
  await town.locator('[data-cn-expand]').click();
  const parts = town.locator('.cn-sub', { hasText: 'Parts' });
  await expect(parts.locator('.cn-item')).toHaveCount(catalogue.maps['all-ireland-townlands'].parts.length);
  await expect(parts.locator('[data-cn-act="details"]')).toHaveCount(0);
  await expect(parts.locator('[data-cn-act="zoom"]').first()).toBeVisible();
  await expect(parts.locator('[data-cn-act="downloads"]').first()).toBeVisible();
  await expect(town.locator('.cn-sub', { hasText: 'By county' }).locator('[data-cn-act="details"]')).toHaveCount(0);
  // The map itself keeps its Details.
  await expect(town.locator('.cn-row__end [data-cn-act="details"]')).toHaveCount(1);
});

test('N49 an old address naming a part opens its map\'s details page', async ({ page }) => {
  // The details page covers the list, so this waits for it, not for the list (open()).
  await page.goto('/maps/#detail=townlands-cities-and-islands');
  await expect(page.locator('#catalogueDetailView')).toBeVisible({ timeout: 45000 });
  const parent = await page.evaluate(() => window.__civgraphTest2.app.currentDetailMapId);
  expect(parent).toBe('all-ireland-townlands');
  await expect.poll(() => page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get('detail'))).toBe('all-ireland-townlands');
  // A county map opens the map it is listed under in the catalogue.
  await page.evaluate(() => window.uiController.showCatalogueDetailView('cork-townlands'));
  expect(await page.evaluate(() => window.__civgraphTest2.app.currentDetailMapId)).toBe('all-ireland-townlands');
});

for (const [name, viewport] of [['desktop', { width: 1280, height: 860 }], ['phone', { width: 375, height: 812 }]]) {
  test(`N50 long names wrap in the opened row, their buttons in view (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    if (name === 'phone') {
      // A phone opens on the map: the catalogue is a button away. Shelves open as in open().
      await page.addInitScript((ids) => {
        const KEY = 'civgraph.catalogueNext.v2';
        if (!sessionStorage.getItem(KEY)) sessionStorage.setItem(KEY, JSON.stringify({ opened: ids }));
      }, SHELF_IDS);
      await page.goto('/maps/');
      await page.getByRole('button', { name: 'Open the catalogue' }).click({ timeout: 45000 });
      await expect(pane(page).locator('[data-cn-results]')).toBeVisible({ timeout: 45000 });
    } else await open(page);
    const town = row(page, 'townlands-townlands');
    await town.scrollIntoViewIfNeeded();
    await town.locator('[data-cn-expand]').click();
    const item = town.locator('.cn-item', { has: page.locator('[data-cn-toggle="townlands-cities-and-islands"]') });
    await expect(item).toBeVisible();
    const fit = await item.evaluate((el) => {
      const panel = /** @type {HTMLElement} */ (el.closest('.cn-panel')).getBoundingClientRect();
      const chip = /** @type {HTMLElement} */ (el.querySelector('.cn-chip')).getBoundingClientRect();
      const buttons = [...el.querySelectorAll('.cn-iconbtn')].map((b) => b.getBoundingClientRect());
      return {
        inside: [chip, ...buttons].every((r) => r.right <= panel.right + 0.5 && r.left >= panel.left - 0.5),
        buttons: buttons.length,
        centred: buttons.every((b) => Math.abs((b.top + b.bottom) / 2 - (chip.top + chip.bottom) / 2) < 2),
        label: /** @type {HTMLElement} */ (el.querySelector('.cn-chip__label')).scrollWidth <= /** @type {HTMLElement} */ (el.querySelector('.cn-chip__label')).clientWidth + 1,
      };
    });
    expect(fit).toEqual({ inside: true, buttons: 2, centred: true, label: true });
    // Nothing in the pane runs past its right edge.
    const over = await pane(page).evaluate((root) => {
      const edge = root.getBoundingClientRect().right + 0.5;
      return [...root.querySelectorAll('.cn-row__name, .cn-row__meta, .cn-row__credit, .cn-chip, .cn-iconbtn')]
        .filter((e) => /** @type {HTMLElement} */ (e).offsetParent && e.getBoundingClientRect().right > edge).length;
    });
    expect(over).toBe(0);
  });
}

test('N51 a map\'s Details page names it as the catalogue does, not as the old layer list did', async ({ page }) => {
  // Phelim Birch's review, owner-approved 20 Nov 2026: the page said "Ireland" (the old layer list's
  // name under its "Townlands" category) for the Townlands map.
  const town = catalogue.series.find((s) => s.id === 'townlands-townlands');
  const member = town.members.find((m) => m.id === 'all-ireland-townlands');
  const shelf = catalogue.shelves.find((s) => s.id === town.shelf);
  await open(page);
  await page.evaluate(() => window.uiController.showCatalogueDetailView('all-ireland-townlands'));
  const view = page.locator('#catalogueDetailView');
  await expect(view.locator('.catalogue-detail__name')).toHaveText(member.title);
  // The map is named as the row, so the line does not say it again (his list: "Boundaries -> Historic Geographies").
  await expect(view.locator('.catalogue-detail__trail')).toHaveText(`Boundaries › ${shelf.name}`);
  await expect(view.locator('.catalogue-detail__meta')).not.toContainText('Category');
  await expect(view.locator('.catalogue-detail__badge--group')).toHaveCount(0);
  // A map's parts go by the catalogue's names for them.
  await page.evaluate(() => window.uiController.showCatalogueDetailView('eds-2022'));
  const eds = catalogue.maps['eds-2022'];
  await expect(view.locator('.catalogue-detail__section-title', { hasText: 'Parts' })).toBeVisible();
  for (const p of eds.parts || []) await expect(view.locator('.catalogue-detail__variant', { hasText: p.label }).first()).toBeVisible();
  // An address naming a map draws its page before the catalogue has loaded, then again with its names.
  const roads = catalogue.series.find((s) => s.members.some((m) => m.id === 'dfi-surface-defects-2021'));
  const edition = roads.members.find((m) => m.id === 'dfi-surface-defects-2021');
  // A fresh load (about:blank first: a goto that changes only the hash does not reload the page).
  await page.goto('about:blank');
  await page.goto('/maps/#detail=dfi-surface-defects-2021');
  await expect(page.locator('#catalogueDetailView .catalogue-detail__name')).toHaveText(`${roads.name}, ${edition.label}`, { timeout: 45000 });
  await expect(page.locator('#catalogueDetailView .catalogue-detail__trail')).toHaveText(`Places › Transport › ${roads.name}`);
  await expect.poll(() => page.title()).toContain(`${roads.name}, ${edition.label}`);
});

/* ------------------------------------------------------------------ Phelim Birch's notes, 20 Nov 2026 (w20-ui2) */

const mapsIn = (s) => s.members.length + (s.local?.length || 0);

test('N52 the Details page\'s Section line ends with the row\'s name when the row holds several maps, and only then', async ({ page }) => {
  const counties = catalogue.series.find((s) => s.id === 'counties-counties');
  const shelf = catalogue.shelves.find((s) => s.id === counties.shelf);
  // A row of one map under Boundaries, on a shelf with no headings of its own.
  const flatShelf = (s) => catalogue.shelves.find((x) => x.id === s.shelf)?.flat;
  const single = catalogue.series.find((s) => s.kind === 'Boundary' && mapsIn(s) === 1 && flatShelf(s) && s.members[0].label === s.name);
  const singleShelf = catalogue.shelves.find((s) => s.id === single.shelf);
  expect(mapsIn(counties)).toBeGreaterThan(1);
  expect(mapsIn(single)).toBe(1);
  await open(page);
  const trail = page.locator('#catalogueDetailView .catalogue-detail__trail');
  await page.evaluate(() => window.uiController.showCatalogueDetailView('counties-ireland-1922'));
  await expect(trail).toHaveText(`Boundaries › ${shelf.name} › ${counties.name}`);
  // A row of one map: its name is the page's heading, not repeated on the line.
  await page.evaluate((id) => window.uiController.showCatalogueDetailView(id), single.members[0].id);
  await expect(page.locator('#catalogueDetailView .catalogue-detail__name')).toHaveText(single.name);
  await expect(trail).toHaveText(`Boundaries › ${singleShelf.name}`);
});

test('N53 a row\'s second line wraps word by word, each dot kept with the fact before it', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript((ids) => {
    const KEY = 'civgraph.catalogueNext.v2';
    if (!sessionStorage.getItem(KEY)) sessionStorage.setItem(KEY, JSON.stringify({ opened: ids }));
  }, SHELF_IDS);
  await page.goto('/maps/');
  await page.getByRole('button', { name: 'Open the catalogue' }).click({ timeout: 45000 });
  const town = row(page, 'townlands-townlands');
  await town.scrollIntoViewIfNeeded();
  const facts = await town.locator('.cn-row__credit .cn-row__item').evaluateAll((items) => items.map((el) => ({
    display: getComputedStyle(el).display,
    text: el.textContent,
    lines: el.getClientRects().length,
  })));
  expect(facts.length).toBeGreaterThan(1);
  for (const f of facts) expect(f.display).toBe('inline');
  // Every fact but the last ends with its dot, joined by a no-break space.
  for (const f of facts.slice(0, -1)) expect(f.text.endsWith(' ·')).toBe(true);
  // At 375px the facts fill each line: one breaks across two lines rather than moving whole.
  expect(facts.some((f) => f.lines > 1)).toBe(true);
});

test('N54 a row of several maps keeps one strip of chips, open or closed, each map with its Zoom and Download', async ({ page }) => {
  // Phelim Birch chose the strip (25 Nov 2026, Option B), in place of the opened row's dated list.
  await open(page);
  const counties = catalogue.series.find((s) => s.id === 'counties-counties');
  const r = row(page, counties.id);
  const strip = r.locator(':scope > .cn-chips .cn-chip[data-cn-toggle]');
  await expect(strip.first()).toBeVisible();
  const closed = await strip.evaluateAll((els) => els.map((el) => el.getAttribute('data-cn-toggle')));
  // Each map on the strip: its chip, then its own Zoom and Download, as a map's parts have; no Details.
  const first = r.locator(':scope > .cn-chips > .cn-item').first();
  await expect(first.locator('.cn-chip[data-cn-toggle]')).toHaveCount(1);
  await expect(first.locator('[data-cn-act="zoom"]')).toHaveCount(1);
  await expect(first.locator('[data-cn-act="downloads"]')).toHaveCount(1);
  await expect(r.locator(':scope > .cn-chips [data-cn-act="details"]')).toHaveCount(0);
  await r.locator('[data-cn-expand]').click();
  // The same strip, the same maps, in the same order, once the row is open; no dated list.
  await expect(r.locator('.cn-dlist, .cn-dlist__item')).toHaveCount(0);
  expect(await strip.evaluateAll((els) => els.map((el) => el.getAttribute('data-cn-toggle')))).toEqual(closed);
  await expect(r.locator('.cn-panel .cn-picker')).toBeVisible();
  // A chip on the opened row's strip adds its map; its Zoom is there too.
  await r.locator(`:scope > .cn-chips [data-cn-toggle="${closed[1]}"]`).click();
  await expect.poll(() => loaded(page)).toContain(closed[1]);
  await expect(r.locator(`:scope > .cn-chips [data-cn-act="zoom"][data-map="${closed[1]}"]`)).toHaveCount(1);
  await r.locator('[data-cn-expand]').click();
  await expect(strip.first()).toBeVisible();
  // The switch for maps still to be added stays on an opened row, with the strip.
  const withTodo = catalogue.series.find((s) => s.id === 'electoral-divisions-district-electoral-divisions');
  const t = row(page, withTodo.id);
  await t.scrollIntoViewIfNeeded();
  await t.locator('[data-cn-expand]').click();
  await expect(t.locator(':scope > .cn-chips [data-cn-todo]')).toBeVisible();
  await expect(t.locator(':scope > .cn-chips .cn-chip[data-cn-toggle]').first()).toBeVisible();
});

test('N55 a map\'s own description shows in its row, as on its Details page; a map with none shows nothing', async ({ page }) => {
  await open(page);
  await pane(page).locator('[data-cn-tab="statistics"]').click();
  const description = (id) => page.evaluate((x) => window.uiController._catalogueNext.mapDescription(x), id);
  // The census statistics' own texts were AI-written and are gone (the 16 longer ones on 24 Nov, the
  // 69 template ones on 27 Nov 2026, owner-approved): none is left to show.
  const census = catalogue.series.filter((x) => x.topics);
  expect(census.length).toBeGreaterThan(0);
  for (const s of census.slice(0, 20)) expect(await description(s.members[0].id)).toBe('');
  const one = row(page, census[0].id);
  await one.scrollIntoViewIfNeeded();
  await one.locator('[data-cn-expand]').click();
  await expect(one.locator('.cn-picker')).toBeVisible();
  await expect(one.locator('.cn-mapdesc')).toHaveCount(0);
  // Two maps of a row, each with Phelim Birch's description: the chosen map's shows under
  // "Details for", and only that one; choosing the other shows its own.
  const several = catalogue.series.find((x) => x.id === 'counties-counties');
  const [a, b] = several.members.filter((m) => !m.of);
  const about = require('../../data/catalogue/map-about.json').maps;
  await pane(page).locator('[data-cn-tab="boundaries"]').click();
  const r = row(page, several.id);
  await r.scrollIntoViewIfNeeded();
  await r.locator('[data-cn-expand]').click();
  await openPick(r, a.label);
  await expect(r.locator('.cn-panel .cn-mapdesc')).toContainText(about[a.id].text[0]);
  await openPick(r, b.label);
  await expect(r.locator('.cn-panel .cn-mapdesc')).toContainText(about[b.id].text[0]);
  await expect(r.locator('.cn-mapdesc')).toHaveCount(1);
  // A map with no description of its own: no block, no placeholder.
  await page.goto('about:blank');
  await open(page);
  const counties = row(page, 'local-government-administrative-areas');
  expect(about['admin-areas-1936-04-01']).toBeUndefined();
  expect(await description('admin-areas-1936-04-01')).toBe('');
  await counties.scrollIntoViewIfNeeded();
  await counties.locator('[data-cn-expand]').click();
  await expect(counties.locator('.cn-picker')).toBeVisible();
  await openPick(counties, '01 Apr 1936');
  await expect(counties.locator('.cn-mapdesc')).toHaveCount(0);
});

test('N56 every chip, dot and Add button in a row takes the row\'s colour, on the map or off; the loaded-layers panel keeps the map\'s', async ({ page }) => {
  await open(page);
  const town = catalogue.series.find((s) => s.id === 'townlands-townlands');
  const r = row(page, town.id);
  await r.scrollIntoViewIfNeeded();
  await r.locator('[data-cn-expand]').click();
  const colours = () => r.locator('.cn-chip[data-cn-toggle], .cn-add').evaluateAll((els) => [...new Set(els.map((el) => el.style.getPropertyValue('--c').toLowerCase()))]);
  expect(await colours()).toEqual([town.color.toLowerCase()]);
  // Versions and council maps have colours of their own; their chips still take the row's.
  expect(catalogue.maps['osni-open-data-50k-boundaries-townlands'].color.toLowerCase()).not.toBe(town.color.toLowerCase());
  const local = town.local[0].id;
  await r.locator(`[data-cn-toggle="${local}"]`).first().click();
  await expect.poll(() => loaded(page)).toContain(local);
  const live = await page.evaluate((id) => window.mapController.getLayerColour(id), local);
  expect(live).toBeTruthy();
  expect(await colours()).toEqual([town.color.toLowerCase()]);
});

test('N57 an old address naming Townlands 1844 (in no row) opens the Townlands page; a map in no row names its parts as the catalogue does', async ({ page }) => {
  await page.goto('/maps/#detail=ni-townlands-1844');
  await expect(page.locator('#catalogueDetailView')).toBeVisible({ timeout: 45000 });
  await expect.poll(() => page.evaluate(() => window.__civgraphTest2.app.currentDetailMapId), { timeout: 45000 }).toBe('all-ireland-townlands');
  await expect.poll(() => page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get('detail'))).toBe('all-ireland-townlands');
  await expect(page.locator('#catalogueDetailView .catalogue-detail__name')).toHaveText('Townlands');
  // eds-roi-1921-06-28 is in no row: its parts go by the labels its map gives them, under "Parts".
  await page.evaluate(() => window.uiController.showCatalogueDetailView('eds-roi-1921-06-28'));
  const view = page.locator('#catalogueDetailView');
  await expect(view.locator('.catalogue-detail__section-title', { hasText: 'Parts (4)' })).toBeVisible();
  await expect(view.locator('.catalogue-detail__section-title', { hasText: 'Variants' })).toHaveCount(0);
  for (const label of ['Connacht', 'Leinster', 'Munster', 'Ulster (outside Northern Ireland)']) {
    await expect(view.locator('.catalogue-detail__variant', { hasText: label })).toHaveCount(1);
  }
});

test('N58 a hidden copy or version of a map opens that map\'s Details page; a referendum counted by constituency keeps its own', async ({ page }) => {
  // Owner, 21 Nov 2026 ("limit the redirect"): the referendums link to the constituency map
  // (mapLinks, for #layers=), but are another subject (ownDetails).
  expect(catalogue.ownDetails).toContain('eu-referendum-2016');
  expect(catalogue.mapLinks['eu-referendum-2016'].map).toBe('pc-2008');
  const detail = () => page.evaluate(() => window.__civgraphTest2.app.currentDetailMapId);
  const hashDetail = () => page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get('detail'));
  // Kept: Provinces 2019 is the 1955 map.
  await page.goto('/maps/#detail=provinces');
  await expect(page.locator('#catalogueDetailView')).toBeVisible({ timeout: 45000 });
  await expect.poll(detail, { timeout: 45000 }).toBe('provinces-1955');
  await expect.poll(hashDetail).toBe('provinces-1955');
  // Dropped: the EU referendum opens its own page and keeps its address, as before 20 Nov.
  await page.goto('about:blank');
  await page.goto('/maps/#detail=eu-referendum-2016');
  await expect(page.locator('#catalogueDetailView')).toBeVisible({ timeout: 45000 });
  await expect.poll(detail, { timeout: 45000 }).toBe('eu-referendum-2016');
  // Still its own once the catalogue has loaded and the holders are set.
  await expect.poll(() => page.evaluate(() => Boolean(window.uiController._catalogueNext?.data)), { timeout: 45000 }).toBe(true);
  await page.evaluate(() => window.uiController.showCatalogueDetailView('eu-referendum-2016'));
  await expect.poll(detail).toBe('eu-referendum-2016');
  await expect.poll(hashDetail).toBe('eu-referendum-2016');
  await expect(page.locator('#catalogueDetailView .catalogue-detail__name')).toContainText('Referendum');
});

/* ------------------------------------------------------------------ Phelim Birch's review, 26 Nov 2026 */

test('N59 the open map\'s button closes it again; another map\'s opens that one', async ({ page }) => {
  await open(page);
  await row(page, LGD).locator('[data-cn-expand]').click();
  const r = row(page, LGD);
  await openPick(r, '1985');
  await pickMore(r).click();
  await expect(pickMore(r)).toHaveAttribute('aria-expanded', 'false');
  await expect(r.locator('.cn-panel .cn-ed')).toHaveCount(0);
  await pickMore(r).click();
  await expect(pickMore(r)).toHaveAttribute('aria-expanded', 'true');
  await expect(r.locator('.cn-panel .cn-mapdesc')).toContainText('1985');
  // Closed, then another map chosen: that one opens.
  await pickMore(r).click();
  await picker(r).selectOption({ label: '1993' });
  await expectPicked(r, '1993');
  await expect(r.locator('.cn-panel .cn-ed')).toHaveCount(1);
});

test('N60 the Details page: a one-map row\'s main map does not end its Section line with its own name; its council map does', async ({ page }) => {
  await open(page);
  const trail = page.locator('#catalogueDetailView .catalogue-detail__trail');
  await page.evaluate(() => window.uiController.showCatalogueDetailView('roi-municipal-districts-2019'));
  await expect(page.locator('#catalogueDetailView .catalogue-detail__name')).toHaveText('Municipal Districts, 2019 (current)');
  await expect(trail).not.toContainText('Municipal Districts');
  await page.evaluate(() => window.uiController.showCatalogueDetailView('oda-map-00639-municipal-district'));
  await expect(trail).toHaveText(/› Municipal Districts$/);
  // The label and its value do not run together.
  const gap = await page.locator('#catalogueDetailView .catalogue-detail__meta-row').first().evaluate((el) => getComputedStyle(el).columnGap);
  expect(parseFloat(gap)).toBeGreaterThan(0);
});

test("N61 the Details page's colour is the row's, as the catalogue shows it, not a map's older own colour", async ({ page }) => {
  const s = catalogue.series.find((x) => x.members.some((m) => m.id === 'local-authorities-1927'));
  expect(catalogue.maps['local-authorities-1927'].color.toLowerCase()).not.toBe(s.color.toLowerCase());
  await open(page);
  await page.evaluate(() => window.uiController.showCatalogueDetailView('local-authorities-1927'));
  const swatch = page.locator('#catalogueDetailView .catalogue-detail__color');
  const hex = (c) => '#' + c.match(/\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
  await expect.poll(async () => hex(await swatch.evaluate((el) => getComputedStyle(el).backgroundColor))).toBe(s.color.toLowerCase());
  // Its Add/Remove from map button too (Phelim Birch, 28 Nov 2026).
  const toggle = page.locator('#catalogueDetailView [data-cn-detail-actions] [data-cn-toggle]');
  await expect(toggle).toHaveCount(1);
  expect((await toggle.evaluate((el) => el.style.getPropertyValue('--c'))).trim().toLowerCase()).toBe(s.color.toLowerCase());
});

test('N62 leaving a Details page returns to its map\'s row, not the top of the catalogue', async ({ page }) => {
  await open(page);
  // The last row drawn, well down the list: its first map's page opened as the layer list opens it.
  const last = await pane(page).locator('[data-cn-series]').last().getAttribute('data-cn-series');
  const s = catalogue.series.find((x) => x.id === last);
  expect(s?.members?.length).toBeGreaterThan(0);
  await page.evaluate(() => { const p = document.querySelector('.pane__content[data-tab-content="catalogue"]'); if (p) p.scrollTop = 0; });
  await page.evaluate((id) => window.uiController.showCatalogueDetailView(id), s.members[0].id);
  await expect(page.locator('#catalogueDetailView')).toBeVisible();
  await page.locator('#catalogueBackLink').click();
  await expect(row(page, last)).toBeInViewport();
  await expect(row(page, last).locator('[data-cn-expand]')).toHaveAttribute('aria-expanded', 'true');
});

test('N63 adding a map leaves the view where it was (each layer has its own Zoom button)', async ({ page }) => {
  await open(page);
  const view = () => page.evaluate(() => {
    const map = window.__civgraphTest2.mapController.map;
    const c = map.getCenter();
    return [Number(c.lng.toFixed(4)), Number(c.lat.toFixed(4)), Number(map.getZoom().toFixed(2))];
  });
  const before = await view();
  const chip = row(page, LGD).locator(`.cn-chips [data-cn-toggle="${LGD_NEWEST}"]`);
  await chip.scrollIntoViewIfNeeded();
  await chip.click();
  await expect.poll(() => loaded(page)).toContain(LGD_NEWEST);
  await page.waitForTimeout(600);
  expect(await view()).toEqual(before);
});

/* ------------------------------------------------------------------ Phelim Birch's reply, 25 Nov 2026 (Option B) */

test('N64 the opened row\'s previous and next buttons step to the maps either side on the strip', async ({ page }) => {
  await open(page);
  const r = row(page, LGD);
  await r.locator('[data-cn-expand]').click();
  const labels = await picker(r).locator('option').allTextContents();
  expect(labels.length).toBeGreaterThan(2);
  const prev = r.locator('.cn-picker [data-cn-step="prev"]');
  const next = r.locator('.cn-picker [data-cn-step="next"]');
  await openPick(r, labels[0]);
  // The first map has nothing before it.
  await expect(prev).toBeDisabled();
  await expect(next).toHaveAttribute('aria-label', `Next map: ${labels[1]}`);
  await next.click();
  await expectPicked(r, labels[1]);
  // The focus stays on the button, so the reader can step on.
  await expect(r.locator('.cn-picker [data-cn-step="next"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expectPicked(r, labels[2]);
  await prev.click();
  await expectPicked(r, labels[1]);
  // The last map has nothing after it.
  await openPick(r, labels[labels.length - 1]);
  await expect(next).toBeDisabled();
  await expect(prev).toHaveAttribute('aria-label', `Previous map: ${labels[labels.length - 2]}`);
  // Stepping does not add a map to the map.
  expect(await loaded(page)).not.toContain(lgd.members.find((m) => m.label === labels[1]).id);
});

test('N65 "Show N to be added" sits to the right of "+N more", on the strip\'s one line', async ({ page }) => {
  await open(page);
  const s = catalogue.series.find((x) => x.todo?.length && x.members.filter((m) => !m.of).length > 6);
  expect(s).toBeTruthy();
  const r = row(page, s.id);
  await r.scrollIntoViewIfNeeded();
  const more = r.locator(':scope > .cn-chips > [data-cn-more]');
  const todo = r.locator(':scope > .cn-chips > [data-cn-todo]');
  await expect(todo).toBeVisible();
  const order = await r.locator(':scope > .cn-chips').evaluate((box) => {
    const kids = [...box.children];
    const m = box.querySelector(':scope > [data-cn-more]');
    const t = box.querySelector(':scope > [data-cn-todo]');
    return { more: kids.indexOf(m), todo: kids.indexOf(t), last: kids.length - 1 };
  });
  expect(order.todo).toBe(order.last);
  expect(order.more).toBe(order.todo - 1);
  if (await more.isVisible()) {
    const [m, t] = [await more.boundingBox(), await todo.boundingBox()];
    // fitChips keeps at least one map chip showing; where one dated chip, "+N more" and the switch
    // can't share a narrow pane's line (owner, 30 Nov 2026: full dates on edition chips), the
    // switch may wrap — but only then.
    const shownChips = await r.locator(':scope > .cn-chips > .cn-chip:not([data-cn-more]):not([data-cn-todo]):visible').count();
    if (shownChips > 1 || Math.abs(t.y - m.y) < 4) {
      expect(t.x).toBeGreaterThan(m.x);
      expect(Math.abs(t.y - m.y)).toBeLessThan(4);
    }
  }
});

for (const [name, viewport] of [['desktop', { width: 1280, height: 860 }], ['phone', { width: 375, height: 812 }]]) {
  test(`N71 a closed row's credit line is compact, keeps the people it was derived from, and opens to the full credit (${name})`, async ({ page }) => {
    // The owner's report (28 Nov 2026): the NUTS Regions row ran four makers' derived-from sentences
    // into one long line. Closed, a row names its makers and the people its maps were derived from
    // (the owner's rule of 27 Nov 2026); the opened row keeps the full credit.
    await page.setViewportSize(viewport);
    if (name === 'phone') {
      await page.addInitScript((ids) => {
        const KEY = 'civgraph.catalogueNext.v2';
        if (!sessionStorage.getItem(KEY)) sessionStorage.setItem(KEY, JSON.stringify({ opened: ids }));
      }, SHELF_IDS);
      await page.goto('/maps/');
      await page.getByRole('button', { name: 'Open the catalogue' }).click({ timeout: 45000 });
      await expect(pane(page).locator('[data-cn-results]')).toBeVisible({ timeout: 45000 });
    } else await open(page);
    // At most two lines: the credit line's own box, or on a narrow pane the facts it runs on from.
    const lines = (r) => r.locator('.cn-row__facts').evaluate((facts) => {
      const box = getComputedStyle(facts).display === 'contents' ? /** @type {HTMLElement} */ (facts.querySelector('.cn-row__credit')) : facts;
      return Math.round(box.getBoundingClientRect().height / parseFloat(getComputedStyle(box).lineHeight));
    });
    const nuts = row(page, 'census-nuts-2-regions');
    await nuts.scrollIntoViewIfNeeded();
    const credit = nuts.locator('.cn-row__credit');
    await expect(credit).toContainText('TÉ, LPS (OSNI), CSO');
    await expect(credit).not.toContainText('derived from');
    expect((await credit.textContent()).length).toBeLessThan(40);
    expect(await lines(nuts)).toBeLessThanOrEqual(2);
    await expect(credit).toHaveAttribute('title', /Eurostat's NUTS codes and names/);
    await nuts.locator('[data-cn-expand]').click();
    await expect(nuts.locator('.cn-row__credit')).toContainText("TÉ, LPS (OSNI); derived from the council boundaries of Tailte Éireann and the district boundaries of OSNI, with Eurostat's NUTS codes and names");
    // A row of maps derived from a person's maps keeps that person, and XrysD's own edition.
    const admin = row(page, 'local-government-administrative-areas');
    await admin.scrollIntoViewIfNeeded();
    // Its own short credit while collapsed (owner, 21 Dec 2026: Phelim Birch's question C-O19).
    await expect(admin.locator('.cn-row__credit')).toContainText('Moore, XrysD, Matthews');
    expect(await lines(admin)).toBeLessThanOrEqual(2);
    await admin.locator('[data-cn-expand]').click();
    await expect(admin.locator('.cn-row__credit')).toContainText("Moore; derived from Paddy Matthews' district electoral division maps; assembled by Scott Moore");
  });
}

/* ------------------------------------------------------------------ Phelim Birch, 29 Nov 2026 */

// A map named by its dataset's long title pushed the opened row's next button onto a line of its
// own, and the map's tools onto another. The menu now shrinks and ends in an ellipsis, its title
// gives the whole name, and the buttons keep their places, at every pane width and in both themes.
const POLLING = 'elections-and-voting-polling-districts';
const LONG_NAME = 'Polling Districts of the County Borough of Galway City Council OpenData Dataset Export 2019 (Version 3, Generalised 20 m)';
/** The opened row's "Details for" header, measured: its lines, and anything past its edges or the page's. */
const pickerFit = (r) => r.locator('.cn-picker').evaluate((el) => {
  const box = (/** @type {Element} */ e) => e.getBoundingClientRect();
  const mid = (/** @type {Element} */ e) => Math.round(box(e).top + box(e).height / 2);
  const own = box(el);
  const select = /** @type {HTMLSelectElement} */ (el.querySelector('select'));
  const nav = [el.querySelector('[data-cn-step="prev"]'), select, el.querySelector('[data-cn-step="next"]')].map((e) => /** @type {Element} */ (e));
  const acts = [...el.querySelectorAll('.cn-picker__acts > *')];
  const all = [el.querySelector('.cn-picker__for'), ...nav, ...acts].map((e) => /** @type {Element} */ (e));
  return {
    navMids: nav.map(mid),
    navInOrder: box(nav[0]).right <= box(select).left + 0.5 && box(select).right <= box(nav[2]).left + 0.5,
    actsMids: acts.map(mid),
    // Centres within a few pixels of each other share a line.
    lines: all.map(mid).sort((a, b) => a - b).filter((m, i, a) => i === 0 || m - a[i - 1] > 6).length,
    outside: all.filter((e) => box(e).left < own.left - 0.5 || box(e).right > own.right + 0.5).length,
    overflow: el.scrollWidth - el.clientWidth,
    pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ellipsis: getComputedStyle(select).textOverflow,
    narrower: box(select).width < own.width,
  };
});

for (const [name, viewport] of [['desktop', { width: 1600, height: 900 }], ['phone', { width: 375, height: 812 }]]) {
  test(`N72 a very long name in "Details for" ends in an ellipsis, its buttons beside it and nothing past the edge (${name})`, async ({ page }) => {
    test.setTimeout(240000);
    const target = catalogue.series.find((s) => s.id === POLLING).members[1].id;
    // The catalogue as served, with one map given a very long name.
    await page.route('**/_api/catalogue?view=pane-core*', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const rename = (o) => {
        if (!o || typeof o !== 'object') return;
        if (o.id === target && typeof o.label === 'string') o.label = LONG_NAME;
        for (const v of Object.values(o)) rename(v);
      };
      rename(body);
      await route.fulfill({ response, json: body });
    });
    await page.setViewportSize(viewport);
    await page.addInitScript((ids) => {
      const KEY = 'civgraph.catalogueNext.v2';
      if (!sessionStorage.getItem(KEY)) sessionStorage.setItem(KEY, JSON.stringify({ opened: ids }));
    }, SHELF_IDS);
    // Desktop: a narrow, a middling and a wide pane (split.js keeps a share of the page); a phone: its one pane.
    const widths = name === 'phone' ? [null] : [340, 480, 760];
    for (const theme of ['light', 'dark']) {
      for (const width of widths) {
        await page.goto('/maps/');
        await page.evaluate(([pct, t]) => {
          if (pct) localStorage.setItem('civgraph.catalogueNext.split.v1', JSON.stringify({ manual: pct }));
          localStorage.setItem('theme', t);
        }, [width ? (width / viewport.width) * 100 : 0, theme]);
        await page.reload();
        if (name === 'phone') {
          // The phone remembers that the catalogue was open after the first pass.
          await expect(page.getByRole('button', { name: /^(Open the catalogue|Show map)$/ })).toBeVisible({ timeout: 45000 });
          const openIt = page.getByRole('button', { name: 'Open the catalogue' });
          if (await openIt.isVisible()) await openIt.click();
        }
        await expect(pane(page).locator('[data-cn-results]')).toBeVisible({ timeout: 45000 });
        const r = row(page, POLLING);
        await r.scrollIntoViewIfNeeded();
        if ((await r.locator('[data-cn-expand]').getAttribute('aria-expanded')) !== 'true') await r.locator('[data-cn-expand]').click();
        await picker(r).selectOption({ label: LONG_NAME });
        await expect(picker(r)).toHaveAttribute('title', LONG_NAME);
        // A screen reader reads the chosen option, whole.
        expect(await chosenLabel(r)).toBe(LONG_NAME);
        const fit = await pickerFit(r);
        const label = `${theme} ${width ? `${width}px pane` : 'phone'}`;
        // Previous, the menu and next on one line, in that order.
        expect(Math.max(...fit.navMids) - Math.min(...fit.navMids), label).toBeLessThanOrEqual(3);
        expect(fit.navInOrder, label).toBe(true);
        // The tools on one line; "Details for", the menu and the tools on at most two lines.
        expect(Math.max(...fit.actsMids) - Math.min(...fit.actsMids), label).toBeLessThanOrEqual(3);
        expect(fit.lines, label).toBeLessThanOrEqual(2);
        // Nothing past the header's edge or the page's, and the name shrinks with an ellipsis.
        expect(fit.outside, label).toBe(0);
        expect(fit.overflow, label).toBeLessThanOrEqual(0);
        expect(fit.pageOverflow, label).toBeLessThanOrEqual(0);
        expect(fit.ellipsis, label).toBe('ellipsis');
        expect(fit.narrower, label).toBe(true);
      }
    }
  });
}

test('W93 #fit=<mapId>:<feature> and #fit=<mapId> frame a geography without loading it and stay until pan/zoom', async ({ page }) => {
  await open(page, 'layers=ded-1924-06-20&fit=lgd-1966:Belfast+County+Borough', { shelves: 'closed' });
  await expect.poll(async () => page.evaluate(() => {
    const app = window.__civgraphTest2?.app;
    const map = app?.mapController?.map;
    if (!map) return null;
    const c = map.getCenter();
    return {
      lng: c.lng,
      lat: c.lat,
      zoom: map.getZoom(),
      loaded: app.getLoadedLayerIds(),
      hash: location.hash,
    };
  })).toMatchObject({
    loaded: ['ded-1924-06-20'],
  });
  const fitted = await page.evaluate(() => {
    const map = window.__civgraphTest2.app.mapController.map;
    const c = map.getCenter();
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    return { lng: c.lng, lat: c.lat, zoom: map.getZoom(), fit: params.get('fit'), hasLng: params.has('lng'), hasLat: params.has('lat'), hasZoom: params.has('zoom') };
  });
  // Centred on Belfast County Borough (~ -5.916, 54.602) and zoomed in with breathing room.
  expect(fitted.lng).toBeGreaterThan(-5.96);
  expect(fitted.lng).toBeLessThan(-5.87);
  expect(fitted.lat).toBeGreaterThan(54.57);
  expect(fitted.lat).toBeLessThan(54.64);
  expect(fitted.zoom).toBeGreaterThan(9);
  // Short geography-based URL stays in the address bar without coordinates until manual pan/zoom.
  expect(fitted.fit).toBe('lgd-1966:Belfast County Borough');
  expect(fitted.hasLng).toBe(false);
  expect(fitted.hasLat).toBe(false);
  expect(fitted.hasZoom).toBe(false);

  // Manual zoom via the map's zoom-in button clears fit= and switches to lng/lat/zoom.
  await page.locator('.leaflet-control-zoom-in').click();
  await expect.poll(async () => page.evaluate(() => {
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    return { fit: params.get('fit'), hasLng: params.has('lng'), hasLat: params.has('lat'), hasZoom: params.has('zoom') };
  })).toEqual({ fit: null, hasLng: true, hasLat: true, hasZoom: true });

  // Whole-layer fit (<mapId> alone) frames that layer without loading it.
  await page.goto('about:blank');
  await open(page, 'layers=ded-1924-06-20&fit=lgd-2012', { shelves: 'closed' });
  await expect.poll(async () => page.evaluate(() => {
    const app = window.__civgraphTest2?.app;
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    return { loaded: app?.getLoadedLayerIds?.(), fit: params.get('fit'), hasLng: params.has('lng') };
  })).toEqual({ loaded: ['ded-1924-06-20'], fit: 'lgd-2012', hasLng: false });
});
