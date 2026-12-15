// The open person questions settled by research (stream w55-persons, 15 Dec 2026): the 13 probable duplicate
// sets of the w53 research merged with redirects (standing approval 1 of 3 Dec 2026), 22 further journal persons
// joined through data/facts/journal-person-decisions.csv, and three held labels and figures the journal articles
// questioned, settled against the official results (source-checked-fixes batch w55-persons-2026-12-15).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readPersonMerges } from '@civgraph/loader/ingest-registries.mjs';

const read = (/** @type {string} */ file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
/** @type {Array<{ id: string, personId: string, officeId: string, start?: string | null, startBy?: string }>} */
const tenures = ['irish-parliament.json', 'irish-parliament-offices.json', 'journal-person-facts.json']
  .flatMap((file) => JSON.parse(read(`data/offices/tenures/${file}`)).tenures);
/** @type {Map<string, { personId: string, displayName: string, aliases: string[] }>} */
const persons = new Map(JSON.parse(read('data/elections/persons/non-candidate-persons.json')).persons.map((/** @type {any} */ p) => [p.personId, p]));
const tenuresOf = (/** @type {string} */ pid) => tenures.filter((t) => t.personId === pid);

const MERGES = [
  ['900765', '125511'], // John Metge, into the candidate record
  ['900666', '125651'], // James Cuffe (d. 1828), into the candidate record
  ['901109', '901073'], ['901130', '901073'], ['901111', '901073'], // Robert Jocelyn, 2nd Earl of Roden
  ['902076', '900676'], // James Hamilton, 2nd Earl of Clanbrassil
  ['901033', '124185'], ['900853', '124185'], // Richard Southwell Bourke, Lord Naas, into the candidate record
  ['901191', '900602'], // Henry Tichborne, 1st Baron Ferrard
  ['125853', '123960'], // Richard Montesquieu Bellew
  ['126028', '124719'], // Hon. John Boyle (the lower id survives)
  ['125883', '125387'], // Sir John Newport
  ['125734', '124622'], // Herbert Baldwin
  ['125593', '124181'], // Pierce Butler
  ['126238', '125542'], // Earl of Yarmouth
  ['173756', '109587'], ['138444', '109587'], // Jimmy (James) Miley, Wicklow
];

test('W55P-01 each merged id redirects to the person who keeps his id and holds nothing of its own', () => {
  const redirect = new Map(readPersonMerges().map((m) => [m.drop, m.keep]));
  const confirmed = read('data/elections/persons/person_id_confirmed_merges.csv');
  for (const [drop, keep] of MERGES) {
    assert.equal(redirect.get(drop), keep, `${drop} redirects to ${keep}`);
    assert.ok(confirmed.includes(`\n${keep},${drop},`), `${drop} -> ${keep} is a confirmed merge`);
    assert.ok(!persons.has(drop), `${drop} is no longer registered`);
    assert.equal(tenuresOf(drop).length, 0, `${drop} holds no tenure`);
  }
});

test('W55P-02 the survivors carry the merged records: one Dundalk seat for Lord Jocelyn, the Naas Chief Secretaryships', () => {
  const jocelyn = persons.get('901073');
  assert.equal(jocelyn?.displayName, 'Robert Jocelyn, 2nd Earl of Roden');
  assert.ok(jocelyn?.aliases.includes('Roden, 2nd Earl'));
  const dundalk = tenuresOf('901073').filter((t) => t.officeId === 'irish-commons-dundalk');
  assert.equal(dundalk.length, 1);
  assert.equal(dundalk[0]?.start, '1783');
  assert.equal(tenuresOf('901073').filter((t) => t.officeId === 'irish-representative-peer').length, 1);
  assert.equal(persons.get('900676')?.displayName, 'James Hamilton, 2nd Earl of Clanbrassil');
  assert.deepEqual(tenuresOf('124185').filter((t) => t.officeId === 'chief-secretary-ireland').map((t) => t.start).sort(), ['1852-03-01', '1866-07-10']);
  assert.equal(tenuresOf('124185').filter((t) => t.officeId === 'irish-privy-counsellor').length, 3);
  assert.equal(tenuresOf('125651').filter((t) => t.officeId === 'irish-commons-member').length, 1, 'one 1800 seat for Cuffe');
});

test('W55P-03 the decisions: 22 rows, and the w53 rows follow their merged ids', () => {
  const rows = read('data/facts/journal-person-decisions.csv').trim().split('\n');
  assert.equal(rows.filter((r) => /research of 15 Dec 2026 \(w55-persons/.test(r)).length, 22);
  for (const gone of ['901111', '126028', '901033', '900853']) assert.ok(!rows.some((r) => r.includes(`,${gone},"`)), `no decision names ${gone}`);
});

test('W55P-04 the three settled results: EP 2009 South electorate, Dunlop 1992, Mac Gearailt 1985', () => {
  const fixes = JSON.parse(read('data/elections/corrections/source-checked-fixes.json'));
  const of = (/** @type {string} */ tail) => fixes.records.filter((/** @type {any} */ r) => r.sourceFile.endsWith(tail));
  const south = of('ireland-european/2009-06-05/south.json');
  assert.equal(south.length, 1);
  assert.deepEqual(south[0].operations, [{ op: 'set', path: 'meta.electorate', value: 802696 }]);
  const east = of('1992-04-09/belfast-east.json');
  assert.equal(east.length, 1);
  assert.deepEqual(east[0].operations[0], { op: 'candidateById', candidateId: '20682', set: { Party_Name: 'Independent Unionist' } });
  const kerry = of('ireland-local/1985-06-20/mid-kerry.json');
  assert.equal(kerry.length, 1);
  assert.ok(kerry[0].alsoBatches.includes('w55-persons-2026-12-15'));
  assert.deepEqual(kerry[0].operations.at(-1), { op: 'candidate', name: 'Breandan MacGearailt', set: { party: 'Independent' } });
  const sidecar = JSON.parse(read('data/elections/roi-local-counts/1985-06-20/mid-kerry.json'));
  assert.equal(sidecar.candidates.find((/** @type {any} */ c) => c.name === 'Breandan MacGearailt').party, 'Independent');
});
