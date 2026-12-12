// Updated NISRA portal tables read as the portal gives them (PxStat CSV) for the beyond-census maps
// (scripts/ingest/statistics/beyond_lib.py: pxstat_rows, portal_rows, portal_pick): the area dimension
// is the one whose codes are all area codes, the rest keep their labels' headers, and a held
// cleaned table (<table>.csv.gz) is read only when no <table>.csv is in the folder.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import test from 'node:test';

const DIR = fileURLToPath(new URL('../../scripts/ingest/statistics/', import.meta.url));

/**
 * Runs Python with the statistics modules importable; skips when Python is missing.
 * @param {import('node:test').TestContext} t
 * @param {string} code
 * @returns {any}
 */
function py(t, code) {
  const python = process.env.CIVGRAPH_PYTHON || 'python';
  const res = spawnSync(python, ['-c', `import sys, json\nsys.path.insert(0, ${JSON.stringify(DIR)})\n${code}`], { encoding: 'utf8' });
  if (res.error) return t.skip(`no python (${res.error.message})`);
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout);
}

const PXSTAT = [
  '"STATISTIC","Statistic Label","TLIST(Q1)","Quarter","LGD2014","Local Government District","UNIT","VALUE"',
  '"SP","Standardised Price","2026Q1","2026Q1","N09000003","Belfast","Pounds Sterling (£)","181452.3"',
  '"HPI","House Price Index (Q1 2023=100)","2026Q1","2026Q1","N09000003","Belfast","Number","121.46"',
  '"SP","Standardised Price","2026Q1","2026Q1","N92000002","Northern Ireland","Pounds Sterling (£)","198262.0151"',
].join('\n');

test('a PxStat CSV in the cleaned columns, and preferred to the held copy', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'beyond-revised-'));
  try {
    writeFileSync(path.join(dir, 'LPSHPI01.csv'), PXSTAT);
    writeFileSync(path.join(dir, 'LPSHPI01.csv.gz'), gzipSync('Geography Code,Geography Label,Time,Statistic,Unit,Value\nN09000003,Belfast,2026Q1,Standardised Price,x,1\n'));
    writeFileSync(path.join(dir, 'OLD.csv.gz'), gzipSync('Geography Code,Geography Label,Time,Statistic,Unit,Value\nN09000003,Belfast,2016Q1,Standardised Price,x,2\n'));
    const out = py(t, `
from beyond_lib import portal_rows, portal_pick
folder = ${JSON.stringify(dir)}
print(json.dumps([list(portal_rows('LPSHPI01', folder))[0],
                  portal_pick('LPSHPI01', folder, area='Geography Label', period='2026Q1', Statistic='Standardised Price'),
                  portal_pick('OLD', folder, area='Geography Code', period='2016Q1', Statistic='Standardised Price')]))`);
    if (!out) return;
    assert.deepEqual(out[0], { 'Geography Code': 'N09000003', 'Geography Label': 'Belfast', Time: '2026Q1', Statistic: 'Standardised Price', Unit: 'Pounds Sterling (£)', Value: '181452.3' });
    assert.deepEqual(out[1], { Belfast: 181452.3, 'Northern Ireland': 198262.0151 });
    assert.deepEqual(out[2], { N09000003: 2 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a dimension whose codes are not all area codes keeps its label header', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'beyond-revised-'));
  try {
    writeFileSync(path.join(dir, 'T.csv'), [
      '"STATISTIC","Statistic Label","TLIST(A1)","Year","SEX","Sex","LGD2014","Local Government District","UNIT","VALUE"',
      '"P","Population","2025","2025","1","Males","N09000003","Belfast","Number","170000"',
      '"P","Population","2025","2025","All","All persons","N09000003","Belfast","Number","350000"',
    ].join('\n'));
    const out = py(t, `
from beyond_lib import portal_pick
print(json.dumps(portal_pick('T', ${JSON.stringify(dir)}, area='Geography Code', period='2025', Sex='All persons')))`);
    if (!out) return;
    assert.deepEqual(out, { N09000003: 350000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
