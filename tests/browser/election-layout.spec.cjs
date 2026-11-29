const { test, expect } = require('./helpers/no-tile-network.cjs');

// UX plan T3-08, the two sub-items that outlasted the rest. MEASURED 2026-08-23 and both
// are already correct, so these are guards rather than fixes. Recorded because the plan
// still lists them and the next reader would otherwise re-investigate.

// FIXED 2026-08-24. The fit was never broken; the RESIZE after it was unhandled.
//
// Measured through the load at 1280x800: before the results pane opens the map is 736px
// tall and the view already contains the whole layer (south edge 51.168 against the
// layer's 51.389). The pane then opens, the container halves to 374px, and MapLibre keeps
// the camera exactly where it was -- so the view loses 2.3 degrees of latitude, south
// edge 53.430, and the southern third of an all-island election is off-screen. That is
// what "12 of 18 constituencies below the fold" was describing.
//
// app.refitAfterElectionPane() re-fits once the pane has taken its space. After: zoom
// 6.10 -> 4.96, south edge 50.879, layer contained.
//
// My earlier "17 of 18 seat circles visible" reading was a WEAKER check that looked fine
// while this was broken: seat circles cluster where the seats are, not at the layer's
// extremes, so counting them never tested containment.
test('T3-08 · loading an election refits the map to its constituencies', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/maps/');
  await page.waitForFunction(() => (window.__civgraphTest2?.app?.scheduleElectionCatalogueWarm?.(), window.__civgraphTest2?.elections?.catalogue?.elections?.length), null, { timeout: 60000 });

  const result = await page.evaluate(async () => {
    const app = window.__civgraphTest2.app;
    const entry = app.elections.catalogue.elections
      .find((e) => e.body === 'Dáil Éireann' && e.date === '2024-11-29' && e.loadable);
    if (!entry) return { error: 'entry not loadable' };

    // START FROM A KNOWN STATE. Without this the test inherits whatever the previous
    // spec left loaded and where it left the camera, and the assertion below measured
    // the leftovers rather than the refit -- passing alone, failing in the suite.
    for (const mapId of Array.from(app.mapController.layerStates.keys())) {
      if (app.mapController.isLayerLoaded(mapId)) app.mapController.unloadLayer(mapId);
    }
    app.mapController.map.jumpTo({ center: [-8.05, 53.5], zoom: 6.08 });
    // Re-measure the container. setViewportSize() changes the window, but MapLibre keeps
    // its own cached size until told otherwise, so a fit computed here would be fitted to
    // the PREVIOUS spec's viewport -- which is exactly what made this pass alone and fail
    // in the suite.
    app.mapController.map.resize();
    await new Promise((resolve) => setTimeout(resolve, 800));

    const beforeZoom = app.mapController.map.getZoom();
    await app.elections.loadElection(entry.body, entry.date);
    await new Promise((resolve) => setTimeout(resolve, 5000));
    // Assert the CAMERA, not the DOM markers. Counting visible seat circles was
    // order-dependent -- 18 alone, 35 in the full suite -- because marker rendering
    // carries state from whatever ran before. The claim under test is that the view
    // fits the election's own layer, and map bounds answer that directly.
    const map = app.mapController.map;
    const bounds = map.getBounds();
    const state = app.mapController.getLayerState(app.elections.activeEntry?.sourceMapId);
    const layerBounds = state?.config?.bounds || app.mapController.resolveLayer(app.elections.activeEntry?.sourceMapId)?.bounds || null;
    return {
      beforeZoom,
      afterZoom: map.getZoom(),
      view: { w: bounds.getWest(), e: bounds.getEast(), s: bounds.getSouth(), n: bounds.getNorth() },
      layerBounds,
    };
  });

  expect(result.error).toBeUndefined();
  // The finding was "12 of 18 constituencies below the fold". Measured 2026-08-23: on a
  // cold load the camera zooms out from 6.08 to 5.21 and the whole layer fits.
  //
  // "Zoom decreased" is NOT the invariant, and asserting it failed in the full suite
  // while passing alone: whether the camera has to zoom out depends entirely on where it
  // started, and an earlier test leaves it somewhere else. CONTAINMENT is the invariant
  // -- after loading an election you can see all of it -- and it holds either way.
  expect(result.layerBounds, 'the election layer should declare bounds to fit to').toBeTruthy();
  if (result.layerBounds) {
    // [[south, west], [north, east]] in this catalogue.
    const [[south, west], [north, east]] = result.layerBounds;
    expect(result.view.w).toBeLessThanOrEqual(west + 0.5);
    expect(result.view.e).toBeGreaterThanOrEqual(east - 0.5);
    expect(result.view.s).toBeLessThanOrEqual(south + 0.5);
    expect(result.view.n).toBeGreaterThanOrEqual(north - 0.5);
  }
});

test('T3-08 · the Trends chart has room for its own x-axis', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/#layers=election-dil-ireann-2024-11-29&lng=-8.12&lat=53.48&zoom=7.00');
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise, null, { timeout: 60000 });
  await page.evaluate(() => window.__civgraphTest2.restorePromise);

  const tab = page.locator('#electionPaneHeaderRight .election-view-tab').filter({ hasText: 'Trends' }).first();
  await expect(tab).toHaveCount(1);
  await tab.click();
  await page.waitForSelector('#test2ElectionTrendsChart svg', { timeout: 30000 });
  await page.waitForTimeout(2500);

  const geometry = await page.evaluate(() => {
    const svg = document.querySelector('#test2ElectionTrendsChart svg');
    const svgBottom = svg.getBoundingClientRect().bottom;
    const labels = [...svg.querySelectorAll('text')].map((t) => t.getBoundingClientRect().bottom);
    return { svgBottom, lowestLabel: Math.max(...labels), labelCount: labels.length };
  });

  expect(geometry.labelCount).toBeGreaterThan(2);
  // The x-axis labels must sit INSIDE the drawing area. Clipped labels were the finding;
  // measured, the lowest sits 11px above the svg's bottom edge.
  expect(geometry.lowestLabel).toBeLessThanOrEqual(geometry.svgBottom);
});

// Owner, 28 Nov 2026: with the By Count table scrolled right, the hovered row's frozen Name
// and Party cells let the scrolled Status and "1st pref %" columns show through. The pane's
// hover wash was a translucent colour on its own (rgba white 6% in dark); it is now laid over
// the solid table surface. Every sticky cell of the hovered row and of the header must
// resolve to an opaque fill, in both themes, and the frozen cell must be what is on top.
const PANE_COUNT_URL = '/maps/#layers=election-dil-ireann-2024-11-29&lng=-7.6&lat=53.6&zoom=8.00'
  + '&electionBody=D%C3%A1il+%C3%89ireann&electionDate=2024-11-29&electionView=counts&electionSelected=longford+westmeath';

/** Every sticky cell of the hovered row and the header with a fill that is not opaque. */
const seeThroughStickyCells = (page, tableSelector) => page.evaluate((selector) => {
  const table = document.querySelector(selector);
  const hovered = [...table.tBodies[0].rows].find((row) => row.matches(':hover'));
  const alpha = (colour) => {
    const parts = (colour.match(/rgba?\(([^)]+)\)/)?.[1] || '').split(/[ ,/]+/).filter(Boolean);
    return colour === 'transparent' ? 0 : (parts.length === 4 ? Number(parts[3]) : 1);
  };
  const cells = [...(hovered ? hovered.cells : []), ...table.tHead.querySelectorAll('th')]
    .filter((cell) => getComputedStyle(cell).position === 'sticky' && cell.getBoundingClientRect().width > 0);
  return {
    hovered: Boolean(hovered),
    checked: cells.length,
    seeThrough: cells.filter((cell) => alpha(getComputedStyle(cell).backgroundColor) < 1)
      .map((cell) => `${cell.tagName} ${cell.className} ${getComputedStyle(cell).backgroundColor}`)
  };
}, tableSelector);

for (const theme of ['light', 'dark']) {
  test(`frozen columns stay opaque on the hovered row once the table is scrolled right (${theme})`, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(PANE_COUNT_URL);
    const table = '#electionPaneContent .election-count-table';
    await page.waitForSelector(`${table} tbody tr:nth-child(2) td.election-col-name`, { timeout: 60000 });
    await page.evaluate((t) => { document.documentElement.dataset['theme'] = t; }, theme);
    await page.evaluate((selector) => {
      const wrapper = document.querySelector(selector).closest('.election-count-wrapper');
      wrapper.scrollLeft = 160;
    }, table);
    const nameCell = page.locator(`${table} tbody tr:nth-child(2) td.election-col-name`);
    await nameCell.hover();

    const result = await seeThroughStickyCells(page, table);
    expect(result.hovered).toBe(true);
    expect(result.checked).toBeGreaterThan(3);
    expect(result.seeThrough).toEqual([]);

    // What is drawn at the middle of the frozen Name cell is that cell (or its link), not
    // the Status column scrolled beneath it.
    const onTop = await nameCell.evaluate((cell) => {
      const box = cell.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return Boolean(hit && cell.contains(hit));
    });
    expect(onTop).toBe(true);
  });
}

test('the overall By Candidate table keeps its frozen columns opaque on hover after scrolling', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/maps/#layers=election-dil-ireann-2024-11-29&lng=-8.12&lat=53.48&zoom=7.00');
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise, null, { timeout: 60000 });
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForFunction(() => window.__civgraphTest2.app.elections?.activeBundle?.results?.length, null, { timeout: 60000 });
  // The By Candidate view tab, as a reader opens it.
  await page.evaluate(() => { document.documentElement.dataset['theme'] = 'dark'; });
  await page.locator('#electionPaneHeaderRight .election-view-tab').filter({ hasText: 'By Candidate' }).first().click();
  const table = '#electionPaneContent .election-count-table--candidate-sticky3';
  await page.waitForSelector(`${table} tbody tr:nth-child(3)`, { timeout: 30000 });
  await page.waitForTimeout(500);
  await page.evaluate((selector) => { document.querySelector(selector).closest('.election-count-wrapper').scrollLeft = 200; }, table);
  await page.locator(`${table} tbody tr:nth-child(3) td:nth-child(2)`).hover();
  const result = await seeThroughStickyCells(page, table);
  expect(result.hovered).toBe(true);
  expect(result.seeThrough).toEqual([]);
});

// Owner, 28 Nov 2026: a date column's menu says "Sort Newest to Oldest" / "Sort Oldest to
// Newest" (newest first) and lists dates as the table shows them ("05 Jun 2009"), not ISO;
// the search still finds them by year or month and the sort stays chronological.
test('a person\'s Election history Date menu sorts newest/oldest and lists dates as shown', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PANE_COUNT_URL);
  const link = page.locator('#electionPaneContent .election-entity-link[data-election-entity-kind="candidate"]', { hasText: 'Sorca Clarke' });
  await link.first().waitFor({ timeout: 60000 });
  await link.first().click();
  const history = page.locator('[data-entity-table-id="catalogue-candidate-history-table"]');
  await history.locator('tbody tr').first().waitFor({ timeout: 30000 });
  test.skip((await history.locator('tbody tr').count()) < 2, 'needs the records build for the person page');

  const openDateMenu = async () => {
    // The header cell itself opens the menu, as in the election pane (owner, 28 Nov 2026).
    await history.locator('thead th[data-col="date"]').click();
    return page.locator('.election-filter-menu');
  };
  let menu = await openDateMenu();
  await expect(menu.locator('.election-filter-menu__action')).toHaveText(['Sort Newest to Oldest', 'Sort Oldest to Newest', 'Reset Sort']);
  const values = await menu.locator('.election-filter-menu__value span').allTextContents();
  expect(values.length).toBeGreaterThan(1);
  // Three-letter months, September too ("12 Sep 2002", owner, 28 Nov 2026).
  for (const value of values) expect(value).toMatch(/^\d{2} [A-Z][a-z]{2} \d{4}$/);
  // Listed in date order, oldest first.
  const asTime = (text) => Date.parse(text);
  expect(values.map(asTime)).toEqual([...values.map(asTime)].sort((a, b) => a - b));

  const search = menu.locator('.election-filter-menu__search');
  await search.fill('2009');
  await expect(menu.locator('.election-filter-menu__value span')).toHaveText(['05 Jun 2009']);
  await search.fill('Jun');
  await expect(menu.locator('.election-filter-menu__value span').first()).toContainText('Jun');

  await menu.locator('[data-action="sort-desc"]').click();
  const shownDates = async () => (await history.locator('tbody tr td:first-child').allTextContents()).map((text) => asTime(text.trim()));
  const desc = await shownDates();
  expect(desc).toEqual([...desc].sort((a, b) => b - a));
  menu = await openDateMenu();
  await menu.locator('[data-action="sort-asc"]').click();
  const asc = await shownDates();
  expect(asc).toEqual([...asc].sort((a, b) => a - b));
});
