const { test, expect } = require('./helpers/no-tile-network.cjs');

/**
 * Browse's one search and its server-paged lists (Browse review phases 0 and 1, 28 Nov 2026):
 * the typeahead and the search page (/_api/find), the Elections and Maps tables (/_api/lists),
 * and the person page's order. Run against the test server (scripts/dev/test-server.py), whose
 * records API is the real Functions over the records build; without a records build these
 * routes answer 404 and the tests are skipped.
 *
 *   npx playwright test --config config/playwright.config.cjs <this file>
 */
const { BASE } = require('./helpers/base-url.cjs');

/** Requests that must never be made: the whole indexes the old search and lists downloaded. */
const WHOLE_INDEX = /\/data\/browse\/(elections|maps|features)\.json|\/_api\/elections\?view=list(?![^#]*limit=)/;

/** @param {import('@playwright/test').Page} page */
function watch(page) {
  const errors = [];
  const whole = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('request', (r) => { if (WHOLE_INDEX.test(r.url())) whole.push(r.url()); });
  return { errors, whole };
}

test.beforeEach(async ({ request }) => {
  const probe = await request.get(`${BASE}/_api/find?q=belfast`);
  test.skip(probe.status() !== 200, 'no records API here (no records build)');
});

test('the index page searches everything: suggestions as you type, the search page on Enter', async ({ page }) => {
  const seen = watch(page);
  await page.goto(`${BASE}/browse/`);
  const box = page.locator('#browseSearch');
  await box.fill('gerry adams');
  const options = page.locator('#browseSuggest [role="option"]');
  await expect(options.first()).toContainText('Gerry Adams', { timeout: 15_000 });
  await expect(box).toHaveAttribute('aria-expanded', 'true');
  await box.press('ArrowDown');
  await expect(options.first()).toHaveAttribute('aria-selected', 'true');
  await box.press('Escape');
  await expect(page.locator('#browseSuggest')).toBeHidden();
  await box.press('Enter');
  await expect(page).toHaveURL(/#\/search\?q=gerry\+adams$/);
  await expect(page.locator('.browse-search-tabs')).toContainText('Persons');
  await expect(page.locator('.browse-results-list')).toContainText('Gerry Adams');
  // A kind's tab lists only that kind, at its own address.
  await page.locator('.browse-search-tabs a', { hasText: 'Persons' }).click();
  await expect(page).toHaveURL(/type=persons/);
  await expect(page.locator('.browse-result')).toHaveCount(1);
  expect(seen.whole, 'no whole index is downloaded').toEqual([]);
  expect(seen.errors).toEqual([]);
});

// The search filter and the sources list by the catalogue's sections (Phelim Birch's requests; owner, 23 Dec 2026).
test('the search box is limited to one kind: its suggestions, the search page, and back by its address', async ({ page }) => {
  const seen = watch(page);
  await page.goto(`${BASE}/browse/`);
  const box = page.locator('#browseSearch');
  const kind = page.getByLabel('Kind', { exact: true });
  await expect(kind).toBeVisible();
  expect(await kind.locator('option').count()).toBeGreaterThan(12);
  await kind.selectOption({ label: 'Maps' });
  await box.fill('ward');
  const groups = page.locator('#browseSuggest .browse-suggest__group');
  await expect(groups).toHaveText(['Map'], { timeout: 15_000 });
  // By keyboard: the select is the next stop after the box, and the next suggestions are of its new kind.
  await box.press('Tab');
  await expect(kind).toBeFocused();
  await kind.selectOption('sources/tables');
  await expect(page.locator('#browseSuggest')).toBeHidden();
  await box.press('End');
  await box.pressSequentially('s');
  await expect(groups).toHaveText(['Source'], { timeout: 15_000 });
  await box.press('Backspace');
  await box.press('Enter');
  await expect(page).toHaveURL(/#\/search\?q=ward&type=sources&kind=tables$/);
  await expect(page.locator('.browse-result').first()).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(kind).toHaveValue('sources/tables');
  // On the search page a new kind searches at once and keeps the focus.
  await kind.selectOption('persons');
  await expect(page).toHaveURL(/#\/search\?q=ward&type=persons$/);
  await expect(page.locator('.browse-search-tabs [aria-current="true"]')).toContainText('Persons');
  await expect(kind).toBeFocused();
  // A list has filters of its own.
  await page.goto(`${BASE}/browse/#/elections`);
  await expect(kind).toBeHidden();
  expect(seen.errors).toEqual([]);
});

test('a search is narrowed to a section of the catalogue, and the tabs keep it', async ({ page }) => {
  const seen = watch(page);
  await page.goto(`${BASE}/browse/#/search?q=ward`);
  const section = page.getByLabel('Section', { exact: true });
  await expect(section).toBeVisible({ timeout: 15_000 });
  await section.selectOption('boundaries');
  await expect(page).toHaveURL(/section=boundaries/);
  await expect(section).toHaveValue('boundaries');
  await expect(section).toBeFocused();
  await expect(page.locator('.browse-search-tabs')).not.toContainText('Persons');
  await page.locator('.browse-search-tabs a', { hasText: 'Maps' }).click();
  await expect(page).toHaveURL(/type=maps&section=boundaries/);
  await expect(page.locator('.browse-result__kind').first()).toHaveText('Map');
  expect(seen.errors).toEqual([]);
});

test('Books / Tables / Sources is grouped by the sections of the catalogue', async ({ page, request }) => {
  const seen = watch(page);
  const { sections } = await (await request.get(`${BASE}/_api/find?view=sections`)).json();
  const held = sections.filter((s) => s.counts.sources);
  await page.goto(`${BASE}/browse/#/sources`);
  // The contents: every section of the data, with its headings.
  await expect(page.locator('.browse-sections h2 a > span:first-child')).toHaveText(held.map((s) => s.name), { timeout: 20_000 });
  await expect(page.locator('.browse-filter--chips a')).toHaveCount(held.length + 1);
  await page.locator('.browse-sections a', { hasText: 'Life Expectancy' }).click();
  await expect(page).toHaveURL(/f\.section=statistics%2Fother%2F/);
  await expect(page.locator('.browse-controls__status')).toContainText('Statistics › Other › Life Expectancy');
  await expect(page.locator('.browse-sections')).toHaveCount(0);
  await expect(page.locator('.browse-filter--chips [aria-current="true"]')).toContainText('Statistics');
  // A section's button, then a kind; both in the address, and Clear takes both away.
  await page.locator('.browse-filter--chips a', { hasText: 'Boundaries' }).click();
  await expect(page.locator('.browse-filter--chips [aria-current="true"]')).toBeFocused();
  await page.getByLabel('Type', { exact: true }).selectOption('books');
  await expect(page).toHaveURL(/f\.section=boundaries&f\.kind=books/);
  await expect(page.locator('.browse-card').first()).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL(/#\/sources$/);
  await expect(page.locator('.browse-sections')).toBeVisible();
  expect(seen.errors).toEqual([]);
});

test('an old category of the sources list opens its new group, or the same records where it has none', async ({ page }) => {
  await page.goto(`${BASE}/browse/#/sources?f.category=Books`);
  await expect(page).toHaveURL(/#\/sources\?f\.kind=books$/, { timeout: 20_000 });
  await page.goto(`${BASE}/browse/#/sources?f.category=Census%20sources`);
  await expect(page).toHaveURL(/#\/sources\?f\.section=statistics%2Fcensus$/, { timeout: 20_000 });
  await page.goto(`${BASE}/browse/#/sources?f.category=${encodeURIComponent('Statistics (NISRA)')}`);
  await expect(page.locator('.browse-controls__status')).toContainText('Statistics (NISRA)', { timeout: 20_000 });
  await expect(page.locator('.browse-card__meta').first()).toContainText('Statistics (NISRA)');
  await expect(page).toHaveURL(/f\.category=/);
});

test('an address with words opens the search page for them', async ({ page }) => {
  await page.goto(`${BASE}/browse/?q=cork%20borough`);
  await expect(page).toHaveURL(/#\/search\?q=cork\+borough$/);
  await expect(page.locator('.browse-results-list')).toContainText('Cork Borough', { timeout: 15_000 });
});

test('the Elections list is a table paged by the server: sort, Where, pages, CSV', async ({ page }) => {
  const seen = watch(page);
  await page.goto(`${BASE}/browse/#/elections`);
  const table = page.locator('.browse-list-table table');
  await expect(table).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.browse-list-pager .cg-pager__status')).toContainText(/Showing 1–50 of [\d,]+ elections/);
  // Sorting by a column sets aria-sort and the address.
  await page.locator('[data-list-sort-col="title"]').click();
  await expect(page.locator('th[aria-sort="ascending"]')).toContainText('Election');
  await expect(page).toHaveURL(/sort=title/);
  // Where: the catalogue's buttons, with counts that follow the other filters.
  await page.locator('.cg-segmented a', { hasText: 'NI' }).click();
  await expect(page).toHaveURL(/scope=Northern\+Ireland/);
  await expect(page.locator('.cg-segmented a[aria-current="true"]')).toContainText('NI');
  await expect(page.locator('td[data-label="Where"]').first()).toHaveText('NI');
  // The next page.
  await page.locator('.browse-list-pager a[rel="next"]').click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.locator('.browse-list-pager .cg-pager__status')).toContainText('Showing 51–100');
  // The list as CSV, with the same filters.
  const csv = await page.locator('.browse-list-pager a[download]').getAttribute('href');
  expect(csv).toMatch(/\/_api\/lists\?type=elections.*scope=Northern\+Ireland.*format=csv/);
  const answer = await page.request.get(`${BASE}${csv}`);
  expect(answer.headers()['content-type']).toMatch(/^text\/csv/);
  expect((await answer.text()).split('\r\n')[0]).toBe('Date,Election,Body,Group,Where,Type,Entry,Address');
  expect(seen.whole).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test("an old Elections address still opens the list it named", async ({ page }) => {
  await page.goto(`${BASE}/browse/#/elections?f.body=D%C3%A1il%20%C3%89ireann&f.decade=1920s&f.results=elections`);
  await expect(page.locator('.browse-list-table')).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/body=dail-eireann.*from=1920.*to=1929/);
  await expect(page.locator('td[data-label="Body"]').first()).toHaveText('Dáil Éireann');
});

test('the Maps list is a table with years, and a year range filters it', async ({ page }) => {
  await page.goto(`${BASE}/browse/#/maps`);
  await expect(page.locator('.browse-list-table table')).toBeVisible({ timeout: 15_000 });
  // Each box applies when it is left; the table is drawn again from the answer.
  for (const [end, year] of [['from', '1900'], ['to', '1930']]) {
    const answered = page.waitForResponse((r) => r.url().includes('/_api/lists') && r.url().includes(`${end}=${year}`));
    await page.locator(`[data-list-year="${end}"]`).fill(year);
    await page.locator(`[data-list-year="${end}"]`).press('Tab');
    await answered;
  }
  await expect(page).toHaveURL(/from=1900&to=1930/);
  await expect(page.locator('[data-list-year="to"]')).toHaveValue('1930');
  const years = await page.locator('td[data-label="Years"]').allTextContents();
  for (const text of years) {
    const [from, to = from] = text.split('–').map(Number);
    expect(from <= 1930 && to >= 1900, text).toBe(true);
  }
});

test("a person's page leads with the career; the votes are folded with a summary", async ({ page }) => {
  // The server-rendered page (Browse review phase 2): sections in the phase-0 order, votes folded.
  await page.goto(`${BASE}/browse/persons/gerry-adams-27771`, { timeout: 120_000 });
  await expect(page.locator('#career h2')).toContainText('Electoral career', { timeout: 20_000 });
  const votes = page.locator('details#votes');
  await expect(votes).toHaveCount(1);
  await expect(votes).not.toHaveAttribute('open', '');
  await expect(votes.locator('summary h2')).toContainText('Votes in divisions');
  const order = await page.evaluate(() => [...document.querySelectorAll('details.cg-record-section')].map((d) => d.id));
  expect(order.indexOf('career')).toBe(0);
  expect(order.indexOf('career')).toBeLessThan(order.indexOf('votes'));
  // The infobox holds the facts once, with no Name row; the person sat in the Dail.
  const infobox = page.locator('.cg-record__grid > aside.cg-infobox');
  await expect(infobox).not.toContainText(/^Name/);
  await expect(infobox).toContainText('Dáil Éireann');
  // The breadcrumb says which section the page is in.
  await expect(page.locator('nav.cg-section-nav [aria-current="page"]')).toHaveText('Gerry Adams');
  await expect(page.locator('nav.cg-section-nav')).toContainText('People');
});

test("a register entry's text is repaired and its sources listed once", async ({ page }) => {
  // The server-rendered page (Browse review phase 2): interests in their section, references once.
  await page.goto(`${BASE}/browse/register-interests/ni-register-record-6c7f3e8ee96a1444`, { timeout: 120_000 });
  const interests = page.locator('#interests');
  await expect(interests).toContainText('£9,600', { timeout: 20_000 });
  await expect(interests).not.toContainText('&eacute;');
  await expect(interests).not.toContainText(/Unremunerated interests/);
  const sources = await page.locator('.cg-reflist li').allTextContents();
  expect(new Set(sources).size).toBe(sources.length);
});

test('the People list offers itself as CSV, with its filters', async ({ page }) => {
  await page.goto(`${BASE}/browse/#/persons?q=adams`);
  const link = page.locator('.browse-list-download a[download]');
  await expect(link).toBeVisible({ timeout: 20_000 });
  const href = await link.getAttribute('href');
  expect(href).toMatch(/^\/_api\/persons\?q=adams.*format=csv$/);
  const answer = await page.request.get(`${BASE}${href}`);
  expect(answer.headers()['content-type']).toMatch(/^text\/csv/);
  const lines = (await answer.text()).trim().split('\r\n');
  expect(lines[0]).toBe('Name,First year,Last year,Parties,Contests,Elected,Address');
  expect(lines.some((line) => line.startsWith('Gerry Adams,'))).toBe(true);
});

// The compact layout (owner-approved, 15 Dec 2026): a phone's filters wait behind one button.
test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  for (const [list, select, value] of [['elections', '[data-list-param="kind"]', 'by-election'], ['persons', '[data-list-filter="decade"]', '1990s']]) {
    test(`the ${list} filters open from one button, say how many are set, and keep the address`, async ({ page }) => {
      const seen = watch(page);
      await page.goto(`${BASE}/browse/#/${list}`);
      const toggle = page.getByRole('button', { name: /^Filters/ });
      const fields = page.locator('#browseFilters');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false', { timeout: 20_000 });
      await expect(toggle).toHaveText('Filters');
      await expect(fields).toBeHidden();
      expect((await toggle.boundingBox())?.height).toBeGreaterThanOrEqual(40);
      // By keyboard: Enter opens it, and the next Tab is its first filter.
      await toggle.focus();
      await page.keyboard.press('Enter');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(fields).toBeVisible();
      await fields.locator(select).selectOption(value);
      // Still open after the list is drawn again, the count on the button, the filter in the address.
      await expect(toggle).toHaveText('Filters (1 set)');
      await expect(fields).toBeVisible();
      await expect(page).toHaveURL(new RegExp(value));
      // The address alone brings the filter back, the panel closed; Clear is on the bar, not in it.
      await page.reload();
      await expect(toggle).toHaveText('Filters (1 set)', { timeout: 20_000 });
      await expect(fields).toBeHidden();
      await page.getByRole('button', { name: 'Clear filters' }).click();
      await expect(toggle).toHaveText('Filters');
      await expect(toggle).toBeFocused();
      await expect(page).not.toHaveURL(new RegExp(value));
      expect(seen.errors).toEqual([]);
    });
  }

  test('a table row is a few lines, not one to a column, and nothing scrolls sideways at 320px', async ({ page }) => {
    await page.goto(`${BASE}/browse/#/elections`);
    const row = page.locator('.browse-list-table tbody tr').first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    expect((await row.boundingBox())?.height).toBeLessThan(110);
    await page.setViewportSize({ width: 320, height: 700 });
    for (const address of ['', '#/elections', '#/persons', '#/maps', '#/sources', '#/sources?f.section=statistics', '#/search?q=ward&section=boundaries']) {
      await page.goto(`${BASE}/browse/${address}`);
      await expect(page.locator('.browse-portal-section, .browse-grid, .browse-list-table, .browse-results-list').first()).toBeVisible({ timeout: 20_000 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), address).toBeLessThanOrEqual(0);
    }
  });
});

test('the index page lists each section once; a list loads the shared table and button-group styles', async ({ page }) => {
  await page.goto(`${BASE}/browse/`);
  await expect(page.locator('.browse-portal-section').first()).toBeVisible({ timeout: 20_000 });
  for (const type of ['maps', 'elections', 'persons', 'offices', 'proni']) {
    expect(await page.locator(`#main-content a[href$="#/${type}"], .browse-shell a[href$="#/${type}"]`).evaluateAll((links) => links.filter((a) => /** @type {HTMLElement} */ (a).offsetParent).length), type).toBe(1);
  }
  await page.goto(`${BASE}/browse/#/maps`);
  await expect(page.locator('.browse-list-table')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.browse-group-link').first()).toBeVisible();
  expect(await page.locator('.browse-filter--chips .cg-segmented').evaluate((el) => getComputedStyle(el).display)).toMatch(/flex/);
  expect(await page.locator('.browse-list-table td').first().evaluate((el) => getComputedStyle(el).borderBottomStyle)).toBe('solid');
  // No placeholder stands in for a picture.
  await page.goto(`${BASE}/browse/#/persons`);
  await expect(page.locator('.browse-card').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.browse-thumb--placeholder')).toHaveCount(0);
});
