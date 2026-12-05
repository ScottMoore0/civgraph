/**
 * The SVG transfers view (packages/map/src/stv-transfers.mjs) in the map app, the default engine
 * since 29 Nov 2026 (?transfers=legacy still shows the classic one). Real contests from the records build: NI Assembly 2022 Belfast East (stages,
 * fractional values), Dáil 2024 Tipperary North (counts, a bulk exclusion, the flow view and the
 * export), the 1996 Forum (D'Hondt seats). Desktop, phone and reduced-motion sizes; the keys; no
 * horizontal overflow; the switch: the SVG view by default, the classic engine on ?transfers=legacy.
 */
const { test, expect } = require('./helpers/no-tile-network.cjs');
const AxeBuilder = require('@axe-core/playwright').default;

const BELFAST_EAST = 'layers=election-northern-ireland-assembly-2022-05-05&electionSelected=belfast-east&electionView=animation';
const TIPP_NORTH = 'layers=election-dil-ireann-2024-11-29&electionSelected=tipperary-north&electionView=animation';
const FORUM = 'layers=election-northern-ireland-forum-for-political-dialogue-1996-05-30&electionSelected=belfast-east&electionView=animation';

test.setTimeout(120000);

/** @param {import('@playwright/test').Page} page @param {string} hash @param {string} [query] */
async function openTransfers(page, hash, query = '?transfers=svg') {
  await page.goto(`/maps/${query}#${hash}`);
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise, null, { timeout: 60000 });
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
}

/** @param {import('@playwright/test').Page} page */
const state = (page) => page.evaluate(() => {
  const root = document.querySelector('.stv-transfers');
  const svg = root?.querySelector('.stv-transfers__stage > svg');
  return {
    stage: Number(root?.dataset.stage),
    playback: root?.dataset.playback,
    heading: (root?.querySelector('.stv-transfers__heading')?.textContent || '').replace(/\s+/g, ' ').trim(),
    rows: root?.querySelectorAll('.stv-transfers__row').length || 0,
    svgWidth: Number(svg?.getAttribute('width') || 0),
    stageWidth: root?.querySelector('.stv-transfers__stage')?.clientWidth || 0,
    compact: Boolean(svg?.classList.contains('stv-transfers__svg--compact')),
  };
});

test('Belfast East 2022: plays, pauses and steps by the keys and the slider, Stage by Stage', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTransfers(page, BELFAST_EAST);
  await page.waitForSelector('.stv-transfers .stv-transfers__stage > svg');
  let s = await state(page);
  expect(s.playback).toBe('playing');
  expect(s.heading).toMatch(/^Stage \d+/);
  // Thirteen candidates and the non-transferable pile.
  expect(s.rows).toBe(14);
  await page.click('.stv-transfers [data-act="play"]');
  expect((await state(page)).playback).toBe('paused');
  await page.focus('.stv-transfers__stage');
  await page.keyboard.press('End');
  s = await state(page);
  expect(s.stage).toBe(10);
  expect(s.playback).toBe('finished');
  expect(s.heading).toBe('Stage 11 Exclusion of John Ross');
  await page.keyboard.press('ArrowLeft');
  expect((await state(page)).heading).toBe("Stage 10 Transfer of Peter McReynolds's surplus");
  await page.keyboard.press('Home');
  expect((await state(page)).heading).toBe('Stage 1 First preferences');
  await page.locator('.stv-transfers__slider').fill('2');
  s = await state(page);
  expect(s.heading).toBe('Stage 3 Exclusion of Eoin MacNeill');
  await expect(page.locator('.stv-transfers__notes')).toContainText("Joanne Bunting's surplus of 44 was not transferred at this stage.");
  // MacNeill was excluded at the end of stage 2: his row says so there, and is empty from stage 3.
  await page.locator('.stv-transfers__slider').fill('1');
  await expect(page.locator('.stv-transfers__row--excluded')).toHaveCount(1);
  await expect(page.locator('.stv-transfers__row--excluded .stv-transfers__name')).toHaveText('Eoin MacNeill');
  // Next animates one stage and stops.
  await page.click('.stv-transfers [data-act="next"]');
  await expect.poll(async () => (await state(page)).playback).toBe('paused');
  expect((await state(page)).stage).toBe(2);
  // Nothing runs off the pane sideways; the drawing fits its box.
  s = await state(page);
  expect(s.svgWidth).toBeLessThanOrEqual(s.stageWidth);
  const overflow = await page.evaluate(() => {
    const pane = document.getElementById('electionPaneContent');
    return pane.scrollWidth - pane.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(1);
  // The screen-reader table lists every stage.
  await expect(page.locator('.stv-transfers table th[scope="col"]')).toHaveCount(12);
  const axe = await new AxeBuilder({ page }).include('.stv-transfers').analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
});

test('phone: the compact rows fit 375px, and no text is smaller than 11px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openTransfers(page, BELFAST_EAST);
  await page.waitForSelector('.stv-transfers .stv-transfers__stage > svg');
  const s = await state(page);
  expect(s.compact).toBe(true);
  expect(s.svgWidth).toBeLessThanOrEqual(375);
  expect(s.svgWidth).toBeLessThanOrEqual(s.stageWidth);
  const smallest = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.stv-transfers__stage text')]
    .map((t) => parseFloat(getComputedStyle(t).fontSize))));
  expect(smallest).toBeGreaterThanOrEqual(11);
  const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(pageOverflow).toBeLessThanOrEqual(1);
  // The last candidate is drawn (the box grows rather than clipping).
  await expect(page.locator('.stv-transfers__row').last()).toBeAttached();
});

test('reduced motion: nothing plays by itself and stepping draws without animating', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1024, height: 900 }, storageState: { cookies: [], origins: [{ origin: new URL(test.info().project.use.baseURL || 'http://127.0.0.1:5050').origin, localStorage: [{ name: 'civgraph.electionsApi', value: '0' }, { name: 'civgraph.basemap', value: 'osm-tiles' }] }] } });
  const page = await context.newPage();
  await page.route(/tile\.openstreetmap|openfreemap|basemaps\.cartocdn|tile\.openstreetmap\.de/, (route) => route.fulfill({ status: 204, body: '' }));
  await openTransfers(page, TIPP_NORTH);
  await page.waitForSelector('.stv-transfers .stv-transfers__stage > svg');
  let s = await state(page);
  expect(s.playback).toBe('paused');
  expect(s.heading).toBe('Count 1 First preferences');
  await page.click('.stv-transfers [data-act="next"]');
  await page.click('.stv-transfers [data-act="next"]');
  s = await state(page);
  expect(s.heading).toBe('Count 3 Exclusion of Justin Phelan, Liam Minehan');
  // Nothing moves for a visible time. The reduced-motion rule (packages/ui/assets/base.css) cuts
  // every transition to 0.01ms rather than removing it, so pressing Next leaves two CSSTransitions
  // of that length on the button (background-color, scrollbar-color) for a frame, which a busy
  // machine counted once: not motion.
  const animations = await page.evaluate(() => (document.querySelector('.stv-transfers')?.getAnimations({ subtree: true }) ?? [])
    .filter((a) => !(Number(a.effect?.getComputedTiming().activeDuration) <= 1))
    .map((a) => `${a.constructor.name} ${a.transitionProperty || a.animationName || ''} ${a.effect?.getComputedTiming().activeDuration}ms on ${a.effect?.target?.getAttribute?.('class') || a.effect?.target?.tagName}`));
  expect(animations).toEqual([]);
  await context.close();
});

test('Tipperary North 2024: counts, the flow view, and an SVG download', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await openTransfers(page, TIPP_NORTH);
  await page.waitForSelector('.stv-transfers .stv-transfers__stage > svg');
  await page.click('.stv-transfers [data-act="play"]');
  await page.locator('.stv-transfers__slider').fill('2');
  expect((await state(page)).heading).toBe('Count 3 Exclusion of Justin Phelan, Liam Minehan');
  await page.click('.stv-transfers__view[data-view="flow"]');
  await expect(page.locator('.stv-transfers__stage > svg.stv-flow')).toBeVisible();
  await expect(page.locator('.stv-flow__node--parcel')).not.toHaveCount(0);
  await expect(page.locator('.stv-flow__column.is-current')).toHaveText(/^Count 3: Exclusion of Justin Phelan, Liam Minehan3$/);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('.stv-transfers [data-act="svg"]')]);
  expect(download.suggestedFilename()).toMatch(/^transfers-tipperary-north.*-flow\.svg$/);
  const text = await (await download.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString('utf8'));
  expect(text).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
  expect(text).not.toContain('var(');
});

test('the 1996 Forum: D\'Hondt seat by seat', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTransfers(page, FORUM);
  await page.waitForSelector('.stv-transfers .stv-transfers__stage > svg');
  await page.focus('.stv-transfers__stage');
  await page.keyboard.press('End');
  expect((await state(page)).heading).toBe('Seat 5 UUP: 8,608 ÷ 2');
  await expect(page.locator('.stv-transfers__threshold text')).toHaveText('Highest average 4,304');
  await expect(page.locator('.stv-transfers__view')).toHaveCount(0);
});

test('the switch: without ?transfers the SVG view draws the Transfers tab; ?transfers=legacy the classic engine', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTransfers(page, BELFAST_EAST, '');
  await page.waitForSelector('.stv-transfers .stv-transfers__stage > svg');
  await openTransfers(page, BELFAST_EAST, '?transfers=legacy');
  await page.waitForSelector('#electionAnimationContainer', { state: 'attached' });
  await expect(page.locator('.stv-transfers')).toHaveCount(0);
});

test('the classic engine on a phone stays inside its panel and the pane (owner, 5 Dec 2026, item 24)', async ({ page }) => {
  // Its container is an item of the results pane's grid, which widened to its content and cut off
  // its right-hand edge (11px past a 375px pane) until stages.css gave it min-width: 0.
  await page.setViewportSize({ width: 375, height: 812 });
  await openTransfers(page, BELFAST_EAST, '?transfers=legacy');
  await page.waitForSelector('#electionAnimationContainer.ev-compact #animation .candidateLabel', { timeout: 60000 });
  const fit = () => page.evaluate(() => {
    const container = document.getElementById('electionAnimationContainer').getBoundingClientRect();
    const panel = document.getElementById('electionAnimationContainer').parentElement;
    const box = panel.getBoundingClientRect();
    const style = getComputedStyle(panel);
    const pane = document.getElementById('electionPaneContent');
    return {
      pastPanel: container.right - (box.right - (parseFloat(style.paddingRight) || 0) - (parseFloat(style.borderRightWidth) || 0)),
      paneOverflow: pane.scrollWidth - pane.clientWidth,
    };
  });
  await expect.poll(async () => (await fit()).pastPanel, { timeout: 10000 }).toBeLessThanOrEqual(1);
  expect((await fit()).paneOverflow).toBeLessThanOrEqual(1);
});

test('a resized pane lays the drawing out again at its new width, keeping the stage', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTransfers(page, BELFAST_EAST);
  await page.waitForSelector('.stv-transfers .stv-transfers__stage > svg');
  await page.locator('.stv-transfers__slider').fill('4');
  const wide = await state(page);
  await page.setViewportSize({ width: 420, height: 900 });
  await expect.poll(async () => (await state(page)).compact).toBe(true);
  const narrow = await state(page);
  expect(narrow.stage).toBe(4);
  expect(narrow.svgWidth).toBeLessThan(wide.svgWidth);
  expect(narrow.svgWidth).toBeLessThanOrEqual(narrow.stageWidth);
});
