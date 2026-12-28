// Browse's entity pages and "what links here" (Browse review phases 2 and 3, 28 Nov 2026): the
// records build's browse_entities and browse_links (packages/loader/src/ingest-browse-entities.mjs)
// over a small database, and the search documents the lists' ingest makes of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { TABLE, createTableSql } from '@civgraph/schema';
import { ingestBrowseEntities } from '@civgraph/loader/ingest-browse-entities.mjs';
import { ingestBrowseLists } from '@civgraph/loader/ingest-browse-lists.mjs';

const TABLES = ['r_elections', 'contests', 'candidacies', 'contest_features', 'person_cards', 'map_cards', 'sources', 'register_entries', 'office_cards', 'layers',
  'election_cards', 'party_cards', 'feature_groups', 'browse_entities', 'browse_links', 'browse_search', 'browse_search_terms', 'browse_list_rows'];

/** A database with the tables, and an insert that fills the NOT NULL columns a row leaves out. */
function database() {
  const db = new DatabaseSync(':memory:');
  for (const name of TABLES) db.exec(/** @type {string} */ (createTableSql(/** @type {import('@civgraph/schema').TableSpec} */ (TABLE[name]))));
  let n = 0;
  const insert = (/** @type {string} */ table, /** @type {Record<string, unknown>} */ row) => {
    const spec = /** @type {import('@civgraph/schema').TableSpec} */ (TABLE[table]);
    const full = { ...row };
    for (const col of spec.columns) {
      if (col.notNull && full[col.name] === undefined) full[col.name] = col.name === 'ord' ? n++ : col.type === 'INTEGER' ? 0 : col.name === 'meta' || col.name === 'card' || col.name === 'record' ? '{}' : 'x';
    }
    const cols = Object.keys(full);
    db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...Object.values(full).map((v) => /** @type {any} */ (v)));
  };
  return { db, insert };
}

/** @param {DatabaseSync} db @param {string} type @param {string} slug */
const detailOf = (db, type, slug) => {
  const row = db.prepare('SELECT detail FROM browse_entities WHERE type = ? AND slug = ?').get(type, slug);
  return row ? JSON.parse(String(row['detail'])) : null;
};
/** @param {DatabaseSync} db @param {string} type @param {string} slug */
const linksOf = (db, type, slug) => db.prepare('SELECT relation, from_type AS fromType, from_slug AS fromSlug, year FROM browse_links WHERE target_type = ? AND target_slug = ? ORDER BY ord').all(type, slug)
  .map((r) => `${r['relation']} ${r['fromType']}:${r['fromSlug']}${r['year'] === null ? '' : ` ${r['year']}`}`);

/** @param {{ linkCap?: number }} [options] */
function fixture(options = {}) {
  const { db, insert } = database();
  const election = (/** @type {string} */ body, /** @type {string} */ date, /** @type {Record<string, unknown>} */ extra = {}) =>
    insert('r_elections', { key: `${body}__${date}`, slug: `${body}-${date}`, body_slug: body, date, kind: 'general', ...extra });
  // A parliament of two constituencies, redrawn in 1995 (map-a, then map-b), with a by-election.
  election('test-parliament', '1990-01-01', { body: 'Test Parliament', display_title: '1990 general election', source_map_id: 'map-a', layer_id: 'map-a-vector' });
  election('test-parliament', '1992-05-05', { body: 'Test Parliament', display_title: '1992 North by-election', kind: 'by-election', source_map_id: 'map-a', layer_id: 'map-a-vector' });
  election('test-parliament', '1995-01-01', { body: 'Test Parliament', display_title: '1995 general election', source_map_id: 'map-b', layer_id: 'map-b-vector' });
  // A council with a North of its own; a whole-area body; a referendum body.
  election('test-council', '1991-01-01', { body: 'Test Council', display_title: '1991 council election' });
  election('test-president', '1990-11-07', { body: 'Test President', display_title: '1990 presidential election' });
  election('test-president', '1997-10-30', { body: 'Test President', display_title: '1997 presidential election' });
  election('ireland-referendum', '2015-05-22', { body: 'Referendum (Ireland)', kind: null, contest_type: 'referendum' });
  const contest = (/** @type {string} */ key, /** @type {number} */ seq, /** @type {string} */ name, /** @type {Record<string, unknown>} */ extra = {}) =>
    insert('contests', { election_key: key, seq, name, slug: name.toLowerCase().replace(/\s+/g, '-'), seats_total: 1, ...extra });
  contest('test-parliament__1990-01-01', 0, 'North', { electorate: 1000, turnout_pct: 60 });
  contest('test-parliament__1990-01-01', 1, 'South');
  contest('test-parliament__1992-05-05', 0, 'North');
  contest('test-parliament__1995-01-01', 0, 'North', { seats_total: 2 });
  contest('test-parliament__1995-01-01', 1, 'South');
  contest('test-council__1991-01-01', 0, 'North', { seats_total: 5 });
  contest('test-council__1991-01-01', 1, 'East', { seats_total: 5 });
  contest('test-president__1990-11-07', 0, 'Ireland');
  contest('test-president__1997-10-30', 0, 'Ireland');
  contest('ireland-referendum__2015-05-22', 0, 'Dublin');
  contest('ireland-referendum__2015-05-22', 1, 'Cork');
  insert('contest_features', { election_key: 'test-parliament__1990-01-01', contest_seq: 0, layer_id: 'map-a-vector', feature_id: '7', feature_name: 'NORTH' });
  insert('contest_features', { election_key: 'test-parliament__1995-01-01', contest_seq: 0, layer_id: 'map-b-vector', feature_id: '3', feature_name: 'NORTH' });
  const stood = (/** @type {string} */ key, /** @type {number} */ seq, /** @type {number} */ ord, /** @type {string} */ person, /** @type {string} */ name, /** @type {string} */ party, /** @type {number} */ elected) =>
    insert('candidacies', { election_key: key, contest_seq: seq, ord, person_id: person, name, party_label: party, elected });
  stood('test-parliament__1990-01-01', 0, 0, 'p1', 'Alice Able', 'Party A', 1);
  stood('test-parliament__1990-01-01', 0, 1, 'p2', 'Bob Baker', 'Party B', 0);
  stood('test-parliament__1990-01-01', 1, 0, 'p3', 'Carol Cole', 'Party A', 1);
  stood('test-parliament__1992-05-05', 0, 0, 'p4', 'Dan Dunn', 'Party C', 0);
  stood('test-parliament__1992-05-05', 0, 1, 'p1', 'Alice Able', 'Party A', 1);
  stood('test-parliament__1995-01-01', 0, 0, 'p2', 'Bob Baker', 'Party B', 1);
  stood('test-parliament__1995-01-01', 0, 1, 'p1', 'Alice Able', 'Party A', 0);
  stood('test-parliament__1995-01-01', 1, 0, 'p3', 'Carol Cole', 'Party A', 1);
  for (const [id, slug] of [['p1', 'alice-able-p1'], ['p2', 'bob-baker-p2'], ['p3', 'carol-cole-p3'], ['p4', 'dan-dunn-p4']]) insert('person_cards', { slug, id, title: slug });
  insert('map_cards', { slug: 'map-a-slug', id: 'map-a', title: 'Constituencies 1990', card: JSON.stringify({ id: 'map-a', title: 'Constituencies 1990', provider: ['OSNI'], years: [1990] }) });
  insert('map_cards', { slug: 'map-b', id: 'map-b', title: 'Constituencies 1995', card: JSON.stringify({ id: 'map-b', title: 'Constituencies 1995', provider: ['OSNI', 'ScottMoore0'], years: [1995] }) });
  insert('map_cards', { slug: 'counties-map', id: 'counties-map', title: 'Counties', card: JSON.stringify({ id: 'counties-map', title: 'Counties' }) });
  const source = (/** @type {string} */ slug, /** @type {Record<string, unknown>} */ card) => insert('sources', { slug, card: JSON.stringify(card) });
  source('s-cso-1', { title: 'Census tables', date: '2020', category: 'Census', provider: ['CSO'] });
  source('s-cso-2', { title: 'More census tables', date: '2021-03-01', category: 'Census', provider: ['Central Statistics Office'] });
  source('s-handle', { title: 'A layer', date: '1500', category: 'Peatland', provider: ['Megan.Ryan_DAERANI', 'SpatialNIAdmin', 'Local source staging', 'Some Local Society'] });
  source('s-election', { id: 'election-source:test-parliament__1990-01-01', type: 'election-source', title: '1990 general election', date: '1990-01-01', provider: ['Test Parliament'] });
  for (let i = 0; i < 305; i += 1) source(`s-society-${i}`, { title: `Minutes ${i}`, date: String(1700 + i), category: 'Minutes', provider: ['Some Local Society'] });
  insert('register_entries', { slug: 'reg-1', card: JSON.stringify({ title: 'Alice Able - 2001-02-03', date: '2001-02-03', personSlug: 'alice-able-p1' }) });
  insert('office_cards', { slug: 'speaker', title: 'Speaker', detail: JSON.stringify({ title: 'Speaker', holders: [{ personSlug: 'alice-able-p1', name: 'Alice Able', start: '1996', end: '1999' }, { name: 'No page' }] }) });
  insert('layers', { layer_id: 'counties-map-vector', map_id: 'counties-map', kind: 'vector', record: '{}' });
  insert('layers', { layer_id: 'townlands-map-vector', map_id: 'townlands-map', kind: 'vector', record: '{}' });
  insert('layers', { layer_id: 'local-townlands-map-vector', map_id: 'local-townlands-map', kind: 'vector', record: JSON.stringify({ featureIndexUrl: '/feature-indexes/local-townlands-map-vector.json' }) });
  insert('layers', { layer_id: 'provinces-1899-vector', map_id: 'provinces-1899', kind: 'vector', record: '{}' });
  insert('layers', { layer_id: 'hidden-map-vector', map_id: 'hidden-map', kind: 'vector', record: '{}' });
  insert('layers', { layer_id: 'no-index-map-vector', map_id: 'no-index-map', kind: 'vector', record: '{}' });
  insert('map_cards', { slug: 'townlands-local', id: 'local-townlands-map', title: 'Townlands (a council)', card: JSON.stringify({ id: 'local-townlands-map', title: 'Townlands (a council)' }) });
  const dir = mkdtempSync(path.join(tmpdir(), 'civgraph-browse-entities-'));
  writeFileSync(path.join(dir, 'counties-map-vector.json'), JSON.stringify({
    layerId: 'counties-map-vector', truncated: true,
    items: [{ id: 1, name: 'Antrim', aliases: ['Antrim', 'Aontroim'], center: [-6.2, 54.8] }, { id: 2, name: 'Down', aliases: ['Down'] }, { id: 3, name: 'Antrim', aliases: [] }],
  }));
  writeFileSync(path.join(dir, 'local-townlands-map-vector.json'), JSON.stringify({ items: [{ id: 'T9', name: 'Ballymore', aliases: ['Ballymore'] }] }));
  writeFileSync(path.join(dir, 'hidden-map-vector.json'), JSON.stringify({ items: [{ id: 'S1', name: 'Kilrane', aliases: ['Kilrane'] }] }));
  writeFileSync(path.join(dir, 'provinces-1899-vector.json'), JSON.stringify({ items: [{ id: 'provinces-1899-vector-test-4', name: 'Ulster', aliases: ['Ulster', 'Cúige Uladh'] }] }));
  const catalogue = {
    subjects: [
      { id: 'counties', name: 'Counties & Provinces', series: ['counties-counties', 'counties-provinces'] },
      { id: 'settlements', name: 'Settlements & Urban Areas', series: ['settlements-none', 'settlements-unindexed', 'settlements-hidden'] },
      { id: 'townlands', name: 'Townlands', series: ['townlands-townlands'] },
    ],
    series: [
      { id: 'counties-counties', subject: 'counties', members: [{ id: 'counties-map' }, { id: 'other-counties-map' }] },
      // The primary has no layer: the next member with an index is taken, before a local map.
      { id: 'counties-provinces', subject: 'counties', members: [{ id: 'provinces-map' }, { id: 'provinces-1899' }], local: [{ id: 'local-townlands-map' }] },
      { id: 'settlements-none', subject: 'settlements', members: [{ id: 'no-layer-map' }] },
      { id: 'settlements-unindexed', subject: 'settlements', members: [{ id: 'no-index-map' }, { id: 'no-layer-map' }] },
      // The map it names, in no row, comes before its members.
      { id: 'settlements-hidden', subject: 'settlements', members: [{ id: 'no-index-map' }], placesFrom: 'hidden-map' },
      // No member has an index: the first local map with one is taken.
      { id: 'townlands-townlands', subject: 'townlands', members: [{ id: 'townlands-map' }, { id: 'no-layer-map' }], local: [{ id: 'local-townlands-map' }] },
    ],
  };
  const result = ingestBrowseEntities(/** @type {any} */ (db), { catalogue, featureIndexDir: dir, ...options });
  rmSync(dir, { recursive: true, force: true });
  return { db, result };
}

const { db, result } = fixture();

test('constituencies: one per body and name, never across bodies; whole-area and referendum bodies have none', () => {
  const slugs = db.prepare("SELECT slug FROM browse_entities WHERE type = 'constituencies' ORDER BY ord").all().map((r) => r['slug']);
  assert.deepEqual(slugs, ['test-council-east', 'test-council-north', 'test-parliament-north', 'test-parliament-south']);
  assert.equal(result.stats.byType['constituencies'], 4);
  const north = detailOf(db, 'constituencies', 'test-parliament-north');
  assert.deepEqual(north.body, { slug: 'test-parliament', name: 'Test Parliament' });
  assert.deepEqual(north.seats, { min: 1, max: 2 });
  assert.equal(north.firstYear, 1990);
  assert.equal(north.lastYear, 1995);
  assert.equal(north.contestCount, 3);
  assert.deepEqual(north.sameName, [{ slug: 'test-council-north', title: 'North', body: 'Test Council' }]);
});

test("a constituency's boundary versions are its contests' maps, by date", () => {
  const north = detailOf(db, 'constituencies', 'test-parliament-north');
  assert.deepEqual(north.versions, [
    { mapId: 'map-a', layerId: 'map-a-vector', mapSlug: 'map-a-slug', mapTitle: 'Constituencies 1990', featureId: '7', featureName: 'NORTH', from: '1990-01-01', to: '1992-05-05', contestCount: 2 },
    { mapId: 'map-b', layerId: 'map-b-vector', mapSlug: 'map-b', mapTitle: 'Constituencies 1995', featureId: '3', featureName: 'NORTH', from: '1995-01-01', to: '1995-01-01', contestCount: 1 },
  ]);
  // Its contests newest first, each its contest page's slug, with the winners.
  assert.deepEqual(north.contests.map((/** @type {{ slug: string }} */ c) => c.slug), ['test-parliament-1995-01-01-north', 'test-parliament-1992-05-05-north', 'test-parliament-1990-01-01-north']);
  assert.deepEqual(north.contests[0].winners, [{ name: 'Bob Baker', personSlug: 'bob-baker-p2', party: 'Party B' }]);
  assert.equal(north.contests[2].electorate, 1000);
  assert.deepEqual(north.representatives, [
    { name: 'Bob Baker', personSlug: 'bob-baker-p2', party: 'Party B', from: '1995-01-01', to: '1995-01-01', times: 1 },
    { name: 'Alice Able', personSlug: 'alice-able-p1', party: 'Party A', from: '1990-01-01', to: '1992-05-05', times: 2 },
  ]);
  // Its maps link back to it.
  assert.deepEqual(linksOf(db, 'maps', 'map-a-slug'), ['constituency constituencies:test-parliament-north 1992', 'constituency constituencies:test-parliament-south 1990']);
});

test('what links to a constituency: its members and candidates (once each), then its elections', () => {
  assert.deepEqual(linksOf(db, 'constituencies', 'test-parliament-north'), [
    'elected persons:bob-baker-p2 1995',
    'elected persons:alice-able-p1 1992',
    'candidate persons:dan-dunn-p4 1992',
    'election elections:test-parliament-1995-01-01-north 1995',
    'election elections:test-parliament-1992-05-05-north 1992',
    'election elections:test-parliament-1990-01-01-north 1990',
  ]);
});

test('bodies: terms from one general election to the next, with their by-elections and parties', () => {
  const slugs = db.prepare("SELECT slug FROM browse_entities WHERE type = 'bodies' ORDER BY ord").all().map((r) => r['slug']);
  assert.deepEqual(slugs, ['test-council', 'test-parliament', 'test-president']);
  const body = detailOf(db, 'bodies', 'test-parliament');
  assert.equal(body.electionCount, 3);
  assert.equal(body.generalCount, 2);
  assert.equal(body.byElectionCount, 1);
  assert.equal(body.constituencyCount, 2);
  assert.deepEqual(body.terms.map((/** @type {{ from: string, to: string | null }} */ t) => [t.from, t.to]), [['1990-01-01', '1995-01-01'], ['1995-01-01', null]]);
  assert.deepEqual(body.terms[0].byElections, [{ electionSlug: 'test-parliament-1992-05-05', title: '1992 North by-election', date: '1992-05-05' }]);
  assert.deepEqual(body.terms[0].parties, [{ name: 'Party A', seats: 2 }]);
  assert.equal(body.terms[1].seats, 3);
  assert.equal(detailOf(db, 'bodies', 'test-president').constituencyCount, 0);
  assert.equal(detailOf(db, 'bodies', 'ireland-referendum'), null);
  // An election source is linked to its body, not made a publisher.
  assert.deepEqual(linksOf(db, 'bodies', 'test-parliament'), [
    'election elections:test-parliament-1995-01-01 1995', 'election elections:test-parliament-1992-05-05 1992', 'election elections:test-parliament-1990-01-01 1990',
    'source sources:s-election 1990',
  ]);
});

test('publishers: resolved through the registries, an alias kept, handles and election bodies skipped', () => {
  const slugs = db.prepare("SELECT slug FROM browse_entities WHERE type = 'publishers' ORDER BY ord").all().map((r) => r['slug']);
  assert.deepEqual(slugs, ['cso', 'osni', 'some-local-society']);
  const cso = detailOf(db, 'publishers', 'cso');
  assert.equal(cso.title, 'Central Statistics Office');
  assert.equal(cso.registryId, 'cso');
  assert.deepEqual(cso.aliases, ['Central Statistics Office', 'CSO']);
  assert.equal(cso.sourceCount, 2);
  assert.deepEqual(cso.sources.map((/** @type {{ slug: string }} */ s) => s.slug), ['s-cso-2', 's-cso-1']);
  assert.deepEqual(cso.categories, [{ name: 'Census', count: 2 }]);
  assert.deepEqual(detailOf(db, 'publishers', 'osni').maps, [{ slug: 'map-a-slug', title: 'Constituencies 1990' }, { slug: 'map-b', title: 'Constituencies 1995' }]);
  // System accounts (a login, an administrator account, a staging placeholder) are no publishers.
  for (const name of ['Megan.Ryan_DAERANI', 'ScottMoore0', 'SpatialNIAdmin', 'Local source staging']) {
    assert.ok(!slugs.some((slug) => detailOf(db, 'publishers', slug).aliases.includes(name)), name);
  }
});

test("a page's long list is cut with its full count; its links are all kept, the most recent first", () => {
  const society = detailOf(db, 'publishers', 'some-local-society');
  assert.equal(society.sourceCount, 306);
  assert.equal(society.sources.length, 300);
  assert.equal(society.sources[0].slug, 's-society-304');
  const links = linksOf(db, 'publishers', 'some-local-society');
  assert.equal(links.length, 306);
  assert.equal(links[0], 'source sources:s-society-304 2004');
  assert.equal(links[305], 'source sources:s-handle 1500');
  // The safety cap keeps the most recent of a relation for a target.
  const capped = fixture({ linkCap: 2 }).db;
  assert.deepEqual(linksOf(capped, 'publishers', 'some-local-society'), ['source sources:s-society-304 2004', 'source sources:s-society-303 2003']);
});

test("a record's own links: an election to its body and constituency, a person to a constituency, a source and a map to their publishers", () => {
  const from = (/** @type {string} */ type, /** @type {string} */ slug) => db.prepare('SELECT target_type AS t, target_slug AS s, relation AS r FROM browse_links WHERE from_type = ? AND from_slug = ? ORDER BY target_type, ord').all(type, slug)
    .map((x) => `${x['r']} ${x['t']}:${x['s']}`);
  assert.deepEqual(from('elections', 'test-parliament-1990-01-01'), ['election bodies:test-parliament']);
  assert.deepEqual(from('elections', 'test-parliament-1990-01-01-north'), ['election constituencies:test-parliament-north']);
  assert.deepEqual(from('persons', 'alice-able-p1'), ['elected constituencies:test-parliament-north']);
  assert.deepEqual(from('sources', 's-cso-1'), ['source publishers:cso']);
  assert.deepEqual(from('sources', 's-election'), ['source bodies:test-parliament']);
  assert.deepEqual(from('maps', 'map-b'), ['map publishers:osni']);
});

test("places: one map's features for each of the catalogue's place series, the primary first, and what is missing said", () => {
  assert.deepEqual(result.stats.places, [
    { subject: 'Counties & Provinces', series: 'counties-counties', primary: 'counties-map', mapId: 'counties-map', layerId: 'counties-map-vector', places: 3, truncated: true },
    { subject: 'Counties & Provinces', series: 'counties-provinces', primary: 'provinces-map', mapId: 'provinces-1899', layerId: 'provinces-1899-vector', places: 1, fallback: true },
    { subject: 'Settlements & Urban Areas', series: 'settlements-none', primary: 'no-layer-map', mapId: 'no-layer-map', layerId: null, places: 0, missing: 'no layer' },
    { subject: 'Settlements & Urban Areas', series: 'settlements-unindexed', primary: 'no-index-map', mapId: 'no-index-map', layerId: 'no-index-map-vector', places: 0, missing: 'no feature index' },
    { subject: 'Settlements & Urban Areas', series: 'settlements-hidden', primary: 'no-index-map', mapId: 'hidden-map', layerId: 'hidden-map-vector', places: 1, fallback: true },
    { subject: 'Townlands', series: 'townlands-townlands', primary: 'townlands-map', mapId: 'local-townlands-map', layerId: 'local-townlands-map-vector', places: 1, fallback: true },
  ]);
  // A place from a fallback map names the map and layer it came from.
  const townland = detailOf(db, 'places', 'ballymore-t9');
  assert.equal(townland.kind, 'Townlands');
  assert.equal(townland.mapSlug, 'townlands-local');
  assert.equal(townland.layerId, 'local-townlands-map-vector');
  // A feature numbered under its layer's old id keeps that id; its slug takes the new spelling
  // (no "-test"), and the old slug is no record of its own (the page answers it with a 301).
  const ulster = detailOf(db, 'places', 'ulster-provinces-1899-vector-4');
  assert.deepEqual(ulster.aliases, ['Cúige Uladh']);
  assert.equal(ulster.featureId, 'provinces-1899-vector-test-4');
  assert.equal(detailOf(db, 'places', 'ulster-provinces-1899-vector-test-4'), null);
  const antrim = detailOf(db, 'places', 'antrim-1');
  assert.deepEqual(antrim, {
    slug: 'antrim-1', title: 'Antrim', kind: 'Counties & Provinces', aliases: ['Aontroim'], mapSlug: 'counties-map', mapTitle: 'Counties',
    layerId: 'counties-map-vector', featureId: '1', center: [-6.2, 54.8], sameName: [{ slug: 'antrim-3', title: 'Antrim', kind: 'Counties & Provinces' }],
  });
});

test("a map's places link to it, every one", () => {
  assert.deepEqual(linksOf(db, 'maps', 'counties-map'), ['place places:antrim-1', 'place places:antrim-3', 'place places:down-2']);
  assert.deepEqual(linksOf(db, 'maps', 'townlands-local'), ['place places:ballymore-t9']);
});

test('register entries and offices link to the persons they name', () => {
  assert.deepEqual(linksOf(db, 'persons', 'alice-able-p1'), ['register-entry register-interests:reg-1 2001', 'office-holder offices:speaker 1996']);
});

test('the search index takes the new types, each with its line of facts', () => {
  ingestBrowseLists(/** @type {any} */ (db));
  const doc = (/** @type {string} */ id) => db.prepare('SELECT label, detail, boost FROM browse_search WHERE doc_id = ?').get(id);
  assert.deepEqual({ ...doc('constituencies:test-parliament-north') }, { label: 'North', detail: 'Test Parliament', boost: 45 });
  assert.deepEqual({ ...doc('bodies:test-parliament') }, { label: 'Test Parliament', detail: 'Northern Ireland', boost: 80 });
  assert.deepEqual({ ...doc('publishers:cso') }, { label: 'Central Statistics Office', detail: 'CSO · IE', boost: 35 });
  assert.deepEqual({ ...doc('places:antrim-1') }, { label: 'Antrim', detail: 'Counties & Provinces', boost: 10 });
  const words = db.prepare("SELECT term FROM browse_search_terms WHERE doc_id = 'publishers:cso' ORDER BY term").all().map((r) => r['term']);
  assert.deepEqual(words, ['central', 'cso', 'office', 'statistics']);
});
