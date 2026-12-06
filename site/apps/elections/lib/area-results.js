/**
 * An election's results by area on its page (the presidential elections by Dáil constituency; 1945
 * by county and county borough): the rows, totals, sort and CSV of the table. The areas break one
 * national contest down; nobody stands or is elected in an area. The figures are the API's
 * view=areas answer (packages/core/src/area-results.mjs areaResultsAnswer). Pure: the unit test
 * elections-app-area-results.test.mjs.
 *
 * An area whose later counts were reported together with another's (1945: County Limerick with its
 * county borough) has a row of its own in the answer (reportedFor). Its first-count figures repeat
 * its parts', so the combined row stands only at the counts its parts have no figure for.
 */
import { CHART_TEXT, chartCsv } from './chart-data.js';

/** The section's fixed words (keys of data/i18n/strings/elections.txt). */
export const AREA_RESULTS_TEXT = Object.freeze({
  heading: 'Results by {area}',
  lead: 'The national vote broken down by where it was counted. Each figure is part of the one national result.',
  show: 'Show',
  firstPreferences: 'First preferences',
  firstShare: 'First preferences, share of the valid poll (%)',
  count: 'Votes at count {n}',
  electorate: 'Electorate',
  totalPoll: 'Total poll',
  turnout: 'Turnout (%)',
  spoilt: 'Spoilt votes',
  validPoll: 'Valid poll',
  nonTransferable: 'Non-transferable',
  candidateCount: '{name} (count {n})',
  candidateShare: '{name} (count 1 share %)',
  total: 'All areas',
  download: 'Download every count (CSV)',
  map: 'On the map',
  source: 'Source',
  failed: 'The results by area could not be loaded.',
});

/**
 * @typedef {number | null} Figure
 * @typedef {{ id: string, name: string }} Candidate
 * @typedef {{ name: string, reportedFor?: string[], electorate: Figure, totalPoll: Figure, spoiled: Figure, validPoll: Figure, turnoutPct: Figure,
 *   notes?: string[], candidates: Array<{ id: string, counts: Figure[] }>, nonTransferable: Figure[] }} Area
 * @typedef {{ areaLabel: string | null, numCounts: number, note?: string | null, references?: Array<{ label?: string, url?: string, note?: string }>,
 *   candidates: Candidate[], areas: Area[] }} AreaResults   the API's view=areas answer
 * @typedef {{ count: number, share: boolean }} Shown   which figures the candidates' columns give
 * @typedef {{ key: string, label: string, pct?: boolean }} Column
 * @typedef {{ name: string, values: Figure[] }} Row
 */

/** The sum of a list, or null when any of it is missing. @param {Figure[]} list @returns {Figure} */
const sum = (list) => (list.length && list.every((v) => v !== null && v !== undefined) ? list.reduce((/** @type {number} */ a, b) => a + Number(b), 0) : null);
/** @param {Figure} part @param {Figure} whole @returns {Figure} */
const percent = (part, whole) => (part === null || !whole ? null : Math.round((part / whole) * 10000) / 100);
/** @param {Area} area @param {string} id @param {number} count @returns {Figure} */
const votesOf = (area, id, count) => area.candidates.find((c) => c.id === id)?.counts[count - 1] ?? null;

/** The areas with a figure of their own at a count. @param {AreaResults} data @param {number} count */
export function areasAt(data, count) {
  return data.areas.filter((a) => !(a.reportedFor && count === 1) && a.candidates.some((c) => (c.counts[count - 1] ?? null) !== null));
}

/**
 * The table at one count: its columns, a row an area and the total of the areas. A total is given
 * only where every area has the figure.
 * @param {AreaResults} data @param {Shown} shown
 * @returns {{ columns: Column[], rows: Row[], total: Row }}
 */
export function areaTable(data, shown) {
  const T = AREA_RESULTS_TEXT;
  const areas = areasAt(data, shown.count);
  const standing = data.candidates.filter((c) => areas.some((a) => votesOf(a, c.id, shown.count) !== null));
  const nt = !shown.share && areas.some((a) => (a.nonTransferable[shown.count - 1] ?? null) !== null);
  /** @type {Column[]} */
  const columns = [
    ...standing.map((c) => ({ key: c.id, label: c.name, pct: shown.share })),
    ...(nt ? [{ key: 'nt', label: T.nonTransferable }] : []),
    { key: 'validPoll', label: T.validPoll }, { key: 'spoiled', label: T.spoilt }, { key: 'totalPoll', label: T.totalPoll },
    { key: 'electorate', label: T.electorate }, { key: 'turnoutPct', label: T.turnout, pct: true },
  ].filter((c) => !['electorate', 'turnoutPct'].includes(c.key) || areas.some((a) => a.electorate !== null));
  const validPoll = sum(areas.map((a) => a.validPoll));
  /** @param {Area} a @param {string} key @returns {Figure} */
  const figure = (a, key) => {
    if (key === 'nt') return a.nonTransferable[shown.count - 1] ?? null;
    if (key === 'validPoll' || key === 'spoiled' || key === 'totalPoll' || key === 'electorate' || key === 'turnoutPct') return a[key];
    return votesOf(a, key, shown.count);
  };
  const rows = areas.map((a) => ({
    name: a.name,
    values: columns.map((c) => (shown.share && standing.some((s) => s.id === c.key) ? percent(figure(a, c.key), a.validPoll) : figure(a, c.key))),
  }));
  const total = columns.map((c) => {
    if (c.key === 'turnoutPct') return percent(sum(areas.map((a) => a.totalPoll)), sum(areas.map((a) => a.electorate)));
    const votes = sum(areas.map((a) => figure(a, c.key)));
    return shown.share && standing.some((s) => s.id === c.key) ? percent(votes, validPoll) : votes;
  });
  return { columns, rows, total: { name: T.total, values: total } };
}

/**
 * The rows sorted by the area's name (column -1) or a column, areas without the figure last.
 * @param {Row[]} rows @param {number} column @param {'asc' | 'desc'} dir
 */
export function sortRows(rows, column, dir) {
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = a.values[column] ?? null;
    const y = b.values[column] ?? null;
    if (column >= 0 && x !== y) return x === null ? 1 : y === null ? -1 : sign * (x - y);
    return (column < 0 ? sign : 1) * a.name.localeCompare(b.name, 'en');
  });
}

/**
 * The CSV: a line an area, with the poll figures and every candidate's votes at every count. A
 * combined area has only the counts it alone reports, so each column adds up to the national figure.
 * @param {AreaResults} data
 */
export function areaCsv(data) {
  const T = AREA_RESULTS_TEXT;
  const counts = Array.from({ length: Math.max(1, data.numCounts) }, (_, i) => i + 1);
  const name = (/** @type {string} */ pattern, /** @type {string} */ who, /** @type {number} */ n) => pattern.replace('{name}', who).replace('{n}', String(n));
  const votes = counts.flatMap((n) => [
    ...data.candidates.filter((c) => data.areas.some((a) => votesOf(a, c.id, n) !== null)).flatMap((c) => [
      { label: name(T.candidateCount, c.name, n), of: (/** @type {Area} */ a) => (a.reportedFor && n === 1 ? null : votesOf(a, c.id, n)) },
      ...(n === 1 ? [{ label: name(T.candidateShare, c.name, n), of: (/** @type {Area} */ a) => (a.reportedFor ? null : percent(votesOf(a, c.id, 1), a.validPoll)) }] : []),
    ]),
    ...(data.areas.some((a) => (a.nonTransferable[n - 1] ?? null) !== null) ? [{ label: name(T.candidateCount, T.nonTransferable, n), of: (/** @type {Area} */ a) => a.nonTransferable[n - 1] ?? null }] : []),
  ]);
  const poll = /** @type {const} */ ([['electorate', T.electorate], ['totalPoll', T.totalPoll], ['turnoutPct', T.turnout], ['spoiled', T.spoilt], ['validPoll', T.validPoll]]);
  return chartCsv({
    columns: [{ label: data.areaLabel || CHART_TEXT.area }, ...poll.map(([, label]) => ({ label })), ...votes.map(({ label }) => ({ label }))],
    rows: data.areas.map((a) => [a.name, ...poll.map(([key]) => (a.reportedFor ? null : a[key])), ...votes.map((v) => v.of(a))]),
  });
}
