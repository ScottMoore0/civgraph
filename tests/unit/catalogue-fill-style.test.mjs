// Every boundary map in the catalogue is drawn in one style: an outline, with no fill of its own
// (Phelim Birch, 27 Nov 2026: "All maps should have the same default style"). Statistics and
// elections fill areas themselves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (/** @type {string} */ path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));

test('no polygon map sets a fill', () => {
  const geometry = new Map(read('render/metadata/maps-test.json').layers
    .map((/** @type {{ id: string, sourceMapId?: string, geometryType?: string }} */ l) => [l.sourceMapId || l.id, l.geometryType]));
  const filled = read('data/database/maps.json').maps
    .filter((/** @type {{ id: string, style?: { fillOpacity?: number } }} */ m) => geometry.get(m.id) === 'polygon' && Number(m.style?.fillOpacity) > 0)
    .map((/** @type {{ id: string }} */ m) => m.id);
  assert.deepEqual(filled, []);
});
