/**
 * Chambers in the Elections app: the shelf colour each body of the elections belongs to, and the
 * small chamber glyph that marks it. Colours are data: the election shelves' palette in the
 * registries' colours.json (catalogue.electionShelves), never a token.
 */
import { electionShelfColours } from '../../../pkg/registries/src/browser/colour-palettes.mjs';

/** The brand navy token used where a body has no shelf of its own. */
const FALLBACK = 'var(--color-primary)';

/** @type {[RegExp, string][]} */
const SHELF_PATTERNS = [
  [/^dail-/, 'dail'],
  [/^seanad-/, 'seanad'],
  [/^house-of-commons-of-the-united-kingdom$|^irish-house-of-commons$/, 'westminster'],
  [/^(northern-ireland-assembly|northern-ireland-constitutional-convention|northern-ireland-forum-for-political-dialogue|parliament-of-northern-ireland)$/, 'ni-devolved'],
  [/^(european-parliament|ireland-european)$/, 'european'],
  [/referendum|recall/, 'referendum'],
  [/^ireland-president$/, 'presidential'],
  // arch-ok R6: slug-pattern fragments mapped to the local election shelf, not a registry list of council bodies
  [/council|borough|district|commissioners|corporation|guardians|^local-government$|^ireland-local$|^udaras|^limerick-mayor$/, 'irish-local']
];

/**
 * The election-shelf id a body's slug belongs to (dail, seanad, westminster, ni-devolved,
 * ni-local, irish-local, pre-partition-local, european, referendum, presidential), or ''.
 * @param {string | null | undefined} slug
 * @returns {string}
 */
export function chamberShelf(slug) {
  const s = String(slug || '').toLowerCase();
  for (const [pattern, shelf] of SHELF_PATTERNS) if (pattern.test(s)) return shelf;
  return '';
}

/**
 * The chamber's colour for a body slug, from the election shelves palette.
 * @param {string | null | undefined} slug
 * @returns {string}
 */
export function chamberColour(slug) {
  const shelf = chamberShelf(slug);
  return /** @type {Record<string, string>} */ (electionShelfColours)[shelf] || FALLBACK;
}
