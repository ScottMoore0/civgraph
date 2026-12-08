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

// The splits approved on 7 Dec 2026: the published id stays with the person who keeps most of its record.
test('PIW-04 each split leaves two people, the published id on the larger record', () => {
  const holder = (key) => people.filter((p) => [...p.sourceIds, ...p.sourcePersonIds].includes(key)).map((p) => p.personId);
  const one = (key) => {
    const ids = holder(key);
    assert.equal(ids.length, 1, `${key}: ${ids}`);
    return ids[0];
  };
  for (const [kept, keptKey, splitKey] of [
    [104556, '1637782', 'R. Dickson|UUP'], // the merchant / the removal contractor
    [100217, 'ei:1887', 'ei:9056'], // Thomas T Burke TD / Thomas Burke, Clann na Talmhan
    [103788, 'ei:2108', 'William Walsh||Mayo South 1943 Kiltimagh'],
  ]) {
    assert.equal(one(keptKey), kept, keptKey);
    assert.notEqual(one(splitKey), kept, splitKey);
  }
  assert.ok(byId.get(100217)?.officialPersonIds.includes('oireachtas:Thomas-T-Burke.D.1937-07-21'));
  assert.notEqual(one('Joseph Gallagher||Omagh Urban West Ward'), 135258);
  assert.notEqual(one('Pat Gallagher||Glenties 1985 Fine Gael'), 138267);
});

test('PIW-05 the rows moved to their own man: James Gibson of Downpatrick and Joseph McCullough of Newtownards', () => {
  assert.ok(byId.get(169821)?.sourceIds.includes('J. Gibson|UUP|Downpatrick UDC Downpatrick'));
  assert.equal(byId.get(139875)?.lastYear, 1964);
  assert.equal(redirects.get(148088), 139875);
});

// A constituency's Wikipedia article is not a person: as a source person id it joined every defeated
// candidate of the seat whose link led back to it (stamp_wikipedia_person_ids.py now skips it).
test('PIW-06 no person is keyed on an article about a constituency', () => {
  assert.deepEqual(people.flatMap((p) => p.sourcePersonIds.filter((s) => /^wikipedia:.*constituency\)$/.test(s))), []);
});

test('PIW-07 the seven records that article joined are two people each, the published id on the record it kept', () => {
  for (const [kept, keptKey, splitKey] of [
    [123452, 'Robert Seeds|Ind. Conservative', 'John Rea|Ind. Conservative'],
    [124122, 'Peter Tait|Liberal-Conservative', 'John Ball|Whig'],
    [124133, 'John Humphreys|Conservative', 'Hugh Brabazon Higgins|Whig'],
    [124267, "Charles Kane O'Hara|Conservative", 'John Taaffe|Whig'],
    [124408, 'Charles Marmaduke Middleton|Liberal-Conservative', 'Francis Brodigan|Liberal'],
    [124742, 'William Holmes|Whig', 'John Falls|Whig'],
    [125099, 'Warren Hastings Leslie Frith|Whig', 'William McMechan|Conservative'],
  ]) {
    assert.ok(byId.get(kept)?.sourceIds.includes(keptKey), `${kept}: ${keptKey}`);
    assert.ok(!byId.get(kept)?.sourceIds.includes(splitKey), `${kept}: ${splitKey}`);
    assert.ok(people.some((p) => p.sourceIds.includes(splitKey)), splitKey);
  }
  // The Ball of 1858 is the former member for Carlow, who has his own record.
  assert.equal(byId.get(125373)?.lastYear, 1858);
});

test('PIW-08 council records joined to the member they belong to: their ids redirect, and the first row of each is on his page', () => {
  for (const [drop, keep] of [[134171, 62512], [134183, 62512], [134184, 62512], [138267, 100151], [138565, 100151], [124921, 124122]]) {
    assert.ok(!byId.has(drop), `${drop} is retired`);
    assert.equal(redirects.get(drop), keep, `${drop} redirects to ${keep}`);
  }
  assert.deepEqual([62512, 100151, 124122, 124069, 127088].map((id) => byId.get(id)?.firstYear), [1955, 1979, 1868, 1857, 1859]);
});
