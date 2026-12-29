/**
 * Where a person's dates of birth and death come from, said as the person pages say it (owner,
 * 28 Nov 2026): "Date of birth: Houses of the Oireachtas Members Database (via Wikidata)", not
 * "Born and died: Wikidata" for someone who is alive.
 *
 * A date taken from Wikidata carries the reference Wikidata gives for that statement (a work it
 * was stated in, a reference URL), read by scripts/ingest/facts/fetch-wikidata-life-references.mjs
 * into data/facts/wikidata-life-references.json. A statement whose only reference is
 * "imported from Wikimedia project" says so ("Wikidata, imported from English Wikipedia"), and one
 * with none says that too. A date from anywhere else (History of Parliament, a reference book, a
 * register) keeps its own source text.
 *
 * Pure, and imports only the escaping: the Browse build (build-browse-indexes.mjs), the map app's
 * person page, Browse and the server-rendered person page all read it.
 */
import { aroundLink } from './format.js';
import { escapeHtml } from './html.js';

/** A work a date is cited to, linked where Wikidata gives a URL or an identifier. @typedef {{ title: string, url?: string }} LifeDateWork */
/**
 * A Wikidata date's citation: the works Wikidata's references name (at most two), else the project
 * it was imported from, else nothing (`unreferenced`). `wikidata` links the statement.
 * @typedef {{ works?: LifeDateWork[], importedFrom?: string, importUrl?: string, unreferenced?: boolean, wikidata?: string }} LifeDateCitation
 */
/**
 * One reference of a Wikidata statement as the references file stores it: `statedIn` (P248) or
 * `importedFrom` (P143) an item id, `property` the external-id property the URL was made from,
 * `url` a reference URL (P854), an identifier's link or the import's URL (P4656).
 * @typedef {{ statedIn?: string, importedFrom?: string, property?: string, url?: string }} WikidataReference
 */
/** @typedef {{ references?: WikidataReference[] }} WikidataStatement */
/**
 * The part of a source's text that opens its page, and the page's address.
 * @typedef {{ text: string, url: string }} LifeSourceLink
 */
/**
 * The fields of a person record the notes read.
 * @typedef {{ born?: string | null, died?: string | null, bornSource?: string | null, diedSource?: string | null,
 *   bornSourceLink?: LifeSourceLink | null, diedSourceLink?: LifeSourceLink | null,
 *   bornCitation?: LifeDateCitation | null, diedCitation?: LifeDateCitation | null }} LifeDateRecord
 */
/** One line of the notes. @typedef {{ label: string, text: string, citation: LifeDateCitation | null, sourceLink?: LifeSourceLink | null }} LifeDateNote */

/** The labels, by which dates the line covers. */
export const LIFE_DATE_LABELS = Object.freeze({
  born: 'Date of birth',
  died: 'Date of death',
  both: 'Date of birth and date of death'
});

const MAX_WORKS = 2;

/** @param {string | undefined} url */
const hostOf = (url) => {
  try { return new URL(String(url)).hostname.replace(/^www\./, ''); } catch { return ''; }
};

/**
 * A reference's rank for showing: a named work with a link first, then a named work, then a
 * bare identifier or URL.
 * @param {WikidataReference} ref
 */
const rank = (ref) => (ref.statedIn ? (ref.url ? 0 : 1) : 2);

/**
 * The citation of a Wikidata date from its statement's stored references. `labels` names the
 * items and properties they hold (English labels, from the same file).
 * @param {WikidataStatement | null | undefined} statement
 * @param {Readonly<Record<string, string>>} labels
 * @param {string} [wikidataUrl] the statement's page on Wikidata
 * @returns {LifeDateCitation | null}
 */
export function wikidataLifeCitation(statement, labels, wikidataUrl) {
  if (!statement) return null;
  const refs = statement.references || [];
  const wikidata = wikidataUrl ? { wikidata: wikidataUrl } : {};
  /** @type {LifeDateWork[]} */
  const works = [];
  const seen = new Set();
  const cited = refs.map((ref, at) => ({ ref, at })).filter(({ ref }) => !ref.importedFrom && (ref.statedIn || ref.url))
    .sort((a, b) => rank(a.ref) - rank(b.ref) || a.at - b.at);
  for (const { ref } of cited) {
    const title = (ref.statedIn && labels[ref.statedIn])
      || (ref.property && String(labels[ref.property] || '').replace(/\s+ID$/i, ''))
      || hostOf(ref.url);
    if (!title || seen.has(title.toLowerCase())) {
      // The same work twice: the first with a link is kept, a later link fills a bare one.
      const earlier = works.find((work) => work.title.toLowerCase() === String(title).toLowerCase());
      if (earlier && !earlier.url && ref.url) earlier.url = ref.url;
      continue;
    }
    seen.add(title.toLowerCase());
    works.push(ref.url ? { title, url: ref.url } : { title });
    if (works.length >= MAX_WORKS) break;
  }
  if (works.length) return { works, ...wikidata };
  const imported = refs.find((ref) => ref.importedFrom);
  if (imported) {
    return {
      importedFrom: (imported.importedFrom && labels[imported.importedFrom]) || 'a Wikimedia project',
      ...(imported.url ? { importUrl: imported.url } : {}),
      ...wikidata
    };
  }
  return { unreferenced: true, ...wikidata };
}

/**
 * A citation as text: "Encyclopædia Britannica Online (via Wikidata)", "Wikidata, imported from
 * English Wikipedia", "Wikidata (no reference given)".
 * @param {LifeDateCitation} citation
 * @returns {string}
 */
export function lifeCitationText(citation) {
  if (citation.works?.length) return `${citation.works.map((work) => work.title).join('; ')} (via Wikidata)`;
  if (citation.importedFrom) return `Wikidata, imported from ${citation.importedFrom}`;
  return 'Wikidata (no reference given)';
}

/**
 * The lines that say where a record's dates come from: one line for both dates when they share a
 * source ("Date of birth and date of death: ..."), else a line for each date the record has. A
 * date with no source, or a source with no date, has no line.
 * @param {LifeDateRecord | null | undefined} record
 * @returns {LifeDateNote[]}
 */
export function lifeDateNotes(record) {
  if (!record) return [];
  /** @param {'born' | 'died'} field @returns {{ text: string, citation: LifeDateCitation | null, sourceLink?: LifeSourceLink } | null} */
  const source = (field) => {
    if (!record[field]) return null;
    const citation = record[field === 'born' ? 'bornCitation' : 'diedCitation'] || null;
    const text = citation ? lifeCitationText(citation) : String(record[field === 'born' ? 'bornSource' : 'diedSource'] || '').trim();
    const sourceLink = citation ? null : record[field === 'born' ? 'bornSourceLink' : 'diedSourceLink'];
    return text ? { text, citation, ...(sourceLink ? { sourceLink } : {}) } : null;
  };
  const born = source('born');
  const died = source('died');
  if (born && died && born.text === died.text) return [{ label: LIFE_DATE_LABELS.both, ...born }];
  return /** @type {LifeDateNote[]} */ ([
    born && { label: LIFE_DATE_LABELS.born, ...born },
    died && { label: LIFE_DATE_LABELS.died, ...died }
  ].filter(Boolean));
}

/** @param {string} url @param {string} text */
const link = (url, text) => `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)}</a>`;

/**
 * A note's source as HTML, its works and Wikidata linked; a source that is text is escaped.
 * @param {LifeDateNote} note
 * @returns {string}
 */
export function lifeNoteSourceHtml(note) {
  const citation = note.citation;
  if (!citation) {
    const [before, linked, after] = aroundLink(note.text, note.sourceLink?.text);
    return linked && note.sourceLink ? `${escapeHtml(before)}${link(note.sourceLink.url, linked)}${escapeHtml(after)}` : escapeHtml(note.text);
  }
  const wikidata = citation.wikidata ? link(citation.wikidata, 'Wikidata') : 'Wikidata';
  if (citation.works?.length) {
    return `${citation.works.map((work) => (work.url ? link(work.url, work.title) : escapeHtml(work.title))).join('; ')} (via ${wikidata})`;
  }
  if (citation.importedFrom) {
    return `${wikidata}, imported from ${citation.importUrl ? link(citation.importUrl, citation.importedFrom) : escapeHtml(citation.importedFrom)}`;
  }
  return `${wikidata} (no reference given)`;
}

/**
 * A note as one line of HTML: "Date of birth: <source>."
 * @param {LifeDateNote} note
 * @returns {string}
 */
export function lifeNoteHtml(note) {
  return `${escapeHtml(note.label)}: ${lifeNoteSourceHtml(note)}.`;
}
