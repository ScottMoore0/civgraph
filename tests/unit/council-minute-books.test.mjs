/**
 * The council minute books (owner, 22 Dec 2026): the registry's rules, the source records made from
 * it, the page of a volume and of the list, and the registry written from an upload's manifest.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { megabytesText } from '@civgraph/core/format.js';
import { REPO_ROOT } from '@civgraph/registries/index.mjs';
import { databaseValueErrors } from '@civgraph/registries/database.mjs';
import { sourceBody } from '@civgraph/ui/templates/records/source.js';
import { buildSources } from '../../scripts/build/browse-indexes/sources.mjs';
import { councilMinuteBookSources, minuteBookTitle } from '../../scripts/build/browse-indexes/council-minute-books.mjs';
import { buildRegistry, PERMISSION } from '../../scripts/ingest/council-minutes/build-registry.mjs';

/** @typedef {import('../../scripts/build/browse-indexes/council-minute-books.mjs').MinuteBook} MinuteBook */

/** @param {Partial<MinuteBook> & { id: string }} fields @returns {MinuteBook} */
const book = (fields) => ({
  council: 'Limerick County Council', body: 'county council', kind: 'minute book', reference: 'LK/MIN/1', start: '1899-04-22', end: '1903-03-11',
  publisher: 'Limerick Archives', publisherPage: 'https://www.limerick.ie/minute-books', internetArchiveItem: `civgraph-council-minutes-${fields.id}`,
  licence: '', permission: '', rightsState: 'awaiting-owner', rightsAsked: '2026-12-22',
  files: [{ name: `${fields.id}.pdf`, pages: 424, bytes: 115194130, md5: 'a'.repeat(32), verified: '2026-12-22' }],
  ...fields,
});
/** @param {string} id @param {number} n */
const parts = (id, n) => Array.from({ length: n }, (_, i) => ({ name: `${id}-part-0${i + 1}.pdf`, pages: 10, bytes: 4200000, md5: 'b'.repeat(32), verified: '2026-12-22' }));
/** @param {MinuteBook[]} volumes */
const errorsOf = (volumes) => databaseValueErrors('council-minute-books', { schemaVersion: 1, about: 'x', volumes }, { root: REPO_ROOT });
/** @param {MinuteBook[]} volumes */
const recordsOf = (volumes) => buildSources({}, {}, [], [], new Set(), { sources: councilMinuteBookSources({ volumes }) });

test('minute books: a blank licence is allowed only while the volume says it awaits the owner', () => {
  assert.deepEqual(errorsOf([book({ id: 'limerick-county-lk-min-1' })]), []);
  const { rightsState, rightsAsked, ...plain } = book({ id: 'a-1' });
  assert.ok(rightsState && rightsAsked);
  assert.ok(errorsOf([plain]).some((e) => e.includes('a blank licence or permission needs rightsState')));
  assert.ok(errorsOf([{ ...plain, licence: 'CC BY 4.0' }]).some((e) => e.includes('a blank licence or permission needs rightsState')), 'one of the two is not enough');
  assert.deepEqual(errorsOf([{ ...plain, licence: 'CC BY 4.0', permission: 'Limerick Archives' }]), []);
  assert.ok(errorsOf([book({ id: 'a-1', licence: 'CC BY 4.0' })]).some((e) => e.includes('awaits the owner\'s wording but has a licence')));
});

test('minute books: an item at another address needs the reason and the owner\'s words on the row (owner, 23 Dec 2026, item 1f)', () => {
  const second = { reason: 'Its first upload is hidden', owner: '"Do this."' };
  assert.deepEqual(errorsOf([book({ id: 'a-1', internetArchiveItem: 'civgraph-council-minutes-a-1955-1959', secondAddress: second })]), []);
  assert.ok(errorsOf([book({ id: 'a-1', internetArchiveItem: 'civgraph-council-minutes-a-1955-1959' })]).some((e) => e.includes('not named after it')), 'any other mismatch still fails');
  assert.ok(errorsOf([book({ id: 'a-1', secondAddress: second })]).some((e) => e.includes('records a second address, but its item is named after it')));
  assert.ok(errorsOf([book({ id: 'a-1', internetArchiveItem: 'civgraph-council-minutes-a-x', secondAddress: { reason: 'x', owner: ' ' } })]).some((e) => e.includes("the owner's words")));
  assert.ok(errorsOf([book({ id: 'a-1', internetArchiveItem: 'civgraph-council-minutes-a-x', secondAddress: /** @type {never} */ ({ reason: 'x' }) })]).length > 0, 'the schema wants both');
});

test('minute books: the permission alone is given while only the licence awaits the owner (item 1g)', () => {
  const only = book({ id: 'a-1', permission: PERMISSION, rightsState: 'licence-awaiting-owner' });
  assert.deepEqual(errorsOf([only]), []);
  assert.ok(errorsOf([{ ...only, permission: '' }]).some((e) => e.includes('only its licence awaits the owner')));
  assert.ok(errorsOf([{ ...only, licence: 'CC BY 4.0' }]).some((e) => e.includes('only its licence awaits the owner')));
  const record = recordsOf([only]).find((r) => r.type === 'council-minute-book');
  const page = String(sourceBody(/** @type {import('@civgraph/ui/templates/records/source.js').SourceRecord} */ (record)).body);
  assert.match(page, /Permission<\/dt><dd[^>]*>Published with the permission of the archive that holds it\.</);
  assert.doesNotMatch(page, /<dt[^>]*>Licence</, 'no licence is invented');
});

test('minute books: every volume of the committed registry carries the approved permission line', () => {
  const registry = /** @type {{ volumes: MinuteBook[] }} */ (JSON.parse(readFileSync(path.join(REPO_ROOT, 'data/database/council-minute-books.json'), 'utf8')));
  assert.equal(PERMISSION, 'Published with the permission of the archive that holds it.');
  for (const volume of registry.volumes) assert.equal(volume.permission, PERMISSION, volume.id);
  assert.deepEqual(errorsOf(registry.volumes), []);
});

test('minute books: ids, item and file names, and dates are held to each other', () => {
  const two = book({ id: 'a-1' });
  assert.ok(errorsOf([two, two]).some((e) => e.includes('listed twice')));
  assert.ok(errorsOf([book({ id: 'a-1', internetArchiveItem: 'civgraph-council-minutes-a-2' })]).some((e) => e.includes('not named after it')));
  assert.ok(errorsOf([book({ id: 'a-1', start: '1904' })]).some((e) => e.includes('starts after it ends')));
  assert.deepEqual(errorsOf([book({ id: 'a-1', files: parts('a-1', 3) })]), []);
  assert.ok(errorsOf([book({ id: 'a-1', files: parts('a-1', 3).reverse() })]).some((e) => e.includes('file 1 is a-1-part-03.pdf')));
});

test('minute books: a volume page gives the council, dates, reference and files, and invents no licence', () => {
  const id = 'galway-county-gc-1-02';
  const records = recordsOf([book({ id, council: 'Galway County Council', reference: 'GC/1/2', start: '1908-01-29', end: '1917-06-14', publisher: 'Galway County Council Archives', files: parts(id, 2) })]);
  const record = /** @type {import('../../scripts/build/browse-indexes/types.mjs').SourceRecord} */ (records.find((r) => r.type === 'council-minute-book'));
  assert.equal(record.slug, `council-minutes-${id}`);
  assert.equal(record.title, 'Galway County Council minute book GC/1/2, 29 January 1908 to 14 June 1917');
  const { body, jsonLd } = sourceBody(/** @type {import('@civgraph/ui/templates/records/source.js').SourceRecord} */ (record));
  const page = String(body);
  for (const text of ['Galway County Council', 'GC/1/2', '29 January 1908 to 14 June 1917', 'Part 1 of 2', '4.2 MB',
    `https://archive.org/details/civgraph-council-minutes-${id}`, `https://archive.org/download/civgraph-council-minutes-${id}/${id}-part-02.pdf`, '/browse/sources/council-minute-books']) assert.ok(page.includes(text), text);
  assert.doesNotMatch(page, /undefined|\[object|<dt[^>]*>(Licence|Permission)<|awaiting/);
  assert.equal(/** @type {{ license?: unknown }} */ (jsonLd).license, undefined);
  assert.equal(/** @type {{ temporalCoverage?: unknown }} */ (jsonLd).temporalCoverage, '1908-01-29/1917-06-14');
});

test('minute books: the licence and permission show once they are given', () => {
  const { rightsState, rightsAsked, ...plain } = book({ id: 'a-1', licence: 'CC BY 4.0', permission: 'Limerick Archives, 2026' });
  assert.ok(rightsState && rightsAsked);
  const record = recordsOf([plain]).find((r) => r.type === 'council-minute-book');
  const page = String(sourceBody(/** @type {import('@civgraph/ui/templates/records/source.js').SourceRecord} */ (record)).body);
  assert.match(page, /Licence<\/dt><dd[^>]*>CC BY 4.0/);
  assert.match(page, /Permission<\/dt><dd[^>]*>Limerick Archives, 2026/);
});

test('minute books: the list has every volume under its council, in order', () => {
  const records = recordsOf([book({ id: 'z-2', council: 'Tuam Town Commissioners', start: '1875', end: '1891' }), book({ id: 'l-2', start: '1903-03-28', end: '1905' }), book({ id: 'l-1' })]);
  const list = records.find((r) => r.slug === 'council-minute-books');
  const page = String(sourceBody(/** @type {import('@civgraph/ui/templates/records/source.js').SourceRecord} */ (list)).body);
  const at = ['<h3>Limerick County Council</h3>', 'council-minutes-l-1"', 'council-minutes-l-2"', '<h3>Tuam Town Commissioners</h3>', 'council-minutes-z-2"'].map((text) => page.indexOf(text));
  assert.ok(at.every((i) => i > 0), String(at));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
  assert.deepEqual(councilMinuteBookSources({ volumes: [] }), [], 'no empty list page');
});

test('minute books: the registry takes only volumes that are wholly up, and keeps the owner\'s wording', () => {
  const file = (/** @type {string} */ name) => ({ name, pages: 3, bytes: 9, md5: 'c'.repeat(32) });
  const volume = (/** @type {string} */ id, /** @type {string[]} */ names) => ({ identifier: `civgraph-council-minutes-${id}`, id, council: 'A', body: 'corporation', kind: 'minute book', reference: '', start: '1900', end: '1901', publisher: 'P', page: 'https://example.org', files: names.map(file) });
  const row = (/** @type {string} */ id, /** @type {string} */ name, match = true) => ({ identifier: `civgraph-council-minutes-${id}`, file: name, md5: 'c'.repeat(32), archiveMd5: match ? 'c'.repeat(32) : 'd'.repeat(32), match, verifiedAt: '2026-12-22T19:00:00Z' });
  const volumes = [volume('b', ['b-part-01.pdf', 'b-part-02.pdf']), volume('a', ['a.pdf']), volume('c', ['c.pdf'])];
  const first = buildRegistry(volumes, [row('b', 'b-part-01.pdf'), row('a', 'a.pdf'), row('c', 'c.pdf', false)]);
  assert.deepEqual(first.volumes.map((v) => v.id), ['a'], 'a part missing, and a file whose MD5 differs');
  assert.deepEqual(databaseValueErrors('council-minute-books', first, { root: REPO_ROOT }), []);
  const { rightsState, rightsAsked, ...given } = { ...first.volumes[0], licence: 'L', permission: 'P' };
  assert.ok(rightsState && rightsAsked);
  const again = buildRegistry(volumes, [row('a', 'a.pdf'), row('c', 'c.pdf')], { volumes: [given] });
  // A volume new to the registry takes the owner's permission line (23 Dec 2026, item 1g); its licence awaits him.
  assert.deepEqual(again.volumes.map((v) => [v.id, v.licence, v.permission, v.rightsState]), [['a', 'L', 'P', undefined], ['c', '', PERMISSION, 'licence-awaiting-owner']]);
  assert.deepEqual(databaseValueErrors('council-minute-books', again, { root: REPO_ROOT }), []);
  // A second address he approved is kept when the registry is written again (item 1f).
  const second = { reason: 'Uploaded again', owner: 'I approve' };
  const moved = buildRegistry([{ ...volumes[1], identifier: 'civgraph-council-minutes-a-again' }], [{ ...row('a', 'a.pdf'), identifier: 'civgraph-council-minutes-a-again' }], { volumes: [{ ...given, secondAddress: second }] });
  assert.deepEqual(moved.volumes[0]?.secondAddress, second);
  assert.deepEqual(databaseValueErrors('council-minute-books', moved, { root: REPO_ROOT }), []);
});

test('minute books: the committed registry makes one titled record a volume', () => {
  const registry = /** @type {{ volumes: MinuteBook[] }} */ (JSON.parse(readFileSync(path.join(REPO_ROOT, 'data/database/council-minute-books.json'), 'utf8')));
  const records = councilMinuteBookSources(registry);
  assert.equal(records.length, registry.volumes.length ? registry.volumes.length + 1 : 0);
  for (const volume of registry.volumes) assert.match(minuteBookTitle(volume), /^\S.*, \S.*\d{4}$/);
});

test('megabytesText: whole above ten, one decimal below, blank for none', () => {
  assert.deepEqual([115194130, 4200000, 12000, 0, null, undefined].map(megabytesText), ['115 MB', '4.2 MB', '0.1 MB', '', '', '']);
});
