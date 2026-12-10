const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// The council table on a Republic local election's page (stream w52-local-stat-rounds, owner's
// "1. B" of 10 Dec 2026): each council's electorate, poll and turnout from the Department of
// Housing, Local Government and Heritage, above the contests, on 1942, 1950 and 1967 (site/apps/
// elections/lib/council-statistics.js). The figures come from the records build's election detail;
// without a records build the spec skips. COUNCIL_SHOTS=<folder> saves full-page screenshots.
const ROOT = path.join(__dirname, '..', '..');
const RECORDS = fs.existsSync(path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite'));
const SHOTS = process.env.COUNCIL_SHOTS || '';

test.describe('Elections: council statistics on Republic local election pages', () => {
  test.skip(!RECORDS, 'needs the records build (npm run records:build)');

  test('1942: every council, the two with no election, the misprints, the source, above the contests', async ({ page }) => {
    await page.goto('/elections/ireland-local-1942-08-19/');
    const section = page.locator('[data-council-statistics]');
    await expect(section.locator('h2')).toHaveText('Councils: electorate and poll');
    await expect(section.locator('[data-council-row]')).toHaveCount(31);
    await expect(section.locator('[data-no-election]')).toHaveCount(2);
    await expect(section.locator('[data-no-election] th')).toHaveText(['Clare', 'Dublin']);
    await expect(section.locator('[data-misprint]')).toHaveCount(2);
    await expect(section.locator('[data-misprint]').first()).toContainText('Turnout printed as 63.4%');
    await expect(section.locator('thead')).toContainText('Poll (as given)');
    await expect(section.locator('[data-council-source] a').first()).toHaveAttribute('href', 'https://opendata.housing.gov.ie/dataset/3b27958a-5ffd-47a6-90ca-bb2cf735025e');
    await expect(section.locator('[data-council-source]')).toContainText('CC BY-SA 4.0');
    // above the contests
    const order = await page.evaluate(() => {
      const a = document.querySelector('[data-council-statistics]');
      const b = document.getElementById('el-contests');
      return a && b ? Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) : null;
    });
    expect(order).toBe(true);
  });

  test('1950: Dublin and Kerry had no election; valid poll', async ({ page }) => {
    await page.goto('/elections/ireland-local-1950-09-20/');
    const section = page.locator('[data-council-statistics]');
    await expect(section.locator('[data-no-election] th')).toHaveText(['Dublin', 'Kerry']);
    await expect(section.locator('thead')).toContainText('Valid poll');
    await expect(section.locator('[data-misprint]')).toHaveCount(2);
  });

  test('1967: votes cast, three kinds of council; and an election with no statistics has no table', async ({ page }) => {
    for (const [name, size] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 375, height: 812 }]]) {
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme: 'light' });
      await page.goto('/elections/ireland-local-1967-06-28/');
      const section = page.locator('[data-council-statistics]');
      await expect(section.locator('[data-council-row]')).toHaveCount(33);
      await expect(section.locator('thead')).toContainText('Votes cast');
      await expect(section).toContainText('Borough and urban district councils');
      await expect(section.locator('[data-council-turnout]')).toHaveText('Turnout is worked out here: the votes cast over the electorate.');
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `1967-${name}-light.png`), fullPage: true });
        await section.screenshot({ path: path.join(SHOTS, `1967-${name}-light-table.png`) });
      }
    }
    await page.goto('/elections/ireland-local-1979-06-07/');
    await expect(page.locator('h1')).toContainText('1979');
    await expect(page.locator('[data-council-statistics]')).toHaveCount(0);
  });
});
