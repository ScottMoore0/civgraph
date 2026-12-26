// The members, chairmen and secretaries of county councils named in their own minute books, from 1899
// (scripts/ingest/facts/import_council_minutes.py; owner instruction of 26 Dec 2026, stream w68-minute-books).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const json = (/** @type {string} */ f) => JSON.parse(readFileSync(f, 'utf8'));
/** @type {Array<{ id: string, personId: string, officeId: string, start: string | null, end: string | null, began: string | null, ended: string | null, startBy?: string, stillInPostOn?: string, note?: string, matchedBy: string, citations: Array<{ title: string, url: string }> }>} */
const tenures = json('data/offices/tenures/council-minute-books.json').tenures;
const offices = json('data/offices/offices.json');
const persons = json('data/elections/persons/non-candidate-persons.json').persons.filter((/** @type {any} */ p) => +p.personId >= 940001 && +p.personId <= 944999);
const names = new Map(persons.map((/** @type {any} */ p) => [p.personId, p.displayName]));
/** The people of one office a date falls in. @param {string} officeId @param {string} date */
const sitting = (officeId, date) => tenures.filter((t) => t.officeId === officeId && (t.start || t.startBy || '9') <= date && (t.end || t.stillInPostOn || t.startBy || '') >= date);

test('a list of members gives no start; a co-option, a chairman and a resignation have the date of the meeting', () => {
  for (const t of tenures) {
    assert.ok(!t.start !== !t.startBy, t.id);
    assert.ok(!(t.end && t.stillInPostOn), t.id);
    assert.equal(t.start ? /^(co-opted|elected|appointed)$/.test(t.began || '') : t.began !== 'co-opted', true, t.id);
    if (t.officeId.startsWith('councillor-') && t.start) assert.equal(t.began, 'co-opted', t.id);
    for (const c of t.citations) {
      assert.match(c.title, /^Minutes of .+ County Council, \d{1,2} [A-Z][a-z]+ \d{4} \(.+, .+, image \d+[LR]?\)$/, t.id);
      assert.match(c.url, /^https:\/\//, t.id);
    }
  }
});

test('one chairman at a time', () => {
  for (const office of new Set(tenures.map((t) => t.officeId).filter((o) => /^(vice-)?chair-(?!.*-rural-district-council$)/.test(o)))) {
    const terms = tenures.filter((t) => t.officeId === office).sort((a, b) => ((a.start || a.startBy || '') < (b.start || b.startBy || '') ? -1 : 1));
    terms.slice(1).forEach((t, i) => assert.ok((terms[i].end || terms[i].stillInPostOn || terms[i].start || '') <= (t.start || t.startBy || ''), t.id));
  }
});

test('Limerick County Council as its first meeting of 22 April 1899 lists it', () => {
  const first = sitting('councillor-limerick-county', '1899-04-22');
  assert.equal(first.filter((t) => /^Elected for: /.test(t.note || '')).length, 18);
  assert.equal(first.filter((t) => t.note === 'Named by: grand jury').length, 3);
  assert.deepEqual(sitting('chair-limerick-county', '1899-04-22').map((t) => names.get(t.personId)), ['Thomas B. Mitchell']);
});

test('Wicklow County Council: a full council in 1934; a member of Parliament is the person held', () => {
  assert.equal(sitting('councillor-wicklow', '1934-07-10').length, 28);
  assert.deepEqual(sitting('chair-wicklow', '1925-07-06').filter((t) => t.end !== '1925-07-06').map((t) => names.get(t.personId)), ['David Frame']);
  assert.ok(tenures.some((t) => t.personId === '100021' && t.officeId === 'vice-chair-wicklow'), 'James Everett, T.D.');
});

test('Donegal County Council: a vice-chairman who resigns his seat ends both; the members of Parliament are the persons held', () => {
  const magee = tenures.filter((t) => /-donegal$/.test(t.officeId) && names.get(t.personId) === 'Teague Magee');
  assert.deepEqual(magee.map((t) => [t.end, t.ended]), [['1904-08-24', 'resigned'], ['1904-08-24', 'resigned']]);
  assert.deepEqual(['123216', '113156'].map((id) => tenures.some((t) => t.personId === id && t.officeId === 'councillor-donegal')), [true, true]);
});

test('people: joined on two facts besides the name; the rest registered, none by a title alone or with a place in the name', () => {
  const holders = new Set(tenures.map((t) => t.personId));
  for (const p of persons) {
    assert.ok(holders.has(p.personId), p.displayName);
    for (const n of [p.displayName, ...p.aliases]) assert.ok(!/^(Lord|Earl|The Earl)\b|[()]/.test(n), n);
  }
  for (const t of tenures) assert.match(t.matchedBy, names.has(t.personId) ? /^registered by this step/ : /^the person Civgraph holds: \S/, t.id);
});

test('notes are of the fixed forms: no cause, no private matter, no address', () => {
  const form = /^(Elected for: [^.]+|Additional member|In place of: .+|Named by: grand jury|Representative of .+ Rural District Council|(Reported dead|Seat vacant|Became chairman): \d+ \w+ \d{4})$/;
  for (const t of tenures) for (const n of (t.note || '').split('; ').filter(Boolean)) assert.match(n, form, t.id);
});

test('every office has its council', () => {
  for (const id of new Set(tenures.map((t) => t.officeId))) {
    const o = offices.offices.find((/** @type {any} */ x) => x.id === id);
    assert.ok(o && offices.institutions.some((/** @type {any} */ i) => i.id === o.institution), id);
  }
});

test('no term is held by a number an accepted join retired', () => {
  const [head, ...rows] = readFileSync('data/elections/persons/person_id_confirmed_merges.csv', 'utf8').split(/\r?\n/);
  assert.match(head, /^keep,drop,/);
  const retired = new Set(rows.map((r) => r.split(',')[1]));
  assert.ok(retired.has('122928') && retired.has('122840'), 'Denis Cogan, Hugh Law');
  for (const file of ['council-minute-books', 'council-directories']) {
    assert.deepEqual(json(`data/offices/tenures/${file}.json`).tenures.filter((/** @type {any} */ t) => retired.has(t.personId)), [], file);
  }
});
