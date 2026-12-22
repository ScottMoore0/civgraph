// The Northern Ireland census maps (scripts/ingest/census/build_ni_stats.py): their part file, the
// record of their CSVs (ni-stats-checks.json) and, where the CSVs are on this machine, the CSVs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/registries/index.mjs';
import { parseCsv } from '@civgraph/loader/ingest-registries.mjs';

const read = (file) => JSON.parse(readFileSync(path.join(REPO_ROOT, file), 'utf8'));
const entries = read('data/database/data-entries/ni.json').dataEntries;
const checks = read('scripts/ingest/census/ni-stats-checks.json');
const wardIds = read('scripts/ingest/census/ni-stats-ward1993.json');
const sumsOf = (year, file, area) => checks[`data/census/derived/ni-${year}-${file}-${area}.csv`].sums;

// The areas on each boundary map.
const AREAS = { lgd: 11, dea: 80, ward: 462, sdz: 850, dz: 3780, lgd1993: 26, ward1993: 582, soa: 890, sa: 4537, oa: 5022, nra: 36 };

test('every entry is a Northern Ireland census map with its own id, and its CSV is on record', () => {
  for (const e of entries) {
    const when = e.year ?? e.period.replace('–', '-');
    assert.ok(e.id.startsWith(`ni-${when}-`), e.id);
    assert.equal(e.jurisdiction, 'ni');
    assert.ok(checks[e.csv], e.csv);
    assert.equal(e.estimate === true, /^Estimate: | Estimate: /.test(e.legendNote || ''), `${e.id}: the estimate label and its note go together`);
    if (e.unit === 'change') assert.equal(e.breaks.includes(0), true, `${e.id}: a change needs a limit at zero`);
    if (e.unit === 'count') assert.ok(['population', 'households'].includes(e.topic), `${e.id}: a raw total`);
  }
  assert.equal(new Set(entries.map((e) => e.id)).size, entries.length);
});

test('each CSV has one row for every area on its map', () => {
  for (const [file, { rows }] of Object.entries(checks)) {
    const area = /-([a-z0-9]+)[.]csv$/.exec(file)[1];
    if (area === 'settlement' && /-change-|-2026-12-17-/.test(file)) assert.equal(rows, 527, file); // every settlement on the map
    else if (area === 'settlement') assert.ok(rows > 200 && rows < 230, file);
    else assert.equal(rows, AREAS[area], file);
  }
});

test('the 1993 wards have one map number each, in their own district', () => {
  const ids = Object.values(wardIds);
  assert.equal(ids.length, 582);
  assert.equal(new Set(ids).size, 582);
  const districts = new Map();
  for (const [code, id] of Object.entries(wardIds)) districts.set(code.slice(0, 4), (districts.get(code.slice(0, 4)) || new Set()).add(Math.floor(id / 100)));
  assert.equal(districts.size, 26);
  for (const [district, numbers] of districts) assert.equal(numbers.size, 1, district);
});

test('the areas add up to NISRA\'s figure for Northern Ireland', () => {
  for (const [file, { sums }] of Object.entries(checks)) {
    if (file.includes('settlement')) continue; // the countryside is left out
    const [, year, area] = /ni-(\d{4})-.*-([a-z0-9]+)[.]csv$/.exec(file);
    for (const [column, [sum, national]] of Object.entries(sums)) {
      // Data Zones have owner-occupied homes only with shared ownership (0.9% of households).
      if (year === '2021' && area === 'dz' && column === 'OwnerOccupied') continue;
      // Three commissioned files have counts NISRA gives no Northern Ireland total for here.
      if (national === null) {
        assert.match(file, /ni-(2011-deprivation-2026-12-16-dz|2021-deprivation-2026-12-16-ward|2021-work-2026-12-16-ward)[.]csv$/);
        continue;
      }
      // The commissioned 2011 Data Zone tables leave out the 92 Data Zones with fewer than 200 residents.
      if (year === '2011' && area === 'dz' && file.includes('-2026-12-16-')) {
        assert.ok(sum < national && sum > national * 0.985, `${file} ${column}: ${sum} of ${national}`);
        continue;
      }
      // 2011 is exact. NISRA adjusts small counts in 2001 and perturbs every 2021 count.
      const allowed = year === '2011' ? 0 : Math.max(150, national * 0.0005);
      assert.ok(Math.abs(sum - national) <= allowed, `${file} ${column}: ${sum}, not ${national}`);
    }
  }
});

test('the Northern Ireland percentages are the ones NISRA\'s Census 2021 bulletins print', () => {
  // [file, count, total, {census: printed}], from the statistical bulletins of phases 1 to 3.
  const printed = [
    ['identity', 'MinorityEthnic', 'ResidentsByEthnicGroup', { 2001: 0.8, 2011: 1.8, 2021: 3.4 }],
    ['identity', 'BornElsewhere', 'ResidentsByBirthplace', { 2011: 4.5, 2021: 6.5 }],
    ['health', 'UnpaidCare', 'Aged5AndOverByCare', { 2001: 11.8, 2011: 12.7, 2021: 12.4 }],
    ['health', 'GoodHealth', 'ResidentsByHealth', { 2011: 79.5, 2021: 78.7 }],
    ['households', 'SocialRented', 'HouseholdsByTenure', { 2001: 21.2, 2011: 14.9, 2021: 15.3 }],
    ['households', 'PrivateRented', 'HouseholdsByTenure', { 2001: 9.2, 2011: 15.1, 2021: 17.2 }],
    ['households', 'NoCar', 'HouseholdsByCars', { 2011: 22.7 }],
    ['households', 'NoUsualResidents', 'HouseholdSpaces', { 2021: 6.4 }],
  ];
  for (const [file, count, total, years] of printed) {
    for (const [year, percent] of Object.entries(years)) {
      const sums = sumsOf(year, file, year !== '2021' ? 'lgd1993' : 'lgd');
      assert.equal(Math.round((1000 * sums[count][1]) / sums[total][1]) / 10, percent, `${count} ${year}`);
    }
  }
});

test('a change map is only made where both censuses have the topic', () => {
  for (const e of entries.filter((x) => x.period)) {
    const [before, after] = e.period.split('–');
    assert.equal(e.tableColumns.length, 4, e.id);
    assert.ok(e.tableColumns[1].includes(before) && e.tableColumns[2].includes(after), e.id);
    assert.equal(e.tableColumns[3], e.valueColumn);
    assert.equal(e.estimate === true && e.geography === 'wards-1993', false, `${e.id}: the 1993 wards did not change`);
  }
  // Asked differently, or of other ages: no change map.
  for (const topic of ['no-quals', 'level-4-plus', 'work-from-home', 'in-employment', 'farming']) assert.equal(entries.some((e) => e.topic === `${topic}-change`), false, topic);
});

test('the CSVs on this machine are the recorded ones, and have every column their maps name', { skip: !existsSync(path.join(REPO_ROOT, Object.keys(checks)[0])) }, () => {
  const headers = new Map();
  for (const [file, { sha256, rows }] of Object.entries(checks)) {
    const text = readFileSync(path.join(REPO_ROOT, file), 'utf8');
    assert.equal(createHash('sha256').update(text).digest('hex'), sha256, file);
    const lines = text.trimEnd().split('\n');
    assert.equal(lines.length - 1, rows, file);
    headers.set(file, new Set(lines[0].split(',')));
  }
  for (const e of entries) for (const column of [...e.tableColumns, e.csvKeyColumn, e.valueColumn]) assert.ok(headers.get(e.csv).has(column), `${e.id}: ${column}`);
});

test('the commissioned 2011 Data Zone maps say why 92 Data Zones have no figure, and no topic waits for a place', () => {
  const dz = entries.filter((e) => e.csv.includes('-2026-12-16-dz') && (e.year === 2011 || e.period));
  assert.ok(dz.length >= 10);
  for (const e of dz) assert.match(e.noFigureNote, /fewer than 200 usual residents in 2011/, e.id);
  // The overall measure and housing were not defined alike in the two censuses.
  for (const topic of ['deprived-any', 'deprived-housing']) assert.equal(entries.some((e) => e.topic === `${topic}-change`), false, topic);
  // The 28 maps that waited hidden for a place have one (Phelim Birch's list of 21 Dec 2026).
  assert.equal(entries.filter((e) => /^(deprived-|low-paying|married|never-married|crowded-)/.test(e.topic)).length, 28);
  assert.deepEqual(entries.filter((e) => e.hidden).map((e) => e.id), []);
});

test('a Neighbourhood Renewal Area map is joined by name and marked as an estimate', () => {
  const nra = entries.filter((e) => e.geography === 'nra');
  assert.equal(nra.length, 42);
  for (const e of nra) {
    assert.deepEqual([e.joinKey, e.csvKeyColumn, e.estimate, e.source.licence.short], ['NRA', 'Geography', true, 'OGL v3.0'], e.id);
    assert.match(e.source.title, /^NISRA Census 2021, commissioned table CT0\d{3} /, e.id);
  }
  // CT0080 counts empty homes as well as households, so it makes no map.
  assert.equal(nra.some((e) => e.topic === 'detached-houses'), false);
});

test('settlement people, households and household size are NISRA\'s exact counts in both censuses, on the same colours', () => {
  const all = [...entries, ...read('data/database/data-entries/existing.json').dataEntries];
  for (const topic of ['population', 'households', 'household-size']) {
    const [first, second] = [2011, 2021].map((year) => all.find((e) => e.topic === topic && e.year === year && e.areaType === 'Settlement 2015'));
    assert.deepEqual([first.id, second.id], [`ni-2011-${topic}-settlement`, `data-2021-${topic}-settlement`], 'the ids the maps have always had');
    assert.deepEqual([first.table, second.table], ['CT0611NI', 'CT0126']);
    assert.deepEqual([first.source.title, second.source.title].map((t) => /commissioned table (CT\d+(?:NI)?) /.exec(t)[1]), ['CT0611NI', 'CT0126']);
    assert.deepEqual(first.breaks, second.breaks);
    // Ten classes for people and households, so a city does not share a colour with a town of 2,000.
    if (topic !== 'household-size') assert.deepEqual([first.breaks.length, first.breaks.at(-1)], [9, topic === 'population' ? 50000 : 20000]);
    for (const e of [first, second]) {
      assert.equal(e.estimate, undefined, e.id);
      assert.match(e.csv, /-2026-12-17-settlement[.]csv$/);
      assert.ok(checks[e.csv], e.csv);
    }
    // All 527 settlements on the map have 2011 counts; NISRA withholds six of 2021.
    const change = entries.find((e) => e.id === `ni-2011-2021-${topic}-change-settlement`);
    assert.equal(first.noFigureNote, undefined);
    for (const e of [second, change]) assert.match(e.noFigureNote, /NISRA withholds the counts/, e.id);
  }
});

test('a settlement whose 2021 counts NISRA withholds is blank, never nought, and the change maps have the counts of each census', {
  skip: !existsSync(path.join(REPO_ROOT, 'data/census/derived/ni-2021-population-2026-12-17-settlement.csv')),
}, () => {
  const table = (name) => parseCsv(readFileSync(path.join(REPO_ROOT, `data/census/derived/ni-${name}-settlement.csv`), 'utf8'));
  const change = table('2011-2021-change-2026-12-16');
  for (const [file, column] of [['population', 'Population'], ['households', 'Households'], ['households', 'AverageHouseholdSize']]) {
    for (const year of [2011, 2021]) {
      const rows = table(`${year}-${file}-2026-12-17`);
      assert.equal(rows.filter((r) => r[column] === '').length, year === 2021 ? 6 : 0, `${year} ${column}`);
      assert.equal(rows.some((r) => r[column] !== '' && Number(r[column]) <= 0), false);
      assert.deepEqual(rows.map((r) => [r.GeographyCode, r[column]]), change.map((r) => [r.GeographyCode, r[`${column}_${year}`]]), `${year} ${column}`);
    }
  }
  assert.equal(table('2021-population-2026-12-17').find((r) => r.Geography === 'CRAWFORDSBURN').Population, '632');
});
