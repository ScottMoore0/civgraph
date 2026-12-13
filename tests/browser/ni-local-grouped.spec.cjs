const { test, expect } = require('./helpers/no-tile-network.cjs');
const { emptyFlatGeobuf, emptyPmtiles, fulfillBytes } = require('./helpers/layer-data-stand-ins.cjs');

/**
 * The pre-1973 Northern Ireland local elections, one entry a year (packages/map/app/ni-local-view.js):
 * the level, votes/seats and aldermen toggles, the hatching of areas whose results are missing
 * or incomplete, the address, the old addresses of single council rounds, and the pane at phone
 * width. See ni-local-grouped.test.mjs for the data behind it.
 */

const BOOT_TIMEOUT = 45000;
const YEAR_BODY = 'Northern Ireland local elections';

async function bootApp(page, hash = '') {
  await page.goto(`/maps/${hash}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__civgraphTest2BootStarted === true, null, { timeout: BOOT_TIMEOUT });
  await page.waitForFunction(() => typeof window.__civgraphTest2?.whenIdle === 'function', null, { timeout: BOOT_TIMEOUT });
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.evaluate(async () => {
    window.__civgraphTest2.elections = await window.__civgraphTest2.app.ensureElections();
  });
}

async function openYear(page, year, options = {}) {
  await page.evaluate(async ({ body, year: y, options: o }) => {
    const elections = window.__civgraphTest2.elections;
    const entry = elections.findEntry(body, String(y));
    await elections.loadNiLocalGroup(entry, o);
  }, { body: YEAR_BODY, year, options });
  await expect(page.locator('#electionPaneTitle')).toHaveText(`${year} Northern Ireland local elections`);
}

function viewState(page) {
  return page.evaluate(() => {
    const elections = window.__civgraphTest2.elections;
    const view = elections.niLocal;
    const map = window.__civgraphTest2.app.mapController.map;
    const sourceMapId = view?.sourceMapId();
    const testId = window.__civgraphTest2.app.mapController.mainToTest?.get(sourceMapId) || sourceMapId;
    const hatch = map.getLayer(`${testId}-election-hatch`) ? map.getFilter(`${testId}-election-hatch`) : null;
    return {
      active: Boolean(view?.active),
      key: elections.activeEntry?.key,
      level: view?.level,
      show: view?.show,
      members: view?.members,
      sourceMapId,
      hatch: hatch ? JSON.stringify(hatch) : null,
      hash: decodeURIComponent(location.hash)
    };
  });
}

test('the year list replaces the pre-1973 council rounds', async ({ page }) => {
  await bootApp(page);
  const cards = await page.evaluate(() => {
    const cardsList = window.__civgraphTest2.elections.buildCatalogueCards();
    return {
      groups: cardsList.filter((c) => c.niLocalGroup).map((c) => c.key),
      // A council's by-election is its own card (owner's decision, 13 Dec 2026), never a round.
      councilRounds: cardsList.filter((c) => c.kind !== 'by-election' && /(council|commissioners)$/.test(String(c.bodySlug || '').replace(/-aldermen$/, '')) && String(c.date) < '1973').length,
      councilByElections: cardsList.filter((c) => c.kind === 'by-election' && /(council|commissioners)$/.test(String(c.bodySlug || '').replace(/-aldermen$/, '')) && String(c.date) < '1973').length,
      later: cardsList.filter((c) => c.bodyGroup === 'local-government').length
    };
  });
  expect(cards.groups).toContain('ni-local__1946');
  expect(cards.groups).toContain('ni-local__1924');
  // Before 1921 the island's year, "Irish local elections".
  expect(cards.groups).toContain('ireland-local__1911');
  expect(cards.groups).not.toContain('ni-local__1911');
  expect(cards.councilRounds).toBe(0);
  expect(cards.councilByElections).toBeGreaterThan(100);
  expect(cards.later).toBeGreaterThan(0);
});

test('level, votes or seats, and aldermen toggles redraw the map and keep the address', async ({ page }) => {
  test.setTimeout(120000);
  await bootApp(page);
  await openYear(page, 1946, { level: 'districts', show: 'seats', members: 'councillors' });
  let state = await viewState(page);
  expect(state.active).toBe(true);
  expect(state.key).toBe('ni-local__1946');
  expect(state.level).toBe('districts');
  expect(state.hash).toContain('electionLevel=districts');
  expect(state.hash).toContain('electionShow=seats');

  await page.locator('[data-ni-level="ded"]').click();
  await expect(page.locator('[data-ni-level="ded"]')).toHaveAttribute('aria-pressed', 'true');
  state = await viewState(page);
  expect(state.level).toBe('ded');
  expect(state.sourceMapId).toMatch(/^ded-/);
  expect(state.hash).toContain('electionLevel=ded');

  await page.locator('[data-ni-show="votes"]').click();
  await expect(page.locator('[data-ni-show="votes"]')).toHaveAttribute('aria-pressed', 'true');
  state = await viewState(page);
  expect(state.show).toBe('votes');
  expect(state.hash).toContain('electionShow=votes');

  // 1946 had aldermanic polls (Belfast): the toggle is there and switches the results.
  const aldermen = page.locator('[data-ni-members="aldermen"]');
  await expect(aldermen).toBeVisible();
  await aldermen.click();
  state = await viewState(page);
  expect(state.members).toBe('aldermen');
  expect(state.hash).toContain('electionMembers=aldermen');
  await page.locator('[data-ni-members="councillors"]').click();
  state = await viewState(page);
  expect(state.members).toBe('councillors');
  expect(state.hash).not.toContain('electionMembers');

  // Keyboard: the buttons are reachable and Enter presses them.
  await page.locator('[data-ni-level="counties"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-ni-level="counties"]')).toHaveAttribute('aria-pressed', 'true');
});

test('a level with no results that year is greyed out with the reason', async ({ page }) => {
  await bootApp(page);
  // 1934: borough and town polls only, no county councils, and no aldermanic polls.
  await openYear(page, 1934);
  const ced = page.locator('[data-ni-level="ced"]');
  await expect(ced).toHaveAttribute('aria-disabled', 'true');
  expect(await ced.getAttribute('title')).toMatch(/1934/);
  await ced.click({ force: true });
  expect((await viewState(page)).level).not.toBe('ced');
  // No aldermanic polls in 1934: no Members toggle.
  await expect(page.locator('[data-ni-members]')).toHaveCount(0);
});

test('areas whose results are missing or incomplete are hatched, and the legend says so', async ({ page }) => {
  await bootApp(page);
  await openYear(page, 1946, { level: 'districts', show: 'seats', members: 'councillors' });
  const expected = await page.evaluate(async () => {
    const data = await (await fetch('/render/metadata/ni-local/1946.json')).json();
    return data.levels.districts.features.councillors.filter((f) => f.hatch).map((f) => f.k);
  });
  expect(expected.length).toBeGreaterThan(0);
  const state = await viewState(page);
  expect(state.hatch).not.toBeNull();
  for (const key of expected.slice(0, 5)) expect(state.hatch).toContain(JSON.stringify(key));
  const legend = await page.evaluate(() => window.__civgraphTest2.elections.legendModel());
  expect(legend.keyNotes.some((note) => note.kind === 'hatch' && /not available or incomplete/.test(note.text))).toBe(true);
  // The strip's Key button says what the hatching means, over the map.
  await page.locator('#electionPartyStrip [data-election-notes]').click();
  await expect(page.getByRole('dialog', { name: 'Map key' })).toContainText('Results not available or incomplete');
  await page.keyboard.press('Escape');
  // The pane opens a hatched area with its reason.
  await page.evaluate((key) => {
    const view = window.__civgraphTest2.elections.niLocal;
    view.renderArea(view.itemByKey(key));
  }, expected[0]);
  await expect(page.locator('.ni-local-hatch-note')).toBeVisible();
});

test('the address restores the year, level, mode and members; old round addresses still open the round', async ({ page }) => {
  test.setTimeout(120000);
  await bootApp(page, `#electionBody=${encodeURIComponent(YEAR_BODY)}&electionDate=1946&electionLevel=ded&electionShow=votes&electionMembers=aldermen`);
  await page.waitForFunction(() => window.__civgraphTest2.elections?.niLocal?.active === true, null, { timeout: 60000 });
  const state = await viewState(page);
  expect(state.key).toBe('ni-local__1946');
  expect(state.level).toBe('ded');
  expect(state.show).toBe('votes');
  expect(state.members).toBe('aldermen');

  const round = await page.evaluate(async () => {
    const data = await (await fetch('/render/metadata/ni-local/1946.json')).json();
    return data.rounds.find((r) => r.bodySlug === 'belfast-county-borough-council');
  });
  await bootApp(page, `#electionBody=${encodeURIComponent(round.body)}&electionDate=${round.date}`);
  await page.waitForFunction((key) => window.__civgraphTest2.elections?.activeEntry?.key === key, round.key, { timeout: 60000 });
  expect(await page.evaluate(() => Boolean(window.__civgraphTest2.elections.niLocal?.active))).toBe(false);
});

test('a pre-1921 year is the island\'s "Irish local elections", and its earlier address still opens it', async ({ page }) => {
  test.setTimeout(120000);
  await bootApp(page, `#electionBody=${encodeURIComponent(YEAR_BODY)}&electionDate=1911&electionLevel=districts`);
  await page.waitForFunction(() => window.__civgraphTest2.elections?.niLocal?.active === true, null, { timeout: 60000 });
  const state = await viewState(page);
  expect(state.key).toBe('ireland-local__1911');
  await expect(page.locator('#electionPaneTitle')).toHaveText('1911 Irish local elections');
  expect(state.hash.replace(/\+/g, ' ')).toContain('electionBody=Irish local elections');
  // The timeline runs on from the island's years into Northern Ireland's.
  const stops = await page.evaluate(() => {
    const elections = window.__civgraphTest2.elections;
    return elections.catalogue.elections.filter((e) => e.niLocalGroup).map((e) => e.key);
  });
  expect(stops).toContain('ireland-local__1911');
  expect(stops).toContain('ni-local__1924');
  await page.evaluate(async () => {
    const elections = window.__civgraphTest2.elections;
    await elections.loadElection('Northern Ireland local elections', '1924', { keepView: true });
  });
  expect((await viewState(page)).key).toBe('ni-local__1924');
});

test('at phone width the view menu folds and nothing overflows', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 375, height: 812 });
  await bootApp(page);
  await openYear(page, 1946, { level: 'districts', show: 'seats', members: 'councillors' });
  const view = page.locator('.ni-local-view');
  await expect(view).not.toHaveAttribute('open', '');
  await view.locator('summary').click();
  await expect(view).toHaveAttribute('open', '');
  const overflow = await page.evaluate(() => {
    const pane = document.getElementById('electionPaneContent');
    const wide = [...document.querySelectorAll('.ni-local-controls *')].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1).length;
    return {
      doc: document.documentElement.scrollWidth - window.innerWidth,
      controls: wide,
      pane: pane ? pane.scrollWidth - pane.clientWidth : 0
    };
  });
  expect(overflow.doc).toBeLessThanOrEqual(0);
  expect(overflow.controls).toBe(0);
  expect(overflow.pane).toBeLessThanOrEqual(1);
});

/**
 * Every file of data.civgraph.net answered here: the PMTiles archives empty, a FlatGeobuf one small
 * stand-in, anything else (labels) an empty collection; returns the URLs a real server answered.
 * @param {import('@playwright/test').Page} page
 */
async function standInLayerData(page) {
  const archive = emptyPmtiles({ vectorLayers: ['ded_1930_04_01'] });
  const fgb = emptyFlatGeobuf({ ED_NAME: 'Stand-in' });
  await page.route('https://data.civgraph.net/**', (route) => {
    const url = route.request().url();
    if (/\.pmtiles(\?|$)/.test(url)) return fulfillBytes(route, archive);
    if (/\.fgb(\?|$)/.test(url)) return fulfillBytes(route, fgb);
    return route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"type":"FeatureCollection","features":[]}' });
  });
  const network = [];
  page.on('response', (response) => {
    if (/^https:\/\/data\.civgraph\.net\//.test(response.url())) network.push(response.serverAddr().then((addr) => (addr ? response.url() : null), () => null));
  });
  return async () => (await Promise.all(network)).filter(Boolean);
}

/**
 * MapLibre's `match` as the map evaluates it, for the expressions the view paints with (match,
 * to-string, get, coalesce, concat), against a feature's properties.
 * @param {unknown} expression
 * @param {Record<string, unknown>} props
 */
function evaluate(expression, props) {
  if (!Array.isArray(expression)) return expression;
  const [op, ...args] = expression;
  if (op === 'get') return props[args[0]] ?? null;
  if (op === 'to-string') {
    const value = evaluate(args[0], props);
    return value === null || value === undefined ? '' : String(value);
  }
  if (op === 'coalesce') return args.map((arg) => evaluate(arg, props)).find((value) => value !== null && value !== undefined) ?? null;
  if (op === 'concat') return args.map((arg) => evaluate(arg, props)).join('');
  if (op === 'match') {
    const input = evaluate(args[0], props);
    for (let i = 1; i < args.length - 1; i += 2) {
      if ((Array.isArray(args[i]) ? args[i] : [args[i]]).includes(input)) return evaluate(args[i + 1], props);
    }
    return evaluate(args[args.length - 1], props);
  }
  throw new Error(`unexpected operator ${op}`);
}

// The two Victoria wards of the 1930 DED map, both in Down, as its tiles carry them.
const BELFAST_VICTORIA = { civ_fid: 213, ED_NAME: 'VICTORIA', COUNTY: 'DOWN', AdministrativeArea: 'Belfast County Borough' };
const NEWTOWNARDS_VICTORIA = { civ_fid: 280, ED_NAME: 'VICTORIA', COUNTY: 'DOWN', AdministrativeArea: 'Newtownards Urban District', CED: 'Newtownards' };

function paintState(page) {
  return page.evaluate(() => {
    const app = window.__civgraphTest2.app;
    const view = app.elections?.niLocal || window.__civgraphTest2.elections.niLocal;
    const map = app.mapController.map;
    const sourceMapId = view.sourceMapId();
    const testId = app.mapController.mainToTest?.get(sourceMapId) || sourceMapId;
    const hatchId = `${testId}-election-hatch`;
    return {
      sourceMapId,
      fill: map.getPaintProperty(`${testId}-fill`, 'fill-color'),
      opacity: map.getPaintProperty(`${testId}-fill`, 'fill-opacity'),
      line: map.getPaintProperty(`${testId}-line`, 'line-color'),
      hatch: map.getLayer(hatchId) ? map.getFilter(hatchId) : null
    };
  });
}

test("same-named wards of two councils are told apart: Belfast's Victoria is coloured, Newtownards' is not (owner, 29 Nov 2026)", async ({ page }) => {
  test.setTimeout(120000);
  const realResponses = await standInLayerData(page);
  await bootApp(page);
  // 1926: Belfast polled, Victoria ward among its contests; Newtownards did not poll.
  await openYear(page, 1926, { level: 'ded', show: 'seats', members: 'councillors' });
  let paint = await paintState(page);
  expect(paint.sourceMapId).toBe('ded-1930-04-01');
  const unmatched = evaluate(paint.fill, { civ_fid: -1 });
  expect(evaluate(paint.fill, BELFAST_VICTORIA)).not.toBe(unmatched);
  expect(evaluate(paint.fill, NEWTOWNARDS_VICTORIA)).toBe(unmatched);
  expect(evaluate(paint.opacity, NEWTOWNARDS_VICTORIA)).toBe(evaluate(paint.opacity, { civ_fid: -1 }));
  expect(evaluate(paint.line, NEWTOWNARDS_VICTORIA)).toBe(evaluate(paint.line, { civ_fid: -1 }));

  // A click on Newtownards' Victoria opens no Belfast results; Belfast's opens its own.
  const panes = await page.evaluate(({ belfast, newtownards }) => {
    const view = window.__civgraphTest2.elections.niLocal;
    const mapId = view.sourceMapId();
    const card = view.enrichFeature({ mapId, properties: newtownards });
    view.showFeature({ mapId, properties: newtownards });
    const newtownardsPane = document.getElementById('electionPaneContent')?.textContent || '';
    view.showFeature({ mapId, properties: belfast });
    const belfastPane = document.getElementById('electionPaneContent')?.textContent || '';
    return { cardElection: card.properties?.Election || null, newtownardsPane, belfastPane, hash: decodeURIComponent(location.hash) };
  }, { belfast: BELFAST_VICTORIA, newtownards: NEWTOWNARDS_VICTORIA });
  expect(panes.cardElection).toBeNull();
  expect(panes.newtownardsPane).toContain('No results for Victoria');
  expect(panes.newtownardsPane).not.toContain('Belfast County Borough Council');
  expect(panes.belfastPane).toContain('Belfast County Borough Council');
  expect(panes.hash.replace(/\+/g, ' ')).toContain('electionArea=VICTORIA|DOWN|Belfast County Borough');

  // 1946: both councils polled, each Victoria in its own results' colour (Belfast's contested,
  // Newtownards' returned unopposed); 1924: Newtownards' held back, hatched on its own.
  await openYear(page, 1946, { level: 'ded', show: 'votes', members: 'councillors' });
  paint = await paintState(page);
  expect(evaluate(paint.fill, BELFAST_VICTORIA)).not.toBe(evaluate(paint.fill, NEWTOWNARDS_VICTORIA));
  await openYear(page, 1924, { level: 'ded', show: 'seats', members: 'councillors' });
  paint = await paintState(page);
  expect(evaluate(paint.fill, BELFAST_VICTORIA)).not.toBe(evaluate(paint.fill, NEWTOWNARDS_VICTORIA));
  expect(paint.hatch).not.toBeNull();
  const hatchMatch = paint.hatch[0] === 'all' ? paint.hatch[paint.hatch.length - 1] : paint.hatch;
  expect(evaluate(hatchMatch, NEWTOWNARDS_VICTORIA)).toBe(true);
  expect(evaluate(hatchMatch, BELFAST_VICTORIA)).toBe(false);

  expect(await realResponses()).toEqual([]);
});

// A round's own page (owner, 13 Dec 2026: a calendar year's council polls are one round, one
// election): its polls, each with date, seats and contests and a link to the poll's own page,
// which keeps its address.
test('the round page lists its polls, and a poll keeps its own page', async ({ page }) => {
  const round = await page.request.get('/browse/elections/ni-local-1949');
  test.skip(round.status() !== 200, 'no records build with the round cards here');
  await page.goto('/browse/elections/ni-local-1949', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('h1').first()).toHaveText('1949 Northern Ireland local elections');
  const panel = page.locator('section.browse-detail__panel', { has: page.locator('h2', { hasText: /^Polls$/ }) });
  await expect(panel).toBeVisible({ timeout: 30000 });
  await expect(panel.locator('thead th')).toHaveText(['Council', 'Date', 'Seats', 'Contests', 'Unopposed']);
  // 81 polls less 1949's three by-elections, which are their own records (owner, 13 Dec 2026).
  await expect(panel.locator('tbody tr')).toHaveCount(78);
  await expect(panel.locator('.browse-round-figures')).toContainText(/^78 polls, [\d,]+ contests \([\d,]+ returned unopposed\), [\d,]+ candidacies, [\d,]+ seats\.$/);
  const link = panel.locator('tbody tr a').first();
  const name = (await link.textContent())?.trim();
  await link.click();
  await expect(page.locator('h1').first()).toContainText(String(name).replace(/ \(aldermen\)$/, ''), { timeout: 30000 });
  expect(page.url()).not.toContain('ni-local');

  const before = await page.request.get('/browse/elections/ireland-local-1911');
  expect(before.status()).toBe(200);
  expect(await before.text()).toContain('Lists only the councils Civgraph holds in what became Northern Ireland');
});
