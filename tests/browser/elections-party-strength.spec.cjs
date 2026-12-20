const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// Party strength between elections (owner's yes of 18 Dec 2026, w59-seats): the checked tables of
// data/elections/parties/party-strength.json on the Elections app's body pages (the records API,
// so they skip without a records build) and council control pages (the extracts' control table,
// so they skip without npm run build:elections-app), at a desktop width and at 375 px.
// PARTY_STRENGTH_SHOTS=<dir> saves a light-theme picture of each section there.
const ROOT = path.join(__dirname, '..', '..');
const RECORDS = fs.existsSync(path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite'));
const INDEX = path.join(ROOT, 'site', 'apps', 'elections', 'extracts', 'index.json');
const TABLES = fs.existsSync(INDEX) && !!JSON.parse(fs.readFileSync(INDEX, 'utf8')).tables;
const SHOTS = process.env.PARTY_STRENGTH_SHOTS || '';
const WIDTHS = [['desktop', 1280, 900], ['phone', 375, 812]];

/** The section, once drawn; no page overflow; the picture when asked for. */
async function strength(page, name, width) {
  const section = page.locator('[data-party-strength-section]');
  await expect(section.locator('h2')).toHaveText('Party strength between elections');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    // The sticky header would be drawn over a picture taller than the window.
    await page.addStyleTag({ content: '.app-header { position: static !important; }' });
    await section.screenshot({ path: path.join(SHOTS, `${name}-${width}.png`) });
  }
  return section;
}

test.describe('Civgraph Elections: party strength between elections', () => {
  test.beforeEach(async ({ page }) => { await page.emulateMedia({ colorScheme: 'light' }); });

  for (const [label, width, height] of WIDTHS) {
    test(`the Dáil's page: six dated tables, parties linked to their pages, each with its source (${label})`, async ({ page }) => {
      test.skip(!RECORDS, 'needs the records build');
      await page.setViewportSize({ width, height });
      await page.goto('/elections/body/dail-eireann/');
      const section = await strength(page, 'dail-eireann', width);
      const tables = section.locator('figure.el-strength__item');
      await expect(tables).toHaveCount(6);
      await expect(tables.first().locator('caption')).toHaveText('Party strength in Sep 2003');
      await expect(tables.nth(1).locator('caption')).toHaveText('Party strength on 31 Dec 2009');
      // The first row is the largest party, linked to its party page; the total closes the table.
      const first = tables.first();
      await expect(first.locator('tbody tr').first().locator('a.el-party-link')).toHaveAttribute('href', '/browse/parties/fianna-fail');
      await expect(first.locator('tbody tr').first().locator('td')).toHaveText('81');
      await expect(first.locator('tfoot')).toContainText('166');
      await expect(first.locator('figcaption a')).toHaveAttribute('href', 'https://doi.org/10.1080/0790718042000336172');
      await expect(first.locator('figcaption')).toContainText('p. 26, Table 2.1');
      // The table's own stated basis, and its vacant seats.
      await expect(tables.nth(2).locator('figcaption')).toContainText('Fianna Fáil 74 includes the Ceann Comhairle and 3 TDs without the whip.');
      await expect(tables.nth(2).locator('tbody')).toContainText('Vacant');
      // Civgraph's own party names (owner, 18 Dec 2026): Fianna Fáil with its accent in every table,
      // never the source's "Fianna Fail", which stays in the note under the table.
      await expect(first.locator('tbody tr').first().locator('th')).toHaveText('Fianna Fáil');
      for (const cells of await section.locator('table.el-strength__table').allTextContents()) expect(cells).not.toMatch(/Fianna Fail\b/);
      await expect(tables.nth(1).locator('[data-strength-printed]')).toContainText('“Fianna Fail” for Fianna Fáil');
      // The 2017 table prints "Workers and Unemployed Action": the site's party, linked to its page.
      await expect(tables.nth(4).locator('a.el-party-link[href="/browse/parties/workers-and-unemployed-action-group"]')).toHaveText('Workers and Unemployed Action Group');
      await expect(tables.nth(4).locator('[data-strength-printed]')).toContainText('“Workers and Unemployed Action” for Workers and Unemployed Action Group');
      // Labour's page is found by the party's registry name (its page is irish-labour).
      await expect(section.locator('a.el-party-link[href="/browse/parties/irish-labour"]').first()).toBeVisible();
      // Two tables to a row on a phone, more at a desktop width.
      const a = await tables.nth(0).boundingBox();
      const b = await tables.nth(1).boundingBox();
      expect(a && b && Math.abs(a.y - b.y) < 2).toBe(true);
      if (width <= 400) expect(a && a.width < width / 2).toBe(true);
      // No table is wider than its box: every seats column is in view, at both widths.
      const clipped = await tables.evaluateAll((els) => els.filter((el) => {
        const wrap = /** @type {HTMLElement} */ (el.querySelector('.cg-table-wrap'));
        return wrap.scrollWidth > wrap.clientWidth;
      }).length);
      expect(clipped).toBe(0);
    });

    test(`the Assembly's, the Commons' Northern Ireland seats, the Seanad's and the European Parliament's (${label})`, async ({ page }) => {
      test.skip(!RECORDS, 'needs the records build');
      await page.setViewportSize({ width, height });
      await page.goto('/elections/body/northern-ireland-assembly/');
      const section = await strength(page, 'northern-ireland-assembly', width);
      await expect(section.locator('figure.el-strength__item caption')).toHaveText(['Party strength on 31 Dec 2011', 'Party strength on 31 Dec 2014', 'Party strength on 31 Dec 2016']);
      await expect(section.locator('a.el-party-link[href="/browse/parties/dup"]').first()).toBeVisible();
      await page.goto('/elections/body/house-of-commons-of-the-united-kingdom/');
      const commons = await strength(page, 'house-of-commons-of-the-united-kingdom', width);
      await expect(commons.locator('figure.el-strength__item')).toHaveCount(6);
      await expect(commons.locator('figure.el-strength__item figcaption').first()).toContainText('The seats in Northern Ireland only.');
      // The Seanad's three, and the European Parliament's one (its Irish seats).
      await page.goto('/elections/body/seanad-eireann/');
      await expect((await strength(page, 'seanad-eireann', width)).locator('figure.el-strength__item')).toHaveCount(3);
      await page.goto('/elections/body/ireland-european/');
      await expect((await strength(page, 'ireland-european', width)).locator('figure.el-strength__item caption')).toHaveText(['Party strength on 31 Dec 2013']);
    });

    test(`a council's control page: its tables, and the note on the 2002 and 2005 checks (${label})`, async ({ page }) => {
      test.skip(!TABLES, 'needs the extracts with their tables (npm run build:elections-app)');
      await page.setViewportSize({ width, height });
      await page.goto('/elections/control/?council=ni-1973-ards');
      await expect(page.locator('h1')).toContainText('Ards');
      const section = await strength(page, 'ni-1973-ards', width);
      const tables = section.locator('figure.el-strength__item');
      await expect(tables.locator('caption')).toHaveText(['Party strength on 31 Dec 2002', 'Party strength on 31 Dec 2005']);
      await expect(tables.nth(1).locator('figcaption')).toContainText('Checked against Civgraph\'s own election results and by-elections only: no list of defections for this term was found.');
      // Ards 2005 prints Others before the SDLP: the parties come first, by their registry names.
      await expect(tables.nth(1).locator('tbody th')).toHaveText(['Democratic Unionist Party', 'Ulster Unionist Party', 'Alliance Party of Northern Ireland', 'Social Democratic and Labour Party', 'Sinn Féin', 'Others']);
      await expect(tables.nth(1).locator('[data-strength-printed]')).toContainText('“DUP” for Democratic Unionist Party');
      await page.goto('/elections/control/?council=ni-2014-belfast');
      const belfast = await strength(page, 'ni-2014-belfast', width);
      await expect(belfast.locator('figure.el-strength__item caption')).toHaveText(['Party strength on 31 Dec 2018']);
      await expect(belfast.locator('figcaption')).not.toContainText('no list of defections');
    });
  }

  test('a page with no checked table shows none', async ({ page }) => {
    test.skip(!TABLES, 'needs the extracts with their tables (npm run build:elections-app)');
    await page.goto('/elections/control/?council=belfast-county-borough-council');
    await expect(page.locator('.el-ctl-table')).toBeVisible();
    // The view has drawn and read the slice by the time the parties' names would be asked for.
    await page.waitForLoadState('networkidle');
    await expect(page.locator('[data-party-strength-section]')).toHaveCount(0);
  });
});
