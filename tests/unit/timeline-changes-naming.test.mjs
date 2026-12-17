// Two editions of the electoral divisions drawn from files by different authors name one unit differently:
// the changes panel says so, giving both names and both authors, instead of "renamed" (scripts/build/timeline-changes.py
// find_renames). Phelim Birch (17 Dec 2026) asked about unexplained name changes: Paddy Matthews's
// CORRAUN ACHILL (1911, 1926) is his CORRAUN (1907, 1919, 1931), and the panel said "renamed" each way.
// A different name inside one author's files stays a rename, and so does one in another chain
// (AUTHOR_NAMING_CHAINS: there an author switch often comes with a real renaming, Laoighis -> Laois).
//
//   Run with node --test on this file. Needs python with geopandas (skipped without python).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const REPO = new URL('../..', import.meta.url);

/**
 * Run `body` (Python, `m` the builder's namespace, `cases` the JSON input); the JSON it prints last.
 * @param {import('node:test').TestContext} t
 * @param {string} body
 * @param {unknown} cases
 */
function py(t, body, cases) {
  const code = ['import json, runpy, sys, warnings', "warnings.filterwarnings('ignore')",
    "m = runpy.run_path('scripts/build/timeline-changes.py')", 'cases = json.loads(sys.stdin.buffer.read().decode("utf-8"))', body].join('\n');
  const res = spawnSync(process.env.CIVGRAPH_PYTHON || 'python', ['-c', code], { encoding: 'utf8', cwd: REPO, input: JSON.stringify(cases) });
  if (res.error) {
    t.skip(`no python (${res.error.message})`);
    return null;
  }
  if (res.status !== 0 && /No module named '(geopandas|shapely|pyogrio)'/.test(res.stderr)) {
    t.skip('no geopandas');
    return null;
  }
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout.trim().split('\n').pop() || 'null');
}

// A row of eight square units in each edition; unit 3 is named differently. Each case gives the
// author of each edition's file (pair.sourceAuthors, as Catalogue.pairs() records them).
const COMPARE = `
import os, tempfile, geopandas as gpd
from shapely.geometry import box
STEP = 0.02
def write(names, path):
    rows = [{'NAME': n, 'geometry': box(-8 + i * STEP, 53, -8 + (i + 1) * STEP, 53 + STEP)} for i, n in enumerate(names)]
    gpd.GeoDataFrame(rows, crs='EPSG:4326').to_file(path, driver='GeoJSON')
out = []
with tempfile.TemporaryDirectory() as tmp:
    for k, case in enumerate(cases):
        a, b = os.path.join(tmp, f'{k}a.geojson'), os.path.join(tmp, f'{k}b.geojson')
        write(case['a'], a)
        write(case['b'], b)
        pair = {'id': f'a{k}__b{k}', 'fromMapId': 'a', 'toMapId': 'b', 'fromSources': [(a, 'NAME')], 'toSources': [(b, 'NAME')]}
        if case.get('authorA'):
            pair['sourceAuthors'] = {a: case['authorA'], b: case['authorB']}
        summary, fc = m['compare'](pair)
        out.append({'summary': summary, 'changes': [{k2: c.get(k2) for k2 in ('type', 'text', 'fromSource', 'toSource')} for c in (fc or {}).get('changes', [])],
                    'roles': sorted({f['properties']['role'] for f in (fc or {}).get('features', [])})})
print(json.dumps(out))
`;

const names = (/** @type {string} */ third) => ['U0', 'U1', 'U2', third, 'U4', 'U5', 'U6', 'U7'];

test('compare: one unit named differently in two authors\' files is listed as such, not as a rename', (t) => {
  const got = py(t, COMPARE, [
    { a: names('CORRAUN ACHILL'), b: names('CORRAUN'), authorA: 'Paddy Matthews', authorB: 'Phelim Birch' },
    { a: names('MELLICK'), b: names('MEELICK'), authorA: 'Phelim Birch', authorB: 'Phelim Birch' },
    // No authors recorded: a pair outside AUTHOR_NAMING_CHAINS (Catalogue.pairs() records none there).
    { a: names('LAOIGHIS'), b: names('LAOIS') },
  ]);
  if (!got) return;
  const [twoAuthors, oneAuthor, noAuthors] = got;
  assert.deepEqual(twoAuthors.changes, [{
    type: 'naming',
    text: 'Named CORRAUN ACHILL in the file by Paddy Matthews and CORRAUN in the file by Phelim Birch',
    fromSource: 'Paddy Matthews', toSource: 'Phelim Birch',
  }]);
  assert.equal(twoAuthors.summary.text, '1 unit named differently in the two source files.');
  assert.equal(twoAuthors.summary.named, 1);
  assert.equal(twoAuthors.summary.renamed, undefined);
  assert.deepEqual(twoAuthors.roles, ['renamed'], 'outlined like a rename: no land changed hands');
  assert.deepEqual(oneAuthor.changes.map((/** @type {{ type: string, text: string }} */ c) => [c.type, c.text]), [['renamed', 'MELLICK renamed MEELICK']]);
  assert.equal(oneAuthor.summary.text, '1 rename.');
  assert.deepEqual(noAuthors.changes.map((/** @type {{ type: string }} */ c) => c.type), ['renamed']);
});

test('summary_line counts units named differently apart from renames', (t) => {
  const got = py(t, "print(json.dumps([m['summary_line'](*c) for c in cases]))",
    [[2, 0, 0, 2], [3, 1, 0, 2], [4, 1, 15.5, 1], [2, 1, 15.5, 0]]);
  if (!got) return;
  assert.deepEqual(got, [
    '2 units named differently in the two source files.',
    '3 changes (1 rename; 2 units named differently in the two source files).',
    '4 changes (1 rename; 1 unit named differently in the two source files), 16 ha in all.',
    '2 changes (1 rename), 16 ha in all.',
  ]);
});

test('file_author: a file\'s author is its first credit that is not base data', (t) => {
  const got = py(t, "print(json.dumps([m['file_author'](c) for c in cases]))", [
    ['Phelim Birch', 'Paddy Matthews'],
    // Phelim Birch's 2019 divisions, drawn over Tailte Éireann's.
    ['Tailte Éireann', 'Phelim Birch'],
    ['CSO'],
    // Only base data credited: that is the author.
    ['Tailte Éireann', 'OSM'],
    [],
    null,
  ]);
  if (!got) return;
  assert.deepEqual(got, ['Phelim Birch', 'Phelim Birch', 'CSO', 'Tailte Éireann', null, null]);
});
