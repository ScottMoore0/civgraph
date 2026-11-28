/**
 * The Irish University Libraries Search (site/apps/library-search/), on the search apps' shared
 * module and the library apps' shared views: the view a reader sees.
 *   - a search draws one card per title with whose record it is and its "Held by" links, the
 *     status line, and the library tick boxes with the search's counts; the next page loads as the
 *     end of the list nears;
 *   - a library tick box goes into the address and the API request;
 *   - a record opens with its Held by section (each holder's record here and in its own catalogue),
 *     sections, jump menu and pager; another holder's record opens from Held by; Back to results
 *     keeps the loaded results;
 *   - the sources page lists each library's credit;
 *   - on a phone the filters fold behind a button, and nothing is wider than the screen.
 * The API answers are stubbed with page.route, so no database is needed. Any uncaught page error
 * fails the test.
 *
 *   npx playwright test --config config/playwright.config.cjs <this file>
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
const LIBS = [
  { id: 'qub', name: 'Queen’s University Belfast', short: 'QUB', library: 'Queen’s University Belfast Library', catalogueUrl: 'https://qub.example/', snapshot: 'Nov 2026', credit: 'QUB credit line.', records: 50, catalogueTotal: 1000, works: 50 },
  { id: 'ul', name: 'University of Limerick', short: 'UL', library: 'Glucksman Library, University of Limerick', catalogueUrl: 'https://ul.example/', snapshot: 'Nov 2026', credit: 'UL credit line.', records: 20, catalogueTotal: 500, works: 20 },
];
const STATS = { records: 70, works: 60, multiHeld: 10, libraries: LIBS, tags: [{ tag: 'A', name: 'Law', count: 10 }, { tag: 'C', name: 'Elections and representation', count: 50 }] };
const mms = (i, lib) => `99${String(1000000 + i)}0${lib === 'qub' ? '8046' : '3496'}`;
/** Work i: held by QUB, and every third also by UL; shown as UL's record when the UL filter is on. */
const row = (i, prefer) => {
  const held = i % 3 === 0 ? ['qub', 'ul'] : ['qub'];
  const lib = prefer && held.includes(prefer) ? prefer : held[0];
  return {
    workKey: `w${i}`, library: lib, mmsId: mms(i, lib), title: `Title ${i} (${lib})`, author: `Author ${i}`, imprint: `Belfast : Press, ${1900 + i}`, year: 1900 + i,
    format: 'Book', tags: ['C'], url: `/libraries/${lib}/${mms(i, lib)}`, holdingUrl: `https://${lib}.example/${mms(i, lib)}`,
    heldBy: held.map((l) => ({ library: l, mmsId: mms(i, l), url: `/libraries/${l}/${mms(i, l)}`, holdingUrl: `https://${l}.example/${mms(i, l)}` })),
  };
};
const item = (id) => ({
  mmsId: id, title: `Title of ${id}`, author: 'Author', imprint: 'Belfast', year: 1900, dateText: '1900', format: 'Book', language: 'English', shelfMark: 'SH 1',
  subjects: ['Elections'], inScope: true, tags: ['C'], scopeReason: 'Irish', scopeMethod: 'rules', responsibility: '', uniformTitle: '', variantTitles: [],
  edition: '', extent: '120 p.', series: [], notes: [], contents: '', summary: '', contributors: [], isbn: [], issn: [], oclc: [], catalogingSource: '',
  lcClass: '', dewey: '', govDocNumber: '', places: [], holdings: [{ library: 'Main Library', location: 'Main', callNumber: 'JN1', availability: '' }], online: [],
});

/** Stub the API: 60 titles, 25 a page (one more row while more follow). @returns {string[]} the search requests */
async function stubLibraries(page) {
  const requests = [];
  await page.route('**/_api/libraries/search?**', (route) => {
    const url = new URL(route.request().url());
    requests.push(url.search);
    const offset = Number(url.searchParams.get('offset') || 0);
    const libs = (url.searchParams.get('lib') || '').split(',').filter(Boolean);
    const all = Array.from({ length: 60 }, (_, i) => row(i, libs[0])).filter((r) => !libs.length || r.heldBy.some((h) => libs.includes(h.library)));
    const rows = all.slice(offset, offset + 26);
    return route.fulfill(json({ query: '', tags: [], libraries: libs, results: rows, count: rows.length, total: offset ? null : all.length, totalCapped: false,
      libraryCounts: offset ? [] : [{ library: 'qub', n: 60, capped: false }, { library: 'ul', n: 20, capped: false }] }));
  });
  await page.route('**/_api/libraries/record?lib=**', (route) => {
    const u = new URL(route.request().url());
    const lib = String(u.searchParams.get('lib'));
    const id = String(u.searchParams.get('id'));
    const i = Number(id.slice(2, 9)) - 1000000;
    const r = row(i, lib);
    const l = LIBS.find((x) => x.id === lib);
    return route.fulfill(json({ item: item(id), library: { id: lib, name: l.name, short: l.short, library: l.library, snapshot: 'Nov 2026', catalogueUrl: l.catalogueUrl },
      holdingUrl: `https://${lib}.example/${id}`, credit: l.credit, sharedSource: false,
      heldBy: r.heldBy.map((h) => { const x = LIBS.find((y) => y.id === h.library); return { ...h, short: x.short, name: x.library, title: 'T', imprint: '' }; }) }));
  });
  await page.route('**/_api/libraries/record', (route) => route.fulfill(json(STATS)));
  return requests;
}

test('search: title cards with Held by, the library counts, endless scroll, a library filter in the address', async ({ page }) => {
  const requests = await stubLibraries(page);
  await page.goto('/apps/library-search/?q=elections');
  const cards = page.locator('#results .qs-card');
  await expect(cards).toHaveCount(25);
  await expect(page.locator('#status')).toHaveText('60 titles');
  await expect(page.locator('#stats')).toHaveText('60 titles within Civgraph scope from 2 university library catalogues (70 records; 10 titles held by more than one library).');
  const first = cards.first();
  await expect(first.locator('.qs-card__from')).toHaveText('Record from QUB');
  await expect(first.locator('.qs-heldby__list a')).toHaveText(['QUB ↗', 'UL ↗']);
  await expect(first.locator('.qs-heldby__list a').nth(1)).toHaveAttribute('href', `https://ul.example/${mms(0, 'ul')}`);
  await expect(page.locator('[data-lib-count="ul"]')).toHaveText('(20)');
  await expect(page.locator('#exportResults')).toBeEnabled();
  await expect(page.locator('#exportAll')).toHaveCount(0);

  await page.locator('#sentinel').scrollIntoViewIfNeeded();
  await expect(cards).toHaveCount(50);

  await page.locator('#libraryFilters input[value="ul"]').check();
  await expect(page).toHaveURL(/\/libraries\?q=elections&lib=ul$/);
  await expect.poll(() => requests.at(-1)).toContain('lib=ul');
  await expect(page.locator('#status')).toHaveText('20 titles');
  await expect(cards.first().locator('.qs-card__from')).toHaveText('Record from UL');
  await expect(page.locator('#libraryFilters input[value="ul"]')).toBeChecked();
  await page.goBack();
  await expect(page.locator('#libraryFilters input[value="ul"]')).not.toBeChecked();
});

test('record: Held by, sections, pager; another holder\'s record; back to results keeps them', async ({ page }) => {
  await stubLibraries(page);
  await page.goto('/apps/library-search/?q=elections');
  await expect(page.locator('#results .qs-card')).toHaveCount(25);
  await page.locator('#results .qs-card').nth(3).locator('.qs-card__title a').click();
  await expect(page).toHaveURL(new RegExp(`/libraries/qub/${mms(3, 'qub')}$`));
  await expect(page.locator('.qs-rec__title')).toBeFocused();
  await expect(page.locator('.qs-pager__count')).toHaveText('4 of 60');
  await expect(page.locator('.qs-jump a').first()).toHaveText('Held by');
  await expect(page.locator('.qs-rec__head .qs-held')).toHaveText('Held at QUB (Nov 2026)');
  await expect(page.locator('#qs-heldby-table tr')).toHaveCount(2);
  await expect(page.locator('#qs-heldby-table tr').first()).toContainText('This record');
  await expect(page.locator('#qs-source')).toContainText('QUB credit line.');
  await page.locator('#qs-heldby-table a', { hasText: 'UL’s record' }).click();
  await expect(page).toHaveURL(new RegExp(`/libraries/ul/${mms(3, 'ul')}$`));
  await expect(page.locator('.qs-rec__head .qs-held')).toHaveText('Held at UL (Nov 2026)');
  await expect(page.locator('#qs-source')).toContainText('UL credit line.');
  await expect(page.locator('.qs-rec__actions a')).toHaveAttribute('href', `https://ul.example/${mms(3, 'ul')}`);
  await page.goBack();
  await expect(page.locator('.qs-rec__head .qs-held')).toHaveText('Held at QUB (Nov 2026)');
  await page.locator('.qs-back').click();
  await expect(page.locator('#viewSearch')).toBeVisible();
  await expect(page.locator('#results .qs-card')).toHaveCount(25);
  await expect(page).toHaveURL(/\/libraries\?q=elections$/);
});

test('sources: each library with its credit and its own catalogue', async ({ page }) => {
  await stubLibraries(page);
  await page.goto('/apps/library-search/?q=elections');
  await page.locator('.qs-independent a[data-go="/libraries/sources"]').click();
  await expect(page).toHaveURL(/\/libraries\/sources$/);
  await expect(page.locator('#viewSources .qs-rec__title')).toHaveText('The libraries and their credits');
  await expect(page.locator('#viewSources .qs-source h3')).toHaveText(['Queen’s University Belfast', 'University of Limerick']);
  await expect(page.locator('#qs-src-ul')).toContainText('UL credit line.');
  await expect(page.locator('#qs-src-qub')).toContainText('50 within Civgraph scope, of 1,000 in its catalogue');
  await page.locator('#viewSources .qs-back').click();
  await expect(page.locator('#viewSearch')).toBeVisible();
});

test('phone: the filters fold behind a button; nothing is wider than the screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await stubLibraries(page);
  await page.goto('/apps/library-search/?q=elections');
  await expect(page.locator('#results .qs-card')).toHaveCount(25);
  await expect(page.locator('#filtersPanel')).toBeHidden();
  await page.locator('#filtersToggle').click();
  await expect(page.locator('#filtersPanel')).toBeVisible();
  await expect(page.locator('#libraryFilters input[value="qub"]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.locator('#results .qs-card').first().locator('.qs-card__title a').click();
  await expect(page.locator('.qs-rec__title')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
