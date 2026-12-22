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
  await page.waitForFunction(() => window.__civgraphTest2.app.elections?.activeBundle && document.querySelector('#electionPaneContent table, #electionPaneContent #animation'), null, { timeout: 60000 });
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

  test('a tie for most seats is drawn in stripes of the tied parties, keyed as shared, and named by first preferences', async ({ page }) => {
    // Owner, 13 Dec 2026 (w53-display-fixes): North Antrim 2022 elected five parties one seat each;
    // the map coloured it as whichever the file listed first.
    await page.setViewportSize({ width: 1280, height: 800 });
    const NIA_2022 = '#layers=election-northern-ireland-assembly-2022-05-05&lng=-6.2&lat=54.7&zoom=8.2&electionBody=Northern+Ireland+Assembly&electionDate=2022-05-05';
    await boot(page, NIA_2022);
    const ties = await page.evaluate(() => {
      const em = window.__civgraphTest2.app.elections;
      const t = em.tieStripes('winner');
      const parts = em.activeStyleParts();
      const testId = window.__civgraphTest2.app.mapController.mainToTest?.get(parts.sourceMapId) || parts.sourceMapId;
      const map = window.__civgraphTest2.app.mapController.map;
      return {
        tied: t.tied.map((x) => [x.result.constituency, x.lead.kind, x.lead.parties.length, x.result.winnerParty]),
        layer: Boolean(map.getLayer(`${testId}-election-ties`)),
        images: [...t.images.keys()].every((name) => map.hasImage(name)),
        counted: em.legendModel().items.reduce((n, item) => n + item.count, 0),
        results: em.currentResults().filter((r) => r.matched).length,
      };
    });
    const northAntrim = ties.tied.find(([name]) => name === 'North Antrim');
    expect(northAntrim?.slice(1, 3)).toEqual(['shared', 5]);
    expect(ties.layer).toBe(true);
    expect(ties.images).toBe(true);
    // The tied areas are keyed apart, not counted under the party a label names.
    expect(ties.counted).toBe(ties.results - ties.tied.length);
    const key = page.locator('#electionPartyStrip [data-election-notes]');
    await expect(key).toHaveAttribute('title', /Shared: no party won more seats than the others/);
    await expect(key.locator('.test2-map-legend__swatch--stripes')).toHaveCount(1);
    // Where one party would be named, a tie is written as one (owner, 13 Dec 2026): the area's
    // "Winning party" data; the stored winnerParty stays one party for the API.
    const winning = await page.evaluate(() => {
      const em = window.__civgraphTest2.app.elections;
      const id = em.activeStyleParts().sourceMapId;
      const result = em.currentResults().find((r) => r.constituency === 'North Antrim');
      const feature = em.enrichFeature({ mapId: id, properties: { PC_NAME: 'NORTH ANTRIM' }, name: 'North Antrim', featureName: 'North Antrim' });
      return { text: feature.properties?.['Winning party'], stored: result?.winnerParty };
    });
    expect(winning.text).toMatch(/^Tie \(.+, .+, .+, .+, .+\)$/);
    expect(winning.stored).toBeTruthy();
    // The mode picker's labels stay "Winner" and "Leading party"; each says on hover what it is based on.
    const picker = page.locator('#test2ElectionMode');
    if (await picker.count()) {
      await expect(picker.locator('option[value="winner"]')).toHaveText('Winner');
      await expect(picker.locator('option[value="winner"]')).toHaveAttribute('title', /most seats; ties are striped/);
      await expect(picker.locator('option[value="leadingParty"]')).toHaveAttribute('title', /most votes; under STV, first-preference votes/);
      await expect(page.locator('#test2ElectionModeHint')).toHaveText(/most seats/);
    }
    // Another mode has no stripes.
    const stillStriped = await page.evaluate(() => {
      const em = window.__civgraphTest2.app.elections;
      em.activeMode = 'turnout';
      em.applyActiveStyle();
      const id = em.activeStyleParts().sourceMapId;
      const testId = window.__civgraphTest2.app.mapController.mainToTest?.get(id) || id;
      return Boolean(window.__civgraphTest2.app.mapController.map.getLayer(`${testId}-election-ties`));
    });
    expect(stillStriped).toBe(false);
  });

  test('a colour ramp comes first in the strip, which still counts seats', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page, `${DAIL_2024}&electionMode=turnout`);
    await expect(page.locator('#electionPartyStrip [data-party]').first()).toBeVisible();
    await expect(page.locator('#electionPartyStrip .test2-party-strip__ramp')).toContainText('Turnout');
    await expect(page.locator('#test2MapLegend')).toHaveCount(0);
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

test.describe('hover cards', () => {
  const card = (page) => page.locator('#electionHoverCard');
  /** The election's areas drawn and the map still: hover queries need both. */
  const settled = (page) => page.waitForFunction(() => {
    const app = window.__civgraphTest2.app;
    const id = app.mapController.mainToTest?.get(app.elections.getActiveElectionStyleSourceMapId());
    return id && app.mapController.map.isSourceLoaded(`${id}-source`) && !app.mapController.map.isMoving();
  }, null, { timeout: 30000 });

  test('desktop: a constituency card follows the pointer and stays on the map; leaving hides it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page, '#layers=election-dil-ireann-2024-11-29&lng=-7.6&lat=53.4&zoom=7.6&electionBody=D%C3%A1il+%C3%89ireann&electionDate=2024-11-29');
    await settled(page);
    const box = await page.locator('#map').boundingBox();
    await expect.poll(async () => {
      await page.mouse.move(box.x + box.width * 0.45 + Math.random() * 4, box.y + box.height * 0.5, { steps: 3 });
      return card(page).isVisible();
    }, { timeout: 15000 }).toBe(true);
    await expect(card(page)).toHaveAttribute('data-card', 'area');
    await expect(card(page)).toHaveAttribute('role', 'tooltip');
    // The card is the contest the pane would open for that point.
    const expected = await page.evaluate(() => {
      const e = window.__civgraphTest2.app.elections;
      const text = document.querySelector('#electionHoverCard .test2-hover-card__title').textContent;
      const result = e.currentResults().find((r) => text.startsWith(r.constituency));
      return { text, winners: result ? result.candidates.filter((c) => c.elected).length : -1, quota: result?.quota };
    });
    expect(expected.winners).toBeGreaterThan(0);
    await expect(card(page).locator('.test2-hover-card__winners li')).toHaveCount(expected.winners);
    await expect(card(page)).toContainText('Turnout');
    await expect(card(page)).toContainText('Quota');
    await expect(card(page)).not.toContainText('Majority');
    await expect(card(page).locator('.test2-hover-card__shares li').first()).toBeVisible();
    // Inside the map at the right-hand edge too.
    await page.mouse.move(box.x + box.width - 8, box.y + box.height - 8, { steps: 4 });
    await page.waitForTimeout(300);
    const inside = await page.evaluate(() => {
      const c = document.getElementById('electionHoverCard');
      if (c.hidden) return true;
      const a = c.getBoundingClientRect();
      const m = document.getElementById('map').getBoundingClientRect();
      return a.left >= m.left && a.right <= m.right + 1 && a.top >= m.top && a.bottom <= m.bottom + 1;
    });
    expect(inside).toBe(true);
    await page.mouse.move(box.x + box.width / 2, box.y - 30);
    await expect(card(page)).toBeHidden();
  });

  test('desktop: a seat dot’s card names the candidate, their votes and the count they were elected at; keyboard focus on a seat group shows its constituency', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page, '#layers=election-dil-ireann-2024-11-29&lng=-7.6&lat=53.4&zoom=7.6&electionBody=D%C3%A1il+%C3%89ireann&electionDate=2024-11-29');
    // The seat group nearest the middle of the map, clear of the map's controls.
    const index = await page.evaluate(() => {
      const map = document.getElementById('map').getBoundingClientRect();
      const groups = [...document.querySelectorAll('.test2-election-seat-circle')];
      const distance = (el) => { const r = el.getBoundingClientRect(); return Math.hypot(r.left + r.width / 2 - (map.left + map.width / 2), r.top + r.height / 2 - (map.top + map.height / 2)); };
      return groups.indexOf(groups.filter((g) => g.querySelector('.test2-election-seat-dot')).sort((a, b) => distance(a) - distance(b))[0]);
    });
    const group = page.locator('.test2-election-seat-circle').nth(index);
    await expect(group).toBeVisible();
    const dot = group.locator('.test2-election-seat-dot').first();
    expect(await dot.getAttribute('title')).toBeNull();
    await dot.hover();
    await expect(card(page)).toHaveAttribute('data-card', 'seat');
    await expect(card(page)).toContainText('First preferences');
    await expect(card(page)).toContainText(/Elected at count \d+ of \d+/);
    // The count is the count table's stage for that candidate.
    const name = (await card(page).locator('.test2-hover-card__title').textContent()).trim();
    const stage = await page.evaluate((who) => {
      const e = window.__civgraphTest2.app.elections;
      const result = e.currentResults().find((r) => (r.candidates || []).some((c) => c.name === who && c.elected));
      const candidate = result.candidates.find((c) => c.name === who);
      const stages = e.countStages(result);
      return `Elected at count ${stages.displayCountForRaw(candidate.electedAt)} of ${stages.totalCountCount}`;
    }, name);
    await expect(card(page)).toContainText(stage);
    // The group says its seats in words too.
    await expect(group).toHaveAttribute('aria-label', /^Show election result for .+: .+\(.+\)/);
    await page.mouse.move(5, 5);
    await expect(card(page)).toBeHidden();
    await group.focus();
    await expect(card(page)).toBeVisible();
    await expect(card(page)).toHaveAttribute('data-card', 'area');
    await group.evaluate((el) => el.blur());
    await expect(card(page)).toBeHidden();
  });

  test('a first-past-the-post constituency shows its majority, not a quota', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page);
    await page.evaluate(async () => {
      const app = window.__civgraphTest2.app;
      const entry = app.elections.catalogue.elections.find((x) => /2019 UK general election/.test(x.displayTitle || ''));
      await app.openElection(entry.body, entry.date);
    });
    await page.waitForFunction(() => /2019 UK general/.test(window.__civgraphTest2.app.elections.activeEntry?.displayTitle || '') && window.__civgraphTest2.app.elections.currentResults().length > 10, null, { timeout: 60000 });
    const html = await page.evaluate(() => {
      const e = window.__civgraphTest2.app.elections;
      const result = e.currentResults().find((r) => Number(r.majority) > 0);
      e.showAreaHoverCard(result, { point: { x: 40, y: 40 } });
      return document.getElementById('electionHoverCard').innerText;
    });
    expect(html).toContain('Majority');
    expect(html).not.toContain('Quota');
  });

  test('touch: a tap still opens the results, and no card shows', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', storageState: { cookies: [], origins: [{ origin: new URL(test.info().project.use.baseURL || 'http://127.0.0.1:5050').origin, localStorage: [{ name: 'civgraph.electionsApi', value: '0' }, { name: 'civgraph.basemap', value: 'osm-tiles' }] }] } });
    const page = await context.newPage();
    await boot(page, '#layers=election-dil-ireann-2024-11-29&lng=-7.6&lat=53.4&zoom=7.4&electionBody=D%C3%A1il+%C3%89ireann&electionDate=2024-11-29');
    await settled(page);
    await page.waitForTimeout(1000);
    const box = await page.locator('#map').boundingBox();
    await page.touchscreen.tap(box.x + box.width * 0.4, box.y + box.height * 0.6);
    await expect(page.locator('#electionPaneBack')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#electionHoverCard')).toBeHidden();
    await context.close();
  });
});

test.describe('the transfers animation fits its pane', () => {
  // The Transfers tab draws with the SVG transfers view (packages/map/src/stv-transfers.mjs), the
  // default engine since 29 Nov 2026; stv-transfers.spec.cjs keeps the classic one on ?transfers=legacy.
  const CARLOW_KILKENNY = '#layers=election-dil-ireann-2024-11-29&lng=-7.2&lat=52.6&zoom=8&electionBody=D%C3%A1il+%C3%89ireann&electionDate=2024-11-29&electionView=animation&electionSelected=carlow+kilkenny';
  /** Rows drawn, sizes, and whether anything runs past the pane. */
  const state = (page) => page.evaluate(() => {
    const content = document.getElementById('electionPaneContent').getBoundingClientRect();
    const stage = document.querySelector('.stv-transfers__stage');
    const svg = stage.querySelector(':scope > svg');
    const rows = [...svg.querySelectorAll('.stv-transfers__row')];
    // The text as drawn: its computed size times the drawing's scale on screen.
    const scale = svg.getBoundingClientRect().width / (Number(svg.getAttribute('width')) || 1);
    const fonts = [...svg.querySelectorAll('text')]
      .filter((el) => getComputedStyle(el).display !== 'none').map((el) => parseFloat(getComputedStyle(el).fontSize) * scale);
    const right = Math.max(svg.getBoundingClientRect().right, ...rows.map((el) => el.getBoundingClientRect().right));
    return {
      rows: rows.length,
      width: Number(svg.getAttribute('width')),
      stageWidth: stage.clientWidth,
      minFont: Math.min(...fonts),
      overflowRight: right - content.right,
      // Nothing is cut off: the stage holds the whole drawing, sideways and down.
      clippedX: stage.scrollWidth - stage.clientWidth,
      clippedY: stage.scrollHeight - stage.clientHeight,
      compact: svg.classList.contains('stv-transfers__svg--compact'),
      pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  const ready = (page) => page.waitForFunction(() => document.querySelectorAll('.stv-transfers__stage > svg .stv-transfers__row').length > 10, null, { timeout: 60000 }).then(() => page.waitForTimeout(800));

  for (const [name, size] of [['desktop', { width: 1280, height: 800 }], ['tablet', { width: 820, height: 1180 }], ['phone', { width: 375, height: 812 }]]) {
    test(`${name}: every candidate drawn, nothing past the pane, no text under 11px, nothing clipped`, async ({ page }) => {
      await page.setViewportSize(size);
      await boot(page, CARLOW_KILKENNY);
      await ready(page);
      await expect(page.locator('#electionAnimationContainer')).toBeHidden();
      // The count plays by itself, each stage drawn afresh about every 2.6 s; a reader stops it to
      // read it, as the test does: measured while it played, a row could be replaced under the scroll.
      await expect(page.locator('.stv-transfers')).toHaveAttribute('data-playback', 'playing');
      await page.locator('.stv-transfers [data-act="play"]').click();
      await expect(page.locator('.stv-transfers')).toHaveAttribute('data-playback', 'paused');
      const s = await state(page);
      // Thirteen or more candidates, and the non-transferable pile.
      expect(s.rows).toBeGreaterThanOrEqual(14);
      expect(s.width).toBeLessThanOrEqual(s.stageWidth);
      expect(s.overflowRight).toBeLessThanOrEqual(2);
      expect(s.minFont).toBeGreaterThanOrEqual(10.9);
      expect(s.clippedX).toBeLessThanOrEqual(1);
      expect(s.clippedY).toBeLessThanOrEqual(1);
      expect(s.pageOverflow).toBeLessThanOrEqual(0);
      // Compact where the pane is narrower than 480px (a phone; a portrait tablet's pane beside the catalogue).
      if (size.width < 480) expect(s.compact).toBe(true);
      if (size.width >= 1280) expect(s.compact).toBe(false);
      // The last candidate can be scrolled to and read.
      const last = page.locator('.stv-transfers__stage > svg .stv-transfers__row').last();
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport();
      // Maximised, the drawing is laid out again for the room: every candidate on screen at once
      // where it fits (a desktop and a tablet do here).
      await page.locator('#electionPaneMaximise').click();
      await expect.poll(async () => (await state(page)).width, { timeout: 10000 }).toBeGreaterThanOrEqual(s.width);
      if (size.width >= 768) {
        await page.locator('#electionPaneContent').evaluate((el) => { el.scrollTop = 0; });
        await page.locator('.stv-transfers__stage').scrollIntoViewIfNeeded();
        await expect.poll(() => page.evaluate(() => {
          const pane = document.getElementById('electionPaneContent').getBoundingClientRect();
          return [...document.querySelectorAll('.stv-transfers__stage > svg .stv-transfers__row')].every((row) => row.getBoundingClientRect().bottom <= pane.bottom + 1);
        }), { timeout: 10000 }).toBe(true);
      }
      const after = await state(page);
      expect(after.overflowRight).toBeLessThanOrEqual(2);
      expect(after.width).toBeLessThanOrEqual(after.stageWidth);
    });
  }

  test('turning a phone lays it out again for the new width', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await boot(page, CARLOW_KILKENNY);
    await ready(page);
    const before = (await state(page)).width;
    await page.setViewportSize({ width: 812, height: 375 });
    await expect.poll(async () => (await state(page)).width, { timeout: 10000 }).toBeGreaterThan(before + 30);
    const s = await state(page);
    expect(s.overflowRight).toBeLessThanOrEqual(2);
    expect(s.width).toBeLessThanOrEqual(s.stageWidth);
    expect(s.minFont).toBeGreaterThanOrEqual(10.9);
  });
});

test.describe('same-named areas of one map (owner, 29 Nov 2026)', () => {
  // MapLibre's match as the map evaluates it, for the expressions the election paints with.
  const evaluate = (expression, props) => {
    if (!Array.isArray(expression)) return expression;
    const [op, ...args] = expression;
    if (op === 'get') return props[args[0]] ?? null;
    if (op === 'to-string') {
      const value = evaluate(args[0], props);
      return value === null || value === undefined ? '' : String(value);
    }
    if (op === 'match') {
      const input = evaluate(args[0], props);
      for (let i = 1; i < args.length - 1; i += 2) {
        if ((Array.isArray(args[i]) ? args[i] : [args[i]]).includes(input)) return evaluate(args[i + 1], props);
      }
      return evaluate(args[args.length - 1], props);
    }
    throw new Error(`unexpected operator ${op}`);
  };

  test('2009 local elections: the two Athlone areas (Roscommon, Westmeath) each take their own result', async ({ page }) => {
    const { emptyFlatGeobuf, emptyPmtiles, fulfillBytes } = require('./helpers/layer-data-stand-ins.cjs');
    const archive = emptyPmtiles({ vectorLayers: ['roi_lea_2008'] });
    const fgb = emptyFlatGeobuf({ LEA: 'Stand-in' });
    await page.route('https://data.civgraph.net/**', (route) => {
      const url = route.request().url();
      if (/\.pmtiles(\?|$)/.test(url)) return fulfillBytes(route, archive);
      if (/\.fgb(\?|$)/.test(url)) return fulfillBytes(route, fgb);
      return route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"type":"FeatureCollection","features":[]}' });
    });
    await boot(page, '#electionBody=Local+Authorities+of+Ireland&electionDate=2009-06-05');
    const state = await page.evaluate(() => {
      const app = window.__civgraphTest2.app;
      const em = app.elections;
      const sourceMapId = em.getActiveElectionStyleSourceMapId();
      const testId = app.mapController.mainToTest?.get(sourceMapId) || sourceMapId;
      const roscommon = em.activeBundle.results.find((r) => r.constituency === 'Athlone (Roscommon)');
      const westmeath = em.activeBundle.results.find((r) => r.constituency === 'Athlone (Westmeath)');
      const colour = (r) => em.colourForMode(em.activeMode, r);
      const hover = (props) => em.findResultForFeature(em.resultsByLayer.get(em.activeBundle.layerId), { mapId: sourceMapId, properties: props })?.constituency || null;
      return {
        sourceMapId,
        fill: app.mapController.map.getPaintProperty(`${testId}-fill`, 'fill-color'),
        roscommon: colour(roscommon),
        westmeath: colour(westmeath),
        hoverRoscommon: hover({ LEA: 'Athlone', COUNTY: 'ROSCOMMON', LEA_ID: 6 }),
        hoverWestmeath: hover({ LEA: 'Athlone', COUNTY: 'WESTMEATH', LEA_ID: 5 })
      };
    });
    expect(state.sourceMapId).toBe('roi-lea-2008');
    expect(evaluate(state.fill, { LEA: 'Athlone', LEA_ID: 6 })).toBe(state.roscommon);
    expect(evaluate(state.fill, { LEA: 'Athlone', LEA_ID: 5 })).toBe(state.westmeath);
    expect(state.hoverRoscommon).toBe('Athlone (Roscommon)');
    expect(state.hoverWestmeath).toBe('Athlone (Westmeath)');
  });
});

test.describe('the owner\'s requests of 18 Dec 2026 (w59-elections-ui)', () => {
  const NI_2023_ROWALLANE = '#electionBody=Local+Government+Districts&electionDate=2023-05-18&electionMode=winner&electionView=party&electionLocalMode=dea&electionSelected=rowallane';
  const IE_2024 = '#electionBody=Local+Authorities+of+Ireland&electionDate=2024-06-07&electionMode=winner&electionView=party&electionLocalMode=dea';
  const paneFacts = (page) => page.evaluate(() => {
    const content = document.getElementById('electionPaneContent').getBoundingClientRect();
    const table = document.querySelector('#electionPaneContent table');
    const rows = [...table.querySelectorAll('tbody tr.election-party-row')];
    const aside = document.querySelector('#electionPaneContent .election-contest-layout__aside');
    return {
      pane: Math.round(document.getElementById('electionResultsPane').getBoundingClientRect().height),
      partyRows: rows.length,
      partyRowsInView: rows.filter((row) => row.getBoundingClientRect().bottom <= content.bottom + 1).length,
      table: table.getBoundingClientRect().toJSON(),
      aside: aside?.getBoundingClientRect().toJSON() || null,
      content: content.toJSON()
    };
  });

  test('desktop: the pane opens tall enough for a contest\'s parties; its sources sit closed beside the table, which takes the width', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1000 });
    await boot(page, NI_2023_ROWALLANE);
    await expect(page.locator('#electionPaneContent [data-election-aside]')).toBeVisible();
    const facts = await paneFacts(page);
    expect(facts.pane).toBeGreaterThanOrEqual(440);
    expect(facts.partyRowsInView).toBe(facts.partyRows);
    // Beside, not below: the sources' column starts level with the table, to its right.
    expect(facts.aside.left).toBeGreaterThan(facts.table.right);
    expect(Math.abs(facts.aside.top - facts.table.top)).toBeLessThan(40);
    expect((facts.aside.right - facts.table.left) / facts.content.width).toBeGreaterThan(0.9);
    // One short closed line that names its sources and opens to every one, with the correction notes inside.
    const aside = page.locator('#electionPaneContent [data-election-aside]');
    await expect(aside).not.toHaveAttribute('open', '');
    const summary = aside.locator('summary');
    await expect(summary).toHaveText(/^Sources( \(\d+\))?( · Notes: .+)?$/);
    expect((await summary.boundingBox()).height).toBeLessThan(30);
    await summary.click();
    await expect(aside).toHaveAttribute('open', '');
    await expect(aside.locator('.test2-election-source-note, .test2-election-sources__list').first()).toBeVisible();
    // DUP is shown as "DUP", not "DUP (DUP)"; a label that says more keeps its bracket.
    const dup = page.locator('#electionPaneContent tr[data-party="Democratic Unionist Party"] td').nth(2);
    await expect(dup).toHaveText(/^\s*DUP\s*$/);
  });

  test('the party strip and the map draw each party in one colour: no grey chip for a party the map colours (NI 2023)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page, NI_2023_ROWALLANE);
    const check = await page.evaluate(() => {
      const em = window.__civgraphTest2.app.elections;
      const fold = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const hex = (c) => '#' + String(c).match(/\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
      // The map's colours for each party: its areas' (the legend counts them) and its seat dots'.
      const drawn = new Map();
      const add = (name, colour) => { if (name && colour) drawn.set(fold(name), [...(drawn.get(fold(name)) || []), String(colour).toLowerCase()]); };
      for (const item of em.legendModel().items) add(item.party, item.colour);
      for (const result of em.currentResults()) for (const c of result.candidates || []) if (c.elected) { const colour = em.mainPanePartyColour(c.party, c.colour); add(c.party, colour); add(c.partyName, colour); }
      const chips = [...document.querySelectorAll('#electionPartyStrip [data-party]')].map((chip) => ({ party: chip.dataset.party, colour: hex(getComputedStyle(chip.querySelector('.test2-party-strip__swatch')).backgroundColor) }));
      const table = [...document.querySelectorAll('#electionPaneContent tr.election-party-row')].map((row) => ({ party: row.dataset.party, colour: hex(getComputedStyle(row.children[1]).backgroundColor) }));
      return { chips, table, off: chips.filter((chip) => !(drawn.get(fold(chip.party)) || []).includes(chip.colour)) };
    });
    expect(check.chips.length).toBeGreaterThan(5);
    expect(check.off).toEqual([]);
    const chipOf = new Map(check.chips.map((chip) => [chip.party, chip.colour]));
    // The contest's table: the same colour as the chip (Sinn Féin's area fill aside, owner 13 Dec 2026).
    for (const row of check.table.filter((r) => r.party !== 'Sinn Féin' && chipOf.has(r.party))) expect(chipOf.get(row.party), row.party).toBe(row.colour);
    expect(chipOf.get('Democratic Unionist Party')).not.toBe('#6b7280');
  });

  test('desktop: the strip scrolls by its end buttons and by dragging, with no scroll bar; the buttons say where there is more', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page, IE_2024);
    const strip = page.locator('#electionPartyStrip');
    const list = strip.locator('.test2-party-strip__list');
    const back = strip.locator('[data-strip-scroll="back"]');
    const forward = strip.locator('[data-strip-scroll="forward"]');
    await expect(forward).toBeVisible();
    await expect(back).toBeDisabled();
    await expect(forward).toBeEnabled();
    await expect(forward).toHaveAttribute('aria-label', 'Scroll the parties right');
    expect(await list.evaluate((el) => getComputedStyle(el).scrollbarWidth)).toBe('none');
    expect(await list.evaluate((el) => el.offsetHeight - el.clientHeight)).toBe(0);
    // The button, by keyboard.
    await forward.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => list.evaluate((el) => el.scrollLeft)).toBeGreaterThan(100);
    await expect(back).toBeEnabled();
    await back.click();
    await expect.poll(() => list.evaluate((el) => el.scrollLeft)).toBe(0);
    // A drag with the mouse moves the row with the pointer, and is not a click on a chip.
    const box = await list.boundingBox();
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width - 20, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 120, y, { steps: 6 });
    await page.mouse.move(box.x + box.width - 220, y, { steps: 6 });
    await page.mouse.up();
    const dragged = await list.evaluate((el) => el.scrollLeft);
    expect(dragged).toBeGreaterThan(150);
    expect(dragged).toBeLessThan(260);
    // At the far end the forward button is disabled.
    await list.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
    await expect(forward).toBeDisabled();
    // A redraw of the strip (another mode) binds afresh: one listener set, the buttons still work.
    const app = await page.evaluate(() => { const em = window.__civgraphTest2.app.elections; em.activeMode = 'leadingParty'; em.applyActiveStyle(); return true; });
    expect(app).toBe(true);
    await expect(strip.locator('[data-strip-scroll="forward"]')).toBeVisible();
  });

  test('phone: the pane opens readable, the sources line sits under the table, the strip\'s buttons and a swipe both scroll it', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await boot(page, NI_2023_ROWALLANE);
    const facts = await paneFacts(page);
    expect(facts.pane).toBeGreaterThanOrEqual(360);
    expect(facts.partyRowsInView).toBe(facts.partyRows);
    // Under the table at this width, and closed.
    expect(facts.aside.top).toBeGreaterThanOrEqual(facts.table.bottom - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    const list = page.locator('#electionPartyStrip .test2-party-strip__list');
    const forward = page.locator('#electionPartyStrip [data-strip-scroll="forward"]');
    await expect(forward).toBeVisible();
    await forward.click();
    await expect.poll(() => list.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    // The list still scrolls natively (a finger): it is an overflow-x scroller.
    expect(await list.evaluate((el) => getComputedStyle(el).overflowX)).toBe('auto');
  });

  test('a height the reader sets is remembered; the default is readable', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page, NI_2023_ROWALLANE);
    expect((await paneFacts(page)).pane).toBeGreaterThanOrEqual(370);
    const resizer = page.locator('[data-election-pane-resize]');
    await resizer.focus();
    for (let i = 0; i < 5; i += 1) await page.keyboard.press('ArrowDown');
    const set = (await paneFacts(page)).pane;
    expect(set).toBeLessThan(330);
    await page.reload();
    await page.waitForFunction(() => window.__civgraphTest2?.restorePromise, null, { timeout: 60000 });
    await page.evaluate(() => window.__civgraphTest2.restorePromise);
    await page.waitForFunction(() => document.querySelector('#electionPaneContent table'), null, { timeout: 60000 });
    expect(Math.abs((await paneFacts(page)).pane - set)).toBeLessThanOrEqual(2);
  });

  test('short labels from the parties registry: R2C, 100R, WXIND', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1000 });
    await boot(page, IE_2024);
    const labels = await page.locator('#electionPartyStrip .test2-party-strip__label').allTextContents();
    expect(labels).toEqual(expect.arrayContaining(['R2C', 'WXIND']));
    expect(labels.some((label) => /Right to Ch|Wexford Ind/.test(label))).toBe(false);
  });
});

/**
 * The switch between Most votes and Most seats at the start of the party strip (owner, 20 Dec
 * 2026, w60-e23). Most seats is the colouring the map had, and still the one it opens in.
 */
test.describe('the Most votes / Most seats switch', () => {
  const NIA_2022 = '#layers=election-northern-ireland-assembly-2022-05-05&lng=-6.6&lat=54.65&zoom=7.4&electionBody=Northern+Ireland+Assembly&electionDate=2022-05-05';
  const UK_1892 = '#lng=-7.9&lat=53.4&zoom=6.2&electionBody=House+of+Commons+of+the+United+Kingdom&electionDate=1892-07-04';
  const button = (page, mode) => page.locator(`#electionPartyStrip [data-election-colouring="${mode}"]`);
  /** What the map draws now: its fill, its stripes, and the address. */
  const drawn = (page) => page.evaluate(() => {
    const em = window.__civgraphTest2.app.elections;
    const parts = em.activeStyleParts();
    return { mode: em.activeMode, fill: JSON.stringify(parts.style.fillColorExpression), tied: (parts.tieStripes?.tied || []).map((t) => t.result.constituency), hash: window.location.hash };
  });

  test('desktop: opens on Most seats as before; Most votes recolours the map, the address and the Style picker, and back', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page, NIA_2022);
    const group = page.getByRole('group', { name: 'Colour the map by' });
    await expect(group.getByRole('button')).toHaveText([/Most votes/, /Most seats/]);
    await expect(button(page, 'winner')).toHaveAttribute('aria-pressed', 'true');
    await expect(button(page, 'topVotes')).toHaveAttribute('aria-pressed', 'false');
    const seats = await drawn(page);
    expect(seats.mode).toBe('winner');
    expect(seats.tied).toContain('North Antrim');

    await button(page, 'topVotes').click();
    await expect(button(page, 'topVotes')).toHaveAttribute('aria-pressed', 'true');
    await expect(button(page, 'winner')).toHaveAttribute('aria-pressed', 'false');
    const votes = await drawn(page);
    expect(votes.mode).toBe('topVotes');
    expect(votes.fill).not.toBe(seats.fill);
    // North Antrim elected five parties one seat each: a tie for seats, but the DUP had most votes.
    expect(votes.tied).toEqual([]);
    expect(votes.hash).toContain('electionMode=topVotes');
    expect(await page.locator('#test2ElectionMode').inputValue()).toBe('topVotes');
    // The chips are the seats still, as the results table has them.
    await expect(page.locator('#electionPartyStrip .test2-party-strip__heading')).toContainText('Seats won');

    await button(page, 'winner').click();
    await expect(button(page, 'winner')).toHaveAttribute('aria-pressed', 'true');
    const again = await drawn(page);
    expect([again.fill, again.tied]).toEqual([seats.fill, seats.tied]);
  });

  test('an address with the mode opens in it; the Style picker moves the switch, and neither button is pressed in a third colouring', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page, `${NIA_2022}&electionMode=topVotes`);
    await expect(button(page, 'topVotes')).toHaveAttribute('aria-pressed', 'true');
    const pick = (mode) => page.locator('#test2ElectionMode').evaluate((select, value) => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); }, mode);
    await pick('turnout');
    await expect(button(page, 'topVotes')).toHaveAttribute('aria-pressed', 'false');
    await expect(button(page, 'winner')).toHaveAttribute('aria-pressed', 'false');
    await pick('winner');
    await expect(button(page, 'winner')).toHaveAttribute('aria-pressed', 'true');
  });

  test('keyboard: Tab reaches both buttons, Enter and Space press them, and the focus stays on the one pressed', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page, NIA_2022);
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-election-colouring'));
    await button(page, 'topVotes').focus();
    await page.keyboard.press('Enter');
    await expect(button(page, 'topVotes')).toHaveAttribute('aria-pressed', 'true');
    expect(await focused()).toBe('topVotes');
    await page.keyboard.press('Tab');
    expect(await focused()).toBe('winner');
    expect(await button(page, 'winner').evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
    await page.keyboard.press('Space');
    await expect(button(page, 'winner')).toHaveAttribute('aria-pressed', 'true');
    expect(await focused()).toBe('winner');
    await page.keyboard.press('Shift+Tab');
    expect(await focused()).toBe('topVotes');
  });

  test('phone: one word a button, the full name kept, nothing wider than the screen, and the chips still scroll', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await boot(page, NIA_2022);
    const votes = page.getByRole('button', { name: 'Most votes' });
    await expect(votes).toBeVisible();
    expect(await votes.evaluate((el) => /** @type {HTMLElement} */ (el).innerText.trim())).toBe('Votes');
    const box = await votes.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(24);
    expect(box.width).toBeGreaterThanOrEqual(24);
    await votes.click();
    await expect(votes).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    const strip = await page.locator('#electionPartyStrip').boundingBox();
    expect(strip.height).toBeLessThanOrEqual(36);
    const list = page.locator('#electionPartyStrip .test2-party-strip__list');
    expect((await list.boundingBox()).width).toBeGreaterThan(90);
    await page.locator('#electionPartyStrip [data-strip-scroll="forward"]').click();
    await expect.poll(() => list.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  });

  test('both themes: each button\'s words stand out from its ground, pressed or not', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const colorScheme of /** @type {Array<'light' | 'dark'>} */ (['light', 'dark'])) {
      await page.emulateMedia({ colorScheme });
      await boot(page, NIA_2022);
      const ratios = await page.locator('[data-election-colouring]').evaluateAll((buttons) => buttons.map((el) => {
        // The page's colours as bytes, whatever notation the browser gives them in.
        const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const lum = (colour) => {
          ctx.fillStyle = colour;
          ctx.fillRect(0, 0, 1, 1);
          const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const own = getComputedStyle(el).backgroundColor;
        const ground = /, 0\)$|transparent/.test(own) ? getComputedStyle(el.parentElement).backgroundColor : own;
        const [a, b] = [lum(getComputedStyle(el).color), lum(ground)].sort((x, y) => y - x);
        return (a + 0.05) / (b + 0.05);
      }));
      expect(ratios).toHaveLength(2);
      for (const ratio of ratios) expect(ratio, colorScheme).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('areas returned unopposed keep their seats colour and the key says so; a tie and missing votes are striped apart', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page, UK_1892);
    await button(page, 'topVotes').click();
    const key = await page.evaluate(() => {
      const em = window.__civgraphTest2.app.elections;
      const unopposed = em.currentResults().filter((r) => r.matched && (r.candidates || []).length && r.candidates.every((c) => /unopposed/i.test(c.status))).length;
      return { unopposed, notes: em.legendModel().keyNotes };
    });
    expect(key.unopposed).toBeGreaterThan(0);
    expect(key.notes).toContainEqual({ kind: 'note', text: 'Returned unopposed: no votes, so coloured by seats won', count: key.unopposed });
    // No election with a map has an exact tie on votes, or votes missing for one candidate, so two
    // contests are changed here to show both.
    const striped = await page.evaluate(() => {
      const app = window.__civgraphTest2.app;
      const em = app.elections;
      const polled = em.activeBundle.results.filter((r) => r.matched && (r.candidates || []).length === 2 && r.candidates.every((c) => c.firstPrefs > 0) && r.candidates[0].party !== r.candidates[1].party);
      const [tie, missing] = polled;
      tie.candidates.forEach((c) => { c.firstPrefs = 1000; });
      missing.candidates[1].firstPrefs = null;
      missing.candidates[1].votes = null;
      em.applyActiveStyle();
      const parts = em.activeStyleParts();
      const id = app.mapController.mainToTest?.get(parts.sourceMapId) || parts.sourceMapId;
      const map = app.mapController.map;
      return { names: [tie.constituency, missing.constituency], tied: parts.tieStripes.tied.map((t) => [t.result.constituency, t.lead.kind]), layer: Boolean(map.getLayer(`${id}-election-ties`)), images: [...parts.tieStripes.images.keys()].every((name) => map.hasImage(name)) };
    });
    expect(striped.tied).toContainEqual([striped.names[0], 'votes']);
    expect(striped.tied).toContainEqual([striped.names[1], 'no-votes']);
    expect([striped.layer, striped.images]).toEqual([true, true]);
  });

  test('not in a presidential election shown by area, nor a referendum', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page, '#lng=-7.9&lat=53.4&zoom=6.2&electionBody=President+of+Ireland&electionDate=2025-10-24');
    await expect(page.locator('#electionPartyStrip')).toBeVisible();
    await expect(page.locator('[data-election-colouring]')).toHaveCount(0);
    expect(await page.locator('#test2ElectionMode option[value="topVotes"]').count()).toBe(0);
  });
});
