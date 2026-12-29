const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// Civgraph Elections, stream el-fixes (14 Nov 2026): ties in multi-member seats, the referendum
// template, reader words for sources and map layers, the announcer, focus after navigation,
// named scroll areas, and no page overflow at 375px. Like elections-app.spec.cjs, it needs the
// records build; the tie cases need its election summaries built with seatsByParty
// (scripts/build/build-test2-election-summaries.mjs, 14 Nov 2026), and the swingometer and pivot
// cases the extracts and DuckDB's WebAssembly.
const ROOT = path.join(__dirname, '..', '..');
const RECORDS = fs.existsSync(path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite')) || Boolean(process.env['PARITY_BASE_URL']);
const EXTRACTS = fs.existsSync(path.join(ROOT, 'site', 'apps', 'elections', 'extracts', 'index.json'));
const WASM = fs.existsSync(path.join(ROOT, 'src', 'libs', 'duckdb-wasm-1.29.0', 'duckdb-eh.wasm'));
const NI_2022 = 'northern-ireland-assembly-2022-05-05';

/** Whether the records' summaries carry seatsByParty (built after 14 Nov 2026). */
async function summariesHaveSeats(request) {
  const res = await request.get(`/_api/elections?view=summary&key=northern-ireland-assembly__2022-05-05`);
  if (!res.ok()) return false;
  const rows = (await res.json()).results || [];
  return rows.some((r) => r.seatsByParty && typeof r.seatsByParty === 'object');
}

/** The page's horizontal overflow in px (0 when nothing is wider than the viewport). */
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('Civgraph Elections: el-fixes', () => {
  test.skip(!RECORDS, 'needs the records build (npm run records:build)');

  test('a five-way tie reads as a tie on the overview, Compare and the map data, never "most seats"', async ({ page, request }) => {
    test.skip(!(await summariesHaveSeats(request)), 'needs the election summaries rebuilt with seatsByParty');
    await page.goto(`/elections/${NI_2022}/`);
    const north = page.locator('table.el-contests tbody tr', { hasText: 'North Antrim' });
    await expect(north.locator('[data-winner]')).toHaveAttribute('data-winner', 'tie');
    await expect(north).toContainText('tied, 1 seat each');
    await expect(north).not.toContainText('most seats');
    await expect(page.locator('table.el-contests tbody tr', { hasText: 'East Antrim' })).toContainText('tied, 2 seats each');
    await page.goto(`/elections/compare/?a=northern-ireland-assembly-2017-03-02&b=${NI_2022}`);
    const row = page.locator('table tbody tr', { hasText: 'North Antrim' });
    await expect(row.locator('td').nth(1)).toContainText('tied, 1 seat each');
    await expect(row.locator('td').nth(1)).not.toContainText('UUP (most seats)');
  });

  test('a referendum has its own template: the proposal, options with shares, the result in words, areas', async ({ page }) => {
    await page.goto('/elections/ireland-referendum-2024-03-08-the-family/');
    await expect(page.locator('h1')).toHaveText('2024 family referendum');
    await expect(page.locator('.el-lead')).toHaveText(/· Referendum$/);
    await expect(page.locator('#el-proposal')).toBeVisible();
    await expect(page.locator('[data-result]')).toHaveText(/^The proposal was rejected: 67\.7% voted No\.$/);
    await expect(page.locator('dl.cg-facts dt', { hasText: /^Seats$/ })).toHaveCount(0);
    await expect(page.locator('dl.cg-facts dt', { hasText: 'Electorate' })).toBeVisible();
    await expect(page.locator('#el-view th', { hasText: /^Party$/ })).toHaveCount(0);
    await expect(page.locator('#el-view th', { hasText: /^Candidates$/ })).toHaveCount(0);
    await expect(page.locator('table.el-ref-options tbody tr')).toHaveCount(2);
    await expect(page.locator('table.el-ref-options tbody tr').first()).toContainText('Yes');
    await expect(page.locator('table.el-ref-areas tbody tr')).toHaveCount(39);
    await expect(page.locator('table.el-ref-areas tbody tr[data-feature]')).toHaveCount(39);
    await expect(page.locator('#el-view')).not.toContainText('No No');
    await page.click('table.el-ref-areas a:text-is("Carlow–Kilkenny")');
    await expect(page.locator('h1')).toHaveText('Carlow–Kilkenny');
    await expect(page.locator('[data-result]')).toContainText('rejected: 70.7% voted No');
    await expect(page.locator('#el-view th', { hasText: /^(Candidate|Party|Seats)$/ })).toHaveCount(0);
    await expect(page.locator('dl.cg-facts')).toContainText('Electorate');
  });

  test('the readers see words, not codes: no layer id on the map, no basis code on sources', async ({ page }) => {
    await page.goto(`/elections/map/?e=${NI_2022}&mode=winner`);
    await expect(page.locator('h1')).toHaveText('Results maps');
    await expect(page.locator('.el-lead')).not.toContainText(/-alias|-vector/);
    await page.goto(`/elections/${NI_2022}/belfast-east/`);
    await page.locator('details.el-sources summary').click();
    await expect(page.locator('ol.el-cites li').first()).toBeVisible();
    await expect(page.locator('#el-view')).not.toContainText(/inline-citation|article-citation|stated-coverage|source-url|figures-compared/);
    await expect(page.locator('#el-view')).not.toContainText('covers article');
  });

  test('transfers over 999 keep their thousands separator', async ({ page }) => {
    await page.goto(`/elections/${NI_2022}/north-antrim/`);
    await expect(page.locator('table.el-sheet .el-transfer').first()).toBeVisible();
    const transfers = await page.locator('table.el-sheet .el-transfer').allTextContents();
    const big = transfers.filter((t) => Math.abs(Number(t.replace(/[^\d.]/g, ''))) >= 1000 || /,/.test(t));
    expect(big.length).toBeGreaterThan(0);
    for (const t of big) expect(t).toMatch(/^[+−]\d{1,3}(,\d{3})+(\.\d{2})?$/);
  });

  test('on a phone the tools fold behind one button naming the current view (plan 1.5)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/elections/methods/');
    const button = page.locator('.el-tools-toggle');
    await expect(button).toBeVisible();
    await expect(button).toContainText('Methods');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#el-tools')).toBeHidden();
    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#el-tools a[data-tab="swing"]')).toBeVisible();
    await page.locator('#el-tools a[data-tab="byelections"]').click();
    await expect(page.locator('h1')).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).toContainText('Bye-elections');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    // On a wide screen the bar shows as before and the button does not.
    await page.setViewportSize({ width: 1200, height: 800 });
    await expect(button).toBeHidden();
    await expect(page.locator('#el-tools')).toBeVisible();
  });

  test('a route change is announced in a line and focus moves to the new h1; the view is not a live region', async ({ page }) => {
    await page.goto(`/elections/${NI_2022}/`);
    await expect(page.locator('#el-view')).not.toHaveAttribute('aria-live', /.+/);
    await expect(page.locator('#el-announcer')).toHaveAttribute('aria-live', 'polite');
    await page.click('table.el-contests a:text-is("Belfast East")');
    await expect(page.locator('h1')).toHaveText('Belfast East');
    await expect(page.locator('#el-announcer')).toHaveText(/^Loaded Belfast East – 2022 Northern Ireland Assembly election\.$/);
    await expect(page.locator('h1')).toBeFocused();
    // A form change re-renders in place and gives focus back to the control.
    await page.goto(`/elections/compare/?a=northern-ireland-assembly-2017-03-02&b=${NI_2022}`);
    await page.focus('#cmp-a');
    await page.selectOption('#cmp-a', 'northern-ireland-assembly-2016-05-05');
    await expect(page).toHaveURL(/a=northern-ireland-assembly-2016-05-05/);
    await expect(page.locator('#cmp-a')).toBeFocused();
  });

  test.describe('at 375px', () => {
    test.use({ viewport: { width: 375, height: 800 } });

    test('no screen overflows the page: home, overview, contest, Compare, referendum', async ({ page }) => {
      for (const url of ['/elections/', `/elections/${NI_2022}/`, `/elections/${NI_2022}/north-antrim/`,
        `/elections/compare/?a=northern-ireland-assembly-2017-03-02&b=${NI_2022}`, '/elections/ireland-referendum-2024-03-08-the-family/']) {
        await page.goto(url);
        await expect(page.locator('h1')).toBeVisible();
        await page.waitForTimeout(1500);
        expect(await overflow(page), url).toBeLessThanOrEqual(0);
      }
    });

    test('every box that scrolls is a named, focusable region, and chart labels stay readable', async ({ page }) => {
      for (const url of [`/elections/${NI_2022}/north-antrim/`, `/elections/${NI_2022}/`, '/elections/ireland-referendum-2024-03-08-the-family/']) {
        await page.goto(url);
        await expect(page.locator('h1')).toBeVisible();
        await page.waitForTimeout(1500);
        // The page's boxes, once it has drawn one that scrolls (a busy machine took longer than
        // the wait above to draw the referendum's charts, and found none).
        const scrolling = () => page.evaluate(() => [...document.querySelectorAll('#el-view .cg-table-wrap, #el-view figure.cg-chart, #el-view .el-pivot-wrap')]
          .filter((b) => b.getClientRects().length && (b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1))
          .map((b) => ({ tab: b.getAttribute('tabindex'), role: b.getAttribute('role'), name: b.getAttribute('aria-label') || b.getAttribute('aria-labelledby') || '' })));
        await expect.poll(async () => (await scrolling()).length, { message: url, timeout: 15000 }).toBeGreaterThan(0);
        const boxes = await scrolling();
        for (const b of boxes) expect(b, url).toMatchObject({ tab: '0', role: 'region', name: expect.stringMatching(/\S/) });
        const smallest = await page.evaluate(() => Math.min(99, ...[...document.querySelectorAll('#el-view svg.el-flow text, #el-view svg.el-hbars text')].filter((t) => t.getClientRects().length).map((t) => {
          const svg = /** @type {SVGSVGElement} */ (t.ownerSVGElement);
          return parseFloat(getComputedStyle(t).fontSize) * (svg.getBoundingClientRect().width / svg.viewBox.baseVal.width);
        })));
        expect(smallest, url).toBeGreaterThanOrEqual(10.5);
      }
    });
  });

  test.describe('with the extracts and DuckDB', () => {
    test.skip(!EXTRACTS, 'needs the pivot extracts (npm run build:elections-app)');
    test.skip(!WASM, "needs DuckDB's WebAssembly built locally (npm run build:elections-app:vendor)");

    test('the swingometer starts from the seats won (Sinn Féin 7 at Westminster in 2019)', async ({ page }) => {
      test.setTimeout(90000);
      await page.goto('/elections/swing/?e=house-of-commons-of-the-united-kingdom-2019-12-12');
      await expect(page.locator('#sw-seats table')).toBeVisible({ timeout: 60000 });
      const sf = page.locator('#sw-seats tbody tr', { hasText: 'Sinn Féin' });
      await expect(sf.locator('td').nth(0)).toHaveText('7');
      await expect(sf.locator('td').nth(1)).toHaveText('7');
      await expect(page.locator('#sw-seats thead')).toContainText('Won');
    });

    test('D1: Compare lists only bodies with more than one seat and votes at two elections or more', async ({ page }) => {
      test.setTimeout(90000);
      await page.goto(`/elections/compare/?b=${NI_2022}`);
      await expect(page.locator('#cmp-body-a')).toBeVisible({ timeout: 60000 });
      const bodies = await page.locator('#cmp-body-a option').evaluateAll((os) => os.map((o) => o.value));
      for (const yes of ['northern-ireland-assembly', 'dail-eireann', 'house-of-commons-of-the-united-kingdom']) expect(bodies).toContain(yes);
      for (const no of ['uup-leadership', 'fianna-fail-leadership', 'fianna-fail-presidential-nomination', 'ireland-president', 'limerick-mayor']) expect(bodies).not.toContain(no);
    });

    test('D3: the home page and the by-elections page give the same by-election counts', async ({ page }) => {
      test.setTimeout(90000);
      const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'site', 'apps', 'elections', 'extracts', 'index.json'), 'utf8'));
      test.skip(!index.byElections, 'needs extracts with the by-election counts (npm run build:elections-app)');
      const hoc = index.byElections['house-of-commons-of-the-united-kingdom'].byElections;
      await page.goto('/elections/');
      const row = page.locator('table.el-bodies tbody tr', { has: page.locator('a[href*="house-of-commons-of-the-united-kingdom"]') });
      await expect(row.locator('td').nth(2)).toHaveText(hoc.toLocaleString('en-GB'), { timeout: 60000 });
      await page.goto('/elections/byelections/?body=house-of-commons-of-the-united-kingdom&type=by-election');
      await expect(page.locator('#be-summary')).toContainText(`${hoc.toLocaleString('en-GB')} by-elections`, { timeout: 60000 });
    });

    test('the pivot offers the folded party, with the ballot label as its own dimension', async ({ page }) => {
      test.setTimeout(90000);
      await page.goto('/elections/pivot/?body=dail-eireann&rows=party_folded&cols=decade&measure=seats');
      await expect(page.locator('#pv-status')).toHaveAttribute('data-state', 'shown', { timeout: 60000 });
      await expect(page.locator('#pv-rows option[value="party_folded"]')).toHaveText('Party');
      await expect(page.locator('#pv-rows option[value="party"]')).toHaveText('Party (ballot label)');
      await expect(page.locator('#pv-notes [data-limit="party"]')).toContainText("under the party's name");
      const labels = await page.locator('table.el-pivot tbody th').allTextContents();
      expect(new Set(labels).size).toBe(labels.length);
    });
  });

  // Owner, 28 Nov 2026: a frozen first column must stay opaque on the hovered row once the
  // table is scrolled right. The data table's hover wash (--table-hover) is translucent; on a
  // cg-table--sticky-first table it is laid over the solid surface.
  test('a cg-table with a frozen first column keeps it opaque on hover after scrolling right', async ({ page }) => {
    for (const theme of ['light', 'dark']) {
      await page.setViewportSize({ width: 700, height: 900 });
      await page.goto('/elections/northern-ireland-assembly-2022-05-05/belfast-east/');
      await page.evaluate((t) => { document.documentElement.dataset['theme'] = t; }, theme);
      const table = page.locator('table.cg-table--sticky-first:visible').first();
      await table.locator('tbody tr').nth(1).waitFor();
      await table.evaluate((el) => { const wrap = el.closest('.cg-table-wrap') || el.parentElement; wrap.scrollLeft = 200; });
      const first = table.locator('tbody tr').nth(1).locator(':scope > :first-child');
      await first.hover();
      const fill = await first.evaluate((cell) => {
        const colour = getComputedStyle(cell).backgroundColor;
        const parts = (colour.match(/rgba?\(([^)]+)\)/)?.[1] || '').split(/[ ,/]+/).filter(Boolean);
        return { hovered: cell.parentElement.matches(':hover'), colour, alpha: colour === 'transparent' ? 0 : (parts.length === 4 ? Number(parts[3]) : 1) };
      });
      expect(fill.hovered, theme).toBe(true);
      expect(fill.alpha, `${theme}: ${fill.colour}`).toBe(1);
    }
  });

  for (const slug of [
    'belfast-county-borough-council-1960-03-02/duncairn', // returned unopposed
    'local-government-newry-and-mourne-1988-09-07/newry-town', // a long party name
    'northern-ireland-assembly-2003-11-26/belfast-east', // the transfers' parties
  ]) {
    test(`a phone reads a contest without sliding the page sideways: ${slug}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/elections/${slug}/`);
      await page.locator('#el-result').waitFor();
      await page.waitForLoadState('networkidle');
      expect(await overflow(page)).toBe(0);
    });
  }
});
