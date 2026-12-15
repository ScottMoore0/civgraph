const { test, expect } = require('./helpers/no-tile-network.cjs');

/**
 * Browse's server-rendered record pages (Browse review phase 2, owner-approved 28 Nov 2026): one
 * page of every type, and the list page of each entity type, at a phone's width and a desktop's,
 * in the light and the dark theme: the page is whole without the Browse app (heading, infobox or
 * table, references), never scrolls sideways, its structured data parses and it passes axe (WCAG
 * 2 A and AA). Then the ways in: an old #/<type>/<slug> address and a search result both land on
 * the server's page.
 *
 * The test server answers record pages with their Functions over the records build (the local
 * API); without a records build that has the phase-2 tables the tests are skipped.
 *
 *   npx playwright test --config config/playwright.config.cjs browse-record-pages.spec.cjs
 */
const { BASE } = require('./helpers/base-url.cjs');

/** One record of each type, as the records build of 28 Nov 2026 holds them. */
const PAGES = [
  ['person', '/browse/persons/gerry-adams-27771'],
  ['person results', '/browse/persons/gerry-adams-27771/results'],
  ['person votes', '/browse/persons/gerry-adams-27771/votes'],
  ['person votes, one chamber', '/browse/persons/gerry-adams-27771/votes?chamber=niassembly'],
  ['election', '/browse/elections/dail-eireann-2016-02-26'],
  ['contest', '/browse/elections/dail-eireann-2016-02-26-louth'],
  ['party', '/browse/parties/sinn-fein'],
  ['source', '/browse/sources/election-source-house-of-commons-of-the-united-kingdom-1878-05-17'],
  ['office', '/browse/offices/sinn-fein-president'],
  ['map', '/browse/maps/pc-2008'],
  ['constituency', '/browse/constituencies/house-of-commons-of-the-united-kingdom-belfast-west'],
  ['body', '/browse/bodies/northern-ireland-assembly'],
  ['publisher', '/browse/publishers/osni'],
  ['place', '/browse/places/abbey-park-7258'],
  ['constituency list', '/browse/constituencies/'],
  ['publisher list', '/browse/publishers/'],
];

const SIZES = [{ width: 375, height: 812 }, { width: 1280, height: 900 }];

test.describe.configure({ timeout: 180_000 });

test.beforeAll(async ({ request }) => {
  test.setTimeout(150_000);
  const probe = await request.get(`${BASE}/browse/bodies/northern-ireland-assembly`, { timeout: 120_000 });
  test.skip(probe.status() !== 200 || !(await probe.text()).includes('cg-record'), 'no records build with the phase-2 tables here');
});

for (const [name, url] of PAGES) {
  for (const size of SIZES) {
    for (const theme of ['light', 'dark']) {
      test(`${name} ${size.width}px ${theme}: whole on the server, no sideways scroll, axe`, async ({ browser }) => {
        const context = await browser.newContext({ viewport: size, colorScheme: theme, reducedMotion: 'reduce' });
        await context.addInitScript((t) => { try { localStorage.setItem('theme', t); } catch (e) { /* private mode */ } }, theme);
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        const response = await page.goto(`${BASE}${url}`, { waitUntil: 'load', timeout: 120_000 });
        expect(response?.status(), url).toBe(200);
        expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
        await expect(page.locator('main#main-content h1')).toBeVisible();
        await expect(page.locator('nav.cg-section-nav[aria-label="Breadcrumb"]')).toBeVisible();
        // Server-rendered: the Browse app is not on the page.
        expect(await page.locator('script[src*="browse.js"]').count()).toBe(0);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, 'the page never scrolls sideways').toBeLessThanOrEqual(1);
        const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
        expect(ld.length).toBeGreaterThan(0);
        const types = ld.flatMap((text) => [].concat(JSON.parse(text))).map((item) => item['@type']);
        expect(types).toContain('BreadcrumbList');
        // Folded sections are opened, so axe reads everything on the page.
        await page.evaluate(() => { for (const d of document.querySelectorAll('details')) d.open = true; });
        const AxeBuilder = require('@axe-core/playwright').default;
        const results = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
        const found = results.violations.map((v) => `${v.id}: ${v.nodes.length} (${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')})`);
        expect(found).toEqual([]);
        expect(errors).toEqual([]);
        await context.close();
      });
    }
  }
}

// A person's election results, page by page (w33-app-followups, 29 Nov 2026): linked from the
// person's page, whole without JavaScript.
// Compact layout (owner-approved, 15 Dec 2026): John Hume's contests ran to 1,192px in a 723px box.
test('at 1280px every column of a person page\'s tables is on screen', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  for (const slug of ['john-hume-58368', 'a-adair-143965', 'gerry-adams-27771']) {
    const response = await page.goto(`${BASE}/browse/persons/${slug}`, { timeout: 120_000 });
    expect(response?.status(), slug).toBe(200);
    const wide = await page.evaluate(() => {
      document.querySelectorAll('details').forEach((d) => { d.open = true; });
      return [...document.querySelectorAll('.cg-table-wrap')].filter((w) => w.scrollWidth > w.clientWidth + 1).map((w) => `${w.getAttribute('aria-label')}: ${w.scrollWidth} in ${w.clientWidth}`);
    });
    expect(wide, slug).toEqual([]);
  }
  await expect(page.locator('#career thead th')).toHaveText(['Date', 'Election', 'Body', 'Constituency', 'Party', 'Votes', '%', 'Result']);
  await context.close();
});

test('a person page links to their election results, a table that needs no script', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(`${BASE}/browse/persons/gerry-adams-27771`, { timeout: 120_000 });
  await page.locator('#career a', { hasText: 'All election results, page by page' }).click();
  await expect(page).toHaveURL(/\/browse\/persons\/gerry-adams-27771\/results$/);
  await expect(page.locator('h1')).toHaveText('Gerry Adams: election results');
  expect(await page.locator('main thead th').allTextContents()).toEqual(['Date', 'Election', 'Body', 'Area', 'Party as printed', 'Votes', '%', 'Stage', 'Result']);
  await expect(page.locator('main tbody tr').first()).toContainText('1982 Northern Ireland Assembly election');
  await expect(page.locator('main tbody tr').first()).toContainText('Elected Stage 1');
  await expect(page.locator('main tbody tr', { hasText: 'Louth' }).first()).toContainText(/Elected/);
  await context.close();
});

// A person's votes in the chamber, page by page (w33-division-votes, 29 Nov 2026): linked from the
// person's page where they voted in divisions; the table, the pager and the filters need no script.
test('a person page links to their votes in the chamber, a table and filters that need no script', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(`${BASE}/browse/persons/gerry-adams-27771`, { timeout: 120_000 });
  // The section starts folded; a <details> opens without a script.
  await page.locator('#votes summary').click();
  await page.locator('#votes a', { hasText: 'Votes in the chamber' }).click();
  await expect(page).toHaveURL(/\/browse\/persons\/gerry-adams-27771\/votes$/);
  await expect(page.locator('h1')).toHaveText('Gerry Adams: votes in the chamber');
  expect(await page.locator('main thead th').allTextContents()).toEqual(['Date', 'Chamber', 'Division', 'Vote', 'Result', 'Source']);
  const first = page.locator('main tbody tr').first();
  await expect(first).toContainText('Dáil Éireann');
  await expect(first.locator('[lang="ga"]').first()).toHaveText(/^(Tá|Níl|Staon)$/);
  await expect(first.locator('a[href^="https://data.oireachtas.ie/"]')).toHaveCount(1);
  await expect(page.locator('main tbody tr')).toHaveCount(50);
  await expect(page.locator('main')).toContainText('Contains Oireachtas information licensed under the Oireachtas (Open Data) PSI Licence.');
  await page.locator('.cg-pager a[rel="next"]').click();
  await expect(page).toHaveURL(/\/votes\?page=2$/);
  await page.locator('main a', { hasText: /^Northern Ireland Assembly \(/ }).click();
  await expect(page).toHaveURL(/\/votes\?chamber=niassembly$/);
  await expect(page.locator('main tbody tr').first()).toContainText('Northern Ireland Assembly');
  await expect(page.locator('main')).toContainText('Contains public sector information licensed under the Open Government Licence v3.0.');
  await context.close();
});

test('the under-review note is lifted round by round: a passing round has none, a held round of the same council keeps it', async ({ page }) => {
  // Owner, 5 Dec 2026: Enniskillen Borough's 1949 round passes review; its 1958 round is held.
  await page.goto(`${BASE}/browse/elections/enniskillen-borough-council-1949-05-18`, { timeout: 120_000 });
  await expect(page.locator('header.cg-record-header h1')).toBeVisible();
  await expect(page.locator('[data-limit="review"]')).toHaveCount(0);
  await page.goto(`${BASE}/browse/elections/enniskillen-borough-council-1958-05-21`, { timeout: 120_000 });
  await expect(page.locator('[data-limit="review"]').first()).toContainText('These results are under review');
});

test('the Licence page lists Irish Election Literature as an archive Civgraph links to, not a source of facts', async ({ page }) => {
  await page.goto(`${BASE}/pages/licence.html`, { timeout: 120_000 });
  await expect(page.locator('#rights-linked-only')).toHaveText('Linked to, not a source of facts');
  const list = page.locator('#rights-linked-only ~ ul.sources-list').first();
  await expect(list).toContainText('Irish Election Literature');
  await expect(page.locator('#rights-used-with-credit ~ ul.sources-list').first()).not.toContainText('Irish Election Literature');
});

test('an old #/ address of a record opens its server-rendered page', async ({ page }) => {
  await page.goto(`${BASE}/browse/#/persons/gerry-adams-27771`, { timeout: 120_000 });
  await expect(page).toHaveURL(/\/browse\/persons\/gerry-adams-27771$/, { timeout: 120_000 });
  await expect(page.locator('header.cg-record-header h1')).toHaveText('Gerry Adams');
});

test('a constituency found by search opens its page, with its boundary versions by date', async ({ page }) => {
  await page.goto(`${BASE}/browse/#/search?q=belfast%20west&type=constituencies`, { timeout: 120_000 });
  const result = page.locator('.browse-result__label', { hasText: 'Belfast West' }).first();
  await expect(result).toBeVisible({ timeout: 60_000 });
  await result.click();
  await expect(page).toHaveURL(/\/browse\/constituencies\/[a-z0-9-]+belfast-west$/, { timeout: 120_000 });
  await expect(page.locator('#versions')).toBeVisible();
  const froms = await page.locator('#versions tbody tr td[data-label="From"], #versions tbody tr th[data-label="From"]').allTextContents();
  const years = froms.map((text) => Number((/\d{4}/.exec(text) || ['0'])[0]));
  expect(years.length).toBeGreaterThan(1);
  expect([...years].sort((a, b) => a - b)).toEqual(years);
});

test('on a phone the long sections start folded, the key one open; on a desktop all stay open', async ({ browser }) => {
  for (const [url, key] of [['/browse/persons/gerry-adams-27771', 'career'], ['/browse/parties/sinn-fein', 'history'], ['/browse/elections/dail-eireann-2016-02-26', 'result']]) {
    for (const size of SIZES) {
      const context = await browser.newContext({ viewport: size });
      const page = await context.newPage();
      await page.goto(`${BASE}${url}`, { waitUntil: 'load', timeout: 120_000 });
      const state = await page.evaluate(() => [...document.querySelectorAll('details.cg-record-section')].map((d) => ({ id: d.id, open: d.open, h: d.getBoundingClientRect().height })));
      expect(state.find((s) => s.id === key)?.open, `${url} ${key} open at ${size.width}`).toBe(true);
      if (size.width < 600) {
        expect(state.filter((s) => s.id !== key && !s.open).length, `${url}: something folded`).toBeGreaterThan(0);
        // what stays open beside the key is short (at most half the screen)
        for (const s of state.filter((x) => x.open && x.id !== key)) expect(s.h, `${url} #${s.id}`).toBeLessThanOrEqual(size.height / 2 + 1);
        // a folded section opens on a tap, without the page's script
        const folded = state.find((s) => s.id !== key && !s.open);
        await page.locator(`details#${folded?.id} > summary`).click();
        expect(await page.locator(`details#${folded?.id}`).evaluate((d) => d.open)).toBe(true);
      } else {
        // the desktop page is as the server wrote it: only the sections the template folds are closed
        for (const s of state.filter((x) => !x.open)) expect(['results-by-election', 'votes', 'counts', 'keywords'], `${url} #${s.id}`).toContain(s.id);
      }
      await context.close();
    }
  }
});

test("a register entry never shows a payer's postal address; a party's history is dated facts", async ({ page }) => {
  await page.goto(`${BASE}/browse/register-interests/ni-register-record-f699e03fd7d27430`, { timeout: 120_000 });
  await expect(page.locator('header.cg-record-header h1')).toBeVisible();
  const text = await page.locator('main').innerText();
  expect(text).toContain('Payer Name');
  expect(text).not.toMatch(/Public Address|Address of donor|BT75 0LT/i);
  await page.goto(`${BASE}/browse/parties/sinn-fein`, { timeout: 120_000 });
  const history = await page.locator('#history').innerText();
  expect(history).toContain('Split');
  expect(history).not.toContain('Ard Fheis');
  expect(await page.locator('#history thead th').allTextContents()).toEqual(['Date', 'Event', 'Election or party', 'Source']);
});
