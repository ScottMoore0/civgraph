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
// The Belfast Gazette's notices give some of these terms their day (belfast-gazette.test.mjs).
const byGazette = (t) => t.citations.some((c) => (c.fact || '').endsWith('@w68-gazette'));
const BOOK = "Who's Who, What's What and Where in Ireland";
/** The Dictionary of Irish Biography gives some of these bishops an exact start or an end (w68-offices; owner, 26 Dec 2026). */
const byDictionary = (t) => t.citations.some((c) => c.fact.startsWith('dib2009-'));

/** The term is also in a council's minutes, which date it (import_council_minutes.py). @param {typeof tenures[number]} t */
const byMinutes = (t) => t.citations.some((c) => c.fact.endsWith('@w68-minute-books'));

test('a list shows who was in post; a term has a start only where a life gives its year or the council\'s minutes the day', () => {
  for (const t of tenures) {
    assert.notEqual(!!t.start, !!t.startBy, `${t.id}: a start or an in-post date, one of them`);
    if (t.startBy && !byDictionary(t)) assert.ok(!t.end, `${t.id}: an end with no start`);
    if (t.start && t.end) assert.ok(t.end >= t.start, t.id);
    if (t.stillInPostOn) assert.ok(!t.end && t.stillInPostOn >= (t.start || t.startBy), t.id);
    if (t.start) assert.ok(byDictionary(t) || byMinutes(t) || t.citations.some((c) => c.title.startsWith(BOOK)), `${t.id}: a start from the lives of 1973`);
  }
});

test('a reader\'s note stands only on an undated list, and is one of the registered texts', () => {
  for (const t of tenures) for (const c of t.citations) {
    if (c.readerNote) assert.ok((t.startBy || byGazette(t) || byMinutes(t)) && ([texts.source_iad1981, texts.source_iww1973].includes(c.readerNote) || c.readerNote.startsWith(texts.source_dib2009.replace('{date}', ''))), `${t.id}: ${c.readerNote}`);
    if (t.startBy === '1980-11-07') assert.equal(c.readerNote, undefined, `${t.id}: the book dates that list`);
  }
});

test('bishops of the Catholic Church and the Church of Ireland are in (owner, 26 Dec 2026); District Justices and other churches wait for him', () => {
  const bishops = tenures.filter((t) => officeById.get(t.officeId).kind === 'church-leader');
  assert.equal(bishops.length, 78);
  for (const t of bishops) assert.ok(['catholic-church', 'church-of-ireland'].includes(officeById.get(t.officeId).institution), t.id);
  for (const t of tenures) assert.doesNotMatch(t.officeId, /^ie-district-court/, t.id);
  const nameOf = new Map(persons.map((p) => [p.personId, p.displayName]));
  const sees = (name) => bishops.filter((t) => nameOf.get(t.personId) === name).map((t) => t.officeId).sort();
  // the see as the book prints it, not the union it later belonged to
  assert.deepEqual(sees('Cornelius Lucey'), ['catholic-bishop-cork', 'catholic-bishop-ross']);
  assert.deepEqual(sees('Robert Wyse Jackson'), ['church-of-ireland-bishop-limerick-ardfert-and-aghadoe']);
  assert.deepEqual(sees('Robert Bonsall Pike'), ['church-of-ireland-bishop-meath']);
});

test('the High Sheriffs of Northern Ireland counties are offices apart from those before 1922, and only a printed county is taken', () => {
  const sheriffs = tenures.filter((t) => t.officeId.startsWith('ni-high-sheriff-county-'));
  assert.equal(sheriffs.length, 12);
  for (const t of sheriffs) {
    assert.equal(officeById.get(t.officeId).institution, 'ni-county-offices');
    assert.equal(t.note, `High Sheriff for ${t.start.slice(0, 4)}`);
  }
  // the lives of McFarland and McCormick say "High Sheriff Londonderry": county or city is not said
  assert.deepEqual(sheriffs.filter((t) => t.officeId.endsWith('londonderry')).map((t) => t.personId), ['104076']);
});

test('one council has one institution, whichever directory names it', () => {
  const names = new Map();
  for (const i of readJson('data/offices/offices.json').institutions.filter((x) => x.kind === 'council')) {
    assert.ok(!names.has(i.name), `${i.name}: ${names.get(i.name)} and ${i.id}`);
    names.set(i.name, i.id);
  }
  assert.equal(new Set(offices.map((o) => o.id)).size, offices.length);
});

test('a post covering several is shown by its own name', () => {
  const several = tenures.filter((t) => ['ie-parliamentary-secretary', 'ie-minister-of-state'].includes(t.officeId));
  assert.ok(several.length > 40);
  for (const t of several) assert.match(t.note || '', /^(Parliamentary Secretary to|Minister of State at) the /, t.id);
});

test('every registered person is in the committed register and holds an office here; nobody is joined on the name alone', () => {
  assert.equal(new Set(Object.values(register)).size, Object.keys(register).length);
  // Lancelot Ernest Curran (916217) is the member of Parliament 104024 (person_id_confirmed_merges.csv, w68-gazette-2)
  assert.deepEqual(persons.map((p) => p.personId), Object.values(register).filter((id) => id !== '916217').sort((a, b) => a - b));
  assert.ok(tenures.some((t) => t.personId === '104024' && t.officeId === 'lord-justice-of-appeal-ni' && t.start === '1956-09-28'));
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
