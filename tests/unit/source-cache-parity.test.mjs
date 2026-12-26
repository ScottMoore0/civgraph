// verify:source-cache and check:source-cache (scripts/publish/verify-source-cache-parity.mjs): the
// working copy a map is drawn from is its download, whichever form R2's ETag takes. It could not read
// the multipart form until 26 Dec 2026, and passed thirteen council maps drawn from old files.
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SITE, repoPath } from '@civgraph/config/node';

const JULY = Buffer.from('the corrected file of 25 July');
const MAY = Buffer.from('the first file, of May 2026..');
const md5 = (/** @type {Buffer} */ bytes) => createHash('md5').update(bytes).digest();
/** The ETag of a file uploaded in one part of a multipart upload. */
const multipart = `${md5(md5(JULY)).toString('hex')}-1`;
const url = `${SITE.dataOrigin}/data/maps/councils.fgb`;

/**
 * The check, offline, in a made-up repository with one map.
 * @param {{ copy: Buffer, etag?: string, layers?: object, stale?: object }} setup
 */
function run({ copy, etag = multipart, layers = {}, stale = {} }) {
  const root = mkdtempSync(path.join(tmpdir(), 'source-cache-'));
  const write = (/** @type {string} */ file, /** @type {Buffer | string} */ value) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), value);
  };
  try {
    write('render/metadata/maps-test.json', JSON.stringify({ layers: [{ id: 'councils-vector', sourceMapId: 'councils', sourceFile: 'cache/councils.fgb' }] }));
    write('data/database/maps.json', JSON.stringify({ maps: [{ id: 'councils', files: { fgb: url } }] }));
    write('data/database/download-checksums.json', JSON.stringify({ downloads: { [url]: { bytes: JULY.length, etag } } }));
    write('config/tile-source-differences.json', JSON.stringify({ layers, stale }));
    write('cache/councils.fgb', copy);
    const { status, stdout, stderr } = spawnSync(process.execPath, [repoPath('scripts/publish/verify-source-cache-parity.mjs'), '--recorded'], { cwd: root, encoding: 'utf8' });
    return { status, out: stdout + stderr };
  } finally { rmSync(root, { recursive: true, force: true }); }
}

test('a working copy that is the download passes, for either form of ETag', () => {
  for (const etag of [multipart, md5(JULY).toString('hex')]) {
    const { status, out } = run({ copy: JULY, etag });
    assert.equal(status, 0, out);
    assert.match(out, /1 working copies are the download/);
  }
});

test('an out-of-date working copy fails, for either form of ETag', () => {
  assert.equal(MAY.length, JULY.length, 'the size alone does not tell them apart');
  for (const etag of [multipart, md5(JULY).toString('hex')]) {
    const { status, out } = run({ copy: MAY, etag });
    assert.equal(status, 1, out);
    assert.match(out, /FAIL councils-vector: the source file .* is not the map's download/);
  }
});

test('a written difference passes; a known out-of-date copy is named, and must come off the list once replaced', () => {
  const source = createHash('sha256').update(MAY).digest('hex');
  assert.match(run({ copy: MAY, layers: { 'councils-vector': { source, why: 'the same lines, other words' } } }).out, /1 differ for a written reason/);
  const known = run({ copy: MAY, stale: { 'councils-vector': 'never replaced' } });
  assert.equal(known.status, 0, known.out);
  assert.match(known.out, /never built from: councils-vector/);
  const replaced = run({ copy: JULY, stale: { 'councils-vector': 'never replaced' } });
  assert.equal(replaced.status, 1);
  assert.match(replaced.out, /no longer out of date/);
});
