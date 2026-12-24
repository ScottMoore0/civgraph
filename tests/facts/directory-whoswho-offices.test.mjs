import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Ireland: A Directory 1981 and Who's Who, What's What and Where in Ireland, 1973 (w65-directory-whoswho; owner,
// 23 Dec 2026): scripts/ingest/facts/import_books_offices.py --set directories, and the person facts of the second book.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const { tenures } = readJson('data/offices/tenures/directory-1981-whos-who-1973.json');
const { offices } = readJson('data/offices/offices.json');
const { texts } = readJson('data/facts/books-offices-wording.json');
const register = readJson('data/facts/directory-whoswho-register.json').persons;
const persons = readJson('data/elections/persons/non-candidate-persons.json').persons.filter((p) => +p.personId >= 916001 && +p.personId <= 916999);
const personFacts = (kind) => readJson(`data/elections/persons/reference-${kind}.json`).people;
const officeById = new Map(offices.map((o) => [o.id, o]));
const BOOK = "Who's Who, What's What and Where in Ireland";

test('a list shows who was in post; a term has a start only where a life gives its year', () => {
  for (const t of tenures) {
    assert.notEqual(!!t.start, !!t.startBy, `${t.id}: a start or an in-post date, one of them`);
    if (t.startBy) assert.ok(!t.end, `${t.id}: an end with no start`);
    if (t.start && t.end) assert.ok(t.end >= t.start, t.id);
    if (t.stillInPostOn) assert.ok(!t.end && t.stillInPostOn >= (t.start || t.startBy), t.id);
    if (t.start) assert.ok(t.citations.some((c) => c.title.startsWith(BOOK)), `${t.id}: a start from the lives of 1973`);
  }
});

test('a reader\'s note stands only on an undated list, and is one of the registered texts', () => {
  for (const t of tenures) for (const c of t.citations) {
    if (c.readerNote) assert.ok(t.startBy && [texts.source_iad1981, texts.source_iww1973].includes(c.readerNote), `${t.id}: ${c.readerNote}`);
    if (t.startBy === '1980-11-07') assert.equal(c.readerNote, undefined, `${t.id}: the book dates that list`);
  }
});

test('bishops, District Justices and county High Sheriffs wait for the owner', () => {
  for (const t of tenures) {
    assert.notEqual(officeById.get(t.officeId).kind, 'church-leader', t.id);
    assert.doesNotMatch(t.officeId, /^ie-district-court|^high-sheriff-(?!belfast)/, t.id);
  }
});

test('a post covering several is shown by its own name', () => {
  const several = tenures.filter((t) => ['ie-parliamentary-secretary', 'ie-minister-of-state'].includes(t.officeId));
  assert.ok(several.length > 40);
  for (const t of several) assert.match(t.note || '', /^(Parliamentary Secretary to|Minister of State at) the /, t.id);
});

test('every registered person is in the committed register and holds an office here; nobody is joined on the name alone', () => {
  assert.equal(new Set(Object.values(register)).size, Object.keys(register).length);
  assert.deepEqual(persons.map((p) => p.personId), Object.values(register).sort((a, b) => a - b));
  const holding = new Set(tenures.map((t) => t.personId));
  for (const p of persons) assert.ok(holding.has(p.personId), p.displayName);
  for (const t of tenures) assert.ok(t.matchedBy && !/^name(?: only| alone)?$/i.test(t.matchedBy.trim()), `${t.id}: ${t.matchedBy}`);
});

test('a person of both books, or of the yearbooks, is one person', () => {
  const ids = (name) => persons.filter((p) => [p.displayName, ...p.aliases].includes(name)).map((p) => p.personId);
  assert.equal(ids('Seamus Keating').length, 1);
  const keating = tenures.filter((t) => t.personId === ids('Seamus Keating')[0]).map((t) => t.officeId).sort();
  assert.deepEqual(keating, ['chief-executive-council-galway-county', 'chief-executive-council-kerry']);
  assert.equal(ids('Liam Hamilton').length, 0, 'registered by the yearbooks set');
});

test('occupations and family links from the book are cited to its page, each link filed under both people', () => {
  const rows = Object.values(personFacts('occupations')).flat().filter((r) => r.source.title === BOOK);
  assert.equal(rows.length, 131);
  for (const r of rows) assert.ok(r.value.length < 60 && /^\d+$/.test(r.source.page), r.value);
  const relations = personFacts('relations');
  const mine = Object.entries(relations).flatMap(([id, list]) => list.filter((r) => r.source.title === BOOK).map((r) => [id, r]));
  assert.equal(mine.length, 20);
  for (const [id, r] of mine) assert.ok(relations[r.person].some((back) => back.person === id && back.value !== r.value), `${id} and ${r.person}`);
});

test('no birth date is taken for a person with no recorded death', () => {
  const mine = Object.entries(personFacts('dates')).filter(([, d]) => d.source === 'whos-who-ireland-1973').map(([id]) => id).sort();
  assert.deepEqual(mine, ['100721', '158642', '158645'], 'Joseph Lenehan (died 1981), Patrick Ryan (1993), Fintan Kennedy (1984)');
});
