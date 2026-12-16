// The Irish Parliament import's duplicate people, as settled on 4 Dec 2026 (stream w40-ip-duplicates): the
// owner approved the 34 "same" groups and four partial joins, and research with two agreeing sources
// settled the rest. Merged ids are gone from the non-candidate file and the tenures and redirect through
// person_id_confirmed_merges.csv; ids of men the import registered twice over a person Civgraph already holds
// redirect to that person; three records that held two men are split by moving tenures; seat, date and label
// fixes stand. The display names also catch a rerun of the importer, which numbers new persons afresh.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readPersonMerges } from '@civgraph/loader/ingest-registries.mjs';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const { tenures } = JSON.parse(read('data/offices/tenures/irish-parliament.json'));
const persons = new Map(JSON.parse(read('data/elections/persons/non-candidate-persons.json')).persons.map((p) => [p.personId, p]));
const registry = new Map(JSON.parse(read('data/elections/persons/person_registry.json')).entities.map((e) => [String(e.personId), e]));
const redirect = new Map(readPersonMerges().map((m) => [m.drop, m.keep]));
/** @param {string} pid */
const tenuresOf = (pid) => tenures.filter((t) => t.personId === pid);
/** @param {string} pid @param {string} office */
const find = (pid, office) => tenuresOf(pid).filter((t) => t.officeId === office);
/** @param {{ citations: { fact?: string }[] }} t */
const facts = (t) => t.citations.map((c) => c.fact).filter(Boolean);

const MERGES = [
  ['900192', '900191', 'Anthony Foster'],
  ['900194', '900195', 'Anthony Malone'],
  ['900198', '900197', 'Anthony Sheppard'],
  ['900204', '900203', 'Arthur Annesley, 6th Viscount Valentia'],
  ['901154', '901153', 'Sir Arthur Gore, 2nd Bt'],
  ['900311', '900310', 'Charles Lambart'],
  ['900376', '900375', 'Dixie Coddington'],
  ['900414', '900413', 'Edward Deane'],
  ['900445', '901171', 'Sir Edward Walpole'],
  ['900446', '901171', 'Sir Edward Walpole'],
  ['900481', '900482', 'Francis Leigh'],
  ['900486', '900485', 'Francis Lucas'],
  ['900520', '900519', 'George Nugent'],
  ['901187', '901186', 'Sir Henry Hardinge'],
  ['900582', '900581', 'Henry Lawes Luttrell'],
  ['900607', '900606', 'Hercules Rowley'],
  ['900616', '900615', 'Hon. Henry Ponsonby'],
  ['900624', '900623', 'Hon. John Skeffington'],
  ['900640', '900639', 'Hugh Henry'],
  ['901200', '901199', 'Sir John Blaquiere'],
  ['900770', '900769', 'John Morley'],
  ['900787', '900786', 'John Rochfort'],
  ['900864', '900863', 'Marcus Anthony Morgan'],
  ['900877', '900876', 'Maurice Berkeley'],
  ['900909', '900910', 'Nathaniel Clements'],
  ['900913', '900912', 'Nathaniel Preston'],
  ['901221', '900919', 'Nicholas Loftus'],
  ['900959', '900958', 'Philip Doyne'],
  ['900990', '900989', 'Richard Bettesworth'],
  ['901235', '901234', 'Sir Richard Cox, 2nd Bt'],
  ['901022', '901021', 'Richard Martin'],
  ['901039', '901038', 'Richard Tighe'],
  ['901088', '901087', 'Robert Perceval'],
  ['901135', '901134', 'Samuel Bindon'],
  ['901289', '901288', 'Theophilus Blakeney'],
  ['901290', '901288', 'Theophilus Blakeney'],
  ['901294', '901295', 'Theophilus Jones'],
  ['901313', '901312', 'Thomas Carter'],
  ['901353', '901352', 'Thomas Nesbitt'],
  ['901363', '901251', 'Sir Thomas Prendergast'],
  ['901388', '901387', 'Walter Carey'],
  ['901408', '901407', 'William Aston'],
  ['901420', '901419', 'William Brownlow'],
  ['901268', '901267', 'Sir William Parsons'],
];
const LINKS = [
  ['901158', '126001'],
  ['901159', '126001'],
  ['900741', '125406'],
  ['901086', '126057'],
  ['901105', '125485'],
  ['900189', '123920'],
  ['900393', '124930'],
  ['900431', '125397'],
  ['900466', '124097'],
  ['900648', '123127'],
  ['900650', '125332'],
  ['900858', '124545'],
  ['901106', '125485'],
];

test('IPD-01 each merged id is gone and redirects to the man who keeps his id', () => {
  for (const [drop, keep, name] of MERGES) {
    assert.ok(!persons.has(drop), `${drop} is still registered`);
    assert.equal(tenuresOf(drop).length, 0, `${drop} still holds tenures`);
    assert.ok(!registry.has(drop), `${drop} is still in the person registry`);
    assert.equal(redirect.get(drop), keep, `${drop} redirects to ${keep}`);
    assert.equal(persons.get(keep)?.displayName, name, `${keep} is ${name}`);
    assert.ok(tenuresOf(keep).length > 0, `${keep} holds tenures`);
  }
});

test('IPD-02 a man the import registered over a person Civgraph holds redirects to that person', () => {
  for (const [drop, keep] of LINKS) {
    assert.ok(!persons.has(drop), `${drop} is still registered`);
    assert.equal(tenuresOf(drop).length, 0, `${drop} still holds tenures`);
    assert.equal(redirect.get(drop), keep, `${drop} redirects to ${keep}`);
    assert.ok(registry.has(keep) && !persons.has(keep), `${keep} is a person Civgraph holds`);
    assert.ok(tenuresOf(keep).length > 0, `${keep} holds the Irish tenures`);
  }
});

test('IPD-03 the three records that held two men are split by seat', () => {
  assert.deepEqual(find('900571', 'irish-commons-killybegs').map((t) => t.start), ['1741']);
  assert.ok(find('900570', 'irish-commons-killybegs').some((t) => facts(t).includes('S0021121400001140#22')));
  assert.deepEqual(find('900744', 'irish-commons-drogheda').map((t) => t.start).sort(), ['1710-06-02', '1715-11']);
  assert.ok(find('900745', 'irish-commons-drogheda').some((t) => t.start === '1749-11-07'));
  // Ruxton's 1661 seat is Ardee, not Dundalk (owner, 15 Dec 2026; w56-records)
  assert.deepEqual(tenuresOf('900789').map((t) => t.officeId), ['irish-commons-ardee']);
  assert.ok(find('900790', 'irish-commons-ardee').some((t) => t.start === '1751-11-25'));
  assert.deepEqual(persons.get('900789')?.basis, ['irish-commons-ardee']);
});

test('IPD-04 the Co. Wexford vote of 14 Oct 1721 is the son\'s: the father died on 9 Jul 1721', () => {
  const vote = '1750-0206.12531#179';
  assert.ok(!tenuresOf('900692').some((t) => facts(t).includes(vote)));
  const son = find('900693', 'irish-commons-county-wexford');
  assert.equal(son.length, 1);
  assert.equal(son[0].startBy, '1721-10-14');
  assert.ok(facts(son[0]).includes(vote));
});

test('IPD-05 seat and date fixes: a list\'s misprinted seat and a member who died in 1705', () => {
  const ponsonby = find('900615', 'irish-commons-fethard-county-wexford');
  assert.equal(ponsonby[0]?.startBy, '1721-10-14');
  assert.equal(ponsonby[0]?.note, 'The list prints the seat as Inistioge');
  assert.equal(find('901352', 'irish-commons-county-cavan').length, 0);
  assert.ok(find('901352', 'irish-commons-cavan').some((t) => facts(t).includes('S0021121400001140#3')));
  assert.equal(find('901021', 'irish-commons-county-tyrone').length, 0);
  assert.ok(find('901021', 'irish-commons-augher').some((t) => t.start === '1641'));
  assert.ok(find('901038', 'irish-commons-newtownards').some((t) => facts(t).includes('1750-0206.12531#182')));
  assert.equal(tenures.filter((t) => t.officeId === 'irish-commons-limavady' && facts(t).includes('1750-0206.12531#182')).length, 0);
  const somerville = find('900687', 'irish-commons-dundalk')[0];
  assert.equal(somerville.end, '1705');
  assert.equal(somerville.ended, 'died');
  assert.ok(facts(somerville).includes('27729225#85'));
});

test('IPD-06 the 1861 Chief Secretary is Sir Robert Peel, 3rd Baronet', () => {
  const peel = persons.get('901245');
  assert.equal(peel?.displayName, 'Sir Robert Peel, 3rd Baronet');
  assert.ok(peel?.officialPersonIds.includes('wikidata:Q4685934'));
  assert.equal(redirect.get('901086'), '126057', 'the 1812 Chief Secretary is the Prime Minister, 126057');
});

// 900463 was linked to 125377 by w41-ip-research (two sources, 5 Dec 2026): its test is irish-parliament-w41.test.mjs;
// group 82 (901077 -> 901243, Loftus) was settled by w42-ip-mcgrath: its test is irish-parliament-w42.test.mjs
test('IPD-07 the cases research left open stay as imported, for the owner', () => {
  for (const pid of ['900643', '900644', '901409', '901410']) {
    assert.ok(persons.has(pid), `${pid} is registered`);
    assert.ok(!redirect.has(pid), `${pid} is not redirected`);
  }
});

test('IPD-08 every tenure names a person, and tenure ids are unique', () => {
  const ids = new Set();
  for (const t of tenures) {
    assert.ok(persons.has(t.personId) || registry.has(t.personId), `${t.id} names ${t.personId}`);
    assert.ok(!ids.has(t.id), `${t.id} twice`);
    ids.add(t.id);
  }
});
