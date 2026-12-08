// Wave 42, stream w42b-decisions (the owner approved the coordinator's table, 5 Dec 2026, night):
// - 1: 134272 keeps the Killeavy John Boyle (Armagh County Council 1936, 1939); 173076, the id the wave-42
//   landing gave him, redirects to it; the landing's 134272 -> 133999 redirect is withdrawn;
// - 2: the Tamnaherin John M'Laughlin of Lettershandoney: the 1946 row leaves 139956, and 33269 (1949-58)
//   joins 143954 (the larger published footprint), the shared townland the confirming fact;
// - 3: Glendun 1924 (Ballycastle Rural District) John M'Laughlin labelled Farmers' Union, as printed;
// - 6: the 6th Earl of Granard's Wikipedia key leaves Viscount Forbes (125092): the 1806-18 rows carry the son's;
// - 7: Daniel Finegan 136460 (Jonesborough 1908) joins Daniel Finnegan 135765 (1905, 1911);
// - 8: Newry UD 1964 West Ward: the candidates printed "I.L." are filed Irish Labour in the source rows;
// - 9: Limavady UD 1961: the note names R. Nicholl as the one new member;
// - 10: the 45 Wikipedia electorates the History of Parliament prints credit it as well.
// The registry assertions hold after the persons re-stamp (person_registry.json as committed).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseCsv, readPersonMerges } from '@civgraph/loader/ingest-registries.mjs';
import { wikipediaElectorateSource } from '../../scripts/build/election-manifest/records.mjs';

const read = (/** @type {string} */ file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const json = (/** @type {string} */ file) => JSON.parse(read(file));
const PERS = 'data/elections/persons/';
const SRC = 'data/elections-source/data/elections/';
const registry = json(`${PERS}person_registry.json`);
/** @type {Map<number, any>} */
const byId = new Map(registry.entities.map((/** @type {any} */ e) => [e.personId, e]));
const redirect = new Map(readPersonMerges().map((m) => [m.drop, m.keep]));
const confirmed = parseCsv(read(`${PERS}person_id_confirmed_merges.csv`));
const blanked = parseCsv(read(`${PERS}label-blanked-identity-keys.csv`));
/** @param {string} key */
const holders = (key) => registry.entities.filter((/** @type {any} */ e) => (e.sourceIds || []).includes(key) || (e.sourcePersonIds || []).includes(key)).map((/** @type {any} */ e) => e.personId);

test('W42B-01 134272 is the Killeavy man again; 173076 redirects to it; the Strabane 1932 row is 133999', () => {
  assert.deepEqual(holders('John Boyle|Nationalist Party|Armagh County Killeavy'), [134272]);
  assert.ok(!byId.has(173076));
  assert.equal(redirect.get('173076'), '134272');
  assert.ok(!redirect.has('134272'), '134272 redirects nowhere');
  assert.ok(!confirmed.some((r) => r['drop'] === '134272'), 'no confirmed merge retires 134272');
  assert.deepEqual(holders('John Boyle|Nationalist Party'), [133999]);
  const row = confirmed.find((r) => r['keep'] === '134272' && r['drop'] === '173076');
  assert.match(row?.['article'] || '', /Which man keeps 134272: the Killeavy man/);
});

test("W42B-02 the Tamnaherin John M'Laughlin is one person, 143954; 33269 redirects to it; 139956 is Enniskillen only", () => {
  const rows = blanked.filter((r) => r['election'].startsWith('londonderry-rural-district-council__') && r['constituency'] === 'Tamnaherin'
    && /^John M/.test(r['name']));
  assert.deepEqual(rows.map((r) => [r['election'].slice(-10), r['identity_key']]),
    [['1946-10-31', "John M'Laughlin|"], ['1949-06-02', "John M'Laughlin|"], ['1952-06-05', "John M'Laughlin|"],
      ['1955-06-02', "John M'Laughlin|"], ['1958-06-05', "John M'Laughlin|"]]);
  assert.deepEqual(holders("John M'Laughlin|"), [143954]);
  assert.deepEqual(holders('John McLaughlin|'), []);
  assert.ok(!byId.has(33269));
  assert.equal(redirect.get('33269'), '143954');
  assert.deepEqual(byId.get(139956)?.bodies, ['enniskillen-borough-council']);
  const apart = parseCsv(read(`${PERS}person_id_kept_apart.csv`));
  assert.ok(apart.some((r) => r['keys_a'] === "John M'Laughlin|UUP" && r['keys_b'] === "John M'Laughlin|"));
});

test("W42B-03 Glendun 1924: John M'Laughlin printed Farmers' Union; his declared key is unchanged", () => {
  const doc = json(`${SRC}ballycastle-rural-district-council/1924-06-05/glendun.json`);
  const row = doc.Constituency.countGroup.find((/** @type {any} */ c) => c.candidateName === "John M'Laughlin");
  assert.equal(row.Party_As_Printed, "Farmers' Union");
  assert.match(doc.correctionNote, /Belfast News-Letter, 7 June 1924, p\. 8/);
  const key = blanked.find((r) => r['election'] === 'ballycastle-rural-district-council__1924-06-05' && r['constituency'] === 'Glendun');
  assert.equal(key?.['identity_key'], "John M'Laughlin||Ballycastle Rural Glendun");
});

test("W42B-04 Viscount Forbes (125092) no longer carries his father's Wikipedia key", () => {
  const fixes = json('data/elections/corrections/source-checked-fixes.json').records.filter((/** @type {any} */ r) => r.batch === 'w42b-decisions-2026-12-05');
  assert.deepEqual(fixes.map((/** @type {any} */ r) => r.sourceFile.split('/').slice(-2)[0]), ['1806-10-29', '1807-05-04', '1812-10-05', '1818-06-17']);
  for (const r of fixes) assert.equal(r.operations[0].set.sourcePersonId, 'wikipedia:George Forbes, Viscount Forbes');
  assert.deepEqual(byId.get(125092)?.sourcePersonIds, ['wikipedia:George Forbes, Viscount Forbes']);
  assert.equal(redirect.get('125470'), '125092');
});

test('W42B-05 Daniel Finegan 136460 (1908) joins Daniel Finnegan 135765; the 1899 member stays apart', () => {
  assert.ok(!byId.has(136460));
  assert.equal(redirect.get('136460'), '135765');
  const e = byId.get(135765);
  assert.equal(e?.candidacies, 3);
  assert.equal(e?.firstYear, 1905);
  assert.equal(e?.lastYear, 1911);
  assert.ok(byId.has(136461) && !redirect.has('136461'));
  // The owner, 6 Dec 2026: "Yes, file as Nationalist". The 1908 row is filed Nationalist as printed ("N.")
  // and keeps the identity key it had, so it stays with 135765 and does not join the 1899 member.
  const doc = json(`${SRC}newry-no-2-rural-district-council/1908-05-27/jonesborough.json`);
  const row = doc.Constituency.countGroup.find((/** @type {any} */ c) => c.candidateName === 'Daniel Finegan');
  assert.equal(row?.Party_Name, 'Nationalist Party');
  assert.equal(row?.Party_As_Printed, 'N.');
  assert.match(doc.correctionNote, /Yes, file as Nationalist/);
  const key = blanked.find((r) => r['election'] === 'newry-no-2-rural-district-council__1908-05-27' && r['name'] === 'Daniel Finegan');
  assert.equal(key?.['identity_key'], 'Daniel Finegan|');
});

test('W42B-06 Newry UD 1964 West Ward: the I.L. candidates are Irish Labour, keeping their identity keys', () => {
  const doc = json(`${SRC}newry-urban-district-council/1964-05-20/west-ward.json`);
  const il = doc.Constituency.countGroup.filter((/** @type {any} */ c) => c.Party_As_Printed === 'I.L.');
  assert.equal(il.length, 6);
  for (const c of il) assert.equal(c.Party_Name, 'Irish Labour', c.candidateName);
  assert.match(doc.correctionNote, /Newry Telegraph, 2 May 1964, p\. 8/);
  for (const c of il) {
    const key = blanked.find((r) => r['election'] === 'newry-urban-district-council__1964-05-20' && r['constituency'] === 'West Ward' && r['name'] === c.candidateName);
    assert.equal(key?.['identity_key'], `${c.candidateName}|Independent Labour`, c.candidateName);
  }
});

test('W42B-07 Limavady UD 1961: the note names R. Nicholl as the one new member', () => {
  const doc = json(`${SRC}limavady-urban-district-council/1961-05-17/limavady.json`);
  assert.doesNotMatch(doc.note, /all members of the old council were returned/);
  assert.match(doc.note, /one new member, R\. Nicholl/);
});

test('W42B-08 the Wikipedia electorates the History of Parliament prints credit it too (45, less the 20 county contests of 1831-32 that w48-small-data replaced)', () => {
  const records = json('data/elections/corrections/wikipedia-electorates.json').records.filter((/** @type {any} */ r) => r.alsoIn);
  assert.equal(records.length, 25);
  /** @type {Map<string, any>} */
  const hop = new Map(json('data/elections/hop/hop-irish-constituencies.json').constituencies.map((/** @type {any} */ c) => [c.url, c]));
  for (const r of records) {
    const page = hop.get(r.alsoIn.url);
    assert.ok(page && page.volume === '1820-1832', r.sourceFile);
    assert.equal(r.alsoIn.title, `The History of Parliament: the House of Commons 1820-1832, ${page.name}`);
    const printed = page.background.map((/** @type {any} */ b) => b.value).join(' ; ').replace(/,(\d{3})/g, '$1');
    assert.match(printed, new RegExp(`(^|\\D)${r.electorate}(\\D|$)`), `${r.sourceFile}: ${r.electorate}`);
  }
  assert.equal(wikipediaElectorateSource({ source: { title: 'Ennis (UK Parliament constituency)' } }), 'Wikipedia, Ennis (UK Parliament constituency)');
  assert.equal(wikipediaElectorateSource({ source: { title: 'Ennis (UK Parliament constituency)' }, alsoIn: { title: 'The History of Parliament: the House of Commons 1820-1832, Ennis', figure: 'number qualified to vote' } }),
    'Wikipedia, Ennis (UK Parliament constituency); the same figure in The History of Parliament: the House of Commons 1820-1832, Ennis (number qualified to vote)');
});
