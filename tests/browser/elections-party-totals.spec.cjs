const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// Elections held as party totals only (w62-1901-cork, owner 22 Dec 2026): the Cork Corporation's
// polls of 1929-1967, from Moran's tables, each at /elections/cork-corporation-<date>/
// with the party table, the seat and share charts, the notes and the sources, and no contests.
// The page comes from the records build's election detail; without a records build the spec skips.
// PARTY_TOTALS_SHOTS=<folder> saves full-page screenshots, desktop and phone.
const ROOT = path.join(__dirname, '..', '..');
const RECORDS = fs.existsSync(path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite'));
const SHOTS = process.env.PARTY_TOTALS_SHOTS || '';
const SIZES = [['desktop', { width: 1280, height: 900 }], ['phone', { width: 375, height: 812 }]];

test.describe('Elections: the Cork Corporation, party totals only', () => {
  test.skip(!RECORDS, 'needs the records build (npm run records:build)');

  test('1929: the notice, the facts, the party table and charts, the sources; no contests, no summary, no error', async ({ page }) => {
    /** @type {string[]} */
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    for (const [name, size] of SIZES) {
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme: 'light' });
      await page.goto('/elections/cork-corporation-1929-03-20/');
      await expect(page.locator('h1')).toHaveText('1929 Cork Corporation election');
      await expect(page.locator('[data-party-totals-only]')).toContainText('Only the party totals are on file for this election');
      const table = page.locator('[data-party-totals-table]');
      await expect(table.locator('tbody tr')).toHaveCount(6);
      await expect(table.locator('tbody tr').first()).toContainText('Independents');
      await expect(page.locator('[data-party-totals-labels]')).toContainText('Where our name for a party differs from the source\'s, the printed label is beside it.');
      await expect(page.locator('main')).toContainText('John Moran, "Local Elections in Cork City (1929-1967)", Journal of the Cork Historical and Archaeological Society');
      await expect(page.locator('#el-contests, .el-contests')).toHaveCount(0);
      await expect(page.locator('[data-party-totals-note]')).toHaveCount(0);
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `cork-1929-${name}-light.png`), fullPage: true });
      }
    }
    expect(errors).toEqual([]);
  });

  test('1930: a polling day from one house, and the date the source gives', async ({ page }) => {
    await page.goto('/elections/cork-corporation-1930-06-26/');
    await expect(page.locator('[data-party-totals-note="date-probable"]')).toHaveText('The polling day comes from one newspaper group only.');
    await expect(page.locator('[data-party-totals-note="date-in-source"]')).toContainText('The source gives the date as');
  });

  test('1967: the same day as the Irish local elections, linked; the sums that do not add up; the Department\'s figures', async ({ page }) => {
    for (const [name, size] of SIZES) {
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme: 'light' });
      await page.goto('/elections/cork-corporation-1967-06-28/');
      await expect(page.locator('h1')).toHaveText('1967 Cork Corporation election');
      await expect(page.locator('[data-party-totals-note="same-day"] a')).toHaveAttribute('href', '/elections/ireland-local-1967-06-28/');
      await expect(page.locator('[data-party-totals-note="sums"]')).toContainText('43,195');
      await expect(page.locator('[data-party-totals-department]')).toContainText('69,437');
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `cork-1967-${name}-light.png`), fullPage: true });
    }
  });

  test("the election's Browse record answers 200, titled", async ({ page }) => {
    const response = await page.goto('/browse/elections/cork-corporation-1929-03-20', { timeout: 120_000 });
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(/^1929 Cork Corporation election/);
    await expect(page.getByText('Loading browse data')).toHaveCount(0, { timeout: 60_000 });
    await expect(page.locator('#el-contests, [data-contest-row]')).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'cork-1929-browse-desktop-light.png'), fullPage: true });
  });

  test("the body's page lists its 14 elections; the home page lists the body under Local government", async ({ page }) => {
    for (const [name, size] of SIZES) {
      await page.setViewportSize(size);
      await page.goto('/elections/body/cork-corporation/', { timeout: 120_000 });
      await expect(page).toHaveTitle(/^Cork Corporation/);
      await expect(page.getByRole('heading', { level: 1, name: 'Cork Corporation' })).toBeVisible({ timeout: 60_000 });
      await expect(page.getByText('14 elections, 1929–1967.')).toBeVisible();
      await expect(page.locator('a[href="/elections/cork-corporation-1929-03-20/"]')).toHaveText(/1929 Cork Corporation election/);
      await expect(page.locator('a[href="/elections/cork-corporation-1967-06-28/"]')).toHaveText(/1967 Cork Corporation election/);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `cork-body-${name}-light.png`), fullPage: true });
    }
    await page.setViewportSize(SIZES[0][1]);
    await page.goto('/elections/');
    const local = page.locator('section[aria-label="Local government"]');
    await expect(local.locator('tr', { hasText: 'Cork Corporation' })).toContainText('1929–1967');
    await expect(local.locator('tr', { hasText: 'Cork Corporation' }).locator('td.num').first()).toHaveText('14');
  });
});
