const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');
const AxeBuilder = require('@axe-core/playwright').default;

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

test.describe('Civgraph Elections: the counts on a phone', () => {
  test.skip(!RECORDS, 'needs the records build (npm run records:build)');
  test.use({ viewport: { width: 375, height: 812 } });

  test('one count at a time, with previous, next and a picker; the full table behind its button', async ({ page }) => {
    await page.goto(CONTEST);
    await rendered(page);
    const sheet = page.locator('.el-sheet-wrap');
    const step = page.locator('.el-stepper');
    const rows = step.locator('tbody tr[data-id]:visible');
    await expect(sheet).toBeHidden();
    await expect(rows).toHaveCount(13);
    // Dublin Central 2024 was 11,830 px tall on a phone with every count stacked.
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(8000);
    await step.locator('[data-step-pick]').selectOption({ label: 'Count 8 Exclusion of Neasa Hourigan' });
    await expect(step.locator('[data-step-pos]')).toHaveText('Count 8 of 11');
    expect(new URL(page.url()).searchParams.get('count')).toBe('8');
    const gannon = rows.filter({ hasText: 'Garry Gannon' });
    await expect(gannon).toContainText('+949');
    await expect(gannon).toContainText('7,481');
    await expect(gannon).toContainText('Elected');
    await expect(rows.filter({ hasText: 'Andrew Kelly' })).toHaveCount(0); // excluded at count 2
    await expect(step.locator('[data-step-nt]')).toContainText('+98*');
    // The controls stay in view while the candidates scroll.
    await rows.last().scrollIntoViewIfNeeded();
    await step.locator('button[data-step="next"]').click();
    await expect(step.locator('[data-step-pos]')).toHaveText('Count 9 of 11');
    await expect(step.locator('[data-step-pick]')).toHaveValue('9');
    // The full table, from the keyboard.
    const button = page.locator('[data-sheet-toggle]');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(sheet).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await page.keyboard.press('Enter');
    await expect(sheet).toBeHidden();
  });

  test('prints every count in full, whatever is on screen', async ({ page }) => {
    await page.goto(CONTEST);
    await rendered(page);
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await page.setViewportSize({ width: 718, height: 1000 }); // A4 less its margins
    await page.emulateMedia({ media: 'print' });
    const printed = page.locator('.el-print-sheet');
    await expect(printed).toBeVisible();
    await expect(page.locator('.el-stepper')).toBeHidden();
    await expect(page.locator('#el-sheet-full')).toBeHidden();
    await expect(printed.locator('th.el-stage-head')).toHaveCount(11);
    const wide = await printed.locator('table').evaluateAll((ts) => ts.map((t) => t.getBoundingClientRect().right));
    for (const right of wide) expect(right).toBeLessThanOrEqual(718);
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect(printed).toHaveCount(0);
  });

  for (const colorScheme of ['light', 'dark']) {
    test(`no accessibility fault, ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto(`${CONTEST}?count=8`);
      await rendered(page);
      await page.locator('[data-sheet-toggle]').click();
      const { violations } = await new AxeBuilder({ page }).include('#el-view').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 120)}`)).toEqual([]);
    });
  }
});

test.describe('Civgraph Elections: Dáil change across new boundaries', () => {
  test.skip(!RECORDS, 'needs the records build (npm run records:build)');

  test('the 2024 election: constituencies of the same name, their seats, and the ones with no counterpart', async ({ page }) => {
    await page.goto('/elections/dail-eireann-2024-11-29/');
    const hands = page.locator('[data-seat-hands]');
    await expect(hands).toContainText('The boundaries changed at this election.', SLOW);
    await expect(hands).toContainText('36 of the 43 constituencies can be compared.');
    await expect(hands.locator('li')).toHaveCount(31);
    await expect(hands.locator('[data-changed="Wexford"]')).toContainText('5 seats, now 4. Fine Gael −1');
    await expect(hands.locator('[data-changed="Cork East"]')).toContainText('4 seats, as before. Social Democrats +1, Irish Labour −1');
    await expect(hands.locator('[data-changed="Laois"]')).toHaveCount(0);
    await expect(hands).toContainText('Dublin Fingal, Laois-Offaly, Tipperary');
    await expect(hands).not.toContainText(/notional/i);
  });

  test('a constituency: its shares and seats against the one of the same name; nothing for a new name', async ({ page }) => {
    await page.goto('/elections/dail-eireann-2024-11-29/dublin-west/');
    const change = page.locator('[data-contest-change]');
    await expect(change).toContainText('with the constituency of the same name at 2020 Irish general election, which may have covered a different area', SLOW);
    await expect(change.locator('[data-seats-by-name]')).toHaveText('5 seats, where there were 4. Seats won: Solidarity–People Before Profit +1.');
    await expect(change).not.toContainText(/notional/i);
    await page.goto('/elections/dail-eireann-2024-11-29/laois/');
    await expect(change).toContainText('This contest was not held under this name', SLOW);
    await expect(change.locator('table')).toHaveCount(0);
  });
});
