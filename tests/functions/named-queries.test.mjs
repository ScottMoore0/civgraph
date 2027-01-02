// The Functions' named queries (REFACTOR-PLAN.md item 4, storage slice ST-6).
//
// Every SQL string the Functions run lives in packages/api/src/queries/, one module per table
// group, and reaches the database only through the RecordStore (packages/storage/). This
// file holds that in place:
//   1. the boundary: no Function file outside packages/storage/ calls an engine API
//      (`.prepare(`, `.withSession(`) on a binding, apart from the pinned
//      list of files not yet moved (ST-5 moves them one route per commit and shrinks the list);
//   2. every named query, and every query builder over its sample arguments, prepares on its
//      database: the local records build (tmp/records/civgraph-records.sqlite; skipped without
//      one), or PRONI's schema in memory;
//   3. the dialect: the SQLite-only features the queries use are listed here, so a database swap
//      (plan ST-8) knows exactly what it would have to replace, and a new feature is a decision.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT } from '@civgraph/config/node';

const FUNCTIONS = path.join(REPO_ROOT, 'functions');
const QUERIES = path.join(REPO_ROOT, 'packages', 'api', 'src', 'queries');
const DB = path.join(REPO_ROOT, 'tmp/records/civgraph-records.sqlite');

/** Function files that still call D1 directly (ST-5 empties this list). */
const NOT_YET_ON_THE_ADAPTER = [
];

/**
 * Sample arguments for each query builder (a named query that is a function), by
 * `<module>.<GROUP>.<name>`. A builder without samples fails the test: add them here.
 */
const BUILDER_SAMPLES = {
  'cards.CARDS.bySlug': [['person_cards', 'card AS record'], ['sources', 'card AS record'], ['register_entries', 'card AS record']],
  'cards.CARDS.byAlias': [['person_cards', 'card AS record', 'person_aliases'], ['sources', 'card AS record', 'source_aliases']],
  'cards.CARDS.facets': [['person_cards_facets'], ['sources_facets']],
  'cards.CARDS.page': [['person_cards', 'card AS record', '', 'ord', 0], ['person_cards', 'card AS record', 'WHERE elected = ?1', 'title_norm', 1]],
  'cards.CARDS.count': [['person_cards', ''], ['register_entries', 'WHERE elected_body = ?1']],
  'cards.PERSONS.partyFilter': [[['?1', '?2']]],
  'cards.PERSONS.partyFilterFromCards': [[['?1', '?2']]],
  'parties.PARTIES.membersCount': [[1], [3]],
  'parties.PARTIES.membersPage': [[1], [3]],
  'graph.GRAPH.search': [[0, 200], [2, 50]],
  'graph.GRAPH.browseKeys': [[1], [3]],
  'proni.PRONI.levelCounts': [[true, '', []], [false, ' LEFT JOIN ext ON ext.ref = p.ref', ['p.level = ?', 'ext.ext_end_year >= ?']]],
  'proni.PRONI.count': [[true, '', ['p.ref LIKE ?']], [false, '', ["p.parent = ''"]]],
  'proni.PRONI.exportPage': [[true, []], [false, ['p.access = ?']]],
  'proni.PRONI.exactRef': [[160]],
  'proni.PRONI.searchMatched': [[160, [], 'bm25(proni_fts)', 'ASC', true], [160, ['p.level = ?'], 'p.title', 'ASC', false], [160, ['ext.ext_end_year >= ?'], 'ext.ext_start_year', 'DESC', false]],
  'proni.PRONI.searchTop': [[160]],
  'proni.PRONI.searchWalk': [[160, 'DESC', [], []], [160, 'ASC', ['p.start_year <= ?'], ['w.r LIKE ?', 'w.e >= ?']]],
  'proni.PRONI.node': [[0], [3]],
  'proni.PRONI.countYearsOnly': [[['ext.ext_end_year >= ?', 'ext.ext_start_year <= ?']]],
  'proni.PRONI.searchFiltered': [[160, ["p.parent = ''"], 'p.ref ASC']],
  'qub.QUB.searchMatched': [[[], 'bm25(qub_fts, 10.0, 4.0, 3.0, 1.0, 0.0)', 'ASC'], [['q.year >= ?', 'q.year <= ?'], 'coalesce(q.year, -1)', 'DESC']],
  'speeches.SPEECHES.byDate': [['newest'], ['oldest']],
  'qub.QUB.searchFiltered': [[['q.year >= ?'], 'q.year ASC, q.mms_id']],
  'qub.QUB.countMatched': [[[]], [['q.year <= ?']]],
  'qub.QUB.countFiltered': [[['q.year >= ?']]],
  'qub.QUB.exportPage': [[true, []], [false, ['q.year >= ?']], [false, []]],
  'libraries.LIBRARIES.searchMatched': [[[], 'bm25(lib_work_fts, 10.0, 4.0, 3.0, 1.0, 0.0)', 'ASC'], [['q.year >= ?', 'q.format IN (?, ?)'], 'q.sort_title', 'DESC']],
  'libraries.LIBRARIES.countMatched': [[[]], [['q.year <= ?']]],
  'libraries.LIBRARIES.exportPage': [[[]], [['q.year >= ?']]],
  'cards.SHARDS.page': [['person_cards'], ['sources'], ['register_entries']],
  'maps.MAPS.headParts': [['catalogue_parts'], ['layer_parts']],
  'maps.MAPS.headOrds': [['catalogue_parts'], ['layer_parts']],
  'elections.ELECTION_CARDS.bodyFilter': [[['?1'], ['?2']]],
  'elections.ELECTION_CARDS.decadeFilter': [[['?1', '?2']]],
  'elections.ELECTION_CARDS.wordFilter': [['?1']],
  'elections.ELECTION_CARDS.list': [['WHERE list_card IS NOT NULL', ''], ['WHERE decade IN (?1) AND list_card IS NOT NULL', ' LIMIT 50 OFFSET 0']],
  'elections.ELECTION_CARDS.listCount': [['WHERE list_card IS NOT NULL']],
  'browse-lists.FIND.page': [[[['?3', '?4']], null, '?5', '?6'], [[['?3', '?4'], ['?5', '?6']], '?7', '?8', '?9']],
  'browse-lists.FIND.counts': [[[['?1', '?2']]], [[['?1', '?2'], ['?3', '?4']]]],
  'browse-lists.GROUPS.filter': [[['?1', '?2'], ['?3', '?4', '?5'], false], [['?1', '?2'], ['?3', '?4', '?5'], true]],
  'browse-lists.LISTS.page': [['', 'ord, slug', 1], [' AND scope IN (?2) AND year_to >= ?3', 'date IS NULL, date DESC, ord, slug', 3]],
  'browse-lists.LISTS.count': [[''], [' AND search_norm LIKE ?2']],
  'browse-lists.LISTS.facet': [['scope', 'scope', ''], ['body_slug', 'body', ' AND kind IN (?2)']],
  'browse-lists.LISTS.years': [[''], [' AND grouping IN (?2)']],
  'browse-lists.LISTS.csv': [['', 'ord, slug', 1], [' AND entry IN (?2)', 'title IS NULL, title ASC, ord, slug', 2]],
};

/**
 * Query modules for a database other than the records one (D1 civgraph-records), with its schema:
 * PRONI (D1 civgraph-proni) as scripts/records/proni/build-proni-d1.py loads it (the same schema
 * as api-v1-contracts.test.mjs's fixture).
 */
const DATABASES = {
  proni: `CREATE TABLE proni (ref TEXT NOT NULL, title TEXT, dates TEXT, slug TEXT, level TEXT, parent TEXT, parent_slug TEXT,
             has_children INTEGER, fond TEXT, description TEXT, access TEXT, digital_record TEXT, start_year INTEGER, end_year INTEGER);
           CREATE INDEX proni_years_asc ON proni(start_year, ref, end_year);
           CREATE INDEX proni_years_desc ON proni(start_year DESC, ref, end_year);
           CREATE VIRTUAL TABLE proni_fts USING fts5(ref, title, dates, description, content='proni', content_rowid='rowid', prefix='2 3', tokenize='unicode61 remove_diacritics 2');
           CREATE TABLE ext (ref TEXT PRIMARY KEY, ext_start_date TEXT, ext_end_date TEXT, ext_start_year INTEGER, ext_end_year INTEGER,
             ext_circa INTEGER, ext_estimated INTEGER, ext_bound TEXT, ext_undated INTEGER, ext_display TEXT);`,
  // The Lawmakers speech search (SPEECHES_<BODY>_DB, local only) as scripts/records/speeches/build-speeches-db.py builds it.
  speeches: `CREATE TABLE speeches (speech_id TEXT NOT NULL, body TEXT NOT NULL, date TEXT NOT NULL, year INTEGER NOT NULL, section INTEGER,
             ord INTEGER NOT NULL, lang TEXT NOT NULL, debate_title TEXT, speaker_name TEXT, speaker_key TEXT, person_id TEXT, ext_id TEXT,
             party TEXT, constituency TEXT, role TEXT, n_words INTEGER, text TEXT NOT NULL, source_url TEXT, facets TEXT NOT NULL);
           CREATE TABLE speech_speakers (speaker_key TEXT PRIMARY KEY, name TEXT NOT NULL, person_id TEXT, ext_id TEXT, party TEXT,
             speeches INTEGER NOT NULL, words INTEGER NOT NULL, first_date TEXT, last_date TEXT);
           CREATE TABLE speech_parties (party TEXT PRIMARY KEY, speeches INTEGER NOT NULL, words INTEGER NOT NULL, first_date TEXT, last_date TEXT);
           CREATE TABLE speech_years (year INTEGER PRIMARY KEY, speeches INTEGER NOT NULL, words INTEGER NOT NULL, first_rowid INTEGER NOT NULL, last_rowid INTEGER NOT NULL);
           CREATE TABLE speech_stats (key TEXT PRIMARY KEY, value TEXT NOT NULL);
           CREATE VIRTUAL TABLE speeches_fts USING fts5(text, facets, content='speeches', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2');`,
  // The Independent QUB Catalogue (QUB_DB, local only) as scripts/records/qub/build-qub-db.py builds it.
  qub: `CREATE TABLE qub (mms_id TEXT NOT NULL, title TEXT, author TEXT, imprint TEXT, year INTEGER, date_text TEXT, format TEXT,
             language TEXT, shelf TEXT, subjects TEXT, notes TEXT, facets TEXT, scope INTEGER NOT NULL, tags TEXT, scope_reason TEXT,
             scope_method TEXT, detail TEXT);
           CREATE TABLE qub_stats (key TEXT PRIMARY KEY, n INTEGER NOT NULL);
           CREATE VIRTUAL TABLE qub_fts USING fts5(title, author, subjects, notes, facets, content='qub', content_rowid='rowid', prefix='2 3', tokenize='unicode61 remove_diacritics 2');`,
};

// The Irish University Libraries Search (LIBRARY_DB, not bound yet): the schema files scripts/records/library/build_app_db.py builds from.
DATABASES.libraries = ['library-schema.sql', 'library-fts.sql']
  .map((f) => readFileSync(path.join(REPO_ROOT, 'scripts', 'records', 'library', f), 'utf8')).join('\n');

/** Builders that return a clause, not a statement: prepared inside this statement. */
const FRAGMENTS = {
  'elections.ELECTION_CARDS.bodyFilter': 'SELECT 1 FROM election_cards WHERE ',
  'elections.ELECTION_CARDS.decadeFilter': 'SELECT 1 FROM election_cards WHERE ',
  'elections.ELECTION_CARDS.wordFilter': 'SELECT 1 FROM election_cards WHERE ',
  'browse-lists.GROUPS.filter': 'SELECT 1 FROM sources WHERE ',
  'cards.PERSONS.partyFilter': 'SELECT 1 FROM person_cards WHERE ',
  'cards.PERSONS.partyFilterFromCards': 'SELECT 1 FROM person_cards WHERE ',
};

/**
 * The SQLite-only features the named queries use, each with a pattern. The test computes the set
 * from the queries and compares it with this list both ways.
 */
const DIALECT = {
  'numbered parameters (?1)': /\?\d/,
  'json_each()': /\bjson_each\s*\(/i,
  'json_extract()': /\bjson_extract\s*\(/i,
  'json_group_array()': /\bjson_group_array\s*\(/i,
  'json_object()': /\bjson_object\s*\(/i,
  'json_array_length()': /\bjson_array_length\s*\(/i,
  'COLLATE NOCASE': /\bCOLLATE\s+NOCASE\b/i,
  'GLOB': /\bGLOB\b/,
  'instr()': /\binstr\s*\(/i,
  'printf()': /\bprintf\s*\(/i,
  'group_concat()': /\bgroup_concat\s*\(/i,
  'rowid': /\browid\b/i,
  'FTS MATCH': /\bMATCH\b/,
  'bm25()': /\bbm25\s*\(/i,
  'snippet()': /\bsnippet\s*\(/i,
  'row values ((a, b) < (?, ?))': /\)\s*(<|>|<=|>=)\s*\(\?/,
  'INSERT OR': /\bINSERT\s+OR\b/i,
  'LIMIT/OFFSET': /\bOFFSET\b/i,
};
/** What the queries use today (keep sorted). */
const DIALECT_USED = [
  'FTS MATCH',
  'GLOB', // countedElections: the round cards by key pattern, through election_cards_key (w53-council-rounds)
  'LIMIT/OFFSET',
  'bm25()',
  'json_array_length()', // countedElections: the polls a round card lists
  'json_each()',
  'json_extract()',
  'json_group_array()', // contestLiterature: an item's candidates with their person ids (w40-leaflets; D1 is SQLite with JSON1)
  'json_object()',
  'numbered parameters (?1)',
  'row values ((a, b) < (?, ?))',
  'rowid',
  'snippet()',
];

const walk = (dir, out = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
};
const rel = (file) => path.relative(FUNCTIONS, file).split(path.sep).join('/');

async function namedQueries() {
  /** @type {{ name: string, sql: string, database: string }[]} */
  const queries = [];
  const missingSamples = [];
  // tables.js holds table names, not queries
  for (const file of readdirSync(QUERIES).filter((f) => f.endsWith('.js') && f !== 'tables.js').sort()) {
    const mod = await import(pathToFileURL(path.join(QUERIES, file)).href);
    const base = file.replace(/\.js$/, '');
    const database = DATABASES[base] ? base : 'records';
    for (const [group, value] of Object.entries(mod)) {
      if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.isFrozen(value)) continue;
      for (const [name, query] of Object.entries(value)) {
        const id = `${base}.${group}.${name}`;
        if (typeof query === 'string') queries.push({ name: id, sql: query, database });
        else if (typeof query === 'function') {
          const samples = BUILDER_SAMPLES[id];
          if (!samples) { missingSamples.push(id); continue; }
          samples.forEach((args, i) => queries.push({ name: `${id}#${i}`, sql: (FRAGMENTS[id] || '') + query(...args), database }));
        }
      }
    }
  }
  return { queries, missingSamples };
}

test('only packages/storage/ calls the D1 engine API (the files not yet moved are pinned)', () => {
  // A RecordStore has batch() too; an engine batch needs prepare() first.
  const engine = /\.(prepare|withSession)\s*\(/;
  const calling = [...walk(FUNCTIONS), ...walk(path.join(REPO_ROOT, 'packages', 'api', 'src'))]
    .filter((f) => engine.test(readFileSync(f, 'utf8').replace(/^\s*(\/\/|\*).*$/gm, '')))
    .map(rel)
    .sort();
  assert.deepEqual(calling, [...NOT_YET_ON_THE_ADAPTER].sort(),
    'a file left the list (remove it from NOT_YET_ON_THE_ADAPTER) or a new one calls D1 directly (use the RecordStore and a named query)');
});

test('every query builder has sample arguments', async () => {
  const { missingSamples } = await namedQueries();
  assert.deepEqual(missingSamples, [], 'add samples to BUILDER_SAMPLES');
});

test('the named queries use exactly the listed SQLite-only features', async () => {
  const { queries } = await namedQueries();
  assert.ok(queries.length > 0);
  const used = Object.entries(DIALECT).filter(([, re]) => queries.some((q) => re.test(q.sql))).map(([name]) => name).sort();
  assert.deepEqual(used, [...DIALECT_USED].sort());
});

async function prepareAll(database, db) {
  const { queries } = await namedQueries();
  const failures = [];
  const mine = queries.filter((q) => q.database === database);
  assert.ok(mine.length > 0, `no ${database} queries`);
  for (const q of mine) {
    try { db.prepare(q.sql); } catch (error) { failures.push(`${q.name}: ${error.message}`); }
  }
  assert.deepEqual(failures, []);
}

test('every records query prepares on the records build', { skip: !existsSync(DB) && 'no records build (npm run records:build)' }, async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(DB, { readOnly: true });
  try { await prepareAll('records', db); } finally { db.close(); }
});

test('every PRONI query prepares on the PRONI schema', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(DATABASES.proni);
    await prepareAll('proni', db);
  } finally { db.close(); }
});

test('every QUB catalogue query prepares on the QUB schema', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(DATABASES.qub);
    await prepareAll('qub', db);
  } finally { db.close(); }
});

test('every speech-search query prepares on the speeches schema', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(DATABASES.speeches);
    await prepareAll('speeches', db);
  } finally { db.close(); }
});

test('no Function file outside the named queries holds a whole SQL statement', () => {
  // A string that starts a statement. Clause fragments assembled at run time (the generic filters
  // of _browse-index.js, PRONI's buildFilters/buildMatch, a WHERE joined from named filters) are
  // not statements and stay where they are.
  const statement = /['"`]\s*(SELECT|INSERT|UPDATE|DELETE|REPLACE|WITH|CREATE|DROP|ALTER)\s/;
  const holding = [...walk(FUNCTIONS), ...walk(path.join(REPO_ROOT, 'packages', 'api', 'src'))]
    .filter((f) => !f.startsWith(QUERIES + path.sep))
    .filter((f) => statement.test(readFileSync(f, 'utf8').replace(/^\s*(\/\/|\*).*$/gm, '')))
    .map((f) => path.relative(REPO_ROOT, f).split(path.sep).join('/'))
    .sort();
  assert.deepEqual(holding, [], 'move the statement into packages/api/src/queries/ as a named query');
});

test('the stats figures are named queries, one per figure /_api/stats answers', async () => {
  const { STATS } = await import(pathToFileURL(path.join(QUERIES, 'stats.js')).href);
  // The elections by type (w53-display-fixes, owner 13 Dec 2026): counts of r_elections by
  // contest_type and kind, the split build-site-stats.mjs makes (core's election-type-counts.mjs);
  // generalElections, like countedElections, counts a round of council polls once (below).
  assert.deepEqual(Object.keys(STATS), ['elections', 'generalElections', 'byElections', 'recallPetitions', 'electionContests', 'candidacies', 'people', 'cataloguedSources', 'parties', 'registerEntries', 'divisions', 'graphEntities', 'countedElections']);
  const { countedElections, generalElections, ...counts } = STATS;
  for (const sql of Object.values(counts)) assert.match(sql, /^SELECT COUNT\(\*\) AS n FROM \w+( WHERE (contest_type|kind) = '[a-z-]+'( AND kind = '[a-z-]+')?)?$/);
  assert.ok(countedElections);
  assert.ok(generalElections);
  // They prepare on the tables as the schema writes them.
  const { DatabaseSync } = await import('node:sqlite');
  const { TABLE, createTableSql } = await import('@civgraph/schema');
  const db = new DatabaseSync(':memory:');
  try {
    for (const name of ['r_elections', 'election_cards']) db.exec(createTableSql(TABLE[name]));
    for (const key of ['elections', 'generalElections', 'byElections', 'recallPetitions', 'countedElections']) assert.equal(db.prepare(STATS[key]).get()?.n, 0, key);
  } finally { db.close(); }
});

test('the elections by type split countedElections: a round of council polls is one general election', async () => {
  // Over the schema (w53 landing, council rounds with the type split): the three add up with the
  // rest (referendums) to countedElections, as build-site-stats.mjs counts them for the About page.
  const { DatabaseSync } = await import('node:sqlite');
  const { TABLE, createTableSql } = await import('@civgraph/schema');
  const { STATS } = await import(pathToFileURL(path.join(QUERIES, 'stats.js')).href);
  const db = new DatabaseSync(':memory:');
  try {
    for (const name of ['r_elections', 'election_cards']) db.exec(createTableSql(TABLE[name]));
    const file = db.prepare("INSERT INTO r_elections (key, slug, body_slug, date, contest_type, kind, ord, meta, row_hash, row_hash_n) VALUES (?, ?, ?, ?, ?, ?, 0, '{}', 'h', 0)");
    // Three 1949 council polls (one round), a Westminster election, a council by-election (never
    // in a round), a recall petition (kind "by-election") and a referendum.
    for (const [key, contestType, kind] of [
      ['antrim-county-council__1949-05-12', 'election', 'general'],
      ['armagh-county-council__1949-05-12', 'election', 'general'],
      ['lurgan-borough-council__1949-05-18', 'election', 'general'],
      ['house-of-commons-of-the-united-kingdom__1950-02-23', 'election', 'general'],
      ['bangor-borough-council__1950-03-01', 'election', 'by-election'],
      ['north-antrim-recall__2018-09-19', 'recall-petition', 'by-election'],
      ['referendum__1998-05-22', 'referendum', 'referendum'],
    ]) {
      const [body, date] = key.split('__');
      file.run(key, key, body, date, contestType, kind);
    }
    const card = db.prepare("INSERT INTO election_cards (slug, key, ord, card, row_hash, row_hash_n) VALUES (?, ?, 0, ?, 'h', 0)");
    card.run('ni-local-1949', 'ni-local__1949', JSON.stringify({ roundKeys: ['antrim-county-council__1949-05-12', 'armagh-county-council__1949-05-12', 'lurgan-borough-council__1949-05-18'] }));
    card.run('antrim-county-council-1949-05-12', 'antrim-county-council__1949-05-12', JSON.stringify({}));
    const n = (/** @type {string} */ name) => db.prepare(STATS[name]).get()?.n;
    assert.equal(n('elections'), 7);
    assert.equal(n('countedElections'), 5);
    assert.equal(n('generalElections'), 2);
    assert.equal(n('byElections'), 1);
    assert.equal(n('recallPetitions'), 1);
  } finally { db.close(); }
});

test("countedElections counts a year's council polls once, as their round, through the key index", async () => {
  // Over the schema: the files less the polls a round card lists, plus one per round card.
  const { DatabaseSync } = await import('node:sqlite');
  const { TABLE, createTableSql } = await import('@civgraph/schema');
  const { STATS } = await import(pathToFileURL(path.join(QUERIES, 'stats.js')).href);
  const db = new DatabaseSync(':memory:');
  try {
    for (const name of ['r_elections', 'election_cards']) db.exec(createTableSql(TABLE[name]));
    const file = db.prepare("INSERT INTO r_elections (key, slug, body_slug, date, ord, meta, row_hash, row_hash_n) VALUES (?, ?, ?, ?, 0, '{}', 'h', 0)");
    // Three 1949 council polls, a Westminster election, a Republic local election, a by-election.
    for (const key of ['antrim-county-council__1949-05-12', 'armagh-county-council__1949-05-12', 'lurgan-borough-council__1949-05-18',
      'house-of-commons-of-the-united-kingdom__1950-02-23', 'ireland-local__1999-06-11', 'bangor-borough-council__1950-03-01']) {
      const [body, date] = key.split('__');
      file.run(key, key, body, date);
    }
    const card = db.prepare("INSERT INTO election_cards (slug, key, ord, card, row_hash, row_hash_n) VALUES (?, ?, 0, ?, 'h', 0)");
    card.run('ni-local-1949', 'ni-local__1949', JSON.stringify({ roundKeys: ['antrim-county-council__1949-05-12', 'armagh-county-council__1949-05-12', 'lurgan-borough-council__1949-05-18'] }));
    card.run('ireland-local-1999-06-11', 'ireland-local__1999-06-11', JSON.stringify({ title: '1999 Irish local elections' }));
    card.run('antrim-county-council-1949-05-12', 'antrim-county-council__1949-05-12', JSON.stringify({}));
    assert.equal(db.prepare(STATS.elections).get()?.n, 6);
    assert.equal(db.prepare(STATS.countedElections).get()?.n, 4);
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${STATS.countedElections}`).all().map((r) => String(r.detail)).join(' ');
    assert.match(plan, /election_cards_key/);
  } finally { db.close(); }
});

test('countedElections and generalElections add the elections held as party totals on days of their own', async () => {
  // w62-1901-cork (owner, 22 Dec 2026): an election is counted when Civgraph holds who won its
  // seats, by candidate or by party. A party-totals card has no r_elections row; one on an Irish
  // local elections day (partyTotals.sameDayRound) is counted with that day.
  const { DatabaseSync } = await import('node:sqlite');
  const { TABLE, createTableSql } = await import('@civgraph/schema');
  const { STATS } = await import(pathToFileURL(path.join(QUERIES, 'stats.js')).href);
  const db = new DatabaseSync(':memory:');
  try {
    for (const name of ['r_elections', 'election_cards']) db.exec(createTableSql(TABLE[name]));
    db.prepare("INSERT INTO r_elections (key, slug, body_slug, date, contest_type, kind, ord, meta, row_hash, row_hash_n) VALUES (?, ?, ?, ?, 'election', 'general', 0, '{}', 'h', 0)")
      .run('ireland-local__1942-08-19', 'ireland-local__1942-08-19', 'ireland-local', '1942-08-19');
    const card = db.prepare("INSERT INTO election_cards (slug, key, body_slug, ord, card, row_hash, row_hash_n) VALUES (?, ?, 'cork-corporation', 0, ?, 'h', 0)");
    card.run('cork-corporation-1929-03-20', 'cork-corporation__1929-03-20', JSON.stringify({ partyTotalsOnly: true, partyTotals: {} }));
    card.run('cork-corporation-1942-08-19', 'cork-corporation__1942-08-19', JSON.stringify({ partyTotalsOnly: true, partyTotals: { sameDayRound: 'ireland-local__1942-08-19' } }));
    const n = (/** @type {string} */ name) => db.prepare(STATS[name]).get()?.n;
    assert.equal(n('elections'), 1);
    assert.equal(n('countedElections'), 2);
    assert.equal(n('generalElections'), 2);
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${STATS.countedElections}`).all().map((r) => String(r.detail)).join(' ');
    assert.match(plan, /election_cards_body/);
  } finally { db.close(); }
});

test('the Browse entity and link queries prepare on their tables as the schema writes them', async () => {
  // Over the schema, not the local build: a build from before migration 0008 lacks the tables.
  const { DatabaseSync } = await import('node:sqlite');
  const { TABLE, createTableSql } = await import('@civgraph/schema');
  const { BROWSE_ENTITIES, BROWSE_LINKS } = await import(pathToFileURL(path.join(QUERIES, 'browse-entities.js')).href);
  const db = new DatabaseSync(':memory:');
  try {
    for (const name of ['browse_entities', 'browse_links']) db.exec(createTableSql(TABLE[name]));
    const failures = [];
    for (const [name, sql] of Object.entries({ ...BROWSE_ENTITIES, ...BROWSE_LINKS })) {
      try { db.prepare(sql); } catch (error) { failures.push(`${name}: ${error.message}`); }
    }
    assert.deepEqual(failures, []);
    assert.deepEqual(Object.keys(BROWSE_ENTITIES), ['bySlug', 'page', 'count', 'any']);
    assert.deepEqual(Object.keys(BROWSE_LINKS), ['forTarget', 'forRelation', 'counts', 'fromSource']);
    // A page's own links are read through their index, not a scan of every link.
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${BROWSE_LINKS.fromSource}`).all().map((r) => String(r.detail)).join(' ');
    assert.match(plan, /browse_links_from/);
  } finally { db.close(); }
});

test('the record pages\' own queries prepare on the tables the migrations write', async () => {
  // Over the migrations, not the local build: a build from before migration 0008 lacks browse_entities.
  const { DatabaseSync } = await import('node:sqlite');
  const { migrationFiles } = await import('@civgraph/loader/db.mjs');
  const { RECORD_PAGE_QUERIES } = await import(pathToFileURL(path.join(QUERIES, 'record-pages.js')).href);
  const db = new DatabaseSync(':memory:');
  try {
    for (const file of migrationFiles()) db.exec(readFileSync(file, 'utf8'));
    const failures = [];
    for (const [name, sql] of Object.entries(RECORD_PAGE_QUERIES)) {
      try { db.prepare(sql); } catch (error) { failures.push(`${name}: ${error.message}`); }
    }
    assert.deepEqual(failures, []);
    assert.deepEqual(Object.keys(RECORD_PAGE_QUERIES), ['electionCard', 'electionArticles', 'previousElection', 'nextElection', 'electionContests', 'electionElected', 'contestCounts', 'registerDetail', 'sourceDetail', 'partyProfile']);
  } finally { db.close(); }
});

test('refactored genderElected, placeContests and GRAPH.search preserve exact semantics and indexed plans with zero SQL scan risks', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { TABLE, createTableSql } = await import('@civgraph/schema');
  const { ELECTIONS_API } = await import(pathToFileURL(path.join(QUERIES, 'elections.js')).href);
  const { GRAPH } = await import(pathToFileURL(path.join(QUERIES, 'graph.js')).href);
  const { scanApiSqlRisk } = await import(pathToFileURL(path.join(REPO_ROOT, 'scripts', 'bench', 'hillclimb.mjs')).href);

  // Guardrail: zero leading-wildcard LIKE, SELECT *, or WHERE LOWER(...) across packages/api/src/queries
  const risk = scanApiSqlRisk(QUERIES);
  assert.equal(risk.total, 0, `expected 0 SQL scan-risk queries, got ${risk.total}: ${risk.detail}`);

  const db = new DatabaseSync(':memory:');
  try {
    for (const name of ['r_elections', 'contests', 'contest_features', 'candidacies', 'person_cards', 'graph_entities']) {
      db.exec(createTableSql(TABLE[name]));
    }
    db.prepare("INSERT INTO r_elections (key, slug, body_slug, body, display_title, contest_type, kind, date, placeholder, ord, meta, row_hash, row_hash_n) VALUES (?, ?, ?, ?, ?, 'election', 'general', '1949-05-12', 0, 0, '{}', 'h', 0)")
      .run('e__1949', 'e-1949', 'body', 'Body', '1949 election');
    db.prepare("INSERT INTO contests (election_key, seq, name, slug, seats_total, meta, row_hash, row_hash_n) VALUES ('e__1949', 0, 'Ward A', 'ward-a', 4, '{}', 'h', 0)").run();
    db.prepare("INSERT INTO contest_features (election_key, contest_seq, layer_id, feature_id, matched, row_hash, row_hash_n) VALUES ('e__1949', 0, 'wards-1949', '42', 1, 'h', 0)").run();

    const addPerson = db.prepare("INSERT INTO person_cards (slug, id, ord, card, row_hash, row_hash_n) VALUES (?, ?, ?, ?, 'h', 0)");
    const addCand = db.prepare("INSERT INTO candidacies (election_key, contest_seq, ord, person_id, name, party_label, elected, unopposed, status, meta, row_hash, row_hash_n) VALUES ('e__1949', 0, ?, ?, ?, 'Party', ?, ?, ?, '{}', 'h', 0)");
    const cases = [
      [0, 'p1', 'Alice', 1, 0, 'Elected', 'F'],
      [1, 'p2', 'Bob', 0, 1, null, 'M'],
      [2, 'p3', 'Cara', 0, 0, 'Elected unopposed', 'F'],
      [3, 'p4', 'Dan', 0, 0, 'returned unopposed', 'M'],
      [4, 'p5', 'Eve', 0, 0, 'Unopposed', 'F'],
      [5, 'p6', 'Frank', 0, 0, 'Not Elected', 'M'],
    ];
    for (const [ord, pid, name, elected, unopposed, status, gender] of cases) {
      addPerson.run(`${String(name).toLowerCase()}-${pid}`, pid, ord, JSON.stringify({ gender, genderSource: 'Official' }));
      addCand.run(ord, pid, name, elected, unopposed, status);
    }

    const genderRows = db.prepare(ELECTIONS_API.genderElected).all('e__1949');
    assert.deepEqual(genderRows.map((r) => r.personId), ['p1', 'p2', 'p3', 'p4', 'p5']);
    const genderPlan = db.prepare(`EXPLAIN QUERY PLAN ${ELECTIONS_API.genderElected}`).all('e__1949').map((r) => String(r.detail)).join(' ');
    assert.match(genderPlan, /SEARCH c USING INDEX sqlite_autoindex_candidacies_1 \(election_key=\?\)/);
    assert.match(genderPlan, /person_cards_id/);

    const placeRows = db.prepare(ELECTIONS_API.placeContests).all(JSON.stringify([['wards-1949', '42', 1]]));
    assert.deepEqual(placeRows.map((r) => r.winner), ['Alice', 'Bob', 'Cara', 'Dan', 'Eve']);
    const placePlan = db.prepare(`EXPLAIN QUERY PLAN ${ELECTIONS_API.placeContests}`).all(JSON.stringify([['wards-1949', '42', 1]])).map((r) => String(r.detail)).join(' ');
    assert.match(placePlan, /confeat_layer/);

    const addEntity = db.prepare("INSERT INTO graph_entities (entity_id, shard, ord, slug, label, label_norm, entity, summary, search, row_hash, row_hash_n) VALUES (?, ?, ?, ?, ?, ?, '{}', '{}', ?, 'h', 0)");
    addEntity.run('cg:person:1', 0, 0, 'ian-paisley', 'Ian Paisley', 'ian paisley', JSON.stringify({ entityId: 'cg:person:1', label: 'Ian Paisley', types: ['Person'] }));
    addEntity.run('cg:party:2', 0, 1, 'sinn-fein', 'Sinn Féin', 'sinn fein', JSON.stringify({ entityId: 'cg:party:2', label: 'Sinn Féin', types: ['Party'] }));
    addEntity.run('cg:body:3', 0, 2, 'empty', 'No Search', 'no search', null);

    // Case-insensitive search JSON match (no lower())
    const byType = db.prepare(GRAPH.search(2, 10)).all('%paisley%', '%paisley%', '%person%', '%person%');
    assert.deepEqual(byType.map((r) => JSON.parse(String(r.search)).entityId), ['cg:person:1']);
    // Diacritic-folded match via label_norm
    const byFolded = db.prepare(GRAPH.search(1, 10)).all('%fein%', '%fein%');
    assert.deepEqual(byFolded.map((r) => JSON.parse(String(r.search)).entityId), ['cg:party:2']);
    // Empty query (0 words) lists searchable entities in shard, ord order
    const allSearchable = db.prepare(GRAPH.search(0, 10)).all();
    assert.deepEqual(allSearchable.map((r) => JSON.parse(String(r.search)).entityId), ['cg:person:1', 'cg:party:2']);
  } finally { db.close(); }
});
