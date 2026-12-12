// The links to Civgraph's copies of the NISRA files fetched on 9-10 Dec 2026
// (scripts/ingest/census/enrich-nisra-records-with-r2-copies.mjs): matched on NISRA's address in
// either spelling, added after the NISRA records' own links, never twice, nothing removed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { addCopies, copiesFrom, sameFile } from '../../scripts/ingest/census/enrich-nisra-records-with-r2-copies.mjs';

const NISRA = 'https://www.nisra.gov.uk/system/files/statistics/2025-05/census-2011-commissioned-table-ct0610ni-v2.xlsx';
const COPY = 'https://data.civgraph.net/data/census/ni-2026-12-09/system/files/statistics/2025-05/census-2011-commissioned-table-ct0610ni-v2.xlsx';
const LIST = [
  'group,title,file_name,mirror,source,licence',
  `census,"CT0610NI: Usual resident population, 2011",census-2011-commissioned-table-ct0610ni-v2.xlsx,${COPY},${NISRA},Open Government Licence v3.0`,
].join('\n');

test('one address for both spellings of a link', () => {
  assert.equal(sameFile('https://www.nisra.gov.uk/files/A%20B.XLSX'), sameFile('https://www.nisra.gov.uk/files/a b.xlsx'));
  assert.notEqual(sameFile('https://www.nisra.gov.uk/files/a.xlsx'), sameFile('https://www.nisra.gov.uk/files/b.xlsx'));
  assert.equal(sameFile('not a url'), '');
});

test('the list maps NISRA addresses to copies; quoted cells may hold commas', () => {
  const copies = copiesFrom(LIST);
  assert.equal(copies.size, 1);
  assert.equal(copies.get(sameFile(NISRA)), COPY);
  assert.throws(() => copiesFrom('a,b\n1,2'), /source and mirror/);
});

test('a copy goes after the NISRA link, once, on NISRA records only', () => {
  const nisra = { id: 'approved-publication:nisra-pub-ct0610ni', downloads: [{ label: 'CT0610NI (xlsx)', url: NISRA.replace('ct0610ni', 'CT0610NI'), type: 'xlsx' }, { label: 'Other', url: 'https://www.nisra.gov.uk/x.pdf' }] };
  const other = { id: 'approved-publication:odni-x', downloads: [{ label: 'Same file', url: NISRA }] };
  const copies = copiesFrom(LIST);
  assert.deepEqual(addCopies([nisra, other], copies), { records: 1, linked: 1 });
  assert.equal(nisra.downloads.length, 3);
  assert.deepEqual({ ...nisra.downloads[2], status: undefined }, { label: 'CT0610NI (xlsx) (Civgraph copy)', url: COPY, type: 'xlsx', source: 'Civgraph', status: undefined });
  assert.equal(other.downloads.length, 1);
  assert.deepEqual(addCopies([nisra, other], copies), { records: 0, linked: 0 }, 'a second run adds nothing');
});
