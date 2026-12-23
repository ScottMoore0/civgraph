// The tile build takes a map's download, or a file whose difference from it is written down, and
// nothing else (packages/maps-pipeline/src/source-download.mjs, applied by src/tiles/pmtiles.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { REPO_ROOT, SITE } from '@civgraph/config/node';
import { isObject } from '@civgraph/maps-pipeline/etag.mjs';
import { fgbDownloads, sourceVerdict } from '@civgraph/maps-pipeline/source-download.mjs';

const MIB = 1024 * 1024;
const hash = (algorithm, bytes) => createHash(algorithm).update(bytes);
const hex = (algorithm, bytes) => hash(algorithm, bytes).digest('hex');
const DOWNLOAD = Buffer.from('the agglomeration, 70,419 areas');
const SWAPPED = Buffer.from('one airport contour, 7 areas');
const url = 'https://data.example.test/data/maps/noise.fgb';
const ask = (bytes, more = {}) => sourceVerdict({
  layerId: 'noise-vector', bytes, sha256: hex('sha256', bytes), download: url,
  checksum: { bytes: DOWNLOAD.length, etag: hex('md5', DOWNLOAD) }, written: undefined, ...more,
});

test('the download itself is taken; a swapped file is refused, with the line that would accept it', () => {
  assert.equal(ask(DOWNLOAD).state, 'same');
  const { state, why } = ask(SWAPPED);
  assert.equal(state, 'refused');
  assert.match(why, new RegExp(`"noise-vector": \\{ "source": "${hex('sha256', SWAPPED)}", "why": "..." \\}`));
});

test('a file of the same size with other contents is refused', () => {
  assert.equal(ask(Buffer.from(DOWNLOAD.toString().toUpperCase())).state, 'refused');
});

test('a written difference accepts the one file it names, not whatever takes its place later', () => {
  const written = { source: hex('sha256', SWAPPED), why: 'Invented' };
  assert.deepEqual(ask(SWAPPED, { written }), { state: 'written-down', why: 'Invented' });
  assert.equal(ask(Buffer.from('a third file'), { written }).state, 'refused');
});

test('a download with no recorded checksum is refused; a map with no download has nothing to match', () => {
  assert.match(ask(DOWNLOAD, { checksum: undefined }).why, /download-checksums\.mjs --write/);
  assert.equal(ask(DOWNLOAD, { download: undefined }).state, 'no-download');
});

test('a multipart ETag is matched by its parts; one that says nothing is not a match', () => {
  const big = Buffer.alloc(9 * MIB, 7);
  const parts = [big.subarray(0, 8 * MIB), big.subarray(8 * MIB)].map((p) => hash('md5', p).digest());
  const object = { bytes: big.length, etag: `${hex('md5', Buffer.concat(parts))}-2` };
  assert.equal(isObject(big, object), true);
  big[5] = 8;
  assert.equal(isObject(big, object), false);
  assert.equal(isObject(big, { bytes: null, etag: 'unknown' }), null);
  assert.equal(ask(DOWNLOAD, { checksum: { bytes: DOWNLOAD.length, etag: 'unknown' } }).state, 'refused');
});

test('downloads are found on maps and variants, and a repository path becomes an address', () => {
  const found = fgbDownloads({ maps: [{ id: 'a', files: { fgb: '/data/maps/a.fgb' }, variants: [{ id: 'b', files: { fgb: url } }] }, { id: 'c' }] }, 'https://data.example.test');
  assert.deepEqual([...found], [['a', 'https://data.example.test/data/maps/a.fgb'], ['b', url]]);
});

test('the tile build stops at a swapped source, before it touches the archive it has', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'tile-build-'));
  const write = (file, value) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), typeof value === 'object' && !Buffer.isBuffer(value) ? JSON.stringify(value) : value);
  };
  try {
    write('render/metadata/maps-test.json', { layers: [{ id: 'noise-vector', sourceMapId: 'noise', sourceType: 'pmtiles', sourceFile: 'cache/noise.fgb', bounds: [[54, -6], [55, -5]] }] });
    write('data/database/maps.json', { maps: [{ id: 'noise', files: { fgb: 'data/maps/noise.fgb' } }] });
    write('data/database/download-checksums.json', { downloads: { [`${SITE.dataOrigin}/data/maps/noise.fgb`]: { bytes: DOWNLOAD.length, etag: hex('md5', DOWNLOAD) } } });
    write('data/database/tile-extents.json', { archives: {} });
    write('config/tile-source-differences.json', { layers: {} });
    write('render/pmtiles/generated/noise-vector.pmtiles', 'the archive it has');
    write('cache/noise.fgb', SWAPPED);
    const run = spawnSync(process.execPath, [path.join(REPO_ROOT, 'packages/maps-pipeline/src/tiles/pmtiles.mjs'), '--force', '--no-metadata', '--ids', 'noise-vector'], { cwd: root, encoding: 'utf8' });
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /noise-vector: not built\. the source file \(28 bytes\) is not the map's download/);
    assert.equal(readFileSync(path.join(root, 'render/pmtiles/generated/noise-vector.pmtiles'), 'utf8'), 'the archive it has');
    assert.ok(!existsSync(path.join(root, 'render/pmtiles/generated/noise-vector.pmtiles.before')));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('every written difference names a map that is drawn, one file, and a reason', () => {
  const { layers } = JSON.parse(readFileSync('config/tile-source-differences.json', 'utf8'));
  const drawn = new Set(JSON.parse(readFileSync('render/metadata/maps-test.json', 'utf8')).layers.map((l) => l.id));
  for (const [id, entry] of Object.entries(layers)) {
    assert.ok(drawn.has(id), `${id} is not a layer: take it off`);
    assert.deepEqual(Object.keys(entry), ['source', 'why'], id);
    assert.match(entry.source, /^[0-9a-f]{64}$/, id);
    assert.ok(entry.why.length > 20, `${id}: say why`);
  }
});
