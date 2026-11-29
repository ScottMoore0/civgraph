/**
 * A party's timeline as dated facts (Browse phase 2; owner, 29 Nov 2026): each event is a date,
 * a fixed label, what it links to and its references; never the build's stock sentence and never
 * a research note's text; an event that is only text is left out.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PARTY_EVENT_LABELS, partyDateQualifier, partyDateValue, partyEventFacts, partyTimelineFacts,
} from '@civgraph/ui/templates/records/page-facts.js';

test('the build\'s contest sentences become a label and a linked election', () => {
  const fact = partyEventFacts({ kind: 'first-contest', date: '1908-02-21', text: "First contest in Civgraph's records: 1908 North Leitrim by-election.", electionKey: 'house-of-commons-of-the-united-kingdom__1908-02-21' });
  assert.deepEqual(fact, { label: 'First contest on record', election: { key: 'house-of-commons-of-the-united-kingdom__1908-02-21', title: '1908 North Leitrim by-election' }, related: [], name: null });
  // The build now writes the election's title and no sentence.
  assert.equal(partyEventFacts({ kind: 'first-contest', date: '1908-02-21', electionKey: 'k', electionTitle: '1908 North Leitrim by-election' })?.election?.title, '1908 North Leitrim by-election');
  assert.equal(partyEventFacts({ kind: 'last-contest', date: '2024', text: 'Latest contest in Civgraph’s records: 2024 UK general election.', electionKey: 'k' })?.election?.title, '2024 UK general election');
});

test("an event's text is never a fact: the label, the links and nothing else", () => {
  const split = partyEventFacts({
    kind: 'split', date: '1970-01-11',
    text: "Sinn Féin split at its Ard Fheis of January 1970. The majority (Official, 'Gardiner Place') kept the leadership …",
    related: [{ slug: 'workers-party', title: "Workers' Party", relation: 'split into' }, { relation: 'no title' }],
  });
  assert.deepEqual(split, { label: 'Split', election: null, related: [{ slug: 'workers-party', title: "Workers' Party" }], name: null });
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
  for (const kind of ['founded', 'first-contest', 'last-contest', 'split', 'split-from', 'renamed', 'merged-into', 're-formed', 'began-organising-in-ni', 'dissolved',
    'registered', 'launched', 'convention', 'congress', 'meeting', 'reported-defunct', 'reunited', 'earlier-founding', 'named-in-legislation', 'deregistered-voluntarily', 'deregistered-statutorily', 'struck-off']) {
    assert.ok(PARTY_EVENT_LABELS[kind], kind);
  }
  assert.equal(PARTY_EVENT_LABELS['note'], undefined);
});

test("a rename keeps the party's id, so its fact is the names it records", () => {
  const renamed = partyEventFacts({ kind: 'renamed', date: '1982-04-25', text: "Sinn Féin The Workers' Party changed its name …", formerName: "Sinn Féin The Workers' Party", name: "Workers' Party" });
  assert.deepEqual(renamed?.name, { from: "Sinn Féin The Workers' Party", to: "Workers' Party" });
  assert.equal(JSON.stringify(renamed).includes('changed its name'), false, 'still no text');
  assert.deepEqual(partyEventFacts({ kind: 'renamed', date: '1989-12', name: 'Ulster Democratic Party' })?.name, { from: null, to: 'Ulster Democratic Party' });
  assert.equal(partyEventFacts({ kind: 'renamed', date: '1975' })?.name, null, 'a rename with no name recorded shows its label alone');
  assert.deepEqual(partyEventFacts({ kind: 'founded', date: '1975', name: 'X', formerName: 'Y' })?.name, { from: null, to: 'X' }, 'only a rename has a former name');
});

test('the renames of the party data record their names, and keep their ids', async () => {
  const { readFileSync } = await import('node:fs');
  const events = JSON.parse(readFileSync('data/elections/parties/party-events.json', 'utf8')).events;
  const lineage = JSON.parse(readFileSync('data/elections/parties/party-lineage.json', 'utf8')).events;
  const named = [...events.filter((e) => e.type === 'renamed'), ...lineage.filter((e) => e.kind === 'renamed')].filter((e) => e.name);
  const byParty = Object.fromEntries(named.map((e) => [`${e.partyId || e.party} ${e.date}`, [e.formerName || null, e.name]]));
  assert.deepEqual(byParty['workers-party 1977-01'], ['Sinn Féin', "Sinn Féin The Workers' Party"]);
  assert.deepEqual(byParty['workers-party 1982-04-25'], ["Sinn Féin The Workers' Party", "Workers' Party"]);
  assert.deepEqual(byParty['uuup 1977-04-26'], ['United Ulster Unionist Movement', 'United Ulster Unionist Party']);
  for (const e of named) assert.ok((e.citations || []).length, `${e.id || e.party}: a name change keeps its references`);
});

test('exactly the event a source records: the name an event gives, and the words after a founding or end date', () => {
  // A founding that gives the party's name shows it as a rename's does (owner, 29 Nov 2026).
  assert.deepEqual(partyEventFacts({ kind: 'founded', date: '1978', name: 'Independent Unionist Group' })?.name, { from: null, to: 'Independent Unionist Group' });
  assert.equal(partyEventFacts({ kind: 'renamed', date: '1979', name: ' ' })?.name, null);
  assert.equal(partyEventFacts({ kind: 'launched', date: '2007-12-07' })?.label, 'Launched');
  assert.equal(partyEventFacts({ kind: 'deregistered-voluntarily', date: '2008-09-04' })?.label, 'Voluntarily deregistered');
  // A plain founding or dissolution needs no words; anything else says what it is.
  assert.equal(partyDateQualifier({ kind: 'founded' }), '');
  assert.equal(partyDateQualifier({ kind: 'dissolved' }), '');
  assert.equal(partyDateQualifier(null), '');
  assert.equal(partyDateQualifier({ kind: 'launched' }), 'launched');
  assert.equal(partyDateQualifier({ kind: 'founded', name: 'Independent Unionist Group' }), 'as Independent Unionist Group');
  assert.equal(partyDateQualifier({ kind: 'split-from', name: 'Official Sinn Féin' }), 'formed by a split, as Official Sinn Féin');
  assert.equal(partyDateQualifier({ kind: 'convention', name: 'National Council' }), 'convention of the National Council');
  assert.equal(partyDateQualifier({ kind: 'struck-off' }), 'struck off the Register of Political Parties');
  assert.equal(partyDateQualifier({ kind: 'deregistered-statutorily' }), 'statutorily deregistered');
  assert.equal(partyDateQualifier({ kind: 'reported-defunct' }), 'reported defunct');
  // A date reads to its precision: a padded year is a year.
  assert.equal(partyDateValue({ date: '1978-01-01', precision: 'year' }), '1978');
  assert.equal(partyDateValue({ date: '1933-06', precision: 'month' }), '1933-06');
  assert.equal(partyDateValue({ date: '2007-10-10' }), '2007-10-10');
  assert.equal(partyDateValue(null), '');
});
