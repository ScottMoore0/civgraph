// The catalogue's sections as Browse groups its Books / Tables / Sources list and filters its search
// by them (packages/loader/src/source-sections.mjs, packages/core/src/browse-groups.mjs, data/catalogue/
// source-sections.json; owner approval, 23 Dec 2026): the list of sections comes from the catalogue,
// every rule names one that is there, and the records build's terms answer /_api/find and /_api/sources.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { groupTermRange, SECTIONS_DOC_ID } from '@civgraph/core/browse-groups.mjs';
import { searchTerms } from '@civgraph/core/format.js';
import { allPaths, catalogueSections, commonPath, electionPath, findHeading, groupTerms, rulePaths, sourcePlacer } from '@civgraph/loader/source-sections.mjs';
import { ingestBrowseLists } from '@civgraph/loader/ingest-browse-lists.mjs';
import { FLAT_SECTIONS, MERGED_SHELVES } from '@civgraph/map/catalogue/icons.js';
import { shelfName } from '@civgraph/map/catalogue/view-maps.js';
import { onRequestGet as find } from '@civgraph/api/handlers/find/index.js';
import { onRequestGet as sources } from '@civgraph/api/handlers/sources/index.js';
import { createTableSql, TABLE } from '@civgraph/schema';
import { openSqlite } from '@civgraph/storage/node';
import { toD1 } from '@civgraph/storage/store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (/** @type {string} */ file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const catalogue = read('data/catalogue/catalogue.json');
const kinds = read('data/registries/catalogue-kinds.json').kinds;
const homeGroups = read('data/registries/election-bodies.json').groups.electionsHome;
const rules = read('data/catalogue/source-sections.json');
const { sections, ofMap } = catalogueSections(catalogue, kinds, homeGroups.order, rules.browseHeadings);

test('the sections are the catalogue’s own, in its order, with its headings and names', () => {
  assert.deepEqual(sections.map((s) => s.name), [...kinds.map((/** @type {{ sectionLabel: string }} */ k) => k.sectionLabel), 'Elections', 'Other']);
  const paths = allPaths(sections);
  assert.equal(new Set(paths).size, paths.length, 'no path twice');
  // Every map of the catalogue has a place, and it is one of the sections'.
  for (const series of catalogue.series) for (const member of series.members) assert.ok(paths.includes(String(ofMap.get(member.id))), `${member.id}: ${ofMap.get(member.id)}`);
  // The statistics' headings are the catalogue's categories, and theirs its series of statistics.
  const statistics = sections.find((s) => s.path === 'statistics');
  const categories = catalogue.subjects.flatMap((/** @type {{ categories?: unknown[] }} */ s) => s.categories || []);
  assert.deepEqual(statistics?.headings.map((h) => h.name), categories.map((/** @type {{ name: string }} */ c) => c.name));
});

test('Browse has four headings of its own under Statistics > Other, after the catalogue\'s (owner, 23 Dec 2026, item 1i)', () => {
  const other = findHeading(sections, 'statistics/other');
  const names = other?.headings.map((h) => h.name) || [];
  assert.deepEqual(names.slice(-4), ['Economy & Trade', 'Agriculture', 'Labour Market', 'Weather']);
  assert.ok(names.length > 4, 'the catalogue\'s own headings are kept, first');
  assert.deepEqual(catalogueSections(catalogue, kinds, homeGroups.order, { 'no/such': [{ id: 'x', name: 'X' }] }).sections.map((s) => s.name), sections.map((s) => s.name), 'none under a heading that is not there');
});

test('every section and heading the rules name is in the catalogue', () => {
  const paths = new Set(allPaths(sections));
  assert.deepEqual(rulePaths(rules).filter((p) => !paths.has(p)), [], 'data/catalogue/source-sections.json names a heading the catalogue no longer has');
});

test('the registry’s shelf names, merged shelves and flat sections are the Maps page’s', () => {
  for (const kind of kinds) {
    assert.deepEqual(kind.mergedShelves || {}, MERGED_SHELVES[kind.section] || {}, kind.section);
    assert.equal(Boolean(kind.flat), FLAT_SECTIONS.has(kind.section), kind.section);
    for (const shelf of catalogue.shelves) assert.equal(kind.shelfNames?.[shelf.id] || shelf.name, shelfName(kind.section, shelf), `${kind.section} ${shelf.id}`);
  }
});

test('the rules place records by what they are', () => {
  const placer = sourcePlacer(rules);
  const at = (/** @type {string} */ category, /** @type {string} */ provider, /** @type {string} */ title, /** @type {string[]} */ keywords = []) => placer.section({ category, provider: [provider], title, keywords });
  assert.equal(at('Tables', 'CSO', '2002 Private Households in Permanent Housing Units', ['census-statistical']), 'statistics/census/statistics-census-housing');
  assert.equal(at('Statistics (NISRA)', 'NISRA', 'Weekly deaths - Week ending 7 January 2022'), 'statistics/other/statistics-other-births-deaths');
  // Browse's own headings under Statistics > Other (owner, 23 Dec 2026, item 1i).
  assert.equal(at('Statistics (NISRA)', 'NISRA', 'Labour Force Survey tables – March 2019'), 'statistics/other/labour-market');
  assert.equal(at('Statistics (NISRA)', 'NISRA', 'Quarterly Employment Survey Bulletin linked tables December 2025'), 'statistics/other/labour-market');
  assert.equal(at('Tables', 'CSO', 'Food and Drink (NACE 10-12) Sequence of Accounts'), 'statistics/other/economy-and-trade');
  assert.equal(at('Tables', 'CSO', 'Exports of goods by country'), 'statistics/other/economy-and-trade');
  assert.equal(at('Tables', 'CSO', 'Livestock numbers in June'), 'statistics/other/agriculture');
  assert.equal(at('Open data (data.gov.ie)', 'Met Éireann', 'Markree Castle Climate Data'), 'statistics/other/weather');
  assert.equal(at('Statistics (NISRA)', 'NISRA', 'Weekly deaths - Week ending 14 January 2022'), 'statistics/other/statistics-other-births-deaths', 'the catalogue\'s own headings come first');
  assert.equal(at('Statistics (NISRA)', 'NISRA', 'AD|ARC 2011 information session slides'), 'statistics/other', 'what none fits stays under Other');
  assert.equal(at('Registers of interests', 'Assembly', 'Register of members\' interests 2020'), 'other', 'registers, debates and Acts stay under Other');
  assert.equal(at('Legislation', '', 'Local Government Act (Northern Ireland) 1972 exports'), 'other');
  assert.equal(at('Statistics (NISRA)', 'NISRA', 'Statistics Advisory Committee Minutes 14 Sept 2011'), 'other');
  assert.equal(at('Open data (data.gov.ie)', 'Met Éireann', 'Ballintra G.S. Rainfall Data'), 'statistics/other/weather');
  assert.equal(at('Open data (Open Data NI)', 'Land & Property Services', 'OSNI OpenData - Parliamentary Constituencies 2008 - Belfast East'), 'boundaries/elections-and-representation');
  assert.equal(at('Local authority planning/property/open-data layers', 'Belfast City Council', 'Belfast Trees'), 'places/environment-and-land-use');
  assert.equal(at('Internet Archive raster maps', 'Internet Archive', 'Banbridge ward map 1992'), 'historic');
  assert.equal(at('Irish election source/enrichment data', 'Department of Housing', 'Referendum on the Fifteenth Amendment of the Constitution Bill 1995'), 'elections/referendums');
  assert.equal(at('Parliamentary Debates', '', 'Parliamentary Debates (Senate) 1921'), 'other');
  assert.equal(at('Something new', 'Nobody', 'Zzz'), 'other', 'what no rule meets goes to Other');
  assert.deepEqual([placer.kind({ type: 'approved-book-or-report-source' }), placer.kind({ type: 'table' }), placer.kind({ category: 'Statistics (NISRA)' }), placer.kind({ type: 'map-source' })], ['books', 'tables', 'tables', 'sources']);
});

test('a group’s terms are a range no typed word can meet', () => {
  assert.deepEqual(groupTerms('statistics/census', 'books'), ['#s/statistics/census/', '#k/books/']);
  const range = /** @type {[string, string]} */ (groupTermRange('section', 'statistics'));
  const within = (/** @type {string} */ term) => term >= range[0] && term < range[1];
  assert.ok(within('#s/statistics/') && within('#s/statistics/census/statistics-census-housing/'));
  assert.ok(!within('#s/statistics-more/') && !within('#s/historic/') && !within('statistics'));
  for (const bad of ['', '/', 'a//b', 'Statistics', "x' OR 1", 'a%', 'a'.repeat(201)]) assert.equal(groupTermRange('section', bad), null, bad);
  assert.deepEqual(searchTerms('#s/statistics/ #k/books/').filter((t) => t.startsWith('#')), []);
  assert.equal(commonPath(['a/b/c', 'a/b', 'a/b/d']), 'a/b');
  assert.equal(commonPath(['a', 'b']), '');
  assert.equal(electionPath(null), 'elections');
});

/** A small records database with the lists ingested, as the D1 binding the handlers read. */
function database() {
  const db = new DatabaseSync(':memory:');
  for (const name of ['election_cards', 'map_cards', 'person_cards', 'party_cards', 'office_cards', 'feature_groups', 'sources', 'source_aliases', 'sources_facets', 'register_entries', 'browse_search', 'browse_search_terms', 'browse_list_rows']) {
    db.exec(/** @type {string} */ (createTableSql(/** @type {import('@civgraph/schema').TableSpec} */ (TABLE[name]))));
  }
  const insert = (/** @type {string} */ table, /** @type {Record<string, unknown>} */ row) => {
    const whole = { ...row, row_hash: 'x', row_hash_n: 0 };
    db.prepare(`INSERT INTO ${table} (${Object.keys(whole).join(', ')}) VALUES (${Object.keys(whole).map(() => '?').join(', ')})`).run(...Object.values(whole).map((v) => /** @type {any} */ (v)));
  };
  const election = { slug: 'dail-1927', title: 'Dublin election', date: '1927-09-15', body: 'Dáil Éireann', kind: 'general' };
  insert('election_cards', { slug: 'dail-1927', key: 'dail-1927', entry_kind: 'election', title: election.title, body: election.body, body_slug: 'dail-eireann', ord: 0, card: '{}', list_card: JSON.stringify(election), search_norm: 'dublin election' });
  const map = [...ofMap].find(([, at]) => at.startsWith('boundaries/'));
  insert('map_cards', { slug: map?.[0], id: map?.[0], title: 'Dublin map', ord: 0, card: JSON.stringify({ id: map?.[0], title: 'Dublin map', category: 'Townlands', type: 'map' }) });
  const list = [
    { slug: 'map-source-one', type: 'map-source', category: 'Map sources', title: 'Dublin map source files', sourceMapId: map?.[0] },
    { slug: 'election-source-dail-1927', type: 'election-source', category: 'Election sources', title: 'Dublin election source' },
    { slug: 'census-book', type: 'approved-book-or-report-source', category: 'Census sources', title: 'Dublin housing 1971' },
    { slug: 'census-table', type: 'approved-table-source', category: 'Census sources', title: 'Dublin occupations 1971' },
    { slug: 'table', type: 'approved-table-source', category: 'Tables', title: 'Dublin deaths', provider: ['CSO'] },
    { slug: 'debates', type: 'book', category: 'Parliamentary Debates', title: 'Debates about Dublin' },
  ];
  list.forEach((card, ord) => insert('sources', { slug: card.slug, id: card.slug, title: card.title, title_norm: card.title, key_norm: card.slug, search_norm: card.title.toLowerCase(), provider: null, category: card.category, ord, card: JSON.stringify(card) }));
  ingestBrowseLists(/** @type {any} */ (db));
  const env = { ELECTIONS_DB: toD1(openSqlite(db)) };
  const ask = async (/** @type {typeof find} */ handler, /** @type {string} */ url) => {
    const request = new Request(`https://civgraph.net${url}`);
    const answer = await handler(/** @type {any} */ ({ request, env, waitUntil() {}, params: {} }));
    return { status: answer.status, body: await answer.json() };
  };
  return { db, mapPath: String(map?.[1]), ask };
}

test('the records build counts the sections, and says where each old category went', async () => {
  const { db, mapPath, ask } = database();
  const { body } = await ask(find, '/_api/find?view=sections');
  const count = (/** @type {any[]} */ list, /** @type {string} */ at) => { for (const s of list) { if (s.path === at) return s.counts; const under = count(s.headings, at); if (under) return under; } return null; };
  assert.deepEqual(count(body.sections, 'boundaries'), { maps: 1, sources: 1 });
  assert.deepEqual(count(body.sections, mapPath), { maps: 1, sources: 1 }, 'a map’s source is with its map');
  assert.deepEqual(count(body.sections, 'elections'), { elections: 1, sources: 1 });
  assert.deepEqual(count(body.sections, 'statistics/census'), { sources: 2 });
  assert.equal(count(body.sections, 'historic'), null, 'a section with no record is not listed');
  assert.deepEqual(body.kinds, [{ id: 'books', name: 'Books', count: 2 }, { id: 'tables', name: 'Tables', count: 2 }, { id: 'sources', name: 'Sources', count: 2 }]);
  assert.deepEqual(body.categories['Tables'], { section: '', kind: 'tables' });
  assert.deepEqual(body.categories['Census sources'], { section: 'statistics/census', kind: '' });
  assert.deepEqual(body.categories['Parliamentary Debates'], { section: 'other', kind: 'books' });
  // The document's own row has no words, so no search finds it.
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM browse_search_terms WHERE doc_id = ?').get(SECTIONS_DOC_ID)?.['n'], 0);
});

test('/_api/find narrows to a section and a kind of source', async () => {
  const { ask } = database();
  const all = (await ask(find, '/_api/find?q=dublin')).body;
  assert.deepEqual(all.counts, { elections: 1, maps: 1, sources: 6 });
  const boundaries = (await ask(find, '/_api/find?q=dublin&section=boundaries')).body;
  assert.deepEqual([boundaries.total, boundaries.counts, boundaries.section], [2, { maps: 1, sources: 1 }, 'boundaries']);
  const books = (await ask(find, '/_api/find?q=dublin&type=sources&kind=books')).body;
  assert.deepEqual(books.items.map((/** @type {{ slug: string }} */ i) => i.slug).sort(), ['census-book', 'debates']);
  assert.deepEqual([books.total, books.counts.sources], [2, 6], 'the tabs keep their counts');
  assert.equal((await ask(find, '/_api/find?q=dublin&type=sources&kind=books&section=statistics')).body.total, 1);
  assert.equal((await ask(find, "/_api/find?q=dublin&section=x'%20OR%201")).body.total, 0);
  assert.equal((await ask(find, '/_api/find?q=statistics')).body.total, 0, 'a section’s name is not a word of its records');
});

test('/_api/sources lists a section, a kind, and both with the other filters', async () => {
  const { ask } = database();
  const slugs = async (/** @type {string} */ query) => { const { body } = await ask(sources, `/_api/sources?${query}`); return [body.sources.map((/** @type {{ slug: string }} */ s) => s.slug), body.total, body.applied.filters]; };
  assert.deepEqual(await slugs('section=statistics/census'), [['census-book', 'census-table'], 2, ['section']]);
  assert.deepEqual(await slugs('section=statistics&kind=tables'), [['census-table', 'table'], 2, ['section', 'kind']]);
  assert.deepEqual(await slugs('section=statistics&category=Tables'), [['table'], 1, ['category', 'section']]);
  assert.deepEqual(await slugs('kind=books&q=housing'), [['census-book'], 1, ['kind']]);
  assert.deepEqual(await slugs('section=no-such-section'), [[], 0, ['section']]);
  assert.deepEqual(await slugs('section=%25'), [[], 0, ['section']]);
  assert.deepEqual(await slugs('category=Tables'), [['table'], 1, ['category']], 'the old filter still answers');
});
