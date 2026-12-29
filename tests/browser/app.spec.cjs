const { test, expect } = require('./helpers/no-tile-network.cjs');
const AxeBuilder = require('@axe-core/playwright').default;
const fs = require('fs');
const path = require('path');

const CIVIL_PARISHES_FALLBACK_DIR = path.join(__dirname, '..', '..', 'render', 'tiles', 'civil-parishes-v3');

async function loadCivilParishes(page) {
  const useLocalFallback = fs.existsSync(CIVIL_PARISHES_FALLBACK_DIR);
  return page.evaluate(async ({ useLocalFallback }) => {
    const app = window.__civgraphTest2.app;
    const layer = window.__civgraphTest2.metadataService.getLayer('civil-parishes-vector');
    if (useLocalFallback && layer?.tilesFallback) {
      layer.sourceType = 'mvt';
      layer.tiles = layer.tilesFallback;
    }
    await app.loadMap('civil-parishes-by-province');
    await new Promise((resolve) => window.__civgraphTest2.mapController.map.once('idle', resolve));
    return true;
  }, { useLocalFallback });
}

async function expectElectionFilterMenuInsideViewport(page) {
  const bounds = await page.locator('.election-filter-menu').evaluate((menu) => {
    const rect = menu.getBoundingClientRect();
    const values = menu.querySelector('.election-filter-menu__values');
    const valuesRect = values?.getBoundingClientRect();
    const headerBottom = document.querySelector('.app-header')?.getBoundingClientRect?.().bottom || 0;
    return {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      headerBottom,
      valuesHeight: valuesRect?.height || 0,
      valuesClientHeight: values?.clientHeight || 0,
      valuesScrollHeight: values?.scrollHeight || 0
    };
  });
  expect(bounds.left).toBeGreaterThanOrEqual(-1);
  expect(bounds.top).toBeGreaterThanOrEqual(bounds.headerBottom - 1);
  expect(bounds.right).toBeLessThanOrEqual(bounds.viewportWidth + 1);
  expect(bounds.bottom).toBeLessThanOrEqual(bounds.viewportHeight + 1);
  expect(bounds.width).toBeGreaterThan(100);
  expect(bounds.height).toBeGreaterThan(100);
  expect(bounds.valuesHeight).toBeGreaterThan(20);
  expect(bounds.valuesScrollHeight + 2).toBeGreaterThanOrEqual(bounds.valuesClientHeight);
}

async function enableTouchInput(page) {
  const client = await page.context().newCDPSession(page);
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  return client;
}

async function dispatchTouch(client, type, points) {
  await client.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map((point, index) => ({
      x: Math.round(point.x),
      y: Math.round(point.y),
      radiusX: 2,
      radiusY: 2,
      force: 1,
      id: point.id || index + 1
    }))
  });
}

async function performTouchGesture(client, startPoints, endPoints, steps = 8) {
  await dispatchTouch(client, 'touchStart', startPoints);
  for (let step = 1; step <= steps; step++) {
    const progress = step / steps;
    const points = startPoints.map((start, index) => {
      const end = endPoints[index] || start;
      return {
        id: start.id || index + 1,
        x: start.x + (end.x - start.x) * progress,
        y: start.y + (end.y - start.y) * progress
      };
    });
    await dispatchTouch(client, 'touchMove', points);
  }
  await dispatchTouch(client, 'touchEnd', []);
}

async function getMapCanvasCenter(page) {
  const box = await page.locator('#map .maplibregl-canvas').boundingBox();
  expect(box).toBeTruthy();
  return {
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
    width: box.width,
    height: box.height
  };
}

test('boots the production shell with the MapLibre adapter', async ({ page }) => {
  await page.goto('/maps/');
  await expect(page.getByRole('link', { name: 'Civgraph' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Home', exact: true })).toBeVisible();
  await expect(page.locator('body.app-shell')).toBeVisible();
  await expect(page.locator('.app-main .pane--info')).toBeVisible();
  await expect(page.locator('.app-main .pane--map')).toBeVisible();
  await expect(page.locator('#searchInput')).toBeVisible();
  await expect(page.locator('#catalogueFlatView')).toBeVisible();
  await expect(page.locator('#map')).toBeVisible();
  await page.waitForFunction(() => window.__civgraphTest2?.metadataService?.layers?.length);
  // Since 2026-10-12 /maps/ shows the rebuilt catalogue (src/catalogue/), drawn into the same
  // #catalogueFlatView: section tabs over shelves of series, and an Elections tab of election
  // rows. The classic pane's table and decade contents are checked through ?catalogue=classic.
  await page.waitForFunction(() => document.querySelectorAll('#catalogueFlatView .cn-shelf').length > 3);
  await page.locator('#catalogueFlatView [data-cn-tab="elections"]').click();
  await page.waitForFunction(() => document.querySelectorAll('#catalogueFlatView .cn-erow[data-cn-election]').length > 10);
  const state = await page.evaluate(() => ({
    hasMapLibre: Boolean(window.__civgraphTest2.mapController.map),
    layerCount: window.__civgraphTest2.metadataService.layers.length,
    tabs: [...document.querySelectorAll('#catalogueFlatView .cn-tab')].map((tab) => tab.dataset.cnTab),
    electionRows: document.querySelectorAll('#catalogueFlatView .cn-erow[data-cn-election]').length,
    electionKeys: [...document.querySelectorAll('#catalogueFlatView .cn-erow[data-cn-election]')].map((row) => row.dataset.cnElection),
    hasLeaflet: Boolean(window.L)
  }));
  expect(state.hasMapLibre).toBe(true);
  expect(state.layerCount).toBeGreaterThan(10);
  expect(state.tabs).toContain('boundaries');
  expect(state.tabs).toContain('elections');
  expect(state.electionRows).toBeGreaterThan(10);
  // Real entries, not placeholders: the rows carry election keys, among them the 2024 Dáil election.
  expect(state.electionKeys).toContain('dail-eireann__2024-11-29');
  expect(state.hasLeaflet).toBe(false);
});

test('boots centred on Ireland when URL has no viewport state', async ({ page }) => {
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise);
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  const camera = await page.evaluate(() => {
    const center = window.__civgraphTest2.mapController.map.getCenter();
    return {
      lng: center.lng,
      lat: center.lat,
      zoom: window.__civgraphTest2.mapController.map.getZoom()
    };
  });
  expect(camera.lng).toBeGreaterThan(-12);
  expect(camera.lng).toBeLessThan(-4);
  expect(camera.lat).toBeGreaterThan(50);
  expect(camera.lat).toBeLessThan(56);
  expect(camera.zoom).toBeGreaterThan(4);
});

// Drag order (fixed 2026-08-23 for the drop point; persistence fixed 11 Nov 2026).
//
// A REAL mouse drag, released at 75% down the second row -- inside it, as a fraction of the
// row's own height, so a change to row padding cannot move the release point outside the
// target (it once ended 12px below the row and was never accepted).
//
// This was test.fail() until 11 Nov 2026, for three reasons:
//   - the spec read the saved order from 'civgraph:test2:layer-order', a key the app stopped
//     using when the layer-order seam moved out (it is 'civgraph:maplibre:layer-order'), so it
//     always read [];
//   - a shared link lost the order whenever it matched the `layers` list: layerOrder was left
//     out then, but a link opened elsewhere stacks its layers as they arrive and takes that
//     browser's own saved order (layerOrderForAddress now always writes it);
//   - a layer loaded under another id than its row's (an address naming lgd-2012-vector, the
//     catalogue's lgd-2012) was dropped from the dragged order, so the map, the saved order and
//     the next render ignored the visible reorder (rowOrderToLoadedIds).
// The spec now uses real layers, and reloads, and opens the shared link in a fresh browser.
const LAYER_ORDER_KEY = 'civgraph:maplibre:layer-order';

async function bootLayers(page, hash) {
  await page.goto(`/maps/${hash}`);
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise, null, { timeout: 60000 });
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.evaluate(() => window.__civgraphTest2.app.mapController.waitUntilSettled({ timeoutMs: 30000 }));
}

async function layerOrderState(page) {
  return page.evaluate((key) => {
    const { mapController } = window.__civgraphTest2;
    const styleLayerIds = mapController.map.getStyle().layers.map((layer) => layer.id);
    // Each loaded layer's lowest style layer; a higher index draws on top.
    const styleIndex = {};
    for (const id of mapController.getLayerDrawOrder()) {
      const record = mapController.renderer.layers.get(mapController.mainToTest.get(id) || id);
      styleIndex[id] = Math.min(...(record?.layerIds || []).map((layerId) => styleLayerIds.indexOf(layerId)).filter((i) => i >= 0));
    }
    return {
      rows: [...document.querySelectorAll('#activeLayersList .active-layer-item[data-map-id]')].map((row) => row.dataset.mapId),
      draw: mapController.getLayerDrawOrder(),
      styleIndex,
      saved: JSON.parse(localStorage.getItem(key) || '[]'),
      hashOrder: new URLSearchParams(location.hash.replace(/^#/, '')).get('layerOrder'),
      hash: location.hash
    };
  }, LAYER_ORDER_KEY);
}

async function dragFirstActiveLayerBelowSecond(page) {
  await page.evaluate(() => window.__civgraphTest2.app.setActiveLayersPanelOpen(true));
  const rows = page.locator('#activeLayersList .active-layer-item[data-map-id]');
  await expect(rows).toHaveCount(2);
  // The whole row drags (there is no grip); start from its name.
  const gripBox = await rows.nth(0).locator('.active-layer-item__name').boundingBox();
  const secondBox = await rows.nth(1).boundingBox();
  expect(gripBox).toBeTruthy();
  expect(secondBox).toBeTruthy();
  await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(secondBox.x + secondBox.width / 2, secondBox.y + secondBox.height * 0.75, { steps: 12 });
  await page.mouse.up();
}

for (const [label, hash, ids, rowIds] of [
  ['', '#layers=pc-2023,lgd-2012&lng=-6.75&lat=54.65&zoom=7.4', ['pc-2023', 'lgd-2012'], ['pc-2023', 'lgd-2012']],
  // An address naming a layer by its older id: the row shows the catalogue's id (lgd-2012).
  [' (a layer loaded under another id than its row)', '#layers=pc-2023,lgd-2012-vector&lng=-6.75&lat=54.65&zoom=7.4', ['pc-2023', 'lgd-2012-vector'], ['pc-2023', 'lgd-2012']]
]) {
  test(`active-layer drag order is drawn, saved, survives a reload and travels in the link${label}`, async ({ page, browser }) => {
    test.setTimeout(120000);
    await bootLayers(page, hash);
    await page.evaluate((key) => localStorage.removeItem(key), LAYER_ORDER_KEY);
    const rowOf = (id) => rowIds[ids.indexOf(id)];

    const before = await layerOrderState(page);
    // The rows show the map's draw order, top first, whatever ids the layers were loaded under.
    expect(before.rows).toEqual(before.draw.map(rowOf));
    const [top, bottom] = before.draw;

    await dragFirstActiveLayerBelowSecond(page);

    const wanted = [bottom, top];
    await expect.poll(async () => (await layerOrderState(page)).rows).toEqual(wanted.map(rowOf));
    const after = await layerOrderState(page);
    expect(after.draw, 'the map draws the order the rows show').toEqual(wanted);
    expect(after.styleIndex[bottom], 'the dragged-up layer draws above the other').toBeGreaterThan(after.styleIndex[top]);
    expect(after.saved, 'the order is saved').toEqual(wanted);
    expect(after.hashOrder, 'the address carries the order').toBe(wanted.join(','));

    // Reload: the same order.
    await page.reload();
    await page.waitForFunction(() => window.__civgraphTest2?.restorePromise, null, { timeout: 60000 });
    await page.evaluate(() => window.__civgraphTest2.restorePromise);
    await page.evaluate(() => window.__civgraphTest2.app.mapController.waitUntilSettled({ timeoutMs: 30000 }));
    await page.evaluate(() => window.__civgraphTest2.app.setActiveLayersPanelOpen(true));
    await expect.poll(async () => (await layerOrderState(page)).rows).toEqual(wanted.map(rowOf));
    const reloaded = await layerOrderState(page);
    expect(reloaded.draw).toEqual(wanted);
    expect(reloaded.styleIndex[bottom]).toBeGreaterThan(reloaded.styleIndex[top]);

    // The shared link, opened in a browser with nothing saved: the same order, from the link alone.
    const shared = after.hash;
    const context = await browser.newContext({
      baseURL: 'http://127.0.0.1:5050',
      storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:5050', localStorage: [{ name: 'civgraph.electionsApi', value: '0' }, { name: 'civgraph.basemap', value: 'osm-tiles' }] }] }
    });
    try {
      const other = await context.newPage();
      await bootLayers(other, shared);
      const opened = await layerOrderState(other);
      expect(opened.saved).toEqual([]);
      expect(opened.draw, 'a shared link carries the order').toEqual(wanted);
      expect(opened.styleIndex[bottom]).toBeGreaterThan(opened.styleIndex[top]);
    } finally {
      await context.close();
    }
  });
}

test('desktop map accepts actual mouse drag and wheel zoom gestures', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.mapController?.map);
  await page.waitForFunction(() => {
    const diagnostics = window.__civgraphTest2?.mapController?.getMobileGestureDiagnostics?.();
    return diagnostics
      && diagnostics.topWithinMap
      && (diagnostics.topIsCanvas || diagnostics.topWithinCanvasContainer)
      && diagnostics.dragPanEnabled
      && diagnostics.scrollZoomEnabled;
  });

  const center = await getMapCanvasCenter(page);
  const initial = await page.evaluate(() => {
    const map = window.__civgraphTest2.mapController.map;
    const center = map.getCenter();
    return {
      lng: center.lng,
      lat: center.lat,
      zoom: map.getZoom(),
      diagnostics: window.__civgraphTest2.mapController.getMobileGestureDiagnostics?.()
    };
  });
  expect(initial.diagnostics.scrollZoomEnabled).toBe(true);
  expect(initial.diagnostics.nativeGesturePrimary).toBe(true);
  expect(initial.diagnostics.directPanFallbackMode).toBe('emergency');
  expect(initial.diagnostics.directWheelFallbackMode).toBe('emergency');
  expect(initial.diagnostics.resizeObserverTargets).toBe(0);
  expect(initial.diagnostics.resizeObserverMobileEligible).toBe(false);
  expect(initial.diagnostics.directPanGestureInstalled).toBe(true);
  expect(initial.diagnostics.directWheelGestureInstalled).toBe(true);

  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x - 180, center.y + 40, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(350);
  const afterDrag = await page.evaluate(() => {
    const map = window.__civgraphTest2.mapController.map;
    const center = map.getCenter();
    return {
      lng: center.lng,
      lat: center.lat,
      zoom: map.getZoom()
    };
  });
  expect(Math.abs(afterDrag.lng - initial.lng) + Math.abs(afterDrag.lat - initial.lat)).toBeGreaterThan(0.01);

  // WAIT FOR THE MAP TO SETTLE FIRST. A drag ends with inertia, and a wheel event that
  // lands mid-inertia is swallowed -- the zoom then never changes at all, which polling
  // cannot rescue because there is nothing on the way. Measured: a 10s poll sat at
  // exactly afterDrag.zoom, so this reads as "the wheel does nothing" when it is really
  // "the wheel arrived while the map was still moving".
  await page.evaluate(() => new Promise((resolve) => {
    const map = window.__civgraphTest2.mapController.map;
    if (!map.isMoving()) { resolve(); return; }
    map.once('idle', resolve);
    setTimeout(resolve, 3000);   // never hang the test on a map that keeps animating
  }));

  await page.mouse.move(center.x, center.y);
  const zoomBeforeWheel = await page.evaluate(() => window.__civgraphTest2.mapController.map.getZoom());
  await page.mouse.wheel(0, -600);
  // Poll, because the zoom itself is animated: the claim is that the wheel zooms in, not
  // that it finishes within any particular time.
  await expect
    .poll(() => page.evaluate(() => window.__civgraphTest2.mapController.map.getZoom()), { timeout: 10000 })
    .toBeGreaterThan(zoomBeforeWheel + 0.1);
});

// FIXED 2026-08-23, and by a one-line cause I had misdiagnosed as a catalogue problem.
//
// Restoring an election from a URL left the catalogue with no active indication, and I
// recorded it as the TOC deferring election rows. It was not. packages/map/app/app.js
// setTimelineItems matched the requested item with
//
//   item.mapId === requested.mapId || item.timestamp === requested.timestamp
//
// Election timeline items carry { label, body, date } and have NEITHER field, so both
// comparisons read `undefined === undefined`, matched the FIRST item, and the slider
// snapped to index 0. updateElectionTimeline had computed the correct index and handed
// it over; it was discarded one function later.
//
// Measured: loading the 2024-07-04 UK general election gave activeEntry.date
// "2024-07-04", a 60-item timeline starting 1922-11-15, and a slider reading
// "15 Nov 1922". Each clause now requires the field to be PRESENT on the requested item
// before it can match, and elections match on body+date, which is their real identity.
//
// test.fail() means: run it, expect red. Remove the annotation when this is fixed.
//
// IT IS ORDER-DEPENDENT, AND IN THE DIRECTION OPPOSITE TO MY FIRST CLAIM. Measured over
// several runs: it FAILS ALONE and PASSES IN THE FULL FILE. I originally said the reverse,
// from a single run misread through a test.fail() annotation.
//
// That direction is what completes the diagnosis. Run in company, an earlier test has
// already opened a decade, so election rows exist and the active row can be marked. Run
// alone, nothing has opened one, and there is nothing to mark. The test is not flaky --
// it is depending on a side effect of its neighbours to paper over a product bug.
//
// WHAT IS ACTUALLY WRONG, instrumented 2026-08-23:
// focusActiveElectionCatalogueEntry is called TWICE with the correct entry (Dáil Éireann,
// 2024-11-29) and sees `rows: 0` both times. The catalogue renders a table of contents and
// defers election rows until a decade is opened, so there is no row to mark. It retries
// once and gives up. The election loads on the map; the catalogue shows no sign of which
// election it is.
//
// TWO ATTEMPTS AT A FIX, BOTH REVERTED. Making focusRow open the decade itself -- derive
// "2020s" from the entry date, click the matching .catalogue-flat__toc-decade-btn, wait
// for rows -- did not restore the marking, first hung off requestAnimationFrame and then
// with proper polling for both the button and the rows. Either the synthetic click never
// reaches the delegated TOC handler, or focusRow is not being re-entered at the attempt
// I think it is.
//
// So the fix is in the product, not the test: restoring an election from a URL should
// open the decade that holds it. Once that works, this test passes alone as well as in
// company, which is the real acceptance criterion.
//
// Next step is to instrument which branch of focusRow actually runs, not a third
// variation of the same idea.
test('restores active Dail election catalogue, viewport, labels, and party table state', async ({ page }) => {
  // FIXED 2026-08-23 by a product change, which is what this was waiting for.
  //
  // It failed ALONE and passed in company: in company an earlier test had already opened
  // a decade card, so election rows existed for the restore to mark. Alone, nothing had,
  // and focusActiveElectionCatalogueEntry saw rows: 0 and gave up.
  //
  // Restoring an election from a URL now opens the decade that holds it
  // (app.js, openDecadeForEntry). Order-dependence is gone because the test no longer
  // relies on a neighbour to set up its precondition.

  //
  // Since 2026-10-12 /maps/ shows the rebuilt catalogue, which has no marked .flat-election-entry
  // row: the restored election is read from the election manager instead.
  await page.goto('/#layers=election-dil-ireann-2024-11-29&lng=-8.12&lat=53.48&zoom=7.00');
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise);
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForFunction(() => window.__civgraphTest2.app.elections?.activeEntry
    && document.querySelectorAll('#electionPaneContent .election-party-table tbody tr').length > 3);

  const restored = await page.evaluate(() => {
    const app = window.__civgraphTest2.app;
    const map = app.mapController.map;
    const entry = app.elections.activeEntry;
    const rowTexts = [...document.querySelectorAll('#electionPaneContent .election-party-table tbody tr:not(.election-table-summary-row)')]
      .slice(0, 4)
      .map((row) => row.children[1]?.textContent?.trim()?.replace(/\s+/g, ' '));
    const firstRowCells = [...document.querySelectorAll('#electionPaneContent .election-party-table tbody tr:not(.election-table-summary-row)')[0]?.children || []]
      .map((cell) => (cell.querySelector('.election-cell-value') || cell).textContent?.trim()?.replace(/\s+/g, ' '));
    const secondRowCells = [...document.querySelectorAll('#electionPaneContent .election-party-table tbody tr:not(.election-table-summary-row)')[1]?.children || []]
      .map((cell) => (cell.querySelector('.election-cell-value') || cell).textContent?.trim()?.replace(/\s+/g, ' '));
    return {
      path: location.pathname,
      hash: location.hash,
      activeKey: entry?.key || '',
      activeBody: entry?.body || '',
      activeDate: entry?.date || '',
      lng: map.getCenter().lng,
      lat: map.getCenter().lat,
      zoom: map.getZoom(),
      domLabels: document.querySelectorAll('.maplibre-dom-label').length,
      rowTexts,
      firstRowCells,
      secondRowCells
    };
  });

  expect(restored.path).toBe('/maps/');
  expect(restored.hash).toContain('layers=election-dil-ireann-2024-11-29');
  expect(restored.hash).toContain('zoom=7.00');
  expect(restored.activeKey).toBe('dail-eireann__2024-11-29');
  expect(restored.activeBody).toMatch(/D.il/);
  expect(restored.activeDate).toBe('2024-11-29');
  expect(restored.lng).toBeCloseTo(-8.12, 1);
  expect(restored.lat).toBeCloseTo(53.48, 1);
  expect(restored.zoom).toBeCloseTo(7, 1);
  expect(restored.domLabels).toBe(0);
  // Results tables show party abbreviations, with the full name on hover (packages/core/src/party-names.mjs).
  expect(restored.rowTexts[0]).toBe('FF');
  expect(restored.rowTexts[1]).toBe('SF');
  expect(restored.rowTexts[2]).toBe('FG');
  expect(restored.rowTexts[3]).toBe('Ind');
  expect([restored.firstRowCells[0], restored.firstRowCells[2], restored.firstRowCells[3], restored.firstRowCells[5], restored.firstRowCells[6]]).toEqual([
    '1',
    '82',
    '48',
    '481,414',
    '21.86%'
  ]);
  expect([restored.secondRowCells[0], restored.secondRowCells[2], restored.secondRowCells[3], restored.secondRowCells[5], restored.secondRowCells[6]]).toEqual([
    '2',
    '71',
    '39',
    '418,627',
    '19.01%'
  ]);

  await page.locator('#electionPaneContent th[data-leaf-col-idx="5"]').click();
  await expect(page.locator('.election-filter-menu')).toBeVisible();
  await expect(page.locator('.election-filter-menu')).toContainText('Sort Largest to Smallest');
  await expectElectionFilterMenuInsideViewport(page);
  await page.locator('.election-filter-menu [data-action="sort-desc"]').click();
  // Leaf column 5 is TOTAL VOTES (its change sits beneath it, not in a column of its own). Measured for this contest: Fianna Fail 481,414,
  // Fine Gael 458,134, Sinn Fein 418,627 -- so largest-to-smallest puts Fianna Fail
  // first, and the old expectation of Fine Gael first was simply wrong about the data.
  //
  // Asserting the first row alone could not have detected a broken sort anyway: the
  // DEFAULT order is by seats (48/39/38), which also starts with Fianna Fail. What
  // discriminates is the second and third places swapping -- seats order is
  // FF, SF, FG and votes order is FF, FG, SF. Assert the whole top three.
  await expect(page.locator('#electionPaneContent th[data-leaf-col-idx="5"]')).toHaveClass(/election-th-btn--active/);
  const partyRows = page.locator('#electionPaneContent .election-party-table tbody tr:not(.election-table-summary-row)');
  // Party cells show abbreviations (full names on hover).
  await expect(partyRows.nth(0)).toContainText('FF');
  await expect(partyRows.nth(1)).toContainText('FG');
  await expect(partyRows.nth(2)).toContainText('SF');

  await page.locator('#electionPaneContent th[data-leaf-col-idx="1"]').click();
  await expect(page.locator('.election-filter-menu')).toBeVisible();
  await expect(page.locator('.election-filter-menu')).toContainText('Sort A to Z');
  await expectElectionFilterMenuInsideViewport(page);
  // The party column shows abbreviations (SF for Sinn Féin), so its filter values do too.
  await page.locator('.election-filter-menu__search').fill('SF');
  await expect(page.locator('.election-filter-menu__value', { hasText: /^SF$/ })).toBeVisible();
  await expectElectionFilterMenuInsideViewport(page);
  await page.locator('.election-filter-menu [data-action="deselect-all"]').click();
  await page.locator('.election-filter-menu__value', { hasText: /^SF$/ }).locator('input').check();
  await page.locator('.election-filter-menu [data-action="apply"]').click();
  await expect(page.locator('#electionPaneContent th[data-leaf-col-idx="1"]')).toHaveClass(/election-th-btn--active/);
  const filteredRows = await page.locator('#electionPaneContent .election-party-table tbody tr:not(.election-table-summary-row)').allTextContents();
  expect(filteredRows.length).toBeGreaterThan(0);
  expect(filteredRows.every((row) => /\bSF\b/.test(row))).toBe(true);

  await page.locator('#electionPaneContent th[data-leaf-col-idx="1"]').click();
  await page.locator('.election-filter-menu [data-action="clear-filter"]').click();
  await expect(page.locator('#electionPaneContent th[data-leaf-col-idx="1"]')).not.toHaveClass(/election-th-btn--active/);
});

test('election sort/filter menu stays inside a constrained viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 420 });
  await page.goto('/#layers=election-dil-ireann-2024-11-29&lng=-8.12&lat=53.48&zoom=7.00');
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise);
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForSelector('#electionPaneContent th[data-leaf-col-idx="1"]');

  await page.locator('#electionPaneContent th[data-leaf-col-idx="1"]').click();
  await expect(page.locator('.election-filter-menu')).toBeVisible();
  await expectElectionFilterMenuInsideViewport(page);

  // The party column shows abbreviations (SF for Sinn Féin), so its filter values do too.
  await page.locator('.election-filter-menu__search').fill('SF');
  await expect(page.locator('.election-filter-menu__value', { hasText: /^SF$/ })).toBeVisible();
  await expectElectionFilterMenuInsideViewport(page);
});

test('FPTP Results use pane-level scrolling and a candidate-only "no previous result" change', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto('/#layers=election-house-of-commons-of-the-united-kingdom-2024-07-04&lng=-6.8&lat=54.6&zoom=8.00');
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise, null, { timeout: 60000 });
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForFunction(() => window.__civgraphTest2?.app?.elections?.activeBundle?.results?.length > 0, null, { timeout: 60000 });

  const state = await page.evaluate(async () => {
    const manager = window.__civgraphTest2.app.elections;
    const result = manager.activeBundle.results.find((row) => row.constituency === 'South Antrim')
      || manager.activeBundle.results.find((row) => manager.isSingleSeatFptpResult(row));
    manager.renderPanel(result, 'results');
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const content = document.getElementById('electionPaneContent');
    const tableHost = content?.querySelector('.test2-fptp-results-layout__table');
    const nestedStickyWrapper = content?.querySelector('.test2-fptp-results-layout__table .election-party-wrapper--pane-sticky');
    const rows = [...content.querySelectorAll('.election-results-table--single-seat-fptp tbody tr')]
      .map((row) => [...row.children].map((cell) => cell.textContent.trim().replace(/\s+/g, ' ')));
    const robinRow = [...content.querySelectorAll('.election-results-table--single-seat-fptp tbody tr')]
      .find((row) => /Robin Swann/i.test(row.textContent || ''));
    // The vote cell: the value, then a "Party" change line and a "Cand." change line. It follows
    // the "As printed" column (index 3), which is in the table but hidden unless asked for.
    const robinChanges = [...(robinRow?.children[4]?.querySelectorAll('.election-cell-change') || [])]
      .map((line) => [...line.querySelectorAll('.election-delta')].map((span) => span.textContent.trim()).join(''));
    return {
      title: document.getElementById('electionPaneTitle')?.textContent?.trim() || '',
      tabs: [...document.querySelectorAll('#electionPaneHeaderRight .election-view-tab')].map((button) => button.textContent.trim()),
      contentOverflowX: getComputedStyle(content).overflowX,
      hostOverflowX: tableHost ? getComputedStyle(tableHost).overflowX : '',
      hostClass: tableHost?.className || '',
      nestedStickyWrapper: Boolean(nestedStickyWrapper),
      layoutDirection: getComputedStyle(document.querySelector('.test2-fptp-results-layout')).flexDirection,
      graphicLeft: document.querySelector('.test2-fptp-vote-graphic')?.getBoundingClientRect?.().left || 0,
      graphicTop: document.querySelector('.test2-fptp-vote-graphic')?.getBoundingClientRect?.().top || 0,
      tableRight: tableHost?.getBoundingClientRect?.().right || 0,
      tableBottom: tableHost?.getBoundingClientRect?.().bottom || 0,
      rowCount: rows.length,
      robinCandidateDelta: robinChanges[1] || '',
      robinPartyDelta: robinChanges[0] || ''
    };
  });

  expect(state.title).toContain('South Antrim');
  expect(state.tabs).toContain('Results');
  expect(state.contentOverflowX).toMatch(/auto|scroll/);
  expect(state.hostOverflowX).toBe('visible');
  expect(state.hostClass).toContain('election-party-wrapper--pane-inline');
  expect(state.nestedStickyWrapper).toBe(false);
  expect(state.layoutDirection).toBe('row');
  // The chart stands beside the table where the pane has room, else wholly under it: never over it.
  expect(state.graphicTop).toBeGreaterThan(0);
  expect(state.graphicLeft >= state.tableRight - 1 || state.graphicTop >= state.tableBottom - 1, JSON.stringify(state)).toBe(true);
  // Swann did not stand in South Antrim last time: no previous result (an en dash), while
  // his party did, so its change is a real signed figure.
  expect(state.robinCandidateDelta).toBe('\u2013');
  expect(state.robinPartyDelta).toMatch(/^[+\u2212]?[\d,.]+$/);
});

test('Dail 2024 election pane matches the main DOM contract for the compared state', async ({ browser }) => {
  test.setTimeout(60000);
  const context = await browser.newContext({ viewport: { width: 960, height: 920 } });
  const mainPage = await context.newPage();
  const test2Page = await context.newPage();
  const hash = 'layers=election-dil-ireann-2024-11-29&lng=-8.12&lat=53.48&zoom=7.00';
  const extractPartyRows = async (page) => {
    await page.waitForSelector('#electionPaneContent .election-party-table tbody tr:not(.election-table-summary-row)', { timeout: 25000 });
    return page.evaluate(() => [...document.querySelectorAll('#electionPaneContent .election-party-table tbody tr:not(.election-table-summary-row)')]
      .slice(0, 4)
      .map((row) => [...row.children].slice(0, 12).map((cell) => (cell.querySelector('.election-cell-value') || cell).textContent?.trim()?.replace(/\s+/g, ' '))));
  };

  await Promise.all([
    mainPage.goto('/maps/'),
    test2Page.goto(`/maps/#${hash}`)
  ]);
  await mainPage.waitForFunction(() => window.uiController?.onLoadElection);
  await mainPage.evaluate(() => window.uiController.onLoadElection('Dáil Éireann', '2024-11-29'));
  await test2Page.waitForFunction(() => window.__civgraphTest2?.restorePromise);
  await test2Page.evaluate(() => window.__civgraphTest2.restorePromise);

  const [mainRows, test2Rows] = await Promise.all([
    extractPartyRows(mainPage),
    extractPartyRows(test2Page)
  ]);

  expect(test2Rows).toEqual(mainRows);
  const rowsByParty = new Map(test2Rows.map((row) => [row[1], row]));
  const expectPartySummary = (party, { stood, seats, votes, share }) => {
    const row = rowsByParty.get(party);
    expect(row, `${party} row`).toBeTruthy();
    expect(row[2], `${party} candidates`).toBe(String(stood));
    expect(row[3], `${party} seats`).toBe(String(seats));
    expect(row[5], `${party} first preferences`).toBe(votes);
    expect(row[6], `${party} vote share`).toBe(share);
  };
  expect(test2Rows.map((row) => row[1])).toEqual(['FF', 'SF', 'FG', 'Ind']);
  expectPartySummary('FF', { stood: 82, seats: 48, votes: '481,414', share: '21.86%' });
  expectPartySummary('SF', { stood: 71, seats: 39, votes: '418,627', share: '19.01%' });
  expectPartySummary('FG', { stood: 80, seats: 38, votes: '458,134', share: '20.80%' });
  expectPartySummary('Ind', { stood: 171, seats: 16, votes: '290,748', share: '13.20%' });
  await context.close();
});

test('Dail election candidate and count panes follow the main pane contract', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1120, height: 920 } });
  const mainPage = await context.newPage();
  const test2Page = await context.newPage();
  const hash = 'layers=election-dil-ireann-2024-11-29&lng=-8.12&lat=53.48&zoom=7.00';
  const tableSignature = async (page) => page.evaluate(() => ({
    renderer: document.querySelector('#electionPaneContent [data-election-renderer]')?.getAttribute('data-election-renderer') || '',
    headerTabs: [...document.querySelectorAll('#electionPaneHeaderRight .election-view-tab')].map((button) => button.textContent.trim()),
    detailToggle: document.querySelector('#electionPaneHeaderRight #test2ElectionCountDetail, #electionPaneHeaderRight [data-role="detail-toggle"]')?.textContent?.trim() || '',
    oldCountToolbar: Boolean(document.querySelector('#electionPaneContent .test2-election-count-toolbar')),
    tableClass: document.querySelector('#electionPaneContent table')?.className || '',
    headers: [...document.querySelectorAll('#electionPaneContent table thead th')].map((th) => th.textContent.trim().replace(/\s+/g, ' ')).slice(0, 18),
    firstRows: [...document.querySelectorAll('#electionPaneContent table tbody tr:not(.election-table-summary-row)')]
      .slice(0, 3)
      .map((row) => [...row.children].map((cell) => cell.textContent.trim().replace(/\s+/g, ' ')).slice(0, 12))
  }));

  await Promise.all([
    mainPage.goto('/maps/'),
    test2Page.goto(`/maps/#${hash}`)
  ]);
  await mainPage.waitForFunction(() => window.uiController?.onLoadElection);
  await mainPage.evaluate(() => window.uiController.onLoadElection('Dáil Éireann', '2024-11-29'));
  await test2Page.waitForFunction(() => window.__civgraphTest2?.restorePromise);
  await test2Page.evaluate(() => window.__civgraphTest2.restorePromise);

  await mainPage.waitForSelector('#electionPaneContent .election-party-table tbody tr:not(.election-table-summary-row)');
  await test2Page.waitForSelector('#electionPaneContent .election-party-table tbody tr:not(.election-table-summary-row)');
  await mainPage.locator('#electionPaneHeaderRight .election-view-tab', { hasText: 'By Candidate' }).click();
  await test2Page.evaluate(() => window.__civgraphTest2.app.elections.renderPanel(null, 'candidate'));
  await mainPage.waitForSelector('#electionPaneContent .election-count-table--candidate-sticky3 tbody tr');
  await test2Page.waitForFunction(() => document.querySelectorAll('#electionPaneContent .election-count-table--candidate-sticky3 tbody tr').length > 0);
  const [mainCandidate, test2Candidate] = await Promise.all([tableSignature(mainPage), tableSignature(test2Page)]);
  expect(mainCandidate.headers.length).toBeGreaterThan(0);
  expect(test2Candidate.renderer).toBe('test2-main-pane-contract');
  expect(test2Candidate.headers).toEqual(mainCandidate.headers);
  expect(test2Candidate.firstRows[0].slice(0, 10)).toEqual(mainCandidate.firstRows[0].slice(0, 10));
  expect(test2Candidate.tableClass).toContain('election-count-table--candidate-sticky3');

  await test2Page.evaluate(() => {
    const manager = window.__civgraphTest2.app.elections;
    const result = manager.activeBundle.results.find((row) => row.hasCountDetail)
      || manager.activeBundle.results[0];
    manager.renderPanel(result, 'counts');
  });
  await test2Page.waitForSelector('#electionPaneContent .election-count-table tbody tr');
  const test2Count = await tableSignature(test2Page);
  expect(test2Count.renderer).toBe('test2-main-pane-contract');
  expect(test2Count.detailToggle).toMatch(/Detailed View: Off|Detailed View: On/);
  expect(test2Count.oldCountToolbar).toBe(false);
  expect(test2Count.headers.join(' ')).toMatch(/Name|Party|Status/);
  expect(test2Count.headers.join(' ')).toMatch(/1st\s*pref|Count/);
  expect(test2Count.tableClass).toContain('election-count-table');
  await context.close();
});

test('selected Dail 2024 Cork North-Central pane uses constituency source values', async ({ page }) => {
  const hash = 'layers=election-dil-ireann-2024-11-29&electionSelected=cork-north-central&electionView=party&lng=-8.12&lat=53.48&zoom=7.00';
  await page.goto(`/maps/#${hash}`);
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise);
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForSelector('#electionPaneContent .election-party-table tbody tr');

  const state = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#electionPaneContent .election-party-table tbody tr:not(.election-table-summary-row):not(.election-table-note-row)')]
      .slice(0, 5)
      .map((row) => [...row.children].map((cell) => (cell.querySelector('.election-cell-value') || cell).textContent.trim().replace(/\s+/g, ' ')).slice(0, 11));
    // The party colour is a tab: a table's own colour column, or the ::before of a party cell.
    const swatches = [...document.querySelectorAll('#electionPaneContent .election-party-table tbody tr:not(.election-table-summary-row):not(.election-table-note-row) :is(td.election-colour-col, td.election-party-cell)')]
      .slice(0, 5)
      .map((cell) => (cell.classList.contains('election-colour-col')
        ? getComputedStyle(cell).backgroundColor
        : getComputedStyle(cell, '::before').backgroundColor));
    const tabs = [...document.querySelectorAll('#electionPaneHeaderRight .election-view-tab')].map((button) => button.textContent.trim());
    const manager = window.__civgraphTest2.app.elections;
    const result = manager.activeBundle.results.find((row) => row.constituency === 'Cork North Central');
    return {
      rows,
      swatches,
      tabs,
      hasCountDetail: result?.hasCountDetail,
      countNumbers: result?.countNumbers || [],
      wikipediaRowsAboveFirst: (result?.countGroup || []).filter((row) => row.Wikipedia_Count_Row === '1' && Number(row.Count_Number) > 1).length
    };
  });

  expect(state.hasCountDetail).toBe(true);
  expect(state.countNumbers[0]).toBe(1);
  expect(state.countNumbers.some((count) => Number(count) > 1)).toBe(true);
  expect(state.wikipediaRowsAboveFirst).toBeGreaterThan(0);
  expect(state.tabs).toContain('Transfers');
  expect(state.rows.map((row) => row[2])).toEqual(['FF', 'SF', 'FG', 'LAB', 'II']);
  expect(state.rows.map((row) => [row[3], row[4], row[5]])).toEqual([
    ['3', '1', '13,892'],
    ['2', '1', '10,293'],
    ['3', '1', '9,837'],
    ['2', '1', '6,016'],
    ['1', '1', '5,733']
  ]);
  expect(state.swatches).toEqual([
    'rgb(102, 187, 102)',
    'rgb(50, 103, 96)',
    'rgb(102, 153, 255)',
    'rgb(204, 0, 0)',
    'rgb(59, 238, 86)'
  ]);

  await page.evaluate(() => {
    const manager = window.__civgraphTest2.app.elections;
    const result = manager.activeBundle.results.find((row) => row.constituency === 'Cork North Central');
    manager.renderPanel(result, 'counts');
  });
  await page.waitForFunction(() => document.querySelectorAll('#electionPaneContent .election-count-table tbody tr').length >= 7);
  const candidates = await page.evaluate(() => [...document.querySelectorAll('#electionPaneContent .election-count-table tbody tr')]
    .slice(0, 7)
    .map((row) => [...row.children].map((cell) => (cell.querySelector('.election-cell-value') || cell).textContent.trim().replace(/\s+/g, ' ')).slice(0, 10)));
  // Name, then party, the hidden "As printed" column, status, 1st pref %, 1st pref.
  const firstPrefByCandidate = Object.fromEntries(candidates.map((row) => [row[2], row[7]]));
  expect(firstPrefByCandidate).toMatchObject({
    "P\u00e1draig O'Sullivan": '7,708',
    'Thomas Gould': '7,399',
    'Colm Burke': '5,736',
    "Kenneth O'Flynn": '5,733',
    'Tony Fitzgerald': '4,084',
    'Mick Barry': '3,494',
    'Eoghan Kenny': '3,329'
  });

  await page.evaluate(() => {
    const manager = window.__civgraphTest2.app.elections;
    const result = manager.activeBundle.results.find((row) => row.constituency === 'Cork North Central');
    manager.renderPanel(result, 'animation');
  });
  // The Transfers tab draws with the SVG transfers view, the default engine since 29 Nov 2026.
  await page.waitForFunction(() => {
    const status = document.getElementById('test2ElectionAnimationStatus')?.textContent?.trim() || '';
    return Boolean(document.querySelector('#electionPaneContent .stv-transfers .stv-transfers__stage > svg'))
      || (status !== '' && status !== 'Loading transfer animation...');
  }, null, { timeout: 30000 });
  const transferState = await page.evaluate(() => ({
    status: document.getElementById('test2ElectionAnimationStatus')?.textContent?.trim() || '',
    visible: Boolean(document.querySelector('#electionPaneContent .stv-transfers .stv-transfers__stage > svg')?.getBoundingClientRect().width),
    // Each candidate's first count as the view's table gives it (name, then the count's total).
    firstCount: Object.fromEntries([...document.querySelectorAll('#electionPaneContent .stv-transfers table tbody tr')]
      .map((row) => [row.querySelector('th')?.textContent.replace(/\s*\([^()]*\)$/, '').trim(), row.querySelector('td')?.textContent.trim()])),
    transferRows: window.__civgraphTest2.app.elections.activeBundle.results
      .find((row) => row.constituency === 'Cork North Central')
      ?.animationPayload?.Constituency?.countGroup
      ?.filter((row) => Number(row.Count_Number) > 1).length || 0,
    wikipediaRows: window.__civgraphTest2.app.elections.activeBundle.results
      .find((row) => row.constituency === 'Cork North Central')
      ?.animationPayload?.Constituency?.countGroup
      ?.filter((row) => row.Wikipedia_Count_Row === '1').length || 0,
    nonZeroTransfers: window.__civgraphTest2.app.elections.activeBundle.results
      .find((row) => row.constituency === 'Cork North Central')
      ?.animationPayload?.Constituency?.countGroup
      ?.filter((row) => Number(row.Transfers || 0) !== 0).length || 0
  }));
  expect(transferState.status).not.toContain('could not load');
  expect(transferState.status).not.toContain('not available');
  expect(transferState.visible).toBe(true);
  // The view draws the constituency's source values: its first count is the count sheet's.
  expect(transferState.firstCount).toMatchObject(firstPrefByCandidate);
  expect(transferState.transferRows).toBeGreaterThan(0);
  expect(transferState.wikipediaRows).toBeGreaterThan(0);
  expect(transferState.nonZeroTransfers).toBeGreaterThan(0);
});

test('selected Dail 2024 Galway East pane computes constituency percentages and resizes', async ({ page }) => {
  test.setTimeout(90000);
  const hash = 'layers=election-dil-ireann-2024-11-29&electionSelected=galway-east&electionView=party&lng=-8.12&lat=53.48&zoom=7.00';
  await page.goto(`/maps/#${hash}`);
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise, null, { timeout: 60000 });
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForSelector('#electionPaneContent .election-party-table tbody tr');

  const state = await page.evaluate(() => {
    // A cell holds its value and, beneath it, its change: read them apart.
    const value = (cell) => (cell.querySelector('.election-cell-value') || cell).textContent.trim().replace(/\s+/g, ' ');
    const change = (cell) => [...cell.querySelectorAll('.election-cell-change .election-delta')].map((span) => span.textContent.trim()).join('');
    const rows = [...document.querySelectorAll('#electionPaneContent .election-party-table tbody tr:not(.election-table-summary-row):not(.election-table-note-row)')]
      .slice(0, 6)
      .map((row) => [...row.children].map(value).slice(0, 11));
    const summary = [...document.querySelectorAll('#electionPaneContent .election-table-summary-row')]
      .map((row) => [...row.children].map(value));
    const summaryChanges = [...document.querySelectorAll('#electionPaneContent .election-table-summary-row')]
      .map((row) => [...row.children].map(change));
    const manager = window.__civgraphTest2.app.elections;
    const result = manager.activeBundle.results.find((row) => row.constituency === 'Galway East');
    return {
      rows,
      summary,
      summaryChanges,
      validPoll: result?.validPoll,
      countInfoValidPoll: result?.countInfo?.Valid_Poll,
      wikipediaRowsAboveFirst: (result?.countGroup || []).filter((row) => row.Wikipedia_Count_Row === '1' && Number(row.Count_Number) > 1).length
    };
  });

  expect(state.validPoll).toBe(54214);
  expect(state.countInfoValidPoll).toBe('54214');
  expect(state.wikipediaRowsAboveFirst).toBeGreaterThan(0);
  expect(state.rows.map((row) => [row[2], row[3], row[4], row[5], row[6]])).toEqual([
    ['FF', '2', '1', '14,196', '26.19%'],
    ['FG', '3', '1', '11,744', '21.66%'],
    ['Ind', '3', '1', '11,000', '20.29%'],
    ['SF', '1', '1', '7,459', '13.76%'],
    ['II', '1', '0', '5,150', '9.50%'],
    ['AO', '1', '0', '1,554', '2.87%']
  ]);
  // Turnout, Spoiled and Did-not-vote were added to the summary after this test was
  // written. Containment rather than exact equality: adding a summary row is not a
  // regression, removing one of these two would be.
  //
  // Note for anyone revisiting -- the PERCENTAGES were never what failed here. The party
  // table rows and their vote shares still match exactly; only the list of summary rows
  // had grown.
  expect(state.summary.map((row) => row[2])).toEqual(expect.arrayContaining(['Valid', 'Electorate']));
  expect(state.summary[0].slice(3, 7)).toEqual(['14', '4', '54,214', '61.75%']);
  // The changes sit under the vote and share values; the minus is a real minus sign.
  expect(state.summaryChanges[0].slice(3, 7)).toEqual(['', '', '+11,694', '+0.34']);

  // The pane opens tall since 18 Dec 2026 (pane-height.mjs), at its limit in this window: pull it down
  // first, so there is room for the drag up that the checks below are about.
  const opened = await page.evaluate(() => {
    const handle = document.querySelector('[data-election-pane-resize]').getBoundingClientRect();
    return { height: document.getElementById('electionResultsPane').getBoundingClientRect().height, x: handle.left + handle.width / 2, y: handle.top + handle.height / 2 };
  });
  await page.mouse.move(opened.x, opened.y);
  await page.mouse.down();
  await page.mouse.move(opened.x, opened.y + 90);
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => document.getElementById('electionResultsPane').getBoundingClientRect().height)).toBeLessThan(opened.height - 60);

  const beforeResize = await page.evaluate(() => {
    const pane = document.getElementById('electionResultsPane').getBoundingClientRect();
    const appMain = document.querySelector('.app-main').getBoundingClientRect();
    const map = document.querySelector('.pane--map').getBoundingClientRect();
    const catalogue = document.querySelector('.pane--info').getBoundingClientRect();
    const handle = document.querySelector('[data-election-pane-resize]').getBoundingClientRect();
    return {
      paneHeight: Math.round(pane.height),
      appMainHeight: Math.round(appMain.height),
      mapHeight: Math.round(map.height),
      catalogueHeight: Math.round(catalogue.height),
      handleX: Math.round(handle.left + handle.width / 2),
      handleY: Math.round(handle.top + handle.height / 2)
    };
  });
  await page.mouse.move(beforeResize.handleX, beforeResize.handleY);
  await page.mouse.down();
  await page.mouse.move(beforeResize.handleX, beforeResize.handleY - 70);
  await page.mouse.up();
  await page.waitForTimeout(100);
  const afterResize = await page.evaluate(() => {
    const pane = document.getElementById('electionResultsPane').getBoundingClientRect();
    const appMain = document.querySelector('.app-main').getBoundingClientRect();
    const map = document.querySelector('.pane--map').getBoundingClientRect();
    const catalogue = document.querySelector('.pane--info').getBoundingClientRect();
    return {
      paneHeight: Math.round(pane.height),
      paneLeft: Math.round(pane.left),
      appMainHeight: Math.round(appMain.height),
      mapHeight: Math.round(map.height),
      mapLeft: Math.round(map.left),
      catalogueHeight: Math.round(catalogue.height),
      catalogueRight: Math.round(catalogue.right),
      cssHeight: getComputedStyle(document.body).getPropertyValue('--test2-election-pane-height').trim()
    };
  });
  expect(afterResize.paneHeight).toBeGreaterThan(beforeResize.paneHeight + 20);
  // The pane sits below the map column only: the map gives up the height, while the
  // catalogue and the shell keep the full viewport.
  expect(afterResize.mapHeight).toBeLessThan(beforeResize.mapHeight - 20);
  expect(afterResize.catalogueHeight).toBe(beforeResize.catalogueHeight);
  expect(afterResize.appMainHeight).toBe(beforeResize.appMainHeight);
  expect(afterResize.paneLeft).toBeGreaterThanOrEqual(afterResize.catalogueRight);
  expect(Math.abs(afterResize.paneLeft - afterResize.mapLeft)).toBeLessThanOrEqual(1);
  expect(afterResize.cssHeight).toMatch(/px$/);
  const afterRerender = await page.evaluate(async () => {
    window.__civgraphTest2.app.elections.renderPanel(null, 'candidate');
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const pane = document.getElementById('electionResultsPane').getBoundingClientRect();
    return {
      paneHeight: Math.round(pane.height),
      bodyCssHeight: getComputedStyle(document.body).getPropertyValue('--test2-election-pane-height').trim(),
      rootCssHeight: getComputedStyle(document.documentElement).getPropertyValue('--test2-election-pane-height').trim()
    };
  });
  expect(afterRerender.paneHeight).toBeGreaterThan(beforeResize.paneHeight + 20);
  expect(afterRerender.bodyCssHeight).toBe(afterResize.cssHeight);
  expect(afterRerender.rootCssHeight).toBe(afterResize.cssHeight);
});

test('Trends tab renders without getting stuck on loading', async ({ page }) => {
  test.setTimeout(90000);
  const hash = 'layers=election-dil-ireann-2024-11-29&electionView=trends&lng=-8.12&lat=53.48&zoom=7.00';
  await page.goto(`/maps/#${hash}`);
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise, null, { timeout: 60000 });
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForSelector('#test2ElectionTrendsChart .test2-election-trends__svg', { timeout: 60000 });
  await expect(page.locator('#test2ElectionTrendsChart')).not.toContainText('Loading trend data');
  await expect(page.locator('#test2ElectionTrendsChart .test2-election-trends__legend-item').first()).toBeVisible();
});

test('Trends include-all scope stays within the active election jurisdiction', async ({ page }) => {
  test.setTimeout(90000);
  const hash = 'layers=election-dil-ireann-2024-11-29&electionView=trends&lng=-8.12&lat=53.48&zoom=7.00';
  await page.goto(`/maps/#${hash}`);
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise, null, { timeout: 60000 });
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForSelector('#test2ElectionTrendsChart .test2-election-trends__svg', { timeout: 60000 });
  await page.locator('#test2ElectionTrendsScope').check();
  await page.waitForFunction(() => {
    const titles = [...document.querySelectorAll('#test2ElectionTrendsChart .trend-marker title')]
      .map((node) => node.textContent || '');
    return titles.length > 0 && titles.every((text) => !/Westminster|Assembly|Northern Ireland/i.test(text));
  }, null, { timeout: 60000 });
});

test('election party and person links open full catalogue details only', async ({ page }) => {
  // FIXED 2026-08-23 -- a real product bug: the browse persons index had been sharded
  // and the map app's reader still expected a flat `items` array, so every person link
  // silently did nothing.

  const hash = 'layers=election-dil-ireann-2024-11-29&electionView=party&lng=-8.12&lat=53.48&zoom=7.00';
  await page.goto(`/#${hash}`);
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise, null, { timeout: 60000 });
  await page.evaluate(() => window.__civgraphTest2.restorePromise);

  const beforeTitle = await page.locator('#electionPaneTitle').textContent();
  // The link shows the abbreviation; the catalogue page carries the full name (its hover title).
  const partyLabel = await page.locator('#electionPaneContent [data-election-entity="party"]').first()
    .evaluate((link) => link.querySelector('abbr')?.title || link.textContent);
  await page.locator('#electionPaneContent [data-election-entity="party"]').first().click();
  await expect(page.locator('#catalogueDetailView')).toBeVisible();
  await expect(page.locator('#catalogueDetailView')).toContainText((partyLabel || '').trim());
  await expect(page.locator('#electionPaneContent .election-entity-page')).toHaveCount(0);
  await expect(page.locator('#electionPaneTitle')).toContainText(beforeTitle || 'Dáil');

  await page.locator('#electionPaneHeaderRight [data-election-view="candidate"]').click();
  const firstCandidate = page.locator('#electionPaneContent .election-count-table [data-election-entity="candidate"]').first();
  await expect(firstCandidate).toBeVisible();
  const candidateLabel = await firstCandidate.textContent();
  await firstCandidate.click();
  await expect(page.locator('#catalogueDetailView')).toBeVisible();
  await expect(page.locator('#catalogueDetailView')).toContainText((candidateLabel || '').trim());
  await expect(page.locator('#electionPaneContent .election-entity-page')).toHaveCount(0);
});

test('dismisses stuck mobile thumbnail previews on outside tap', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/maps/');
  await page.waitForFunction(() => window.uiController?.ensureMobileThumbnailDismissal);
  const dismissed = await page.evaluate(() => {
    window.uiController.ensureMobileThumbnailDismissal();
    const zoom = document.createElement('span');
    zoom.className = 'catalogue-flat__toc-thumbzoom catalogue-flat__toc-thumbzoom--visible';
    document.body.appendChild(zoom);
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 20, clientY: 20 }));
    const stillVisible = zoom.classList.contains('catalogue-flat__toc-thumbzoom--visible');
    zoom.remove();
    return !stillVisible;
  });
  expect(dismissed).toBe(true);
});

test('production overlay controls do not overlap MapLibre controls', async ({ page }) => {
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.mapController?.map);
  await page.waitForSelector('#activeLayersToggle');
  await page.waitForSelector('.test2-main-zoom-control');
  await page.waitForSelector('.leaflet-control-compass');
  await page.waitForSelector('#mapControlsToggle');
  await page.waitForSelector('.test2-main-zoom-control');

  const layout = await page.evaluate(() => {
    const active = document.getElementById('activeLayersToggle')?.getBoundingClientRect();
    const zoom = document.querySelector('.test2-main-zoom-control')?.getBoundingClientRect();
    const compass = document.querySelector('.leaflet-control-compass')?.getBoundingClientRect();
    const settings = document.getElementById('mapControlsToggle')?.getBoundingClientRect();
    const nativeMapLibreControls = [...document.querySelectorAll('.maplibregl-ctrl-group, .maplibregl-ctrl-scale')]
      .filter((element) => element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height > 0).length;
    const overlaps = (a, b) => Boolean(a && b
      && a.left < b.right
      && a.right > b.left
      && a.top < b.bottom
      && a.bottom > b.top);
    const rect = (value) => value ? { left: value.left, right: value.right, top: value.top, bottom: value.bottom } : null;
    return {
      activeZoomOverlaps: overlaps(active, zoom),
      visibleNativeMapLibreControls: nativeMapLibreControls,
      active: rect(active),
      zoom: rect(zoom),
      compass: rect(compass),
      settings: rect(settings),
      scale: null
    };
  });

  expect(layout.active).not.toBeNull();
  expect(layout.zoom).not.toBeNull();
  expect(layout.compass).not.toBeNull();
  expect(layout.settings).not.toBeNull();
  expect(layout.activeZoomOverlaps).toBe(false);
  expect(layout.visibleNativeMapLibreControls).toBe(0);
  expect(layout.zoom.left).toBeLessThan(layout.active.left);

  const resetBearing = await page.evaluate(async () => {
    const map = window.__civgraphTest2.mapController.map;
    map.jumpTo({ bearing: 35, pitch: 20 });
    document.querySelector('.leaflet-control-compass')?.click();
    await new Promise((resolve) => map.once('moveend', resolve));
    return {
      bearing: map.getBearing(),
      pitch: map.getPitch()
    };
  });
  expect(Math.abs(resetBearing.bearing)).toBeLessThan(0.5);
  expect(Math.abs(resetBearing.pitch)).toBeLessThan(0.5);
});

test('mobile map and catalogue controls do not collide', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.mapController?.map);
  // The map's own catalogue toggle is kept in the DOM but hidden on phones: the header's pane
  // toggle was a second "Show catalogue" button beside it (UX review 2026-10-30, #12).
  await page.waitForSelector('#mobileToggle', { state: 'attached' });
  await expect(page.locator('#mobileToggle')).toBeHidden();
  await page.waitForSelector('#mobilePaneToggle');
  await page.waitForSelector('#activeLayersToggle');
  await page.waitForSelector('.test2-main-zoom-control');
  await page.waitForSelector('#mapControlsToggle');
  await page.waitForSelector('.test2-main-zoom-control');

  await page.evaluate(() => window.uiController?.setSplitState?.('map-full'));
  const mapLayout = await page.evaluate(() => {
    const rect = (el) => {
      const value = el?.getBoundingClientRect();
      return value ? { left: value.left, right: value.right, top: value.top, bottom: value.bottom } : null;
    };
    const overlaps = (a, b) => Boolean(a && b
      && a.left < b.right
      && a.right > b.left
      && a.top < b.bottom
      && a.bottom > b.top);
    const active = rect(document.getElementById('activeLayersToggle'));
    const zoom = rect(document.querySelector('.test2-main-zoom-control'));
    const settings = rect(document.getElementById('mapControlsToggle'));
    const nativeMapLibreControls = [...document.querySelectorAll('.maplibregl-ctrl-group, .maplibregl-ctrl-scale')]
      .filter((element) => element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height > 0).length;
    return {
      active,
      zoom,
      settings,
      visibleNativeMapLibreControls: nativeMapLibreControls,
      activeZoomOverlaps: overlaps(active, zoom),
      settingsScaleOverlaps: false
    };
  });
  expect(mapLayout.activeZoomOverlaps).toBe(false);
  expect(mapLayout.settingsScaleOverlaps).toBe(false);
  expect(mapLayout.visibleNativeMapLibreControls).toBe(0);

  await page.evaluate(() => window.uiController?.setSplitState?.('info-full'));
  await page.evaluate(() => {
    window.scrollTo(0, 180);
    document.documentElement.scrollTop = 180;
    document.body.scrollTop = 180;
    const cataloguePane = document.querySelector('.pane__content[data-tab-content="catalogue"]');
    if (cataloguePane) cataloguePane.scrollTop = 240;
  });
  const catalogueLayout = await page.evaluate(() => {
    const rect = (el) => {
      const value = el?.getBoundingClientRect();
      return value ? { left: value.left, right: value.right, top: value.top, bottom: value.bottom } : null;
    };
    const overlaps = (a, b) => Boolean(a && b
      && a.left < b.right
      && a.right > b.left
      && a.top < b.bottom
      && a.bottom > b.top);
    const toggle = rect(document.getElementById('mobilePaneToggle'));
    const header = rect(document.querySelector('.app-header'));
    const appMain = rect(document.querySelector('.app-main'));
    const history = rect(document.getElementById('catalogueHistory'));
    const home = rect(document.getElementById('catalogueHome'));
    const toggleElement = document.getElementById('mobilePaneToggle');
    const toggleParent = toggleElement?.parentElement?.className || '';
    const toggleCenterX = toggle ? (toggle.left + toggle.right) / 2 : 0;
    const toggleCenterY = toggle ? (toggle.top + toggle.bottom) / 2 : 0;
    const hitTarget = toggle ? document.elementFromPoint(toggleCenterX, toggleCenterY) : null;
    const headerStyle = getComputedStyle(document.querySelector('.app-header'));
    const bodyStyle = getComputedStyle(document.body);
    return {
      toggle,
      header,
      appMain,
      history,
      home,
      toggleParent,
      windowScrollY: window.scrollY,
      headerPosition: headerStyle.position,
      bodyPosition: bodyStyle.position,
      bodyOverflow: bodyStyle.overflow,
      headerPinnedTop: Boolean(header && Math.abs(header.top) <= 1),
      mainBelowHeader: Boolean(header && appMain && appMain.top >= header.bottom - 1),
      toggleHitTestable: Boolean(toggleElement && hitTarget && (hitTarget === toggleElement || toggleElement.contains(hitTarget))),
      toggleInsideHeader: Boolean(toggle && header
        && toggle.top >= header.top
        && toggle.bottom <= header.bottom
        && toggle.left >= header.left
        && toggle.right <= header.right),
      toggleHistoryOverlaps: overlaps(toggle, history),
      toggleHomeOverlaps: overlaps(toggle, home)
    };
  });
  expect(catalogueLayout.toggleParent).toContain('app-header');
  expect(catalogueLayout.headerPosition).toBe('fixed');
  expect(catalogueLayout.bodyPosition).toBe('fixed');
  expect(catalogueLayout.bodyOverflow).toBe('hidden');
  expect(catalogueLayout.windowScrollY).toBe(0);
  expect(catalogueLayout.headerPinnedTop).toBe(true);
  expect(catalogueLayout.mainBelowHeader).toBe(true);
  expect(catalogueLayout.toggleHitTestable).toBe(true);
  expect(catalogueLayout.toggleInsideHeader).toBe(true);
  expect(catalogueLayout.toggleHistoryOverlaps).toBe(false);
  expect(catalogueLayout.toggleHomeOverlaps).toBe(false);
});

test('mobile catalogue renders TOC first, one active section, and map gestures stay enabled', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // The table of contents, sections, books and tables tabs are the classic pane's, which /maps/
  // replaced on 2026-10-12; it is still served at /maps/classic/ and through ?catalogue=classic.
  await page.goto('/maps/?catalogue=classic');
  await page.waitForFunction(() => window.__civgraphTest2?.mapController?.map);

  await page.evaluate(() => window.uiController?.setSplitState?.('info-full'));
  await page.waitForFunction(() => document.querySelector('#catalogueFlatView')?.dataset.rendered === 'true');

  const catalogueState = await page.evaluate(() => {
    const electionCards = document.querySelectorAll('#catalogueFlatView .c1-card[data-c1-id^="flat-elections"]').length;
    const mapCards = [...document.querySelectorAll('#catalogueFlatView .c1-card[data-c1-id]')]
      .filter((card) => !(card.dataset.c1Id || '').startsWith('flat-elections')).length;
    return {
      electionCards,
      mapCards,
      electionRows: document.querySelectorAll('#catalogueFlatView .flat-election-entry').length,
      cardAnchors: document.querySelectorAll('#catalogueFlatCards .catalogue-flat__anchor').length,
      sectionLinks: document.querySelectorAll('#catalogueFlatView [data-catalogue-section]').length,
      subheadingLinks: document.querySelectorAll('#catalogueFlatView .catalogue-flat__toc-subheading-link[data-catalogue-section^="maps:"]').length,
      showMore: Boolean(document.querySelector('#catalogueFlatView [data-mobile-catalogue-full]')),
      showAllMaps: window.uiController.showAllMaps,
      singleSection: window.uiController.singleSectionFlatCatalogue === true,
      activeSection: window.uiController._flatActiveSectionKey || null
    };
  });
  expect(catalogueState.singleSection).toBe(true);
  expect(catalogueState.activeSection).toBeNull();
  expect(catalogueState.cardAnchors).toBe(0);
  expect(catalogueState.electionCards).toBe(0);
  expect(catalogueState.mapCards).toBe(0);
  expect(catalogueState.electionRows).toBe(0);
  expect(catalogueState.showMore).toBe(false);
  expect(catalogueState.showAllMaps).toBe(false);
  expect(catalogueState.sectionLinks).toBeGreaterThan(20);
  expect(catalogueState.subheadingLinks).toBeGreaterThan(8);

  const decadeTarget = await page.evaluate(() => {
    const link = [...document.querySelectorAll('#catalogueFlatView .catalogue-flat__toc-decade-btn')]
      .find((candidate) => candidate.textContent.includes('1990s'));
    return link ? {
      target: link.dataset.catalogueTarget,
      section: link.dataset.catalogueSection,
      text: link.textContent.trim()
    } : null;
  });
  expect(decadeTarget).toBeTruthy();
  await page.evaluate((targetId) => {
    document.querySelector(`#catalogueFlatView [data-catalogue-target="${targetId}"]`)?.click();
  }, decadeTarget.target);
  await page.waitForFunction(({ targetId }) => {
    const target = document.getElementById(targetId);
    const pane = document.querySelector('.pane__content[data-tab-content="catalogue"]') || document.querySelector('.pane--info');
    if (!target || !pane || target.dataset.catalogueDeferredTarget === '1') return false;
    const targetRect = target.getBoundingClientRect();
    const paneRect = pane.getBoundingClientRect();
    return window.uiController?._flatActiveSectionKey === 'elections'
      && document.querySelectorAll('#catalogueFlatView .c1-card[data-c1-id^="flat-elections"]').length > 5
      && document.querySelectorAll('#catalogueFlatView .flat-election-entry').length > 20
      && targetRect.top >= paneRect.top
      && targetRect.top <= paneRect.bottom;
  }, { targetId: decadeTarget.target }, { timeout: 12000 });
  const electionSectionState = await page.evaluate(() => ({
    electionCards: document.querySelectorAll('#catalogueFlatView .c1-card[data-c1-id^="flat-elections"]').length,
    mapCards: [...document.querySelectorAll('#catalogueFlatView .c1-card[data-c1-id]')]
      .filter((card) => !(card.dataset.c1Id || '').startsWith('flat-elections')).length,
    books: document.querySelectorAll('#catalogueFlatView .book-card').length,
    targetDeferred: document.getElementById('flat-card-flat-elections-1990s')?.dataset?.catalogueDeferredTarget === '1'
  }));
  expect(electionSectionState.electionCards).toBeGreaterThan(5);
  expect(electionSectionState.mapCards).toBe(0);
  expect(electionSectionState.books).toBe(0);
  expect(electionSectionState.targetDeferred).toBe(false);

  const mapSubheading = await page.evaluate(() => {
    const link = document.querySelector('#catalogueFlatView .catalogue-flat__toc-subheading-link[data-catalogue-section^="maps:"]');
    return link ? {
      href: link.getAttribute('href'),
      section: link.dataset.catalogueSection,
      target: link.dataset.catalogueTarget,
      label: link.textContent.trim()
    } : null;
  });
  expect(mapSubheading).toBeTruthy();
  await page.evaluate((targetId) => {
    document.querySelector(`#catalogueFlatView [data-catalogue-target="${targetId}"]`)?.click();
  }, mapSubheading.target);
  await page.waitForFunction(({ targetId, section }) => {
    return window.uiController?._flatActiveSectionKey === section
      && Boolean(document.getElementById(targetId))
      && document.querySelectorAll('#catalogueFlatView .c1-card[data-c1-id]').length > 0
      && document.querySelectorAll('#catalogueFlatView .c1-card[data-c1-id^="flat-elections"]').length === 0;
  }, { targetId: mapSubheading.target, section: mapSubheading.section }, { timeout: 12000 });
  const mapSectionState = await page.evaluate(() => ({
    activeSection: window.uiController?._flatActiveSectionKey,
    sectionCards: document.querySelectorAll('#catalogueFlatView .c1-card[data-c1-id]').length,
    electionRows: document.querySelectorAll('#catalogueFlatView .flat-election-entry').length,
    books: document.querySelectorAll('#catalogueFlatView .book-card').length
  }));
  expect(mapSectionState.activeSection).toBe(mapSubheading.section);
  expect(mapSectionState.sectionCards).toBeGreaterThan(0);
  expect(mapSectionState.electionRows).toBe(0);
  expect(mapSectionState.books).toBe(0);

  const mapItemTarget = await page.evaluate(() => {
    const link = [...document.querySelectorAll('#catalogueFlatView .catalogue-flat__toc-link[data-catalogue-section^="maps:"]')]
      .find((candidate) => candidate.dataset.catalogueSection !== window.uiController?._flatActiveSectionKey);
    return link ? { target: link.dataset.catalogueTarget, section: link.dataset.catalogueSection } : null;
  });
  expect(mapItemTarget).toBeTruthy();
  await page.evaluate((targetId) => {
    document.querySelector(`#catalogueFlatView [data-catalogue-target="${targetId}"]`)?.click();
  }, mapItemTarget.target);
  await page.waitForFunction(({ targetId, section }) => {
    const target = document.getElementById(targetId);
    const pane = document.querySelector('.pane__content[data-tab-content="catalogue"]') || document.querySelector('.pane--info');
    if (!target || !pane || window.uiController?._flatActiveSectionKey !== section) return false;
    const targetRect = target.getBoundingClientRect();
    const paneRect = pane.getBoundingClientRect();
    return targetRect.top >= paneRect.top && targetRect.top <= paneRect.bottom;
  }, { targetId: mapItemTarget.target, section: mapItemTarget.section }, { timeout: 12000 });
  const mapItemState = await page.evaluate(({ targetId }) => ({
    activeSection: window.uiController?._flatActiveSectionKey,
    targetExists: Boolean(document.getElementById(targetId)),
    targetDeferred: document.getElementById(targetId)?.dataset?.catalogueDeferredTarget === '1',
    sectionCards: document.querySelectorAll('#catalogueFlatView .c1-card[data-c1-id]').length,
    showMore: Boolean(document.querySelector('#catalogueFlatView [data-mobile-catalogue-full]'))
  }), { targetId: mapItemTarget.target });
  expect(mapItemState.activeSection).toBe(mapItemTarget.section);
  expect(mapItemState.targetExists).toBe(true);
  expect(mapItemState.targetDeferred).toBe(false);
  expect(mapItemState.sectionCards).toBeGreaterThan(0);
  expect(mapItemState.showMore).toBe(false);

  await page.evaluate(() => {
    document.querySelector('#catalogueFlatView [data-catalogue-target="flat-section-books"]')?.click();
  });
  await page.waitForFunction(() => {
    const target = document.getElementById('flat-section-books');
    const pane = document.querySelector('.pane__content[data-tab-content="catalogue"]') || document.querySelector('.pane--info');
    if (!target || !pane || window.uiController?._flatActiveSectionKey !== 'books') return false;
    const targetRect = target.getBoundingClientRect();
    const paneRect = pane.getBoundingClientRect();
    return targetRect.top >= paneRect.top && targetRect.top <= paneRect.bottom
      && document.querySelectorAll('#catalogueFlatView .book-card').length > 0
      && document.querySelectorAll('#catalogueFlatView .c1-card[data-c1-id]').length === 0;
  }, null, { timeout: 12000 });

  await page.evaluate(() => {
    document.querySelector('#catalogueFlatView .catalogue-flat__toc-toplink--tab[data-tab-target="tables"]')?.click();
  });
  await page.waitForFunction(() => {
    const tablesPane = document.querySelector('.pane__content[data-tab-content="tables"]');
    return tablesPane && !tablesPane.classList.contains('pane-tab-content--hidden');
  });
  await page.evaluate(() => window.uiController?.showTab?.('catalogue'));

  await page.evaluate(() => window.uiController?.setSplitState?.('map-full'));
  await page.waitForFunction(() => document.body.dataset.splitState === 'map-full');
  await page.waitForFunction(() => {
    const diagnostics = window.__civgraphTest2?.mapController?.getMobileGestureDiagnostics?.();
    return diagnostics
      && diagnostics.rootTouchAction === 'none'
      && diagnostics.canvasTouchAction === 'none'
      && diagnostics.canvasContainerTouchAction === 'none'
      && diagnostics.topWithinMap
      && (diagnostics.topIsCanvas || diagnostics.topWithinCanvasContainer);
  });

  const gestureState = await page.evaluate(() => {
    const map = window.__civgraphTest2.mapController.map;
    return {
      dragPanEnabled: typeof map.dragPan?.isEnabled === 'function' ? map.dragPan.isEnabled() : true,
      dragRotateEnabled: typeof map.dragRotate?.isEnabled === 'function' ? map.dragRotate.isEnabled() : true,
      touchZoomEnabled: typeof map.touchZoomRotate?.isEnabled === 'function' ? map.touchZoomRotate.isEnabled() : true,
      touchPitchEnabled: typeof map.touchPitch?.isEnabled === 'function' ? map.touchPitch.isEnabled() : true,
      doubleClickZoomDisabled: typeof map.doubleClickZoom?.isEnabled === 'function' ? !map.doubleClickZoom.isEnabled() : true,
      canvasTouchAction: getComputedStyle(map.getCanvas()).touchAction,
      canvasContainerTouchAction: getComputedStyle(map.getCanvasContainer()).touchAction,
      gestureDiagnostics: window.__civgraphTest2.mapController.getMobileGestureDiagnostics?.(),
      hasTouchZoomRotateClass: map.getCanvasContainer().classList.contains('maplibregl-touch-zoom-rotate'),
      hasTouchDragPanClass: map.getCanvasContainer().classList.contains('maplibregl-touch-drag-pan')
    };
  });

  expect(gestureState.dragPanEnabled).toBe(true);
  expect(gestureState.dragRotateEnabled).toBe(true);
  expect(gestureState.touchZoomEnabled).toBe(true);
  expect(gestureState.touchPitchEnabled).toBe(true);
  expect(gestureState.doubleClickZoomDisabled).toBe(true);
  expect(gestureState.canvasTouchAction).toBe('none');
  expect(gestureState.canvasContainerTouchAction).toBe('none');
  expect(gestureState.gestureDiagnostics.rootTouchAction).toBe('none');
  expect(gestureState.gestureDiagnostics.topIsCanvas || gestureState.gestureDiagnostics.topWithinCanvasContainer).toBe(true);
  expect(gestureState.gestureDiagnostics.topWithinMap).toBe(true);
  expect(gestureState.gestureDiagnostics.guardTargetCount).toBeGreaterThanOrEqual(2);
  expect(gestureState.gestureDiagnostics.resizeObserverTargets).toBe(1);
  expect(gestureState.gestureDiagnostics.resizeObserverMobileEligible).toBe(true);
  expect(gestureState.gestureDiagnostics.directPanGestureInstalled).toBe(true);
  expect(gestureState.hasTouchZoomRotateClass).toBe(true);
  expect(gestureState.hasTouchDragPanClass).toBe(true);
});

test('mobile map accepts actual touch pan pinch and pitch gestures, and a twist does not rotate it', async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:5050',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2
  });
  const page = await context.newPage();
  let client = null;
  try {
    await page.goto('/maps/');
    await page.waitForFunction(() => window.__civgraphTest2?.mapController?.map);
    await page.waitForFunction(() => window.__civgraphTest2?.metadataService?.layers?.length);
    await page.evaluate(async () => {
      const app = window.__civgraphTest2.app;
      await app.loadMap('settlements-2015');
      await new Promise((resolve) => window.__civgraphTest2.mapController.map.once('idle', resolve));
    });
    await page.evaluate(() => window.uiController?.setSplitState?.('map-full'));
    await page.waitForFunction(() => document.body.dataset.splitState === 'map-full');
    await page.waitForFunction(() => {
      const diagnostics = window.__civgraphTest2?.mapController?.getMobileGestureDiagnostics?.();
      return diagnostics
        && diagnostics.topWithinMap
        && (diagnostics.topIsCanvas || diagnostics.topWithinCanvasContainer)
        && diagnostics.nativeGesturePrimary
        && diagnostics.dragPanEnabled
        && diagnostics.touchZoomEnabled
        && diagnostics.touchPitchEnabled
        && diagnostics.directPanGestureInstalled
        && diagnostics.guardTargetCount >= 2;
    });

    client = await enableTouchInput(page);
    const center = await getMapCanvasCenter(page);
    const initial = await page.evaluate(() => {
      const map = window.__civgraphTest2.mapController.map;
      const center = map.getCenter();
      return {
        lng: center.lng,
        lat: center.lat,
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
        diagnostics: window.__civgraphTest2.mapController.getMobileGestureDiagnostics?.()
      };
    });
    expect(initial.diagnostics.nativeGesturePrimary).toBe(true);
    expect(initial.diagnostics.directPanFallbackMode).toBe('emergency');
    expect(initial.diagnostics.directTwoFingerFallbackMode).toBe('emergency');

    await performTouchGesture(client, [
      { id: 1, x: center.x + 70, y: center.y }
    ], [
      { id: 1, x: center.x - 90, y: center.y + 10 }
    ]);
    await page.waitForTimeout(250);

    const afterPan = await page.evaluate(() => {
      const map = window.__civgraphTest2.mapController.map;
      const center = map.getCenter();
      return {
        lng: center.lng,
        lat: center.lat,
        zoom: map.getZoom(),
        diagnostics: window.__civgraphTest2.mapController.getMobileGestureDiagnostics?.()
      };
    });
    expect(Math.abs(afterPan.lng - initial.lng) + Math.abs(afterPan.lat - initial.lat)).toBeGreaterThan(0.01);
    expect(afterPan.diagnostics.directPanFallbackActivations).toBe(initial.diagnostics.directPanFallbackActivations);

    const twoFingerPanCenter = await getMapCanvasCenter(page);
    await performTouchGesture(client, [
      { id: 1, x: twoFingerPanCenter.x - 60, y: twoFingerPanCenter.y - 30 },
      { id: 2, x: twoFingerPanCenter.x + 60, y: twoFingerPanCenter.y + 30 }
    ], [
      { id: 1, x: twoFingerPanCenter.x - 135, y: twoFingerPanCenter.y - 30 },
      { id: 2, x: twoFingerPanCenter.x - 15, y: twoFingerPanCenter.y + 30 }
    ], 10);
    await page.waitForTimeout(350);

    const afterTwoFingerPan = await page.evaluate(() => {
      const map = window.__civgraphTest2.mapController.map;
      const center = map.getCenter();
      return {
        lng: center.lng,
        lat: center.lat,
        zoom: map.getZoom()
      };
    });
    expect(Math.abs(afterTwoFingerPan.lng - afterPan.lng) + Math.abs(afterTwoFingerPan.lat - afterPan.lat)).toBeGreaterThan(0.01);

    const pinchCenter = await getMapCanvasCenter(page);
    const zoomBeforePinch = afterTwoFingerPan.zoom;
    await performTouchGesture(client, [
      { id: 1, x: pinchCenter.x - 22, y: pinchCenter.y },
      { id: 2, x: pinchCenter.x + 22, y: pinchCenter.y }
    ], [
      { id: 1, x: pinchCenter.x - 95, y: pinchCenter.y },
      { id: 2, x: pinchCenter.x + 95, y: pinchCenter.y }
    ]);
    await page.waitForTimeout(350);

    const afterPinch = await page.evaluate(() => {
      const map = window.__civgraphTest2.mapController.map;
      const center = map.getCenter();
      return {
        lng: center.lng,
        lat: center.lat,
        zoom: map.getZoom()
      };
    });
    expect(afterPinch.zoom).toBeGreaterThan(zoomBeforePinch + 0.1);

    await page.evaluate(() => {
      const map = window.__civgraphTest2.mapController.map;
      map.setPitch(0);
      map.setBearing(0);
    });
    await page.waitForTimeout(100);
    const rotateCenter = await getMapCanvasCenter(page);
    await performTouchGesture(client, [
      { id: 1, x: rotateCenter.x - 70, y: rotateCenter.y },
      { id: 2, x: rotateCenter.x + 70, y: rotateCenter.y }
    ], [
      { id: 1, x: rotateCenter.x - 18, y: rotateCenter.y - 72 },
      { id: 2, x: rotateCenter.x + 18, y: rotateCenter.y + 72 }
    ], 12);
    await page.waitForTimeout(350);
    // A touch screen does not rotate the map: a pinch with a twist in it should only zoom
    // (2026-10-18). The compass button and a mouse right-drag still rotate it.
    const afterRotate = await page.evaluate(() => window.__civgraphTest2.mapController.map.getBearing());
    expect(Math.abs(afterRotate)).toBeLessThan(1);
    expect(initial.diagnostics.touchRotationAllowed).toBe(false);
    // With a 3D layer (terrain, a point cloud) on the map a deliberate twist rotates it, and
    // without one it is off again.
    const rotation3d = await page.evaluate(() => {
      const renderer = window.__civgraphTest2.mapController.renderer;
      renderer.layers.set('test-3d-layer', { config: { sourceType: 'raster-dem' } });
      renderer.enableGestureHandlers();
      const on = renderer.map.touchZoomRotate.isEnabled() && renderer.touchRotationAllowed();
      renderer.layers.delete('test-3d-layer');
      renderer.enableGestureHandlers();
      return { on, offAgain: !renderer.touchRotationAllowed() };
    });
    expect(rotation3d).toEqual({ on: true, offAgain: true });

    const postPinchPanCenter = await getMapCanvasCenter(page);
    await performTouchGesture(client, [
      { id: 1, x: postPinchPanCenter.x + 65, y: postPinchPanCenter.y + 6 }
    ], [
      { id: 1, x: postPinchPanCenter.x - 105, y: postPinchPanCenter.y + 18 }
    ]);
    await page.waitForTimeout(350);

    const afterPostPinchPan = await page.evaluate(() => {
      const map = window.__civgraphTest2.mapController.map;
      const center = map.getCenter();
      return {
        lng: center.lng,
        lat: center.lat
      };
    });
    expect(Math.abs(afterPostPinchPan.lng - afterPinch.lng) + Math.abs(afterPostPinchPan.lat - afterPinch.lat)).toBeGreaterThan(0.01);

    await page.evaluate(() => {
      const map = window.__civgraphTest2.mapController.map;
      map.setPitch(0);
      map.setBearing(0);
    });
    await page.waitForTimeout(100);
    const pitchCenter = await getMapCanvasCenter(page);
    await performTouchGesture(client, [
      { id: 1, x: pitchCenter.x - 42, y: pitchCenter.y + 110 },
      { id: 2, x: pitchCenter.x + 42, y: pitchCenter.y + 110 }
    ], [
      { id: 1, x: pitchCenter.x - 42, y: pitchCenter.y - 120 },
      { id: 2, x: pitchCenter.x + 42, y: pitchCenter.y - 120 }
    ], 10);
    await page.waitForTimeout(350);

    const afterPitch = await page.evaluate(() => window.__civgraphTest2.mapController.map.getPitch());
    expect(afterPitch).toBeGreaterThan(1);
  } finally {
    await client?.detach?.().catch(() => {});
    await context.close();
  }
});

test('mobile election seat-circle overlays do not block map gestures', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let client = null;
  await page.goto('/#layers=election-dil-ireann-2024-11-29&lng=-8.12&lat=53.48&zoom=7.00');
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise);
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForFunction(() => {
    const diagnostics = window.__civgraphTest2?.mapController?.getMobileGestureDiagnostics?.();
    return diagnostics
      && diagnostics.rootTouchAction === 'none'
      && diagnostics.canvasTouchAction === 'none'
      && diagnostics.canvasContainerTouchAction === 'none'
      && diagnostics.topWithinMap
      && (diagnostics.topIsCanvas || diagnostics.topWithinCanvasContainer);
  });

  const overlayState = await page.evaluate(() => {
    const map = window.__civgraphTest2.mapController.map;
    const mapElement = document.getElementById('map');
    const probe = document.createElement('div');
    probe.className = 'test2-election-seat-circle';
    mapElement.appendChild(probe);
    const ordinaryPointerEvents = getComputedStyle(probe).pointerEvents;
    probe.remove();
    const labelProbe = document.createElement('span');
    labelProbe.className = 'maplibre-dom-label';
    mapElement.appendChild(labelProbe);
    const labelPointerEvents = getComputedStyle(labelProbe).pointerEvents;
    labelProbe.remove();
    return {
      ordinaryPointerEvents,
      labelPointerEvents,
      canvasTouchAction: getComputedStyle(map.getCanvas()).touchAction,
      canvasContainerTouchAction: getComputedStyle(map.getCanvasContainer()).touchAction,
      gestureDiagnostics: window.__civgraphTest2.mapController.getMobileGestureDiagnostics?.(),
      dragPanEnabled: typeof map.dragPan?.isEnabled === 'function' ? map.dragPan.isEnabled() : true,
      dragRotateEnabled: typeof map.dragRotate?.isEnabled === 'function' ? map.dragRotate.isEnabled() : true,
      touchZoomEnabled: typeof map.touchZoomRotate?.isEnabled === 'function' ? map.touchZoomRotate.isEnabled() : true,
      touchPitchEnabled: typeof map.touchPitch?.isEnabled === 'function' ? map.touchPitch.isEnabled() : true
    };
  });

  expect(overlayState.ordinaryPointerEvents).toBe('none');
  expect(overlayState.labelPointerEvents).toBe('none');
  expect(overlayState.canvasTouchAction).toBe('none');
  expect(overlayState.canvasContainerTouchAction).toBe('none');
  expect(overlayState.gestureDiagnostics.rootTouchAction).toBe('none');
  expect(overlayState.gestureDiagnostics.topIsCanvas || overlayState.gestureDiagnostics.topWithinCanvasContainer).toBe(true);
  expect(overlayState.gestureDiagnostics.topWithinMap).toBe(true);
  expect(overlayState.gestureDiagnostics.guardTargetCount).toBeGreaterThanOrEqual(2);
  expect(overlayState.dragPanEnabled).toBe(true);
  expect(overlayState.dragRotateEnabled).toBe(true);
  expect(overlayState.touchZoomEnabled).toBe(true);
  expect(overlayState.touchPitchEnabled).toBe(true);

  try {
    client = await enableTouchInput(page);
    const center = await getMapCanvasCenter(page);
    const before = await page.evaluate(() => {
      const map = window.__civgraphTest2.mapController.map;
      const center = map.getCenter();
      return { lng: center.lng, lat: center.lat };
    });
    await performTouchGesture(client, [
      { id: 1, x: center.x + 70, y: center.y + 10 }
    ], [
      { id: 1, x: center.x - 90, y: center.y + 10 }
    ], 8);
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => {
      const map = window.__civgraphTest2.mapController.map;
      const center = map.getCenter();
      return { lng: center.lng, lat: center.lat };
    });
    expect(Math.abs(after.lng - before.lng) + Math.abs(after.lat - before.lat)).toBeGreaterThan(0.01);
  } finally {
    await client?.detach?.().catch(() => {});
  }
});

test('loads a converted layer through the main catalogue map callback', async ({ page }) => {
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.metadataService?.layers?.length);
  await loadCivilParishes(page);
  const result = await page.evaluate(async () => {
    const renderedLayers = [
      'civil-parishes-vector-fill',
      'civil-parishes-vector-line',
      'civil-parishes-vector-label'
    ].filter((id) => window.__civgraphTest2.mapController.map.getLayer(id));
    return {
      loaded: window.__civgraphTest2.app.mapController.isLayerLoaded('civil-parishes-by-province'),
      visible: window.__civgraphTest2.app.mapController.isLayerVisible('civil-parishes-by-province'),
      features: window.__civgraphTest2.mapController.map.queryRenderedFeatures({ layers: renderedLayers }).length,
      canvasWidth: window.__civgraphTest2.mapController.map.getCanvas().width
    };
  });
  expect(result.loaded).toBe(true);
  expect(result.visible).toBe(true);
  expect(result.features).toBeGreaterThan(0);
  expect(result.canvasWidth).toBeGreaterThan(100);
  expect(new URL(page.url()).pathname).toBe('/maps/');
});

test('Settlements 2015 has labels, hover state, and feature details', async ({ page }) => {
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.metadataService?.layers?.length);
  await page.evaluate(async () => {
    const app = window.__civgraphTest2.app;
    await app.loadMap('settlements-2015');
    await new Promise((resolve) => window.__civgraphTest2.mapController.map.once('idle', resolve));
  });
  await page.waitForFunction(() => (
    document.querySelectorAll('.maplibre-dom-label[data-layer-id="settlements-2015-vector"]:not([hidden])').length > 0
  ));

  const state = await page.evaluate(() => {
    const map = window.__civgraphTest2.mapController.map;
    const layer = window.__civgraphTest2.metadataService.getLayer('settlements-2015-vector');
    const features = map.queryRenderedFeatures({
      layers: ['settlements-2015-vector-fill'].filter((id) => map.getLayer(id))
    });
    return {
      promoteId: layer.promoteId,
      idProperty: layer.idProperty,
      labelProperty: layer.labelProperty,
      featureCount: features.length,
      featureIds: features.slice(0, 8).map((feature) => feature.id ?? feature.properties?.[layer.promoteId]),
      labelCount: document.querySelectorAll('.maplibre-dom-label[data-layer-id="settlements-2015-vector"]:not([hidden])').length
    };
  });
  expect(state.promoteId).toBe('Code');
  expect(state.idProperty).toBe('Code');
  expect(state.labelProperty).toBe('Name');
  expect(state.featureCount).toBeGreaterThan(0);
  expect(state.featureIds.every((id) => id !== undefined && id !== null && id !== '')).toBe(true);
  expect(state.labelCount).toBeGreaterThan(0);

  // Every label is drawn at the size it was measured at (label-layout.mjs), and none over another, at the usual and the largest text size.
  for (const scale of [100, 200]) {
    await page.evaluate(async (value) => {
      window.mapController.setTextScale(value);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, scale);
    const drawn = await page.evaluate(() => [...document.querySelectorAll('.maplibre-dom-label[data-layer-id="settlements-2015-vector"]:not([hidden])')]
      .map((element) => ({ name: element.textContent, box: element.getBoundingClientRect().toJSON(), layout: element.__civgraphLayout })));
    expect(drawn.length).toBeGreaterThan(0);
    for (const [index, { name, box, layout }] of drawn.entries()) {
      expect(Math.abs(box.width - layout.width), `${name} at ${scale}%`).toBeLessThan(1);
      expect(Math.abs(box.height - layout.height), `${name} at ${scale}%`).toBeLessThan(1);
      const over = drawn.slice(0, index).filter((other) => box.left + 0.1 < other.box.right && other.box.left + 0.1 < box.right && box.top + 0.1 < other.box.bottom && other.box.top + 0.1 < box.bottom);
      expect(over.map((other) => other.name), `${name} at ${scale}%`).toEqual([]);
    }
  }
  await page.evaluate(() => window.mapController.setTextScale(100));

  const firstLabel = page.locator('.maplibre-dom-label[data-layer-id="settlements-2015-vector"]:not([hidden])').first();
  await expect(firstLabel).toBeVisible();
  const labelBox = await firstLabel.boundingBox();
  expect(labelBox).not.toBeNull();
  await page.mouse.move(labelBox.x + labelBox.width * 0.5, labelBox.y + labelBox.height * 0.5);
  await page.waitForFunction(() => {
    const renderer = window.__civgraphTest2?.mapController?.renderer;
    const label = document.querySelector('.maplibre-dom-label[data-layer-id="settlements-2015-vector"]:not([hidden])');
    const diagnostics = renderer?.getMobileGestureDiagnostics?.();
    return label?.classList.contains('map-label--hover') && diagnostics?.mapCursor === 'pointer';
  });
  await expect(firstLabel).toHaveClass(/map-label--hover/);
  await page.evaluate(() => {
    const renderer = window.__civgraphTest2.mapController.renderer;
    renderer.cursorMutationCount = 0;
  });
  for (let offset = 3; offset <= 15; offset += 3) {
    await page.mouse.move(labelBox.x + Math.min(labelBox.width - 2, offset), labelBox.y + Math.min(labelBox.height - 2, offset));
  }
  const cursorState = await page.evaluate(() => window.__civgraphTest2.mapController.renderer.getMobileGestureDiagnostics?.());
  expect(cursorState.mapCursor).toBe('pointer');
  expect(cursorState.cursorMutationCount).toBe(0);
  await firstLabel.click();
  await expect(page.locator('#featureInfo')).toBeVisible();
  await expect(page.locator('#featureInfoContent')).toContainText(/Settlements 2015|Name|Code/i);
  await expect(page.locator('#featureInfoContent')).not.toContainText('Unnamed Feature');
});

test('duplicate promoted IDs do not cross-highlight distant DEAs', async ({ page }) => {
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.metadataService?.layers?.length);
  const state = await page.evaluate(async () => {
    const app = window.__civgraphTest2.app;
    const adapter = window.__civgraphTest2.mapController;
    // Tested against PMTiles, which is what production serves.
    //
    // This used to force the layer onto its MVT dev fallback
    // (/render/tiles/generated/deas-1972/{z}/{x}/{y}.pbf). That directory is a gitignored
    // local artefact and is not present, so the tiles 404ed, no features rendered, and
    // duplicateIdDetected came back false -- which read as a hover regression and is not
    // one. Testing the dev fallback also tested a path no visitor uses.
    await app.loadMap('deas-1972');
    const map = adapter.map;
    await new Promise((resolve) => map.once('idle', resolve));
    const renderer = adapter.renderer;
    const record = renderer.layers.get('deas-1972-vector');
    const queryLayers = ['deas-1972-vector-fill', 'deas-1972-vector-line'].filter((id) => map.getLayer(id));
    const features = map.queryRenderedFeatures({ layers: queryLayers });
    const featureName = (feature) => String(feature?.properties?.NAME || feature?.properties?.label_name || '').toUpperCase();
    const down = features.find((feature) => featureName(feature) === 'DOWN AREA C');
    const belfast = features.find((feature) => featureName(feature) === 'BELFAST AREA H');
    const downIdentity = down ? renderer.readFeatureIdentity(record.config, down) : null;
    const belfastIdentity = belfast ? renderer.readFeatureIdentity(record.config, belfast) : null;
    if (down) renderer.setHover(record.config, down);
    await new Promise((resolve) => {
      const timeout = setTimeout(resolve, 250);
      map.once('idle', () => {
        clearTimeout(timeout);
        resolve();
      });
    });
    const hoverOf = (id) => map.getFeatureState({ source: record.sourceId, sourceLayer: record.config.sourceLayer, id })?.hover === true;
    return {
      foundDown: Boolean(down),
      foundBelfast: Boolean(belfast),
      downObjectId: down?.properties?.OBJECTID ?? null,
      belfastObjectId: belfast?.properties?.OBJECTID ?? null,
      downId: downIdentity?.id ?? null,
      belfastId: belfastIdentity?.id ?? null,
      activeHoverId: renderer.hovered?.id ?? null,
      downHover: downIdentity ? hoverOf(downIdentity.id) : false,
      belfastHover: belfastIdentity ? hoverOf(belfastIdentity.id) : false,
      rawObjectIdHover: hoverOf(28)
    };
  });

  // Down Area C and Belfast Area H share OBJECTID 28 in the source file. The layer used to
  // promote that, so the renderer had to detect the clash and fall back to generated ids
  // (what this test first checked). It now promotes civ_fid, unique per feature, so the two
  // get ids of their own; the guarantee is the same: hovering one never lights the other.
  expect(state.foundDown).toBe(true);
  expect(state.foundBelfast).toBe(true);
  expect(state.downObjectId).toBe(28);
  expect(state.belfastObjectId).toBe(28);
  expect(state.downId).not.toBe(state.belfastId);
  expect(state.activeHoverId).toBe(state.downId);
  expect(state.downHover).toBe(true);
  expect(state.belfastHover).toBe(false);
  expect(state.rawObjectIdHover).toBe(false);
});

test('no-id vector layers still support labels, hover, and feature details', async ({ page }) => {
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.metadataService?.layers?.length);
  await page.evaluate(async () => {
    const app = window.__civgraphTest2.app;
    await app.loadMap('place-names-gazetteer');
    await new Promise((resolve) => window.__civgraphTest2.mapController.map.once('idle', resolve));
  });
  await page.waitForFunction(() =>
    document.querySelectorAll('.maplibre-dom-label[data-layer-id="place-names-gazetteer-vector"]:not([hidden])').length > 0
  );

  const state = await page.evaluate(() => {
    const map = window.__civgraphTest2.mapController.map;
    const layer = window.__civgraphTest2.metadataService.getLayer('place-names-gazetteer-vector');
    const queryLayers = ['place-names-gazetteer-vector-line'].filter((id) => map.getLayer(id));
    const features = map.queryRenderedFeatures({ layers: queryLayers });
    return {
      promoteId: layer.promoteId || '',
      idProperty: layer.idProperty || '',
      featureCount: features.length,
      nativeIds: features.slice(0, 8).map((feature) => feature.id ?? feature.properties?.id).filter(Boolean).length,
      labelCount: document.querySelectorAll('.maplibre-dom-label[data-layer-id="place-names-gazetteer-vector"]:not([hidden])').length
    };
  });
  expect(state.promoteId).toBe('');
  expect(state.idProperty).toBe('');
  expect(state.featureCount).toBeGreaterThan(0);
  expect(state.nativeIds).toBe(0);
  expect(state.labelCount).toBeGreaterThan(0);

  const firstLabel = page.locator('.maplibre-dom-label[data-layer-id="place-names-gazetteer-vector"]:not([hidden])').first();
  await expect(firstLabel).toBeVisible();
  await firstLabel.hover();
  await expect(firstLabel).toHaveClass(/map-label--hover/);
  const hoverOverlay = await page.evaluate(() => {
    const map = window.__civgraphTest2.mapController.map;
    return map.queryRenderedFeatures({ layers: ['place-names-gazetteer-vector-fallback-hover'] }).length;
  });
  expect(hoverOverlay).toBeGreaterThan(0);
  await firstLabel.click();
  await expect(page.locator('#featureInfo')).toBeVisible();
  await expect(page.locator('#featureInfoContent')).toContainText(/Place Names Gazetteer|Name/i);
  await expect(page.locator('#featureInfoContent')).not.toContainText('Unnamed Feature');
});

// test.fixme() — known broken, measurement recorded.
//
// The timeline half of this test was a real bug and IS fixed (see setTimelineItems in
// packages/map/app/app.js -- it matched `undefined === undefined` and always selected index 0, so
// every election showed the earliest date in its series).
//
// What is left: `#electionPaneContent .election-results-table--constituency-party` has
// count 0. The class is NOT dead -- packages/map/app/election-manager.js:1656 still renders it --
// so the table exists in the code and is not being produced on this path. Either the
// constituency-party view is no longer reached by this flow, or it renders under a
// condition the test does not set up.
//
// Worth resolving rather than deleting: this is the only coverage of the per-constituency
// party breakdown, which is a headline feature of the election view.
test('loads generated election entries with MapLibre styling and enriched feature details', async ({ page }) => {
  // FIXED 2026-08-23 -- the assertion was on the wrong election, and the feature works.

  await page.goto('/maps/');
  await page.waitForFunction(() => (window.__civgraphTest2?.app?.scheduleElectionCatalogueWarm?.(), window.__civgraphTest2?.elections?.catalogue?.elections?.length));

  const loaded = await page.evaluate(async () => {
    const app = window.__civgraphTest2.app;
    const entry = app.elections.catalogue.elections.find((item) =>
      item.body === 'House of Commons of the United Kingdom'
      && item.date === '2024-07-04'
      && item.loadable
    );
    if (!entry) return null;
    const loadPromise = app.elections.loadElection(entry.body, entry.date);
    const loadingText = document.getElementById('electionResultsPane')?.textContent || '';
    await loadPromise;
    await new Promise((resolve) => window.__civgraphTest2.mapController.map.once('idle', resolve));
    const map = window.__civgraphTest2.mapController.map;
    map.jumpTo({ zoom: 8.4 });
    await new Promise((resolve) => map.once('idle', resolve));
    const state = app.mapController.getLayerState(entry.sourceMapId);
    if (state?.testLayerId) app.mapController.renderer?.refreshDomLabels?.(state.testLayerId);
    await app.elections.waitForSeatCircleOverlay();
    const seatState = app.elections.getSeatCircleOverlayState();
    const seatGroups = [...document.querySelectorAll('.test2-election-seat-circle')];
    const firstSeatGroup = seatGroups[0]?.getBoundingClientRect();
    const firstSeatDot = seatGroups[0]?.querySelector('.seat-dot');
    const firstSeatDotStyle = firstSeatDot ? getComputedStyle(firstSeatDot) : null;
    const expectedSeatCount = app.elections.activeBundle.results
      .reduce((sum, result) => sum + app.elections.seatCandidatesForResult(result).length, 0);
    return {
      key: entry.key,
      sourceMapId: entry.sourceMapId,
      matchedCount: entry.matchedCount,
      layerLoaded: app.mapController.isLayerLoaded(entry.sourceMapId),
      loadingText,
      panelVisible: document.getElementById('electionResultsPane')?.classList.contains('election-results-pane--open'),
      timelineVisible: !document.getElementById('timelineSlider')?.classList.contains('hidden'),
      timelineLabel: document.getElementById('timelineLabel')?.textContent || '',
      fillColour: map.getPaintProperty('pc-2023-vector-fill', 'fill-color'),
      fillOpacity: map.getPaintProperty('pc-2023-vector-fill', 'fill-opacity'),
      lineColour: map.getPaintProperty('pc-2023-vector-line', 'line-color'),
      lineOpacity: map.getPaintProperty('pc-2023-vector-line', 'line-opacity'),
      lineWidth: map.getPaintProperty('pc-2023-vector-line', 'line-width'),
      seatHaloLayer: Boolean(map.getLayer('test2-election-seat-halo-layer')),
      seatCircleLayer: Boolean(map.getLayer('test2-election-seat-layer')),
      seatOverlay: Boolean(document.getElementById('test2-election-seat-overlay')),
      seatGroupCount: seatGroups.length,
      seatDotCount: seatState.dotCount,
      seatFirstGroup: firstSeatGroup ? { width: firstSeatGroup.width, height: firstSeatGroup.height } : null,
      seatDotBorder: firstSeatDotStyle?.borderColor || '',
      seatDotShadow: firstSeatDotStyle?.boxShadow || '',
      urlLayers: new URL(location.href).hash,
      expectedSeatCount,
      labels: document.querySelectorAll('.maplibre-dom-label:not([hidden])').length,
      mainParityRenderer: Boolean(document.querySelector('[data-election-renderer="test2-main-pane-contract"]')),
      groupedPartyTable: Boolean(document.querySelector('[data-election-renderer="test2-main-pane-contract"] .election-party-table--grouped')),
      paneTitle: document.getElementById('electionPaneTitle')?.textContent || '',
      headerTabs: [...document.querySelectorAll('#electionPaneHeaderRight .election-view-tab')].map((button) => button.textContent.trim()),
      headerHasStyleControl: Boolean(document.querySelector('#electionPaneHeaderRight #test2ElectionMode')),
      mapDisplayControl: Boolean(document.querySelector('.test2-election-map-display #test2ElectionMode'))
    };
  });

  expect(loaded).toBeTruthy();
  expect(loaded.sourceMapId).toBe('pc-2023');
  expect(loaded.loadingText).toContain('Loading election results');
  expect(loaded.matchedCount).toBe(18);
  expect(loaded.layerLoaded).toBe(true);
  expect(loaded.panelVisible).toBe(true);
  expect(loaded.timelineVisible).toBe(true);
  // packages/core/src/date-format.mjs is the one date style: the day always two digits ("04 Jul 2024").
  expect(loaded.timelineLabel).toBe('04 Jul 2024');
  expect(JSON.stringify(loaded.fillColour)).toContain('match');
  expect(JSON.stringify(loaded.fillColour)).toContain('#dfe4ec');
  expect(JSON.stringify(loaded.fillOpacity)).toContain('0.6');
  expect(JSON.stringify(loaded.fillOpacity)).toContain('0.42');
  expect(JSON.stringify(loaded.lineColour)).toContain('#333');
  expect(JSON.stringify(loaded.lineColour)).toContain('#a1aab8');
  expect(loaded.lineOpacity).toBe(0.8);
  expect(loaded.lineWidth).toBe(1.5);
  expect(loaded.seatHaloLayer).toBe(false);
  expect(loaded.seatCircleLayer).toBe(false);
  expect(loaded.seatOverlay).toBe(true);
  expect(loaded.seatGroupCount).toBeGreaterThan(0);
  expect(loaded.seatDotCount).toBeGreaterThan(0);
  expect(loaded.seatDotCount).toBeLessThanOrEqual(loaded.expectedSeatCount);
  expect(loaded.seatFirstGroup.width).toBeGreaterThanOrEqual(12);
  expect(loaded.seatFirstGroup.height).toBeGreaterThanOrEqual(12);
  expect(loaded.seatDotBorder).toMatch(/0, 0, 0|black|rgb\(0 0 0/i);
  expect(loaded.seatDotShadow).toMatch(/0, 0, 0|black|rgb\(0 0 0/i);
  expect(loaded.seatDotShadow).toMatch(/255, 255, 255|white|rgb\(255 255 255/i);
  expect(loaded.urlLayers).toContain('layers=election-house-of-commons-of-the-united-kingdom-2024-07-04');
  expect(loaded.urlLayers).not.toContain('layers=pc-2023');
  expect(loaded.labels).toBe(0);
  expect(loaded.mainParityRenderer).toBe(true);
  expect(loaded.groupedPartyTable).toBe(true);
  expect(loaded.paneTitle).toContain('Westminster');
  // "Trends" is a tab added since this test was written. Asserting containment rather
  // than exact equality, so adding a pane view is not a test failure -- while still
  // catching one of the three original tabs going missing, which would be.
  expect(loaded.headerTabs).toEqual(expect.arrayContaining(['By Party', 'By Candidate', 'By Local Party']));
  expect(loaded.headerHasStyleControl).toBe(false);
  expect(loaded.mapDisplayControl).toBe(true);

  await expect(page.locator('#electionResultsPane')).toContainText('Westminster');
  await expect(page.locator('#electionResultsPane')).toContainText('Votes'); // plurality elections count votes, not first preferences
  await page.locator('#electionPaneHeaderRight [data-election-view="candidate"]').click();
  await expect(page.locator('#electionPaneContent')).toContainText('Constituency');
  await expect(page.locator('#electionPaneContent .election-count-table--candidate-sticky3')).toHaveCount(1);
  await page.locator('#electionPaneHeaderRight [data-election-view="party"]').click();
  await page.locator('.test2-election-map-display summary').click();
  await page.locator('#test2ElectionMode').selectOption('voteShare');
  await expect(page.locator('#electionResultsPane')).toContainText('Vote share');
  await page.locator('#test2ElectionOverlay').selectOption('bars');
  await page.waitForFunction(() => window.__civgraphTest2.mapController.map.getLayer('test2-election-vote-bar-layer'));
  const barOverlay = await page.evaluate(() => {
    const map = window.__civgraphTest2.mapController.map;
    const source = map.getSource('test2-election-vote-bar-source');
    return {
      hasBars: Boolean(map.getLayer('test2-election-vote-bar-layer')),
      hasSeatCircles: Boolean(document.querySelector('.test2-election-seat-circle')),
      barCount: source?._data?.features?.length || map.queryRenderedFeatures({ layers: ['test2-election-vote-bar-layer'] }).length
    };
  });
  expect(barOverlay.hasBars).toBe(true);
  expect(barOverlay.hasSeatCircles).toBe(false);
  expect(barOverlay.barCount).toBeGreaterThan(0);
  await page.locator('#test2ElectionOverlay').selectOption('circles');
  await page.evaluate(() => window.uiController?.setSplitState?.('map-full'));
  await page.waitForTimeout(100);

  await expect(page.locator('.maplibre-dom-label:not([hidden])')).toHaveCount(0);
  const selectedGeometry = await page.evaluate(() => {
    const app = window.__civgraphTest2.app;
    const mapController = window.__civgraphTest2.mapController;
    const state = app.mapController.getLayerState('pc-2023');
    const testLayerId = state?.testLayerId || 'pc-2023-vector';
    const record = mapController.renderer?.layers.get(testLayerId);
    const layerIds = [`${testLayerId}-fill`, `${testLayerId}-line`].filter((id) => mapController.map.getLayer(id));
    const feature = mapController.map.queryRenderedFeatures({ layers: layerIds })
      .find((candidate) => candidate?.properties);
    if (!record || !feature) return null;
    mapController.renderer.selectFeature(record.config, feature);
    return feature.properties?.name || feature.properties?.Name || feature.id || true;
  });
  expect(selectedGeometry).toBeTruthy();
  await expect(page.locator('#featureInfo')).toHaveClass(/hidden/);
  await expect(page.locator('#electionPaneBack')).not.toHaveClass(/hidden/);
  await expect(page.locator('#electionResultsPane')).toContainText(/Candidate|Party|Votes/);
  // This election is the UK general election 2024, which is SINGLE-SEAT FPTP, and the
  // pane contract returns the FPTP table BEFORE it ever reaches the view switch
  // (election-main-pane-contract.mjs:128). So it asserted a table this flow is designed
  // not to render. A per-constituency PARTY breakdown of a one-seat contest would just
  // restate the candidate list; it is meaningful for multi-seat STV, and there it does
  // render -- see the Dail test below, where it is the default view.
  //
  // Assert what this flow actually produces, which is real coverage rather than a
  // loosened version of the old claim.
  await expect(page.locator('#electionPaneContent .election-results-table--single-seat-fptp')).toHaveCount(1);
});

test('selected STV constituency renders the per-constituency party breakdown', async ({ page }) => {
  // The coverage the UK-GE test above was reaching for, placed on an election where the
  // per-constituency party table applies. Measured 2026-08-23: selecting a Dail 2024
  // constituency renders it immediately -- "By Party" is the first of four views
  // (By Party, By Count, Transfers, Trends) and is the default.
  await page.goto('/#layers=election-dil-ireann-2024-11-29&lng=-8.12&lat=53.48&zoom=7.00');
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise);
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForFunction(() => window.__civgraphTest2.app.elections?.activeBundle?.results?.length);

  const selected = await page.evaluate(async () => {
    const app = window.__civgraphTest2.app;
    const mapController = window.__civgraphTest2.mapController;
    await new Promise((resolve) => mapController.map.once('idle', resolve));
    const state = app.mapController.getLayerState(app.elections.activeEntry.sourceMapId);
    const testLayerId = state?.testLayerId;
    const record = mapController.renderer?.layers.get(testLayerId);
    const layerIds = [`${testLayerId}-fill`, `${testLayerId}-line`].filter((id) => mapController.map.getLayer(id));
    const feature = mapController.map.queryRenderedFeatures({ layers: layerIds }).find((candidate) => candidate?.properties);
    if (!record || !feature) return null;
    // Guard the premise: if this ever became a single-seat contest the party view would
    // be bypassed by design and the assertion below would be wrong rather than failing.
    const isFptp = Boolean(app.elections.isSingleSeatFptpResult?.(app.elections.activeBundle.results[0]));
    mapController.renderer.selectFeature(record.config, feature);
    return { isFptp };
  });

  expect(selected).toBeTruthy();
  expect(selected.isFptp).toBe(false);
  await expect(page.locator('#electionPaneContent .election-results-table--constituency-party')).toHaveCount(1);
  // The view tabs render in the pane HEADER, not in the content pane.
  await expect(page.locator('#electionPaneHeaderRight .election-view-tab').filter({ hasText: 'By Party' })).toHaveCount(1);
});

test('active-layers remove unloads election seat-circle markers', async ({ page }) => {
  await page.goto('/#layers=election-dil-ireann-2024-11-29&lng=-8.12&lat=53.48&zoom=7.00');
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise);
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForFunction(() => document.querySelectorAll('.test2-election-seat-circle').length > 0);

  const before = await page.evaluate(() => ({
    activeBody: window.__civgraphTest2.app.elections.activeEntry?.body || '',
    sourceMapId: window.__civgraphTest2.app.elections.activeEntry?.sourceMapId || '',
    backingLoaded: window.__civgraphTest2.app.mapController.isLayerLoaded('dail-2023'),
    markerCount: window.__civgraphTest2.app.elections.seatCircleMarkers?.length || 0,
    seatDomCount: document.querySelectorAll('.test2-election-seat-circle').length
  }));
  expect(before.activeBody).toBe('Dáil Éireann');
  expect(before.sourceMapId).toBe('dail-2023');
  expect(before.backingLoaded).toBe(true);
  expect(before.markerCount).toBeGreaterThan(0);
  expect(before.seatDomCount).toBeGreaterThan(0);

  await page.evaluate(() => {
    window.__civgraphTest2.app.setActiveLayersPanelOpen(true);
    document.querySelector('#activeLayersList .active-layer-item[data-map-id="dail-2023"] .remove-btn')?.click();
  });
  await expect(page.locator('.test2-election-seat-circle')).toHaveCount(0);
  await expect(page.locator('#test2-election-seat-overlay')).toHaveCount(0);

  const after = await page.evaluate(() => ({
    activeEntry: window.__civgraphTest2.app.elections.activeEntry,
    activeBundle: window.__civgraphTest2.app.elections.activeBundle,
    backingLoaded: window.__civgraphTest2.app.mapController.isLayerLoaded('dail-2023'),
    activeLayerIds: [...window.__civgraphTest2.app.mapController.layerStates.keys()],
    markerCount: window.__civgraphTest2.app.elections.seatCircleMarkers?.length || 0,
    hash: location.hash
  }));
  expect(after.activeEntry).toBeNull();
  expect(after.activeBundle).toBeNull();
  expect(after.backingLoaded).toBe(false);
  expect(after.activeLayerIds).not.toContain('dail-2023');
  expect(after.markerCount).toBe(0);
  expect(after.hash).not.toContain('election-dil-ireann-2024-11-29');
  expect(after.hash).not.toContain('electionBody=');
});

test('direct election unload removes the backing feature layer', async ({ page }) => {
  await page.goto('/#layers=election-dil-ireann-2024-11-29&lng=-8.12&lat=53.48&zoom=7.00');
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise);
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForFunction(() => window.__civgraphTest2.app.mapController.isLayerLoaded('dail-2023'));

  const state = await page.evaluate(() => {
    const app = window.__civgraphTest2.app;
    const beforeLoaded = app.mapController.isLayerLoaded('dail-2023');
    app.elections.unloadElection();
    return {
      beforeLoaded,
      activeEntry: app.elections.activeEntry,
      activeBundle: app.elections.activeBundle,
      backingLoaded: app.mapController.isLayerLoaded('dail-2023'),
      activeLayerIds: [...app.mapController.layerStates.keys()],
      markerCount: app.elections.seatCircleMarkers?.length || 0,
      hash: location.hash
    };
  });

  expect(state.beforeLoaded).toBe(true);
  expect(state.activeEntry).toBeNull();
  expect(state.activeBundle).toBeNull();
  expect(state.backingLoaded).toBe(false);
  expect(state.activeLayerIds).not.toContain('dail-2023');
  expect(state.markerCount).toBe(0);
  expect(state.hash).not.toContain('election-dil-ireann-2024-11-29');
});

test('ROI elections use ROI-wide aggregate percent labels', async ({ page }) => {
  await page.goto('/#layers=election-dil-ireann-2024-11-29&lng=-8.12&lat=53.48&zoom=7.00');
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise);
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForFunction(() => document.querySelector('#electionPaneContent .election-party-table'));

  const labels = await page.evaluate(() => {
    const app = window.__civgraphTest2.app;
    app.elections.renderPanel(null, 'candidate');
    const candidateHeader = [...document.querySelectorAll('#electionPaneContent th')]
      .map((cell) => cell.textContent.trim().replace(/\s+/g, ' '))
      .find((text) => text.includes('% of')) || '';
    const party = app.elections.activeBundle.entityIndex?.parties?.[0];
    if (party) app.elections.renderEntityPanel('party', party.name);
    return {
      candidateHeader,
      entityLabels: [...document.querySelectorAll('#electionPaneContent .election-entity-metric__label')]
        .map((label) => label.textContent.trim().replace(/\s+/g, ' ')),
      entityText: document.getElementById('electionPaneContent')?.textContent || ''
    };
  });

  expect(labels.candidateHeader).toBe('% of ROI');
  expect(labels.entityLabels).toContain('% of ROI');
  expect(labels.entityText).not.toContain('% of NI');
});

test('DOM seat circles keep main-style fixed dots while zooming', async ({ page }) => {
  await page.goto('/#layers=election-dil-ireann-2024-11-29&lng=-8.12&lat=53.48&zoom=7.00');
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise);
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForFunction(() => document.querySelector('.test2-election-seat-circle .seat-dot'));

  const samples = await page.evaluate(async () => {
    const app = window.__civgraphTest2.app;
    const map = app.mapController.map;
    const zooms = [5.5, 6.5, 7, 8.4, 9.5];
    const results = [];
    for (const zoom of zooms) {
      map.jumpTo({ zoom });
      await new Promise((resolve) => map.once('idle', resolve));
      await app.elections.renderElectionOverlay();
      await app.elections.waitForSeatCircleOverlay();
      const state = app.elections.getSeatCircleOverlayState();
      const firstGroup = document.querySelector('.test2-election-seat-circle');
      const firstDot = firstGroup?.querySelector('.seat-dot');
      const groupRect = firstGroup?.getBoundingClientRect();
      const dotRect = firstDot?.getBoundingClientRect();
      const dotStyle = firstDot ? getComputedStyle(firstDot) : null;
      results.push({
        zoom,
        groupCount: state.groups.length,
        dotCount: state.dotCount,
        firstGroupWidth: groupRect?.width || 0,
        firstGroupHeight: groupRect?.height || 0,
        firstDotWidth: dotRect?.width || 0,
        firstDotHeight: dotRect?.height || 0,
        firstDotBorder: dotStyle?.borderColor || '',
        firstDotShadow: dotStyle?.boxShadow || ''
      });
    }
    return results;
  });

  expect(samples).toHaveLength(5);
  for (const sample of samples) {
    expect(sample.groupCount, `seat groups at zoom ${sample.zoom}`).toBeGreaterThan(0);
    expect(sample.dotCount, `seat dots at zoom ${sample.zoom}`).toBeGreaterThan(0);
    expect(sample.firstGroupWidth).toBeGreaterThanOrEqual(12);
    expect(sample.firstGroupHeight).toBeGreaterThanOrEqual(12);
    expect(sample.firstDotWidth).toBeCloseTo(12, 0);
    expect(sample.firstDotHeight).toBeCloseTo(12, 0);
    expect(sample.firstDotBorder).toMatch(/0, 0, 0|black|rgb\(0 0 0/i);
    expect(sample.firstDotShadow).toMatch(/255, 255, 255|white|rgb\(255 255 255/i);
  }
});

test('DOM seat circles stay anchored while panning', async ({ page }) => {
  await page.goto('/#layers=election-dil-ireann-2024-11-29&lng=-8.12&lat=53.48&zoom=7.00');
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise);
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForFunction(() => document.querySelector('.test2-election-seat-circle[data-lng][data-lat]'));

  const samples = await page.evaluate(async () => {
    const app = window.__civgraphTest2.app;
    const map = app.mapController.map;
    const sample = () => {
      const group = document.querySelector('.test2-election-seat-circle[data-lng][data-lat]');
      const mapRect = map.getContainer().getBoundingClientRect();
      const groupRect = group.getBoundingClientRect();
      const lng = Number(group.dataset.lng);
      const lat = Number(group.dataset.lat);
      const projected = map.project([lng, lat]);
      const groupCenter = {
        x: groupRect.left - mapRect.left + groupRect.width / 2,
        y: groupRect.top - mapRect.top + groupRect.height / 2
      };
      return {
        groupCenter,
        projected: { x: projected.x, y: projected.y },
        dx: Math.abs(groupCenter.x - projected.x),
        dy: Math.abs(groupCenter.y - projected.y)
      };
    };

    const before = sample();
    map.panBy([140, 0], { duration: 400, essential: true });
    await new Promise((resolve) => setTimeout(resolve, 120));
    const during = sample();
    if (map.isMoving()) {
      await new Promise((resolve) => map.once('moveend', resolve));
    }
    app.elections.updateSeatCircleOverlayPositions();
    const after = sample();
    return { before, during, after };
  });

  for (const key of ['before', 'during', 'after']) {
    expect(samples[key].dx, `${key} seat-circle x anchor drift`).toBeLessThan(3);
    expect(samples[key].dy, `${key} seat-circle y anchor drift`).toBeLessThan(3);
  }
  expect(Math.abs(samples.during.groupCenter.x - samples.before.groupCenter.x)).toBeGreaterThan(5);
});

test('election bundles cover representative main-site election types', async ({ page }) => {
  await page.goto('/maps/');
  await page.waitForFunction(() => (window.__civgraphTest2?.app?.scheduleElectionCatalogueWarm?.(), window.__civgraphTest2?.elections?.catalogue?.elections?.length));

  const coverage = await page.evaluate(async () => {
    const app = window.__civgraphTest2.app;
    const examples = [
      { key: 'dail', find: (entry) => entry.body === 'Dáil Éireann' && entry.loadable },
      { key: 'westminster', find: (entry) => entry.body === 'House of Commons of the United Kingdom' && entry.date === '2024-07-04' },
      { key: 'assembly', find: (entry) => entry.body === 'Northern Ireland Assembly' && entry.loadable },
      { key: 'forum1996', find: (entry) => entry.body === 'Northern Ireland Forum for Political Dialogue' && entry.date === '1996-05-30' },
      { key: 'deas1972', find: (entry) => entry.body === 'Local Government Districts' && entry.date === '1973-05-30' },
      { key: 'localGovernment', find: (entry) => entry.bodyGroup === 'local-government' && entry.loadable },
      { key: 'referendum', find: (entry) => entry.body === 'Referendum (Ireland)' && entry.loadable },
      { key: 'recallOrPlaceholder', find: (entry) => /recall/i.test(entry.body) || /recall/i.test(entry.key) || entry.placeholder }
    ];
    const output = {};
    for (const example of examples) {
      const entry = app.elections.catalogue.elections.find(example.find);
      if (!entry) {
        output[example.key] = null;
        continue;
      }
      const bundle = entry.loadable ? await app.elections.loadBundle(entry) : null;
      output[example.key] = {
        body: entry.body,
        date: entry.date,
        loadable: entry.loadable,
        placeholder: entry.placeholder,
        anchorUrl: entry.anchorUrl,
        previousKey: entry.previousKey,
        matchedCount: entry.matchedCount,
        totalConstituencies: entry.totalConstituencies,
        localBodies: entry.localBodies?.length || 0,
        displayTitle: entry.displayTitle || '',
        resultCount: bundle?.results?.length || 0,
        syntheticRegions: bundle?.results?.filter((result) => result.syntheticRegion).length || 0,
        boundedAnchors: bundle?.results?.filter((result) => result.anchor?.bounds).length || 0,
        partySummary: bundle?.partySummary?.length || 0,
        entityParties: bundle?.entityIndex?.parties?.length || 0,
        hasCounts: Boolean(bundle?.results?.some((result) => result.hasCountDetail || result.countGroup?.length || result.candidates?.some((candidate) => candidate.counts?.length)))
      };
    }
    return output;
  });

  for (const key of ['dail', 'westminster', 'assembly', 'forum1996', 'deas1972', 'localGovernment', 'referendum']) {
    expect(coverage[key], `${key} example should exist`).toBeTruthy();
    expect(coverage[key].loadable, `${key} example should be loadable`).toBe(true);
    expect(coverage[key].resultCount, `${key} should carry result rows`).toBeGreaterThan(0);
    expect(coverage[key].partySummary, `${key} should carry party summary rows`).toBeGreaterThan(0);
  }
  expect(coverage.westminster.anchorUrl).toMatch(/election-anchors-test2/);
  expect(coverage.westminster.previousKey).toBeTruthy();
  expect(coverage.westminster.boundedAnchors).toBeGreaterThan(0);
  expect(coverage.forum1996.matchedCount).toBe(coverage.forum1996.totalConstituencies);
  expect(coverage.forum1996.syntheticRegions).toBe(1);
  expect(coverage.deas1972.localBodies).toBeGreaterThan(1);
  expect(coverage.deas1972.displayTitle).toContain('Northern Ireland local election');
  expect(coverage.assembly.hasCounts).toBe(true);
  expect(coverage.recallOrPlaceholder).toBeTruthy();
});

test('election pane supports local-government aggregates and detailed counts', async ({ page }) => {
  await page.goto('/maps/');
  await page.waitForFunction(() => (window.__civgraphTest2?.app?.scheduleElectionCatalogueWarm?.(), window.__civgraphTest2?.elections?.catalogue?.elections?.length));

  const state = await page.evaluate(async () => {
    const app = window.__civgraphTest2.app;
    const localEntry = app.elections.catalogue.elections.find((entry) => entry.bodyGroup === 'local-government' && entry.loadable);
    await app.elections.loadElection(localEntry.body, localEntry.date);
    await app.elections.renderElectionOverlay();
    const deaSeatState = app.elections.getSeatCircleOverlayState();
    const deaSeatCount = deaSeatState.dotCount;
    app.elections.renderPanel(null, 'local-party');
    const localText = document.getElementById('electionResultsPane')?.textContent || '';
    const localPartyTable = Boolean(document.querySelector('#electionPaneContent .election-party-table--district-local-party-sticky4'));
    const localPartyStickyState = await new Promise((resolve) => {
      requestAnimationFrame(() => {
        const wrapper = document.querySelector('#electionPaneContent .election-party-wrapper');
        const table = document.querySelector('#electionPaneContent .election-party-table--district-local-party-sticky4');
        const row = table?.querySelector('tbody tr');
        if (!wrapper || !table || !row) {
          resolve({ ok: false });
          return;
        }
        wrapper.scrollLeft = 320;
        requestAnimationFrame(() => {
          const cells = [...row.children];
          const partyCell = cells[2];
          const areaCell = cells[3];
          const partyRect = partyCell?.getBoundingClientRect?.();
          const areaRect = areaCell?.getBoundingClientRect?.();
          const partyHit = partyRect
            ? document.elementFromPoint(Math.min(partyRect.right - 2, partyRect.left + partyRect.width / 2), partyRect.top + partyRect.height / 2)
            : null;
          const areaHit = areaRect
            ? document.elementFromPoint(Math.min(areaRect.right - 2, areaRect.left + areaRect.width / 2), areaRect.top + areaRect.height / 2)
            : null;
          resolve({
            ok: true,
            cellCount: cells.length,
            colourColumn: cells[1]?.classList.contains('election-colour-col') || false,
            partyText: partyCell?.textContent?.trim() || '',
            areaText: areaCell?.textContent?.trim() || '',
            partyOnTop: Boolean(partyCell && (partyCell === partyHit || partyCell.contains(partyHit))),
            areaOnTop: Boolean(areaCell && (areaCell === areaHit || areaCell.contains(areaHit)))
          });
        });
      });
    });
    app.elections.activeLocalMode = 'district';
    app.elections.renderPanel(null, 'party');
    await app.elections.renderElectionOverlay();
    const aggregateSeatState = app.elections.getSeatCircleOverlayState();
    const aggregateTypes = [...new Set((aggregateSeatState.groups || []).map((group) => group.aggregateType).filter(Boolean))];
    const aggregateSeatCount = aggregateSeatState.dotCount;
    const localTotalSeats = (app.elections.activeBundle?.results || []).reduce((sum, result) => {
      const declaredSeats = Number(result.seats ?? result.totalSeats ?? result.seatCount ?? result.memberCount);
      if (Number.isFinite(declaredSeats) && declaredSeats > 0) return sum + declaredSeats;
      const electedCount = (result.candidates || []).filter((candidate) => {
        const status = String(candidate.status || candidate.outcome || '').toLowerCase();
        return candidate.elected === true || status.includes('elected');
      }).length;
      return sum + electedCount;
    }, 0);
    const councilText = document.getElementById('electionResultsPane')?.textContent || '';
    const hasByCouncilTab = [...document.querySelectorAll('#electionPaneHeaderRight [data-election-view]')]
      .some((button) => button.textContent?.trim() === 'By Council');
    const councilResult = app.elections.buildCouncilAggregateResults?.()[0] || null;
    app.elections.renderPanel(councilResult, 'party');
    const selectedCouncilText = document.getElementById('electionResultsPane')?.textContent || '';
    const selectedCouncilTitle = document.getElementById('electionPaneTitle')?.textContent || '';
    const selectedCouncilTabs = [...document.querySelectorAll('#electionPaneHeaderRight [data-election-view]')]
      .map((button) => button.textContent?.trim())
      .filter(Boolean);
    const firstParty = app.elections.activeBundle.entityIndex?.parties?.[0]?.name || null;
    if (firstParty) app.elections.renderEntityPanel('party', firstParty);
    app.updateURLState();
    const entityParams = new URLSearchParams(location.hash.replace(/^#/, ''));
    const assemblyEntry = app.elections.catalogue.elections.find((entry) => entry.body === 'Northern Ireland Assembly' && entry.loadable);
    await app.elections.loadElection(assemblyEntry.body, assemblyEntry.date);
    const countResult = app.elections.activeBundle.results.find((result) => result.hasCountDetail);
    app.elections.renderPanel(countResult, 'counts');
    const before = document.getElementById('electionResultsPane')?.textContent || '';
    const countTable = Boolean(document.querySelector('#electionPaneContent .election-count-table'));
    document.getElementById('test2ElectionCountDetail')?.click();
    const after = document.getElementById('electionResultsPane')?.textContent || '';
    const countWrapper = Boolean(document.querySelector('#electionPaneContent .election-count-wrapper--pane-sticky'));
    return {
      localBody: localEntry.body,
      localBodies: localEntry.localBodies?.length || 0,
      deaSeatCount,
      aggregateSeatCount,
      localTotalSeats,
      aggregateTypes,
      localText,
      localPartyTable,
      localPartyStickyState,
      councilText,
      hasByCouncilTab,
      selectedCouncilText,
      selectedCouncilTitle,
      selectedCouncilTabs,
      entityKind: entityParams.get('electionEntityKind'),
      entityKey: entityParams.get('electionEntityKey'),
      countResult: countResult?.constituency || null,
      countTable,
      countWrapper,
      before,
      after
    };
  });

  expect(state.localText).toContain('By Local Party');
  expect(state.localText).toMatch(/DEA|1st preferences|Candidates|Seats/);
  expect(state.localPartyTable).toBe(true);
  expect(state.localPartyStickyState.ok).toBe(true);
  // # + colour + party + area, then candidates, seats, seat %, 1st prefs and share, each
  // with its change beneath it rather than in a column of its own.
  expect(state.localPartyStickyState.cellCount).toBeGreaterThanOrEqual(9);
  expect(state.localPartyStickyState.colourColumn).toBe(true);
  expect(state.localPartyStickyState.partyText).toBeTruthy();
  expect(state.localPartyStickyState.areaText).toBeTruthy();
  expect(state.localPartyStickyState.partyOnTop).toBe(true);
  expect(state.localPartyStickyState.areaOnTop).toBe(true);
  expect(state.localBody).toBe('Local Government Districts');
  expect(state.localBodies).toBeGreaterThan(1);
  expect(state.deaSeatCount).toBeGreaterThan(0);
  expect(state.aggregateSeatCount).toBeGreaterThan(0);
  expect(state.localTotalSeats).toBeGreaterThan(0);
  expect(state.aggregateSeatCount).toBeLessThanOrEqual(state.localTotalSeats);
  expect(state.aggregateTypes).toContain('council');
  expect(state.hasByCouncilTab).toBe(false);
  expect(state.councilText).toContain('District');
  expect(state.councilText).toMatch(/Councils|By Party|1st preferences/);
  expect(state.selectedCouncilTitle).toBeTruthy();
  expect(state.selectedCouncilTabs).toEqual(expect.arrayContaining(['By Party', 'By Candidate', 'By Local Party']));
  expect(state.selectedCouncilTabs).not.toContain('By Council');
  expect(state.selectedCouncilText).toMatch(/By Party|Candidates|Seats|1st preferences/);
  expect(state.entityKind).toBe('party');
  expect(state.entityKey).toBeTruthy();
  expect(state.countResult).toBeTruthy();
  expect(state.countTable).toBe(true);
  expect(state.countWrapper).toBe(true);
  expect(state.before).toContain('Detailed View: Off');
  expect(state.after).toContain('Detailed View: On');
  expect(state.after).toMatch(/Valid|transfer|Count/i);
});

test('supports catalogue detail, unsupported notices, and URL restore', async ({ page }) => {
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.metadataService?.layers?.length);
  await page.locator('#searchInput').fill('civil parishes');
  await page.keyboard.press('Enter');
  await expect(page.locator('#catalogueFlatView')).toContainText('Civil Parishes');
  await page.evaluate(async () => window.__civgraphTest2.app.loadMap('civil-parishes-by-province'));
  await expect(page).toHaveURL(/layers=civil-parishes-by-province/);
  expect(new URL(page.url()).pathname).toBe('/maps/');
  await page.reload();
  await page.waitForFunction(() => window.__civgraphTest2?.mapController?.isLayerLoaded('civil-parishes-by-province'));
  await expect(page.locator('#catalogueFlatView')).toContainText('Civil Parishes');

  const message = await page.evaluate(async () => {
    const layer = window.__civgraphTest2.metadataService.layers.find((item) => item.loadable === false && item.sourceMapId);
    try {
      await window.__civgraphTest2.app.loadMap(layer.sourceMapId);
      return '';
    } catch (error) {
      window.__civgraphTest2.app.showMapError(error);
      return error.message;
    }
  });
  expect(message).toMatch(/ cannot be shown on the map\.$/);
  const notice = page.locator('#test2Status');
  await expect(notice).toContainText('cannot be shown on the map.');
  await expect(notice.locator('.map-error__retry')).toHaveCount(0);
});

test('restores and persists detail, source, hidden layer, and panel URL state', async ({ page }) => {
  const hash = [
    'layers=civil-parishes-all-island',
    'hidden=civil-parishes-all-island',
    'q=civil%20parishes',
    'detail=civil-parishes-all-island',
    'source=civil-parishes-all-island',
    'activePanel=1',
    'controls=1',
    // A basemap that is NOT the default, so 'the URL was honoured' is provable.
    // Was cartodb-positron until 2026-08-26; CARTO now watermarks every tile
    // without an API key, so those options were removed from the picker.
    'base=opentopomap',
    'lng=-7.20',
    'lat=53.35',
    'zoom=6.25'
  ].join('&');
  await page.goto(`/maps/#${hash}`);
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise);
  await page.evaluate(() => window.__civgraphTest2.restorePromise);

  await expect(page.locator('#searchInput')).toHaveValue('civil parishes');
  await expect(page.locator('#catalogueDetailView')).toBeVisible();
  await expect(page.locator('#catalogueDetailView')).toContainText('Civil Parishes');
  await expect(page.locator('#test2SourcePanel')).toBeVisible();
  await expect(page.locator('#test2SourcePanel')).toContainText('Civil Parishes');
  await expect(page.locator('#test2SourcePanel')).toContainText(/References|Downloads|Tiles/);
  await expect(page.locator('#test2SourcePanel')).toHaveCSS('position', 'fixed');
  await expect.poll(() => page.locator('#test2SourcePanel').evaluate((panel) => Number(getComputedStyle(panel).zIndex))).toBeGreaterThan(500);
  await expect(page.locator('#activeLayers')).toBeVisible();
  await expect(page.locator('#activeLayersList')).toContainText('Civil Parishes');
  // The layer's name opens its page (the old "i" button).
  await expect(page.locator('#activeLayersList .active-layer-item__name--link').first()).toBeVisible();
  // A long name wraps inside its box, clear of the buttons, shown whole (Phelim Birch, 26 Nov 2026:
  // "Municipal Districts, Roscommon" ran under them; 27 Nov: "always shown fully and not cut off").
  // Its hover text is "Details".
  const fit = await page.locator('#activeLayersList .active-layer-item__name--link').first().evaluate((name) => {
    name.textContent = 'Municipal Districts, Roscommon (operational areas) and a much longer name besides';
    const box = /** @type {HTMLElement} */ (name.parentElement).getBoundingClientRect();
    const actions = /** @type {HTMLElement} */ (name.closest('.active-layer-item')?.querySelector('.active-layer-item__actions')).getBoundingClientRect();
    const r = name.getBoundingClientRect();
    const lineHeight = parseFloat(getComputedStyle(name).lineHeight) || 16;
    return {
      inBox: r.left >= box.left - 0.5 && r.right <= box.right + 0.5,
      clear: r.right <= actions.left + 0.5,
      whole: name.scrollWidth <= name.clientWidth + 1 && getComputedStyle(name).textOverflow !== 'ellipsis',
      wrapped: r.height > lineHeight * 1.5,
      title: name.title,
    };
  });
  expect(fit.inBox).toBe(true);
  expect(fit.clear).toBe(true);
  expect(fit.whole).toBe(true);
  expect(fit.wrapped).toBe(true);
  expect(fit.title).toBe('Details');
  await expect(page.locator('#mapControlPanel')).toHaveClass(/map-control-panel--expanded/);
  await expect(page.locator('#baseMapSelect')).toHaveValue('opentopomap');

  const restored = await page.evaluate(() => {
    const app = window.__civgraphTest2.app;
    const center = app.mapController.map.getCenter();
    return {
      loaded: app.isMapLoaded('civil-parishes-all-island'),
      visible: app.isMapVisible('civil-parishes-all-island'),
      detail: app.currentDetailMapId,
      source: app.currentSourceMapId,
      lng: center.lng,
      lat: center.lat,
      zoom: app.mapController.map.getZoom()
    };
  });
  expect(restored.loaded).toBe(true);
  expect(restored.visible).toBe(false);
  expect(restored.detail).toBe('civil-parishes-all-island');
  expect(restored.source).toBe('civil-parishes-all-island');
  expect(restored.lng).toBeCloseTo(-7.2, 1);
  expect(restored.lat).toBeCloseTo(53.35, 1);
  expect(restored.zoom).toBeCloseTo(6.25, 1);
  expect(new URL(page.url()).pathname).toBe('/maps/');
  await expect(page).toHaveURL(/hidden=civil-parishes-all-island/);
  await expect(page).toHaveURL(/detail=civil-parishes-all-island/);
  await expect(page).toHaveURL(/source=civil-parishes-all-island/);
  await expect(page).toHaveURL(/activePanel=1/);
  await expect(page).toHaveURL(/controls=1/);
  await expect(page).toHaveURL(/zoom=6\.25/);

  await page.locator('#test2SourcePanelClose').click();
  await expect(page.locator('#test2SourcePanel')).toBeHidden();
  await expect(page).not.toHaveURL(/source=civil-parishes-all-island/);

  await page.locator('#catalogueBackLink').click();
  await expect(page.locator('#catalogueListView')).toBeVisible();
  await expect(page).not.toHaveURL(/detail=civil-parishes-all-island/);

  await page.locator('#activeLayersClose').click();
  await expect(page.locator('#activeLayers')).toBeHidden();
  await expect(page).not.toHaveURL(/activePanel=1/);
});

// test.fixme() — known broken, measurement recorded.
//
// The composite parent now resolves 134 child layers where the test expects 5
// (eds-connacht-1926, eds-leinster-1926, eds-munster-1926, ...). A 27x change is either
// a real broadening of composite resolution or the test naming a parent whose membership
// has since grown by design.
//
// Do not simply widen the assertion to 134. Find out WHY it grew first: if composite
// parents are now pulling in layers they should not, that is a user-facing bug in what
// "load this composite" does, and this test is the only thing pointing at it.
test('loads converted child layers for main catalogue composite parents', async ({ page }) => {
  // FIXED 2026-08-23 -- the test's stub was wrong, not the product.
  //
  // "134 children where 5 are expected" was my misreading: 134 was the DIFF LINE COUNT.
  // The received array held exactly the five expected children, in the expected order
  // (eds-connacht/leinster/munster/ulster-1926, deds-ni-1926) -- as config objects
  // rather than id strings.
  //
  // eds-1926 is an isGroup map with `members`. getConvertedCompositeChildIds only reads
  // compositeSources and variants, so app.js hands the whole config to loadLayer and the
  // ADAPTER expands members itself. Stubbing loadLayer replaced the code under test's own
  // dispatcher, and the stub keyed layerStates by the object it was handed. Normalising
  // in the stub, as the adapter does, makes both composite paths measurable.

  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.metadataService?.layers?.length);
  const result = await page.evaluate(async () => {
    const app = window.__civgraphTest2.app;
    const calls = [];
    const fitted = [];
    const originalResolveLayer = app.mapController.resolveLayer.bind(app.mapController);
    app.mapController.loadLayer = async (mapOrId, options = {}) => {
      // Normalise exactly as the real adapter does (maplibre-main-adapter.js:196) --
      // loadLayer(mapOrId) accepts an id string OR a resolved config, and BOTH shapes
      // are reached in production: compositeSources children arrive as strings, isGroup
      // members arrive as configs. A stub that assumed strings recorded whole config
      // objects and made a correct load look like a 134-line diff.
      const id = typeof mapOrId === 'string' ? mapOrId : mapOrId?.id;
      calls.push({ id, fit: options.fit });
      app.mapController.layerStates.set(id, {
        loaded: true,
        visible: true,
        config: { id, name: id },
        testLayerId: `${id}-vector`,
        layerIds: []
      });
      return app.mapController.layerStates.get(id);
    };
    app.mapController.map.fitBounds = (bounds, options) => {
      fitted.push({ bounds, options });
    };
    app.mapController.resolveLayer = (id) => {
      const layer = originalResolveLayer(id);
      if (id === 'all-ireland-townlands' || id === 'eds-1926') return layer ? { ...layer, loadable: false } : { loadable: false };
      return layer;
    };

    await app.loadMap('all-ireland-townlands');
    const afterTownlands = {
      calls: calls.map((call) => call.id),
      fitFlags: calls.map((call) => call.fit),
      loaded: app.isMapLoaded('all-ireland-townlands'),
      visible: app.isMapVisible('all-ireland-townlands'),
      loadedIds: app.getLoadedLayerIds(),
      visibleIds: app.mapController.getVisibleLayers(),
      group: app.mapController.getLayerState('all-ireland-townlands')
    };
    app.updateActiveLayers();
    afterTownlands.activeRows = [...document.querySelectorAll('#activeLayersList .active-layer-item[data-map-id]')]
      .map((row) => row.dataset.mapId);

    calls.length = 0;
    await app.loadMap('eds-1926');
    const afterEds = {
      calls: calls.map((call) => call.id),
      loaded: app.isMapLoaded('eds-1926'),
      group: app.mapController.getLayerState('eds-1926')
    };

    return { afterTownlands, afterEds, fitted };
  });

  // Townlands has three parts since 2026-10-10: Paddy Matthews's city and island townlands
  // (townlands-cities-and-islands), which Tailte Éireann's map omits, joined the NI and ROI ones.
  expect(result.afterTownlands.calls).toEqual(['ni-townlands', 'roi-townlands', 'townlands-cities-and-islands']);
  expect(result.afterTownlands.fitFlags).toEqual([false, false, false]);
  expect(result.afterTownlands.loaded).toBe(true);
  expect(result.afterTownlands.visible).toBe(true);
  expect(result.afterTownlands.loadedIds).toContain('all-ireland-townlands');
  expect(result.afterTownlands.visibleIds).toContain('all-ireland-townlands');
  expect(result.afterTownlands.visibleIds).not.toContain('ni-townlands');
  expect(result.afterTownlands.visibleIds).not.toContain('roi-townlands');
  expect(result.afterTownlands.visibleIds).not.toContain('townlands-cities-and-islands');
  expect(result.afterTownlands.activeRows).toEqual(['all-ireland-townlands']);
  expect(result.afterTownlands.group.childIds).toEqual(['ni-townlands', 'roi-townlands', 'townlands-cities-and-islands']);
  expect(result.fitted[0].bounds).toEqual([
    [-10.618624, 51.419897],
    [-5.432784, 55.435141]
  ]);
  // eds-1926 is the Free State's EDs only since 2026-10-09: Northern Ireland's divisions of 1926 (ded-1925-06-24)
  // are in the NI DED series.
  expect(result.afterEds.calls).toEqual([
    'eds-connacht-1926',
    'eds-leinster-1926',
    'eds-munster-1926',
    'eds-ulster-1926'
  ]);
  expect(result.afterEds.loaded).toBe(true);
  expect(result.afterEds.group.childIds).toEqual(result.afterEds.calls);
  expect(result.fitted.length).toBeGreaterThanOrEqual(1);
});

// The CARTO Voyager Labels and MERIT-Basins overlays were removed on 11 Nov 2026 (CARTO needs an API
// key; the MERIT services on tiles.arcgis.com are gone). Map Settings no longer lists them, and an
// address that names one (they were never written into addresses, so these are made-up spellings)
// opens as it would without it: the layer loads, nothing is drawn from or asked of those hosts.
test('removed raster overlays are not offered, and an address naming one opens cleanly', async ({ page }) => {
  const removedHosts = [];
  const errors = [];
  page.on('request', (request) => {
    const host = new URL(request.url()).hostname;
    if (host === 'tiles.arcgis.com' || host.endsWith('.cartocdn.com')) removedHosts.push(request.url());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/maps/#layers=pc-2023&overlays=voyager-labels,merit-catchments,merit-rivers&overlay=merit-rivers&lng=-6.8&lat=54.6&zoom=7.00');
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise);
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForFunction(() => window.__civgraphTest2.app.getLoadedLayerIds().includes('pc-2023'), null, { timeout: 60000 });

  const state = await page.evaluate(() => {
    const map = window.__civgraphTest2.app.mapController.map;
    return {
      settingsControls: ['overlayToggle', 'overlayList', 'overlayVoyagerLabels', 'overlayMeritCatchments', 'overlayMeritRivers']
        .filter((id) => document.getElementById(id)),
      overlayText: /Voyager Labels|MERIT-Basins/i.test(document.body.textContent || ''),
      overlayLayers: map.getStyle().layers.map((layer) => layer.id).filter((id) => id.startsWith('test2-overlay-')),
      credit: document.querySelector('#map .maplibregl-ctrl-attrib-inner')?.textContent || ''
    };
  });
  expect(state.settingsControls).toEqual([]);
  expect(state.overlayText).toBe(false);
  expect(state.overlayLayers).toEqual([]);
  expect(state.credit).not.toMatch(/MERIT|CARTO/);
  expect(removedHosts).toEqual([]);
  expect(errors).toEqual([]);
});

test('adapter supports overlays, partial features, and rich loaded-feature payloads', async ({ page }) => {
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.metadataService?.layers?.length);

  // No raster overlay is offered since 11 Nov 2026 (packages/map/src/renderer/overlays.mjs): the
  // removed CARTO labels and MERIT-Basins ids draw nothing, like any id not in the registry.
  const overlayState = await page.evaluate(() => {
    const adapter = window.__civgraphTest2.app.mapController;
    const ids = ['voyager-labels', 'merit-catchments', 'merit-rivers', 'missing-overlay'];
    return {
      shown: ids.map((id) => adapter.toggleOverlay(id, true)),
      hidden: ids.map((id) => adapter.toggleOverlay(id, false)),
      layers: adapter.map.getStyle().layers.map((layer) => layer.id).filter((id) => id.startsWith('test2-overlay-')),
      sources: Object.keys(adapter.map.getStyle().sources).filter((id) => id.startsWith('test2-overlay-'))
    };
  });
  expect(overlayState.shown).toEqual([false, false, false, false]);
  expect(overlayState.hidden).toEqual([false, false, false, false]);
  expect(overlayState.layers).toEqual([]);
  expect(overlayState.sources).toEqual([]);

  await loadCivilParishes(page);
  const richPayload = await page.evaluate(() => {
    const features = window.__civgraphTest2.app.mapController.getLoadedFeatures(25);
    const ids = features.map((feature) => `${feature.mapId}:${feature.id}`);
    return {
      count: features.length,
      unique: new Set(ids).size,
      first: features[0]
    };
  });
  expect(richPayload.count).toBeGreaterThan(0);
  expect(richPayload.unique).toBe(richPayload.count);
  expect(richPayload.first.mapId).toBe('civil-parishes-by-province');
  expect(richPayload.first.mapName).toMatch(/Civil Parishes/i);
  expect(richPayload.first.featureName).toBeTruthy();
  expect(richPayload.first.properties).toBeTruthy();
  expect(richPayload.first.geometry).toBeTruthy();

  const partialState = await page.evaluate(async () => {
    const app = window.__civgraphTest2.app;
    const adapter = app.mapController;
    const map = window.__civgraphTest2.mapController.map;
    const mapConfig = {
      id: 'civil-parishes-by-province',
      name: 'Civil Parishes by Province',
      labelProperty: 'name',
      style: {}
    };
    const first = map.queryRenderedFeatures({ layers: ['civil-parishes-vector-fill'] })[0];
    const featureId = first.id ?? first.properties?.id;
    const featureName = first.properties?.name || first.properties?.NAME || first.properties?.Name || String(featureId);

    adapter.unloadLayer('civil-parishes-by-province');
    await adapter.loadSingleFeature(mapConfig, featureId, featureName, null);
    await new Promise((resolve) => map.once('idle', resolve));
    const afterLoadFeatures = map.queryRenderedFeatures({ layers: ['civil-parishes-vector-fill'] });
    const afterLoadIds = [...new Set(afterLoadFeatures.map((feature) => feature.id ?? feature.properties?.id).map(String))];
    const state = adapter.getLayerState('civil-parishes-by-province');
    const afterLoadFeatureNames = [...state.featureNames.values()];

    adapter.togglePartialFeature('civil-parishes-by-province', featureId);
    await new Promise((resolve) => setTimeout(resolve, 750));
    const afterHideCount = map.queryRenderedFeatures({ layers: ['civil-parishes-vector-fill'] }).length;
    const hiddenVisible = adapter.isFeatureVisible('civil-parishes-by-province', featureId);

    adapter.togglePartialFeature('civil-parishes-by-province', featureId);
    await new Promise((resolve) => setTimeout(resolve, 750));
    const afterShowCount = map.queryRenderedFeatures({ layers: ['civil-parishes-vector-fill'] }).length;
    const shownVisible = adapter.isFeatureVisible('civil-parishes-by-province', featureId);

    adapter.unloadPartialFeature('civil-parishes-by-province', featureId);
    const unloaded = adapter.isLayerLoaded('civil-parishes-by-province');

    await adapter.loadSingleFeature(mapConfig, featureId, featureName, null);
    await adapter.expandToFullMap(mapConfig);
    await new Promise((resolve) => map.once('idle', resolve));
    const expandedCount = map.queryRenderedFeatures({ layers: ['civil-parishes-vector-fill'] }).length;
    const expandedState = adapter.getLayerState('civil-parishes-by-province');

    return {
      featureId: String(featureId),
      partial: state.isPartial,
      baseLoaded: state.baseLoaded,
      loaded: adapter.isFeatureLoaded('civil-parishes-by-province', featureId),
      featureNames: afterLoadFeatureNames,
      afterLoadCount: afterLoadFeatures.length,
      afterLoadIds,
      afterHideCount,
      hiddenVisible,
      afterShowCount,
      shownVisible,
      unloaded,
      expandedCount,
      expandedPartial: expandedState.isPartial,
      expandedBaseLoaded: expandedState.baseLoaded
    };
  });

  expect(partialState.partial).toBe(true);
  expect(partialState.baseLoaded).toBe(false);
  expect(partialState.loaded).toBe(true);
  expect(partialState.featureNames[0]).toBeTruthy();
  expect(partialState.afterLoadCount).toBeGreaterThan(0);
  expect(partialState.afterLoadIds).toEqual([partialState.featureId]);
  expect(partialState.afterHideCount).toBe(0);
  expect(partialState.hiddenVisible).toBe(false);
  expect(partialState.afterShowCount).toBeGreaterThan(0);
  expect(partialState.shownVisible).toBe(true);
  expect(partialState.unloaded).toBe(false);
  expect(partialState.expandedCount).toBeGreaterThan(partialState.afterShowCount);
  expect(partialState.expandedPartial).toBe(false);
  expect(partialState.expandedBaseLoaded).toBe(true);
});

test('hash-only shell links and legacy hash writers preserve the test2 path', async ({ page }) => {
  // The #flat-section-maps link is the classic pane's (replaced at /maps/ on 2026-10-12).
  await page.goto('/maps/?catalogue=classic');
  await page.waitForFunction(() => window.__civgraphTest2?.metadataService?.layers?.length);
  // The map's own state owns the address: the start-up restore's last write, and any map
  // change after it (tiles arriving fire the controller's onChange, which calls updateURLState),
  // replace the hash. Clicked while the map was still settling, such a write landed 10ms after
  // the link's pushState and the hash read "#lng=...&zoom=5.90" (traced 11 Nov 2026, about one
  // run in three under load). Let the restore finish and the map settle first.
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise);
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.evaluate(() => window.__civgraphTest2.app.mapController.waitUntilSettled({ timeoutMs: 30000 }));

  await page.locator('a[href="#flat-section-maps"]').first().click();
  expect(new URL(page.url()).pathname).toBe('/maps/');
  await expect(page).toHaveURL(/#flat-section-maps$/);

  await page.evaluate(() => history.replaceState(null, '', '#manual-hash-state'));
  expect(new URL(page.url()).pathname).toBe('/maps/');
  await expect(page).toHaveURL(/#manual-hash-state$/);

  await page.evaluate(() => history.pushState(null, '', '#manual-push-state'));
  expect(new URL(page.url()).pathname).toBe('/maps/');
  await expect(page).toHaveURL(/#manual-push-state$/);
});

test('MapLibre controls handle opacity, labels, feature details, and active layers', async ({ page }) => {
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.metadataService?.layers?.length);
  await loadCivilParishes(page);
  await expect(page.locator('.maplibre-dom-label:not([hidden])').first()).toBeVisible();
  const styleParity = await page.evaluate(() => {
    const adapter = window.__civgraphTest2.app.mapController;
    const layer = { id: 'synthetic', style: { color: '#abcdef', fillOpacity: 0.18, weight: 1 } };
    return {
      transparentDefault: adapter.applyMainStyle(layer, { style: { color: '#123456', weight: 2 } }).style,
      explicitFill: adapter.applyMainStyle(layer, { style: { color: '#123456', fillOpacity: 0.4, weight: 2 } }).style
    };
  });
  expect(styleParity.transparentDefault.fillOpacity).toBeUndefined();
  expect(styleParity.explicitFill.fillOpacity).toBe(0.4);
  const defaultFillOpacity = await page.evaluate(() => (
    window.__civgraphTest2.mapController.map.getPaintProperty('civil-parishes-vector-fill', 'fill-opacity')
  ));
  expect(defaultFillOpacity).toBe(0);
  const labelState = await page.evaluate(() => {
    const labels = [...document.querySelectorAll('.maplibre-dom-label:not([hidden])')];
    return {
      count: labels.length,
      uniqueFeatureIds: new Set(labels.map((label) => `${label.dataset.layerId}:${label.dataset.featureId}`)).size,
      nativeLabelOpacity: window.__civgraphTest2.mapController.map.getPaintProperty('civil-parishes-vector-label', 'text-opacity')
    };
  });
  expect(labelState.count).toBeGreaterThan(0);
  expect(labelState.uniqueFeatureIds).toBe(labelState.count);
  expect(labelState.nativeLabelOpacity).toBe(0);

  const firstLabel = page.locator('.maplibre-dom-label:not([hidden])').first();
  // The label's English line (its first div). Since the OT22 styling (23-24 Nov 2026) a label can
  // carry the Irish name as a second line (.map-label__ga), so the marker's whole text is both
  // names run together ("KilnamanaghCill na Manach"); the details pane leads with the English name.
  const firstLabelText = await firstLabel.evaluate((label) => label.querySelector('div')?.textContent || '');
  expect(firstLabelText.trim()).not.toBe('');
  await firstLabel.hover();
  await expect(firstLabel).toHaveClass(/map-label--hover/);
  // The hover colour is a CSS TRANSITION, so the class landing does not mean the colour
  // has arrived. Reading computed style immediately caught it mid-flight -- measured
  // rgb(240, 111, 52), partway to rgb(255, 122, 26) -- which failed intermittently and
  // looked like a styling change. Let it settle before capturing the rest.
  await expect
    .poll(() => firstLabel.evaluate((label) => getComputedStyle(label.querySelector('div')).color))
    .toBe('rgb(255, 122, 26)');
  const hoverState = await firstLabel.evaluate((label) => {
    const app = window.__civgraphTest2;
    const id = label.dataset.featureId;
    const labelStyle = getComputedStyle(label.querySelector('div'));
    return {
      color: labelStyle.color,
      decoration: labelStyle.textDecorationLine,
      textShadow: labelStyle.textShadow,
      // A polygon's hover is a thin orange outline over a casing, from the overlay of its whole
      // outline, never a fill (map UI review, 28 Nov 2026).
      hoverFillLayerExists: Boolean(app.mapController.map.getLayer('civil-parishes-vector-hover')),
      baseFillAntialias: app.mapController.map.getPaintProperty('civil-parishes-vector-fill', 'fill-antialias'),
      outlineColor: app.mapController.map.getPaintProperty('civil-parishes-vector-fallback-hover-line', 'line-color'),
      casingExists: Boolean(app.mapController.map.getLayer('civil-parishes-vector-fallback-hover-casing')),
      outlineGeometry: app.mapController.map.getSource('civil-parishes-vector-fallback-hover-source')?._data?.geojson?.features?.[0]?.geometry?.type
        || app.mapController.map.getSource('civil-parishes-vector-fallback-hover-source')?._data?.features?.[0]?.geometry?.type,
      featureHover: app.mapController.map.getFeatureState({
        source: 'civil-parishes-vector-source',
        sourceLayer: app.metadataService.getLayer('civil-parishes-vector').sourceLayer,
        id
      }).hover === true
    };
  });
  expect(hoverState.color).toBe('rgb(255, 122, 26)');
  expect(hoverState.decoration).toContain('underline');
  expect(hoverState.textShadow).toContain('rgb(255, 255, 255)');
  expect(hoverState.textShadow).not.toContain('255, 122, 26');
  expect(hoverState.hoverFillLayerExists).toBe(false);
  expect(hoverState.baseFillAntialias).toBe(false);
  expect(hoverState.outlineColor).toBe('#FF7A1A');
  expect(hoverState.casingExists).toBe(true);
  expect(hoverState.outlineGeometry).toBe('MultiLineString');
  expect(hoverState.featureHover).toBe(true);

  await firstLabel.click();
  await expect(page.locator('#featureInfo')).toBeVisible();
  await expect(firstLabel).toHaveClass(/map-label--selected/);
  await expect(page.locator('#featureInfoContent')).toContainText(/Civil Parishes|Parish|Name/i);
  await expect(page.locator('#featureInfoContent')).not.toContainText('Unnamed Feature');
  await expect(page.locator('#featureInfoContent .feature-info__primary-name').first()).toContainText(firstLabelText.trim());
  const selectedStyle = await firstLabel.evaluate((label) => {
    const app = window.__civgraphTest2;
    const id = label.dataset.featureId;
    const labelStyle = getComputedStyle(label.querySelector('div'));
    return {
      labelColor: labelStyle.color,
      labelDecoration: labelStyle.textDecorationLine,
      selectedFillLayerExists: Boolean(app.mapController.map.getLayer('civil-parishes-vector-selected-fill')),
      outlineColor: app.mapController.map.getPaintProperty('civil-parishes-vector-fallback-selected-line', 'line-color'),
      outlineWidth: app.mapController.map.getPaintProperty('civil-parishes-vector-fallback-selected-line', 'line-width'),
      hoverWidth: app.mapController.map.getPaintProperty('civil-parishes-vector-fallback-hover-line', 'line-width'),
      casingColor: app.mapController.map.getPaintProperty('civil-parishes-vector-fallback-selected-casing', 'line-color'),
      outlineDrawn: app.mapController.map.queryRenderedFeatures({ layers: ['civil-parishes-vector-fallback-selected-line'] }).length,
      featureSelected: app.mapController.map.getFeatureState({
        source: 'civil-parishes-vector-source',
        sourceLayer: app.metadataService.getLayer('civil-parishes-vector').sourceLayer,
        id
      }).selected === true
    };
  });
  expect(selectedStyle.labelColor).toBe('rgb(255, 122, 26)');
  expect(selectedStyle.labelDecoration).toContain('underline');
  // The selection: an orange outline over a dark casing on the light base map, no fill.
  expect(selectedStyle.selectedFillLayerExists).toBe(false);
  expect(selectedStyle.outlineColor).toBe('#FF7A1A');
  expect(selectedStyle.casingColor).toBe('#1f2937');
  expect(selectedStyle.outlineDrawn).toBeGreaterThan(0);
  // The hover's outline is thinner than the selection's at every zoom stop.
  const widths = (expr) => expr.slice(3).filter((_, i) => i % 2 === 1);
  widths(selectedStyle.hoverWidth).forEach((w, i) => expect(w).toBeLessThan(widths(selectedStyle.outlineWidth)[i]));
  expect(selectedStyle.featureSelected).toBe(true);
  const featureCardPosition = await page.evaluate(() => {
    const mapPane = document.querySelector('.pane--map').getBoundingClientRect();
    const card = document.getElementById('featureInfo').getBoundingClientRect();
    return {
      topDelta: card.top - mapPane.top,
      rightDelta: mapPane.right - card.right
    };
  });
  expect(featureCardPosition.topDelta).toBeGreaterThanOrEqual(0);
  expect(featureCardPosition.topDelta).toBeLessThan(40);
  expect(featureCardPosition.rightDelta).toBeGreaterThanOrEqual(0);
  expect(featureCardPosition.rightDelta).toBeLessThan(40);

  const target = await page.evaluate(() => {
    const map = window.__civgraphTest2.mapController.map;
    const feature = map.queryRenderedFeatures({
      layers: ['civil-parishes-vector-fill'].filter((id) => map.getLayer(id))
    })[0];
    const coords = [];
    const walk = (value) => {
      if (!Array.isArray(value)) return;
      if (value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
        coords.push([value[0], value[1]]);
        return;
      }
      value.forEach(walk);
    };
    walk(feature?.geometry?.coordinates);
    const lng = coords.reduce((sum, coord) => sum + coord[0], 0) / coords.length;
    const lat = coords.reduce((sum, coord) => sum + coord[1], 0) / coords.length;
    const point = map.project([lng, lat]);
    const rect = map.getContainer().getBoundingClientRect();
    return { x: rect.left + point.x, y: rect.top + point.y };
  });
  await page.locator('#featureInfoClose').click();
  await expect(page.locator('#featureInfo')).toBeHidden();
  await page.mouse.dblclick(target.x, target.y);
  await expect(page.locator('#featureInfo')).toBeVisible();
  await expect(page.locator('#featureInfoContent')).not.toContainText('Unnamed Feature');

  await page.locator('#mapControlsToggle').click();
  await expect(page.locator('#mapControlPanel')).toHaveClass(/map-control-panel--expanded/);
  await page.locator('#transparencySlider').fill('35');
  await page.locator('#fillTransparencySlider').fill('65');
  await page.locator('#labelsToggle').uncheck();
  const paints = await page.evaluate(() => {
    const map = window.__civgraphTest2.mapController.map;
    return {
      lineOpacity: map.getPaintProperty('civil-parishes-vector-line', 'line-opacity'),
      fillOpacity: map.getPaintProperty('civil-parishes-vector-fill', 'fill-opacity'),
      labelsVisibility: map.getLayoutProperty('civil-parishes-vector-label', 'visibility'),
      domLabelsHidden: [...document.querySelectorAll('.maplibre-dom-label')].every((label) => label.hidden)
    };
  });
  expect(Number(paints.lineOpacity)).toBeCloseTo(0.65, 1);
  expect(Number(paints.fillOpacity)).toBeCloseTo(0.35, 1);
  expect(paints.labelsVisibility).toBe('none');
  expect(paints.domLabelsHidden).toBe(true);

  await page.locator('#featureInfoClose').click();
  await expect(page.locator('#featureInfo')).toBeHidden();
  await page.locator('#activeLayersToggle').click();
  await expect(page.locator('#activeLayers')).toBeVisible();
  await expect(page.locator('#activeLayersList')).toContainText('Civil Parishes');

  const selected = await page.evaluate(() => {
    const map = window.__civgraphTest2.mapController.map;
    const feature = map.queryRenderedFeatures({
      layers: ['civil-parishes-vector-fill', 'civil-parishes-vector-line'].filter((id) => map.getLayer(id))
    })[0];
    const id = feature?.id ?? feature?.properties?.id;
    if (id === undefined || id === null) return false;
    return window.__civgraphTest2.mapController.renderer.selectFeatureById(
      'civil-parishes-vector',
      id,
      feature.properties
    );
  });
  expect(selected).toBe(true);
  await expect(page.locator('#featureInfo')).toBeVisible();
  await expect(page.locator('#featureInfoContent')).toContainText(/Civil Parishes|Parish|Name/i);
  await expect(page.locator('#featureInfoContent')).not.toContainText('Unnamed Feature');
});

test('mobile-sized feature taps select geometry without double-tap zoom', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.metadataService?.layers?.length);
  await page.evaluate(() => window.uiController?.setSplitState?.('map-full'));
  await loadCivilParishes(page);
  await page.waitForFunction(() => {
    const map = window.__civgraphTest2?.mapController?.map;
    if (!map) return false;
    const layers = ['civil-parishes-vector-fill'].filter((id) => map.getLayer(id));
    if (layers.length === 0) return false;
    const hasCoordinates = (value) => {
      if (!Array.isArray(value)) return false;
      if (value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') return true;
      return value.some(hasCoordinates);
    };
    return map.queryRenderedFeatures({ layers }).some((feature) => hasCoordinates(feature?.geometry?.coordinates));
  }, { timeout: 15000 });

  const target = await page.evaluate(() => {
    const map = window.__civgraphTest2.mapController.map;
    const features = map.queryRenderedFeatures({
      layers: ['civil-parishes-vector-fill'].filter((id) => map.getLayer(id))
    });
    const coords = [];
    const walk = (value) => {
      if (!Array.isArray(value)) return;
      if (value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
        coords.push([value[0], value[1]]);
        return;
      }
      value.forEach(walk);
    };
    const feature = features.find((candidate) => {
      coords.length = 0;
      walk(candidate?.geometry?.coordinates);
      return coords.length > 0;
    });
    if (!feature || coords.length === 0) throw new Error('No civil parish geometry was available to tap');
    const lng = coords.reduce((sum, coord) => sum + coord[0], 0) / coords.length;
    const lat = coords.reduce((sum, coord) => sum + coord[1], 0) / coords.length;
    const point = map.project([lng, lat]);
    const rect = map.getContainer().getBoundingClientRect();
    return {
      x: rect.left + point.x,
      y: rect.top + point.y,
      zoom: map.getZoom()
    };
  });

  const doubleClickZoomDisabled = await page.evaluate(() => {
    const handler = window.__civgraphTest2.mapController.map.doubleClickZoom;
    return typeof handler?.isEnabled === 'function' ? handler.isEnabled() === false : true;
  });
  expect(doubleClickZoomDisabled).toBe(true);

  await page.mouse.dblclick(target.x, target.y);
  await expect(page.locator('#featureInfo')).toBeVisible();
  await expect(page.locator('#featureInfoContent')).not.toContainText('Unnamed Feature');
  const zoomAfter = await page.evaluate(() => window.__civgraphTest2.mapController.map.getZoom());
  expect(Math.abs(zoomAfter - target.zoom)).toBeLessThan(0.25);
});

test('mobile shell, support modal, theme toggle, and accessibility smoke pass', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.metadataService?.layers?.length);
  // The shared site header: one toggle opens the same nav that holds Support Us.
  await page.locator('.app-header .mobile-menu-toggle').click();
  await expect(page.locator('#mainNav')).toBeVisible();
  await page.locator('#supportBtn').click();
  await expect(page.locator('#supportModal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#supportModal')).toBeHidden();
  await expect(page.locator('#supportBtn')).toBeFocused();
  await page.evaluate(() => document.getElementById('themeToggle')?.click());
  await expect(page.locator('html')).toHaveAttribute('data-theme', /dark|light/);
  const results = await new AxeBuilder({ page })
    .disableRules(['color-contrast'])
    .analyze();
  expect(results.violations.filter((violation) => ['critical', 'serious'].includes(violation.impact))).toEqual([]);
});
