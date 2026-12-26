// The mayors of Limerick, 1842-2008 (scripts/ingest/facts/import_limerick_mayors.py; owner approval of
// 23 Dec 2026, stream w65-potter-boundary).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const json = (/** @type {string} */ f) => JSON.parse(readFileSync(f, 'utf8'));
/** @type {Array<{ id: string, personId: string, officeId: string, start: string | null, end: string, matchedBy: string, citations: Array<{ kind: string, page?: string, title: string, note?: string }> }>} */
const tenures = json('data/offices/tenures/books-limerick-mayors.json').tenures;
/** @type {Array<{ personId: string, displayName: string, born?: string, died?: string }>} */
const persons = json('data/elections/persons/non-candidate-persons.json').persons.filter((/** @type {any} */ p) => +p.personId >= 915001 && +p.personId <= 915099);
/** @type {Record<string, { source: string, born?: string, died?: string }>} */
const dates = json('data/elections/persons/reference-dates.json').people;

test('179 terms as mayor and 2 as deputy, each cited to a page', () => {
  assert.equal(tenures.filter((t) => t.officeId === 'mayor-limerick-city').length, 179);
  assert.equal(tenures.filter((t) => t.officeId === 'deputy-mayor-limerick-city').length, 2);
  for (const t of tenures) assert.ok(t.citations.some((c) => c.kind === 'book' && Number(c.page) > 100), t.id);
});

test('terms run on: no term as mayor starts before the last one ended', () => {
  const terms = tenures.filter((t) => t.officeId === 'mayor-limerick-city' && t.start).sort((a, b) => String(a.start).localeCompare(String(b.start)));
  for (const [i, t] of terms.entries()) {
    const last = terms[i - 1];
    if (!last) continue;
    const n = Math.min(String(t.start).length, last.end.length);
    assert.ok(String(t.start).slice(0, n) >= last.end.slice(0, n), `${last.id} ends ${last.end}, ${t.id}`);
  }
});

test('63 persons registered from 915001, all of whom had died; the held joined on two facts besides the name', () => {
  assert.deepEqual(persons.map((p) => p.personId), Array.from({ length: 63 }, (_, i) => String(915001 + i)));
  for (const p of persons) assert.ok(p.died, p.displayName);
  const held = new Set(tenures.filter((t) => Number(t.personId) < 900000).map((t) => t.personId));
  assert.equal(held.size, 50);
  for (const t of tenures) assert.match(t.matchedBy, held.has(t.personId) ? /^the person Civgraph holds: / : /^registered by this step/);
  assert.ok(held.has('123116') && !held.has('123117'), "the member for Limerick City, not the East Wicklow candidate of 1895");
});

test('a holder who may be living has the date of birth the book prints, to the day (owner, 26 Dec 2026)', () => {
  const mine = Object.entries(dates).filter(([, e]) => e.source === 'potter-2007');
  assert.equal(mine.length, 36);
  const living = mine.filter(([, e]) => !e.died);
  assert.equal(living.length, 17);   // and Tony Bromell, whose death (2017) Wikidata gives
  for (const [id, e] of living) assert.match(e.born || '', /^\d{4}-\d{2}-\d{2}$/, id);
});

test("ten elections have the day of the corporation's minutes, and the book's date as a note (owner, 26 Dec 2026)", () => {
  const terms = tenures.filter((t) => t.officeId === 'mayor-limerick-city');
  const elected = [
    ['915039', '1896-06-05', '5 June 1896', '28 May 1896'], ['100046', '1928-07-07', '7 July 1928', 'June 1928'], ['915063', '1950-09-30', '30 September 1950', 'June 1950'],
    ['100686', '1955-07-04', '4 July 1955', 'June 1955'], ['132354', '1960-07-08', '8 July 1960', 'June 1960'], ['101106', '1961-07-01', '1 July 1961', 'June 1961'],
    ['179236', '1963-07-01', '1 July 1963', 'June 1963'], ['100686', '1967-07-08', '8 July 1967', 'June 1967'], ['121358', '1971-07-05', '5 July 1971', 'June 1971'],
    ['118827', '1972-07-03', '3 July 1972', 'June 1972'],
  ];
  const minutes = (/** @type {typeof terms[number] | undefined} */ t, /** @type {string} */ day) =>
    t?.citations.filter((c) => c.kind === 'official' && c.title.startsWith(`Minutes of Limerick Corporation, ${day} (`)).length;
  const note = (/** @type {typeof terms[number] | undefined} */ t) => t?.citations.find((c) => c.kind === 'book')?.note || '';
  for (const [person, start, day, book] of elected) {
    const t = terms.find((x) => x.personId === person && x.start === start);
    assert.equal(minutes(t, day), 1, `${person} ${start}`);
    assert.ok(note(t).includes(`the start as ${book}`), `${person} ${start}`);
    if (person === '915039') continue;   // the mayor before had resigned
    const before = terms.filter((x) => x.end === start);
    assert.equal(before.length, 1, `the term before ${start}`);
    assert.equal(minutes(before[0], day), 1);
    assert.ok(note(before[0]).includes(`the end as ${book}`));
  }
  const resigned = terms.find((t) => t.end === '1896-05-28');
  assert.equal(resigned?.personId, '915038');
  assert.equal(minutes(resigned, '28 May 1896'), 1);
  assert.equal(note(resigned), 'The book gives the end as May 1896');
  assert.equal(terms.filter((t) => t.citations.some((c) => c.note)).length, 18);
});
