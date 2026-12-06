/**
 * The incremental records build (wave 44, owner's approval of 6 Dec 2026): what a step of
 * npm run records:build read last time, and whether any of it has changed since.
 *
 * Every transform (the election manifest and its stamps, provenance, Browse, the graph, the votes,
 * the source checks) and every ingest group (one child process per group, writing its tables into
 * the new database) runs under the read tracer (trace-reads.cjs, trace_reads.py), which records each
 * path it read, listed, probed or wrote, the git commands it ran, and anything it could not follow.
 * After the step the build records the state of every one of those paths (a file's content digest,
 * a folder's listing, or missing): the step's StepRecord. Next build, a step whose every path is in
 * the state it left it in, whose git commands answer the same, and which ran nothing untraceable
 * would read exactly what it read before, so it is skipped: a transform's outputs are already on
 * disk, an ingest group's tables are copied from the previous database.
 *
 * The record of the whole build (BuildManifest) sits beside the database
 * (tmp/records/incremental-manifest.json). The build falls back to a full build, every step run,
 * when the manifest is missing or of another schema, when the code changed (any records-class
 * file under packages/, scripts/, src/ or config/, or a root file: the code fingerprint), when the
 * build context changed (the environment the steps see, the options), when the previous database is
 * not the one the manifest describes, or when the stable-order seed changed in a way a carried
 * table cannot follow (see seedIdentity). --full asks for it.
 *
 * This module holds the pure decisions and the state digests; build-records-db.mjs runs the steps.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { transaction } from './db.mjs';
import { publishInputClass } from './publish-inputs.mjs';

/** Bump when the record format or the decisions change: an older manifest then means a full build. */
export const INCREMENTAL_SCHEMA = 2;

/**
 * @typedef {{ k: string, p?: string, u?: string, cmd?: number, why?: string, c?: string, a?: string[], cwd?: string, o?: string }} TraceEvent
 *   one line of a trace (trace-reads.cjs); u: the unit it was touched in; cmd: the step's command
 *   that touched it (added by the build, which gives each command its own trace file)
 * @typedef {{ args: string[], cwd: string, out: string }} GitCommand  a git command a step ran, its output's digest
 * @typedef {{ paths: Record<string, string>, git: GitCommand[], untraceable: string[], written: string[],
 *   units?: Record<string, string[]>, free?: string[], cmdShared?: string[][] }} StepTrace
 *   paths: every path the step touched, with its state after the step (pathState); written: the
 *   paths it wrote (a subset of paths' keys, for the overlap check of steps that run at once).
 *   A step whose generators build by units (units.mjs) also has: units, each unit's own paths (those
 *   it touched under a declared root, or carried over when it was kept); free, the keyed inputs and
 *   whole outputs it declared; cmdShared, per command the other paths it touched (unitPlan)
 * @typedef {StepTrace & { signature: string, unitRun?: string }} StepRecord  signature: what the step
 *   runs (its commands); unitRun: the run id of the unit caches written with this record (units.mjs)
 * @typedef {{ modes: ('units' | 'all')[], stale: string[], known: string[], changed: number }} UnitDecision
 *   which commands of a step may keep units, and the units whose own paths changed
 * @typedef {StepRecord & { tables: string[], tablesRead: string[], docs: string[], result: Record<string, unknown> }} GroupRecord
 *   an ingest group's record: the tables it wrote and read, the documents it gave, and its result
 *   (counts and the stats the build prints)
 * @typedef {{ size: string, mtime: string, digest: string }} StatEntry
 * @typedef {{ schema: number, code: string, context: string, seed: SeedIdentity, db: string, version: string,
 *   builtAt: string, steps: Record<string, StepRecord>, groups: Record<string, GroupRecord>,
 *   stat: Record<string, StatEntry> }} BuildManifest
 * @typedef {{ kind: 'none' | 'previous' | 'file', file: string, stamp: string, version: string }} SeedIdentity
 *   the stable-order seed: none, the previous build itself, or another file (its stamp and dataset version)
 */

// ------------------------------------------------------------------ path states

/** Digest of a text or buffer. @param {string | Buffer} data */
export const sha1 = (data) => createHash('sha1').update(data).digest('hex');

/**
 * Content digests by path, reused while a file's size and modification time (nanoseconds) are
 * unchanged (as git's index does), so a check stats the inputs and reads only the changed ones.
 */
/** How old a file's modification time must be for its digest to be reused by size and time. */
export const RACY_MS = 5000;

export class StatCache {
  /** @param {Record<string, StatEntry>} [entries] */
  constructor(entries = {}) {
    /** @type {Map<string, StatEntry>} */
    this.entries = new Map(Object.entries(entries));
    /** @type {Set<string>} */
    this.used = new Set();
    this.hashedBytes = 0;
  }

  /**
   * @param {string} file  an absolute path to a file
   * @param {import('node:fs').BigIntStats} st  its stat (bigint)
   */
  digest(file, st) {
    const size = String(st.size);
    const mtime = String(st.mtimeNs);
    this.used.add(file);
    const hit = this.entries.get(file);
    if (hit && hit.size === size && hit.mtime === mtime) return hit.digest;
    const data = readFileSync(file);
    this.hashedBytes += data.length;
    const digest = sha1(data);
    // A file written moments ago can be written again within the same clock tick, same size and
    // same time (NTFS takes its times from a clock of about 16 ms): its digest is not trusted
    // next time, as git treats a racily clean index entry.
    if (Date.now() - Number(st.mtimeMs) > RACY_MS) this.entries.set(file, { size, mtime, digest });
    else this.entries.delete(file);
    return digest;
  }

  /** The entries used since the cache was made (what the next build needs). */
  toJSON() {
    /** @type {Record<string, StatEntry>} */
    const out = {};
    for (const file of [...this.used].sort()) {
      const e = this.entries.get(file);
      if (e) out[file] = e;
    }
    return out;
  }
}

/**
 * The state of a path: 'm' missing, 'd' a folder ('d:<digest>' of its sorted listing when the step
 * listed it), 'f:<digest>' a file's content.
 * @param {string} abs
 * @param {boolean} listed
 * @param {StatCache} cache
 */
export function pathState(abs, listed, cache) {
  /** @type {import('node:fs').BigIntStats} */
  let st;
  try {
    st = statSync(abs, { bigint: true });
  } catch {
    return 'm';
  }
  if (st.isDirectory()) {
    if (!listed) return 'd';
    const names = readdirSync(abs, { withFileTypes: true }).map((d) => (d.isDirectory() ? `${d.name}/` : d.name)).sort();
    return `d:${sha1(names.join('\n'))}`;
  }
  return `f:${cache.digest(abs, st)}`;
}

/** Paths a trace leaves out: the interpreter's own files and the dependencies (the code fingerprint holds package-lock.json). */
const IGNORED = [/[\\/]node_modules[\\/]/i];

/**
 * A step's trace (the events of its processes) with every path's state now.
 * @param {TraceEvent[]} events
 * @param {{ cache: StatCache, ignore?: (p: string) => boolean, previous?: StepRecord | undefined }} options  previous:
 *   the step's last record, whose units a kept unit carries over
 * @returns {StepTrace}
 */
export function traceState(events, { cache, ignore = () => false, previous }) {
  /** @type {Map<string, boolean>} path -> listed */
  const touched = new Map();
  /** @type {Set<string>} */
  const written = new Set();
  /** @type {Map<string, GitCommand>} */
  const git = new Map();
  /** @type {Set<string>} */
  const untraceable = new Set();
  // Units (units.mjs): the declared roots, keyed inputs and whole outputs, the kept units, and
  // per path the units that touched it and the commands that did.
  /** @type {string[]} */
  const roots = [];
  /** @type {Set<string>} */
  const free = new Set();
  /** @type {Set<string>} */
  const carried = new Set();
  /** @type {Map<string, Set<string>>} */
  const unitsOf = new Map();
  /** @type {Map<number, Set<string>>} */
  const byCmd = new Map();
  for (const e of events) {
    if (e.k === 'u') { untraceable.add(String(e.why)); continue; }
    if (e.k === 'x') {
      const cmd = { args: (e.a || []).map(String), cwd: String(e.cwd || ''), out: String(e.o || '') };
      git.set(JSON.stringify([cmd.args, cmd.cwd]), cmd);
      continue;
    }
    if (e.k === 'c') { carried.add(String(e.u)); continue; }
    if (!e.p) continue;
    const p = path.resolve(e.p);
    if (e.k === 'o') { roots.push(p); continue; }
    if (e.k === 'K' || e.k === 'O') { free.add(p); continue; }
    if (IGNORED.some((re) => re.test(p)) || ignore(p)) continue;
    touched.set(p, (touched.get(p) || false) || e.k === 'd');
    if (e.k === 'w') written.add(p);
    if (e.u !== undefined) {
      const list = unitsOf.get(p) || new Set();
      list.add(String(e.u));
      unitsOf.set(p, list);
    }
    if (e.cmd !== undefined) {
      const list = byCmd.get(e.cmd) || new Set();
      list.add(p);
      byCmd.set(e.cmd, list);
    }
  }
  /** @type {Map<string, Set<string>>} unit -> its own paths */
  const owned = new Map();
  const under = (/** @type {string} */ p) => roots.some((r) => isUnder(p, r));
  for (const [p, ids] of unitsOf) {
    if (!under(p) || free.has(p)) continue;
    for (const id of ids) {
      const list = owned.get(id) || new Set();
      list.add(p);
      owned.set(id, list);
    }
  }
  // A kept unit's paths, as the last record has them: they are still its own.
  for (const id of carried) {
    const before = previous?.units?.[id];
    if (!before) continue;
    const list = owned.get(id) || new Set();
    for (const p of before) {
      list.add(p);
      if (!touched.has(p)) touched.set(p, String(previous?.paths[p] || '').startsWith('d:'));
    }
    owned.set(id, list);
  }
  /** @type {Record<string, string>} */
  const paths = {};
  for (const p of [...touched.keys()].sort()) paths[p] = pathState(p, /** @type {boolean} */ (touched.get(p)), cache);
  /** @type {StepTrace} */
  const out = { paths, git: [...git.values()], untraceable: [...untraceable].sort(), written: [...written].sort() };
  if (!roots.length) return out;
  const ownedPaths = new Set([...owned.values()].flatMap((list) => [...list]));
  /** @type {Record<string, string[]>} */
  const units = {};
  for (const id of [...owned.keys()].sort()) units[id] = [.../** @type {Set<string>} */ (owned.get(id))].sort();
  const commands = Math.max(-1, ...byCmd.keys()) + 1;
  const cmdShared = Array.from({ length: commands }, (_, i) => [...(byCmd.get(i) || [])].filter((p) => !ownedPaths.has(p) && !free.has(p)).sort());
  return { ...out, units, free: [...free].sort(), cmdShared };
}

/** Whether p is strictly under the folder root. @param {string} p @param {string} root */
function isUnder(p, root) {
  const rel = path.relative(root, p);
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * Every path of a record whose state is not the one recorded.
 * @param {StepRecord} record
 * @param {{ cache: StatCache }} options
 * @returns {string[]}
 */
export function changedPaths(record, { cache }) {
  return Object.entries(record.paths).filter(([p, before]) => pathState(p, before.startsWith('d:'), cache) !== before).map(([p]) => p);
}

/**
 * Which commands of a step that builds by units may keep units this time, and which units must be
 * built again: a unit whose own paths changed is stale; a command that touched a changed path no
 * unit owns, and that was not declared free, builds every unit ('all'). Null when the step has no
 * units or cannot keep any (its commands, git answers or traceability say so: it runs whole).
 * Units are only ever kept where every path the last run saw is accounted for: a change the record
 * cannot place makes every command 'all'.
 * @param {StepRecord | undefined} record
 * @param {{ cache: StatCache, signature: string, commands: number, runGit?: (cmd: GitCommand) => string }} options
 * @returns {UnitDecision | null}
 */
export function unitPlan(record, { cache, signature, commands, runGit = gitDigest }) {
  if (!record?.units || !record.cmdShared || !record.unitRun) return null;
  if (record.signature !== signature || record.untraceable.length || record.cmdShared.length !== commands) return null;
  if (record.git.some((cmd) => runGit(cmd) !== cmd.out)) return null;
  const changed = new Set(changedPaths(record, { cache }));
  /** @type {Set<string>} */
  const stale = new Set();
  for (const [id, list] of Object.entries(record.units)) if (list.some((p) => changed.has(p))) stale.add(id);
  // A changed path no unit owns, nothing declared free and no command is known to have touched:
  // the record cannot place it, so nothing is kept.
  const placed = new Set([...Object.values(record.units).flat(), ...(record.free || []), ...record.cmdShared.flat()]);
  const unplaced = [...changed].some((p) => !placed.has(p));
  const modes = record.cmdShared.map((list) => (unplaced || list.some((p) => changed.has(p)) ? 'all' : 'units'));
  return { modes: /** @type {('units' | 'all')[]} */ (modes), stale: [...stale].sort(), known: Object.keys(record.units).sort(), changed: changed.size };
}

/**
 * Why a recorded step would not read exactly what it read last time, or null when it would.
 * @param {StepRecord | undefined} record
 * @param {{ cache: StatCache, signature: string, runGit?: (cmd: GitCommand) => string }} options
 * @returns {string | null}
 */
export function staleBecause(record, { cache, signature, runGit = gitDigest }) {
  if (!record) return 'no record of a previous run';
  if (record.signature !== signature) return 'its commands changed';
  if (record.untraceable.length) return `the trace cannot follow it (${record.untraceable[0]})`;
  for (const [p, before] of Object.entries(record.paths)) {
    const now = pathState(p, before.startsWith('d:'), cache);
    if (now !== before) return `${p} ${describeChange(before, now)}`;
  }
  for (const cmd of record.git) {
    if (runGit(cmd) !== cmd.out) return `git ${cmd.args.join(' ')} answers differently`;
  }
  return null;
}

/** @param {string} before @param {string} now */
function describeChange(before, now) {
  if (now === 'm') return 'is gone';
  if (before === 'm') return 'appeared';
  if (before.startsWith('d') !== now.startsWith('d')) return 'changed kind';
  return before.startsWith('d') ? 'has a different listing' : 'changed';
}

/** Run a recorded git command again; its output's digest. @param {GitCommand} cmd */
export function gitDigest(cmd) {
  try {
    return sha1(execFileSync('git', cmd.args, { cwd: cmd.cwd, encoding: 'buffer', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 512 * 1024 * 1024 }));
  } catch {
    return 'failed';
  }
}

/**
 * The events of a trace file (JSON lines; a line cut short by a crash is skipped).
 * @param {string} file
 * @returns {TraceEvent[]}
 */
export function readTrace(file) {
  if (!existsSync(file)) return [];
  /** @type {TraceEvent[]} */
  const out = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* skipped */ }
  }
  return out;
}

/**
 * Paths both steps touch where one of them writes: two steps that ran at the same time must have
 * none (else the order they ran in could matter).
 * @param {StepTrace} a
 * @param {StepTrace} b
 */
export function overlap(a, b) {
  const aw = new Set(a.written);
  const bw = new Set(b.written);
  /** @type {string[]} */
  const out = [];
  for (const p of Object.keys(a.paths)) if (bw.has(p) && !isFolder(a.paths[p])) out.push(p);
  for (const p of Object.keys(b.paths)) if (aw.has(p) && !isFolder(b.paths[p])) out.push(p);
  return [...new Set(out)].sort();
}
/** A folder that is only created or probed by both is no conflict; a listing of it is. @param {string | undefined} state */
const isFolder = (state) => state === 'd';

// ------------------------------------------------------------------ code and context

/** Roots whose files are code: a change in one is a full build. */
export const CODE_ROOTS = Object.freeze(['packages/', 'scripts/', 'src/', 'config/']);

/**
 * The code fingerprint: every records-class file under the code roots, and the root files
 * (package.json, package-lock.json), by content.
 * @param {{ path: string, blob: string, tracked: boolean }[]} files  publish-inputs.mjs workingTreeFiles()
 */
export function codeFingerprint(files) {
  const kept = files.filter((f) => (CODE_ROOTS.some((root) => f.path.startsWith(root)) || !f.path.includes('/'))
    && publishInputClass(f.path, { tracked: f.tracked }) === 'records');
  kept.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const h = createHash('sha256');
  for (const f of kept) h.update(`${f.path}\0${f.blob}\n`);
  return h.digest('hex').slice(0, 32);
}

/** Environment variables a step can read that change its output. */
const CONTEXT_ENV = /^(CIVGRAPH_|MANIFEST_ARGS$|SOURCE_DATE_EPOCH$|PYTHON|LANG$|LC_|TZ$)/;

/**
 * The build context: the incremental schema, node and platform, the options that change the output,
 * and the environment the steps see.
 * @param {{ env: NodeJS.ProcessEnv, args: string[] }} input
 */
export function buildContext({ env, args }) {
  const vars = Object.keys(env).filter((k) => CONTEXT_ENV.test(k) && k !== 'CIVGRAPH_TRACE_FILE' && k !== 'CIVGRAPH_SCRATCH').sort().map((k) => `${k}=${env[k]}`);
  return sha1(JSON.stringify({ schema: INCREMENTAL_SCHEMA, node: process.version, platform: process.platform, args, vars })).slice(0, 32);
}

/**
 * Whether the tables a previous build kept can stand in a build seeded from `now`: the sort keys of
 * a carried table are what stableOrder gave against the previous seed, so the seed must be that
 * same file, or the previous build itself (stableOrder is idempotent: a build's own keys, already in
 * source order, are kept), or a file with the previous build's dataset version (the last-loaded
 * snapshot after a publish of that build).
 * @param {SeedIdentity} before  the seed of the previous build
 * @param {SeedIdentity} now
 * @param {string} previousVersion  the previous build's dataset version
 */
export function seedFollows(before, now, previousVersion) {
  if (now.kind === 'none') return before.kind === 'none';
  if (now.kind === 'previous') return true;
  if (now.version && now.version === previousVersion) return true;
  return before.kind === 'file' && before.file === now.file && before.stamp === now.stamp && before.version === now.version;
}

/**
 * Why the build cannot be incremental, or null when it can.
 * @param {BuildManifest | null} manifest
 * @param {{ code: string, context: string, seed: SeedIdentity, dbStamp: string, full: boolean, allowed: boolean }} now
 */
export function fullBuildBecause(manifest, now) {
  if (now.full) return '--full';
  if (!now.allowed) return 'an option that changes the output (only --full, --serial, --force-transform and --no-source-checks keep a build incremental)';
  if (!manifest) return 'no incremental manifest from the last build';
  if (manifest.schema !== INCREMENTAL_SCHEMA) return `the incremental manifest is of schema ${manifest.schema}, not ${INCREMENTAL_SCHEMA}`;
  if (manifest.code !== now.code) return 'the code changed (packages/, scripts/, src/, config/ or a root file)';
  if (manifest.context !== now.context) return 'the build context changed (node, options or the CIVGRAPH_* environment)';
  if (!now.dbStamp) return 'no previous database';
  if (manifest.db !== now.dbStamp) return 'the database is not the one the manifest describes';
  if (!seedFollows(manifest.seed, now.seed, manifest.version)) return 'the stable-order seed changed';
  return null;
}

// ------------------------------------------------------------------ the ingest groups

/**
 * Which ingest groups keep their tables from the previous build. A group is carried when its
 * inputs are unchanged (`fresh`), every table it reads was carried too, and no group after it that
 * runs again reads one of its sort-keyed tables: a carried table holds the previous build's
 * stabilised sort keys, where a full build's later ingests would read the positions the ingest
 * wrote. Settled by removal until nothing changes (it only ever removes).
 * @param {{ id: string, record?: GroupRecord, fresh: boolean }[]} groups  in build order
 * @param {Set<string>} stableTables  tables with a stableOrder
 * @returns {Set<string>} the ids of the carried groups
 */
export function planCarry(groups, stableTables) {
  const carried = new Set(groups.filter((g) => g.fresh && g.record).map((g) => g.id));
  for (let changed = true; changed;) {
    changed = false;
    for (let i = 0; i < groups.length; i += 1) {
      const g = /** @type {{ id: string, record?: GroupRecord, fresh: boolean }} */ (groups[i]);
      if (!carried.has(g.id) || !g.record) continue;
      const before = new Set(groups.slice(0, i).filter((x) => carried.has(x.id)).flatMap((x) => x.record?.tables || []));
      const writtenBefore = new Set(groups.slice(0, i).flatMap((x) => x.record?.tables || []));
      // A group before it that runs again with no record writes tables nobody knows: assume it read them.
      const unknownBefore = groups.slice(0, i).some((x) => !x.record && !carried.has(x.id));
      const readsChanged = unknownBefore || g.record.tablesRead.some((t) => writtenBefore.has(t) && !before.has(t));
      const sorted = g.record.tables.filter((t) => stableTables.has(t));
      const laterReader = groups.slice(i + 1).some((h) => !carried.has(h.id) && (h.record?.tablesRead || []).some((t) => sorted.includes(t)));
      if (readsChanged || laterReader) { carried.delete(g.id); changed = true; }
    }
  }
  return carried;
}

/**
 * The tables an SQL statement reads and writes, among `known`.
 * @param {string} sql
 * @param {Set<string>} known
 */
export function sqlTables(sql, known) {
  /** @type {Set<string>} */
  const reads = new Set();
  /** @type {Set<string>} */
  const writes = new Set();
  const text = sql.replace(/'(?:[^']|'')*'/g, "''");
  for (const m of text.matchAll(/\b(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM|DROP\s+TABLE(?:\s+IF\s+EXISTS)?|CREATE\s+(?:TEMP\s+)?TABLE(?:\s+IF\s+NOT\s+EXISTS)?)\s+(?:main\.)?([A-Za-z_][A-Za-z0-9_]*)/gi)) {
    const t = /** @type {string} */ (m[1]);
    if (known.has(t)) writes.add(t);
  }
  for (const m of text.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\b/g)) {
    const t = /** @type {string} */ (m[1]);
    if (known.has(t) && !writes.has(t)) reads.add(t);
  }
  return { reads, writes };
}

/**
 * Copy `tables` and the documents named from an attached database (`schema`) into main, the rows of
 * each table in rowid order, so every row keeps its rowid and the table is as the previous build
 * left it: what a carried group gives the new build.
 * @param {import('@civgraph/storage/node').SqliteHandle} db
 * @param {string} schema
 * @param {string[]} tables
 * @param {string[]} docNames
 * @returns {{ name: string, body: string }[]} the documents
 */
export function copyTables(db, schema, tables, docNames) {
  transaction(db, () => {
    for (const t of tables) db.exec(`INSERT INTO main.${t} SELECT * FROM ${schema}.${t} ORDER BY rowid`);
  });
  const docRead = db.prepare(`SELECT body FROM ${schema}.documents WHERE name = ?`);
  return docNames.map((name) => {
    const row = docRead.get(name);
    if (!row) throw new Error(`copyTables: the previous build has no document ${name}`);
    return { name, body: String(row['body']) };
  });
}

// ------------------------------------------------------------------ the manifest

/** @param {string} file @returns {BuildManifest | null} */
export function readManifest(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

/** Written through a rename, so a crash leaves the old manifest or none. @param {string} file @param {BuildManifest} manifest */
export function writeManifest(file, manifest) {
  writeFileSync(`${file}.next`, `${JSON.stringify(manifest)}\n`);
  renameSync(`${file}.next`, file);
}
