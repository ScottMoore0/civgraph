// The council members and office-holders of the Louth, Sligo, Cork, Dublin and Newry directories, 1868-1925
// (scripts/ingest/facts/import_council_directories.py; owner instruction of 25 Dec 2026, stream w67-council-directories).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const json = (/** @type {string} */ f) => JSON.parse(readFileSync(f, 'utf8'));
/** @type {Array<{ id: string, personId: string, officeId: string, start: string | null, end: string | null, startBy: string, stillInPostOn?: string, note?: string, matchedBy: string, citations: Array<{ title: string, page: string, url: string }> }>} */
const tenures = json('data/offices/tenures/council-directories.json').tenures;
const offices = json('data/offices/offices.json');
const persons = json('data/elections/persons/non-candidate-persons.json').persons.filter((/** @type {any} */ p) => +p.personId >= 918001 && +p.personId <= 919999);
const nameOf = new Map(persons.map((/** @type {any} */ p) => [p.personId, p.displayName]));
const YEARS = ['1868', '1875', '1883', '1884', '1906', '1916', '1919', '1920', '1921', '1923', '1924', '1925'];
/** The names on one council's list in one directory. @param {string} officeId @param {string} year */
const listed = (officeId, year) => tenures.filter((t) => t.officeId === officeId && t.startBy <= year && (t.stillInPostOn || t.startBy) >= year);

test('a directory shows who was in post, never when he took the office or left it', () => {
  assert.equal(tenures.length, 1006);
  for (const t of tenures) {
    assert.ok(t.start === null && t.end === null, t.id);
    assert.ok(YEARS.includes(t.startBy), t.id);
    if (t.stillInPostOn) assert.ok(YEARS.includes(t.stillInPostOn) && t.stillInPostOn > t.startBy, t.id);
    for (const c of t.citations) {
      assert.match(c.title, /, p\. [\dA-Za-z]+$/, t.id);
      assert.match(c.url, /^https:\/\/(apps\.louthcoco\.ie|archive\.org)\//, t.id);
    }
  }
});

test('the lists are whole: Louth County Council, Dundalk Urban District Council and the corporations of 1884', () => {
  // Dundalk's council as Tempest's Annual of 1920 prints it: three members for each ward but Seatown, which has more
  assert.equal(listed('councillor-dundalk-urban-district-council', '1920').length, 18);
  // from 1921 the county council is five areas of 28 seats
  assert.equal(listed('councillor-louth', '1923').filter((t) => !/^(Representative|Co-opted$)/.test(t.note || '')).length, 28);
  // Cork in 1884: 14 aldermen and, for 42 seats in seven wards, the 41 councillors Thom prints (Centre Ward has five)
  assert.equal(listed('alderman-cork-corporation', '1884').length, 14);
  assert.equal(listed('councillor-cork-corporation', '1884').length, 41);
});

test('an alderman and a councillor of one list are two people, however alike their names', () => {
  for (const [a, c] of [['alderman-cork-corporation', 'councillor-cork-corporation'], ['alderman-clonmel-corporation', 'councillor-clonmel-corporation'], ['alderman-dublin-corporation', 'councillor-dublin-corporation']]) {
    const aldermen = new Set(listed(a, '1884').map((t) => t.personId));
    assert.ok(aldermen.size, a);
    for (const t of listed(c, '1884')) assert.ok(!aldermen.has(t.personId), t.id);
  }
});

test('people: joined on two facts besides the name, with the evidence; the rest registered from 918001', () => {
  assert.equal(persons.length, 921);
  const holders = new Set(tenures.map((t) => t.personId));
  for (const p of persons) assert.ok(holders.has(p.personId), p.displayName);
  const joined = new Set();
  for (const t of tenures) {
    if (nameOf.has(t.personId)) assert.match(t.matchedBy, /^registered by this step/, t.id);
    else { joined.add(t.personId); assert.match(t.matchedBy, /^the person Civgraph holds: \S/, t.id); }
  }
  assert.equal(joined.size, 28);
  // the letters T.D. beside the name: Peter Hughes, chairman of Dundalk Urban District Council and Teachta Dála
  assert.ok(tenures.some((t) => t.personId === '100501' && t.officeId === 'chair-dundalk-urban-district-council'));
});

test('no address, no occupation and no title of courtesy reaches the site', () => {
  for (const p of persons) for (const n of [p.displayName, ...p.aliases]) assert.ok(!/\b(street|road|house|esq|lodge|terrace|place)\b|\(/i.test(n), n);
  for (const t of tenures) assert.ok(!/\b(street|road|terrace|lodge|house)\b/i.test((t.note || '').replace(/[\w' .-]+ Ward/g, '')), `${t.id}: ${t.note}`);
});

test('every office is Irish and in an institution the site has', () => {
  const ids = new Set(tenures.map((t) => t.officeId));
  const mine = offices.offices.filter((/** @type {any} */ o) => ids.has(o.id));
  assert.equal(mine.length, 144);
  for (const o of mine) {
    assert.ok(offices.institutions.some((/** @type {any} */ i) => i.id === o.institution), o.id);
    if (o.id.startsWith('town-clerk-')) assert.equal(o.kind, 'official', o.id);
  }
});
