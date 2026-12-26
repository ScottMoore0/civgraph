// The gate records of the NISRA data portal tables new on 9 Dec 2026
// (scripts/ingest/census/emit-nisra-portal-table-records.mjs): one approved-table-source a table, in the
// CSO cube records' shape, linking the portal page, NISRA's PxStat CSV and the Civgraph copy with its size.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseCsv } from '@civgraph/loader/ingest-registries.mjs';
import { recordFor } from '../../scripts/ingest/census/emit-nisra-portal-table-records.mjs';
import { readApprovedPublicationGate } from '../../scripts/lib/approved-publication-index.mjs';

const ROW = {
  code: 'GOODJOBSGJC', title: 'Employee jobs meeting the Good Jobs criteria', updated: '2026-11-20', status: 'new', geography: '',
  first_period: '2023', last_period: '2025', bytes: '5041', mirror: 'https://data.civgraph.net/data/nisra-portal/2026-12-09/new/GOODJOBSGJC.csv',
  source: 'https://ws-data.nisra.gov.uk/public/api.restful/PxStat.Data.Cube_API.ReadDataset/GOODJOBSGJC/CSV/1.0/en',
};

test('a new portal table becomes one approved table record', () => {
  const record = recordFor(ROW);
  assert.equal(record.id, 'approved-publication:nisra-portal-goodjobsgjc-employee-jobs-meeting-the-good-jobs-criteria');
  assert.equal(record.type, 'approved-table-source');
  assert.deepEqual(record.provider, ['NISRA']);
  assert.equal(record.licence, 'OGL v3.0');
  assert.match(/** @type {string} */ (record.description), /^NISRA data portal table \(matrix GOODJOBSGJC\), 2023 to 2025\. /);
  assert.deepEqual(/** @type {{ url: string }[]} */ (record.references).map((r) => r.url), [
    'https://data.nisra.gov.uk/table/GOODJOBSGJC', ROW.source, ROW.mirror]);
  assert.deepEqual(/** @type {{ bytes?: number }[]} */ (record.downloads)[0].bytes, 5041);
  assert.equal(/** @type {{ recommendedAction: string }} */ (record.approval).recommendedAction, 'publish');
  assert.equal(record.date, undefined, 'no year in the title, so no date');
  const byLgd = recordFor({ ...ROW, geography: 'Local Government District' });
  assert.match(/** @type {string} */ (byLgd.description), /\(matrix GOODJOBSGJC\) by Local Government District, 2023 to 2025\./);
});

test('the gate holds one record for each of the 200 new tables, with the copy listed for it', () => {
  const listed = parseCsv(readFileSync('data/catalogues/nisra-portal-2026-12-09.csv', 'utf8')).filter((r) => r.status === 'new');
  assert.equal(listed.length, 200);
  const gate = readApprovedPublicationGate();
  assert.equal(gate.manifest.counts?.nisraPortal20261209?.publish, 200);
  /** @type {Map<string, { title?: string, downloads: { url?: string, bytes?: number }[] }>} */
  const records = new Map(gate.sources.filter((s) => String(s.id).startsWith('approved-publication:nisra-portal-'))
    .map((s) => [String(s.approval?.stagingId).replace('nisra-portal-', '').toUpperCase(),
      /** @type {{ title?: string, downloads: { url?: string, bytes?: number }[] }} a record of the emitter, which always gives downloads */ (s)]));
  // The 2 tables of the batch of 16 Dec 2026 and the 29 of 26 Dec 2026 are checked below.
  assert.equal(records.size, 200 + 2 + 29);
  for (const row of listed) {
    const record = records.get(row.code);
    assert.ok(record, row.code);
    if (!record) continue;
    assert.equal(record.downloads[0].url, row.mirror, row.code);
    assert.equal(record.downloads[0].bytes, Number(row.bytes), row.code);
    assert.equal(record.title, row.title || row.code);
  }
});

test('the batch of 26 Dec 2026 has a record for each of its 29 new tables, with the copy of that day', () => {
  const listed = parseCsv(readFileSync('data/catalogues/nisra-portal-retake-2026-12-26.csv', 'utf8')).filter((r) => r.status === 'new');
  assert.equal(listed.length, 29);
  const gate = readApprovedPublicationGate();
  assert.equal(gate.manifest.counts?.nisraPortal20261226?.publish, 29);
  for (const row of listed) {
    const expected = recordFor(/** @type {Parameters<typeof recordFor>[0]} */ (/** @type {unknown} the list has every field */ (row)), '2026-12-26');
    const record = gate.sources.find((s) => s.id === expected.id);
    assert.deepEqual([record?.title, record?.downloads?.[0]?.url, record?.approval?.batchId], [row.title, row.mirror, 'cat1-nisra-portal-2026-12-26'], row.code);
  }
});

test('a later batch has a record for each of its new tables, with the copy of that day', () => {
  const listed = parseCsv(readFileSync('data/catalogues/nisra-portal-retake-2026-12-16.csv', 'utf8')).filter((r) => r.status === 'new');
  assert.deepEqual(listed.map((r) => r.code), ['WMMEQ', 'WMMLGD']);
  const gate = readApprovedPublicationGate();
  assert.equal(gate.manifest.counts?.nisraPortal20261216?.publish, 2);
  for (const row of listed) {
    const expected = recordFor(/** @type {Parameters<typeof recordFor>[0]} */ (/** @type {unknown} the list has every field */ (row)), '2026-12-16');
    assert.equal(expected.downloads[0].label, 'Civgraph copy of 16 Dec 2026');
    const record = gate.sources.find((s) => s.id === expected.id);
    assert.deepEqual([record?.title, record?.downloads?.[0]?.url, record?.approval?.batchId], [row.title, row.mirror, 'cat1-nisra-portal-2026-12-16'], row.code);
  }
});
