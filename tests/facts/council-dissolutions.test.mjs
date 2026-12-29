// The councils the Irish state dissolved (data/facts/council-dissolutions.json, scripts/ingest/facts/import_council_dissolutions.py;
// owner, 27 December 2026: record the dissolution with its source and say where no commissioner is named).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const json = (/** @type {string} */ f) => JSON.parse(readFileSync(f, 'utf8'));
const rows = json('data/facts/council-dissolutions.json');
const offices = json('data/offices/offices.json');
/** @type {Map<string, any>} */
const bodies = new Map(offices.institutions.map((/** @type {any} */ i) => [i.id, i]));

test('every row is on its institution, cited to a page, and restored or abolished', () => {
  const held = offices.institutions.flatMap((/** @type {any} */ i) => i.dissolutions || []);
  assert.equal(held.length, rows.dissolutions.length);
  assert.equal(rows.dissolutions.length + rows.notHeld.length, 80, 'the table of pp. 444-445 has 80 rows');
  for (const d of held) {
    assert.equal(Boolean(d.restored) !== Boolean(d.abolished), true);
    assert.match(d.citations[0].title, /^Matthew Potter, The Municipal Revolution in Ireland \(2011\), p\. 44[45]$/);
    for (const c of d.citations) assert.ok(c.page || /, image \d+$/.test(c.title), c.title); // an image has no page number
  }
});

test('the five bodies of 1923 and 1924: only the Dublin guardians have no commissioner named', () => {
  const named = (/** @type {string} */ id) => (bodies.get(id).dissolutions[0].commissioners || []).map((/** @type {any} */ c) => c.name);
  assert.deepEqual(named('council-kerry'), ['Philip Monahan']);
  assert.deepEqual(named('council-leitrim'), ["Padraig O'Siochfhradha"]);
  assert.deepEqual(named('council-cork'), ['Philip Monahan']);
  assert.equal(named('council-dublin').length, 3);
  assert.deepEqual(named('dublin-board-of-guardians'), []);
  assert.deepEqual(bodies.get('council-kerry').dissolutions.map((/** @type {any} */ d) => d.dissolved), ['1923-05', '1930', '1945']);
});
