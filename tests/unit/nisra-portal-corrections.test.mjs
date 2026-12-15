// The three held farm census tables with figures ten times too large (owner, 15 Dec 2026: keep them and
// mark them as wrong): every list that names one says so and gives the corrected copy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/registries/index.mjs';
import { parseCsv } from '@civgraph/loader/ingest-registries.mjs';
import { FILE_NOTES } from '../../packages/api/src/handlers/_public-prefixes.js';
import { onRequest } from '../../packages/api/src/handlers/data-index/index.js';

const read = (/** @type {string} */ file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
/** @type {{ files: { code: string, key: string, note: string, corrected: string }[] }} */
const { files } = JSON.parse(read('data/catalogues/nisra-portal-corrections.json'));
const YEARS = /** @type {Record<string, string>} */ ({ FCDEA: '2015-2019', FCLGD: '2013-2019', FCWARD: '2012-2019' });
const HELD = 'data/nisra-portal/cleaned/';

test('each wrong file has its note, its years and its corrected copy', () => {
  assert.deepEqual(files.map((f) => f.code), Object.keys(YEARS));
  for (const f of files) {
    assert.equal(f.key, `${HELD}${f.code}.csv.gz`);
    assert.equal(f.corrected, `https://data.civgraph.net/${HELD}2026-12-15/${f.code}.csv.gz`);
    assert.match(f.note, new RegExp(`Area farmed, Crops and Grass in hectares are ten times too large for ${YEARS[f.code]} `));
  }
});

test('both portal lists mark the wrong copies, and no others', () => {
  for (const name of ['nisra-portal-2026-12-09.csv', 'nisra-portal-retake-2026-12-15.csv']) {
    const rows = parseCsv(read(`data/catalogues/${name}`));
    const marked = rows.filter((/** @type {Record<string, string>} */ r) => r.earlier_copy_note || r.earlier_copy_corrected);
    assert.deepEqual(marked.map((/** @type {Record<string, string>} */ r) => [r.code, r.earlier_copy, r.earlier_copy_note, r.earlier_copy_corrected]),
      files.map((f) => [f.code, `https://data.civgraph.net/${f.key}`, f.note, f.corrected]), name);
  }
});

test('the public data index gives the note beside the file, and leaves the corrected copy unmarked', async () => {
  assert.deepEqual(Object.keys(FILE_NOTES), files.map((f) => f.key));
  const keys = [`${HELD}FCAA.csv.gz`, ...files.map((f) => f.key), `${HELD}2026-12-15/FCDEA.csv.gz`];
  const bucket = { async list() { return { objects: keys.map((key) => ({ key, size: 1, uploaded: new Date(0), httpEtag: '"e"' })), delimitedPrefixes: [], truncated: false }; } };
  const context = /** @type {Parameters<typeof onRequest>[0]} */ (/** @type {unknown} */ ({ request: new Request(`https://civgraph.net/_api/data-index?prefix=${HELD}`), env: { MAPS_BUCKET: bucket } }));
  const answer = await (await onRequest(context)).json();
  assert.deepEqual(answer.files.filter((/** @type {{ note?: string }} */ f) => f.note).map((/** @type {Record<string, string>} */ f) => [f.key, f.note, f.corrected]),
    files.map((f) => [f.key, f.note, f.corrected]));
  assert.equal(answer.files.length, keys.length);
});

test('the notes for readers and agents name the three files', () => {
  for (const file of ['data/catalogues/README.md', 'site/llms.txt', 'data/database/corpus-index.json']) {
    const text = read(file);
    for (const code of Object.keys(YEARS)) assert.ok(text.includes(code), `${file}: ${code}`);
    assert.ok(text.includes('nisra-portal-corrections.json'), file);
  }
});
