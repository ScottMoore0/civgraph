/**
 * "Religion of borough voters, 1832–84" (/elections/voters-religion/; owner approval of 23 Dec
 * 2026, item 4; stream w64-elections): the figures K. T. Hoppen prints, in
 * voters/boroughs-religion.json, set out for the page's chart and tables. The words are keyed in
 * data/i18n/strings/elections.txt (R10). Pure: unit test elections-app-voters-religion.test.mjs.
 */

/** The page's fixed words (keys elections.voters_religion.*). */
export const VOTERS_RELIGION_TEXT = Object.freeze({
  title: 'Religion of borough voters, 1832–84',
  lead: 'The share of electors who were Protestant, in the Irish boroughs and years for which K. T. Hoppen gives a figure.',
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
  noteSome: 'These are the only boroughs and years with a figure. They are not a sample of the whole country.',
  noteSources: 'Hoppen took them from voters’ lists, newspapers, letters and party reports, so they are not all equally reliable. “About” marks the ones he gives as approximate.',
  noteElectors: 'Electors were a small part of the people. In every borough where both shares are known, Protestants had a larger share of the vote than of the people. Hoppen puts this down to their numbers in the towns, their wealth and the freemen’s votes.',
  notePeople: 'The share of the people is from the nearest census. He gives it from 1861 only: he says the religious figures published in 1835 cannot be applied to these boroughs.',
  noteSligo: 'For Sligo in 1859 his table has 52.6%, shown here. His text (p. 290) has 52.8%.',
  noteRegister: 'Before 1850 the lists of electors also held people who had died or moved.',
  source: 'Source: {author}, {title} ({publisher}, {year}), pp. 36–7, 268–9, 290, 318 and 487.',
});

/**
 * @typedef {{ borough: string, area: string, year: number, protestant: number, approx?: boolean, population?: number, page: string }} BoroughRow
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
