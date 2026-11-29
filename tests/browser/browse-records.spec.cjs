const { test, expect } = require('./helpers/no-tile-network.cjs');

/**
 * Browse record pages render from the records (data design phase 2, stage F; since Browse review
 * phase 2 on the server, by the record page's Function).
 *
 * Opens fixed records of every phase-2 type at their old in-app #/ address, which now loads the
 * record's server-rendered page, and checks the page has its content, that no request went to the retired graph files, and
 * that the page logged no errors. Needs Pages Functions and a local D1: run it against
 * `npm run dev:records` (wrangler pages dev on port 8788 with the records loaded by
 * `npm run records:deploy -- --local`):
 *
 *   PARITY_BASE_URL=http://127.0.0.1:8788 npx playwright test --config config/playwright.config.cjs tests/browser/browse-records.spec.cjs
 */
const { BASE } = require('./helpers/base-url.cjs');

const RECORDS = [
  ['persons', 'ian-paisley-48601', /Paisley/],
  ['persons', '104292', /Parker|Chichester/],
  ['parties', 'uup', /Ulster Unionist/],
  ['parties', 'administrator-alliance', /Alliance/],
  ['elections', 'northern-ireland-assembly-2022-05-05', /Northern Ireland Assembly/],
  ['elections', 'northern-ireland-assembly-2022-05-05-belfast-east', /Belfast East/],
  ['elections', 'northern-ireland-forum-for-political-dialogue-1996-05-30-regional-list', /Regional|Forum/],
  ['elections', 'dail-eireann-2024-11-29-cork-north-central', /Cork North/],
  ['sources', 'election-source-house-of-commons-of-the-united-kingdom-1878-12-18', /1878|Commons/],
  ['register-interests', 'ni-register-record-000eb0d4af017f1a', /interest/i],
];

for (const [type, slug, expected] of RECORDS) {
  test(`${type}/${slug} renders from the APIs`, async ({ page }) => {
    const errors = [];
    const retired = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
    page.on('request', (r) => { if (/\/data\/graph\/|election-contest-parents|\/votes\/(persons|divisions)\//.test(r.url())) retired.push(r.url()); });
    await page.goto(`${BASE}/browse/#/${type}/${encodeURIComponent(slug)}`, { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(new RegExp(`/browse/${type}/[^#]+$`), { timeout: 60_000 });
    await expect(page.locator('main h1')).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('main')).not.toContainText(/could not be loaded|not found/i);
    await expect(page.locator('main')).toContainText(expected, { timeout: 30_000 });
    expect(retired, 'no request to the retired graph or shard files').toEqual([]);
    expect(errors).toEqual([]);
  });
}

// A presidential election's page shows its results by area (view=areas): one row a constituency.
test('elections/ireland-president-2011-10-27 shows its results by constituency', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/browse/elections/ireland-president-2011-10-27`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  const section = page.locator('#by-area');
  await expect(section.locator('h2')).toContainText('Results by constituency', { timeout: 30_000 });
  await expect(section.locator('table').first().locator('tbody tr')).toHaveCount(43);
  await expect(section).toContainText('Michael D Higgins');
  expect(errors).toEqual([]);
});
