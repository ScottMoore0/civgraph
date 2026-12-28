const { test, expect } = require('./helpers/no-tile-network.cjs');

// "Show" on the statistics maps (owner, 25 and 26 Dec 2026): one category, the category most are in, or
// an average, offered only where the place, year and area have it; ties, near ties and every figure on a click.
// The figures here are the test's own: its CSV stands in for the one on data.civgraph.net.

const CATEGORIES = ['Catholic', 'Presbyterian', 'ChurchOfIreland', 'Methodist', 'OtherChristian', 'OtherReligions', 'NoReligion', 'ReligionNotStated'];
const AREAS = {
  'Omagh': [400, 300, 100, 20, 30, 50, 90, 10], // clear
  'Mid Tyrone': [300, 300, 100, 100, 50, 50, 90, 10], // a tie
  'West Tyrone': [330, 300, 100, 80, 40, 50, 90, 10], // within 5 points
};
const csvOf = (areas) => ['Geography,GeographyCode,MostCommon,MostCommon_pct,' + CATEGORIES.join(',') + ',Total',
  ...Object.entries(areas).map(([name, counts], i) => [name, `N1000${i}`, '', Math.max(...counts) / 10, ...counts, counts.reduce((a, b) => a + b, 0)].join(','))].join('\n') + '\n';

const strip = (page) => page.locator('#statisticStrip');
const choice = (page, kind) => strip(page).locator(`[data-statistic-choice="${kind}"]`);
const onMap = (page) => page.evaluate(() => window.__civgraphTest2.app.getLoadedLayerIds());
const options = (menu) => menu.locator('option').allTextContents();

for (const [name, use] of Object.entries({ phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, desktop: { viewport: { width: 1280, height: 900 } } })) {
  test.describe(`what a statistics map shows, ${name}`, () => {
    test.use(use);
    test.setTimeout(180000);

    test.beforeEach(async ({ page }) => {
      await page.route(/most-common\/ni-2021-most-common-religion-dea\.csv/, (route) => route.fulfill({ body: csvOf(AREAS), contentType: 'text/csv', headers: { 'access-control-allow-origin': '*' } }));
    });

    test('Show: the menu, the key, a tie and every category on a click', async ({ page }) => {
      await page.goto('/maps/#layers=ni-2021-most-common-religion-dea');
      await expect(choice(page, 'show')).toBeVisible({ timeout: 90000 });
      // Both official groupings by name: neither is the hidden default.
      expect(await options(choice(page, 'show'))).toEqual(['One category', 'Most common: Religion', 'Most common: Religious Community Background']);
      await expect(choice(page, 'show')).toHaveValue('ni-2021-most-common-religion-dea');
      await expect(choice(page, 'measure')).toHaveCount(0);

      const key = strip(page).locator('.test2-statistic-strip__categories li');
      await expect(key).toHaveCount(4);
      expect((await key.allInnerTexts()).map((text) => text.split('\n')[0].replace(/:.*/, '').trim())).toEqual(['Catholic', 'Presbyterian', 'Tie', 'Within 5 points']);
      await expect(strip(page).locator('.test2-statistic-strip__bar--shades .test2-statistic-strip__limit')).toHaveText(['30', '50', '70']);
      if (name === 'phone') {
        expect((await strip(page).boundingBox()).height).toBeLessThanOrEqual(76);
        expect(Math.round((await choice(page, 'show').boundingBox()).height)).toBeGreaterThanOrEqual(44);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);

      // The tie: striped, not filled; a click names both and gives every category, the largest first.
      const at = await page.evaluate(async () => {
        const { map } = window.__civgraphTest2.mapController;
        map.jumpTo({ center: [-7.12, 54.65], zoom: 10 });
        await new Promise((done) => { map.once('idle', done); setTimeout(done, 20000); });
        const { x, y } = map.project([-7.12, 54.65]);
        const box = map.getCanvas().getBoundingClientRect();
        return { stripes: map.queryRenderedFeatures([x, y]).some((f) => f.layer.id.includes('most-common-ties')), x: x + box.x, y: y + box.y };
      });
      expect(at.stripes).toBe(true);
      await page.mouse.click(at.x, at.y);
      const facts = page.locator('#featureInfo').filter({ hasText: 'Mid Tyrone' });
      await expect(facts).toContainText('Tie', { timeout: 15000 });
      await expect(facts).toContainText('Catholic, Presbyterian 30.0%');
      await expect(facts.locator('.feature-info__swatch')).toHaveCount(7);
      await expect(facts).toContainText('Not stated');
    });

    test('Show: from one category to the most common and to the other grouping, at the same place, year and area', async ({ page }) => {
      await page.goto('/maps/#layers=ni-2021-religion-presbyterian-dea');
      await expect(choice(page, 'show')).toBeVisible({ timeout: 90000 });
      await expect(choice(page, 'show')).toHaveValue('ni-2021-religion-presbyterian-dea');
      await choice(page, 'show').focus();
      await choice(page, 'show').selectOption({ label: 'Most common: Religion' });
      await expect.poll(() => onMap(page), { timeout: 30000 }).toEqual(['ni-2021-most-common-religion-dea']);
      await expect(choice(page, 'show')).toBeFocused();
      await choice(page, 'show').selectOption({ label: 'One category' });
      await expect.poll(async () => (await onMap(page))[0], { timeout: 30000 }).toMatch(/2021-religion-\w+-dea$/);
      await expect(choice(page, 'measure')).toHaveCount(1);
    });
  });
}

test.describe('what a statistics map shows, on a strip with no room for the Show menu', () => {
  test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
  test('its options are in the "More" menu, and the strip is no taller', async ({ page }) => {
    test.setTimeout(180000);
    await page.route(/most-common\/ni-2021-most-common-religion-dea\.csv/, (route) => route.fulfill({ body: csvOf(AREAS), contentType: 'text/csv', headers: { 'access-control-allow-origin': '*' } }));
    await page.goto('/maps/#layers=ni-2021-religion-catholic-dea');
    await expect(choice(page, 'measure')).toBeVisible({ timeout: 90000 });
    await expect(choice(page, 'show')).toHaveCount(0);
    expect((await strip(page).boundingBox()).height).toBeLessThanOrEqual(76);
    await strip(page).locator('[data-statistic-more]').click();
    await expect(page.getByRole('menuitem', { name: /^Most common: / })).toHaveText(['Most common: Religion', 'Most common: Religious Community Background']);
    await page.getByRole('menuitem', { name: 'Most common: Religion', exact: true }).click();
    await expect.poll(() => onMap(page), { timeout: 30000 }).toEqual(['ni-2021-most-common-religion-dea']);
    // Here the menu says what the map is, so it stays.
    await expect(choice(page, 'show')).toBeVisible();
  });
});
