// The Republic of Ireland census maps (scripts/ingest/census/build_roi_saps.py): the part file, the
// joins and totals its report records, and the CSV files where this checkout holds them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/registries/index.mjs';

const read = (file) => JSON.parse(readFileSync(path.join(REPO_ROOT, file), 'utf8'));
const { dataEntries: entries } = read('data/database/data-entries/roi.json');
const topics = read('scripts/ingest/census/roi-saps-topics.json');
const published = read('scripts/ingest/census/roi-saps-published.json').figures;
const report = read('scripts/ingest/census/roi-saps-report.json');
const POPULATION = { 2011: 4588252, 2016: 4761865, 2022: 5149139 };

test('every table adds up to the census population and to its county table', () => {
  assert.equal(Object.keys(report.tables).length, 12);
  for (const [name, table] of Object.entries(report.tables)) {
    assert.equal(table.people, POPULATION[name.slice(0, 4)], name);
    assert.deepEqual(table.differsFromCountyTable, [], name);
  }
});

test('every area is drawn: the CSV rows are the areas of the map', () => {
  const areas = { '2022 county': 31, '2022 lea': 166, '2022 ed': 3420, '2022 sa': 18919, '2016 county': 31, '2016 lea': 137, '2016 ed': 3409, '2011 county': 34, '2011 lea': 171, '2011 ed': 3409, '2011 sa': 18488 };
  for (const [name, count] of Object.entries(areas)) {
    const [year, area] = name.split(' ');
    assert.equal(report.tables[name].areas, count, name);
    assert.equal(report.files[`data/census/derived/roi/census-${year}-${area}-population.csv`].rows, count, name);
  }
  // Small Areas of 2016 are drawn on the 2011 map: all but one of its 18,488 areas have a figure.
  assert.equal(report.files['data/census/derived/roi/census-2016-sa-population.csv'].rows, 18487);
  assert.deepEqual(report.smallAreas2016.mapAreasWithNoFigure, ['267106017']);
  assert.equal(report.smallAreas2016.peopleNotDrawn, 221);
});

test('the State figures are those of other CSO tables, for every topic', () => {
  for (const [key, year, place, count, table] of published) {
    if (place === 'State') assert.equal(report.state[key][year][0], count, `${key} ${year}, table ${table}`);
  }
  for (const topic of topics.filter((t) => t.den !== 'area')) assert.ok(published.filter((p) => p[0] === topic.key).length >= 2, topic.key);
});

test('change maps: the councils moved only people of Cork, and unchanged LEAs agree with their EDs', () => {
  const cork = report.county2016On2019Boundaries;
  assert.deepEqual(Object.keys(cork.peopleMoved).sort(), ['Cork City', 'Cork County']);
  assert.equal(cork.peopleMoved['Cork City'] + cork.peopleMoved['Cork County'], 0);
  assert.deepEqual(report.lea2016To2022.edSumDiffersFromPublished, []);
  // A question that changed in 2022 has no change map to 2022.
  const changed = new Set(topics.filter((t) => t.changed2022).map((t) => t.key));
  for (const key of changed) assert.ok(!entries.some((e) => e.id.startsWith(`roi-2016-2022-${key}-change`)), key);
});

test('the part file: each entry shades a column of a CSV the report lists, and shades no raw total but people and households', () => {
  for (const e of entries) {
    assert.ok(report.files[e.csv], `${e.id}: ${e.csv}`);
    assert.equal(e.description, '');
    assert.ok(e.tableColumns.includes(e.valueColumn), e.id);
    if (e.unit === 'count') assert.match(e.id, /^roi-\d{4}-(population|households)-/);
    if (e.unit === 'percent') assert.ok(e.denominator && e.valueColumn.endsWith('_pct'), e.id);
  }
  assert.deepEqual(Object.keys(report.files).filter((f) => !entries.some((e) => e.csv === f)), []);
});

test('the CSV files held here are the ones the report describes, with the columns the maps read', (t) => {
  const held = Object.keys(report.files).filter((f) => existsSync(path.join(REPO_ROOT, f)));
  if (!held.length) return t.skip('data/census is not in git: the files are on R2');
  for (const file of held) {
    const bytes = readFileSync(path.join(REPO_ROOT, file));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), report.files[file].sha256, file);
    const header = new Set(bytes.toString('utf8').split('\n', 1)[0].split(','));
    for (const e of entries.filter((x) => x.csv === file)) {
      for (const column of [e.csvKeyColumn, e.areaNameColumn, ...e.tableColumns, ...(e.denominator ? [e.denominator.column] : [])]) assert.ok(header.has(column), `${e.id}: ${column}`);
    }
  }
});
