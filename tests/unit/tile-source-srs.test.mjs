// The coordinate system the tile builders read a source file in (packages/maps-pipeline/src/tiles/source-srs.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceSrsOptions } from '@civgraph/maps-pipeline/tiles/source-srs.mjs';

test('a river water quality file is read by its own coordinates, not by its name', () => {
  assert.deepEqual(sourceSrsOptions('wq-rwq-ph', () => [-8.127, 54.055, -5.501, 55.237]), ['-a_srs', 'EPSG:4326']);
  assert.deepEqual(sourceSrsOptions('wq-rwq-ammonia', () => [191784, 312710, 361647, 444454]), ['-a_srs', 'EPSG:29903']);
  assert.throws(() => sourceSrsOptions('wq-rwq-ph', () => null), /not known/);
});

test('a listed file in degrees is told so; any other file is read as it declares, without opening it', () => {
  const never = () => { throw new Error('not read'); };
  assert.deepEqual(sourceSrsOptions('historic-ringfort-cashel', never), ['-a_srs', 'EPSG:4326']);
  assert.deepEqual(sourceSrsOptions('wards-2012', never), []);
});
