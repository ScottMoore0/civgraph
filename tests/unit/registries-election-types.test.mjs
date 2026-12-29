/**
 * The election-types registry (data/registries/election-types.json, REG-2): valid, the same voting
 * systems the election-bodies schema allows, and the words its readers showed before they read it
 * (the Elections app's systemName, Browse's Type filter).
 *
 *   node --test tests/unit/registries-election-types.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadRegistry, registryErrors } from '@civgraph/registries/index.mjs';
import { browserElectionTypes, checkElectionTypes, countWordOf, electionKindIds, kindContestTypes, kindOfContestType, nonTransferableNoteOf, paperValueOf, votingSystemIds } from '@civgraph/registries/election-types.mjs';
import { countWordFor, countWords, electionKindLabels, nonTransferableNoteFor, paperValueFor, votingSystemNames, votingSystemsWithTransfers } from '@civgraph/registries/browser/election-type-names.mjs';
import { systemName } from '../../site/apps/elections/lib/format.js';

const registry = loadRegistry('election-types');
const readJson = (rel) => JSON.parse(readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8'));

test('election-types: valid', () => {
  assert.deepEqual(registryErrors('election-types', registry), []);
  const broken = structuredClone(registry);
  delete broken.votingSystems.fptp.about;
  assert.ok(registryErrors('election-types', broken).length > 0);
});

test('election-types: the voting systems are the ones an election body may name', () => {
  const schema = readJson('packages/registries/schemas/election-bodies.schema.json');
  const allowed = JSON.stringify(schema).match(/"votingSystem":\{"enum":(\[[^\]]*\])/)?.[1];
  assert.ok(allowed, 'the election-bodies schema lists its voting systems');
  assert.deepEqual([...votingSystemIds(registry)].sort(), JSON.parse(allowed).sort());
  // The lists election-data-audit.mjs held before it read the registry (12 Nov 2026).
  assert.deepEqual(votingSystemIds(registry), ['fptp', 'block-vote', 'stv-gregory', 'stv-hare', 'party-list-dhondt', 'repeated-ballot', 'ordinal']);
  assert.deepEqual(electionKindIds(registry), ['general', 'by-election', 'union']);
});

test('election-types: the readers show the words they showed before', () => {
  assert.deepEqual(Object.keys(browserElectionTypes(registry)), ['votingSystemNames', 'electionKindLabels', 'votingSystemsWithTransfers', 'countWords', 'nonTransferableNotes', 'paperValues', 'contestNames', 'pagesOnly']);
  assert.deepEqual({ ...browserElectionTypes(registry), nonTransferableNotes: undefined, paperValues: undefined, contestNames: undefined, pagesOnly: undefined }, { votingSystemNames, electionKindLabels, votingSystemsWithTransfers, countWords, nonTransferableNotes: undefined, paperValues: undefined, contestNames: undefined, pagesOnly: undefined });
  // The systems whose count transfers votes (the swingometer's caveat, EL2 13 Nov 2026): the STV pair.
  assert.deepEqual(votingSystemsWithTransfers, ['stv-gregory', 'stv-hare']);
  const before = {
    fptp: 'first past the post', 'stv-hare': 'single transferable vote', 'stv-gregory': 'single transferable vote (Gregory method)',
    'party-list-dhondt': "party list (D'Hondt)", ordinal: 'referendum',
  };
  for (const [id, name] of Object.entries(before)) assert.equal(systemName(id), name);
  assert.equal(systemName('block-vote'), 'block vote'); // shown raw until 6 Dec 2026 (Cork City 1918)
  assert.equal(systemName(''), 'unknown system');
  assert.equal(systemName(null), 'unknown system');
  assert.deepEqual({ ...electionKindLabels, referendum: 'Referendums', other: 'Other' }, { general: 'General elections', 'by-election': 'Bye-elections', union: 'Members at the Union', referendum: 'Referendums', other: 'Other' });
});

test('election-types: a recall petition is listed with the by-elections; a referendum under no kind', () => {
  assert.equal(kindOfContestType(registry, 'recall-petition'), 'by-election');
  assert.equal(kindOfContestType(registry, 'referendum'), null);
  assert.equal(kindOfContestType(registry, 'election'), null);
  assert.equal(kindOfContestType(registry, undefined), null);
  // The Irish members at the Union (1801): a kind of its own, never a general election.
  assert.equal(kindOfContestType(registry, 'union-roll'), 'union');
  assert.deepEqual(kindContestTypes(registry), ['recall-petition', 'union-roll']);
  const twice = structuredClone(registry);
  twice.electionKinds.general.contestTypes = ['recall-petition'];
  assert.deepEqual(checkElectionTypes(twice), ['electionKinds: recall-petition is listed under general and by-election']);
});

test('election-types: the word for one round of an STV count, by body (owner, 28 Nov 2026)', () => {
  // The Irish bodies say "Count"; the Northern Ireland bodies (and any body not listed) say "Stage".
  for (const body of ['dail-eireann', 'seanad-eireann', 'ireland-local', 'ireland-european', 'ireland-president', 'limerick-mayor']) {
    assert.equal(countWordOf(registry, body), 'count', body);
    assert.equal(countWordFor(body), 'count', body);
  }
  for (const body of ['northern-ireland-assembly', 'local-government', 'european-parliament', 'northern-ireland-forum-for-political-dialogue', 'belfast-county-borough-council', '', null]) {
    assert.equal(countWordOf(registry, body), 'stage', String(body));
    assert.equal(countWordFor(body), 'stage', String(body));
  }
  assert.equal(countWordOf({}, 'dail-eireann'), 'stage', 'a registry without countWords says stage');
});

test('election-types: the Seanad panels are on their own pages only, out of the tools (owner O7, 29 Nov 2026)', async () => {
  const { pagesOnlyContest, bodiesWithPagesOnlyContests } = await import('@civgraph/registries/browser/election-type-names.mjs');
  for (const panel of ['Administrative Panel', 'Agricultural Panel', 'Agricultural Panel (Oireachtas Sub-Panel)', 'Agricultural Panel (Nominating Bodies Sub-Panel)', 'Cultural and Educational Panel', 'Industrial and Commercial Panel', 'Labour Panel', 'LABOUR PANEL']) {
    assert.equal(pagesOnlyContest('seanad-eireann', panel), true, panel);
  }
  // The university seats stay in the tools, and so does every other body's contest.
  for (const seat of ['National University of Ireland', 'University of Dublin', 'Irish Free State']) assert.equal(pagesOnlyContest('seanad-eireann', seat), false, seat);
  assert.equal(pagesOnlyContest('dail-eireann', 'Labour Panel'), false);
  assert.deepEqual(bodiesWithPagesOnlyContests, ['seanad-eireann']);
});

test('election-types: the university seats of 1918-45 take their own word, whichever body files them (owner, 29 Nov 2026)', () => {
  // Dublin University and the National University: the Irish word; Queen's University Belfast: Northern Ireland's.
  for (const body of ['house-of-commons-of-the-united-kingdom', 'dail-eireann']) {
    for (const name of ['Dublin University', 'National University of Ireland', 'NATIONAL UNIVERSITY OF IRELAND']) {
      assert.equal(countWordOf(registry, body, name), 'count', `${body} ${name}`);
      assert.equal(countWordFor(body, name), 'count', `${body} ${name}`);
    }
    for (const name of ["Queen's University Belfast", "Queen's University of Belfast", 'Queens University Belfast']) {
      assert.equal(countWordOf(registry, body, name), 'stage', `${body} ${name}`);
      assert.equal(countWordFor(body, name), 'stage', `${body} ${name}`);
    }
  }
  // Any other contest keeps its body's word; a body not listed ignores the names.
  assert.equal(countWordFor('dail-eireann', 'Cork Borough'), 'count');
  assert.equal(countWordFor('house-of-commons-of-the-united-kingdom', 'Belfast East'), 'stage');
  assert.equal(countWordFor('parliament-of-northern-ireland', 'Dublin University'), 'stage');
});

test('election-types: the non-transferable note and the value of a paper, by body and system (owner, 28 Nov 2026)', () => {
  const cases = [
    [{ body: 'northern-ireland-assembly', votingSystem: 'stv-gregory' }, 'ni', 1],
    [{ body: 'local-government', votingSystem: 'stv-gregory' }, 'ni', 1],
    [{ body: 'dail-eireann', votingSystem: 'stv-hare' }, 'irish', 1],
    [{ body: 'ireland-local' }, 'irish', 1],
    [{ body: 'seanad-eireann', votingSystem: 'stv-gregory' }, 'seanad-panels', 1000],
    [{ body: 'seanad-eireann', votingSystem: 'stv-hare' }, 'irish', 1],
  ];
  // A panel's figures are values only where they can be: the by-election of 2014 polled 193, the
  // popular election of 1925 305,701 (both shown divided by 1,000 until 26 Dec 2026).
  for (const [validPoll, value] of [[1135000, 1000], [null, 1000], [193, 1], [305701, 1]]) {
    assert.equal(paperValueOf(registry, { body: 'seanad-eireann', votingSystem: 'stv-gregory', validPoll }), value);
    assert.equal(paperValueFor({ bodySlug: 'seanad-eireann', votingSystem: 'stv-gregory', validPoll }), value);
  }
  for (const [contest, note, value] of cases) {
    assert.equal(nonTransferableNoteOf(registry, contest), note, JSON.stringify(contest));
    assert.equal(paperValueOf(registry, contest), value, JSON.stringify(contest));
    const browser = { bodySlug: contest.body, votingSystem: contest.votingSystem };
    assert.equal(nonTransferableNoteFor(browser), note, JSON.stringify(contest));
    assert.equal(paperValueFor(browser), value, JSON.stringify(contest));
  }
});
