/**
 * A statistic's areas in order of their figures, and its figure for the whole place, for its Details
 * page. Pure: ui/map-details.js fetches the figures when the reader asks for them.
 */
import { overlayParts, statisticFor, toNumber, formatNumber, isPercentEntry } from './census-overlay.mjs';

/** @typedef {import('./census-overlay.mjs').CensusEntry} CensusEntry */
/** @typedef {import('./census-overlay.mjs').CsvRow} CsvRow */
/** @typedef {{ name: string, text: string }} RankedArea */
/** The areas, highest first: all of them, or the first and last ten; the overall figure, '' where there is none. @typedef {{ all: RankedArea[], highest: RankedArea[], lowest: RankedArea[], overall: string }} StatisticRanks */

const ENDS = 10;

/**
 * A statistic's areas, each once. Two areas counted as one (Antrim and Down, with Belfast) have the
 * same name and figures on both their rows; Small Areas the CSO joined share one Areas2016.
 * @param {CensusEntry} entry @param {Map<string, CsvRow[]>} tables each CSV's rows
 * @returns {CsvRow[]}
 */
export function statisticAreas(entry, tables) {
  const keys = overlayParts(entry).map((part) => part.csvKeyColumn);
  /** @type {Map<string, CsvRow>} */
  const areas = new Map();
  for (const { csv, csvKeyColumn } of overlayParts(entry)) {
    for (const row of tables.get(csv) || []) {
      if (!String(row[csvKeyColumn] ?? '').trim()) continue;
      const name = areaName(entry, row);
      // The people outside every settlement are not an area.
      if (/^elsewhere in/i.test(name)) continue;
      if (row['Areas2016']) areas.set(String(row['Areas2016']), row);
      else areas.set(name ? JSON.stringify(Object.entries(row).filter(([column]) => !keys.includes(column))) : String(row[csvKeyColumn]), row);
    }
  }
  return [...areas.values()];
}

/** @param {CensusEntry} entry @param {CsvRow} row */
function areaName(entry, row) {
  const name = String(row['Areas2016'] || (entry.areaNameColumn && row[entry.areaNameColumn]) || row['Geography'] || row['District'] || row[entry.csvKeyColumn || entry.joinKey] || '').trim().replaceAll('_', ' ');
  // A Small Area's code says nothing by itself: the Electoral Division it is in comes first.
  if (row['ElectoralDivision'] && row['ElectoralDivision'] !== name && /^[\dA-Z]/.test(name) && /\d/.test(name)) return `${row['ElectoralDivision']} (${name})`;
  return row['District'] && row['County'] ? `${name}, ${row['County']}` : name;
}

/**
 * The figure for the whole place: the areas' counts added up. None for a figure that does not add
 * up (an average, a rate, a change), for estimates, for towns and villages (which leave out the
 * country around them), where any area has no figure, or for the 2016 Small Areas (one was divided
 * between its neighbours, so they add up to a little less than the state).
 * @param {CensusEntry} entry @param {CsvRow[]} areas
 */
function overallFigure(entry, areas) {
  if (entry.estimate || /^Settlement/.test(entry.areaType || '') || areas.some((row) => row['Areas2016'])) return '';
  const sum = (/** @type {string} */ column) => areas.reduce((n, row) => n + toNumber(row[column]), 0);
  if (entry.unit === 'count') {
    const total = sum(entry.valueColumn);
    return Number.isFinite(total) ? formatNumber(total) : '';
  }
  const bare = entry.valueColumn.replace(/_pct$/i, '');
  const top = entry.numeratorColumn || (bare !== entry.valueColumn ? bare : '');
  const whole = entry.denominator?.column;
  if (entry.unit !== 'percent' || !top || !whole) return '';
  const share = (100 * sum(top)) / sum(whole);
  return Number.isFinite(share) ? formatNumber(share, { decimals: 1, percent: true }) : '';
}

/** Whether a statistic's areas can be put in order: deprivation tenths and scores tie, or mean nothing side by side, as do the shares of different categories. @param {CensusEntry} entry */
export const canRank = (entry) => entry.unit !== 'index' && entry.mode !== 'most-common';

/** @param {CensusEntry} entry @param {Map<string, CsvRow[]>} tables @returns {StatisticRanks} */
export function statisticRanks(entry, tables) {
  const areas = statisticAreas(entry, tables);
  const ranked = areas.map((row) => ({ name: areaName(entry, row), value: toNumber(row[entry.valueColumn]), text: String(statisticFor(entry, row)?.valueText || '') }))
    .filter((area) => Number.isFinite(area.value))
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
    .map(({ name, text }) => ({ name, text: isPercentEntry(entry) && !text.includes('%') ? `${text}%` : text }));
  const few = ranked.length <= 2 * ENDS;
  return { all: few ? ranked : [], highest: few ? [] : ranked.slice(0, ENDS), lowest: few ? [] : ranked.slice(-ENDS), overall: areas.length ? overallFigure(entry, areas) : '' };
}

/** The Census Explorer's topic for each theme. */
const EXPLORER_TOPICS = /** @type {Record<string, string>} */ ({
  population: 'population', age: 'population', birthplace: 'birthplace', education: 'education', ethnicity: 'identity', health: 'health', households: 'households',
  housing: 'housing', identity: 'identity', language: 'language', religion: 'religion', travel: 'transport', work: 'work',
});

/** The Census Explorer's tables on a statistic's subject, for a recent census figure of one part of Ireland; else ''. @param {CensusEntry & { provider?: string | string[] }} entry */
export function censusExplorerUrl(entry) {
  const topic = EXPLORER_TOPICS[entry.theme || ''];
  const provider = [entry.provider || []].flat().join();
  if (!topic || !/\bCensus\b/.test(entry.source?.title || '')) return '';
  if (entry.jurisdiction === 'ni' && provider === 'NISRA' && [2001, 2011, 2021].includes(Number(entry.year))) return `/pages/census-explorer#tab=tables&top=${topic}&y=${entry.year}`;
  if (entry.jurisdiction === 'roi' && provider === 'CSO' && [2011, 2016, 2022].includes(Number(entry.year))) return `/pages/census-explorer#tab=roi&rt=${topic}&ry=${entry.year}`;
  return '';
}
