const { test, expect } = require('./helpers/no-tile-network.cjs');
const AxeBuilder = require('@axe-core/playwright').default;
const fs = require('fs');
const path = require('path');

// The additions of 23 Dec 2026 (stream w64-elections): the 1974 council areas, the note on the electorates of
// 1833-49 and the religion of borough voters. Against the local records build; skipped without it.
const ROOT = path.join(__dirname, '..', '..');
const RECORDS = fs.existsSync(process.env.CIVGRAPH_RECORDS_DB || path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite'));

test('the religion of borough voters: a chart, two tables, the notes and the source', async ({ page }) => {
  await page.goto('/elections/voters-religion/');
  await expect(page.locator('h1')).toHaveText('Religion of borough voters, 1832–84');
  await expect(page).toHaveTitle(/Religion of borough voters/);
  await expect(page.locator('.cg-chart svg')).toBeVisible();
  await expect(page.locator('[data-voters-religion] tbody tr')).toHaveCount(20);
  await expect(page.locator('[data-voters-religion] tbody tr', { hasText: 'Bandon' })).toContainText('70.0%');
  await expect(page.locator('.el-notes li')).toHaveCount(6);
  await expect(page.locator('a[data-tab="voters-religion"]')).toHaveAttribute('aria-current', 'page');
  const axe = await new AxeBuilder({ page }).include('#el-view').analyze();
  expect(axe.violations).toEqual([]);
});

test.describe('with the records build', () => {
  test.skip(!RECORDS, 'needs the records build (npm run records:build)');

  test('a Dublin City area of 1974 has its candidates and five members', async ({ page }) => {
    await page.goto('/elections/ireland-local-1974-06-18/area-no-1-howth-clontarf-east-coolock/');
    await expect(page.locator('#el-view')).toContainText('Vincent Manning');
    await expect(page.locator('#el-view')).toContainText('19,327');
  });

  test('an electorate of 1841 carries the note, one of 1852 does not', async ({ page }) => {
    await page.goto('/elections/house-of-commons-of-the-united-kingdom-1841-06-29/belfast/');
    await expect(page.locator('#el-view')).toContainText('The lists of electors were far too long in these years');
    await expect(page.locator('#el-view')).toContainText('about 1,900 real ones');
    await page.goto('/elections/house-of-commons-of-the-united-kingdom-1852-07-07/belfast/');
    await expect(page.locator('h1')).toContainText('Belfast');
    await expect(page.locator('#el-view')).not.toContainText('The lists of electors were far too long');
  });
});
