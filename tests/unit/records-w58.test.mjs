// Records the w58-records research of 17 Dec 2026 proved wrong or incomplete, changed on the owner's approval of
// 17 Dec 2026: the two Jack Beatties kept apart, seven 1996 Forum list candidates who carried another man's person
// number, and the polling day of 32 more contested Irish seats of January 1910 (two sources each).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readPersonMerges } from '@civgraph/loader/ingest-registries.mjs';

const json = (/** @type {string} */ file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
const BATCH = 'w58-records-2026-12-17';
/** @type {Array<{ batch: string, alsoBatches?: string[], sourceFile: string, source: object, additionalSources?: object[], operations: any[] }>} */
const records = json('data/elections/corrections/source-checked-fixes.json').records;
const mine = records.filter((r) => r.batch === BATCH || (r.alsoBatches || []).includes(BATCH));
/** @type {Map<number, { displayName: string, firstYear: number, lastYear: number, sourceIds: string[], candidacies: number }>} */
const persons = new Map(json('data/elections/persons/person_registry.json').entities.map((/** @type {any} */ e) => [e.personId, e]));
const FORUM = 'northern-ireland-forum-for-political-dialogue/1996-05-30/';
const forumIds = (/** @type {string} */ file) => (mine.find((r) => r.sourceFile.endsWith(FORUM + file))?.operations || [])
  .filter((op) => String(op.path).endsWith('.person_id')).map((op) => op.value);

test('W58R-01 Belfast Central 1953 is Jack Beattie MP (102198); 99944 is the 1996 Forum candidate only', () => {
  const declared = readFileSync(new URL('../../data/elections/persons/label-blanked-identity-keys.csv', import.meta.url), 'utf8');
  assert.match(declared, /^parliament-of-northern-ireland__1953-10-22,Belfast Central,Jack Beattie,8705090,99944,w58-records$/m);
  const mp = persons.get(102198);
  // The declared key takes the place of the row's candidate id (5466601), so the row now joins the MP.
  assert.ok(mp?.sourceIds.includes('8705090'));
  assert.equal(mp?.candidacies, 15, 'the MP has the 1953 Central row as well as his 14');
  assert.ok(![...persons.values()].some((p) => p.sourceIds.includes('5466601')), 'no person keeps the old key');
  assert.ok(!persons.has(99944), 'no registry person holds 99944: the number is the Forum candidate\'s');
  const strangford = JSON.stringify(json(`data/elections-source/data/elections/${FORUM}strangford.json`));
  assert.ok(strangford.includes('"person_id":99944'));
  const redirect = new Map(readPersonMerges().map((m) => [m.drop, m.keep]));
  assert.equal(redirect.get('99944'), undefined, '99944 is not redirected: it stays the Forum candidate\'s address');
  assert.equal(redirect.get('173066'), '102198', 'the published address 173066 answers with the MP it was issued for');
});

test('W58R-02 the Forum candidates proved other men carry their own numbers', () => {
  assert.deepEqual(forumIds('belfast-west.json'), [179001, 101402]);
  assert.deepEqual(forumIds('upper-bann.json'), [179002]);
  assert.deepEqual(forumIds('belfast-north.json').slice(-2), [112880, 179003]);
  assert.deepEqual(forumIds('northern-ireland.json').slice(-3), [112880, 179003, 179004]);
  assert.deepEqual(forumIds('north-antrim.json'), [179004]);
  assert.deepEqual(forumIds('south-down.json'), [33264]);
  for (const r of mine.filter((x) => x.sourceFile.includes(FORUM))) {
    assert.ok(r.source && r.additionalSources?.length, `${r.sourceFile} cites its proof`);
  }
  // The numbers given are above every registry id, and a later re-stamp counts them (person_id_issued.forum_high_water).
  assert.ok(![179001, 179002, 179003, 179004].some((n) => persons.has(n)));
  const reg = json('data/elections/persons/person_registry.json');
  assert.ok(reg.idHighWater >= 179004, `idHighWater ${reg.idHighWater} counts the Forum numbers`);
});

test('W58R-03 32 more Irish polling days of January 1910, each in Walker and a newspaper list of that day', () => {
  const dated = mine.filter((r) => r.sourceFile.includes('1910-01-15/'));
  assert.equal(dated.length, 32);
  for (const r of dated) {
    const note = r.operations.find((op) => op.path === 'dateNote')?.value;
    assert.equal(note.label, 'Polling day');
    assert.match(note.date, /^1910-01-(1[89]|2[0-8]|31)$/);
    assert.ok(note.page >= 171 && note.page <= 176);
    assert.match(JSON.stringify(r.source), /Walker/);
    assert.equal(r.additionalSources?.[0]?.kind, 'newspaper');
  }
  const day = (/** @type {string} */ seat) => dated.find((r) => r.sourceFile.endsWith(`/${seat}.json`))?.operations[0].value.date;
  assert.equal(day('cork-city'), '1910-01-18');
  assert.equal(day('tyrone-e'), '1910-01-28');
  assert.equal(day('cork-w'), '1910-01-31');
  // Not settled: Fermanagh North (in no list of the day's polls found) and Londonderry South (the paper misheads it).
  assert.equal(day('fermanagh-n'), undefined);
  assert.equal(day('londonderry-s'), undefined);
});
