// @ts-check
/**
 * The records build's read tracer (packages/loader/src/incremental.mjs). It records every path a
 * process reads, lists, probes, writes or removes, and every command it runs, so the build can tell
 * next time whether anything a step looked at has changed. Nothing here changes what a call does
 * or returns.
 *
 * It is preloaded (node --require) into a transform or an ingest group with CIVGRAPH_TRACE_FILE
 * naming a file: the events of the whole process are appended to that file as JSON lines when it
 * exits. A node child inherits the preload (its env is given the trace again if a caller replaced
 * it); python goes through trace_reads.py. Without CIVGRAPH_TRACE_FILE it does nothing.
 *
 * The events (paths absolute):
 *   {"k":"r","p":path}           a file read, or a module loaded
 *   {"k":"w","p":path}           a path written, created, renamed into or out of, or removed
 *   {"k":"d","p":path}           a folder listed
 *   {"k":"p","p":path}           a path probed (stat, exists, access)
 *   {"k":"x","c":"git","a":[...],"cwd":dir,"o":sha1}  a git command run synchronously, with the
 *                                digest of its output (the build runs it again to compare)
 *   {"k":"u","why":text}         something the trace cannot follow (python or a shell started from
 *                                node, an asynchronous git, a recursive listing, a glob): the step
 *                                then always runs again
 *
 * Units (wave 45): a generator that builds one part of its output at a time (an election's
 * bundle) marks the part it is working on through the API below, and every path event while it
 * does carries `"u":id`. It also declares, once:
 *   {"k":"o","p":root}           a root under which a path touched inside a unit belongs to that unit
 *   {"k":"K","p":path}           an input whose effect on a unit reaches it only through the unit's
 *                                own arguments, which the generator compares itself (the elections index)
 *   {"k":"O","p":path}           an output the generator writes whole every run (read only to keep its
 *                                stamp): its earlier state is not an input that forces every unit to run
 *   {"k":"c","u":id}             a unit kept from the last run, unbuilt: its paths are carried over
 * incremental.mjs (traceState, unitPlan) turns these into the step's units; packages/loader/src/units.mjs
 * is the generators' side.
 */
'use strict';

const MARK = Symbol.for('civgraph.recordsReadTracer');

/** @typedef {Record<string, unknown>} TraceEvent */
/** @typedef {(event: TraceEvent) => void} Sink */
/** @typedef {(...args: unknown[]) => unknown} AnyFunction */

/** @type {{ sink: Sink | null, unit: string | null }} */
const state = { sink: null, unit: null };

/** @param {TraceEvent} event */
const note = (event) => { if (state.sink) state.sink(state.unit !== null && typeof event['p'] === 'string' ? { ...event, u: state.unit } : event); };

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const childProcess = require('node:child_process');
const { fileURLToPath } = require('node:url');

/**
 * The path argument as an absolute path, or null (a file descriptor, a FileHandle).
 * @param {unknown} p
 */
function asPath(p) {
  if (typeof p === 'string') return path.resolve(p);
  if (p instanceof URL) return p.protocol === 'file:' ? path.resolve(fileURLToPath(p)) : null;
  if (Buffer.isBuffer(p)) return path.resolve(p.toString('utf8'));
  return null;
}

/** @param {string} kind @param {unknown} p */
function record(kind, p) {
  if (!state.sink) return;
  const abs = asPath(p);
  if (abs !== null) note({ k: kind, p: abs });
}

const WRITE_FLAGS = /[wa+]/;
const O_WRITE = fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_TRUNC | fs.constants.O_APPEND;
/** @param {unknown} flags */
const writes = (flags) => (typeof flags === 'string' ? WRITE_FLAGS.test(flags) : typeof flags === 'number' ? (flags & O_WRITE) !== 0 : false);

/**
 * Replace target[name] by a function that records its path arguments first.
 * @param {object} target
 * @param {string} name
 * @param {(args: unknown[]) => void} before
 */
function wrap(target, name, before) {
  const table = /** @type {Record<string, unknown>} */ (target);
  const fn = table[name];
  if (typeof fn !== 'function') return;
  const call = /** @type {AnyFunction} */ (fn);
  /** @this {unknown} @param {unknown[]} args */
  const wrapped = function (...args) {
    if (state.sink) {
      try { before(args); } catch { /* a trace never changes the call */ }
    }
    return call.apply(this, args);
  };
  Object.defineProperties(wrapped, Object.getOwnPropertyDescriptors(fn));
  table[name] = wrapped;
}

/** The fs calls and what each one's path arguments are. */
/** @type {Record<string, (args: unknown[]) => void>} */
const FS_CALLS = {
  readFile: (a) => record('r', a[0]),
  // A recursive listing would need a digest of the whole tree: not followed.
  readdir: (a) => (a[1] && typeof a[1] === 'object' && /** @type {{ recursive?: boolean }} */ (a[1]).recursive ? note({ k: 'u', why: 'lists a folder recursively' }) : record('d', a[0])),
  glob: () => note({ k: 'u', why: 'globs' }),
  opendir: (a) => record('d', a[0]),
  stat: (a) => record('p', a[0]),
  lstat: (a) => record('p', a[0]),
  statfs: (a) => record('p', a[0]),
  access: (a) => record('p', a[0]),
  exists: (a) => record('p', a[0]),
  realpath: (a) => record('p', a[0]),
  readlink: (a) => record('p', a[0]),
  open: (a) => record(writes(a[1]) ? 'w' : 'r', a[0]),
  writeFile: (a) => record('w', a[0]),
  appendFile: (a) => record('w', a[0]),
  truncate: (a) => record('w', a[0]),
  unlink: (a) => record('w', a[0]),
  rm: (a) => record('w', a[0]),
  rmdir: (a) => record('w', a[0]),
  mkdir: (a) => record('w', a[0]),
  mkdtemp: (a) => record('w', a[0]),
  copyFile: (a) => { record('r', a[0]); record('w', a[1]); },
  cp: (a) => { record('r', a[0]); record('d', a[0]); record('w', a[1]); },
  rename: (a) => { record('w', a[0]); record('w', a[1]); },
  link: (a) => { record('r', a[0]); record('w', a[1]); },
  symlink: (a) => record('w', a[1]),
  utimes: (a) => record('w', a[0]),
  chmod: (a) => record('w', a[0]),
};

function installFs() {
  for (const [name, before] of Object.entries(FS_CALLS)) {
    wrap(fs, name, before);
    wrap(fs, `${name}Sync`, before);
    wrap(fs.promises, name, before);
  }
  wrap(fs, 'createReadStream', (a) => record('r', a[0]));
  wrap(fs, 'createWriteStream', (a) => record('w', a[0]));
  // ES modules import node:fs's named exports as live bindings of the CommonJS object.
  require('node:module').syncBuiltinESMExports();
}

/**
 * Commands and module loads too, and the events to `traceFile` at exit.
 * @param {string} traceFile
 */
function installPreload(traceFile) {
  /** @type {string[]} */
  const lines = [];
  const seen = new Set();
  state.sink = (event) => {
    const line = JSON.stringify(event);
    if (seen.has(line)) return;
    seen.add(line);
    lines.push(line);
  };
  const appendFileSync = fs.appendFileSync;
  process.on('exit', () => { if (lines.length) appendFileSync(traceFile, `${lines.join('\n')}\n`); });

  const NODE_NAMES = new Set(['node', 'node.exe', path.basename(process.execPath).toLowerCase()]);
  /** @param {unknown} cmd */
  const commandName = (cmd) => path.basename(String(cmd)).toLowerCase();
  /** @param {unknown} cmd */
  const isNode = (cmd) => cmd === process.execPath || NODE_NAMES.has(commandName(cmd));
  /** @param {unknown} cmd */
  const isGit = (cmd) => cmd === 'git' || commandName(cmd) === 'git.exe' || commandName(cmd) === 'git';
  /** @param {unknown} out */
  const digest = (out) => crypto.createHash('sha1').update(typeof out === 'string' || Buffer.isBuffer(out) ? out : String(out ?? '')).digest('hex');
  /**
   * The options of a node child, its env (when one is given) still carrying the trace.
   * @param {unknown} options
   */
  const keepTrace = (options) => {
    if (!options || typeof options !== 'object') return options;
    const o = /** @type {{ env?: Record<string, string | undefined> }} */ (options);
    if (!o.env) return options;
    /** @type {Record<string, string | undefined>} */
    const env = { ...o.env, CIVGRAPH_TRACE_FILE: traceFile };
    if (!String(env['NODE_OPTIONS'] || '').includes(__filename)) env['NODE_OPTIONS'] = `${env['NODE_OPTIONS'] || ''} --require ${JSON.stringify(__filename)}`.trim();
    return { ...o, env };
  };
  /** @param {unknown[]} a */
  const parts = (a) => ({ cmd: a[0], args: Array.isArray(a[1]) ? /** @type {unknown[]} */ (a[1]) : [], optionsAt: Array.isArray(a[1]) ? 2 : 1 });

  const cp = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (childProcess));
  /** @param {string} name @param {(fn: AnyFunction) => AnyFunction} make */
  const replace = (name, make) => {
    const fn = /** @type {AnyFunction} */ (cp[name]);
    const wrapped = make(fn);
    Object.defineProperties(wrapped, Object.getOwnPropertyDescriptors(fn));
    cp[name] = wrapped;
  };
  for (const name of ['spawnSync', 'execFileSync']) {
    replace(name, (fn) => /** @this {unknown} */ function (/** @type {unknown[]} */ ...a) {
      const { cmd, args, optionsAt } = parts(a);
      if (isNode(cmd)) {
        a[optionsAt] = keepTrace(a[optionsAt]);
        return fn.apply(this, a);
      }
      const result = fn.apply(this, a);
      if (isGit(cmd)) {
        const opts = /** @type {{ cwd?: string } | undefined} */ (a[optionsAt]);
        const out = name === 'spawnSync' ? /** @type {{ stdout?: unknown }} */ (result)?.stdout : result;
        note({ k: 'x', c: 'git', a: args.map(String), cwd: path.resolve(opts?.cwd || process.cwd()), o: digest(out) });
      } else note({ k: 'u', why: `runs ${commandName(cmd)}` });
      return result;
    });
  }
  for (const name of ['spawn', 'execFile', 'fork']) {
    replace(name, (fn) => /** @this {unknown} */ function (/** @type {unknown[]} */ ...a) {
      const { cmd, optionsAt } = parts(a);
      if (name === 'fork' || isNode(cmd)) a[optionsAt] = keepTrace(a[optionsAt]);
      else note({ k: 'u', why: `runs ${commandName(cmd)} asynchronously` });
      return fn.apply(this, a);
    });
  }
  for (const name of ['exec', 'execSync']) {
    replace(name, (fn) => /** @this {unknown} */ function (/** @type {unknown[]} */ ...a) {
      note({ k: 'u', why: `runs a shell command (${String(a[0]).slice(0, 60)})` });
      return fn.apply(this, a);
    });
  }

  // A module loaded from a file is a read (a JSON import of a data file included).
  const moduleApi = /** @type {{ registerHooks?: (hooks: { load: (url: string, context: unknown, next: (url: string, context: unknown) => unknown) => unknown }) => unknown }} */ (/** @type {unknown} */ (require('node:module')));
  if (typeof moduleApi.registerHooks === 'function') {
    moduleApi.registerHooks({
      load(url, context, next) {
        if (url.startsWith('file:')) record('r', new URL(url));
        return next(url, context);
      },
    });
  } else note({ k: 'u', why: 'module loads cannot be traced (no module.registerHooks)' });
}

/** The generators' side of units (packages/loader/src/units.mjs reaches it by this symbol). */
const UNITS = Symbol.for('civgraph.recordsReadTracer.units');
/** @type {Record<string, string>} */
const DECLARE = { root: 'o', keyed: 'K', output: 'O' };

const registry = /** @type {Record<symbol, unknown>} */ (/** @type {unknown} */ (globalThis));
const traceFile = process.env['CIVGRAPH_TRACE_FILE'];
if (traceFile && !registry[MARK]) {
  registry[MARK] = true;
  installFs();
  installPreload(traceFile);
  registry[UNITS] = {
    /** @param {string | null} id  the unit now being built, or null when none is */
    unit(id) { state.unit = id === null || id === undefined ? null : String(id); },
    /** @param {'root' | 'keyed' | 'output'} kind @param {string} p */
    declare(kind, p) {
      const k = DECLARE[kind];
      if (!k) throw new Error(`trace-reads: no declaration ${kind}`);
      const saved = state.unit;
      state.unit = null;
      record(k, p);
      state.unit = saved;
    },
    /** @param {string} id  a unit kept unbuilt from the last run */
    carry(id) { if (state.sink) state.sink({ k: 'c', u: String(id) }); },
  };
}
