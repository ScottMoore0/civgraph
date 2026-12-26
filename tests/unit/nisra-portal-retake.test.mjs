// The re-take of the revised NISRA portal tables (scripts/ingest/census/build_nisra_portal_retake.py):
// a table is cleaned with NISRA's figures as given, a held figure that is NISRA's times a power of ten
// is counted as rescaled, two tables of one title that disagree on Northern Ireland by a power of ten
// are refused, and the farm census hectares are held to the figures NISRA publishes. The copies of
// 16 Jul 2026 had FCDEA, FCLGD and FCWARD hectares ten times too large.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parseCsv } from '@civgraph/loader/ingest-registries.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DIR = path.join(ROOT, 'scripts/ingest/census/');

/**
 * Runs Python with the census modules importable; skips when Python is missing.
 * @param {import('node:test').TestContext} t
 * @param {string} code
 * @returns {any}
 */
function py(t, code) {
  const python = process.env.CIVGRAPH_PYTHON || 'python';
  const res = spawnSync(python, ['-c', `import sys, json\nsys.path.insert(0, ${JSON.stringify(DIR)})\n${code}`], { encoding: 'utf8', cwd: ROOT });
  if (res.error) return t.skip(`no python (${res.error.message})`);
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout);
}

// Rows of NISRA's FCLGD as the portal gives them (PxStat CSV, edition of 11 Dec 2026), verbatim.
const FCLGD = [
  '﻿"STATISTIC","Statistic Label","TLIST(A1)","Year","LGD2014","Local Government District","UNIT","VALUE"',
  '"AFH","Area farmed in hectares","1999","1999","N09000001","Antrim and Newtownabbey","Number",""',
  '"AFH","Area farmed in hectares","2013","2013","N09000001","Antrim and Newtownabbey","Number","42070.2"',
  '"AFH","Area farmed in hectares","2015","2015","N92000002","Northern Ireland","Number","997747.9"',
].join('\n');
// The same cells as the copy of 16 Jul 2026 held them (data/nisra-portal/cleaned/FCLGD.csv.gz).
const HELD = [
  { 'Geography Code': 'N09000001', 'Geography Label': 'Antrim and Newtownabbey', Time: '2013', Statistic: 'Area farmed in hectares', Unit: 'Number', Value: '420702.0' },
  { 'Geography Code': 'N92000002', 'Geography Label': 'Northern Ireland', Time: '2015', Statistic: 'Area farmed in hectares', Unit: 'Number', Value: '9977479.0' },
];

test('a portal table is cleaned with NISRA\'s figures as given, blank figures left out', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'nisra-retake-'));
  try {
    writeFileSync(path.join(dir, 'FCLGD.csv'), FCLGD);
    const out = py(t, `
from build_nisra_portal_retake import clean
rows, meta = clean(${JSON.stringify(path.join(dir, 'FCLGD.csv'))})
print(json.dumps([rows, meta]))`);
    if (!out) return;
    const [rows, meta] = out;
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], { 'Geography Code': 'N09000001', 'Geography Label': 'Antrim and Newtownabbey', Time: '2013', Statistic: 'Area farmed in hectares', Unit: 'Number', Value: '42070.2' });
    assert.deepEqual(meta, { time_dim: 'TLIST(A1)', geo_dim: 'LGD2014', class_dims: [] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('held figures ten times NISRA\'s are counted as rescaled, other big changes as large', (t) => {
  const retaken = [
    { ...HELD[0], Value: '42070.2' },
    { ...HELD[1], Value: '997747.9' },
    { ...HELD[0], Time: '2014', Value: '120' },
  ];
  const held = [...HELD, { ...HELD[0], Time: '2014', Value: '100.0' }];
  const out = py(t, `
from build_nisra_portal_retake import compare, power_of_ten
found = compare(${JSON.stringify(held)}, ${JSON.stringify(retaken)})
print(json.dumps([found['figures_changed'], found['rescaled'], found['rescaled_blocks'], len(found['large']),
                  power_of_ten(420702.0, 42070.2), power_of_ten(18207.0, 1822.1), power_of_ten(100.0, 120.0), power_of_ten(5.0, -0.5)]))`);
  if (!out) return;
  assert.deepEqual(out, [3, 2, { 1: [2, ['2013', '2015']] }, 1, 1, 1, 0, 0]);
});

test('tables of one title that differ on Northern Ireland by a power of ten are refused', (t) => {
  const fcaa = [{ 'Geography Code': 'N92000002', 'Geography Label': 'Northern Ireland', Time: '2015', Statistic: 'Area farmed in hectares', Unit: 'Number', Value: '997747.9' }];
  const out = py(t, `
from build_nisra_portal_retake import ni_conflicts
held = ${JSON.stringify(HELD)}
fcaa = ${JSON.stringify(fcaa)}
right = [dict(r, Value=v) for r, v in zip(held, ['42070.2', '997747.9'])]
print(json.dumps([len(ni_conflicts([('FCAA', 'Farm Census', fcaa), ('FCLGD', 'Farm Census', held)])),
                  len(ni_conflicts([('FCAA', 'Farm Census', fcaa), ('FCLGD', 'Farm Census', right)])),
                  len(ni_conflicts([('FCAA', 'Farm Census', fcaa), ('X', 'Another title', held)]))]))`);
  if (!out) return;
  assert.deepEqual(out, [1, 0, 0]);
});

test('the farm census hectares are held to the figures NISRA publishes', (t) => {
  const checks = JSON.parse(readFileSync(path.join(DIR, 'nisra-portal-checks.json'), 'utf8')).figures;
  const ni2015 = checks.find((/** @type {{ table: string, area: string, period: string }} */ f) => f.table === 'FCLGD' && f.area === 'N92000002' && f.period === '2015');
  assert.equal(ni2015?.value, '997747.9', 'NISRA: Northern Ireland, area farmed in 2015, 997,747.9 hectares');
  assert.deepEqual([...new Set(checks.map((/** @type {{ table: string }} */ f) => f.table))].sort(), ['CCMAA', 'CCMLGD', 'CCMSOA', 'FCDEA', 'FCLGD', 'FCWARD', 'GOODJOBSLGDRLW', 'INDHLEFEQ', 'INDHLEMEQ', 'INDRECWSTENI', 'WDTHS', 'WDTHSLGD', 'WMMEQ', 'WMMLGD']);
  const out = py(t, `
from build_nisra_portal_retake import check_known
figures = json.load(open(${JSON.stringify(path.join(DIR, 'nisra-portal-checks.json'))}, encoding='utf-8'))['figures']
mine = [f for f in figures if f['table'] == 'FCLGD']
held = {'FCLGD': ${JSON.stringify(HELD)}}
right = {'FCLGD': [dict(r, Value=v) for r, v in zip(held['FCLGD'], ['42070.2', '997747.9'])]}
print(json.dumps([len(check_known(mine, held)), len(check_known(mine, right))]))`);
  if (!out) return;
  assert.deepEqual(out, [2, 0], 'the held copy of 16 Jul 2026 misses both figures; the re-take gives both');
});

test('the re-take list records the rescaled farm census tables and a cleaned copy for every table', () => {
  const rows = parseCsv(readFileSync(path.join(ROOT, 'data/catalogues/nisra-portal-retake-2026-12-15.csv'), 'utf8'));
  assert.equal(rows.length, 258);
  assert.equal(rows.filter((r) => r.status === 'updated').length, 58);
  const byCode = Object.fromEntries(rows.map((r) => [r.code, r]));
  for (const [code, from] of [['FCDEA', '2015'], ['FCLGD', '2013'], ['FCWARD', '2012']]) {
    assert.match(byCode[code].rescaled, new RegExp(`held figures 10\\^1 times NISRA's in ${from} to 2019`), code);
    assert.equal(byCode[code].earlier_copy, `https://data.civgraph.net/data/nisra-portal/cleaned/${code}.csv.gz`);
  }
  for (const r of rows) {
    assert.equal(r.cleaned, `https://data.civgraph.net/data/nisra-portal/cleaned/2026-12-15/${r.code}.csv.gz`);
    assert.match(r.cleaned_sha256, /^[0-9a-f]{64}$/);
  }
});

test('a named batch: a table with a held copy is updated, one without is new, one not on the portal stops it', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'nisra-batch-'));
  try {
    writeFileSync(path.join(dir, 'INDHLEFEQ.csv.gz'), '');
    const out = py(t, `
from build_nisra_portal_retake import batch_rows
now = {'WMMLGD': {}, 'INDHLEFEQ': {}}
stopped = False
try:
    batch_rows(['NOTTHERE'], now, '.')
except SystemExit:
    stopped = True
print(json.dumps([[r['status'] for r in batch_rows(['WMMLGD', 'INDHLEFEQ'], now, ${JSON.stringify(dir)})], stopped]))`);
    if (!out) return;
    assert.deepEqual(out, [['new', 'updated'], true]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the batch of 16 Dec 2026: two new tables, two revised with no held figure changed', () => {
  const rows = parseCsv(readFileSync(path.join(ROOT, 'data/catalogues/nisra-portal-retake-2026-12-16.csv'), 'utf8'));
  assert.deepEqual(rows.map((r) => [r.code, r.status, r.cells_compared, r.figures_changed, r.periods_added]), [
    ['WMMEQ', 'new', '', '', ''], ['WMMLGD', 'new', '', '', ''],
    ['INDHLEFEQ', 'updated', '104', '0', '2023-25'], ['INDHLEMEQ', 'updated', '104', '0', '2023-25']]);
  for (const r of rows) assert.equal(r.cleaned, `https://data.civgraph.net/data/nisra-portal/cleaned/2026-12-16/${r.code}.csv.gz`);
});

test('the batch of 17 Dec 2026: the claimant count tables against the copies of 9 Dec 2026, only October 2026 changed', () => {
  const rows = parseCsv(readFileSync(path.join(ROOT, 'data/catalogues/nisra-portal-retake-2026-12-17.csv'), 'utf8'));
  assert.deepEqual(rows.map((r) => [r.code, r.taken, r.figures_changed, r.periods_changed, r.periods_added, r.cells_gone]), [
    ['CCMAA', '2026-12-16', '31', '2026M10', '2026M11', '0'], ['CCMLGD', '2026-12-16', '17', '2026M10', '2026M11', '0'],
    ['CCMSOA', '2026-12-16', '243', '2026M10', '2026M11', '0']]);
  for (const r of rows) {
    assert.equal(r.cleaned, `https://data.civgraph.net/data/nisra-portal/cleaned/2026-12-17/${r.code}.csv.gz`);
    assert.equal(r.earlier_copy, `https://data.civgraph.net/data/nisra-portal/cleaned/2026-12-15/${r.code}.csv.gz`);
  }
});
