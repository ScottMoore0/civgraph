/**
 * The offices of a council that have a page in Browse (owner's approval of 23 Dec 2026, w64-yearbooks): its
 * mayor or chairman, their deputy, its chief executive and its committees, through the council-offices slice
 * (packages/registries/src/council-offices.mjs), shown on the council's control page
 * (/elections/control/?council=<id>). Pure: shapes the slice into the two tables; views/council-offices.js
 * draws them. Unit test elections-app-council-offices.test.mjs.
 */

/**
 * @typedef {import('../../../pkg/registries/src/browser/council-offices-facts.mjs').CouncilOffice} CouncilOffice
 * @typedef {{ name: string, href: string, records: number, years: string }} OfficeRow
 */

/** The words of the tables (each a line of data/i18n/strings/elections.txt, R10). */
export const OFFICES_TEXT = Object.freeze({
  heading: 'Council offices in Browse',
  posts: 'Posts',
  committees: 'Committees',
  office: 'Office',
  committee: 'Committee',
  records: 'Records',
  years: 'Years',
});

/**
 * A council's posts and committees, each a row linked to its Browse page. A committee is named without
 * the council, whose page this is.
 * @param {readonly CouncilOffice[] | undefined} offices  the slice's for the council
 * @returns {{ posts: OfficeRow[], committees: OfficeRow[] }}
 */
export function councilOfficeRows(offices) {
  /** @type {(o: CouncilOffice, name: string) => OfficeRow} */
  const row = (o, name) => ({ name, href: `/browse/offices/${encodeURIComponent(o.id)}`, records: o.records, years: o.first === o.last ? String(o.first) : `${o.first}–${o.last}` });
  const all = offices || [];
  return {
    posts: all.filter((o) => o.kind !== 'council-committee').map((o) => row(o, o.name)),
    committees: all.filter((o) => o.kind === 'council-committee').map((o) => row(o, o.name.replace(/ \([^()]*\)$/, ''))),
  };
}
