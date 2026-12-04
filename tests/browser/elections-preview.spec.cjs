const { test, expect } = require('./helpers/no-tile-network.cjs');

// Civgraph Elections, the unreleased features (owner, 29 Nov 2026: "Build it, but do not put it
// public"): polls and projections (/elections/polls/, O-C) and election night (/elections/live/, O-D).
// The local server answers their data with the switches of the process that started it
// (packages/loader/src/local-api.mjs PREVIEW_ROUTES): unset, as in production, every page says
// "Not found". With CIVGRAPH_ELECTIONS_POLLS=1 and CIVGRAPH_ELECTIONS_LIVE=1 (and the records build,
// the extracts and DuckDB's WebAssembly for the projection; for the polls, CIVGRAPH_POLLS_DIR: the
// figures are private, outside the repository) the pages are exercised instead.
const ON = process.env.CIVGRAPH_ELECTIONS_POLLS === '1' && process.env.CIVGRAPH_ELECTIONS_LIVE === '1';

test.describe('Civgraph Elections: unreleased features', () => {
  test('off: the polls page and election night say "Not found", and no tab links them', async ({ page }) => {
    test.skip(ON, 'the switches are on in this run');
    for (const url of ['/elections/polls/', '/elections/live/', '/elections/live/?replay=northern-ireland-assembly__2022-05-05', '/elections/live/operator/']) {
      await page.goto(url);
      await expect(page.locator('#el-view h1')).toHaveText('Not found');
    }
    await expect(page.locator('a[href*="/elections/polls"], a[href*="/elections/live"]')).toHaveCount(0);
  });

  test('on: the polls page draws the average, the polls with citations and the projected seats', async ({ page }) => {
    test.skip(!ON, 'needs CIVGRAPH_ELECTIONS_POLLS=1 and CIVGRAPH_ELECTIONS_LIVE=1');
    test.skip(!process.env.CIVGRAPH_POLLS_DIR, 'needs CIVGRAPH_POLLS_DIR: the poll figures are private, outside the repository');
    test.setTimeout(90000);
    await page.goto('/elections/polls/?j=ie-dail');
    await expect(page.locator('#el-view h1')).toHaveText('Polls and projections', { timeout: 30000 });
    await expect(page.locator('[data-preview]')).toBeVisible();
    await expect(page.locator('table.el-polls tbody tr').first()).toBeVisible();
    await expect(page.locator('table.el-polls a[href^="https://"]').first()).toBeVisible();
    await expect(page.locator('#po-seats table')).toBeVisible({ timeout: 60000 });
    await page.selectOption('#po-j', 'ni-assembly');
    await expect(page.locator('table.el-polls')).toContainText('citation only');
  });

  test('on: the dry run replays the 2022 Assembly count to the seats won', async ({ page }) => {
    test.skip(!ON, 'needs CIVGRAPH_ELECTIONS_POLLS=1 and CIVGRAPH_ELECTIONS_LIVE=1');
    test.setTimeout(90000);
    await page.goto('/elections/live/?replay=northern-ireland-assembly__2022-05-05&speed=16');
    await expect(page.locator('#lv-summary')).toContainText('Seats filled: 0 of 90');
    await page.getByRole('button', { name: 'Play' }).click();
    await expect(page.locator('#lv-summary')).toContainText('Seats filled: 90 of 90', { timeout: 60000 });
    await expect(page.locator('#lv-change')).toContainText('+9');
    await expect(page.locator('#lv-contests details')).toHaveCount(18);
  });
});
