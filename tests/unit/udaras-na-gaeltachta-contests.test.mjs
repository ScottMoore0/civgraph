// The elections to Údarás na Gaeltachta (body udaras-na-gaeltachta, stream w68-udaras): six elections, 1979 to 2005,
// from A. J. Parker's tables, the returning officers' notices and the local newspapers of the time.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { isWinnersOnlyRecord, summarizeResult } from '@civgraph/core/election-domain.mjs';
import { contestStatementErrors } from '@civgraph/core/figure-sources.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { canonicalElectionTitle } from '../../scripts/lib/election-names.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = 'data/elections-source/data/elections/udaras-na-gaeltachta';
const json = (/** @type {string} */ file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));

/** S.I. No. 355 of 1979, reg. 4: the constituencies and seats of 1979 to 1994. @type {Record<string, number>} */
const THREE = { 'Gaeltacht Dhún na nGall': 2, 'Gaeltacht na Gaillimhe, Mhaigh Eo agus na Mí': 3, 'Gaeltacht Chiarraí, Chorcaí agus Phort Láirge': 2 };
/** S.I. No. 341 of 1999: those of 1999 and 2005. @type {Record<string, number>} */
const SEVEN = { 'Gaeltacht Dhún na nGall': 4, 'Gaeltacht Mhaigh Eo': 2, 'Gaeltacht na Gaillimhe': 6, 'Gaeltacht na Mí': 1, 'Gaeltacht Chiarraí': 2, 'Gaeltacht Chorcaí': 1, 'Gaeltacht Phort Láirge': 1 };
/** @type {Record<string, Record<string, number>>} */
const SEATS = { '1979-12-12': THREE, '1984-10-17': THREE, '1989-06-15': THREE, '1994-06-09': THREE, '1999-12-04': SEVEN, '2005-04-02': SEVEN };
const docs = readdirSync(path.join(ROOT, DIR)).flatMap((date) => readdirSync(path.join(ROOT, DIR, date)).map((file) => json(`${DIR}/${date}/${file}`)));
const at = (/** @type {any} */ doc) => `${doc.date} ${doc.constituency}`;

test('six elections, each in the constituencies the law gives, and the index names the same contests', () => {
  const want = Object.entries(SEATS).flatMap(([date, seats]) => Object.keys(seats).map((name) => `${date} ${name}`)).sort();
  assert.deepEqual(docs.map(at).sort(), want);
  /** @type {{ slug: string, dates: { date: string, constituencies: string[] }[] }} */
  const body = json('data/elections-source/data/elections_index.json').bodies.find((/** @type {{ slug: string }} */ b) => b.slug === 'udaras-na-gaeltachta');
  assert.deepEqual(body.dates.flatMap((d) => d.constituencies.map((c) => `${d.date} ${c}`)).sort(), want);
});

test('every seat is filled, every figure names its source, and every party is one the site knows', () => {
  const parties = createPartyResolver(/** @type {any} */ (loadRegistry('parties', { root: ROOT })));
  for (const doc of docs) {
    assert.deepEqual(contestStatementErrors(doc), [], at(doc));
    const r = summarizeResult(doc, doc.constituency);
    assert.equal(r.seatsTotal, SEATS[doc.date][doc.constituency], at(doc));
    assert.equal(r.seatsWon, r.seatsTotal, at(doc));
    for (const c of r.candidates) if (c.party) assert.ok(parties.resolve(c.party).name, `${at(doc)}: ${c.party}`);
  }
});

test('the first preferences add up to the valid poll, the polls to the total, and the quota is the regulations\' own', () => {
  for (const doc of docs) {
    const r = summarizeResult(doc, doc.constituency);
    const votes = r.candidates.map((c) => c.firstPrefs);
    if (r.validPoll && !votes.includes(null)) assert.equal(votes.reduce((sum, n) => sum + Number(n), 0), r.validPoll, at(doc));
    if (r.validPoll && r.spoiled && r.totalPoll) assert.equal(r.validPoll + r.spoiled, r.totalPoll, at(doc));
    if (r.validPoll && r.quota) assert.equal(r.quota, Math.floor(r.validPoll / (r.seatsTotal + 1)) + 1, at(doc));
  }
});

test('an election is titled as the body\'s own, and a list of the elected says so', () => {
  assert.equal(canonicalElectionTitle({ body: 'Údarás na Gaeltachta', bodySlug: 'udaras-na-gaeltachta', date: '1979-12-12', constituencies: Object.keys(THREE) }), '1979 Údarás na Gaeltachta election');
  for (const doc of docs) {
    const r = summarizeResult(doc, doc.constituency);
    if (isWinnersOnlyRecord(r)) assert.ok(r.candidates.every((c) => c.elected), at(doc));
  }
});

test('people: every candidacy has a declared key, once', () => {
  const rows = readFileSync(path.join(ROOT, 'data/elections/persons/label-blanked-identity-keys.csv'), 'utf8').split('\n').filter((l) => l.startsWith('udaras-na-gaeltachta__'));
  const people = docs.flatMap((doc) => summarizeResult(doc, doc.constituency).candidates.map((c) => c.name));
  assert.equal(rows.length, people.length);
});
