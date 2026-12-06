const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// The Elections app when part of it does not load, the counts on a phone and the Dáil's change
// figures (stream w47-elections-ux, 6 Dec 2026). Like elections-app.spec.cjs, it needs the records
// build (or CIVGRAPH_RECORDS_DB).
const ROOT = path.join(__dirname, '..', '..');
const RECORDS = fs.existsSync(process.env.CIVGRAPH_RECORDS_DB || path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite'));
const SLOW = { timeout: 20000 };
const CONTEST = '/elections/dail-eireann-2024-11-29/dublin-central/';
const VIEW = '#el-view';

/** Fails the first `times` requests that match. */
async function failing(page, match, times = Infinity) {
  const seen = { n: 0 };
  await page.route(match, (route) => { seen.n += 1; return seen.n <= times ? route.abort('failed') : route.continue(); });
  return seen;
}
const rendered = (page) => expect(page.locator(VIEW)).toHaveAttribute('data-route', 'rendered', SLOW);

test.describe('Civgraph Elections: part of the page does not load', () => {
  test.skip(!RECORDS, 'needs the records build (npm run records:build)');

  // The app's own script, a module it imports, and a view's module: the browser keeps a failed
  // module, so the page reloads itself once, then says what happened.
  for (const [what, file] of [['the app\'s script', 'app.js'], ['a module the app imports', 'lib/api.js'], ['the view\'s module', 'views/contest.js']]) {
    test(`${what} fails once: the page recovers by itself`, async ({ page }) => {
      let failed = false;
      // Every request of the first load (a preload may ask before the import does).
      let loads = 0;
      page.on('framenavigated', (f) => { if (f === page.mainFrame()) loads += 1; });
      await page.route(new RegExp(`/apps/elections/${file.replace('.', '\.')}`), (route) => { if (loads > 1) return route.continue(); failed = true; return route.abort('failed'); });
      await page.goto(CONTEST, { waitUntil: 'commit' });
      await rendered(page);
      await expect(page.locator('h1')).toContainText('Dublin Central');
      expect(failed).toBe(true);
      expect(loads).toBe(2);
    });

    test(`${what} keeps failing: a message and a button, not "Loading…"`, async ({ page }) => {
      const url = new RegExp(`/apps/elections/${file.replace('.', '\.')}`);
      await failing(page, url);
      await page.goto(CONTEST, { waitUntil: 'commit' });
      const button = page.locator(`${VIEW} button[data-reload]`);
      await expect(button).toBeVisible(SLOW);
      await expect(page.locator(VIEW)).not.toContainText('Loading');
      await expect(page.locator(`${VIEW} .cg-notice--danger`)).toBeVisible();
      await page.unroute(url);
      await button.click();
      await rendered(page);
      await expect(page.locator('h1')).toContainText('Dublin Central');
    });
  }

  test('a stylesheet that fails once is asked for again; twice, the page says so and still works', async ({ page }) => {
    const once = await failing(page, /\/build\/elections\.css/, 1);
    await page.goto(CONTEST);
    await rendered(page);
    await expect.poll(() => once.n).toBe(2);
    await expect(page.locator('[data-load-part]')).toHaveCount(0);
    expect(await page.evaluate(() => [...document.styleSheets].some((s) => (s.href || '').includes('/build/elections.css') && s.cssRules.length > 50))).toBe(true);
    await page.unroute(/\/build\/elections\.css/);
    await failing(page, /\/build\/elections\.css/);
    await page.goto(CONTEST);
    await expect(page.locator('[data-load-part] button[data-reload]')).toBeVisible(SLOW);
    await rendered(page);
    await expect(page.locator('h1')).toContainText('Dublin Central');
  });

  test('the records do not answer: asked again once, then a plain message', async ({ page }) => {
    const once = await failing(page, /\/_api\/elections\?view=detail&key=dail-eireann-2024/, 2); // the page's early request, then the app's
    await page.goto(CONTEST);
    await rendered(page);
    await expect(page.locator('h1')).toContainText('Dublin Central');
    expect(once.n).toBe(3);
    await page.unroute(/\/_api\/elections\?view=detail&key=dail-eireann-2024/);
    await failing(page, /\/_api\/elections\?view=detail&key=dail-eireann-2024/);
    await page.goto(CONTEST);
    await expect(page.locator(VIEW)).toContainText('Check your connection', SLOW);
    await expect(page.locator(`${VIEW} button[data-reload]`)).toBeVisible();
  });

  test('a view that takes over 15 seconds says so, and the notice goes when it is drawn', async ({ page }) => {
    await page.clock.install();
    let release = () => {};
    const held = new Promise((r) => { release = r; });
    await page.route(/\/_api\/elections\?view=detail&key=dail-eireann-2024/, async (route) => { await held; await route.continue(); });
    await page.goto(CONTEST, { waitUntil: 'commit' });
    await expect(page.locator(VIEW)).toHaveAttribute('data-route', /./, SLOW);
    await page.clock.fastForward(16000);
    await expect(page.locator('[data-load-slow][role=status] button[data-reload]')).toBeVisible();
    release();
    await rendered(page);
    await expect(page.locator('[data-load-slow]')).toHaveCount(0);
  });

  test('the swingometer, notional results and a Seanad comparison open without DuckDB', async ({ page }) => {
    const duck = [];
    page.on('request', (r) => { if (/duckdb|\.parquet/.test(r.url())) duck.push(r.url()); });
    for (const [url, what] of [['swing/', 'table.el-swing-parties'], ['notional/', 'table'], ['compare/?a=seanad-eireann-2016-04-25&b=seanad-eireann-2020-03-30', '[data-limit="pages-only"]']]) {
      await page.goto(`/elections/${url}`);
      await rendered(page);
      await expect(page.locator(`${VIEW} ${what}`).first()).toBeAttached();
    }
    expect(duck).toEqual([]);
  });
});
