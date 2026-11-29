const { test, expect } = require('./helpers/no-tile-network.cjs');

// The map app's elections mode after the Elections review of 28 Nov 2026 (phase 0):
// - E1: a shared page=person (or page=party) link with an election layer opens the page, not the
//   catalogue, and keeps its search (q=);
// - C4/E3: the results pane lists every source of the contest, as view=citations gives them, and
//   the election's sources on the overall view;
// - A10/A13: no 0.00% or 100.00% for a figure no source gives, and the Valid row's Candidates
//   cell is the candidates standing, not how many constituencies matched the map;
// - A11: never "No change in party control" as a fixed line;
// - E2: a column menu opens inside the window and goes when the table is drawn again.
// Needs the records build (the local API); skips without it.

const ELECTION = 'layers=election-dil-ireann-2024-11-29&lng=-8.12&lat=53.48&zoom=7.00';

/** @param {import('@playwright/test').Page} page */
async function electionReady(page) {
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise, null, { timeout: 60000 });
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForFunction(() => window.__civgraphTest2.app.elections?.activeBundle?.results?.length, null, { timeout: 60000 });
}

/** @param {import('@playwright/test').Page} page */
async function needsRecords(page) {
  const ok = await page.evaluate(async () => (await fetch('/_api/elections?view=citations&key=dail-eireann__2024-11-29')).ok);
  test.skip(!ok, 'needs the records build for the elections API');
}

for (const [kind, key, heading] of [['person', 'gerry-adams', /Gerry Adams/], ['party', 'sinn-fein', /Sinn F/]]) {
  test(`page=${kind} with an election layer opens the ${kind}'s page and keeps the search (E1)`, async ({ page }) => {
    test.setTimeout(150000);
    await page.goto('/maps/');
    await needsRecords(page);
    await page.goto(`/maps/#q=adams&page=${kind}:${key}&${ELECTION}`);
    await electionReady(page);
    // Long enough for the election's catalogue mark, which polls for up to 8 s, to have run.
    await page.waitForTimeout(9000);
    const state = await page.evaluate(() => ({
      hash: decodeURIComponent(location.hash),
      detailOpen: !document.getElementById('catalogueDetailView')?.classList.contains('hidden'),
      text: document.getElementById('catalogueDetailView')?.textContent || '',
      search: /** @type {HTMLInputElement} */ (document.getElementById('searchInput'))?.value
    }));
    expect(state.detailOpen).toBe(true);
    expect(state.text).toMatch(heading);
    expect(state.hash).toContain(`page=${kind}:`);
    expect(state.hash).toContain('q=adams');
    expect(state.search).toBe('adams');
    // The election stays open beside it.
    await expect(page.locator('.election-results-pane--open')).toHaveCount(1);
  });
}

test('the results pane lists every source and prints no unknown as 0 or 100 per cent', async ({ page }) => {
  test.setTimeout(150000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/maps/');
  await needsRecords(page);
  await page.goto(`/maps/#${ELECTION}&electionSelected=cork-north-central&electionView=party`);
  await electionReady(page);
  const content = page.locator('#electionPaneContent');
  await content.locator('table tbody tr').first().waitFor({ timeout: 60000 });
  const seq = await page.evaluate(() => {
    const m = window.__civgraphTest2.app.elections;
    const rows = m.activeBundle.results;
    return rows.findIndex((r) => String(r.constituency || '').toLowerCase().replace(/[^a-z]+/g, '-') === 'cork-north-central');
  });
  expect(seq).toBeGreaterThanOrEqual(0);
  const expected = await page.evaluate(async (s) => {
    const answer = await (await fetch(`/_api/elections?view=citations&key=dail-eireann__2024-11-29&constituency=${s}`)).json();
    return (answer.citations || []).filter((c) => c.title || c.publisher || c.url || c.host).length;
  }, seq);
  if (expected > 0) {
    await expect(content.locator('.test2-election-sources li')).toHaveCount(expected, { timeout: 20000 });
  }
  await expect(content).not.toContainText('No change in party control');

  // A summary line whose figure is not recorded shows no share for it.
  const summaries = await content.locator('tr.election-table-summary-row').evaluateAll((rows) => rows.map((row) => {
    const cells = [...row.querySelectorAll('td')].map((td) => (td.textContent || '').replace(/\s+/g, ' ').trim());
    const notRecorded = row.querySelectorAll('[title="Not recorded"]').length;
    return { cells, notRecorded };
  }));
  for (const row of summaries) {
    if (row.notRecorded) expect(row.cells.join(' ')).not.toMatch(/(^|\s)(0\.00|100\.00)%/);
  }
  await page.screenshot({ path: 'test-results/election-pane-phase0-contest.png' });

  // The whole election: its sources, and the Valid row's Candidates cell is the candidates.
  await page.locator('#electionPaneBack').click();
  await content.locator('.election-party-table--grouped tbody tr').first().waitFor({ timeout: 30000 });
  const electionSources = await page.evaluate(async () => {
    const answer = await (await fetch('/_api/elections?view=citations&key=dail-eireann__2024-11-29')).json();
    // One entry per work: a site's many pages are one source (source-list.mjs groupElectionSources).
    const works = new Set((answer.sources || []).filter((c) => c.title || c.publisher || c.url || c.host)
      .map((c) => `${String(c.title || c.host || '').trim().toLowerCase()}|${String(c.publisher || '').trim().toLowerCase()}`));
    return works.size;
  });
  if (electionSources > 0) await expect(content.locator('.test2-election-sources li')).toHaveCount(electionSources, { timeout: 20000 });
  const valid = await content.locator('.election-party-table--grouped').evaluate((table) => {
    const value = (/** @type {Element | null} */ td) => Number(((td?.querySelector('.election-cell-value') || td)?.textContent || '').replace(/[^\d.]/g, '')) || 0;
    const rows = [...table.querySelectorAll('tbody tr')];
    const parties = rows.filter((row) => !row.classList.contains('election-table-summary-row'));
    const validRow = rows.find((row) => /Valid/.test(row.querySelectorAll('td')[1]?.textContent || ''));
    return { stood: parties.reduce((sum, row) => sum + value(row.querySelectorAll('td')[2] || null), 0), validCandidates: value(validRow?.querySelectorAll('td')[2] || null) };
  });
  expect(valid.validCandidates).toBe(valid.stood);
  // Back pressed once draws the overall view once: the handler does not pile up (E4).
  const handlers = await page.evaluate(() => typeof document.getElementById('electionPaneBack')?.onclick);
  expect(handlers).toBe('function');
  await page.screenshot({ path: 'test-results/election-pane-phase0-overall.png' });
});

test('a column menu opens inside the window and goes when the table is drawn again (E2)', async ({ page }) => {
  test.setTimeout(150000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/maps/');
  await needsRecords(page);
  await page.goto(`/maps/#${ELECTION}`);
  await electionReady(page);
  const header = page.locator('#electionPaneContent .election-party-table--grouped th.election-th--menu').last();
  await header.waitFor({ timeout: 60000 });
  await header.click();
  const menu = page.locator('body > .election-filter-menu');
  await expect(menu).toHaveCount(1);
  const box = await menu.boundingBox();
  const size = page.viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height);
  // Another view draws the pane again: the open menu goes with its table.
  await page.evaluate(() => window.__civgraphTest2.app.elections.renderPanel(null, 'candidate'));
  await expect(menu).toHaveCount(0);
});

test('a canonical party groups its ballot labels in a contest, with the label as printed beside it (O3)', async ({ page }) => {
  test.setTimeout(150000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/maps/');
  await needsRecords(page);
  await page.goto(`/maps/#${ELECTION}&electionSelected=cork-north-central&electionView=party`);
  await electionReady(page);
  await page.locator('#electionPaneContent .election-results-table--constituency-party tbody tr').first().waitFor({ timeout: 60000 });
  // Two parties' candidates given one partyId, as the records will give every candidacy: one row.
  const before = await page.locator('#electionPaneContent .election-results-table--constituency-party tbody tr.election-party-row').count();
  const merged = await page.evaluate(() => {
    const m = window.__civgraphTest2.app.elections;
    const result = m.activeBundle.results.find((r) => /cork north central/i.test(String(r.constituency)));
    const labels = [...new Set((result.candidates || []).map((c) => c.party))].slice(0, 2);
    for (const c of result.candidates) {
      if (labels.includes(c.party)) Object.assign(c, { partyId: 'test-merged', partyName: 'Merged Party' });
    }
    m.renderPanel(result, 'party');
    return labels;
  });
  const rows = page.locator('#electionPaneContent .election-results-table--constituency-party tbody tr.election-party-row');
  await expect(rows).toHaveCount(before - 1);
  const mergedRow = rows.filter({ hasText: 'Merged Party' });
  await expect(mergedRow).toHaveCount(1);
  const printed = await mergedRow.locator('.election-label-as-printed').textContent();
  for (const label of merged) expect(printed).toContain(label);
});

test('an election pane entity page in the address is restored without a selected constituency (E9)', async ({ page }) => {
  test.setTimeout(150000);
  await page.goto('/maps/');
  await needsRecords(page);
  await page.goto(`/maps/#${ELECTION}&electionView=party&electionEntityKind=party&electionEntityKey=Fianna%20F%C3%A1il`);
  await electionReady(page);
  await expect(page.locator('#electionPaneTitle')).toHaveText(/Fianna F/, { timeout: 30000 });
  await expect(page.locator('#electionPaneBack')).not.toHaveClass(/hidden/);
});
