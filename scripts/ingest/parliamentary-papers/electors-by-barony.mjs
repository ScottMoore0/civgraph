// @ts-check
/**
 * The electors of the counties by barony, joined to the baronies of the map.
 *
 * electors-baronies.csv gives the barony of the 1831 census each name in the returns is. The names were not joined
 * on their spelling alone: the paper of 1844 prints the men aged 20 and over of each barony in 1831, and they are
 * the census's own figures, less the boroughs. From there the map is that of the 1831 census
 * (census/explorer/ireland-1821-1831-barony-areas.csv): one figure where parishes moved between baronies, and none
 * where a city boundary cuts one.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { REPO_ROOT } from '@civgraph/config/node';
import { baronyLabel, blankOf } from '../census/density-1821-1831.mjs';

/** @typedef {{ area: string, page: string, figures: string[], note: string }} Line */
/** @typedef {{ census: string, baronies: string, civ_fid: string, map_names: string, shown: string }} Area */

const read = (/** @type {string} */ file) => /** @type {Record<string, string>[]} */ (parseCsv(readFileSync(path.join(REPO_ROOT, file), 'utf8')).rows);
const areas = () => /** @type {Area[]} */ (/** @type {unknown} */ (read('scripts/ingest/census/explorer/ireland-1821-1831-barony-areas.csv'))).filter((a) => a.census === '1831');
/** The counties of cities and towns, whose electors were their own, and the liberties the later lists leave out. */
const APART = /(City|Town)$|^Kilmallock Liberties$/;

/** The note of a county whose baronies add up to far more than its electors: names no longer entitled were counted. */
const DISPUTED = /^The baronies of /;

/** The lines of a return under the 1831 baronies they are. @param {Line[]} lines */
export function byBarony(lines) {
  const names = new Map(read('scripts/ingest/parliamentary-papers/electors-baronies.csv').map(({ county, barony_in_the_paper: name, barony_1831: barony }) => [`${name}, ${county}`, `${county}|${barony}`]));
  /** @type {Map<string, Line[]>} */
  const by = new Map();
  for (const line of lines) {
    const barony = names.get(line.area);
    if (!barony) throw new Error(`${line.area}: not in electors-baronies.csv`);
    by.set(barony, [...(by.get(barony) ?? []), line]);
  }
  return by;
}

const isFigure = (/** @type {string | undefined} */ f) => f !== undefined && /^(\d+|-)$/.test(f);

/** @param {{ columns: string[], lines: Line[] }} r @param {{ year: number, column: string, columns: string[] }} of */
export function baronyTable(r, of) {
  const by = byBarony(r.lines);
  const columns = [of.column, ...of.columns];
  const share = of.column === 'Tenements';
  /** @type {string[][]} */
  const rows = [];
  const combined = [];
  const used = new Set();
  const missing = [];
  for (const area of areas()) {
    // The two baronies the returns count as one, Brawney and Clonlonan, are one line here.
    const keys = area.baronies.split(';').filter(Boolean).map((k) => k.replace("'s County|", "'s|"));
    const lines = keys.map((k) => by.get(k) ?? by.get([...by.keys()].find((name) => name.split('|')[0] === k.split('|')[0] && String(name.split('|')[1]).split(';').includes(String(k.split('|')[1]))) ?? ''));
    const parts = [...new Set(lines.flatMap((l) => l ?? []))];
    const gaps = keys.filter((k, i) => !lines[i] && !APART.test(k.split('|')[1] ?? ''));
    if (area.shown !== 'yes' || gaps.length || !parts.length || parts.some((p) => DISPUTED.test(p.note))) { missing.push(...parts.map((p) => p.area)); continue; }
    for (const p of parts) used.add(p.area);
    const figures = columns.map((c) => {
      const values = parts.map((p) => p.figures[r.columns.indexOf(c)]);
      return values.every(isFigure) ? String(values.reduce((n, v) => n + (v === '-' ? 0 : Number(v)), 0)) : '';
    });
    const fids = area.civ_fid.split(';');
    combined.push(fids.length);
    const names = area.map_names.split(';');
    fids.forEach((fid, i) => rows.push([fid, baronyLabel(String(names[i])), [...new Set(keys.map((k) => k.split('|')[0]))].join(', '), parts.map((p) => p.area.replace(/, [^,]+$/, '')).join('; '), ...figures, ...(share ? [figures[0] && figures[1] ? (100 * Number(figures[1]) / Number(figures[0])).toFixed(1) : ''] : []), [...new Set(parts.map((p) => p.page))].join(', ')]));
  }
  // Two areas of the map may hold one line of the return between them; then they share its figure.
  const shared = new Map();
  for (const row of rows) shared.set(row[3], [...(shared.get(row[3]) ?? []), row]);
  const total = rows.length;
  const together = [...shared.values()].filter((s) => s.length > 1).reduce((n, s) => n + s.length, 0);
  return {
    header: ['civ_fid', 'Geography', 'County', 'Baronies_in_the_return', ...columns, ...(share ? ['Under_5_pct'] : []), 'Page', 'Paper', 'Scan'], rows,
    notes: [['combined', `${together} of ${total} baronies`], ['blank', blankOf('barony', rows.filter((row) => row[4]).length, 'baronies')], ['notOnMap', missing.filter((m) => !used.has(m)).join('; ')]].filter((n) => n[1] && !String(n[1]).startsWith('0 ')),
  };
}

/** What a barony map shows: the electors, or the tenements valued under £5 as a share of all valued for the poor rate. */
const KINDS = {
  electors: { topic: 'parliamentary-electors', topicLabel: 'Parliamentary electors', value: 'County electors', keywords: ['westminster', 'electors', 'electorate', 'voters', 'register'], domain: [0, 1500], breaks: [50, 100, 150, 200, 300, 450, 700] },
  tenements: { topic: 'tenements-valued', topicLabel: 'Tenements valued under £5', value: 'Tenements valued under £5 for the poor rate', keywords: ['tenements', 'holdings', 'poor rate', 'valuation'], domain: [0, 100], breaks: [30, 40, 45, 50, 55, 60, 70] },
};

/** @param {{ year: number, column: string, columns: string[], csv: string, cite: string, basis: string, source: { title: string }, labels: Record<string, string>, notes: string[][] }} of */
export function baronyStatistic(of) {
  const share = of.column === 'Tenements';
  const kind = KINDS[share ? 'tenements' : 'electors'];
  const id = `ireland-${of.year}-${kind.topic}-barony`;
  const tableColumns = ['County', 'Baronies_in_the_return', of.column, ...of.columns, 'Page'];
  return {
    id, type: 'data-entry', name: `${kind.topicLabel} ${of.year} (by barony)`, slug: id, category: 'data-population', description: '',
    valueColumn: share ? 'Under_5_pct' : of.column, valueLabel: `${kind.value}, outside the boroughs${share ? ' (%)' : `, ${of.basis}`}${of.column === 'Electors_1845' ? ' 1845' : of.year === 1846 ? ' 1846' : ''}`, logarithmic: false, tableColumns,
    keywords: ['historic', 'data', 'barony', ...kind.keywords, String(of.year)], table: of.cite.replace(/,.*$/, ''), source: share ? { ...of.source, title: `${of.source.title}. Percentages calculated by Civgraph` } : of.source,
    geography: 'baronies-all-ireland-ungeneralised', csv: of.csv, joinKey: 'civ_fid', csvKeyColumn: 'civ_fid', areaType: 'Barony', jurisdiction: 'ireland', provider: 'House of Commons',
    columnLabels: { Baronies_in_the_return: 'As returned', Page: 'Page in the paper', ...(of.column === 'Electors_1845' ? { Electors_1845: 'Electors' } : {}), ...Object.fromEntries(of.columns.flatMap((c) => (of.labels[c] ? [[c, of.labels[c]]] : []))) },
    year: of.year, topic: kind.topic, topicLabel: kind.topicLabel, theme: 'population', unit: share ? 'percent' : 'count', ramp: 'viridis', domain: kind.domain, breaks: kind.breaks,
    ...(share ? { numeratorColumn: 'Tenements_under_5', denominator: { column: 'Tenements', label: 'tenements' } } : {}),
    noteFields: of.notes,
  };
}
