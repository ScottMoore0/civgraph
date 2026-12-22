#!/usr/bin/env node
/**
 * Rebuild and check what changed since the last publish: the one pre-publish command
 * (npm run rebuild). It replaces the explicit chain the coordinator used to run by hand.
 *
 * What changed: every file that differs from the base, plus uncommitted and untracked files. The
 * base is the commit of the last publish that loaded D1 (.claude/publish/work/records-base.json,
 * checked against the last-loaded snapshot; else origin/main when that snapshot was built at it;
 * else origin/main), so a clean tree after commits still rebuilds what those commits need. Build
 * outputs (GENERATED) say nothing about what to rebuild and are left out. Each file then has a
 * class (packages/loader/src/publish-inputs.mjs) and the plan follows the strongest:
 *
 *   data   a file that feeds the records build, D1 or R2: the whole chain below, each step after
 *          the ones it reads. Election source changes re-stamp person ids first, ALWAYS with
 *          MANIFEST_ARGS=--withhold-unmappable (without it the re-stamp re-mints ids: 13 Nov 2026).
 *   app    only map-app and check code: the app bundle and shell, the sitemaps, the app-facing checks.
 *   code   only other code (site pages, Functions, docs, tests): npm run build, the sitemaps and the checks.
 *
 * The data chain, in dependency order (each step's `after` says what it reads):
 *   the map mirror check (verify-map-mirror.mjs: the local data/maps/ files the builds read
 *   against R2; network and credentials, SKIPPED without them), persons:rebuild (election data changed and not already re-stamped from these files),
 *   timeline changes, records:build (skipped when tmp/records was built from
 *   exactly these inputs), the graph-id and person-address ledgers, the Northern Ireland elections'
 *   results texts (each change printed), the catalogue and its check,
 *   npm run build, the NI council rounds (they read the election manifest records:build writes),
 *   records:build again (only when the steps before changed its inputs: the ledgers, the catalogue,
 *   the maps index and the NI council year files feed it), the local artefacts (sitemaps, Browse cache tokens,
 *   site figures, status, licence page) and the figures stamped into the home and About pages, the
 *   sitemaps again (their <lastmod> reads the pages stamped last), the Elections app's extracts, then records:check, check:fast (test:unit included), the catalogue
 *   tests and the browser tests. At the end it says whether the publish will reuse the build.
 *
 * The votes: records:build reads CIVGRAPH_VOTES_DIR. When it is unset, the directory the publish
 * wrapper (.claude/publish/publish.sh) exports is used, so the build matches the publish's and the
 * publish can reuse it.
 *
 *   node scripts/build/rebuild-changed.mjs              changes since the last publish (see above)
 *   node scripts/build/rebuild-changed.mjs --since REF  changes since a commit (HEAD: uncommitted only)
 *   node scripts/build/rebuild-changed.mjs --full       the data chain whatever changed, every gate open
 *   node scripts/build/rebuild-changed.mjs --plan       print the plan and stop
 *   node scripts/build/rebuild-changed.mjs --no-browser skip the Playwright tests
 *   node scripts/build/rebuild-changed.mjs --landing    a lander's rebuild (after the merges): builds a
 *                                                       data-only change in a worktree too, and runs
 *                                                       records:check's reversed-order copy
 *   node scripts/build/rebuild-changed.mjs --help       print the options and stop
 * Any other argument is refused and nothing runs (6 Dec 2026: --help started a real rebuild).
 *
 * Streams (docs/streams.md): in a linked worktree a data-only change (DATA_ONLY: data and
 * docs, no code) is not rebuilt: the plan says "data-only change: run check:stream; the lander
 * rebuilds" and stops, since the lander rebuilds once after all the merges. --landing or --full
 * builds it anyway. A stream rebuild (a linked worktree, without --landing or --full) skips
 * records:check's reversed-order copy of the database (CIVGRAPH_RECORDS_ORDER_CHECK=skip: about
 * 3.4 GB and minutes) and says so; the landing rebuild, the main checkout's pre-publish rebuild and
 * --full run it.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { recordPaths, REPO_ROOT } from '@civgraph/config/node';
import { publishInputClass, staleReasons, workingTreeFiles } from '@civgraph/loader/publish-inputs.mjs';
import { resolveBase } from '../publish/publish-path.mjs';
import { isLinkedWorktree } from '../dev/worktree/lib.mjs';

// Outputs the builds themselves write: a change here says nothing about what to rebuild.
export const GENERATED = [
  /^site\/app\/build\//, /^site\/(maps\/(classic\/)?)?index\.html$/,
  /^site\/agent\//, /^data\/catalogue\/(catalogue|places|people|election-results-texts)\.json$/, /^data\/browse\//, /^data\/graph\//,
  /^data\/database\/(corpus-index|data-entries|election-provenance|site-stats|status)\.json$/, /^data\/database\/election-provenance-parts\//,
  /^data\/database\/[a-z-]+-d1-import\.sql$/, /^data\/database\/elections-schema\.sql$/,
  /^data\/elections\/published-graph-ids\.json$/, /^data\/elections\/persons\/published-person-addresses\.json$/,
  /^data\/timeline-changes\//,
  /^functions\/_api\/_public-prefixes\.js$/, /^render\/metadata\/(elections-test2|election-provenance|ni-local)/,
  /^site\/pages\/(about|status|licence)\.html$/,
  /^site\/app\/js\//, /^site\/sitemap\.xml$/, /^site\/sitemaps\//,
  /^data\/database\/sitemap-lastmod\.tsv$/
];
export const APP = [
  /^packages\/map\/app\//, /^packages\/map\/src\//, /^render\/src\//, /^site\/sw(?:\.source)?\.js$/,
  /^site\/assets\/(css|site|js)\//, /^tests\//, /^scripts\/check\/run\.mjs$/, /^scripts\/build\/rebuild-changed\.mjs$/,
  // The check machinery itself (CHECKS.md): CI, the clean-export harness, the test server.
  /^\.github\/workflows\//, /^CHECKS\.md$/, /^scripts\/check\/(rules\/ci-workflow|clean)\.mjs$/, /^scripts\/dev\/test-server\.py$/
];
// Election source and the person registry: a change re-stamps person ids. data/elections/ni-local/
// is the grouped-years snapshot (calendar, boundary features), and the two ledgers are outputs.
export const ELECTION_DATA = [
  // Only the source's data: its README and demo (and its css/ and js/, the STV animation engine,
  // until they moved to packages/map/stv-viewer/ on 5 Dec 2026) are code, and must not
  // re-stamp person ids (28 Nov 2026: a Transfers fix to its js/ did).
  /^data\/elections-source\/data\//,
  /^data\/elections\/(?!ni-local\/|published-graph-ids\.json$|persons\/published-person-addresses\.json$)/,
  /^scripts\/ingest\/persons\//,
];
// A data-only change: data files (and docs), no code and nothing a code generator reads. A stream
// with only these does not rebuild (check:stream instead; the lander rebuilds once). The registries
// and the interface-language data are left out: they generate committed code (the registry slices,
// the generated types, the language files).
export const DATA_ONLY = [/^data\/(?!registries\/|i18n\/)/, /^render\/metadata\//, /^boundary-gazette\//];
const DOCS = [/^docs\//, /^[^/]+\.md$/, /(?:^|\/)README\.md$/];
/** The message a data-only stream's plan gives instead of a build. */
export const DATA_ONLY_NOTE = 'data-only change: run check:stream; the lander rebuilds';

// The coordinator's review folders, untracked in the main checkout.
const IGNORED = /^(review-for-phelim|review-ni-council-xref)\//;

/** The person-id step's own argument, always passed (see the header). */
export const WITHHOLD = '--withhold-unmappable';

/**
 * MANIFEST_ARGS with --withhold-unmappable in it, whatever the caller's environment held.
 * @param {string | undefined} current
 */
export function manifestArgsWithWithhold(current) {
  const parts = String(current || '').split(/\s+/).filter(Boolean);
  return [...new Set([...parts, WITHHOLD])].join(' ');
}

/**
 * The votes directory the publish wrapper exports (export CIVGRAPH_VOTES_DIR='...'), or ''.
 * @param {string} wrapperText
 */
export function votesDirFromWrapper(wrapperText) {
  const m = /^\s*export\s+CIVGRAPH_VOTES_DIR=(?:'([^']*)'|"([^"]*)"|(\S+))/m.exec(wrapperText);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : '';
}

/** @typedef {'none' | 'app' | 'code' | 'data'} RebuildMode */
/** @typedef {{ path: string, tracked: boolean }} ChangedFile */
/**
 * @typedef {{ id: string, cmd: string, args: string[], after: string, env?: Record<string, string> | undefined,
 *   gate?: 'records-stale' | 'persons-stale' }} Step
 *   after: what the step reads (why it is where it is); gate: a run-time skip when already current
 */

/**
 * What the changes ask for.
 * @param {ChangedFile[]} changed
 * @param {{ full?: boolean }} [options]
 * @returns {{ meaningful: string[], mode: RebuildMode, persons: boolean, dataOnly: boolean }}
 *   dataOnly: every meaningful file is data or a doc, and at least one is data (DATA_ONLY)
 */
export function classifyChanges(changed, { full = false } = {}) {
  const meaningful = changed
    .filter((f) => !IGNORED.test(f.path))
    .filter((f) => publishInputClass(f.path, { tracked: f.tracked }) !== 'outside')
    .map((f) => f.path)
    .filter((file) => !GENERATED.some((re) => re.test(file)));
  const records = meaningful.some((file) => publishInputClass(file) === 'records');
  const persons = full || meaningful.some((file) => ELECTION_DATA.some((re) => re.test(file)));
  /** @type {RebuildMode} */
  const mode = full || records ? 'data' : meaningful.length === 0 ? 'none' : meaningful.every((file) => APP.some((re) => re.test(file))) ? 'app' : 'code';
  const dataOnly = mode === 'data' && !full && meaningful.some((file) => DATA_ONLY.some((re) => re.test(file)))
    && meaningful.every((file) => DATA_ONLY.some((re) => re.test(file)) || DOCS.some((re) => re.test(file)));
  return { meaningful, mode, persons, dataOnly };
}

const BROWSER_TESTS = [
  'tests/browser/timeline-and-url-state.spec.cjs', 'tests/browser/app.spec.cjs', 'tests/browser/timeline-changes.spec.cjs',
  '-g', 'boundary changes on the timeline|runtime exposes|round-trips|clamps out-of-range|rapid timeline|FPTP Results|main DOM contract|candidate and count panes|Cork North-Central|Galway East|local-government aggregates|restores and persists|twist does not rotate|seat-circle overlays',
  '--timeout=180000'
];
/**
 * The sitemaps again, after the last step that writes a page: their <lastmod> fingerprints each
 * top-level page's file, so a page stamped after them would leave check:sitemap stale. Seconds.
 * @param {string} after
 * @returns {Step}
 */
const sitemapStep = (after) => ({ id: 'sitemap', cmd: 'node', args: ['scripts/build/build-sitemap.mjs'], after });
const APP_CHECKS = 'check:root,check:asset-refs,check:app-shell-cache,check:pages-assets,check:site-partials,check:site-nav,check:test2,check:ci-workflow,check:doc-paths,check:doc-status,lint';

/**
 * The steps for a mode, in order. Pure.
 * orderCheck: records:check builds its reversed-order copy (false in a stream rebuild: the step
 * then runs with CIVGRAPH_RECORDS_ORDER_CHECK=skip).
 * @param {{ mode: RebuildMode, persons: boolean, meaningful: string[], noBrowser?: boolean, votesDir?: string, manifestArgs?: string | undefined, orderCheck?: boolean }} input
 * @returns {Step[]}
 */
export function planRebuild({ mode, persons, meaningful, noBrowser = false, votesDir = '', manifestArgs = '', orderCheck = true }) {
  /** @type {Step[]} */
  const plan = [];
  const add = (/** @type {Step} */ step) => { plan.push(step); };
  const catalogueCode = meaningful.some((file) => file.startsWith('packages/map/src/'));
  if (mode === 'app') {
    add({ id: 'shell', cmd: 'node', args: ['scripts/build/shell-assets.mjs'], after: 'the app shell sources' });
    add({ id: 'bundle', cmd: 'node', args: ['scripts/build/app-bundle.mjs'], after: 'the map app sources' });
    add({ id: 'promote', cmd: 'node', args: ['scripts/build/promote-test2-root.mjs'], after: 'the bundle' });
    add(sitemapStep('the promoted home page'));
    add({ id: 'app-checks', cmd: 'node', args: ['scripts/check/run.mjs', '--only', APP_CHECKS], after: 'the bundle' });
    // packages/map/src/ holds the catalogue renderer too (ui-controller, data-service, catalogue/), so its tests run as well.
    if (catalogueCode) add({ id: 'catalogue-tests', cmd: 'npm', args: ['run', '-s', 'test:catalogue'], after: 'the bundle' });
  } else if (mode === 'code') {
    add({ id: 'build', cmd: 'npm', args: ['run', '-s', 'build'], after: 'the site, app and Functions sources' });
    add(sitemapStep('the build (the pages it stamps)'));
    add({ id: 'check-fast', cmd: 'node', args: ['scripts/check/run.mjs'], after: 'the build (test:unit included)' });
    if (catalogueCode) add({ id: 'catalogue-tests', cmd: 'npm', args: ['run', '-s', 'test:catalogue'], after: 'the build' });
  } else if (mode === 'data') {
    const votes = votesDir ? { CIVGRAPH_VOTES_DIR: votesDir } : undefined;
    // The one network step: the local map mirror against R2, before anything reads it. It skips
    // with a SKIPPED notice (exit 0) without credentials, the network or a local mirror.
    add({ id: 'map-mirror', cmd: 'node', args: ['scripts/publish/verify-map-mirror.mjs', '--limit', '25'], after: 'nothing: the builders below read data/maps/, so a stale local copy fails here first' });
    if (persons) {
      add({
        id: 'persons', cmd: 'bash', args: ['scripts/ingest/persons/rebuild-person-ids.sh'], gate: 'persons-stale',
        env: { MANIFEST_ARGS: manifestArgsWithWithhold(manifestArgs) },
        after: 'the election source and the person registry (rewrites committed files; never without --withhold-unmappable)',
      });
    }
    add({ id: 'data-entries', cmd: 'node', args: ['scripts/build/data-entries.mjs'], after: "the statistics' part files (Browse, the catalogue and the map read the joined file)" });
    // Boundary changes between consecutive timeline editions; incremental (seconds when nothing changed).
    add({ id: 'timeline-changes', cmd: 'python', args: ['scripts/build/timeline-changes.py'], after: 'the timeline editions and their sources' });
    add({ id: 'records', cmd: 'npm', args: ['run', '-s', 'records:build'], gate: 'records-stale', env: votes, after: 'every records input (its transforms: the election manifest, summaries, person stamps, provenance, Browse, party profiles, office pages, the graph)' });
    add({ id: 'graph-ids', cmd: 'node', args: ['scripts/build/build-graph-id-ledger.mjs'], after: 'the records build' });
    add({ id: 'person-addresses', cmd: 'node', args: ['scripts/build/build-person-address-ledger.mjs'], after: 'the records build' });
    // The results texts of the Northern Ireland elections: the catalogue shows them and Browse reads
    // them in the second records build. It prints each text that changed, with its words.
    add({ id: 'election-texts', cmd: 'node', args: ['scripts/build/build-election-texts.mjs'], after: 'the records build (the results) and the registries' });
    // The catalogue reads en.json and ga.json, which are built, not committed (R10, 6 Dec 2026).
    add({ id: 'i18n', cmd: 'npm', args: ['run', '-s', 'i18n:build'], after: 'the translation sources (the catalogue reads the language files)' });
    add({ id: 'catalogue', cmd: 'node', args: ['scripts/build/catalogue/build-catalogue.mjs'], after: 'the records build (its people) and the maps' });
    add({ id: 'catalogue-check', cmd: 'node', args: ['scripts/check/rules/catalogue.mjs'], after: 'the catalogue' });
    add({ id: 'build', cmd: 'npm', args: ['run', '-s', 'build'], after: 'the catalogue (display fields) and the maps; writes the maps index the load reads' });
    // The NI council year files read the election manifest the records build writes (tmp/records), and
    // the maps index npm run build writes, so they come after both (before 6 Dec 2026 this step ran
    // before records:build and so used the previous build's manifest). They are records inputs: the
    // second build follows them.
    add({ id: 'ni-local', cmd: 'node', args: ['scripts/build/build-ni-local-grouped.mjs'], after: 'the records build (its election manifest), the NI council rounds, maps.json and the maps index' });
    add({ id: 'records-again', cmd: 'npm', args: ['run', '-s', 'records:build'], gate: 'records-stale', env: votes, after: "the ledgers, the elections' results texts, the catalogue, the maps index and the NI council year files written above" });
    add({ id: 'local-artefacts', cmd: 'npm', args: ['run', '-s', 'build:local-artefacts'], after: 'the final records build (sitemaps, Browse cache tokens, site figures, status, licence)' });
    // --apply takes one page. About states no figures since 18 Dec 2026 (Phelim Birch's text).
    add({ id: 'stats-home', cmd: 'node', args: ['scripts/build/build-site-stats.mjs', '--apply', 'site/index.html', '--require', 'publicMaps,statistics,elections,candidates'], after: 'the site figures' });
    add(sitemapStep('the final records build and every page stamped above'));
    add({ id: 'elections-app', cmd: 'npm', args: ['run', '-s', 'build:elections-app'], after: 'the final records build' });
    add(orderCheck
      ? { id: 'records-check', cmd: 'npm', args: ['run', '-s', 'records:check'], after: 'the final records build and the ledgers (with the reversed-order copy)' }
      : { id: 'records-check', cmd: 'npm', args: ['run', '-s', 'records:check'], env: { CIVGRAPH_RECORDS_ORDER_CHECK: 'skip' }, after: 'the final records build and the ledgers (reversed-order copy SKIPPED: a stream rebuild; the landing and pre-publish rebuilds run it)' });
    add({ id: 'check-fast', cmd: 'node', args: ['scripts/check/run.mjs'], after: 'everything above (test:unit included)' });
    add({ id: 'catalogue-tests', cmd: 'npm', args: ['run', '-s', 'test:catalogue'], after: 'the catalogue and the bundle' });
  }
  // Through node, not npx: on Windows npx needs a shell, and the shell reads the | in the -g pattern as a pipe.
  if (mode !== 'none' && !noBrowser) add({ id: 'browser', cmd: 'node', args: ['node_modules/@playwright/test/cli.js', 'test', '--config', 'config/playwright.config.cjs', ...BROWSER_TESTS], after: 'the bundle' });
  return plan;
}

// ------------------------------------------------------------------ the run

/** @param {string[]} gitArgs */
function git(...gitArgs) {
  return execFileSync('git', gitArgs, { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] })
    .split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

/**
 * The commit to compare with, and where it came from.
 * @param {string | null} since
 * @returns {{ commit: string, from: string }}
 */
function baseFor(since) {
  if (since) return { commit: since, from: '--since' };
  const { base } = resolveBase(path.join(REPO_ROOT, '.claude', 'publish', 'work'));
  if (base) return base;
  return fallbackBase(git);
}

/**
 * The base when there is no record of the last load (a worktree has no .claude/publish/work):
 * where HEAD's history meets origin/main, not origin/main itself. origin/main is shared by every
 * worktree and moves with each publish; compared two-dot with the working tree, a worktree cut
 * before it moved would list every file main changed since as its own.
 * @param {(...gitArgs: string[]) => string[]} run git, giving its output lines; throws on failure
 * @returns {{ commit: string, from: string }}
 */
export function fallbackBase(run) {
  let commit = '';
  try { commit = run('merge-base', 'origin/main', 'HEAD')[0] || ''; } catch { commit = ''; }
  return commit
    ? { commit, from: 'merge-base of origin/main and HEAD (no record of the last load)' }
    : { commit: 'HEAD', from: 'HEAD (no origin/main, or no history shared with it)' };
}

const PERSONS_STAMP = path.join(REPO_ROOT, 'tmp', 'rebuild', 'persons-inputs.json');
/** A hash of the files a person-id re-stamp reads (ELECTION_DATA), as they are now. */
function personsInputsHash() {
  const h = createHash('sha256');
  for (const f of workingTreeFiles().filter((x) => ELECTION_DATA.some((re) => re.test(x.path))).sort((a, b) => (a.path < b.path ? -1 : 1))) h.update(`${f.path}\0${f.blob}\n`);
  return h.digest('hex').slice(0, 32);
}

/**
 * Why a gated step must run, or '' when it is current.
 * @param {Step} step @param {boolean} full
 */
function gateReason(step, full) {
  if (!step.gate) return 'always';
  if (full) return '--full';
  if (step.gate === 'records-stale') {
    const reasons = staleReasons({ env: { ...process.env, ...step.env }, dbFile: recordPaths().RECORDS_DB });
    return reasons.join('; ');
  }
  let prior = '';
  try { prior = JSON.parse(readFileSync(PERSONS_STAMP, 'utf8')).hash; } catch { prior = ''; }
  return prior === personsInputsHash() ? '' : (prior ? 'election data changed since the last re-stamp' : 'no record of a re-stamp from these files');
}

export const USAGE = `npm run rebuild -- [options]    rebuild and check what changed since the last publish
  --since REF    changes since a commit (HEAD: uncommitted only)
  --full         the data chain whatever changed, every gate open
  --plan         print the plan and stop
  --no-browser   skip the Playwright tests
  --landing      a lander's rebuild, after the merges
  --help, -h     print this and stop`;

/**
 * The command line. An argument it does not know is an error: nothing may run on a mistyped flag.
 * @param {string[]} args
 * @returns {{ help: boolean, since: string | null, planOnly: boolean, full: boolean, noBrowser: boolean, landing: boolean, error: string }}
 */
export function parseRebuildArgs(args) {
  const out = { help: false, since: /** @type {string | null} */ (null), planOnly: false, full: false, noBrowser: false, landing: false, error: '' };
  for (let i = 0; i < args.length; i += 1) {
    const arg = /** @type {string} */ (args[i]);
    if (arg === '--help' || arg === '-h') out.help = true;
    else if (arg === '--plan') out.planOnly = true;
    else if (arg === '--full') out.full = true;
    else if (arg === '--no-browser') out.noBrowser = true;
    else if (arg === '--landing') out.landing = true;
    else if (arg === '--since') {
      const ref = args[i + 1];
      if (!ref || ref.startsWith('-')) return { ...out, error: '--since needs a commit' };
      out.since = ref;
      i += 1;
    } else return { ...out, error: `unknown argument: ${arg}` };
  }
  return out;
}

/** @param {string[]} args */
function main(args) {
  const { help, since, planOnly, full, noBrowser, landing, error } = parseRebuildArgs(args);
  if (help) { console.log(USAGE); return 0; }
  if (error) { console.error(`${error}; nothing was run.\n${USAGE}`); return 2; }
  const stream = isLinkedWorktree(REPO_ROOT) && !landing && !full;

  const base = baseFor(since);
  const tracked = new Set([...git('diff', '--name-only', '--no-renames', base.commit), ...(base.commit === 'HEAD' ? [] : git('diff', '--name-only', '--no-renames', 'HEAD'))]);
  const untracked = git('ls-files', '--others', '--exclude-standard');
  /** @type {ChangedFile[]} */
  const changed = [...[...tracked].map((p) => ({ path: p, tracked: true })), ...untracked.filter((p) => !tracked.has(p)).map((p) => ({ path: p, tracked: false }))];
  const { meaningful, mode, persons, dataOnly } = classifyChanges(changed, { full });

  const wrapper = path.join(REPO_ROOT, '.claude', 'publish', 'publish.sh');
  let votesDir = process.env['CIVGRAPH_VOTES_DIR'] || '';
  let votesFrom = votesDir ? 'CIVGRAPH_VOTES_DIR' : '';
  if (!votesDir && existsSync(wrapper)) { votesDir = votesDirFromWrapper(readFileSync(wrapper, 'utf8')); votesFrom = votesDir ? 'the publish wrapper' : ''; }
  const plan = planRebuild({ mode, persons, meaningful, noBrowser, votesDir, manifestArgs: process.env['MANIFEST_ARGS'], orderCheck: !stream });

  console.log(`base: ${base.commit.slice(0, 10)} (${base.from}), plus uncommitted and untracked files`);
  console.log(`changed: ${changed.length} file(s), ${meaningful.length} not build output -> ${mode}${mode === 'data' && persons ? ' (election data: person ids re-stamped with --withhold-unmappable)' : ''}`);
  for (const file of meaningful.slice(0, 12)) console.log(`  ${file}`);
  if (meaningful.length > 12) console.log(`  ... and ${meaningful.length - 12} more`);
  if (mode === 'none') { console.log('Nothing to rebuild.'); return 0; }
  if (stream && dataOnly) {
    console.log(`${DATA_ONLY_NOTE} (npm run check:stream; docs/streams.md). --landing builds it anyway.`);
    return 0;
  }
  if (mode === 'data' && stream) console.log('stream rebuild: records:check skips its reversed-order copy (the landing rebuild, --landing, and the pre-publish rebuild run it)');
  if (mode === 'data') console.log(votesDir ? `votes: ${votesDir} (from ${votesFrom})` : 'WARNING: no votes directory (CIVGRAPH_VOTES_DIR unset, none in the publish wrapper): the votes are carried over and the publish will build again');
  for (const step of plan) {
    const env = step.env ? `${Object.entries(step.env).map(([k, v]) => `${k}=${v}`).join(' ')} ` : '';
    const gate = step.gate === 'records-stale' ? '   [skipped when tmp/records was built from exactly these inputs]' : step.gate === 'persons-stale' ? '   [skipped when already re-stamped from these files]' : '';
    console.log(`  > ${env}${step.cmd} ${step.args.slice(0, 4).join(' ')}${gate}`);
    console.log(`      after: ${step.after}`);
  }
  if (planOnly) return 0;

  const started = Date.now();
  /** @type {string[]} */
  const timings = [];
  for (const step of plan) {
    const why = gateReason(step, full);
    if (!why) { console.log(`skip       ${step.id}: current`); timings.push(`${step.id}=skip`); continue; }
    if (step.gate) console.log(`run        ${step.id}: ${why}`);
    const stepStart = Date.now();
    const exe = process.platform === 'win32' && (step.cmd === 'npm' || step.cmd === 'npx') ? `${step.cmd}.cmd` : (step.cmd === 'node' ? process.execPath : step.cmd);
    const result = spawnSync(exe, step.args, {
      cwd: REPO_ROOT, env: { ...process.env, ...step.env }, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8',
      shell: process.platform === 'win32' && exe.endsWith('.cmd'), maxBuffer: 256 * 1024 * 1024,
    });
    const seconds = ((Date.now() - stepStart) / 1000).toFixed(0);
    timings.push(`${step.id}=${seconds}s`);
    const output = `${result.stdout || ''}${result.stderr || ''}`.trim().split(/\r?\n/);
    if (result.status !== 0) {
      console.log(`FAIL ${seconds.padStart(4)}s  ${step.id}: ${step.cmd} ${step.args.slice(0, 3).join(' ')}`);
      console.log(output.slice(-30).join('\n'));
      if (step.id === 'persons' && result.status === 2) console.log('NEEDS RELATIVES HARVEST: stop and report; do not guess.');
      return result.status || 1;
    }
    if (step.gate === 'persons-stale') {
      mkdirSync(path.dirname(PERSONS_STAMP), { recursive: true });
      writeFileSync(PERSONS_STAMP, `${JSON.stringify({ hash: personsInputsHash(), at: new Date().toISOString() }, null, 2)}\n`);
    }
    const summary = output.filter((line) => /CHECKS OK|passed|failed|OK\b|PASS|SKIPPED/.test(line)).slice(-1)[0] || '';
    console.log(`ok   ${seconds.padStart(4)}s  ${step.id}${summary ? `  -- ${summary.trim().slice(0, 100)}` : ''}`);
  }
  console.log(`\nREBUILD OK (${mode}) in ${((Date.now() - started) / 1000).toFixed(0)}s  [${timings.join(' ')}]`);
  if (mode === 'data') {
    const stale = staleReasons({ env: votesDir ? { ...process.env, CIVGRAPH_VOTES_DIR: votesDir } : process.env, dbFile: recordPaths().RECORDS_DB });
    console.log(stale.length ? `NOTE: the publish will build the records again: ${stale.join('; ')}` : 'The records build is current: commit, and the publish reuses it.');
  }
  return 0;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) process.exitCode = main(process.argv.slice(2));
