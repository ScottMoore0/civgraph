const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// "Rejected ballot papers" and "Postal and proxy votes" on Northern Ireland election and contest
// pages, the 1998 referendum's turnout by constituency, and the 2018 recall petition at its new
// address (stream w63-figures; owner approvals of 23 Dec 2026). The figures come from the records
// build; without one the spec skips. BALLOT_SHOTS=<folder> saves full-page screenshots.
const ROOT = path.join(__dirname, '..', '..');
const RECORDS = fs.existsSync(path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite'));
const SHOTS = process.env.BALLOT_SHOTS || '';
const WESTMINSTER = 'house-of-commons-of-the-united-kingdom';

async function shots(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const [size, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 375, height: 812 }]]) {
    await page.setViewportSize(viewport);
    await page.screenshot({ path: path.join(SHOTS, `${name}-${size}.png`), fullPage: true });
  }
}
/** No part of the page is wider than the window: a wide table scrolls in its own frame. */
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test.describe('Elections: rejected ballot papers, postal and proxy votes, and the recall petition', () => {
  test.skip(!RECORDS, 'needs the records build (npm run records:build)');

  test('Westminster 2001: both tables with 18 constituencies, their totals and a CSV each', async ({ page }) => {
    await page.goto(`/elections/${WESTMINSTER}-2001-06-07/`);
    const rejected = page.locator('[data-ballot-papers="rejected"]');
    await expect(rejected.locator('h2')).toHaveText('Rejected ballot papers');
    await expect(rejected.locator('[data-ballot-row]')).toHaveCount(18);
    await expect(rejected.locator('[data-ballot-total] td').last()).toHaveText('7,038');
    const postal = page.locator('[data-ballot-papers="postal"]');
    await expect(postal.locator('h2')).toHaveText('Postal and proxy votes');
    await expect(postal.locator('[data-ballot-total] td').first()).toHaveText('31,104');
    await expect(postal.locator('[data-ballot-total] td').last()).toHaveText('10,015');
    await expect(postal.locator('a[download]')).toHaveAttribute('download', `${WESTMINSTER}-2001-06-07-postal-votes.csv`);
    // The booklets' long column names wrap, so no column is out of sight on a desktop screen.
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const section of [rejected, postal]) expect(await section.locator('.cg-table-wrap').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await shots(page, 'westminster-2001');
    await page.setViewportSize({ width: 375, height: 812 });
    expect(await fits(page)).toBe(true);
  });

  test('a contest shows its own figures; a contest with none has no section', async ({ page }) => {
    await page.goto(`/elections/${WESTMINSTER}-2001-06-07/foyle/`);
    await expect(page.locator('[data-ballot-papers="rejected"] tbody tr').last()).toContainText('495');
    await expect(page.locator('[data-ballot-papers="postal"] tbody tr').first()).toContainText('1,461');
    await shots(page, 'westminster-2001-foyle');
    await page.goto(`/elections/${WESTMINSTER}-2017-06-08/foyle/`);
    await expect(page.locator('h1')).toContainText('Foyle');
    await expect(page.locator('[data-ballot-papers]')).toHaveCount(0);
  });

  test('1998 referendum: 1,175,741 electors, the other figure in a note, and every constituency', async ({ page }) => {
    await page.goto('/elections/northern-ireland-referendum-1998-05-22-belfast-agreement/');
    await expect(page.locator('dl.cg-facts')).toContainText('1,175,741');
    await expect(page.locator('dl.cg-facts')).not.toContainText('1,175,403');
    await expect(page.locator('[data-electorate-note]')).toContainText('1,175,403');
    await expect(page.locator('[data-ballot-papers="turnout-areas"] [data-ballot-row]')).toHaveCount(18);
    await expect(page.locator('[data-ballot-papers="postal"] [data-ballot-row]')).toHaveCount(18);
    await shots(page, 'referendum-1998');
  });

  test('1973 border poll: 1,030,084 electors, and why 5,973 papers were rejected', async ({ page }) => {
    await page.goto('/elections/northern-ireland-referendum-1973-03-08-border-poll/');
    await expect(page.locator('dl.cg-facts')).toContainText('1,030,084');
    const rejected = page.locator('[data-ballot-papers="rejected"]');
    await expect(rejected).toContainText('Voting for more than one question');
    await expect(rejected.locator('tbody tr').last()).toContainText('5,973');
    await expect(rejected.locator('[data-search-extract]')).toHaveCount(2);
    await shots(page, 'border-poll-1973');
  });

  test('2018 petition: the old address opens the new one, with signatures, signing sheets and its dates', async ({ page, request }) => {
    await page.goto(`/elections/${WESTMINSTER}-2018-08-29/`);
    await expect(page.locator('h1')).toHaveText('2018 North Antrim recall petition');
    const facts = page.locator('[data-recall-petition]');
    for (const text of ['08 Aug 2018 to 19 Sep 2018', '20 Sep 2018', '7,099', '75,428', '7,543']) await expect(facts).toContainText(text);
    await expect(page.locator('[data-rejected-sheets] tbody tr').last()).toContainText('14');
    await expect(page.locator('main')).not.toContainText(/7,090|29 Aug/);
    await expect(page.locator('#el-sources ~ ol')).toContainText('Public Notice of Outcome of Petition');
    await shots(page, 'petition-2018');
    await page.goto(`/elections/${WESTMINSTER}-2018-09-19/north-antrim/`);
    await expect(page.locator('[data-recall-petition]')).toContainText('7,099');
    await shots(page, 'petition-2018-north-antrim');
    const api = await request.get(`/_api/elections?key=${WESTMINSTER}__2018-08-29`);
    expect(api.ok()).toBe(true);
    expect(JSON.stringify(await api.json())).toContain('2018-09-19');
  });
});
