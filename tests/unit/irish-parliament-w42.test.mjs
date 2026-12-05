// What McGrath's biographical dictionary of the 1640-41 Irish Commons (TCD PhD thesis, 1997; owner approval of
// 5 Dec 2026, item 10: facts and citations only) settles in the Irish Parliament import (stream w42-ip-mcgrath):
// group 82 is one man, Sir Robert Loftus (901077 -> 901243), and Sir Piers Crosbie's Queen's County seat of 1634 is
// 901227's. Groups 44 (Willoughby) and 105 (Balfour) sat after 1700, outside the dictionary: they stay apart, as does
// Ephraim Dawson (902092 / 900455, item 9).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readPersonMerges } from '@civgraph/loader/ingest-registries.mjs';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const commons = JSON.parse(read('data/offices/tenures/irish-parliament.json')).tenures;
const offices = JSON.parse(read('data/offices/tenures/irish-parliament-offices.json')).tenures;
const persons = new Map(JSON.parse(read('data/elections/persons/non-candidate-persons.json')).persons.map((p) => [p.personId, p]));
const redirect = new Map(readPersonMerges().map((m) => [m.drop, m.keep]));
/** @param {{ citations: { fact?: string, url?: string | null, page?: string }[] }} t */
const facts = (t) => t.citations.map((c) => c.fact).filter(Boolean);
const TARA = 'http://hdl.handle.net/2262/77206';

test('IPW42-01 901077 (Robert Loftus, Newry 1634) redirects to 901243 (Sir Robert Loftus, Inistioge 1640)', () => {
  assert.equal(redirect.get('901077'), '901243');
  assert.ok(!persons.has('901077'), '901077 is no longer registered');
  assert.ok(!commons.some((t) => t.personId === '901077'), 'no tenure names 901077');
  const newry = commons.find((t) => t.id === 'irish-commons-newry:901243:by-1634');
  assert.ok(newry, 'the Newry tenure moved under a fresh id');
  assert.deepEqual(facts(newry), ['02606755.2020.1851475#37']);
  assert.ok(newry.citations.some((c) => c.url === TARA && c.page === '200'), 'cited to the dictionary, vol. 1 p. 200');
  const loftus = persons.get('901243');
  assert.ok(loftus?.aliases.includes('Robert Loftus'), 'the printed name of 1634 is kept as an alias');
  assert.deepEqual(loftus?.basis, ['irish-commons-inistioge', 'irish-commons-newry']);
  assert.equal(loftus?.died, '1640');
});

test('IPW42-02 Sir Piers Crosbie: Queen\'s County 1634 is 901227\'s, born 1590, died 1646', () => {
  const seat = offices.filter((t) => facts(t).includes('02606755.2020.1851475#33'));
  assert.equal(seat.length, 1);
  assert.equal(seat[0].personId, '901227');
  assert.equal(seat[0].officeId, 'irish-commons-county-queens-county');
  assert.equal(seat[0].startBy, '1634');
  const crosbie = persons.get('901227');
  assert.equal(crosbie?.born, '1590');
  assert.equal(crosbie?.died, '1646');
  assert.ok(crosbie?.citations.some((c) => c.url === TARA && c.page === '119'));
  assert.ok(crosbie?.citations.some((c) => c.url === 'https://en.wikipedia.org/wiki/Piers_Crosby'));
  assert.ok(!redirect.has('901227'));
});

test('IPW42-03 groups 44 and 105 and Ephraim Dawson stay apart', () => {
  for (const pid of ['900643', '900644', '901409', '901410', '902092', '900455']) {
    assert.ok(!redirect.has(pid), `${pid} is not redirected`);
  }
});
