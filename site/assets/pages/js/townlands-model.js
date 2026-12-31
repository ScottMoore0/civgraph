/**
 * The Townlands page (site/pages/townlands.html), its figures and its address: pure, no DOM.
 *
 * A townland's key is tl-<county>-<id>: the id of the county's townland map (OBJECTID in the Republic,
 * TOWNLAND_ID in Northern Ireland), as the elections place lookup has it. Its figures are one row in each
 * of the county's tables, data/census/derived/townland-tables-8/<county>-people.csv, -houses.csv, -land.csv and -about.csv
 * (scripts/ingest/census/history_townlands.py), fetched when the county is chosen.
 */

/** @typedef {Record<string, string>} Row one townland's line of a table, by column */
/** @typedef {{ url: string, title: string }} Book */
/** @typedef {{ name: string, map: string, books: Record<string, Book> }} County */

export const YEARS = [1841, 1851, 1861, 1871, 1881, 1891, 1901, 1911];
export const BOOKS = [1851, 1891, 1901, 1911];
export const TABLES = ['people', 'houses', 'land', 'about'];

/** The page's keyed phrase (pages.townlands.other_county of data/i18n/strings/pages.txt). */
export const TOWNLAND_TEXT = Object.freeze({
  otherCounty: '{book} (County {county})',
});
const KEY = /^tl-([a-z]+)-(\d+)$/;

/** @param {string} county @param {string} id */
export const townlandKey = (county, id) => `tl-${county}-${id}`;

/** @param {unknown} key @returns {{ county: string, id: string } | null} */
export function readTownlandKey(key) {
  const m = KEY.exec(String(key ?? ''));
  return m ? { county: /** @type {string} */ (m[1]), id: /** @type {string} */ (m[2]) } : null;
}

/**
 * The page's state from its address: a townland (?t=), or a county and what was typed.
 * @param {string} search
 * @returns {{ county: string, id: string, q: string }}
 */
export function readState(search) {
  const params = new URLSearchParams(search);
  const key = readTownlandKey(params.get('t'));
  if (key) return { ...key, q: '' };
  const county = String(params.get('county') || '').toLowerCase();
  return { county: /^[a-z]+$/.test(county) ? county : '', id: '', q: String(params.get('q') || '').slice(0, 60) };
}

/** @param {{ county: string, id: string, q: string }} state */
export function stateSearch({ county, id, q }) {
  const params = new URLSearchParams();
  if (county && id) params.set('t', townlandKey(county, id));
  else {
    if (county) params.set('county', county);
    if (q) params.set('q', q);
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** A name folded for matching. @param {string} name */
export const foldName = (name) => name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * The townlands whose names begin with what was typed, then those that hold it. A place the map draws twice, or in pieces, is listed once.
 * @param {Row[]} rows @param {string} q
 * @returns {Row[]}
 */
export function findTownlands(rows, q) {
  const wanted = foldName(q);
  const places = rows.filter((row) => !row['Same_ground_as'] && !row['Part_of']);
  if (!wanted) return places;
  const begin = [];
  const hold = [];
  for (const row of places) {
    const name = foldName(row['Geography'] || '');
    if (name.startsWith(wanted)) begin.push(row);
    else if (name.includes(wanted)) hold.push(row);
  }
  return [...begin, ...hold];
}

/** The number in a cell, or null where the cell is empty. @param {Row | undefined} row @param {string} column */
export function cell(row, column) {
  const text = row?.[column];
  if (text === undefined || text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

/** The years a table's Unclear cell names. @param {Row | undefined} row */
const unclearYears = (row) => new Set(String(row?.['Unclear'] || '').split(' ').filter(Boolean).map(Number));

/**
 * The people and houses of a townland, a line a census. `unclear` marks a figure no check confirms.
 * @param {Row | undefined} people @param {Row | undefined} houses @param {Row | undefined} about males and females
 */
export function censusLines(people, houses, about) {
  const doubtfulPeople = unclearYears(people);
  const doubtfulHouses = unclearYears(houses);
  return YEARS.map((year) => ({
    year,
    persons: { value: cell(people, `Population_${year}`), unclear: doubtfulPeople.has(year) },
    males: { value: cell(about, `Males_${year}`), unclear: doubtfulPeople.has(year) },
    females: { value: cell(about, `Females_${year}`), unclear: doubtfulPeople.has(year) },
    houses: { value: cell(houses, `Houses_${year}`), unclear: doubtfulHouses.has(year) },
    inhabited: { value: cell(houses, `Inhabited_${year}`), unclear: doubtfulHouses.has(year) },
    perHouse: cell(houses, `People_per_house_${year}`)
  })).filter((line) => line.persons.value !== null || line.houses.value !== null);
}

/** A townland's area and valuation, a line a book. @param {Row | undefined} land */
export function landLines(land) {
  const doubtful = String(land?.['Unclear'] || '').split(', ');
  return BOOKS.map((year) => ({
    year,
    acres: { value: cell(land, `Acres_${year}`), unclear: doubtful.includes(`area ${year}`) },
    pounds: { value: cell(land, `Valuation_${year}`), unclear: doubtful.includes(`valuation ${year}`) },
    perAcre: cell(land, `Pounds_per_acre_${year}`)
  })).filter((line) => line.acres.value !== null || line.pounds.value !== null);
}

/** How the population changed between two censuses: null where a figure is missing or unclear, or fewer than ten people began it.
 * @param {Row | undefined} people @param {number} from @param {number} to */
export const change = (people, from, to) => cell(people, `Change_${from}_${to}_pct`);

/**
 * The books and pages a townland's figures are on: "1891:12+13", or "1891@galway:12" where the county boundary has moved
 * and the townland is in the other county's book, or "1891b:266" where it was read in a second copy of the book or is in the second of its two files.
 * @param {Row | undefined} row @param {County} county @param {Record<string, County>} [counties]
 * @returns {Array<{ book: string, title: string, pages: Array<{ page: string, url: string }> }>}
 */
export function sourcePages(row, county, counties = {}) {
  return String(row?.['Pages'] || '').split(' ').filter(Boolean).map((part) => {
    const [printed = '', pages = ''] = part.split(':');
    const [copy = '', other = ''] = printed.split('@');
    const book = copy.replace(/b$/, '');
    const source = (other ? counties[other] : county)?.books[copy];
    return {
      book: other ? TOWNLAND_TEXT.otherCounty.replace('{book}', book).replace('{county}', counties[other]?.name || other) : book, title: source?.title || '',
      pages: pages.split('+').map((page) => ({ page, url: source?.url ? `${source.url}#page=${page}` : '' }))
    };
  });
}

/** The figures of the years two books print differently, one a book: the table has "1861: 8 in the 1891 book, 7 in the 1881 book".
 * @param {Row | undefined} row @returns {Array<{ year: string, book: string, people: number }>} */
export function bookDifferences(row) {
  return String(row?.['Books_differ'] || '').split('; ').filter(Boolean).flatMap((part) => {
    const at = part.indexOf(': ');
    return [...part.slice(at + 2).matchAll(/([\d,]+) in the (\d{4}) book/g)].map(([, people = '', book = '']) => ({ year: part.slice(0, at), book, people: Number(people.replace(/,/g, '')) }));
  });
}
