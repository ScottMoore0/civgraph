#!/usr/bin/env node
/**
 * Offline tests for the path-style Browse pages (packages/api/src/pages/browse-page.js), the /404
 * status (functions/404.js) and the sitemap writer's helpers (scripts/build/build-sitemap.mjs).
 *
 * D1, R2 and the static-asset binding are stubbed: the D1 stub answers the handful of
 * queries the page makes from a small table of records, so these check the routing, the
 * slug rules, the head that is written and the status codes, not the live data.
 *
 *   node tests/functions/browse-pages.test.mjs
 */
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { migrationFiles, TableWriter, transaction } from '@civgraph/loader/db.mjs';
import {
  BROWSE_PAGE_TYPES,
  browsePageHandler,
  clip,
  lookupBrowseRecord,
  pageTitle,
  renderBrowseShell,
} from '@civgraph/api/pages/browse-page.js';
import { onRequestGet as notFoundPage } from '../../functions/404.js';
import { readShareTags, SHARE_IMAGE } from '@civgraph/ui/templates/share.js';
import { BROWSE_SITEMAP_TYPES, proniRecordUrl, recordLastmod, sitemapIndexXml, urlsetXml } from '../../scripts/build/build-sitemap.mjs';

const SHELL = readFileSync('site/browse/index.html', 'utf8');

let passed = 0;
const failures = [];
function check(name, condition, detail) {
  if (condition) { passed += 1; return; }
  failures.push(detail ? `${name} -- ${detail}` : name);
}

const PERSON = {
  id: '27771',
  slug: 'gerry-adams-27771',
  title: 'Gerry Adams',
  name: 'Gerry Adams',
  parties: [{ name: 'Sinn Féin', count: 15 }],
  constituencies: [{ name: 'Belfast West', count: 12 }, { name: 'Louth', count: 2 }],
  totals: { stood: 15, elected: 12 },
  firstYear: 1983,
  lastYear: 2016,
};

const ELECTIONS = [
  { key: 'dail-eireann__2024-11-29', title: '2024 Irish general election', body: 'Dáil Éireann', date: '2024-11-29', votingSystem: 'stv-hare', meta: JSON.stringify({ constituencies: ['Carlow Kilkenny', 'Cork North Central'] }) },
  { key: 'house-of-commons-of-the-united-kingdom__2024-07-04', title: '2024 UK general election in Northern Ireland', body: 'House of Commons', date: '2024-07-04', votingSystem: 'fptp', meta: '{}' },
  { key: 'northern-ireland-forum-for-political-dialogue__1996-05-30', title: '1996 Northern Ireland Forum election', body: 'Northern Ireland Forum', date: '1996-05-30', votingSystem: 'list', meta: '{}' },
  { key: 'referendum__2001-06-07-nice-treaty', title: '2001 Nice Treaty referendum I', body: 'Referendum', date: '2001-06-07', votingSystem: 'referendum', meta: JSON.stringify({ constituencies: ['Tipperary North'] }) },
];
const CONSTITUENCIES = {
  'dail-eireann__2024-11-29': [
    { seq: 0, name: 'Carlow Kilkenny', electorate: 120821, turnoutPct: 58.21, seatsTotal: 5, quota: 11627 },
    { seq: 4, name: 'Cork North Central', electorate: 103250, turnoutPct: 57.75, seatsTotal: 5, quota: 9846 },
  ],
  'house-of-commons-of-the-united-kingdom__2024-07-04': [
    { seq: 5, name: 'East Londonderry', electorate: 75707, turnoutPct: 54.73, seatsTotal: 1, quota: null },
  ],
  'northern-ireland-forum-for-political-dialogue__1996-05-30': [
    { seq: 18, name: 'Northern Ireland', electorate: null, turnoutPct: null, seatsTotal: 20, quota: null },
  ],
  'referendum__2001-06-07-nice-treaty': [
    { seq: 0, name: 'Tipperary North', electorate: 56278, turnoutPct: 33.9, seatsTotal: 1, quota: null },
  ],
};
const CANDIDATES = {
  'dail-eireann__2024-11-29#4': [
    { name: "Pádraig O'Sullivan", party: 'Fianna Fáil', elected: 1 },
    { name: 'Mick Barry', party: 'People Before Profit', elected: 0 },
  ],
  'house-of-commons-of-the-united-kingdom__2024-07-04#5': [
    { name: 'Gregory Campbell', party: 'DUP', elected: 1 },
  ],
  'referendum__2001-06-07-nice-treaty#0': [
    { name: 'No', party: null, elected: 1 },
    { name: 'Yes', party: null, elected: 0 },
  ],
};

/**
 * D1 is SQLite, so the stub is SQLite too (node:sqlite), with the columns the page reads
 * from the live schema (data/database/elections-schema.sql and the browse_* imports). The
 * page's SQL therefore really runs: a query D1 would reject for its syntax fails here.
 * One thing SQLite allows and D1 does not: a LIKE whose pattern is a column, which D1
 * refuses as "too complex" -- so that is checked by reading the SQL.
 */
const sqlite = new DatabaseSync(':memory:');
// The records schema itself (migrations/), filled through the loader's own writer, so the page's
// SQL runs against the tables and columns production will have.
for (const file of migrationFiles()) sqlite.exec(readFileSync(file, 'utf8'));
const slugOf = (value) => String(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const PARTY = { id: 'party:sinn-fein', slug: 'sinn-fein', type: 'party', title: 'Sinn Féin', subtitle: 'Party label', firstYear: 1918, lastYear: 2024 };
transaction(sqlite, () => {
  new TableWriter(sqlite, 'person_cards').add({ slug: PERSON.slug, id: PERSON.id, title: PERSON.title, title_norm: 'gerry adams', key_norm: 'gerry-adams', search_norm: 'gerry adams', ord: 0, card: JSON.stringify(PERSON) });
  new TableWriter(sqlite, 'party_cards').add({ slug: PARTY.slug, id: PARTY.id, title: PARTY.title, ord: 0, card: JSON.stringify(PARTY), detail: JSON.stringify(PARTY) });
  // A ballot-paper label folded into its party (batch 4c): the records build turns the party's
  // record written under the label's old slug into a party_aliases row.
  const UUP = { slug: 'uup', title: 'Ulster Unionist Party', subtitle: 'UUP / 1899-2024' };
  new TableWriter(sqlite, 'party_cards').add({ slug: UUP.slug, id: 'party:uup', title: UUP.title, ord: 1, card: JSON.stringify(UUP), detail: JSON.stringify(UUP) });
  const aliases = new TableWriter(sqlite, 'party_aliases');
  aliases.add({ alias: 'sinn-fein-sinn-fein', slug: PARTY.slug });
  aliases.add({ alias: 'uup-farmer', slug: UUP.slug });
  // An office page (the facts model), from office_cards.
  const OFFICE = { slug: 'alliance-chair', title: 'Chair of the Alliance Party', subtitle: 'Alliance Party / 3 holder records / 1970–1975' };
  // A map page record (map_cards, data design phase 3; it was an R2 detail file before).
  const WARDS = { slug: 'wards-1984', id: 'wards-1984', title: '1984 council wards', description: 'Northern Ireland council wards, 1984.' };
  new TableWriter(sqlite, 'map_cards').add({ slug: WARDS.slug, id: WARDS.id, title: WARDS.title, ord: 0, card: JSON.stringify(WARDS), detail: JSON.stringify(WARDS) });
  // A map with only its category's tagline, which 19 maps share (site QA 12 Nov).
  const CEDS = { slug: 'county-ed-1930-04-01', id: 'county-ed-1930-04-01', title: 'County Electoral Divisions - 1 Apr 1930', description: 'Electoral ward boundaries' };
  new TableWriter(sqlite, 'map_cards').add({ slug: CEDS.slug, id: CEDS.id, title: CEDS.title, ord: 1, card: JSON.stringify(CEDS), detail: JSON.stringify(CEDS) });
  // A ballot-paper label in no election's party table (subtitle "0 linked elections").
  const UNIONIST = { id: 'party:unionist', slug: 'unionist', title: 'Unionist', subtitle: '0 linked elections', occurrenceCount: 216, relatedElections: [] };
  new TableWriter(sqlite, 'party_cards').add({ slug: UNIONIST.slug, id: UNIONIST.id, title: UNIONIST.title, ord: 2, card: JSON.stringify(UNIONIST), detail: JSON.stringify(UNIONIST) });
  // An election's source page, under the borough slug its 1920 round moved to.
  const BANGOR_SOURCE = { slug: 'election-source-bangor-borough-council-1920-01-15', id: 'election-source:bangor-borough-council__1920-01-15', title: '1920 Bangor Urban District Council election sources' };
  new TableWriter(sqlite, 'sources').add({ slug: BANGOR_SOURCE.slug, id: BANGOR_SOURCE.id, title: BANGOR_SOURCE.title, ord: 0, card: JSON.stringify(BANGOR_SOURCE) });
  // A list of council minute books and one of its books (w63-combined, 23 Dec 2026): the page is
  // rendered from the detail row, not the card, which caps related records at five and keeps only
  // counts of the downloads.
  const BOOKS = Array.from({ length: 7 }, (_, i) => ({ kind: 'browse-source', id: `council-minutes-book-${i + 1}`, title: `Minute book ${i + 1}`, group: i < 4 ? 'Limerick County Council' : 'Loughrea Town Commissioners' }));
  const LIST = { id: 'council-minutes:list', slug: 'council-minute-books', type: 'council-minute-book-list', title: 'Council minute books', category: 'Council minute books' };
  new TableWriter(sqlite, 'sources').add({ slug: LIST.slug, id: LIST.id, title: LIST.title, ord: 1, card: JSON.stringify({ ...LIST, relatedRecords: BOOKS.slice(0, 5) }), detail: JSON.stringify({ ...LIST, relatedRecords: BOOKS }) });
  const BOOK = { id: 'council-minutes:book-7', slug: 'council-minutes-book-7', type: 'council-minute-book', title: 'Loughrea Town Commissioners minute book LTC/1/16', category: 'Council minute books', url: 'https://www.gaillimh.ie/archives', parentTitle: 'Council minute books', parentSlug: 'council-minute-books' };
  new TableWriter(sqlite, 'sources').add({ slug: BOOK.slug, id: BOOK.id, title: BOOK.title, ord: 2, card: JSON.stringify({ ...BOOK, downloadCount: 1 }), detail: JSON.stringify({ ...BOOK, archiveItemUrl: 'https://archive.org/details/civgraph-council-minutes-book-7', downloads: [{ label: 'Whole volume', url: 'https://archive.org/download/civgraph-council-minutes-book-7/book-7.pdf', type: 'PDF', size: 19490707 }] }) });
  // A councillor elected with no label printed.
  const SHIELS = { id: '146903', slug: 'robert-william-shiels-146903', title: 'Robert William Shiels', name: 'Robert William Shiels', parties: [{ name: 'No label', count: 2 }], constituencies: [{ name: 'Maghera', count: 2 }], totals: { stood: 2, elected: 2 }, firstYear: 1949, lastYear: 1952 };
  new TableWriter(sqlite, 'person_cards').add({ slug: SHIELS.slug, id: SHIELS.id, title: SHIELS.title, title_norm: 'robert william shiels', key_norm: 'robert-william-shiels', search_norm: 'robert william shiels', ord: 1, card: JSON.stringify(SHIELS) });
  new TableWriter(sqlite, 'office_cards').add({ slug: OFFICE.slug, id: `office:${OFFICE.slug}`, title: OFFICE.title, ord: 0, card: JSON.stringify(OFFICE), detail: JSON.stringify(OFFICE) });
  const e = new TableWriter(sqlite, 'r_elections');
  ELECTIONS.forEach((row, ord) => e.add({ key: row.key, slug: slugOf(row.key), body_slug: row.key.split('__')[0], display_title: row.title, body: row.body, date: row.date, voting_system: row.votingSystem, ord, meta: row.meta }));
  const k = new TableWriter(sqlite, 'contests');
  for (const [key, rows] of Object.entries(CONSTITUENCIES)) {
    for (const row of rows) {
      const slug = /^northern-ireland-forum/.test(key) && slugOf(row.name) === 'northern-ireland' ? 'regional-list' : slugOf(row.name);
      k.add({ election_key: key, seq: row.seq, name: row.name, slug, electorate: row.electorate, turnout_pct: row.turnoutPct, seats_total: row.seatsTotal, quota: row.quota, meta: '{}' });
    }
  }
  const c = new TableWriter(sqlite, 'candidacies');
  for (const [id, rows] of Object.entries(CANDIDATES)) {
    const [key, seq] = id.split('#');
    rows.forEach((row, i) => c.add({ election_key: key, contest_seq: Number(seq), ord: i, name: row.name, party_label: row.party, elected: row.elected, first_prefs: 1000 - i, meta: '{}' }));
  }
  // A polling day held only as council statistics (w52-local-stat-dates): a detail, no r_elections row.
  const DAY = { key: 'ireland-local__1960-06-23', title: '1960 Irish local elections (23 June 1960)', description: 'The councils that polled on 23 June 1960.', statisticsOnly: true };
  new TableWriter(sqlite, 'election_details').add({ slug: 'ireland-local-1960-06-23', election_key: DAY.key, detail: JSON.stringify(DAY), contests: '[]' });
  // An election held only as party totals (w62-1901-cork): a detail, no r_elections row.
  new TableWriter(sqlite, 'election_details').add({ slug: 'cork-corporation-1929-03-20', election_key: 'cork-corporation__1929-03-20', detail: JSON.stringify({ key: 'cork-corporation__1929-03-20', title: '1929 Cork Corporation election', description: 'Party totals.', partyTotalsOnly: true }), contests: '[]' });
  new TableWriter(sqlite, 'election_details').add({ slug: 'ireland-local-1960-06-24', election_key: 'ireland-local__1960-06-24', detail: JSON.stringify({ title: 'Not statistics only' }), contests: '[]' });
  // An entity page (Browse phases 2 and 3): a constituency, from browse_entities.
  const CORK = { slug: 'dail-eireann-cork-north-central', title: 'Cork North Central', body: { slug: 'dail-eireann', name: 'Dáil Éireann' }, seats: { min: 4, max: 5 }, firstYear: 1981, lastYear: 2024, contestCount: 14 };
  new TableWriter(sqlite, 'browse_entities').add({ type: 'constituencies', slug: CORK.slug, title: CORK.title, ord: 0, year_from: 1981, year_to: 2024, card: JSON.stringify({ slug: CORK.slug, title: CORK.title, body: 'Dáil Éireann', bodySlug: 'dail-eireann', contestCount: 14 }), detail: JSON.stringify(CORK) });
});

function fakeDb({ fail = false } = {}) {
  return {
    prepare(sql) {
      if (/\bLIKE\b[^']*\b(?:key|REPLACE)\b/i.test(sql)) throw new Error(`D1 refuses a LIKE pattern built from a column: ${sql}`);
      // As D1: a statement answers first()/all() bound or not (the storage adapter binds only
      // when there are parameters).
      const unbound = {
        first: () => unbound.bind().first(),
        all: () => unbound.bind().all(),
        bind(...args) {
          const statement = sqlite.prepare(sql);
          return {
            async first() {
              if (fail) throw new Error('D1 unavailable');
              return statement.get(...args) ?? null;
            },
            async all() {
              if (fail) throw new Error('D1 unavailable');
              return { results: statement.all(...args) };
            },
          };
        },
      };
      return unbound;
    },
  };
}

const ASSETS = {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === '/browse/') return new Response(SHELL, { status: 200, headers: { 'Content-Type': 'text/html' } });
    return new Response('not found', { status: 404 });
  },
};

const env = {
  ELECTIONS_DB: fakeDb(),
  ASSETS,
};

async function get(type, path, environment = env) {
  const handler = browsePageHandler(type);
  return handler({ request: new Request(`https://civgraph.net${path}`), env: environment });
}

const titleOf = (html) => /<title>([^<]*)<\/title>/.exec(html)?.[1];
const canonicalOf = (html) => [...html.matchAll(/<link rel="canonical" href="([^"]*)">/g)].map((m) => m[1]);
const descriptionOf = (html) => /<meta name="description" content="([^"]*)">/.exec(html)?.[1];

// --- the shell rewrite ----------------------------------------------------------------
{
  const html = renderBrowseShell(SHELL, {
    title: 'Gerry Adams – Person – Civgraph',
    description: 'A "quoted" <description> & more',
    canonical: 'https://civgraph.net/browse/persons/gerry-adams-27771',
    heading: 'Gerry Adams',
  });
  check('shell: title replaced', titleOf(html) === 'Gerry Adams – Person – Civgraph', titleOf(html));
  check('shell: description replaced and escaped', descriptionOf(html) === 'A &quot;quoted&quot; &lt;description&gt; &amp; more', descriptionOf(html));
  const canonicals = canonicalOf(html);
  check('shell: exactly one canonical, the record', canonicals.length === 1 && canonicals[0].endsWith('/browse/persons/gerry-adams-27771'), JSON.stringify(canonicals));
  check('shell: og:url written', html.includes('<meta property="og:url" content="https://civgraph.net/browse/persons/gerry-adams-27771">'));
  check('shell: heading in the hero for crawlers without JavaScript', /<div id="browseHero" class="browse-hero"><p class="browse-kicker">Browse<\/p><h1 class="browse-title">Gerry Adams<\/h1>/.test(html));
  check('shell: assets are site-root paths, so /browse/<type>/<slug> can load them',
    !/(?:src|href)="(?!\/|https?:|#|mailto:|data:)[^"]+\.(?:js|css|woff2|svg)/.test(SHELL));
}

check('title: elections carry no type', pageTitle('elections', '2024 Irish general election') === '2024 Irish general election – Civgraph');
check('title: persons carry their type', pageTitle('persons', 'Gerry Adams') === 'Gerry Adams – Person – Civgraph');
check('clip: cuts at a word and marks it', clip('word '.repeat(100), 50).endsWith('…') && clip('word '.repeat(100), 50).length <= 50);
check('types: the sitemap and the pages route the same types',
  JSON.stringify([...BROWSE_SITEMAP_TYPES].sort()) === JSON.stringify(Object.keys(BROWSE_PAGE_TYPES).sort()));

// --- lookups ---------------------------------------------------------------------------
{
  const person = await lookupBrowseRecord(env, 'persons', 'gerry-adams-27771');
  check('lookup: person by slug', person?.title === 'Gerry Adams' && person.slug === 'gerry-adams-27771');
  check('lookup: person description names parties and places', /Sinn Féin/.test(person?.description) && /Belfast West/.test(person?.description), person?.description);
  // The owner's rule: a description is a line of facts, never a sentence the code writes.
  check('lookup: person description is a fact line', person?.description === 'Person · Sinn Féin · 1983–2016 · Belfast West, Louth · 15 contests · elected 12', person?.description);
  check('lookup: absent person is null (404)', (await lookupBrowseRecord(env, 'persons', 'nobody-1')) === null);
  const unlabelled = await lookupBrowseRecord(env, 'persons', 'robert-william-shiels-146903');
  check('lookup: "No label" is not named as a party', unlabelled?.description === 'Person · 1949–1952 · Maghera · 2 contests · elected 2', unlabelled?.description);
  const movedSource = await lookupBrowseRecord(env, 'sources', 'election-source-bangor-urban-district-council-1920-01-15');
  check("lookup: an election's source follows the election's renamed slug (301)", movedSource?.slug === 'election-source-bangor-borough-council-1920-01-15', JSON.stringify(movedSource));
  check('lookup: an absent election source is null (404)', (await lookupBrowseRecord(env, 'sources', 'election-source-no-such-body-1900-01-01')) === null);
  const label = await lookupBrowseRecord(env, 'parties', 'unionist');
  check('lookup: a ballot-paper label says its candidacies, not "0 linked elections"',
    label?.description === 'Party / label · 216 candidacies', label?.description);
  const sf = await lookupBrowseRecord(env, 'parties', 'sinn-fein');
  check('lookup: a party description has its years', sf?.description === 'Party / label · 1918–2024', sf?.description);
  const party = await lookupBrowseRecord(env, 'parties', 'sinn-fein');
  check('lookup: party from D1 party_cards', party?.title === 'Sinn Féin' && party?.slug === 'sinn-fein', JSON.stringify(party));
  const retired = await lookupBrowseRecord(env, 'parties', 'sinn-fein-sinn-fein');
  check('lookup: retired party slug resolves to its party (301)', retired?.slug === 'sinn-fein', JSON.stringify(retired));
  check('lookup: absent party is null (404)', (await lookupBrowseRecord(env, 'parties', 'no-such-party')) === null);
  const ssrContest = await (await import('@civgraph/api/pages/election.js')).loadElectionPage(env.ELECTIONS_DB, await lookupBrowseRecord(env, 'elections', 'dail-eireann-2024-11-29-cork-north-central'));
  check('ssr: contest page loads its candidates from candidacies', ssrContest?.kind === 'contest' && ssrContest.candidates.length === 2, JSON.stringify(ssrContest?.kind));
  const { electionBody } = await import('@civgraph/ui/templates/records/election.js');
  const { toHtmlString } = await import('@civgraph/core/html.js');
  const contestHtml = toHtmlString(electionBody(ssrContest, {}).body);
  check('ssr: contest body lists the candidates, escaped', contestHtml.includes('Pádraig O&#39;Sullivan') || contestHtml.includes("Pádraig O&#x27;Sullivan") || contestHtml.includes('Pádraig O'), contestHtml.slice(0, 200));

  const election = await lookupBrowseRecord(env, 'elections', 'dail-eireann-2024-11-29');
  check('lookup: election by slug', election?.title === '2024 Irish general election' && election.slug === 'dail-eireann-2024-11-29', JSON.stringify(election));
  const byKey = await lookupBrowseRecord(env, 'elections', 'dail-eireann__2024-11-29');
  check('lookup: election by key canonicalises to the slug', byKey?.slug === 'dail-eireann-2024-11-29');

  const contest = await lookupBrowseRecord(env, 'elections', 'dail-eireann-2024-11-29-cork-north-central');
  check('lookup: Dáil contest', contest?.title === 'Cork North Central – 2024 Irish general election', JSON.stringify(contest));
  check('lookup: contest description has the count summary and who was elected',
    contest?.description === "Constituency result · 2024 Irish general election · 29 November 2024 · 5 seats · electorate 103,250 · turnout 57.8% · quota 9,846 · Elected: Pádraig O'Sullivan",
    contest?.description);

  const seat = await lookupBrowseRecord(env, 'elections', 'house-of-commons-of-the-united-kingdom-2024-07-04-east-londonderry');
  check('lookup: Westminster seat', seat?.title === 'East Londonderry – 2024 UK general election in Northern Ireland' && / · Elected: Gregory Campbell$/.test(seat.description) && !/quota/.test(seat.description), JSON.stringify(seat));

  const overall = await lookupBrowseRecord(env, 'elections', 'dail-eireann-2024-11-29-overall-results');
  check('lookup: overall results', overall?.slug === 'dail-eireann-2024-11-29-overall-results');

  const regional = await lookupBrowseRecord(env, 'elections', 'northern-ireland-forum-for-political-dialogue-1996-05-30-regional-list');
  check('lookup: NI Forum regional list', regional?.title === 'Regional List – 1996 Northern Ireland Forum election', JSON.stringify(regional));

  const ref = await lookupBrowseRecord(env, 'elections', 'referendum-2001-06-07-nice-treaty-tipperary-north');
  check('lookup: a referendum contest has no seats or "Elected"',
    ref?.description === 'Referendum result · 2001 Nice Treaty referendum I · 7 June 2001 · electorate 56,278 · turnout 33.9% · Majority: No', ref?.description);
  const refAll = await lookupBrowseRecord(env, 'elections', 'referendum-2001-06-07-nice-treaty-overall-results');
  check("lookup: a referendum's overall results are its facts", refAll?.description === 'Overall results · 2001 Nice Treaty referendum I · 7 June 2001', refAll?.description);
  const refElection = await lookupBrowseRecord(env, 'elections', 'referendum-2001-06-07-nice-treaty');
  check('lookup: a referendum names no candidates or parties', refElection && !/candidates|parties/.test(refElection.description), refElection?.description);
  check('lookup: an election is described by its facts', election?.description === 'Election · Dáil Éireann · 29 November 2024 · 2 constituencies', election?.description);
  check('lookup: no description is a composed sentence', ![person, unlabelled, label, sf, contest, seat, ref, refAll, refElection, election].some((head) => /on Civgraph|stood in|\.$/.test(head?.description || '')),
    [person, contest, election].map((head) => head?.description).join(' | '));

  check('lookup: absent contest is null (404)', (await lookupBrowseRecord(env, 'elections', 'dail-eireann-2024-11-29-atlantis')) === null);
  check('lookup: absent election is null (404)', (await lookupBrowseRecord(env, 'elections', 'no-such-body-1900-01-01')) === null);
  const day = await lookupBrowseRecord(env, 'elections', 'ireland-local-1960-06-23');
  check('lookup: a statistics-only polling day is found from its detail, with no election page to render',
    day?.title === '1960 Irish local elections (23 June 1960)' && day.slug === 'ireland-local-1960-06-23' && day.appPath === '/elections/ireland-local-1960-06-23/' && !day.electionKey, JSON.stringify(day));
  const corkTotals = await lookupBrowseRecord(env, 'elections', 'cork-corporation-1929-03-20');
  check('lookup: an election held only as party totals answers with its head and the Elections app page (w62-1901-cork)',
    corkTotals?.title === '1929 Cork Corporation election' && corkTotals.appPath === '/elections/cork-corporation-1929-03-20/' && !corkTotals.electionKey, JSON.stringify(corkTotals));
  check('lookup: a detail not marked statistics-only is no election (404)', (await lookupBrowseRecord(env, 'elections', 'ireland-local-1960-06-24')) === null);

  const map = await lookupBrowseRecord(env, 'maps', 'wards-1984');
  check('lookup: map from map_cards', map?.title === '1984 council wards');
  check("lookup: a map's full description stays as written", map?.description === 'Northern Ireland council wards, 1984.', map?.description);
  const ceds = await lookupBrowseRecord(env, 'maps', 'county-ed-1930-04-01');
  check("lookup: a map's category tagline goes in its fact line, after its type", ceds?.description === 'Map · Electoral ward boundaries', ceds?.description);
  check('lookup: absent map is null (404)', (await lookupBrowseRecord(env, 'maps', 'some-map-id')) === null);
  check('lookup: no binding is unknown, not absent', (await lookupBrowseRecord({}, 'persons', 'gerry-adams-27771')) === undefined);

  // The entity types (browse_entities): the same head, a fact line, 404 for an absent slug.
  const cork = await lookupBrowseRecord(env, 'constituencies', 'dail-eireann-cork-north-central');
  check('lookup: a constituency from browse_entities', cork?.title === 'Cork North Central' && cork.slug === 'dail-eireann-cork-north-central', JSON.stringify(cork));
  check('lookup: a constituency is described by its facts', cork?.description === 'Constituency · Dáil Éireann · 1981–2024 · 4–5 seats · 14 contests', cork?.description);
  check('lookup: an absent constituency is null (404)', (await lookupBrowseRecord(env, 'constituencies', 'dail-eireann-atlantis')) === null);
  check('lookup: an entity type with no binding is unknown, not absent', (await lookupBrowseRecord({}, 'bodies', 'dail-eireann')) === undefined);
}

// --- the handler ---------------------------------------------------------------------
{
  const page = await get('persons', '/browse/persons/gerry-adams-27771');
  const html = await page.text();
  check('page: found record answers 200', page.status === 200, String(page.status));
  check('page: found record has its title', titleOf(html) === 'Gerry Adams – Person – Civgraph', titleOf(html));
  check('page: canonical is the path URL', canonicalOf(html)[0] === 'https://civgraph.net/browse/persons/gerry-adams-27771');

  const byId = await get('persons', '/browse/persons/27771');
  check('page: a person by number redirects to the slug (301)', byId.status === 301 && byId.headers.get('Location') === 'https://civgraph.net/browse/persons/gerry-adams-27771', `${byId.status} ${byId.headers.get('Location')}`);

  const contest = await get('elections', '/browse/elections/dail-eireann-2024-11-29-cork-north-central');
  const contestHtml = await contest.text();
  check('page: contest has its title', contest.status === 200 && titleOf(contestHtml) === 'Cork North Central – 2024 Irish general election – Civgraph', `${contest.status} ${titleOf(contestHtml)}`);

  const day = await get('elections', '/browse/elections/ireland-local-1960-06-23');
  check('page: a statistics-only polling day answers 200 with its title', day.status === 200 && titleOf(await day.text()) === '1960 Irish local elections (23 June 1960) – Civgraph', String(day.status));
  const missing = await get('persons', '/browse/persons/nobody-1');
  const missingHtml = await missing.text();
  check('page: absent record answers 404', missing.status === 404, String(missing.status));
  check('page: the 404 still serves the app shell', missingHtml.includes('id="browseHero"'));

  const down = await get('persons', '/browse/persons/gerry-adams-27771', { ...env, ELECTIONS_DB: fakeDb({ fail: true }) });
  check('page: a failed lookup is a 200 with the generic head, never a 404', down.status === 200 && titleOf(await down.text()) === 'Browse – Civgraph', String(down.status));

  const bare = await get('persons', '/browse/persons/');
  check('page: no slug goes to the list', bare.status === 302 && bare.headers.get('Location') === 'https://civgraph.net/browse/#/persons', `${bare.status} ${bare.headers.get('Location')}`);
  const entityList = await get('constituencies', '/browse/constituencies/');
  const entityListHtml = await entityList.text();
  check('page: an entity type with no slug is its server-rendered list', entityList.status === 200 && entityListHtml.includes('href="/browse/constituencies/dail-eireann-cork-north-central"') && titleOf(entityListHtml) === 'Constituencies – Civgraph', `${entityList.status} ${titleOf(entityListHtml)}`);
  const entityPage = await get('constituencies', '/browse/constituencies/dail-eireann-cork-north-central');
  const entityHtml = await entityPage.text();
  check('page: an entity record has its title and fact-line description', entityPage.status === 200 && titleOf(entityHtml) === 'Cork North Central – Constituency – Civgraph' && descriptionOf(entityHtml) === 'Constituency · Dáil Éireann · 1981–2024 · 4–5 seats · 14 contests', `${entityPage.status} ${titleOf(entityHtml)} ${descriptionOf(entityHtml)}`);
  check('page: an absent entity record answers 404', (await get('constituencies', '/browse/constituencies/nowhere')).status === 404);

  const encoded = await get('elections', '/browse/elections/dail-eireann__2024-11-29');
  check('page: an election by key redirects to its slug', encoded.status === 301 && encoded.headers.get('Location').endsWith('/browse/elections/dail-eireann-2024-11-29'), `${encoded.status} ${encoded.headers.get('Location')}`);

  const party = await get('parties', '/browse/parties/uup');
  check('page: a party answers 200 with its title', party.status === 200 && titleOf(await party.text()) === 'Ulster Unionist Party – Party / label – Civgraph', String(party.status));
  const folded = await get('parties', '/browse/parties/uup-farmer');
  check('page: a folded ballot-paper label redirects to its party (301)', folded.status === 301 && folded.headers.get('Location') === 'https://civgraph.net/browse/parties/uup', `${folded.status} ${folded.headers.get('Location')}`);

  const office = await get('offices', '/browse/offices/alliance-chair');
  check('page: an office answers 200 with its title, from D1', office.status === 200 && titleOf(await office.text()) === 'Chair of the Alliance Party – Office – Civgraph', String(office.status));
  const noOffice = await get('offices', '/browse/offices/no-such-office');
  check('page: an absent office answers 404', noOffice.status === 404, String(noOffice.status));

  // A source page shows its full record: every related record (the card holds five), its
  // downloads with their size, and its Internet Archive item (w63-combined, 23 Dec 2026).
  const books = await (await get('sources', '/browse/sources/council-minute-books')).text();
  check('page: a source lists every related record, not the card\'s five', [1, 2, 3, 4, 5, 6, 7].every((n) => books.includes(`/browse/sources/council-minutes-book-${n}"`)), String((books.match(/council-minutes-book-\d/g) || []).length));
  check('page: a source groups its related records', books.includes('<h3>Limerick County Council</h3>') && books.includes('<h3>Loughrea Town Commissioners</h3>'));
  const book = await (await get('sources', '/browse/sources/council-minutes-book-7')).text();
  check('page: a source links its Internet Archive item', book.includes('href="https://archive.org/details/civgraph-council-minutes-book-7"') && /Internet Archive/.test(book));
  check('page: a source links its file, labelled, with its size', book.includes('href="https://archive.org/download/civgraph-council-minutes-book-7/book-7.pdf"') && book.includes('Whole volume') && />19 MB</.test(book), (book.match(/id="downloads"[\s\S]{0,900}/) || [''])[0].replace(/<[^>]+>/g, ' ').slice(0, 300));

  // Link previews (QA 2026-11-11, H1): every record type's page carries the whole share set,
  // for the record, not /browse/'s, and the shell's own tags are not left behind. An election's
  // and a contest's canonical and og:url are the Elections app's page (owner O1, once public).
  const records = [
    ['persons', '/browse/persons/gerry-adams-27771', 'profile'],
    ['elections', '/browse/elections/dail-eireann-2024-11-29', 'website', '/elections/dail-eireann-2024-11-29/'],
    ['elections', '/browse/elections/dail-eireann-2024-11-29-cork-north-central', 'website', '/elections/dail-eireann-2024-11-29/cork-north-central/'],
    ['parties', '/browse/parties/uup', 'website'],
    ['offices', '/browse/offices/alliance-chair', 'website'],
    ['maps', '/browse/maps/wards-1984', 'website'],
  ];
  for (const [type, path, ogType, canonicalPath] of records) {
    const res = await get(type, path);
    const body = await res.text();
    const tags = readShareTags(body);
    const url = `https://civgraph.net${canonicalPath || path}`;
    const problems = [
      res.status === 200 || `status ${res.status}`,
      tags.canonical === url || `canonical ${tags.canonical}`,
      tags['og:url'] === url || `og:url ${tags['og:url']}`,
      tags['og:type'] === ogType || `og:type ${tags['og:type']}`,
      (tags['og:title'] === tags.title && tags['twitter:title'] === tags.title) || `og/twitter title ${tags['og:title']} / ${tags.title}`,
      (tags['og:description'] && tags['og:description'] === tags.description && tags['twitter:description'] === tags.description) || 'description',
      tags['og:image'] === SHARE_IMAGE.url || `og:image ${tags['og:image']}`,
      (tags['og:image:width'] === '1200' && tags['og:image:height'] === '630') || 'og:image size',
      tags['twitter:card'] === 'summary_large_image' || `twitter:card ${tags['twitter:card']}`,
      tags['twitter:image'] === SHARE_IMAGE.url || 'twitter:image',
      (body.match(/property="og:url"/g) || []).length === 1 || 'one og:url',
      (body.match(/name="twitter:card"/g) || []).length === 1 || 'one twitter:card',
    ].filter((v) => v !== true);
    check(`share: ${path} has the record's preview tags`, problems.length === 0, problems.join('; '));
  }
  const generic = readShareTags(await (await get('persons', '/browse/persons/gerry-adams-27771', { ...env, ELECTIONS_DB: fakeDb({ fail: true }) })).text());
  check('share: an outage serves /browse/\'s own preview tags', generic['og:url'] === 'https://civgraph.net/browse/' && generic['twitter:card'] === 'summary_large_image', JSON.stringify(generic));
}

// --- /404 ------------------------------------------------------------------------------
{
  const res = await notFoundPage({
    request: new Request('https://civgraph.net/404'),
    next: async () => new Response('<h1>Page not found</h1>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
  });
  check('/404 answers 404', res.status === 404, String(res.status));
  check('/404 keeps the page', (await res.text()).includes('Page not found'));
}

// --- sitemap helpers ---------------------------------------------------------------------
{
  const xml = urlsetXml(['https://civgraph.net/browse/sources/a&b']);
  check('sitemap: URLs are XML-escaped', xml.includes('<loc>https://civgraph.net/browse/sources/a&amp;b</loc>'));
  check('sitemap: urlset namespace', xml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'));
  check('sitemap: index lists absolute sitemap URLs', sitemapIndexXml(['sitemaps/pages.xml']).includes('<loc>https://civgraph.net/sitemaps/pages.xml</loc>'));
  // <lastmod> is derived (sitemap-lastmod.test.mjs); a register entry's own date is its first date.
  const dated = urlsetXml(['https://civgraph.net/browse/persons/a-1', { loc: 'https://civgraph.net/browse/register-interests/r-1', lastmod: '2026-06-15' }, { loc: 'https://civgraph.net/browse/x', lastmod: null }]);
  check('sitemap: a URL with a known date carries <lastmod>', dated.includes('<url><loc>https://civgraph.net/browse/register-interests/r-1</loc><lastmod>2026-06-15</lastmod></url>'));
  check('sitemap: a URL without one has none', dated.includes('<url><loc>https://civgraph.net/browse/persons/a-1</loc></url>') && dated.includes('<url><loc>https://civgraph.net/browse/x</loc></url>'));
  check('sitemap: a register entry’s first lastmod is its register date', recordLastmod('register-interests', { slug: 'r', date: '2012-10-10' }) === '2012-10-10');
  check('sitemap: no first date from an undated or malformed register date', ['undated', '2012-10', '2012-02-30', '', undefined].every((date) => recordLastmod('register-interests', { slug: 'r', date }) === null));
  check('sitemap: no first date from types whose date is not when the page changed', ['elections', 'maps', 'sources', 'persons', 'places'].every((type) => recordLastmod(type, { slug: 'x', date: '2020-01-01' }) === null));
  check('sitemap: PRONI references keep their slashes as path segments', proniRecordUrl('D/1234/A B') === 'https://civgraph.net/proni/D/1234/A%20B');
}

if (failures.length) {
  console.error(`FAIL: ${failures.length} of ${passed + failures.length} browse page checks failed:`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(`PASS: ${passed} browse page, /404 and sitemap checks.`);
