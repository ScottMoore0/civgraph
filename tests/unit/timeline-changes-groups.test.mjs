// scripts/build/timeline-changes.py reads a group map (a map made of one map per province) from
// all its children, as the map app draws it. A child layer that names the group as its parentId
// was taken for the whole map, so eds-roi-1946 to eds-roi-1955 were compared on Leinster alone.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const REPO = new URL('../..', import.meta.url);

/** @param {import('node:test').TestContext} t @param {unknown} setup */
function sources(t, setup) {
  const code = [
    'import json, runpy, sys, tempfile',
    'from pathlib import Path',
    "m = runpy.run_path('scripts/build/timeline-changes.py')",
    's = json.loads(sys.stdin.read())',
    'root = Path(tempfile.mkdtemp())',
    "for rel in s['held']: (root / rel).parent.mkdir(parents=True, exist_ok=True); (root / rel).write_bytes(b'')",
    "m['Catalogue'].sources_for_map.__globals__['SOURCE_ROOT'] = root",
    "c = m['Catalogue'].__new__(m['Catalogue'])",
    "c.maps = {x['id']: x for x in s['maps']}; c.variants = {}; c.layers = s['layers']; c.layer_lookup = {}; c.file_providers = {}",
    "for l in c.layers:",
    "    for k in (l.get('id'), l.get('sourceMapId')):",
    "        if k and k not in c.layer_lookup: c.layer_lookup[k] = l",
    "print(json.dumps({mid: [r for r, _ in c.sources_for_map(mid)] for mid in s['ask']}))",
  ].join('\n');
  const python = process.env.CIVGRAPH_PYTHON || 'python';
  const res = spawnSync(python, ['-c', code], { encoding: 'utf8', cwd: REPO, input: JSON.stringify(setup) });
  if (res.error) {
    t.skip(`no python (${res.error.message})`);
    return null;
  }
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout.trim().split('\n').pop() || 'null');
}

const layer = (id, sourceMapId, sourceFile, parentId) => ({ id, sourceMapId, sourceFile, parentId, geometryType: 'polygon', labelProperty: 'NAME' });

test('a group map is read from every child, even when one child names it as its parent', (t) => {
  const got = sources(t, {
    maps: [
      { id: 'group', variants: [{ id: 'group-a' }, { id: 'group-b' }] },
      { id: 'single' },
    ],
    layers: [
      layer('group-a-alias', 'group-a', 'a.fgb', 'group'),
      layer('group-b-alias', 'group-b', 'b.fgb', null),
      layer('single-vector', 'single', 's.fgb', null),
    ],
    held: ['a.fgb', 'b.fgb', 's.fgb'],
    ask: ['group', 'single'],
  });
  if (!got) return;
  assert.deepEqual(got, { group: ['a.fgb', 'b.fgb'], single: ['s.fgb'] });
});
