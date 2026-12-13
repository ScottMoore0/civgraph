/**
 * What an election's colours on the map mean, as the election manager's legendModel() gives it. The
 * party strip draws it (party-strip-view.mjs); the boundary maps and statistics have their own line
 * under the map (map-key.mjs, statistic-strip.mjs).
 */
import { MAP_COLOURS } from './colours.mjs';

/**
 * A party (or candidate) row of an election's key: its colour, the abbreviation in the swatch, the
 * full name beside it and how many areas it colours.
 * @typedef {{ colour: string, abbreviation: string, name: string, count: number, party?: string }} LegendItem
 */
/**
 * A swatch that is not a party: hatching ('hatch'), the neutral fill ('neutral'), seats split
 * evenly ('split'), a tie for most seats in stripes of the tied parties' `colours` ('stripes'), or
 * a plain line of text ('note').
 * @typedef {{ kind: string, text: string, count?: number, colours?: string[] }} LegendKeyNote
 */
/**
 * What an election's colours on the map mean (the election manager's legendModel()).
 * @typedef {object} LegendModel
 * @property {string} title the styling mode's name ("Winner", "Turnout")
 * @property {string} [heading] the heading in full, when the model words it itself
 * @property {string} [unit] 'council', 'area' or 'constituency': what is coloured
 * @property {string} [election] the election's display title
 * @property {LegendItem[]} items
 * @property {{ low: string, high: string, gradient: string } | null} ramp a numeric mode's scale
 * @property {LegendKeyNote[]} [keyNotes]
 * @property {boolean} seats one dot per seat is drawn
 * @property {boolean} [bars] vote-share bars are drawn
 * @property {{ label: string, model: LegendModel }[]} [members] a grouped entry's elections, each
 *   keyed as its own areas are coloured (packages/map/src/election-groups.mjs)
 */
/**
 * The ink that reads on a swatch of the given colour.
 * @param {unknown} hex
 */
export function legendInk(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return MAP_COLOURS.inkDark;
  // The pattern has one group, which matched.
  const n = parseInt(/** @type {string} */ (m[1]), 16);
  const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return lum > 0.55 ? MAP_COLOURS.inkDark : MAP_COLOURS.inkLight;
}
