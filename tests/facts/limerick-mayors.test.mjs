// The mayors of Limerick, 1842-2008 (scripts/ingest/facts/import_limerick_mayors.py; owner approval of
// 23 Dec 2026, stream w65-potter-boundary).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const json = (/** @type {string} */ f) => JSON.parse(readFileSync(f, 'utf8'));
/** @type {Array<{ id: string, personId: string, officeId: string, start: string | null, end: string, matchedBy: string, citations: Array<{ kind: string, page?: string }> }>} */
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
