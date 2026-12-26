// The office-holders of the Belfast and Ulster street directories (scripts/ingest/facts/import_ulster_directories.py; owner
// approval of 23 Dec 2026, stream w64-directories).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const json = (/** @type {string} */ f) => JSON.parse(readFileSync(f, 'utf8'));
/** @type {Array<{ id: string, personId: string, officeId: string, start: string | null, end: string | null, startBy: string, stillInPostOn?: string, note?: string, matchedBy: string, citations: Array<{ title: string, page: string }> }>} */
const tenures = json('data/offices/tenures/ulster-directories.json').tenures;
const offices = json('data/offices/offices.json');
const persons = json('data/elections/persons/non-candidate-persons.json').persons.filter((/** @type {any} */ p) => +p.personId >= 912001 && +p.personId <= 912999);
const nameOf = new Map(persons.map((/** @type {any} */ p) => [p.personId, p.displayName]));
const of = (/** @type {string} */ officeId) => tenures.filter((t) => t.officeId === officeId);

test('a directory shows who was in post, never when he took the office or left it', () => {
  assert.equal(tenures.length, 932);
  for (const t of tenures) {
    assert.ok(t.start === null && t.end === null, t.id);
    assert.match(t.startBy, /^(18[4-9]\d|1900)$/, t.id);
    if (t.stillInPostOn) assert.ok(t.stillInPostOn > t.startBy, t.id);
    for (const c of t.citations) assert.match(c.title, /Directory, (18[4-9]\d|1900) \(Public Record Office of Northern Ireland, street directories\), p\. \d+$/, t.id);
  }
});

test("Belfast's mayors, one for every year from 1842 to 1900", () => {
  const years = of('mayor-belfast-corporation').flatMap((t) => { const from = +t.startBy; return Array.from({ length: +(t.stillInPostOn || t.startBy) - from + 1 }, (_, i) => from + i); });
  assert.deepEqual(years.sort(), Array.from({ length: 59 }, (_, i) => 1842 + i));
});

test('each county has one Lord Lieutenant at a time, and Antrim none in the directories of 1884 and 1890', () => {
  const counties = ['antrim', 'armagh', 'cavan', 'donegal', 'down', 'fermanagh', 'londonderry', 'monaghan', 'tyrone'];
  for (const county of counties) {
    const held = of(`lord-lieutenant-county-${county}`).sort((a, b) => a.startBy.localeCompare(b.startBy));
    held.slice(1).forEach((t, i) => assert.ok(t.startBy > (held[i].stillInPostOn || held[i].startBy), t.id));
  }
  assert.deepEqual(of('lord-lieutenant-county-antrim').map((t) => [t.startBy, t.stillInPostOn]), [['1852', '1880'], ['1892', '1900']]);
});

test('people: joined on two facts besides the name, with the evidence; the rest registered from 912001', () => {
  assert.equal(persons.length, 727);   // of 729 registered, 912593 is the member for Crossmaglen (135348) and 912273 the member for Armagh (125259)
  const holders = new Set(tenures.map((t) => t.personId));
  for (const p of persons) assert.ok(holders.has(p.personId), p.displayName);
  for (const t of tenures) {
    if (nameOf.has(t.personId)) assert.match(t.matchedBy, /^registered by this step/, t.id);
    else assert.match(t.matchedBy, /^the person Civgraph holds: name( and |; )/, t.id);
  }
  // two of one name are two people: William Ewart and his son, the later baronet and member for Belfast (123086)
  assert.ok(tenures.some((t) => t.personId === '123086' && t.officeId === 'mayor-belfast-corporation' && t.startBy === '1859'));
  assert.ok(tenures.some((t) => nameOf.get(t.personId) === 'William Ewart' && t.startBy === '1843'));
  // the owner's answer (23 Dec 2026): the same ward and the same full name are one man: Francis Curley, St. Anne's, 1899-1900 and 1914
  assert.ok(tenures.some((t) => t.personId === '134826' && t.officeId === 'councillor-belfast-corporation' && t.startBy === '1892'));
  // checked and kept apart: James Aiken, chairman of Newry No. 2, died in August 1900; the councillor of 1914 is another
  assert.ok(tenures.some((t) => nameOf.get(t.personId) === 'James Aiken'));
  assert.ok(!tenures.some((t) => t.personId === '135853'));
});

test('no address, no occupation and no title of courtesy reaches the site', () => {
  for (const p of persons) assert.ok(!/\b(street|road|house|esq|lodge|terrace)\b/i.test(p.displayName), p.displayName);
  for (const t of tenures) assert.ok(!/\b(street|road|terrace|lodge)\b/i.test(t.note || ''), t.id);
});

test('every office is Irish, before partition, in an institution of its own', () => {
  const ids = new Set(tenures.map((t) => t.officeId));
  const mine = offices.offices.filter((/** @type {any} */ o) => ids.has(o.id));
  assert.equal(mine.length, 96);
  for (const o of mine) {
    assert.equal(o.jurisdiction, 'ireland', o.id);
    assert.equal(offices.institutions.find((/** @type {any} */ i) => i.id === o.institution)?.jurisdiction, 'ireland', o.id);
  }
});
