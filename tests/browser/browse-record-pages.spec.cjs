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
const { readFileSync } = require('node:fs');
const path = require('node:path');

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
  await page.goto(`${BASE}/pages/about.html#licence`, { timeout: 120_000 });
  await expect(page.locator('#rights-linked-only')).toHaveText('Linked to, not a source of facts');
  const list = page.locator('#rights-linked-only ~ ul.sources-list').first();
  await expect(list).toContainText('Irish Election Literature');
  await expect(page.locator('#rights-used-with-credit ~ ul.sources-list').first()).not.toContainText('Irish Election Literature');
});

// The European elections in Northern Ireland have no results text, but may have a Context section
// (owner, 23 December 2026): a person's text, quotations, or both. The page's real Function answers
// here over the records build with a fixture text and quotation on the election's card.
test('a European election page shows a Context text and its author, and no heading without one', async ({ page }) => {
  const slug = 'european-parliament-2019-05-23';
  const url = `${BASE}/browse/elections/${slug}`;
  await page.goto(url, { waitUntil: 'load', timeout: 120_000 });
  await expect(page.locator('main h1')).toContainText('2019 European election in Northern Ireland');
  const written = ['election-contexts', 'election-context-quotations'].some((file) => 'european-parliament__2019-05-23' in require(`../../data/catalogue/${file}.json`).elections);
  await expect(page.locator('#context')).toHaveCount(written ? 1 : 0);

  const { openSqlite } = await import('@civgraph/storage/node');
  const { toD1 } = await import('@civgraph/storage/store.js');
  const { RECORDS_DB } = await import('@civgraph/loader/paths.mjs');
  const { browsePageHandler } = await import('@civgraph/api/pages/browse-page.js');
  const store = openSqlite(RECORDS_DB, { readOnly: true });
  const quotation = { source: 'wikipedia', text: 'A quoted sentence.', by: 'Wikipedia contributors', work: 'An article', revision: 7, url: 'https://en.wikipedia.org/w/index.php?title=An_article&oldid=7', licence: { name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/' } };
  const context = { text: ['A fixture paragraph.', 'And a second.'], by: 'Scott Moore', quotations: [quotation] };
  const withContext = Object.assign(Object.create(store), {
    async first(sql, params) {
      const row = await store.first(sql, params);
      if (!row?.card || !(params || []).includes(slug)) return row;
      return { ...row, card: JSON.stringify({ ...JSON.parse(row.card), context }) };
    },
  });
  await page.route(url, async (route) => {
    const answer = await browsePageHandler('elections')({ request: new Request(url), env: { ELECTIONS_DB: toD1(withContext) }, params: {}, waitUntil: () => {} });
    await route.fulfill({ status: answer.status, headers: Object.fromEntries(answer.headers), body: await answer.text() });
  });
  await page.reload({ waitUntil: 'load' });
  const section = page.locator('#context');
  await expect(section.locator('h2')).toContainText('Context');
  await expect(section).toContainText('By Scott Moore');
  await expect(section.locator('blockquote p')).toHaveText([...context.text, quotation.text]);
  await expect(section.locator('.cg-quotation__source')).toHaveText('Wikipedia, “An article”, revision 7. CC BY-SA 4.0');
  await expect(section.locator('a[rel~="license"]')).toHaveAttribute('href', quotation.licence.url);
  await expect(page.locator('#description')).toHaveCount(0);
  await expect(page.locator('#result')).toHaveCount(1);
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
  for (const [url, key] of [['/browse/persons/gerry-adams-27771', 'career'], ['/browse/parties/sinn-fein', 'elections'], ['/browse/elections/dail-eireann-2016-02-26', 'result']]) {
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
        // ('articles', an election's agreeing academic articles, folded by design since w64-papers: the
        // owner's yes of 23 Dec 2026 to the stage-6 citations; packages/ui/src/templates/records/literature.js)
        for (const s of state.filter((x) => !x.open)) expect(['results-by-election', 'votes', 'counts', 'keywords', 'cite', 'articles'], `${url} #${s.id}`).toContain(s.id);
      }
      await context.close();
    }
  }
});

// Owner, 15 and 16 Dec 2026: where the page has one column (a phone held either way, a tablet:
// under 960 px) the photo and the key dates come first, then the elections, then the other facts;
// a wider screen keeps the whole infobox, beside the sections. The elements move, so the order
// read and tabbed to is the order seen.
const NARROW_ORDER = [
  { url: '/browse/persons/john-hume-58368', lead: 'career', key: ['Born', 'Died'], photo: true, jump: true, firstRow: 700 },
  { url: '/browse/persons/tom-french-99076', lead: 'career', key: ['Died'], photo: true, jump: true, firstRow: 700 },
  // a photo and no dates: his list is taller than the screen at every width here, so the link shows
  { url: '/browse/persons/claud-hamilton-123765', lead: 'career', key: [], photo: true, jump: true, firstRow: 640 },
  { url: '/browse/persons/a-adair-143965', lead: 'career', key: [], photo: false, jump: true, firstRow: 500 },
  { url: '/browse/persons/tommy-herron-28030', lead: 'career', key: ['Died'], photo: false, jump: false, firstRow: 500 },
  { url: '/browse/parties/sdlp', lead: 'elections', key: ['Founded'], photo: false, jump: true, firstRow: 530 },
  { url: '/browse/parties/ni21', lead: 'elections', key: ['Founded', 'Dissolved'], photo: false, jump: false, firstRow: 420 },
  { url: '/browse/persons/w-b-yeats-900138', lead: null, key: ['Born', 'Died'], photo: true, jump: false, firstRow: null },
];

/** What a record page shows of its infobox, its leading section and its facts, in document order. */
const readOrder = (page) => page.evaluate(() => {
  const seen = (e) => e.getClientRects().length > 0;
  const top = (e) => e.getBoundingClientRect().top + window.scrollY;
  const blocks = [...document.querySelectorAll('.cg-record__grid > .cg-infobox, .cg-record__more, .cg-record__main > *')].filter(seen);
  const labels = (box) => (box && seen(box) ? [...box.querySelectorAll(':scope > dl > dt')].map((e) => e.textContent) : []);
  const row = document.querySelector('#career tbody tr, #elections tbody tr');
  return {
    blocks: blocks.map((e) => e.id || e.className),
    tops: blocks.map(top),
    head: labels(document.querySelector('.cg-record__grid > .cg-infobox')),
    facts: labels(document.querySelector('#more-facts')),
    photos: [...document.querySelectorAll('.cg-portrait')].map((e) => !!e.closest('.cg-record__grid > .cg-infobox') && !!e.querySelector('img') && !!e.querySelector('.cg-portrait__credit a')),
    firstRow: row ? Math.round(top(row)) : null,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
});

test('in one column the photo and key dates lead, then the elections, then the other facts; from 960 px the infobox is whole', async ({ browser }) => {
  for (const { url, lead, key, photo, jump, firstRow } of NARROW_ORDER) {
    /** @type {string[]} the server's own order, which a wide screen keeps */
    let labels = [];
    for (const width of [1280, 960, 959, 768, 601, 375, 320]) {
      const at = `${url} at ${width}px`;
      const context = await browser.newContext({ viewport: { width, height: 812 } });
      const page = await context.newPage();
      await page.goto(`${BASE}${url}`, { waitUntil: 'load', timeout: 120_000 });
      const order = await readOrder(page);
      expect(order.overflow, at).toBeLessThanOrEqual(1);
      expect(order.photos, at).toEqual(photo ? [true] : []);
      if (width === 1280) labels = order.head;
      if (width >= 960 || !lead) {
        expect(order.head, at).toEqual(labels);
        expect(order.facts, at).toEqual([]);
        expect(order.blocks[0], at).toBe('cg-infobox');
        expect(order.blocks, at).not.toContain('cg-record__more');
      } else {
        expect(order.head, at).toEqual(key);
        // every other fact, once, in its own order, below the elections
        expect(order.facts, at).toEqual(labels.filter((l) => !key.includes(l)));
        const top = [...(key.length || photo ? ['cg-infobox'] : []), ...(jump ? ['cg-record__more'] : []), lead, 'more-facts'];
        if (width > 320) expect(order.blocks.slice(0, top.length), at).toEqual(top);
        // the document's order is the order down the screen
        expect([...order.tops].sort((a, b) => a - b), at).toEqual(order.tops);
        if (width > 320) expect(order.firstRow, at).toBeLessThanOrEqual(firstRow);
      }
      await context.close();
    }
  }
});

test('the order follows a screen widened to two columns and back, keeps the focus, and needs no script to be whole', async ({ browser }) => {
  const url = `${BASE}/browse/parties/sdlp`;
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'load', timeout: 120_000 });
  const phone = await readOrder(page);
  // The link above a long list goes to the facts, clear of the sticky header.
  await page.locator('.cg-record__more a').click();
  const clear = await page.evaluate(() => document.querySelector('#more-facts').getBoundingClientRect().top - document.querySelector('header').getBoundingClientRect().bottom);
  expect(clear).toBeGreaterThanOrEqual(0);
  expect(clear).toBeLessThan(40);
  await page.locator('#more-facts a').first().focus();
  await page.setViewportSize({ width: 1280, height: 812 });
  await expect(page.locator('#more-facts')).toBeHidden();
  const wide = await readOrder(page);
  expect(await page.evaluate(() => !!document.activeElement?.closest('.cg-record__grid > .cg-infobox'))).toBe(true);
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.locator('#more-facts')).toBeVisible();
  expect((await readOrder(page)).blocks).toEqual(phone.blocks);
  // On paper the infobox is whole, as before; back on the screen, the phone's order.
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#more-facts')).toBeHidden();
  expect((await readOrder(page)).head).toEqual(wide.head);
  await page.emulateMedia({ media: 'screen' });
  await expect(page.locator('#more-facts')).toBeVisible();
  expect((await readOrder(page)).blocks).toEqual(phone.blocks);
  await context.close();
  const still = await browser.newContext({ viewport: { width: 375, height: 812 }, javaScriptEnabled: false });
  const plain = await still.newPage();
  await plain.goto(url, { timeout: 120_000 });
  expect(await plain.locator('.cg-record__grid > .cg-infobox > dl > dt').allTextContents()).toEqual(wide.head);
  await expect(plain.locator('#more-facts')).toBeHidden();
  await expect(plain.locator('.cg-record__more')).toBeHidden();
  const ids = await plain.locator('.cg-record__main > details').evaluateAll((all) => all.map((e) => e.id));
  expect(wide.blocks.slice(1)).toEqual(ids);
  await still.close();
});

// Owner, 16 Dec 2026: a source mark such as [1], the "More facts" link, or an address that names a
// section or a reference, stops clear of the sticky header, whatever the header's height.
test('what a link in the page goes to is never under the sticky header', async ({ page }) => {
  test.setTimeout(240_000);
  const under = (id) => page.evaluate((target) => document.getElementById(target).getBoundingClientRect().top - document.querySelector('header').getBoundingClientRect().bottom, id);
  for (const url of ['/browse/persons/john-hume-58368', '/browse/parties/sdlp', '/browse/offices/sinn-fein-president', '/browse/elections/dail-eireann-2016-02-26', '/browse/maps/pc-2008']) {
    for (const width of [320, 375, 600, 768, 959, 1280]) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto(`${BASE}${url}`, { timeout: 120_000 });
      const found = await page.evaluate(async () => {
        const marks = [...new Map([...document.querySelectorAll('.cg-record a[href^="#"]')].filter((a) => !a.closest('[hidden]')).map((a) => [a.hash.slice(1), a])).values()];
        // the first, the last and some between
        const some = marks.filter((_, i) => i % Math.ceil(marks.length / 8) === 0 || i === marks.length - 1);
        const out = [];
        for (const mark of some) {
          window.scrollTo({ top: 0, behavior: 'instant' });
          mark.click();
          await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
          out.push({ id: mark.hash, clear: document.getElementById(mark.hash.slice(1)).getBoundingClientRect().top - document.querySelector('header').getBoundingClientRect().bottom });
        }
        return out;
      });
      expect(found.length, `${url} at ${width}px has marks`).toBeGreaterThan(0);
      expect(found.filter(({ clear }) => clear < 0), `${url} at ${width}px`).toEqual([]);
    }
  }
  // Opened at the address itself: a reference and a section.
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 700 });
    for (const id of ['ref-3', 'career']) {
      await page.goto('about:blank');
      await page.goto(`${BASE}/browse/persons/john-hume-58368#${id}`, { waitUntil: 'load', timeout: 120_000 });
      await expect.poll(() => under(id), { message: `#${id} at ${width}px` }).toBeGreaterThanOrEqual(0);
      expect(await page.evaluate(() => window.scrollY), `#${id} at ${width}px`).toBeGreaterThan(0);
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

// A date's source opens from its own title (its address was printed in full until 29 Dec 2026, and Tom
// French's page ran 137 px over on a phone). The longest address of reference-dates.json, and
// the one with the longest piece between hyphens, where a browser would break it by itself.
test('a long source address is the link under its title, fits a phone, and ordinary words stay whole', async ({ page }) => {
  /** @type {{ people: Record<string, { url?: string }> }} */
  const { people } = JSON.parse(readFileSync(path.join(__dirname, '../../data/elections/persons/reference-dates.json'), 'utf8'));
  const cited = Object.entries(people).map(([id, { url = '' }]) => ({ id, url, piece: Math.max(...url.split('-').map((s) => s.length)) }));
  const longest = cited.reduce((a, b) => (b.url.length > a.url.length ? b : a));
  const unbroken = cited.reduce((a, b) => (b.piece > a.piece ? b : a));
  for (const { id, url } of [longest, unbroken]) {
    for (const width of [375, 320]) {
      const at = `person ${id} at ${width}px`;
      await page.setViewportSize({ width, height: 812 });
      await page.goto(`${BASE}/browse/persons/${id}`, { waitUntil: 'load', timeout: 120_000 });
      const opens = page.locator(`.cg-citations li a[href="${url}"]`).first();
      await expect(opens, at).toBeVisible();
      await expect(page.locator('.cg-citations li', { hasText: url }), `${at}: the address is not text`).toHaveCount(0);
      // its accessible name is the source's title
      expect((await opens.textContent())?.trim().length, at).toBeGreaterThan(5);
      // an address a citation prints as text breaks too
      await opens.evaluate((a, text) => { a.closest('li')?.append(` ${text}`); }, url);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), at).toBeLessThanOrEqual(1);
      const split = await page.locator('.cg-citations li').evaluateAll((items) => items.flatMap((li) => {
        const out = [];
        const texts = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
        for (let node = texts.nextNode(); node; node = texts.nextNode()) {
          for (const word of (node.textContent || '').matchAll(/\S+/g)) {
            // an address, or words a slash or an underline joins, may break
            if (/[/_]/.test(word[0])) continue;
            for (const part of word[0].matchAll(/[\p{L}\p{N}’']+/gu)) {
              const range = document.createRange();
              const start = word.index + part.index;
              range.setStart(node, start);
              range.setEnd(node, start + part[0].length);
              if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) out.push(part[0]);
            }
          }
        }
        return out;
      }));
      expect(split, `${at}: words broken in the middle`).toEqual([]);
    }
  }
});
