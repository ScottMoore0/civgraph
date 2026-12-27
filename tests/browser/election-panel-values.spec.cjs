const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// The map's results panel in a real browser, against the stored contest (owner, 26 Dec 2026: "Compare
// the screen with the data"). npm run check:screen-results compares every contest without a browser;
// this is the small sample that shows the page itself does the same: for each body and period, a
// contest whose name could be taken for another's (several areas of one county or city, areas told
// apart only by their brackets, names shared across years), at computer and phone width, opened by
// its address, and on a few maps by a click on the area itself.
const ROOT = path.join(__dirname, '..', '..');
const RECORDS = fs.existsSync(path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite')) || Boolean(process.env['PARITY_BASE_URL']);

/** [election, contest as stored, a place in or near its area where the area is clicked as well] */
const SAMPLE = [
  ['ireland-local__2024-06-07', 'Athlone (Westmeath)', false],
  ['ireland-local__2009-06-05', 'Athlone (Roscommon)', false],
  ['dail-eireann__1918-12-14', 'Waterford County', false],
  ['dail-eireann__1948-02-04', 'Dublin North East', [-6.2, 53.38]],
  ['dail-eireann__1977-06-16', 'Dublin Cabra', [-6.29, 53.37]],
  ['dail-eireann__2011-10-27', 'Dublin West', false],
  ['dail-eireann__2024-11-29', 'Dublin Bay North', [-6.17, 53.38]],
  ['house-of-commons-of-the-united-kingdom__1885-11-24', 'Cork City', false],
  ['house-of-commons-of-the-united-kingdom__2024-07-04', 'Belfast East', [-5.86, 54.59]],
  ['parliament-of-northern-ireland__1929-05-22', 'Belfast Ballynafeigh', [-5.92, 54.57]],
  ['northern-ireland-assembly__1973-06-28', 'Belfast East', false],
  ['northern-ireland-assembly__2022-05-05', 'Belfast North', [-5.93, 54.63]],
  ['northern-ireland-constitutional-convention__1975-05-01', 'Belfast East', false],
  ['local-government-local-government-districts__1981-05-20', 'Belfast Area C', [-5.95, 54.56]],
  ['local-government-local-government-districts__2023-05-18', 'Bangor Central', false],
  ['belfast-county-borough-council__1946-09-18', "St Anne's", false],
];

const plain = (text) => String(text || '').normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase();
const descending = (list) => list.filter(Boolean).sort((a, b) => b - a);

/** A column of the panel's By Party table, a number a row (the change line under each left out). */
const partyColumn = (page, heading) => page.evaluate((wanted) => {
  const table = [...document.querySelectorAll('#electionPaneContent table')].find((t) => [...(t.tHead?.rows[0]?.cells || [])].some((c) => c.innerText.trim() === 'Party'));
  const at = [...(table?.tHead?.rows[0]?.cells || [])].findIndex((c) => new RegExp(wanted).test(c.innerText.trim()));
  if (at < 0) return [];
  return [...table.tBodies[0].rows].filter((r) => r.cells.length > at && r.querySelector('[data-election-entity="party"]')).map((r) => Number(r.cells[at].innerText.split('\n')[0].replace(/[^\d]/g, '')) || 0);
}, heading);

/** The stored candidates as the panel should total them: each party's first preferences, seats and candidates. */
function totals(stored) {
  const by = new Map();
  for (const c of stored) {
    const party = by.get(c.party) || { votes: 0, seats: 0, stood: 0 };
    by.set(c.party, { votes: party.votes + (c.firstPrefs || 0), seats: party.seats + (c.elected ? 1 : 0), stood: party.stood + 1 });
  }
  const list = [...by.values()];
  return { votes: descending(list.map((p) => p.votes)), seats: descending(list.map((p) => p.seats)), stood: descending(list.map((p) => p.stood)) };
}

/** The panel's parties have the stored candidates' votes and seats, or its candidates their own (one seat); By Count names every one of them. */
async function expectStoredCandidates(page, stored) {
  await expect(page.locator('#electionPaneContent table').first()).toBeVisible({ timeout: 45000 });
  const counts = page.locator('button[data-election-view="counts"]');
  if (await page.locator('button[data-election-view="party"]').count()) {
    const want = totals(stored);
    await expect.poll(async () => descending(await partyColumn(page, '^(1st prefs|Votes)$')), { timeout: 30000, message: 'first preferences by party' }).toEqual(want.votes);
    expect(descending(await partyColumn(page, '^Elected$')), 'elected by party').toEqual(want.seats);
    expect(descending(await partyColumn(page, '^Stood$')), 'stood by party').toEqual(want.stood);
    if (await counts.count()) await counts.click();
  }
  for (const candidate of stored) {
    const row = page.locator('#electionPaneContent tr').filter({ hasText: new RegExp(candidate.name.split(' ').pop().replace(/[^\p{L}]/gu, '.'), 'i') })
      .filter({ hasText: candidate.firstPrefs ? candidate.firstPrefs.toLocaleString('en-GB') : '' });
    await expect(row.first(), `${candidate.name}, ${candidate.firstPrefs}`).toBeAttached({ timeout: 20000 });
  }
}

/** Back to the whole election, then a real click on the area where the map draws it. */
async function clickArea(page, name, centre, stored) {
  await page.locator('#electionPaneBack').click();
  await page.evaluate((center) => window.__civgraphTest2.mapController.map.jumpTo({ center, zoom: 11 }), centre);
  const point = await page.waitForFunction((wanted) => {
    const map = window.__civgraphTest2.mapController.map;
    const plain = (text) => String(text || '').normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase();
    const isArea = (f) => f.layer.type === 'fill' && Object.values(f.properties || {}).some((v) => typeof v === 'string' && plain(v) === wanted);
    const [first] = map.queryRenderedFeatures().filter(isArea);
    if (!first || map.isMoving()) return null;
    const canvas = map.getCanvas().getBoundingClientRect();
    for (let x = 20; x < canvas.width; x += 12) for (let y = 20; y < canvas.height; y += 12) {
      if (document.elementFromPoint(canvas.left + x, canvas.top + y) !== map.getCanvas()) continue;
      if ([[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]].every(([dx, dy]) => map.queryRenderedFeatures([x + dx, y + dy]).some(isArea))) return { x: canvas.left + x, y: canvas.top + y };
    }
    return null;
  }, plain(name), { timeout: 45000, polling: 1000 });
  const { x, y } = await point.jsonValue();
  await page.mouse.click(x, y);
  await expect(page.locator('#electionPaneTitle')).toContainText(name.split(' (')[0], { timeout: 20000 });
  await expectStoredCandidates(page, stored);
}

for (const [width, height, device] of [[1280, 850, 'computer'], [390, 844, 'phone']]) {
  test.describe(`the results panel against the stored contest, ${device}`, () => {
    test.skip(!RECORDS, 'needs the records build (npm run records:build)');
    test.use({ viewport: { width, height } });

    for (const [key, name, click] of SAMPLE) {
      test(`${key}: ${name}`, async ({ page, request }) => {
        test.setTimeout(120000);
        const answer = await request.get(`/_api/elections?key=${encodeURIComponent(key)}&constituencyName=${encodeURIComponent(name)}`);
        expect(answer.ok(), await answer.text().then((t) => t.slice(0, 200))).toBe(true);
        const stored = (await answer.json()).candidates.map((c) => ({ name: c.name, party: c.party, elected: c.elected, firstPrefs: Number(c.firstPrefs ?? c.first_prefs) || 0 }));
        const { item } = await (await request.get(`/_api/elections?view=detail&key=${encodeURIComponent(key)}`)).json();
        const selected = name.toLowerCase().replace(/['\u2018\u2019]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
        await page.goto(`/maps/#${new URLSearchParams({ electionBody: item.body, electionDate: key.split('__')[1], electionSelected: selected })}`);
        await expect(page.locator('#electionPaneTitle')).toContainText(name.split(' (')[0], { timeout: 60000 });
        await expectStoredCandidates(page, stored);
        if (click && device === 'computer') await clickArea(page, name, click, stored);
      });
    }
  });
}

// At 1280 px the sources stood on the chart, and the tick-box was squeezed into a column (26 Dec 2026).
for (const width of [1280, 1700]) {
  test(`a plurality result at ${width} px: the chart, the sources and the tick-box each have their own room`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto(`/maps/#${new URLSearchParams({ electionBody: 'Dáil Éireann', electionDate: '1918-12-14', electionSelected: 'waterford county' })}`);
    await expect(page.locator('#electionPaneTitle')).toContainText('Waterford County', { timeout: 60000 });
    const box = async (/** @type {string} */ at) => { const b = await page.locator(at).first().boundingBox(); if (!b) throw new Error(at); return b; };
    const chart = await box('.test2-fptp-vote-graphic'), table = await box('.test2-fptp-results-layout__table table');
    const sources = await box('.election-contest-aside__summary'), tick = await box('.election-printed-toggle');
    expect(chart.x + chart.width).toBeLessThanOrEqual(sources.x);
    expect(tick.height).toBeLessThan(30);
    if (width === 1700) expect(chart.x).toBeGreaterThan(table.x + table.width); else expect(chart.y).toBeGreaterThanOrEqual(table.y + table.height);
  });
}
