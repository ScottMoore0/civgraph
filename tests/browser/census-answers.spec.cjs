// What people wrote in the 1901 and 1911 censuses: choose a county and a subject, read the answers beside their classes, find
// one, show more; the address keeps the choice. The tables are the fixture of census-answers.test.mjs, in place of the data origin.
const path = require('node:path');
const { existsSync, readFileSync } = require('node:fs');
const { test, expect } = require('./helpers/no-tile-network.cjs');

const FIXTURES = path.join(__dirname, '..', 'fixtures', 'census-answers');

test.beforeEach(async ({ page }) => {
  await page.route(/\/data\/census\/derived\/census-answers-[\d-]+\//, (route) => {
    const file = path.join(FIXTURES, path.basename(new URL(route.request().url()).pathname));
    return existsSync(file) ? route.fulfill({ body: readFileSync(file, 'utf8'), contentType: file.endsWith('.json') ? 'application/json' : 'text/csv' }) : route.fulfill({ status: 404 });
  });
});

for (const width of [375, 1280]) {
  test(`a county's answers are read beside their classes, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/pages/census-answers.html');
    await page.getByLabel('County', { exact: true }).selectOption('leitrim');
    await expect(page.getByRole('row', { name: /^Farmer's Son / })).toContainText('1,844');
    await page.getByLabel('Subject', { exact: true }).selectOption('religion');
    await expect(page.locator('#ca-count')).toHaveText('130 different answers, given by 68,501 people in 1901 and 63,123 in 1911');
    const row = page.locator('#ca-list tbody tr').nth(2);
    await expect(row).toContainText('3,542');
    await expect(row.getByText('Protestant Episcopalians').filter({ visible: true })).toHaveCount(1);
    await expect(page.locator('#ca-list tbody tr')).toHaveCount(100);
    await page.getByRole('button', { name: 'Show more' }).click();
    await expect(page.locator('#ca-list tbody tr')).toHaveCount(130);
    await expect(page.getByRole('button', { name: 'Show more' })).toBeHidden();
    await page.getByLabel('Answer or class').fill('wesleyan');
    await expect(page.locator('#ca-list tbody tr').first()).toContainText('Wesleyan Methodist');
    await expect(page).toHaveURL(/\?county=leitrim&subject=religion&q=wesleyan$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}

test('the address opens a list, Back returns, and a table that does not load says so', async ({ page }) => {
  await page.goto('/pages/census-answers.html?county=leitrim&subject=religion&q=zzz');
  await expect(page.locator('#ca-count')).toHaveText('No answer has these words.');
  await page.getByLabel('Subject', { exact: true }).selectOption('occupation');
  await expect(page.getByRole('row', { name: /^Scholar / })).toBeVisible();
  await page.goBack();
  await expect(page.locator('#ca-count')).toHaveText('No answer has these words.');
  await page.getByLabel('County', { exact: true }).selectOption('kildare');
  await expect(page.getByRole('alert')).toHaveText('The answers could not be loaded. Please try again.');
});
