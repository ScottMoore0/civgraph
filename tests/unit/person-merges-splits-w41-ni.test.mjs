// The NI councillor merges and the two splits of w41-ni-merges (owner approval of 5 Dec 2026: merge a
// pair only when research finds an independent confirming fact beyond "same name, same seat,
// consecutive rounds"; split John M'Loughlin 136208 and George Allen 109306), as they stand in the
// committed person registry. The keys in label-blanked-identity-keys.csv, person_id_kept_apart.csv and
// person_id_confirmed_merges.csv hold them, so a rebuild cannot undo them, and every retired id
// redirects. Evidence and citations: the confirmed and kept-apart rows themselves.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const at = (file) => new URL(`../../data/elections/persons/${file}`, import.meta.url);
const json = (file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
const { entities } = JSON.parse(readFileSync(at('person_registry.json'), 'utf8'));
const byId = new Map(entities.map((e) => [e.personId, e]));
/** @param {string} key */
const holders = (key) => entities.filter((e) => (e.sourceIds || []).includes(key) || (e.sourcePersonIds || []).includes(key)).map((e) => e.personId);
/** @param {string} key */
const holder = (key) => {
  const h = holders(key);
  assert.equal(h.length, 1, `${key} is held by ${h.length} people (${h.join(', ')})`);
  return h[0];
};
const confirmedLines = readFileSync(at('person_id_confirmed_merges.csv'), 'utf8').split(/\r?\n/).filter(Boolean).slice(1);
const redirect = new Map(confirmedLines.map((l) => l.split(',')).map(([keep, drop]) => [Number(drop), Number(keep)]));
const ours = confirmedLines.filter((l) => l.includes('(w41-ni-merges, research rule approved by the owner 5 Dec 2026')).map((l) => l.split(',').slice(0, 2).map(Number));

test('W41NI-01 George Allen: the elder George W. Allen of Creggan (1942, 1945) is his own person; the Fardrum man keeps 109306', () => {
  assert.equal(holder('ie:15942'), 109306);
  const elder = holder('George W. Allen|Independent|Athlone Creggan');
  assert.notEqual(elder, 109306);
  const e = byId.get(elder);
  assert.equal(e.candidacies, 2);
  assert.equal(e.firstYear, 1942);
  assert.equal(e.lastYear, 1945);
  const fardrum = byId.get(109306);
  assert.equal(fardrum.candidacies, 8, 'Fardrum: 1950 (G. W. Allen, Fine Gael, stays), 1955, 1957 Dail, 1967-1991');
  assert.equal(fardrum.firstYear, 1950);
  assert.ok(!redirect.has(109306) && !redirect.has(elder), 'a split retires no id');
});

test("W41NI-02 John M'Loughlin: 136208 is the Belleek man of 1899-1908; the Faughanvale candidate of 1961 is another man", () => {
  assert.equal(holder("John M'Loughlin|"), 136208);
  assert.equal(holder("John M'Loughlin|Nationalist Party|Newry No 2 Rural Belleek"), 136208);
  const belleek = byId.get(136208);
  assert.equal(belleek.candidacies, 3);
  assert.equal(belleek.firstYear, 1899);
  assert.equal(belleek.lastYear, 1908);
  assert.ok(!byId.has(162745));
  assert.equal(redirect.get(162745), 136208);
  const faughanvale = holder("John M'Loughlin|Nationalist Party|Londonderry County Faughanvale");
  assert.notEqual(faughanvale, 136208);
  // w42-ni-splits (owner approval of 5 Dec 2026, item 4) joined his 1958 Faughanvale row to him.
  assert.equal(byId.get(faughanvale).candidacies, 2);
  assert.equal(byId.get(faughanvale).firstYear, 1958);
  assert.equal(byId.get(faughanvale).lastYear, 1961);
});

test('W41NI-03 every confirmed join retires its drop id with a redirect to a live keep', () => {
  assert.equal(ours.length, 65);
  for (const [keep, drop] of ours) {
    // A keep that a later confirmed join retired (139203 into 139202, w68-gazette-2) answers through its
    // own redirect, which must end at a live person.
    let live = keep;
    for (const seen = new Set(); !byId.has(live) && redirect.has(live) && !seen.has(live); live = Number(redirect.get(live))) seen.add(live);
    assert.ok(byId.has(live), `${keep} is live, or redirects to a live person`);
    assert.ok(!byId.has(drop), `${drop} is retired`);
    assert.equal(redirect.get(drop), keep);
  }
});

test('W41NI-04 the renamed candidacies: C. Patton (Dungannon 1946) and E. Caulfield (Warrenpoint 1939), printed forms kept', () => {
  const patton = json('data/elections-source/data/elections/dungannon-urban-district-council/1946-09-18/east-ward.json')
    .Constituency.countGroup.find((c) => c.Surname === 'Patton');
  assert.equal(patton.candidateName, 'C. Patton');
  assert.equal(patton.Name_As_Printed, 'C. Patton');
  const caulfield = json('data/elections-source/data/elections/warrenpoint-urban-district-council/1939-05-15/west-ward.json')
    .Constituency.countGroup.find((c) => c.Surname === 'Caulfield');
  assert.equal(caulfield.candidateName, 'E. Caulfield');
  assert.equal(caulfield.Name_As_Printed, 'C. Caulfield', 'the Northern Whig prints C.');
  assert.equal(holder('C. Patton|UUP'), 140440);
  assert.equal(holder('E. Caulfield|Nationalist Party'), 138962);
  assert.equal(redirect.get(140545), 140440);
  assert.equal(redirect.get(140408), 138962);
});

// Golding (140959/143306), Annett (144203/146402) and M'Clure (147733/150756) were settled by
// w42-ni-pairs (person-merges-w42-ni-pairs.test.mjs, beside this file) and are merged now.
test('W41NI-05 the leads research did not settle stay two people', () => {
  // L39 (133999/134272) and L55 (133968/144059) were settled by w42-ni-splits after the owner approved their
  // splits (5 Dec 2026): person-merges-splits-w42-ni.test.mjs.
  // Finegan: the 1908 man (136460) joined the 1905-11 member 135765 (w42b-decisions, owner approval of
  // 5 Dec 2026); the 1899 member 136461 stays apart (person-decisions-w42b.test.mjs).
  for (const [a, b] of [[136461, 135765], [135586, 135871]]) {
    assert.ok(byId.has(a) && byId.has(b), `${a} and ${b} are both live`);
    assert.ok(!redirect.has(a) && !redirect.has(b), `${a} and ${b} redirect nowhere`);
  }
});
