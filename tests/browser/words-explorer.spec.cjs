const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// The word counts in Lawmakers (/lawmakers/words and /lawmakers/<chamber>/words; Words in parliament
// at /apps/words/ until 9 Dec 2026) read their shards from data.civgraph.net/data/parliament/words/.
// Here those requests are answered from tests/browser/fixtures/words/ -- a few real terms cut
// from the full tree by scripts/build/words-fixture.mjs -- or, when WORDS_STATIC_DIR
// names a full copy of the static tree, from that. The .json.gz files are served as stored
// bytes (application/octet-stream), as scripts/publish/r2-upload-manifest.mjs leaves them on R2, so the
// page's own gzip handling is what is tested.
const STATIC = process.env.WORDS_STATIC_DIR || path.join(__dirname, 'fixtures', 'words');
const PREFIX = 'https://data.civgraph.net/data/parliament/words/';
const PAGE = '/lawmakers/words';

async function routeWords(page, { fail = null } = {}) {
  await page.route('https://data.civgraph.net/**', async (route) => {
    const url = route.request().url();
    if (!url.startsWith(PREFIX)) return route.fulfill({ status: 404, body: 'not mocked' });
    const key = decodeURIComponent(url.slice(PREFIX.length).split('?')[0]);
    if (fail && fail.test(key)) return route.fulfill({ status: 500, body: 'server error' });
    const file = path.join(STATIC, key);
    if (!file.startsWith(STATIC) || !fs.existsSync(file)) return route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: 'missing' });
    return route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*', 'content-type': key.endsWith('.json') ? 'application/json' : 'application/octet-stream' },
      body: fs.readFileSync(file)
    });
  });
}

test.describe('Word counts (Words in parliament)', () => {
  test.skip(!fs.existsSync(path.join(STATIC, 'meta.json')), 'needs the words fixture (scripts/build/words-fixture.mjs)');

  test('charts two terms, lists speakers with Browse links and compares parties', async ({ page }) => {
    await routeWords(page);
    await page.goto(PAGE + '?q=housing,partition');
    await expect(page.locator('#status')).toContainText('housing');
    const panel = page.locator('#panels figure').first();
    await expect(panel.locator('svg path.ln').first()).toBeVisible();
    await expect(panel.locator('.legend li')).toHaveText(['housing', 'partition']);
    await expect(page.locator('#q')).toHaveValue('housing, partition');
    // Speakers: the top rows link to Browse person pages by Civgraph id.
    const rows = page.locator('#speakers tbody tr');
    await expect(rows.first()).toBeVisible();
    expect(await rows.count()).toBeGreaterThan(5);
    await expect(page.locator('#speakers a[href^="/browse/#/persons/"]').first()).toBeVisible();
    // Party comparison for the Dáil: Fianna Fáil is there, folded and linked to its party record.
    await expect(page.locator('#parties a[href="/browse/#/parties/fianna-fail"]')).toBeVisible();
    // The term picker moves both tables to the second term.
    await page.selectOption('#focus', { label: 'partition' });
    await expect(page).toHaveURL(/[?&]t=1/);
    await expect(page.locator('#parties .hint')).toContainText('partition');
  });

  test('splits by chamber and by party, and keeps the view in the URL', async ({ page }) => {
    await routeWords(page);
    await page.goto(PAGE + '?q=housing');
    await expect(page.locator('#panels svg')).toHaveCount(1);
    await page.selectOption('#split', 'body');
    await expect(page).toHaveURL(/split=body/);
    await expect(page.locator('#panels .legend li')).toHaveText(['Dáil', 'Seanad', 'Commons', 'NI Assembly', 'Lords']);
    await page.selectOption('#split', 'party');
    await expect(page.locator('#pbField')).toBeVisible();
    await expect(page.locator('#panels .legend')).toContainText('Fianna Fáil');
    await page.selectOption('#pb', 'nia');
    await expect(page.locator('#panels .legend')).toContainText('Democratic Unionist Party');
    // One DUP line, not two: "DUP" and "Democratic Unionist Party" are one party record.
    await expect(page.locator('#panels .legend li', { hasText: /^DUP$/ })).toHaveCount(0);
    await page.uncheck('#b-commons');
    await page.selectOption('#sm', '2');
    await page.fill('#from', '1990');
    await page.locator('#from').press('Enter');
    await expect(page).toHaveURL(/b=dail,seanad,nia,lords/);
    await expect(page).toHaveURL(/sm=2/);
    await expect(page).toHaveURL(/from=1990/);
    await page.reload();
    await expect(page.locator('#split')).toHaveValue('party');
    await expect(page.locator('#pb')).toHaveValue('nia');
    await expect(page.locator('#b-commons')).not.toBeChecked();
    await expect(page.locator('#sm')).toHaveValue('2');
    await expect(page.locator('#from')).toHaveValue('1990');
    await expect(page.locator('#panels .legend')).toContainText('Democratic Unionist Party');
  });

  test('reads a year with the keyboard and downloads the plotted series as CSV', async ({ page }) => {
    await routeWords(page);
    await page.goto(PAGE + '?q=housing&split=body');
    const plot = page.locator('#panels .plot').first();
    await expect(plot.locator('svg')).toBeVisible();
    await plot.focus();
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#panels .live').first()).toContainText('2025: Dáil');
    await expect(plot.locator('.tip')).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#csvBtn')]);
    const csv = fs.readFileSync(await download.path(), 'utf8');
    const lines = csv.trim().split(/\r?\n/);
    expect(lines[0]).toBe('term,language,lines,series,year,uses,words,per_million,per_million_smoothed,smoothing_years');
    expect(lines.some((l) => /^housing,en,body,Dáil,2020,\d+,\d+,/.test(l))).toBe(true);
  });

  test('the year tooltip follows the pointer, hides when it leaves and survives a redraw', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await routeWords(page);
    await page.goto(PAGE + '?q=housing');
    const plot = page.locator('#panels .plot').first();
    const tip = plot.locator('.tip');
    await expect(plot.locator('svg')).toBeVisible();
    await expect(tip).toBeHidden();
    await plot.scrollIntoViewIfNeeded();
    const box = await plot.locator('rect.hit').boundingBox();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await expect(tip).toBeVisible();
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.5);
    await expect(tip).toBeVisible();
    await page.mouse.move(box.x + box.width * 0.5, box.y - 40);
    await expect(tip).toBeHidden();
    // A redraw while the tooltip shows (the window resized) keeps one tooltip that still hides.
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await expect(tip).toBeVisible();
    await page.setViewportSize({ width: 900, height: 800 });
    await expect(plot.locator('svg')).toHaveCount(1);
    await plot.scrollIntoViewIfNeeded();
    const hit = await plot.locator('rect.hit').boundingBox();
    await page.mouse.move(hit.x + hit.width * 0.4, hit.y + hit.height * 0.5);
    await expect(tip).toBeVisible();
    await page.mouse.move(hit.x + hit.width * 0.4, hit.y - 40);
    await expect(tip).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('Irish counts are a separate toggle', async ({ page }) => {
    await routeWords(page);
    await page.goto(PAGE);
    await expect(page.locator('#empty')).toBeVisible();
    await page.getByRole('button', { name: 'gaeilge (in Irish)' }).click();
    await expect(page).toHaveURL(/speech=ga/);
    expect(new URL(page.url()).searchParams.get('lang')).toBe(null);
    await expect(page.locator('input[name="speech"][value="ga"]')).toBeChecked();
    await expect(page.locator('#status')).toContainText('(in Irish)');
    await expect(page.locator('#panels svg path.ln').first()).toBeVisible();
    // The same word in the English counts is a different lookup, not the Irish one.
    await page.check('input[name="speech"][value="en"]', { force: true });
    await expect(page).not.toHaveURL(/speech=ga/);
  });

  test('an old ?lang=ga link still opens the Irish counts, at the new address', async ({ page }) => {
    await routeWords(page);
    await page.goto(PAGE + '?q=gaeilge&lang=ga');
    await expect(page.locator('input[name="speech"][value="ga"]')).toBeChecked();
    await expect(page.locator('#status')).toContainText('(in Irish)');
    await expect(page).toHaveURL(/[?&]speech=ga/);
    const url = new URL(page.url());
    expect(url.searchParams.get('lang')).toBe(null);
    expect(url.searchParams.get('q')).toBe('gaeilge');
    // The interface stays English: the old link never switched it.
    expect(await page.evaluate(() => Boolean(document.querySelector('script[data-i18n-runtime]')))).toBe(false);
  });

  test('says why a term is missing, and offers a retry when loading fails', async ({ page }) => {
    await routeWords(page, { fail: /^terms\/en\/2\// });
    await page.goto(PAGE + '?q=housing,zzqxv,a+long+phrase+here,home+rule');
    const warn = page.locator('#notices .cg-notice--warning');
    await expect(warn).toContainText('“zzqxv”');
    await expect(warn).toContainText('only single words and two-word phrases');
    await expect(page.locator('#notices .cg-notice--danger')).toContainText('home rule');
    await expect(page.locator('#notices .cg-notice--danger button')).toHaveText('Try again');
    // The term that did load is still charted.
    await expect(page.locator('#panels .legend, #panels svg').first()).toBeVisible();
  });

  test('suggests terms as you type', async ({ page }) => {
    await routeWords(page);
    await page.goto(PAGE);
    await page.locator('#q').pressSequentially('hous');
    const option = page.locator('#suggest [role="option"]', { hasText: 'housing' }).first();
    await expect(option).toBeVisible();
    await expect(page.locator('#q')).toHaveAttribute('aria-expanded', 'true');
    // The first option is the most used term with that prefix; arrow keys move through them.
    const first = await page.locator('#suggest [role="option"]').first().locator('span').first().textContent();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#q')).toHaveAttribute('aria-activedescendant', 'sug-0');
    await page.keyboard.press('Enter');
    await expect(page.locator('#q')).toHaveValue(first);
    await page.locator('#q').fill('partition, housin');
    await page.locator('#q').press('g');
    await page.locator('#suggest [role="option"]', { hasText: 'housing' }).first().click();
    await expect(page.locator('#q')).toHaveValue('partition, housing');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/q=partition,housing/);
  });

  test('a chamber\'s word counts: its own address, the chamber chosen, others to add', async ({ page }) => {
    await routeWords(page);
    await page.goto('/lawmakers/ni-assembly/words?q=housing');
    await expect(page.locator('h1')).toHaveText('Words in the Northern Ireland Assembly');
    await expect(page).toHaveTitle(/^Words in the Northern Ireland Assembly – Lawmakers – Civgraph$/);
    await expect(page.locator('.lm-crumbs')).toContainText('Northern Ireland Assembly');
    await expect(page.locator('#panels svg path.ln').first()).toBeVisible();
    await expect(page.locator('#b-nia')).toBeChecked();
    await expect(page.locator('#b-dail')).not.toBeChecked();
    // The chamber is the address's default: nothing about it is written.
    await page.selectOption('#split', 'party');
    await expect(page).toHaveURL(/\/lawmakers\/ni-assembly\/words\?q=housing&split=party$/);
    await expect(page.locator('#pb')).toHaveValue('nia');
    await expect(page.locator('#panels .legend')).toContainText('Democratic Unionist Party');
    // Another chamber added to compare is.
    await page.selectOption('#split', 'none');
    await page.check('#b-dail', { force: true });
    await expect(page).toHaveURL(/[?&]b=dail,nia/);
    // Every chamber's counts are a link away.
    await page.locator('a', { hasText: 'Word counts for every chamber' }).click();
    await expect(page).toHaveURL(/\/lawmakers\/words$/);
    await expect(page.locator('h1')).toHaveText('Words in parliament');
    await expect(page.locator('#bodyChips input:checked')).toHaveCount(5);
  });

  test('a chamber page\'s words form opens its word counts; Stormont has none', async ({ page }) => {
    await routeWords(page);
    await page.route('**/_api/**', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not mocked"}' }));
    await page.goto('/lawmakers/dail/');
    await page.fill('#lm-words-q', 'partition');
    await page.locator('[data-lm-words] button').click();
    await expect(page).toHaveURL(/\/lawmakers\/dail\/words\?q=partition$/);
    await expect(page.locator('#status')).toContainText('partition');
    await expect(page.locator('#panels svg path.ln').first()).toBeVisible();
    // Back to the chamber page, and forward again to the same chart.
    await page.goBack();
    await expect(page.locator('h1')).toHaveText('Dáil Éireann');
    await page.goForward();
    await expect(page.locator('#panels svg path.ln').first()).toBeVisible();
    await page.goto('/lawmakers/stormont/words');
    await expect(page.locator('h1')).toHaveText('Not found');
  });

  // An old link: site/_redirects answers /apps/words/ with a 301 to /lawmakers/words, and Pages
  // keeps the query. The test server applies only the file's 200 rewrites, so here the 301 is
  // answered from the rule in the file itself (words-redirect.test.mjs checks the rules as Pages
  // applies them).
  async function routeOldAddress(page) {
    const rule = fs.readFileSync(path.join(__dirname, '..', '..', 'site', '_redirects'), 'utf8').split('\n')
      .map((l) => l.split('#')[0].trim().split(/\s+/)).find((p) => p.length === 3 && p[0] === '/apps/words/');
    expect(rule && rule[2]).toBe('301');
    await page.route((url) => url.pathname === '/apps/words/' || url.pathname === '/apps/words', (route) => {
      const u = new URL(route.request().url());
      return route.fulfill({ status: 301, headers: { location: rule[1] + u.search } });
    });
  }

  for (const [old, check] of [
    ['/apps/words/?b=dail&q=partition', async (page) => {
      await expect(page.locator('#b-dail')).toBeChecked();
      await expect(page.locator('#bodyChips input:checked')).toHaveCount(1);
      await expect(page.locator('#panels .legend li, #panels svg').first()).toBeVisible();
    }],
    ['/apps/words/?q=housing,partition&split=party&pb=nia&sm=2', async (page) => {
      await expect(page.locator('#split')).toHaveValue('party');
      await expect(page.locator('#pb')).toHaveValue('nia');
      await expect(page.locator('#sm')).toHaveValue('2');
      await expect(page.locator('#panels .legend').first()).toContainText('Democratic Unionist Party');
    }],
    ['/apps/words/?q=gaeilge&lang=ga', async (page) => {
      await expect(page.locator('input[name="speech"][value="ga"]')).toBeChecked();
      await expect(page.locator('#status')).toContainText('(in Irish)');
    }],
  ]) {
    test(`an old link opens the same chart in Lawmakers: ${old}`, async ({ page }) => {
      await routeWords(page);
      await routeOldAddress(page);
      await page.goto(old);
      const search = new URL(old, 'https://civgraph.net').search;
      // The chart's own address: /lawmakers/words with the old query, read the same (the view writes
      // it back in its own order, and an old ?lang=ga as ?speech=ga).
      await expect(page).toHaveURL(/\/lawmakers\/words\?/);
      const now = new URL(page.url()).searchParams;
      const was = new URL(old, 'https://civgraph.net').searchParams;
      expect(now.get('q')).toBe(was.get('q'));
      for (const k of ['b', 'split', 'pb', 'sm']) expect(now.get(k)).toBe(was.get(k));
      await expect(page.locator('h1')).toHaveText('Words in parliament');
      await check(page);
    });
  }

  test('fits a phone screen', async ({ page }) => {
    await routeWords(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(PAGE + '?q=housing,partition');
    await expect(page.locator('#panels svg')).toBeVisible();
    await expect(page.locator('#speakers tbody tr').first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  // The interface language preview (site/assets/i18n/i18n.js): the flag a browser sets when the
  // phrase is typed, and Irish chosen. The keys are data/i18n/strings/words.txt (drafts).
  const irishPreview = async (page) => page.addInitScript(() => {
    try { localStorage.setItem('civgraph.langPreview', '1'); localStorage.setItem('civgraph.lang', 'ga'); } catch (e) { /* */ }
  });

  test('English without the preview: no language runtime, the page as written', async ({ page }) => {
    await routeWords(page);
    await page.goto(PAGE + '?q=housing');
    await expect(page.locator('#panels svg')).toBeVisible();
    await expect(page.locator('h1')).toHaveText('Words in parliament');
    await expect(page.locator('#chartHeading')).toHaveText('Uses per million words, by year');
    expect(await page.evaluate(() => Boolean(document.querySelector('script[data-i18n-runtime]')))).toBe(false);
    await expect(page.locator('#panels svg').first()).toHaveAttribute('aria-label', /^Uses per million words, \d{4} to \d{4}\. housing, highest /);
  });

  for (const width of [1280, 375]) {
    test(`the Irish preview translates the interface and leaves the data (${width}px)`, async ({ page }) => {
      await routeWords(page);
      await irishPreview(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(PAGE + '?q=housing,partition&split=party');
      await expect(page.locator('html')).toHaveAttribute('lang', 'ga');
      await expect(page.locator('h1')).toHaveText('Focail sa pharlaimint');
      await expect(page.locator('#chartHeading')).toHaveText('Úsáidí in aghaidh an mhilliúin focal, de réir bliana');
      await expect(page.locator('label[for="sm"]')).toHaveText('Slíomadh');
      await expect(page.locator('#status')).toContainText('“housing”:');
      await expect(page.locator('#status')).toContainText('úsáid');
      // The charts: the HTML around them, and the SVG's summary, which the page translates itself.
      const panel = page.locator('#panels figure').first();
      await expect(panel.locator('.unit')).toHaveText('úsáidí in aghaidh an mhilliúin focal');
      await expect(panel.locator('svg')).toHaveAttribute('aria-label', /^housing — Dáil: úsáidí in aghaidh an mhilliúin focal, \d{4} go \d{4}\. /);
      await expect(page.locator('#chartIntro')).toContainText('Cairt amháin in aghaidh an téarma');
      await expect(panel.locator('summary')).toHaveText('Tábla na bhfigiúirí breactha');
      // The tables: headings in Irish, people and parties as they are.
      await expect(page.locator('#speakers thead')).toContainText('Cainteoir');
      await expect(page.locator('#parties thead')).toContainText('Sciar na n-úsáidí');
      await expect(page.locator('#parties a[href="/browse/#/parties/fianna-fail"]')).toHaveText('Fianna Fáil');
      await expect(page.locator('#parties a[href="/browse/#/parties/fianna-fail"]')).toHaveAttribute('translate', 'no');
      // ?lang= is the interface language only: the Irish interface leaves the counts English.
      await expect(page.locator('input[name="speech"][value="en"]')).toBeChecked();
      expect(new URL(page.url()).searchParams.get('speech')).toBe(null);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }

  test('with the Irish preview, ?lang=ga is the interface language only, and stays in the address', async ({ page }) => {
    await routeWords(page);
    await irishPreview(page);
    await page.goto(PAGE + '?q=housing&lang=ga');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ga');
    await expect(page.locator('#panels svg').first()).toBeVisible();
    await expect(page.locator('input[name="speech"][value="en"]')).toBeChecked();
    await page.check('input[name="speech"][value="ga"]', { force: true });
    await expect(page).toHaveURL(/speech=ga/);
    expect(new URL(page.url()).searchParams.get('lang')).toBe('ga');
  });

  for (const theme of ['light', 'dark']) {
    test(`no serious accessibility failures (${theme})`, async ({ page }) => {
      const AxeBuilder = require('@axe-core/playwright').default;
      await routeWords(page);
      await page.addInitScript((t) => { try { localStorage.setItem('theme', t); } catch (e) { /* */ } }, theme);
      for (const q of ['', '?q=housing,partition&split=party']) {
        await page.goto(PAGE + q);
        if (q) await expect(page.locator('#speakers tbody tr').first()).toBeVisible();
        else await expect(page.locator('#empty')).toBeVisible();
        const res = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
        const bad = res.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
        expect(bad.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
      }
    });
  }
});
