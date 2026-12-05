// The sitemaps' <lastmod> (owner approved 3 Dec 2026; launch audit finding 17): every URL dated,
// the same inputs giving the same sitemaps on any day, and one changed record moving only its own
// date. The pure ledger rules (scripts/build/sitemap-lastmod.mjs), then build-sitemap.mjs run end to
// end on a small records build and Browse index in a temporary folder (--out-root, --data-root).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase, TableWriter } from '@civgraph/loader/db.mjs';
import { FINGERPRINT_SOURCES, fingerprintOf } from '@civgraph/loader/record-fingerprints.mjs';
import { PAGE_TYPE_IDS } from '@civgraph/ui/page-types.mjs';
import { dateGroup, formatLedger, isCalendarDay, latestDate, latestProniLoad, pageFingerprint, parseLedger } from '../../scripts/build/sitemap-lastmod.mjs';
import { TOP_LEVEL_PAGES, groupOfPath, pageSource, proniEntries } from '../../scripts/build/build-sitemap.mjs';
import { addLoad } from '../../scripts/records/proni/record-load.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// ------------------------------------------------------------------ the pure rules

const SITE = 'https://civgraph.net';
const ledgerOf = (/** @type {[string, string, string][]} */ rows) => new Map(rows.map(([p, fingerprint, date]) => [p, { fingerprint, date }]));

test('an unchanged fingerprint keeps its date; a changed one or a new URL takes today', () => {
  const ledger = ledgerOf([['/browse/persons/a', 'aaa', '2026-01-01'], ['/browse/persons/b', 'bbb', '2026-02-02']]);
  const { dated, lines } = dateGroup([
    { loc: `${SITE}/browse/persons/a`, fingerprint: 'aaa', firstDate: '2020-01-01' },
    { loc: `${SITE}/browse/persons/b`, fingerprint: 'CHANGED', firstDate: '2020-01-01' },
    { loc: `${SITE}/browse/persons/c`, fingerprint: 'ccc', firstDate: '2020-01-01' },
  ], ledger, '2026-12-04');
  assert.deepEqual(dated.map((d) => d.lastmod), ['2026-01-01', '2026-12-04', '2026-12-04']);
  assert.deepEqual(lines.get('/browse/persons/b'), { fingerprint: 'CHANGED', date: '2026-12-04' });
});

test('the first time a group is dated, each URL takes its real first date (never later than today)', () => {
  const { dated } = dateGroup([
    { loc: `${SITE}/browse/register-interests/r`, fingerprint: 'x', firstDate: '2012-10-10' },
    { loc: `${SITE}/browse/register-interests/s`, fingerprint: 'y', firstDate: null },
    { loc: `${SITE}/browse/register-interests/t`, fingerprint: 'z', firstDate: '2099-01-01' },
    { loc: `${SITE}/browse/register-interests/u`, fingerprint: 'w', firstDate: '2012-02-30' },
  ], new Map(), '2026-12-04');
  assert.deepEqual(dated.map((d) => d.lastmod), ['2012-10-10', '2026-12-04', '2026-12-04', '2026-12-04']);
});

test('the ledger round-trips, sorted, and ignores malformed lines', () => {
  const ledger = ledgerOf([['/b', 'f2', '2026-01-02'], ['/a', 'f1', '2026-01-01']]);
  const text = formatLedger(ledger);
  assert.ok(text.indexOf('/a\t') < text.indexOf('/b\t'));
  assert.deepEqual(parseLedger(text), ledger);
  assert.equal(parseLedger(`${text}/c\tf3\tnot-a-date\n/d\n`).size, 2);
});

test('a sitemap index entry carries its latest date', () => {
  assert.equal(latestDate(['2026-01-01', null, '2026-03-01', 'junk', '2025-12-31']), '2026-03-01');
  assert.equal(latestDate([]), null);
});

// The PRONI roots (owner approved 4 Dec 2026): dated by the catalogue's latest load, not the build day.
test('a changed URL takes its changedDate when it has one (never later than today)', () => {
  const ledger = ledgerOf([['/proni/A', 'load-2026-07-04', '2026-07-04'], ['/proni/B', 'load-2026-07-04', '2026-07-04']]);
  const { dated } = dateGroup([
    { loc: `${SITE}/proni/A`, fingerprint: 'load-2027-03-01', firstDate: '2027-03-01', changedDate: '2027-03-01' },
    { loc: `${SITE}/proni/B`, fingerprint: 'load-2099-01-01', firstDate: '2099-01-01', changedDate: '2099-01-01' },
    { loc: `${SITE}/proni/C`, fingerprint: 'load-2027-03-01', firstDate: '2027-03-01', changedDate: '2027-03-01' },
  ], ledger, '2027-03-05');
  assert.deepEqual(dated.map((d) => d.lastmod), ['2027-03-01', '2027-03-05', '2027-03-01']);
});

test('the PRONI roots are dated by the latest recorded load, and stay undated without one', () => {
  const doc = { loads: [{ date: '2026-07-04', what: 'a' }, { date: '2027-03-01', what: 'b' }, { date: 'junk', what: 'c' }] };
  assert.equal(latestProniLoad(doc), '2027-03-01');
  assert.equal(latestProniLoad(null), null);
  assert.equal(latestProniLoad({ loads: 'x' }), null);
  const locs = [`${SITE}/proni/D1`, `${SITE}/proni/A`, `${SITE}/proni/D1`];
  assert.deepEqual(proniEntries(locs, null), [`${SITE}/proni/A`, `${SITE}/proni/D1`]);
  assert.deepEqual(proniEntries(locs, '2027-03-01'), [
    { loc: `${SITE}/proni/A`, fingerprint: 'load-2027-03-01', firstDate: '2027-03-01', changedDate: '2027-03-01' },
    { loc: `${SITE}/proni/D1`, fingerprint: 'load-2027-03-01', firstDate: '2027-03-01', changedDate: '2027-03-01' },
  ]);
  const { dated } = dateGroup(/** @type {any} */ (proniEntries(locs, '2026-07-04')), new Map(), '2026-12-04');
  assert.deepEqual(dated.map((d) => d.lastmod), ['2026-07-04', '2026-07-04']);
});

test('a PRONI load is recorded once, in order, with what was loaded', () => {
  const doc = { schemaVersion: 1, description: 'd', loads: [{ date: '2026-07-04', rows: 1538177, what: 'first' }] };
  const next = addLoad(doc, { date: '2027-03-01', rows: 1600000, what: ' the 2027 crawl ' });
  assert.ok(!(next instanceof Error));
  assert.deepEqual(next.loads.at(-1), { date: '2027-03-01', rows: 1600000, what: 'the 2027 crawl' });
  assert.equal(doc.loads.length, 1, 'the input is not changed');
  assert.deepEqual(/** @type {any} */ (addLoad(doc, { date: '2027-03-01', rows: null, what: 'x' })).loads.at(-1), { date: '2027-03-01', what: 'x' });
  for (const bad of [
    { date: '2026-07-04', what: 'same day' },
    { date: '2026-01-01', what: 'earlier' },
    { date: '2027-02-30', what: 'no such day' },
    { date: '2027-03-01', what: '  ' },
    { date: '2027-03-01', rows: -5, what: 'x' },
    { date: '2027-03-01', rows: 1.5, what: 'x' },
  ]) assert.ok(addLoad(doc, bad) instanceof Error, JSON.stringify(bad));
});

test('a page fingerprint ignores cache tokens, scripts, styles and line ends, not text', () => {
  const page = '<html><head><link rel="stylesheet" href="/a.css?v=111"><style>a{}</style></head>\n<body><p>Hello</p><img src="/i.png?v=abc"><script>x()</script></body></html>';
  const restamped = page.replace('?v=111', '?v=222').replace('?v=abc', '?v=def').replace('x()', 'y()').replace('a{}', 'b{}').replace(/\n/g, '\r\n');
  assert.equal(pageFingerprint(restamped), pageFingerprint(page));
  assert.notEqual(pageFingerprint(page.replace('Hello', 'Hello, world')), pageFingerprint(page));
});

test('every page type is fingerprinted, every top-level page has a source file, and every ledger path has a group', () => {
  assert.deepEqual(Object.keys(FINGERPRINT_SOURCES).sort(), [...PAGE_TYPE_IDS].sort());
  for (const page of TOP_LEVEL_PAGES) {
    assert.ok(readFileSync(path.join(ROOT, pageSource(page)), 'utf8').length > 0, `${page}: ${pageSource(page)}`);
    assert.equal(groupOfPath(page), 'pages', page);
  }
  assert.equal(groupOfPath('/browse/persons/a-1'), 'browse-persons');
  assert.equal(groupOfPath('/browse/places/'), 'browse-places');
  assert.equal(groupOfPath('/proni/D/1'), 'proni');
  assert.equal(fingerprintOf(['']).length, 12);
});

// ------------------------------------------------------------------ end to end

/** Every <url> of a sitemap: loc -> lastmod (null when it has none). */
function urlDates(/** @type {string} */ xml) {
  /** @type {Map<string, string | null>} */
  const out = new Map();
  for (const m of xml.matchAll(/<url><loc>([^<]*)<\/loc>(?:<lastmod>([^<]*)<\/lastmod>)?<\/url>/g)) out.set(/** @type {string} */ (m[1]), m[2] ?? null);
  return out;
}

/** The URLs without a valid <lastmod>: what "lastmod on every URL" checks. */
const undated = (/** @type {string} */ xml) => [...urlDates(xml)].filter(([, d]) => !isCalendarDay(d)).map(([loc]) => loc);

/** The URLs whose date differs between two versions of a sitemap. */
const moved = (/** @type {string} */ a, /** @type {string} */ b) => {
  const before = urlDates(a);
  return [...urlDates(b)].filter(([loc, d]) => before.get(loc) !== d).map(([loc]) => loc);
};

const PERSONS = [
  { slug: 'ada-1', id: '1', title: 'Ada' },
  { slug: 'bob-2', id: '2', title: 'Bob' },
  { slug: 'cy-3', id: '3', title: 'Cy' },
];

/**
 * A records build of three persons and two places, the given card for Bob.
 * @param {string} file
 * @param {string} bobCard
 * @param {string | null} commit  the dataset's git_commit
 * @param {number} [ordShift]  added to every sort key (as the stable-order pass may rewrite them)
 */
function writeRecords(file, bobCard, commit, ordShift = 0, votesFrom = 'built') {
  const db = createDatabase(file);
  const cards = new TableWriter(db, 'person_cards');
  PERSONS.forEach((p, ord) => cards.add({ slug: p.slug, id: p.id, title: p.title, ord: ord + ordShift, card: p.slug === 'bob-2' ? bobCard : JSON.stringify(p) }));
  const places = new TableWriter(db, 'browse_entities');
  ['armagh', 'belfast'].forEach((slug, ord) => places.add({ type: 'places', slug, title: slug, ord: ord + ordShift, card: '{}', detail: '{}' }));
  if (commit) db.prepare('INSERT OR REPLACE INTO dataset (key, value) VALUES (?, ?)').run('git_commit', commit);
  db.prepare('INSERT OR REPLACE INTO dataset (key, value) VALUES (?, ?)').run('votes_from', votesFrom);
  db.close();
}

test('build-sitemap dates every URL, writes the same sitemaps from the same inputs on another day, and moves only a changed record', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sitemap-lastmod-'));
  try {
    const dbFile = path.join(dir, 'records.sqlite');
    mkdirSync(path.join(dir, 'data', 'browse'), { recursive: true });
    writeFileSync(path.join(dir, 'data', 'browse', 'persons.json'), JSON.stringify({ items: PERSONS }));
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
    const headDate = execFileSync('git', ['log', '-1', '--format=%cs', head], { cwd: ROOT, encoding: 'utf8' }).trim();
    writeRecords(dbFile, JSON.stringify(PERSONS[1]), head);

    const run = (/** @type {string} */ today, /** @type {string[]} */ extra = []) => spawnSync(process.execPath,
      ['scripts/build/build-sitemap.mjs', '--out-root', dir, '--data-root', dir, '--today', today, ...extra],
      { cwd: ROOT, encoding: 'utf8', env: { ...process.env, CIVGRAPH_RECORDS_DB: dbFile } });
    const sitemaps = () => Object.fromEntries(['sitemap.xml', ...readdirSync(path.join(dir, 'site', 'sitemaps')).map((f) => `sitemaps/${f}`)]
      .map((f) => [f, readFileSync(path.join(dir, 'site', f), 'utf8')]));
    const ledger = () => readFileSync(path.join(dir, 'data', 'database', 'sitemap-lastmod.tsv'), 'utf8');

    // First run: every URL dated, records with the commit the build was made from.
    const first = run('2099-01-01');
    assert.equal(first.status, 0, first.stderr);
    const one = sitemaps();
    assert.deepEqual(Object.keys(one).sort(), ['sitemap.xml', 'sitemaps/browse-persons.xml', 'sitemaps/browse-places.xml', 'sitemaps/pages.xml']);
    for (const [file, xml] of Object.entries(one)) if (file !== 'sitemap.xml') assert.deepEqual(undated(xml), [], file);
    assert.equal(urlDates(one['sitemaps/browse-persons.xml'] || '').get(`${SITE}/browse/persons/bob-2`), headDate);
    assert.equal(urlDates(one['sitemaps/browse-places.xml'] || '').size, 3, 'the list page and its two places');
    assert.equal([...(one['sitemap.xml'] || '').matchAll(/<lastmod>/g)].length, 3, 'each sitemap in the index carries its latest date');
    const ledgerOne = ledger();

    // Same inputs, another day: byte for byte the same, and --check agrees.
    assert.equal(run('2099-01-09').status, 0);
    assert.deepEqual(sitemaps(), one);
    assert.equal(ledger(), ledgerOne);
    assert.equal(run('2099-01-09', ['--check']).status, 0);
    // A list position is not content: the sort keys rewritten (a build with another stable-order seed) move nothing.
    writeRecords(dbFile, JSON.stringify(PERSONS[1]), head, 10);
    assert.equal(run('2099-01-09', ['--check']).status, 0);

    // A build without the division dataset (votes_from 'none': a clean checkout, CI, check:clean) cannot
    // fingerprint a person, whose page shows their votes: the persons group keeps its committed file, so
    // --check passes and a build moves nothing there, even with Bob's card changed. The places still date.
    writeRecords(dbFile, JSON.stringify({ ...PERSONS[1], title: 'Robert' }), head, 0, 'none');
    assert.equal(run('2099-01-09', ['--check']).status, 0);
    assert.equal(run('2099-01-09').status, 0);
    assert.deepEqual(sitemaps(), one);
    assert.equal(ledger(), ledgerOne);

    // Bob's card changes: --check now fails, and a build moves Bob's date alone, to the day of the build.
    writeRecords(dbFile, JSON.stringify({ ...PERSONS[1], title: 'Robert' }), head);
    const stale = run('2099-01-09', ['--check']);
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, /browse-persons\.xml: stale/);
    assert.equal(run('2099-01-09').status, 0);
    const two = sitemaps();
    assert.deepEqual(moved(one['sitemaps/browse-persons.xml'] || '', two['sitemaps/browse-persons.xml'] || ''), [`${SITE}/browse/persons/bob-2`]);
    assert.equal(urlDates(two['sitemaps/browse-persons.xml'] || '').get(`${SITE}/browse/persons/bob-2`), '2099-01-09');
    assert.equal(two['sitemaps/browse-places.xml'], one['sitemaps/browse-places.xml']);
    assert.equal(two['sitemaps/pages.xml'], one['sitemaps/pages.xml']);
    assert.match(two['sitemap.xml'] || '', /browse-persons\.xml<\/loc><lastmod>2099-01-09</);

    // Negative controls: the helpers above do catch what they are there to catch.
    // A URL without <lastmod>, or with a bad one, is found ...
    assert.deepEqual(undated('<url><loc>https://x/a</loc></url>\n<url><loc>https://x/b</loc><lastmod>2026-02-30</lastmod></url>'), ['https://x/a', 'https://x/b']);
    // ... and without the ledger (every date re-derived on another day) every record moves, so
    // "only Bob moved" above is a real finding, not a helper that never sees a change.
    rmSync(path.join(dir, 'data', 'database', 'sitemap-lastmod.tsv'));
    writeRecords(dbFile, JSON.stringify({ ...PERSONS[1], title: 'Robert' }), null);
    assert.equal(run('2099-01-20').status, 0);
    assert.equal(moved(two['sitemaps/browse-persons.xml'] || '', sitemaps()['sitemaps/browse-persons.xml'] || '').length, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
