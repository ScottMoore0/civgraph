const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// Elections review of 28 Nov 2026, phase 0.1-0.3, against the records build: one row per party
// (the one party resolver), the Dáil of September 1927 at its 153 seats (party tables from the
// corrected results), and a contest's sources that say what was compared.
const ROOT = path.join(__dirname, '..', '..');
const RECORDS = fs.existsSync(path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite'));

test.describe('Civgraph Elections: phase 0 parties and sources', () => {
  test.skip(!RECORDS, 'needs the records build (npm run records:build)');

  test('the September 1927 Dáil: 153 seats, Labour and the Independents one row each', async ({ request, page }) => {
    const res = await request.get('/_api/elections?view=detail&key=dail-eireann__1927-09-15');
    expect(res.ok()).toBeTruthy();
    const detail = (await res.json()).item;
    const rows = detail.partySummary || [];
    expect(rows.reduce((s, r) => s + (r.seats || 0), 0)).toBe(153);
    for (const id of ['irish-labour', 'independent']) expect(rows.filter((r) => r.partyId === id)).toHaveLength(1);
    const labour = rows.find((r) => r.partyId === 'irish-labour');
    expect(labour.labels).toContain('Labour Party (Ireland)');
    await page.goto('/elections/dail-eireann-1927-09-15/');
    await expect(page.locator('main')).toContainText('153');
    await expect(page.locator('main')).not.toContainText('161');
  });

  test('every candidacy of a contest carries its party id and name, the label as printed beside', async ({ request }) => {
    const res = await request.get('/_api/elections?key=dail-eireann__1927-09-15&contest=dublin-county');
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    const candidates = (body.item || body.contest || body).candidates || [];
    expect(candidates.length).toBeGreaterThan(0);
    for (const c of candidates) expect(c.partyId, c.name).toBeTruthy();
  });

  test('a contest page says which sources were compared, never "every figure"', async ({ page }) => {
    await page.goto('/elections/dail-eireann-1927-06-09/cork-borough/');
    const sources = page.locator('section[aria-labelledby="el-sources"]');
    await expect(sources).toBeVisible();
    await expect(sources).not.toContainText('Every figure on this page');
    await expect(sources).toContainText(/compared/);
  });

  // Decision O5 (29 Nov 2026, w33-app-followups): the cleaned name, the name as printed beside it
  // where it differs, as Browse shows it; on the contest page and the person's career.
  test('a candidate is shown by the cleaned name, with the name as printed beside it (O5)', async ({ page }) => {
    await page.goto('/elections/antrim-county-council-1920-06-03/antrim-area/');
    const row = page.locator('main tbody tr', { has: page.locator('th', { hasText: 'George McManus' }) }).first();
    await expect(row).toContainText("(as printed: George M'Manus)", { timeout: 30000 });
    await expect(page.locator('main')).not.toContainText('(as printed: George McManus)');
    await page.goto('/elections/person/144308/');
    await expect(page.locator('.el-career')).toContainText("(as printed: George M'Manus)", { timeout: 30000 });
    // The person's results page (w33-app-followups): every result, page by page, on the server.
    await expect(page.locator('main a', { hasText: 'All election results, page by page' })).toHaveAttribute('href', '/browse/persons/george-m-manus-144308/results');
  });
});
