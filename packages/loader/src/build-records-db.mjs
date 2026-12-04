#!/usr/bin/env node
/**
 * npm run records:build -- the one loader: source files in git -> tmp/records/civgraph-records.sqlite.
 *
 * Steps (data design phase2-plan.md stage C):
 *   1. transforms   the existing generators, with their output directed at tmp/records through
 *                   CIVGRAPH_BUILD_DIR: the election manifest, its summaries, the person-id and
 *                   name-id stamping (read-only for committed files), provenance, the Browse
 *                   indexes, party profiles, office pages and the semantic graph. Skipped when the inputs hash
 *                   equals the last build's and its outputs are present (or with --no-transform).
 *   2. votes        built from CIVGRAPH_VOTES_DIR (checked against its committed pin) when set;
 *                   else read from --votes-tree <dir>; else carried over from the last build.
 *   3. a fresh civgraph-records.next.sqlite from migrations/*.sql, then every ingest
 *   4. stable order: the sort keys (`ord`) of the tables with `stableOrder` keep their values from
 *      the seed (packages/loader/src/stable-order.mjs), so the delta of a change is about its own
 *      size. The seed is --ord-seed <file>; else the publish's last-loaded snapshot
 *      (.claude/publish/work/last-loaded.sqlite: what D1 holds); else the previous build; with
 *      --no-ord-seed, or none of them, the positions the ingests wrote are kept.
 *   5. validate (packages/loader/src/validate.mjs); errors stop the build
 *   6. dataset rows: version (hash of every table's count and checksum), git_commit, inputs_hash,
 *      table checksums; then the file is renamed into place.
 *   7. inputs-manifest.json beside it: the content of every records input as the build began
 *      (publish-inputs.mjs), so a publish can tell that this build is of exactly its inputs and skip
 *      building again (scripts/publish/records-freshness.mjs). Written only by a build with the
 *      default options (or --force-transform, --no-source-checks); removed before the database is
 *      replaced, so a failed or partial build never keeps a manifest that is not its own.
 *
 * The person-registry curation loop (npm run persons:rebuild) rewrites committed files and stays a
 * separate step; this build only stamps from the committed registry.
 *
 *   node packages/loader/src/build-records-db.mjs [--no-transform] [--force-transform] [--votes-tree DIR]
 *                                             [--skip graph,votes] [--no-source-checks]
 *                                             [--ord-seed FILE | --no-ord-seed]
 *   node packages/loader/src/build-records-db.mjs --only maps [--browse-dir DIR] [--out FILE]
 *   node packages/loader/src/build-records-db.mjs --only browse-lists|browse-entities --into FILE
 *
 * --only maps (development): a database with every table but only the maps group filled
 * (ingest-maps.mjs: maps.json, maps-test.json, the catalogue documents and, from --browse-dir or
 * the last build's Browse output, the Browse map files). No transforms, no seed, no source
 * checks; it is written to --out (default tmp/records/civgraph-records.maps.sqlite) and never
 * replaces the full build. Used by the local phase-3 rehearsal and the dev site.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { openSqliteHandle } from '@civgraph/storage/node';
import { createDatabase, tableChecksums, TableWriter, transaction } from './db.mjs';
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
import { buildVar, SITE } from '@civgraph/config/node';
import { downloadLicence } from './download-licence.mjs';
import { RECORDS_DB, recordPaths, REPO_ROOT, rel } from './paths.mjs';
import { HASHED_TABLES } from '@civgraph/schema';
import { stabiliseOrder } from './stable-order.mjs';
import { clearBuiltManifest, currentInputsManifest, writeBuiltManifest } from './publish-inputs.mjs';
import { validateDatabase } from './validate.mjs';
import { verifyVotesPin } from './votes-pin.mjs';

const args = process.argv.slice(2);
const flag = (/** @type {string} */ name) => args.includes(name);
const option = (/** @type {string} */ name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const skip = new Set(String(option('--skip') || '').split(',').filter(Boolean));
/** Options that leave the database as a default build makes it, so its inputs manifest holds. */
const MANIFEST_SAFE_ARGS = ['--force-transform', '--no-source-checks'];

/** @typedef {import('./db.mjs').DocumentRow} DocumentRow */
/** @typedef {{ from: 'built' | 'tree' | 'previous' | 'none', dir?: string | null }} VotesFrom */

export const BUILD_REL = 'tmp/records';
const BUILD_ENV = { ...process.env, CIVGRAPH_BUILD_DIR: BUILD_REL };
const P = recordPaths(BUILD_ENV);
const OUT = RECORDS_DB; // BUILD_REL/civgraph-records.sqlite
const NEXT = path.join(REPO_ROOT, BUILD_REL, 'civgraph-records.next.sqlite');
const STATE = path.join(REPO_ROOT, BUILD_REL, 'transforms.json');
const LAST_LOADED = path.join(REPO_ROOT, '.claude', 'publish', 'work', 'last-loaded.sqlite');

/** The database whose sort keys this build keeps (see step 4), or null. */
function orderSeed() {
  if (flag('--no-ord-seed')) return null;
  const ordSeed = option('--ord-seed');
  if (ordSeed) {
    const file = path.resolve(ordSeed);
    if (!existsSync(file)) throw new Error(`--ord-seed: no database at ${file}`);
    return file;
  }
  return [LAST_LOADED, OUT].find((file) => existsSync(file)) || null;
}

const t0 = Date.now();
/** @type {Record<string, number>} */
const timings = {};
/**
 * @template T
 * @param {string} name
 * @param {() => T} fn
 * @returns {T}
 */
const step = (name, fn) => {
  const start = Date.now();
  const result = fn();
  timings[name] = Date.now() - start;
  console.log(`  ${name}: ${((Date.now() - start) / 1000).toFixed(1)}s`);
  return result;
};

/**
 * @param {string} cmd
 * @param {string[]} cmdArgs
 * @param {{ env?: NodeJS.ProcessEnv }} [options]
 */
function run(cmd, cmdArgs, { env = BUILD_ENV } = {}) {
  const res = spawnSync(cmd, cmdArgs, { cwd: REPO_ROOT, env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (res.status !== 0) {
    const tail = `${res.stdout || ''}\n${res.stderr || ''}`.trim().split('\n').slice(-12).join('\n');
    const error = /** @type {Error & { status?: number|null }} */ (new Error(`${cmd} ${cmdArgs.join(' ')} exited ${res.status}\n${tail}`));
    error.status = res.status;
    throw error;
  }
  return res.stdout || '';
}

/** A hash of every input the transforms read: committed blobs plus uncommitted changes. */
function inputsHash() {
  const dirs = ['data', 'scripts', 'src', 'render/metadata/maps-test.json', 'render/metadata/feature-indexes', 'packages/schema'];
  const h = createHash('sha256');
  h.update(run('git', ['ls-files', '-s', '--', ...dirs], { env: process.env }));
  h.update(run('git', ['diff', 'HEAD', '--', ...dirs], { env: process.env }));
  h.update(run('git', ['ls-files', '--others', '--exclude-standard', '--', ...dirs], { env: process.env }));
  return h.digest('hex').slice(0, 32);
}

function readPrior() {
  try { return JSON.parse(readFileSync(STATE, 'utf8')); } catch { return null; }
}

function transformsPresent() {
  return [P.ELECTION_MANIFEST, P.ELECTION_BUNDLE_DIR, P.PROVENANCE_FILE, P.PROVENANCE_PART_DIR, path.join(P.BROWSE_DIR, 'index.json'), path.join(P.GRAPH_DIR, 'manifest.json')]
    .every((p) => existsSync(p));
}

function transformElections() {
  run(process.execPath, ['scripts/build/build-test2-election-manifest.mjs']);
  run(process.execPath, ['scripts/build/build-test2-election-summaries.mjs']);
  run('python', ['scripts/ingest/persons/apply_person_ids_v2.py']);
  run('python', ['scripts/ingest/persons/build_name_registry.py', '--stamp-only']);
}
const transformProvenance = () => run(process.execPath, ['scripts/build/build-election-provenance.mjs']);
function transformBrowse() {
  run(process.execPath, ['scripts/build/build-browse-indexes.mjs']);
  run(process.execPath, ['scripts/build/build-party-profiles.mjs']);
  run(process.execPath, ['scripts/build/build-office-pages.mjs']);
}
const transformGraph = () => run(process.execPath, ['scripts/build/graph/build-semantic-graph.mjs']);

/**
 * Where this build's votes come from: 'built' | 'tree' | 'previous' | 'none'.
 * @returns {VotesFrom}
 */
function transformVotes() {
  const votesOut = path.join(P.BROWSE_DIR, 'votes');
  const votesDir = buildVar('CIVGRAPH_VOTES_DIR');
  if (votesDir) {
    verifyVotesPin(votesDir);
    run('python', ['scripts/build/build_browse_votes.py', '--votes-dir', votesDir, '--out', votesOut]);
    return { from: 'built', dir: votesOut };
  }
  const votesTree = option('--votes-tree');
  if (votesTree) return { from: 'tree', dir: path.resolve(votesTree) };
  if (existsSync(path.join(votesOut, 'index.json'))) return { from: 'tree', dir: votesOut };
  if (existsSync(OUT)) return { from: 'previous', dir: null };
  return { from: 'none', dir: null };
}

const VOTE_TABLES = ['divisions', 'division_votes', 'vote_persons', 'vote_parties'];

/** --only maps: the maps group alone, into its own file (see the header). */
function mainMapsOnly() {
  const out = path.resolve(option('--out') || path.join(REPO_ROOT, BUILD_REL, 'civgraph-records.maps.sqlite'));
  const next = `${out}.next`;
  const browseDirOption = option('--browse-dir');
  const browseDir = browseDirOption ? path.resolve(browseDirOption) : P.BROWSE_DIR;
  console.log(`records:build --only maps (Browse map files from ${existsSync(browseDir) ? rel(browseDir) : 'nowhere'})`);
  const db = createDatabase(next);
  const result = step('ingest maps', () => ingestMaps(db, { browseDir }));
  step('documents', () => transaction(db, () => {
    const w = new TableWriter(db, 'documents');
    for (const d of result.docs.sort((a, b) => a.name.localeCompare(b.name))) w.add(d);
  }));
  const checked = validateDatabase(db);
  for (const w of checked.warnings) console.warn(`  warning: ${w}`);
  if (checked.errors.length) {
    for (const e of checked.errors) console.error(`  ERROR: ${e}`);
    db.close();
    process.exit(1);
  }
  const checksums = tableChecksums(db, HASHED_TABLES);
  const version = createHash('sha256').update(JSON.stringify(HASHED_TABLES.map((t) => [t.name, /** @type {{ n: number; s: number; }} */ (checksums[t.name]).n, /** @type {{ n: number; s: number; }} */ (checksums[t.name]).s]))).digest('hex').slice(0, 16);
  const ins = db.prepare('INSERT OR REPLACE INTO dataset (key, value) VALUES (?, ?)');
  transaction(db, () => {
    ins.run('version', version);
    ins.run('git_commit', run('git', ['rev-parse', 'HEAD'], { env: process.env }).trim());
    ins.run('table_checksums', JSON.stringify(checksums));
    // The licence and credit travel inside the downloaded database (citations review S15).
    for (const [key, value] of Object.entries(downloadLicence(SITE.origin))) ins.run(key, value);
  });
  db.close();
  for (const suffix of ['', '-journal']) rmSync(out + suffix, { force: true });
  renameSync(next, out);
  console.log(`records:build (maps) ${version} -> ${rel(out)}`);
  for (const [name, n] of Object.entries(result.counts)) console.log(`  ${name.padEnd(26)} ${n}`);
}

/**
 * --only browse-lists --into FILE (development): the search index and the Elections and Maps
 * lists (ingest-browse-lists.mjs) written again into an existing records database, from the cards
 * it already holds: their tables are created if the database predates migration 0007, and emptied
 * first. For trying /_api/find and /_api/lists on a copy of a build without building it again;
 * the publish builds them with everything else.
 */
function mainBrowseListsOnly() {
  const into = option('--into');
  if (!into || !existsSync(into)) {
    console.error('records:build --only browse-lists needs --into <an existing records database>');
    process.exit(1);
  }
  const db = openSqliteHandle(path.resolve(into));
  const tables = ['browse_search_terms', 'browse_search', 'browse_list_rows'];
  const have = new Set(/** @type {{ name: string }[]} */ (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).map((r) => r.name));
  if (!tables.every((t) => have.has(t))) db.exec(readFileSync(path.join(REPO_ROOT, 'packages', 'schema', 'migrations', '0007_browse_search_lists.sql'), 'utf8'));
  for (const t of tables) db.exec(`DELETE FROM ${t}`);
  const result = step('ingest browse lists', () => ingestBrowseLists(db));
  db.close();
  for (const [name, n] of Object.entries(result.counts)) console.log(`  ${name.padEnd(26)} ${n}`);
}

/**
 * --only browse-entities --into FILE (development): the entity pages and their links
 * (ingest-browse-entities.mjs), then the search index and lists again so search has the new types,
 * written into an existing records database from the tables it already holds. Their tables are
 * dropped and created again from migrations 0007 and 0008 first.
 */
function mainBrowseEntitiesOnly() {
  const into = option('--into');
  if (!into || !existsSync(into)) {
    console.error('records:build --only browse-entities needs --into <an existing records database>');
    process.exit(1);
  }
  const db = openSqliteHandle(path.resolve(into));
  // Dropped and created again from their migrations: a DELETE of 600,000 search terms took minutes.
  const migrations = /** @type {[string, string[]][]} */ ([
    ['0007_browse_search_lists.sql', ['browse_search_terms', 'browse_search', 'browse_list_rows']],
    ['0008_browse_entities.sql', ['browse_links', 'browse_entities']],
  ]);
  step('reset browse tables', () => transaction(db, () => {
    for (const [file, tables] of migrations) {
      for (const t of tables) db.exec(`DROP TABLE IF EXISTS ${t}`);
      db.exec(readFileSync(path.join(REPO_ROOT, 'packages', 'schema', 'migrations', file), 'utf8'));
    }
  }));
  const entities = step('ingest browse entities', () => ingestBrowseEntities(db));
  const lists = step('ingest browse lists', () => ingestBrowseLists(db));
  step('close', () => db.close());
  for (const [name, n] of Object.entries({ ...entities.counts, ...lists.counts })) console.log(`  ${name.padEnd(26)} ${n}`);
  for (const [type, n] of Object.entries(entities.stats.byType)) console.log(`  ${type.padEnd(26)} ${n}`);
  for (const p of entities.stats.places) console.log(`  places of ${p.series}: ${p.places} from ${p.mapId} (${p.layerId || 'no layer'})${p.fallback ? `, not the primary ${p.primary}` : ''}${p.missing ? `, ${p.missing}` : ''}${p.truncated ? ', truncated' : ''}`);
  if (entities.stats.slugCollisions) console.log(`  slug collisions resolved: ${entities.stats.slugCollisions}`);
}

function main() {
  if (option('--only') === 'maps') return mainMapsOnly();
  if (option('--only') === 'browse-lists') return mainBrowseListsOnly();
  if (option('--only') === 'browse-entities') return mainBrowseEntitiesOnly();
  console.log('records:build');
  // The inputs as this build begins (step 7); null when an option makes the output differ.
  const manifest = args.every((a) => MANIFEST_SAFE_ARGS.includes(a)) ? step('inputs manifest', () => currentInputsManifest(process.env)) : null;
  const inputs = step('inputs hash', inputsHash);
  const prior = readPrior();
  const reuse = flag('--no-transform') || (!flag('--force-transform') && prior?.inputs === inputs && transformsPresent());
  if (reuse) console.log('  transforms: reused (inputs unchanged)');
  else {
    step('transform elections', transformElections);
    step('transform provenance', transformProvenance);
    step('transform browse', transformBrowse);
    if (!skip.has('graph')) step('transform graph', transformGraph);
    writeFileSync(STATE, `${JSON.stringify({ inputs, builtAt: new Date().toISOString() }, null, 2)}\n`);
  }
  const votes = skip.has('votes') ? /** @type {VotesFrom} */ ({ from: 'none' }) : step('transform votes', transformVotes);
  if (votes.from === 'previous') console.warn('  WARNING: CIVGRAPH_VOTES_DIR is unset: votes carried over from the last build.');
  if (votes.from === 'none') console.warn('  WARNING: no votes dataset and no previous build: the votes tables are empty.');

  const db = createDatabase(NEXT);
  /** @type {Record<string, number>} */
  const counts = {};
  /** @type {DocumentRow[]} */
  const docs = [];
  const merge = (/** @type {object & { counts?: Record<string, number>, docs?: DocumentRow[] }} */ r) => { Object.assign(counts, r.counts || r); if (r.docs) docs.push(...r.docs); };
  const elections = step('ingest elections', () => ingestElections(db, { bundleDir: P.ELECTION_BUNDLE_DIR, manifestFile: P.ELECTION_MANIFEST, summaryDir: P.ELECTION_SUMMARY_DIR }));
  Object.assign(counts, elections.counts);
  const { countRowsLinkedByName, ambiguousCountNames } = elections.stats;
  console.log(`  count rows linked to their candidacy by name (no Candidate_Id): ${countRowsLinkedByName}`);
  if (ambiguousCountNames.length) {
    console.warn(`  ${ambiguousCountNames.length} count-row names left unlinked: two candidates of the contest share the name`);
    for (const line of ambiguousCountNames.slice(0, 20)) console.warn(`    ${line}`);
  }
  docs.push({ name: 'elections-test2.json', body: JSON.stringify(elections.stats.manifestHead) });
  // The legislature terms registry, verbatim: /_api/votes?view=terms (the Lawmakers app's terms list).
  docs.push({ name: 'legislature-terms.json', body: JSON.stringify(JSON.parse(readFileSync(path.join(REPO_ROOT, 'data', 'registries', 'legislature-terms.json'), 'utf8'))) });
  step('ingest registries', () => merge(ingestRegistries(db)));
  const prov = step('ingest provenance', () => ingestProvenance(db, { provenanceFile: P.PROVENANCE_FILE, partDir: P.PROVENANCE_PART_DIR, shardDir: P.PROVENANCE_SHARD_DIR }));
  merge(prov);
  // Links to election literature by contest and candidate (data/elections/election-literature.json), checked against the contests just ingested.
  step('ingest literature', () => merge(ingestLiterature(db, { file: path.join(REPO_ROOT, 'data', 'elections', 'election-literature.json') })));
  step('ingest browse', () => merge(ingestBrowse(db, { browseDir: P.BROWSE_DIR, paths: P })));
  if (votes.dir) step('ingest votes', () => merge(ingestVotes(db, { votesDir: /** @type {string} */ (votes.dir) })));
  else if (votes.from === 'previous') {
    step('carry votes', () => {
      db.exec(`ATTACH DATABASE '${OUT.replace(/'/g, "''")}' AS prev`);
      transaction(db, () => {
        for (const t of VOTE_TABLES) db.exec(`INSERT INTO ${t} SELECT * FROM prev.${t}`);
        db.exec("INSERT INTO documents SELECT * FROM prev.documents WHERE name = 'votes/index.json'");
      });
      db.exec('DETACH DATABASE prev');
    });
  }
  if (!skip.has('graph')) {
    step('ingest graph', () => merge(ingestGraph(db, { graphDir: P.GRAPH_DIR })));
  }
  step('ingest maps', () => merge(ingestMaps(db, { browseDir: P.BROWSE_DIR })));
  // After the tables they read: the entity pages and their links, then the search index (which
  // reads the entities too) and the Elections and Maps lists.
  step('ingest browse entities', () => merge(ingestBrowseEntities(db)));
  step('ingest browse lists', () => merge(ingestBrowseLists(db)));
  step('documents', () => transaction(db, () => {
    const w = new TableWriter(db, 'documents');
    for (const d of docs.sort((a, b) => a.name.localeCompare(b.name))) w.add(d);
  }));

  const seed = orderSeed();
  let seedVersion = '';
  if (seed) {
    try {
      const s = openSqliteHandle(seed, { readOnly: true });
      seedVersion = /** @type {string} */ (s.prepare("SELECT value FROM dataset WHERE key = 'version'").get()?.['value'] || '');
      s.close();
    } catch { /* a seed without a dataset table still seeds */ }
    console.log(`  stable order: seeded from ${rel(seed)}${seedVersion ? ` (${seedVersion})` : ''}`);
    step('stable order', () => stabiliseOrder(db, seed, { log: (line) => console.log(line) }));
  } else console.log('  stable order: no seed, positions kept');

  const result = step('validate', () => validateDatabase(db, { sourceValidators: !flag('--no-source-checks') }));
  for (const w of result.warnings) console.warn(`  warning: ${w}`);
  if (prov.unmatched) console.warn(`  warning: ${prov.unmatched} provenance contest(s) match no contest by source file`);
  if (prior?.unstamped !== undefined && result.facts.unstampedCandidacies > prior.unstamped) {
    console.warn(`  warning: ${result.facts.unstampedCandidacies - prior.unstamped} more candidacies without a person id than the last build: run npm run persons:rebuild`);
  }
  if (result.errors.length) {
    for (const e of result.errors) console.error(`  ERROR: ${e}`);
    db.close();
    console.error(`FAIL: ${rel(NEXT)} not published (${result.errors.length} error(s))`);
    process.exit(1);
  }

  const checksums = tableChecksums(db, HASHED_TABLES);
  const version = createHash('sha256').update(JSON.stringify(HASHED_TABLES.map((t) => [t.name, /** @type {{ n: number; s: number; }} */ (checksums[t.name]).n, /** @type {{ n: number; s: number; }} */ (checksums[t.name]).s]))).digest('hex').slice(0, 16);
  const gitCommit = run('git', ['rev-parse', 'HEAD'], { env: process.env }).trim();
  const ins = db.prepare('INSERT OR REPLACE INTO dataset (key, value) VALUES (?, ?)');
  transaction(db, () => {
    ins.run('version', version);
    ins.run('git_commit', gitCommit);
    ins.run('inputs_hash', inputs);
    ins.run('votes_from', votes.from);
    ins.run('ord_seed', seedVersion);
    ins.run('table_checksums', JSON.stringify(checksums));
    ins.run('unstamped_candidacies', String(result.facts.unstampedCandidacies));
    // The licence and credit travel inside the downloaded database (citations review S15).
    for (const [key, value] of Object.entries(downloadLicence(SITE.origin))) ins.run(key, value);
  });
  db.close();
  clearBuiltManifest(BUILD_ENV);
  for (const suffix of ['', '-journal']) rmSync(OUT + suffix, { force: true });
  renameSync(NEXT, OUT);
  if (manifest) writeBuiltManifest(manifest, OUT, BUILD_ENV);
  writeFileSync(STATE, `${JSON.stringify({ inputs, unstamped: result.facts.unstampedCandidacies, version, gitCommit, builtAt: new Date().toISOString(), timings }, null, 2)}\n`);

  console.log(`\nrecords:build ${version} -> ${rel(OUT)} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  for (const [name, n] of Object.entries(counts)) console.log(`  ${name.padEnd(26)} ${n}`);
  console.log(`  largest value: ${JSON.stringify(result.facts.largestValue)}`);
}

try {
  main();
} catch (caught) {
  const error = /** @type {Error & { status?: number }} */ (caught);
  console.error(`FAIL: ${error.message}`);
  if (error.status === 2) console.error('NEEDS RELATIVES HARVEST: stop and report; do not guess.');
  process.exit(1);
}

