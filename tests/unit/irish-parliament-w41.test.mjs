// Irish Parliament leftovers settled on 5 Dec 2026 (stream w41-ip-research, owner approval of 5 Dec 2026):
// 900463 (the representative peer "Farnham, 10 L.") is linked to 125377 (Capt. Somerset Henry Maxwell, Co. Cavan
// 1880), two sources agreeing; groups 44 (Willoughby), 82 (Loftus) and 105 (Balfour) stay apart; and the
// stage-4 rows of the OCR'd articles (Hayton IHS 22, Kearney IHS 9, McCracken IHS 3) that fit the Irish
// Parliament model are imported by import_journal_offices.py, each cited to its fact and page.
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

test('IPW41-02 groups 44, 82 and 105 stay apart', () => {
  for (const pid of ['900643', '900644', '901077', '901243', '901409', '901410']) {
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
    ['irish-commons-member:902092:1715', 's0021121400028534#12', 'Ephraim Dawson'],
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
    ['902090', 'William Cavendish, 3rd Duke of Devonshire']]) {
    assert.equal(persons.get(pid)?.displayName, name);
  }
});
