/**
 * The boundary maps' key, a line of the strip under the map (owner, 9 Dec 2026; a box over the map
 * before): each map's outline and name, editions of one series under its name once, and the maps
 * with approximate stretches, whose note opens over the map (approximateNotesHtml). Pure.
 */
import { escapeHtml } from '../../../core/src/html.js';
import { MAP_COLOURS } from './colours.mjs';

/** One band of a map shaded in bands ("55–59 dB"). @typedef {{ label: string, colour: string }} KeyBand */
/** @typedef {{ id: string, name: string, colour: string, role: string | null, bands?: KeyBand[] }} KeyLayer */
/** @typedef {{ name: string, colour: string, note: string }} ApproximateKey */
/** What the line shows: the maps it names (none when there is nothing to tell apart) and the approximate ones. @typedef {{ layers: KeyLayer[], approximate: ApproximateKey[] }} MapKey */

/** @param {unknown} value */
const esc = (value) => escapeHtml(String(value ?? ''));

/** A map's name in two, its series and its edition ("Counties", "1922"), with or without the comma; all series where it has no year. @param {string} name @returns {[string, string]} */
const parts = (name) => { const [, series = name, edition = ''] = /^(.+?),? ((?:\d{1,2} [A-Z][a-z]+ )?[12]\d{3}\b.*)$/.exec(name) || []; return [series, edition]; };

/** The series two or more maps are all editions of, or ''. @param {KeyLayer[]} layers */
export const sharedSeries = (layers) => {
  const [first, ...rest] = layers.map((layer) => parts(layer.name));
  return first && rest.length && [first, ...rest].every(([series, edition]) => edition && series === first[0]) ? first[0] : '';
};

/** The two editions' styles in words, for a title and a screen reader (updateEditionRoles). @param {KeyLayer} layer */
export const editionWords = (layer) => (layer.role === 'older' ? '(older edition, grey dashed)' : layer.role === 'newer' ? '(newer edition)' : '');

/** A map's outline as it is drawn. @param {KeyLayer} layer */
export const mapSwatchHtml = (layer) => `<i class="test2-map-legend__swatch test2-map-legend__swatch--line${layer.role === 'older' ? ' test2-map-legend__swatch--older' : ''}" style="border-color:${esc(layer.role === 'older' ? MAP_COLOURS.olderEdition : layer.colour)}" aria-hidden="true"></i>`;

/** The bands a map is shaded in, after its name. @param {KeyLayer} layer */
const bandsHtml = (layer) => (layer.bands || []).map((band) => `<span class="map-key__map"><i class="test2-map-legend__swatch map-key__band" style="background:${esc(band.colour)}" aria-hidden="true"></i><span>${esc(band.label)}</span></span>`).join('');

/** @param {MapKey} key @returns {string} '' with nothing to key */
export function mapKeyHtml({ layers, approximate }) {
  if (!layers.length && !approximate.length) return '';
  /** @type {Map<string, KeyLayer[]>} */
  const series = new Map();
  for (const layer of layers) { const [name] = parts(layer.name); series.set(name, [...(series.get(name) || []), layer]); }
  const groups = [...series.values()].flatMap((group) => (sharedSeries(group) ? [group] : group.map((layer) => [layer])));
  return `<div class="map-key" role="group" aria-label="Boundary maps" tabindex="0">`
    + groups.map((group) => {
      const name = sharedSeries(group);
      return `<span class="map-key__series">${name ? `<b>${esc(name)}</b>` : ''}${group.map((layer) => `<span class="map-key__map" title="${esc(`${layer.name} ${editionWords(layer)}`.trim())}">${mapSwatchHtml(layer)}<span>${esc(name ? parts(layer.name)[1] : layer.name)}</span>${layer.role ? ` <span class="visually-hidden">${editionWords(layer)}</span>` : ''}</span>${bandsHtml(layer)}`).join('')}</span>`;
    }).join('')
    + (approximate.length ? `<button type="button" class="map-key__map" data-approximate-legend aria-haspopup="dialog">${approximate.map((entry) => `<i class="test2-map-legend__swatch test2-map-legend__swatch--line test2-map-legend__swatch--approx" style="border-color:${esc(entry.colour)}" aria-hidden="true"></i>`).join('')}<span>Approximate boundary</span></button>` : '')
    + '</div>';
}

/** What is approximate on each map, over the map. @param {ApproximateKey[]} approximate */
export const approximateNotesHtml = (approximate) => `<h2 class="test2-statistic-key__name">Approximate boundary</h2>${approximate.map((entry) => `<p>${approximate.length > 1 ? `<b>${esc(entry.name)}</b>: ` : ''}${esc(entry.note)}</p>`).join('')}`;
