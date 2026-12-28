// @ts-check
/**
 * The tenements of 1842 by barony, joined to the baronies of the map.
 *
 * electors-baronies.csv gives the barony of the 1831 census each name in the returns is. The names were not joined
 * on their spelling alone: the paper of 1844 prints the men aged 20 and over of each barony in 1831, and they are
 * the census's own figures, less the boroughs. From there the map is that of the 1831 census
 * (census/explorer/ireland-1821-1831-barony-areas.csv): one share where baronies are drawn together, and none where
 * a city boundary cuts one, or where parishes with more than a fifth of its people have moved out of it or into it.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { REPO_ROOT } from '@civgraph/config/node';
import { baronyLabel, blankOf } from '../census/density-1821-1831.mjs';

/** @typedef {{ area: string, page: string, figures: string[], note: string }} Line */
/** @typedef {{ census: string, baronies: string, civ_fid: string, map_names: string, shown: string, rows_added: string, rows_left_out: string }} Area */

const read = (/** @type {string} */ file) => /** @type {Record<string, string>[]} */ (parseCsv(readFileSync(path.join(REPO_ROOT, file), 'utf8')).rows);
const census = (/** @type {string} */ name) => read(`scripts/ingest/census/explorer/ireland-1821-1831-${name}.csv`).filter((r) => r['census'] === '1831');
/** The counties of cities and towns, whose tenements were their own, and the liberties the later lists leave out. */
const APART = /(City|Town)$|^Kilmallock Liberties$/;
/** Drogheda on the map of baronies: a county of itself, not in the return's Duleek and Skreen. */
const DROGHEDA = '118';
/** The shape of the map that has no name, the southern half of Iveagh Lower, County Down. @type {Record<string, string>} */
const NAMELESS = { 132: 'Iveagh Lower, Lower Half' };
/** The share of a barony's people whose parishes may have moved before it is left blank. */
const MOVED = 0.2;

/** Names under their counties, "Dublin: Coolock, Newcastle; Kildare: Naas South". @param {string[]} places each "county|barony" */
function underCounties(places) {
  /** @type {Map<string, string[]>} */
  const by = new Map();
  for (const [county = '', barony = ''] of places.map((p) => p.split('|')).sort((a, b) => a.join().localeCompare(b.join()))) by.set(county, [...(by.get(county) ?? []), barony]);
  return [...by].map(([county, names]) => `${county}: ${names.join(', ')}`).join('; ');
}
/** A name partly in capitals, "CARBERY EAST (West Division)", as the others are. @param {string} name */
const label = (name) => baronyLabel(name).replace(/\b[A-Z]{3,}\b/g, (word) => word[0] + word.slice(1).toLowerCase());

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

/** How far the map's boundaries are from those of 1831: the people of the parishes that left a barony, or joined it, as a share of its own. */
export function moved() {
  const people = new Map(census('rows').map((r) => [r['row'], Number(r['persons'])]));
  const baronies = new Map(census('baronies').map((r) => [`${r['county']}|${r['barony']}`, Number(r['persons'])]));
  const sum = (/** @type {string} */ rows) => rows.split(' ').filter(Boolean).reduce((n, row) => n + Number(people.get(row)), 0);
  return new Map((/** @type {Area[]} */ (/** @type {unknown} */ (census('barony-areas')))).filter((a) => a.baronies).map((a) => {
    const all = a.baronies.split(';').reduce((n, key) => n + Number(baronies.get(key)), 0);
    return [a.baronies, { left: sum(a.rows_left_out) / all, joined: sum(a.rows_added) / all }];
  }));
}

const isFigure = (/** @type {string | undefined} */ f) => f !== undefined && /^(\d+|-)$/.test(f);
const COLUMNS = ['Tenements', 'Tenements_under_5'];

/** @param {{ columns: string[], lines: Line[] }} r */
export function baronyTable(r) {
  const by = byBarony(r.lines);
  const change = moved();
  /** @type {string[][]} */
  const rows = [];
  /** @type {{ changed: string[], noReturn: string[], notOnMap: string[] }} */
  const blank = { changed: [], noReturn: [], notOnMap: [] };
  for (const area of /** @type {Area[]} */ (/** @type {unknown} */ (census('barony-areas')))) {
    // The two baronies the returns count as one, Brawney and Clonlonan, are one line here.
    const printed = area.baronies.split(';').filter(Boolean);
    const keys = printed.map((k) => k.replace("'s County|", "'s|"));
    const lines = keys.map((k) => by.get(k) ?? by.get([...by.keys()].find((name) => name.split('|')[0] === k.split('|')[0] && String(name.split('|')[1]).split(';').includes(String(k.split('|')[1]))) ?? ''));
    const parts = [...new Set(lines.flatMap((l) => l ?? []))];
    const { left = 0, joined = 0 } = change.get(area.baronies) ?? {};
    if (!parts.length) continue;
    if (!area.civ_fid) { blank.notOnMap.push(...keys); continue; }
    const names = area.map_names.split(';');
    const county = [...new Set(keys.map((k) => k.split('|')[0]))].join(', ');
    const drawn = [...new Set(names.map((name) => `${county}|${label(name)}`))];
    if (area.shown !== 'yes' || Math.max(left, joined) > MOVED) { blank.changed.push(...drawn); continue; }
    const figures = COLUMNS.map((c) => {
      // East Muskerry's tenements are all on the line of its East Riding.
      const values = parts.filter((p) => !/given with the other riding/.test(p.note)).map((p) => p.figures[r.columns.indexOf(c)]);
      return values.every(isFigure) ? String(values.reduce((n, v) => n + (v === '-' ? 0 : Number(v)), 0)) : '';
    });
    if (keys.some((k, i) => !lines[i] && !APART.test(k.split('|')[1] ?? '')) || !figures[0] || !figures[1]) { blank.noReturn.push(...drawn); continue; }
    const share = (100 * Number(figures[1]) / Number(figures[0])).toFixed(1);
    area.civ_fid.split(';').forEach((fid, i) => {
      if (fid !== DROGHEDA) rows.push([fid, label(names[i] || String(NAMELESS[fid])), county, parts.map((p) => p.area.replace(/, [^,]+$/, '')).join('; '), ...figures, share, [...new Set(parts.map((p) => p.page))].join(', ')]);
    });
  }
  // Two areas of the map may hold one line of the return between them; then they share its figure.
  const shared = new Map();
  for (const row of rows) shared.set(`${row[2]}|${row[3]}`, [...(shared.get(`${row[2]}|${row[3]}`) ?? []), row]);
  const together = [...shared.values()].filter((s) => s.length > 1).reduce((n, s) => n + s.length, 0);
  /** @type {string[][]} */
  const notes = [['combined', `${together} of ${rows.length} baronies`], ['notCounted', 'Boroughs and cities'], ['blank', blankOf('barony', rows.length, 'baronies')], ...Object.entries(blank).filter(([, names]) => names.length).map(([field, names]) => [field, underCounties(names)])];
  return { header: ['civ_fid', 'Geography', 'County', 'Baronies_in_the_return', ...COLUMNS, 'Under_5_pct', 'Page', 'Paper', 'Scan'], rows, notes };
}

/** The tenements valued under £5 as a share of all valued for the poor rate. @param {{ year: number, csv: string, cite: string, source: { title: string }, notes: string[][] }} of */
export function baronyStatistic(of) {
  const id = `ireland-${of.year}-tenements-valued-barony`;
  return {
    id, type: 'data-entry', name: `Tenements valued under £5 ${of.year} (by barony)`, slug: id, category: 'data-population', description: '',
    valueColumn: 'Under_5_pct', valueLabel: 'Tenements valued under £5 for the poor rate, outside the boroughs (%)', logarithmic: false, tableColumns: ['County', 'Baronies_in_the_return', ...COLUMNS, 'Page'],
    keywords: ['historic', 'data', 'barony', 'tenements', 'holdings', 'poor rate', 'valuation', String(of.year)], table: of.cite.replace(/,.*$/, ''), source: { ...of.source, title: `${of.source.title}. Percentages calculated by Civgraph` },
    geography: 'baronies-all-ireland-ungeneralised', csv: of.csv, joinKey: 'civ_fid', csvKeyColumn: 'civ_fid', areaType: 'Barony', jurisdiction: 'ireland', provider: 'House of Commons',
    columnLabels: { Baronies_in_the_return: 'As returned', Page: 'Page in the paper', Tenements_under_5: 'Tenements under £5' },
    year: of.year, topic: 'tenements-valued', topicLabel: 'Tenements valued under £5', theme: 'population', unit: 'percent', ramp: 'viridis', domain: [0, 100], breaks: [30, 40, 45, 50, 55, 60, 70],
    numeratorColumn: 'Tenements_under_5', denominator: { column: 'Tenements', label: 'tenements' },
    // The map's baronies are Tailte Éireann's of 2019 and, in Northern Ireland, OpenStreetMap's (data/database/maps.json).
    noteFields: [['boundaries', '2019 (Tailte Éireann); Northern Ireland, OpenStreetMap'], ...of.notes],
  };
}
