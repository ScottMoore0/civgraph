// The NI splits of w42-ni-splits (owner approval of 5 Dec 2026, items 2, 3 and 4), as they stand in the
// committed person registry:
//   2. John Boyle: the Armagh County Council Killeavy rows of 1936 and 1939 split off 134272, then the
//      Strabane East Ward merge (lead L39): 134272 into 133999.
//   3. James Maguire: the Ederney rows (Irvinestown Rural District, 1936 and 1939) are James Maguire of Tedd,
//      Irvinestown, a person of his own; the Dresternan man's rows of both ids are one person (lead L55):
//      144059 into 133968.
//   4. John M'Laughlin 143954 split by place: it keeps the Tamnaherin man (Londonderry Rural District,
//      1924-39); Glendun 1924 (Ballycastle Rural District) is a person of his own; Faughanvale 1958 joins the
//      1961 Faughanvale man (173074); Enniskillen South Ward 1929 joins the same man's 1936 row (139956).
// The keys in label-blanked-identity-keys.csv, person_id_kept_apart.csv and person_id_confirmed_merges.csv
// hold them, so a rebuild cannot undo them. Evidence and citations: the kept-apart and confirmed rows.
// Updated by w42b-decisions (owner approval of 5 Dec 2026, night): 134272 keeps the Killeavy man (2 of the 3
// rows on its published page) and the landing's id for him, 173076, redirects to it; the Strabane 1932 row
// joins 133999 directly. The Tamnaherin 1946 row (on 139956) and 33269 (1949-58) join 143954.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const at = (file) => new URL(`../../data/elections/persons/${file}`, import.meta.url);
const { entities } = JSON.parse(readFileSync(at('person_registry.json'), 'utf8'));
const byId = new Map(entities.map((e) => [e.personId, e]));
/** @param {string} key */
const holder = (key) => {
  const h = entities.filter((e) => (e.sourceIds || []).includes(key) || (e.sourcePersonIds || []).includes(key)).map((e) => e.personId);
  assert.equal(h.length, 1, `${key} is held by ${h.length} people (${h.join(', ')})`);
  return h[0];
};
const confirmedLines = readFileSync(at('person_id_confirmed_merges.csv'), 'utf8').split(/\r?\n/).filter(Boolean).slice(1);
const redirect = new Map(confirmedLines.map((l) => l.split(',')).map(([keep, drop]) => [Number(drop), Number(keep)]));
/** @param {number} id @param {number} n @param {number} first @param {number} last */
const career = (id, n, first, last) => {
  const e = byId.get(id);
  assert.ok(e, `${id} is live`);
  assert.equal(e.candidacies, n, `${id} candidacies`);
  assert.equal(e.firstYear, first, `${id} firstYear`);
  assert.equal(e.lastYear, last, `${id} lastYear`);
  assert.ok(!redirect.has(id), `${id} redirects nowhere`);
};

test('W42NI-01 John Boyle: the Killeavy man (1936, 1939) keeps 134272; the Strabane rows are 133999', () => {
  assert.equal(holder('John Boyle|Nationalist Party|Armagh County Killeavy'), 134272);
  career(134272, 2, 1936, 1939);
  assert.deepEqual(byId.get(134272).bodies, ['armagh-county-council']);
  assert.equal(holder('John Boyle|'), 133999);
  assert.equal(holder('John Boyle|Nationalist Party'), 133999);
  career(133999, 3, 1926, 1932);
  assert.deepEqual(byId.get(133999).bodies, ['strabane-urban-district-council']);
  assert.ok(!(byId.get(133999).mergedFrom || []).includes(134272), '134272 is no longer merged into 133999');
  assert.ok(!byId.has(173076), '173076 is retired');
  assert.equal(redirect.get(173076), 134272);
});

test('W42NI-02 James Maguire: the Tedd man of Ederney is his own person; 144059 joins the Dresternan man 133968', () => {
  const tedd = holder('James Maguire||Irvinestown Rural Ederney Tedd');
  assert.ok(![133968, 144059].includes(tedd));
  career(tedd, 2, 1936, 1939);
  assert.deepEqual(byId.get(tedd).bodies, ['irvinestown-rural-district-council']);
  for (const key of ['James Maguire||Irvinestown Rural Ederney', 'J. Maguire||Lisnaskea Rural Drummully', 'James Maguire|Nationalist Party']) {
    assert.equal(holder(key), 133968, key);
  }
  career(133968, 10, 1927, 1961);
  assert.ok(!byId.get(133968).bodies.includes('irvinestown-rural-district-council'));
  assert.ok(!byId.has(144059), '144059 is retired');
  assert.equal(redirect.get(144059), 133968);
});

test("W42NI-03 John M'Laughlin 143954 is the Tamnaherin man; Glendun, Faughanvale and Enniskillen go to their own men", () => {
  assert.equal(holder("John M'Laughlin|"), 143954);
  career(143954, 11, 1924, 1958);
  assert.deepEqual(byId.get(143954).bodies, ['londonderry-rural-district-council']);
  const glendun = holder("John M'Laughlin||Ballycastle Rural Glendun");
  assert.ok(![143954, 173074, 139956].includes(glendun));
  career(glendun, 1, 1924, 1924);
  assert.equal(holder("John M'Loughlin|Nationalist Party|Londonderry County Faughanvale"), 173074);
  career(173074, 2, 1958, 1961);
  assert.equal(holder("John M'Laughlin|UUP"), 139956);
  career(139956, 2, 1929, 1936);
  assert.deepEqual(byId.get(139956).bodies, ['enniskillen-borough-council']);
});
