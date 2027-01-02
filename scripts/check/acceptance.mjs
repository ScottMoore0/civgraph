#!/usr/bin/env node
/**
 * The refactor's acceptance suite (rf-final, 18 Nov 2026): config/acceptance.json lists each
 * acceptance criterion (the owner's A1-A5 and the plan's items) with its evidence and, for an
 * open one, its gaps. This runs the evidence and measures the gaps.
 *
 *   npm run test:acceptance                   every criterion (node tests, npm checks, assertions)
 *   npm run test:acceptance -- --browser      also the browser evidence (Playwright; a local server)
 *   npm run test:acceptance -- --only A1,P2   some criteria
 *   npm run test:acceptance -- --measures     only the gap measures and assertions (no tests run)
 *
 * It fails when a piece of evidence fails, when an assertion does not hold, and when a gap's
 * measure differs from the value config/acceptance.json records (grown: a regression; shrunk:
 * write the new value down, and mark the criterion met when its last gap closes). A summary is
 * printed, and written to tmp/acceptance-report.json.
 *
 * A criterion may also list ratchets (w55-rf-t1, 15 Dec 2026): residue left under a met criterion
 * (code outside a type project, raw colour tokens outside tokens.css, API addresses outside an
 * app's API module, one app importing another, sentence parts built in code, lint warnings),
 * judged as a gap is: the recorded value passes, growth is a regression, a fall is written down.
 * `npm run check:acceptance` (the --measures run) is a step of `npm run check`.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import * as espree from 'espree';
import { createContext, excusedBy } from './architecture/lib.mjs';
import { C6 } from './architecture/state.mjs';
import { specifiers } from './boundaries.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * @typedef {{ measure: string, value: number, note?: string }} Gap
 * @typedef {{ tests?: string[], npm?: string[], asserts?: string[], browser?: string[] }} Evidence
 * @typedef {{ id: string, title: string, status: 'met' | 'open', note?: string, evidence: Evidence, gaps?: Gap[], ratchets?: Gap[] }} Criterion
 * @typedef {{ clients: Record<string, string>, endpointTables: Record<string, string>, notReads: Record<string, string> }} ApiAddressLists
 * @typedef {{ testRoot?: string, codeFilesExclude?: Record<string, string>, apiAddresses?: ApiAddressLists, criteria: Criterion[] }} AcceptanceFile
 * @typedef {{ ok: boolean, detail: string }} Outcome
 */

/** @type {Map<string, string>} */
const textCache = new Map();
/** @param {string} rel */
const readText = (rel) => {
  let body = textCache.get(rel);
  if (body === undefined) {
    body = readFileSync(path.join(ROOT, rel), 'utf8');
    textCache.set(rel, body);
  }
  return body;
};
/** @param {string} rel @returns {unknown} */
const readJson = (rel) => JSON.parse(readText(rel));

/** @type {string[] | null} */
let allTrackedCache = null;
/** Every tracked file in the repository, read from git once per process. */
function allTracked() {
  if (!allTrackedCache) {
    allTrackedCache = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0').filter(Boolean);
  }
  return allTrackedCache;
}

/**
 * Convert a git pathspec (where `*` matches across `/`) into a RegExp.
 * @param {string} spec
 */
function pathspecRegExp(spec) {
  const escaped = spec.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`);
}

/** Tracked files matching git pathspecs. @param {string[]} specs */
function tracked(specs) {
  const all = allTracked();
  if (specs.length === 1 && specs[0] === '*') return all;
  const patterns = specs.map(pathspecRegExp);
  return all.filter((f) => patterns.some((re) => re.test(f)));
}

/** A source without comments. @param {string} source */
const stripComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

/**
 * Whether a module is only a re-export shim at an old path: nothing but `export ... from`
 * statements, and not a Pages route (a route file re-exports its handler for good).
 * @param {string} source
 */
export function isShim(source) {
  const code = stripComments(source).trim();
  if (!code || /\bonRequest/.test(code)) return false;
  const statements = code.split(/;\s*/).map((s) => s.trim()).filter(Boolean);
  return statements.every((s) => /^export\s[\s\S]*?\sfrom\s*['"][^'"]+['"]$/.test(s));
}

/**
 * The compiler options a tsconfig ends up with, following `extends` (relative paths only).
 * @param {string} rel
 * @returns {Record<string, unknown>}
 */
export function effectiveOptions(rel) {
  const config = /** @type {{ extends?: string, compilerOptions?: Record<string, unknown> }} */ (readJson(rel));
  const base = config.extends ? effectiveOptions(path.posix.join(path.posix.dirname(rel), config.extends)) : {};
  return { ...base, ...(config.compilerOptions ?? {}) };
}

/** Every type-check config and package project (not the solution, which compiles nothing). */
function checkConfigs() {
  return tracked(['config/tsconfig*.json', 'functions/tsconfig*.json', 'scripts/intake/tsconfig.json', 'packages/*/tsconfig*.json'])
    .filter((f) => f !== 'config/tsconfig.packages.json');
}

/** The files the package projects compile, through the TypeScript API. */
async function projectFiles() {
  const ts = (await import('typescript')).default;
  /** @type {Set<string>} */
  const out = new Set();
  for (const rel of tracked(['packages/*/tsconfig.project*.json'])) {
    const abs = path.join(ROOT, rel);
    const read = ts.readConfigFile(abs, ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, path.dirname(abs), undefined, abs);
    for (const f of parsed.fileNames) out.add(path.relative(ROOT, f).split(path.sep).join('/'));
  }
  return out;
}

/** The acceptance file. @returns {AcceptanceFile} */
const acceptanceFile = () => /** @type {AcceptanceFile} */ (readJson('config/acceptance.json'));

/** Whether a path is under one of the prefixes (one ending in / is a folder, any other a file). @param {string} rel @param {Iterable<string>} prefixes */
const under = (rel, prefixes) => [...prefixes].some((p) => (p.endsWith('/') ? rel.startsWith(p) : rel === p));

/**
 * The repository's own code files: tracked .js/.mjs/.cjs outside tests, docs and data, and outside
 * config/acceptance.json codeFilesExclude (vendored bundles, each with its reason).
 * @param {AcceptanceFile} [file]
 */
export function codeFiles(file = acceptanceFile()) {
  const exclude = Object.keys(file.codeFilesExclude ?? {});
  return tracked(['*.js', '*.mjs', '*.cjs'])
    .filter((f) => !/^(?:tests|docs|data)\//.test(f) && !/\.test\.[cm]?js$/.test(f) && !/\.min\.js$/.test(f) && !under(f, exclude));
}

/** @type {Promise<Set<string>> | null} */
let typeCheckedCache = null;

/**
 * Compute the tracked files compiled by a subset of tsconfig files (used in-process and by workers).
 * Parsed files, filesystem stats, and module resolutions are shared across configs, and lib/@types
 * plus third-party node_modules .d.ts loading is skipped since only tracked repository code files
 * are checked.
 * @param {string[]} configs
 * @param {string[]} allFiles
 * @returns {Promise<string[]>}
 */
async function typeCheckedFilesFor(configs, allFiles) {
  const ts = (await import('typescript')).default;
  const known = new Set(allFiles);
  /** @type {Map<string, import('typescript').SourceFile | undefined>} */
  const sfCache = new Map();
  /** @type {Map<string, boolean>} */
  const fileExistsCache = new Map();
  /** @type {Map<string, boolean>} */
  const dirExistsCache = new Map();
  /** @type {Map<string, string | undefined>} */
  const readFileCache = new Map();
  /** @type {Map<string, string>} */
  const realpathCache = new Map();
  /** @type {Map<string, string[]>} */
  const dirsCache = new Map();
  /** @type {Map<string, import('typescript').ModuleResolutionCache>} */
  const modResCaches = new Map();
  const canonical = (/** @type {string} */ f) => (process.platform === 'win32' ? f.toLowerCase() : f);
  /** @type {Set<string>} */
  const out = new Set();
  for (const rel of configs) {
    const abs = path.join(ROOT, rel);
    const read = ts.readConfigFile(abs, ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, path.dirname(abs), undefined, abs);
    /** @type {import('typescript').CompilerOptions} */
    const options = { ...parsed.options, noLib: true, types: [] };
    const host = ts.createCompilerHost(options);
    const origParse = host.getSourceFile.bind(host);
    const origFileExists = host.fileExists.bind(host);
    const origReadFile = host.readFile.bind(host);
    const origDirExists = host.directoryExists?.bind(host);
    const origRealpath = host.realpath?.bind(host);
    const origGetDirs = host.getDirectories?.bind(host);
    host.fileExists = (name) => {
      let hit = fileExistsCache.get(name);
      if (hit === undefined) { hit = origFileExists(name); fileExistsCache.set(name, hit); }
      return hit;
    };
    host.readFile = (name) => {
      if (!readFileCache.has(name)) readFileCache.set(name, origReadFile(name));
      return readFileCache.get(name);
    };
    if (origDirExists) {
      host.directoryExists = (name) => {
        let hit = dirExistsCache.get(name);
        if (hit === undefined) { hit = origDirExists(name); dirExistsCache.set(name, hit); }
        return hit;
      };
    }
    if (origRealpath) {
      host.realpath = (name) => {
        let hit = realpathCache.get(name);
        if (hit === undefined) { hit = origRealpath(name); realpathCache.set(name, hit); }
        return hit;
      };
    }
    if (origGetDirs) {
      host.getDirectories = (name) => {
        let hit = dirsCache.get(name);
        if (hit === undefined) { hit = origGetDirs(name); dirsCache.set(name, hit); }
        return hit;
      };
    }
    const resKey = JSON.stringify([options.moduleResolution, options.baseUrl, options.paths, options.rootDirs]);
    let modResCache = modResCaches.get(resKey);
    if (!modResCache) {
      modResCache = ts.createModuleResolutionCache(ROOT, canonical, options);
      modResCaches.set(resKey, modResCache);
    }
    host.getModuleResolutionCache = () => modResCache;
    host.getSourceFile = (name, version, onError, fresh) => {
      const norm = name.replace(/\\/g, '/');
      if (norm.includes('/node_modules/') && !norm.includes('/node_modules/@civgraph/')) return undefined;
      const key = `${name}|${typeof version === 'object' ? `${version.languageVersion}:${version.impliedNodeFormat}` : version}`;
      if (!sfCache.has(key)) sfCache.set(key, origParse(name, version, onError, fresh));
      return sfCache.get(key);
    };
    const rootNames = parsed.fileNames.filter((f) => known.has(path.relative(ROOT, f).split(path.sep).join('/')));
    const program = ts.createProgram({ rootNames, options, host, ...(parsed.projectReferences ? { projectReferences: parsed.projectReferences } : {}) });
    for (const sf of program.getSourceFiles()) out.add(path.relative(ROOT, sf.fileName).split(path.sep).join('/'));
  }
  return [...out];
}

/**
 * Every file some type-check config or package project compiles: its tracked roots and every file
 * they import (what `tsc --listFilesOnly` lists), over all of them. Runs across worker threads so
 * the 30+ tsconfigs do not serialize on one core.
 */
async function typeCheckedFiles() {
  if (typeCheckedCache) return typeCheckedCache;
  typeCheckedCache = (async () => {
    const allFiles = allTracked();
    const configs = tracked(['*tsconfig*.json']).filter((f) => f !== 'config/tsconfig.packages.json' && !/^(?:tests|docs|data)\//.test(f));
    const workerCount = Math.min(Math.max(1, availableParallelism()), 4, configs.length);
    if (workerCount <= 1 || configs.length < 4) return new Set(await typeCheckedFilesFor(configs, allFiles));
    /** @type {string[][]} */
    const chunks = Array.from({ length: workerCount }, () => []);
    for (let i = 0; i < configs.length; i += 1) /** @type {string[]} */ (chunks[i % workerCount]).push(/** @type {string} */ (configs[i]));
    const scriptUrl = new URL(import.meta.url);
    /** @type {Worker[]} */
    const workers = [];
    try {
      const batches = await Promise.all(chunks.map((chunk) => new Promise((resolve, reject) => {
        const worker = new Worker(scriptUrl, { workerData: { kind: 'ts', configs: chunk, files: allFiles } });
        workers.push(worker);
        /** @type {string[] | null} */
        let result = null;
        worker.on('message', (msg) => { result = /** @type {string[]} */ (msg); });
        worker.on('error', reject);
        worker.on('exit', (code) => {
          if (code !== 0) reject(new Error(`acceptance TS worker exited ${code}`));
          else resolve(result ?? []);
        });
      })));
      /** @type {Set<string>} */
      const out = new Set();
      for (const batch of /** @type {string[][]} */ (batches)) for (const f of batch) out.add(f);
      return out;
    } finally {
      await Promise.allSettled(workers.map((w) => w.terminate()));
    }
  })();
  return typeCheckedCache;
}

/** A source's scripts: an HTML file's <script> bodies (its links are not reads), any other file whole. @param {string} rel */
function scriptTexts(rel) {
  const source = readText(rel);
  if (!rel.endsWith('.html')) return [source];
  return [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => /** @type {string} */ (m[1]));
}

/** A string or template token that opens with an API address (not one that only continues a template). */
const API_ADDRESS = /^['"`]\/(?:_api|api\/v1)(?:[/'"`?]|\$\{)/;

/**
 * The string and template tokens of a script that open with an API address (espree's tokens, so a
 * comment or a regular expression is never read as one; a script espree cannot read counts by a
 * plain scan of its text without comments).
 * @param {string} source
 */
export function apiAddressCount(source) {
  try {
    const tokens = /** @type {Array<{ type: string, value: string }>} */ (espree.tokenize(source, { ecmaVersion: 'latest', sourceType: 'module' }));
    return tokens.filter((t) => (t.type === 'String' || t.type === 'Template') && API_ADDRESS.test(t.value)).length;
  } catch {
    return stripComments(source).match(/['"`]\/(?:_api|api\/v1)(?=[/'"`?]|\$\{)/g)?.length ?? 0;
  }
}

/** @type {ApiAddressLists} */
const NO_API_LISTS = { clients: {}, endpointTables: {}, notReads: {} };

/**
 * What breaks "one API client per app" (R4) in apiAddresses: a client that is not in its app's
 * folder, a served app (site/apps/<app>/) with a script that names an API address and no client
 * listed, a second module of an app that asks the API (it spells an address and calls fetch), or
 * an endpoint table some other module than its app's client imports.
 * @param {AcceptanceFile} [file]
 * @returns {string[]}
 */
export function apiClientProblems(file = acceptanceFile()) {
  const lists = file.apiAddresses ?? NO_API_LISTS;
  const problems = [];
  for (const [app, client] of Object.entries(lists.clients)) {
    if (!client.startsWith(app)) problems.push(`${client} is not in ${app}`);
    else if (!existsSync(path.join(ROOT, client))) problems.push(`no such client ${client}`);
  }
  for (const [table, client] of Object.entries(lists.endpointTables)) {
    const app = Object.entries(lists.clients).find(([, c]) => c === client)?.[0];
    if (!app || !table.startsWith(app)) problems.push(`${table}: ${client} is not its app's client`);
    if (/\bfetch\(/.test(stripComments(readText(table)))) problems.push(`${table} calls fetch: an endpoint table only lists addresses`);
  }
  const scripts = tracked(['site/apps/*.js', 'site/apps/*.mjs', 'site/browse/*.js', 'packages/map/*.js', 'packages/map/*.mjs']).filter((f) => !/\.test\.m?js$/.test(f));
  for (const f of scripts) {
    if (f in lists.notReads || f in lists.endpointTables || apiAddressCount(readText(f)) === 0) continue;
    const app = appOf(f) ? `site/apps/${appOf(f)}/` : Object.keys(lists.clients).find((a) => f.startsWith(a));
    const client = app ? lists.clients[app] : undefined;
    if (!client) problems.push(`${f} asks the API, and its app has no client in apiAddresses.clients`);
    else if (f !== client) problems.push(`${f} asks the API beside its app's client, ${client}`);
  }
  return problems;
}

/**
 * Literal API addresses in browser code under the scope ('a/,b/,!a/c/': prefixes, and prefixes
 * left out), outside config/acceptance.json apiAddresses: the API client modules (R4's one door
 * per app), their endpoint tables, and the files whose addresses are not reads (links shown to
 * readers, a route test).
 * @param {string} scope
 * @param {AcceptanceFile} [file]
 */
export function apiAddressesOutsideClients(scope, file = acceptanceFile()) {
  const parts = scope.split(',').map((s) => s.trim()).filter(Boolean);
  const inside = parts.filter((p) => !p.startsWith('!'));
  const outside = parts.filter((p) => p.startsWith('!')).map((p) => p.slice(1));
  const lists = file.apiAddresses ?? NO_API_LISTS;
  const skip = [...Object.values(lists.clients), ...Object.keys(lists.endpointTables), ...Object.keys(lists.notReads)];
  return tracked(['*.js', '*.mjs', '*.html'])
    .filter((f) => under(f, inside) && !under(f, outside) && !under(f, skip) && !f.startsWith('site/pkg/') && !/\.test\.m?js$/.test(f))
    .reduce((n, f) => n + scriptTexts(f).reduce((m, text) => m + apiAddressCount(text), 0), 0);
}

/** The app a site/apps path belongs to, or null. @param {string} rel */
const appOf = (rel) => (/^site\/apps\/([^/]+)\//.exec(rel)?.[1] ?? null);

/**
 * Imports from one app into another (site/apps/<a>/ importing site/apps/<b>/, by a relative path or
 * the served /apps/<b>/ address). Shared code belongs in a package (R1, R2).
 */
export function crossAppImports() {
  let n = 0;
  for (const f of tracked(['site/apps/*.js', 'site/apps/*.mjs', 'site/apps/*.html'])) {
    const app = appOf(f);
    for (const spec of scriptTexts(f).flatMap((text) => specifiers(text))) {
      const bare = /** @type {string} */ (spec.split(/[?#]/)[0]);
      const target = bare.startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(f), bare)) : bare.startsWith('/apps/') ? `site${bare}` : null;
      const to = target ? appOf(target) : null;
      if (to && to !== app) n++;
    }
  }
  return n;
}

/** Uses of a value-named colour token (--raw-<hex>) outside packages/ui/assets/tokens.css, which defines them. */
export function rawTokenUses() {
  return tracked(['*.css', '*.js', '*.mjs', '*.cjs', '*.html'])
    .filter((f) => f !== 'packages/ui/assets/tokens.css')
    .reduce((n, f) => n + (readText(f).match(/var\(\s*--raw-[0-9a-f]/gi)?.length ?? 0), 0);
}

/**
 * Count unexcused C6 findings on a subset of files (used both synchronously and by workers).
 * @param {string[]} files
 * @param {Record<string, unknown>} checksConfig
 */
function countC6UnexcusedIn(files, checksConfig) {
  const ctx = createContext({ root: ROOT, files, config: checksConfig, changedLines: null, all: true, checkIds: ['C6'] });
  return C6.run(ctx).filter((f) => !excusedBy(ctx.lines(f.file), f.line, C6.rule)).length;
}

/** @type {number | null} */
let c6Prefetched = null;

/** State-machine lint (C6, R7) over every line, not only changed ones: the findings no R7 exception marker excuses. */
export function c6AllUnexcused() {
  if (c6Prefetched !== null) return c6Prefetched;
  const config = /** @type {{ checks: Record<string, unknown> }} */ (readJson('config/architecture.json'));
  return countC6UnexcusedIn(allTracked(), config.checks);
}

/** Parallel version of c6AllUnexcused for the acceptance runner, always terminating every worker. */
async function c6AllUnexcusedAsync() {
  const config = /** @type {{ checks: Record<string, unknown> }} */ (readJson('config/architecture.json'));
  const files = allTracked();
  const workerCount = Math.min(Math.max(1, availableParallelism()), 4);
  if (workerCount <= 1 || files.length < 200) return countC6UnexcusedIn(files, config.checks);
  /** @type {string[][]} */
  const chunks = Array.from({ length: workerCount }, () => []);
  for (let i = 0; i < files.length; i += 1) /** @type {string[]} */ (chunks[i % workerCount]).push(/** @type {string} */ (files[i]));
  const scriptUrl = new URL(import.meta.url);
  /** @type {Worker[]} */
  const workers = [];
  try {
    const counts = await Promise.all(chunks.map((chunk) => new Promise((resolve, reject) => {
      const worker = new Worker(scriptUrl, { workerData: { kind: 'c6', files: chunk, checksConfig: config.checks } });
      workers.push(worker);
      let count = 0;
      worker.on('message', (msg) => { count = Number(msg); });
      worker.on('error', reject);
      worker.on('exit', (code) => {
        if (code !== 0) reject(new Error(`acceptance C6 worker exited ${code}`));
        else resolve(count);
      });
    })));
    return /** @type {number[]} */ (counts).reduce((sum, n) => sum + n, 0);
  } finally {
    await Promise.allSettled(workers.map((w) => w.terminate()));
  }
}

/**
 * The file patterns in eslint.config.mjs that can ever emit a warning (a `'warn'`/1 rule or
 * `reportUnusedDisableDirectives: 'warn'`), or `['.']` if a warning block applies to all files.
 */
async function eslintWarningTargets() {
  /** @type {Array<{ files?: Array<string | string[]>, rules?: Record<string, unknown>, linterOptions?: { reportUnusedDisableDirectives?: unknown } }>} */
  const blocks = (await import('../../eslint.config.mjs')).default;
  /** @type {Set<string>} */
  const globs = new Set();
  for (const block of blocks) {
    const hasWarnRule = Object.values(block.rules ?? {}).some((entry) => {
      const sev = Array.isArray(entry) ? entry[0] : entry;
      return sev === 'warn' || sev === 1;
    });
    const warnDirectives = block.linterOptions?.reportUnusedDisableDirectives === 'warn' || block.linterOptions?.reportUnusedDisableDirectives === 1;
    if (!hasWarnRule && !warnDirectives) continue;
    if (!block.files || !block.files.length) return ['.'];
    for (const f of block.files) if (typeof f === 'string') globs.add(f);
  }
  return globs.size ? [...globs] : ['.'];
}

/** @type {Promise<number> | null} */
let lintWarningsCache = null;

/** ESLint warnings in tracked files (untracked build output such as dist/ left out), as `npm run lint` reports them. */
async function lintWarnings() {
  if (lintWarningsCache) return lintWarningsCache;
  lintWarningsCache = (async () => {
    const { ESLint } = await import('eslint');
    const known = new Set(tracked(['*']));
    const targets = await eslintWarningTargets();
    const eslint = new ESLint({
      cwd: ROOT,
      cache: true,
      cacheStrategy: 'content',
      cacheLocation: path.join(ROOT, 'tmp', 'acceptance-eslint-cache'),
      errorOnUnmatchedPattern: false,
    });
    let filesToLint = targets;
    if (!(targets.length === 1 && targets[0] === '.')) {
      const candidates = tracked(targets.map((g) => g.replace(/\*\*\//g, '*')));
      const checks = await Promise.all(candidates.map(async (f) => ((await eslint.isPathIgnored(f)) ? null : f)));
      filesToLint = checks.filter((f) => f !== null);
    }
    if (!filesToLint.length) return 0;
    const results = await eslint.lintFiles(filesToLint);
    return results.filter((r) => known.has(path.relative(ROOT, r.filePath).split(path.sep).join('/'))).reduce((n, r) => n + r.warningCount, 0);
  })();
  return lintWarningsCache;
}

/** @type {Record<string, (arg: string) => number | Promise<number>>} */
export const MEASURES = {
  // A Python scraper that spells its council list out (a literal list opening on its own line).
  'python-literal-council-lists': () => tracked(['scripts/*.py']).filter((f) => /^COUNCILS\s*=\s*\[\s*$/m.test(readText(f))).length,
  // A re-export left at a moved module's old path, which says so ("old-path shims"); the served
  // mapping's shims under site/ and package entry points are not old paths.
  'old-path-shims': () => tracked(['*.js', '*.mjs']).filter((f) => { const s = readText(f); return /old-path shims/.test(s) && isShim(s); }).length,
  'configs-without': (flag) => checkConfigs().filter((f) => effectiveOptions(f)[flag] !== true && !f.startsWith('packages/types/')).length,
  'package-files-left': async () => {
    const compiled = await projectFiles();
    return tracked(['packages/*.js', 'packages/*.mjs']).filter((f) => !compiled.has(f) && !/\/(?:build|generated)\//.test(f)).length;
  },
  'ingest-parity-blocked': () => Object.values(/** @type {{ steps: Record<string, Record<string, unknown>> }} */ (readJson('scripts/ingest/parity.json')).steps).filter((s) => 'blocked' in s).length,
  // The ratchets of 15 Dec 2026 (w55-rf-t1; the w55 refactor audit's residue).
  'code-files-outside-type-projects': async () => {
    const checked = await typeCheckedFiles();
    return codeFiles().filter((f) => !checked.has(f)).length;
  },
  'c6-all-unexcused': () => c6AllUnexcused(),
  'raw-token-uses-outside-tokens': () => rawTokenUses(),
  'api-addresses-outside-clients': (scope) => apiAddressesOutsideClients(scope),
  'cross-app-imports': () => crossAppImports(),
  // Sentence parts the interface builds in code (class "part" of data/i18n/review/untranslated-ui.txt,
  // computed from the source as the list is): a language with another word order cannot translate them.
  'i18n-code-built-parts': async () => {
    const { buildReview } = await import('../i18n/extract-ui-strings.mjs');
    const { missing, classes } = buildReview(ROOT);
    return missing.filter((e) => classes.get(e.text) === 'part').length;
  },
  'lint-warnings': () => lintWarnings(),
};

/** @type {Record<string, (arg: string) => Outcome | Promise<Outcome>>} */
export const ASSERTS = {
  'architecture-baseline-empty': (check) => {
    const entries = Object.keys(/** @type {Record<string, Record<string, unknown>>} */ (readJson('config/architecture-baseline.json'))[check] ?? {});
    return { ok: entries.length === 0, detail: `${check} baseline: ${entries.length} file(s)` };
  },
  'engines-baseline-empty': () => {
    const n = (/** @type {{ engines?: { baseline?: string[] } }} */ (readJson('config/boundaries.json')).engines?.baseline ?? []).length;
    return { ok: n === 0, detail: `engine-rule baseline: ${n}` };
  },
  'boundaries-baseline-empty': () => {
    const n = (/** @type {{ baseline?: string[] }} */ (readJson('config/boundaries.json')).baseline ?? []).length;
    return { ok: n === 0, detail: `import-rule baseline: ${n}` };
  },
  file: (rel) => ({ ok: existsSync(path.join(ROOT, rel)), detail: rel }),
  // R4's one door per app: apiAddresses lists one client for each app, and no other module asks the API.
  'one-api-client-per-app': () => {
    const problems = apiClientProblems();
    return { ok: problems.length === 0, detail: problems.join('; ') || 'one client per app' };
  },
  // A closed gap stays closed: a met criterion names the measure its last gap had.
  'measure-zero': (spec) => {
    const [name, arg] = parts(spec);
    const measure = MEASURES[name];
    if (!measure) return { ok: false, detail: `no measure ${name}` };
    /** @param {number} now @returns {Outcome} */
    const outcome = (now) => ({ ok: now === 0, detail: `${spec} = ${now}` });
    const now = measure(arg);
    return typeof now === 'number' ? outcome(now) : now.then(outcome);
  },
};

/** Split 'name:arg' into its parts. @param {string} spec @returns {[string, string]} */
const parts = (spec) => { const i = spec.indexOf(':'); return i < 0 ? [spec, ''] : [spec.slice(0, i), spec.slice(i + 1)]; };

/**
 * A gap's verdict: equal to the recorded value passes; anything else fails, saying which way.
 * @param {Gap} gap
 * @param {number} now
 * @returns {Outcome}
 */
export function judgeGap(gap, now) {
  if (now === gap.value) return { ok: true, detail: `${gap.measure} = ${now}` };
  if (now > gap.value) return { ok: false, detail: `${gap.measure} grew from ${gap.value} to ${now}: a regression` };
  return { ok: false, detail: `${gap.measure} shrank from ${gap.value} to ${now}: record ${now} in config/acceptance.json${now === 0 ? ' and mark the criterion met' : ''}` };
}

/**
 * A criterion's test file as a path from the repository root: the file lists test files relative
 * to its testRoot (the tests directory), so the list does not repeat the directory name.
 * @param {{ testRoot?: string }} file @param {string} t
 */
export const testPath = (file, t) => (file.testRoot ? path.posix.join(file.testRoot, t) : t);

/**
 * The file with every criterion's test files given from the repository root.
 * @template {{ testRoot?: string, criteria: Array<{ evidence: { tests?: string[] } }> }} F
 * @param {F} file @returns {F}
 */
export const withTestPaths = (file) => ({
  ...file,
  criteria: file.criteria.map((c) => (c.evidence.tests ? { ...c, evidence: { ...c.evidence, tests: c.evidence.tests.map((t) => testPath(file, t)) } } : c)),
});

/**
 * Check the file's own shape: a met criterion has no gaps, an open one has some.
 * @param {AcceptanceFile} file
 * @returns {string[]}
 */
export function shapeProblems(file) {
  const problems = [];
  const ids = new Set();
  for (const c of file.criteria) {
    if (ids.has(c.id)) problems.push(`${c.id}: listed twice`);
    ids.add(c.id);
    if (c.status === 'met' && c.gaps?.length) problems.push(`${c.id}: met, but lists gaps`);
    if (c.status === 'open' && !c.gaps?.length) problems.push(`${c.id}: open, but lists no gap`);
    for (const t of c.evidence.tests ?? []) if (!existsSync(path.join(ROOT, testPath(file, t)))) problems.push(`${c.id}: no test file ${t}`);
    for (const a of c.evidence.asserts ?? []) if (!(parts(a)[0] in ASSERTS)) problems.push(`${c.id}: unknown assertion ${a}`);
    for (const g of [...(c.gaps ?? []), ...(c.ratchets ?? [])]) if (!(parts(g.measure)[0] in MEASURES)) problems.push(`${c.id}: unknown measure ${g.measure}`);
    for (const g of c.ratchets ?? []) if (!Number.isInteger(g.value) || g.value < 0) problems.push(`${c.id}: ratchet ${g.measure} has no recorded count`);
  }
  for (const [name, list] of [['codeFilesExclude', file.codeFilesExclude], ['apiAddresses.clients', file.apiAddresses?.clients], ['apiAddresses.endpointTables', file.apiAddresses?.endpointTables], ['apiAddresses.notReads', file.apiAddresses?.notReads]]) {
    for (const [rel, reason] of Object.entries(/** @type {Record<string, string> | undefined} */ (list) ?? {})) {
      if (!reason) problems.push(`${name}: ${rel} has no reason`);
      if (!existsSync(path.join(ROOT, /** @type {string} */ (rel)))) problems.push(`${name}: no such path ${rel}`);
    }
  }
  return problems;
}

/**
 * Run a command; resolve with its exit code and the tail of its output.
 * @param {string} command
 * @param {string[]} args
 * @returns {Promise<{ code: number, tail: string }>}
 */
function run(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: ROOT, shell: process.platform === 'win32' && command === 'npm', stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out = (out + d).slice(-20000); });
    child.stderr.on('data', (d) => { out = (out + d).slice(-20000); });
    child.on('close', (code) => resolve({ code: code ?? 1, tail: out.split(/\r?\n/).filter(Boolean).slice(-12).join('\n') }));
  });
}

/**
 * Run jobs a few at a time.
 * @template T
 * @param {(() => Promise<T>)[]} jobs
 * @param {number} limit
 * @returns {Promise<T[]>}
 */
async function pool(jobs, limit) {
  /** @type {T[]} */
  const results = new Array(jobs.length);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      results[i] = await /** @type {() => Promise<T>} */ (jobs[i])();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker));
  return results;
}

async function main() {
  const argv = process.argv.slice(2);
  const browser = argv.includes('--browser');
  const measuresOnly = argv.includes('--measures');
  const onlyAt = argv.indexOf('--only');
  const only = onlyAt >= 0 ? new Set((argv[onlyAt + 1] ?? '').split(',')) : null;
  const listed = /** @type {AcceptanceFile} */ (readJson('config/acceptance.json'));
  const shape = shapeProblems(listed);
  const file = withTestPaths(listed);
  for (const p of shape) console.error(`FAIL: config/acceptance.json: ${p}`);
  const criteria = file.criteria.filter((c) => !only || only.has(c.id));

  // Evidence, each test file and npm script once, however many criteria cite it.
  /** @type {Map<string, Outcome>} */
  const results = new Map();
  if (!measuresOnly) {
    const tests = [...new Set(criteria.flatMap((c) => c.evidence.tests ?? []))];
    const scripts = [...new Set(criteria.flatMap((c) => [...(c.evidence.npm ?? []), ...(browser ? c.evidence.browser ?? [] : [])]))];
    const jobs = [
      ...tests.map((t) => async () => { const r = await run(process.execPath, ['--test', t]); results.set(t, { ok: r.code === 0, detail: r.tail }); }),
      ...scripts.map((s) => async () => { const r = await run('npm', ['run', '-s', s]); results.set(`npm:${s}`, { ok: r.code === 0, detail: r.tail }); }),
    ];
    console.log(`Running ${tests.length} test files and ${scripts.length} npm scripts for ${criteria.length} criteria...`);
    await pool(jobs, 6);
  }

  // Pre-warm the heavy async/worker-parallel measures concurrently so C6 workers overlap with
  // TypeScript project discovery and ESLint rather than running sequentially on the main thread.
  const usedMeasures = new Set(criteria.flatMap((c) => [
    ...(c.gaps ?? []).map((g) => parts(g.measure)[0]),
    ...(c.ratchets ?? []).map((g) => parts(g.measure)[0]),
    ...(c.evidence.asserts ?? []).filter((a) => a.startsWith('measure-zero:')).map((a) => parts(a.slice('measure-zero:'.length))[0]),
  ]));
  /** @type {Promise<unknown>[]} */
  const prewarm = [];
  if (usedMeasures.has('c6-all-unexcused')) prewarm.push(c6AllUnexcusedAsync().then((n) => { c6Prefetched = n; }));
  if (usedMeasures.has('lint-warnings')) prewarm.push(lintWarnings());
  if (usedMeasures.has('code-files-outside-type-projects')) prewarm.push(typeCheckedFiles());
  if (prewarm.length) await Promise.all(prewarm);

  const evaluated = await Promise.all(criteria.map(async (c) => {
    /** @type {string[]} */
    const problems = [];
    for (const key of [...(c.evidence.tests ?? []), ...(c.evidence.npm ?? []).map((s) => `npm:${s}`), ...(browser ? c.evidence.browser ?? [] : []).map((s) => `npm:${s}`)]) {
      const r = results.get(key);
      if (r && !r.ok) problems.push(`${key} failed:\n${r.detail.replace(/^/gm, '      ')}`);
    }
    const assertOutcomes = await Promise.all((c.evidence.asserts ?? []).map(async (a) => {
      const [name, arg] = parts(a);
      const r = await /** @type {(arg: string) => Outcome | Promise<Outcome>} */ (ASSERTS[name])(arg);
      return { a, r };
    }));
    for (const { a, r } of assertOutcomes) {
      if (!r.ok) problems.push(`assertion ${a} does not hold (${r.detail})`);
    }
    /** @type {(list: Gap[]) => Promise<{ measure: string, value: number, now: number }[]>} */
    const measureAll = async (list) => {
      const items = await Promise.all(list.map(async (g) => {
        const [name, arg] = parts(g.measure);
        const measure = MEASURES[name];
        if (!measure) return null; // reported by shapeProblems
        const now = await measure(arg);
        return { g, now };
      }));
      const out = [];
      for (const item of items) {
        if (!item) continue;
        const verdict = judgeGap(item.g, item.now);
        if (!verdict.ok) problems.push(verdict.detail);
        out.push({ measure: item.g.measure, value: item.g.value, now: item.now });
      }
      return out;
    };
    const [gaps, ratchets] = await Promise.all([measureAll(c.gaps ?? []), measureAll(c.ratchets ?? [])]);
    return { c, problems, gaps, ratchets };
  }));

  const report = [];
  let failed = shape.length > 0;
  for (const { c, problems, gaps, ratchets } of evaluated) {
    if (problems.length) failed = true;
    const mark = problems.length ? 'FAIL' : c.status === 'met' ? 'MET ' : 'OPEN';
    console.log(`${mark} ${c.id} ${c.title}`);
    for (const g of c.gaps ?? []) console.log(`       gap: ${g.measure} = ${gaps.find((x) => x.measure === g.measure)?.now} (${g.note ?? ''})`);
    for (const g of ratchets) console.log(`       ratchet: ${g.measure} = ${g.now} (recorded ${g.value}; may only fall)`);
    for (const p of problems) console.log(`       ${p}`);
    report.push({ id: c.id, title: c.title, status: c.status, ok: problems.length === 0, problems, gaps, ratchets });
  }
  mkdirSync(path.join(ROOT, 'tmp'), { recursive: true });
  writeFileSync(path.join(ROOT, 'tmp', 'acceptance-report.json'), `${JSON.stringify({ date: new Date().toISOString(), browser, measuresOnly, report }, null, 1)}\n`);
  const met = report.filter((r) => r.status === 'met').length;
  console.log(`\n${failed ? 'ACCEPTANCE FAILED' : 'ACCEPTANCE OK'}: ${met} of ${report.length} criteria met, ${report.length - met} open with recorded gaps${measuresOnly ? ' (measures only: no tests run)' : ''}${browser ? '' : '; browser evidence not run (--browser)'}.`);
  return failed ? 1 : 0;
}

if (!isMainThread && parentPort) {
  const payload = /** @type {{ kind?: string, files?: string[], configs?: string[], checksConfig?: Record<string, unknown> }} */ (workerData);
  if (payload?.kind === 'c6' && payload.files && payload.checksConfig) {
    parentPort.postMessage(countC6UnexcusedIn(payload.files, payload.checksConfig));
  } else if (payload?.kind === 'ts' && payload.configs && payload.files) {
    typeCheckedFilesFor(payload.configs, payload.files).then((list) => parentPort?.postMessage(list));
  }
} else if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => { process.exitCode = code; });
}
