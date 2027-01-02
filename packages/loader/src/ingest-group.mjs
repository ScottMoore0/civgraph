#!/usr/bin/env node
/**
 * One ingest group of the records build, in its own process (build-records-db.mjs runs each under
 * the read tracer, so what a group reads is all its own: a registry cached by an earlier ingest in
 * the same process would hide the read). It opens the database being built, runs the group's
 * ingest, and writes its result as JSON: the counts, the documents, the stats the build prints,
 * and the tables its SQL wrote and read (incremental.mjs sqlTables).
 *
 *   node packages/loader/src/ingest-group.mjs --group <id> --db <file> --out <result.json> [--votes-dir DIR]
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openSqliteHandle } from '@civgraph/storage/node';
import { TABLES } from '@civgraph/schema';
import { applyBuildPragmas } from './db.mjs';
import { ingestBrowse } from './ingest-browse.mjs';
import { ingestBrowseEntities } from './ingest-browse-entities.mjs';
import { ingestBrowseLists } from './ingest-browse-lists.mjs';
import { ingestElections } from './ingest-elections.mjs';
import { ingestGraph } from './ingest-graph.mjs';
import { ingestMaps } from './ingest-maps.mjs';
import { ingestProvenance } from './ingest-provenance.mjs';
import { ingestLiterature } from './ingest-literature.mjs';
import { ingestRegistries } from './ingest-registries.mjs';
import { ingestVotes } from './ingest-votes.mjs';
import { recordPaths, REPO_ROOT } from './paths.mjs';
import { sqlTables } from './incremental.mjs';

/** @typedef {import('./db.mjs').DocumentRow} DocumentRow */
/** @typedef {import('@civgraph/storage/node').SqliteHandle} SqliteHandle */
/** @typedef {{ counts: Record<string, number>, docs: DocumentRow[], stats?: unknown, unmatched?: number }} GroupResult */

/** The groups, in build order. */
export const GROUP_IDS = Object.freeze(['elections', 'registries', 'provenance', 'literature', 'browse', 'votes', 'maps', 'entities', 'lists', 'graph']);

/**
 * An ingest's return as a group result: { counts, docs?, ... } or the counts themselves.
 * @param {object & { counts?: Record<string, number>, docs?: DocumentRow[] }} r
 * @returns {GroupResult}
 */
const asResult = (r) => ({ counts: /** @type {Record<string, number>} */ (r.counts || r), docs: r.docs || [] });

/**
 * Run group `id` into `db`.
 * @param {string} id
 * @param {SqliteHandle} db
 * @param {{ votesDir?: string | null, votesHandoff?: string | null, graphHandoff?: string | null, env?: NodeJS.ProcessEnv }} [options]
 * @returns {GroupResult}
 */
export function runGroup(id, db, { votesDir = null, votesHandoff = null, graphHandoff = null, env = process.env } = {}) {
  const P = recordPaths(env);
  switch (id) {
    case 'elections': {
      const r = ingestElections(db, { bundleDir: P.ELECTION_BUNDLE_DIR, manifestFile: P.ELECTION_MANIFEST, summaryDir: P.ELECTION_SUMMARY_DIR });
      const { manifestHead, ...stats } = r.stats;
      return { counts: r.counts, docs: [{ name: 'elections-test2.json', body: JSON.stringify(manifestHead) }], stats };
    }
    case 'registries': return asResult(ingestRegistries(db));
    case 'provenance': {
      const r = ingestProvenance(db, { provenanceFile: P.PROVENANCE_FILE, partDir: P.PROVENANCE_PART_DIR, shardDir: P.PROVENANCE_SHARD_DIR });
      return { ...asResult(r), unmatched: r.unmatched };
    }
    case 'literature': return asResult(ingestLiterature(db, { file: path.join(REPO_ROOT, 'data', 'elections', 'election-literature.json') }));
    case 'browse': return asResult(ingestBrowse(db, { browseDir: P.BROWSE_DIR, paths: P }));
    case 'votes': {
      if (!votesDir) throw new Error('ingest-group votes: no --votes-dir');
      return asResult(ingestVotes(db, { votesDir, handoffFile: votesHandoff }));
    }
    case 'graph': return asResult(ingestGraph(db, { graphDir: P.GRAPH_DIR, handoffFile: graphHandoff }));
    case 'maps': return asResult(ingestMaps(db, { browseDir: P.BROWSE_DIR }));
    case 'entities': {
      const r = ingestBrowseEntities(db);
      return { ...asResult(r), stats: r.stats };
    }
    case 'lists': return asResult(ingestBrowseLists(db));
    default: throw new Error(`ingest-group: unknown group ${id}`);
  }
}

/**
 * A handle that notes the SQL it is given, so the build knows the tables a group read and wrote.
 * @param {SqliteHandle} db
 */
export function sqlRecorder(db) {
  const known = new Set(TABLES.map((t) => t.name));
  /** @type {Set<string>} */
  const reads = new Set();
  /** @type {Set<string>} */
  const writes = new Set();
  /** @param {string} sql */
  const note = (sql) => {
    const t = sqlTables(sql, known);
    for (const name of t.reads) reads.add(name);
    for (const name of t.writes) writes.add(name);
  };
  /** @type {SqliteHandle} */
  const handle = {
    prepare: (sql) => { note(sql); return db.prepare(sql); },
    exec: (sql) => { note(sql); return db.exec(sql); },
    close: () => db.close(),
    get isOpen() { return db.isOpen; },
  };
  return { handle, tables: () => ({ written: [...writes].sort(), read: [...reads].filter((t) => !writes.has(t)).sort() }) };
}

function main() {
  const args = process.argv.slice(2);
  const option = (/** @type {string} */ name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const id = option('--group');
  const dbFile = option('--db');
  const out = option('--out');
  if (!id || !dbFile || !out) throw new Error('usage: ingest-group.mjs --group <id> --db <file> --out <result.json>');
  const db = openSqliteHandle(path.resolve(dbFile));
  applyBuildPragmas(db);
  const recorder = sqlRecorder(db);
  const result = runGroup(id, recorder.handle, {
    votesDir: option('--votes-dir') || null,
    votesHandoff: option('--votes-handoff') || null,
    graphHandoff: option('--graph-handoff') || null,
  });
  db.close();
  const tables = recorder.tables();
  writeFileSync(out, JSON.stringify({ ...result, tables: tables.written, tablesRead: tables.read }));
}

const samePath = (/** @type {string} */ a, /** @type {string} */ b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && samePath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  try {
    main();
  } catch (caught) {
    const error = /** @type {Error} */ (caught);
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exit(1);
  }
}
