/**
 * "Religion of borough voters, 1832–84" (/elections/voters-religion/; owner approval of 23 Dec
 * 2026, item 4; stream w64-elections): the figures K. T. Hoppen prints, in
 * voters/boroughs-religion.json, set out for the page's chart and tables. The words are keyed in
 * data/i18n/strings/elections.txt (R10). Pure: unit test elections-app-voters-religion.test.mjs.
 */

/** The page's fixed words (keys elections.voters_religion.*). */
export const VOTERS_RELIGION_TEXT = Object.freeze({
  title: 'Religion of borough voters, 1832–84',
  // Owner, 24 Dec 2026 (the structured-labels table, 50-52, 55): the table's heading, his sources as a field, a second figure in its cell.
  known: 'Irish boroughs with a known figure',
  hoppenSources: 'Hoppen’s sources',
  sourcesList: 'voters’ lists, newspapers, letters and party reports',
  inText: '{share} ({text} in his text)',
  chart: 'Protestant share of borough electors',
  row: '{borough}, {year}',
  rowApprox: '{borough}, {year} (about)',
  about: 'about {share}',
  borough: 'Borough',
  year: 'Year',
  voters: 'Protestant share of electors',
  people: 'Protestant share of the people',
  approx: 'Approximate',
  yes: 'yes',
  page: 'Page',
  byDenomination: 'Boroughs with a figure for other denominations',
  denomination: 'Denomination',
  share: 'Share of electors',
  catholic: 'Catholic',
  presbyterian: 'Presbyterian',
  episcopalian: 'Episcopalian (Church of Ireland)',
  aboutFigures: 'About these figures',
  noteElectors: 'In every borough where both shares are known, Protestants had a larger share of the vote than of the population. Hoppen puts this down to their numbers in the towns, their wealth and the freemen’s votes.',
  source: 'Source: {author}, {title} ({publisher}, {year}), pp. 36–7, 268–9, 290, 318 and 487.',
});

/** Hoppen's own words, each with its page: what his population column is (its heading and footnote), and the registers. */
export const HOPPEN_QUOTES = Object.freeze({
  people: '“Protestant population at nearest Census”, “Available only from 1861” (p. 37)',
  registers: '“Voters died or emigrated, yet their names remained on the registers” (p. 5)',
});

/**
 * @typedef {{ borough: string, area: string, year: number, protestant: number, approx?: boolean, population?: number, page: string, inText?: number }} BoroughRow
 * @typedef {{ borough: string, area: string, year: number, page: string, shares: Partial<Record<'catholic' | 'presbyterian' | 'episcopalian', number>> }} DenominationRow
 * @typedef {{ schemaVersion: number, source: { author: string, title: string, publisher: string, year: number }, boroughs: BoroughRow[], denominations: DenominationRow[] }} VotersReligion
 */

/** The body whose constituencies the boroughs were (the area page's ?body=). */
export const BODY = 'house-of-commons-of-the-united-kingdom';

/** A borough's page: every contest held under its name. @param {string} area */
export const boroughUrl = (area) => `/elections/area/${encodeURIComponent(area)}/?body=${encodeURIComponent(BODY)}`;

/** A share as he prints it: one decimal place, or a whole number for an approximate one. @param {BoroughRow} row */
export const shareDigits = (row) => (row.approx ? 0 : 1);

/**
 * The boroughs in the order the page draws them: by year, then name.
 * @param {VotersReligion} data
 * @returns {BoroughRow[]}
 */
export const boroughRows = (data) => [...data.boroughs].sort((a, b) => a.year - b.year || (a.borough < b.borough ? -1 : a.borough > b.borough ? 1 : 0));

/**
 * One row a denomination of the boroughs that have more than the Protestant share.
 * @param {VotersReligion} data
 * @returns {Array<{ borough: string, area: string, year: number, page: string, denomination: 'catholic' | 'presbyterian' | 'episcopalian', share: number }>}
 */
export function denominationRows(data) {
  return data.denominations.flatMap((d) => /** @type {const} */ (['catholic', 'presbyterian', 'episcopalian'])
    .flatMap((denomination) => {
      const share = d.shares[denomination];
      return share === undefined ? [] : [{ borough: d.borough, area: d.area, year: d.year, page: d.page, denomination, share }];
    }));
}
