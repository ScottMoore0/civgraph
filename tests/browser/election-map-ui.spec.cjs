const { test, expect } = require('./helpers/no-tile-network.cjs');

/**
 * The election view's interface changes the owner approved on 28 Nov 2026 (map UI review, items
 * 2 to 6): the party strip above the timeline, the results pane's maximise and minimise, the
 * transfers animation fitted to its space, the selection drawn as an outline, and the hover cards.
 */

test.use({ serviceWorkers: 'block' });
test.setTimeout(120000);

const DAIL_2024 = '#layers=election-dil-ireann-2024-11-29&lng=-7.9&lat=53.4&zoom=6.6&electionBody=D%C3%A1il+%C3%89ireann&electionDate=2024-11-29';

async function boot(page, hash = DAIL_2024) {
  await page.goto(`/maps/${hash}`);
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise, null, { timeout: 60000 });
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForFunction(() => window.__civgraphTest2.app.elections?.activeBundle && document.querySelector('#electionPaneContent table'), null, { timeout: 60000 });
}

test.describe('the party strip above the timeline', () => {
  test('desktop: seats won by party, largest first, as the results table counts them; no legend box over the map', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page);
    const strip = page.locator('#electionPartyStrip');
    await expect(strip).toBeVisible();
    await expect(strip.locator('.test2-party-strip__heading')).toContainText('Seats won');
    // Just above the slider, in the map column: it covers none of the map.
    const boxes = await page.evaluate(() => {
      const box = (/** @type {string} */ id) => document.getElementById(id)?.getBoundingClientRect();
      return { strip: box('electionPartyStrip'), timeline: box('timelineSlider'), map: box('map') };
    });
    expect(Math.abs(boxes.strip.bottom - boxes.timeline.top)).toBeLessThanOrEqual(1);
    expect(boxes.map.bottom).toBeLessThanOrEqual(boxes.strip.top + 1);
    const chips = await strip.locator('[data-party]').evaluateAll((items) => items.map((item) => ({ party: item.dataset.party, title: item.getAttribute('title'), count: Number(item.querySelector('.test2-party-strip__count').textContent.replace(/\D/g, '')) })));
    expect(chips.length).toBeGreaterThan(5);
    for (let i = 1; i < chips.length; i += 1) expect(chips[i - 1].count).toBeGreaterThanOrEqual(chips[i].count);
    // The same seats as the party table of the results pane.
    const firstRow = await page.evaluate(() => {
      const row = document.querySelector('#electionPaneContent table tbody tr');
      const cells = [...row.querySelectorAll('td')].map((td) => td.textContent.trim());
      return cells;
    });
    expect(firstRow.some((cell) => cell.startsWith(String(chips[0].count)))).toBe(true);
    expect(chips[0].title).toMatch(/^Fianna Fáil: \d+ seats$/);
    await expect(page.locator('#test2MapLegend')).toHaveCount(0);
    // The SVG download moved with the parties.
    await expect(strip.locator('[data-map-image-export]')).toHaveAttribute('aria-label', 'Download map (SVG)');
  });

  test('a colour ramp stays in the legend box; the strip still counts seats', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page, `${DAIL_2024}&electionMode=turnout`);
    await expect(page.locator('#electionPartyStrip [data-party]').first()).toBeVisible();
    await expect(page.locator('#test2MapLegend .test2-map-legend__ramp')).toHaveCount(1);
    await expect(page.locator('#test2MapLegend .test2-map-legend__list li')).toHaveCount(0);
  });

  test('phone: one row that scrolls sideways by keyboard, never the page; the map keeps its minimum height', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await boot(page);
    const list = page.locator('#electionPartyStrip .test2-party-strip__list');
    await expect(list).toBeVisible();
    const sizes = await list.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth, rows: new Set([...el.children].map((c) => Math.round(c.getBoundingClientRect().top))).size }));
    expect(sizes.scroll).toBeGreaterThan(sizes.client);
    expect(sizes.rows).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await list.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => list.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    // Chips are words too, for a screen reader: the party in full and its seats.
    await expect(list.locator('[data-party] .visually-hidden').first()).toHaveText(/^.+: \d+ seats?$/);
  });

  test('the results pane cannot be dragged so tall that the strip eats the map', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page);
    const resizer = page.locator('[data-election-pane-resize]');
    await resizer.focus();
    await page.keyboard.press('Home');
    const heights = await page.evaluate(() => ({
      map: document.getElementById('map').getBoundingClientRect().height,
      min: parseFloat(getComputedStyle(document.body).getPropertyValue('--map-min-height')) || 220
    }));
    expect(heights.map).toBeGreaterThanOrEqual(heights.min - 2);
  });
});

test.describe('the results pane maximises and minimises from its header', () => {
  const sizes = (page) => page.evaluate(() => ({
    pane: Math.round(document.getElementById('electionResultsPane').getBoundingClientRect().height),
    map: Math.round(document.getElementById('map').getBoundingClientRect().height),
    timeline: Math.round(document.getElementById('timelineSlider').getBoundingClientRect().height),
    header: Math.round(document.querySelector('.app-header')?.getBoundingClientRect().height || 0),
    overflow: document.documentElement.scrollWidth - window.innerWidth
  }));

  test('desktop: maximise hides the map and keeps the timeline; minimise folds to the header; the session remembers', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page);
    const maximise = page.locator('#electionPaneMaximise');
    const fold = page.locator('#electionPaneCollapse');
    await expect(maximise).toHaveAttribute('aria-pressed', 'false');
    await expect(maximise).toHaveAttribute('aria-label', 'Maximise the election results');
    const before = await sizes(page);
    await maximise.click();
    await expect(maximise).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#map')).toBeHidden();
    await expect(page.locator('#timelineSlider')).toBeVisible();
    await expect(page.locator('#electionPartyStrip')).toBeHidden();
    const big = await sizes(page);
    expect(big.pane).toBeGreaterThanOrEqual(800 - big.header - big.timeline - 4);
    // The tables get the room: nothing is pushed off the page.
    expect(big.overflow).toBeLessThanOrEqual(0);
    // Back to the pane's own height, and the map is drawn at its size again.
    await maximise.click();
    await expect(maximise).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(async () => (await sizes(page)).pane).toBe(before.pane);
    await expect.poll(() => page.evaluate(() => {
      const map = window.__civgraphTest2.app.mapController.map;
      return Math.abs(map.getCanvas().clientHeight - map.getContainer().clientHeight) <= 1 && map.getContainer().clientHeight > 200;
    })).toBe(true);
    // Minimise, then maximise straight from the folded bar.
    await fold.click();
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(async () => (await sizes(page)).pane).toBe(40);
    await maximise.click();
    await expect(maximise).toHaveAttribute('aria-pressed', 'true');
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    // Remembered for the tab's session: a reload opens it maximised.
    await page.reload();
    await page.waitForFunction(() => window.__civgraphTest2?.app?.elections?.activeBundle && document.querySelector('#electionPaneContent table'), null, { timeout: 60000 });
    await expect(page.locator('#electionPaneMaximise')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => sessionStorage.getItem('civgraph:test2:electionPaneSize'))).toBe('maximised');
  });

  test('keyboard: the buttons take Enter and Space and say what they do', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page);
    const maximise = page.locator('#electionPaneMaximise');
    await maximise.focus();
    await page.keyboard.press('Enter');
    await expect(maximise).toHaveAttribute('aria-pressed', 'true');
    await expect(maximise).toHaveAttribute('aria-label', 'Restore the map and the results to their sizes');
    await page.keyboard.press('Space');
    await expect(maximise).toHaveAttribute('aria-pressed', 'false');
    await page.locator('#electionPaneCollapse').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#electionPaneCollapse')).toHaveAttribute('aria-expanded', 'false');
  });

  test('phone: maximised results fill the screen under the header and the timeline; restore brings the map back', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await boot(page);
    await page.locator('#electionPaneMaximise').click();
    await expect(page.locator('#map')).toBeHidden();
    const big = await sizes(page);
    expect(big.pane).toBeGreaterThanOrEqual(812 - big.header - big.timeline - 4);
    expect(big.overflow).toBeLessThanOrEqual(0);
    // The phone's one-pane mode: showing the catalogue, the results keep to their own height.
    await page.locator('.mobile-pane-toggle').click();
    await expect.poll(() => page.evaluate(() => document.body.dataset.splitState)).toBe('info-full');
    expect((await sizes(page)).pane).toBeLessThan(812 * 0.5);
    await page.locator('.mobile-pane-toggle').click();
    await expect.poll(() => page.evaluate(() => document.body.dataset.splitState)).not.toBe('info-full');
    await page.locator('#electionPaneMaximise').click();
    await expect(page.locator('#map')).toBeVisible();
    expect((await sizes(page)).map).toBeGreaterThan(150);
  });
});

test.describe('a selected or hovered area is outlined, not filled', () => {
  test('a constituency: an orange outline over a casing from one overlay, the party colours untouched; hover is thinner; a dark base map takes a white casing', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page, '#layers=election-dil-ireann-2024-11-29&lng=-7.3&lat=53.5&zoom=8.2&electionBody=D%C3%A1il+%C3%89ireann&electionDate=2024-11-29');
    const layer = await page.evaluate(() => window.__civgraphTest2.app.elections.getActiveElectionStyleSourceMapId());
    const testId = await page.evaluate((id) => window.__civgraphTest2.app.mapController.mainToTest?.get(id) || id, layer);
    const fillBefore = await page.evaluate((id) => JSON.stringify(window.__civgraphTest2.app.mapController.map.getPaintProperty(`${id}-fill`, 'fill-color')), testId);
    await page.waitForFunction((id) => window.__civgraphTest2.app.mapController.map.isSourceLoaded(`${id}-source`), testId, { timeout: 30000 });
    const box = await page.locator('#map').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForFunction((id) => window.__civgraphTest2.app.mapController.map.queryRenderedFeatures({ layers: [`${id}-fallback-selected-line`] }).length > 0, testId, { timeout: 15000 });
    const state = await page.evaluate((id) => {
      const map = window.__civgraphTest2.app.mapController.map;
      const order = map.getStyle().layers.map((l) => l.id);
      return {
        fills: [`${id}-hover`, `${id}-selected-fill`, `${id}-fallback-selected-fill`].filter((l) => map.getLayer(l)),
        stroke: map.getPaintProperty(`${id}-fallback-selected-line`, 'line-color'),
        casing: map.getPaintProperty(`${id}-fallback-selected-casing`, 'line-color'),
        above: order.indexOf(`${id}-fallback-selected-line`) > order.indexOf(`${id}-fill`) && order.indexOf(`${id}-fallback-selected-casing`) < order.indexOf(`${id}-fallback-selected-line`),
        fill: JSON.stringify(map.getPaintProperty(`${id}-fill`, 'fill-color'))
      };
    }, testId);
    expect(state.fills).toEqual([]);
    expect(state.stroke).toBe('#FF7A1A');
    expect(state.casing).toBe('#1f2937');
    expect(state.above).toBe(true);
    expect(state.fill).toBe(fillBefore);
    // Hover another area: a thinner outline of its own.
    await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.2);
    await page.waitForFunction((id) => window.__civgraphTest2.app.mapController.map.queryRenderedFeatures({ layers: [`${id}-fallback-hover-line`] }).length > 0, testId, { timeout: 15000 });
    // The dark base map, chosen in Map Settings: the casing turns white.
    await page.locator('#baseMapSelect').selectOption('openfreemap-dark', { force: true });
    await expect.poll(() => page.evaluate((id) => window.__civgraphTest2.app.mapController.map.getPaintProperty(`${id}-fallback-selected-casing`, 'line-color'), testId), { timeout: 15000 }).toBe('#ffffff');
  });
});
