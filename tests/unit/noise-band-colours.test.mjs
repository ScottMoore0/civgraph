// The noise maps' decibel bands are shades of one colour, and the key names them (owner, 26 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inShades, isNoiseLayer } from '../../scripts/build/noise-band-colours.mjs';
import { mapKeyHtml } from '@civgraph/map/views/map-key.mjs';

const ramp = JSON.parse(readFileSync('data/registries/colours.json', 'utf8')).palettes.ramps.colours.noiseBands.values;
const layers = JSON.parse(readFileSync('render/metadata/maps-test.json', 'utf8')).layers.filter(isNoiseLayer);
const index = new Map(JSON.parse(readFileSync('render/metadata/maps-test-index.json', 'utf8')).layers.map((/** @type {{ id: string }} */ l) => [l.id, l]));

/** Relative luminance, for the contrast of neighbouring shades. @param {string} hex */
const light = (hex) => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

test('every noise map is in the ramp\'s shades, on the map, in its legend and in its key', () => {
  assert.ok(layers.length >= 3);
  for (const layer of layers) {
    assert.deepEqual(layer, inShades(layer, ramp), `${layer.id}: run node scripts/build/noise-band-colours.mjs`);
    assert.deepEqual(index.get(layer.id).style, layer.style, `${layer.id}: the layer index is stale`);
  }
});

test('the shades darken with the noise, each told from the next', () => {
  for (let i = 1; i < ramp.length; i += 1) assert.ok((light(ramp[i - 1]) + 0.05) / (light(ramp[i]) + 0.05) > 1.35, `${ramp[i - 1]} and ${ramp[i]}`);
});

test('the key gives each band its shade and label', () => {
  const [layer] = layers;
  const html = mapKeyHtml({ layers: [{ id: 'n', name: 'Major Rail', colour: '#9E0142', role: null, bands: layer.style.key }], approximate: [] });
  assert.equal(html.match(/map-key__band/g)?.length, ramp.length);
  assert.match(html, /background:#FCC8D0" aria-hidden="true"><\/i><span>50–54 dB</);
  assert.match(html, /background:#630026" aria-hidden="true"><\/i><span>75 dB and above</);
});
