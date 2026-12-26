// Sixty-six parties of Dáil candidates, 1954 to 1997, as the official results volumes print them (stream
// w68-party-labels; owner's approval of 26 Dec 2026): 59 on the volume alone, and seven of 1954 to 1961 with an
// independent source as well. The other six of 1954 to 1961 wait for one and are left as they were.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BATCH = 'w68-party-labels-2026-12-26';
const resolver = createPartyResolver(loadRegistry('parties'));

/** The label shown, what the volume prints, and election, constituency, candidate and first preferences. @type {Array<[string, string, string[]]>} */
const LABELS = [
  ['Independent Labour', 'Ind. Lab.', [
    '1954-05-18 carlow-kilkenny William Nolan 2248',
    '1954-05-18 donegal-east John J Nugent 700',
    '1961-10-04 dublin-county Seán Dunne 3711',
  ]],
  ['Independent Farmer', 'Ind. Far.', [
    "1954-05-18 cavan Patrick O'Reilly 3597",
    '1954-05-18 cork-north William Biggane 3232',
    '1954-05-18 monaghan James Haslett 4685',
    '1957-03-05 cork-south Patrick Dineen 4712',
    '1957-03-05 cork-west Florence Wycherley 4666',
    '1957-03-05 kerry-north Patrick Finucane 4562',
    '1957-03-05 monaghan Robert Houston 3594',
    '1961-10-04 kerry-north Patrick Finucane 5827',
  ]],
  ['Irish Workers\' League', 'I.W.L.', [
    "1954-05-18 dublin-south-west Michael O'Riordan 375",
  ]],
  ['Cine Gael', 'C.G.', [
    '1954-05-18 dublin-south-west Myles Heffernan 245',
  ]],
  ['Clann na Talmhan', 'C.-T.', [
    '1954-05-18 kerry-north Patrick Finucane 5326',
  ]],
  ['Young Ireland', 'Y.I.', [
    '1954-05-18 meath Matthew Cullen 155',
  ]],
  ['Independent Republican', 'Ind. Rep.', [
    '1957-03-05 donegal-east Frank Morris 3216',
    '1957-03-05 limerick-west Martin Ward 514',
    '1957-03-05 roscommon Jack McQuillan 4075',
    '1961-10-04 dublin-south-west Joseph Christle 1814',
  ]],
  ['Independent Unemployed Worker', 'Ind. U.W.', [
    '1957-03-05 dublin-south-central John Murphy 3036',
  ]],
  ['Christian Democrat', 'C.D.', [
    '1961-10-04 dublin-north-east Seán Loftus 1132',
  ]],
  ['Irish Workers\' League', 'W.L.', [
    "1961-10-04 dublin-south-central Michael O'Riordan 277",
  ]],
  ['National Progressive Democrat', 'N.P.D.', [
    '1961-10-04 dublin-south-east Noel C Browne 4717',
    '1961-10-04 roscommon Jack McQuillan 5289',
  ]],
  ['Irish Republican Socialist Party', 'I.R.S.P.', [
    '1976-06-10 dublin-south-west Ite Ni Chionnaith 287',
    '1977-06-16 wicklow Seamus Costello 955',
    '1982-02-18 clare Brigid Makowski 232',
    '1982-02-18 cork-north-central James Lane 542',
    "1982-02-18 dublin-west Anthony O'Hara 800",
    '1982-02-18 dn-laoghaire Marion Kennedy 225',
    '1982-02-18 dn-laoghaire Osgur Breathnach 574',
    '1982-02-18 limerick-east John Gilligan 343',
    '1982-11-24 cork-south-central James Lane 398',
  ]],
  ['Communist Party of Ireland', 'C.P.I.', [
    '1977-06-16 dublin-artane Gerard McIntyre 227',
    '1977-06-16 dublin-ballyfermot John Montgomery 317',
    '1981-06-11 dublin-north-central John Curley 156',
    '1981-06-11 dublin-west John Montgomery 202',
    '1982-02-18 dublin-north-central John Curley 240',
    '1982-02-18 dublin-west John Montgomery 222',
    '1982-11-24 dublin-west John Montgomery 259',
    '1987-02-17 cork-north-central Noel Murphy 182',
    '1987-02-17 dublin-south-central Deirdre Buggle 186',
    '1987-02-17 dublin-south-central Michael Wall 102',
    '1987-02-17 dublin-west Jean Roche 72',
    '1987-02-17 dublin-west John Montgomery 183',
    '1989-06-15 cork-north-central Noel Murphy 133',
    '1989-06-15 dublin-west John Montgomery 209',
  ]],
  ['Socialist Party of Ireland', 'S.P.', [
    '1981-06-11 dublin-north-west Eamonn Farrell 236',
    "1981-06-11 dublin-south Denis O'Connor 335",
  ]],
  ['Workers\' Party', 'W.P.', [
    '1982-05-25 dublin-west Tomas MacGiolla 6357',
  ]],
  ['Green Alliance/Comhaontas Glas', 'G.A.', [
    '1987-02-17 dublin-north-west Alison Larkin 504',
    "1987-02-17 dublin-west Bridin O'Connor 587",
    '1987-02-17 dn-laoghaire Ann McGoldrick 929',
    '1987-02-17 kerry-south Marcus Counihan 708',
    "1987-02-17 limerick-east Declan O'Lehane 241",
    '1987-02-17 wicklow Liam de Siuin 658',
  ]],
  ['Christian Centrist Party', 'C.C.P.', [
    '1992-11-25 cork-north-central Gerry Duffy 447',
    '1992-11-25 donegal-north-east Patrick Doherty 487',
    '1992-11-25 dublin-north-west Joe MacDonough 741',
    '1992-11-25 wicklow John Hartnett 906',
  ]],
  ['Natural Law Party', 'N.L.P.', [
    '1994-11-10 cork-south-central Brian McEnery 219',
  ]],
  ['South Kerry Independent Alliance', 'S.K.I.A.', [
    '1997-06-06 kerry-south Michael Gleeson 1388',
  ]],
];
/** The party each label is counted under, where it is not the label's own address. @type {Record<string, string>} */
const PARTY = {
  'Irish Republican Socialist Party': 'irsp', 'Green Alliance/Comhaontas Glas': 'green', 'Christian Centrist Party': 'comhar-criostai-christian-solidarity',
  'Natural Law Party': 'natural-law', "Irish Workers' League": 'irish-workers-party',
};
/** @typedef {{ name: string, party: string, votes: number, printed: string, auto: unknown }} Row */

/** The candidates of a contest with the corrections laid on. @param {string} at @returns {Row[]} */
function rowsOf(at) {
  const full = path.join(ROOT, 'data/elections-source/data/elections/dail-eireann', `${at.replace(' ', '/')}.json`);
  const raw = /** @type {any} */ (applySourceCheckedFixes(full, JSON.parse(readFileSync(full, 'utf8'))));
  return (raw.Constituency?.countGroup || raw.candidates).map((/** @type {any} */ r) => ({
    name: String(r.candidateName || r.name).trim(), party: r.party ?? r.Party_Name, votes: Number(r.first_pref ?? r.Candidate_First_Pref_Votes), printed: r.Party_As_Printed, auto: r.Auto_Returned_Ceann_Comhairle,
  }));
}
/** @param {string} at @param {string} name @param {number} votes */
const find = (at, name, votes) => rowsOf(at).filter((r) => r.name === name && r.votes === votes);

test('each candidate stands under the party the volume prints, counted under that party\'s record', () => {
  let n = 0;
  for (const [label, printed, list] of LABELS) {
    for (const entry of list) {
      const [, at = '', name = '', votes = ''] = /^(\S+ \S+) (.+) (\d+)$/.exec(entry) || [];
      const mine = find(at, name, Number(votes));
      assert.equal(mine.length, 1, entry);
      assert.deepEqual([mine[0]?.party, mine[0]?.printed], [label, printed], entry);
      const id = resolver.resolve(label, { body: 'dail-eireann', date: at.slice(0, 10) }).id;
      assert.equal(id, PARTY[label] ?? label.toLowerCase().replace(/'/g, '-').replace(/[^a-z]+/g, '-'), entry);
      n += 1;
    }
  }
  assert.equal(n, 62); // 55 on the volume alone, and 7 with another source; Patrick Hogan's four are below
});

test('Patrick Hogan, Clare, is Labour in the four elections he was returned as Ceann Comhairle, still without a vote', () => {
  for (const date of ['1954-05-18', '1957-03-05', '1961-10-04', '1965-04-07']) {
    const full = path.join(ROOT, 'data/elections-source/data/elections/dail-eireann', date, 'clare.json');
    const raw = /** @type {any} */ (applySourceCheckedFixes(full, JSON.parse(readFileSync(full, 'utf8'))));
    const hogan = (raw.Constituency?.countGroup || raw.candidates).filter((/** @type {any} */ r) => (r.candidateName || r.name) === 'Patrick Hogan');
    assert.equal(hogan.length, 1, date);
    assert.deepEqual([hogan[0].Party_Name, hogan[0].Party_As_Printed, hogan[0].party ?? 'Ceann Comhairle (Speaker)'], ['Irish Labour', 'Lab.', 'Ceann Comhairle (Speaker)'], date);
  }
});

test('the ones beside them are as they were: the namesakes, Merrigan in 1977, and the six still waiting for a second source', () => {
  const party = (/** @type {string} */ at, /** @type {string} */ name, /** @type {number} */ votes) => find(at, name, votes).map((r) => resolver.resolve(r.party).id);
  assert.deepEqual(party('1954-05-18 cavan', "Patrick O'Reilly", 4280), ['fine-gael']);
  assert.deepEqual(party('1982-02-18 kerry-north', 'Denis Foley', 5646), ['fianna-fail']);
  assert.deepEqual(party('1982-02-18 kerry-north', 'Denis Foley', 1218), ['independent']);
  const merrigan = rowsOf('1977-06-16 dublin-finglas').filter((r) => /Merrigan/.test(r.name));
  assert.deepEqual(merrigan.map((r) => resolver.resolve(r.party).id), ['independent']);
  for (const [at, name, votes] of /** @type {Array<[string, string, number]>} */ ([
    ['1954-05-18 dublin-north-east', 'Seamus Murphy', 1430], ['1954-05-18 dublin-north-east', 'Thomas Healy', 502], ['1954-05-18 dublin-south-central', 'Eamonn Halpin', 380],
    ['1957-03-05 dublin-north-east', 'Michael Dempsey', 1822], ['1957-03-05 dublin-south-east', 'Patrick Bermingham', 1291], ['1961-10-04 carlow-kilkenny', 'Kathleen Brady', 1484],
  ])) assert.deepEqual(party(at, name, votes), ['independent'], name);
});

test('the later Socialist Party and Larkin\'s Irish Worker League stay apart from their namesakes', () => {
  const at = (/** @type {string} */ label, /** @type {string} */ date) => resolver.resolve(label, { body: 'dail-eireann', date }).id;
  assert.notEqual(at('Socialist Party of Ireland', '1981-06-11'), at('Socialist Party', '1997-06-06'));
  assert.equal(at("Irish Workers' League", '1927-09-15'), 'irish-worker-league');
  assert.equal(at("Irish Workers' League", '1954-05-18'), 'irish-workers-party');
});

test('every correction cites the official volume, and each of the seven another source too', () => {
  const records = JSON.parse(readFileSync(path.join(ROOT, 'data/elections/corrections/source-checked-fixes.json'), 'utf8')).records
    .filter((/** @type {any} */ r) => [r.batch, ...(r.alsoBatches || [])].includes(BATCH));
  assert.equal(records.length, 60);
  for (const r of records) {
    const cited = [r.source, ...(r.additionalSources || [])];
    assert.ok(cited.some((c) => /^https:\/\/opac\.oireachtas\.ie\//.test(c.url || '')), r.sourceFile);
    for (const [figure, n] of Object.entries(r.figureSources || {})) assert.ok(cited[Number(n) - 1], `${r.sourceFile} ${figure}`);
  }
  const second = ['Matthew Cullen', 'Myles Heffernan', "Michael O'Riordan", 'Seán Loftus', 'Noel C Browne', 'Jack McQuillan'];
  const shown = records.flatMap((/** @type {any} */ r) => Object.entries(r.figureSources || {})
    .filter(([figure, n]) => second.includes(figure.replace('party@', '')) && !/opac\.oireachtas/.test([r.source, ...(r.additionalSources || [])][Number(n) - 1]?.url || '') && /19(54|61)-/.test(r.sourceFile)));
  assert.equal(shown.length, 7);
});
