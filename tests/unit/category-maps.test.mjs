// The "Most common" and "Average" statistics maps (scripts/ingest/census/build_category_maps.py,
// build_island_category_maps.py, build_average_maps.py): their part files, the records of their CSVs,
// and, where the CSVs are on this machine, the CSVs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { loadRegistry, REPO_ROOT } from '@civgraph/registries/index.mjs';
import { parseCsv } from '@civgraph/loader/ingest-registries.mjs';
import { standingOf } from '@civgraph/map/most-common.mjs';

const read = (file) => JSON.parse(readFileSync(path.join(REPO_ROOT, file), 'utf8'));
const part = (name) => read(`data/database/data-entries/${name}.json`).dataEntries;
const parts = { ni: part('ni-most-common'), roi: part('roi-most-common'), island: part('island-most-common'), history: part('history-most-common') };
const entries = Object.values(parts).flat();
const averages = part('averages');
const checks = read('scripts/ingest/census/category-maps-checks.json');
const averageChecks = read('scripts/ingest/census/average-maps-checks.json');
const registry = loadRegistry('statistic-groupings');
const groupings = new Map(registry.groupings.map((g) => [g.id, g]));
const csvsOf = (e) => [...new Set([e.csv, ...(e.parts || []).map((p) => p.csv).filter(Boolean)])];
const checkOf = (csv) => checks[path.basename(csv, '.csv')];

test('every "Most common" map has a set of categories of the registry, in full, its shades and its total', () => {
  for (const e of entries) {
    const known = new Set(groupings.get(e.grouping).categories.map((c) => c.id));
    const columns = e.tableColumns.filter((c) => known.has(c));
    assert.ok(columns.length > 1, e.id);
    assert.deepEqual([e.mode, e.topic, e.topicLabel, e.unit, e.breaks, e.denominator.column], ['most-common', `most-common-${e.grouping}`, groupings.get(e.grouping).title, 'percent', registry.shades, 'Total'], e.id);
    assert.equal(e.estimate === true, /estimate/i.test(e.legendNote || ''), `${e.id}: the estimate label and its note go together`);
  }
  assert.equal(new Set(entries.map((e) => e.id)).size, entries.length);
});

test('an area whose categories do not add up is never drawn, and only the early parishes have any', () => {
  for (const e of entries) for (const csv of csvsOf(e)) {
    const c = checkOf(csv);
    assert.ok(c, csv);
    assert.ok(c.drawn > 0 && c.drawn <= c.areas - c.unequal, csv);
    if (!/-parish$/.test(e.id)) assert.equal(c.unequal, 0, csv);
  }
});

test('every category that leads somewhere has a hue, and no two that lead on one map share it', () => {
  for (const e of entries) {
    const { ordered, categories } = groupings.get(e.grouping);
    if (ordered) continue;
    const hues = new Map(categories.map((c) => [c.id, c.colour]));
    const led = [...new Set(csvsOf(e).flatMap((csv) => Object.keys(checkOf(csv).leaders)))].map((id) => hues.get(id));
    assert.ok(led.every(Boolean), e.id);
    assert.equal(new Set(led).size, led.length, `${e.id}: ${led}`);
  }
});

test('the whole island: only the sets both censuses print alike', () => {
  assert.deepEqual([...new Set(parts.island.map((e) => e.grouping))].sort(), ['age-group', 'cars', 'general-health', 'heating', 'household-composition', 'household-size', 'tenure', 'travel-to-work']);
  for (const e of parts.island) assert.deepEqual([e.jurisdiction, e.provider, csvsOf(e).length], ['ireland', ['NISRA', 'CSO'], 2], e.id);
});

test('averages: a figure worked out here is an estimate and a statistic of its own; none is of income', () => {
  for (const e of averages) assert.equal(e.topic === 'median-age-estimate' || e.estimate === true, /Estimate: /.test(e.legendNote || ''), e.id);
  assert.ok(averages.filter((e) => e.topic === 'median-age-estimate').every((e) => e.estimate && e.jurisdiction === 'roi' && e.table === 'T1_1'));
  assert.ok(![...averages, ...entries].some((e) => /income|earning|salary/i.test(`${e.name} ${e.topic}`)));
  // Worked out the same way for the whole State, the median is the CSO's own.
  for (const year of [2011, 2016, 2022]) assert.equal(averageChecks[`State ${year}`].medianAgeEstimate, averageChecks[`State ${year}`].CPNI03, String(year));
});

test('the CSVs here are those on record, and the map finds the leaders the builder did', (t) => {
  const held = entries.flatMap((e) => csvsOf(e).map((csv) => [e, csv])).filter(([, csv]) => existsSync(path.join(REPO_ROOT, csv)));
  if (!held.length) return t.skip('the CSVs are on R2, not on this machine');
  for (const [entry, csv] of held) {
    const text = readFileSync(path.join(REPO_ROOT, csv));
    assert.equal(createHash('sha256').update(text).digest('hex'), checkOf(csv).sha256, csv);
    if (text.length > 60000) continue;
    for (const row of parseCsv(text.toString('utf8'))) {
      const standing = standingOf(entry, row);
      // A tie has no order: the tables and the registry list their categories differently.
      assert.deepEqual((standing?.leaders ?? []).map((c) => c.id).sort(), row.MostCommon.split('|').filter(Boolean).sort(), `${csv} ${row.Geography || row.Name}`);
      if (standing) assert.ok(Math.abs(standing.share - Number(row.MostCommon_pct)) < 0.011, csv);
    }
  }
});

test('sums, blanks, leaders and medians (category_maps_test.py)', (t) => {
  const run = spawnSync(process.env.CIVGRAPH_PYTHON || 'python', [path.join(REPO_ROOT, 'scripts/ingest/census/category_maps_test.py')], { encoding: 'utf8' });
  if (run.error || /ModuleNotFoundError/.test(run.stderr)) return t.skip('needs Python with pandas and geopandas');
  assert.equal(run.status, 0, run.stderr);
});
