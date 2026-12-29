import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The bishops of the Dictionary of Irish Biography, 2009 (w68-offices; owner, 26 Dec 2026):
// scripts/ingest/facts/import_books_offices.py --set dib.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const all = readJson('data/offices/tenures/dictionary-of-irish-biography-2009.json').tenures;
const early = all.filter((t) => t.officeId.endsWith('-before-1536'));
const tenures = all.filter((t) => !early.includes(t));
const officeById = new Map(readJson('data/offices/offices.json').offices.map((o) => [o.id, o]));
const { texts } = readJson('data/facts/books-offices-wording.json');
const persons = readJson('data/elections/persons/non-candidate-persons.json').persons.filter((p) => +p.personId >= 920001 && +p.personId <= 920999);
/** "1669-12-01" as the citation prints it: "1 December 1669"; a month or a year alone likewise. */
const dateWords = (date) => new Date(date).toLocaleDateString('en-GB', { timeZone: 'UTC', year: 'numeric', ...(date.length > 4 ? { month: 'long' } : {}), ...(date.length > 7 ? { day: 'numeric' } : {}) });
const of = (name) => {
  const id = persons.find((p) => p.displayName === name)?.personId;
  return all.filter((t) => t.personId === id).sort((a, b) => (a.start || a.startBy).localeCompare(b.start || b.startBy)).map((t) => [t.officeId, t.start || `by ${t.startBy}`, t.end]);
};

test('bishops of Irish sees from the Reformation on, each with a printed date and its page, the church in the name of the office', () => {
  assert.equal(tenures.length, 239);
  assert.equal(persons.length, 159);   // 15 of them before 1536
  for (const t of tenures) {
    const office = officeById.get(t.officeId);
    assert.equal(office.kind, 'church-leader', t.id);
    assert.match(office.name, office.institution === 'catholic-church' ? /\(Catholic Church\)$/ : /\(Church of Ireland\)$/, t.id);
    assert.notEqual(!!t.start, !!t.startBy, t.id);
    assert.ok((t.start || t.startBy) >= '1550', t.id);
    if (t.end) assert.ok(t.end >= (t.start || t.startBy).slice(0, t.end.length), t.id);
    assert.match(t.citations[0].title, /^Dictionary of Irish Biography \(2009\), vol\. [1-9], p\. \d+/, t.id);
  }
});

test('the bishops before 1536: the office names no church (owner, 26 Dec 2026: "I approve the terms of bishops")', () => {
  assert.deepEqual([early.length, new Set(early.map((t) => t.personId)).size, new Set(early.map((t) => t.officeId)).size], [16, 15, 10]);
  for (const t of early) {
    const office = officeById.get(t.officeId);
    assert.match(office.name, /^(Archbishop|Bishop) of [A-Z][a-z]+ \(before 1536\)$/, t.id);
    assert.deepEqual([office.kind, office.institution], ['church-leader', 'bishops-before-1536'], t.id);
    assert.ok((t.end || t.start || t.startBy) < '1536' && (!t.end || t.end >= (t.start || t.startBy).slice(0, t.end.length)), t.id);
    // only Flann Mac Flainn's date is of a consecration
    assert.equal(t.citations[0].readerNote, t.startBy === '1250-12-25' ? 'Consecrated: 25 December 1250' : undefined, t.id);
  }
  assert.deepEqual(of('William Sherwood'), [['bishop-meath-before-1536', '1460-03-26', '1482-12']]);
  assert.deepEqual(of('William Rokeby'), [['bishop-meath-before-1536', '1507-05', '1512-01'], ['archbishop-dublin-before-1536', '1512-01', '1521-11-29']]);
});

test('where the entry gives only the consecration, the term says "in post by" and the citation gives it as "Consecrated: 1 December 1669"', () => {
  for (const t of tenures) assert.equal(t.citations[0].readerNote, t.startBy ? texts.source_dib2009.replace('{date}', dateWords(t.startBy)) : undefined, t.id);
});

test('a move from see to see, a change of church, and three sees held at once', () => {
  assert.deepEqual(of('John George de la Poer Beresford'), [
    ['church-of-ireland-bishop-cork-and-ross', '1805-02-20', '1807-08-10'], ['church-of-ireland-bishop-raphoe', '1807-08-10', '1819-09-25'],
    ['church-of-ireland-bishop-clogher', '1819-09-25', '1820-04-21'], ['church-of-ireland-archbishop-dublin-and-glendalough', '1820-04-21', '1822-06-17'],
    ['church-of-ireland-archbishop-armagh', '1822-06-17', '1862-07-18']]);
  assert.deepEqual(of('Miler Magrath').map((r) => r[0]), ['catholic-bishop-down-and-connor', 'church-of-ireland-bishop-clogher', 'church-of-ireland-archbishop-cashel']);
  assert.equal(of('George Montgomery').filter((r) => r[1] === '1605-02-15').length, 3);
});
