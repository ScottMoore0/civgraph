/**
 * A party's timeline as facts (Browse phase 2): each event is a fixed label, what it links to and
 * a cited note's own text, never the build's stock sentence.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PARTY_EVENT_LABELS, partyEventFacts } from '@civgraph/ui/templates/records/page-facts.js';

test('the build\'s contest sentences become a label and a linked election', () => {
  const fact = partyEventFacts({ kind: 'first-contest', text: "First contest in Civgraph's records: 1908 North Leitrim by-election.", electionKey: 'house-of-commons-of-the-united-kingdom__1908-02-21' });
  assert.deepEqual(fact, { label: 'First contest on record', election: { key: 'house-of-commons-of-the-united-kingdom__1908-02-21', title: '1908 North Leitrim by-election' }, related: [], detail: '' });
  assert.equal(partyEventFacts({ kind: 'last-contest', text: 'Latest contest in Civgraph’s records: 2024 UK general election.', electionKey: 'k' }).election?.title, '2024 UK general election');
});

test('stock sentences are dropped; a cited account keeps its own text', () => {
  assert.equal(partyEventFacts({ kind: 'founded', text: 'Founded.' }).detail, '');
  assert.equal(partyEventFacts({ kind: 'dissolved', text: 'Dissolved.' }).label, 'Dissolved');
  const split = partyEventFacts({ kind: 'split-from', text: 'Formed by a split. Formed as the United Ulster Unionist Movement.', related: [{ slug: 'vanguard', title: 'Vanguard', relation: 'split from' }, { relation: 'no title' }] });
  assert.equal(split.detail, 'Formed as the United Ulster Unionist Movement.');
  assert.deepEqual(split.related, [{ slug: 'vanguard', title: 'Vanguard' }]);
  assert.equal(partyEventFacts({ kind: 'founded', text: 'Ian Paisley and Desmond Boal announced the new party.' }).detail, 'Ian Paisley and Desmond Boal announced the new party.');
});

test('every kind has a label; an unknown kind is a note', () => {
  for (const kind of ['founded', 'first-contest', 'last-contest', 'split', 'split-from', 'renamed', 'merged-into', 're-formed', 'began-organising-in-ni', 'dissolved', 'note']) assert.ok(PARTY_EVENT_LABELS[kind], kind);
  assert.equal(partyEventFacts({ kind: 'something-new', text: 'x' }).label, 'Note');
  assert.equal(partyEventFacts(/** @type {never} */ (null)).label, 'Note');
});
