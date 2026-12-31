/**
 * Offices, occupations and family relations from published reference works, filed by Civgraph
 * person id in data/elections/persons/reference-offices.json, reference-occupations.json and
 * reference-relations.json.
 *
 * The works (Henry Boylan's Dictionary of Irish Biography, How Ireland Voted, Nealon's Guides
 * and journal articles) are in copyright: the files hold FACTS ONLY (an office, its years, a
 * relation), each cited to the work and page, never the work's text.
 *
 * Same rule as reference-dates.json: a reference work fills in what Civgraph's better
 * sources do not show and never replaces them. The data files already leave out seats
 * Civgraph's own election results show; here a Commons seat is also dropped when the
 * person has a History of Parliament biography, whose seat list is the better source.
 */

import { formatSpan } from './facts-model.mjs';

const COMMONS = 'House of Commons of the United Kingdom';

/**
 * @typedef {{ title?: string, author?: string, edition?: string, year?: number | string, page?: string | number, entry?: string, doi?: string }} ReferenceSource
 *   (a journal article: `title` is the article's title, journal, volume and issue; `doi` its DOI)
 * @typedef {{ value?: string, start?: string | number, end?: string | number, body?: string, constituency?: string, person?: string | number, source?: ReferenceSource }} ReferenceRow
 *   one row of reference-offices.json (value = the office) or reference-relations.json
 *   (value = the relation, person = the other Civgraph person id)
 * @typedef {{ people?: Record<string, ReferenceRow[] | undefined> }} ReferenceDoc
 */

/**
 * "Henry Boylan, A Dictionary of Irish Biography (3rd edition, 1998), pp. 1–2, s.v. Frank Aiken"
 * @param {ReferenceSource | null | undefined} source
 */
export function referenceCitation(source) {
  if (!source?.title) return '';
  const page = source.page ? String(source.page) : '';
  const pages = page ? (/[-–]/.test(page) ? `pp. ${page.replace('-', '–')}` : `p. ${page}`) : '';
  const work = [source.author, source.title].filter(Boolean).join(', ');
  const edition = [source.edition, source.year].filter(Boolean).join(', ');
  return [`${work}${edition ? ` (${edition})` : ''}`, pages, source.entry ? `s.v. ${source.entry}` : '', source.doi ? `doi:${source.doi}` : '']
    .filter(Boolean).join(', ');
}

/**
 * @param {ReferenceDoc | null | undefined} doc
 * @param {string | number} personId
 * @param {{ hasHop?: boolean }} [options]
 */
export function referenceOffices(doc, personId, { hasHop = false } = {}) {
  const rows = doc?.people?.[personId];
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row) => row?.value && !(hasHop && row.body === COMMONS))
    .map((row) => ({
      office: row.value,
      ...(row.start ? { start: String(row.start) } : {}),
      ...(row.end ? { end: String(row.end) } : {}),
      ...heldSpan(row),
      ...(row.body ? { body: row.body } : {}),
      ...(row.constituency ? { constituency: row.constituency } : {}),
      source: referenceCitation(row.source),
    }));
}

/**
 * The years as the page shows them, where one end is not known: "from 1979", "until 1985", as a
 * tenure's are. Without it an office held since 1979 read as held in 1979.
 * @param {ReferenceRow} row
 * @returns {{ held?: string }}
 */
function heldSpan({ start, end }) {
  return Boolean(start) === Boolean(end) ? {} : { held: formatSpan(start ? String(start) : null, end ? String(end) : null) };
}

/**
 * A person's occupations from reference-occupations.json: the work's short phrase ("Teacher"),
 * each with its citation. A row without a value is skipped.
 * @param {ReferenceDoc | null | undefined} doc
 * @param {string | number} personId
 * @returns {{ occupation: string, source: string }[]}
 */
export function referenceOccupations(doc, personId) {
  const rows = doc?.people?.[personId];
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row) => typeof row?.value === 'string' && row.value.trim())
    .map((row) => ({ occupation: String(row.value).trim(), source: referenceCitation(row.source) }));
}

/**
 * `lookup(id)` returns { title, slug } for a Civgraph person, or null. A link to an id the
 * person index no longer holds (merged or renumbered) is dropped and reported, not shown.
 * @param {ReferenceDoc | null | undefined} doc
 * @param {string | number} personId
 * @param {(id: string) => { title: string, slug: string } | null | undefined} lookup
 * @param {Set<string>} [missing]
 */
export function referenceRelatives(doc, personId, lookup, missing = new Set()) {
  const rows = doc?.people?.[personId];
  if (!Array.isArray(rows)) return [];
  /** @type {{ relation: string | undefined, personId: string, name: string, slug: string, source: string }[]} */
  const out = [];
  for (const row of rows) {
    const other = row?.person ? lookup(String(row.person)) : null;
    if (!other) { missing.add(String(row?.person)); continue; }
    out.push({ relation: row.value, personId: String(row.person), name: other.title, slug: other.slug, source: referenceCitation(row.source) });
  }
  return out;
}

/**
 * A date of birth or death from reference-dates.json (a doc of { sources, people }) with its citation, or null.
 * `sourceLink` is the part of the citation that opens an online work's page, with its address; the address is
 * in the text itself only where no title names the page.
 * @param {{ sources?: Record<string, any>, people?: Record<string, any> } | null | undefined} doc
 * @param {string} personId
 * @param {string} field born or died
 */
export function referenceDate(doc, personId, field) {
  const entry = doc?.people?.[personId];
  // a date another work gives has its own citation in the entry's also (import_reference_dates.py)
  const r = entry?.also?.[field] ? { ...entry, pages: null, ...entry.also[field] } : entry;
  // A living person whose public sources contradict each other completely has the date withheld (owner, 31 Dec 2026).
  if (r?.withheld?.[field]) return { value: null, preferred: true, withheld: true, source: '' };
  const work = r && doc?.sources?.[r.source];
  if (!r?.[field] || !work) return null;
  const page = String(r.pages?.[field] || r.page || '');
  // a journal article's work names its DOI (the journal-person-facts import); an online work
  // without pages (History of Parliament's biographies) names the entry and its address instead
  const linked = !page && work.title && r.entry && r.url ? String(r.url) : null;
  const at = page ? `${r.volume ? `vol. ${r.volume}, ` : ''}${/[-–]/.test(page) ? `pp. ${page.replace('-', '–')}` : `p. ${page}`}` : [r.entry, linked ? null : r.url].filter(Boolean).join(', ');
  const edition = [work.edition, work.year].filter(Boolean).join(', ');
  const book = `${work.title}${edition ? ` (${edition})` : ''}${at ? `, ${at}` : ''}${work.doi ? `, doi:${work.doi}` : ''}`;
  // Elliott & Flackes dates are added only where a second source gives the same date
  // (checkedAgainst); where the book is wrong (bookGives), the second sources are the
  // citation and the book's reading is named beside them.
  const checked = (r.checkedAgainst?.[field] || []).map((/** @type {{ title: string }} */ c) => c.title);
  const cited = r.bookGives?.[field]
    ? `${checked.join('; ')} (${book}, gives ${r.bookGives[field]})`
    : [book, ...checked].join('; ');
  // A date the owner settled against History of Parliament (hopGives, with preferOver) is shown in
  // place of HoP's, and HoP's reading is named beside it (Duigenan: HoP "?1737", owner 12 Dec 2026).
  const overHop = Boolean(r.preferOver?.[field] && r.hopGives?.[field]);
  const source = overHop ? `${cited} (History of Parliament gives ${r.hopGives[field]})` : cited;
  // A date the sources give only roughly (approx: Jackie Cahill's "c. 1963") is shown with "c.";
  // an approx that names a year is the last year of a span (Anne Rabbitte's "c. 1970–73").
  const approxTo = /^\d{4}$/.test(String(r.approx?.[field] ?? '')) ? String(r.approx[field]) : undefined;
  return { value: r[field], preferred: Boolean(r.preferOver?.[field]), overHop, approx: Boolean(r.approx?.[field]), approxTo, source, ...(linked ? { sourceLink: { text: book, url: linked } } : {}) };
}
