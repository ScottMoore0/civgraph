const { test, expect } = require('./helpers/no-tile-network.cjs');

// The Statistics cards (owner, 8 Dec 2026): one a subject, opened on its place, year and area; one
// button shows it in place of the statistic on the map; Compare keeps both; the legend has the same
// choices.

const CATHOLIC = 'census-statistics-religion-catholic';
const NO_CAR = 'census-statistics-households-with-no-car-or-van';
const SIZES = { desktop: { viewport: { width: 1280, height: 900 } }, phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } };

const onMap = (page) => page.evaluate(() => window.__civgraphTest2.app.getLoadedLayerIds());
const view = (page) => page.evaluate(() => { const m = window.__civgraphTest2.mapController.map; return [m.getZoom().toFixed(2), m.getCenter().lng.toFixed(2), m.getCenter().lat.toFixed(2)]; });
const card = (page, id) => page.locator(`[data-cn-series="${id}"]`);
const choice = (box, kind) => box.locator(`[data-statistic-choice="${kind}"]`);

async function openCatalogue(page, phone) {
  await page.waitForFunction(() => window.__civgraphTest2?.app, null, { timeout: 90000 });
  if (phone && await page.evaluate(() => window.uiController.currentStateId !== 'info-full')) await page.locator('#mobilePaneToggle').click();
  await page.waitForFunction(() => window.uiController?._catalogueNext?.drawn, null, { timeout: 90000 });
}

for (const [size, use] of Object.entries(SIZES)) {
  const phone = size === 'phone';
  test.describe(`statistics cards, ${size}`, () => {
    test.use(use);
    test.setTimeout(180000);

    test('choose, show, change the year, compare, and choose again in the legend', async ({ page }) => {
      await page.goto('/maps/');
      await openCatalogue(page, phone);
      await page.locator('[data-cn-tab="statistics"]').click();
      await page.locator(`.cn-picks [data-cn-goto="${CATHOLIC}"]`).click();
      const catholic = card(page, CATHOLIC);
      // The newest census by council; the title is clear of the headings stuck above it.
      await expect(choice(catholic, 'place').locator('option:checked')).toHaveText('Northern Ireland');
      await expect(choice(catholic, 'year').locator('option:checked')).toHaveText('2021');
      await expect(choice(catholic, 'area').locator('option:checked')).toHaveText('Council');
      await expect(catholic.locator('[data-cn-act="statistic-compare"]')).toHaveCount(0);
      await expect.poll(() => catholic.locator('[data-cn-expand]').evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + 30, r.top + 6)); })).toBe(true);
      for (const control of await catholic.locator('.cn-card__panel select, .cn-card__panel button').all()) if (phone) expect((await control.boundingBox()).height).toBeGreaterThanOrEqual(44);

      await catholic.locator('[data-cn-act="statistic-show"]').click();
      await expect.poll(() => onMap(page)).toEqual(['data-2021-religion-catholic-lgd']);
      if (phone) await expect.poll(() => page.evaluate(() => window.uiController.currentStateId)).toBe('map-full');
      const before = await view(page);

      // Another year on the card swaps it on the map and keeps the view.
      await openCatalogue(page, phone);
      await choice(catholic, 'year').selectOption({ label: '2011' });
      await expect.poll(() => onMap(page), { timeout: 30000 }).toEqual(['ni-2011-religion-catholic-lgd']);
      expect(await view(page)).toEqual(before);

      // A second subject, compared; it opens on the place last chosen.
      await openCatalogue(page, phone);
      await page.evaluate(() => window.uiController._catalogueNext.go('statistics'));
      await page.locator(`.cn-picks [data-cn-goto="${NO_CAR}"]`).click();
      await card(page, NO_CAR).locator('[data-cn-act="statistic-compare"]').click();
      await expect.poll(async () => (await onMap(page)).length, { timeout: 30000 }).toBe(2);
      await expect(page.locator('[data-cn-compare]')).toBeVisible();

      // The legend's choices change only the statistic they belong to, and keep the focus.
      await page.evaluate(() => { document.querySelector('#test2MapLegend > details').open = true; });
      const key = page.locator('#test2MapLegend [data-legend-choices="Religion: Catholic"]');
      if (!await key.evaluate((el) => el.open)) await key.locator('summary').click();
      await choice(key, 'place').focus();
      await choice(key, 'place').selectOption({ label: 'Republic of Ireland' });
      await expect.poll(async () => (await onMap(page)).filter((id) => id.startsWith('roi-')).length, { timeout: 30000 }).toBe(1);
      expect(await onMap(page)).toHaveLength(2);
      await expect(choice(key, 'place')).toBeFocused();

      // Show on map leaves one.
      await openCatalogue(page, phone);
      await card(page, NO_CAR).locator('[data-cn-act="statistic-remove"]').click();
      await expect.poll(async () => (await onMap(page)).length).toBe(1);
      await card(page, NO_CAR).locator('[data-cn-act="statistic-show"]').click();
      await expect.poll(async () => (await onMap(page)).filter((id) => !/no-car/.test(id)), { timeout: 30000 }).toEqual([]);
      await expect(page.locator('[data-cn-compare]')).toBeHidden();
    });

    test('an old link opens its card set to match, and leaves boundary maps alone', async ({ page }) => {
      await page.goto('/maps/#layers=counties-ireland-1922,data-2021-religion-catholic-ward&cat=map/data-2021-religion-catholic-ward');
      await openCatalogue(page, phone);
      await expect.poll(async () => (await onMap(page)).length, { timeout: 90000 }).toBe(2);
      const catholic = card(page, CATHOLIC);
      await expect(choice(catholic, 'area').locator('option:checked')).toHaveText('Ward');
      await choice(catholic, 'area').selectOption({ label: 'Council' });
      await expect.poll(async () => (await onMap(page)).sort(), { timeout: 30000 }).toEqual(['counties-ireland-1922', 'data-2021-religion-catholic-lgd']);
    });
  });
}

test('search finds a subject by everyday words, and Details lists its areas in order', async ({ page }) => {
  test.setTimeout(180000);
  await page.goto('/maps/#detail=data-2021-religion-catholic-lgd');
  const details = page.locator('#catalogueDetailView');
  await details.locator('[data-statistic-ranks] summary').click({ timeout: 90000 });
  await expect(details.locator('[data-statistic-ranks] li')).toHaveCount(11);
  await expect(details.locator('.catalogue-detail__overall')).toHaveText('All areas together: 42.3%');
  await expect(details.locator('a[href^="/pages/census-explorer#"]')).toHaveCount(1);
  for (const [words, id] of [['without a car', NO_CAR], ['roman catholic', CATHOLIC], ['gaeilge', 'census-statistics-some-ability-in-irish'], ['renting', 'census-statistics-private-rented-households']]) {
    await page.goto('/maps/');
    await openCatalogue(page, false);
    await page.locator('[data-cn-tab="statistics"]').click();
    await page.fill('#searchInput', words);
    await expect(card(page, id).first(), words).toBeVisible({ timeout: 15000 });
  }
});

test('a link to a statistic\'s Details opens it before the catalogue has loaded', async ({ page }) => {
  test.setTimeout(120000);
  await page.route(/data\/catalogue\/catalogue[^/]*\.json/, async (route) => { await new Promise((done) => { setTimeout(done, 4000); }); await route.continue(); });
  await page.goto('/maps/#detail=data-2021-religion-catholic-lgd');
  await expect(page.locator('#catalogueDetailView [data-statistic-ranks]')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('#catalogueDetailView .catalogue-detail__name')).toHaveText('Religion: Catholic, NI 2021, by council', { timeout: 30000 });
});
