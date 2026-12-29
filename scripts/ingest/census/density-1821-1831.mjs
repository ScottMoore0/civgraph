#!/usr/bin/env node
/**
 * People per km² by barony and by civil parish in 1821 and 1831: four tables and four statistics.
 *
 * Reads the printed rows and baronies of the two abstracts (explorer/ireland-1821-1831-rows.csv and
 * -baronies.csv, made from the page images) and which of our boundaries each is
 * (-barony-areas.csv and -parish-areas.csv: km2 is the ground of the boundary, without Lough Neagh).
 * A parish or barony whose bounds were not then what our map draws is in the areas files with shown "no" and has
 * no figure here; its people are in the Census Explorer's tables. Areas returned together share one figure.
 * Parishes changed barony between the counts and the map's boundaries (6 & 7 Will. IV c. 84 and later Acts): such a
 * printed row is counted in the barony that has its ground on the map (rows_added), not in the one it was returned
 * in (rows_left_out). A row in neither shown barony is inside a city the boundary file leaves out.
 * A parish is shown only where its ground is confirmed (matched_by): the 1831 figure printed again for the same area by
 * Lewis (1837) or the Parliamentary Gazetteer (1844-46), or near the parish's 1841 figure. Where the census counted
 * parishes together, and their figures in those books (or in the First Report of the Commissioners of Public
 * Instruction, 1835, which prints the enumerators' 1831 returns by church parish) add up to it, they share it. The figures with a slip of the
 * press are as corrected in -corrections.csv, which gives the printed figure, the one used and its three proofs: the
 * males and females, the printed total of the barony less its other rows, and the Comparative Abstract of both censuses.
 * The table of the parishes prints both figures.
 *
 *   node scripts/ingest/census/density-1821-1831.mjs      then npm run build:owner-notes and build:data-entries
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { REPO_ROOT } from '@civgraph/config/node';
import { MEASURES, baronyName, csvOf, figure, placeName } from './explorer-ireland.mjs';

/** @typedef {import('./explorer-ireland.mjs').PrintedRow} PrintedRow */
/** @typedef {import('./explorer-ireland.mjs').BaronyRow} BaronyRow */
/** @typedef {{ census: string, baronies: string, civ_fid: string, map_names: string, km2: string, shown: string, why: string, rows_added: string, rows_left_out: string }} BaronyArea */
/** @typedef {{ census: string, row: string, measure: string, printed: string, used: string }} Correction */
/** @typedef {{ census: string, rows: string, area_id: string, map_names: string, land_km2: string, shown: string, matched_by: string }} ParishArea */

const YEARS = [1821, 1831];
const EDITION = { barony: '2026-12-26-3', parish: '2026-12-29-2' };
const SHOWN = ['persons', 'males', 'females', 'families', 'houses_inhabited', 'houses_uninhabited', 'houses_building'];
const ABSTRACTS = /** @type {Record<number, { title: string, url: string }>} */ ({
  1821: { title: 'Abstract of the answers and returns made pursuant to an Act for taking an account of the population of Ireland, 1821 (HC 1824 (577) xxii)', url: 'https://archive.org/details/op1244109-1001' },
  1831: { title: 'Abstract of answers and returns under the Population Acts: enumeration 1831, Ireland (HC 1833 (634) xxxix)', url: 'https://archive.org/details/op1245030-1001' },
});
/** The paper by its session and number: one table throughout, as the Statistics section counts it. @type {Record<number, string>} */
const PAPERS = { 1821: 'HC 1824 (577)', 1831: 'HC 1833 (634)' };
/** @param {string} name */
const read = (name) => /** @type {Record<string, string>[]} */ (parseCsv(readFileSync(path.join(REPO_ROOT, `scripts/ingest/census/explorer/ireland-1821-1831-${name}.csv`), 'utf8')).rows);

const corrections = () => /** @type {Correction[]} */ (/** @type {unknown} */ (read('corrections')));

/** The rows with the slips of the press put right. @param {PrintedRow[]} rows @param {Correction[]} corrections */
export function corrected(rows, corrections) {
  const by = new Map(corrections.map((c) => [`${c.census}|${c.row}`, c]));
  return rows.map((row) => {
    const c = by.get(`${row.census}|${row.row}`);
    if (!c) return row;
    const measure = c.measure;
    if (/** @type {Record<string, string>} */ (/** @type {unknown} */ (row))[measure] !== c.printed) throw new Error(`${c.census} row ${c.row}: the reading is not ${c.printed}`);
    return { ...row, [measure]: c.used, misprint: `${placeName(row).split(',')[0]}: ${Number(c.printed).toLocaleString('en-GB')} printed, ${Number(c.used).toLocaleString('en-GB')} used` };
  });
}

/** The boundary file has most baronies in capitals. @param {string} name */
export const baronyLabel = (name) => (/[a-z]{3}/.test(name.replace(/\b(without|within|and|or|of|the)\b/g, '')) ? name
  : name.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (_, before, letter) => before + letter.toUpperCase()).replace(/\b(Without|Within|And|Or|Of|The)\b/g, (word) => word.toLowerCase()));

/** @param {Record<string, string>[]} parts @param {string} measure the parts added up; blank if one could not be read */
const total = (parts, measure) => {
  const figures = parts.map((part) => figure(part[measure]));
  return figures.includes(null) ? '' : String(figures.reduce((/** @type {number} */ sum, n) => sum + Number(n), 0));
};
/** @param {string} people @param {string} km2 */
const density = (people, km2) => (people === '' ? '' : (Number(people) / Number(km2)).toFixed(1));
/** @param {string[]} values */
const together = (values) => [...new Set(values)].join(', ');
/** @param {number} year */
const measureColumns = (year) => SHOWN.map((measure) => `${{ persons: 'Population' }[measure] ?? /** @type {string} */ (MEASURES[measure]).replace(/ /g, '_')}_${year}`);

/** The parts less the rows left out. @param {Record<string, string>[]} parts @param {Record<string, string>[]} less @param {string} measure */
const net = (parts, less, measure) => {
  const [sum, out] = [total(parts, measure), total(less, measure)];
  return sum === '' || out === '' ? '' : String(Number(sum) - Number(out));
};

/** The baronies as printed, with the places counted elsewhere and those counted here: "Idrone East − Clonegoose". @param {string} printed @param {PrintedRow[]} added @param {PrintedRow[]} less */
const composed = (printed, added, less) => [...(printed ? [printed] : []), ...[...new Set(less.map((r) => r.name))].map((name) => `− ${name}`), ...[...new Set(added.map((r) => r.name))].map((name, i) => (printed || i ? `+ ${name}` : name))].join(' ');

/** One line for each barony boundary. @param {BaronyArea[]} areas @param {BaronyRow[]} baronies @param {PrintedRow[]} rows @param {number} year */
export function baronyLines(areas, baronies, rows, year) {
  const row = new Map(rows.filter((r) => Number(r.census) === year).map((r) => [r.row, r]));
  const rowsOf = (/** @type {string} */ ids) => ids.split(' ').filter(Boolean).map((id) => {
    const found = row.get(id);
    if (!found) throw new Error(`${year} row ${id}: not in the readings`);
    return found;
  });
  const by = new Map(baronies.filter((b) => Number(b.census) === year).map((b) => [`${b.county}|${b.barony}`, b]));
  const lines = [['civ_fid', 'Geography', 'County', `Barony_${year}`, ...measureColumns(year), `People_per_km2_${year}`, 'Area_km2', 'Pages']];
  for (const area of areas.filter((a) => Number(a.census) === year && a.shown === 'yes')) {
    // A boundary may hold parishes only, printed under a city that is not itself drawn: baronies is then empty.
    const parts = area.baronies.split(';').filter(Boolean).map((key) => {
      const barony = by.get(key);
      if (!barony) throw new Error(`${year} ${key}: no such barony in the readings`);
      return barony;
    });
    const [added, less] = [rowsOf(area.rows_added), rowsOf(area.rows_left_out)];
    for (const r of less) if (!parts.some((p) => p.county === r.county && p.barony === r.barony)) throw new Error(`${year} row ${r.row} (${r.name}) is not in ${area.baronies}`);
    const figureOf = (/** @type {string} */ m) => net([...parts, ...added], less, m);
    const names = area.map_names.split(';');
    area.civ_fid.split(';').forEach((fid, i) => lines.push([fid, baronyLabel(String(names[i])), together((parts.length ? parts : added).map((p) => p.county)), composed(parts.map((p) => (parts.every((q) => q.county === p.county) ? p.barony : baronyName(p))).join(', '), added, less),
      ...SHOWN.map(figureOf), density(figureOf('persons'), area.km2), area.km2, together([...parts.map((p) => p.pages), ...added.map((r) => r.page)])]));
  }
  return lines;
}

/** One line for each parish boundary. @param {ParishArea[]} areas @param {PrintedRow[]} rows @param {number} year */
export function parishLines(areas, rows, year) {
  const by = new Map(rows.filter((r) => Number(r.census) === year).map((r) => [r.row, r]));
  const misprintOf = (/** @type {PrintedRow} */ r) => /** @type {{ misprint?: string }} */ (r).misprint;
  const misprints = [...by.values()].some(misprintOf);
  const lines = [['area_id', 'Geography', 'County', `Returned_as_${year}`, 'Counted_with', ...measureColumns(year), `People_per_km2_${year}`, 'Area_km2', 'Pages', ...(misprints ? ['Misprint'] : [])]];
  for (const area of areas.filter((a) => Number(a.census) === year && a.shown === 'yes')) {
    const parts = area.rows.split(' ').map((id) => {
      const row = by.get(id);
      if (!row) throw new Error(`${year} row ${id}: not in the readings`);
      return row;
    });
    const names = area.map_names.split(';');
    area.area_id.split(';').forEach((id, i) => lines.push([id, String(names[i]), together(parts.map((p) => p.county)), parts.map(placeName).join('; '), names.filter((_, j) => j !== i).join(', '),
      ...SHOWN.map((m) => total(parts, m)), density(total(parts, 'persons'), area.land_km2), Number(area.land_km2).toFixed(2), together(parts.map((p) => p.page)), ...(misprints ? [parts.map(misprintOf).filter(Boolean).join('; ')] : [])]));
  }
  return lines;
}

/** The areas drawn with one figure between them, as "61 of 278 baronies". @param {{ census: string, shown: string }[]} areas @param {'civ_fid' | 'area_id'} key @param {number} year @param {string} places */
function combined(areas, key, year, places) {
  const counts = areas.filter((a) => Number(a.census) === year && a.shown === 'yes').map((a) => String(/** @type {Record<string, string>} */ (a)[key]).split(';').length);
  return `${counts.filter((n) => n > 1).reduce((sum, n) => sum + n, 0)} of ${counts.reduce((sum, n) => sum + n, 0).toLocaleString('en-GB')} ${places}`;
}

/** The areas the map draws: 339 baronies, 2,422 civil parishes (an id drawn twice is one parish). */
const DRAWN = { barony: 339, parish: 2422 };
/** The areas with no figure, as "179 of 2,422 parishes". @param {'barony' | 'parish'} level @param {number} shown @param {string} places */
export const blankOf = (level, shown, places) => `${(DRAWN[level] - shown).toLocaleString('en-GB')} of ${DRAWN[level].toLocaleString('en-GB')} ${places}`;

/** @param {number} year @param {'barony' | 'parish'} level @param {string} csv @param {[string, string][]} noteFields */
function statistic(year, level, csv, noteFields) {
  const barony = level === 'barony';
  const misprint = !barony && corrections().some((c) => Number(c.census) === year);
  const id = `ireland-${year}-population-density-${level}`;
  const own = barony ? `Barony_${year}` : `Returned_as_${year}`;
  return {
    id, type: 'data-entry', name: `Population density ${year} (by ${barony ? 'barony' : 'civil parish'})`, slug: id, category: 'data-population', description: '',
    valueColumn: `People_per_km2_${year}`, valueLabel: 'People per km²', logarithmic: false,
    tableColumns: ['County', own, ...(barony ? [] : ['Counted_with']), ...measureColumns(year), 'Area_km2', 'Pages', ...(misprint ? ['Misprint'] : [])],
    keywords: ['census', 'historic', 'data', 'population', 'population density', barony ? 'barony' : 'civil parish', 'all-island', String(year)],
    table: PAPERS[year],
    source: { ...ABSTRACTS[year], licence: { name: 'Public domain', short: 'Public domain', url: 'https://creativecommons.org/publicdomain/mark/1.0/' } },
    geography: barony ? 'baronies-all-ireland-ungeneralised' : 'civil-parishes-by-province', csv,
    joinKey: barony ? 'civ_fid' : 'area_id', csvKeyColumn: barony ? 'civ_fid' : 'area_id', areaType: barony ? 'Barony' : 'Civil parish', jurisdiction: 'ireland', provider: 'Census of Ireland',
    columnLabels: { [own]: 'As returned', ...(barony ? {} : { Counted_with: 'Combined figure' }), ...(misprint ? { Misprint: 'Misprint corrected' } : {}), Area_km2: 'Area (km²)' },
    ...(barony ? {} : { parts: [{ geography: 'civil-parishes-connacht' }, { geography: 'civil-parishes-leinster', joinKey: 'id' }, { geography: 'civil-parishes-munster', joinKey: 'id' }, { geography: 'civil-parishes-ulster' }] }),
    year, topic: 'population-density-historic', topicLabel: 'Population density per km² (early censuses)', theme: 'population', unit: 'density', ramp: 'viridis', domain: [1, 110000], breaks: [25, 50, 65, 80, 100, 150, 500],
    noFigureNote: '', noteFields,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rows = corrected(/** @type {PrintedRow[]} */ (/** @type {unknown} */ (read('rows'))), corrections());
  const baronies = /** @type {BaronyRow[]} */ (/** @type {unknown} */ (read('baronies')));
  const baronyAreas = /** @type {BaronyArea[]} */ (/** @type {unknown} */ (read('barony-areas')));
  const parishAreas = /** @type {ParishArea[]} */ (/** @type {unknown} */ (read('parish-areas')));
  const entries = [];
  for (const year of YEARS) {
    for (const level of /** @type {const} */ (['barony', 'parish'])) {
      const csv = `data/census/derived/ireland-${year}-${level}-${EDITION[level]}.csv`;
      const lines = level === 'barony' ? baronyLines(baronyAreas, baronies, rows, year) : parishLines(parishAreas, rows, year);
      writeFileSync(path.join(REPO_ROOT, csv), csvOf(lines));
      const missing = baronyAreas.filter((a) => Number(a.census) === year && a.shown !== 'yes').flatMap((a) => a.baronies.split(';')).map((key) => { const [county = '', barony = ''] = key.split('|'); return baronyName({ county, barony }); });
      entries.push(statistic(year, level, csv, level === 'barony'
        ? [['combined', combined(baronyAreas, 'civ_fid', year, 'baronies')], ['blank', blankOf(level, lines.length - 1, 'baronies')], ['notOnMap', missing.join('; ')]]
        : [['combined', combined(parishAreas, 'area_id', year, 'parishes')], ['blank', blankOf(level, lines.length - 1, 'parishes')]]));
      console.log(`${csv}: ${lines.length - 1} areas`);
    }
  }
  writeFileSync(path.join(REPO_ROOT, 'data/database/data-entries/history-1821-1831.json'), `${JSON.stringify({ dataEntries: entries }, null, 2)}\n`);
}
