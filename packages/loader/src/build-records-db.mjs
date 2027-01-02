#!/usr/bin/env node
/**
 * npm run records:build -- the one loader: source files in git -> tmp/records/civgraph-records.sqlite.
 *
 * Steps (data design phase2-plan.md stage C):
 *   1. transforms   the existing generators, with their output directed at tmp/records through
 *                   CIVGRAPH_BUILD_DIR: the election manifest, its summaries, the person-id and
 *                   name-id stamping (read-only for committed files), provenance, the Browse
 *                   indexes, party profiles, office pages, the semantic graph, the votes (built
 *                   from CIVGRAPH_VOTES_DIR, checked against its committed pin) and the source
 *                   checks. Each runs under the read tracer and is skipped when nothing it read has
 *                   changed since it last ran (incremental.mjs); --no-transform skips them all.
 *   2. a fresh civgraph-records.next.sqlite from migrations/*.sql, then every ingest group, each in
 *      its own process under the read tracer (ingest-group.mjs). A group whose inputs are unchanged
 *      has its tables copied from the previous build instead (incremental.mjs planCarry). The votes,
 *      without CIVGRAPH_VOTES_DIR: read from --votes-tree <dir> or the last votes tree, else carried
 *      over from the last build.
 *   3. stable order: the sort keys (`ord`) of the tables with `stableOrder` keep their values from
 *      the seed (packages/loader/src/stable-order.mjs), so the delta of a change is about its own
 *      size. The seed is --ord-seed <file>; else the publish's last-loaded snapshot
 *      (.claude/publish/work/last-loaded.sqlite: what D1 holds); else the previous build; with
 *      --no-ord-seed, or none of them, the positions the ingests wrote are kept. A carried table
 *      already holds its keys (incremental.mjs seedFollows says when that is so).
 *      Before this step and the next the new file is read through once, when memory allows
 *      (read-through.mjs).
 *   4. validate (packages/loader/src/validate.mjs); errors stop the build
 *   5. dataset rows: version (hash of every table's count and checksum), git_commit, inputs_hash,
 *      table checksums; then the file is renamed into place.
 *   6. inputs-manifest.json beside it: the content of every records input as the build began
 *      (publish-inputs.mjs), so a publish can tell that this build is of exactly its inputs and skip
 *      building again (scripts/publish/records-freshness.mjs). Written only by a build with the
 *      default options (or --full, --serial, --force-transform, --no-source-checks); removed before
 *      the database is replaced, so a failed or partial build never keeps a manifest that is not its
 *      own. Then incremental-manifest.json: what each step read, for the next build.
 *
 * Incremental (wave 44, 6 Dec 2026): the output is the same, row for row, as a full build of the
 * same inputs (records-incremental.test.mjs; packages/loader/src/compare-records.mjs
 * compares two builds). The build is full when asked (--full), when the code or the context changed,
 * or when the previous database or the seed is not the one the last manifest describes; the first
 * lines it prints say which, and why.
 *
 * The graph transform, the longest step, runs beside the votes, the source checks, the other
 * ingests and their stable order, which neither read nor write what it does (checked from the
 * traces after it ends; --serial runs it in turn).
 *
 * The person-registry curation loop (npm run persons:rebuild) rewrites committed files and stays a
 * separate step; this build only stamps from the committed registry.
 *
 *   node packages/loader/src/build-records-db.mjs [--full] [--serial] [--no-transform] [--force-transform]
 *                                             [--votes-tree DIR] [--skip graph,votes] [--no-source-checks]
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
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { writeUnitPlan } from './units.mjs';
import { openSqliteHandle } from '@civgraph/storage/node';
import { createDatabase, finalizeDatabase, tableChecksums, TableWriter, transaction } from './db.mjs';
import { ingestBrowseEntities } from './ingest-browse-entities.mjs';
import { ingestBrowseLists } from './ingest-browse-lists.mjs';
import { ingestMaps } from './ingest-maps.mjs';
import { buildVar, SITE } from '@civgraph/config/node';
import { downloadLicence } from './download-licence.mjs';
import { RECORDS_DB, recordPaths, REPO_ROOT, rel } from './paths.mjs';
import { HASHED_TABLES } from '@civgraph/schema';
import { readThrough } from './read-through.mjs';
import { stabiliseOrder, STABLE_ORDER_TABLES } from './stable-order.mjs';
import { buildContext as publishContext, clearBuiltManifest, fileStamp, inputsManifest, workingTreeFiles, writeBuiltManifest } from './publish-inputs.mjs';
import { SOURCE_VALIDATORS, validateDatabase } from './validate.mjs';
import { verifyVotesPin } from './votes-pin.mjs';
import { GROUP_IDS } from './ingest-group.mjs';
import {
  codeFingerprint, copyTables, buildContext as stepContext, fullBuildBecause, INCREMENTAL_SCHEMA, overlap, planCarry, readManifest, readTrace,
  staleBecause, StatCache, traceState, unitPlan, writeManifest,
} from './incremental.mjs';

const args = process.argv.slice(2);
const flag = (/** @type {string} */ name) => args.includes(name);
const option = (/** @type {string} */ name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const skip = new Set(String(option('--skip') || '').split(',').filter(Boolean));
/** Options that leave the database as a default build makes it, so its inputs manifest holds. */
const MANIFEST_SAFE_ARGS = ['--full', '--serial', '--force-transform', '--no-source-checks'];
/** Options that only say how to build, not what: an incremental build stays one with them. */
const HOW_ARGS = ['--full', '--serial', '--force-transform'];

/** @typedef {import('./db.mjs').DocumentRow} DocumentRow */
/** @typedef {import('./incremental.mjs').StepRecord} StepRecord */
/** @typedef {import('./incremental.mjs').GroupRecord} GroupRecord */
/** @typedef {import('./incremental.mjs').BuildManifest} BuildManifest */
/** @typedef {import('./incremental.mjs').SeedIdentity} SeedIdentity */
/** @typedef {import('./ingest-group.mjs').GroupResult} GroupResult */
/** @typedef {{ from: 'built' | 'tree' | 'previous' | 'none', dir?: string | null }} VotesFrom */
/** @typedef {{ id: string, cmds: string[][] }} TransformStep  each command: [program, ...args]; 'node' and 'python' are traced */

export const BUILD_REL = 'tmp/records';
/** @type {NodeJS.ProcessEnv} */
const BUILD_ENV = { ...process.env, CIVGRAPH_BUILD_DIR: BUILD_REL };
const P = recordPaths(BUILD_ENV);
const OUT = RECORDS_DB; // BUILD_REL/civgraph-records.sqlite
const BUILD_ABS = path.join(REPO_ROOT, BUILD_REL);
const NEXT = path.join(BUILD_ABS, 'civgraph-records.next.sqlite');
const STATE = path.join(BUILD_ABS, 'transforms.json');
const INCREMENTAL = path.join(BUILD_ABS, 'incremental-manifest.json');
const GRAPH_HANDOFF = path.join(BUILD_ABS, 'handoff-graph.ndjson');
const VOTES_HANDOFF = path.join(BUILD_ABS, 'handoff-votes.ndjson');
const LAST_LOADED = path.join(REPO_ROOT, '.claude', 'publish', 'work', 'last-loaded.sqlite');
const TRACER = path.join(REPO_ROOT, 'packages', 'loader', 'src', 'trace-reads.cjs');
const PY_TRACER = path.join(REPO_ROOT, 'packages', 'loader', 'src', 'trace_reads.py');
const GROUP_RUNNER = path.join(REPO_ROOT, 'packages', 'loader', 'src', 'ingest-group.mjs');

/** The build's own files in tmp/records: never a step's input. @param {string} p */
const ownFile = (p) => path.dirname(p).toLowerCase() === BUILD_ABS.toLowerCase()
  && /^(civgraph-records\.|trace-|group-|step-|units-|incremental-manifest\.json|transforms\.json|inputs-manifest\.json)/.test(path.basename(p));

/** The database whose sort keys this build keeps (see step 3), or null. */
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

/** The dataset version of a records database ('' when it has none). @param {string} file */
function datasetVersion(file) {
  try {
    const s = openSqliteHandle(file, { readOnly: true });
    try { return /** @type {string} */ (s.prepare("SELECT value FROM dataset WHERE key = 'version'").get()?.['value'] || ''); } finally { s.close(); }
  } catch {
    return '';
  }
}

/** @param {string | null} seed @returns {SeedIdentity} */
function seedIdentity(seed) {
  if (!seed) return { kind: 'none', file: '', stamp: '', version: '' };
  if (path.resolve(seed) === path.resolve(OUT)) return { kind: 'previous', file: rel(seed), stamp: fileStamp(seed), version: datasetVersion(seed) };
  return { kind: 'file', file: rel(seed), stamp: fileStamp(seed), version: datasetVersion(seed) };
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

/**
 * The same, without blocking: its output goes to a log file in tmp/records (a pipe could fill while
 * the build works on), whose tail is in the error when it fails.
 * @param {string} cmd
 * @param {string[]} cmdArgs
 * @param {{ env: NodeJS.ProcessEnv, log: string }} options
 * @returns {Promise<void>}
 */
function runAsync(cmd, cmdArgs, { env, log }) {
  const fd = openSync(log, 'w');
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, cmdArgs, { cwd: REPO_ROOT, env, stdio: ['ignore', fd, fd] });
    child.on('error', (error) => { closeSync(fd); reject(error); });
    child.on('exit', (status) => {
      closeSync(fd);
      if (status === 0) { resolve(); return; }
      const tail = readFileSync(log, 'utf8').trim().split('\n').slice(-12).join('\n');
      const error = /** @type {Error & { status?: number|null }} */ (new Error(`${cmd} ${cmdArgs.join(' ')} exited ${status}\n${tail}`));
      error.status = status;
      reject(error);
    });
  });
}

/** A hash of every input the transforms read: committed blobs plus uncommitted changes (the dataset's inputs_hash). */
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

const VOTE_TABLES = ['divisions', 'division_votes', 'vote_persons', 'vote_parties'];

/**
 * The transforms, in order. The votes step only with CIVGRAPH_VOTES_DIR (else the votes tree or
 * the previous build's votes are read: transformVotes).
 * @param {string | null} votesDir
 * @returns {TransformStep[]}
 */
function transformSteps(votesDir) {
  const node = 'node';
  /** @type {TransformStep[]} */
  const steps = [
    { id: 'elections', cmds: [[node, 'scripts/build/build-test2-election-manifest.mjs'], [node, 'scripts/build/build-test2-election-summaries.mjs'],
      ['python', 'scripts/ingest/persons/apply_person_ids_v2.py'], ['python', 'scripts/ingest/persons/build_name_registry.py', '--stamp-only']] },
    { id: 'provenance', cmds: [[node, 'scripts/build/build-election-provenance.mjs']] },
    { id: 'browse', cmds: [[node, 'scripts/build/build-browse-indexes.mjs'], [node, 'scripts/build/build-party-profiles.mjs'], [node, 'scripts/build/build-office-pages.mjs']] },
  ];
  if (!skip.has('graph')) steps.push({ id: 'graph', cmds: [[node, 'scripts/build/graph/build-semantic-graph.mjs']] });
  if (votesDir && !skip.has('votes')) steps.push({ id: 'votes', cmds: [['python', 'scripts/build/build_browse_votes.py', '--votes-dir', votesDir, '--out', path.join(P.BROWSE_DIR, 'votes'), '--handoff', VOTES_HANDOFF]] });
  if (!flag('--no-source-checks')) steps.push({ id: 'source-checks', cmds: SOURCE_VALIDATORS.map((s) => [node, s]) });
  return steps;
}

/**
 * A command with the tracer: node gets the preload, python goes through trace_reads.py.
 * @param {string[]} cmd
 * @param {string} traceFile
 * @param {NodeJS.ProcessEnv} [extra]  more variables (a step's unit plan)
 * @returns {{ program: string, argv: string[], env: NodeJS.ProcessEnv }}
 */
function traced(cmd, traceFile, extra = {}) {
  const [program, ...rest] = cmd;
  const env = { ...BUILD_ENV, ...extra, CIVGRAPH_TRACE_FILE: traceFile, NODE_OPTIONS: `${BUILD_ENV['NODE_OPTIONS'] || ''} --require ${JSON.stringify(TRACER)}`.trim() };
  if (program === 'node') return { program: process.execPath, argv: rest, env };
  if (program === 'python') return { program: 'python', argv: [PY_TRACER, ...rest], env };
  throw new Error(`records:build: no tracer for ${program}`);
}

/**
 * Where this build's votes come from, without CIVGRAPH_VOTES_DIR: a votes tree, or the previous
 * build, or nowhere (with it, the votes transform builds them: 'built').
 * @param {string | null} votesDir
 * @returns {VotesFrom}
 */
function votesSource(votesDir) {
  const votesOut = path.join(P.BROWSE_DIR, 'votes');
  if (votesDir) return { from: 'built', dir: votesOut };
  const votesTree = option('--votes-tree');
  if (votesTree) return { from: 'tree', dir: path.resolve(votesTree) };
  if (existsSync(path.join(votesOut, 'index.json'))) return { from: 'tree', dir: votesOut };
  if (existsSync(OUT)) return { from: 'previous', dir: null };
  return { from: 'none', dir: null };
}

/**
 * The incremental build's bookkeeping: the last manifest, what this build may reuse, and the
 * records it keeps for the next one.
 */
class Ledger {
  /**
   * @param {{ previous: BuildManifest | null, cache: StatCache, skipSteps: boolean, carry: boolean }} input
   */
  constructor({ previous, cache, skipSteps, carry }) {
    this.previous = previous;
    this.cache = cache;
    /** May a transform whose inputs are unchanged be skipped? */
    this.skipSteps = skipSteps;
    /** May an ingest group whose inputs are unchanged be copied from the previous build? */
    this.carry = carry;
    /** @type {Record<string, StepRecord>} kept for steps that do not run (--no-transform) */
    this.steps = { ...(skipSteps || flag('--no-transform') ? previous?.steps || {} : {}) };
    /** @type {Record<string, GroupRecord>} */
    this.groups = {};
    /** @type {Set<string>} steps and groups that ran in this build */
    this.ran = new Set();
  }

  /** @param {TransformStep} s */
  signature(s) { return JSON.stringify(s.cmds); }

  /** Why step s must run, or null when it may be skipped. @param {TransformStep} s */
  stepStale(s) {
    if (!this.skipSteps) return 'a full build';
    return staleBecause(this.steps[s.id], { cache: this.cache, signature: this.signature(s) });
  }

  /**
   * Why step s must run in units, or null: the commands that may keep units, the stale units and the
   * unit caches to read (incremental.mjs unitPlan). Only when transforms may be skipped at all.
   * @param {TransformStep} s
   */
  unitDecision(s) {
    if (!this.skipSteps) return null;
    return unitPlan(this.steps[s.id], { cache: this.cache, signature: this.signature(s), commands: s.cmds.length });
  }

  /**
   * @param {TransformStep} s
   * @param {string[]} traceFiles  one per command, in order
   * @param {string} [unitRun]  the run id of the unit caches the step wrote
   */
  recordStep(s, traceFiles, unitRun) {
    const events = traceFiles.flatMap((file, cmd) => readTrace(file).map((e) => ({ ...e, cmd })));
    const record = { ...traceState(events, { cache: this.cache, ignore: ownFile, previous: this.steps[s.id] }), signature: this.signature(s) };
    this.steps[s.id] = record.units && unitRun ? { ...record, unitRun } : record;
    this.ran.add(`step:${s.id}`);
    for (const file of traceFiles) rmSync(file, { force: true });
  }
}

/**
 * Run transform `s` (each command traced, in turn), or skip it when nothing it read changed.
 * @param {TransformStep} s
 * @param {Ledger} ledger
 * @param {{ wait?: boolean }} [options]  wait: false returns at once with the run as a promise
 * @returns {Promise<boolean>} whether it ran
 */
async function transform(s, ledger, { wait = true } = {}) {
  const why = ledger.stepStale(s);
  if (!why) {
    console.log(`  transform ${s.id}: unchanged inputs, kept`);
    timings[`transform ${s.id}`] = 0;
    return false;
  }
  const start = Date.now();
  const traceFiles = s.cmds.map((_, i) => path.join(BUILD_ABS, `trace-${s.id}-${i}.jsonl`));
  for (const file of traceFiles) rmSync(file, { force: true });
  // Units (units.mjs): a generator that builds by units reads the plan; the others ignore it.
  const decision = ledger.unitDecision(s);
  const unitRun = randomBytes(6).toString('hex');
  const planFile = writeUnitPlan(BUILD_ABS, { step: s.id, readRun: decision ? ledger.steps[s.id]?.unitRun || null : null, writeRun: unitRun, known: decision?.known || [], stale: decision?.stale || [] });
  const units = decision ? ` (units: ${decision.stale.length} stale of ${decision.known.length}, ${decision.changed} path(s) changed; commands ${decision.modes.join(', ')})` : '';
  /** @type {string[]} */
  const each = [];
  const go = async () => {
    for (const [i, cmd] of s.cmds.entries()) {
      const extraEnv = {
        CIVGRAPH_UNIT_PLAN: planFile,
        CIVGRAPH_UNIT_MODE: decision?.modes[i] || 'all',
        ...(s.id === 'graph' ? { CIVGRAPH_GRAPH_HANDOFF: GRAPH_HANDOFF } : {}),
      };
      const t = traced(cmd, /** @type {string} */ (traceFiles[i]), extraEnv);
      const cmdStart = Date.now();
      if (wait) run(t.program, t.argv, { env: t.env });
      else await runAsync(t.program, t.argv, { env: t.env, log: path.join(BUILD_ABS, `step-${s.id}.log`) });
      each.push(`${path.basename(String(cmd[1]))} ${((Date.now() - cmdStart) / 1000).toFixed(1)}s`);
    }
    const recordStart = Date.now();
    ledger.recordStep(s, traceFiles, unitRun);
    timings[`transform ${s.id}`] = Date.now() - start;
    console.log(`  transform ${s.id}: ${((Date.now() - start) / 1000).toFixed(1)}s (${ledger.skipSteps ? why : 'full build'})${units}`);
    if (s.cmds.length > 1 || decision) console.log(`    ${each.join(', ')}; record ${((Date.now() - recordStart) / 1000).toFixed(1)}s`);
  };
  await go();
  return true;
}

/**
 * The source checks (validate.mjs SOURCE_VALIDATORS) as a transform that never stops the build:
 * the failures are returned as errors for the validation report, and a failing run is not recorded
 * (so the next build runs them again).
 * @param {TransformStep} s
 * @param {Ledger} ledger
 * @returns {string[]} errors
 */
function sourceChecks(s, ledger) {
  const why = ledger.stepStale(s);
  if (!why) { console.log('  source checks: unchanged inputs, passed before'); return []; }
  const start = Date.now();
  const traceFile = path.join(BUILD_ABS, `trace-${s.id}.jsonl`);
  rmSync(traceFile, { force: true });
  /** @type {string[]} */
  const errors = [];
  for (const cmd of s.cmds) {
    const t = traced(cmd, traceFile);
    const res = spawnSync(t.program, t.argv, { cwd: REPO_ROOT, env: t.env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (res.status !== 0) errors.push(`${cmd[1]} failed: ${(res.stderr || res.stdout || '').trim().split('\n').slice(-3).join(' | ')}`);
  }
  if (errors.length) { rmSync(traceFile, { force: true }); delete ledger.steps[s.id]; } else ledger.recordStep(s, [traceFile]);
  timings['source checks'] = Date.now() - start;
  console.log(`  source checks: ${((Date.now() - start) / 1000).toFixed(1)}s`);
  return errors;
}

/**
 * The ingest phase's state: the database being built, what it was given, and what it copied.
 */
class Ingest {
  /**
   * @param {{ ledger: Ledger, db: import('@civgraph/storage/node').SqliteHandle, votesDir: string | null, votesHandoff?: string | null }} input
   */
  constructor({ ledger, db, votesDir, votesHandoff = null }) {
    this.ledger = ledger;
    this.db = db;
    this.votesDir = votesDir;
    this.votesHandoff = votesHandoff;
    /** @type {Record<string, number>} */
    this.counts = {};
    /** @type {DocumentRow[]} */
    this.docs = [];
    /** @type {Set<string>} tables written by a group that ran (their keys need stabilising) */
    this.rerunTables = new Set();
    /** @type {Set<string>} tables copied from the previous build */
    this.carriedTables = new Set();
    /** @type {Record<string, GroupResult & { stats?: unknown, unmatched?: number }>} */
    this.results = {};
    this.attached = false;
  }

  attachPrevious() {
    if (this.attached) return;
    this.db.exec(`ATTACH DATABASE '${OUT.replace(/'/g, "''")}' AS prev`);
    this.attached = true;
  }

  detach() {
    if (this.attached) this.db.exec('DETACH DATABASE prev');
    this.attached = false;
  }

  /**
   * Copy group g's tables and documents from the previous build.
   * @param {string} id
   * @param {GroupRecord} record
   */
  carry(id, record) {
    const start = Date.now();
    this.attachPrevious();
    const docs = copyTables(this.db, 'prev', record.tables, record.docs);
    for (const t of record.tables) this.carriedTables.add(t);
    this.ledger.groups[id] = record;
    this.take(id, { .../** @type {GroupResult} */ (record.result), docs });
    timings[`ingest ${id}`] = Date.now() - start;
    console.log(`  ingest ${id}: copied (${((Date.now() - start) / 1000).toFixed(1)}s, inputs unchanged)`);
  }

  /**
   * Run group g in its own traced process.
   * @param {string} id
   */
  async runGroup(id) {
    const start = Date.now();
    const traceFile = path.join(BUILD_ABS, `trace-group-${id}.jsonl`);
    const resultFile = path.join(BUILD_ABS, `group-${id}.json`);
    for (const f of [traceFile, resultFile]) rmSync(f, { force: true });
    const groupArgs = [
      'node', GROUP_RUNNER, '--group', id, '--db', NEXT, '--out', resultFile,
      ...(id === 'votes' && this.votesDir ? ['--votes-dir', this.votesDir] : []),
      ...(id === 'votes' && this.votesHandoff ? ['--votes-handoff', this.votesHandoff] : []),
      ...(id === 'graph' && existsSync(GRAPH_HANDOFF) ? ['--graph-handoff', GRAPH_HANDOFF] : []),
    ];
    const t = traced(groupArgs, traceFile);
    await runAsync(t.program, t.argv, { env: t.env, log: path.join(BUILD_ABS, `step-group-${id}.log`) });
    /** @type {GroupResult & { tables: string[], tablesRead: string[], stats?: unknown, unmatched?: number }} */
    const out = JSON.parse(readFileSync(resultFile, 'utf8'));
    rmSync(resultFile, { force: true });
    const { tables, tablesRead, docs, ...result } = out;
    const stableHit = tablesRead.filter((name) => this.carriedTables.has(name) && STABLE_TABLE_NAMES.has(name));
    if (stableHit.length) {
      throw new Error(`ingest ${id} read ${stableHit.join(', ')}, carried with the previous build's sort keys: the incremental plan is unsound here (run with --full, and report it)`);
    }
    this.ledger.groups[id] = { ...traceState(readTrace(traceFile), { cache: this.ledger.cache, ignore: ownFile }), signature: id, tables, tablesRead, docs: docs.map((d) => d.name), result };
    this.ledger.ran.add(`group:${id}`);
    rmSync(traceFile, { force: true });
    for (const name of tables) this.rerunTables.add(name);
    this.take(id, { ...result, docs });
    timings[`ingest ${id}`] = Date.now() - start;
    console.log(`  ingest ${id}: ${((Date.now() - start) / 1000).toFixed(1)}s`);
  }

  /** @param {string} id @param {GroupResult & { stats?: unknown, unmatched?: number }} r */
  take(id, r) {
    Object.assign(this.counts, r.counts);
    this.docs.push(...r.docs);
    this.results[id] = r;
  }

  /** Carry the votes over from the previous build (no votes dataset this time: VotesFrom 'previous'). */
  carryPreviousVotes() {
    step('carry votes', () => {
      this.attachPrevious();
      transaction(this.db, () => {
        for (const t of VOTE_TABLES) this.db.exec(`INSERT INTO ${t} SELECT * FROM prev.${t}`);
        this.db.exec("INSERT INTO documents SELECT * FROM prev.documents WHERE name = 'votes/index.json'");
      });
    });
    // As before: these tables keep the previous build's keys and are stabilised again.
    for (const t of VOTE_TABLES) this.rerunTables.add(t);
  }
}

const STABLE_TABLE_NAMES = new Set(STABLE_ORDER_TABLES.map((t) => t.name));

/**
 * After a build: the unit caches and plans (units.mjs) of runs no step record names any more. Those
 * of a failed build stay until then: the next build reads the caches its records name.
 * @param {Record<string, StepRecord>} steps
 */
function removeUnitCaches(steps) {
  const keep = new Set(Object.values(steps).map((r) => r.unitRun).filter(Boolean));
  for (const file of readdirSync(BUILD_ABS)) {
    const m = file.match(/^units-(?:plan-.+|.+-([0-9a-f]{12}))\.json(?:\.next)?$/);
    if (m && !(m[1] && keep.has(m[1]))) rmSync(path.join(BUILD_ABS, file), { force: true });
  }
}

/**
 * Which groups this build copies: those whose inputs are unchanged (planCarry).
 * @param {string[]} ids  the groups about to be ingested, in order
 * @param {Ledger} ledger
 * @returns {Set<string>}
 */
function carryPlan(ids, ledger) {
  if (!ledger.carry || !ledger.previous) return new Set();
  const groups = ids.map((id) => {
    const record = ledger.previous?.groups[id];
    const stale = staleBecause(record, { cache: ledger.cache, signature: id });
    if (stale && record) console.log(`  ingest ${id}: runs again, ${stale}`);
    return record ? { id, record, fresh: !stale } : { id, fresh: false };
  });
  return planCarry(groups, STABLE_TABLE_NAMES);
}

/**
 * Stabilise the sort keys of the tables written by groups that ran (a carried table holds them).
 * @param {import('@civgraph/storage/node').SqliteHandle} db
 * @param {string | null} seed
 * @param {Set<string>} tables
 * @param {string} label
 */
function stabilise(db, seed, tables, label) {
  if (!seed) return;
  const list = STABLE_ORDER_TABLES.filter((t) => tables.has(t.name));
  if (!list.length) return;
  holdInMemory();
  step(label, () => stabiliseOrder(db, seed, { tables: list, dbPath: NEXT, log: (line) => console.log(line) }));
}

/** Read the new database through once, when it fits in free memory, before a step that goes over it all. */
function holdInMemory() {
  const start = Date.now();
  const { read, why } = readThrough(NEXT);
  console.log(why ? `  not read through first: ${why}` : `  read through: ${Math.round(read / 1024 ** 2)} MB in ${((Date.now() - start) / 1000).toFixed(1)}s`);
}

async function main() {
  if (option('--only') === 'maps') return mainMapsOnly();
  if (option('--only') === 'browse-lists') return mainBrowseListsOnly();
  if (option('--only') === 'browse-entities') return mainBrowseEntitiesOnly();
  console.log('records:build');
  const files = step('working tree', () => workingTreeFiles());
  // The inputs as this build begins (step 6); null when an option makes the output differ.
  const manifest = args.every((a) => MANIFEST_SAFE_ARGS.includes(a)) ? inputsManifest(files, publishContext(process.env)) : null;
  const inputs = step('inputs hash', inputsHash);
  const prior = readPrior();
  const votesDir = skip.has('votes') ? null : buildVar('CIVGRAPH_VOTES_DIR') || null;

  // What this build may reuse (incremental.mjs).
  const seed = orderSeed();
  const seedId = seedIdentity(seed);
  const previous = readManifest(INCREMENTAL);
  const code = codeFingerprint(files);
  const context = stepContext({ env: BUILD_ENV, args: args.filter((a) => !HOW_ARGS.includes(a)) });
  const fullBecause = fullBuildBecause(previous, {
    code, context, seed: seedId, dbStamp: fileStamp(OUT), full: flag('--full') || flag('--force-transform'),
    allowed: args.every((a) => MANIFEST_SAFE_ARGS.includes(a)),
  });
  const stepsReusable = !flag('--full') && !flag('--force-transform') && Boolean(previous) && previous?.code === code && previous?.context === context;
  const ledger = new Ledger({ previous, cache: new StatCache(previous?.stat || {}), skipSteps: stepsReusable, carry: !fullBecause });
  console.log(fullBecause ? `  full build: ${fullBecause}${stepsReusable ? ' (unchanged transforms are still kept)' : ''}` : '  incremental build: steps whose inputs are unchanged are kept');

  // 1. Transforms. The graph runs beside the votes, the source checks and the ingests (not --serial).
  const steps = flag('--no-transform') ? [] : transformSteps(votesDir);
  if (flag('--no-transform')) console.log('  transforms: skipped (--no-transform)');
  const byId = (/** @type {string} */ id) => steps.find((s) => s.id === id);
  if (votesDir && byId('votes')) verifyVotesPin(votesDir);
  for (const id of ['elections', 'provenance', 'browse']) {
    const s = byId(id);
    if (s) await transform(s, ledger);
  }
  const graphStep = byId('graph');
  const serial = flag('--serial');
  /** @type {Promise<boolean>} */
  let graphRun = Promise.resolve(false);
  if (graphStep) {
    graphRun = transform(graphStep, ledger, { wait: serial });
    if (serial) await graphRun;
  }
  // A failure of the graph while the rest goes on is reported when it is awaited.
  graphRun.catch(() => {});
  const votesStep = byId('votes');
  if (votesStep) await transform(votesStep, ledger);
  const checks = byId('source-checks');
  const sourceErrors = checks ? sourceChecks(checks, ledger) : [];
  writeFileSync(STATE, `${JSON.stringify({ ...(prior || {}), inputs, transformedAt: new Date().toISOString() }, null, 2)}\n`);

  const votes = skip.has('votes') ? /** @type {VotesFrom} */ ({ from: 'none' }) : votesSource(votesDir);
  if (votes.from === 'previous') console.warn('  WARNING: CIVGRAPH_VOTES_DIR is unset: votes carried over from the last build.');
  if (votes.from === 'none') console.warn('  WARNING: no votes dataset and no previous build: the votes tables are empty.');

  // 2. Ingest groups: copied when unchanged, else run in their own process.
  const db = createDatabase(NEXT);
  const ingest = new Ingest({ ledger, db, votesDir: votes.dir || null, votesHandoff: votes.from === 'built' && existsSync(VOTES_HANDOFF) ? VOTES_HANDOFF : null });
  const ids = GROUP_IDS.filter((id) => (id !== 'votes' || votes.dir) && (id !== 'graph' || !skip.has('graph')));
  const early = ids.filter((id) => id !== 'graph');
  const carried = carryPlan(early, ledger);
  for (const id of early) {
    const record = ledger.previous?.groups[id];
    if (carried.has(id) && record) ingest.carry(id, record);
    else await ingest.runGroup(id);
    if (id === 'browse' && votes.from === 'previous') ingest.carryPreviousVotes();
  }
  // 3. Stable order of every table but the graph's while the graph builds.
  stabilise(db, seed, new Set([...ingest.rerunTables].filter((t) => !t.startsWith('graph_'))), 'stable order');

  if (ids.includes('graph')) {
    const graphStart = Date.now();
    const graphRan = await graphRun;
    if (!serial && graphRan) timings['wait for graph'] = Date.now() - graphStart;
    // Nothing that ran (or was checked) beside the graph may read what it wrote, or write what it read.
    const graphRecord = ledger.steps['graph'];
    if (graphRan && !serial && graphRecord) {
      /** @type {[string, StepRecord | undefined][]} */
      const beside = [
        ...['votes', 'source-checks'].filter((id) => ledger.ran.has(`step:${id}`)).map((id) => /** @type {[string, StepRecord | undefined]} */ ([`transform ${id}`, ledger.steps[id]])),
        ...early.map((id) => /** @type {[string, StepRecord | undefined]} */ ([`ingest ${id}`, ledger.groups[id]])),
      ];
      for (const [name, other] of beside) {
        const shared = other ? overlap(graphRecord, other) : [];
        if (shared.length) throw new Error(`the graph transform and ${name} touched the same paths (${shared.slice(0, 3).join(', ')}): run with --serial, and report it`);
      }
    }
    // The graph group reads only the graph's files: copied when they are as it last read them.
    const record = ledger.previous?.groups['graph'];
    const stale = ledger.carry ? staleBecause(record, { cache: ledger.cache, signature: 'graph' }) : 'a full build';
    if (!stale && record && !record.tablesRead.some((t) => ingest.rerunTables.has(t))) ingest.carry('graph', record);
    else await ingest.runGroup('graph');
    stabilise(db, seed, new Set([...ingest.rerunTables].filter((t) => t.startsWith('graph_'))), 'stable order (graph)');
  }
  ingest.detach();

  const elections = /** @type {{ stats?: { countRowsLinkedByName?: number, ambiguousCountNames?: string[] } }} */ (ingest.results['elections'] || {});
  console.log(`  count rows linked to their candidacy by name (no Candidate_Id): ${elections.stats?.countRowsLinkedByName ?? 0}`);
  const ambiguous = elections.stats?.ambiguousCountNames || [];
  if (ambiguous.length) {
    console.warn(`  ${ambiguous.length} count-row names left unlinked: two candidates of the contest share the name`);
    for (const line of ambiguous.slice(0, 20)) console.warn(`    ${line}`);
  }
  // The legislature terms registry, verbatim: /_api/votes?view=terms (the Lawmakers app's terms list).
  ingest.docs.push({ name: 'legislature-terms.json', body: JSON.stringify(JSON.parse(readFileSync(path.join(REPO_ROOT, 'data', 'registries', 'legislature-terms.json'), 'utf8'))) });
  step('documents', () => transaction(db, () => {
    const w = new TableWriter(db, 'documents');
    for (const d of ingest.docs.sort((a, b) => a.name.localeCompare(b.name))) w.add(d);
  }));
  console.log(seed ? `  stable order: seeded from ${rel(seed)}${seedId.version ? ` (${seedId.version})` : ''}` : '  stable order: no seed, positions kept');

  holdInMemory();
  const result = step('validate', () => validateDatabase(db));
  result.errors.push(...sourceErrors);
  for (const w of result.warnings) console.warn(`  warning: ${w}`);
  const unmatched = ingest.results['provenance']?.unmatched;
  if (unmatched) console.warn(`  warning: ${unmatched} provenance contest(s) match no contest by source file`);
  if (prior?.unstamped !== undefined && result.facts.unstampedCandidacies > prior.unstamped) {
    console.warn(`  warning: ${result.facts.unstampedCandidacies - prior.unstamped} more candidacies without a person id than the last build: run npm run persons:rebuild`);
  }
  if (result.errors.length) {
    for (const e of result.errors) console.error(`  ERROR: ${e}`);
    db.close();
    console.error(`FAIL: ${rel(NEXT)} not published (${result.errors.length} error(s))`);
    process.exit(1);
  }

  const checksums = tableChecksums(db, HASHED_TABLES, { dbPath: NEXT });
  const version = createHash('sha256').update(JSON.stringify(HASHED_TABLES.map((t) => [t.name, /** @type {{ n: number; s: number; }} */ (checksums[t.name]).n, /** @type {{ n: number; s: number; }} */ (checksums[t.name]).s]))).digest('hex').slice(0, 16);
  const gitCommit = run('git', ['rev-parse', 'HEAD'], { env: process.env }).trim();
  const ins = db.prepare('INSERT OR REPLACE INTO dataset (key, value) VALUES (?, ?)');
  transaction(db, () => {
    ins.run('version', version);
    ins.run('git_commit', gitCommit);
    ins.run('inputs_hash', inputs);
    ins.run('votes_from', votes.from);
    ins.run('ord_seed', seedId.version);
    ins.run('table_checksums', JSON.stringify(checksums));
    ins.run('unstamped_candidacies', String(result.facts.unstampedCandidacies));
    // The licence and credit travel inside the downloaded database (citations review S15).
    for (const [key, value] of Object.entries(downloadLicence(SITE.origin))) ins.run(key, value);
  });
  finalizeDatabase(db);
  db.close();
  clearBuiltManifest(BUILD_ENV);
  rmSync(INCREMENTAL, { force: true });
  for (const suffix of ['', '-journal']) rmSync(OUT + suffix, { force: true });
  renameSync(NEXT, OUT);
  if (manifest) writeBuiltManifest(manifest, OUT, BUILD_ENV);
  // The next build's seed is this build when there is no last-loaded snapshot: its identity then.
  writeManifest(INCREMENTAL, {
    schema: INCREMENTAL_SCHEMA, code, context, seed: seedId, db: fileStamp(OUT), version,
    builtAt: new Date().toISOString(), steps: ledger.steps, groups: ledger.groups, stat: ledger.cache.toJSON(),
  });
  removeUnitCaches(ledger.steps);
  writeFileSync(STATE, `${JSON.stringify({ inputs, unstamped: result.facts.unstampedCandidacies, version, gitCommit, builtAt: new Date().toISOString(), timings }, null, 2)}\n`);

  console.log(`\nrecords:build ${version} -> ${rel(OUT)} in ${((Date.now() - t0) / 1000).toFixed(1)}s${fullBecause ? '' : ` (incremental: ${ingest.carriedTables.size} table(s) copied)`}`);
  for (const [name, n] of Object.entries(ingest.counts)) console.log(`  ${name.padEnd(26)} ${n}`);
  console.log(`  largest value: ${JSON.stringify(result.facts.largestValue)}`);
}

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
  const checksums = tableChecksums(db, HASHED_TABLES, { dbPath: next });
  const version = createHash('sha256').update(JSON.stringify(HASHED_TABLES.map((t) => [t.name, /** @type {{ n: number; s: number; }} */ (checksums[t.name]).n, /** @type {{ n: number; s: number; }} */ (checksums[t.name]).s]))).digest('hex').slice(0, 16);
  const ins = db.prepare('INSERT OR REPLACE INTO dataset (key, value) VALUES (?, ?)');
  transaction(db, () => {
    ins.run('version', version);
    ins.run('git_commit', run('git', ['rev-parse', 'HEAD'], { env: process.env }).trim());
    ins.run('table_checksums', JSON.stringify(checksums));
    // The licence and credit travel inside the downloaded database (citations review S15).
    for (const [key, value] of Object.entries(downloadLicence(SITE.origin))) ins.run(key, value);
  });
  finalizeDatabase(db);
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

main().catch((caught) => {
  const error = /** @type {Error & { status?: number }} */ (caught);
  console.error(`FAIL: ${error.message}`);
  if (error.status === 2) console.error('NEEDS RELATIVES HARVEST: stop and report; do not guess.');
  process.exit(1);
});
