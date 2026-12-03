// The Python twin of the SQLite adapter (packages/storage/src/sqlite.py; refactor plan R10, 3 Dec 2026):
// open_sqlite_handle() opens exactly what the pipeline scripts' own sqlite3.connect() calls opened
// (read-only by URI mode=ro, read-write and created otherwise, the timeout passed through), the
// scripts load it by path under `python -I`, and none of them imports sqlite3 any more
// (check:boundaries' Python engine rule; tests/unit/boundaries.test.mjs holds the rule itself).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { PYTHON_ENGINES, pythonEngineEdges } from '../../scripts/check/boundaries.mjs';

const ROOT = path.resolve('.');
const ADAPTER = path.join(ROOT, 'packages', 'storage', 'src', 'sqlite.py');
const hasPython = spawnSync('python', ['--version']).status === 0;
const skip = !hasPython && 'python is not installed';

/** Run Python isolated (as the pipeline runs its scripts) and return stdout. @param {string} code @param {string[]} args */
function py(code, ...args) {
  const r = spawnSync('python', ['-I', '-c', code, ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

test('open_sqlite_handle opens as the scripts did: read-only by URI, read-write and created otherwise', { skip }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'storage-py-'));
  try {
    const out = py(`
import json, os, runpy, sqlite3, sys
s = runpy.run_path(sys.argv[1])
open_h, d = s['open_sqlite_handle'], sys.argv[2]
db_path = os.path.join(d, 'a.sqlite')
res = {}
rw = open_h(db_path)
res['created'] = os.path.exists(db_path)
rw.execute('CREATE TABLE t(a, b)'); rw.execute("INSERT INTO t VALUES (1, 'x')"); rw.commit(); rw.close()
ro = open_h(db_path, read_only=True)
res['read'] = ro.execute('SELECT a, b FROM t').fetchall()
try:
    ro.execute('INSERT INTO t VALUES (2, 2)'); res['ro_write'] = 'allowed'
except s['Error'] as e:
    res['ro_write'] = type(e).__name__
ro.row_factory = s['Row']
res['row'] = dict(ro.execute('SELECT a, b FROM t').fetchone())
res['row_is_engine_row'] = s['Row'] is sqlite3.Row
ro.close()
try:
    open_h(os.path.join(d, 'missing.sqlite'), read_only=True).execute('SELECT 1'); res['ro_missing'] = 'opened'
except s['Error'] as e:
    res['ro_missing'] = type(e).__name__
res['ro_missing_created'] = os.path.exists(os.path.join(d, 'missing.sqlite'))
# The same URI and arguments the scripts passed: the engine sees the same connection either way.
a = open_h(db_path, read_only=True, timeout=60)
b = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True, timeout=60)
res['same_rows'] = a.execute('SELECT * FROM t').fetchall() == b.execute('SELECT * FROM t').fetchall()
a.close(); b.close()
mem = open_h(':memory:'); mem.execute('CREATE TABLE m(x)'); res['memory'] = mem.execute('SELECT count(*) FROM m').fetchone()[0]
print(json.dumps(res))
`, ADAPTER, dir);
    assert.deepEqual(JSON.parse(out), {
      created: true, read: [[1, 'x']], ro_write: 'OperationalError', row: { a: 1, b: 'x' }, row_is_engine_row: true,
      ro_missing: 'OperationalError', ro_missing_created: false, same_rows: true, memory: 0,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the adapter passes the timeout to the engine, and leaves the engine default when none is given', { skip }, () => {
  const out = py(`
import json, runpy, sqlite3, sys
s = runpy.run_path(sys.argv[1])
seen = []
real = sqlite3.connect
sqlite3.connect = lambda *a, **k: seen.append([list(a), k]) or real(':memory:')
s['open_sqlite_handle']('x.sqlite'); s['open_sqlite_handle']('x.sqlite', timeout=60); s['open_sqlite_handle']('x.sqlite', read_only=True, timeout=60)
print(json.dumps(seen))
`, ADAPTER);
  assert.deepEqual(JSON.parse(out), [
    [['x.sqlite'], {}],
    [['x.sqlite'], { timeout: 60 }],
    [['file:x.sqlite?mode=ro'], { uri: true, timeout: 60 }],
  ]);
});

test('the pipeline scripts load the adapter under python -I and no longer import sqlite3', { skip }, () => {
  const users = [
    'scripts/ingest/proni/build-proni-roots.py',
    'scripts/records/proni/build-proni-d1.py', 'scripts/records/proni/build-proni-d1-parts.py', 'scripts/records/proni/build-proni-ext-d1.py',
    'scripts/records/speeches/build-speeches-db.py', 'scripts/records/speeches/build-speeches-d1-sql.py',
    'scripts/records/library/parse.py', 'scripts/records/library/label.py', 'scripts/records/library/build_db.py', 'scripts/records/library/combine.py',
    'scripts/records/library/build_app_db.py', 'scripts/records/library/d1_sql.py', 'scripts/records/library/export_csv.py', 'scripts/records/library/selftest.py',
  ];
  const importing = new Set(pythonEngineEdges().map((e) => e.file));
  for (const file of users) assert.ok(!importing.has(file), `${file} imports an engine itself`);
  // Loaded as a module (not run): each must bind open_sqlite_handle from the adapter.
  const out = py(`
import json, os, runpy, sys
root = sys.argv[1]
res = {}
for rel in sys.argv[2:]:
    g = runpy.run_path(os.path.join(root, rel), run_name='adapter_check')
    res[rel] = getattr(g['open_sqlite_handle'], '__code__').co_filename.replace(os.sep, '/').endswith('packages/storage/src/sqlite.py')
print(json.dumps(res))
`, ROOT, ...users);
  assert.deepEqual(JSON.parse(out), Object.fromEntries(users.map((u) => [u, true])));
  assert.equal(PYTHON_ENGINES.adapter, 'packages/storage/src/sqlite.py');
});

test('the library pipeline self-test passes through the adapter', { skip }, () => {
  const r = spawnSync('python', ['-I', 'scripts/records/library/selftest.py'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.match(r.stdout, /library pipeline selftest: ok/);
});
