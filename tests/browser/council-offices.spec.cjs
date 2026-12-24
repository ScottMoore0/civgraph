const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// The council offices of the Northern Ireland Yearbooks (w64-yearbooks, owner 23 Dec 2026): a mayor's, a
// committee's and a chief executive's page in Browse, the offices list that keeps the councils' committees
// behind a button, and the council's control page that links to them. Skipped without a records build (and the
// control page without npm run build:elections-app). COUNCIL_OFFICES_SHOTS=<dir> saves pictures there.
const ROOT = path.join(__dirname, '..', '..');
const RECORDS = fs.existsSync(path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite'));
const INDEX = path.join(ROOT, 'site', 'apps', 'elections', 'extracts', 'index.json');
const TABLES = fs.existsSync(INDEX) && !!JSON.parse(fs.readFileSync(INDEX, 'utf8')).tables;
const SHOTS = process.env.COUNCIL_OFFICES_SHOTS || '';
const WIDTHS = [['desktop', 1280, 900], ['phone', 375, 812]];

async function finish(page, name, width, fullPage = true) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.addStyleTag({ content: '.app-header { position: static !important; }' });
  await page.screenshot({ path: path.join(SHOTS, `${name}-${width}.png`), fullPage });
}

test.describe('council offices', () => {
  test.beforeEach(async ({ page }) => { await page.emulateMedia({ colorScheme: 'light' }); });

  for (const [label, width, height] of WIDTHS) {
    test(`a mayor: in post by a year, never a start, with the note on its date (${label})`, async ({ page }) => {
      test.skip(!RECORDS, 'needs the records build');
      await page.setViewportSize({ width, height });
      await page.goto('/browse/offices/mayor-derry');
      await expect(page.locator('h1')).toHaveText('Mayor of Derry');
      const row = page.locator('#holders tr', { hasText: 'Kathleen McCloskey' });
      await expect(row).toContainText('in post by 2002');
      await expect(page.locator('.cg-citations')).toContainText('Northern Ireland Yearbook 2003, p. 231 – The book does not date its council pages.');
      await finish(page, 'mayor-derry', width);
    });

    test(`a committee: one office, its chairs and vice-chairs named as such (${label})`, async ({ page }) => {
      test.skip(!RECORDS, 'needs the records build');
      await page.setViewportSize({ width, height });
      await page.goto('/browse/offices/council-committee-belfast-contract-services');
      await expect(page.locator('h1')).toHaveText('Contract Services Committee (Belfast City Council)');
      await expect(page.locator('#holders tbody tr')).toHaveCount(4);
      await expect(page.locator('#holders tr', { hasText: '(vice-chair)' })).toContainText("Gerard O'Neill");
      await expect(page.locator('#holders tr', { hasText: '(deputy chair)' })).toContainText('David Browne');
      await finish(page, 'committee-belfast-contract-services', width);
    });

    test(`the council's control page links to its posts and committees (${label})`, async ({ page }) => {
      test.skip(!TABLES, 'needs npm run build:elections-app');
      await page.setViewportSize({ width, height });
      await page.goto('/elections/control/?council=ni-1973-ards');
      const section = page.locator('[data-council-offices-section]');
      await expect(section.locator('h2')).toHaveText('Council offices in Browse');
      await expect(section.locator('table')).toHaveCount(2);
      await expect(section.getByRole('link', { name: 'Mayor of Ards', exact: true })).toHaveAttribute('href', '/browse/offices/mayor-ards');
      await expect(section.getByRole('link', { name: 'Policy and Resources Committee' })).toHaveAttribute('href', '/browse/offices/council-committee-ards-policy-and-resources');
      await finish(page, 'council-ards', width);
      if (SHOTS) await section.screenshot({ path: path.join(SHOTS, `council-ards-section-${width}.png`) });
    });
  }

  for (const [label, width, height] of WIDTHS) {
    test(`a chief executive: a person registered with the post alone (${label})`, async ({ page }) => {
      test.skip(!RECORDS, 'needs the records build');
      await page.setViewportSize({ width, height });
      await page.goto('/browse/offices/chief-executive-council-belfast');
      await expect(page.locator('#holders')).toContainText('Still in post in 2007');
      await page.locator('#holders a', { hasText: 'Peter McNaney' }).click();
      await expect(page.locator('h1')).toHaveText('Peter McNaney');
      await expect(page.locator('#offices')).toContainText('Chief Executive of Belfast City Council');
      await finish(page, 'chief-executive', width);
    });

    test(`the reference books: a permanent secretary, a minister's year and how his end was found (${label})`, async ({ page }) => {
      test.skip(!RECORDS, 'needs the records build');
      await page.setViewportSize({ width, height });
      await page.goto('/browse/offices/ni-permanent-secretary-department-of-finance-and-personnel');
      await expect(page.locator('#holders tr', { hasText: 'Pat Carvill' })).toContainText('in post by');
      await expect(page.locator('.cg-citations')).toContainText('The book does not date its lists.');
      await finish(page, 'permanent-secretary', width);
      await page.goto('/browse/offices/ie-minister-for-lands');
      await expect(page.locator('#holders')).toContainText('The book gives only the year of appointment.');
      await finish(page, 'minister-for-lands', width);
    });
  }

  test('the offices list keeps the committees behind a button, and the address follows', async ({ page }) => {
    test.skip(!RECORDS, 'needs the records build');
    await page.goto('/browse/#/offices');
    const button = page.locator('[data-council-committees]');
    await expect(button).toHaveText('Show council committees');
    await expect(page.locator('.browse-labels-note')).toContainText('130 council committees are not listed.');
    await finish(page, 'offices-list', 1280, false);
    await button.click();
    await expect(page.locator('[data-council-committees]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/committees=1/);
    await page.goto('/browse/#/offices?q=contract%20services');
    await expect(page.locator('.browse-labels-note')).toContainText('council committees are not listed.');
  });
});
