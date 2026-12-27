// Second copies of what is only on R2 (scripts/lib/r2-second-copy.mjs), over a stand-in store that
// keeps its objects in memory: read in pieces, proved by the ETag, gone on with after a stop.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { copyObject, copyObjects, listObjects } from '../../scripts/lib/r2-second-copy.mjs';
import { readManifest } from '../../scripts/lib/verified-copy.mjs';

const MIB = 1024 * 1024;
const DAY = '2026-12-01T10:00:00.000Z';
const md5 = (b, form) => createHash('md5').update(b).digest(form);
const single = (b) => `"${md5(b, 'hex')}"`;
const multipart = (b, size) => {
  const parts = Array.from({ length: Math.ceil(b.length / size) }, (_, i) => md5(b.subarray(i * size, (i + 1) * size)));
  return `"${md5(Buffer.concat(parts), 'hex')}-${parts.length}"`;
};
/** @param {Record<string, { body: Buffer | string, etag?: string }>} given */
function store(given) {
  const reads = [];
  const objects = Object.entries(given).map(([key, o]) => { const body = Buffer.from(o.body); return { key, body, size: body.length, etag: o.etag ?? single(body), uploaded: DAY }; });
  return {
    reads,
    async *listAll({ prefix }) { yield* objects.filter((o) => o.key.startsWith(prefix)); },
    async getRange(key, offset, length) { reads.push([key, offset, length]); return new Uint8Array(objects.find((o) => o.key === key).body.subarray(offset, offset + length)); },
  };
}
let base = '';
beforeEach(() => { base = mkdtempSync(path.join(tmpdir(), 'r2-second-copy-')).replace(/\\/g, '/'); });
afterEach(() => rmSync(base, { recursive: true, force: true }));
const run = async (s, prefix = 'data/x/') => copyObjects(s, await listObjects(s, prefix, `${base}/id/x`), { manifest: `${base}/_manifests/id.tsv` });

test('each object is copied under its own name, proved and in the manifest; a second run reads none', async () => {
  const s = store({ 'data/x/a.csv': { body: 'alpha' }, 'data/x/in/b.csv': { body: 'beta' }, 'data/x/empty': { body: '' }, 'data/y/c.csv': { body: 'no' } });
  const done = await run(s);
  assert.deepEqual([done.copied, done.failed, done.files, done.problems], [3, 0, 3, []]);
  assert.equal(readFileSync(`${base}/id/x/in/b.csv`, 'utf8'), 'beta');
  assert.equal(statSync(`${base}/id/x/a.csv`).mtime.toISOString(), DAY);
  assert.deepEqual(readdirSync(`${base}/id/x`).sort(), ['a.csv', 'empty', 'in'], 'no temporary file');
  assert.equal(readManifest(`${base}/_manifests/id.tsv`).get(`${base}/id/x/a.csv`.toLowerCase())?.source, 'r2:data/x/a.csv');
  const reads = s.reads.length;
  assert.equal((await run(s)).already, 3);
  assert.equal(s.reads.length, reads);
});

test('an object sent in parts is proved by its parts, and read in pieces', async () => {
  const body = Buffer.alloc(12 * MIB, 'abcdefg');
  const s = store({ 'data/x/big': { body, etag: multipart(body, 8 * MIB) } });
  const { files: [job] } = await listObjects(s, 'data/x/', `${base}/id/x`);
  assert.equal((await copyObject(s, job, undefined, 5 * MIB)).outcome, 'copied');
  assert.deepEqual(s.reads.map((r) => r.slice(1)), [[0, 5 * MIB], [5 * MIB, 5 * MIB], [10 * MIB, 2 * MIB]]);
});

test('a run that stopped goes on from its last whole piece; bytes of another version are found out', async () => {
  const s = store({ 'data/x/a': { body: '0123456789' } });
  const { files: [job] } = await listObjects(s, 'data/x/', `${base}/id/x`);
  mkdirSync(`${base}/id/x`, { recursive: true });
  writeFileSync(`${job.to}.civgraph-part`, '01234');
  assert.equal((await copyObject(s, job, undefined, 4)).outcome, 'copied');
  assert.deepEqual(s.reads.map((r) => r[1]), [4, 8]);
  assert.equal(readFileSync(job.to, 'utf8'), '0123456789');
  rmSync(job.to);
  writeFileSync(`${job.to}.civgraph-part`, 'XXXX');
  assert.match((await copyObject(s, job, undefined, 4)).note, /not what the ETag names/);
  assert.equal(existsSync(job.to), false);
  assert.equal((await copyObject(s, job, undefined, 4)).outcome, 'copied', 'and the next run starts afresh');
});

test('what is there already is compared with the ETag, without a download, and never overwritten', async () => {
  const s = store({ 'data/x/a': { body: 'alpha' }, 'data/x/b': { body: 'beta' }, 'data/x/c': { body: 'gamma' } });
  mkdirSync(`${base}/id/x`, { recursive: true });
  for (const [name, text] of [['a', 'alpha'], ['b', 'BETA'], ['c', 'longer']]) writeFileSync(`${base}/id/x/${name}`, text);
  const done = await run(s);
  assert.deepEqual([done.already, done.different, done.copied, s.reads.length], [1, 2, 0, 0]);
  assert.equal(readFileSync(`${base}/id/x/b`, 'utf8'), 'BETA');
});

test('no copy is called proved when its ETag cannot be worked out, or a read fails', async () => {
  const s = store({ 'data/x/odd': { body: 'x', etag: '"no-checksum"' }, 'data/x/parts': { body: 'x', etag: `"${'a'.repeat(32)}-7"` } });
  assert.deepEqual([(await run(s)).failed, s.reads.length], [2, 0]);
  const bad = store({ 'data/x/a': { body: 'alpha' } });
  bad.getRange = async () => { throw new Error('the connection dropped'); };
  const done = await run(bad);
  assert.deepEqual([done.failed, existsSync(`${base}/id/x/a`)], [1, false]);
});

test('names a disk cannot keep, two that differ in capitals, sign-ins and RESTRICTED are left out and reported', async () => {
  const s = store(Object.fromEntries(['a:b', 'A.csv', 'a.csv', '../up', 'dot.', 'session_cookies.json', 'RESTRICTED/x', 'ok'].map((n) => [`data/x/${n}`, { body: n }])));
  const { files, skipped } = await listObjects(s, 'data/x/', `${base}/id/x`);
  assert.deepEqual(files.map((f) => f.key), ['data/x/A.csv', 'data/x/ok']);
  assert.deepEqual(skipped.map((k) => k.why), ['unreadable', 'unreadable', 'unreadable', 'unreadable', 'sign-in', 'restricted']);
});
