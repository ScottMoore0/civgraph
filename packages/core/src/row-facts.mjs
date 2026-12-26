// @ts-check
/**
 * What a catalogue row is, as a short table with, where it needs one, a sentence or a quotation from the
 * publisher (owner, 26 Dec 2026). The rows are data/catalogue/row-facts.json; the labels, the same on
 * every row, are keyed in data/i18n/strings/app.txt (R10). A row is on the site only once the owner has
 * approved it as it stands (data/owner-wording.json, place row-facts:<row>): approvedRowFacts. Pure.
 */

/** The fields' labels (keys catalogue.row_fact.* of data/i18n/strings/app.txt). */
export const ROW_FACT_TEXT = Object.freeze({
  number: 'Number',
  includes: 'Includes',
  basedOn: 'Based on',
  position: 'Position',
  classes: 'Classes',
  years: 'Years',
  roads: 'Roads',
  madeBy: 'Made by',
  usedFor: 'Used for',
  law: 'Law',
  strategy: 'Strategy',
  runBy: 'Run by',
  consentFrom: 'Consent from',
  flyingHeight: 'Flying height',
  lineSpacing: 'Line spacing',
});

/** @typedef {keyof typeof ROW_FACT_TEXT} RowFactField */
/** @typedef {{ text: string, source: string, url: string }} RowQuote the publisher's own words, whose they are and the page they are on */
/** @typedef {{ sentence?: string, sentenceSource?: string[], by?: string, quote?: RowQuote, facts: { field: RowFactField, value: string, source: string[] }[] }} RowFactsRecord a row of row-facts.json */
/** @typedef {{ text: string[], by?: string, quote?: RowQuote, facts: [RowFactField, string][] }} RowFactsShown what the catalogue carries of it (a row's `about`) */

/**
 * A row's whole wording as one text, for the sign-off register: the sentence or quotation, then "Label: value" each.
 * @param {RowFactsRecord | undefined} row
 */
export function rowFactsText(row) {
  if (!row) return null;
  return [
    row.sentence && (row.by ? `${row.sentence} (Description: ${row.by})` : row.sentence),
    row.quote && `“${row.quote.text}” (${row.quote.source}, ${row.quote.url})`,
    ...row.facts.map(({ field, value }) => `${ROW_FACT_TEXT[field] || field}: ${value}`),
  ].filter(Boolean).join(' · ');
}

/** What the site shows of a row. @param {RowFactsRecord} row @returns {RowFactsShown} */
export const rowFactsShown = (row) => ({
  text: row.sentence ? [row.sentence] : [],
  ...(row.by ? { by: row.by } : {}),
  ...(row.quote ? { quote: row.quote } : {}),
  facts: row.facts.map(({ field, value }) => [field, value]),
});

/**
 * The rows the owner has approved as they stand, as the site shows them. A draft, or a row changed since
 * he approved it, is left out.
 * @param {{ rows: Record<string, RowFactsRecord> }} doc data/catalogue/row-facts.json
 * @param {Pick<import('./owner-wording.mjs').WordingRegister, 'items'>} register data/owner-wording.json
 * @returns {Record<string, RowFactsShown>}
 */
export function approvedRowFacts(doc, register) {
  const approved = new Map(register.items.filter((item) => item.status === 'approved').flatMap((item) => item.at.map((place) => [place, item.approved?.text])));
  return Object.fromEntries(Object.entries(doc.rows).filter(([id, row]) => approved.get(`row-facts:${id}`) === rowFactsText(row)).map(([id, row]) => [id, rowFactsShown(row)]));
}

/**
 * The quotation with its credit, then the facts as a list; '' for a row with neither.
 * @param {{ quote?: RowQuote | undefined, facts?: [RowFactField, string][] | undefined }} about
 * @param {(s: unknown) => string} esc
 */
export function rowFactsHtml({ quote, facts }, esc) {
  const said = quote ? `<blockquote class="cn-about__quote"><p>“${esc(quote.text)}”</p><cite><a href="${esc(quote.url)}" target="_blank" rel="noopener">${esc(quote.source)}</a></cite></blockquote>` : '';
  const list = facts?.length ? `<dl class="cn-facts">${facts.map(([field, value]) => `<dt>${esc(ROW_FACT_TEXT[field] || field)}</dt><dd>${esc(value)}</dd>`).join('')}</dl>` : '';
  return said + list;
}
