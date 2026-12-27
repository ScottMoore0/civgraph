/**
 * Ireland in the censuses of 1821 and 1831, for the Census Explorer: counties, baronies, and parishes and towns.
 *
 * Input: explorer/ireland-1821-1831-counties.csv, one row per figure. reading_a was read by eye from the
 * summary pages of the printed abstract; reading_b separately, by machine from the county's own pages where
 * it could (reading_b_from says which), and for five figures by a second look at an enlargement.
 * county_page_prints is set where the county's own page prints another figure than the summary.
 *
 * ireland-1821-1831-rows.csv has every parish, town and village as printed, one line a printed row (row is the
 * page and the line on it); ireland-1821-1831-baronies.csv the baronies. Both were read again from the page
 * images on 25 and 26 Dec 2026, each figure twice; a figure that could not be read is blank. The book prints a
 * barony twice, under its parishes and in the county's summary: the one its rows add up to is used, and
 * ireland-1821-1831-printed-differences.csv has every other figure the book gives for it.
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

/** What the right-hand pages count, by barony. @type {Record<string, string>} */
export const OCCUPATIONS = {
  persons_agriculture: 'Persons in agriculture',
  persons_trade_manufactures_handicraft: 'Persons in trade, manufactures and handicraft',
  persons_other: 'Persons in other occupations',
  persons_occupied: 'Persons occupied',
  pupils_male: 'Pupils, male',
  pupils_female: 'Pupils, female',
  pupils: 'Pupils',
  men_20: 'Males aged 20 and over',
  men_20_occupiers_employing: 'Occupiers employing labourers',
  men_20_occupiers_not_employing: 'Occupiers not employing labourers',
  men_20_agricultural_labourers: 'Labourers in agriculture',
  men_20_manufacture: 'Manufacture',
  men_20_retail_trade_handicraft: 'Retail trade and handicraft',
  men_20_capitalists_professional: 'Capitalists, bankers, professional and other educated men',
  men_20_other_labourers: 'Labourers not in agriculture',
  men_20_other: 'Other males aged 20 and over',
  servants_male_20: 'Male servants aged 20 and over',
  servants_male_under_20: 'Male servants under 20',
  servants_female: 'Female servants',
};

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
  /** @param {string} total @param {string[]} parts @param {string} measure */
  const adds = (total, parts, measure) => {
    const sum = parts.reduce((n, a) => n + value(a, measure), 0);
    if (sum !== value(total, measure)) throw new Error(`${year} ${total} ${measure}: the parts add up to ${sum}, printed ${value(total, measure)}`);
  };
  /** @param {(r: Reading) => boolean} test */
  const names = (test) => [...new Set(rows.filter(test).map((r) => r.area))];
  const provinces = names((r) => r.level === 'province');
  for (const m of measures) {
    for (const p of provinces) adds(p, names((r) => r.level === 'county' && r.province === p), m);
    adds('Ireland', provinces, m);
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

/**
 * @typedef {Record<string, string> & { census: string, page: string, row: string, province: string, county: string, barony: string, name: string, kind: string, part: string }} PrintedRow
 * @typedef {Record<string, string> & { census: string, pages: string, province: string, county: string, barony: string }} BaronyRow
 * @typedef {{ census: string, level: string, county: string, barony: string, measure: string, used: string, printed: string, where: string }} BookDifference
 * @typedef {{ year: number, areas: string[], measures: string[], pages: string[], csv: string }} PrintedTable
 */

/** A figure as a number; a blank is a figure that could not be read, not a nought. @param {string | undefined} s */
export const figure = (s) => (s === undefined || s === '' ? null : Number(s));

/** @param {string[][]} lines */
export const csvOf = (lines) => lines.map((l) => l.map(cell).join(',')).join('\n') + '\n';

/** @param {Record<string, string>[]} rows @param {Record<string, string>} labels the measures any of the rows has */
const present = (rows, labels) => Object.keys(labels).filter((m) => rows.some((r) => r[m] !== '' && r[m] !== undefined));

/** A barony's name with its county, or the county's alone where the county of a city or town is its own barony. @param {{ county: string, barony: string }} r */
export const baronyName = (r) => (r.barony === r.county && / (City|Town)$/.test(r.county) ? r.county : `${r.barony}, ${r.county}`);

/** A printed row's name: "Aghade (part), Rathvilly, Carlow", "Tullow (town), Rathvilly, Carlow". @param {PrintedRow} r */
export function placeName(r) {
  const kind = r.kind === 'Parish' ? '' : r.kind.toLowerCase();
  const what = [kind, r.part ? 'part' : ''].filter(Boolean).join(', ');
  return `${r.name}${what ? ` (${what})` : ''}, ${baronyName(r)}`;
}

/** "2", "2–5": the first and last page of a table. @param {string[]} pages */
const range = (pages) => { const all = pages.flatMap((p) => p.split('–')).map(Number); return [`${Math.min(...all)}–${Math.max(...all)}`]; };

/**
 * The baronies of a census. Throws if one is given twice, or if its rows or its county add up to another
 * figure that the list of printed differences does not have.
 * @param {BaronyRow[]} baronies @param {PrintedRow[]} rows @param {Reading[]} counties @param {BookDifference[]} differences
 * @param {number} year @returns {PrintedTable}
 */
export function baronyTable(baronies, rows, counties, differences, year) {
  const ours = baronies.filter((b) => Number(b.census) === year);
  const printed = rows.filter((r) => Number(r.census) === year);
  const listed = new Set(differences.filter((d) => Number(d.census) === year).map((d) => [d.county, d.barony, d.measure, d.used, d.printed].join('|')));
  const measures = present(ours, MEASURES);
  /** @param {string} county @param {string} barony @param {string} measure @param {number} used @param {(number | null)[]} parts */
  const adds = (county, barony, measure, used, parts) => {
    if (parts.includes(null)) return;
    const sum = parts.reduce((/** @type {number} */ n, p) => n + Number(p), 0);
    if (sum !== used && !listed.has([county, barony, measure, used, sum].join('|'))) throw new Error(`${year} ${barony || county} ${measure}: the parts add up to ${sum}, printed ${used}`);
  };
  if (new Set(ours.map(baronyName)).size !== ours.length) throw new Error(`${year}: a barony is given twice`);
  for (const m of measures) {
    for (const b of ours) adds(b.county, b.barony, m, Number(b[m]), printed.filter((r) => r.county === b.county && r.barony === b.barony).map((r) => figure(r[m])));
    for (const c of counties.filter((r) => Number(r.census) === year && r.level === 'county' && r.measure === m)) adds(c.area, '', m, Number(c.reading_a), ours.filter((b) => b.county === c.area).map((b) => figure(b[m])));
  }
  const columns = [...measures.map((m) => /** @type {[string, string]} */ ([m, MEASURES[m]])), ...present(ours, OCCUPATIONS).map((m) => /** @type {[string, string]} */ ([m, OCCUPATIONS[m]]))];
  return {
    year, areas: ours.map(baronyName), measures: columns.map(([m]) => m), pages: range(ours.map((b) => b.pages)),
    csv: csvOf([['Area', ...columns.map(([, label]) => label)], ...ours.map((b) => [baronyName(b), ...columns.map(([m]) => b[m] ?? '')])]),
  };
}

/** The parishes, towns and villages of a census, as printed and in that order. @param {PrintedRow[]} rows @param {number} year @returns {PrintedTable} */
export function placeTable(rows, year) {
  const ours = rows.filter((r) => Number(r.census) === year);
  const measures = present(ours, MEASURES);
  /** @type {Map<string, number>} */
  const times = new Map();
  for (const r of ours) times.set(placeName(r), (times.get(placeName(r)) ?? 0) + 1);
  const areas = ours.map((r) => (times.get(placeName(r)) === 1 ? placeName(r) : `${placeName(r)}, p. ${r.page}, line ${Number(r.row.split('.')[1])}`));
  return {
    year, areas, measures, pages: range(ours.map((r) => r.page)),
    csv: csvOf([['Area', ...measures.map((m) => /** @type {string} a key of MEASURES */ (MEASURES[m]))], ...ours.map((r, i) => [/** @type {string} */ (areas[i]), ...measures.map((m) => r[m] ?? '')])]),
  };
}

/** Where the book gives another figure, in the reader's words. @type {Record<string, string>} */
const WHERE = {
  'barony page': 'Barony page',
  'county summary': 'County summary',
  'county page': 'County page',
  'rows add up to': 'Parishes and towns added up',
  'baronies add up to': 'Baronies added up',
  errata: 'Corrected on the errata page',
};

/**
 * The other figures the book gives, as a table's rows: area, measure, used here, printed, where.
 * @param {BookDifference[]} differences @param {number} year @param {string} level county or barony
 */
export const differenceRows = (differences, year, level) => differences.filter((d) => Number(d.census) === year && d.level === level).map((d) => {
  const erratum = /errata/.test(d.where);
  const place = d.where.split(',')[0] ?? '';
  return [level === 'county' ? d.county : baronyName(d), MEASURES[d.measure] ?? d.measure, Number(d.used), Number(d.printed), erratum ? WHERE['errata'] : (WHERE[place] ?? place)];
});
