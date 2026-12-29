const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// The live bugs of the Elections benchmark review of 29 Nov 2026 (stream w33-elections-bugs).
// Like elections-app.spec.cjs, it needs the records build (or CIVGRAPH_RECORDS_DB, a copy of one).
const ROOT = path.join(__dirname, '..', '..');
const RECORDS = fs.existsSync(process.env.CIVGRAPH_RECORDS_DB || path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite'));
const EXTRACTS = fs.existsSync(path.join(ROOT, 'site', 'apps', 'elections', 'extracts', 'index.json'));
const { emptyPmtiles, fulfillBytes } = require('./helpers/layer-data-stand-ins.cjs');
const MISSING = /asks for (something|things) not found here/;

/** The map page's messages (the "not found here" notice is one). */
const notices = (page) => page.evaluate(() => [...document.querySelectorAll('[role=status],[role=alert]')].map((e) => e.textContent || '').join(' | '));

test.describe('Civgraph Elections: benchmark fixes', () => {
  test.skip(!RECORDS, 'needs the records build (npm run records:build)');

  for (const [name, layer, title] of [
    ['2024 Dáil (the accent-folded id Browse and the records write)', 'election-dail-eireann-2024-11-29', /2024 Irish general election/],
    ['2024 Dáil (the id the map writes)', 'election-dil-ireann-2024-11-29', /2024 Irish general election/],
    ['2022 Assembly', 'election-northern-ireland-assembly-2022-05-05', /2022 Northern Ireland Assembly election/],
  ]) {
    test(`fix 2: "on the map" opens the ${name} on a fresh load`, async ({ page }) => {
      await page.goto(`/maps/#layers=${layer}`);
      await expect(page).toHaveTitle(title, { timeout: 20000 });
      expect(await notices(page)).not.toMatch(MISSING);
    });
  }

  test('fix 2: changing only the address after # opens the election', async ({ page }) => {
    await page.goto('/maps/#layers=election-northern-ireland-assembly-2022-05-05');
    await expect(page).toHaveTitle(/2022 Northern Ireland Assembly election/, { timeout: 20000 });
    await page.evaluate(() => { location.hash = 'layers=election-dail-eireann-2024-11-29'; });
    await expect(page).toHaveTitle(/2024 Irish general election/, { timeout: 20000 });
    expect(await notices(page)).not.toMatch(MISSING);
  });

  test('fix 2: the 2024 Dáil and 2022 Assembly pages link to an election the map opens', async ({ page }) => {
    for (const slug of ['dail-eireann-2024-11-29', 'northern-ireland-assembly-2022-05-05']) {
      await page.goto(`/elections/${slug}/`);
      const href = await page.locator('a', { hasText: 'on the map' }).first().getAttribute('href');
      expect(href).toMatch(/^\/maps\/#layers=election-/);
      await page.goto(String(href));
      await expect(page).not.toHaveTitle(/^Civgraph - Maps/, { timeout: 20000 });
      expect(await notices(page)).not.toMatch(MISSING);
    }
  });

  test('fix 4: the area members and a career name the party, the label as printed beside it', async ({ page }) => {
    await page.goto('/elections/area/dublin-central/?body=dail-eireann');
    await expect(page.locator('.el-member').first()).toBeVisible({ timeout: 20000 });
    const chips = await page.locator('.el-member .cg-party').allTextContents();
    expect(chips.length).toBeGreaterThan(0);
    for (const label of ['Non party/Independent', 'Non-party']) expect(chips.map((c) => c.trim())).not.toContain(label);
    await page.goto('/elections/person/ian-paisley-48601/');
    const career = page.locator('table.el-career');
    await expect(career).toBeVisible({ timeout: 20000 });
    const parties = (await career.locator('.cg-party').allTextContents()).map((c) => c.trim());
    expect(parties).toContain('Democratic Unionist Party');
    expect(parties).not.toContain('DUP');
    await expect(career).toContainText('as printed: DUP');
  });

  test('fix 6: a 1996 Forum list contest shows seats and members per list, no majority and no STV note', async ({ page }) => {
    await page.goto('/elections/northern-ireland-forum-for-political-dialogue-1996-05-30/north-antrim/');
    const lists = page.locator('table.el-lists');
    await expect(lists).toBeVisible({ timeout: 20000 });
    const dup = lists.locator('tbody tr', { hasText: 'Democratic Unionist Party' });
    await expect(dup).toContainText('Ian Paisley');
    await expect(dup.locator('td').nth(2)).toHaveText('2');
    await expect(lists.locator('tbody tr', { hasText: 'Sinn Féin' })).not.toHaveClass(/cg-elected/);
    await expect(page.locator('dl.cg-facts')).not.toContainText('Majority');
    await expect(page.locator('#el-nt-note')).toHaveCount(0);
  });

  test('fix 7: the outcome of an excluded candidate gives the count whose column passes the votes on, "Count N of M"', async ({ page }) => {
    await page.goto('/elections/dail-eireann-2024-11-29/dublin-central/');
    const sheet = page.locator('table.el-sheet').first();
    await expect(sheet).toBeVisible({ timeout: 20000 });
    const heads = (await sheet.locator('thead th.el-stage-head').allTextContents()).map((h) => h.trim());
    const at = heads.findIndex((h) => /Exclusion of .*Ian Smyth/.test(h));
    expect(at).toBeGreaterThan(0);
    const count = Number(heads[at].match(/^Count (\d+)/)?.[1]);
    const outcome = sheet.locator('tbody tr', { hasText: 'Ian Smyth' }).locator('td').last();
    await expect(outcome).toHaveText(new RegExp(`^Excluded Count ${count} of ${heads.length}$`));
  });

  test('fix 8: no census section on a Republic contest; "bye-election" in the titles of a Dáil contest; the Body filter grouped', async ({ page }) => {
    await page.goto('/elections/dail-eireann-2024-11-29/dublin-central/');
    await expect(page.locator('[data-el-census]')).toHaveAttribute('data-state', 'not-held', { timeout: 20000 });
    await expect(page.locator('[data-el-census]')).toBeHidden();
    await page.goto('/elections/body/dail-eireann/');
    await expect(page.locator('main')).toContainText('1923 Dublin South bye-election', { timeout: 20000 });
    if (!EXTRACTS) return; // the by-election table is built with the pivot extracts
    await page.goto('/elections/byelections/');
    const body = page.locator('#be-body');
    await expect(body).toBeVisible({ timeout: 20000 });
    const groups = await body.locator('optgroup').evaluateAll((gs) => gs.map((g) => g.getAttribute('label')));
    expect(groups[0]).toBe('Parliaments, assemblies and offices');
    expect(groups).toContain('Other councils');
    await expect(body.locator('optgroup').first().locator('option', { hasText: 'Dáil Éireann' })).toHaveCount(1);
  });

  test('fix 9: the results map draws headless with no tile network, and its Body list has no single-area body', async ({ page }) => {
    test.setTimeout(90000);
    // The layer's record and an empty PMTiles archive stand in for /_api/layers (D1) and the CDN.
    const archive = emptyPmtiles({ vectorLayers: ['pc_2008'] });
    await page.route('**/_api/layers/**', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ layer: {
      id: 'assembly-areas-2008-alias', sourceMapId: 'assembly-areas-2008', name: '2008', category: 'Devolved Constituencies', geometryType: 'polygon',
      sourceType: 'pmtiles', sourceLayer: 'pc_2008', promoteId: 'OBJECTID', minzoom: 0, maxzoom: 12,
      bounds: [[54.0227244, -8.1775025], [55.3129843, -5.4327894]], cdnUrl: 'https://data.civgraph.net/stand-in/pc-2008.pmtiles',
    } }) }));
    await page.route('https://data.civgraph.net/stand-in/**', (route) => fulfillBytes(route, archive));
    await page.goto('/elections/map/?e=northern-ireland-assembly-2022-05-05&mode=winner');
    await expect(page.locator('#mp-status')).toHaveAttribute('data-state', 'drawn', { timeout: 60000 });
    await expect(page.locator('#mp-map canvas')).toBeVisible();
    await expect(page.locator('#mp-legend .cg-legend__item')).not.toHaveCount(0);
    if (!EXTRACTS) return; // the Body list is cut to the map's bodies by the extracts' tool figures
    const bodies = await page.locator('#mp-body option').allTextContents();
    for (const single of ['Mayor of Limerick', 'President of Ireland']) expect(bodies).not.toContain(single);
    expect(bodies.some((b) => /aldermen/.test(b))).toBe(false);
  });

  test('fix 10: a contest lists its strongest source first (a book before a results compilation)', async ({ page }) => {
    // By the source-kinds registry: an official return (strength 1) before an academic source (strength 2) before a book (3) before a results
    // compilation (5). Since w64-papers (stage 6, the owner's yes of 23 Dec 2026, batch
    // journal-figures-2026-12-23) O'Doherty's article, checked against these figures, is filed here
    // as academic, before the book. The Electoral Office's own results of 1996 (batch
    // w69-eoni-sheets-2026-12-26, compared with the page image) come before both.
    await page.goto('/elections/northern-ireland-forum-for-political-dialogue-1996-05-30/north-antrim/');
    const cites = page.locator('ol.el-cites li');
    await expect(cites.first()).toContainText('Northern Ireland Election 1996, results: North Antrim', { timeout: 20000 });
    await expect(cites.nth(1)).toContainText("O'Doherty, Paul, 'The d'Hondt and Hare/Niemeyer Methods");
    const texts = await cites.allTextContents();
    const book = texts.findIndex((t) => t.includes('Northern Ireland: A Political Directory'));
    const compilations = texts.map((t, i) => (/results compilation/.test(t) ? i : -1)).filter((i) => i >= 0);
    expect(book).toBe(2);
    expect(compilations.length).toBeGreaterThan(0);
    for (const i of compilations) expect(i).toBeGreaterThan(book);
  });
});
