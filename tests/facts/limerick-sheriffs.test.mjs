import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The bailiffs, sheriffs and high sheriffs of the city of Limerick, 1197-1921, from Potter's First Citizens of the Treaty City
// (w68-offices; owner, 26 Dec 2026): scripts/ingest/facts/import_books_offices.py --set limerick.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const { tenures } = readJson('data/offices/tenures/books-limerick-sheriffs.json');
const { offices } = readJson('data/offices/offices.json');
const { texts } = readJson('data/facts/books-offices-wording.json');
const persons = readJson('data/elections/persons/non-candidate-persons.json').persons.filter((p) => +p.personId >= 921001 && +p.personId <= 922999);
const SPAN = { 'bailiff-limerick-city': ['1197', '1608', 'Bailiff'], 'sheriff-limerick-city': ['1609', '1841', 'Sheriff'], 'high-sheriff-limerick-city': ['1842', '1920', 'High Sheriff'] };

test('three offices of the city, each in the years the list gives it, a year of office and no made-up day', () => {
  assert.deepEqual([...new Set(tenures.map((t) => t.officeId))].sort(), Object.keys(SPAN).sort());
  for (const t of tenures) {
    const [from, to, label] = SPAN[t.officeId];
    assert.ok(t.start === null && t.end === null && t.startBy >= from && t.startBy <= to, t.id);
    assert.ok(t.note.startsWith(`${label} for ${t.startBy}`), `${t.id}: ${t.note}`);
  }
  for (const id of Object.keys(SPAN)) assert.match(offices.find((o) => o.id === id).name, /of the City of Limerick$/);
  assert.ok(tenures.every((t) => t.officeId !== 'high-sheriff-county-limerick'), 'the county is another office');
});

test('the years the book calls unreliable carry its caution; rival manuscripts are both kept, each named', () => {
  for (const t of tenures) for (const c of t.citations) assert.equal(c.readerNote, t.startBy < '1714' ? texts['source_potter-early'] : undefined, t.id);
  // His words come once in a person's references (a reference is numbered by its title and note).
  const cautions = new Map();
  for (const t of tenures) for (const c of t.citations) if (c.readerNote) cautions.set(t.personId, (cautions.get(t.personId) || new Set()).add(c.title));
  assert.ok([...cautions.values()].every((titles) => titles.size === 1));
  const of1271 = tenures.filter((t) => t.startBy === '1271').map((t) => t.note);
  assert.equal(of1271.length, 4);
  const of1314 = tenures.filter((t) => t.startBy === '1314').map((t) => t.note).sort();
  assert.deepEqual(of1314, ['Bailiff for 1314 (Sexten manuscript)', 'Bailiff for 1314 (Sexten manuscript)', 'Bailiff for 1314 (White manuscript)', 'Bailiff for 1314 (White manuscript)']);
});

test('nobody is joined on the name alone: the next year of the list, or a mayor whose life gives the year', () => {
  const mine = new Set(persons.map((p) => p.personId));
  const years = new Map();
  for (const t of tenures) {
    if (!mine.has(t.personId)) { assert.match(t.matchedBy, /^the mayor of the same name: his life/, t.id); continue; }
    years.set(t.personId, [...(years.get(t.personId) || []), +t.startBy]);
  }
  for (const [id, list] of years) {
    list.sort((a, b) => a - b);
    for (let i = 1; i < list.length; i++) assert.ok(list[i] - list[i - 1] <= 1, `${id}: ${list}`);
  }
  assert.equal(persons.length, 1116);
  assert.ok(tenures.some((t) => t.personId === '915033' && t.startBy === '1880'), 'Maurice Lenihan');
});
