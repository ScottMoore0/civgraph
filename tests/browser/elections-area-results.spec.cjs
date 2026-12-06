const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// The results by area on a presidential election's page in the Elections app
// (site/apps/elections/views/area-results.js): one table, sorted and totalled, with a CSV; the
// election stays one contest. And a European contest's official counts. Needs the records build.
const RECORDS = fs.existsSync(path.join(__dirname, '..', '..', 'tmp', 'records', 'civgraph-records.sqlite'));
const SHOTS = process.env.ELECTIONS_SHOTS || '';

for (const width of [1280, 375]) {
  test(`1990 presidential election: results by constituency at ${width}px`, async ({ page }) => {
    test.skip(!RECORDS, 'no records build');
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/elections/president-of-ireland-1990-11-07/');
    const section = page.locator('[data-area-results]');
    await expect(section.locator('h2')).toHaveText('Results by constituency');
    await expect(section.locator('tbody tr')).toHaveCount(41);
    await expect(page.locator('.el-contests tbody tr')).toHaveCount(1);
    await expect(section.locator('tfoot')).toContainText('1,574,651');
    // The largest figure first; then the second count, without the excluded candidate.
    await section.getByRole('button', { name: 'Valid poll' }).click();
    await expect(section.locator('th[aria-sort="descending"]')).toContainText('Valid poll');
    const headings = await section.locator('thead th').count();
    await section.locator('select').selectOption('2');
    await expect(section.locator('thead')).toContainText('Non-transferable');
    await expect(section.locator('thead th')).toHaveCount(headings);
    await expect(section.locator('a[download$="by-area.csv"]')).toHaveAttribute('href', /^data:text\/csv/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (SHOTS) {
      await section.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOTS, `areas-1990-${width}.png`) });
    }
  });
}

test('an election not counted by area has no such section', async ({ page }) => {
  test.skip(!RECORDS, 'no records build');
  await page.goto('/elections/european-parliament-ireland-1989-06-15/');
  await expect(page.locator('#el-contests')).toBeVisible();
  await expect(page.locator('[data-area-results]')).toHaveCount(0);
});
