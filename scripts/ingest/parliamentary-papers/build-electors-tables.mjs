#!/usr/bin/env node
// @ts-check
/**
 * The House of Commons returns of electors in Ireland, 1825 to 1884, as tables, and the county figures as statistics.
 *
 * union-tables.txt holds, in the same form, the returns on the poor law unions, which have no map of their own here,
 * tenements-tables.txt the tenements of every electoral division valued for the poor rate in 1842,
 * and the lgb files the poor relief tables of the Local Government Board.
 * electors-tables.txt holds every table as read from the page images, one block a table:
 *
 *   # table|year|areas|paper|what the electors were|its columns
 *   Area|page|a figure a column|note      (page is paper@page where the line is from another paper than the table)
 *   = the totals printed under the columns
 *   ! column|why the printed total, or a printed line, is not the sum of its parts
 *
 * A sum of money is 23.15.1 for £23 15s. 1d.; the files give it in pounds, 23.7542, which is exact to the penny.
 * Tons and hundredweights are written the same way, 23.15.3 for 23 tons 15¼ cwt: a quarter is 3 of 12. An h at the end is half a penny.
 * "-" is a dash or nothing in the return (none), "." no figure printed, "?" one that could not be settled.
 * The run stops where a column does not add up to its printed total, or a line's classes to its electors, and
 * no "!" or note says why: so a misread figure cannot pass unseen, and a slip of the press is kept and named.
 *
 *   node scripts/ingest/parliamentary-papers/build-electors-tables.mjs [--check]
 *                                                  then npm run build:data-entries
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_ROOT } from '@civgraph/config/node';
import { baronyStatistic, baronyTable } from './electors-by-barony.mjs';
import { loansTable } from './lgb-loans.mjs';
import { LGB_PAPERS, LGB_SUMS } from './lgb-reports.mjs';
import { tableListing } from './table-names.mjs';

/** @typedef {{ area: string, page: string, figures: string[], note: string }} Line */
/** @typedef {{ table: string, year: number, areas: string, paper: string, basis: string, columns: string[], lines: Line[], totals: string[][], slips: Map<string, string> }} Return */

const HERE = 'scripts/ingest/parliamentary-papers';
const ENTRIES = 'data/database/data-entries/electors-1825-1884.json';
/** The tables without a map, for the Downloads page's list of statistics. */
const TABLES = 'data/database/statistic-tables.json';
export const EDITION = '2026-12-27';

/** The papers: its archive item, its title, the citation. @type {Record<string, { item: string, title: string, cite: string }>} */
export const PAPERS = {
  '1825-312': { item: 'op1244191', title: 'Returns of the number of freeholders registered in each county in Ireland', cite: 'H.C. 1825 (312), xxii, 91, and (434), xxii, 105' },
  '1830-522': { item: 'op1244687', title: 'Returns of the number of persons entitled to vote at the election of Members for cities and boroughs in Ireland', cite: 'H.C. 1830 (522), xxxi, 321' },
  '1831-183': { item: 'op1244880', title: 'Return of the number of freeholders registered in each county in Ireland', cite: 'H.C. 1831 (183), xvi, 197' },
  '1833-177': { item: 'op1244941', title: 'Return of the electors registered in each county, city, town and borough in Ireland at the last general election', cite: 'H.C. 1833 (177), xxvii, 289' },
  '1836-321': { item: 'op1245342', title: 'Returns of electors registered in Ireland at the last registration sessions', cite: 'H.C. 1836 (321), xliii, 513' },
  '1841-108': { item: 'op1245778', title: 'Returns of the number of electors on the register for each county, city, town and borough in Ireland', cite: 'H.C. 1841 (108, 108*), xx, 559, 577' },
  '1844-323': { item: 'op1246130', title: 'Returns of parliamentary electors; also of tenements valued under the Act 1 & 2 Vic., cap. 56, for relief of the poor in Ireland, 1842-3', cite: 'Command paper 1844, xliii, 323' },
  '1843-203': { item: 'op1246004', title: 'Return of the number of parliamentary electors registered in Ireland in 1835, 1837 and 1843', cite: 'H.C. 1843 (203), l, 259' },
  '1844-435': { item: 'op1246131', title: 'Abstracts of returns of the number of parliamentary electors registered in Ireland in 1835, 1837 and 1844', cite: 'H.C. 1844 (435), xliii, 503' },
  '1846-469': { item: 'op1246370', title: 'Returns of the number of parliamentary electors registered in Ireland in 1835, 1837, 1845 and 1846', cite: 'H.C. 1846 (469), xlii, 215' },
  '1847-470': { item: 'op1246664', title: 'Returns of the number of electors registered in Ireland in 1837 and 1847', cite: 'H.C. 1847 (470), lvi, 189' },
  '1848-691': { item: 'op1246518', title: 'Returns of the number of electors registered in Ireland in 1837 and 1848', cite: 'H.C. 1847-8 (691), lvii, 203' },
  '1849-210': { item: 'op1246862', title: 'Return of the number of electors on the registries of each county, city and borough in Ireland', cite: 'H.C. 1849 (210), xlix, 465' },
  '1851-383': { item: 'op1247203', title: 'Abstract return of the number of registered electors in each county, city, town and borough in Ireland', cite: 'H.C. 1851 (383), l, 879' },
  '1853-957': { item: 'op1247322', title: 'Abstract of return of the number of electors on the register of 1852-53 in each county, city and borough in Ireland', cite: 'H.C. 1852-3 (957), lxxxiii, 413' },
  '1859-140': { item: 'op1248227', title: 'Return of the number of electors in every county, city and borough in Ireland', cite: 'H.C. 1859 (140-I), xxiii, 145' },
  '1860-128': { item: 'op1248367', title: 'Returns relating to the electors of the counties, cities and boroughs of Ireland', cite: 'H.C. 1860 (128), lv, 261' },
  '1872-399': { item: 'op1249892', title: 'Return of unions and electoral divisions in Ireland which extend into two or more counties; map', cite: 'H.C. 1872 (399), li, 827' },
  '1874-45': { item: 'op1250128', title: 'Returns of the area, valuation, population, holdings and electors of the counties, boroughs and towns of Ireland', cite: 'H.C. 1874 (45), liii, 557' },
  ...LGB_PAPERS,
  '1884-164': { item: 'op1251800', title: 'Return of the population, area, valuation, voters and holdings of the counties and boroughs of Ireland', cite: 'H.C. 1884 (164), lxii, 221' },
};

/** The return whose table build-seats-1885.mjs makes. */
const ILLITERATE = { item: 'op1251966', title: 'Return showing the number of illiterate voters who recorded their votes at the last general election in Ireland', cite: 'H.C. 1886 (113), lii, 619' };

/** The classes of elector: a line's electors are the sum of those it has. */
const CLASS = /^(Freeholders|Leaseholders|Rent_charges|Clergy|Householders|Freemen|Burgesses|Of_|Other|Rated_occupiers$|Lodgers|Mortgagees|Fee_|Ecclesiastical)/;
/** The county each county of the map was then called by, where it is another name. @type {Record<string, string>} */
const COUNTY = { Londonderry: 'DERRY', "King's": 'OFFALY', "Queen's": 'LAOIS' };

/** @param {string} text @returns {Return[]} */
export function parseReturns(text) {
  /** @type {Return[]} */
  const returns = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    if (line.startsWith('# ')) {
      const [table = '', year = '', areas = '', paper = '', basis = '', columns = ''] = line.slice(2).split('|');
      returns.push({ table, year: Number(year), areas, paper, basis, columns: columns.split(' '), lines: [], totals: [], slips: new Map() });
      continue;
    }
    const into = returns.at(-1);
    if (!into) throw new Error(`before any table: ${line}`);
    if (line.startsWith('= ')) into.totals.push([String(into.lines.length), ...line.slice(2).split(' ')]);
    else if (line.startsWith('! ')) { const [column = '', why = ''] = line.slice(2).split('|'); into.slips.set(column, why); }
    else {
      const [area = '', page = '', figures = '', note = ''] = line.split('|');
      into.lines.push({ area, page, figures: figures.split(' '), note });
    }
  }
  return returns;
}

/** A figure as a number, and £ s. d. as pence (an h is a halfpenny). */
const number = (/** @type {string | undefined} */ f) => {
  const [, pounds, s, d, half] = f?.match(/^(\d+)(?:\.(\d+)\.(\d+)(h)?)?$/) ?? [];
  if (pounds === undefined) return 0;
  return s === undefined ? Number(pounds) : Number(pounds) * 240 + Number(s) * 12 + Number(d) + (half ? 0.5 : 0);
};
const written = (/** @type {string} */ f) => (f === '-' ? '0' : /\.\d+\./.test(f) ? (number(f) / 240).toFixed(4) : f);
/** The columns that are the sum of others on the line. @type {Record<string, string[]>} */
const SUMS = {
  Land_acres: ['Land_rateable_acres', 'Land_exempt_acres'],
  Total_area_acres: ['Land_acres', 'Water_acres'],
  Valuation_pounds: ['Land_rateable_pounds', 'Land_exempt_pounds', 'Buildings_rateable_pounds', 'Buildings_exempt_pounds', 'Other_rateable_pounds', 'Other_exempt_pounds'],
  Tenements: ['Tenements_under_5', 'Tenements_5_to_10', 'Tenements_10_to_15', 'Tenements_15_to_20', 'Tenements_20_to_25', 'Tenements_25_to_30', 'Tenements_30_to_40', 'Tenements_40_to_50', 'Tenements_50_and_over'],
  ...LGB_SUMS,
};
const known = (/** @type {string | undefined} */ f) => f !== undefined && f !== '?' && f !== '.';

/** A line's note without the other figure it names: that figure does not excuse a sum that is wrong. @param {Line} l */
const why = (l) => l.note.replace(/(^|; )also printed.*$/i, '');

/** What does not add up in a table and is not explained there. @param {Return} r */
export function faults(r) {
  const out = [];
  const seen = new Set();
  for (const l of r.lines) {
    if (l.figures.length !== r.columns.length) out.push(`${r.table} ${l.area}: ${l.figures.length} figures for ${r.columns.length} columns`);
    if (seen.has(l.area)) out.push(`${r.table} ${l.area}: twice`);
    seen.add(l.area);
    if (!l.figures.every((f) => /^(\d+(\.1?\d\.1?\dh?)?|[-.?])$/.test(f))) out.push(`${r.table} ${l.area}: not a figure`);
    const at = (/** @type {string} */ column) => l.figures[r.columns.indexOf(column)];
    for (const [column, parts] of Object.entries(SUMS)) {
      // A part ending in "?" is one that not every year, or every province, has.
      const has = parts.filter((p) => !p.endsWith('?') || !['.', undefined].includes(at(p.slice(0, -1)))).map((p) => p.replace('?', ''));
      if (!r.columns.includes(column) || !has.length || !has.every((p) => known(at(p)) && r.columns.includes(p)) || !known(at(column)) || /print|edge/i.test(why(l))) continue;
      const adds = has.reduce((n, p) => n + number(at(p)), 0);
      if (adds !== number(at(column))) out.push(`${r.table} ${l.area} ${column}: adds to ${adds}, ${at(column)} printed`);
    }
    const sum = classSum(r, l);
    const total = l.figures[totalColumn(r)];
    if (sum !== null && known(total) && sum !== number(total) && !why(l)) out.push(`${r.table} ${l.area}: classes add to ${sum}, ${total} printed`);
  }
  let from = 0;
  for (const [to = '0', ...printed] of r.totals) {
    const lines = r.lines.slice(from, Number(to));
    from = Number(to);
    r.columns.forEach((column, i) => {
      const sum = lines.reduce((n, l) => n + number(l.figures[i]), 0);
      if (known(printed[i]) && sum !== number(printed[i]) && !r.slips.has(column)) out.push(`${r.table} ${column}: adds to ${sum}, ${printed[i]} printed`);
    });
  }
  return out;
}

const totalColumn = (/** @type {Return} */ r) => (r.columns.includes('Electors') ? r.columns.indexOf('Electors') : r.columns.indexOf('Freeholders'));

/** The classes of a line added, or null where it has none or one is not known. @param {Return} r @param {Line} l */
function classSum(r, l) {
  const at = r.columns.flatMap((c, i) => (CLASS.test(c) && i !== totalColumn(r) ? [i] : []));
  if (totalColumn(r) < 0 || at.length < 2) return null;
  const figures = at.map((i) => l.figures[i]);
  if (!figures.every(known) || !figures.some((f) => f !== '-')) return null;
  return figures.reduce((n, f) => n + number(f), 0);
}

const cell = (/** @type {string} */ v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const file = (/** @type {string} */ table, /** @type {string} */ kind) => `data/census/derived/ireland-${table}${kind}-${EDITION}.csv`;

/** What the two parts of an area's name are, "Antrim / Doagh", where they are not a union and its county. @type {Record<string, string[]>} */
const PARTS = { 'province-year-part': ['Geography', 'Year'], 'year-week-part': ['Year', 'Week_ended'], 'district-union-part': ['Geography', 'Union'], 'union-order-part': ['Geography', 'Order_date'], 'union-loan-part': ['Geography', 'County', 'Loan'], 'division-union-part': ['Geography', 'Union', 'County', 'Barony'] };

/** The tables of the Local Government Board read by the number of the image in the scan, not the page printed on it. */
export const IMAGES = /-(dispensaries-(union|province)|dispensary-districts|labourers-cottage-[a-z]+(-union)?|labourers-cottages-grant-union|(workhouse|outdoor-relief)-classes-half-year|workhouse-(admissions-province|deaths-four-weeks|spirits-union|unsound-mind-union)|poor-relief-act-union|port-vessels|sanitary-orders-loans-year|scarlet-fever-smallpox-fever-quarter|seed-potato-loans-union|state-aided-emigration-union|trim-district-school|unsound-mind-province|vaccinations-province|night-lodgers-week)$|^18(8\d|9[0-6])-labourers-cottages-union$/;

/** The tables as files: the county seats apart from the boroughs, since only the counties have a map. @param {Return} r @returns {{ file: string, header: string[], rows: string[][] }[]} */
export function tablesOf(r) {
  const total = totalColumn(r);
  const row = (/** @type {Line} */ l) => {
    const [page = '', other] = l.page.split('@').reverse();
    const paper = PAPERS[other ?? r.paper];
    if (!paper) throw new Error(`${r.table} ${l.area}: no paper ${other ?? r.paper}`);
    const sum = classSum(r, l);
    const added = total >= 0 && l.figures[total] === '?' && sum !== null;
    const figures = l.figures.map((f, i) => (added && i === total ? String(sum) : known(f) ? written(f) : ''));
    return [...figures, page, [added ? 'No total printed: the classes added' : '', l.note].filter(Boolean).join('; '), r.basis, `${paper.cite}`, `https://archive.org/details/${paper.item}-1001`];
  };
  const rest = [...r.columns, IMAGES.test(r.table) ? 'Image' : 'Page', 'Note', 'Register', 'Paper', 'Scan'];
  if (r.areas.endsWith('-part')) return [{ file: file(r.table, ''), header: [...(PARTS[r.areas] ?? ['Geography', 'County']), ...rest], rows: r.lines.map((l) => [...l.area.split(' / '), ...row(l)]) }];
  if (r.areas !== 'seat') return [{ file: file(r.table, ''), header: [r.areas.endsWith('year') ? 'Year' : 'Geography', ...rest], rows: r.lines.map((l) => [l.area, ...row(l)]) }];
  const counties = r.lines.filter((l) => / county$/.test(l.area));
  const boroughs = r.lines.filter((l) => !/ county$/.test(l.area));
  const name = (/** @type {Line} */ l) => l.area.replace(/ county$/, '');
  return [
    ...(counties.length ? [{ file: file(r.table.replace(/-counties$/, ''), '-county'), header: ['COUNTY', 'Geography', ...rest], rows: counties.map((l) => [COUNTY[name(l)] ?? name(l).toUpperCase(), name(l), ...row(l)]) }] : []),
    ...(boroughs.length ? [{ file: file(r.table.replace(/-boroughs$/, ''), '-borough'), header: ['Geography', ...rest], rows: boroughs.map((l) => [l.area, ...row(l)]) }] : []),
  ];
}

/** The tables whose county figures are a statistic: the same count, year by year. @type {Record<string, 'freeholders' | 'electors'>} */
const MAPPED = {
  '1825-freeholders': 'freeholders', '1831-freeholders': 'freeholders', '1832-electors': 'electors', '1835-electors': 'electors', '1837-electors': 'electors', '1841-electors': 'electors',
  '1842-electors-counties': 'electors', '1843-electors': 'electors', '1844-electors': 'electors', '1845-electors': 'electors', '1846-electors': 'electors', '1847-electors': 'electors', '1848-electors': 'electors', '1849-electors': 'electors',
  '1851-electors': 'electors', '1853-electors-counties': 'electors', '1859-electors': 'electors', '1860-electors-counties': 'electors', '1873-electors-counties': 'electors', '1884-electors-counties': 'electors',
};
/** The return with the tenements of each barony. Its electors, and those of 1844 to 1846, have no map: many areas of the map hold two baronies of the returns, and a count is not drawn twice. */
const TENEMENTS = '1842-electors-barony';
/** Who could vote for the counties, from the year given: the classes the papers print, and the Act. @type {[from: number, text: string][]} */
const QUALIFICATIONS = [
  [1825, '40s. freeholders'],
  [1831, '£10 freeholders (10 Geo. IV, c. 8)'],
  [1832, '£10 freeholders and leaseholders (2 & 3 Will. IV, c. 88)'],
  [1851, '£12 rated occupiers; freeholders and leaseholders (13 & 14 Vict., c. 69)'],
];
/** The counties of the map are those of its own date (data/database/maps.json, counties-ireland). */
const COUNTY_BOUNDARIES = '1977';
/** The label the owner has seen, where the page gives the date more closely (the paper: "on the Registries in January, 1842"); the line goes when he has seen the page's words. @type {Record<string, string>} */
const LABEL_SEEN = { '1842-electors-counties': 'registered and entitled to vote, 1842-43' };
const TOPIC = {
  freeholders: { topic: 'registered-freeholders', topicLabel: 'Registered freeholders', name: 'Registered freeholders', column: 'Freeholders', words: ['freeholders', 'freehold', 'forty shilling freeholders'], domain: [400, 25000], breaks: [1000, 2000, 4000, 6000, 8000, 10000, 15000] },
  electors: { topic: 'parliamentary-electors', topicLabel: 'Parliamentary electors', name: 'Parliamentary electors', column: 'Electors', words: ['electors', 'electorate', 'voters', 'register'], domain: [400, 16000], breaks: [1000, 1500, 2000, 3000, 4000, 6000, 9000] },
};
/** The words for a column, where its own name is not enough. @type {Record<string, string>} */
const LABELS = {
  Valuation_pounds: 'Valuation (£)', Area_acres: 'Area (acres)', Tenements_under_5: 'Tenements under £5', Page: 'Page in the paper', Rated_occupiers_all: 'Occupiers rated to the poor rate', Other_qualification: 'Electors with other qualifications', Members: 'Seats',
  Freeholders_40s: 'Freeholders, 40s.', Freeholders_100: 'Freeholders, £100', Freeholders_50: 'Freeholders, £50', Freeholders_20: 'Freeholders, £20', Freeholders_10: 'Freeholders, £10', Freeholders_10_and_5: 'Freeholders, £10 and £5', Freeholders_under_5: 'Freeholders, under £5', Freeholders_no_value: 'Freeholders, value not stated',
  Leaseholders_50: 'Leaseholders, £50', Leaseholders_20: 'Leaseholders, £20', Leaseholders_10: 'Leaseholders, £10', Leaseholders_10_or_under: 'Leaseholders, £10 or under', Leaseholders_no_value: 'Leaseholders, value not stated',
  Rent_charges_100: 'Rent charges, £100', Rent_charges_50: 'Rent charges, £50', Rent_charges_20: 'Rent charges, £20', Rent_charges_10: 'Rent charges, £10', Rent_charges_no_value: 'Rent charges, value not stated',
  Clergy_50: 'Clergy, £50', Clergy_20: 'Clergy, £20', Clergy_10: 'Clergy, £10', Of_50: 'All classes, £50', Of_20: 'All classes, £20', Of_10: 'All classes, £10', Electors_1835: 'Electors in 1835', Men_20_and_over_1831: 'Men aged 20 and over, 1831',
  Income_tax_schedule_A: 'Income tax, schedule A (£)', Income_tax_schedule_B: 'Income tax, schedule B (£)', Income_tax_schedule_D: 'Income tax, schedule D (£)', Income_tax_schedule_E: 'Income tax, schedule E (£)', Income_tax: 'Income tax (£)',
  Holdings_4_and_under: 'Holdings, £4 and under', Holdings_4_to_12: 'Holdings, £4 to £12', Holdings_12_and_over: 'Holdings, £12 and over', Houses_4_and_under: 'Houses, £4 and under', Houses_4_to_12: 'Houses, £4 to £12', Houses_12_and_over: 'Houses, £12 and over', Houses_1_to_4: 'Houses, £1 to £4', Houses_1_and_under: 'Houses, £1 and under',
};

const paperOf = (/** @type {Return} */ r) => /** @type {{ item: string, title: string, cite: string }} */ (PAPERS[r.paper]);
const sourceOf = (/** @type {{ item: string, title: string, cite: string }} */ paper, /** @type {string} */ year) => ({
  title: paper.cite.startsWith(paper.title) ? paper.cite : `${paper.title} (${paper.cite})`, url: `https://archive.org/details/${paper.item}-1001`,
  licence: { name: `Public domain (a parliamentary paper of ${year}); facts only from the scan, which is CC BY-NC-ND 3.0`, short: 'Public domain', url: 'https://creativecommons.org/publicdomain/mark/1.0/' },
});

/** @param {Return} r @param {{ file: string, header: string[], rows: string[][] }} counties */
function statistic(r, counties) {
  const kind = TOPIC[/** @type {'freeholders' | 'electors'} */ (MAPPED[r.table])];
  const paper = paperOf(r);
  const id = `ireland-${r.year}-${kind.topic}-county`;
  // A class nobody was in, in any county, is left out of the panel; the file has it.
  const used = r.columns.filter((c) => c !== kind.column && counties.rows.some((row) => number(row[counties.header.indexOf(c)]) > 0));
  const tableColumns = [kind.column, ...used, 'Page', ...(counties.rows.some((row) => row[counties.header.indexOf('Note')]) ? ['Note'] : [])];
  const first = r.table.startsWith('1825') || r.table.startsWith('1831');
  const none = counties.rows.filter((row) => row[counties.header.indexOf(kind.column)] === '').map((row) => row[1]);
  return {
    id, type: 'data-entry', name: `${kind.name} ${r.year} (by county)`, slug: id, category: 'data-population', description: '',
    valueColumn: kind.column, valueLabel: first ? `Freeholders ${r.basis}` : `Electors of the county, outside its boroughs, ${LABEL_SEEN[r.table] ?? r.basis}`, logarithmic: false, tableColumns,
    keywords: ['historic', 'data', 'county', 'westminster', ...kind.words, String(r.year)], table: paper.cite.replace(/^(H\.C\. \S+ \([^)]*\)|[^,]*),.*$/, '$1'),
    source: sourceOf(paper, r.paper.slice(0, 4)),
    geography: 'counties-ireland', csv: counties.file, joinKey: 'COUNTY', csvKeyColumn: 'COUNTY', areaType: 'County', jurisdiction: 'ireland', provider: 'House of Commons',
    columnLabels: Object.fromEntries(tableColumns.flatMap((c) => (LABELS[c] ? [[c, LABELS[c]]] : []))),
    year: r.year, topic: kind.topic, topicLabel: kind.topicLabel, theme: 'population', unit: 'count', ramp: 'viridis', domain: kind.domain, breaks: kind.breaks,
    noteFields: [['boundaries', COUNTY_BOUNDARIES], ['qualification', QUALIFICATIONS.findLast(([from]) => from <= r.year)?.[1]], ['notCounted', 'Boroughs and cities'], ...(none.length ? [['noReturn', none.join(', ')]] : [])],
  };
}

/** Every table read, as text. */
export const readTables = () => ['electors-tables.txt', 'union-tables.txt', 'tenements-tables.txt', 'lgb-tables.txt', 'lgb-money-tables.txt', 'lgb-assets-tables.txt', 'lgb-small-tables.txt', 'lgb-dispensary-tables.txt'].map((name) => readFileSync(path.join(REPO_ROOT, HERE, name), 'utf8')).join('\n');

/** Every file this step writes. @param {string} text the tables read */
export function outputs(text) {
  const returns = parseReturns(text);
  const wrong = returns.flatMap(faults);
  if (wrong.length) throw new Error(`the tables read:\n  ${wrong.join('\n  ')}`);
  /** @type {Map<string, string>} */
  const files = new Map();
  const entries = [];
  /** @type {Map<string, Return>} */
  const from = new Map();
  for (const r of returns) {
    const tables = tablesOf(r);
    for (const t of tables) {
      if (files.has(t.file)) throw new Error(`${t.file}: two tables of one name`);
      from.set(t.file, r);
      files.set(t.file, [t.header, ...t.rows].map((l) => l.map(cell).join(',')).join('\n') + '\n');
    }
    const counties = tables.find((t) => t.header[0] === 'COUNTY');
    if (MAPPED[r.table] && counties) entries.push(statistic(r, counties));
    if (r.table === TENEMENTS) {
      const paper = paperOf(r);
      const map = baronyTable(r);
      const name = `data/census/derived/ireland-${r.year}-tenements-barony-map-${EDITION}.csv`;
      files.set(name, [map.header, ...map.rows.map((l) => [...l, paper.cite, `https://archive.org/details/${paper.item}-1001`])].map((l) => l.map(cell).join(',')).join('\n') + '\n');
      entries.push(baronyStatistic({ year: r.year, csv: name, cite: paper.cite, source: sourceOf(paper, r.paper.slice(0, 4)), notes: map.notes }));
    }
  }
  const loans = loansTable(readFileSync(path.join(REPO_ROOT, HERE, 'lgb-loans.txt'), 'utf8'));
  const loansFile = `data/census/derived/ireland-1883-1897-sanitary-loans-${EDITION}.csv`;
  files.set(loansFile, [loans.header, ...loans.rows].map((l) => l.map(cell).join(',')).join('\n') + '\n');
  const mapped = new Set(entries.map((e) => e.csv));
  const board = (/** @type {{ item: string, title: string, cite: string }} */ paper) => (paper.cite.startsWith('Local Government Board') ? 'Local Government Board for Ireland' : 'House of Commons');
  /** A table drawn from several reports names each by its year; its lines cite their own. */
  const listing = (/** @type {string} */ csv, /** @type {{ item: string, title: string, cite: string }} */ paper, /** @type {string} */ year) => {
    const used = Object.entries(LGB_PAPERS).filter(([, p]) => String(files.get(csv)).includes(p.cite)).map(([key]) => key.slice(4));
    const title = `Local Government Board for Ireland, reports of ${used.join(', ')}`;
    return tableListing(csv, sourceOf(used.length > 1 ? { ...paper, title, cite: title } : paper, year), board(paper));
  };
  const last = LGB_PAPERS['lgb-1897'];
  if (!last) throw new Error('no report of 1897');
  files.set(TABLES, `${JSON.stringify({ about: 'Tables with no map of their own, listed on the Downloads page with the statistics. Written by scripts/ingest/parliamentary-papers/build-electors-tables.mjs.', tables: [
    ...[...from].filter(([csv]) => !mapped.has(csv)).map(([csv, r]) => listing(csv, paperOf(r), r.paper.startsWith('lgb-') ? r.paper.slice(4) : r.paper.slice(0, 4))),
    listing(loansFile, last, '1897'), listing(`data/census/derived/ireland-1885-illiterate-voters-westminster-constituency-${EDITION}.csv`, ILLITERATE, '1886'),
  ] }, null, 1)}\n`);
  files.set(ENTRIES, `${JSON.stringify({ dataEntries: entries }, null, 2)}\n`);
  return files;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = outputs(readTables());
  const check = process.argv.includes('--check');
  const changed = [...files].filter(([name, body]) => { const at = path.join(REPO_ROOT, name); return !existsSync(at) || readFileSync(at, 'utf8') !== body; });
  if (!check) for (const [name, body] of changed) writeFileSync(path.join(REPO_ROOT, name), body);
  console.log(`electors tables: ${files.size - 2} tables, ${TABLES} and ${ENTRIES}; ${changed.length} ${check ? 'not as built' : 'written'}`);
  if (check && changed.length) process.exit(1);
}
