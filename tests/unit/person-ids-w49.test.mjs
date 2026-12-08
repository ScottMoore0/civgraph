// The people settled by w49-people (8 Dec 2026, questions 46, 47, 56, 61 and 62): each retired id
// answers through its confirmed merge, and the records that held two people are two.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const at = (name) => new URL(`../../data/elections/persons/${name}`, import.meta.url);
const people = JSON.parse(readFileSync(at('person_registry.json'), 'utf8')).entities;
const byId = new Map(people.map((p) => [p.personId, p]));
const redirects = new Map(readFileSync(at('person_id_merges.csv'), 'utf8').split(/\r?\n/)
  .map((l) => /^[A-Z-]+,(\d+),(\d+),/.exec(l)).filter(Boolean).map((m) => [Number(m[2]), Number(m[1])]));
const confirmed = readFileSync(at('person_id_confirmed_merges.csv'), 'utf8').split(/\r?\n/).filter((l) => l.includes('(w49-people, 8 Dec 2026'));
const person = (id) => {
  for (let step = 0; step < 10 && !byId.has(id) && redirects.has(id); step += 1) id = redirects.get(id);
  return byId.get(id)?.personId;
};
const holder = (key) => people.find((p) => [...p.sourceIds, ...p.sourcePersonIds].includes(key))?.personId;

test('PIW-01 every confirmed merge holds: the dropped id is retired and leads to the kept person', () => {
  assert.equal(confirmed.length, 25);
  for (const line of confirmed) {
    const [keep, drop] = line.split(',', 2).map(Number);
    assert.ok(person(keep), `${keep} leads to a person`);
    assert.equal(person(drop), person(keep), `${drop} and ${keep}`);
    assert.ok(!byId.has(drop), `${drop} is retired`);
  }
});

test('PIW-02 Edward McDonald: the published id keeps Dún Laoghaire 1987 and the Seanad of 1988; 1927 is another man', () => {
  const p = byId.get(109158);
  assert.deepEqual([p.firstYear, p.lastYear], [1987, 1988]);
  const other = holder('Edward McDonald||Carlow Kilkenny 1927');
  assert.ok(other && other !== 109158);
  assert.equal(byId.get(other).lastYear, 1927);
});

test('PIW-03 Tony Bromell is one person, with his council and Seanad rows', () => {
  const p = byId.get(158781);
  assert.deepEqual([p.firstYear, p.lastYear], [1967, 1988]);
  assert.ok(p.sourcePersonIds.includes('ie:11675') && p.officialPersonIds.includes('wikidata:Q1263044'));
});

test('PIW-04 the rows split off a mixed record have people of their own', () => {
  const pairs = [['Patrick Beegan||Roscommon 1967', 100095], ['Robert Crawford||Ballymena 1946', 144081],
    ['John Johnston||Lisnaskea Rural Coolnamarrow', 135901], ['Robert Mitchell||Portstewart 1961', 9619],
    ["James O'Kane||Ballycastle 1967", 100178], ["James O'Kane||Belfast Smithfield 1968", 100178]];
  for (const [key, from] of pairs) {
    assert.ok(holder(key) && byId.has(from), key);
    assert.notEqual(holder(key), from, key);
  }
});
