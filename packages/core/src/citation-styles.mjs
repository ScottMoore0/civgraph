/**
 * A citation of a Civgraph map or record in several styles, built from the record's own fields:
 * who made it, its title, its year, its address and the day it was read (owner approval, 18 Dec
 * 2026: a Cite button offering citation styles, no written prose). Pure: no I/O, no clock.
 *
 * The styles follow the shape each guide gives an online map or dataset: Plain (Civgraph's own
 * line, as the Cite button copied before), APA 7, MLA 9, Chicago (bibliography), Harvard, BibTeX
 * and RIS. Nothing is invented: a missing year is "n.d." where the style asks for one, and left
 * out where it does not.
 */

/**
 * The fields a citation is made from.
 * @typedef {object} CitationFields
 * @property {string} [who]  whom to credit, as the record credits them ("Phelim Birch, Paddy Matthews"); Civgraph if none
 * @property {string} title  the record's title
 * @property {string | number} [year]  the year (or range, "1984–1993") the record is of; none for no date
 * @property {string} [kind]  what it is, in lower case ("map layer", "map series", "election", "person")
 * @property {string} url  its address on Civgraph
 * @property {string} accessed  the day it was read, YYYY-MM-DD
 */

/** @typedef {{ id: string, label: string, text: string }} Citation */

/** The styles, in the order a menu lists them. */
export const CITATION_STYLES = Object.freeze([
  Object.freeze({ id: 'plain', label: 'Plain' }),
  Object.freeze({ id: 'apa', label: 'APA' }),
  Object.freeze({ id: 'mla', label: 'MLA' }),
  Object.freeze({ id: 'chicago', label: 'Chicago' }),
  Object.freeze({ id: 'harvard', label: 'Harvard' }),
  Object.freeze({ id: 'bibtex', label: 'BibTeX' }),
  Object.freeze({ id: 'ris', label: 'RIS' }),
]);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** The site's short months, as the Plain line has always given the day read ("18 Dec 2026"). */
const SHORT_MONTHS = MONTHS.map((m) => m.slice(0, 3));
/** MLA's abbreviated months (May, June and July are not shortened). */
const MLA_MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];

/** @param {string} iso YYYY-MM-DD */
function dateParts(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) throw new Error(`citation: accessed must be YYYY-MM-DD, not ${JSON.stringify(iso)}`);
  return { y: m[1], mo: Number(m[2]), d: Number(m[3]), iso };
}

/** A capital first letter ("map layer" -> "Map layer"). @param {string} s */
const sentence = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** A sentence's closing full stop, not doubled. @param {string} s */
const stop = (s) => (/[.!?]$/.test(s) ? s : `${s}.`);
/** BibTeX braces kept balanced and its specials escaped. @param {string} s */
const bib = (s) => String(s).replace(/[{}\\]/g, '').replace(/([&%$#_])/g, '\\$1');

/**
 * The names to credit, one per entry, from the record's credit line ("A, B and C" or "A, B").
 * @param {string} who
 */
export function creditNames(who) {
  return String(who || '').split(/,\s*|\s+and\s+|\s*&\s*/).map((s) => s.trim()).filter(Boolean);
}

/**
 * The record cited in every style.
 * @param {CitationFields} f
 * @returns {Citation[]}
 */
export function citations(f) {
  if (!f || !f.title || !f.url) throw new Error('citation: a title and an address are needed');
  const who = String(f.who || '').trim() || 'Civgraph';
  const names = creditNames(who);
  const title = String(f.title).trim();
  const year = f.year === undefined || f.year === null ? '' : String(f.year).trim();
  const kind = String(f.kind || 'map layer').trim();
  const { y, mo, d, iso } = dateParts(f.accessed);
  // A title that already names its year ("Wards 1984") is not given it again in brackets.
  const yearAfterTitle = year && !title.includes(year) ? ` (${year})` : '';
  const text = {
    plain: `${who}. ${title}${yearAfterTitle} [${kind}]. Civgraph, ${f.url} (accessed ${d} ${SHORT_MONTHS[mo - 1]} ${y}).`,
    apa: `${stop(who)} (${year || 'n.d.'}). ${title} [${sentence(kind)}]. Civgraph. ${f.url}`,
    mla: `${stop(who)} “${stop(title)}” Civgraph, ${year ? `${year}, ` : ''}${f.url}. Accessed ${d} ${MLA_MONTHS[mo - 1]} ${y}.`,
    chicago: `${stop(who)} “${stop(title)}” Civgraph${year ? `, ${year}` : ''}. Accessed ${MONTHS[mo - 1]} ${d}, ${y}. ${f.url}.`,
    harvard: `${who} (${year || 'n.d.'}) ${title} [${sentence(kind)}]. Civgraph. Available at: ${f.url} (Accessed: ${d} ${MONTHS[mo - 1]} ${y}).`,
    bibtex: [
      `@misc{${citationKey(names[0] || who, year, title)},`,
      `  author = {${names.map((n) => `{${bib(n)}}`).join(' and ')}},`,
      `  title = {${bib(title)}},`,
      ...(year ? [`  year = {${bib(year)}},`] : []),
      '  publisher = {Civgraph},',
      `  howpublished = {\\url{${f.url}}},`,
      `  note = {${bib(sentence(kind))}. Accessed ${iso}},`,
      '}',
    ].join('\n'),
    ris: [
      `TY  - ${/map/i.test(kind) ? 'MAP' : 'DATA'}`,
      ...names.map((n) => `AU  - ${n}`),
      `TI  - ${title}`,
      ...(year ? [`PY  - ${year.slice(0, 4)}`] : []),
      'PB  - Civgraph',
      `UR  - ${f.url}`,
      `Y2  - ${iso.replace(/-/g, '/')}`,
      'ER  - ',
    ].join('\n'),
  };
  return CITATION_STYLES.map(({ id, label }) => ({ id, label, text: text[/** @type {keyof typeof text} */ (id)] }));
}

/**
 * A BibTeX key: the first name's last word, the year and the title's first word, in ASCII
 * ("Birch1984Wards").
 * @param {string} name @param {string} year @param {string} title
 */
export function citationKey(name, year, title) {
  const ascii = (/** @type {string} */ s) => s.normalize('NFD').replace(/[^A-Za-z0-9]/g, '');
  const last = ascii(String(name).trim().split(/\s+/).pop() || '') || 'Civgraph';
  const word = ascii(String(title).trim().split(/\s+/)[0] || '');
  return `${last}${ascii(String(year).slice(0, 4))}${word}`;
}

/**
 * Today's date where the reader is, as YYYY-MM-DD (the "accessed" field).
 * @param {Date} now
 */
export function accessedOn(now) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
