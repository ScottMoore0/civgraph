const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// The bugs of the Elections benchmark of 6 Dec 2026 (stream w47-elections-bugs), as a reader meets
// them. Like elections-app.spec.cjs, it needs the records build (or CIVGRAPH_RECORDS_DB).
const ROOT = path.join(__dirname, '..', '..');
const RECORDS = fs.existsSync(process.env.CIVGRAPH_RECORDS_DB || path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite'));
const EXTRACTS = fs.existsSync(path.join(ROOT, 'site', 'apps', 'elections', 'extracts', 'index.json'));
const WASM = fs.existsSync(path.join(ROOT, 'src', 'libs', 'duckdb-wasm-1.29.0', 'duckdb-eh.wasm'));
const SLOW = { timeout: 20000 };

test.describe('Civgraph Elections: bugs of 6 Dec 2026', () => {
  test.skip(!RECORDS, 'needs the records build (npm run records:build)');

  test('turnout: an overall figure with its votes and electorate, none for the Seanad', async ({ page }) => {
    await page.goto('/elections/dail-eireann-2020-02-08/');
    await expect(page.locator('[data-election-turnout]')).toContainText('62.7%: 2,201,192 votes cast, spoilt papers included, of an electorate of 3,509,969', SLOW);
    await page.goto('/elections/seanad-eireann-2016-04-25/');
    await expect(page.locator('[data-election-turnout]')).toContainText('no overall figure', SLOW);
    await expect(page.locator('main')).toContainText('Cultural and Educational');
    await expect(page.locator('main')).not.toContainText('4,548,357');
  });

  test('3: no note on transfers on a first-past-the-post contest', async ({ page }) => {
    await page.goto('/elections/house-of-commons-of-the-united-kingdom-2024-07-04/north-down/');
    await expect(page.locator('main table').first()).toBeVisible(SLOW);
    await expect(page.locator('main')).not.toContainText('no further usable preference');
  });

  test('4: the President\'s contest says nothing of changed boundaries', async ({ page }) => {
    await page.goto('/elections/');
    const slug = await page.evaluate(async () => (JSON.stringify(await (await fetch('/_api/elections')).json()).match(/president[a-z-]*-2025-10-24/) || [])[0]);
    expect(slug).toBeTruthy();
    await page.goto(`/elections/${slug}/`);
    await expect(page.locator('[data-election-turnout]')).toContainText('45.8%', SLOW);
    await expect(page.locator('main')).not.toContainText('The boundaries changed at this election');
    await expect(page.locator('main')).not.toContainText('1 contest)');
  });

  test('9: on a phone every swing slider is on the screen', async ({ page }) => {
    test.skip(!EXTRACTS || !WASM, 'needs the pivot extracts and DuckDB');
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/elections/swing/');
    await expect(page.locator('table.el-swing-parties')).toBeVisible({ timeout: 25000 });
    const boxes = await page.locator('.el-swing-parties input[type=range]').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.right, r.width]; }));
    expect(boxes.length).toBeGreaterThan(2);
    for (const [left, right, width] of boxes) { expect(left).toBeGreaterThanOrEqual(0); expect(right).toBeLessThanOrEqual(375); expect(width).toBeGreaterThan(150); }
  });

  test('14: no fold-out heading of a contest page holds a second control', async ({ page }) => {
    await page.goto('/elections/dail-eireann-2024-11-29/dublin-central/');
    await expect(page.locator('main details').first()).toBeAttached(SLOW);
    expect(await page.locator('main summary a, main summary button, main summary input').count()).toBe(0);
  });
});
