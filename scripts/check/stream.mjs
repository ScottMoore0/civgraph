#!/usr/bin/env node
/**
 * npm run check:stream: the fast pre-landing check of a stream branch (docs/streams.md).
 *
 * A stream whose change is data only does not rebuild (npm run rebuild says so and stops): the
 * lander rebuilds once after all the merges. Instead it runs this, which checks only what the
 * touched files need, in a few minutes:
 *
 *   1. what changed: every file that differs from where the branch meets main (git merge-base main
 *      HEAD; --base REF for another), uncommitted and untracked files included, classed by the
 *      rebuild planner (rebuild-changed.mjs classifyChanges: build outputs left out);
 *   2. alongside the rest, the static checks the touched files call for (check:fast's runner):
 *      check:architecture and check:dir-names always, check:boundaries for code,
 *      check:database-schemas for data/database/, check:candidate-name-party for election source;
 *      and every touched JSON file must parse;
 *   3. for election data (data/elections-source/, data/elections/), the lander's regeneration,
 *      predicted and then undone: the person-id re-stamp (rebuild-person-ids.mjs, with
 *      --withhold-unmappable, its bundles in a scratch build folder; its own gates speak), the
 *      published person ids it would change (stream-persons.mjs, against the last-loaded publish
 *      database, read-only), the seat-sum gate over the new bundles, the contest arithmetic of the
 *      touched elections (a warning), the grouped NI years and the forename fills --check;
 *   4. test:unit, on that regenerated tree (the round-status, persons and printed-name tests
 *      read what the re-stamp and the grouped builder write);
 *   5. the tree put back exactly as it was (stream-tree.mjs): nothing it regenerated is left to
 *      commit. A run that stopped half-way: npm run check:stream -- --restore.
 *
 * A branch that changes code is told to rebuild what the code affects as well (npm run rebuild).
 * It never writes the records database, pushes, publishes or reads anything remote.
 *
 *   node scripts/check/stream.mjs                 check this branch
 *   node scripts/check/stream.mjs --plan          say what it would run, and stop
 *   node scripts/check/stream.mjs --base REF      compare with REF instead of the merge-base with main
 *   node scripts/check/stream.mjs --range A..B    take the touched files from commits A..B only (a branch
 *                                                 already merged, checked out with this tool on top)
 *   node scripts/check/stream.mjs --published-db FILE   the published database to compare person ids with
 *   node scripts/check/stream.mjs --restore       put the tree back after a run that stopped half-way
 */
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT } from '@civgraph/config/node';
import { classifyChanges, manifestArgsWithWithhold } from '../build/rebuild-changed.mjs';
import { mainCheckout, runningPublishes } from '../dev/worktree/lib.mjs';
import { candidacyChanges, personIdChanges, readAfter, readPublished, touchedElectionKeys } from './stream-persons.mjs';
import { restoreTree, snapshotFile, snapshotTree } from './stream-tree.mjs';

/** @typedef {import('../build/rebuild-changed.mjs').ChangedFile} ChangedFile */
/** @typedef {'ok' | 'warn' | 'FAIL' | 'skip'} Verdict */
/** @typedef {{ id: string, verdict: Verdict, seconds: number, note: string }} StepResult */

const ELECTION_SOURCE = /^data\/elections-source\/data\//;
const ELECTION_ANY = [ELECTION_SOURCE, /^data\/elections\//];
const CODE_EXT = /\.(?:m?js|cjs|ts|py|sh)$/;

/**
 * What to run for the touched files. Pure.
 * @param {{ meaningful: string[], mode: import('../build/rebuild-changed.mjs').RebuildMode, dataOnly: boolean }} change
 * @returns {{ statics: string[], parse: string[], regenerate: boolean, code: boolean }}
 *   statics: npm scripts for check:fast's runner; parse: JSON files to parse; regenerate: run the
 *   re-stamp and the grouped builders (election data touched); code: the branch changes code
 */
export function planStreamCheck({ meaningful, mode, dataOnly }) {
  const code = mode !== 'none' && !dataOnly && meaningful.some((f) => CODE_EXT.test(f) || /^(?:packages|scripts|functions|site|config)\//.test(f));
  const statics = ['check:architecture', 'check:dir-names'];
  if (code) statics.push('check:boundaries');
  if (meaningful.some((f) => f.startsWith('data/database/'))) statics.push('check:database-schemas');
  if (meaningful.some((f) => ELECTION_SOURCE.test(f))) statics.push('check:candidate-name-party');
  return {
    statics,
    parse: meaningful.filter((f) => f.endsWith('.json') && /^(?:data|render\/metadata|config)\//.test(f)),
    regenerate: meaningful.some((f) => ELECTION_ANY.some((re) => re.test(f))),
    code,
  };
}

/** @param {string[]} args */
function git(...args) {
  const r = spawnSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${(r.stderr || '').trim()}`);
  return r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

/**
 * The files the branch changed since `base`, the working tree included.
 * @param {string} base
 * @returns {ChangedFile[]}
 */
function changedFiles(base) {
  const tracked = new Set(git('diff', '--name-only', '--no-renames', base));
  const untracked = git('ls-files', '--others', '--exclude-standard');
  return [...[...tracked].map((p) => ({ path: p, tracked: true })), ...untracked.filter((p) => !tracked.has(p)).map((p) => ({ path: p, tracked: false }))];
}

/**
 * Run a command to the end; its output goes to `log` (and its tail is returned).
 * @param {string} cmd @param {string[]} args @param {{ env?: Record<string, string>, log: string }} options
 */
function run(cmd, args, { env = {}, log }) {
  const exe = cmd === 'node' ? process.execPath : process.platform === 'win32' && cmd === 'npm' ? 'npm.cmd' : cmd;
  const started = Date.now();
  const r = spawnSync(exe, args, { cwd: REPO_ROOT, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024, shell: exe.endsWith('.cmd') });
  const output = `${r.stdout || ''}${r.stderr || ''}${r.error ? `${r.error.message}\n` : ''}`;
  writeFileSync(log, output);
  return { code: r.error ? 1 : (r.status ?? 1), output, seconds: (Date.now() - started) / 1000 };
}

/** @param {string} output @param {number} n */
const tail = (output, n) => output.trim().split(/\r?\n/).slice(-n).join('\n');

/** The published database: --published-db, else the main checkout's last-loaded snapshot. @param {string | null} given */
function publishedDb(given) {
  if (given) return path.resolve(given);
  for (const root of [mainCheckout(), REPO_ROOT]) {
    const file = path.join(root, '.claude', 'publish', 'work', 'last-loaded.sqlite');
    if (existsSync(file)) return file;
  }
  return '';
}

/** @param {string[]} items @param {number} n */
const some = (items, n = 12) => `${items.slice(0, n).join('; ')}${items.length > n ? `; ... and ${items.length - n} more` : ''}`;

/**
 * The person-id report: the dry run's result against the published database.
 * @param {{ db: string, bundleDir: string, keys: string[], out: string }} input
 * @returns {{ verdict: Verdict, note: string }}
 */
function personsReport({ db, bundleDir, keys, out }) {
  if (!db) return { verdict: 'skip', note: 'no published database (.claude/publish/work/last-loaded.sqlite in the main checkout; --published-db FILE)' };
  // A publish rewrites the snapshot at its end: read it only when none runs.
  if (runningPublishes().length) return { verdict: 'skip', note: 'a publish is running (its snapshot may be mid-write): run check:stream again after it' };
  const published = readPublished(db, keys);
  // A database built at a commit this branch lacks holds ids main added since: they read as lost.
  const behind = Boolean(published.builtAt) && spawnSync('git', ['merge-base', '--is-ancestor', published.builtAt, 'HEAD'], { cwd: REPO_ROOT }).status !== 0;
  const after = readAfter(REPO_ROOT, bundleDir, keys);
  const persons = personIdChanges(published, after);
  const publishedIds = new Set([...published.persons, ...published.merges.keys()]);
  const cands = candidacyChanges(published.candidacies, after.candidacies, publishedIds);
  writeFileSync(out, `${JSON.stringify({ db, keys, persons, candidacies: cands, missingBundles: after.missing }, null, 1)}\n`);
  /** @type {string[]} */
  const lines = [];
  lines.push(`${published.persons.size} published persons, ${after.persons.size} after; ${persons.minted} new person id(s)`);
  if (persons.redirected.length) lines.push(`would redirect ${persons.redirected.length} published id(s) (merged away: live id changes to list in LANDING.md): ${some(persons.redirected.map((r) => `${r.id} -> ${r.keep}`))}`);
  if (persons.retargeted.length) lines.push(`would point ${persons.retargeted.length} published redirect(s) elsewhere: ${some(persons.retargeted.map((r) => `${r.id}: ${r.from} -> ${r.to}`))}`);
  if (persons.unredirected.length) lines.push(`LOST ${persons.unredirected.length} published redirect(s): ${some(persons.unredirected.map((r) => `${r.id} (was -> ${r.was})`))}`);
  if (persons.vanished.length) lines.push(`VANISHED ${persons.vanished.length} published person id(s) (no person, no redirect): ${some(persons.vanished)}`);
  lines.push(`touched elections ${keys.length}: ${cands.compared} candidacies, ${cands.changed.length} with another person id than published, ${cands.newIds} with an id never published`);
  if (cands.changed.length) lines.push(`  ${some(cands.changed.map((c) => `${c.key} ${c.candidateId} ${c.from.join('/') || '-'} -> ${c.to.join('/') || '-'}`), 15)}`);
  if (after.missing.length) lines.push(`no bundle for ${some(after.missing)} (withheld or not loadable)`);
  const fail = persons.unredirected.length || persons.vanished.length;
  if (fail && behind) lines.push(`NOT FAILED: the published database was built at ${published.builtAt.slice(0, 10)}, which this branch does not contain, so ids published since read as lost; merge main and run again`);
  return { verdict: fail ? (behind ? 'warn' : 'FAIL') : (persons.retargeted.length ? 'warn' : 'ok'), note: lines.join('\n      ') };
}

/**
 * Contest arithmetic of the touched elections only (the whole corpus has known failures).
 * @param {string} jsonFile @param {string[]} keys
 * @returns {{ verdict: Verdict, note: string }}
 */
function arithmeticReport(jsonFile, keys) {
  if (!existsSync(jsonFile)) return { verdict: 'skip', note: 'no report' };
  const wanted = new Set(keys);
  /** @type {{ rows: { electionKey: string, contest: string, rule: string, kind: string, detail: string }[] }} */
  const doc = JSON.parse(readFileSync(jsonFile, 'utf8'));
  const failing = doc.rows.filter((r) => r.kind === 'fail' && wanted.has(r.electionKey));
  if (!failing.length) return { verdict: 'ok', note: `no arithmetic failure in the ${keys.length} touched election(s)` };
  return { verdict: 'warn', note: `${failing.length} arithmetic failure(s) in touched elections (check they were there before): ${some(failing.map((r) => `${r.electionKey} ${r.contest} ${r.rule}`), 8)}` };
}

/** @param {string[]} argv */
async function main(argv) {
  const opt = (/** @type {string} */ name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] || null : null; };
  const work = path.join(REPO_ROOT, 'tmp', 'check-stream');
  const treeBackup = path.join(work, 'tree');
  if (argv.includes('--restore')) {
    if (!existsSync(snapshotFile(treeBackup))) { console.log('nothing to restore'); return 0; }
    const { restored } = restoreTree(REPO_ROOT, treeBackup);
    console.log(`restored ${restored.length} file(s); the tree is as it was before the stopped run`);
    return 0;
  }
  if (existsSync(snapshotFile(treeBackup))) {
    console.error(`a stopped check:stream left the tree changed: run npm run check:stream -- --restore (copies in ${treeBackup})`);
    return 1;
  }
  const started = Date.now();
  const range = opt('--range');
  const base = range || opt('--base') || git('merge-base', 'main', 'HEAD')[0] || 'HEAD';
  const changed = range
    ? git('diff', '--name-only', '--no-renames', ...range.split('..')).map((p) => ({ path: p, tracked: true }))
    : changedFiles(base);
  const change = classifyChanges(changed);
  const plan = planStreamCheck(change);
  const keys = touchedElectionKeys(change.meaningful);
  console.log(range ? `range: ${range} (committed files only)` : `base: ${base.slice(0, 10)} (${opt('--base') ? '--base' : 'merge-base of main and HEAD'}), plus uncommitted and untracked files`);
  console.log(`changed: ${changed.length} file(s), ${change.meaningful.length} not build output -> ${change.dataOnly ? 'data only' : change.mode}${keys.length ? `; ${keys.length} election(s)` : ''}`);
  for (const f of change.meaningful.slice(0, 10)) console.log(`  ${f}`);
  if (change.meaningful.length > 10) console.log(`  ... and ${change.meaningful.length - 10} more`);
  if (change.mode === 'none') { console.log('Nothing to check.'); return 0; }
  console.log(`plan: static ${plan.statics.join(', ')}${plan.parse.length ? `; parse ${plan.parse.length} JSON file(s)` : ''}`);
  if (plan.regenerate) console.log('      the lander\'s regeneration, predicted and undone: person-id re-stamp (dry run vs the published ids), seat sums, contest arithmetic, grouped NI years, forename fills --check');
  console.log('      test:unit');
  if (plan.code) console.log('      code changed: also run npm run rebuild for what it affects (docs/streams.md)');
  if (argv.includes('--plan')) return 0;

  mkdirSync(work, { recursive: true });
  /** @type {StepResult[]} */
  const results = [];
  const record = (/** @type {StepResult} */ r) => {
    results.push(r);
    console.log(`${r.verdict.padEnd(4)} ${r.seconds.toFixed(0).padStart(4)}s  ${r.id}${r.note ? `  -- ${r.note}` : ''}`);
  };

  // 2. The static checks, in the background (their output to a file, so no pipe fills).
  const staticLog = path.join(work, 'static.log');
  const fd = openSync(staticLog, 'w');
  const staticStart = Date.now();
  const statics = spawn(process.execPath, ['scripts/check/run.mjs', '--only', plan.statics.join(',')], { cwd: REPO_ROOT, stdio: ['ignore', fd, fd], env: process.env });
  const staticDone = new Promise((resolve) => { statics.on('close', (code) => resolve(code ?? 1)); });

  const parseStart = Date.now();
  const bad = plan.parse.filter((f) => existsSync(path.join(REPO_ROOT, f))).flatMap((f) => {
    try { JSON.parse(readFileSync(path.join(REPO_ROOT, f), 'utf8')); return []; } catch (error) { return [`${f}: ${/** @type {Error} */ (error).message}`]; }
  });
  if (plan.parse.length) record({ id: 'json-parse', verdict: bad.length ? 'FAIL' : 'ok', seconds: (Date.now() - parseStart) / 1000, note: bad.length ? some(bad, 5) : `${plan.parse.length} file(s)` });

  // 3 and 4. The regeneration, the checks that read it, and the unit tests; then the tree back.
  const unit = () => {
    const r = run('npm', ['run', '-s', 'test:unit'], { log: path.join(work, 'unit.log') });
    const summary = r.output.split(/\r?\n/).filter((l) => /^ℹ (pass|fail) /.test(l)).map((l) => l.slice(2)).join(', ');
    const failing = [...new Set(r.output.split(/\r?\n/).filter((l) => /^\s*✖ (?!failing tests:)/.test(l)).map((l) => l.trim()))];
    record({ id: 'test:unit', verdict: r.code === 0 ? 'ok' : 'FAIL', seconds: r.seconds, note: r.code === 0 ? summary : `${summary}\n      ${failing.slice(0, 8).join('\n      ')}` });
  };
  if (plan.regenerate) {
    const build = path.join(work, 'build');
    rmSync(build, { recursive: true, force: true });
    mkdirSync(build, { recursive: true });
    const env = { CIVGRAPH_BUILD_DIR: build };
    snapshotTree(REPO_ROOT, treeBackup);
    try {
      const persons = run('node', ['scripts/ingest/persons/rebuild-person-ids.mjs'], {
        env: { ...env, MANIFEST_ARGS: manifestArgsWithWithhold(process.env['MANIFEST_ARGS']), LOG: path.join(work, 'persons.log') },
        log: path.join(work, 'persons.out'),
      });
      const gate = persons.output.split(/\r?\n/).filter((l) => /published person ids:|PERSON IDS OK|NEEDS RELATIVES|NOT CONVERGED|FAILED|REDIRECTS LOST|MERGES MISSING/.test(l)).map((l) => l.trim());
      record({ id: 'persons re-stamp (dry run)', verdict: persons.code === 0 ? 'ok' : 'FAIL', seconds: persons.seconds, note: persons.code === 0 ? some(gate, 4) : `${persons.code === 2 ? 'NEEDS RELATIVES HARVEST: stop and report. ' : ''}${tail(persons.output, 12)}` });
      if (persons.code === 0) {
        const t = Date.now();
        const report = personsReport({ db: publishedDb(opt('--published-db')), bundleDir: path.join(build, 'elections'), keys, out: path.join(work, 'persons-report.json') });
        record({ id: 'published person ids', ...report, seconds: (Date.now() - t) / 1000 });

        const sums = run('node', ['scripts/check/rules/election-seat-sums.mjs', '--bundles', path.join(build, 'elections')], { log: path.join(work, 'seat-sums.log') });
        record({ id: 'check:election-seat-sums', verdict: sums.code === 0 ? 'ok' : 'FAIL', seconds: sums.seconds, note: sums.code === 0 ? tail(sums.output, 1) : tail(sums.output, 10) });

        const arithJson = path.join(work, 'arithmetic.json');
        const arith = run('node', ['scripts/check/rules/contest-arithmetic.mjs', '--from-bundles', '--json', arithJson], { env, log: path.join(work, 'arithmetic.log') });
        record({ id: 'contest arithmetic (touched)', ...(arith.code === 0 ? arithmeticReport(arithJson, keys) : { verdict: /** @type {Verdict} */ ('FAIL'), note: tail(arith.output, 8) }), seconds: arith.seconds });

        const grouped = run('node', ['scripts/build/build-ni-local-grouped.mjs'], { env, log: path.join(work, 'ni-local.log') });
        const regenerated = grouped.code === 0 ? git('status', '--porcelain', '--', 'render/metadata/ni-local', 'render/metadata/ni-local-coverage.json').length : 0;
        record({ id: 'grouped NI years', verdict: grouped.code === 0 ? (/WARNING/.test(grouped.output) ? 'warn' : 'ok') : 'FAIL', seconds: grouped.seconds, note: grouped.code === 0 ? `${regenerated} file(s) the lander's rebuild will rewrite${/WARNING/.test(grouped.output) ? `; ${tail(grouped.output.split(/\r?\n/).filter((l) => /WARNING/.test(l)).join('\n'), 2)}` : ''}` : tail(grouped.output, 10) });

        const fills = run('node', ['scripts/ingest/ni-local/build-forename-fills.mjs', '--check'], { env, log: path.join(work, 'forename-fills.log') });
        record({ id: 'forename fills --check', verdict: fills.code === 0 ? 'ok' : 'FAIL', seconds: fills.seconds, note: fills.code === 0 ? tail(fills.output, 1) : `${tail(fills.output, 6)}\n      (run node scripts/ingest/ni-local/build-forename-fills.mjs and commit its two files)` });
      }
      unit();
    } finally {
      const t = Date.now();
      const { restored } = restoreTree(REPO_ROOT, treeBackup);
      record({ id: 'tree restored', verdict: 'ok', seconds: (Date.now() - t) / 1000, note: `${restored.length} regenerated file(s) put back` });
    }
  } else {
    unit();
  }

  const staticCode = await staticDone;
  closeSync(fd);
  const staticOut = readFileSync(staticLog, 'utf8');
  record({ id: `static (${plan.statics.length})`, verdict: staticCode === 0 ? 'ok' : 'FAIL', seconds: (Date.now() - staticStart) / 1000, note: staticCode === 0 ? plan.statics.join(', ') : tail(staticOut, 20) });

  const failed = results.filter((r) => r.verdict === 'FAIL');
  const warned = results.filter((r) => r.verdict === 'warn');
  const seconds = ((Date.now() - started) / 1000).toFixed(0);
  writeFileSync(path.join(work, 'report.json'), `${JSON.stringify({ base, changed: change.meaningful, dataOnly: change.dataOnly, mode: change.mode, seconds: Number(seconds), results }, null, 1)}\n`);
  if (plan.code) console.log('\ncode changed: run npm run rebuild as well, for what the code affects (docs/streams.md).');
  console.log(failed.length
    ? `\nCHECK:STREAM FAILED: ${failed.map((r) => r.id).join(', ')} (${seconds}s; logs in tmp/check-stream/)`
    : `\nCHECK:STREAM OK in ${seconds}s${warned.length ? ` (${warned.length} warning(s): ${warned.map((r) => r.id).join(', ')})` : ''}${change.dataOnly ? '; data only: no rebuild here, the lander rebuilds' : ''}`);
  return failed.length ? 1 : 0;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => {
    console.error(`FAIL: ${/** @type {Error} */ (error).stack || error}`);
    process.exitCode = 1;
  });
}
