import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The office holders of six reference books (w64-yearbooks, owner approvals of 23 Dec 2026):
// scripts/ingest/facts/import_books_offices.py.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const { tenures } = readJson('data/offices/tenures/books-office-holders.json');
const { offices, institutions } = readJson('data/offices/offices.json');
const { texts } = readJson('data/facts/books-offices-wording.json');
const register = readJson('data/facts/books-office-holders-register.json').persons;
const persons = readJson('data/elections/persons/non-candidate-persons.json').persons.filter((p) => +p.personId >= 910001 && +p.personId <= 910999);
const officeById = new Map(offices.map((o) => [o.id, o]));
// The Belfast Gazette's notices give some of these terms their day (tests/facts/belfast-gazette.test.mjs).
const byGazette = (t) => t.citations.some((c) => (c.fact || '').endsWith('@w68-gazette'));

test('an undated book gives no start or end; a start is a minister\'s, a year or a date the book prints', () => {
  for (const t of tenures) {
    assert.notEqual(!!t.start, !!t.startBy, `${t.id}: a start or an in-post date, one of them`);
    if (t.startBy) assert.ok(!t.end, `${t.id}: an end with no start`);
    if (t.start && !byGazette(t)) assert.ok(['minister', 'head-of-government', 'deputy-head-of-government', 'law-officer', 'deputy-speaker', 'minister-of-state'].includes(officeById.get(t.officeId).kind), `${t.id}: a start for a ${officeById.get(t.officeId).kind}`);
  }
});

test('a minister\'s start given only to the year carries no note (its date says so); every reader note is one of the registered texts', () => {
  const known = new Set(Object.values(texts));
  for (const t of tenures) {
    // Owner, 24 Dec 2026 (the structured-labels table, 70-74): the year alone; an end says what it is from.
    assert.equal(texts.start_year, undefined);
    for (const s of (t.note || '').split(' · ').filter(Boolean)) assert.ok(known.has(s) && s.startsWith('End date from: '), `${t.id}: ${s}`);
    for (const c of t.citations) if (c.readerNote) assert.ok(known.has(c.readerNote) && (t.startBy || byGazette(t)), `${t.id}: ${c.readerNote}`);
  }
});

test('every registered person is in the committed register, holds an office here, and says why nobody was joined', () => {
  assert.equal(new Set(Object.values(register)).size, Object.keys(register).length);
  const holding = new Map(tenures.filter((t) => +t.personId >= 910001).map((t) => [t.personId, t]));
  assert.deepEqual(persons.map((p) => p.personId), Object.values(register).sort((a, b) => a - b));
  for (const p of persons) assert.match(holding.get(p.personId)?.matchedBy || '', /^registered by this step: /, p.displayName);
});

test('a person Civgraph holds is joined on more than the name', () => {
  for (const t of tenures) if (+t.personId < 910001) assert.ok(t.matchedBy && !/^name(?: only| alone)?$/i.test(t.matchedBy.trim()), `${t.id}: ${t.matchedBy}`);
});

test('people the books show as one are one: Patrick Mullarkey, Brian Kerr, Pat Carvill', () => {
  const of = (name) => tenures.filter((t) => t.personId === persons.find((p) => p.displayName === name)?.personId).map((t) => t.officeId);
  assert.deepEqual(of('Patrick H. Mullarkey'), ['ie-secretary-general-department-of-finance']);
  assert.deepEqual(of('Brian Kerr'), ['chair-ni-judicial-appointments-commission', 'lord-chief-justice-of-northern-ireland', 'ni-high-court-judge']);
  assert.ok(of('Pat Carvill').includes('ni-permanent-secretary-department-of-finance-and-personnel'));
});

test('a church leader has the office and nothing else, in an institution of kind church', () => {
  const kind = new Map(institutions.map((i) => [i.id, i.kind]));
  for (const t of tenures) {
    const o = officeById.get(t.officeId);
    if (o.kind === 'church-leader') { assert.equal(kind.get(o.institution), 'church'); assert.equal(t.note, undefined); }
  }
});
