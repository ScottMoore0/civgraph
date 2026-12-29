import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sameSeeOffices } from '@civgraph/registries/offices.mjs';

// Bishops of the Catholic Church from Comerford (1883) and the directories of 1857 to 1923 (w80-bishops):
// scripts/ingest/facts/import_books_offices.py --set catholic-bishops, from the committed rows.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const { tenures } = readJson('data/offices/tenures/catholic-bishops.json');
const { persons } = readJson('data/elections/persons/non-candidate-persons.json');
const others = readdirSync(path.join(ROOT, 'data/offices/tenures')).filter((f) => f.endsWith('.json') && f !== 'catholic-bishops.json')
  .flatMap((f) => readJson(`data/offices/tenures/${f}`).tenures || []).filter((t) => t.officeId.startsWith('catholic-'));
const year = (d) => Number(String(d).slice(0, 4));
const span = (t) => `${t.start || `by ${t.startBy}`} to ${t.end || `still ${t.stillInPostOn}`}`;
const nameOf = new Map(persons.map((p) => [p.personId, p.displayName]));
const of = (see) => tenures.filter((t) => t.officeId === `catholic-bishop-${see}`).map((t) => `${nameOf.get(t.personId)} ${span(t)}`);

test('Kildare and Leighlin: the bishops whose end Comerford prints, and the one Thom also names', () => {
  assert.deepEqual(of('kildare'), ['Mark Forstall 1676-10-08 to 1683-02-07']);
  assert.deepEqual(of('kildare-and-leighlin').slice(0, 9), [
    'Bernard Dunne 1724-12-16 to 1733', 'James Gallagher 1737-05-18 to 1751-05', 'James Keeffe 1752-01-19 to 1787', 'Daniel Delany by 1788-02-17 to 1814-07-09',
    'Michael Corcoran 1815-03-12 to 1819-02-22', 'James Doyle 1819-08-08 to 1834-06-15', 'Edward Nolan 1834-08-31 to 1837-10-14', 'Francis Haly 1838-02-10 to 1855-08-19',
    'James Walshe 1856-02-14 to still 1883']);
  const walshe = tenures.find((t) => nameOf.get(t.personId) === 'James Walshe');
  assert.deepEqual(walshe.citations.map((c) => c.page), ['150-151', '697', '941']);
});

test('every term has its page, and an end a source prints or the last year a book shows the bishop in post, never neither', () => {
  for (const t of tenures) {
    assert.ok(Boolean(t.end) !== Boolean(t.stillInPostOn), t.id);
    assert.ok((t.end || t.stillInPostOn).slice(0, 4) >= (t.start || t.startBy).slice(0, 4), t.id);
    assert.ok(t.citations.filter((c) => !c.fact.endsWith('@w82-dib-bishops-ends')).every((c) => c.page && /^https:\/\/(archive\.org\/details|askaboutireland\.ie)\//.test(c.url)), t.id);
  }
});

test('no term lies across the term of another bishop of the same see', () => {
  for (const t of tenures.filter((x) => !x.officeId.includes('coadjutor'))) {
    const [from, to] = [year(t.start || t.startBy), year(t.end || t.stillInPostOn)];
    for (const o of [...tenures, ...others]) {
      if (o.officeId !== t.officeId || o.personId === t.personId) continue;
      const begins = year(o.start || o.startBy);
      assert.ok(begins <= from || begins >= to, `${t.id} and ${o.id}`);
      const last = o.end || o.stillInPostOn;
      if (begins < from && last) assert.ok(year(last) <= from, `${t.id} and ${o.id}`);
    }
  }
});

test('a doubtful end, a rival bishop and a bishop who never had the see stay out', () => {
  const names = new Set(tenures.map((t) => nameOf.get(t.personId)));
  for (const n of ["Donald O'Beachan", 'Thady Reynolds', 'Thomas Leverous', 'Stephen Dowdall', 'Edward Wesley', 'John Dempsy']) assert.ok(!names.has(n), n);
});

test('the bishops of the other sees, each with the pages that name him', () => {
  assert.deepEqual(of('elphin'), ['George Joseph Plunkett Browne 1844-03-26 to still 1856', 'Lawrence Gillooly by 1883 to still 1883', 'Bernard Coyne by 1922 to still 1922']);
  assert.deepEqual(of('clonfert'), ['John Derry by 1856 to still 1856', 'Patrick Duggan by 1883 to still 1883', "Thomas O'Dea by 1903-08-30 to 1909-04", 'Thomas Gilmartin by 1910-02-13 to 1918', "Thomas O'Doherty by 1919-09-14 to still 1922"]);
  assert.deepEqual(of('limerick'), ['John Ryan by 1856 to 1864', 'George Butler 1864 to still 1883', 'Denis Hallinan 1918 to still 1922']);
  const delany = tenures.find((t) => nameOf.get(t.personId) === 'William Delany');
  assert.deepEqual(delany.citations.map((c) => c.title.match(/\d{4}/)[0]), ['1857', '1884'], 'both editions name him');
});

test('a consecration the page does not join to the see is a note, never the start: George Butler was coadjutor first', () => {
  const noted = tenures.filter((t) => t.note);
  for (const t of noted) assert.match(t.note, /^Consecrated \d{1,2} [A-Z][a-z]+ \d{4}$/, t.id);
  const butler = tenures.find((t) => nameOf.get(t.personId) === 'George Butler');
  assert.deepEqual([butler.start, butler.note], ['1864', 'Consecrated 25 July 1861']);
  // A history of the diocese gives John Kilduff's consecration as Bishop of Ardagh, so there the day is startBy as well.
  for (const t of noted.filter((x) => x.startBy && !x.citations.some((c) => c.fact.endsWith('@w82-diocesan-histories')))) assert.ok(['1856', '1875', '1883', '1922'].includes(t.startBy), t.id);
});

test('two bishops the site had keep their numbers; one man at two sees is one person', () => {
  assert.deepEqual(tenures.filter((t) => Number(t.personId) < 956001).map((t) => `${t.personId} ${t.officeId}`), ['920094 catholic-archbishop-tuam', '920116 catholic-bishop-kerry']);
  for (const [name, n] of [['George Joseph Plunkett Browne', 2], ['Lawrence Gillooly', 2], ["Thomas O'Dea", 2], ['Thomas Gilmartin', 2], ["Patrick O'Donnell", 2]]) {
    const ids = new Set(tenures.filter((t) => nameOf.get(t.personId) === name).map((t) => t.personId));
    assert.deepEqual([ids.size, tenures.filter((t) => ids.has(t.personId)).length], [1, n], name);
  }
});

test('fifteen terms of the Dictionary of Irish Biography have a last year in post, or an end, that a directory prints; their starts are as they were', () => {
  const given = others.filter((t) => t.citations.some((c) => String(c.fact).endsWith('@w80-catholic-bishops')));
  assert.equal(given.length, 15);
  for (const t of given) {
    assert.match(t.citations[0].title, /^Dictionary of Irish Biography/, t.id);
    assert.equal(t.id.split(':')[2].replace('by-', ''), t.start || t.startBy, t.id);
    assert.ok(Boolean(t.end) !== Boolean(t.stillInPostOn), t.id);
  }
  assert.deepEqual(given.filter((t) => t.end && !t.citations.some((c) => String(c.fact).endsWith('@w82-dib-bishops-ends'))).map((t) => `${nameOf.get(t.personId)} ${span(t)} ${t.ended}`), ['John Cantwell by 1830-09-21 to 1866 died']);
});

test('every see both churches had a bishop of joins the offices of both, whichever way the title unites it', () => {
  const doc = readJson('data/offices/offices.json');
  const named = new Map();
  for (const o of doc.offices) {
    const title = /^(?:Archb|B)ishop of (.+) \((?:Catholic Church|Church of Ireland)\)$/.exec(o.name);
    for (const see of title ? title[1].split(/, | and /) : []) named.set(see, [...(named.get(see) || []), o]);
  }
  const listed = new Map(doc.sees.map((s) => [s.see, s.offices]));
  for (const [see, offices] of named) {
    if (new Set(offices.map((o) => o.institution)).size > 1) assert.deepEqual([...(listed.get(see) || [])].sort(), offices.map((o) => o.id).sort(), see);
  }
  assert.equal(doc.sees.length, 32);
  const titles = (id) => sameSeeOffices(doc, id).map((o) => o.name);
  assert.deepEqual(titles('catholic-bishop-kildare'), ['Bishop of Kildare (Church of Ireland)', 'Bishop of Meath and Kildare (Church of Ireland)']);
  assert.deepEqual(titles('church-of-ireland-bishop-kildare'), ['Bishop of Kildare (Catholic Church)', 'Bishop of Kildare and Leighlin (Catholic Church)']);
  assert.deepEqual(titles('catholic-bishop-kerry'), ['Bishop of Limerick, Ardfert and Aghadoe (Church of Ireland)']);
  assert.deepEqual(titles('catholic-bishop-galway'), [], 'only the Catholic Church had a bishop of Galway');
});
