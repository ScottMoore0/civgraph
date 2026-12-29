/**
 * The screen comparison's own rules (scripts/check/screen/, npm run check:screen-results): that a
 * difference is seen where there is one, and none where the screen says the same in other words.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from '@civgraph/loader/paths.mjs';
import { compareCandidates, compareElection, compareFacts, compareParties, comparePartyChanges, sameAreaName, sameFigure } from '../../scripts/check/screen/compare.mjs';
import { knownDifferences } from '../../scripts/check/screen/known.mjs';
import { figure, tablesOf, textOf } from '../../scripts/check/screen/read-html.mjs';
import { appContestPage, browsePanel } from '../../scripts/check/screen/shown.mjs';

const person = (name, votes, elected, counts = [], more = {}) => ({ names: [name], party: 'A', votes, elected, excludedAt: null, counts: new Map(counts), ...more });
const contest = (candidates, more = {}) => ({
  places: 0, referendum: false, facts: { quota: 100 }, derived: {}, candidates,
  parties: [{ id: 'a', party: 'A', stood: candidates.length, elected: 1, votes: candidates.reduce((n, c) => n + c.votes, 0) }], ...more,
});
const shown = (candidates) => ({ candidates: candidates.map(([name, votes, elected, counts = []]) => ({ name, votes, elected, counts: new Map(counts) })), facts: {}, notes: [] });

test('candidates: another area\'s votes, a missing person, a wrong winner and a wrong count are each found', () => {
  const stored = contest([person('Áine Kelly', 150, true, [[1, 150], [2, 150], [3, 100]]), person('John Lee', 90, false, [[1, 90]], { excludedAt: 1 })]);
  const checks = (list) => compareCandidates(shown(list), stored).map((d) => d.check);
  assert.deepEqual(checks([['Aine Kelly', 150, true, [[2, 150], [3, 100]]], ['John Lee', 90, false, [[2, 0]]]]), []);
  assert.deepEqual(checks([['Aine Kelly', 151, true], ['John Lee', 90, false]]), ['votes']);
  assert.deepEqual(checks([['Aine Kelly', 150, false], ['John Lee', 90, false]]), ['elected']);
  assert.deepEqual(checks([['Aine Kelly', 150, true, [[2, 100]]], ['John Lee', 90, false]]), ['counts'], 'a surplus shown before it was given out');
  assert.deepEqual(checks([['Mary Roe', 150, true], ['John Lee', 90, false]]), ['candidate', 'candidate']);
});

test('repeated ballots: the rows under the candidates are not candidates, and every ballot is compared', () => {
  const page = (cell = '25', all = '51') => `<table class="cg-table cg-table--ballots el-sheet"><thead><tr><th>Candidate</th><th>Ballot 1</th><th>Ballot 2</th><th>Outcome</th></tr></thead><tbody>
    <tr class="cg-elected"><th scope="row">John O’Neill</th><td>30</td><td>26</td><td>Elected</td></tr>
    <tr><th scope="row">Patrick McCartan</th><td>29</td><td>${cell}</td><td>Not elected</td></tr>
    <tr><th scope="row">Robert Woods</th><td>–</td><td>not recorded</td><td>Not elected</td></tr>
    <tr class="cg-table__fact"><th scope="row">Names each voter could mark</th><td>2</td><td>1</td><td></td></tr>
    <tr class="cg-table__fact"><th scope="row">Votes in all</th><td>59</td><td>${all}</td><td></td></tr></tbody></table>`;
  const stored = contest([person("John O'Neill", null, true, [[1, 30], [2, 26]]), person('Patrick McCartan', null, false, [[1, 29], [2, 25]]), person('Robert Woods', null, false)]);
  for (const read of [appContestPage, browsePanel]) {
    const checks = (html) => compareCandidates(read(html), stored).map((d) => d.check);
    assert.deepEqual(checks(page()), []);
    assert.deepEqual(checks(page('24')), ['counts'], 'a ballot\'s votes misprinted');
    assert.deepEqual(checks(page('–')), ['counts'], 'a ballot\'s votes left out');
    assert.deepEqual(checks(page('25', '52')), ['counts'], 'the votes in all');
  }
});

test('facts, party totals and their changes', () => {
  const stored = contest([person('A', 150, true)], { facts: { turnout: 61.27, valid: 150 }, derived: {} });
  const facts = (value) => compareFacts({ facts: value, notes: [] }, stored).map((d) => d.check);
  assert.deepEqual(facts({ turnout: 61.3, valid: 150, seats: 3 }), []);
  assert.deepEqual(facts({ turnout: 62.1, valid: 151 }), ['turnout', 'valid']);
  const party = (more = {}) => ({ parties: [{ party: 'A Party', stood: 1, elected: 1, votes: 150, votesChange: null, ...more }], facts: {}, notes: [] });
  assert.deepEqual(compareParties(party(), stored), []);
  assert.deepEqual(compareParties(party({ elected: 0 }), stored).map((d) => d.check), ['party', 'party']);
  const before = contest([person('A', 120, true)]);
  assert.deepEqual(comparePartyChanges(party({ votesChange: 30 }), stored, before), []);
  assert.deepEqual(comparePartyChanges(party({ votesChange: -1255 }), stored, before).map((d) => d.check), ['party-change']);
});

test('an election\'s own totals against its contests: the by-election of 2014 was totalled in thousandths', () => {
  const stored = [contest([person('A', 193, true)])];
  const page = (votes, stood = 1) => ({ totals: { validPoll: votes }, partySummary: [{ partyId: 'a', party: 'A Party', stood, seats: 1, votes }] });
  assert.deepEqual(compareElection(page(193), stored), []);
  assert.deepEqual(compareElection(page(0.193), stored).map((d) => d.check), ['election-valid', 'election-party']);
  assert.deepEqual(compareElection(page(193, 2), stored).map((d) => d.check), ['election-party']);
  const speaker = [...stored, contest([person('B', 0, true)])];
  assert.deepEqual(compareElection({ partySummary: [{ partyId: 'a', stood: 1, seats: 2, votes: 193 }] }, speaker), [], 'returned without a poll, and not counted as standing');
  // The Forum of 1996: a list's seats, and the regional lists that repeat the constituencies' votes.
  const list = (seats, more = {}) => contest([person('UUP list', 500, true)], { parties: [{ id: 'uup', party: 'UUP', stood: 1, elected: 1, seats, votes: 500 }], ...more });
  const forum = (votes) => ({ totals: { validPoll: votes }, partySummary: [{ partyId: 'uup', stood: 2, seats: 5, votes }] });
  assert.deepEqual(compareElection(forum(1000), [list(2), list(1), list(2, { repeats: true })]), []);
  assert.deepEqual(compareElection(forum(1500), [list(2), list(1), list(2, { repeats: true })]).map((d) => d.check), ['election-valid', 'election-party'], 'the votes counted twice');
});

test('names and figures as the screens write them', () => {
  assert.ok(sameAreaName('Antrim E', 'East Antrim'));
  assert.ok(sameAreaName('Carrickfergus (6 seats)', 'Carrickfergus'));
  assert.ok(!sameAreaName('Harryville Ward (Alderman)', 'Harryville Ward'));
  assert.ok(sameFigure(51.7, 51.66, 1) && !sameFigure(51.7, 51.9, 1) && !sameFigure(null, 3));
  assert.deepEqual(['1,688', '51.7%', '−427', '–'].map(figure), [1688, 51.7, -427, null]);
  assert.equal(textOf('<b>A&amp;B</b> <span class="visually-hidden">not read</span>&#8211;c'), 'A&B –c');
  const [table] = tablesOf('<table class="x" data-notional><thead><tr><th>Name</th></tr></thead><tbody><tr class="e"><td>Kelly</td></tr></tbody></table>');
  assert.deepEqual([table.heads, table.rows[0].cells[0].text, 'data-notional' in table.attrs], [['Name'], 'Kelly', true]);
});

test('known differences only fall: a new one and one that has gone both fail', () => {
  const finding = (election) => ({ screen: 'map', check: 'votes', election });
  const known = { 'map votes': { a: 1, b: 2 } };
  const all = () => true;
  assert.deepEqual(knownDifferences([finding('a'), finding('b'), finding('b')], known, all), { counts: { 'map votes': { a: 1, b: 2 } }, more: [], gone: [] });
  const { more, gone } = knownDifferences([finding('a'), finding('a'), finding('c')], known, all);
  assert.deepEqual([more.map((m) => m.election), gone.map((g) => g.election)], [['a', 'c'], ['b']]);
  assert.deepEqual(knownDifferences([], known, () => false).gone, [], 'an election this run left out says nothing');
});

test('the map\'s panel loads without reading a folder above the project or starting a program', () => {
  // On 29 Dec 2026 the clean copy's run failed because another program had the folder above it locked.
  // Node's permissions stand in for the lock: reading outside the project is refused, and so is a child process.
  const root = realpathSync(REPO_ROOT);
  const code = `const { managerModules } = await import('./scripts/check/screen/screens.mjs');
    const m = await managerModules();
    console.log(['Test2ElectionManager', 'selectedResultKey', 'fetchElectionManifest'].filter((k) => typeof m[k] === 'function').length);`;
  const run = spawnSync(process.execPath, ['--permission', `--allow-fs-read=${path.join(root, '*')}`, '--input-type=module', '-e', code], { cwd: root, encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '' } });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout.trim(), '3');
});
