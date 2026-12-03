/**
 * A cleaned person name in its parts: title, first, middle, last and suffix (owner decision O5,
 * 28 Nov 2026). Verbatim names (as on the ballot paper or in the source: a candidacy's
 * `nameAsPrinted`) keep their titles and are never parsed or changed; this reads the cleaned name
 * a candidacy is shown under, so a table can sort by surname or set "Major" apart from "James".
 *
 * Where a part cannot be told, it is left out rather than guessed: a single word is a surname; an
 * Irish patronymic prefix (Mac, Mc, O', Ó, Ní, Nic, Uí, Ua, de, Fitz…) stays with the surname, and a
 * leading "de"/"van"/"von" joins it; a name in "Surname, First" form is turned round. Pure.
 */
import { splitGenerationalSuffix } from './name-suffixes.mjs';

/** Titles and ranks found in front of a name in the sources (compared without full stops, any case). */
const TITLES = new Set([
  'mr', 'mrs', 'miss', 'ms', 'dr', 'prof', 'professor', 'rev', 'revd', 'reverend', 'very rev', 'rt hon', 'right hon', 'hon',
  'sir', 'dame', 'lady', 'lord', 'major', 'maj', 'captain', 'capt', 'colonel', 'col', 'lt col', 'lieutenant colonel',
  'lieutenant', 'lt', 'general', 'gen', 'brigadier', 'commandant', 'comdt', 'admiral', 'commander', 'cdr', 'sergeant', 'sgt',
  'alderman', 'ald', 'councillor', 'cllr', 'senator', 'canon', 'father', 'fr', 'monsignor', 'msgr', 'the o', 'count', 'countess',
]);
/** Honours after a name that are not part of it (generations: packages/core/src/name-suffixes.mjs). */
const HONOURS = new Set(['kc', 'qc', 'jp', 'mp', 'td', 'mla', 'mbe', 'obe', 'cbe', 'kbe']);
/**
 * Titles a shown name keeps (Elections plan 2.12): a woman's title, since the initials on file
 * may be her husband's ("Mrs. J. Glasgow"), and the styles that are the name itself (a peer, "The
 * O'Conor Don", a papal count).
 */
const KEPT_TITLES = new Set(['mrs', 'miss', 'ms', 'lady', 'lord', 'the o', 'count', 'countess']);
/** Words that belong to the surname that follows them. */
const SURNAME_PREFIXES = new Set(['mac', 'mc', "o'", 'ó', 'o', 'ní', 'ni', 'nic', 'uí', 'ui', 'ua', 'mag', 'de', 'di', 'da', 'van', 'von', 'le', 'la', 'fitz', 'st', 'st.']);

/**
 * The one shape of a candidacy's name parts. `suffix` is a generation only ("Jnr", "Snr", "III": name-suffixes.mjs);
 * `honours` holds post-nominals ("K.C.", "J.P.").
 * @typedef {{ title?: string, first?: string, middle?: string, last?: string, suffix?: string, honours?: string }} NameParts
 */

/** The parts in their order. */
const PART_KEYS = /** @type {const} */ (['title', 'first', 'middle', 'last', 'suffix', 'honours']);

/**
 * Parts as another reader gives them, every part a string ('' where there is none), in the one
 * shape: empty parts left out, nothing at all without a surname (a part that cannot be told is
 * left out, as personNameParts leaves it).
 * @param {Partial<Record<keyof NameParts, string>> | null | undefined} parts
 * @returns {NameParts}
 */
export function compactNameParts(parts) {
  /** @type {NameParts} */
  const out = {};
  if (!String(parts?.last || '').trim()) return out;
  for (const key of PART_KEYS) {
    const value = String(parts?.[key] || '').trim();
    if (value) out[key] = value;
  }
  return out;
}

/** @param {string} word */
const bare = (word) => word.toLowerCase().replace(/\./g, '').replace(/,$/, '');

/**
 * @param {unknown} value  a cleaned person name ("Major James Myles", "Ó Briain, Seán")
 * @returns {NameParts}
 */
export function personNameParts(value) {
  let text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return {};
  // A generation at the end ("Ian Paisley Jr", "Connolly, John, Junior", "(Sr.)"), as its own part.
  const generation = splitGenerationalSuffix(text);
  text = generation.text;
  // "Surname, First Middle" (a list's order) reads as "First Middle Surname".
  const comma = /^([^,]+),\s*([^,]+)$/.exec(text);
  if (comma && !HONOURS.has(bare(/** @type {string} */ (comma[2])))) text = `${comma[2]} ${comma[1]}`;
  const words = text.split(' ');
  /** @type {NameParts} */
  const out = {};
  /** @type {string[]} */
  const titles = [];
  while (words.length > 1) {
    const two = words.length > 2 ? bare(`${words[0]} ${words[1]}`) : '';
    if (two && TITLES.has(two)) { titles.push(/** @type {string} */ (words.shift()), /** @type {string} */ (words.shift())); continue; }
    if (TITLES.has(bare(/** @type {string} */ (words[0])))) { titles.push(/** @type {string} */ (words.shift())); continue; }
    break;
  }
  if (titles.length) out.title = titles.join(' ');
  /** @type {string[]} */
  const honours = [];
  while (words.length > 1 && HONOURS.has(bare(/** @type {string} */ (words[words.length - 1])))) honours.unshift(/** @type {string} */ (words.pop()).replace(/,$/, ''));
  if (generation.suffix) out.suffix = generation.suffix;
  if (honours.length) out.honours = honours.join(' ');
  if (words.length && /,$/.test(/** @type {string} */ (words[words.length - 1]))) words[words.length - 1] = /** @type {string} */ (words[words.length - 1]).replace(/,$/, '');
  if (!words.length) return out;
  // The surname: the last word, with any prefixes before it.
  let at = words.length - 1;
  while (at > 1 && SURNAME_PREFIXES.has(bare(/** @type {string} */ (words[at - 1])))) at -= 1;
  if (words.length === 1) { out.last = /** @type {string} */ (words[0]); return out; }
  if (at === 0) at = 1;
  out.last = words.slice(at).join(' ');
  out.first = /** @type {string} */ (words[0]);
  if (at > 1) out.middle = words.slice(1, at).join(' ');
  return out;
}

/**
 * The name a candidacy is shown under (Elections plan 2.12, 29 Nov 2026): its name without the
 * honorifics and ranks in front of it ("Major", "Sir", "Captain", "Rev.", "Dr", "Mr", "Alderman"),
 * which stay in the name as printed and in its parts' title. Kept as they are: a title with no
 * forename or initial after it ("Dr Ryan" would read as a bare surname), a woman's title, and the
 * styles that are the name itself (KEPT_TITLES). Only the leading titles are ever taken off; the
 * rest of the name is unchanged.
 * @param {unknown} value
 * @returns {string}
 */
export function nameWithoutTitles(value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  const words = text.split(' ');
  let at = 0;
  while (words.length - at > 2) {
    const two = words.length - at > 3 ? bare(`${words[at]} ${words[at + 1]}`) : '';
    if (two && TITLES.has(two) && !KEPT_TITLES.has(two)) { at += 2; continue; }
    const one = bare(/** @type {string} */ (words[at]));
    if (TITLES.has(one) && !KEPT_TITLES.has(one)) { at += 1; continue; }
    break;
  }
  if (!at) return text;
  // The rest must still be a forename or initial and a surname, not a surname and its suffix.
  const rest = words.slice(at);
  const named = splitGenerationalSuffix(rest.join(' ')).text.split(' ').filter((word) => word && !HONOURS.has(bare(word)));
  return named.length >= 2 && !/,$/.test(/** @type {string} */ (rest[0])) ? rest.join(' ') : text;
}
