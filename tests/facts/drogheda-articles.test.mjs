import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The mayors of Drogheda in 13 years for which D'Alton's list names nobody (w79-gaps-votes):
// scripts/ingest/facts/import_books_offices.py --set drogheda-articles, from the committed rows.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const { tenures: all } = readJson('data/offices/tenures/journal-drogheda-mayors.json');
const tenures = all.filter((t) => t.officeId === 'mayor-drogheda-corporation');
const dalton = readJson('data/offices/tenures/books-county-histories.json').tenures.filter((t) => t.officeId === 'mayor-drogheda-corporation');
const { persons } = readJson('data/elections/persons/non-candidate-persons.json');
const year = (t) => t.startBy.slice(0, 4);

test('fifteen terms in thirteen years, none of them a year the list has', () => {
  assert.deepEqual(tenures.map(year), ['1354', '1472', '1473', '1474', '1474', '1475', '1476', '1477', '1477', '1478', '1504', '1505', '1515', '1548', '1585']);
  const held = new Set(dalton.map(year));
  for (const t of tenures) {
    assert.ok(!held.has(year(t)), t.id);
    assert.ok(t.start === null && t.end === null, t.id);
    assert.ok(t.citations.length === 1 && /^\d+$/.test(t.citations[0].page) && t.citations[0].url.startsWith('https://doi.org/'), t.id);
  }
});

test('the two aldermen of the hearth money roll of 1664 whom the minutes do not name', () => {
  const names = new Map(persons.map((p) => [p.personId, p.displayName]));
  const aldermen = all.filter((t) => t.officeId !== 'mayor-drogheda-corporation');
  assert.deepEqual(aldermen.map((t) => [names.get(t.personId), t.officeId, t.startBy, t.citations[0].page]),
    [['George Peppard', 'alderman-drogheda-corporation', '1664-02-21', '86'], ['Thomas Dyce', 'alderman-drogheda-corporation', '1664-02-21', '87']]);
  const minutes = readJson('data/offices/tenures/drogheda-corporation-1649-1842.json').tenures.filter((t) => t.officeId === 'alderman-drogheda-corporation');
  for (const t of aldermen) assert.ok(!minutes.some((m) => names.get(m.personId) === names.get(t.personId) && String(m.start || m.startBy) < '1700'), t.id);
});

test('years in which two sources name different men, or whose mayor is uncertain, stay out', () => {
  for (const y of ['1356', '1468', '1470', '1471', '1524', '1591', '1594', '1655']) assert.ok(!tenures.some((t) => year(t) === y), y);
});

test('only the mayor of 1506, whose second time the register prints, is joined; everyone else is a person of his own', () => {
  const joined = tenures.filter((t) => +t.personId < 953001 || +t.personId > 953099);
  assert.deepEqual(joined.map((t) => [t.personId, t.startBy]), [[dalton.find((t) => year(t) === '1506').personId, '1515']]);
  assert.match(joined[0].matchedBy, /second time/);
  const rest = tenures.filter((t) => !joined.includes(t));
  assert.equal(new Set(rest.map((t) => t.personId)).size, rest.length);
  for (const t of rest) assert.ok(persons.some((p) => p.personId === t.personId), t.id);
});

test('two mayors died in their year, and the man chosen in the place of each follows', () => {
  const names = new Map(persons.map((p) => [p.personId, p.displayName]));
  for (const [y, first, next] of [['1474', 'John Bath', 'William Dawes'], ['1477', 'James Tanner', 'John Foling']]) {
    const [a, b] = tenures.filter((t) => year(t) === y);
    assert.deepEqual([names.get(a.personId), a.ended, names.get(b.personId), b.note], [first, 'died', next, `In place of: ${first}`]);
  }
});
