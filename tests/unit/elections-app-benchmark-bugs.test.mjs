// The Elections benchmark bugs of 6 Dec 2026 (w47-elections-bugs), one test a fix that could come back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { electionTurnout, paperIsOneVote } from '@civgraph/core/turnout.mjs';
import { lookupHtml } from '@civgraph/core/place-lookup.mjs';
import { partyColour } from '@civgraph/core/election-domain.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { resultsInPapers } from '../../scripts/build/election-manifest/paper-values.mjs';
import { countSheet, quotaProgress } from '../../site/apps/elections/lib/count.js';
import { ELECTION_TURNOUT_TEXT, electionTurnoutText, separatePolls } from '../../site/apps/elections/lib/election-turnout.js';
import { buildSearchIndex } from '../../site/apps/elections/lib/search.js';
import { wholeCountryVotes } from '../../site/apps/elections/lib/notional.js';
import { readerNames } from '../../site/apps/elections/lib/api.js';
import { pivotSql, stateFromQuery } from '../../site/apps/elections/lib/pivot.js';
import { partyColours } from '../../site/apps/elections/views/election.js';
import { contestNames } from '@civgraph/registries/browser/election-type-names.mjs';
import { slugify } from '@civgraph/core/format.js';

/** @template T @param {unknown} v @returns {T} */
const as = (v) => /** @type {T} */ (v);

test('1: a contest row finds its party colour by the label as printed', () => {
  const of = partyColours([{ party: 'Democratic Unionist Party', labels: ['DUP'], colour: '#d46a4c' }]);
  assert.equal(of.get('DUP'), '#d46a4c');
  assert.equal(of.get('Democratic Unionist Party'), '#d46a4c');
});

test('2: a Seanad panel\'s papers count once, and panels and universities give no party share', () => {
  const registry = loadRegistry('election-types');
  const panel = { constituency: 'Labour Panel', votingSystem: 'stv-gregory', validPoll: 1123000, candidates: [{ firstPrefs: 1123000 }] };
  const university = { constituency: 'University of Dublin', votingSystem: 'stv-hare', validPoll: 14237, candidates: [{ firstPrefs: 14237 }] };
  const both = resultsInPapers(as([panel, university]), 'seanad-eireann', registry);
  assert.equal(both?.validPoll, 1123 + 14237);
  assert.equal(both?.mixed, true);
  assert.equal(resultsInPapers(as([panel]), 'seanad-eireann', registry)?.mixed, false);
  assert.equal(resultsInPapers(as([university]), 'dail-eireann', registry), null);
  // A poll that is not whole thousands was printed as votes: the by-election of 2014 was totalled as 0.193.
  assert.equal(resultsInPapers(as([{ ...panel, votingSystem: 'stv-gregory', validPoll: 193, candidates: [{ firstPrefs: 87 }] }]), 'seanad-eireann', registry), null);
  assert.deepEqual(separatePolls('seanad-eireann', as([panel, university]), (r) => r.validPoll ?? null), { panels: 1123000, others: 14237 });
  assert.equal(separatePolls('dail-eireann', as([university]), (r) => r.validPoll ?? null), null);
});

test('2: every Seanad general election on file has its seven contests', () => {
  const index = JSON.parse(readFileSync(new URL('../../data/elections-source/data/elections_index.json', import.meta.url), 'utf8'));
  const dates = index.bodies.find((/** @type {{ slug: string }} */ b) => b.slug === 'seanad-eireann').dates;
  for (const date of ['2002-09-12', '2016-04-25']) assert.equal(dates.find((/** @type {{ date: string }} */ d) => d.date === date).constituencies.length, 7, date);
});

test('3: only a system that transfers votes carries the non-transferable note', () => {
  const rows = [{ name: 'A', firstPrefs: 10, elected: 1 }, { name: 'B', firstPrefs: 5 }];
  assert.equal(countSheet(rows, { bodySlug: 'house-of-commons-of-the-united-kingdom', votingSystem: 'fptp' }).ntNote, null);
  assert.equal(countSheet(rows, { bodySlug: 'northern-ireland-assembly', votingSystem: 'stv-gregory' }).ntNote, 'ni');
});

test('4: two presidential elections are one area, whatever map they were counted on', () => {
  const e = (/** @type {string} */ name, /** @type {unknown} */ areaResults) => ({ bodySlug: 'b', areaResults, resultEntries: [{ resultName: name, resultKind: 'constituency-result' }] });
  assert.equal(wholeCountryVotes(e('Ireland', { areas: 43 }), e('Ireland', undefined)), true);
  assert.equal(wholeCountryVotes(e('Whole town', undefined), e('Whole town', undefined)), false);
});

test('6: a name that electoral areas carry gives a choice, areas first', () => {
  const html = lookupHtml({
    schemaVersion: 1, query: 'Galway', place: null, contests: [],
    areas: [{ slug: 'galway', name: 'Galway', contests: 20, bodies: 2, body: 'x', firstYear: 1801, lastYear: 1933 }],
    matches: [{ id: 'tl-1', name: 'Galway', kind: 'townland', county: 'Limerick', ed: '', district: '' }],
  });
  assert.ok(html.indexOf('/elections/area/galway/') > 0 && html.indexOf('/elections/area/galway/') < html.indexOf('/elections/lookup/?place=tl-1'));
});

test('7: the search lists only parties somebody stood for', () => {
  const card = (/** @type {string} */ title, /** @type {number} */ stood) => ({ slug: slugify(title), title, colour: '', totals: { stood } });
  assert.deepEqual(buildSearchIndex({ parties: as([card('District Electoral Area Ballymena North', 0), card('DUP', 9)]) }).parties.map((p) => p.title), ['DUP']);
});

test('10: no progress to the quota from first preferences when a member was elected on later counts', () => {
  const rows = [{ name: 'A', firstPrefs: 35, elected: 1, electedAt: 4 }, { name: 'B', firstPrefs: 120, elected: 1, electedAt: 1 }, { name: 'C', firstPrefs: 20 }];
  assert.deepEqual(quotaProgress(countSheet(rows, { quota: 100, votingSystem: 'stv-hare' })), []);
  assert.equal(quotaProgress(countSheet(rows.slice(1), { quota: 100, votingSystem: 'stv-hare' })).length, 2);
});

test('11: a name gains its hyphen or accent, and its address stays the same', () => {
  assert.deepEqual(readerNames({ constituency: 'Carlow Kilkenny', slug: 'carlow-kilkenny', title: '2009 Dublin South Central by-election' }),
    { constituency: 'Carlow-Kilkenny', slug: 'carlow-kilkenny', title: '2009 Dublin South-Central by-election' });
  // Record names that are wrong, not only unhyphenated (the registry's note).
  const corrected = new Set(['Cork(2)', 'National Univeristy', 'Connaught Ulster', 'Cappaghmore Kilmallock', 'Carrickmacross Castleblaney', 'Clare Galway South', 'Kerry North Limerick West', 'Roscommon Leitrim South', 'Sligo Leitrim North']);
  for (const [from, to] of Object.entries(contestNames)) if (!corrected.has(from)) assert.equal(slugify(to), slugify(from), from);
  assert.deepEqual(readerNames({ constituency: 'Cork(2)', slug: 'cork-2', title: 'Cork(2) – 1918 UK general election' }), { constituency: 'Cork City', slug: 'cork-2', title: 'Cork City – 1918 UK general election' });
  // The pivot table names its areas so too; its filters still read the stored name.
  assert.match(pivotSql({ ...stateFromQuery(new URLSearchParams()), rows: 'area' }), /WHEN 'Carlow Kilkenny' THEN 'Carlow-Kilkenny'/);
});

test('12: Solidarity-PBP and 100% Redress have a colour by the names the records give them', () => {
  assert.equal(partyColour('Solidarity–People Before Profit'), '#8e2420');
  assert.equal(partyColour('100% Redress'), '#f90606');
});

test('14: a party chip in a fold-out\'s heading is not made a link', () => {
  assert.match(readFileSync(new URL('../../site/apps/elections/lib/party-links.js', import.meta.url), 'utf8'), /closest\('a, summary'\)/);
});

test('turnout: the votes over the electorate, only where every polled contest has both, on one basis', () => {
  const c = (/** @type {object} */ o) => ({ oneVote: true, ...o });
  assert.deepEqual(electionTurnout([c({ electorate: 100, totalPoll: 60, validPoll: 58 }), c({ electorate: 300, totalPoll: 120, validPoll: 119 })]).overall,
    { pct: 45, basis: 'total-poll', votes: 180, electorate: 400 });
  // One contest without a total poll: the valid poll for all, never a mixture.
  assert.deepEqual(electionTurnout([c({ electorate: 100, totalPoll: 60, validPoll: 58 }), c({ electorate: 100, validPoll: 40 })]).overall,
    { pct: 49, basis: 'valid-poll', votes: 98, electorate: 200 });
  assert.deepEqual(electionTurnout([c({ electorate: 100, totalPoll: 60 }), c({ validPoll: 40 })]), { overall: null, with: 1, of: 2 });
  // Several votes a paper: the votes are not a count of papers, nor is a "total poll" as large.
  assert.equal(electionTurnout([{ oneVote: false, electorate: 1000, validPoll: 900 }]).overall, null);
  assert.equal(electionTurnout([{ oneVote: false, electorate: 1000, totalPoll: 900, validPoll: 900 }]).overall, null);
  assert.equal(electionTurnout([{ oneVote: false, electorate: 1000, totalPoll: 500, validPoll: 900 }]).overall?.pct, 50);
  assert.equal(electionTurnout([]).overall, null);
  assert.equal(paperIsOneVote({ seats: 5, votingSystem: 'party-list-dhondt' }, []), true);
});

test('turnout: the header says the basis, leaves out unopposed seats and the Forum\'s repeated pool, and gives none for the Seanad', () => {
  const row = (/** @type {object} */ o) => ({ constituency: 'A', candidateCount: 5, seatsTotal: 1, ...o });
  const text = (/** @type {object} */ d, /** @type {object[]} */ rows) => electionTurnoutText(as({ bodySlug: 'x', votingSystem: 'fptp', ...d }), as(rows)).join(' · ');
  assert.equal(text({}, [row({ electorate: 1000, totalPoll: 600, validPoll: 590 }), row({ candidateCount: 1 })]),
    '60.0%: 600 votes cast, spoilt papers included, of an electorate of 1,000 · 1 of 2 contests went to a poll; only those are counted');
  const pool = { votingSystem: 'party-list-dhondt', resultEntries: [{ resultName: 'Regional List', resultKind: 'regional-list' }] };
  assert.match(text(pool, [row({ electorate: 1000, totalPoll: 600, validPoll: 590 }), row({ featureName: 'Regional List', electorate: 1000, totalPoll: 600, validPoll: 590 })]), /^60\.0%: 600 votes/);
  assert.match(text({ bodySlug: 'seanad-eireann' }, [row({ constituency: 'Labour Panel', validPoll: 1000 }), row({ electorate: 1000, totalPoll: 300, validPoll: 290 })]), /^no overall figure: the panels/);
  assert.match(text({}, [row({ electorate: 1000, totalPoll: 600, validPoll: 590 }), row({ validPoll: 50 })]), /on file for 1 of the 2 contests/);
});

test('the new words are keyed for translation', () => {
  const strings = readFileSync(new URL('../../data/i18n/strings/elections.txt', import.meta.url), 'utf8');
  for (const v of Object.values(ELECTION_TURNOUT_TEXT)) assert.ok(strings.includes(` ${v} ¦`), v);
});
