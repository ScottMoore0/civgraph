const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// The polling days of the Republic's 1934, 1955 and 1960 local elections, when councils polled on
// different days (stream w52-local-stat-dates, owner's "1" of 10 Dec 2026; OT28): each proved day
// is a round of its own at /elections/ireland-local-<date>/, holding only the Department of
// Housing's figures for the councils that polled that day. Since w60-roi-locals (Dec 2026) seven of
// the days also have contests, from IrelandElection.com; 8 November 1934, 28 June 1955 and
// 30 June 1960 have none (statisticsOnly).
// The figures come from the records build's election detail; without a records build the spec
// skips. COUNCIL_SHOTS=<folder> saves full-page screenshots.
const ROOT = path.join(__dirname, '..', '..');
const RECORDS = fs.existsSync(path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite'));
const SHOTS = process.env.COUNCIL_SHOTS || '';

test.describe('Elections: polling days of 1934, 1955 and 1960', () => {
  test.skip(!RECORDS, 'needs the records build (npm run records:build)');

  test('1960, 23 June: the day\'s councils, the sources, the other days, and its contests', async ({ page }) => {
    for (const [name, size] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 375, height: 812 }]]) {
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme: 'light' });
      await page.goto('/elections/ireland-local-1960-06-23/');
      await expect(page.locator('h1')).toHaveText('1960 Irish local elections (23 June 1960)');
      await expect(page.locator('[data-statistics-only]')).toHaveCount(0);
      const section = page.locator('[data-council-statistics]');
      await expect(section.locator('[data-council-row]')).toHaveCount(10);
      await expect(section.locator('[data-council-row] th')).toContainText(['Carlow', 'Dublin', 'Kildare', 'Kilkenny', 'Louth', 'Meath', 'Monaghan', 'Tipperary S.R.', 'Dublin', 'Waterford']);
      await expect(section.locator('[data-council-total]')).toHaveCount(0);
      await expect(section.locator('[data-poll-day-sources] li').first()).toContainText('Irish Press, 23 June 1960, p. 1');
      await expect(section.locator('[data-poll-day-others] a')).toHaveCount(3);
      await expect(section.locator('[data-poll-day-others] a').first()).toHaveAttribute('href', '/elections/ireland-local-1960-06-28/');
      await expect(section.locator('[data-council-source]')).toContainText('CC BY-SA 4.0');
      await expect(page.locator('.el-contests tbody tr')).toHaveCount(18); // with Clane, settled from newspapers (w61-facts)
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `1960-06-23-${name}-light.png`), fullPage: true });
      }
    }
  });

  test('1934, 26 June: the county councils and Waterford; the councils with no election and those not filed are named', async ({ page }) => {
    await page.goto('/elections/ireland-local-1934-06-26/');
    const section = page.locator('[data-council-statistics]');
    await expect(section.locator('[data-council-row]')).toHaveCount(24);
    await expect(section.locator('[data-poll-day-no-election]')).toHaveText('No election this year: Kilkenny, Laoighis, Tipperary S.R., Waterford.');
    // Dublin is named apart, with its reason, since 10 Dec 2026 (4b1897c074): it had no city election in 1934.
    await expect(section.locator('[data-poll-day-unfiled]')).toHaveText('Not shown on any polling day, as their day is not proved by two sources: Cork county borough.');
    await expect(section.locator('[data-poll-day-held]')).toHaveText(/^Dublin county borough is not shown on any polling day: there was no Dublin City election in 1934 \(under the Local Government \(Dublin\) Act 1930 .*27 June 1933.*not been matched to that poll\.$/);
    await expect(section.locator('[data-poll-day-others] a')).toHaveAttribute('href', '/elections/ireland-local-1934-11-08/');
  });

  test('1934, 8 November: Limerick county borough on its own day (round 2); the page asks for no summary and logs no console error', async ({ page }) => {
    /** @type {string[]} */
    const errors = [];
    /** @type {string[]} */
    const summaries = [];
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('request', (request) => { if (/[?&]view=summary/.test(request.url())) summaries.push(request.url()); });
    await page.goto('/elections/ireland-local-1934-11-08/');
    await expect(page.locator('h1')).toHaveText('1934 Irish local elections (8 November 1934)');
    const section = page.locator('[data-council-statistics]');
    await expect(section.locator('[data-council-row] th')).toHaveText(['Limerick']);
    await expect(section.locator('[data-poll-day-sources]')).toContainText('Kerry News, 9 November 1934, p. 10');
    await expect(page.locator('[data-statistics-only]')).toContainText('Civgraph holds no contests, candidates or seats');
    await expect(page.locator('#el-contests')).toHaveCount(0);
    await expect(page.locator('#el-parties')).toHaveCount(0);
    expect(summaries).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("the day's Browse record answers 200, titled, with no contests", async ({ page }) => {
    const response = await page.goto('/browse/elections/ireland-local-1934-11-08', { timeout: 120_000 });
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(/^1934 Irish local elections \(8 November 1934\)/);
    await expect(page.locator('h1').first()).toContainText('1934 Irish local elections (8 November 1934)');
    await expect(page.getByText('Loading browse data')).toHaveCount(0, { timeout: 60_000 });
    await expect(page.locator('main')).toContainText('Irish local elections');
    await expect(page.locator('#el-contests, [data-contest-row]')).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, '1934-11-08-browse-desktop-light.png'), fullPage: true });
  });

  test('a round with contests keeps its page as it was', async ({ page }) => {
    await page.goto('/elections/ireland-local-1942-08-19/');
    await expect(page.locator('#el-contests')).toHaveCount(1);
    await expect(page.locator('[data-statistics-only]')).toHaveCount(0);
    await expect(page.locator('[data-poll-day]')).toHaveCount(0);
  });
});
