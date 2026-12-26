// The journal-article persons the w53-core-persons import could not match, settled by research (stream
// w53-persons-resolve, 13 Dec 2026; the research of 12 Dec 2026, accepted with the next import): 89 decided
// matches joined through data/facts/journal-person-decisions.csv, two dates withheld (Quin's death, Metge's
// dates), and seven registrations merged with redirects (standing approval 1 of 3 Dec 2026): Somerville and
// Hicks-Beach, the four bishops registered once per see (Synge, Forster, Vesey, Ellis) and Strabane/Abercorn.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readPersonMerges } from '@civgraph/loader/ingest-registries.mjs';

const read = (/** @type {string} */ file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
/** @type {Array<{ id: string, personId: string, officeId: string, startBy?: string, start?: string | null, citations: Array<{ fact?: string }> }>} */
const tenures = ['irish-parliament.json', 'irish-parliament-offices.json', 'journal-person-facts.json']
  .flatMap((file) => JSON.parse(read(`data/offices/tenures/${file}`)).tenures);
/** @type {Map<string, { personId: string, displayName: string, aliases: string[], died?: string }>} */
const persons = new Map(JSON.parse(read('data/elections/persons/non-candidate-persons.json')).persons.map((/** @type {any} */ p) => [p.personId, p]));
const redirect = new Map(readPersonMerges().map((m) => [m.drop, m.keep]));
const tenuresOf = (/** @type {string} */ pid) => tenures.filter((t) => t.personId === pid);
/** @type {Record<string, { source: string, born?: string, died?: string, matchedBy: string }>} */
const dates = JSON.parse(read('data/elections/persons/reference-dates.json')).people;

const MERGES = [
  ['901265', '123873'], // Sir William Meredyth Somerville, into the candidate record
  ['901219', '901218'], // Sir Michael Hicks-Beach
  ['900442', '900441'], // Edward Synge, Raphoe -> Tuam
  ['900918', '900917'], // Nicholas Forster, Killaloe -> Raphoe
  ['901257', '901256'], // Sir Thomas Vesey, Killaloe -> Ossory
  ['901396', '901395'], // Welbore Ellis, Kildare -> Meath
  ['900673', '900672'], // James Hamilton, 6th Earl of Abercorn and 1st Viscount Strabane
];

test('W53R-01 each merged id redirects to the person who keeps his id, is no longer registered and holds no tenure', () => {
  for (const [drop, keep] of MERGES) {
    assert.equal(redirect.get(drop), keep, `${drop} redirects to ${keep}`);
    assert.ok(!persons.has(drop), `${drop} is still registered`);
    assert.equal(tenuresOf(drop).length, 0, `${drop} still holds tenures`);
  }
  // one Lords tenure per man, from the earliest day; both Chief Secretaryships of Hicks-Beach
  for (const [pid, from] of [['900441', '1715-11-12'], ['900917', '1715-11-12'], ['901256', '1713-11-25'], ['901395', '1713-11-25'], ['900672', '1703']]) {
    const lords = tenuresOf(pid).filter((t) => t.officeId === 'irish-lords-member');
    assert.equal(lords.length, 1, `${pid}: one Lords tenure`);
    assert.equal(lords[0].startBy ?? lords[0].start, from, `${pid}: from ${from}`);
  }
  assert.equal(tenuresOf('901218').filter((t) => t.officeId === 'chief-secretary-ireland').length, 2);
  assert.ok(tenuresOf('123873').some((t) => t.officeId === 'chief-secretary-ireland'), 'Somerville keeps the Chief Secretaryship');
  assert.ok(tenuresOf('123873').some((t) => t.officeId === 'irish-privy-counsellor'), 'and his Privy Council swearing');
  assert.equal(persons.get('900672')?.died, '1734');
  assert.ok(persons.get('900441')?.aliases.includes('Edward Synge, Bishop of Raphoe'));
});

test('W53R-02 the decisions join the persons the research settled; the probable duplicates were left to later research (w55-persons)', () => {
  const rows = read('data/facts/journal-person-decisions.csv').trim().split('\n');
  // w55-persons (15 Dec 2026) added 22 decisions after these 90 (persons-w55.test.mjs), and w60-land (20 Dec 2026) one:
  // the Chief Secretary Chichester Fortescue, 900332, is 123823 (academic-pre1801.test.mjs);
  // w68-offices (26 Dec 2026) the people it joined whom Hughes 1952 names (reference-dates.test.mjs)
  assert.equal(rows.filter((r) => !/research of 15 Dec 2026 \(w55-persons|\(w60-land; owner yes to w59-pre1801 question 2\)|research of 26 Dec 2026 \(w68-offices/.test(r)).length - 1, 90, '89 research matches and the Somerville registration that moved');
  assert.ok(!rows.some((r) => /,126441,/.test(r)), 'Archdall (126441) is left for the owner');
  // The probable sets were not merged here; w55-persons proved and merged all 13 (its test holds those).
  // The two the research named as survivors stay unredirected.
  for (const pid of ['901073', '124719']) {
    assert.ok(!redirect.has(pid), `${pid} is not redirected`);
  }
});

test('W53R-03 withheld and conflicting dates are not written; a decision overturns no date an article already gives', () => {
  assert.ok(!dates['126100']?.died, "Quin's death (1820 in the article) is not written");
  assert.ok(!dates['125511'], "Metge's dates are not written");
  // Westmeath: the representative-peers appendix gives 1815, the chapter 1814; the cited 1815 stands
  assert.equal(dates['901401']?.died, '1815');
  assert.equal(dates['901401']?.source, 'journal:10.1111/j.1750-0206.2009.00098.x');
  for (const [pid, born, died] of [['900441', '1659', '1741'], ['900917', '1673', '1743'], ['901256', '1672', '1730'], ['901395', '1661', '1734'], ['900184', '1756', '1809']]) {
    assert.equal(dates[pid]?.born, born, `${pid} born`);
    assert.equal(dates[pid]?.died, died, `${pid} died`);
    assert.match(String(dates[pid]?.matchedBy), /w53-persons-resolve/);
  }
});
