/**
 * A party's timeline as dated facts (Browse phase 2; owner, 29 Nov 2026): each event is a date,
 * a fixed label, what it links to and its references; never the build's stock sentence and never
 * a research note's text; an event that is only text is left out.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PARTY_EVENT_LABELS, partyEventFacts, partyTimelineFacts } from '@civgraph/ui/templates/records/page-facts.js';

test('the build\'s contest sentences become a label and a linked election', () => {
  const fact = partyEventFacts({ kind: 'first-contest', date: '1908-02-21', text: "First contest in Civgraph's records: 1908 North Leitrim by-election.", electionKey: 'house-of-commons-of-the-united-kingdom__1908-02-21' });
  assert.deepEqual(fact, { label: 'First contest on record', election: { key: 'house-of-commons-of-the-united-kingdom__1908-02-21', title: '1908 North Leitrim by-election' }, related: [] });
  assert.equal(partyEventFacts({ kind: 'last-contest', date: '2024', text: 'Latest contest in Civgraph’s records: 2024 UK general election.', electionKey: 'k' })?.election?.title, '2024 UK general election');
});

test("an event's text is never a fact: the label, the links and nothing else", () => {
  const split = partyEventFacts({
    kind: 'split', date: '1970-01-11',
    text: "Sinn Féin split at its Ard Fheis of January 1970. The majority (Official, 'Gardiner Place') kept the leadership …",
    related: [{ slug: 'workers-party', title: "Workers' Party", relation: 'split into' }, { relation: 'no title' }],
  });
  assert.deepEqual(split, { label: 'Split', election: null, related: [{ slug: 'workers-party', title: "Workers' Party" }] });
  assert.equal(JSON.stringify(partyEventFacts({ kind: 'founded', date: '1971-09-30', text: 'Ian Paisley and Desmond Boal announced the new party.' })).includes('Paisley'), false);
  assert.equal(partyEventFacts({ kind: 'dissolved', date: '1978-02-25', text: 'Dissolved.' })?.label, 'Dissolved');
});

test('an event that is only text, or has no date, is left out of the timeline', () => {
  assert.equal(partyEventFacts({ kind: 'note', date: '1950', text: 'In 1950 a candidate stood …' }), null);
  assert.equal(partyEventFacts({ kind: 'something-new', date: '1950', text: 'x' }), null);
  assert.equal(partyEventFacts({ kind: 'founded', text: 'Founded.' }), null);
  assert.equal(partyEventFacts(null), null);
  const timeline = [
    { kind: 'founded', date: '1905-03-03', text: 'Founded.', citations: [{ title: 'A' }] },
    { kind: 'note', date: '1950', text: 'A note.', citations: [{ title: 'B' }] },
    { kind: 'split', date: '1970-01-11', text: 'An account.', related: [{ slug: 'wp', title: 'WP' }] },
  ];
  const shown = partyTimelineFacts(timeline);
  assert.deepEqual(shown.map((s) => s.event.kind), ['founded', 'split']);
  assert.equal(shown[0]?.event, timeline[0], 'each fact keeps its event (its date and references)');
  assert.deepEqual(partyTimelineFacts(undefined), []);
});

test('every kind the build writes has a label, and a note has none', () => {
  for (const kind of ['founded', 'first-contest', 'last-contest', 'split', 'split-from', 'renamed', 'merged-into', 're-formed', 'began-organising-in-ni', 'dissolved']) assert.ok(PARTY_EVENT_LABELS[kind], kind);
  assert.equal(PARTY_EVENT_LABELS['note'], undefined);
});
