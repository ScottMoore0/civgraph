// The Townlands page: choose a county, find a townland, read its figures; the address keeps the townland. The county's
// tables are the fixture of townlands.test.mjs, answered in place of the data origin, with its 1901 and 1911 returns (kildare-returns-*.csv:
// the three townlands' rows of the real tables, w64-returns).
const path = require('node:path');
const { readFileSync } = require('node:fs');
const { test, expect } = require('./helpers/no-tile-network.cjs');

const FIXTURES = path.join(__dirname, '..', 'fixtures', 'townlands');

test.beforeEach(async ({ page }) => {
  await page.route(/\/data\/census\/derived\/(townlands|townland-tables)\//, (route) => {
    const name = path.basename(new URL(route.request().url()).pathname);
    return route.fulfill({ body: readFileSync(path.join(FIXTURES, name), 'utf8'), contentType: name.endsWith('.json') ? 'application/json' : 'text/csv' });
  });
});

for (const width of [375, 1280]) {
  test(`a townland is found and its figures read, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/pages/townlands.html');
    await page.getByLabel('County', { exact: true }).selectOption('kildare');
    await expect(page.locator('#tl-count')).toHaveText('3 townlands');
    await page.getByLabel('Townland', { exact: true }).fill('ardr');
    await expect(page.locator('#tl-count')).toHaveText('1 townland');
    await page.getByRole('link', { name: 'Ardree' }).click();
    await expect(page.getByRole('heading', { name: 'Ardree, County Kildare' })).toBeFocused();
    await expect(page).toHaveURL(/\?t=tl-kildare-5201$/);
    const people = page.getByRole('table', { name: 'People and houses' });
    await expect(people.getByRole('row', { name: /^1911/ })).toContainText('173');
    // Two readings agree on Ardree's 1851 since 25 Dec 2026: no figure of its is marked.
    await expect(people.getByRole('row', { name: /^1851/ })).toContainText('242');
    await expect(page.locator('#tl-detail')).not.toContainText('unclear');
    // The page also draws the townland's 1901 and 1911 census returns (w64-returns), from the county's two returns tables.
    await expect(page.locator('#tl-returns')).toContainText('Census returns, 1901 and 1911');
    expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.querySelector("#tl-detail").getBoundingClientRect().right) - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}

test('a figure no other reading confirms is marked unclear, and the page says what that means', async ({ page }) => {
  await page.route(/\/data\/census\/derived\/(townlands|townland-tables)\/kildare-people\.csv/, (route) => {
    const [head, ...rows] = readFileSync(path.join(FIXTURES, 'kildare-people.csv'), 'utf8').trim().split(/\r?\n/);
    const at = head.split(',').indexOf('Unclear');
    const marked = rows.map((row) => row.split(',').map((cell, i) => (i === at ? '1851' : cell)).join(','));
    return route.fulfill({ body: [head, ...marked].join('\n'), contentType: 'text/csv' });
  });
  await page.goto('/pages/townlands.html?t=tl-kildare-5201');
  await expect(page.getByRole('table', { name: 'People and houses' }).getByRole('row', { name: /^1851/ })).toContainText('unclear');
  await expect(page.locator('#tl-detail')).toContainText('Figures marked “unclear” may be misread');
});

test('the address opens a townland, Back returns, and an unknown one says so', async ({ page }) => {
  await page.goto('/pages/townlands.html?t=tl-kildare-31345');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('Abbeyland, County Kildare');
  await expect(page.locator('.tl-change')).toContainText('Between 1841 and 1851 the population rose by 6%.');
  // People per inhabited house always has one decimal (6.0, not 6); the wide tables can be scrolled from the keyboard; the
  // census-book source line sits directly under the book tables, before the returns box.
  await expect(page.getByRole('table', { name: 'People and houses' }).getByRole('row', { name: /^1841/ }).locator('td').last()).toHaveText('6.0');
  await expect(page.getByRole('region', { name: 'People and houses' })).toHaveAttribute('tabindex', '0');
  await expect(page.getByRole('region', { name: 'Area and valuation' })).toHaveAttribute('tabindex', '0');
  expect(await page.evaluate(() => {
    const notes = document.querySelector('#tl-detail .tl-notes');
    return [notes?.firstElementChild?.textContent?.startsWith('Source: Census of Ireland'), notes?.previousElementSibling?.classList.contains('tl-scroll'), notes?.nextElementSibling?.id];
  })).toEqual([true, true, 'tl-returns']);
  await page.getByRole('link', { name: 'Ardree' }).click();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('Ardree, County Kildare');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('Abbeyland, County Kildare');
  await page.goto('/pages/townlands.html?t=tl-kildare-1');
  await expect(page.locator('#tl-detail')).toContainText('We have no townland with this address.');
});
