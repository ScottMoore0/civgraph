// The sitting members who lost their seats or did not stand (owner's approval C15, 7 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { couldBeOne, foldWords, heldApart, outgoingMembers } from '@civgraph/core/outgoing-members.mjs';
import { polls } from '@civgraph/api/handlers/elections/outgoing.js';
import { OUTGOING_TEXT, outgoingFor } from '../../site/apps/elections/lib/outgoing.js';
import { sittingMembers } from '@civgraph/registries/browser/election-context-facts.mjs';
import { loadRegistry, REPO_ROOT } from '@civgraph/registries/index.mjs';

const who = (personId, name, elected = false, ids = []) => ({ personId, name, party: 'P', elected, ids });
const seat = (name, seats, candidates, more = {}) => ({ name, slug: foldWords(name).replace(/ /g, '-'), seats, candidates, ...more });
const names = (list) => list.map((m) => m.name);

test('a member loses, stands elsewhere, or does not stand', () => {
  const out = outgoingMembers({
    previous: { date: '2016-01-01', contests: [seat('A', 3, [who('1', 'Ann One', true), who('2', 'Bob Two', true), who('3', 'Cat Three', true), who('9', 'Non Member')]), seat('B', 1, [who('4', 'Dan Four', true)])] },
    between: [],
    current: { date: '2020-01-01', contests: [seat('A', 3, [who('1', 'Ann One', true), who('9', 'Non Member')]), seat('B', 1, [who('2', 'Bob Two'), who('3', 'Cat Three', true)])] },
  });
  assert.deepEqual(names(out.lost), ['Bob Two']);
  assert.equal(out.lost[0].seat, 'A');
  assert.equal(out.lost[0].stoodIn, 'B');
  assert.deepEqual(names(out.notStanding), ['Dan Four']);
  assert.equal(out.sitting, 4);
});

test('a by-election replaces the member its cause names; one that names nobody leaves the seat out', () => {
  const previous = { date: '2016-01-01', contests: [seat('A', 2, [who('1', 'Ann One', true), who('2', 'Bob Two', true)])] };
  const by = (cause) => [{ date: '2018-01-01', contests: [seat('A', 1, [who('5', 'Eve Five', true)], { cause })] }];
  const current = { date: '2020-01-01', contests: [seat('A', 2, [who('1', 'Ann One', true)])] };
  const known = outgoingMembers({ previous, between: by('Death of Bob Two (P)'), current });
  assert.deepEqual(names(known.notStanding), ['Eve Five']);
  assert.equal(known.notStanding[0].byElection, '2018-01-01');
  const not = outgoingMembers({ previous, between: by(null), current });
  assert.deepEqual(not.unknown, ['A']);
  assert.deepEqual([not.lost, not.notStanding], [[], []]);
});

test('two seats of one constituency filled on one day under names of their own belong to it', () => {
  const previous = { date: '1928-12-06', contests: [seat('Irish Free State', 2, [who('1', 'Alice Green', true), who('2', 'Earl of Kerry', true)])] };
  const between = [{ date: '1929-06-20', contests: [
    seat('Irish Free State (seat of Alice Green)', 1, [who('5', 'Eve Five', true)], { cause: 'To fill the seat of Alice Green (Seanad debates)' }),
    seat('Irish Free State (seat of the Earl of Kerry)', 1, [who('6', 'Fay Six', true)], { cause: 'To fill the seat of the Earl of Kerry (Seanad debates)' }),
  ] }];
  const out = outgoingMembers({ previous, between, current: { date: '1931-12-06', contests: [seat('Irish Free State', 2, [who('6', 'Fay Six', true)])] } });
  assert.deepEqual([out.unknown, names(out.notStanding), out.sitting], [[], ['Eve Five'], 2]);
});

test('a departure leaves the seat empty; a member who came back at a by-election is sitting', () => {
  const previous = { date: '2016-01-01', contests: [seat('A', 1, [who('1', 'Ann One', true)])] };
  const current = { date: '2020-01-01', contests: [seat('A', 1, [who('7', 'Gus Seven', true)])] };
  const departures = [{ personId: '1', left: '2019-06-01' }];
  const gone = outgoingMembers({ previous, between: [], current, departures });
  assert.equal(gone.vacant, 1);
  assert.deepEqual(gone.notStanding, []);
  const back = outgoingMembers({ previous, between: [{ date: '2019-07-01', contests: [seat('A', 1, [who('1', 'Ann One', true)])] }], current, departures });
  assert.deepEqual(names(back.notStanding), ['Ann One']);
  // A departure of an earlier term says nothing of this one.
  assert.deepEqual(names(outgoingMembers({ previous, between: [], current, departures: [{ personId: '1', left: '2010-01-01' }] }).notStanding), ['Ann One']);
});

test('a candidate of the same name who may be the member is not called not standing', () => {
  const run = (memberIds, ids) => outgoingMembers({
    previous: { date: '2016-01-01', contests: [seat('A', 1, [who('1', 'John Maxwell', true, memberIds)])] }, between: [],
    current: { date: '2020-01-01', contests: [seat('A', 1, [who('8', 'J. Maxwell', true, ids)])] },
  });
  assert.deepEqual(run([], []).unsure, ['John Maxwell']);
  assert.deepEqual(names(run(['ei:1'], ['ei:2']).notStanding), ['John Maxwell']);
  assert.equal(couldBeOne('Seán MacBride', 'Sean McBride'), true);
  assert.equal(heldApart(['ei:1'], ['ei:1']), false);
});

test('members replaced without by-elections: who left, who came in, and a member who changed seats', () => {
  const out = outgoingMembers({
    previous: { date: '2017-01-01', contests: [seat('A', 2, [who('1', 'Ann One', true), who('2', 'Bob Two', true)]), seat('B', 2, [who('3', 'Cat Three', true), who('4', 'Dan Four', true)])] },
    between: [],
    current: { date: '2022-01-01', contests: [seat('A', 2, [who('1', 'Ann One'), who('8', 'Gil Eight')]), seat('B', 2, [who('2', 'Bob Two', true)])] },
    replaced: {
      left: ['2', '3', '4'],
      joined: [{ personId: '2', name: 'Bob Two', party: 'P', seat: 'B' }, { personId: '5', name: 'Eve Five', party: 'P', seat: 'A' }, { personId: null, name: 'Gil Eight', party: 'P', seat: 'B', ids: ['niassembly:8'] }],
    },
  });
  assert.deepEqual([names(out.lost), names(out.notStanding), out.unsure, out.unknown], [['Ann One'], ['Eve Five'], ['Gil Eight'], []]);
  assert.deepEqual([out.sitting, out.notStanding[0].replacement], [4, true]);
});

test('each joined member has the person the official ids file gives, and the counts add up', () => {
  const { replacements } = loadRegistry('election-context').sittingMembers;
  const linked = new Set(JSON.parse(readFileSync(path.join(REPO_ROOT, 'data/elections/persons/official-person-ids.json'), 'utf8')).links.filter((l) => l.system === 'niassembly').map((l) => l.id));
  assert.deepEqual(replacements.map((r) => [r.election.split('__')[1], r.members]), [['2003-11-26', 108], ['2007-03-07', 107], ['2011-05-05', 108], ['2016-05-05', 108], ['2017-03-02', 108], ['2022-05-05', 90]]);
  for (const r of replacements) {
    assert.equal((r.election.endsWith('2022-05-05') ? 90 : 108) - r.left.length + r.joined.length, r.members, r.election);
    for (const j of r.joined) assert.equal(Boolean(j.personId), linked.has(j.officialId), `${r.election} ${j.name}`);
  }
});

test('the API rows: an unopposed member was returned, and the cause is read from the notes', () => {
  const [poll] = polls([{ key: 'k', date: '1900-01-01', kind: 'general' }],
    [{ electionKey: 'k', seq: 0, name: 'A', slug: 'a', seats: 1, notes: '[{"label":"Cause","text":"Death of X"}]', area: 'l#3' }],
    [{ electionKey: 'k', seq: 0, name: 'Y', personId: '1', personSlug: 'y', party: 'P', colour: null, elected: null, unopposed: null, status: 'Returned unopposed', sourceId: 'ei:1', officialIds: null }]);
  assert.deepEqual(poll.contests[0].keys, ['slug:a', 'l#3']);
  assert.equal(poll.contests[0].cause, 'Death of X');
  assert.deepEqual([poll.contests[0].candidates[0].elected, poll.contests[0].candidates[0].ids], [true, ['ei:1']]);
});

test('which pages have the lists, which say why not, and which show nothing', () => {
  const page = (bodySlug, date, kind = 'general') => outgoingFor({ key: `${bodySlug}__${date}`, bodySlug, date, kind, contestType: 'election' }, sittingMembers);
  assert.deepEqual(page('dail-eireann', '2024-11-29'), { notes: [] });
  assert.deepEqual(page('house-of-commons-of-the-united-kingdom', '2024-07-04'), { notes: [OUTGOING_TEXT.greatBritain, OUTGOING_TEXT.vacancies] });
  assert.deepEqual(page('northern-ireland-assembly', '2022-05-05'), { notes: [] });
  assert.deepEqual(page('local-government', '2023-05-18'), { why: OUTGOING_TEXT.noCoOptions });
  for (const [body, date, kind] of [['dail-eireann', '2024-11-29', 'by-election'], ['dail-eireann', '1918-12-14'], ['house-of-commons-of-the-united-kingdom', '1922-11-15'], ['belfast-corporation', '1949-05-18']]) assert.equal(page(body, date, kind), null, `${body} ${date}`);
});

test('every word is keyed, none says retired, and every departure has a date and a source', () => {
  const en = new Set(readFileSync(path.join(REPO_ROOT, 'data/i18n/strings/elections.txt'), 'utf8').split(/\r?\n/).filter((l) => l.startsWith('@')).map((l) => l.replace(/^@\S+ /, '').split(' ¦')[0]));
  for (const [k, v] of Object.entries(OUTGOING_TEXT)) {
    assert.ok(en.has(v), `OUTGOING_TEXT.${k}: ${v}`);
    assert.doesNotMatch(v, /retire/i);
  }
  for (const d of loadRegistry('election-context').sittingMembers.departures) assert.ok(d.citations.length, d.name);
});
