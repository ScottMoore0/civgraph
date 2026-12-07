// The identities settled by w48-identities (7 Dec 2026): each retired id answers through its confirmed
// merge, and the pairs the sources tell apart stay two people.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const at = (name) => new URL(`../../data/elections/persons/${name}`, import.meta.url);
const people = JSON.parse(readFileSync(at('person_registry.json'), 'utf8')).entities;
const byId = new Map(people.map((p) => [p.personId, p]));
const confirmed = readFileSync(at('person_id_confirmed_merges.csv'), 'utf8').split(/\r?\n/).filter((l) => l.includes('(w48-identities, 7 Dec 2026'));
const redirects = new Map(readFileSync(at('person_id_merges.csv'), 'utf8').split(/\r?\n/)
  .map((l) => /^[A-Z-]+,(\d+),(\d+),/.exec(l)).filter(Boolean).map((m) => [Number(m[2]), Number(m[1])]));

test('PIW-01 the 25 confirmed merges hold: the dropped id is gone and redirects to the kept one', () => {
  assert.equal(confirmed.length, 25);
  for (const line of confirmed) {
    const [keep, drop] = line.split(',', 2).map(Number);
    assert.ok(byId.has(keep), `${keep} is a person`);
    assert.ok(!byId.has(drop), `${drop} is retired`);
    assert.equal(redirects.get(drop), keep, `${drop} redirects to ${keep}`);
  }
});

test('PIW-02 the pairs the sources tell apart are two people', () => {
  for (const [a, b] of [[158197, 103677], [139677, 142700], [103894, 144072]]) {
    assert.ok(byId.has(a) && byId.has(b), `${a} and ${b}`);
  }
});

test('PIW-03 the Pottinger candidate of 1954 is Thomas R. Gildea, on the id he was published under', () => {
  assert.equal(byId.get(149542)?.displayName, 'Thomas R. Gildea');
});
