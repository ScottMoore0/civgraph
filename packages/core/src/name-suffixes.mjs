/**
 * Generational suffixes on a person's name (owner decision of 29 Nov 2026): "jun.", ", Senr.", "(Jr.)", "Jnr",
 * "the younger", "II", "III". The name as printed keeps the suffix exactly as printed; the cleaned parts carry it as
 * a part of its own, written "Jnr" or "Snr" (a junior or senior form, "the younger" or "the elder") or, for a
 * numbered generation, as printed ("II", "III"). Person matching never joins two records whose suffixes differ.
 *
 * Read with care, because a suffix can look like a name:
 * - "Senior" and "Junior" written out with a capital are surnames when they simply end the name ("James Senior");
 *   they are suffixes only after a comma or in brackets ("George Elliott, Junior", "Thomas Montague (Junior)"),
 *   or in lower case ("George Elliott senior");
 * - a roman numeral is read only without a full stop and only after a written-out word ("John Smith III"); "V." and
 *   a lone "V" after a comma ("Jones, V") are initials;
 * - "Sen" and "Jun" without a stop are read only after a comma or in brackets ("Amartya Sen" is a surname).
 * Pure.
 */

/** The forms of a junior and of a senior, compared in lower case without a final full stop. */
const JUNIOR = new Set(['jun', 'junr', 'jnr', 'jr', 'junior']);
const SENIOR = new Set(['sen', 'senr', 'snr', 'sr', 'senior']);
const ROMAN = /^(II|III|IV|V|VI|VII|VIII|IX|X)$/;
const YOUNGER = /^the (younger|elder)$/i;

/**
 * The suffix one token stands for, or ''.
 * @param {string} token  the token as printed ("jun.", "Senr", "(Jr.)", "III", "the younger")
 * @param {{ setApart?: boolean }} [where]  setApart: after a comma or in brackets
 * @returns {string}  "Jnr", "Snr", a roman numeral as printed, or ''
 */
export function generationOf(token, where = {}) {
  const t = String(token || '').trim().replace(/^\((.*)\)$/, '$1').trim();
  if (!t) return '';
  const younger = YOUNGER.exec(t);
  if (younger) return /** @type {string} */ (younger[1]).toLowerCase() === 'younger' ? 'Jnr' : 'Snr';
  if (ROMAN.test(t)) return t;
  const bare = t.toLowerCase().replace(/\.$/, '');
  const junior = JUNIOR.has(bare);
  if (!junior && !SENIOR.has(bare)) return '';
  if (!where.setApart) {
    // Words of their own when they simply end a name: "Amartya Sen", "James Senior".
    if ((bare === 'jun' || bare === 'sen') && !t.endsWith('.')) return '';
    if ((bare === 'junior' || bare === 'senior') && /^[A-Z]/.test(t)) return '';
  }
  return junior ? 'Jnr' : 'Snr';
}

/**
 * A name with its generational suffix set apart: "James M'Corry, jun." -> { text: "James M'Corry", suffix: "Jnr",
 * form: ", jun." }. The suffix is read at the end only: after a comma (the last comma item), in brackets, as the last
 * word, or "the younger"/"the elder". Nothing else of the name changes.
 * @param {string} name
 * @returns {{ text: string, suffix: string, form: string }}
 */
export function splitGenerationalSuffix(name) {
  const text = String(name ?? '').replace(/\s+/g, ' ').trim();
  const none = { text, suffix: '', form: '' };
  if (!text) return none;
  // "(jun.)", "(Sr.)", "(Junior)"
  const paren = /\s*,?\s*\(([^()]+)\)$/.exec(text);
  if (paren) {
    const s = generationOf(/** @type {string} */ (paren[1]), { setApart: true });
    if (s) return { text: text.slice(0, paren.index).replace(/,\s*$/, '').trim(), suffix: s, form: paren[0].trim() };
  }
  // ", jun." / ", Junior" / ", the younger" (the last comma item)
  const comma = /,\s*([^,]+)$/.exec(text);
  if (comma) {
    const item = /** @type {string} */ (comma[1]).trim();
    // a lone capital after a comma is an initial ("Jones, V"), not a numeral
    if (!/^[A-Z]$/.test(item)) {
      const s = generationOf(item, { setApart: true });
      if (s) return { text: text.slice(0, comma.index).trim(), suffix: s, form: comma[0].trim() };
    }
  }
  // "John Smith the younger"
  const younger = /\s+(the (?:younger|elder))$/i.exec(text);
  if (younger) {
    const before = text.slice(0, younger.index).trim();
    if (before.split(' ').length >= 2) return { text: before, suffix: generationOf(/** @type {string} */ (younger[1])), form: /** @type {string} */ (younger[1]) };
  }
  // the last word: "Ian Paisley Jr", "Hewitt Bridgeman Snr.", "John Smith III"
  const words = text.split(' ');
  if (words.length >= 3 || (words.length === 2 && !ROMAN.test(/** @type {string} */ (words[1])))) {
    const last = /** @type {string} */ (words[words.length - 1]);
    const before = /** @type {string} */ (words[words.length - 2]);
    // a numeral only after a written-out word, never after an initial ("John V" is a name, "J. V" too)
    if (ROMAN.test(last) && (words.length < 3 || !/^[A-Z][a-zà-ÿ'’-]+$/.test(before))) return none;
    const s = generationOf(last);
    if (s) return { text: words.slice(0, -1).join(' ').replace(/,$/, ''), suffix: s, form: last };
  }
  return none;
}

/**
 * Whether two suffixes mark two generations: both given and different ("Jnr" and "Snr"; "II" and "III").
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export function suffixesConflict(a, b) {
  return Boolean(a) && Boolean(b) && a !== b;
}

/**
 * The generation a name as printed carries, read past what follows it in the print: a party or note in brackets
 * ("George Wright, jun. (U.)", "S. Moore (sen.) (retiring)") and post-nominals ("John Blakney, Senr., J.P.").
 * A list's order ("Montague, jun., Thomas") and a vote count left at the end ("Michael Bradley Jr. 116") are read
 * too. For a candidacy whose cleaned name lost the suffix the print shows; '' where there is none.
 * @param {string} printed
 * @returns {string}
 */
export function printedGeneration(printed) {
  let text = String(printed ?? '').replace(/\s+/g, ' ').trim().replace(/\s+\d+$/, '');
  // A list's order puts the suffix after the surname: "Montague, jun., Thomas", "Connolly (Junior), John".
  const listed = /^[^,()]+(?:,\s*([^,()]+)|\s*\(([^()]+)\))\s*,\s*[^,]+$/.exec(text);
  if (listed) {
    const g = generationOf(/** @type {string} */ (listed[1] || listed[2]), { setApart: true });
    if (g) return g;
  }
  for (let i = 0; i < 6 && text; i += 1) {
    const g = splitGenerationalSuffix(text);
    if (g.suffix) return g.suffix;
    const paren = /\s*\([^()]*\)$/.exec(text);
    const honour = /,\s*(?:[A-Z][A-Za-z]{0,3}\.){1,4}$/.exec(text);
    const cut = paren || honour;
    if (!cut) return '';
    text = text.slice(0, cut.index).trim();
  }
  return '';
}

/**
 * One candidacy as the generation check reads it.
 * @typedef {{ personId: number, suffix: string, place: string, year: number, name: string, nameAsPrinted?: string, key?: string }} GenerationRow
 * @typedef {{ personId: number, generations: string[], why: string, rows: GenerationRow[] }} GenerationMix
 */

/**
 * The person records that mix two generations: two different suffixes ("Jnr" and "Snr"), or a suffixed name and a
 * plain one in the same seat ("place": a council or body with its ward or constituency). The person matching never
 * joins such records (merge_person_ids.py); a record listed here was joined before that rule, or by hand.
 * @param {Iterable<GenerationRow>} rows
 * @returns {GenerationMix[]}  ordered by person id
 */
export function generationMixes(rows) {
  /** @type {Map<number, GenerationRow[]>} */
  const byPerson = new Map();
  for (const r of rows) {
    const list = byPerson.get(r.personId) || [];
    list.push(r);
    byPerson.set(r.personId, list);
  }
  /** @type {GenerationMix[]} */
  const out = [];
  for (const [personId, list] of [...byPerson].sort((a, b) => a[0] - b[0])) {
    const generations = [...new Set(list.map((r) => r.suffix).filter(Boolean))].sort();
    if (!generations.length) continue;
    let why = '';
    if (generations.length > 1) why = `two generations (${generations.join(' and ')})`;
    else {
      const seats = new Set(list.filter((r) => r.suffix).map((r) => r.place));
      const plain = list.find((r) => !r.suffix && seats.has(r.place));
      if (plain) why = `a ${generations[0]} and a plain name in the same seat (${plain.place})`;
    }
    if (why) out.push({ personId, generations, why, rows: [...list].sort((a, b) => a.year - b.year || a.place.localeCompare(b.place)) });
  }
  return out;
}
