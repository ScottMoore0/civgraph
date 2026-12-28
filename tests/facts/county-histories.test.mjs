import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The yearly officers of towns and the High Sheriffs of counties in nine county and town histories (w68-old-mayors; owner, 26 Dec 2026):
// scripts/ingest/facts/import_books_offices.py --set county-histories.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const { tenures } = readJson('data/offices/tenures/books-county-histories.json');
const { offices } = readJson('data/offices/offices.json');
const persons = readJson('data/elections/persons/non-candidate-persons.json').persons.filter((p) => +p.personId >= 934001 && +p.personId <= 939999);
const mine = new Set(persons.map((p) => p.personId));
// office -> first and last year, terms
const SPAN = {
  'bailiff-drogheda-town': ['1346', '1406', 19],
  'bailiff-galway-town': ['1485', '1609', 232],
  'bailiff-waterford-city': ['1523', '1574', 104],
  'coroner-kilkenny-city': ['1611', '1617', 4],
  'high-sheriff-county-clare': ['1577', '1892', 252],
  'high-sheriff-county-limerick': ['1700', '1786', 87],
  'high-sheriff-county-sligo': ['1577', '1891', 299],
  'high-sheriff-county-waterford': ['1270', '1891', 294],
  'high-sheriff-county-westmeath': ['1727', '1853', 127],
  'high-sheriff-waterford-city': ['1844', '1891', 47],
  'mayor-clonmel-corporation': ['1843', '1894', 51],
  // Drogheda: the terms of 1649 to 1841 its corporation's minutes also have are in drogheda-corporation-1649-1842.json (183 mayors, 352 sheriffs)
  'mayor-drogheda-corporation': ['1285', '1842', 64],
  'mayor-galway-corporation': ['1485', '1819', 345],
  'mayor-kilkenny-corporation': ['1611', '1883', 44],
  'mayor-waterford-corporation': ['1377', '1891', 495],
  'portreeve-kilkenny': ['1345', '1390', 5],
  'provost-galway': ['1274', '1485', 8],
  'sheriff-drogheda-town': ['1418', '1842', 23],
  'sheriff-galway-town': ['1610', '1819', 422],
  'sheriff-kilkenny-city': ['1613', '1635', 4],
  'sheriff-waterford-city': ['1575', '1842', 511],
  'sovereign-galway': ['1434', '1485', 8],
  'sovereign-kilkenny': ['1366', '1590', 18],
  'sovereign-new-ross': ['1658', '1835', 22],
};
const of = (id, year) => tenures.filter((t) => t.officeId === id && t.startBy === String(year));

test('each office covers the years its list prints, with a year and no made-up day', () => {
  assert.deepEqual([...new Set(tenures.map((t) => t.officeId))].sort(), Object.keys(SPAN).sort());
  for (const [id, span] of Object.entries(SPAN)) {
    const list = tenures.filter((t) => t.officeId === id);
    const years = list.map((t) => t.startBy).sort();
    assert.deepEqual([years[0], years.at(-1), list.length], span, id);
    for (const t of list) assert.ok(t.start === null && t.end === null && t.note.includes(t.startBy), `${t.id}: ${t.note}`);
    assert.ok(offices.some((o) => o.id === id), id);
  }
});

test('every term is cited to one page of one book (the Westmeath book has no page numbers: to its assizes)', () => {
  for (const t of tenures) {
    assert.equal(t.citations.length, 1, t.id);
    if (t.officeId === 'high-sheriff-county-westmeath') assert.match(t.citations[0].citation, /, (Lent and Summer|Lent|Summer) Assizes \d{4}$/, t.id);
    else assert.match(t.citations[0].page, /^\d+(–\d+)?$/, t.id);
  }
});

test('years the lists lack stay blank, and a year entered from the directories is not entered twice', () => {
  for (const year of [1500, 1620, 1653]) assert.equal(of('mayor-waterford-corporation', year).length, 0, year);
  assert.equal(of('high-sheriff-county-westmeath', 1828).length, 0);   // the book prints two first names
  const files = ['council-directories', 'ulster-directories'].map((f) => readJson(`data/offices/tenures/${f}.json`).tenures).flat();
  for (const [id, year] of [['high-sheriff-county-clare', '1883'], ['high-sheriff-county-sligo', '1883'], ['high-sheriff-county-waterford', '1883'],
    ['mayor-waterford-corporation', '1884'], ['mayor-clonmel-corporation', '1884'], ['mayor-kilkenny-corporation', '1884']]) {
    assert.equal(of(id, year).length, 0, `${id} ${year}`);
    assert.ok(files.some((t) => t.officeId === id), id);
  }
});

test('nobody is joined on the name alone', () => {
  const FACT = /the list says|the same father|the same seat|the book says he was the mayor|is joined to \d+ in person_id_confirmed_merges\.csv, which gives the proof/;
  const people = new Map();
  for (const t of tenures) {
    if (!mine.has(t.personId)) { assert.match(t.matchedBy, /^the (member for|person Civgraph holds: the same (office in the same year|office, and Baronet in both|corporation, and Sir in both|city, and Sir in both))/, t.id); continue; }
    people.set(t.personId, [...(people.get(t.personId) || []), t]);
  }
  for (const [id, list] of people) {
    if (list.some((t) => FACT.test(t.matchedBy))) continue;
    list.sort((a, b) => a.startBy - b.startBy);
    assert.equal(new Set(list.map((t) => t.officeId)).size, 1, id);
    for (let i = 1; i < list.length; i++) assert.ok(list[i].startBy - list[i - 1].startBy <= 1, `${id}: ${list[i].startBy}`);
  }
  assert.equal(persons.length, 3591);
});
