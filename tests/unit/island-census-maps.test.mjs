// The all-island census maps (scripts/ingest/census/build_island_stats.py): both countries' joins and
// totals, one set of class limits across the border and between the years, and the joint CSO and NISRA tables.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { overlayClasses, overlayParts } from '@civgraph/map/census-overlay.mjs';
import { REPO_ROOT } from '@civgraph/registries/index.mjs';

const read = (file) => JSON.parse(readFileSync(path.join(REPO_ROOT, file), 'utf8'));
const { dataEntries: entries } = read('data/database/data-entries/island.json');
const { topics } = read('scripts/ingest/census/island-stats-topics.json');
const report = read('scripts/ingest/census/island-stats-report.json');
const SIZES = ['county-lgd', 'lea-dea', 'small-area'];
const entry = (year, key, size) => entries.find((e) => e.id === `ireland-${year}-${key}-${size}`);

test('every topic has a map for both years at each of the three sizes of area, drawn on one map a country', () => {
  assert.equal(entries.length, topics.length * 2 * SIZES.length);
  for (const { key } of topics) for (const size of SIZES) for (const year of [2022, 2011]) {
    const e = entry(year, key, size);
    assert.ok(e, `${year} ${key} ${size}`);
    assert.equal(e.jurisdiction, 'ireland');
    const [republic, north] = overlayParts(e);
    assert.equal(overlayParts(e).length, 2);
    assert.match(republic.geography, /^(local-authorities|roi-)/);
    assert.match(north.geography, /^(lgd|deas)-2012$|^dz-2021$|^sa-2011$/);
    assert.notEqual(republic.csv, north.csv);
  }
});

test('every area of both countries joins: as many figures as the boundary maps have areas', () => {
  assert.deepEqual(report.joins, {
    '2022 roi county': 31, '2021 ni lgd': 11, '2022 roi lea': 166, '2021 ni dea': 80, '2022 roi sa': 18919, '2021 ni dz': 3780,
    '2011 roi county': 34, '2011 ni lgd': 11, '2011 roi lea': 171, '2011 ni dea': 80, '2011 roi sa': 18488, '2011 ni sa': 4537,
  });
});

test('one set of class limits for both years of a topic at a size of area, so for both countries', () => {
  for (const { key } of topics) for (const size of SIZES) {
    const [now, then] = [entry(2022, key, size), entry(2011, key, size)];
    assert.ok(now.breaks.length >= 3, now.id);
    assert.deepEqual(now.breaks, then.breaks, now.id);
    assert.deepEqual(overlayClasses(now).map((c) => [c.label, c.colour]), overlayClasses(then).map((c) => [c.label, c.colour]), now.id);
  }
});

test('the areas add up to the census: the same at every size of area, within NISRA’s perturbation in 2021', () => {
  const { population } = report.totals;
  for (const size of SIZES) {
    assert.deepEqual(population['2011'][size], { ni: [1810863], roi: [4588252], island: [6399115] });
    assert.equal(population['2022'][size].roi[0], 5149139);
    assert.ok(Math.abs(population['2022'][size].ni[0] - 1903175) <= 10, size);
  }
  for (const [key, years] of Object.entries(report.totals)) for (const [year, sizes] of Object.entries(years)) for (const size of SIZES) {
    const [whole, part] = [sizes['county-lgd'], sizes[size]];
    assert.deepEqual(part.roi, whole.roi, `${key} ${year} ${size}`);
    if (part.ni.length > 1) assert.ok(Math.abs(part.ni[2] - whole.ni[2]) <= 0.011, `${key} ${year} ${size}: ${part.ni[2]}, not ${whole.ni[2]}`);
  }
});

test('the country and island percentages are those of the joint CSO and NISRA tables', () => {
  // Three joint tables leave visitors out, and our Republic figures count everyone present. The 58,657
  // visitors who gave a religion were 42% Catholic, so our Catholic share is 73.7%, not 74.09%.
  const visitors = /** @type {Record<string, number>} */ ({ catholic: 0.4, 'no-religion': 0.14, 'good-health': 0.06 });
  assert.equal(Object.keys(report.joint).length, 10);
  for (const [key, joint] of Object.entries(report.joint)) {
    const ours = report.totals[key]['2022']['county-lgd'];
    for (const place of ['ni', 'roi', 'island']) {
      const most = place === 'ni' ? 0.011 : visitors[key] ?? 0.011;
      assert.ok(Math.abs(ours[place][2] - joint[place]) <= most, `${key} ${place}: ${ours[place][2]}, joint ${joint[place]}`);
    }
  }
  const { 'CPNI12 household size': size, 'CPNI02 Republic': ages } = report.againstJointTables;
  assert.deepEqual(size, { areas: 42, largestGap: 0 });
  assert.equal(ages.aged0To14, report.totals['age-0-14']['2022']['county-lgd'].roi[0]);
  assert.equal(ages.aged65AndOver, report.totals['age-65-plus']['2022']['county-lgd'].roi[0]);
});

test('every map says both years and both providers, and an estimate says so', () => {
  for (const e of entries) {
    const [ni, roi] = e.year === 2011 ? [2011, 2011] : [2021, 2022];
    assert.ok(e.legendNote.startsWith(`NISRA ${ni}, CSO ${roi}.`), e.id);
    assert.ok(e.source.title.includes(`NISRA, Census ${ni}`) && e.source.title.includes(`CSO, Census ${roi}`), e.id);
    assert.deepEqual(e.provider, ['NISRA', 'CSO']);
    assert.equal(Boolean(e.estimate), /estimate/.test(e.legendNote), e.id);
    if (e.estimate) assert.ok(e.year === 2011 && /lgd$|dea$/.test(e.id), e.id);
  }
});

test('the CSV files held here are the ones the report describes, with the columns the maps read', (t) => {
  const held = Object.keys(report.files).filter((f) => existsSync(path.join(REPO_ROOT, f)));
  if (!held.length) return t.skip('data/census is not in git: the files are on R2');
  for (const file of held) {
    const bytes = readFileSync(path.join(REPO_ROOT, file));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), report.files[file].sha256, file);
    const header = bytes.toString('utf8').split('\n', 1)[0].split(',');
    for (const e of entries) for (const part of overlayParts(e).filter((p) => p.csv === file)) assert.ok(header.includes(e.valueColumn) && header.includes(part.csvKeyColumn), `${e.id}: ${file}`);
  }
});
