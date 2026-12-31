// The Poor Law Union layers draw the files their records name (28 Dec 2026): the tile archives are dated,
// hold as many unions as the search index and the labels, and the credit names the line makers and the lists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const byId = new Map(read('data/database/maps.json').maps.map((m) => [m.id, m]));
const layers = read('render/metadata/maps-test.json').layers.filter((l) => /^plu-/.test(l.sourceMapId || '') && !/^plu-18[34]/.test(l.sourceMapId));
const extents = read('data/database/tile-extents.json').archives;
const labels = read('data/database/label-points.json').layers;
const UNIONS = {
  'plu-1851': 163, 'plu-1871': 163, 'plu-1881': 163, 'plu-1885-09-30': 162, 'plu-1886-09-30': 161, 'plu-1891': 160, 'plu-1891-09-30': 159,
  'plu-1901': 159, 'plu-1911': 158, 'plu-1921': 154, 'plu-roi-1921-04-01': 127, 'plu-ni-1921-04-01': 27, 'plu-ni-1924-04-01': 27,
  'plu-parts-1901': 213, 'plu-parts-1911': 212, 'plu-parts-1921': 207,
};

test('all sixteen layers are there, each drawn from the file of its record', () => {
  assert.deepEqual(layers.map((l) => l.sourceMapId).sort(), Object.keys(UNIONS).sort());
  for (const l of layers) {
    const file = byId.get(l.sourceMapId).files.fgb.split('/').pop();
    assert.equal(`${l.sourceDatasetLayer}.fgb`, file, l.id);
    assert.match(l.tileUrl, /-2026-12-2[78]\.pmtiles$/, l.id);
    assert.match(l.labelPointsUrl, /-2026-12-2[78]\.labels\.geojson$/, l.id);
  }
});

test('tiles, labels and search hold the printed number of unions', () => {
  for (const l of layers) {
    const n = UNIONS[l.sourceMapId];
    assert.equal(extents[l.tileUrl.split('/').pop()].count, n, l.id);
    assert.equal(labels[l.id].features, n, l.id);
    const index = read(l.featureIndexUrl.replace(/^\//, ''));
    assert.equal((index.items || index.features || index).length, n, l.id);
  }
});

test('the credit names the makers of the lines and the printed lists, the same on the map and on its layer', () => {
  for (const l of layers) {
    const m = byId.get(l.sourceMapId);
    assert.match(m.sourceCredits[0], /^Boundary lines: (?:Phelim Birch and )?Paddy Matthews \(electoral division maps\)$/, m.id);
    assert.match(m.sourceCredits[1], /^Union lists: Census of (?:Northern )?Ireland/, m.id);
    assert.deepEqual(l.sourceCredits, m.sourceCredits, l.id);
  }
});

test('nothing public says who or what grouped the divisions, or that anyone looked the maps over', () => {
  for (const l of layers) {
    const { noteInFull, ...m } = byId.get(l.sourceMapId);
    assert.ok(noteInFull !== '', m.id);
    assert.doesNotMatch(JSON.stringify([m, l]), /grouped into unions|by hand|manual|\breview(?:ed)?\b|\bby (?:an )?AI\b|proofread|verified by/i, m.id);
  }
});
