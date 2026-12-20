// The Irish members of the Protectorate Parliaments, 1654-59 (scripts/ingest/facts/import_academic_protectorate.py; owner
// approvals of 18 and 20 Dec 2026, stream w60-data).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const json = (/** @type {string} */ f) => JSON.parse(readFileSync(f, 'utf8'));
/** @type {Array<{ id: string, personId: string, officeId: string, start: string, end: string, note?: string, citations: Array<{ kind: string, title: string }> }>} */
const tenures = json('data/offices/tenures/academic-w60-protectorate.json').tenures;
const offices = json('data/offices/offices.json');
const persons = json('data/elections/persons/non-candidate-persons.json').persons;

test('thirty members in each of three parliaments over the same twenty constituencies, and one by-election', () => {
  assert.equal(tenures.length, 91);
  const seats = ['1654-09-03', '1656-09-17', '1659-01-27'].map((day) => tenures.filter((t) => t.start === day).map((t) => t.officeId).sort());
  for (const s of seats) assert.equal(s.length, 30);
  assert.deepEqual(seats[0], seats[1]);
  assert.deepEqual(seats[1], seats[2]);
  assert.equal(new Set(seats[0]).size, 20);
  const held = offices.offices.filter((/** @type {any} */ o) => o.institution === 'protectorate-parliament').map((/** @type {any} */ o) => o.id);
  assert.deepEqual(held.sort(), [...new Set(seats[0])]);
  assert.ok(offices.institutions.some((/** @type {any} */ i) => i.id === 'protectorate-parliament'));
});

test('every seat cites the article and a second record; the by-election says it rests on one source', () => {
  for (const t of tenures) {
    const by = t.id === 'protectorate-commons-kildare-and-wicklow:900948:1657-02';
    assert.equal(t.citations.length >= 2, !by, t.id);
    if (by) assert.match(t.note || '', /one source/);
  }
});

test('seats the page images put right, and members who left before the end', () => {
  const of = (/** @type {string} */ id) => tenures.find((t) => t.id === `protectorate-commons-${id}`);
  const person = (/** @type {string} */ name) => persons.find((/** @type {any} */ p) => p.displayName === name && +p.personId >= 908001 && +p.personId <= 908099).personId;
  assert.ok(of(`county-dublin:${person('John Hewson')}:1654-09-03`));
  assert.ok(of(`meath-and-louth:${person('John Fowke')}:1656-09-17`));
  assert.ok(of(`carlow-wexford-kilkenny-and-queens:${person('Daniel Redman')}:1659-01-27`));
  assert.equal(of(`sligo-leitrim-and-roscommon:${person('Robert King')}:1656-09-17`)?.end, '1657');
  assert.equal(of(`tipperary-and-waterford:${person('John Reynolds')}:1656-09-17`)?.end, '1657-12');
  assert.equal(of('kildare-and-wicklow:900545:1656-09-17')?.end, '1657-02');
});

test('54 persons registered from 908001; Arthur Hill and Thomas Stanley are not joined to held men; Temple is', () => {
  const block = persons.filter((/** @type {any} */ p) => +p.personId >= 908001 && +p.personId <= 908099);
  assert.deepEqual(block.map((/** @type {any} */ p) => p.personId), Array.from({ length: 54 }, (_, i) => String(908001 + i)));
  const holders = new Set(tenures.map((t) => t.personId));
  for (const p of block) assert.ok(holders.has(p.personId), p.displayName);
  for (const id of ['900215', '901368']) assert.ok(!holders.has(id), id);
  const temple = tenures.find((t) => t.personId === '900798');
  assert.ok(temple?.citations.some((c) => /History of Parliament/.test(c.title)), 'the biography names the seat');
});
