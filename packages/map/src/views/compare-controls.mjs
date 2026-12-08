/**
 * The compare controls in the strip under the map (owner, 8 Dec 2026): flip, fade and end, beside two
 * statistics' keys or in a line of their own. Pure.
 */
import { escapeHtml } from '../../../core/src/html.js';
import { strokeIconSvg } from './icons.mjs';

/**
 * Two maps compared, the second over the first.
 * @typedef {object} Comparison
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

/** The slider's place is set by the app, not here: the markup stays the same while it is dragged. @param {Comparison} pair */
export const compareControlsHtml = ({ aLabel, bLabel, aShort, bShort }) => `<button type="button" data-compare-flip aria-label="Flip between the two maps" title="Flip">${strokeIconSvg(SWAP, 'compare-controls__icon')}</button>`
  + `<span class="compare-controls__name" title="${esc(aLabel)}" aria-hidden="true">${esc(aShort)}</span>`
  + `<input type="range" min="0" max="100" step="1" data-compare-fade aria-label="Fade from ${esc(aLabel)} to ${esc(bLabel)}" title="${esc(aLabel)} to ${esc(bLabel)}">`
  + `<span class="compare-controls__name" title="${esc(bLabel)}" aria-hidden="true">${esc(bShort)}</span>`
  + `<button type="button" data-compare-end aria-label="End the comparison" title="End">${strokeIconSvg(CROSS, 'compare-controls__icon')}</button>`;
