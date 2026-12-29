const { test, expect } = require('./helpers/no-tile-network.cjs');

/**
 * Boundary changes on the timeline slider (reviewer report, Phelim, 2026-11-01).
 *
 * He loaded Counties of Ireland 1927 and 1955 and dragged the slider: the colours stayed the
 * same, small changes were impossible to see, and nothing was highlighted. Only Play mode drew
 * an overlay, and for Counties that overlay covered the whole island.
 *
 * Every step of the slider now draws what changed at the edition selected, since the edition
 * directly before it, whichever way the slider moved (data/timeline-changes/,
 * scripts/build/timeline-changes.py; Phelim Birch, 27 Nov 2026), a "Highlight" switch turns that
 * off and is remembered, and the "N changes" button beside the date lists the changes with a
 * zoom-to for each, and a "Changes since" menu for an earlier edition.
 *
 * Steps go through window.__civgraphTest2.timeline.setIndex, the same applyIndex the slider's
 * change event and the previous/next buttons call, because it returns the promise that
 * settles once the swap (and the highlight) is done.
 */

const BOOT_TIMEOUT = 45000;

async function bootApp(page) {
  await page.goto('/maps/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__civgraphTest2BootStarted === true, null, { timeout: BOOT_TIMEOUT });
  await page.waitForFunction(() => typeof window.__civgraphTest2?.whenIdle === 'function', null, { timeout: BOOT_TIMEOUT });
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
}

/** Open `mapId` and wait until the slider offers its series. */
async function openSeries(page, mapId) {
  await page.evaluate(async (id) => { await window.__civgraphTest2.app.loadMap(id); }, mapId);
  await page.waitForFunction(() => (window.__civgraphTest2?.timeline?.getItems()?.length || 0) >= 2, null, { timeout: 30000 });
}

async function indexOf(page, mapId) {
  return page.evaluate((id) => window.__civgraphTest2.timeline.getItems().findIndex((item) => item.mapId === id), mapId);
}

async function stepTo(page, index) {
  await page.evaluate(async (i) => {
    await window.__civgraphTest2.timeline.setIndex(i);
  }, index);
}

const changes = (page) => page.evaluate(() => window.__civgraphTest2.timeline.getChanges());

test.describe('boundary changes on the timeline', () => {
  test.setTimeout(120000);

  test('the 1 April 1944 divisions are a stop, and the AV counting areas have no slider', async ({ page }) => {
    await bootApp(page);
    // The 1944 map opened on the slider's last date, 2019: it was never one of its stops.
    await openSeries(page, 'eds-roi-1944');
    const i1944 = await indexOf(page, 'eds-roi-1944');
    expect(await indexOf(page, 'eds-roi-1943')).toBe(i1944 - 1);
    expect(await indexOf(page, 'eds-roi-1946')).toBe(i1944 + 1);
    await expect(page.locator('#timelineRange')).toHaveValue(String(i1944));

    // The other referendum maps are off the catalogue (owner, 9 Oct 2026), so this one has no series.
    await page.evaluate(async () => {
      const { app } = window.__civgraphTest2;
      await app.unloadMap('eds-roi-1944');
      await app.loadMap('av-referendum-2011');
    });
    await expect(page.locator('#timelineSlider')).toBeHidden();
  });

  test('the coastline has 13 dates and no changes button, as lines are not compared', async ({ page }) => {
    await bootApp(page);
    await openSeries(page, 'osni-ortho-coverage-2020');
    const ids = await page.evaluate(() => window.__civgraphTest2.timeline.getItems().map((item) => item.mapId));
    expect(ids).toEqual([2003, 2004, 2005, 2006, 2007, 2008, 2009, 2012, 2014, 2016, 2017, 2019, 2020].map((year) => `osni-ortho-coverage-${year}`));
    await expect(page.locator('#timelineSlider')).toBeVisible();
    await stepTo(page, 0);
    expect(await page.evaluate(() => window.__civgraphTest2.app.isMapLoaded('osni-ortho-coverage-2003'))).toBe(true);
    await expect(page.locator('#timelineChangesGroup')).toBeHidden();
  });

  test('each NUTS level steps through its own editions, the Settlement Development Limits say a month, and the Republic\'s settlements have no slider', async ({ page }) => {
    await bootApp(page);
    const app = (method, id) => page.evaluate(([m, x]) => window.__civgraphTest2.app[m](x), [method, id]);
    const ids = () => page.evaluate(() => window.__civgraphTest2.timeline.getItems().map((item) => item.mapId));
    const label = page.locator('#timelineLabel');
    for (const [level, years] of [[1, ['1981-1992', '1995', '1999', '2003-2021', '2024-2027']], [3, ['1981-1992', '1995', '1999', '2003-2013', '2016-2021', '2024-2027']]]) {
      await openSeries(page, `nuts-${level}-1999`);
      expect(await ids()).toEqual(years.map((year) => `nuts-${level}-${year}`));
      await expect(page.locator('#timelineSublabel')).toHaveText(`NUTS ${level}`);
      await app('unloadMap', `nuts-${level}-1999`);
      await expect(page.locator('#timelineSlider')).toBeHidden();
    }
    await openSeries(page, 'nuts-2-1999');
    expect(await ids()).toEqual(['nuts-2-1981-1992', 'nuts-2-1995', 'nuts-2-1999', 'nuts-2-all-ireland', 'nuts-2-2016-2021', 'nuts-2-2024-2027']);
    await stepTo(page, 4);
    await expect(label).toHaveText('2016');
    await expect(page.locator('#timelineSublabel')).toHaveText('NUTS 2');
    await expect(page.locator('#timelineRange')).toHaveAttribute('aria-valuetext', '2016, NUTS 2');
    await expect(page.locator('#timelineChanges')).toContainText('3 changes');
    await app('unloadMap', 'nuts-2-2016-2021');

    await openSeries(page, 'settlements-2015');
    await expect(label).toHaveText('Nov 2014');
    await expect(page.locator('#timelineSublabel')).toHaveText('Settlement Development Limits');
    await app('unloadMap', 'settlements-2015');
    await app('loadMap', 'roi-settlements-2011');
    await expect(page.locator('#timelineSlider')).toBeHidden();
  });

  test('at a phone\'s width the slider still says which NUTS level it steps through', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await bootApp(page);
    for (const level of [1, 2, 3]) {
      await openSeries(page, `nuts-${level}-1999`);
      const name = page.locator('#timelineSublabel');
      await expect(name).toBeVisible();
      await expect(name).toHaveText(`NUTS ${level}`);
      const box = await name.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { cut: el.scrollWidth > el.clientWidth, inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, seen: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.id };
      });
      expect(box).toEqual({ cut: false, inside: true, seen: 'timelineSublabel' });
      await page.screenshot({ path: test.info().outputPath(`nuts-${level}-phone.png`) });
      await page.evaluate((id) => window.__civgraphTest2.app.unloadMap(id), `nuts-${level}-1999`);
      await expect(page.locator('#timelineSlider')).toBeHidden();
    }
  });

  test('stepping the slider highlights the changes, forwards and backwards', async ({ page }) => {
    await bootApp(page);
    await page.evaluate(() => { try { localStorage.removeItem('civgraph:timelineHighlightChanges'); } catch {} });
    await openSeries(page, 'counties-ireland-1955');
    const i1927 = await indexOf(page, 'counties-ireland-1927');
    const i1955 = await indexOf(page, 'counties-ireland-1955');
    expect(i1927).toBeGreaterThanOrEqual(0);
    expect(i1955).toBe(i1927 + 1);

    // Back from 1955 to 1927: 1927's own changes, since 1922 (Phelim Birch, 27 Nov 2026), drawn.
    await stepTo(page, i1927);
    let state = await changes(page);
    expect(state.view?.kind).toBe('changes');
    expect(state.view.fromMapId).toBe('counties-ireland-1922');
    expect(state.view.toMapId).toBe('counties-ireland-1927');
    expect(state.view.drawn).toBe(true);
    expect(state.map?.renamed).toBeGreaterThan(0);

    // Forward again: the changes 1927 -> 1955, drawn, and few -- not the whole island.
    await stepTo(page, i1955);
    state = await changes(page);
    expect(state.view.fromMapId).toBe('counties-ireland-1927');
    expect(state.view.toMapId).toBe('counties-ireland-1955');
    expect(state.view.count).toBeGreaterThan(0);
    expect(state.view.count).toBeLessThan(20);
    expect(state.map?.areas).toBeGreaterThan(0);
    await expect(page.locator('#timelineChanges')).toHaveText(/\d+ changes?/);
  });

  test('the Highlight switch hides the highlight and is remembered', async ({ page }) => {
    await bootApp(page);
    await page.evaluate(() => { try { localStorage.removeItem('civgraph:timelineHighlightChanges'); } catch {} });
    await openSeries(page, 'counties-ireland-1955');
    const i1927 = await indexOf(page, 'counties-ireland-1927');
    await stepTo(page, i1927);
    expect((await changes(page)).map).not.toBeNull();

    const toggle = page.locator('#timelineHighlight');
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect((await changes(page)).map).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('civgraph:timelineHighlightChanges'))).toBe('0');

    // Still off after another step, and after a reload.
    await stepTo(page, i1927 + 1);
    expect((await changes(page)).map).toBeNull();
    await bootApp(page);
    await openSeries(page, 'counties-ireland-1955');
    await expect(page.locator('#timelineHighlight')).toHaveAttribute('aria-checked', 'false');

    await page.locator('#timelineHighlight').click();
    await stepTo(page, i1927);
    expect((await changes(page)).map).not.toBeNull();
  });

  test('the changes button lists the changes and zooms to one', async ({ page }) => {
    await bootApp(page);
    await page.evaluate(() => { try { localStorage.removeItem('civgraph:timelineHighlightChanges'); } catch {} });
    await openSeries(page, 'eds-1916-01-26');
    const i1916 = await indexOf(page, 'eds-1916-01-26');
    expect(i1916).toBeGreaterThan(0);
    await stepTo(page, i1916 - 1);
    await stepTo(page, i1916);

    const button = page.locator('#timelineChanges');
    await expect(button).toBeVisible();
    await button.click();
    const panel = page.locator('#timelineChangesPanel');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText(/Portstewart divided into Portstewart Rural and Portstewart Urban/i);
    const zoomButtons = panel.locator('[data-change-key]');
    expect(await zoomButtons.count()).toBeGreaterThan(0);

    const before = await page.evaluate(() => window.__civgraphTest2.mapController.map.getZoom());
    await zoomButtons.first().click();
    await page.waitForFunction((z) => Math.abs(window.__civgraphTest2.mapController.map.getZoom() - z) > 1, before, { timeout: 10000 });
    const center = await page.evaluate(() => window.__civgraphTest2.mapController.map.getCenter().toArray());
    // Portstewart, Co. Londonderry.
    expect(center[0]).toBeGreaterThan(-6.9);
    expect(center[0]).toBeLessThan(-6.5);
    expect(center[1]).toBeGreaterThan(55.05);
    expect(center[1]).toBeLessThan(55.3);
  });

  // Phelim, 20 Nov 2026: the heading names only when the changes took effect (the later
  // edition's date), the zoom button draws the app's zoom-to frame, and renames are listed.
  test('the heading names the later date; the zoom button is the zoom-to frame', async ({ page }) => {
    await bootApp(page);
    await page.evaluate(() => { try { localStorage.removeItem('civgraph:timelineHighlightChanges'); } catch {} });
    await openSeries(page, 'counties-ireland-1955');
    const i1927 = await indexOf(page, 'counties-ireland-1927');
    await stepTo(page, i1927);
    await stepTo(page, i1927 + 1);

    const button = page.locator('#timelineChanges');
    // The tooltip keeps the "since" context: both editions.
    await expect(button).toHaveAttribute('title', /^25 Oct 1927 to 01 Apr 1955: /);
    await button.click();
    const panel = page.locator('#timelineChangesPanel');
    await expect(panel.locator('.timeline-changes-panel__title')).toHaveText('Changes, 01 Apr 1955');
    const zoom = panel.locator('.timeline-changes-panel__zoom').first();
    await expect(zoom.locator('svg.timeline-changes-panel__zoom-icon path')).toHaveCount(4);
    await expect(zoom.locator('circle')).toHaveCount(0);
    expect(await zoom.locator('path').first().getAttribute('d')).toBe('M8 3H5a2 2 0 0 0-2 2v3');

    // Back from 1955 to 1927: 1927's own changes, which took effect then.
    await stepTo(page, i1927);
    await expect(panel.locator('.timeline-changes-panel__title')).toHaveText('Changes, 25 Oct 1927');
  });

  test('a rename is listed as its own kind, counted, keyed and outlined on the map', async ({ page }) => {
    await bootApp(page);
    await page.evaluate(() => { try { localStorage.removeItem('civgraph:timelineHighlightChanges'); } catch {} });
    await openSeries(page, 'counties-ireland');
    const i1957 = await indexOf(page, 'counties-ireland-1957');
    const iNow = await indexOf(page, 'counties-ireland');
    expect(iNow).toBe(i1957 + 1);
    await stepTo(page, i1957);
    await stepTo(page, iNow);

    const state = await changes(page);
    expect(state.view.changes.some((change) => change.type === 'renamed')).toBe(true);
    expect(state.map?.renamed).toBeGreaterThan(0);
    await page.locator('#timelineChanges').click();
    const panel = page.locator('#timelineChangesPanel');
    await expect(panel).toContainText('Laoighis renamed Laois');
    await expect(panel.locator('.timeline-changes-panel__type--renamed')).toHaveText(/Renamed/i);
    await expect(panel.locator('.timeline-changes-panel__summary')).toContainText(/\(1 rename\)/);
    await expect(panel.locator('.timeline-changes-panel__swatch--renamed')).toHaveCount(1);
  });

  test('the timeline row still fits a 375px phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 760 });
    await bootApp(page);
    await openSeries(page, 'counties-ireland-1955');
    const i1927 = await indexOf(page, 'counties-ireland-1927');
    await stepTo(page, i1927);
    const layout = await page.evaluate(() => {
      const slider = document.getElementById('timelineSlider');
      const box = (el) => el?.getBoundingClientRect();
      return {
        overflow: slider.scrollWidth - slider.clientWidth,
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
        button: box(document.getElementById('timelineChanges')),
        toggle: box(document.getElementById('timelineHighlight')),
        width: window.innerWidth
      };
    });
    expect(layout.overflow).toBeLessThanOrEqual(1);
    expect(layout.pageOverflow).toBeLessThanOrEqual(1);
    for (const rect of [layout.button, layout.toggle]) {
      expect(rect.width).toBeGreaterThan(0);
      expect(rect.left).toBeGreaterThanOrEqual(0);
      expect(rect.right).toBeLessThanOrEqual(layout.width);
    }
  });
});

/**
 * Phelim Birch, 27 Nov 2026: "Loading a map/selecting a map on the timeline should always load its
 * changes from the map that directly precedes it chronologically", with a "Changes since" menu at
 * the panel's top right for editions further back, in place of clicking one edition on the timeline
 * and then another. Before, a step described the pair the slider had just crossed: going back
 * listed the step undone (often "No changes" although the selected edition had changes of its own),
 * a pair not compared hid the button, and the first edition showed nothing.
 */
test.describe('changes since the preceding edition, and the "Changes since" menu', () => {
  test.setTimeout(120000);

  const panel = (page) => page.locator('#timelineChangesPanel');
  const openPanel = async (page) => {
    if (!(await panel(page).isVisible())) await page.locator('#timelineChanges').click();
    await expect(panel(page)).toBeVisible();
  };

  test('going back lists the selected edition\'s own changes, not the step just undone', async ({ page }) => {
    await bootApp(page);
    await page.evaluate(() => { try { localStorage.removeItem('civgraph:timelineHighlightChanges'); } catch {} });
    // Electoral wards: 1924-06-01 -> 1924-06-20 has 2 changes; 1924-06-20 -> 1925-04-01 has none.
    await openSeries(page, 'ded-1925-04-01');
    const i1925 = await indexOf(page, 'ded-1925-04-01');
    const i1924 = await indexOf(page, 'ded-1924-06-20');
    expect(i1924).toBe(i1925 - 1);
    await stepTo(page, i1924);
    let state = await changes(page);
    expect(state.view.fromMapId).toBe('ded-1924-06-01');
    expect(state.view.toMapId).toBe('ded-1924-06-20');
    expect(state.view.kind).toBe('changes');
    expect(state.view.count).toBe(2);
    await expect(page.locator('#timelineChanges')).toHaveText('2 changes');
    // The Previous button, as a reader steps: still the selected edition's own pair.
    await page.locator('#timelinePrev').click();
    await page.waitForFunction((id) => window.__civgraphTest2.timeline.getChanges().view?.toMapId === id, 'ded-1924-06-01', { timeout: 30000 });
    state = await changes(page);
    expect(state.view.fromMapId).toBe('ded-1924-04-01');
    // Forward again: 1925-04-01's own pair, which has none.
    await stepTo(page, i1925);
    state = await changes(page);
    expect(state.view.fromMapId).toBe('ded-1924-06-20');
    expect(state.view.kind).toBe('none');
    await expect(page.locator('#timelineChanges')).toHaveText('No changes');
  });

  test('a map opened from the catalogue is described since the edition before it', async ({ page }) => {
    await bootApp(page);
    await openSeries(page, 'counties-ireland-1955');
    await page.waitForFunction(() => window.__civgraphTest2.timeline.getChanges().view?.toMapId === 'counties-ireland-1955', null, { timeout: 30000 });
    const state = await changes(page);
    expect(state.view.fromMapId).toBe('counties-ireland-1927');
    expect(state.view.since.selected).toBe('counties-ireland-1927');
    await expect(page.locator('#timelineChanges')).toHaveText('2 changes');
  });

  test('the first edition says there is nothing earlier to compare', async ({ page }) => {
    await bootApp(page);
    await openSeries(page, 'counties-ireland-1922');
    await stepTo(page, 0);
    expect(await indexOf(page, 'counties-ireland-1915')).toBe(0);
    const state = await changes(page);
    expect(state.view.kind).toBe('first');
    expect(state.view.toMapId).toBe('counties-ireland-1915');
    expect(state.map).toBeNull();
    const button = page.locator('#timelineChanges');
    await expect(button).toBeVisible();
    await expect(button).toHaveText('First edition');
    await openPanel(page);
    await expect(panel(page).locator('.timeline-changes-panel__title')).toHaveText('First edition');
    await expect(panel(page)).toContainText('The first edition of this series: there is nothing earlier to compare it with.');
    await expect(panel(page).locator('select')).toHaveCount(0);
  });

  test('a pair not compared says so, and the button stays', async ({ page }) => {
    await bootApp(page);
    // NI local authorities: 1927 -> 1930 is not compared (index.json "unavailable"). The button used to vanish.
    // (Dáil 1947 -> 1959 was the example until the 1947 map was restored on 30 Nov 2026 and that pair compared.)
    await openSeries(page, 'local-authorities-1930');
    const i1930 = await indexOf(page, 'local-authorities-1930');
    const i1927 = await indexOf(page, 'local-authorities-1927');
    expect(i1927).toBe(i1930 - 1);
    await stepTo(page, i1930 + 1);
    await stepTo(page, i1930);
    expect((await changes(page)).view.kind).toBe('unavailable');
    await expect(page.locator('#timelineChanges')).toHaveText('Not compared');
  });

  test('the menu lists the earlier editions and lists every step since the one chosen', async ({ page }) => {
    await bootApp(page);
    await page.evaluate(() => { try { localStorage.removeItem('civgraph:timelineHighlightChanges'); } catch {} });
    await openSeries(page, 'counties-ireland');
    const iNow = await indexOf(page, 'counties-ireland');
    await stepTo(page, iNow - 1);
    await stepTo(page, iNow);
    await openPanel(page);
    const select = panel(page).locator('#timelineChangesSince');
    await expect(select).toBeVisible();
    // Labelled, newest first, the preceding edition chosen.
    await expect(page.getByLabel('Changes since')).toHaveCount(1);
    const options = await select.locator('option').evaluateAll((list) => list.map((o) => [o.value, o.textContent, o.selected]));
    expect(options.map((o) => o[0])).toEqual(['counties-ireland-1957', 'counties-ireland-1955', 'counties-ireland-1927', 'counties-ireland-1922', 'counties-ireland-1915']);
    expect(options[0][1]).toMatch(/\(previous edition\)$/);
    expect(options[0][2]).toBe(true);
    await expect(panel(page).locator('.timeline-changes-panel__group')).toHaveCount(0);

    // Since 1927: three steps, each under its date, oldest first, all drawn.
    await select.selectOption('counties-ireland-1927');
    await expect(panel(page).locator('.timeline-changes-panel__overall')).toHaveText('Changes since 25 Oct 1927: 3 steps, 5 changes, 336 ha in all.');
    const groups = panel(page).locator('.timeline-changes-panel__group');
    await expect(groups).toHaveCount(3);
    await expect(groups.locator('.timeline-changes-panel__group-title')).toHaveText(['01 Apr 1955', '01 Nov 1957', /\d{4}/]);
    await expect(groups.nth(2)).toContainText('Laoighis renamed Laois');
    await expect(panel(page).locator('.timeline-changes-panel__title')).toHaveText(/^Changes, 01 Apr 1955 to /);
    let state = await changes(page);
    expect(state.view.fromMapId).toBe('counties-ireland-1927');
    expect(state.view.steps).toBe(3);
    expect(state.view.count).toBe(5);
    expect(new Set(state.view.changes.map((c) => c.group))).toEqual(new Set([0, 1, 2]));
    expect(state.map?.markers).toBe(5);
    await expect(page.locator('#timelineChanges')).toHaveText('5 changes');
    // A zoom button in a group still finds its change.
    const before = await page.evaluate(() => window.__civgraphTest2.mapController.map.getZoom());
    await groups.nth(1).locator('.timeline-changes-panel__zoom').first().click();
    await page.waitForFunction((z) => Math.abs(window.__civgraphTest2.mapController.map.getZoom() - z) > 1, before, { timeout: 10000 });

    // By keyboard: the menu keeps focus when the list is written afresh.
    await openPanel(page);
    await panel(page).locator('#timelineChangesSince').focus();
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => window.__civgraphTest2.timeline.getChanges().view?.fromMapId === 'counties-ireland-1922', null, { timeout: 10000 });
    await expect(panel(page).locator('#timelineChangesSince')).toBeFocused();
    await expect(panel(page).locator('.timeline-changes-panel__group')).toHaveCount(4);

    // Another edition selected: back to the edition directly before it.
    await stepTo(page, iNow - 1);
    state = await changes(page);
    expect(state.view.toMapId).toBe('counties-ireland-1957');
    expect(state.view.fromMapId).toBe('counties-ireland-1955');
    expect(state.view.since.selected).toBe('counties-ireland-1955');
    expect(state.view.steps).toBe(1);
  });

  test('an address with two editions on together lists the later one since the earlier', async ({ page }) => {
    // Before the menu, two editions were compared by switching both on; such an address keeps both.
    await page.goto('/maps/#layers=counties-ireland-1927,counties-ireland', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.__civgraphTest2?.whenIdle === 'function', null, { timeout: BOOT_TIMEOUT });
    await page.evaluate(() => window.__civgraphTest2.restorePromise);
    await page.waitForFunction(() => {
      const view = window.__civgraphTest2?.timeline?.getChanges?.().view;
      return view?.toMapId === 'counties-ireland' && view?.fromMapId === 'counties-ireland-1927';
    }, null, { timeout: 45000 });
    const state = await changes(page);
    expect(state.view.since.selected).toBe('counties-ireland-1927');
    expect(state.view.steps).toBe(3);
    await openPanel(page);
    await expect(panel(page).locator('#timelineChangesSince')).toHaveValue('counties-ireland-1927');
    await expect(panel(page).locator('.timeline-changes-panel__overall')).toHaveText(/^Changes since 25 Oct 1927: 3 steps/);
  });

  test('the panel and its menu fit a 375px phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 760 });
    await bootApp(page);
    await openSeries(page, 'counties-ireland');
    const iNow = await indexOf(page, 'counties-ireland');
    await stepTo(page, iNow - 1);
    await stepTo(page, iNow);
    await openPanel(page);
    await panel(page).locator('#timelineChangesSince').selectOption('counties-ireland-1927');
    await expect(panel(page).locator('.timeline-changes-panel__group')).toHaveCount(3);
    const layout = await page.evaluate(() => {
      const box = (el) => el?.getBoundingClientRect();
      const host = document.getElementById('timelineChangesPanel');
      return {
        width: window.innerWidth,
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
        panelOverflow: host.scrollWidth - host.clientWidth,
        panel: box(host),
        select: box(document.getElementById('timelineChangesSince')),
        close: box(host.querySelector('.timeline-changes-panel__close'))
      };
    });
    expect(layout.pageOverflow).toBeLessThanOrEqual(1);
    expect(layout.panelOverflow).toBeLessThanOrEqual(1);
    for (const rect of [layout.select, layout.close]) {
      expect(rect.width).toBeGreaterThan(0);
      expect(rect.left).toBeGreaterThanOrEqual(layout.panel.left);
      expect(rect.right).toBeLessThanOrEqual(layout.panel.right);
    }
    // The menu and the close button share the top row, at the right.
    expect(Math.abs(layout.select.top - layout.close.top)).toBeLessThan(12);
    expect(layout.close.right).toBeGreaterThan(layout.panel.right - 24);
  });
});

/**
 * Phelim Birch, 28 Nov 2026: "Two finger scrolling the changes list zooms in/out on the map." The
 * panel sits inside the map's container, outside MapLibre's canvas, so MapLibre never saw the
 * wheel; the map controller's gesture fallbacks, listening on the whole container, took it for
 * the map and zoomed. A pane over the map is now the page's (packages/map/src/renderer/map-overlay.mjs):
 * scrolling it, with a trackpad, a wheel, a pinch or a finger, scrolls it and leaves the map be.
 * Wards 2012 (in force 22 May 2014) since 1993 lists 582 changes, Phelim's case.
 */
test.describe('scrolling a pane over the map scrolls the pane, not the map', () => {
  test.setTimeout(120000);

  const zoomOf = (page) => page.evaluate(() => window.__civgraphTest2.mapController.map.getZoom());
  const settle = (page) => page.evaluate(() => new Promise((resolve) => {
    // Past the fallback's frame check and its 140 ms wheel-end timer.
    setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(resolve)), 400);
  }));

  async function openWardsPanel(page) {
    await bootApp(page);
    await openSeries(page, 'wards-2012');
    const i2012 = await indexOf(page, 'wards-2012');
    expect(i2012).toBeGreaterThan(0);
    await stepTo(page, i2012 - 1);
    await stepTo(page, i2012);
    await page.locator('#timelineChanges').click();
    const panel = page.locator('#timelineChangesPanel');
    await expect(panel).toBeVisible();
    await expect(panel.locator('.timeline-changes-panel__item').first()).toBeVisible();
    const sizes = await panel.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
    expect(sizes.scroll).toBeGreaterThan(sizes.client * 2);
    return panel;
  }

  test('a trackpad or wheel scroll over the list scrolls it and does not zoom the map', async ({ page }) => {
    const panel = await openWardsPanel(page);
    await page.evaluate(() => window.__civgraphTest2.mapController.map.jumpTo({ zoom: 8 }));
    await settle(page);
    const before = await zoomOf(page);
    const item = panel.locator('.timeline-changes-panel__item').nth(2);
    const box = await item.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    // A two-finger trackpad scroll: a run of small wheel steps, downwards.
    for (let i = 0; i < 8; i += 1) await page.mouse.wheel(0, 60);
    await settle(page);
    expect(await panel.evaluate((el) => el.scrollTop)).toBeGreaterThan(100);
    expect(Math.abs((await zoomOf(page)) - before)).toBeLessThan(0.001);

    // Dispatched wheel events too (what the fallback listened to), and a pinch: ctrl + wheel.
    const result = await item.evaluate((el) => {
      const fire = (init) => {
        const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120, ...init });
        el.dispatchEvent(event);
        return event.defaultPrevented;
      };
      const plain = [0, 1, 2, 3].map(() => fire({}));
      const pinch = fire({ ctrlKey: true, deltaY: -40 });
      return { plain, pinch };
    });
    expect(result.pinch).toBe(true);
    await settle(page);
    expect(Math.abs((await zoomOf(page)) - before)).toBeLessThan(0.001);

    // Over the map itself a wheel still zooms it.
    const mapBox = await page.locator('#map .maplibregl-canvas').boundingBox();
    await page.mouse.move(mapBox.x + 80, mapBox.y + 80);
    await page.mouse.wheel(0, -300);
    await page.waitForFunction((z) => Math.abs(window.__civgraphTest2.mapController.map.getZoom() - z) > 0.05, before, { timeout: 10000 });
  });

  test('two editions are keyed under the map, and the list over it is a pane of its own', async ({ page }) => {
    await openWardsPanel(page);
    await expect(page.locator('#test2MapLegend')).toHaveCount(0);
    await expect(page.locator('#timelineChangesPanel')).toHaveAttribute('data-map-overlay', '');
    const styles = await page.locator('#timelineChangesPanel').evaluate((el) => {
      const style = getComputedStyle(el);
      return { overscroll: style.overscrollBehaviorY, touch: style.touchAction };
    });
    expect(styles.overscroll).toBe('contain');
    expect(styles.touch).toBe('pan-x pan-y');
  });
});

test.describe('on a phone, a finger on the list scrolls the list, not the map', () => {
  test.setTimeout(120000);
  test.use({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });

  test('a one-finger swipe up the list scrolls it and leaves the map where it was', async ({ page }) => {
    await bootApp(page);
    await openSeries(page, 'wards-2012');
    const i2012 = await indexOf(page, 'wards-2012');
    await stepTo(page, i2012 - 1);
    await stepTo(page, i2012);
    await page.locator('#timelineChanges').click();
    const panel = page.locator('#timelineChangesPanel');
    await expect(panel).toBeVisible();
    await expect(panel.locator('.timeline-changes-panel__item').first()).toBeVisible();
    const camera = () => page.evaluate(() => {
      const map = window.__civgraphTest2.mapController.map;
      return { ...map.getCenter(), zoom: map.getZoom() };
    });
    // The map may still be easing to the step's areas: the swipe is measured from a map at rest.
    await page.waitForFunction(() => !window.__civgraphTest2.mapController.map.isMoving());
    const before = await camera();
    const box = await panel.locator('.timeline-changes-panel__list').boundingBox();
    const x = box.x + box.width / 2;
    const top = Math.max(box.y + 20, 0);
    const bottom = Math.min(box.y + box.height - 20, top + 200);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await touch('touchStart', bottom);
    for (let step = 1; step <= 10; step += 1) await touch('touchMove', bottom - ((bottom - top) * step) / 10);
    await touch('touchEnd', top);
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 500)));
    expect(await panel.evaluate((el) => el.scrollTop)).toBeGreaterThan(40);
    const after = await camera();
    expect(Math.abs(after.lng - before.lng)).toBeLessThan(1e-6);
    expect(Math.abs(after.lat - before.lat)).toBeLessThan(1e-6);
    expect(Math.abs(after.zoom - before.zoom)).toBeLessThan(0.001);
  });
});
