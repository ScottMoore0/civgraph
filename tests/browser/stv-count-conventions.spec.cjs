const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// The owner's STV count conventions of 28 Nov 2026 on every surface that shows a count:
// - a candidate (or several together, a bulk exclusion) is excluded at the stage at whose END they
//   were lowest; the NEXT stage's header names everyone whose votes it passes on ("Count 3
//   Exclusion of Liam Minehan, Justin Phelan", Tipperary North 2024, as the returning officer's
//   sheet heads it); the badge gives the stage that passes the votes on, as its header (decision O4, 29 Nov 2026):
//   "Excluded Stage 3 of 11" (NI) or "Excluded Count 3 of 11" (Ireland);
// - elected at the stage the quota was reached (Joanne Bunting, Belfast East 2022: stage 1, though
//   the NI feed records 3), "Elected Stage #" / "Elected Count #";
// - a candidate still in the count when the seats were filled is "Not elected" (Brian Smyth,
//   whom EONI's sheet labels Excluded);
// - "Stage" for Northern Ireland bodies, "Count" for Irish ones.
// Surfaces: the Elections app contest page, Browse's contest record and the map's By Count table.
// Needs the records build (the local API); skipped without it.
const ROOT = path.join(__dirname, '..', '..');
const RECORDS = fs.existsSync(process.env.CIVGRAPH_RECORDS_DB || path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite'));

test.describe('STV count conventions', () => {
  test.skip(!RECORDS, 'needs the records build (npm run records:build)');

  test('Elections app, NI: stage headers, elected at the quota, a left-over candidate not excluded', async ({ page }) => {
    await page.goto('/elections/northern-ireland-assembly-2022-05-05/belfast-east/');
    const sheet = page.locator('table.el-sheet').first();
    await expect(sheet.locator('thead th.el-stage-head').nth(2)).toHaveText('Stage 3 Exclusion of Eoin MacNeill');
    await expect(sheet.locator('thead th.el-stage-head').nth(3)).toHaveText("Stage 4 Transfer of Joanne Bunting's surplus");
    const outcome = (name) => sheet.locator('tbody tr', { hasText: name }).locator('td').last();
    await expect(outcome('Eoin MacNeill')).toHaveText('Excluded Stage 3 of 11');
    await expect(outcome('Joanne Bunting')).toHaveText(/^Elected Stage 1\b/);
    await expect(outcome('Brian Smyth')).toHaveText('Not elected');
  });

  test('Elections app, Dáil: a bulk exclusion in one count header, the badge at the count that passes their votes on', async ({ page }) => {
    await page.goto('/elections/dail-eireann-2024-11-29/tipperary-north/');
    const sheet = page.locator('table.el-sheet').first();
    await expect(sheet.locator('thead th.el-stage-head').nth(2)).toHaveText(/^Count 3 Exclusion of (Liam Minehan, Justin Phelan|Justin Phelan, Liam Minehan)$/);
    const outcome = (name) => sheet.locator('tbody tr', { hasText: name }).locator('td').last();
    await expect(outcome('Liam Minehan')).toHaveText(/^Excluded Count 3 of \d+$/);
    await expect(outcome('Justin Phelan')).toHaveText(/^Excluded Count 3 of \d+$/);
    await expect(outcome('Michael Lowry')).toHaveText(/^Elected Count 1\b/);
  });

  test('Browse contest record: the outcome gives the stage in the body\'s word', async ({ page }) => {
    // The server-rendered contest page (Browse phase 2), its Candidates table.
    await page.goto('/browse/elections/northern-ireland-assembly-2022-05-05-belfast-east');
    const table = page.locator('#candidates table');
    await table.waitFor({ timeout: 30000 });
    const outcome = (name) => table.locator('tbody tr', { hasText: name }).locator('td').last();
    await expect(outcome('Eoin MacNeill')).toHaveText('Excluded Stage 3 of 11');
    // After the elected mark (hidden from a screen reader): the stage and the order of election.
    await expect(outcome('Joanne Bunting')).toHaveText(/^\W*Elected Stage 1 · 2nd elected$/);
    await expect(outcome('Brian Smyth')).toHaveText('Not elected');
    // The Declaration of Result of 2022 prints the order, so no note says it was worked out.
    await expect(page.locator('#candidates [data-order-note]')).toHaveCount(0);
    // The count table's rounds in the body's word.
    await expect(page.locator('#counts thead th').nth(1)).toHaveText('Stage 1');
    // No sheet held prints the order of 2003: there the note stands.
    await page.goto('/browse/elections/northern-ireland-assembly-2003-11-26-belfast-east');
    await expect(page.locator('#candidates [data-order-note]')).toContainText('derived from the count');
  });

  test('map By Count: headers say whose votes a count passes on; statuses give the count', async ({ page }) => {
    test.setTimeout(150000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/maps/#layers=election-dil-ireann-2024-11-29&lng=-8.0&lat=52.9&zoom=8.00'
      + '&electionBody=D%C3%A1il+%C3%89ireann&electionDate=2024-11-29&electionView=counts&electionSelected=tipperary+north&electionCountDetail=1');
    const table = page.locator('#electionPaneContent .election-count-table');
    await table.locator('tbody tr').nth(2).waitFor({ timeout: 90000 });
    const heads = await table.locator('thead th.election-count-col').allTextContents();
    const joined = heads.map((h) => h.replace(/\s+/g, ' ').trim());
    expect(joined.some((h) => /^Count \d+ ?Exclusion of (Minehan, Phelan|Phelan, Minehan)$/.test(h))).toBe(true);
    expect(joined.some((h) => /^Count \d+ ?Transfer of Lowry's surplus$/.test(h))).toBe(true);
    expect(joined.some((h) => /Stage/.test(h))).toBe(false);
    const status = (name) => table.locator('tbody tr', { hasText: name }).locator('td.election-col-status');
    await expect(status('Liam Minehan')).toHaveText(/^Excluded Count 3 of \d+$/);
    await expect(status('Michael Lowry')).toHaveText(/^Elected Count 1(1st elected)?$/);
    await page.screenshot({ path: path.join(ROOT, 'tmp', 'scratch', 'stv-map-bycount.png') });
  });
});

// Owner decisions of 28 Nov 2026 (second set): one operation a header (a merged column says so,
// unit-tested), the non-transferable row's note by system on hover and focus, the order of
// election ("1st elected"), and the Seanad panels' figures as votes with a switch to the printed
// values (1,000 a paper).
test.describe('STV count figures', () => {
  test.skip(!RECORDS, 'needs the records build (npm run records:build)');

  test('Elections app: the non-transferable note on focus, and the order of election', async ({ page }) => {
    await page.goto('/elections/northern-ireland-assembly-2022-05-05/belfast-east/');
    // The transfers table starts folded (Elections plan 1.5, review D6), so open it first, by
    // keyboard: a pointer click would stop the later focus() from matching :focus-visible.
    await page.locator('#el-matrix > summary').focus();
    await page.keyboard.press('Enter');
    // The NI sheet records no non-transferable row; the transfers table works it out and carries the note.
    const tip = page.locator('.el-nt-tip:visible').first();
    await expect(tip).toHaveAttribute('data-tip', /rounding fractional transfer values down to two decimal places/);
    await expect(tip).toHaveAttribute('aria-describedby', 'el-nt-note');
    await expect(page.locator('#el-nt-note')).toContainText('rounding fractional transfer values');
    await tip.focus();
    const shown = await tip.evaluate((el) => getComputedStyle(el, '::after').content);
    expect(shown).toContain('two decimal places');
    const sheet = page.locator('table.el-sheet').first();
    await expect(sheet.locator('tbody tr', { hasText: 'Naomi Long' }).locator('[data-elected-order]')).toHaveText('1st elected');
    await expect(sheet.locator('tbody tr', { hasText: 'Joanne Bunting' }).locator('[data-elected-order]')).toHaveText('2nd elected');
    // The Declaration of Result of 2022 prints the order, so no note says it was worked out.
    await expect(page.locator('[data-order-note]')).toHaveCount(0);
    await page.locator('table.el-sheet').first().screenshot({ path: path.join(ROOT, 'tmp', 'scratch', 'stv-app-order-nt.png') });
    // No sheet held prints the order of 2003: there the note stands.
    await page.goto('/elections/northern-ireland-assembly-2003-11-26/belfast-east/');
    await expect(page.locator('[data-order-note]')).toContainText('derived from the count');
  });

  test('Elections app, a Seanad panel: votes by default, the printed values on the switch', async ({ page }) => {
    await page.goto('/elections/seanad-eireann-2020-03-30/administrative-panel/');
    const facts = page.locator('dl.cg-facts');
    await expect(facts).toContainText('141.75');
    await expect(page.locator('[data-values-note]')).toContainText('divided by 1,000');
    const tip = page.locator('table.el-sheet .el-nt-tip').first();
    if (await tip.count()) await expect(tip).toHaveAttribute('data-tip', /recorded separately/);
    await page.locator('[data-values-switch]').check();
    await expect(page).toHaveURL(/values=1/);
    await expect(page.locator('dl.cg-facts')).toContainText('141,751');
    await expect(page.locator('[data-values-switch]')).toBeChecked();
  });

  test('Browse, a Seanad panel: votes by default, the printed values on the switch', async ({ page }) => {
    // The server-rendered contest page: the switch is a checkbox the stylesheet reads, no script.
    await page.goto('/browse/elections/seanad-eireann-2020-03-30-administrative-panel');
    const table = page.locator('#candidates table');
    await table.waitFor({ timeout: 30000 });
    const daly = table.locator('tbody tr', { hasText: 'Mark Daly' });
    await expect(daly.locator('.cg-as-votes')).toHaveText('167');
    await expect(daly.locator('.cg-as-values')).toBeHidden();
    await expect(daly.locator('td').last()).toHaveText(/Elected Count 1 · 1st elected$/);
    await expect(page.locator('.cg-infobox')).toContainText('141.75 (141,751 as printed)');
    await page.getByLabel('Show values (1,000 per vote)').check();
    await expect(daly.locator('.cg-as-values')).toHaveText('167,000');
    await expect(daly.locator('.cg-as-votes')).toBeHidden();
  });

  test('map By Count: the non-transferable note on focus and the order of election', async ({ page }) => {
    test.setTimeout(150000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/maps/#layers=election-dil-ireann-2024-11-29&lng=-8.0&lat=52.9&zoom=8.00'
      + '&electionBody=D%C3%A1il+%C3%89ireann&electionDate=2024-11-29&electionView=counts&electionSelected=tipperary+north');
    const table = page.locator('#electionPaneContent .election-count-table');
    await table.locator('tbody tr').nth(2).waitFor({ timeout: 90000 });
    const tip = table.locator('.election-nt-tip');
    await expect(tip).toHaveAttribute('data-tip', /not effective/);
    await tip.focus();
    expect(await tip.evaluate((el) => getComputedStyle(el, '::after').content)).toContain('not effective');
    await expect(table.locator('tbody tr', { hasText: 'Michael Lowry' }).locator('.election-elected-order')).toHaveText('1st elected');
  });
});
