// The OpenDataNI downloader keeps one file per resource id: two resources whose URLs end in the
// same file name get two files (the April mirror overwrote 221 that way), and a refusal stops
// further requests to that host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileNameFor, planPaths, refusalOf, relativePathFor } from '../../scripts/ingest/opendatani/resource-files.mjs';
import { fetchResources, parseList } from '../../scripts/ingest/opendatani/fetch-resources.mjs';

test('resources sharing a URL file name get distinct paths holding their ids', () => {
  const a = { dataset: 'belfast-bike-historical-data', resourceId: 'aaa-1', url: 'https://example.test/api/BelfastBikes?month=1', format: 'JSON' };
  const b = { dataset: 'belfast-bike-historical-data', resourceId: 'bbb-2', url: 'https://example.test/api/BelfastBikes?month=2', format: 'JSON' };
  assert.equal(fileNameFor(a), 'BelfastBikes.json');
  assert.equal(relativePathFor(a), 'belfast-bike-historical-data/aaa-1/BelfastBikes.json');
  const plan = planPaths([a, b]);
  assert.notEqual(plan.get('aaa-1'), plan.get('bbb-2'));
  assert.throws(() => planPaths([a, { ...a }]), /would share/);
});

test('file names: extension from the format, title for a bare download, unsafe characters folded', () => {
  assert.equal(fileNameFor({ dataset: 'd', resourceId: 'r', url: 'https://ws-data.example.test/x/CSV/1.0/en', format: 'CSV' }), 'en.csv');
  assert.equal(fileNameFor({ dataset: 'd', resourceId: 'r', url: 'https://h.test/dataset/x/resource/r/download', title: 'Lurgan 05 03 2012', format: 'ZIP' }), 'Lurgan_05_03_2012.zip');
  assert.equal(fileNameFor({ dataset: 'd', resourceId: 'r', url: 'https://h.test/a/b/Street%20Map%20(2026).tif', format: 'TIFF' }), 'Street_Map_2026_.tif');
});

test('refusals are told apart from missing files', () => {
  assert.equal(refusalOf({ status: 403 }), 'HTTP 403');
  assert.equal(refusalOf({ status: 429 }), 'HTTP 429');
  assert.equal(refusalOf({ status: 404 }), null);
  assert.equal(refusalOf({ status: 200, contentType: 'text/html', format: 'CSV', head: '<title>Request Rejected</title>' }), 'bot check page');
  assert.equal(refusalOf({ status: 200, contentType: 'text/html', format: 'HTML', head: 'captcha' }), null);
  assert.equal(refusalOf({ errorCode: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' }), 'certificate error UNABLE_TO_VERIFY_LEAF_SIGNATURE');
});

test('two resources sharing a file name are fetched into two files; a 403 stops the host', async () => {
  /** @type {string[]} */
  const hits = [];
  const server = createServer((req, res) => {
    hits.push(req.url || '');
    if (req.url === '/one/download/data.csv') { res.end('first\n'); return; }
    if (req.url === '/two/download/data.csv') { res.end('second, longer\n'); return; }
    if (req.url === '/blocked/x.csv') { res.statusCode = 403; res.end('no'); return; }
    res.statusCode = 404; res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const addr = server.address();
  const port = addr && typeof addr === 'object' ? addr.port : 0;
  const base = `http://127.0.0.1:${port}`;
  const dir = mkdtempSync(path.join(tmpdir(), 'odni-fetch-'));
  try {
    const list = parseList([
      'dataset\tresource_id\turl\tformat\tsize\tlicence',
      `ds\tres-1\t${base}/one/download/data.csv\tCSV\t6\tOGL`,
      `ds\tres-2\t${base}/two/download/data.csv\tCSV\t0\tOGL`,
      `ds\tres-3\t${base}/blocked/x.csv\tCSV\t0\tOGL`,
      `ds\tres-4\t${base}/one/download/data.csv\tCSV\t0\tOGL`,
    ].join('\n'));
    const rows = await fetchResources(list, { target: dir, manifest: path.join(dir, '_manifest.csv'), r2Prefix: 'data/sources/x', pauseMs: 0, log: () => {} });
    assert.deepEqual(rows.map((r) => r.status), ['ok', 'ok', 'refused', 'not-requested']);
    assert.equal(readFileSync(path.join(dir, 'ds', 'res-1', 'data.csv'), 'utf8'), 'first\n');
    assert.equal(readFileSync(path.join(dir, 'ds', 'res-2', 'data.csv'), 'utf8'), 'second, longer\n');
    assert.match(readFileSync(path.join(dir, 'ds', 'res-1', 'data.csv.sha256'), 'utf8'), /^[0-9a-f]{64} {2}data\.csv\n$/);
    assert.equal(rows[0]?.r2_key, 'data/sources/x/ds/res-1/data.csv');
    assert.equal(hits.length, 3, 'nothing is asked of a host after it refused');
    const manifest = readFileSync(path.join(dir, '_manifest.csv'), 'utf8').trim().split('\n');
    assert.equal(manifest.length, 5);
    // a rerun keeps what it holds without asking again
    const again = await fetchResources(list.slice(0, 2), { target: dir, manifest: path.join(dir, '_manifest.csv'), pauseMs: 0, log: () => {} });
    assert.deepEqual(again.map((r) => r.status), ['held', 'held']);
    assert.equal(hits.length, 3);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
