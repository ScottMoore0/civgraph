#!/usr/bin/env node
/**
 * Load a Lawmakers speech database's SQL files (build-speeches-d1-sql.py) into its D1 database, file by file, resumably.
 * For an owner-approved load only (LANDING.md): it writes to the named remote database and to nothing else.
 *
 *   node scripts/records/speeches/load-speeches-d1.mjs --dir E:/civgraph-parliament/search/d1-seanad
 *       [--database civgraph-speeches-seanad] [--log E:/civgraph-parliament/search/load-seanad.log]
 *       [--max-row-writes 40000000] [--estimate] [--cwd <checkout whose wrangler login and config to use>]
 *
 *   --estimate         print the rows the load would write (from manifest.json) and stop; touches nothing remote
 *   --max-row-writes   stop before the first file that would take this load's rows written past the figure
 *                      (D1 Workers Paid includes 50M row writes a month, then $1 a million)
 *
 * The files run in manifest.json order, one `wrangler d1 execute --remote --file` each. Each finished file is recorded in
 * <dir>/load-state.json with the rows D1 says it wrote, so a stopped load starts again at the first file not done.
 * A transient failure (D1 overloaded, 7429; the network; a 5xx; wrangler crashing) is retried after LOAD_RETRY_MS. The
 * data files are INSERT OR REPLACE, so running one again is harmless; an FTS file is not (it would index its speeches
 * twice), so before one is retried its rowid range is counted in speeches_fts_docsize: all there, it is done; none,
 * it runs again; part, the load stops for a person to look (a single statement cannot half-commit, so that would be
 * a surprise worth stopping for). Progress goes to --log as well as the console.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { WRANGLER, d1Env } from '@civgraph/loader/verify-load.mjs';

/** The waits before a file's 2nd to 7th attempts; D1 overloaded waits at least LOAD_RETRY_MS.overloaded. */
export const LOAD_RETRY_MS = Object.freeze({ waits: Object.freeze([15_000, 45_000, 90_000, 180_000, 300_000, 600_000]), overloaded: 90_000 });

/**
 * @typedef {{ file: string, kind: 'schema' | 'data' | 'small' | 'indexes' | 'fts-create' | 'fts', rows?: number, updates?: number,
 *   rowids?: [number, number], textBytes?: number }} ManifestFile
 * @typedef {{ database: string, body: string, speeches: number, updates: number, files: ManifestFile[] }} Manifest
 * @typedef {{ rowsWritten: number, rowsRead: number, sizeMb: number | null, attempts: number, seconds: number, at: string }} FileDone
 * @typedef {{ database: string, done: Record<string, FileDone> }} LoadState
 */

/**
 * Rows a file is expected to write, for the estimate before a load: a speech row is one write and each index on it one
 * more; an appended part one; an FTS range one docsize row per speech plus its index pages (about one 4 KB page per
 * 9 KB of text, the Seanad build's ratio of index to text, 43%, doubled for merging).
 * @param {ManifestFile} f
 * @param {number} indexes the indexes on speeches when the data goes in (0: they are created after the data)
 */
export function expectedWrites(f, indexes = 0) {
  const rows = f.rows ?? 0;
  switch (f.kind) {
    case 'data': return rows * (1 + indexes) + (f.updates ?? 0);
    case 'small': return rows;
    case 'indexes': return rows;
    case 'fts': return rows + Math.ceil(((f.textBytes ?? 0) * 0.43 * 2) / 4096);
    default: return 50;
  }
}

/**
 * Is wrangler's failure worth another attempt: D1 overloaded, the network, a server error, wrangler itself dying?
 * A SQL error (a constraint, a syntax error, a statement too big) is not.
 * @param {string} output
 */
export function isTransient(output) {
  if (/SQLITE_(CONSTRAINT|ERROR)\b|syntax error|UNIQUE constraint|too big|SQLITE_TOOBIG/i.test(output) && !/7429|overloaded/i.test(output)) return false;
  return /7429|overloaded|fetch failed|network|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|timed? ?out|\b5\d\d\b|internal error|try again|temporar|7403|exceeded the CPU|Durable Object reset|storage operation exceeded/i.test(output)
    || output.trim() === '';
}

/** @param {number} attempt the attempt that failed (1 = the first) @param {string} output */
export function retryWait(attempt, output) {
  const base = LOAD_RETRY_MS.waits[attempt - 1];
  if (base === undefined) return null;
  return /7429|overloaded/i.test(output) ? Math.max(base, LOAD_RETRY_MS.overloaded) : base;
}

/**
 * The files still to load, in order, and the rows they are expected to write.
 * @param {Manifest} manifest
 * @param {LoadState} state
 */
export function remaining(manifest, state) {
  const indexesAt = manifest.files.findIndex((f) => f.kind === 'indexes');
  const todo = manifest.files.filter((f) => !state.done[f.file]);
  return todo.map((f) => ({ file: f, expected: expectedWrites(f, indexesAt >= 0 && manifest.files.indexOf(f) > indexesAt ? 2 : 0) }));
}

/**
 * What an FTS range's docsize count means for a retry.
 * @param {number} found rows of speeches_fts_docsize in the range
 * @param {number} expected speeches in the range
 * @returns {'done' | 'retry' | 'stop'}
 */
export function ftsRangeVerdict(found, expected) {
  if (found === expected) return 'done';
  if (found === 0) return 'retry';
  return 'stop';
}

/** wrangler's --json answer: the meta of its last result, or null. @param {string} text */
export function parseWranglerJson(text) {
  const start = text.indexOf('[');
  if (start < 0) return null;
  try {
    const parsed = JSON.parse(text.slice(start));
    const last = Array.isArray(parsed) ? parsed[parsed.length - 1] : null;
    if (!last || last.success === false) return null;
    const meta = last.meta || {};
    const summary = (last.results || [])[0] || {};
    return {
      rowsWritten: Number(meta.rows_written ?? summary['Rows written'] ?? 0),
      rowsRead: Number(meta.rows_read ?? summary['Rows read'] ?? 0),
      sizeMb: meta.size_after ? Math.round(meta.size_after / 1e4) / 100 : (summary['Database size (MB)'] ? Number(summary['Database size (MB)']) : null),
      results: last.results || [],
    };
  } catch {
    return null;
  }
}

/**
 * The command line.
 * @param {string[]} argv
 * @returns {{ dir: string | null, database: string | null, log: string | null, cwd: string | null, estimate: boolean, maxRowWrites: number }}
 */
export function parseArgs(argv) {
  /** @type {Map<string, string | true>} */
  const out = new Map();
  for (let i = 0; i < argv.length; i++) {
    const k = String(argv[i]);
    if (!k.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out.set(k.slice(2), true);
    else { out.set(k.slice(2), next); i++; }
  }
  const str = (/** @type {string} */ k) => { const v = out.get(k); return typeof v === 'string' ? v : null; };
  const cap = str('max-row-writes');
  return { dir: str('dir'), database: str('database'), log: str('log'), cwd: str('cwd'), estimate: out.has('estimate'),
    maxRowWrites: cap ? Number(cap) : Infinity };
}

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (!a.dir) throw new Error('give --dir <folder of build-speeches-d1-sql.py output>');
  const dir = path.resolve(a.dir);
  /** @type {Manifest} */
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const database = a.database ?? manifest.database;
  if (!/^civgraph-speeches-[a-z]+$/.test(database)) throw new Error(`refusing to load into ${database}: only civgraph-speeches-<chamber> databases`);
  const logFile = a.log ?? path.join(path.dirname(dir), `load-${manifest.body}.log`);
  const stateFile = path.join(dir, 'load-state.json');
  /** @type {LoadState} */
  const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : { database, done: {} };
  if (state.database !== database) throw new Error(`${stateFile} is for ${state.database}, not ${database}`);
  const cwd = a.cwd ?? process.cwd();
  const cap = a.maxRowWrites;
  const t0 = Date.now();
  const log = (/** @type {string} */ s) => {
    const line = `${new Date().toISOString()} [${((Date.now() - t0) / 1000).toFixed(0)}s] ${s}`;
    console.log(line);
    appendFileSync(logFile, `${line}\n`);
  };
  const todo = remaining(manifest, state);
  const expectedAll = todo.reduce((n, t) => n + t.expected, 0);
  const doneWrites = Object.values(state.done).reduce((n, d) => n + d.rowsWritten, 0);
  log(`${database}: ${manifest.files.length} files, ${todo.length} to load; expected rows written ~${expectedAll.toLocaleString('en-GB')} `
    + `(done so far: ${doneWrites.toLocaleString('en-GB')})`);
  if (a.estimate) return;

  const wrangler = (/** @type {string[]} */ cmd) => {
    const res = spawnSync(process.execPath, [WRANGLER, ...cmd], { cwd, env: d1Env(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    return { status: res.status, out: `${res.stdout || ''}\n${res.stderr || ''}` };
  };
  const query = (/** @type {string} */ sql) => {
    const res = wrangler(['d1', 'execute', database, '--remote', '--json', '--yes', '--command', sql]);
    const parsed = res.status === 0 ? parseWranglerJson(res.out) : null;
    if (!parsed) throw new Error(`query failed: ${sql}\n${res.out.slice(-800)}`);
    return parsed.results;
  };

  let written = doneWrites;
  for (const { file, expected } of todo) {
    if (written + expected > cap) {
      log(`STOP before ${file.file}: rows written would pass --max-row-writes ${cap.toLocaleString('en-GB')} (at ${written.toLocaleString('en-GB')}, this file ~${expected.toLocaleString('en-GB')})`);
      process.exitCode = 3;
      return;
    }
    const started = Date.now();
    for (let attempt = 1; ; attempt++) {
      const res = wrangler(['d1', 'execute', database, '--remote', '--json', '--yes', '--file', path.join(dir, file.file)]);
      const parsed = res.status === 0 ? parseWranglerJson(res.out) : null;
      if (parsed) {
        const record = { rowsWritten: parsed.rowsWritten, rowsRead: parsed.rowsRead, sizeMb: parsed.sizeMb, attempts: attempt,
          seconds: Math.round((Date.now() - started) / 1000), at: new Date().toISOString() };
        state.done[file.file] = record;
        writeFileSync(stateFile, `${JSON.stringify(state, null, 1)}\n`);
        written += parsed.rowsWritten;
        log(`ok ${file.file} (${file.kind}${file.rows ? `, ${file.rows} rows` : ''}): wrote ${parsed.rowsWritten.toLocaleString('en-GB')} rows, `
          + `db ${parsed.sizeMb ?? '?'} MB, total written ${written.toLocaleString('en-GB')}, ${record.seconds}s, attempt ${attempt}`);
        break;
      }
      const tail = res.out.trim().split('\n').slice(-6).join(' | ').slice(0, 600);
      const wait = isTransient(res.out) ? retryWait(attempt, res.out) : null;
      log(`FAIL ${file.file} attempt ${attempt} (exit ${res.status}): ${tail}`);
      if (wait === null) {
        log(`STOP at ${file.file}: ${isTransient(res.out) ? 'out of retries' : 'not a transient failure'}; resume with the same command`);
        process.exitCode = 1;
        return;
      }
      await sleep(wait);
      if (file.kind === 'fts' && file.rowids) {
        // The failed attempt may have committed (a network failure after D1 finished): look before running it again.
        let found;
        try {
          const rows = query(`SELECT COUNT(*) AS n FROM speeches_fts_docsize WHERE id BETWEEN ${file.rowids[0]} AND ${file.rowids[1]}`);
          found = Number(rows[0]?.n ?? -1);
        } catch (error) {
          log(`could not count ${file.file}'s range (${String(error).slice(0, 200)}); waiting and trying the count again`);
          attempt--;
          continue;
        }
        const verdict = ftsRangeVerdict(found, file.rows ?? -1);
        log(`${file.file}: ${found} of ${file.rows} speeches already indexed -> ${verdict}`);
        if (verdict === 'done') {
          state.done[file.file] = { rowsWritten: expected, rowsRead: 0, sizeMb: null, attempts: attempt, seconds: Math.round((Date.now() - started) / 1000),
            at: new Date().toISOString() };
          writeFileSync(stateFile, `${JSON.stringify(state, null, 1)}\n`);
          written += expected;
          break;
        }
        if (verdict === 'stop') {
          log(`STOP at ${file.file}: its range is part indexed; look before going on`);
          process.exitCode = 2;
          return;
        }
      }
    }
  }
  const n = Number(query('SELECT COUNT(*) AS n FROM speeches')[0]?.n ?? -1);
  log(`done: ${n.toLocaleString('en-GB')} speeches in ${database} (manifest: ${manifest.speeches.toLocaleString('en-GB')}) `
    + `${n === manifest.speeches ? 'MATCH' : 'MISMATCH'}; rows written by this load ${written.toLocaleString('en-GB')}`);
  if (n !== manifest.speeches) process.exitCode = 4;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error); process.exitCode = 1; });
}
