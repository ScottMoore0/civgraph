// The council records joined to their member by w48-council-doubles (8 Dec 2026): each retired id
// answers through its confirmed merge, and the people the sources tell apart stay apart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const at = (name) => new URL(`../../data/elections/persons/${name}`, import.meta.url);
const byId = new Map(JSON.parse(readFileSync(at('person_registry.json'), 'utf8')).entities.map((p) => [p.personId, p]));
const redirects = new Map(readFileSync(at('person_id_merges.csv'), 'utf8').split(/\r?\n/)
  .map((l) => /^[A-Z-]+,(\d+),(\d+),/.exec(l)).filter(Boolean).map((m) => [Number(m[2]), Number(m[1])]));
const confirmed = readFileSync(at('person_id_confirmed_merges.csv'), 'utf8').split(/\r?\n/).filter((l) => l.includes('(w48-council-doubles, 8 Dec 2026'));
const person = (id) => {
  for (let step = 0; step < 10 && !byId.has(id) && redirects.has(id); step += 1) id = redirects.get(id);
  return byId.get(id)?.personId;
};

test('PCD-01 every confirmed merge holds: the two ids lead to one person', () => {
  assert.equal(confirmed.length, 184);
  for (const line of confirmed) {
    const [keep, drop] = line.split(',', 2).map(Number);
    assert.ok(person(keep), `${keep} leads to a person`);
    assert.equal(person(drop), person(keep), `${drop} and ${keep}`);
    assert.ok(!byId.has(drop), `${drop} is retired`);
  }
});

test('PCD-02 a member keeps every row: McCormack keeps his Seanad and 1974 council rows', () => {
  const p = byId.get(103570);
  assert.ok(p.bodies.includes('seanad-eireann') && p.sourcePersonIds.includes('ie:1800'));
  assert.equal(p.firstYear, 1974);
});

test('PCD-03 fathers, sons and namesakes stay two people', () => {
  for (const [a, b] of [[102015, 100316], [102143, 155090], [110994, 149841], [100483, 151363], [100037, 155810], [96241, 133294]]) {
    assert.ok(byId.has(a) && byId.has(b), `${a} and ${b}`);
  }
});
