/**
 * The Independent QUB Library Search (site/apps/qub-catalogue/), rebuilt on the search apps' shared
 * module (packages/ui/search-app/): the view a reader sees through the shared controller.
 *   - a search draws result cards (format label, title, the snapshot line, the QUB link) and the
 *     status line; the next page loads as the end of the list nears (endless scroll);
 *   - a format tick box and the sort direction go into the address and the API request;
 *   - a record opens with its sections, jump menu and previous/next pager; Back to results keeps
 *     the loaded results; the copy button confirms;
 *   - on a phone the filters fold behind a button, and nothing is wider than the screen.
 * The API answers are stubbed with page.route, so no database is needed. Any uncaught page error
 * fails the test.
 *
 *   npx playwright test --config config/playwright.config.cjs tests/browser/qub-app.spec.cjs
 */
const { test, expect } = require('./helpers/no-tile-network.cjs');

let pageErrors = [];
test.beforeEach(({ page }) => {
  pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
});
test.afterEach(() => {
  expect(pageErrors, 'uncaught page errors').toEqual([]);
});

const json = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const FORMATS = ['Book', 'Map', 'Journal or series (online)', 'Film or video'];
const row = (i) => ({
  mmsId: `99${String(1000000 + i)}08046`, title: `Record ${i}`, author: `Author ${i}`, imprint: `Belfast : Press, ${1900 + i}`, year: 1900 + i,
  format: FORMATS[i % 4], inScope: true, tags: ['C'], url: `/qub/99${String(1000000 + i)}08046`, qubUrl: `https://qub.primo.exlibrisgroup.com/x?${i}`,
});
const STATS = { total: 1000, inScope: 60, outOfScope: 940, credit: 'Credit', tags: [{ tag: 'A', name: 'Law', count: 10 }, { tag: 'C', name: 'Elections and representation', count: 50 }] };
const item = (id) => ({
  mmsId: id, title: `Title of ${id}`, author: 'Author', imprint: 'Belfast', year: 1900, dateText: '1900', format: 'Book', language: 'English', shelfMark: 'SH 1',
  subjects: ['Elections'], inScope: true, tags: ['C'], scopeReason: 'Irish', scopeMethod: 'rules', responsibility: '', uniformTitle: '', variantTitles: [],
  edition: '', extent: '120 p.', series: [], notes: [], contents: '', summary: '', contributors: [], isbn: [], issn: [], oclc: [], catalogingSource: '',
  lcClass: '', dewey: '', govDocNumber: '', places: [], holdings: [{ library: 'McClay Library', location: 'Main', callNumber: 'JN1', availability: 'available' }], online: [],
});

/** Stub the API: 60 matches, 25 a page (one more row while more follow). @returns {string[]} the search requests */
async function stubQub(page) {
  const requests = [];
  await page.route('**/_api/qub/search?**', (route) => {
    const url = new URL(route.request().url());
    requests.push(url.search);
    const offset = Number(url.searchParams.get('offset') || 0);
    const rows = Array.from({ length: 60 }, (_, i) => row(i)).slice(offset, offset + 26);
    return route.fulfill(json({ query: '', scope: 'in', tags: [], results: rows, count: rows.length, total: offset ? null : 60, totalCapped: false }));
  });
  await page.route('**/_api/qub/record?id=**', (route) => route.fulfill(json({ item: item(new URL(route.request().url()).searchParams.get('id')), qubUrl: 'https://qub.primo.exlibrisgroup.com/r', credit: 'Credit text', sharedSource: false })));
  await page.route('**/_api/qub/record', (route) => route.fulfill(json(STATS)));
  return requests;
}

test('search: cards, the status line, endless scroll, a format filter and the sort direction in the address', async ({ page }) => {
  const requests = await stubQub(page);
  await page.goto('/apps/qub-catalogue/?q=elections');
  const cards = page.locator('#results .qs-card');
  await expect(cards).toHaveCount(25);
  await expect(page.locator('#status')).toHaveText('60 records');
  const first = cards.first();
  await expect(first.locator('.qs-format')).toHaveText('Book');
  await expect(first.locator('.qs-held')).toHaveText('Held at QUB (Nov 2026 snapshot)');
  await expect(first.locator('.qs-card__qub')).toHaveAttribute('href', 'https://qub.primo.exlibrisgroup.com/x?0');
  await expect(first.locator('.qs-chip')).toHaveText('Elections and representation');
  await expect(page.locator('#exportResults')).toBeEnabled();

  await page.locator('#sentinel').scrollIntoViewIfNeeded();
  await expect(cards).toHaveCount(50);
  await page.locator('#sentinel').scrollIntoViewIfNeeded();
  await expect(cards).toHaveCount(60);

  await page.locator('#formatFilters input[value="map"]').check();
  await expect(page).toHaveURL(/\?q=elections&format=map$/);
  await expect.poll(() => requests.at(-1)).toContain('format=map');
  await page.locator('#sort').selectOption('year');
  await expect(page.locator('#dirBtn')).toBeEnabled();
  await page.locator('#dirBtn').click();
  await expect(page).toHaveURL(/format=map&sort=year&dir=desc$/);
  await expect(page.locator('#dirBtn')).toHaveAttribute('aria-label', 'Sort direction: descending');
  await page.goBack();
  await expect(page.locator('#dirBtn')).toHaveAttribute('aria-label', 'Sort direction: ascending');
});

test('record: sections, jump menu, pager; back to results keeps them; copy confirms', async ({ page }) => {
  await stubQub(page);
  await page.goto('/apps/qub-catalogue/?q=elections');
  await expect(page.locator('#results .qs-card')).toHaveCount(25);
  await page.locator('#results .qs-card').nth(1).locator('.qs-card__title a').click();
  await expect(page).toHaveURL(/\/qub\/99100000108046$/);
  await expect(page.locator('#viewSearch')).toBeHidden();
  await expect(page.locator('.qs-rec__title')).toHaveText('Title of 99100000108046');
  await expect(page.locator('.qs-rec__title')).toBeFocused();
  await expect(page.locator('.qs-pager__count')).toHaveText('2 of 60');
  await expect(page.locator('.qs-jump a')).toHaveText(['Title and names', 'Publication', 'Content and subjects', 'Identifiers and classification', 'Held at QUB (Nov 2026 snapshot)', 'Civgraph scope', 'Source and reuse']);
  await expect(page.locator('#qs-held')).toContainText('not live availability');
  await page.locator('[data-jump="qs-identifiers"]').click();
  await expect(page.locator('#qs-identifiers')).toBeFocused();
  await expect(page).toHaveURL(/\/qub\/99100000108046$/);
  const copy = page.locator('#qs-identifiers [data-copy]');
  await copy.click();
  await expect(copy).toHaveText('✓ Copied');
  await expect(copy).toHaveText('Copy', { timeout: 3000 });

  await page.locator('.qs-pager a', { hasText: 'Next' }).click();
  await expect(page.locator('.qs-pager__count')).toHaveText('3 of 60');
  await page.locator('.qs-back').click();
  await expect(page.locator('#viewSearch')).toBeVisible();
  await expect(page.locator('#results .qs-card')).toHaveCount(25);
  await expect(page).toHaveURL(/\/qub\?q=elections$/);
});

test('phone: the filters fold behind a button; nothing is wider than the screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await stubQub(page);
  await page.goto('/apps/qub-catalogue/?q=elections');
  await expect(page.locator('#results .qs-card')).toHaveCount(25);
  await expect(page.locator('#filtersPanel')).toBeHidden();
  await page.locator('#filtersToggle').click();
  await expect(page.locator('#filtersToggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#filtersPanel')).toBeVisible();
  await expect(page.locator('#tagFilters input[value="A"]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.locator('#results .qs-card').first().locator('.qs-card__title a').click();
  await expect(page.locator('.qs-rec__title')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('an inverted year range is reported beside the years and searches nothing', async ({ page }) => {
  const requests = await stubQub(page);
  await page.goto('/apps/qub-catalogue/?from=1950&to=1900');
  await expect(page.locator('#yearError')).toHaveText('From (1950) is later than To (1900).');
  await expect(page.locator('#from')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#status')).toHaveText('Check the year range.');
  await expect(page.locator('#exportResults')).toBeDisabled();
  expect(requests).toEqual([]);
});
