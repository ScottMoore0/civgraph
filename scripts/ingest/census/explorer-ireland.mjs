/**
 * Ireland's counties in the censuses of 1821 and 1831, for the Census Explorer.
 *
 * Input: explorer/ireland-1821-1831-counties.csv, one row per figure. reading_a was read by eye from the
 * summary pages of the printed abstract; reading_b separately, by machine from the county's own pages where
 * it could (reading_b_from says which), and for five figures by a second look at an enlargement.
 * county_page_prints is set where the county's own page prints another figure than the summary.
 *
 * Printed: 1821, Abstract of answers and returns, HC 1824 (577) xxii; 1831, HC 1833 (634) xxxix.
 */

/**
 * @typedef {{ census: string, page: string, level: string, area: string, province: string, measure: string,
 *   reading_a: string, reading_b: string, reading_b_from: string, county_page_prints: string }} Reading
 * @typedef {{ year: number, area: string, measure: string, used: number, countyPage: number }} PrintedDifference
 * @typedef {{ year: number, areas: string[], measures: string[], pages: string[], differences: PrintedDifference[], csv: string }} CountyTable
 */

/** The measures, in the order the page shows them. @type {Record<string, string>} */
export const MEASURES = {
  persons: 'Persons',
  males: 'Males',
  females: 'Females',
  families: 'Families',
  families_agriculture: 'Families in agriculture',
  families_trade_manufactures_handicraft: 'Families in trade, manufactures and handicraft',
  families_other: 'Other families',
  houses_inhabited: 'Houses inhabited',
  houses_uninhabited: 'Houses uninhabited',
  houses_building: 'Houses being built',
};

/** Columns whose printed provinces do not add up to the printed total for Ireland: census, measure, printed total less the sum. */
const PRINTED_MISCOUNTS = new Map([['1821 houses_inhabited', -4], ['1821 houses_uninhabited', 4]]);

/** @param {string} s */
const cell = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/**
 * One table for a census. Throws if two readings differ, a figure is missing, or a printed total is missed.
 * @param {Reading[]} readings @param {number} year @returns {CountyTable}
 */
export function countyTable(readings, year) {
  const rows = readings.filter((r) => Number(r.census) === year);
  const areas = [...new Set(rows.map((r) => r.area))];
  const measures = Object.keys(MEASURES).filter((m) => rows.some((r) => r.measure === m));
  /** @type {Map<string, Reading>} */
  const by = new Map();
  for (const r of rows) {
    if (r.reading_a !== r.reading_b || !/^\d+$/.test(r.reading_a)) throw new Error(`${year} ${r.area} ${r.measure}: the two readings differ (${r.reading_a}, ${r.reading_b})`);
    const key = `${r.area}|${r.measure}`;
    if (by.has(key)) throw new Error(`${year} ${key}: given twice`);
    by.set(key, r);
  }
  /** @param {string} area @param {string} measure */
  const value = (area, measure) => {
    const r = by.get(`${area}|${measure}`);
    if (!r) throw new Error(`${year} ${area} ${measure}: missing`);
    return Number(r.reading_a);
  };
  /** @param {string} total @param {string[]} parts @param {string} measure @param {number} [miscount] */
  const adds = (total, parts, measure, miscount = 0) => {
    const sum = parts.reduce((n, a) => n + value(a, measure), 0);
    if (sum + miscount !== value(total, measure)) throw new Error(`${year} ${total} ${measure}: the parts add up to ${sum}, printed ${value(total, measure)}`);
  };
  /** @param {(r: Reading) => boolean} test */
  const names = (test) => [...new Set(rows.filter(test).map((r) => r.area))];
  const provinces = names((r) => r.level === 'province');
  for (const m of measures) {
    for (const p of provinces) adds(p, names((r) => r.level === 'county' && r.province === p), m);
    adds('Ireland', provinces, m, PRINTED_MISCOUNTS.get(`${year} ${m}`));
  }
  for (const a of areas) {
    if (value(a, 'males') + value(a, 'females') !== value(a, 'persons')) throw new Error(`${year} ${a}: males and females do not make persons`);
  }
  const lines = [['Area', ...measures.map((m) => /** @type {string} a key of MEASURES */ (MEASURES[m]))], ...areas.map((a) => [a, ...measures.map((m) => String(value(a, m)))])];
  return {
    year, areas, measures,
    pages: [...new Set(rows.map((r) => r.page))],
    differences: rows.filter((r) => r.county_page_prints).map((r) => ({ year, area: r.area, measure: /** @type {string} */ (MEASURES[r.measure]), used: Number(r.reading_a), countyPage: Number(r.county_page_prints) })),
    csv: lines.map((l) => l.map(cell).join(',')).join('\n') + '\n',
  };
}
