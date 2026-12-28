// The mayors, sheriffs, aldermen, recorders and town clerks of Drogheda, 1649 to 1842, from the minutes of its corporation
// (scripts/ingest/facts/import_books_offices.py --set drogheda-minutes; stream w75-drogheda).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const json = (/** @type {string} */ f) => JSON.parse(readFileSync(f, 'utf8'));
/** @type {Array<{ id: string, personId: string, officeId: string, start: string | null, end: string | null, began: string | null, ended: string | null, startBy?: string, stillInPostOn?: string, note?: string, matchedBy: string, citations: Array<{ title: string, url: string | null }> }>} */
const tenures = json('data/offices/tenures/drogheda-corporation-1649-1842.json').tenures;
const dalton = json('data/offices/tenures/books-county-histories.json').tenures;
const names = new Map(json('data/elections/persons/non-candidate-persons.json').persons.map((/** @type {any} */ p) => [p.personId, p.displayName]));
const from = (/** @type {any} */ t) => String(t.start || t.startBy);
const held = (/** @type {string} */ office, /** @type {string} */ year) => tenures.filter((t) => t.officeId.startsWith(`${office}-`) && from(t).startsWith(year));
const who = (/** @type {typeof tenures} */ list) => list.map((t) => names.get(t.personId)).sort();

test('every term has one start, a page of the minutes and a person the register holds', () => {
  assert.equal(tenures.length, 847);
  for (const t of tenures) {
    assert.ok(!t.start !== !t.startBy, t.id);
    assert.ok(!(t.end && t.stillInPostOn), t.id);
    assert.ok(names.has(t.personId), t.id);
    assert.ok(t.citations.some((c) => /^Minutes of Drogheda Corporation, (\d{1,2} )?([A-Z][a-z]+ )?\d{4}(\/\d{1,4})? \(Louth County Archives, DC_MB_[\d_]+(Part_0[12])?(, p\. 214)?, image \d+[LR]\)$/.test(c.title)), t.id);
    for (const last of [t.end, t.stillInPostOn]) if (last) assert.ok(last >= from(t), t.id);
  }
});

test('a year has one mayor and two sheriffs, but where the minutes record a vacancy, a new charter or those already in office', () => {
  const more = { mayor: ['1649', '1656', '1659', '1668', '1687', '1688', '1690', '1729', '1746', '1828'], sheriff: ['1649', '1656', '1683', '1687', '1753'] };
  for (const [office, years] of Object.entries(more)) {
    const most = office === 'mayor' ? 1 : 2;
    for (let y = 1649; y <= 1841; y++) assert.equal(held(office, String(y)).length > most, years.includes(String(y)), `${office} ${y}`);
  }
});

test('a term the minutes and D’Alton both have is entered once, with both sources', () => {
  for (const office of ['mayor-drogheda-corporation', 'sheriff-drogheda-town']) {
    const left = dalton.filter((/** @type {any} */ t) => t.officeId === office && t.startBy >= '1656' && t.startBy <= '1841');
    for (const t of left) assert.match(t.note, /\((not in the minutes|refused|excused)\)$/, t.id);
    assert.equal(left.length, office.startsWith('mayor') ? 1 : 5, office);
    const twice = new Set();
    for (const t of tenures.filter((x) => x.officeId === office)) { const k = `${t.personId} ${from(t)}`; assert.ok(!twice.has(k), k); twice.add(k); }
  }
});

test('where D’Alton prints another name, the page has the name', () => {
  assert.deepEqual(who(held('mayor', '1731')), ['William Graham']);   // D'Alton: William Exham
  assert.deepEqual(who(held('mayor', '1733')), ['Edward Meade']);   // Edward Leigh
  assert.deepEqual(who(held('mayor', '1816')), ['Thomas Henry Foster']);   // Thomas Henry Skeffington, the name he took later
  assert.deepEqual(who(held('sheriff', '1735')), ['John Graham', 'Townley Patten']);   // William Fuller, Thomas Browne
  assert.deepEqual(who(held('sheriff', '1747')), ['Edward Cheshire', 'Henry Gartside']);   // William Busteed, George Hodder
});

test('those who refused, were excused or were set aside have no term', () => {
  for (const [office, year, name] of [['mayor', '1657', 'John Punsonby'], ['mayor', '1662', 'Bartholomew Drope'], ['mayor', '1834', 'William Barber Fairtlough'], ['sheriff', '1835', 'William Cairnes'], ['sheriff', '1683', 'Richard Pitts']]) {
    assert.ok(!who(held(office, year)).includes(name), `${name} ${year}`);
  }
});

test('an alderman put out and restored has two terms', () => {
  for (const [name, out, back] of [['Edward Meade', '1746-07-18', '1750-07-13'], ['Edward Hardman', '1769-10-06', '1770-01-12'], ['William Holmes', '1792-10-05', '1793-01-18']]) {
    const of = tenures.filter((t) => t.officeId === 'alderman-drogheda-corporation' && names.get(t.personId) === name);
    const first = of.find((t) => t.end === out);
    assert.match(first?.note || '', /Disfranchised: /, name);
    assert.ok(of.some((t) => t.start === back && t.personId === first?.personId), name);
  }
});
