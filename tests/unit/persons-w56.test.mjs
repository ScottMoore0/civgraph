// Three person records settled by the owner on 15 Dec 2026 (stream w56-records): Mervyn Archdall split into father
// and son, Ruthven's birth year, and Ruxton's seat of 1661.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readPersonMerges } from '@civgraph/loader/ingest-registries.mjs';

const json = (/** @type {string} */ file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
/** @type {Array<{ id: string, personId: string, officeId: string, start?: string | null, citations: unknown[] }>} */
const tenures = json('data/offices/tenures/irish-parliament.json').tenures;
const tenuresOf = (/** @type {string} */ pid) => tenures.filter((t) => t.personId === pid);
const ELDER = 174019;
const SON = 126441;

test('W56R-01 Mervyn Archdall: the father holds 1801 and the Irish seats, the son 1802 to 1832', () => {
  /** @type {Map<number, { firstYear: number, lastYear: number, candidacies: number, sourcePersonIds: string[] }>} */
  const registry = new Map(json('data/elections/persons/person_registry.json').entities.map((/** @type {any} */ e) => [e.personId, e]));
  const [father, son] = [registry.get(ELDER), registry.get(SON)];
  assert.deepEqual([father?.firstYear, father?.lastYear, father?.candidacies], [1801, 1801, 1]);
  assert.deepEqual(father?.sourcePersonIds, ['wikipedia:Mervyn Archdall (senior)']);
  assert.deepEqual([son?.firstYear, son?.lastYear, son?.candidacies], [1802, 1832, 10]);
  assert.deepEqual(tenuresOf(String(ELDER)).map((t) => t.officeId).sort(), ['irish-commons-county-fermanagh', 'irish-commons-member']);
  assert.equal(tenuresOf(String(SON)).length, 0);
  /** @type {Array<{ hop: string, personId: number }>} */
  const links = json('data/elections/hop/hop-person-links.json').links;
  assert.deepEqual(links.filter((l) => l.hop.includes('/archdall-mervyn')).map((l) => l.personId), [ELDER, SON, SON]);
});

test("W56R-02 the father's second record (900886, Co. Fermanagh in 1769) redirects to him", () => {
  assert.equal(new Map(readPersonMerges().map((m) => [m.drop, m.keep])).get('900886'), String(ELDER));
  assert.ok(!json('data/elections/persons/non-candidate-persons.json').persons.some((/** @type {any} */ p) => p.personId === '900886'));
  assert.equal(tenuresOf('900886').length, 0);
});

test('W56R-03 Ruthven born 1772, with the History of Parliament reading beside it', () => {
  const ref = json('data/elections/persons/reference-dates.json');
  const ruthven = ref.people['124498'];
  assert.equal(ruthven.born, '1772');
  assert.equal(ruthven.hopGives.born, '1773-11-03');
  assert.ok(ruthven.preferOver.born && ref.sources[ruthven.source] && ruthven.checkedAgainst.born.length >= 2);
});

test('W56R-04 John Ruxton sat for Ardee in 1661, cited to three sources', () => {
  const seats = tenuresOf('900789');
  assert.deepEqual(seats.map((t) => [t.officeId, t.start]), [['irish-commons-ardee', '1661']]);
  // the three of w56, and the Ruxtons of Ardee article (p. 387) w59-pre1801 cited on the seat as agreeing
  assert.equal(seats[0]?.citations.filter((c) => !String(c.fact || '').endsWith('@w59-pre1801')).length, 3);
  assert.deepEqual(seats[0]?.citations.filter((c) => String(c.fact || '').endsWith('@w59-pre1801')).map((c) => [c.fact, c.page]), [['r30-0003@w59-pre1801', '387']]);
});
