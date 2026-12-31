/**
 * Census statistic overlays (data/database/data-entries.json) on the MapLibre map.
 *
 * A statistic is a CSV of figures, one row per area, drawn on a boundary layer that is
 * already on the map engine (lgd-2012, wards-2012, dz-2021 ...). The join is a property
 * the boundary's vector tiles carry -- a real code, not the tiles' promoteId, which on some
 * layers is an OBJECTID or a row number that means nothing to the CSV:
 *
 *   entry.joinKey        the tile property            (LGDCode, WardCode, DZ2021_cd ...)
 *   entry.csvKeyColumn   the CSV column holding it    (defaults to joinKey)
 *   entry.joinCrosswalk  optional JSON {tileKey, map: {csvKey: tileValue}} for a layer
 *                        whose tiles do not carry the CSV's key at all (wards-1972: the
 *                        CSV is keyed by W72_ID, the tiles carry civ_fid)
 *
 *
 * A statistic on a grouped map (eds-2022: four provinces) lists the group's maps in entry.parts,
 * one item a boundary map; a part takes the entry's csv and join unless it has its own
 * (overlayParts). The parts are loaded and taken off together, under one set of classes.
 *
 * The figures are put into classes (statistic-classes.mjs: entry.breaks, or round limits fitted to
 * the figures), and each class takes a colour from entry.ramp. The map is coloured
 * with one MapLibre `match` expression from the joined key to its class colour, so the
 * colouring holds at every zoom and on every tile as it arrives, with no per-feature state.
 *
 * Shared by the map (packages/map/app/maplibre-main-adapter.js), its legend and feature details
 * (packages/map/app/app.js, packages/map/src/ui-controller.js) and the Browse and catalogue builders. Pure: no DOM.
 */
import { CENSUS_NO_DATA_FILL, CENSUS_RAMPS, MAP_COLOURS } from './views/colours.mjs';

import { withPieces } from '../../core/src/csv.mjs';
import { siteNumber } from '../../core/src/format.js';
export { parseCsv } from '../../core/src/csv.mjs';
import { roundTo, statisticClasses } from './statistic-classes.mjs';

/** @typedef {{ name: string, short: string, url: string }} Licence */

/**
 * A census statistic: one entry of data/database/data-entries.json, the fields read here.
 * @typedef {{
 *   id: string,
 *   name?: string,
 *   description?: string,
 *   category?: string,
 *   geography: string,
 *   csv?: string,
 *   joinKey: string,
 *   csvKeyColumn?: string,
 *   valueColumn: string,
 *   valueLabel?: string,
 *   numeratorColumn?: string,
 *   denominator?: { column?: string, label?: string } | null,
 *   tableColumns?: string[],
 *   areaNameColumn?: string,
 *   domain?: number[],
 *   ramp?: string,
 *   logarithmic?: boolean,
 *   classCount?: number,
 *   classLabels?: string[],
 *   licence?: string | Licence,
 *   source?: { licence?: string | Licence, title?: string, url?: string },
 *   joinCrosswalk?: string,
 *   parts?: OverlayPart[],
 *   breaks?: number[],
 *   legendNote?: string,
 *   noFigureNote?: string,
 *   noteFields?: import('./views/statistic-notes.mjs').StatisticNoteFacts['noteFields'],
 *   noteTable?: import('./views/statistic-notes.mjs').StatisticNoteFacts['noteTable'],
 *   columnLabels?: Record<string, string>,
 *   cellText?: Record<string, Record<string, string>>,
 *   topic?: string,
 *   topicLabel?: string,
 *   theme?: string,
 *   year?: number,
 *   period?: string,
 *   areaType?: string,
 *   jurisdiction?: 'ni' | 'roi' | 'ireland',
 *   table?: string,
 *   unit?: 'percent' | 'count' | 'density' | 'ratio' | 'index' | 'years' | 'pounds' | 'euro' | 'rate' | 'change',
 *   estimate?: boolean,
 *   provider?: string | string[],
 *   mode?: 'most-common',
 *   grouping?: string
 * }} CensusEntry
 */
/** A boundary map a statistic is drawn on, and how its figures join to it. @typedef {{ geography: string, joinKey?: string, csv?: string, csvKeyColumn?: string, joinCrosswalk?: string }} OverlayPart */

/**
 * One row of a statistic's CSV (parseCsv), by column name.
 * @typedef {Record<string, unknown>} CsvRow
 */
/**
 * One class of the overlay's legend: values from min (inclusive) to max (exclusive), once
 * rounded to `decimals` places, the precision its label shows.
 * @typedef {{ min: number, max: number, decimals: number, colour: string, label: string, from?: string }} OverlayClass
 */
/** @typedef {ReturnType<typeof joinRows>} JoinedRows */

// The ramps (Matplotlib samples) and the no-figure fill are the colours registry's
// (data/registries/colours.json ramps.census and ramps.censusNoData, with the colours' history),
// read through packages/map/src/views/colours.mjs.
/** @type {Record<string, string[]>} */
export const RAMPS = CENSUS_RAMPS;

/** What an area with no figure is filled with: nothing, so the outline alone shows it. */
export const NO_DATA_FILL = CENSUS_NO_DATA_FILL;

export const LICENCES = {
  ogl: { name: 'Open Government Licence v3.0', short: 'OGL v3.0', url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/' },
  ccby: { name: 'Creative Commons Attribution 4.0 International', short: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' }
};

/**
 * @param {string} a
 * @param {string} b
 * @param {number} t
 */
function lerpHex(a, b, t) {
  const ai = parseInt(a.slice(1), 16);
  const bi = parseInt(b.slice(1), 16);
  /**
   * @param {number} x
   * @param {number} s
   */
  const ch = (x, s) => (x >> s) & 255;
  /** @param {number} s */
  const mix = (s) => Math.round(ch(ai, s) + (ch(bi, s) - ch(ai, s)) * t);
  return `#${((1 << 24) | (mix(16) << 16) | (mix(8) << 8) | mix(0)).toString(16).slice(1).toUpperCase()}`;
}

/**
 * @param {string} rampName
 * @param {unknown} t  0 to 1
 */
export function rampSample(rampName, t) {
  const stops = RAMPS[rampName] || /** @type {string[]} */ (RAMPS['viridis']);
  const x = Math.max(0, Math.min(1, Number(t) || 0)) * (stops.length - 1);
  const i = Math.floor(x);
  if (i >= stops.length - 1) return stops[stops.length - 1];
  return lerpHex(/** @type {string} */ (stops[i]), /** @type {string} */ (stops[i + 1]), x - i);
}

/** @param {unknown} raw */
export function toNumber(raw) {
  if (raw === null || raw === undefined || raw === '') return NaN;
  const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/,/g, ''));
  return Number.isFinite(n) ? n : NaN;
}

/** @param {unknown} column */
export function isPercentColumn(column) {
  return /(_pct$|percent|%)/i.test(String(column || ''));
}

/**
 * @param {unknown} value
 * @param {{ decimals?: number | null, percent?: boolean }} [options]
 */
export function formatNumber(value, { decimals = /** @type {number | null} */ (null), percent = false } = {}) {
  const n = toNumber(value);
  if (!Number.isFinite(n)) return '';
  const opts = decimals === null
    ? (Number.isInteger(n) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: percent ? 1 : 0, maximumFractionDigits: 2 })
    : { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
  const text = siteNumber(n, opts);
  return percent ? `${text}%` : text;
}

/**
 * A CSV cell for a reader: counts whole, rates to two places, percentages with a %.
 * @param {unknown} column
 * @param {unknown} raw
 */
export function formatCell(column, raw) {
  if (raw === null || raw === undefined || raw === '') return '';
  const n = toNumber(raw);
  if (!Number.isFinite(n) || !/^-?\d/.test(String(raw).trim())) return String(raw);
  return formatNumber(n, { percent: isPercentColumn(column) });
}

/**
 * A coded cell as readers see it (entry.cellText; w62-1901-cork): {Column} is another cell of the
 * row, and a part in [ ... ] is left out when a cell it names is blank.
 * @param {string} template
 * @param {Record<string, unknown>} row
 * @returns {string}
 */
export function fillCellText(template, row) {
  const cell = (/** @type {string} */ name) => String(row[name] ?? '').trim();
  return template
    .replace(/\[([^\]]*)\]/g, (_, part) => ([...String(part).matchAll(/\{(\w+)\}/g)].every((m) => cell(String(m[1]))) ? part : ''))
    .replace(/\{(\w+)\}/g, (_, name) => cell(name));
}

/** @type {Record<string, string>} */
const COLUMN_LABELS = {
  AllUsualResidents: 'All usual residents',
  AllHouseholds: 'All households',
  PopulationDensity: 'Population density (people per hectare)',
  AverageHouseholdSize: 'Average household size (people)',
  BornInNI: 'Born in Northern Ireland',
  SomeIrish: 'Some knowledge of Irish',
  SomeUlsterScots: 'Some knowledge of Ulster-Scots',
  CatholicBackground: 'Catholic (religion or brought up in)',
  LimitingCondition: 'Day-to-day activities limited by a long-term condition',
  ProvidesUnpaidCare: 'Provides unpaid care',
  NoCar: 'No car or van',
  OwnerOccupied: 'Owner occupied',
  SocialRented: 'Social rented',
  PrivateRented: 'Private rented or rent free',
  NoQuals: 'No qualifications',
  Level4Plus: 'Level 4 qualifications or above',
  WorkFromHome: 'Works mainly at or from home',
  MDM_rank: 'Multiple Deprivation Measure rank (1 = most deprived)',
  MDM_decile: 'Multiple Deprivation Measure decile (1 = most deprived)',
  Income_rank: 'Income domain rank',
  Employment_rank: 'Employment domain rank',
  Age_10_19: 'Aged 10 to 19',
  Median_age: 'Median age (years)',
  Catholic_background: 'Catholic (religion or brought up in)',
  Protestant_background: 'Protestant and other Christian (religion or brought up in)',
  NSSeC_higher: 'Higher socio-economic classes (NS-SeC 1 to 3)',
  pop_1971_persons: 'Population 1971',
  pop_1981_persons: 'Population 1981',
  pop_change_pct: 'Change 1971 to 1981 (%)',
  MDM_score: 'Multiple Deprivation Measure score',
  EDM_score: 'Economic Deprivation Measure score',
  EDM_rank: 'Economic Deprivation Measure rank (1 = most deprived)',
  EDM_decile: 'Economic Deprivation Measure decile (1 = most deprived)',
  LivingEnv_rank: 'Living Environment domain rank',
  LivingEnv_decile: 'Living Environment domain decile',
  HP_rel: 'Relative index score (0 = national average)',
  HP_label: 'Pobal category',
  HP_cat: 'Relative index category (1 = extremely disadvantaged)',
  AgeDep_pct: 'Age dependency (%)',
  LoneParent_pct: 'Lone parents (%)',
  EduPrimaryOnly_pct: 'Primary education only (%)',
  EduThirdLevel_pct: 'Third-level education (%)',
  UnempMale_pct: 'Male unemployment (%)',
  UnempFemale_pct: 'Female unemployment (%)',
  PopChange_pct: 'Population change since the previous census (%)',
  Pobal_match_share: "Share of the area matched to Pobal's ED",
  Pobal_ED_name: "Pobal's name for the ED",
  Pobal_merged: 'Pobal published it merged with a neighbour',
  COUNTY_NAME: 'County',
  ED_NAME: 'Electoral Division',
  SOA_name: 'Super Output Area',
  LGD2014: 'District (2014)',
  LGD1992: 'District (1992)',
  UrbanRural2015: 'Urban or rural (2015)',
  LGD: 'District',
  District: 'District',
  Total: 'Total'
};

/**
 * "SomeIrish_pct" -> "Some knowledge of Irish (%)"; unknown columns are split on case.
 * @param {unknown} column
 */
export function columnLabel(column) {
  const col = String(column || '');
  if (COLUMN_LABELS[col]) return COLUMN_LABELS[col];
  const pct = /_pct$/i.test(col);
  const base = col.replace(/_pct$/i, '');
  const words = COLUMN_LABELS[base] || base
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .replace(/([0-9])([A-Za-z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((w, i) => (i && /^[A-Z][a-z]+$/.test(w) ? w.toLowerCase() : w))
    .join(' ');
  return pct ? `${words} (%)` : words;
}

/** Whether a statistic's figures are percentages. @param {CensusEntry | null | undefined} entry */
export function isPercentEntry(entry) {
  return entry?.unit === 'percent' || isPercentColumn(entry?.valueColumn);
}

/** The ramp for figures either side of zero. */
const CHANGE_RAMP = 'change';

/** Ramps whose middle colour means the middle of entry.domain, so a class is coloured by its value, in classes of this size. */
const VALUE_RAMPS = new Map([['protestant-catholic', 10]]);

/**
 * The classes a statistic is drawn in: one a value for a decile or a named scale; else
 * entry.breaks, or round limits fitted to the figures (statistic-classes.mjs). With no figures
 * given, the limits are fitted to an even spread over entry.domain.
 * @param {CensusEntry | null | undefined} entry
 * @param {number[]} [figures]
 * @returns {OverlayClass[]}
 */
export function overlayClasses(entry, figures = []) {
  const [lo, hi] = /** @type {[number, number]} */ ((Array.isArray(entry?.domain) ? entry.domain : [0, 1]).map(Number));
  const ramp = entry?.ramp || 'viridis';
  const span = hi - lo;
  // entry.classLabels names the values of a categorical scale (Pobal's eight HP categories):
  // one class a value, labelled "1 Extremely disadvantaged (below -30)".
  const named = Array.isArray(entry?.classLabels) ? entry.classLabels : null;
  if (Number.isInteger(lo) && Number.isInteger(hi) && span > 0 && span <= 11 && (named || (!entry?.breaks && /(decile|quintile|band|category)$/i.test(entry?.valueColumn || '') && figures.every(Number.isInteger)))) {
    return Array.from({ length: span + 1 }, (_, i) => ({
      min: lo + i,
      max: lo + i + 1,
      decimals: 0,
      colour: /** @type {string} */ (rampSample(ramp, i / span)),
      label: named?.[i] ? `${lo + i} ${named[i]}` : String(lo + i)
    }));
  }
  const values = figures.length ? figures : Array.from({ length: 101 }, (_, i) => (entry?.logarithmic && lo > 0 ? lo * (hi / lo) ** (i / 100) : lo + (span * i) / 100));
  const percent = isPercentEntry(entry);
  const classes = statisticClasses(values, {
    breaks: entry?.breaks,
    form: percent ? 'percent' : entry?.unit === 'pounds' || entry?.unit === 'euro' ? entry.unit : 'plain',
    whole: entry?.unit === 'count' || (!percent && figures.length > 0 && figures.every(Number.isInteger)),
    signed: entry?.unit === 'change',
    skewed: Boolean(entry?.logarithmic),
    most: entry?.classCount,
    step: VALUE_RAMPS.get(ramp)
  });
  const furthest = Math.max(2, ...classes.map((cls) => Math.abs(cls.side || 0)));
  return classes.map(({ min, max, decimals, label, from, side }, i) => {
    // A value ramp: by where the class lies in the domain. Either side of zero: by how many
    // classes from zero. Otherwise: low to high.
    const at = VALUE_RAMPS.has(ramp) ? ((Math.max(min, lo) + Math.min(max, hi)) / 2 - lo) / span
      : side !== null ? 0.5 + side / furthest / 2
        : classes.length === 1 ? 0.5 : i / (classes.length - 1);
    const colour = /** @type {string} */ (rampSample(side !== null && !VALUE_RAMPS.has(ramp) ? CHANGE_RAMP : ramp, at));
    return { min, max, decimals, colour, label, from };
  });
}

/**
 * The class a figure is in, or -1 when it is no figure.
 * @param {OverlayClass[]} classes
 * @param {unknown} value
 */
export function classIndexFor(classes, value) {
  const n = toNumber(value);
  if (!Number.isFinite(n) || !classes.length) return -1;
  const rounded = roundTo(n, /** @type {OverlayClass} */ (classes[0]).decimals);
  const i = classes.findIndex((cls) => rounded < cls.max);
  return i < 0 ? classes.length - 1 : i;
}

/**
 * The boundary maps a statistic is drawn on, each with its whole join: entry.parts, or the entry's
 * own geography.
 * @param {CensusEntry} entry
 * @returns {Array<{ geography: string, joinKey: string, csv: string, csvKeyColumn: string, joinCrosswalk: string }>}
 */
export function overlayParts(entry) {
  const parts = entry.parts?.length ? entry.parts : [{ geography: entry.geography }];
  return parts.map((part) => {
    const joinKey = part.joinKey || entry.joinKey;
    return {
      geography: part.geography,
      joinKey,
      csv: part.csv || entry.csv || '',
      csvKeyColumn: part.csvKeyColumn || entry.csvKeyColumn || joinKey,
      joinCrosswalk: part.joinCrosswalk || entry.joinCrosswalk || ''
    };
  });
}

/**
 * Join a statistic's rows to its tiles. Returns the tile property to match on and, per row,
 * the tile value it is drawn under. `crosswalk` is the parsed joinCrosswalk, if any.
 * @param {{ joinKey: string, csvKeyColumn?: string }} entry  the entry, or one of its parts (overlayParts)
 * @param {CsvRow[]} rows
 * @param {{ tileKey?: string, map?: { [key: string]: unknown } } | null} [crosswalk]
 */
export function joinRows(entry, rows, crosswalk = null) {
  const csvKey = entry.csvKeyColumn || entry.joinKey;
  const tileKey = crosswalk?.tileKey || entry.joinKey;
  /** @type {Map<string, CsvRow>} */
  const byTileValue = new Map();
  /** @type {string[]} */
  const unmatched = [];
  for (const row of withPieces(rows)) {
    const key = String(row[csvKey] ?? '').trim();
    if (!key) continue;
    const tileValue = crosswalk ? crosswalk.map?.[key] : key;
    if (tileValue === undefined || tileValue === null || tileValue === '') { unmatched.push(key); continue; }
    byTileValue.set(String(tileValue), row);
  }
  return { tileKey, byTileValue, unmatched };
}

/** Whether a row is of a second shape of a place: it answers a click with the place's figures, and is neither counted nor coloured. @param {CsvRow} row */
const drawnAgain = (row) => Boolean(row['Same_ground_as']);

/**
 * Every area's row, once: parts that share a CSV share its rows. A piece of a townland is coloured with it, and not counted again.
 * @param {JoinedRows[]} joins  one a part
 * @returns {CsvRow[]}
 */
export function overlayRows(joins) {
  return [...new Set(joins.flatMap((joined) => [...joined.byTileValue.values()]))].filter((row) => !drawnAgain(row) && !row['Part_of']);
}

/**
 * Every area's figure, once.
 * @param {CensusEntry} entry
 * @param {JoinedRows[]} joins  one a part
 * @returns {number[]}
 */
export function overlayFigures(entry, joins) {
  return overlayRows(joins).map((row) => toNumber(row[entry.valueColumn])).filter(Number.isFinite);
}

/**
 * One MapLibre fill-color expression: the tile's key -> its class colour, else no fill.
 * @param {CensusEntry} entry
 * @param {JoinedRows} joined
 * @param {OverlayClass[]} classes
 */
export function fillColorExpression(entry, joined, classes) {
  const groups = classes.map(() => /** @type {string[]} */ ([]));
  for (const [tileValue, row] of joined.byTileValue) {
    const i = drawnAgain(row) ? -1 : classIndexFor(classes, row[entry.valueColumn]);
    if (i >= 0) /** @type {string[]} */ (groups[i]).push(tileValue);
  }
  const expr = ['match', ['to-string', ['get', joined.tileKey]]];
  classes.forEach((cls, i) => { if (/** @type {string[]} */ (groups[i]).length) expr.push(/** @type {string[]} */ (groups[i]), cls.colour); });
  if (expr.length === 2) return NO_DATA_FILL;
  expr.push(NO_DATA_FILL);
  return expr;
}

/** "Households with no car or van, 2021": a statistic's short name, without its areas.
 * @param {CensusEntry} entry */
export function statisticTitle(entry) {
  const when = entry.year || entry.period;
  return entry.topicLabel ? `${entry.topicLabel}${when ? `, ${when}` : ''}` : entry.name || entry.id;
}

const POINTS = /^Percentage points\.\s*/;

/** What the figures count, where the ranges do not say ("people per hectare", "1 = most deprived"),
 * from the bracket that ends the value's label; '' when there is none.
 * @param {CensusEntry} entry */
export function statisticUnit(entry) {
  // A change's unit may open its note instead ("Percentage points. Shared ownership is not included.").
  if (POINTS.test(entry.legendNote || '')) return 'percentage points';
  const unit = /\(([^()]+)\)$/.exec(entry.valueLabel || columnLabel(entry.valueColumn))?.[1] || '';
  return unit === '%' ? '' : unit;
}

/** The unit as the strip under the map says it, beside limits with no % ("%", "people", "per 1,000").
 * @param {CensusEntry} entry */
export function statisticUnitShort(entry) {
  const unit = statisticUnit(entry);
  if (unit) return unit === 'percentage points' ? '% points' : /^[£€]$/.test(unit) ? '' : unit.replace(/^people per/, 'per');
  if (isPercentEntry(entry)) return '%';
  if (entry.unit === 'count') return /household/.test(entry.topic || '') ? 'households' : 'people';
  if (entry.unit === 'ratio' || /household-size|class-size/.test(entry.topic || '')) return ({ 'primary-class-size': 'pupils', 'cars-per-household': 'cars and vans', 'rooms-per-household': 'rooms' })[entry.topic || ''] || 'people';
  if (entry.unit === 'years') return 'years';
  return /\bper (?:[\d,]+|km²|hectare)/.exec(`${entry.valueLabel || ''} ${entry.topicLabel || ''}`)?.[0] || '';
}

/** What a reader needs to know not to misread the map. @param {{ legendNote?: string, noFigureNote?: string }} entry @returns {string[]} */
export function statisticNotes(entry) {
  // The unit a note opens with is on the legend itself (statisticUnit, or the % of the ranges).
  return [entry.legendNote?.replace(POINTS, '').replace(/^Per cent\.\s*/, ''), entry.noFigureNote].filter((note) => typeof note === 'string' && note !== '').map(String);
}

/**
 * How many areas fall in each class, for the legend.
 * @param {number[]} figures  overlayFigures
 * @param {OverlayClass[]} classes
 */
export function classCounts(figures, classes) {
  const counts = classes.map(() => 0);
  for (const figure of figures) /** @type {number} */ (counts[classIndexFor(classes, figure)]) += 1;
  return counts;
}

/**
 * The licence a statistic is published under: its own, else its publisher's.
 * @param {CensusEntry | null | undefined} entry
 * @returns {Licence | null}
 */
export function licenceFor(entry) {
  const own = entry?.source?.licence || entry?.licence;
  if (own && typeof own === 'object') return own;
  if (typeof own === 'string') {
    if (/cc[ -]?by|creative commons/i.test(own)) return LICENCES.ccby;
    if (/ogl|open government/i.test(own)) return LICENCES.ogl;
  }
  const text = `${entry?.source?.title || ''} ${entry?.source?.url || ''}`;
  if (/\bCSO\b|Central Statistics Office|cso\.ie/i.test(text)) return LICENCES.ccby;
  if (/NISRA|nisra\.gov\.uk|Registrar General Northern Ireland|Northern Ireland Census/i.test(text)) return LICENCES.ogl;
  return null;
}

/**
 * The figures a feature details pane shows for one area: the mapped value, and where the
 * statistic is a share, its count and the total it is a share of.
 * @param {CensusEntry | null | undefined} entry
 * @param {CsvRow | null | undefined} row
 */
export function statisticFor(entry, row) {
  if (!entry || !row) return null;
  const valueColumn = entry.valueColumn;
  const value = toNumber(row[valueColumn]);
  const percent = isPercentEntry(entry);
  const denominator = entry.denominator || null;
  const numeratorColumn = entry.numeratorColumn
    || (percent && valueColumn.replace(/_pct$/i, '') in row ? valueColumn.replace(/_pct$/i, '') : null);
  const denominatorValue = denominator?.column ? toNumber(row[denominator.column]) : NaN;
  const numeratorValue = numeratorColumn ? toNumber(row[numeratorColumn]) : NaN;
  const skip = new Set(['Geography', 'GeographyCode', entry.csvKeyColumn || entry.joinKey, entry.joinKey, valueColumn, numeratorColumn, denominator?.column].filter(Boolean));
  const other = (entry.tableColumns || [])
    .filter((c) => !skip.has(c) && row[c] !== undefined && row[c] !== '')
    .map((c) => {
      const coded = entry.cellText?.[c]?.[String(row[c]).trim()];
      return { column: c, label: entry.columnLabels?.[c] || columnLabel(c), text: coded === undefined ? formatCell(c, row[c]) : fillCellText(coded, row) };
    });
  let summary = '';
  if (Number.isFinite(numeratorValue) && Number.isFinite(denominatorValue)) {
    // A finite denominatorValue means denominator.column was read.
    summary = `${formatNumber(numeratorValue)} of ${formatNumber(denominatorValue)} ${/** @type {{ label?: string }} */ (denominator).label || ''}`.trim();
  } else if (Number.isFinite(denominatorValue)) {
    summary = `of ${formatNumber(denominatorValue)} ${/** @type {{ label?: string }} */ (denominator).label || ''}`.trim();
  } else if (denominator?.label && percent) {
    summary = `of ${denominator.label}`;
  }
  return {
    entryId: entry.id,
    // A table with no Geography column names its area in entry.areaNameColumn (SOA_name, ED_NAME).
    areaName: String(row['Geography'] ?? (entry.areaNameColumn ? row[entry.areaNameColumn] : '') ?? '').trim(),
    valueColumn,
    valueLabel: entry.valueLabel || columnLabel(valueColumn),
    value: Number.isFinite(value) ? value : null,
    valueText: Number.isFinite(value) ? formatNumber(value, { percent }) : formatCell(valueColumn, row[valueColumn]),
    // A blank cell: the area is in the table and its figure is withheld or not given.
    missing: String(row[valueColumn] ?? '').trim() === '',
    numeratorLabel: numeratorColumn ? columnLabel(numeratorColumn) : null,
    numeratorText: Number.isFinite(numeratorValue) ? formatNumber(numeratorValue) : null,
    denominatorLabel: denominator?.label || null,
    denominatorText: Number.isFinite(denominatorValue) ? formatNumber(denominatorValue) : null,
    summary,
    other
  };
}

/**
 * The id one part of a statistic is loaded under, as a member of the statistic's group.
 * @param {string} entryId
 * @param {string} geography
 */
export const overlayPartId = (entryId, geography) => `${entryId}${PART_MARK}${geography}`;

/**
 * The statistic and boundary map of a part's id (overlayPartId), or null for any other id.
 * @param {string} id
 */
export function parseOverlayPartId(id) {
  const at = id.indexOf(PART_MARK);
  return at > 0 ? { entryId: id.slice(0, at), geography: id.slice(at + PART_MARK.length) } : null;
}

/**
 * The runtime layer a statistic, or one of its parts, is drawn as: the boundary map's tiles under
 * its own id.
 * @param {CensusEntry} entry
 * @param {import('../../types/index.js').LayerEntry} geographyLayer
 * @param {{ id?: string, geography?: string }} [part]  the part's id and boundary map
 */
export function overlayRuntimeLayer(entry, geographyLayer, { id = entry.id, geography = entry.geography } = {}) {
  return {
    ...geographyLayer,
    id: `${id}-census-overlay`,
    sourceMapId: entry.id,
    name: entry.name,
    description: entry.description,
    category: entry.category || geographyLayer.category,
    loadable: true,
    censusOverlay: entry,
    geographyId: geography,
    style: { ...(geographyLayer.style || {}), color: MAP_COLOURS.censusOutline, weight: 0.6, fillColor: MAP_COLOURS.censusFill, fillOpacity: 0.8, ...(entry.areaType === 'Townland' ? { outlineFrom: TOWNLANDS_OUTLINED_FROM } : {}) },
    // Districts, wards and towns keep their names. Thousands of Small Areas, Data Zones and
    // Super Data Zones are labelled by code ("N00001508") or by a zone name, which buries the
    // colours a reader came for; their names are in the details on a click. So are townlands'.
    labelProperty: UNLABELLED_GEOGRAPHIES.has(geography) || entry.areaType === 'Townland' ? null : geographyLayer.labelProperty,
    duplicateFeatureIds: geographyLayer['duplicateFeatureIds']
  };
}

/** Stands between a statistic's id and its part's boundary map; no published id holds a colon. */
const PART_MARK = '::';

/** The zoom at which townlands' outlines begin to show. */
const TOWNLANDS_OUTLINED_FROM = 9;

const UNLABELLED_GEOGRAPHIES = new Set(['sa-2011', 'dz-2021', 'sdz-2021', 'oa-2001', 'soa-2011', 'roi-small-areas-2011', 'roi-small-areas-2022']);

export const OVERLAY_FILL_OPACITY = 0.8;
