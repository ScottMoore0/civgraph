const { test, expect } = require('./helpers/no-tile-network.cjs');

// The Statistics list and strip (owner, 8 Dec 2026): a statistic is drawn in place of the one on the
// map; its place, year and area, and its key, are in a strip under the map.
// Phelim Birch's arrangement (13, 14 and 21 Dec 2026): Census and Other, each series one row that opens
// as Counties does, its topics (Religion) as its chips and in its "Details for" menu, and topics of
// several measures (Religion: Catholic, Presbyterian ...), the measure a fourth choice.

const RELIGION = 'census-statistics-religion';
const PASSPORT = 'census-statistics-irish-passport';
const NO_CAR = 'census-statistics-households-with-no-car-or-van';
const IDENTITY = 'statistics-census-birthplace-identity';
const touch = (width, height) => ({ viewport: { width, height }, isMobile: true, hasTouch: true });
const SIZES = { 320: touch(320, 640), 390: touch(390, 844), 768: touch(768, 1024), 1280: { viewport: { width: 1280, height: 900 } } };

const onMap = (page) => page.evaluate(() => window.__civgraphTest2.app.getLoadedLayerIds());
const view = (page) => page.evaluate(() => { const m = window.__civgraphTest2.mapController.map; return [m.getZoom().toFixed(2), m.getCenter().lng.toFixed(2), m.getCenter().lat.toFixed(2)]; });
const HOUSING = 'statistics-census-housing';
const POPULATION = 'statistics-census-population';
const card = (page, id) => page.locator(`[data-cn-series="${id}"]`);
const chip = (page, topic) => page.locator(`.cn-chips [data-topic="${topic}"]`);
/** Shows every topic of a series, where some are behind "+N more". */
async function allTopics(page, series) {
  await expect(card(page, series)).toBeVisible({ timeout: 30000 });
  const more = card(page, series).locator('[data-cn-more]');
  if (await more.isVisible()) await more.click();
}
/** An opened series: its "Details for" menu, and the menus of its measure, place, year and area. */
const detailsFor = (page, series) => card(page, series).locator('.cn-picker select');
const panelChoice = (page, series, kind) => card(page, series).locator(`[data-cn-choice="${kind}"]`);
const panelStatistic = (page, series) => card(page, series).locator('[data-statistic]').getAttribute('data-statistic');
const strip = (page) => page.locator('#statisticStrip');
// Measure, place, year and area; and Show, where the statistic has a "Most common" map or an average too
// (at 320 px its options are in the "More" menu instead: statistic-modes.spec.cjs).
const MENUS = { 'data-2021-religion-catholic-lgd': 5 };
const choice = (box, kind) => box.locator(`[data-statistic-choice="${kind}"]`);
const height = async (locator) => (await locator.boundingBox()).height;

async function openCatalogue(page, phone) {
  await page.waitForFunction(() => window.__civgraphTest2?.app, null, { timeout: 90000 });
  if (phone && await page.evaluate(() => window.uiController.currentStateId !== 'info-full')) await page.locator('#mobilePaneToggle').click();
  await page.waitForFunction(() => window.uiController?._catalogueNext?.drawn, null, { timeout: 90000 });
}

/** The page does not scroll sideways, and the strip and the map's controls are clear of each other. */
async function expectClear(page) {
  const found = await page.evaluate(() => {
    const boxes = ['#statisticStrip', '#electionPartyStrip', '.maplibregl-ctrl-top-left', '.maplibregl-ctrl-top-right', '.maplibregl-ctrl-bottom-left > *', '.maplibregl-ctrl-attrib']
      .flatMap((selector) => [...document.querySelectorAll(selector)].map((el) => ({ selector, r: el.getBoundingClientRect() }))).filter(({ r }) => r.width && r.height);
    const over = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1).map((b) => `${a.selector} over ${b.selector}`));
    return { sideways: document.documentElement.scrollWidth - window.innerWidth, over: over.filter((x) => x.includes('Strip')) };
  });
  expect(found).toEqual({ sideways: 0, over: [] });
}

for (const [width, use] of Object.entries(SIZES)) {
  const small = Number(width) <= 768;
  test.describe(`statistics list and strip, ${width} wide`, () => {
    test.use(use);
    test.setTimeout(240000);

    test('add, change each choice, compare, flip and remove', async ({ page }) => {
      await page.goto('/maps/');
      await openCatalogue(page, small);
      const phone = await page.evaluate(() => Boolean(window.uiController.isMobile));
      await page.locator('[data-cn-tab="statistics"]').click();
      // A series is laid out as Counties is in Boundaries, its topics its chips (Phelim Birch, 21 Dec
      // 2026); the measures of a topic are in its menus.
      const row = card(page, IDENTITY);
      await expect(row.locator('.cn-row__name')).toHaveText('Birthplace & Identity');
      await expect(row).toContainText('8 topics');
      await expect(row).not.toContainText('Presbyterian');
      await expect(row.locator('.cn-row__meta')).toHaveText(/NI, ROI, All-island·\d{4}–\d{4}/);
      const layout = (row) => row.evaluate((el) => {
        const style = (selector, ...names) => { const found = getComputedStyle(el.querySelector(selector)); return names.map((n) => found[n]); };
        return { columns: getComputedStyle(el).gridTemplateColumns.split(' ').slice(0, 2), padding: getComputedStyle(el).padding, name: style('.cn-row__name', 'fontSize', 'fontWeight', 'display'), meta: style('.cn-row__meta', 'fontSize', 'display'), credit: style('.cn-row__credit', 'fontSize'), end: style('.cn-row__end', 'gridRowStart', 'gap'), tool: style('.cn-iconbtn', 'width', 'height', 'borderTopColor') };
      });
      const statistic = await layout(row);
      await page.locator('[data-cn-tab="boundaries"]').click();
      await page.locator('[data-cn-shelf]').first().click();
      await expect(card(page, 'counties-counties')).toBeVisible();
      expect(statistic).toEqual(await layout(card(page, 'counties-counties')));
      await page.locator('[data-cn-tab="statistics"]').click();
      await allTopics(page, IDENTITY);
      const add = chip(page, RELIGION);
      await expect(add).toHaveAccessibleName(/Religion, Catholic/);
      await add.click();
      await expect.poll(() => onMap(page), { timeout: 30000 }).toEqual(['data-2021-religion-catholic-lgd']);
      if (phone) await expect.poll(() => page.evaluate(() => window.uiController.currentStateId)).toBe('map-full');
      await expect(strip(page).locator('[data-statistic-choice]')).toHaveCount(Number(width) === 320 ? 4 : 5);
      expect(await height(strip(page))).toBeLessThanOrEqual(small ? 76 : 42);
      if (small) for (const control of await strip(page).locator('select, button').all()) { const box = await control.boundingBox(); expect(Math.round(Math.min(box.height, box.width))).toBeGreaterThanOrEqual(44); }
      await expectClear(page);
      const before = await view(page);

      // Each choice swaps the statistic, keeps the view and the focus.
      for (const [kind, label, id] of [['measure', 'Presbyterian Church in Ireland', 'ni-2021-religion-presbyterian-lgd'], ['measure', 'Catholic', 'data-2021-religion-catholic-lgd'], ['area', 'Ward', 'data-2021-religion-catholic-ward'], ['area', 'Council', 'data-2021-religion-catholic-lgd'], ['year', '2011', 'ni-2011-religion-catholic-lgd']]) {
        await choice(strip(page), kind).focus();
        await choice(strip(page), kind).selectOption({ label });
        await expect.poll(() => onMap(page), { timeout: 30000 }).toEqual([id]);
        await expect(choice(strip(page), kind)).toBeFocused();
      }
      expect(await view(page)).toEqual(before);
      await choice(strip(page), 'place').selectOption({ label: 'Republic of Ireland' });
      await expect.poll(async () => (await onMap(page)).map((id) => id.slice(0, 4)), { timeout: 30000 }).toEqual(['roi-']);

      // A second subject, compared, in the place last chosen.
      await openCatalogue(page, phone);
      await page.evaluate(() => window.uiController._catalogueNext.go('statistics'));
      await card(page, HOUSING).locator('[data-cn-expand]').click();
      await detailsFor(page, HOUSING).selectOption({ label: 'Car/Van Availability' });
      await card(page, HOUSING).locator('[data-cn-act="statistic-more"]').click();
      await page.getByRole('menuitem', { name: 'Compare with the one on the map' }).click();
      await expect.poll(async () => (await onMap(page)).map((id) => id.slice(0, 4)), { timeout: 30000 }).toEqual(['roi-', 'roi-']);
      const controls = strip(page).locator('.compare-controls');
      await expect(controls).toBeVisible();
      // A line of 44 px on a phone; beside the two keys, with no height of its own, where wide.
      expect(await height(strip(page))).toBeLessThanOrEqual(small ? 121 : 83);
      if (small) for (const control of await controls.locator('button, input').all()) expect(Math.round((await control.boundingBox()).height)).toBeGreaterThanOrEqual(44);
      const shown = strip(page).locator('[data-census-legend]:visible');
      await expect(shown).toHaveCount(small ? 1 : 2);
      await expectClear(page);
      const front = () => strip(page).locator('[data-census-legend]:not([data-behind])').getAttribute('data-census-legend');
      expect(await front()).toMatch(/no-car/);
      await controls.locator('[data-compare-flip]').click();
      await expect(controls.locator('[data-compare-fade]')).toHaveValue('0');
      await expect.poll(front).toMatch(/catholic/);

      // The strip's menu takes one off, its row's button the other.
      await strip(page).locator('[data-census-legend*="catholic"] [data-statistic-more]').click();
      await page.getByRole('menuitem', { name: 'Remove from map' }).click();
      await expect.poll(async () => (await onMap(page)).length).toBe(1);
      await expect(controls).toHaveCount(0);
      await openCatalogue(page, phone);
      await expect(card(page, HOUSING).locator('.cn-add')).toHaveText(/On map/);
      await expect(chip(page, NO_CAR)).toHaveAttribute('aria-pressed', 'true');
      await card(page, HOUSING).locator('.cn-add').click();
      await expect.poll(() => onMap(page)).toEqual([]);
      await expect(strip(page)).toHaveCount(0);
    });

    test('an old link opens its statistic with the strip to match, and a choice leaves boundary maps alone', async ({ page }) => {
      await page.goto('/maps/#layers=counties-ireland-1922,data-2021-religion-catholic-ward&cat=map/data-2021-religion-catholic-ward');
      await expect(strip(page).locator('[data-statistic-choice="area"] option:checked')).toHaveText('Ward', { timeout: 90000 });
      await expect.poll(async () => (await onMap(page)).length, { timeout: 90000 }).toBe(2);
      await choice(strip(page), 'area').selectOption({ label: 'Council' });
      await expect.poll(async () => (await onMap(page)).sort(), { timeout: 30000 }).toEqual(['counties-ireland-1922', 'data-2021-religion-catholic-lgd']);
    });

    test('beside an election: both strips where wide, the colours until tapped where not, and neither under a full results pane', async ({ page }) => {
      await page.goto('/maps/#layers=data-2021-religion-catholic-lgd,election-house-of-commons-of-the-united-kingdom-2024-07-04');
      await expect(page.locator('#electionPartyStrip')).toBeVisible({ timeout: 90000 });
      await expect(strip(page).locator('[data-statistic-choice]')).toHaveCount(5, { timeout: 60000 });
      const unfold = strip(page).locator('[data-statistic-unfold]');
      if (small) {
        await expect(choice(strip(page), 'year')).toBeHidden();
        expect(await height(strip(page))).toBeLessThanOrEqual(46);
        expect(await height(unfold)).toBeGreaterThanOrEqual(44);
        await expectClear(page);
        await unfold.click();
        // The first menu; at 320 px Show has gone to the "More" menu.
        await expect(choice(strip(page), Number(width) === 320 ? 'measure' : 'show')).toBeFocused();
      } else await expect(unfold).toBeHidden();
      await expect(choice(strip(page), 'year')).toBeVisible();
      await expectClear(page);
      // The results pane leaves the map its room above both strips.
      expect(await height(page.locator('#map'))).toBeGreaterThanOrEqual(120);
      await page.locator('.election-pane__maximise').click();
      await expect(strip(page)).toBeHidden();
    });
  });
}

test('every colour of a statistic with long limits fits a small phone', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/maps/#layers=data-2021-population-lgd');
  const scale = strip(page).locator('.test2-statistic-strip__scale');
  await expect(scale).toBeVisible({ timeout: 60000 });
  expect(await scale.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
});

// One-Room Homes (16 Dec 2026): its CSVs are answered from the working tree until they are uploaded, as
// the Irish speakers' are below.
async function localOneRoomCsv(page) {
  const path = require('node:path');
  const file = /\/data\/census\/derived\/(roi-one-room-dwellings-[a-z0-9-]+\.csv)$/;
  await page.route(file, (route) => route.fulfill({ path: path.join(__dirname, '..', '..', 'data', 'census', 'derived', file.exec(new URL(route.request().url()).pathname)[1]), contentType: 'text/csv' }));
}
const ONE_ROOM = 'roi-2016-one-room-dwellings-county';
/** Each key on the map: how much of it is cut off, and the lines it was given. And the height left for the strip. */
const keys = (page) => page.evaluate(() => {
  const el = document.getElementById('statisticStrip');
  return {
    cut: [...el.querySelectorAll('.test2-statistic-strip__scale')].map((scale) => scale.scrollWidth - scale.clientWidth),
    lines: [...el.querySelectorAll('[data-census-legend]')].map((item) => Number(item.dataset.lines || 1)),
    stale: parseInt(document.body.style.getPropertyValue('--statistic-strip-height'), 10) - el.offsetHeight,
  };
});

test('a long key has the lines it needs to show every colour, at every width', async ({ page }) => {
  test.setTimeout(240000);
  await localOneRoomCsv(page);
  await page.addInitScript(() => { window.__errors = []; window.addEventListener('error', (event) => window.__errors.push(event.message)); });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/maps/#layers=${ONE_ROOM}`);
  await expect(strip(page).locator('[data-statistic-choice]')).toHaveCount(4, { timeout: 90000 });
  // The map and its catalogue: two lines where one would cut the key, one again where there is room.
  for (const [width, lines] of [[1280, 2], [1440, 2], [1920, 1], [1440, 2], [1024, 1], [1280, 2]]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => keys(page), { message: `${width} wide` }).toEqual({ cut: [0], lines: [lines], stale: 0 });
    await expectClear(page);
  }
  // Its last limit and its last colour are inside the strip.
  const [bar, box] = await Promise.all([strip(page).locator('.test2-statistic-strip__bar li').last().boundingBox(), strip(page).boundingBox()]);
  expect(bar.x + bar.width).toBeLessThanOrEqual(box.x + box.width);
  // The year and the measure: a key that fits on one line has one.
  await choice(strip(page), 'year').selectOption({ label: '1946' });
  await expect.poll(() => onMap(page), { timeout: 30000 }).toEqual(['roi-1946-one-room-dwellings-county']);
  await expect.poll(() => keys(page)).toEqual({ cut: [0], lines: [2], stale: 0 });
  // Dragged narrower and wider, a frame at a time, it never goes to and fro.
  await page.evaluate(() => {
    const seen = window.__lines = [];
    const look = () => { const lines = document.querySelector('[data-census-legend]')?.dataset.lines || '1'; if (seen.at(-1) !== lines) seen.push(lines); requestAnimationFrame(look); };
    look();
  });
  for (let width = 1280; width <= 1800; width += 20) await page.setViewportSize({ width, height: 900 });
  await expect.poll(() => keys(page)).toEqual({ cut: [0], lines: [1], stale: 0 });
  expect(await page.evaluate(() => window.__lines)).toEqual(['2', '1']);
  expect(await page.evaluate(() => window.__errors)).toEqual([]);
});

test('a long key beside another compared, and on a small phone, shows every colour', async ({ page }) => {
  test.setTimeout(240000);
  await localOneRoomCsv(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/maps/#layers=roi-2016-2022-population-change-lea,${ONE_ROOM}`);
  await expect(strip(page).locator('[data-census-legend]')).toHaveCount(2, { timeout: 90000 });
  await expect.poll(() => keys(page), { timeout: 30000 }).toEqual({ cut: [0, 0], lines: [2, 2], stale: 0 });
  // A phone: the unit and the publisher go under the colours (at 375 px since the "More" button is
  // beside them, clear of the menus: owner, 16 Dec 2026).
  for (const [width, lines] of [[375, 3], [320, 3]]) {
    await page.setViewportSize({ width, height: 640 });
    await page.goto('about:blank');
    await page.goto(`/maps/#layers=${ONE_ROOM}`);
    await expect(strip(page).locator('[data-statistic-choice]')).toHaveCount(4, { timeout: 90000 });
    await expect.poll(() => keys(page), { message: `${width} wide` }).toEqual({ cut: [0], lines: [lines], stale: 0 });
    await expect(strip(page).locator('.test2-statistic-strip__unit')).toBeVisible();
    await expectClear(page);
  }
});

// On a phone the last menu ran under the "More" button on three statistics in four (owner, 16 Dec 2026).
test.describe('the menus on a phone', () => {
  test.use(touch(375, 812));
  /** The strip's controls: the pairs that overlap, those outside it or cut, the smallest side, and its height. */
  const controls = (page) => page.evaluate(() => {
    const el = document.getElementById('statisticStrip');
    const room = el.getBoundingClientRect();
    const found = [...el.querySelectorAll('.test2-statistic-strip__name, .stat-choices__choice, .test2-statistic-strip__more')]
      .map((control) => ({ name: control.querySelector('select')?.dataset.statisticChoice || control.className.replace(/.*__/, ''), r: control.getBoundingClientRect(), text: control.querySelector('.stat-choices__text') }));
    const key = { name: 'colours', r: el.querySelector('.test2-statistic-strip__scale').getBoundingClientRect() };
    return {
      covered: found.flatMap((a, i) => [...found.slice(i + 1), key].filter((b) => a.r.left < b.r.right - 0.5 && b.r.left < a.r.right - 0.5 && a.r.top < b.r.bottom - 0.5 && b.r.top < a.r.bottom - 0.5).map((b) => `${a.name} and ${b.name}`)),
      cut: found.filter(({ r, text }) => r.left < room.left - 0.5 || r.right > room.right + 0.5 || r.bottom > room.bottom + 0.5 || (text && text.scrollWidth > text.clientWidth)).map(({ name }) => name),
      least: Math.round(Math.min(...found.flatMap(({ r }) => [r.width, r.height]))),
      height: el.offsetHeight,
    };
  });
  // The most height each may take: 76 px is two plain lines.
  for (const [id, most] of [
    ['data-2021-religion-catholic-lgd', { 320: 76, 360: 76, 375: 76, 414: 76, 600: 76 }],
    ['data-2021-population-lgd', { 320: 96, 360: 78, 375: 78, 414: 76, 600: 76 }],
    ['ni-2025-personal-independence-payment-sdz', { 320: 148, 360: 136, 375: 124, 414: 112, 600: 88 }],
  ]) {
    test(`every menu of ${id} is whole and clear of the others, from 320 to 600 px`, async ({ page }) => {
      test.setTimeout(180000);
      await page.goto(`/maps/#layers=${id}`);
      await expect(strip(page).locator('[data-statistic-choice]')).toHaveCount(MENUS[id] || 4, { timeout: 90000 });
      for (const [width, height] of Object.entries(most)) {
        await page.setViewportSize({ width: Number(width), height: 812 });
        await expect.poll(() => strip(page).evaluate((el) => el.offsetWidth), { message: `${width} wide` }).toBe(Number(width));
        // What is painted: the strip lays itself out for a new width in its ResizeObserver, which runs
        // in the next frame before the paint; read before that frame, it still has the last width's layout.
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        await expect.poll(() => keys(page).then(({ cut, stale }) => ({ cut, stale })), { message: `${width} wide` }).toEqual({ cut: [0], stale: 0 });
        const now = await controls(page);
        expect(now, `${width} wide`).toMatchObject({ covered: [], cut: [] });
        expect(now.least, `${width} wide`).toBeGreaterThanOrEqual(44);
        expect(now.height, `${width} wide`).toBeLessThanOrEqual(height);
        await expectClear(page);
      }
      // A menu that has moved is still the one that answers.
      await page.setViewportSize({ width: 320, height: 812 });
      await strip(page).locator('[data-statistic-more]').click();
      await expect(page.getByRole('menuitem').first()).toBeVisible();
    });
  }
  // A strip of two lines wider than a phone (a phone on its side, a tablet; a laptop with the catalogue
  // open) did the same on about fifty statistics: there too, and only there, the menus give way (owner,
  // 17 Dec 2026). One that fits keeps the place it had.
  const wider = async (page, label) => {
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await expect.poll(() => keys(page).then(({ cut, stale }) => ({ cut, stale })), { message: label }).toEqual({ cut: [0], stale: 0 });
    const now = await controls(page);
    expect(now, label).toMatchObject({ covered: [], cut: [] });
    expect(now.least, label).toBeGreaterThanOrEqual(44);
    expect(now.height, label).toBeLessThanOrEqual(76);
    return strip(page).locator('[data-census-legend]').getAttribute('data-menus');
  };
  test('on a strip of two lines wider than a phone, a covered menu gives way and one that fits stays', async ({ page }) => {
    test.setTimeout(180000);
    for (const [id, moves] of [['ireland-2022-born-outside-ireland-uk-county-lgd', true], ['data-2021-religion-catholic-lgd', false]]) {
      await page.goto('about:blank');
      await page.goto(`/maps/#layers=${id}`);
      await expect(strip(page).locator('[data-statistic-choice]')).toHaveCount(MENUS[id] || 4, { timeout: 90000 });
      for (const width of [601, 640]) {
        await page.setViewportSize({ width, height: 400 });
        await expect.poll(() => strip(page).evaluate((el) => el.offsetWidth), { message: `${id} ${width} wide` }).toBe(width);
        expect(await wider(page, `${id} ${width} wide`)).toBe(moves ? 'close' : null);
      }
    }
  });
});

test('a laptop with the catalogue open: a covered menu gives way beside the narrower map', async ({ browser }) => {
  test.setTimeout(180000);
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 }, storageState: { cookies: [], origins: [{ origin: new URL(test.info().project.use.baseURL).origin, localStorage: [] }] } });
  const page = await context.newPage();
  await page.goto('/maps/#layers=ireland-2022-born-outside-ireland-uk-county-lgd');
  await expect(strip(page).locator('[data-statistic-choice]')).toHaveCount(4, { timeout: 90000 });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  // The catalogue beside the map leaves the strip narrower than one line.
  expect(await strip(page).evaluate((el) => el.offsetWidth)).toBeLessThan(780);
  const found = await page.evaluate(() => {
    const el = document.getElementById('statisticStrip');
    const menus = [...el.querySelectorAll('.stat-choices__choice')].map((c) => c.getBoundingClientRect());
    const more = el.querySelector('.test2-statistic-strip__more').getBoundingClientRect();
    return { overMore: menus.some((r) => r.right > more.left + 0.5 && r.bottom > more.top + 0.5 && r.top < more.bottom - 0.5), height: el.offsetHeight };
  });
  expect(found.overMore).toBe(false);
  expect(found.height).toBeLessThanOrEqual(60);
  await context.close();
});

test('the list and the strip by keyboard', async ({ page }) => {
  test.setTimeout(180000);
  await page.goto('/maps/');
  await openCatalogue(page, false);
  await page.locator('[data-cn-tab="statistics"]').click();
  // The row opens with Enter; then link, cite, its topics, and "Details for".
  const row = card(page, IDENTITY);
  await row.locator('[data-cn-expand]').focus();
  await page.keyboard.press('Enter');
  await expect(row.locator('[data-cn-expand]')).toBeFocused();
  await expect(row.locator('[data-cn-expand]')).toHaveAttribute('aria-expanded', 'true');
  for (const next of ['[data-cn-act="row-link"]', '[data-cn-act="row-cite"]', '[data-topic="census-statistics-birthplace"]']) {
    await page.keyboard.press('Tab');
    await expect(row.locator(next)).toBeFocused();
  }
  // The topic's menu, by typing its name; the focus stays on each menu that is changed.
  await detailsFor(page, IDENTITY).focus();
  await page.keyboard.type('Religion');
  await expect.poll(() => panelStatistic(page, IDENTITY)).toBe('data-2021-religion-catholic-lgd');
  await expect(detailsFor(page, IDENTITY)).toBeFocused();
  await panelChoice(page, IDENTITY, 'measure').focus();
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => panelStatistic(page, IDENTITY)).toBe('ni-2021-religion-presbyterian-lgd');
  await expect(panelChoice(page, IDENTITY, 'measure')).toBeFocused();
  for (const kind of ['place', 'year', 'area']) {
    await page.keyboard.press('Tab');
    await expect(panelChoice(page, IDENTITY, kind)).toBeFocused();
  }
  await page.keyboard.press('Tab');
  await expect(row.locator('.cn-add')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(strip(page).locator('[data-statistic-choice]')).toHaveCount(5, { timeout: 30000 });
  await expect(row.locator('.cn-add')).toBeFocused();
  // Name, show, measure, place, year, area, more, colours.
  await strip(page).locator('[data-statistic-key]').focus();
  for (const next of ['[data-statistic-choice="show"]', '[data-statistic-choice="measure"]', '[data-statistic-choice="place"]', '[data-statistic-choice="year"]', '[data-statistic-choice="area"]', '[data-statistic-more]', '.test2-statistic-strip__scale']) {
    await page.keyboard.press('Tab');
    await expect(strip(page).locator(next)).toBeFocused();
  }
  await strip(page).locator('[data-statistic-key]').press('Enter');
  await expect(page.getByRole('dialog', { name: /key and notes/ })).toContainText('10–13.9%');
  await page.keyboard.press('Escape');
  await expect(strip(page).locator('[data-statistic-key]')).toBeFocused();
  await strip(page).locator('[data-statistic-more]').press('Enter');
  await expect(page.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(strip(page).locator('[data-statistic-more]')).toBeFocused();
});

test('search finds a subject by everyday words, and Details lists its areas in order', async ({ page }) => {
  test.setTimeout(180000);
  await page.goto('/maps/#detail=data-2021-religion-catholic-lgd');
  const details = page.locator('#catalogueDetailView');
  await details.locator('[data-statistic-ranks] summary').click({ timeout: 90000 });
  await expect(details.locator('[data-statistic-ranks] li')).toHaveCount(11);
  await expect(details.locator('.catalogue-detail__overall')).toHaveText('All areas together: 42.3%');
  await expect(details.locator('a[href^="/pages/census-explorer#"]')).toHaveCount(1);
  // Everyday words, the topics' names, and names the statistics had before.
  for (const [words, id] of [['without a car', NO_CAR], ['roman catholic', RELIGION], ['gaeilge', 'census-statistics-irish-ability'], ['renting', 'census-statistics-ownership'], ['median age', 'census-statistics-median-age'], ['occupancy rating', 'census-statistics-crowded-occupancy-rating'], ['aged 65 and over', 'census-statistics-age'], ['median house price', 'census-statistics-median-sale-price']]) {
    await page.goto('/maps/');
    await openCatalogue(page, false);
    await page.locator('[data-cn-tab="statistics"]').click();
    await page.fill('#searchInput', words);
    await expect(chip(page, id), words).toBeVisible({ timeout: 15000 });
  }
  // A search for one measure of a statistic: its button puts that measure on the map, and the row says so.
  await page.fill('#searchInput', 'presbyterian');
  await expect(chip(page, RELIGION)).toHaveAccessibleName(/^Religion, Presbyterian Church in Ireland, NI 2021, by council/, { timeout: 15000 });
  await expect(card(page, IDENTITY).locator('.cn-row__asked')).toHaveText('Religion, Presbyterian Church in Ireland, NI 2021, by council');
});

test('Census and Other list their series, and every old link to one opens the series at the same topic', async ({ page }) => {
  test.setTimeout(180000);
  await page.goto('/maps/');
  await openCatalogue(page, false);
  await page.locator('[data-cn-tab="statistics"]').click();
  await expect(page.locator('.cn-category')).toHaveText(['Census', 'Other']);
  // No heading to open first: each series is a row (Phelim Birch, 21 Dec 2026).
  await expect(page.locator('#cn-shelf-statistics-census .cn-row__name')).toHaveText(['Population', 'Housing', 'Birthplace & Identity', 'Language', 'Health', 'Education', 'Work']);
  await expect(page.locator('#cn-shelf-statistics-other .cn-row__name').first()).toHaveText('Mid-year Population Estimates');
  // The road traffic collisions are a series of maps, in his order (14 and 21 Dec 2026).
  await expect(card(page, 'roads-and-traffic-psni-road-traffic-collisions')).toBeVisible();
  const route = () => page.evaluate(() => window.uiController._catalogueNext.routeString());
  const open = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); };
  // A row of its own until 21 Dec; one joined as a measure on 14 Dec; the Contents names of the two.
  for (const [old, expected, topic] of [
    ['census-statistics-age', new RegExp(`^series/${POPULATION}/`), 'Age'],
    ['census-statistics-religion-presbyterian', /^series\/statistics-census-birthplace-identity\/.*presbyterian/, 'Religion'],
    ['census-statistics-households-with-no-car-or-van', new RegExp(`^series/${HOUSING}/.*no-car`), 'Car/Van Availability'],
  ]) {
    await open(`cat=series/${old}`);
    await expect.poll(route, { message: old, timeout: 30000 }).toMatch(expected);
    await expect(page.locator(`[data-cn-series="${(await route()).split('/')[1]}"] .cn-picker select option:checked`), old).toHaveText(topic);
  }
  // An old link to a topic at one statistic keeps the statistic.
  await open(`cat=series/${RELIGION}/data-2021-religion-catholic-ward`);
  await expect.poll(route, { timeout: 30000 }).toBe(`series/${IDENTITY}/data-2021-religion-catholic-ward`);
  await expect(panelChoice(page, IDENTITY, 'area').locator('option:checked')).toHaveText('Ward');
});

test('Population opens as Counties does: its topics, then place, year and area; added, changed and opened again from its address', async ({ page }) => {
  test.setTimeout(180000);
  await page.goto('/maps/');
  await openCatalogue(page, false);
  await page.locator('[data-cn-tab="statistics"]').click();
  const row = card(page, POPULATION);
  await row.locator('[data-cn-expand]').click();
  await expect(detailsFor(page, POPULATION).locator('option')).toHaveText(['Usual Resident Population', 'Enumerated Population', 'Age', 'Sex', 'Age & Sex', 'Marriage/Civil Partnership',
    'People returned about 1659', 'People per seat', 'Parliamentary electors']);
  await expect(panelChoice(page, POPULATION, 'measure').locator('option:checked')).toHaveText('Population');
  await detailsFor(page, POPULATION).selectOption({ label: 'Age' });
  await expect(detailsFor(page, POPULATION)).toBeFocused();
  await panelChoice(page, POPULATION, 'measure').selectOption({ label: 'Aged 65 and over' });
  await panelChoice(page, POPULATION, 'place').selectOption({ label: 'Republic of Ireland' });
  await panelChoice(page, POPULATION, 'year').selectOption({ index: 1 });
  await expect(panelChoice(page, POPULATION, 'year')).toBeFocused();
  await expect(panelChoice(page, POPULATION, 'measure').locator('option:checked')).toHaveText('Aged 65 and over');
  const chosen = await panelStatistic(page, POPULATION);
  expect(chosen).toMatch(/^roi-/);
  // Nothing is drawn until it is added; the next topic starts in the place last chosen.
  expect(await onMap(page)).toEqual([]);
  await row.locator('.cn-add').click();
  await expect.poll(() => onMap(page), { timeout: 30000 }).toEqual([chosen]);
  await expect(row.locator('.cn-add')).toHaveText(/On map/);
  await expect(chip(page, 'census-statistics-age')).toHaveAttribute('aria-pressed', 'true');
  // The strip's choice is the panel's too.
  await choice(strip(page), 'place').selectOption({ label: 'Northern Ireland' });
  await expect.poll(() => panelStatistic(page, POPULATION), { timeout: 30000 }).toMatch(/^(ni|data)-/);
  // Another topic is looked at without leaving the map; its Add takes the place of the one there.
  await detailsFor(page, POPULATION).selectOption({ label: 'Marriage/Civil Partnership' });
  await panelChoice(page, POPULATION, 'measure').selectOption({ label: 'Single: never married or in a civil partnership' });
  const address = await page.evaluate(() => location.href);
  const single = await panelStatistic(page, POPULATION);
  expect(address).toContain(single);
  // Its address opens it again.
  await page.goto('about:blank');
  await page.goto(address);
  await openCatalogue(page, false);
  await expect(detailsFor(page, POPULATION).locator('option:checked')).toHaveText('Marriage/Civil Partnership', { timeout: 30000 });
  expect(await panelStatistic(page, POPULATION)).toBe(single);
});

test.describe('an opened series on a phone', () => {
  test.use(touch(375, 812));
  test('its menus are a finger\'s size, and nothing runs off the pane', async ({ page }) => {
    test.setTimeout(120000);
    await page.goto(`/maps/#cat=series/${POPULATION}`);
    await openCatalogue(page, true);
    const row = card(page, POPULATION);
    await expect(row.locator('.cn-picker select')).toBeVisible({ timeout: 30000 });
    for (const control of await row.locator('.cn-statistic select, .cn-statistic .cn-add').all()) expect(Math.round((await control.boundingBox()).height)).toBeGreaterThanOrEqual(44);
    await detailsFor(page, POPULATION).selectOption({ label: 'Marriage/Civil Partnership' });
    // The pane slides open: measure once it is at rest.
    await expect.poll(async () => { const x = (await row.boundingBox()).x; await page.waitForTimeout(150); return (await row.boundingBox()).x - x; }).toBe(0);
    const box = await row.boundingBox();
    for (const control of await row.locator('.cn-statistic select, .cn-statistic button').all()) { const b = await control.boundingBox(); expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
    await row.locator('.cn-add').click();
    await expect.poll(async () => (await onMap(page)).length, { timeout: 30000 }).toBe(1);
  });
});

test('a link to a statistic\'s Details opens it before the catalogue has loaded', async ({ page }) => {
  test.setTimeout(120000);
  await page.route(/data\/catalogue\/catalogue[^/]*\.json/, async (route) => { await new Promise((done) => { setTimeout(done, 4000); }); await route.continue(); });
  await page.goto('/maps/#detail=data-2021-religion-catholic-lgd');
  await expect(page.locator('#catalogueDetailView [data-statistic-ranks]')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('#catalogueDetailView .catalogue-detail__name')).toHaveText('Religion: Catholic, NI 2021, by council', { timeout: 30000 });
});

test('quick changes of area while the maps are still being drawn: the last one is drawn', async ({ page }) => {
  test.setTimeout(120000);
  await page.goto('/maps/');
  await openCatalogue(page, false);
  // A slow connection: the tiles take longer to arrive than the reader takes to choose again.
  await page.evaluate(() => { window.__civgraphTest2.mapController.waitUntilSettled = () => new Promise((done) => { setTimeout(() => done('timeout'), 20000); }); });
  await page.locator('[data-cn-tab="statistics"]').click();
  await allTopics(page, IDENTITY);
  await chip(page, RELIGION).click();
  const area = choice(strip(page), 'area');
  await expect(area).toBeVisible({ timeout: 30000 });
  // Back to the first, once the second is drawn.
  await area.selectOption({ label: 'Ward' });
  await expect.poll(() => onMap(page)).toEqual(['data-2021-religion-catholic-ward']);
  await area.selectOption({ label: 'Council' });
  await expect.poll(() => onMap(page), { timeout: 8000 }).toEqual(['data-2021-religion-catholic-lgd']);
  // And before it is.
  await area.evaluate((select) => {
    const ids = ['Ward', 'Council', 'Ward', 'Council'].map((label) => [...select.options].find((o) => o.label === label).value);
    for (const id of ids) { select.value = id; select.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  // All of them are over in 10 s, whatever the connection; then the last one stays.
  await page.waitForTimeout(10000);
  expect(await onMap(page)).toEqual(['data-2021-religion-catholic-lgd']);
});

// A layer needs the map's style, not the tiles of the maps already there (map-controller.js
// waitForMap): until 16 Dec 2026 each change waited 3 s for them.
test('a change of area does not wait for the tiles still on their way', async ({ page }) => {
  test.setTimeout(120000);
  let held = false;
  await page.route(/\.pmtiles/, async (route) => {
    if (held) await new Promise((done) => { setTimeout(done, 20000); });
    await route.continue().catch(() => {});
  });
  await page.goto('/maps/#layers=data-2021-religion-catholic-lgd');
  await expect(choice(strip(page), 'area')).toBeVisible({ timeout: 90000 });
  await page.evaluate(() => window.__civgraphTest2.mapController.waitUntilSettled());
  held = true;
  for (const label of ['Ward', 'Electoral area']) {
    const { waiting, took } = await page.evaluate(async (name) => {
      const { app, mapController: { map } } = window.__civgraphTest2;
      map.jumpTo({ center: [-6.2 - Math.random() / 10, 54.6], zoom: map.getZoom() + 1 });
      await new Promise((done) => { setTimeout(done, 300); });
      const select = document.querySelector('#statisticStrip [data-statistic-choice="area"]');
      const id = [...select.options].find((option) => option.label === name).value;
      const asked = performance.now();
      const loading = !map.isStyleLoaded();
      select.value = id;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      while (app.getLoadedLayerIds().join() !== id && performance.now() - asked < 10000) await new Promise((done) => { setTimeout(done, 20); });
      return { waiting: loading, took: performance.now() - asked };
    }, label);
    expect(waiting, `${label}: tiles are still on their way`).toBe(true);
    expect(took, label).toBeLessThan(2500);
  }
});

test('the Statistics tab counts its topics, and the line under it gives Phelim Birch\'s three figures', async ({ page }) => {
  test.setTimeout(120000);
  await page.goto('/maps/');
  await openCatalogue(page, false);
  const [series, topics, tables] = await page.evaluate(() => {
    const { data } = window.uiController._catalogueNext;
    const rows = data.series.filter((s) => s.kind === 'Statistics');
    return [rows.length, rows.reduce((n, s) => n + (s.topics?.length || s.members.filter((m) => !m.of).length), 0), data.subjects.reduce((n, sub) => n + (sub.tables || 0), 0)];
  });
  expect(tables).toBeGreaterThan(200);
  await expect(page.locator('[data-cn-tab="statistics"] .cn-tab__count')).toHaveText(topics.toLocaleString('en-GB'));
  await page.locator('[data-cn-tab="statistics"]').click();
  // "(no.) series with (no.) total topics and (no.) total tables" (21 Dec 2026).
  await expect(page.locator('.cn-summary--count')).toHaveText(`${series} series with ${topics} total topics and ${tables} total tables`);
});

// Irish speakers by county (w52-stats, 9 Dec 2026): its CSVs are new, so until they are uploaded to the
// data bucket the spec answers them from the working tree (data/census/derived/).
const IRISH = /\/data\/census\/derived\/(irish-speakers-[a-z0-9-]+\.csv)$/;
async function localIrishCsv(page) {
  const path = require('node:path');
  await page.route(IRISH, (route) => route.fulfill({ path: path.join(__dirname, '..', '..', 'data', 'census', 'derived', IRISH.exec(new URL(route.request().url()).pathname)[1]), contentType: 'text/csv' }));
}
/** A statistic whose card has one year only (2024). */
const ONE_YEAR = 'ni-2024-estimated-aged-65-plus-lgd';
const slider = (page) => page.evaluate(() => ({
  shown: !document.getElementById('timelineSlider').classList.contains('hidden'),
  max: document.getElementById('timelineRange').max,
  value: document.getElementById('timelineRange').value,
  label: document.getElementById('timelineLabel').textContent,
  sublabel: document.getElementById('timelineSublabel').textContent,
}));

test('a statistic of several census years steps through them on the time slider, by keyboard too', async ({ page }) => {
  test.setTimeout(180000);
  await localIrishCsv(page);
  await page.goto('/maps/#layers=roi-1926-irish-speakers-by-county');
  await expect(strip(page).locator('[data-statistic-choice="year"] option:checked')).toHaveText('1926', { timeout: 90000 });
  await expect.poll(() => slider(page), { timeout: 30000 }).toEqual({ shown: true, max: '13', value: '0', label: '1926', sublabel: 'Irish (Ability): Irish speakers by county' });
  const range = page.locator('#timelineRange');
  await expect(range).toHaveAttribute('aria-valuetext', '1926, Irish (Ability): Irish speakers by county');
  // No playback and no boundary changes: its stops are years of figures, not maps.
  await expect(page.locator('#timelinePlay')).toBeHidden();
  await expect(page.locator('#timelineChangesGroup')).toBeHidden();
  // The opening move to the layer has ended: read during it, 'before' was a place on the way (28 Dec 2026).
  await expect.poll(() => page.evaluate(() => { const { map } = window.__civgraphTest2.mapController; return map.loaded() && !map.isMoving(); }), { timeout: 30000 }).toBe(true);
  const before = await view(page);
  await range.focus();
  await page.keyboard.press('End');
  await expect.poll(() => onMap(page), { timeout: 30000 }).toEqual(['roi-2022-irish-speakers-by-county']);
  await expect(strip(page).locator('[data-statistic-choice="year"] option:checked')).toHaveText('2022');
  await expect(range).toBeFocused();
  await expect(page.locator('#announcer')).toContainText('ROI 2022');
  expect(await view(page)).toEqual(before);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => onMap(page), { timeout: 30000 }).toEqual(['roi-2016-irish-speakers-by-county']);
  await expect(range).toHaveAttribute('aria-valuetext', '2016, Irish (Ability): Irish speakers by county');
  // The strip's place: the slider follows it, to Northern Ireland's four censuses.
  await choice(strip(page), 'place').selectOption({ label: 'Northern Ireland' });
  await expect.poll(() => slider(page), { timeout: 30000 }).toMatchObject({ shown: true, max: '3', label: '2021' });
});

test('a boundary series keeps the slider beside a statistic, and a statistic of one year has none', async ({ page }) => {
  test.setTimeout(180000);
  await localIrishCsv(page);
  await page.goto('/maps/#layers=counties-ireland-1922,roi-1926-irish-speakers-by-county');
  await expect(strip(page).locator('[data-statistic-choice]')).toHaveCount(4, { timeout: 90000 });
  await expect.poll(() => page.evaluate(() => window.__civgraphTest2.timeline.getItems().every((item) => item.mapId)), { timeout: 30000 }).toBe(true);
  // A statistic of one year: people aged 65 and over in 2024, the only year its card has. (Population
  // by council, here before, has five census years, 1971 to 2021, and its slider: the test passed only
  // when it looked in the moment between the series going and the statistic's slider coming.)
  await page.goto(`/maps/#layers=${ONE_YEAR}`);
  await expect.poll(() => onMap(page), { timeout: 30000 }).toEqual([ONE_YEAR]);
  await expect(strip(page).locator('.test2-statistic-strip__scale')).toBeVisible({ timeout: 90000 });
  // Long enough for a slider to come (a statistic of several years has its slider within 0.3 s).
  await page.waitForTimeout(1500);
  await expect.poll(() => slider(page)).toMatchObject({ shown: false });
});

// Phones (Playwright's touch emulation, not a real phone or screen reader): the Statistics tab, the
// strip, the slider and the key pass axe (WCAG 2.1 A and AA), with every control a finger's size.
for (const [width, height] of [[375, 812], [390, 844]]) {
  test.describe(`Irish speakers on a ${width} px phone`, () => {
    test.use(touch(width, height));
    test('the tab, the strip, the slider and the key pass axe', async ({ page }) => {
      test.setTimeout(240000);
      const AxeBuilder = require('@axe-core/playwright').default;
      const axe = async (selector) => (await new AxeBuilder({ page }).include(selector).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze())
        .violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
      await localIrishCsv(page);
      await page.goto('/maps/');
      await openCatalogue(page, true);
      await page.locator('[data-cn-tab="statistics"]').click();
      const row = card(page, 'statistics-census-language');
      await row.locator('[data-cn-expand]').click();
      await expect(row.locator('.cn-picker')).toBeVisible();
      expect(await axe('#catalogueFlatView')).toEqual([]);
      await row.locator('.cn-add').click();
      await expect(strip(page).locator('[data-statistic-choice]')).toHaveCount(5, { timeout: 60000 });
      // Irish speakers by county, the second measure.
      await choice(strip(page), 'measure').selectOption({ label: 'Irish speakers by county' });
      await expect.poll(async () => (await onMap(page)).join(), { timeout: 30000 }).toMatch(/irish-speakers-by-county/);
      await expect.poll(() => slider(page), { timeout: 30000 }).toMatchObject({ shown: true });
      await expectClear(page);
      // The strip's controls and the slider's step buttons are 44 px for a finger; the reset, on the
      // slider's second row, 36.
      const sizes = async (selector) => Promise.all((await page.locator(selector).all()).map(async (control) => {
        const box = await control.boundingBox();
        return [await control.evaluate((el) => el.id || el.dataset.statisticChoice || el.className), Math.round(Math.min(box.height, box.width))];
      }));
      for (const [what, size] of await sizes('#statisticStrip select:visible, #statisticStrip button:visible, #timelinePrev, #timelineNext')) expect(size, what).toBeGreaterThanOrEqual(44);
      for (const [what, size] of await sizes('#timelineSlider button:visible')) expect(size, what).toBeGreaterThanOrEqual(36);
      expect(await axe('#statisticStrip')).toEqual([]);
      expect(await axe('#timelineSlider')).toEqual([]);
      await strip(page).locator('[data-statistic-key]').click();
      const key = page.getByRole('dialog', { name: /key and notes/ });
      await expect(key).toBeVisible();
      expect(await axe('.test2-statistic-key')).toEqual([]);
      await page.screenshot({ path: test.info().outputPath(`irish-speakers-${width}.png`) });
    });
  });
}
