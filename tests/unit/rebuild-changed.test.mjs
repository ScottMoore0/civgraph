// npm run rebuild (scripts/build/rebuild-changed.mjs): the person-id step always withholds
// unmappable elections, the plan follows what changed, and each step comes after what it reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  classifyChanges, fallbackBase, manifestArgsWithWithhold, parseRebuildArgs, planRebuild, votesDirFromWrapper, WITHHOLD,
} from '../../scripts/build/rebuild-changed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const files = (/** @type {string[]} */ ...paths) => paths.map((p) => ({ path: p, tracked: true }));
/** @param {string[]} paths @param {{ full?: boolean, manifestArgs?: string }} [o] */
const planFor = (paths, { full = false, manifestArgs } = {}) => {
  const c = classifyChanges(files(...paths), { full });
  return { ...c, plan: planRebuild({ ...c, noBrowser: true, votesDir: 'C:\\votes', manifestArgs }) };
};

const PERSON_FIXTURES = [
  ['data/elections-source/data/elections/dail-eireann/2024-11-29/dublin-bay-north.json'],
  ['data/elections-source/data/elections_index.json'],
  ['data/elections/persons/person_id_merges.csv'],
  ['data/elections/persons/person_registry.json', 'site/index.html'],
  ['scripts/ingest/persons/apply_person_ids_v2.py'],
];

test('every plan that re-stamps person ids passes --withhold-unmappable', () => {
  let seen = 0;
  for (const paths of PERSON_FIXTURES) {
    for (const manifestArgs of [undefined, '', '--allow-missing-feature-indexes', `${WITHHOLD}`, `  ${WITHHOLD}  --x `]) {
      for (const full of [false, true]) {
        const { plan } = planFor(paths, { full, manifestArgs });
        const steps = plan.filter((s) => s.args.some((a) => /rebuild-person-ids|persons:rebuild/.test(a)));
        assert.equal(steps.length, 1, paths.join());
        seen += 1;
        const args = String(steps[0].env?.MANIFEST_ARGS || '').split(/\s+/);
        assert.ok(args.includes(WITHHOLD), `${paths.join()} with MANIFEST_ARGS=${manifestArgs}: ${steps[0].env?.MANIFEST_ARGS}`);
        assert.equal(args.filter((a) => a === WITHHOLD).length, 1);
        assert.equal(plan.filter((s) => s.id !== 'map-mirror')[0], steps[0], 'the re-stamp runs first of the builders (after the read-only mirror check)');
      }
    }
  }
  assert.equal(seen, PERSON_FIXTURES.length * 10);
  assert.equal(manifestArgsWithWithhold(undefined), WITHHOLD);
  assert.equal(manifestArgsWithWithhold('--a'), `--a ${WITHHOLD}`);
});

test('the election source\'s code (its css/ and js/, the STV animation engine), README and demo never re-stamp person ids (28 Nov 2026)', () => {
  for (const paths of [
    ['data/elections-source/js/stages2.js'],
    ['data/elections-source/js/election_viewer.js', 'data/elections-source/js/animation_preview.js'],
    ['data/elections-source/css/stages.css', 'data/elections-source/css/election-viewer.css'],
    ['data/elections-source/README.md', 'data/elections-source/demo.html'],
  ]) {
    for (const manifestArgs of [undefined, WITHHOLD]) {
      const { persons, plan } = planFor(paths, { manifestArgs });
      assert.equal(persons, false, paths.join());
      assert.equal(plan.filter((s) => s.id === 'persons' || s.args.some((a) => /rebuild-person-ids|persons:rebuild/.test(a))).length, 0, paths.join());
    }
  }
  // The source's data beside them still does.
  assert.equal(planFor(['data/elections-source/js/stages2.js', 'data/elections-source/data/party-ids.json']).persons, true);
});

test('the script never runs the person-id step any other way', () => {
  const src = readFileSync(path.join(ROOT, 'scripts', 'build', 'rebuild-changed.mjs'), 'utf8');
  assert.equal(src.match(/rebuild-person-ids\.sh'/g)?.length, 1, 'one call site, the planned step');
  assert.doesNotMatch(src, /persons:rebuild'/);
});

test('a ledger or other build output never re-stamps person ids (the 13 Nov 2026 re-mint)', () => {
  for (const out of ['data/elections/persons/published-person-addresses.json', 'data/elections/published-graph-ids.json']) {
    const { mode, persons, plan } = planFor([out]);
    assert.equal(persons, false, out);
    assert.equal(mode, 'none', out);
    assert.equal(plan.length, 0);
  }
  const { persons, mode } = planFor(['data/elections/published-graph-ids.json', 'data/database/maps.json']);
  assert.equal(mode, 'data');
  assert.equal(persons, false);
});

test('the person gender and DIB facts and their fetchers are a records input, never a person-id re-stamp (28 Nov 2026)', () => {
  for (const paths of [
    ['data/facts/wikidata-person-facts.json', 'data/facts/official-gender.json', 'data/facts/gender-rules.json'],
    ['scripts/ingest/facts/fetch-wikidata-person-facts.mjs', 'scripts/ingest/facts/fetch-official-gender.mjs', 'scripts/ingest/facts/polite-fetch.mjs'],
    ['scripts/lib/person-gender.mjs'],
  ]) {
    const { persons, plan } = planFor(paths);
    assert.equal(persons, false, paths.join());
    assert.equal(plan.filter((s) => s.args.some((a) => /rebuild-person-ids|persons:rebuild/.test(a))).length, 0, paths.join());
  }
});

test('the Wikidata life-date references and their fetcher are a records input, never a person-id re-stamp (28 Nov 2026)', () => {
  for (const paths of [['data/facts/wikidata-life-references.json'], ['scripts/ingest/facts/fetch-wikidata-life-references.mjs', 'scripts/ingest/facts/plugin.mjs']]) {
    const { mode, persons, plan } = planFor(paths);
    assert.equal(mode, 'data', paths.join());
    assert.equal(persons, false, paths.join());
    assert.equal(plan.filter((s) => s.args.some((a) => /rebuild-person-ids|persons:rebuild/.test(a))).length, 0, paths.join());
  }
});

test('the plan follows the class of what changed', () => {
  assert.equal(planFor(['packages/map/app/app.js']).mode, 'app');
  assert.equal(planFor(['site/pages/contact.html']).mode, 'code');
  assert.equal(planFor(['functions/_api/records/index.js', 'packages/map/app/app.js']).mode, 'code');
  assert.equal(planFor(['data/database/maps.json']).mode, 'data');
  assert.equal(planFor(['packages/loader/src/ingest-maps.mjs', 'site/index.html']).mode, 'data');
  assert.equal(planFor([]).mode, 'none');
  for (const p of [['packages/map/app/app.js'], ['site/pages/contact.html']]) {
    assert.ok(!planFor(p).plan.some((s) => s.args.includes('records:build')), `${p}: no records build for code`);
  }
  const untracked = classifyChanges([{ path: 'assets/images/x.docx', tracked: false }, { path: 'review-for-phelim/a.txt', tracked: false }]);
  assert.equal(untracked.mode, 'none');
});

test('the data chain runs each step after what it reads', () => {
  const { plan } = planFor(['data/elections-source/data/elections/dail-eireann/2024-11-29/x.json']);
  const ids = plan.map((s) => s.id);
  const at = (/** @type {string} */ id) => { const i = ids.indexOf(id); assert.ok(i >= 0, id); return i; };
  assert.deepEqual(ids, [
    'map-mirror', 'persons', 'data-entries', 'timeline-changes', 'records', 'graph-ids', 'person-addresses', 'election-texts', 'i18n', 'catalogue', 'catalogue-check',
    'build', 'ni-local', 'records-again', 'local-artefacts', 'stats-home', 'sitemap', 'elections-app', 'records-check', 'check-fast', 'catalogue-tests',
  ]);
  for (const reader of ['graph-ids', 'person-addresses', 'election-texts', 'catalogue', 'ni-local', 'local-artefacts', 'elections-app']) assert.ok(at('records') < at(reader), reader);
  // The NI council year files read the election manifest the records build writes and the maps index npm run build writes.
  assert.ok(at('build') < at('ni-local'));
  // The catalogue shows the elections' results texts, and Browse reads them in the second build.
  assert.ok(at('election-texts') < at('catalogue') && at('election-texts') < at('records-again'));
  // The ledgers, the catalogue, the maps index (npm run build) and the NI year files feed the records: the second build follows them all.
  for (const feeder of ['graph-ids', 'person-addresses', 'catalogue', 'build', 'ni-local']) assert.ok(at(feeder) < at('records-again'), feeder);
  for (const reader of ['local-artefacts', 'elections-app', 'records-check']) assert.ok(at('records-again') < at(reader), reader);
  assert.ok(at('stats-home') > at('local-artefacts') && at('check-fast') > at('stats-home'));
  // The catalogue reads the language files, which are built, not committed (R10, 6 Dec 2026).
  assert.ok(at('i18n') < at('catalogue'));
  // The sitemaps fingerprint the pages: they are dated after the last step that stamps one, before the checks.
  assert.ok(at('sitemap') > at('stats-home') && at('sitemap') < at('check-fast'));
  // Both records builds skip themselves when tmp/records is already of these inputs, and read the votes.
  for (const s of plan.filter((x) => x.args.includes('records:build'))) {
    assert.equal(s.gate, 'records-stale');
    assert.equal(s.env?.CIVGRAPH_VOTES_DIR, 'C:\\votes');
  }
  assert.equal(plan.find((s) => s.id === 'persons')?.gate, 'persons-stale');
  // The local map mirror is checked against R2 before any builder reads it, and only in a data rebuild.
  assert.equal(ids[0], 'map-mirror');
  assert.ok(!planFor(['site/pages/contact.html']).plan.some((s) => s.id === 'map-mirror'));
});

test('every plan dates the sitemaps after the steps that write pages, before its checks', () => {
  const code = planFor(['site/pages/contact.html']).plan.map((x) => x.id);
  assert.ok(code.indexOf('sitemap') > code.indexOf('build') && code.indexOf('sitemap') < code.indexOf('check-fast'), code.join());
  const app = planRebuild({ mode: 'app', persons: false, meaningful: ['packages/map/app/app.js'], noBrowser: true }).map((x) => x.id);
  assert.ok(app.indexOf('sitemap') > app.indexOf('promote') && app.indexOf('sitemap') < app.indexOf('app-checks'), app.join());
  // The ledger it writes is build output: it never asks for a rebuild.
  assert.equal(classifyChanges([{ path: 'data/database/sitemap-lastmod.tsv', tracked: true }]).mode, 'none');
});

test('the votes directory is read from the publish wrapper', () => {
  assert.equal(votesDirFromWrapper("set -e\nexport CIVGRAPH_VOTES_DIR='C:\\civgraph-data\\votes'\nexec bash x"), 'C:\\civgraph-data\\votes');
  assert.equal(votesDirFromWrapper('export CIVGRAPH_VOTES_DIR="/c/v"'), '/c/v');
  assert.equal(votesDirFromWrapper('# export CIVGRAPH_VOTES_DIR=x'), '');
  assert.equal(votesDirFromWrapper('nothing here'), '');
});

test('with no record of the last load, the base is where HEAD meets origin/main, not origin/main', () => {
  /** @type {string[][]} */
  const calls = [];
  const run = (/** @type {string[]} */ ...gitArgs) => { calls.push(gitArgs); return ['abc123']; };
  assert.deepEqual(fallbackBase(run), { commit: 'abc123', from: 'merge-base of origin/main and HEAD (no record of the last load)' });
  assert.deepEqual(calls, [['merge-base', 'origin/main', 'HEAD']]);
  // No origin/main, or no shared history: git fails or prints nothing, and HEAD is the base.
  const failing = () => { throw new Error('fatal: Not a valid object name origin/main'); };
  assert.equal(fallbackBase(failing).commit, 'HEAD');
  assert.equal(fallbackBase(() => []).commit, 'HEAD');
});

test('a data-only change is marked, so a stream runs check:stream and the lander rebuilds (w44, 6 Dec 2026)', () => {
  assert.equal(planFor(['data/elections-source/data/elections/larne-borough-council/1946-09-18/a.json', 'data/elections/persons/person_id_merges.csv']).dataOnly, true);
  assert.equal(planFor(['data/elections/ni-local/round-status.json', 'LANDING.md', 'docs/streams.md']).dataOnly, true, 'docs ride along');
  assert.equal(planFor(['data/database/maps.json']).dataOnly, true);
  // Code, or data that generates committed code, is not data-only: it still rebuilds what it affects.
  assert.equal(planFor(['data/elections/ni-local/round-status.json', 'scripts/build/build-ni-local-grouped.mjs']).dataOnly, false);
  assert.equal(planFor(['scripts/ingest/persons/apply_person_ids_v2.py']).dataOnly, false);
  assert.equal(planFor(['data/registries/parties.json']).dataOnly, false);
  assert.equal(planFor(['data/i18n/map-names.json']).dataOnly, false);
  assert.equal(planFor(['docs/streams.md']).dataOnly, false, 'docs alone are code, not data');
  assert.equal(planFor(['data/database/maps.json'], { full: true }).dataOnly, false, '--full builds whatever changed');
  const source = readFileSync(path.join(ROOT, 'scripts', 'build', 'rebuild-changed.mjs'), 'utf8');
  assert.match(source, /data-only change: run check:stream; the lander rebuilds/);
});

test('records:check builds its reversed-order copy except in a stream rebuild (w44 item 5)', () => {
  const c = classifyChanges(files('data/database/maps.json'));
  const step = (/** @type {boolean | undefined} */ orderCheck) => planRebuild({ ...c, noBrowser: true, orderCheck }).find((s) => s.id === 'records-check');
  assert.equal(step(undefined)?.env, undefined, 'on unless asked: a landing, pre-publish or direct run keeps it');
  assert.equal(step(true)?.env, undefined);
  assert.deepEqual(step(false)?.env, { CIVGRAPH_RECORDS_ORDER_CHECK: 'skip' });
  assert.match(String(step(false)?.after), /SKIPPED/);
  const order = readFileSync(path.join(ROOT, 'tests', 'records', 'order.test.mjs'), 'utf8');
  assert.match(order, /buildVar\('CIVGRAPH_RECORDS_ORDER_CHECK'\) === 'skip'/);
  const source = readFileSync(path.join(ROOT, 'scripts', 'build', 'rebuild-changed.mjs'), 'utf8');
  assert.match(source, /orderCheck: !stream/);
  assert.match(source, /const stream = isLinkedWorktree\(REPO_ROOT\) && !landing && !full;/);
});

test('an unknown argument is refused and --help prints the options: neither runs anything (w47)', () => {
  assert.equal(parseRebuildArgs(['--landing', '--no-browser']).error, '');
  assert.equal(parseRebuildArgs(['--since', 'HEAD', '--plan']).since, 'HEAD');
  for (const bad of [['--Plan'], ['--ful'], ['HEAD'], ['--plan', '--dry-run'], ['--since'], ['--since', '--plan']]) {
    assert.notEqual(parseRebuildArgs(bad).error, '', bad.join(' '));
  }
  const run = (/** @type {string[]} */ ...args) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'build', 'rebuild-changed.mjs'), ...args], { encoding: 'utf8', timeout: 60_000 });
  const help = run('--help');
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--no-browser/);
  assert.doesNotMatch(help.stdout, /^base:/m);
  const bad = run('--plna');
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /unknown argument: --plna; nothing was run/);
  assert.equal(bad.stdout, '');
});
