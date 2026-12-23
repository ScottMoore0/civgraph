// Elections held as party totals only (packages/core/src/party-totals.mjs; owner, 22 Dec 2026,
// w62-1901-cork): the Cork Corporation's polls of 1929-1967, the counting rule they come under, and
// the Browse records they make.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';
import { countedElections } from '@civgraph/map/ni-local-groups.mjs';
import { electionTypeCounts } from '@civgraph/core/election-type-counts.mjs';
import {
  PARTY_TOTALS_BODIES, countedPartyTotalsRounds, isPartyTotalsKey, partyTotalsErrors, partyTotalsFile, partyTotalsRecords, partyTotalsSummary,
} from '@civgraph/core/party-totals.mjs';

const ROOT = new URL('../../', import.meta.url);
const read = (/** @type {string} */ rel) => JSON.parse(readFileSync(new URL(rel, ROOT), 'utf8'));
const doc = read(partyTotalsFile('cork-corporation'));
const resolver = createPartyResolver(/** @type {any} */ (loadRegistry('parties')));
const ELECTIONS = new URL('data/elections-source/data/elections/', ROOT);
/** Every election Civgraph holds a file for, by key (body__date). */
const bundleKeys = new Set(readdirSync(ELECTIONS).flatMap((body) => (existsSync(new URL(`${body}/`, ELECTIONS))
  ? readdirSync(new URL(`${body}/`, ELECTIONS)).filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d)).map((d) => `${body}__${d}`) : [])));
const deps = { resolve: resolver.resolve, isRegistered: (/** @type {string} */ id) => resolver.nameOf(id) !== null, bundleKeys };

test('every body with a party-totals file is listed, and every listed body has one', () => {
  const files = readdirSync(new URL('data/elections/party-totals/', ROOT)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  assert.deepEqual(files.sort(), [...PARTY_TOTALS_BODIES].sort());
});

test('the Cork file is right: sums as printed or listed, seats, labels, dates by two sources or probable', () => {
  assert.deepEqual(partyTotalsErrors(doc, deps), []);
  assert.equal(doc.rounds.length, 14);
  // The seven polls whose party first preferences do not add to the printed valid poll, both figures listed.
  assert.deepEqual(doc.rounds.filter((r) => r.exceptions).map((r) => [r.date.slice(0, 4), r.validPoll, r.exceptions[0].partySum]), [
    ['1934', 16185, 15962], ['1935', 21472, 21099], ['1936', 21607, 21385], ['1942', 22638, 22217], ['1945', 28262, 26688],
    ['1950', 24309, 23900], ['1955', 24637, 24753], ['1960', 22024, 22002], ['1967', 43391, 43195],
  ]);
  // Three polling days rest on one newspaper house; the source's own dates are kept beside them.
  assert.deepEqual(doc.rounds.filter((r) => r.dateStatus === 'probable').map((r) => [r.date, r.dateInSource?.date]),
    [['1930-06-26', '1930-06-28'], ['1931-06-23', '1931-06-25'], ['1936-06-24', '1936-06-26']]);
});

test('the checks catch what they are for', () => {
  const one = structuredClone(doc);
  one.rounds[0].partyTotals[0].elected += 1;
  one.rounds[1].partyTotals[0].firstPreferences += 5;
  one.rounds[2].dateStatus = 'settled';
  one.rounds[2].dateSources = ['iex-1931-06-24'];
  one.rounds[3].partyTotals[0].partyId = 'fine-gael';
  delete one.rounds[4].partyTotals.find((/** @type {{ localGroup?: boolean }} */ r) => r.localGroup).localGroup;
  one.rounds[8].sameDayRound = 'ireland-local__1942-08-20';
  const errors = partyTotalsErrors(one, deps).join('\n');
  assert.match(errors, /1929-03-20: 22 seats won, 21 seats/);
  assert.match(errors, /1930-06-26: first preferences add to 8935, the valid poll is 8930/);
  assert.match(errors, /1931-06-23: a settled date needs two sources/);
  assert.match(errors, /1932-06-29 Fianna Fáil: the resolver gives fianna-fail, the file fine-gael/);
  assert.match(errors, /1933-06-27 .*: neither a party id nor a local group/);
  assert.match(errors, /1942-08-19: sameDayRound ireland-local__1942-08-20 has no election file/);
});

test('the counting rule: a poll on a day of its own is one election; one on an Irish local elections day is counted with that day', () => {
  const counted = countedPartyTotalsRounds(doc);
  assert.deepEqual(counted.map((r) => r.date), ['1929-03-20', '1930-06-26', '1931-06-23', '1932-06-29', '1933-06-27', '1934-06-27', '1935-06-26', '1936-06-24']);
  for (const round of doc.rounds.filter((/** @type {{ sameDayRound?: string }} */ r) => r.sameDayRound)) assert.ok(bundleKeys.has(round.sameDayRound), round.key);
  // With the files: eight more elections, all general; nothing else counted twice.
  const heads = [...bundleKeys].map((key) => ({ key, bodySlug: key.split('__')[0], date: key.split('__')[1], kind: 'general', contestType: 'election' }));
  assert.equal(countedElections([...heads, ...counted]).length - countedElections(heads).length, 8);
  assert.equal(electionTypeCounts(countedElections(counted)).generalElections, 8);
});

test('the elections index rows count the same way: a row countedWith a round is that round', () => {
  // The Elections app's index lists all 14 polls (queries/elections.js PARTY_TOTALS_COLS), each
  // marked countedWith its same-day round or null; its home figure must agree with the site's.
  const heads = [...bundleKeys].map((key) => ({ key, bodySlug: key.split('__')[0], date: key.split('__')[1], kind: 'general', contestType: 'election' }));
  const rows = doc.rounds.map((/** @type {{ key: string, date: string, sameDayRound?: string }} */ r) => ({ key: r.key, bodySlug: 'cork-corporation', date: r.date, kind: 'general', contestType: 'election', countedWith: r.sameDayRound || null }));
  assert.equal(rows.length, 14);
  assert.equal(countedElections([...heads, ...rows]).length, countedElections([...heads, ...countedPartyTotalsRounds(doc)]).length);
});

test('a key or slug of a party-totals body is known as one', () => {
  assert.equal(isPartyTotalsKey('cork-corporation__1929-03-20'), true);
  assert.equal(isPartyTotalsKey('cork-corporation-1929-03-20'), true);
  assert.equal(isPartyTotalsKey('ireland-local__1942-08-19'), false);
  assert.equal(isPartyTotalsKey('cork-county-council-1934-06-26'), false);
});

test('the party rows: merged names for registry parties, labels as printed, shares of the parties\' votes', () => {
  const round = doc.rounds.find((/** @type {{ date: string }} */ r) => r.date === '1929-03-20');
  const rows = partyTotalsSummary(round, 'cork-corporation', { resolve: resolver.resolve, colourOf: (id) => (id === 'fianna-fail' ? '#66bb66' : '') });
  assert.deepEqual(rows.map((r) => [r.party, r.labels[0], r.seats, r.stood, r.votes, r.share, !!r.localGroup]), [
    ['Independent', 'Independents', 7, 16, 3667, 26.2, false],
    ['Business', 'Business', 6, 10, 3109, 22.2, true],
    ['Fianna Fáil', 'Fianna Fáil', 3, 9, 2393, 17.1, false],
    ['Cumann na nGaedheal', 'Cumann na nGaedheal', 3, 11, 2297, 16.4, false],
    ['Irish Labour', 'Labour', 2, 21, 2329, 16.7, false],
    ['Town Tenants', 'Town Tenants', 0, 1, 186, 1.3, true],
  ]);
  assert.equal(rows.find((r) => r.party === 'Fianna Fáil')?.colour, '#66bb66');
  assert.equal(rows.find((r) => r.party === 'Business')?.colour, '');
});

test('the Browse records: one an election, no contests, the round before and after, the sources', () => {
  const records = partyTotalsRecords(doc, {
    resolve: resolver.resolve, colourOf: () => '',
    title: (year) => `${year} Cork Corporation election`, subtitle: (seats) => `${seats} seats`, description: (year) => `${year}`,
  });
  assert.equal(records.length, 14);
  const first = /** @type {any} */ (records[0]);
  assert.equal(first.key, 'cork-corporation__1929-03-20');
  assert.equal(first.partyTotalsOnly, true);
  assert.equal(first.resultEntryCount, 0);
  assert.deepEqual(first.constituencies, []);
  assert.equal(first.previousKey, undefined);
  assert.equal(first.nextKey, 'cork-corporation__1930-06-26');
  assert.deepEqual(first.totals, { seats: 21, validPoll: 13981 });
  assert.match(first.references[0].label, /Journal of the Cork Historical and Archaeological Society, vol. 78/);
  const y1942 = /** @type {any} */ (records.find((r) => r.date === '1942-08-19'));
  assert.equal(y1942.partyTotals.sameDayRound, 'ireland-local__1942-08-19');
  assert.equal(y1942.partyTotals.dateInSource, '1942-06');
  assert.deepEqual(y1942.partyTotals.department, { electorate: 46620, poll: 22218 });
  // The same-day round is linked by its note, not listed as a source.
  assert.ok(!y1942.references.some((/** @type {{ label: string }} */ r) => /sameDayRound|same day/.test(r.label)));
});
