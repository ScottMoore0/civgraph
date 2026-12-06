// The incremental records build (packages/loader/src/incremental.mjs, wave 44): the read tracers see
// what a step reads, lists, probes, writes and runs; a step whose every path is as it left them is
// fresh, and any change makes it stale; the carry plan keeps sort-keyed tables away from later
// ingests that run again; and a build that copies unchanged tables from the previous one holds
// exactly the rows a full build of the same inputs holds, with either kind of stable-order seed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDatabase, TableWriter, transaction } from '@civgraph/loader/db.mjs';
import { REPO_ROOT } from '@civgraph/loader/paths.mjs';
import { STABLE_ORDER_TABLES, stabiliseOrder } from '@civgraph/loader/stable-order.mjs';
import { compareRecords } from '@civgraph/loader/compare-records.mjs';
import {
  changedPaths, codeFingerprint, copyTables, fullBuildBecause, INCREMENTAL_SCHEMA, overlap, planCarry, readTrace, seedFollows,
  sqlTables, staleBecause, StatCache, traceState, unitPlan,
} from '@civgraph/loader/incremental.mjs';

const TRACER = path.join(REPO_ROOT, 'packages', 'loader', 'src', 'trace-reads.cjs');
const PY_TRACER = path.join(REPO_ROOT, 'packages', 'loader', 'src', 'trace_reads.py');
const scratch = () => mkdtempSync(path.join(tmpdir(), 'civgraph-incremental-'));

test('the node tracer records reads, listings, probes, writes, git commands and module loads', () => {
  const dir = scratch();
  try {
    writeFileSync(path.join(dir, 'input.json'), '{"a":1}');
    writeFileSync(path.join(dir, 'data.json'), '{"b":2}');
    mkdirSync(path.join(dir, 'listed'));
    writeFileSync(path.join(dir, 'step.mjs'), [
      "import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';",
      "import fsp from 'node:fs/promises';",
      "import { execFileSync } from 'node:child_process';",
      "import data from './data.json' with { type: 'json' };",
      'readFileSync(process.argv[2]);',
      'await fsp.readFile(process.argv[2]);',
      'readdirSync(process.argv[3]);',
      'existsSync(process.argv[4]);',
      "writeFileSync(process.argv[5], JSON.stringify(data));",
      "execFileSync('git', ['--version']);",
    ].join('\n'));
    const trace = path.join(dir, 'trace.jsonl');
    const run = spawnSync(process.execPath, [path.join(dir, 'step.mjs'), path.join(dir, 'input.json'), path.join(dir, 'listed'), path.join(dir, 'missing'), path.join(dir, 'out.json')], {
      env: { ...process.env, CIVGRAPH_TRACE_FILE: trace, NODE_OPTIONS: `${process.env['NODE_OPTIONS'] || ''} --require ${JSON.stringify(TRACER)}` }, encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
    const events = readTrace(trace);
    const has = (k, file) => events.some((e) => e.k === k && e.p === path.join(dir, file));
    assert.ok(has('r', 'input.json'), 'a read');
    assert.ok(has('d', 'listed'), 'a listing');
    assert.ok(has('p', 'missing'), 'a probe');
    assert.ok(has('w', 'out.json'), 'a write');
    assert.ok(has('r', 'data.json'), 'a JSON module');
    assert.ok(events.some((e) => e.k === 'x' && e.a?.[0] === '--version'), 'a git command');
    assert.ok(!events.some((e) => e.k === 'u'), 'nothing untraceable');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the node tracer marks a command it cannot follow', () => {
  const dir = scratch();
  try {
    writeFileSync(path.join(dir, 'step.mjs'), "import { spawnSync } from 'node:child_process';\nspawnSync('python', ['--version']);\n");
    const trace = path.join(dir, 'trace.jsonl');
    spawnSync(process.execPath, [path.join(dir, 'step.mjs')], { env: { ...process.env, CIVGRAPH_TRACE_FILE: trace, NODE_OPTIONS: `--require ${JSON.stringify(TRACER)}` } });
    assert.ok(readTrace(trace).some((e) => e.k === 'u' && /python/.test(String(e.why))));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const python = spawnSync('python', ['--version'], { encoding: 'utf8' }).status === 0;
test('the python tracer records reads, listings, probes and writes', { skip: !python && 'no python' }, () => {
  const dir = scratch();
  try {
    writeFileSync(path.join(dir, 'input.txt'), 'x');
    mkdirSync(path.join(dir, 'listed'));
    writeFileSync(path.join(dir, 'helper.py'), 'VALUE = 1\n');
    writeFileSync(path.join(dir, 'step.py'), [
      'import os, sys',
      'import helper',
      'd = sys.argv[1]',
      "open(os.path.join(d, 'input.txt')).read()",
      "os.listdir(os.path.join(d, 'listed'))",
      "os.path.exists(os.path.join(d, 'missing'))",
      "open(os.path.join(d, 'out.txt'), 'w').write('y')",
    ].join('\n'));
    const trace = path.join(dir, 'trace.jsonl');
    const run = spawnSync('python', [PY_TRACER, path.join(dir, 'step.py'), dir], { env: { ...process.env, CIVGRAPH_TRACE_FILE: trace }, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const events = readTrace(trace);
    const has = (k, file) => events.some((e) => e.k === k && path.resolve(String(e.p)).toLowerCase() === path.join(dir, file).toLowerCase());
    assert.ok(has('r', 'input.txt'), 'a read');
    assert.ok(has('d', 'listed'), 'a listing');
    assert.ok(has('p', 'missing'), 'a probe');
    assert.ok(has('w', 'out.txt'), 'a write');
    assert.ok(has('r', 'helper.py'), 'an import beside the script');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a step is fresh while its paths are as it left them, and stale after any change', () => {
  const dir = scratch();
  try {
    const file = path.join(dir, 'in.json');
    const listed = path.join(dir, 'listed');
    const missing = path.join(dir, 'later.json');
    writeFileSync(file, '1');
    mkdirSync(listed);
    writeFileSync(path.join(listed, 'a'), '');
    const events = [{ k: 'r', p: file }, { k: 'd', p: listed }, { k: 'p', p: missing }, { k: 'r', p: path.join(dir, 'node_modules', 'x.js') }];
    const cache = new StatCache();
    const record = { ...traceState(events, { cache }), signature: 's' };
    assert.deepEqual(Object.keys(record.paths).sort(), [file, listed, missing].sort(), 'node_modules left out');
    const fresh = () => staleBecause(record, { cache: new StatCache(cache.toJSON()), signature: 's', runGit: () => '' });
    assert.equal(fresh(), null);
    assert.match(String(staleBecause(record, { cache, signature: 't' })), /commands changed/);
    writeFileSync(file, '2');
    assert.match(String(fresh()), /changed/);
    writeFileSync(file, '1');
    assert.equal(fresh(), null, 'the same content again is fresh');
    writeFileSync(path.join(listed, 'b'), '');
    assert.match(String(fresh()), /listing/);
    rmSync(path.join(listed, 'b'));
    writeFileSync(missing, '');
    assert.match(String(fresh()), /appeared/);
    rmSync(missing);
    assert.equal(fresh(), null);
    assert.match(String(staleBecause({ ...record, untraceable: ['runs python'] }, { cache, signature: 's' })), /cannot follow/);
    assert.match(String(staleBecause({ ...record, git: [{ args: ['log'], cwd: dir, out: 'a' }] }, { cache, signature: 's', runGit: () => 'b' })), /git log/);
    assert.match(String(staleBecause(undefined, { cache, signature: 's' })), /no record/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the node tracer tags the paths touched inside a unit, and passes declarations and kept units on', () => {
  const dir = scratch();
  try {
    mkdirSync(path.join(dir, 'src'));
    writeFileSync(path.join(dir, 'src', 'a.json'), '1');
    writeFileSync(path.join(dir, 'shared.json'), '2');
    const units = path.join(REPO_ROOT, 'packages', 'loader', 'src', 'units.mjs').replace(/\\/g, '/');
    writeFileSync(path.join(dir, 'step.mjs'), [
      "import { readFileSync } from 'node:fs';",
      `import { inUnit, declareRoot, declareKeyed, declareOutput, carry } from 'file:///${units.replace(/^\//, '')}';`,
      'const [src, shared, idx, out] = process.argv.slice(2);',
      'declareRoot(src); declareKeyed(idx); declareOutput(out); carry("kept");',
      'readFileSync(shared);',
      "inUnit('a', () => readFileSync(src + '/a.json'));",
      "await inUnit('b', async () => { readFileSync(shared); });",
    ].join('\n'));
    const trace = path.join(dir, 'trace.jsonl');
    const run = spawnSync(process.execPath, [path.join(dir, 'step.mjs'), path.join(dir, 'src'), path.join(dir, 'shared.json'), path.join(dir, 'index.json'), path.join(dir, 'out.json')], {
      env: { ...process.env, CIVGRAPH_TRACE_FILE: trace, NODE_OPTIONS: `${process.env['NODE_OPTIONS'] || ''} --require ${JSON.stringify(TRACER)}` }, encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
    const events = readTrace(trace);
    assert.ok(events.some((e) => e.k === 'r' && e.u === 'a' && e.p === path.join(dir, 'src', 'a.json')), 'a read in unit a');
    assert.ok(events.some((e) => e.k === 'r' && !e.u && e.p === path.join(dir, 'shared.json')), 'a read outside units');
    assert.ok(events.some((e) => e.k === 'r' && e.u === 'b' && e.p === path.join(dir, 'shared.json')), 'a read in async unit b');
    assert.ok(events.some((e) => e.k === 'o' && e.p === path.join(dir, 'src') && !e.u));
    assert.ok(events.some((e) => e.k === 'K' && e.p === path.join(dir, 'index.json')));
    assert.ok(events.some((e) => e.k === 'O' && e.p === path.join(dir, 'out.json')));
    assert.ok(events.some((e) => e.k === 'c' && e.u === 'kept'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('units: a unit owns what it touches under a root; a change there makes it stale, elsewhere makes its command build all', () => {
  const dir = scratch();
  try {
    const root = path.join(dir, 'src');
    mkdirSync(root);
    const a = path.join(root, 'a.json');
    const b = path.join(root, 'b.json');
    const shared = path.join(dir, 'shared.json');
    const late = path.join(dir, 'late.json');
    const index = path.join(dir, 'index.json');
    for (const f of [a, b, shared, late, index]) writeFileSync(f, '1');
    const events = [
      { k: 'o', p: root, cmd: 0 }, { k: 'K', p: index, cmd: 0 }, { k: 'r', p: index, cmd: 0 },
      { k: 'r', p: a, u: 'A', cmd: 0 }, { k: 'r', p: b, u: 'B', cmd: 0 }, { k: 'r', p: shared, u: 'B', cmd: 0 },
      { k: 'r', p: a, cmd: 1 }, { k: 'r', p: late, cmd: 1 },
    ];
    const cache = new StatCache();
    const record = { ...traceState(events, { cache }), signature: 's', unitRun: 'r1' };
    assert.deepEqual(record.units, { A: [a], B: [b] }, 'a path outside the root is never a unit\'s own');
    assert.deepEqual(record.free, [index]);
    assert.deepEqual(record.cmdShared, [[shared], [late]]);
    const plan = () => unitPlan(record, { cache: new StatCache(), signature: 's', commands: 2, runGit: () => '' });
    assert.deepEqual(plan(), { modes: ['units', 'units'], stale: [], known: ['A', 'B'], changed: 0 });
    writeFileSync(a, '2');
    assert.deepEqual(plan()?.stale, ['A']);
    assert.deepEqual(plan()?.modes, ['units', 'units'], 'a unit\'s own path read by a later command too');
    writeFileSync(index, '2');
    assert.deepEqual(plan()?.modes, ['units', 'units'], 'a keyed input is the generator\'s to compare');
    writeFileSync(late, '2');
    assert.deepEqual(plan()?.modes, ['units', 'all'], 'only the command that read it builds all');
    writeFileSync(shared, '2');
    assert.deepEqual(plan()?.modes, ['all', 'all']);
    assert.deepEqual(changedPaths(record, { cache: new StatCache() }).sort(), [a, index, late, shared].sort());
    assert.equal(unitPlan(record, { cache, signature: 't', commands: 2 }), null, 'other commands');
    assert.equal(unitPlan({ ...record, untraceable: ['x'] }, { cache, signature: 's', commands: 2 }), null);
    assert.equal(unitPlan({ ...record, git: [{ args: ['log'], cwd: dir, out: 'a' }] }, { cache, signature: 's', commands: 2, runGit: () => 'b' }), null);
    const { unitRun: _r, ...noRun } = record;
    assert.equal(unitPlan(noRun, { cache, signature: 's', commands: 2 }), null, 'no unit caches to read');
    // A kept unit carries its paths from the last record into the next one.
    const next = traceState([{ k: 'o', p: root, cmd: 0 }, { k: 'c', u: 'A', cmd: 0 }, { k: 'r', p: b, u: 'B', cmd: 0 }], { cache: new StatCache(), previous: record });
    assert.deepEqual(next.units, { A: [a], B: [b] });
    assert.ok(Object.hasOwn(next.paths, a), 'the carried path is in the record, with its state now');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the stat cache reads a file again only when its size or time changed', () => {
  const dir = scratch();
  try {
    const file = path.join(dir, 'f');
    writeFileSync(file, 'abc');
    const old = new Date(Date.now() - 60_000);
    utimesSync(file, old, old);
    const first = new StatCache();
    traceState([{ k: 'r', p: file }], { cache: first });
    const second = new StatCache(first.toJSON());
    traceState([{ k: 'r', p: file }], { cache: second });
    assert.equal(first.hashedBytes, 3);
    assert.equal(second.hashedBytes, 0);
    // A file written just now is read again next time (it could change within the clock tick).
    writeFileSync(file, 'abd');
    const third = new StatCache(second.toJSON());
    traceState([{ k: 'r', p: file }], { cache: third });
    const fourth = new StatCache(third.toJSON());
    traceState([{ k: 'r', p: file }], { cache: fourth });
    assert.equal(fourth.hashedBytes, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('two steps overlap when one writes a file the other touched', () => {
  const a = { paths: { '/x': 'f:1', '/dir': 'd' }, git: [], untraceable: [], written: ['/dir'] };
  const b = { paths: { '/y': 'f:2', '/dir': 'd' }, git: [], untraceable: [], written: ['/y', '/dir'] };
  assert.deepEqual(overlap(a, b), []);
  assert.deepEqual(overlap({ ...a, paths: { ...a.paths, '/y': 'f:2' } }, b), ['/y']);
});

test('sqlTables: the tables a statement writes and reads', () => {
  const known = new Set(['contests', 'candidacies', 'browse_search', 'persons']);
  assert.deepEqual(sqlTables('INSERT INTO browse_search (a) VALUES (?)', known), { reads: new Set(), writes: new Set(['browse_search']) });
  const r = sqlTables("SELECT c.x FROM contests c JOIN candidacies d ON d.k = c.k WHERE c.name = 'persons'", known);
  assert.deepEqual([...r.reads].sort(), ['candidacies', 'contests']);
  assert.deepEqual([...sqlTables('INSERT OR REPLACE INTO persons SELECT * FROM contests', known).writes], ['persons']);
});

test('planCarry: a group is copied only when its inputs, the tables it reads and the later readers of its sort keys allow', () => {
  const rec = (tables, tablesRead = []) => ({ paths: {}, git: [], untraceable: [], written: [], signature: '', tables, tablesRead, docs: [], result: {} });
  const stable = new Set(['person_cards']);
  const groups = [
    { id: 'a', record: rec(['contests']), fresh: true },
    { id: 'b', record: rec(['person_cards']), fresh: true },
    { id: 'c', record: rec(['browse_entities'], ['contests', 'person_cards']), fresh: true },
  ];
  assert.deepEqual([...planCarry(groups, stable)], ['a', 'b', 'c']);
  // c's inputs changed: it runs again and reads b's sort keys, so b runs again too.
  assert.deepEqual([...planCarry([groups[0], groups[1], { ...groups[2], fresh: false }], stable)], ['a']);
  // a runs again: c reads a's table, so c runs again, and then b with it.
  assert.deepEqual([...planCarry([{ ...groups[0], fresh: false }, groups[1], groups[2]], stable)], []);
  assert.deepEqual([...planCarry([groups[0], { id: 'b', fresh: false }, groups[2]], stable)], ['a']);
});

test('fullBuildBecause and seedFollows: when the build must be full', () => {
  const seed = { kind: 'file', file: 'last.sqlite', stamp: '1:1', version: 'v0' };
  const manifest = { schema: INCREMENTAL_SCHEMA, code: 'c', context: 'x', seed, db: '5:5', version: 'v1', builtAt: '', steps: {}, groups: {}, stat: {} };
  const now = { code: 'c', context: 'x', seed, dbStamp: '5:5', full: false, allowed: true };
  assert.equal(fullBuildBecause(manifest, now), null);
  assert.match(String(fullBuildBecause(manifest, { ...now, full: true })), /--full/);
  assert.match(String(fullBuildBecause(null, now)), /no incremental manifest/);
  assert.match(String(fullBuildBecause({ ...manifest, schema: 0 }, now)), /schema/);
  assert.match(String(fullBuildBecause(manifest, { ...now, code: 'd' })), /code changed/);
  assert.match(String(fullBuildBecause(manifest, { ...now, context: 'y' })), /context/);
  assert.match(String(fullBuildBecause(manifest, { ...now, dbStamp: '6:6' })), /not the one/);
  assert.match(String(fullBuildBecause(manifest, { ...now, seed: { ...seed, stamp: '2:2', version: 'v9' } })), /seed/);
  assert.match(String(fullBuildBecause(manifest, { ...now, allowed: false })), /option/);
  assert.equal(seedFollows(seed, { ...seed, kind: 'previous' }, 'v1'), true, 'the previous build as seed');
  assert.equal(seedFollows(seed, { ...seed, stamp: '2:2', version: 'v1' }, 'v1'), true, 'a snapshot of the previous build');
  assert.equal(seedFollows({ kind: 'none', file: '', stamp: '', version: '' }, seed, 'v1'), false);
});

test('codeFingerprint follows code, not data', () => {
  const files = [
    { path: 'scripts/build/x.mjs', blob: '1', tracked: true },
    { path: 'data/elections/a.json', blob: '2', tracked: true },
    { path: 'package.json', blob: '3', tracked: true },
    { path: 'docs/notes.md', blob: '4', tracked: true },
  ];
  const base = codeFingerprint(files);
  const swap = (i, blob) => files.map((f, j) => (j === i ? { ...f, blob } : f));
  assert.equal(codeFingerprint(swap(1, '9')), base, 'a data file');
  assert.equal(codeFingerprint(swap(3, '9')), base, 'a doc');
  assert.notEqual(codeFingerprint(swap(0, '9')), base, 'a script');
  assert.notEqual(codeFingerprint(swap(2, '9')), base, 'package.json');
});

// ------------------------------------------------------------------ incremental equals full

const TMP = path.join(REPO_ROOT, 'tmp', 'records', 'test-incremental');

/** Write the person cards (group "cards") and the graph statements (group "graph") of a source. */
function fill(db, { persons, statements }, groups = ['cards', 'graph']) {
  transaction(db, () => {
    if (groups.includes('cards')) {
      const p = new TableWriter(db, 'person_cards');
      persons.forEach((slug, ord) => p.add({ slug, ord, card: `{"slug":"${slug}"}` }));
    }
    if (groups.includes('graph')) {
      const s = new TableWriter(db, 'graph_statements');
      for (const [subject, list] of Object.entries(statements)) list.forEach((id, ord) => s.add({ subject_id: subject, ord, statement_id: id, statement: `{"id":"${id}"}` }));
    }
  });
}
const SORTED = STABLE_ORDER_TABLES.filter((t) => ['person_cards', 'graph_statements'].includes(t.name));

/** A full build of `source` seeded from `seed`. */
function fullBuild(file, source, seed) {
  const db = createDatabase(file);
  fill(db, source);
  if (seed) stabiliseOrder(db, seed, { tables: SORTED });
  db.close();
}

test('copying the unchanged group from the previous build gives the full build\'s rows, with either seed', { timeout: 120_000 }, () => {
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });
  try {
    const f = (name) => path.join(TMP, `${name}.sqlite`);
    const v0 = { persons: ['ann', 'bob', 'cat', 'dan'], statements: { s1: ['a', 'b'], s2: ['c'] } };
    const v1 = { persons: ['eve', 'ann', 'cat', 'bob', 'dan', 'fay'], statements: { s1: ['a', 'b'], s2: ['c'] } };
    // The graph changes, the cards do not.
    const v2 = { persons: v1.persons, statements: { s1: ['b', 'x', 'a'], s3: ['y'] } };
    fullBuild(f('seed'), v0, null);
    for (const seedKind of ['snapshot', 'previous']) {
      // The previous build: v1, seeded from an older snapshot.
      fullBuild(f('previous'), v1, f('seed'));
      const seed = seedKind === 'snapshot' ? f('seed') : f('previous');
      fullBuild(f('full'), v2, seed);
      // The incremental build: the cards copied, the graph ingested and stabilised.
      const db = createDatabase(f('incremental'));
      db.exec(`ATTACH DATABASE '${f('previous').replace(/'/g, "''")}' AS prev`);
      copyTables(db, 'prev', ['person_cards'], []);
      db.exec('DETACH DATABASE prev');
      fill(db, v2, ['graph']);
      stabiliseOrder(db, seed, { tables: SORTED.filter((t) => t.name === 'graph_statements') });
      db.close();
      const result = compareRecords(f('full'), f('incremental'));
      assert.ok(result.identical, `${seedKind}: ${JSON.stringify(Object.entries(result.tables).filter(([, c]) => c.onlyA || c.onlyB || c.a !== c.b))}`);
      assert.ok(result.tables['person_cards'].a === 6);
    }
  } finally {
    rmSync(TMP, { recursive: true, force: true });
  }
});
