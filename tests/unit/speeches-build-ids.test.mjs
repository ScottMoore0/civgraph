// The speech build's rule for Oireachtas speeches the source left without an id (build-speeches-db.py, fill_missing_ids):
// each takes the id of the speech before it in the sitting plus a letter (spk_22a, spk_22b), so it is stable, keeps its
// place and cannot collide with a number the Oireachtas fills in later. The case is the Dail's 10 April 1919 sitting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(ROOT, 'scripts/records/speeches/build-speeches-db.py');
const python = ['python3', 'python'].find((cmd) => spawnSync(cmd, ['-I', '-c', 'pass']).status === 0);

/** Run fill_missing_ids over rows; returns { filled, rows } as the build leaves them. @param {object[]} rows */
function fill(rows) {
  const code = [
    'import importlib.util, json, sys',
    'spec = importlib.util.spec_from_file_location("b", sys.argv[1]); b = importlib.util.module_from_spec(spec)',
    'spec.loader.exec_module(b)',
    'rows = json.loads(sys.argv[2])',
    'for r in rows: r["ord"] = b.order_of(r["speech_id"])',
    'filled = b.fill_missing_ids("dail", rows)',
    'print(json.dumps({"filled": filled, "rows": rows}))',
  ].join('\n');
  const out = spawnSync(/** @type {string} */ (python), ['-I', '-X', 'utf8', '-c', code, SCRIPT, JSON.stringify(rows)], { encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  return JSON.parse(out.stdout);
}

const row = (/** @type {string} */ id, lang = 'en', date = '1919-04-10') => ({ speech_id: `dail/${date}/${id}`, date, lang });

test('a speech with no id takes the one before it plus a letter; the letters run on and restart', { skip: !python && 'no Python here' }, () => {
  const { filled, rows } = fill([
    row('spk_21#ga', 'ga'), row('spk_22'), row('None'),
    row('spk_27#ga', 'ga'), row('spk_27'), row('None'), row('None'), row('None'), row('None'),
    row('spk_28#ga', 'ga'), row('spk_28'), row('None'),
  ]);
  assert.deepEqual(filled, [
    ['dail/1919-04-10/None', 'dail/1919-04-10/spk_22a'],
    ['dail/1919-04-10/None', 'dail/1919-04-10/spk_27a'], ['dail/1919-04-10/None', 'dail/1919-04-10/spk_27b'],
    ['dail/1919-04-10/None', 'dail/1919-04-10/spk_27c'], ['dail/1919-04-10/None', 'dail/1919-04-10/spk_27d'],
    ['dail/1919-04-10/None', 'dail/1919-04-10/spk_28a'],
  ]);
  // a filled speech sorts with its base speech (ord) and after it (suffix); source ids keep theirs and no suffix
  assert.deepEqual(rows.map((/** @type {any} */ r) => [r.ord, r.suffix]),
    [[21, ''], [22, ''], [22, 'a'], [27, ''], [27, ''], [27, 'a'], [27, 'b'], [27, 'c'], [27, 'd'], [28, ''], [28, ''], [28, 'a']]);
});

test('the base is per sitting, an Irish row keeps #ga, and one with nothing before it hangs off spk_0', { skip: !python && 'no Python here' }, () => {
  const { filled } = fill([row('spk_5'), row('None', 'en', '1919-04-11'), row('None', 'ga', '1919-04-11'), row('spk_1', 'en', '1919-04-11')]);
  assert.deepEqual(filled.map((/** @type {string[]} */ f) => f[1]), ['dail/1919-04-11/spk_0a', 'dail/1919-04-11/spk_0b#ga']);
});

test('the same input gives the same ids (stable across rebuilds)', { skip: !python && 'no Python here' }, () => {
  const input = [row('spk_22'), row(''), row('spk_23'), row('None')];
  assert.deepEqual(fill(input).filled, fill(input).filled);
  assert.deepEqual(fill(input).filled.map((/** @type {string[]} */ f) => f[1]), ['dail/1919-04-10/spk_22a', 'dail/1919-04-10/spk_23a']);
});
