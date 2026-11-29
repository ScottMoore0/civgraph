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
