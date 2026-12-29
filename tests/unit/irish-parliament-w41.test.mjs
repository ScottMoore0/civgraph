// Irish Parliament leftovers settled on 5 Dec 2026 (stream w41-ip-research, owner approval of 5 Dec 2026):
// 900463 (the representative peer "Farnham, 10 L.") is linked to 125377 (Capt. Somerset Henry Maxwell, Co. Cavan
// 1880), two sources agreeing; groups 44 (Willoughby), 82 (Loftus) and 105 (Balfour) stay apart; and the
// stage-4 rows of the OCR'd articles (Hayton IHS 22, Kearney IHS 9, McCracken IHS 3) that fit the Irish
// Parliament model are imported by import_journal_offices.py, each cited to its fact and page. A follow-up takes
// the eight Queen's and King's County rows the Irish Parliament import could not map (w41-tooling's list): three
// joined to held men on two agreeing sources, four new persons, Sir Piers Crosbie (1634) listed for the owner.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readPersonMerges } from '@civgraph/loader/ingest-registries.mjs';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const commons = JSON.parse(read('data/offices/tenures/irish-parliament.json')).tenures;
const offices = JSON.parse(read('data/offices/tenures/irish-parliament-offices.json')).tenures;
const persons = new Map(JSON.parse(read('data/elections/persons/non-candidate-persons.json')).persons.map((p) => [p.personId, p]));
const redirect = new Map(readPersonMerges().map((m) => [m.drop, m.keep]));
/** @param {{ citations: { fact?: string }[] }} t */
const facts = (t) => t.citations.map((c) => c.fact).filter(Boolean);
/** @param {string} id */
const tenure = (id) => offices.find((t) => t.id === id);

test('IPW41-01 900463 (Farnham, 10th Baron) redirects to 125377 and its representative-peer tenure is 125377s', () => {
  assert.equal(redirect.get('900463'), '125377');
  assert.ok(!persons.has('900463'), '900463 is no longer registered');
  assert.ok(!commons.some((t) => t.personId === '900463'), 'no tenure names 900463');
  const peer = commons.find((t) => t.id === 'irish-representative-peer:125377:1898-07-22');
  assert.ok(peer, 'the tenure moved under a fresh id');
  assert.equal(peer.end, '1900-11-22');
  assert.deepEqual(facts(peer), ['1750-0206.12129#98']);
});

test('IPW41-01b 900464 (Farnham, 11th Baron) is the Lord Farnham of the Seanad ballot of 20 June 1929', () => {
  // Seanad debates, 20 June 1929: "Irish Representative Peer since 1908" (w81-people, 29 Dec 2026)
  const id = redirect.get('900464');
  const peer = commons.filter((t) => t.officeId === 'irish-representative-peer' && t.personId === id);
  assert.deepEqual(peer.map((t) => [t.id, t.end]), [[`irish-representative-peer:${id}:1908-12-18`, '1957-02-05']]);
  assert.ok(!persons.has('900464') && !commons.some((t) => t.personId === '900464'));
  const held = JSON.parse(read('data/elections/persons/person_registry.json')).entities.filter((/** @type {{ matchKeys: string[] }} */ e) => e.matchKeys.includes('lord farnham'));
  assert.deepEqual(held.map((/** @type {{ personId: number, bodies: string[] }} */ e) => [String(e.personId), e.bodies]), [[id, ['seanad-eireann']]]);
});

// group 82 (Loftus) was settled by w42-ip-mcgrath (McGrath's 1640-41 dictionary): irish-parliament-w42.test.mjs
test('IPW41-02 groups 44 and 105 stay apart', () => {
  for (const pid of ['900643', '900644', '901409', '901410']) {
    assert.ok(persons.has(pid), `${pid} is registered`);
    assert.ok(!redirect.has(pid), `${pid} is not redirected`);
  }
});

test('IPW41-03 the stage-4 rows that fit the model are imported, each cited to its fact', () => {
  const pigott = tenure('irish-commons-maryborough:902023:1755-11');
  assert.equal(pigott?.end, '1755-12-17', 'John Pigott, returned Nov 1755, voided 17 Dec 1755');
  assert.ok(facts(pigott).includes('s0021121400028534#41'));
  const cox = tenure('chief-justice-of-the-irish-kings-bench:902084:by-1712');
  assert.equal(cox?.stillInPostOn, '1713', 'Sir Richard Cox, Chief Justice of the Queen\'s Bench, in post 1712-13');
  assert.deepEqual(facts(cox), ['s0021121400024901#12']);
  const hill = tenure('irish-revenue-commissioner:900217:1755');
  assert.deepEqual(facts(hill ?? { citations: [] }), ['s0021121400034817#45']);
  for (const [id, fact, name] of [
    ['irish-commons-member:902093:1713', 's0021121400024901#33', 'John Staunton'],
    ['irish-commons-member:902094:1713', 's0021121400024901#30', 'Sir Redmond Everard'],
  ]) {
    const t = tenure(id);
    assert.ok(t, id);
    assert.deepEqual(facts(t), [fact]);
    assert.equal(persons.get(t.personId)?.displayName, name);
  }
});

test('IPW41-04 the deaths the articles give are on the persons, with a citation of that page', () => {
  assert.equal(persons.get('902022')?.died, '1782', 'John Parnell (Kearney p. 60)');
  assert.equal(persons.get('902090')?.died, '1755', 'the 3rd Duke of Devonshire (McCracken p. 176)');
  assert.ok(persons.get('902090')?.citations.some((c) => c.fact === 's0021121400034817#56'));
});

test('IPW41-05 the ids this import registered before stay with their men (no published id moved)', () => {
  for (const [pid, name] of [['902022', 'John Parnell'], ['902023', 'John Pigott'], ['902084', 'Sir Richard Cox'],
    ['902090', 'William Cavendish, 3rd Duke of Devonshire'], ['902092', 'Ephraim Dawson'], ['902093', 'John Staunton'],
    ['902094', 'Sir Redmond Everard']]) {
    assert.equal(persons.get(pid)?.displayName, name);
  }
});

test("IPW41-06 the Queen's and King's County rows: joins on two sources, new persons, the King's County office", () => {
  const officeList = JSON.parse(read('data/offices/offices.json')).offices;
  const kings = officeList.find((o) => o.id === 'irish-commons-county-kings-county');
  assert.equal(kings?.name, "Member for King's County (Irish House of Commons)");
  assert.equal(kings?.end, '1800-12-31');
  for (const [id, fact, name] of [
    ['irish-commons-county-kings-county:900768:1713', '1750-0206.12438#732', 'John Moore, Baron Moore of Tullamore'],
    ['irish-commons-county-queens-county:900724:by-1769-05-19', 's0021121400016825#86', 'John Dawson'],
    ['irish-commons-county-kings-county:902098:1692', '1750-0206.12438#149', 'Sir Francis Blundell'],
    ['irish-commons-county-queens-county:902096:by-1721-10-14', '1750-0206.12531#124', 'Dudley Cosby'],
    ['irish-commons-county-queens-county:902097:by-1736-03-18', 'S0021121400001140#158', 'Richard Warburton'],
    ['irish-commons-county-kings-county:902095:by-1736-03-18', 'S0021121400001140#77', 'Colley Lyons'],
  ]) {
    const t = tenure(id);
    assert.ok(t, id);
    assert.deepEqual(facts(t), [fact]);
    assert.equal(persons.get(t.personId)?.displayName, name);
  }
  // Ephraim Dawson: Kearney and the 1721 list, with Lodge and Wikipedia in the note; county member 1715 to his death
  const ephraim = tenure('irish-commons-county-queens-county:902092:1715');
  assert.deepEqual(facts(ephraim ?? { citations: [] }), ['s0021121400028534#12', '1750-0206.12531#126']);
  assert.equal(ephraim?.end, '1746-08');
  assert.equal(ephraim?.ended, 'died');
  assert.equal(persons.get('902092')?.died, '1746');
  assert.ok(!tenure('irish-commons-member:902092:1715'), 'the seat-not-recorded tenure gave way to the county seat');
  assert.equal(persons.get('902098')?.born, '1643');
  assert.equal(persons.get('902098')?.died, '1707');
  // another man of the name, kept apart: 901042 sat for Ballynakill 1727-47 while 902097 sat for the county
  assert.notEqual(tenure('irish-commons-county-queens-county:902097:by-1736-03-18')?.personId, '901042');
  // Sir Piers Crosbie (Queen's County 1634) was listed for the owner here; w42-ip-mcgrath joined him to 901227
  // (irish-parliament-w42.test.mjs), so no new person carries the fact
  assert.ok(offices.filter((t) => facts(t).includes('02606755.2020.1851475#33')).every((t) => t.personId === '901227'));
});
