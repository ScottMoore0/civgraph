// A label-point file is built from the source the layer's tiles are drawn from
// (packages/maps-pipeline/src/tiles/label-points.mjs, label-data.mjs labelPointSourcePaths).
// The map draws a tile area's name at the point with that area's id, so a file built from another
// source can put a name on the wrong area: Counties of Ireland wrote Armagh over Kildare
// (8 Dec 2026), and fourteen Leinster ED maps kept the names of the source their 23 Nov tiles
// replaced (12 Dec 2026).
//
//   node --test label-point-sources.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SITE, repoPath } from '@civgraph/config/node';
import { labelPointSourcePaths } from '@civgraph/maps-pipeline/label-data.mjs';

const ORIGIN = SITE.dataOrigin;

test('a layer reads its own source first, then its map\'s published FlatGeobuf in the mirror', () => {
  assert.deepEqual(labelPointSourcePaths({ sourceFile: '/sources/x.fgb' },
    `${ORIGIN}/data/maps/baronies-parishes/X.fgb`, ORIGIN), ['sources/x.fgb', 'data/maps/baronies-parishes/X.fgb']);
  assert.deepEqual(labelPointSourcePaths({}, `${ORIGIN}/data/maps/a/b.fgb`, `${ORIGIN}/`), ['data/maps/a/b.fgb']);
  assert.deepEqual(labelPointSourcePaths({ sourceFile: 'a.fgb' }, 'https://elsewhere.example/b.fgb', ORIGIN), ['a.fgb']);
  assert.deepEqual(labelPointSourcePaths({ sourceFile: null }, '', ORIGIN), []);
});

test('every label-point file on record was built from a source its layer reads now', () => {
  /** @type {{ layers: Array<{ id: string, sourceMapId?: string, sourceFile?: string, labelPointsUrl?: string }> }} */
  const metadata = JSON.parse(readFileSync(repoPath('layerMetadata'), 'utf8'));
  /** @type {{ layers: Record<string, { source?: string }> }} */
  const record = JSON.parse(readFileSync(repoPath('data/database/label-points.json'), 'utf8'));
  /** @type {{ maps: Array<{ id?: string, files?: { fgb?: string } }> }} */
  const catalogue = JSON.parse(readFileSync(repoPath('mapsCatalogue'), 'utf8'));
  const fgb = new Map(catalogue.maps.map((map) => [String(map.id), String(map.files?.fgb || '')]));
  const byId = new Map(metadata.layers.map((layer) => [layer.id, layer]));
  const wrong = [];
  let checked = 0;
  for (const [id, built] of Object.entries(record.layers)) {
    const layer = byId.get(id);
    if (!layer?.labelPointsUrl || !built.source) continue;
    checked += 1;
    const paths = labelPointSourcePaths(layer, fgb.get(String(layer.sourceMapId || '')) || '', ORIGIN);
    if (!paths.includes(built.source)) wrong.push(`${id}: built from ${built.source}, the layer reads ${paths.join(' or ') || 'nothing'}`);
  }
  assert.ok(checked > 0, 'no label-point file on record names its source');
  assert.deepEqual(wrong, [], 'build these again with a new --version (label-points.mjs)');
});
