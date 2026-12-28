// The site's main tasks in Safari's engine and Firefox as well as Chromium (owner, 26 Dec 2026:
// "Test Safari and Firefox as well as Chromium on the main tasks"), at computer and phone width.
//   npm run test:browser:engines        all three; add -- --project=webkit (or firefox, chromium) for one
// Each task is done as a reader does it, by what is on the screen, and a script error fails it.
// The maps read their published layers from data.civgraph.net; no tile server or address search is
// asked. The records come from the local records build.
const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

const FIXTURES = path.join(__dirname, '..', 'fixtures', 'townlands');
const errors = new WeakMap();
/** Headers less some: a body fetched here (as gzip, which Playwright unpacks) is already unpacked, and Firefox would unpack it again. */
const without = (headers, ...names) => Object.fromEntries(Object.entries(headers).filter(([name]) => !names.includes(name.toLowerCase())));

test.beforeEach(async ({ page }) => {
  const seen = [];
  errors.set(page, seen);
  // WebKit reports a request the reader left behind by going to another page as an error of that page.
  page.on('pageerror', (error) => { if (!/due to access control checks/.test(String(error))) seen.push(String(error.stack || error).slice(0, 500)); });
  // The data host answers only the site and port 5050; read for the page, so any port will do.
  await page.route('https://data.civgraph.net/**', async (route) => {
    const answer = await route.fetch({ headers: { ...route.request().headers(), 'accept-encoding': 'gzip' } }).catch(() => null);
    if (!answer) return route.abort();
    return route.fulfill({ response: answer, headers: { ...without(answer.headers(), 'content-encoding', 'content-length'), 'access-control-allow-origin': '*' } });
  });
  await page.route(/photon\.komoot\.io|nominatim/, (route) => route.fulfill({ json: { type: 'FeatureCollection', features: [] } }));
  await page.route(/\/data\/census\/derived\/(townlands|townland-tables-3)\//, (route) => {
    const name = path.basename(new URL(route.request().url()).pathname);
    return route.fulfill({ body: fs.readFileSync(path.join(FIXTURES, name), 'utf8'), contentType: name.endsWith('.json') ? 'application/json' : 'text/csv' });
  });
});
test.afterEach(async ({ page }) => {
  // A tile still on its way when a test ends is no failure of the test.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  expect(errors.get(page), 'script errors').toEqual([]);
});

/** Nothing is wider than the screen, once the page has laid its tables out. */
const fits = (page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { timeout: 5000, message: 'px past the screen' }).toBeLessThanOrEqual(0);
const mapHas = (page, id) => expect.poll(() => page.evaluate((wanted) => Boolean(window.__civgraphTest2?.app?.isMapVisible?.(wanted)), id), { timeout: 60000, message: `${id} on the map` }).toBe(true);

for (const [device, viewport] of [['computer', { width: 1280, height: 850 }], ['phone', { width: 390, height: 844 }]]) {
  test.describe(device, () => {
    test.use({ viewport });

    test('maps: search the catalogue, open a map, step its slider', async ({ page }) => {
      test.setTimeout(150000);
      await page.goto('/maps/');
      if (device === 'phone') await page.getByRole('button', { name: 'Open the catalogue' }).click();
      await expect(page.locator('#catalogueFlatView [data-cn-results]')).toBeVisible({ timeout: 60000 });
      await page.locator('#searchInput').fill('counties');
      await page.locator('[data-cn-toggle="counties-ireland"]').first().click();
      await mapHas(page, 'counties-ireland');
      if (device === 'computer') {
        const before = await page.locator('#timelineRange').inputValue();
        await page.locator('#timelinePrev').click();
        await expect.poll(() => page.locator('#timelineRange').inputValue(), { timeout: 30000 }).not.toBe(before);
      }
      await fits(page);
    });

    test('maps: an election opens from its address, an area shows its result', async ({ page }) => {
      test.setTimeout(150000);
      await page.goto(`/maps/#${new URLSearchParams({ electionBody: 'Northern Ireland Assembly', electionDate: '2022-05-05', electionSelected: 'belfast north' })}`);
      await expect(page.locator('#electionPaneTitle')).toContainText('Belfast North', { timeout: 60000 });
      const dup = page.locator('#electionPaneContent tr').filter({ has: page.locator('[data-election-entity-key="dup"]') }).first();
      await expect(dup).toContainText('2', { timeout: 30000 });
      await fits(page);
    });

    test('maps: the menus and the key of a statistic', async ({ page }) => {
      test.setTimeout(150000);
      await page.goto('/maps/#layers=data-2021-religion-catholic-lgd');
      const strip = page.locator('#statisticStrip');
      await expect(strip.locator('[data-statistic-choice="show"]')).toBeVisible({ timeout: 60000 });
      // Two lines at most: Safari counts a menu's hidden width, which put them on three (27 Dec 2026).
      await expect.poll(async () => (await strip.boundingBox()).height, { timeout: 5000 }).toBeLessThanOrEqual(76);
      await fits(page);
    });

    test('Browse: search for a person, open his page, then a contest', async ({ page }) => {
      await page.goto('/browse/');
      const box = page.getByRole('searchbox').or(page.getByRole('combobox')).first();
      await box.fill('John Hume');
      await box.press('Enter');
      await page.getByRole('link', { name: /^John Hume/ }).first().click();
      await expect(page.getByRole('heading', { level: 1 })).toContainText('John Hume');
      await fits(page);
      await page.goto('/browse/elections/northern-ireland-assembly-1998-06-25-foyle');
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Foyle');
      await expect(page.getByRole('link', { name: 'John Hume' }).first()).toBeVisible();
      await fits(page);
    });

    test('Elections app: from the list to a count sheet, and its candidates', async ({ page }) => {
      await page.goto('/elections/northern-ireland-assembly-2022-05-05/');
      await page.locator('main a[href*="/belfast-north/"]').first().click();
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Belfast North', { timeout: 20000 });
      await expect(page.locator('main')).toContainText('Gerry Kelly');
      await fits(page);
      await page.goBack();
      await expect(page.getByRole('heading', { level: 1 })).toContainText('2022');
    });

    test('Elections app: the tools draw their figures and charts', async ({ page }) => {
      for (const [tool, words] of [['swing', /Swing/i], ['compare', /Compare/i], ['byelections', /Bye-elections/i], ['records', /Records/i]]) {
        await page.goto(`/elections/${tool}/`);
        await expect(page.getByRole('heading', { level: 1 })).toContainText(words);
        await expect(page.locator('main')).not.toContainText(/Loading|Could not/, { timeout: 30000 });
        await expect(page.locator('main').locator('table, svg, canvas').locator('visible=true').first()).toBeVisible({ timeout: 30000 });
        await fits(page);
      }
    });

    test('Townlands: a county, a townland, its figures', async ({ page }) => {
      await page.goto('/pages/townlands.html');
      await page.getByLabel('County', { exact: true }).selectOption('kildare');
      await page.getByLabel('Townland', { exact: true }).fill('ardr');
      await page.getByRole('link', { name: 'Ardree' }).click();
      await expect(page.getByRole('table', { name: 'People and houses' }).getByRole('row', { name: /^1911/ })).toContainText('173');
      await fits(page);
    });

    test('Census Explorer: a table opens with its figures', async ({ page }) => {
      test.setTimeout(90000);
      await page.goto('/pages/census-explorer.html#tab=tables&y=2001&q=KS07a');
      await expect(page.locator('main')).toContainText('KS07a', { timeout: 60000 });
      await fits(page);
    });

    test('a list is saved as CSV', async ({ page }) => {
      test.skip(device === 'phone', 'the same file');
      await page.goto('/browse/elections/');
      const save = page.getByRole('button', { name: /CSV/ }).or(page.getByRole('link', { name: /CSV/ })).first();
      const [file] = await Promise.all([page.waitForEvent('download'), save.click()]);
      expect(file.suggestedFilename()).toMatch(/\.csv$/);
      expect(fs.readFileSync(await file.path(), 'utf8').split('\n').length).toBeGreaterThan(10);
    });

    test('the theme and the language change, and stay changed on the next page', async ({ page }) => {
      await page.addInitScript(() => { try { localStorage.setItem('civgraph.langPreview', '1'); } catch { /* */ } });
      await page.goto('/pages/about.html');
      const theme = () => page.evaluate(() => document.documentElement.dataset.theme || 'light');
      const before = await theme();
      if (device === 'phone') await page.locator('.app-header button[aria-expanded]').first().click().catch(() => {});
      await page.locator('[data-theme-toggle]').first().click();
      await expect.poll(theme).not.toBe(before);
      await page.evaluate(() => localStorage.setItem('civgraph.lang', 'ga'));
      await page.goto('/pages/contact.html');
      expect(await theme()).not.toBe(before);
      await expect.poll(() => page.evaluate(() => document.documentElement.lang)).toBe('ga');
      await fits(page);
    });
  });
}
