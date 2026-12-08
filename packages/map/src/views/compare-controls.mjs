/**
 * The compare controls in the strip under the map (owner, 8 Dec 2026): flip, fade and end, beside two
 * statistics' keys or in a line of their own. Pure.
 */
import { escapeHtml } from '../../../core/src/html.js';
import { strokeIconSvg } from './icons.mjs';
import { editionWords, mapSwatchHtml, sharedSeries } from './map-key.mjs';

/**
 * Two maps compared, the second over the first.
 * @typedef {object} Comparison
 * @property {string} a the first map's id
 * @property {string} b
 * @property {string} aLabel
 * @property {string} bLabel
 * @property {string} aShort the words that tell them apart
 * @property {string} bShort
 * @property {number} value 0 for the first alone, 100 for the second in full
 * @property {boolean} focus the slider takes the focus when drawn
 * @property {(value: number) => void} fade
 * @property {() => void} end
 */

const SWAP = '<path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/>';
const CROSS = '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>';
/** @param {unknown} value */
const esc = (value) => escapeHtml(String(value ?? ''));

/**
 * The slider's place is set by the app, not here: the markup stays the same while it is dragged.
 * @param {Comparison} pair @param {import('./map-key.mjs').KeyLayer[]} [layers] the boundary maps keyed: the two compared have their outlines here
 */
export function compareControlsHtml({ a, b, aLabel, bLabel, aShort, bShort }, layers = []) {
  const keyed = [a, b].flatMap((id) => layers.find((layer) => layer.id === id) || []);
  const series = keyed.length === 2 ? sharedSeries(keyed) : '';
  /** @param {string} id @param {string} label @param {string} short */
  const name = (id, label, short) => {
    const layer = keyed.find((x) => x.id === id);
    return `<span class="compare-controls__name" title="${esc(`${label} ${layer ? editionWords(layer) : ''}`.trim())}" aria-hidden="true">${layer ? mapSwatchHtml(layer) : ''}${esc(short)}</span>`;
  };
  return (series ? `<b class="compare-controls__series">${esc(series)}</b>` : '')
    + `<button type="button" data-compare-flip aria-label="Flip between the two maps" title="Flip">${strokeIconSvg(SWAP, 'compare-controls__icon')}</button>`
    + name(a, aLabel, aShort)
    + `<input type="range" min="0" max="100" step="1" data-compare-fade aria-label="Fade from ${esc(aLabel)} to ${esc(bLabel)}" title="${esc(aLabel)} to ${esc(bLabel)}">`
    + name(b, bLabel, bShort)
    + `<button type="button" data-compare-end aria-label="End the comparison" title="End">${strokeIconSvg(CROSS, 'compare-controls__icon')}</button>`;
}
