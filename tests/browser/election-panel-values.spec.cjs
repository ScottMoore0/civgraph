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
const RECORDS = fs.existsSync(path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite'));

/** [election, contest as stored, whether to click the area as well] */
const SAMPLE = [
  ['ireland-local__2024-06-07', 'Athlone (Westmeath)', true],
  ['ireland-local__2009-06-05', 'Athlone (Roscommon)', true],
  ['dail-eireann__1918-12-14', 'Waterford County', false],
  ['dail-eireann__1948-02-04', 'Dublin North East', true],
  ['dail-eireann__1977-06-16', 'Dublin Cabra', true],
  ['dail-eireann__2011-10-27', 'Dublin West', false],
  ['dail-eireann__2024-11-29', 'Dublin Bay North', true],
  ['house-of-commons-of-the-united-kingdom__1885-11-24', 'Cork City', false],
  ['house-of-commons-of-the-united-kingdom__2024-07-04', 'Belfast East', true],
  ['parliament-of-northern-ireland__1929-05-22', 'Belfast Ballynafeigh', true],
  ['northern-ireland-assembly__1973-06-28', 'Belfast East', false],
  ['northern-ireland-assembly__2022-05-05', 'Belfast North', true],
  ['northern-ireland-constitutional-convention__1975-05-01', 'Belfast East', false],
  ['local-government-local-government-districts__1981-05-20', 'Belfast Area C', true],
  ['local-government-local-government-districts__2023-05-18', 'Bangor Central', false],
  ['belfast-county-borough-council__1946-09-18', "St Anne's", false],
];

const number = (text) => Number(String(text).replace(/[^\d.-]/g, ''));
const plain = (text) => String(text || '').normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase();

/** The names and first preferences the panel's candidates table shows. */
const candidatesShown = (page) => page.evaluate(() => {
  const table = [...document.querySelectorAll('#electionPaneContent table')].find((t) => /Candidate/.test(t.tHead?.textContent || ''));
  return [...(table?.tBodies[0]?.rows || [])].map((row) => ({
    name: row.querySelector('.election-col-name')?.innerText.split('\n')[0].trim() || '',
    cells: [...row.cells].map((cell) => (cell.querySelector('.election-delta') ? cell.cloneNode(true) : cell).firstChild?.textContent?.trim() || ''),
    text: row.innerText,
  })).filter((row) => row.name);
});

/** Every stored candidate is in the panel with his own first preferences, and nobody else is. */
async function expectStoredCandidates(page, stored) {
  await expect(page.locator('#electionPaneContent button[data-election-view="candidate"]').first()).toBeVisible({ timeout: 45000 });
  await page.locator('#electionPaneContent button[data-election-view="candidate"], .election-pane__header button[data-election-view="candidate"]').first().click();
  await expect.poll(async () => (await candidatesShown(page)).length, { timeout: 20000 }).toBe(stored.length);
  const shown = await candidatesShown(page);
  for (const candidate of stored) {
    const row = shown.find((r) => plain(r.name).includes(plain(candidate.surname || candidate.name)) && r.text.includes(Number(candidate.firstPrefs || 0).toLocaleString('en-GB')));
    expect(row, `${candidate.name}, ${candidate.firstPrefs}: ${shown.map((r) => r.text.replace(/\s+/g, ' ')).join(' / ').slice(0, 600)}`).toBeTruthy();
  }
}

/** Back to the whole election, then a real click on the area where the map draws it. */
async function clickArea(page, name, stored) {
  await page.locator('#electionPaneBack').click();
  const point = await page.waitForFunction((wanted) => {
    const map = window.__civgraphTest2.mapController.map;
    const plain = (text) => String(text || '').normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase();
    const isArea = (f) => f.layer.type === 'fill' && Object.values(f.properties || {}).some((v) => typeof v === 'string' && plain(v) === wanted);
    const [first] = map.queryRenderedFeatures().filter(isArea);
    if (!first || map.isMoving()) return null;
    const flat = first.geometry.coordinates.flat(Infinity);
    const xs = flat.filter((_, i) => i % 2 === 0), ys = flat.filter((_, i) => i % 2 === 1);
    const box = map.project([Math.min(...xs), Math.max(...ys)]), far = map.project([Math.max(...xs), Math.min(...ys)]);
    if (far.x - box.x < 60 && far.y - box.y < 60) { map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { animate: false, maxZoom: 14 }); return null; }
    const canvas = map.getCanvas().getBoundingClientRect();
    for (let i = 1; i < 20; i += 1) for (let j = 1; j < 20; j += 1) {
      const x = box.x + ((far.x - box.x) * i) / 20, y = box.y + ((far.y - box.y) * j) / 20;
      if (document.elementFromPoint(canvas.left + x, canvas.top + y) !== map.getCanvas()) continue;
      if ([[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]].every(([dx, dy]) => map.queryRenderedFeatures([x + dx, y + dy]).some(isArea))) return { x: canvas.left + x, y: canvas.top + y };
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
        const stored = (await answer.json()).candidates.map((c) => ({ name: c.name, firstPrefs: c.firstPrefs ?? c.first_prefs }));
        await page.goto(`/maps/#election=${key}&electionSelected=${encodeURIComponent(name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim())}`);
        await expect(page.locator('#electionPaneTitle')).toContainText(name.split(' (')[0], { timeout: 60000 });
        await expectStoredCandidates(page, stored);
        if (click && device === 'computer') await clickArea(page, name, stored);
      });
    }
  });
}
