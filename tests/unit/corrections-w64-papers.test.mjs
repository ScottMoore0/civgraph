// The party labels the academic papers of stage 6 showed to be wrong (stream w64-papers; owner
// approval of 23 Dec 2026), each corrected on a second source. The National League's candidates,
// votes and seats of 1927 come out at Gallagher's figures, contest by contest.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';
import { applyBallotDescriptions, applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';
import { createPartyLabelInterpreter } from '../../scripts/lib/party-label-interpretations.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ELECTIONS = 'data/elections-source/data/elections/';
const json = (/** @type {string} */ file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const interpreter = createPartyLabelInterpreter(json('data/elections/party-label-interpretations.json'));
const resolver = createPartyResolver(loadRegistry('parties'));

/** The candidates of a contest as the build reads it. @param {string} file */
function rowsOf(file) {
  const full = path.join(ROOT, ELECTIONS, `${file}.json`);
  const [body = '', date = ''] = file.split('/');
  const raw = /** @type {any} */ (applyBallotDescriptions(full, interpreter.apply({ body, date }, applySourceCheckedFixes(full, JSON.parse(readFileSync(full, 'utf8'))))));
  return (raw.Constituency?.countGroup || raw.candidates || []).map((/** @type {any} */ r) => ({
    name: String(r.candidateName || r.name).trim(), party: r.Party_Name ?? r.party, votes: Number(r.first_pref ?? r.Candidate_First_Pref_Votes), printed: r.Party_As_Printed,
  }));
}
/** William Fallon (Meath, June 1927) has 3,419 in the import; the count table laid over it on the site has Gallagher's 3,420. */
const laterFigure = (/** @type {any} */ r) => (r.name === 'William Fallon' && r.votes === 3419 ? 3420 : r.votes);
const partyOf = (/** @type {any} */ r) => resolver.resolve(r.party)?.id;

test('the National League in 1927: Gallagher\'s candidates, votes and seats', () => {
  const gallagher = json('data/elections/gallagher-general-elections-1922-44.json').records;
  for (const [date, candidates, votes, seats] of /** @type {[string, number, number, number][]} */ ([['1927-06-09', 30, 83598, 8], ['1927-09-15', 6, 18990, 2]])) {
    const dir = path.join(ROOT, ELECTIONS, 'dail-eireann', date);
    const ours = readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('_'))
      .flatMap((f) => rowsOf(`dail-eireann/${date}/${f.slice(0, -5)}`)).filter((r) => partyOf(r) === 'national-league');
    const his = gallagher.filter((/** @type {any} */ r) => r.date === date).flatMap((/** @type {any} */ r) => r.candidates).filter((/** @type {any} */ c) => c.party === 'National League');
    assert.equal(ours.length, candidates, date);
    assert.equal(ours.reduce((n, r) => n + laterFigure(r), 0), votes, date);
    assert.deepEqual(ours.map(laterFigure).sort((a, b) => a - b), his.map((/** @type {any} */ c) => c.firstPreferences).sort((/** @type {number} */ a, /** @type {number} */ b) => a - b));
    assert.equal(his.filter((/** @type {any} */ c) => c.elected).length, seats, date);
  }
});

test('Labour in 1977: the 186,410 votes the official return prints, without Noel Browne', () => {
  const dir = path.join(ROOT, ELECTIONS, 'dail-eireann', '1977-06-16');
  const labour = readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('_'))
    .flatMap((f) => rowsOf(`dail-eireann/1977-06-16/${f.slice(0, -5)}`)).filter((r) => partyOf(r) === 'irish-labour');
  assert.equal(labour.reduce((n, r) => n + (r.votes || 0), 0), 186410);
  assert.ok(!labour.some((r) => /Browne/.test(r.name)));
});

test('Browne 1977, Herron 1982 and McGimpsey 2005 stand under the labels their official sheets support', () => {
  const find = (/** @type {string} */ file, /** @type {string} */ name) => rowsOf(file).find((/** @type {any} */ r) => r.name === name);
  assert.equal(partyOf(find('dail-eireann/1977-06-16/dublin-artane', 'Noel C Browne')), 'independent-labour');
  const herron = find('northern-ireland-assembly/1982-10-20/south-antrim', 'George Herron');
  assert.equal(partyOf(herron), 'independent-unionist');
  assert.equal(herron.printed, 'U.U.');
  assert.equal(partyOf(find('house-of-commons-of-the-united-kingdom/2005-05-05/belfast-west', 'Chris McGimpsey')), 'uup');
});

test('the Socialist Labour Party in June 1981: the seven candidates and 7,107 votes the official return prints', () => {
  const dir = path.join(ROOT, ELECTIONS, 'dail-eireann', '1981-06-11');
  const party = readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('_'))
    .flatMap((f) => rowsOf(`dail-eireann/1981-06-11/${f.slice(0, -5)}`)).filter((r) => partyOf(r) === 'socialist-labour-party');
  assert.equal(party.length, 7);
  assert.equal(party.reduce((n, r) => n + r.votes, 0), 7107);
  assert.ok(party.every((r) => r.printed === 'S.L.P.'));
});
