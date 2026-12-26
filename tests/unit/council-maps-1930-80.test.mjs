// The Republic's council maps of 1930 to 1980 are drawn from Phelim Birch's files of 25 July 2026, not
// his first ones of May (scripts/ingest/idb-phelim/council_maps_1930_80_sources.py; owner, 26 Dec 2026).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { repoPath } from '@civgraph/config/node';

const YEARS = [1930, 1931, 1941, 1942, 1944, 1950, 1953, 1955, 1957, 1965, 1966, 1977, 1980];
const VERSION = '2026-12-26';
const readJson = (/** @type {string} */ rel) => JSON.parse(readFileSync(repoPath(rel), 'utf8'));
/** @typedef {{ id: string, sourceFile: string, tileUrl: string, labelPointsUrl: string, tilePackage: { sourceSha256: string }, categoricalValues: { ENGLISH: string[] } }} Layer */
/** @type {Layer[]} */
const layers = readJson('render/metadata/maps-test.json').layers;
const accepted = readJson('config/tile-source-differences.json').layers;
const labels = readJson('data/database/label-points.json').layers;
const extents = readJson('data/database/tile-extents.json').archives;

for (const year of YEARS) {
  test(`${year}: tiles, labels and record all come from the dated file`, () => {
    const id = `local-authorities-${year}-vector`;
    const layer = /** @type {Layer} */ (layers.find((l) => l.id === id));
    const source = `render/source-cache/vector-intake/local-authorities-${year}-${VERSION}.fgb`;
    assert.equal(layer.sourceFile, source);
    assert.ok(layer.tileUrl.endsWith(`/${id}-${VERSION}.pmtiles`), layer.tileUrl);
    assert.ok(layer.labelPointsUrl.endsWith(`/${id}-${VERSION}.labels.geojson`), layer.labelPointsUrl);
    assert.equal(layer.tilePackage.sourceSha256, accepted[id].source);
    assert.equal(labels[id].source, source);
    assert.equal(labels[id].sourceSha256, accepted[id].source);
    assert.equal(labels[id].features, 31);
    assert.equal(extents[`${id}-${VERSION}.pmtiles`].count, 31);
    assert.deepEqual(extents[`${id}-${VERSION}.pmtiles`].extent, extents['local-authorities-1927-vector-test.pmtiles'].extent, 'the same outer extent as the maps before');
  });
}

test('the Laois council keeps the census spelling to 1957, until Phelim is asked', () => {
  for (const year of YEARS.filter((y) => y <= 1957)) {
    const names = /** @type {Layer} */ (layers.find((l) => l.id === `local-authorities-${year}-vector`)).categoricalValues.ENGLISH;
    assert.ok(names.includes('LAOIGHIS COUNTY COUNCIL') && !names.includes('LEIX COUNTY COUNCIL'), String(year));
  }
});
