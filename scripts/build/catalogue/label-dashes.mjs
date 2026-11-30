/**
 * The dashes of a map's name as its catalogue row shows it (build-catalogue.mjs editionLabel).
 *
 * A spaced dash ("Electoral Areas - Roscommon") separates parts of a name and becomes a spaced em
 * dash, as does an em or en dash with no spaces ("Habitat Network—Bog"). A hyphen inside a word
 * ("Sub-Districts", "Dún Laoghaire-Rathdown") is left alone, and so is an en dash between two
 * numbers, which is a range: "Population aged 10–19" and "NS-SeC 1–3" stay as they are (until
 * 29 Nov 2026 they read "10 — 19" and "1 — 3").
 */

/**
 * @param {string} name
 * @returns {string}
 */
export function labelDashes(name) {
  return name.replace(/\s+[—–-]\s+|\s*[—–]\s*/g, (dash, at, text) => {
    const range = dash === '–' && /\d/.test(text[at - 1] || '') && /\d/.test(text[at + 1] || '');
    return range ? dash : ' — ';
  });
}
