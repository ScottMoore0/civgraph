// Browse's one search and its Elections and Maps lists (Browse review phase 1, 28 Nov 2026): the
// request parsing and SQL clauses (packages/api/src/handlers/lists/request.js), the search words
// (packages/core/src/format.js searchTerms), where an election was held (electionScope), and the
// records build's tables (packages/loader/src/ingest-browse-lists.mjs) over a small database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { TABLE, createTableSql } from '@civgraph/schema';
import { searchTerms } from '../../packages/core/src/format.js';
import { electionScope } from '../../packages/registries/src/election-bodies.mjs';
import { loadRegistry } from '../../packages/registries/src/index.mjs';
import { findWords, listClause, listOrder, parseListRequest, LIST_LIMIT } from '../../packages/api/src/handlers/lists/request.js';
import { csvField, toCsv } from '../../packages/core/src/csv.mjs';
import { ingestBrowseLists } from '../../packages/loader/src/ingest-browse-lists.mjs';

const url = (/** @type {string} */ query) => new URL(`https://civgraph.net/_api/lists?${query}`);

test('search words are folded, split, without stop words, apostrophes kept both ways', () => {
  assert.deepEqual(searchTerms("Gerry Adams of the O'Neill Dáil 1927"), ['gerry', 'adams', 'neill', 'oneill', 'dail', '1927']);
  assert.deepEqual(searchTerms('a the of'), []);
  assert.deepEqual(searchTerms('Fianna Fáil – The Republican Party'), ['fianna', 'fail', 'republican', 'party']);
});

test("a search's words are prefix ranges, the longest first", () => {
  assert.deepEqual(findWords('Gerry Ad'), { label: 'gerry ad', prefix: 'gerry ad%', ranges: [['gerry', 'gerrz'], ['ad', 'ae']] });
  assert.equal(findWords('the of'), null);
  assert.equal(findWords(''), null);
  assert.equal(findWords('50%_off').prefix, '50off%');
});

test('a list request keeps only its type\'s filters, sorts and bounds', () => {
  const r = /** @type {NonNullable<ReturnType<typeof parseListRequest>>} */ (parseListRequest(url('type=elections&scope=Northern%20Ireland&scope=Ireland&category=x&from=1900&to=abc&q=Cork%20Borough&sort=title&dir=up&limit=9999&offset=-4&facets=1')));
  assert.deepEqual(r.filters, { scope: ['Northern Ireland', 'Ireland'] });
  assert.equal(r.from, 1900);
  assert.equal(r.to, null);
  assert.deepEqual(r.words, ['cork', 'borough']);
  assert.equal(r.sort, 'title');
  assert.equal(r.dir, '');
  assert.equal(r.limit, LIST_LIMIT);
  assert.equal(r.offset, 0);
  assert.equal(r.facets, true);
  assert.equal(parseListRequest(url('type=persons')), null);
  assert.equal(parseListRequest(url('type=maps&format=csv'))?.csv, true);
});

test("the clause ANDs filters, ORs a filter's values, and leaves out a facet's own filter", () => {
  const r = /** @type {NonNullable<ReturnType<typeof parseListRequest>>} */ (parseListRequest(url('type=maps&scope=Ireland&group=Transport&group=Water&from=1900&to=1950&q=rail')));
  const all = listClause(r);
  assert.equal(all.clause, ' AND scope IN (?2) AND grouping IN (?3, ?4) AND year_to >= ?5 AND year_from <= ?6 AND search_norm LIKE ?7');
  assert.deepEqual(all.binds, ['Ireland', 'Transport', 'Water', 1900, 1950, '%rail%']);
  const exceptGroup = listClause(r, 'group');
  assert.equal(exceptGroup.clause, ' AND scope IN (?2) AND year_to >= ?3 AND year_from <= ?4 AND search_norm LIKE ?5');
  assert.equal(listClause(r, 'years').clause, ' AND scope IN (?2) AND grouping IN (?3, ?4) AND search_norm LIKE ?5');
});

test('a sort orders by its column with the empty last, else the list order', () => {
  const order = (/** @type {string} */ q) => listOrder(/** @type {NonNullable<ReturnType<typeof parseListRequest>>} */ (parseListRequest(url(q))));
  assert.equal(order('type=elections'), 'ord, slug');
  assert.equal(order('type=elections&dir=asc'), 'ord DESC, slug');
  assert.equal(order('type=elections&sort=date'), 'date IS NULL, date DESC, ord, slug');
  assert.equal(order('type=elections&sort=date&dir=asc'), 'date IS NULL, date ASC, ord, slug');
  assert.equal(order('type=maps&sort=title'), 'title IS NULL, title ASC, ord, slug');
});

test('CSV fields are quoted where they must be and never start a formula', () => {
  assert.equal(csvField('plain'), 'plain');
  assert.equal(csvField('a, b'), '"a, b"');
  assert.equal(csvField('say "hi"'), '"say ""hi"""');
  assert.equal(csvField('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvField(null), '');
  assert.equal(toCsv(['A', 'B'], [[1, 'x\ny']]), 'A,B\r\n1,"x\ny"\r\n');
});

test('where an election was held: the island before partition, else its body\'s jurisdiction', () => {
  const registry = loadRegistry('election-bodies');
  assert.equal(electionScope(registry, 'dail-eireann', '1918-12-14'), 'Ireland');
  assert.equal(electionScope(registry, 'dail-eireann', '1927-09-15'), 'Republic of Ireland');
  assert.equal(electionScope(registry, 'house-of-commons-of-the-united-kingdom', '1910-01-15'), 'Ireland');
  assert.equal(electionScope(registry, 'house-of-commons-of-the-united-kingdom', '1983-06-09'), 'Northern Ireland');
  assert.equal(electionScope(registry, 'ireland-referendum', '2015-05-22'), 'Republic of Ireland');
  assert.equal(electionScope(registry, 'irish-local-elections', '1899-04-01'), 'Ireland');
  assert.equal(electionScope(registry, 'belfast-county-borough-council', '1946-01-15'), 'Northern Ireland');
});

test('the records build writes the search index and the lists from the cards', () => {
  const db = new DatabaseSync(':memory:');
  for (const name of ['election_cards', 'map_cards', 'person_cards', 'party_cards', 'office_cards', 'feature_groups', 'sources', 'register_entries', 'browse_search', 'browse_search_terms', 'browse_list_rows']) {
    db.exec(/** @type {string} */ (createTableSql(/** @type {import('@civgraph/schema').TableSpec} */ (TABLE[name]))));
  }
  const hash = { row_hash: 'x', row_hash_n: 0 };
  const insert = (/** @type {string} */ table, /** @type {Record<string, unknown>} */ row) => {
    const cols = Object.keys({ ...row, ...hash });
    db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...Object.values({ ...row, ...hash }).map((v) => /** @type {any} */ (v)));
  };
  const election = { slug: 'dail-eireann-1927-09-15', title: 'September 1927 Irish general election', date: '1927-09-15', body: 'Dáil Éireann', kind: 'general', totalConstituencies: 30 };
  insert('election_cards', { slug: election.slug, key: 'dail-eireann__1927-09-15', entry_kind: 'election', title: election.title, body: 'Dáil Éireann', body_slug: 'dail-eireann', ord: 0, card: '{}', list_card: JSON.stringify(election), search_norm: 'september 1927 irish general election' });
  insert('election_cards', { slug: `${election.slug}-cork-borough`, key: 'dail-eireann__1927-09-15', entry_kind: 'election-constituency-result', title: 'Cork Borough', body_slug: 'dail-eireann', ord: 1, card: '{}', list_card: JSON.stringify({ slug: `${election.slug}-cork-borough`, of: 0, result: 'constituency-result', title: 'Cork Borough – September 1927 Irish general election', constituency: 'Cork Borough' }), search_norm: 'cork borough 1927' });
  insert('map_cards', { slug: 'stormont-1920', id: 'stormont-1920', title: '1920 NI Parliament', ord: 0, card: JSON.stringify({ id: 'stormont-1920', title: '1920 NI Parliament', category: 'Devolved Constituencies', categoryId: 'devolved', years: [1920], provider: ['Scott Moore'], type: 'map' }) });
  insert('person_cards', { slug: 'gerry-adams-27771', id: '27771', title: 'Gerry Adams', ord: 0, card: JSON.stringify({ name: 'Gerry Adams', names: [{ name: 'Gerard Adams' }], parties: [{ name: 'Sinn Féin' }], totals: { elected: 13, stood: 15 }, firstYear: 1982, lastYear: 2016 }) });
  insert('party_cards', { slug: 'sinn-fein', id: 'party:sinn-fein', title: 'Sinn Féin', ord: 0, occurrences: 16016, card: JSON.stringify({ title: 'Sinn Féin', shortName: 'SF', knownAliases: ['Sinn Fein'] }) });
  const { counts } = ingestBrowseLists(/** @type {any} */ (db));
  assert.equal(counts.browse_list_rows, 3);
  assert.equal(counts.browse_search, 5);
  const rows = db.prepare('SELECT type, slug, entry, scope, grouping, year_from AS yearFrom, card FROM browse_list_rows ORDER BY type, ord').all();
  assert.deepEqual(rows.map((r) => [r.type, r.slug, r.entry, r.scope, r.yearFrom]), [
    ['elections', 'dail-eireann-1927-09-15', 'election', 'Republic of Ireland', 1927],
    ['elections', 'dail-eireann-1927-09-15-cork-borough', 'result', 'Republic of Ireland', 1927],
    ['maps', 'stormont-1920', 'map', 'Northern Ireland', 1920],
  ]);
  // A result carries its election's date and body, and names its election.
  const result = JSON.parse(String(rows[1]?.card));
  assert.equal(result.date, '1927-09-15');
  assert.deepEqual(result.election, { slug: election.slug, title: election.title });
  const words = (/** @type {string} */ docId) => db.prepare('SELECT term FROM browse_search_terms WHERE doc_id = ? ORDER BY term').all(docId).map((r) => r.term);
  assert.deepEqual(words('persons:gerry-adams-27771'), ['adams', 'gerard', 'gerry']);
  assert.deepEqual(words('parties:sinn-fein'), ['fein', 'sf', 'sinn']);
  const person = db.prepare("SELECT label, label_norm AS norm, detail, boost FROM browse_search WHERE doc_id = 'persons:gerry-adams-27771'").get();
  assert.equal(person?.norm, 'gerry adams');
  assert.equal(person?.detail, 'Sinn Féin');
  assert.ok(Number(person?.boost) > 0);
});

test('the whole-list answers go through the gate and keep their edge copy (Browse review G4)', async () => {
  const { heavyAnswer } = await import('../../packages/api/src/handlers/elections/index.js');
  const { HEAVY_ANSWER } = await import('../../packages/api/src/handlers/_records.js');
  const at = (/** @type {string} */ q) => heavyAnswer(new URL(`https://civgraph.net/_api/elections?${q}`));
  assert.equal(at('view=list'), true);
  assert.equal(at('view=list&limit=50'), false);
  assert.equal(at('view=manifest'), true);
  assert.equal(at('view=area-index'), true);
  assert.equal(at('view=record&slug=x'), false);
  assert.equal(at('key=dail-eireann__2024-11-29'), false);
  assert.deepEqual({ ...HEAVY_ANSWER }, { edgeTtl: 30 * 86400, gate: true });
});
