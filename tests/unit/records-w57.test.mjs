// Records the labour research of Dec 2026 proved wrong, changed on the owner's approval of 16 Dec 2026 (stream
// w57-records): two Labour labels, the Pottinger candidate and the Falls votes of 1953, the Ardee seats of 1661-66,
// and two person merges (Kyle; Jack Beattie's council candidacy of 1924).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { normalizeParty } from '@civgraph/core/election-domain.mjs';
import { readPersonMerges } from '@civgraph/loader/ingest-registries.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';

const json = (/** @type {string} */ file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
const WESTMINSTER = 'house-of-commons-of-the-united-kingdom';
/** @type {Array<{ batch: string, sourceFile: string, source: object, additionalSources?: object[], operations: any[] }>} */
const fixes = json('data/elections/corrections/source-checked-fixes.json').records.filter((/** @type {any} */ r) => r.batch === 'w57-records-2026-12-16');
const fix = (/** @type {string} */ file) => fixes.find((r) => r.sourceFile.endsWith(file));
/** @type {Map<number, { displayName: string, firstYear: number, lastYear: number, sourceIds: string[], candidacies: number }>} */
const persons = new Map(json('data/elections/persons/person_registry.json').entities.map((/** @type {any} */ e) => [e.personId, e]));
const resolver = createPartyResolver(/** @type {any} */ (loadRegistry('parties')));
// As the build reads a label: normalizeParty first (it turns a bare Labour into Irish Labour), then the resolver.
const party = (/** @type {string} */ label, /** @type {string} */ date) => resolver.resolve(normalizeParty(label), { body: WESTMINSTER, date }).id;

test('W57R-01 Beattie 1945 is Independent Labour and Gageby 1910 Labour, counted under the Labour Party (UK)', () => {
  assert.equal(fix('1945-07-05/belfast-west.json')?.operations[0].set.Party_Name, 'Independent Labour');
  assert.equal(party('Independent Labour', '1945-07-05'), 'independent-labour');
  assert.equal(fix('1910-01-15/belfast-n.json')?.operations[0].set.Party_Name, 'Labour Party (UK)');
  assert.equal(party('Labour Party (UK)', '1910-01-15'), 'labour-party-uk');
});

test('W57R-02 the three Belfast polls of January 1910 were on the 20th, each with two sources', () => {
  for (const seat of ['n', 's', 'w']) {
    const record = fix(`1910-01-15/belfast-${seat}.json`);
    assert.equal(record?.operations.find((op) => op.path === 'dateNote')?.value.date, '1910-01-20');
    assert.ok(record?.source && record.additionalSources?.length);
  }
});

test('W57R-03 Pottinger 1953 is John Gerard Brady, a person of his own, and not Jack Beattie', () => {
  const brady = [...persons.values()].filter((p) => p.sourceIds.includes('fix-john-gerard-brady-1953'));
  assert.equal(brady.length, 1);
  assert.deepEqual([brady[0]?.displayName, brady[0]?.firstYear, brady[0]?.lastYear, brady[0]?.candidacies], ['John Gerard Brady', 1953, 1953, 1]);
  assert.ok(![...persons.values()].some((p) => p.sourceIds.includes('12305370')), "the import's id for the row is on nobody");
});

test('W57R-04 the Falls votes of 1953 are not those of 1958', () => {
  const ops = fix('1953-10-22/belfast-falls.json')?.operations || [];
  assert.deepEqual(ops.filter((op) => op.op === 'candidate').map((op) => [op.name, op.set.Total_Votes]), [['Harry Diamond', '5947.00'], ['Seamus MacKearney', '4202.00']]);
  assert.equal(ops.find((op) => op.op === 'set')?.value, String(5947 + 4202 + 1361));
});

test('W57R-05 Ardee 1661-66: Ruxton and Chambers expelled in 1665, Smith and Stephens elected in their place', () => {
  /** @type {Array<{ officeId: string, personId: string, start: string | null, end: string | null }>} */
  const tenures = json('data/offices/tenures/irish-parliament.json').tenures;
  const ardee = tenures.filter((t) => t.officeId === 'irish-commons-ardee' && (t.start || '').startsWith('166'));
  assert.deepEqual(ardee.map((t) => [t.personId, t.start, t.end]).sort(), [
    ['900456', '1665', '1666'], ['900716', '1661', '1665'], ['900789', '1661', '1665-11-17'], ['901035', '1665', '1666']]);
});

test('W77M-01 the members for Drogheda and Dundalk in the Parliament of 14 July, 10 Car. I, start in 1634, the source\'s "1635" kept in the citation', () => {
  /** @type {Array<{ id: string, start: string | null, citations: Array<{ note?: string, fact: string }> }>} */
  const tenures = json('data/offices/tenures/irish-parliament.json').tenures;
  const first = tenures.filter((t) => /^irish-commons-(drogheda|dundalk):/.test(t.id) && /^163/.test(t.start || ''));
  assert.deepEqual(first.map((t) => t.id).sort(), ['irish-commons-drogheda:900994:1634', 'irish-commons-drogheda:901362:1634',
    'irish-commons-dundalk:900930:1634', 'irish-commons-dundalk:900953:1634']);
  for (const t of first) assert.equal(t.citations[0]?.note, 'prints "14 July, 10 Car. I, 1635"');
  assert.deepEqual(first.map((t) => t.citations.length), [2, 2, 1, 1]);
});

test('W57R-06 John Kyle is one record, the 1924 Victoria ward candidate is Jack Beattie MP, and the other ids redirect', () => {
  const redirect = new Map(readPersonMerges().map((m) => [m.drop, m.keep]));
  assert.equal(redirect.get('117283'), '41035');
  assert.equal(redirect.get('141519'), '102198');
  assert.ok(!persons.has(117283) && !persons.has(141519));
  assert.deepEqual([persons.get(41035)?.firstYear, persons.get(41035)?.lastYear, persons.get(41035)?.candidacies], [2011, 2019, 5]);
  // 15 since w58-records (17 Dec 2026) gave him the Belfast Central candidacy of 1953, which 99944 held.
  assert.deepEqual([persons.get(102198)?.firstYear, persons.get(102198)?.lastYear, persons.get(102198)?.candidacies], [1924, 1955, 15]);
});

test('W57R-07 Jack Beattie MP (died 1960) is not merged with 99944, the UUP candidate of the 1996 Forum election', () => {
  const strangford = JSON.stringify(json('data/elections-source/data/elections/northern-ireland-forum-for-political-dialogue/1996-05-30/strangford.json'));
  assert.ok(strangford.includes('"person_id":99944'), 'the Forum results number their Jack Beattie 99944');
  const redirect = new Map(readPersonMerges().map((m) => [m.drop, m.keep]));
  assert.equal(redirect.get('102198'), undefined);
  assert.equal(redirect.get('99944'), undefined);
});
