#!/usr/bin/env node
/**
 * Inventory every reference to the `render/`, `test2/` and `tests/` directories,
 * so renaming them is a bounded edit rather than a hunt.
 *
 * WHY THIS EXISTS BEFORE THE RENAME, NOT AFTER
 *
 * On 2026-08-11 the Leaflet archiving renamed `js/` to `src/`. `git mv` moved
 * the files; it could not move the four `../js/...` strings inside build
 * scripts, because a string is not a reference as far as git is concerned. The
 * build broke on the next commit and every Cloudflare Pages deployment failed
 * for 18 consecutive commits. Nothing noticed, because the site kept serving
 * the last good deployment and `npm run check` never runs `npm run build`.
 *
 * Renaming `render/` is the same operation on a far larger surface: 2,087
 * deployed metadata files, the shared renderer in `render/src`, and a name that
 * appears in HTML, headers, ignore files, Functions, specs and dozens of
 * scripts. Static analysis will not find those either.
 *
 * So this does not rename anything. It produces the list a rename must consult,
 * classified by how a mistake would show up:
 *
 *   RUNTIME  a browser or a Pages Function resolves this at request time. A
 *            miss is a 404 in production, and on Pages a missing asset can come
 *            back as index.html at HTTP 200, which looks healthy to any
 *            status-code check. This is the dangerous class.
 *   BUILD    a script reads or writes the path. A miss fails the build — loudly,
 *            but only if something actually runs the build.
 *   CONFIG   _headers, .cfignore, .gitignore, wrangler.toml, workflows. A miss
 *            is silent: caching, exclusion or CI simply stops applying.
 *   TEST     specs and fixtures. A miss fails the suite.
 *   DOC      prose. A miss misleads a human, nothing more.
 *
 * Run with --json for machine-readable output, or --check to fail if the count
 * has grown since the baseline — so the surface cannot quietly expand while the
 * rename is deferred.
 *
 * It reads the files git tracks (`git ls-files`), so a local checkout counts what a clean CI
 * checkout counts: an untracked file (a local settings file, a scratch note) is not part of
 * any rename. Without git it falls back to walking the tree.
 *
 * --fix rewrites the references that need no rename at all: a comment naming a test file by
 * its full path under the tests folder names it by its file name instead (`config.test.mjs`),
 * which stays true wherever the file moves. Only where that is safe:
 *   - code files (.js .mjs .cjs .py) a browser never fetches as they are (not under site/,
 *     functions/, packages/map/, render/ or src/, nor a source packages/served.json maps), so no
 *     served file's bytes or cache token change; bundled code (packages/api) changes only in
 *     comments;
 *   - whole-line comments (// /* * in JavaScript, # in Python), never code or strings;
 *   - not a command line (node, npx, npm, python, --test, --config: a command needs the path);
 *   - each tests/ path on the line names a tracked test file (*.test.mjs, *.spec.cjs, ...) whose
 *     file name is unique in the repository, so the bare name still finds exactly one file;
 *     otherwise the line is kept whole (fixtures and folders keep their paths).
 * It is idempotent, so it can be re-run after any merge before re-pinning the baseline.
 *
 * Usage: node scripts/check/rules/directory-names.mjs [--json] [--check] [--update-baseline] [--fix]
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const ROOT = process.cwd();
const BASELINE = 'data/database/directory-name-references-baseline.json';
const AS_JSON = process.argv.includes('--json');
const CHECK = process.argv.includes('--check');
const UPDATE = process.argv.includes('--update-baseline');
const FIX = process.argv.includes('--fix');

// Excluded wholesale: build output, vendored code, archived material, and the
// working directories (tasks/, tmp/, analysis/) whose JSON happens to contain
// path-like strings. An early draft included them and produced 616 "CONFIG"
// hits from two dail-candidate-match files, burying the 1 reference that
// actually matters.
// .cache holds downloaded third-party pages (gitignored; .cache/wikipedia-sources alone carried
// 78 matches in Nov 2026), which no rename has to cover, and its junctions to E: made the walk slow.
const SKIP_DIRS = new Set([
  'node_modules', '.git', 'test-results', 'playwright-report', 'archive',
  '__pycache__', '.wrangler', 'tasks', 'tmp', 'analysis', 'coverage', 'dist', '.cache',
]);
// Data trees. A rename moves their PATHS, not their bytes, and scanning 2,000+
// metadata files for the substring "render/" is pure noise.
//
// app/ and render/src are deliberately NOT here: packages/map/app and render/src are the
// runtime source, and they are exactly where a missed string becomes a
// production 404. An earlier draft skipped app/ and reported one runtime
// reference in the whole repository, which was obviously wrong and is why this
// list is now narrow.
const SKIP_CONTENT = new Set(['data', 'assets', 'build']);
// .claude/worktrees holds agents' isolated checkouts of this repo: scanning them counts every
// reference twice (or more) without any of them being part of this tree.
const SKIP_SUBTREES = ['render/metadata', 'render/tiles', 'render/pmtiles', 'render/source-cache', 'site/app/build', '.claude/worktrees'];

const TEXT_EXT = new Set(['.js', '.mjs', '.cjs', '.json', '.html', '.css', '.md', '.yml', '.yaml', '.toml', '.sh', '.py', '.txt']);
// Extensionless config files, which an extension filter silently drops. _headers
// is the worst one to miss: it is where the immutable cache policy for
// render/metadata/maps-test-index.json lives, and a stale rule there fails without
// any error at all.
const TEXT_NAMES = new Set(['_headers', '_redirects', '_routes.json', '.cfignore', '.gitignore', '.nvmrc', '.node-version']);

/** Patterns that denote one of the three directories at a path boundary. */
const TARGETS = [
  { dir: 'render/', re: /(^|["'`(\s=,:/])test\/[A-Za-z0-9._-]/ },
  { dir: 'test2/', re: /(^|["'`(\s=,:/])test2\/[A-Za-z0-9._-]/ },
  { dir: 'tests/', re: /(^|["'`(\s=,:/])tests\/[A-Za-z0-9._-]/ },
];

function classify(/** @type {string} */ file) {
  const f = file.replace(/\\/g, '/');
  if (f.startsWith('functions/')) return 'RUNTIME';
  if (TEXT_NAMES.has(f) || f === 'wrangler.toml' || f.startsWith('.github/')) return 'CONFIG';
  if (f.endsWith('.html')) return 'RUNTIME';
  if (f.startsWith('tests/')) return 'TEST';
  if (f.startsWith('scripts/')) return 'BUILD';
  if (f.startsWith('packages/map/') || f.startsWith('src/') || f.startsWith('render/src/')) return 'RUNTIME';
  if (f.endsWith('.md')) return 'DOC';
  if (f.endsWith('.json')) return 'CONFIG';
  return 'BUILD';
}

/**
 * @param {string} dir
 * @returns {Generator<string>}
 */
function* walk(dir, depth = 0) {
  let entries;
  try { entries = readdirSync(dir); } catch { return; }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = path.join(dir, entry);
    const rel = path.relative(ROOT, full).replace(/\\/g, '/');
    let st;
    try { st = statSync(full); } catch { continue; }
    if (st.isDirectory()) {
      if (depth === 0 && SKIP_CONTENT.has(entry)) continue;
      if (SKIP_SUBTREES.some((sub) => rel === sub || rel.startsWith(`${sub}/`))) continue;
      yield* walk(full, depth + 1);
    } else if (TEXT_EXT.has(path.extname(entry)) || TEXT_NAMES.has(entry)) {
      if (st.size > 2 * 1024 * 1024) continue;
      yield rel;
    }
  }
}

/** Every file git tracks, or null without git (a tarball, a broken checkout). */
function trackedFiles() {
  const out = spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
  if (out.status !== 0 || typeof out.stdout !== 'string') return null;
  return out.stdout.split('\0').filter(Boolean);
}

/**
 * The files the inventory reads: the tracked ones, under the same exclusions as the walk.
 * @param {string[] | null} tracked
 * @returns {string[]}
 */
function scannedFiles(tracked) {
  if (!tracked) return [...walk(ROOT)];
  return tracked.filter((rel) => {
    const parts = rel.split('/');
    const name = /** @type {string} */ (parts[parts.length - 1]);
    if (parts.slice(0, -1).some((part) => SKIP_DIRS.has(part))) return false;
    if (parts.length > 1 && SKIP_CONTENT.has(/** @type {string} */ (parts[0]))) return false;
    if (SKIP_SUBTREES.some((sub) => rel.startsWith(`${sub}/`))) return false;
    if (!TEXT_EXT.has(path.extname(name)) && !TEXT_NAMES.has(name)) return false;
    try { return statSync(path.join(ROOT, rel)).size <= 2 * 1024 * 1024; } catch { return false; }
  });
}

// --fix: which files it may edit, which lines are commands, and what a tests/ path looks like.
const FIX_EXT = new Set(['.js', '.mjs', '.cjs', '.py']);
const FIX_NOT_UNDER = ['site/', 'functions/', 'packages/map/', 'render/', 'src/'];
const COMMAND = /(^|[\s`'"(])(node|npx|npm|python3?|py)\s|--test\b|--config\b/;
const TESTS_PATH = /(^|["'`(\s=,:])(tests\/[A-Za-z0-9._/-]*[A-Za-z0-9_-])/g;
const TEST_FILE = /\.(test|spec)\.[cm]?js$/;
const TESTS_TARGET = /** @type {{ re: RegExp }} */ (TARGETS.find((t) => t.dir === 'tests/')).re;

/** Source files packages/served.json serves (a key ending in / maps a whole directory). */
function servedSources() {
  /** @type {Record<string, unknown>} */
  const served = JSON.parse(readFileSync(path.join(ROOT, 'packages/served.json'), 'utf8'));
  return Object.entries(served).filter(([key, value]) => key !== '//' && typeof value === 'string').map(([, value]) => /** @type {string} */ (value));
}

/**
 * Rewrite comment-only test paths to bare file names (see the header). Returns the lines changed.
 * @param {string[]} tracked
 * @param {string[]} files
 */
function fixCommentPaths(tracked, files) {
  const trackedSet = new Set(tracked);
  /** @type {Map<string, number>} */
  const nameCount = new Map();
  for (const rel of tracked) {
    const name = path.posix.basename(rel);
    nameCount.set(name, (nameCount.get(name) || 0) + 1);
  }
  const served = servedSources();
  const isServed = (/** @type {string} */ rel) => served.some((src) => (src.endsWith('/') ? rel.startsWith(src) : rel === src));
  /** @type {{ file: string, line: number }[]} */
  const changed = [];
  for (const file of files) {
    if (!FIX_EXT.has(path.extname(file)) || FIX_NOT_UNDER.some((dir) => file.startsWith(dir)) || isServed(file)) continue;
    const python = file.endsWith('.py');
    const text = readFileSync(path.join(ROOT, file), 'utf8');
    const lines = text.split('\n');
    let edited = false;
    for (let i = 0; i < lines.length; i++) {
      const line = /** @type {string} */ (lines[i]);
      if (!TESTS_TARGET.test(line)) continue;
      const lead = line.trimStart();
      const comment = python ? lead.startsWith('#') : (lead.startsWith('//') || lead.startsWith('*') || lead.startsWith('/*'));
      if (!comment || COMMAND.test(line)) continue;
      const next = line.replace(TESTS_PATH, (whole, pre, ref) => (
        trackedSet.has(ref) && TEST_FILE.test(ref) && nameCount.get(path.posix.basename(ref)) === 1 ? `${pre}${path.posix.basename(ref)}` : whole));
      if (next === line || TESTS_TARGET.test(next)) continue; // a path it cannot rewrite: keep the line whole
      lines[i] = next;
      edited = true;
      changed.push({ file, line: i + 1 });
    }
    if (edited) writeFileSync(path.join(ROOT, file), lines.join('\n'));
  }
  return changed;
}

const tracked = trackedFiles();
const files = scannedFiles(tracked);
if (FIX) {
  if (!tracked) {
    console.error('FAIL: --fix needs git (it only edits tracked files).');
    process.exit(1);
  }
  const changed = fixCommentPaths(tracked, files);
  console.log(`--fix: ${changed.length} comment line(s) now name a test file by its file name, in ${new Set(changed.map((c) => c.file)).size} file(s).\n`);
}

const findings = [];
for (const file of files) {
  let text;
  try { text = readFileSync(path.join(ROOT, file), 'utf8'); } catch { continue; }
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    for (const target of TARGETS) {
      if (!target.re.test(/** @type {string} */ (lines[i]))) continue;
      findings.push({
        file,
        line: i + 1,
        dir: target.dir,
        kind: classify(file),
        text: /** @type {string} */ (lines[i]).trim().slice(0, 160),
      });
    }
  }
}

/** @type {Record<string, number>} */
const byKind = {};
/** @type {Record<string, number>} */
const byDir = {};
/** @type {Record<string, Set<string>>} */
const filesByKind = {};
for (const f of findings) {
  byKind[f.kind] = (byKind[f.kind] || 0) + 1;
  byDir[f.dir] = (byDir[f.dir] || 0) + 1;
  (filesByKind[f.kind] ||= new Set()).add(f.file);
}

if (AS_JSON) {
  console.log(JSON.stringify({ total: findings.length, byKind, byDir, findings }, null, 2));
  process.exit(0);
}

console.log('Directory-name references (render/, test2/, tests/)');
console.log(`  total references : ${findings.length}`);
console.log(`  by directory     : ${Object.entries(byDir).map(([k, v]) => `${k} ${v}`).join('   ')}`);
console.log('  by risk class    :');
for (const kind of ['RUNTIME', 'CONFIG', 'BUILD', 'TEST', 'DOC']) {
  if (!byKind[kind]) continue;
  console.log(`     ${kind.padEnd(8)} ${String(byKind[kind]).padStart(4)} refs in ${/** @type {Set<string>} */ (filesByKind[kind]).size} file(s)`);
}

console.log('\n  RUNTIME references — these 404 in production if missed:');
for (const file of [...(filesByKind['RUNTIME'] || [])].sort()) {
  const n = findings.filter((f) => f.file === file && f.kind === 'RUNTIME').length;
  console.log(`     ${String(n).padStart(3)}  ${file}`);
}
console.log('\n  CONFIG references — these fail SILENTLY if missed:');
for (const file of [...(filesByKind['CONFIG'] || [])].sort()) {
  const n = findings.filter((f) => f.file === file && f.kind === 'CONFIG').length;
  console.log(`     ${String(n).padStart(3)}  ${file}`);
}

if (UPDATE) {
  const pinnedTotal = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')).total : Infinity;
  if (findings.length > pinnedTotal) {
    console.error(`\nFAIL: ${findings.length} references is above the pinned ${pinnedTotal}; the baseline only shrinks (owner, 5 Dec 2026).`);
    process.exit(1);
  }
  writeFileSync(BASELINE, `${JSON.stringify({
    note: 'Reference count for render/, test2/ and tests/ in tracked files (scripts/check/rules/directory-names.mjs, npm run check:dir-names). It only shrinks: --update-baseline refuses to raise it, and --fix rewrites comment-only test paths to file names.',
    total: findings.length,
    byKind,
    byDir,
  }, null, 2)}\n`);
  console.log(`\nRe-pinned baseline: ${findings.length} references.`);
  process.exit(0);
}

if (CHECK) {
  if (!existsSync(BASELINE)) {
    console.error(`\nFAIL: ${BASELINE} is missing. Create it with --update-baseline.`);
    process.exit(1);
  }
  const pinned = JSON.parse(readFileSync(BASELINE, 'utf8'));
  if (findings.length > pinned.total) {
    console.error(`\nFAIL: references grew ${pinned.total} -> ${findings.length}.`);
    console.error('  The surface a rename has to cover is expanding while the rename is deferred.');
    console.error('  Avoid the new reference: a comment can name a test file by its file name (--fix rewrites those).');
    console.error('  The baseline only shrinks (owner, 5 Dec 2026): do not raise it.');
    process.exit(1);
  }
  console.log(`\nPASS: ${findings.length} references (baseline ${pinned.total}; may shrink, never grow).`);
}
