/**
 * The environmental noise maps' decibel bands in shades of one colour (owner, 26 Dec 2026, from Phelim
 * Birch's notes: a rainbow of bands read as six different things): each `env-noise-*` layer of
 * render/metadata/maps-test.json takes the registry's `noiseBands` ramp (data/registries/colours.json),
 * quietest to loudest, for its fill, its legend and the map's key (`style.key`). Run it after adding a
 * noise map, then the layer index (build-test2-metadata-shards.mjs).
 *
 *   node scripts/build/noise-band-colours.mjs [--check]
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { writeStableGeneratedJson } from '../lib/stable-generated-json.mjs';

const RENDER = 'render/metadata/maps-test.json';
/** The fill's opacity: enough for neighbouring shades to be told apart over the base map. */
const OPACITY = 0.75;

/** @typedef {{ value: number, label: string, color: string }} Band */
/** @typedef {{ id: string, style: Record<string, unknown>, legend?: { property: string, items: Band[] } }} NoiseLayer */

/** @param {unknown} layer @returns {layer is NoiseLayer & { legend: { property: string, items: Band[] } }} */
export const isNoiseLayer = (layer) => String(/** @type {{ id?: unknown }} */ (layer).id).startsWith('env-noise-') && Boolean(/** @type {NoiseLayer} */ (layer).legend?.items);

/**
 * A noise layer in the ramp's shades.
 * @template {NoiseLayer & { legend: { property: string, items: Band[] } }} L
 * @param {L} layer @param {readonly string[]} ramp quietest to loudest
 * @returns {L}
 */
export function inShades(layer, ramp) {
  const { property, items } = layer.legend;
  if (items.length !== ramp.length) throw new Error(`${layer.id} has ${items.length} bands and the ramp ${ramp.length} shades`);
  // The colour of a band the map does not name, as it was.
  const other = /** @type {unknown[]} */ (layer.style['fillColorExpression']).at(-1);
  const shade = (/** @type {number} */ i) => /** @type {string} */ (ramp[i]);
  return {
    ...layer,
    style: {
      ...layer.style,
      fillColor: shade(Math.floor(ramp.length / 2)),
      fillOpacity: OPACITY,
      fillColorExpression: ['match', ['to-number', ['get', property], 0], ...items.flatMap((band, i) => [band.value, shade(i)]), other],
      // Along a road the bands are narrow: outlined in the map's colour they would all look alike.
      outlineAsFill: true,
      key: items.map((band, i) => ({ label: band.label, colour: shade(i) })),
    },
    legend: { ...layer.legend, items: items.map((band, i) => ({ ...band, color: shade(i) })) },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { ramps } = JSON.parse(readFileSync('data/registries/colours.json', 'utf8')).palettes;
  const doc = JSON.parse(readFileSync(RENDER, 'utf8'));
  const layers = doc.layers.map((/** @type {unknown} */ l) => (isNoiseLayer(l) ? inShades(l, ramps.colours.noiseBands.values) : l));
  const changed = layers.filter((/** @type {unknown} */ l, /** @type {number} */ i) => l !== doc.layers[i] && JSON.stringify(l) !== JSON.stringify(doc.layers[i])).map((/** @type {NoiseLayer} */ l) => l.id);
  if (process.argv.includes('--check')) {
    if (changed.length) { console.error(`FAIL: not in the noise ramp's shades: ${changed.join(', ')}. Run node scripts/build/noise-band-colours.mjs`); process.exit(1); }
    console.log('OK: every noise map is in the noise ramp\'s shades');
  } else {
    if (changed.length) writeStableGeneratedJson(RENDER, { ...doc, layers });
    console.log(`${changed.length} noise layer(s) changed`);
  }
}
