// Election map palette (packages/map/src/election/palette.mjs, seam E2 of the frontend plan): the party
// colour tables and colour helpers moved out of packages/map/app/election-manager.js.
//
//   node --test tests/unit/election-palette.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  colourForMode,
  knownPartyColour,
  mainPanePartyColour,
  MODE_LABELS,
  numericColour,
  PARTY_COLOURS,
  partyColour,
  partyColourForResult,
  ROI_MAIN_PARTY_COLOURS,
  safeCssColour,
  usesMainRoiPartyPalette
} from '@civgraph/map/election/palette.mjs';
import { mapFillColour, partyColour as registryPartyColour, summarizeResult } from '@civgraph/core/election-domain.mjs';
import { tieKeyNotes, tiedResults } from '@civgraph/map/election/tie-stripes.mjs';
import { numericColour as rendererNumericColour } from '@civgraph/map/views/election-renderer.mjs';

test('tables and labels', () => {
  assert.equal(MODE_LABELS.leadingParty, 'Leading party');
  assert.equal(PARTY_COLOURS.get('sdlp'), '#2aa82c');
  assert.equal(ROI_MAIN_PARTY_COLOURS.get('fianna fail'), '#66bb66');
});

test('partyColour reads the local palette by normalised name, grey otherwise', () => {
  assert.equal(partyColour('Sinn Féin'), '#326760');
  assert.equal(partyColour('Solidarity–PBP'), '#6b7280');
  assert.equal(partyColour('Solidarity-PBP'), '#8e2420');
  assert.equal(partyColour('Nobody in particular'), '#6b7280');
});

test('safeCssColour keeps hex and rgb(a), falls back on anything else', () => {
  assert.equal(safeCssColour(' #abc '), '#abc');
  assert.equal(safeCssColour('rgba(1, 2, 3, 0.5)'), 'rgba(1, 2, 3, 0.5)');
  assert.equal(safeCssColour('red'), '#6b7280');
  assert.equal(safeCssColour('#fff;background:url(x)', '#000'), '#000');
});

test('numericColour is the same ramp as the shared renderer', () => {
  assert.equal(numericColour('n/a', 0, 1), '#9ca3af');
  assert.equal(numericColour(35, 35, 80), '#fef3c7');
  assert.equal(numericColour(80, 35, 80), '#92400e');
  for (const value of [-5, 0, 10, 22, 31, 47, 58, 69, 100, 1e6]) {
    assert.equal(numericColour(value, 0, 70), rendererNumericColour(value, 0, 70));
  }
});

test('usesMainRoiPartyPalette is judged from the bundle and entry', () => {
  assert.equal(usesMainRoiPartyPalette({ body: 'Dáil Éireann' }, null), true);
  assert.equal(usesMainRoiPartyPalette(null, { key: 'irish-local-2024' }), true);
  assert.equal(usesMainRoiPartyPalette({ body: 'European Parliament' }, { region: 'Republic of Ireland' }), true);
  assert.equal(usesMainRoiPartyPalette({ body: 'European Parliament' }, { region: 'Northern Ireland' }), false);
  assert.equal(usesMainRoiPartyPalette({ body: 'Northern Ireland Assembly' }, { id: 'nia-2022' }), false);
  assert.equal(usesMainRoiPartyPalette(), false);
});

test('mainPanePartyColour: explicit colour, placeholder grey, route palette', () => {
  assert.equal(mainPanePartyColour('Fianna Fáil', '', true), '#66bb66');
  assert.equal(mainPanePartyColour('Fianna Fáil', '', false), '#66bb66');
  // The registry's colour wins over the file's; the file's stands for a party with none.
  assert.equal(mainPanePartyColour('Fianna Fáil', '#123456', true), '#66bb66');
  assert.equal(mainPanePartyColour('Nobody in particular', '#123456', true), '#123456');
  // A placeholder grey never hides a colour the party has.
  assert.equal(mainPanePartyColour('SDLP', '#6b7280'), '#2aa82c');
  // ...but stays for a party with no colour.
  assert.equal(mainPanePartyColour('Nobody in particular', '#6b7280'), '#6b7280');
  assert.equal(mainPanePartyColour('', ''), '#6b7280');
  assert.equal(mainPanePartyColour('', '#abcdef'), '#abcdef');
  // Registry parties always take the registry colour.
  assert.equal(mainPanePartyColour('No label', '#ff0000'), registryPartyColour('No label'));
});

test('knownPartyColour', () => {
  assert.equal(knownPartyColour('Independent', true), '#dcdcdc');
  assert.equal(knownPartyColour('', true), '');
  assert.equal(knownPartyColour('Nobody in particular'), '');
});

test('partyColourForResult prefers an elected candidate of the party when asked', () => {
  const result = {
    leadingName: 'B',
    winnerName: 'B',
    candidates: [
      { name: 'A', party: 'Town Party', colour: '#111111', elected: true },
      { name: 'B', party: 'Town Party', colour: '#222222', elected: false },
      { name: 'C', party: 'Fine Gael', colour: '#333333' }
    ]
  };
  assert.equal(partyColourForResult(result, 'Town Party', '', { preferElected: true }), '#111111');
  assert.equal(partyColourForResult(result, 'Town Party'), '#222222');
  assert.equal(partyColourForResult(result, 'Labour', '', { roi: true }), '#cc0000');
  assert.equal(partyColourForResult({}, 'Town Party', '#444444'), '#444444');
});

test('colourForMode by mode', () => {
  const result = {
    winnerParty: 'Fine Gael',
    leadingParty: 'Fine Gael',
    candidates: [{ name: 'X', party: 'Fine Gael', elected: true }],
    turnoutPct: 80,
    leadingPct: 10,
    majorityPct: 'x',
    seatsWon: 6,
    quota: 1_000
  };
  assert.equal(colourForMode('winner', result, true), '#6699ff');
  assert.equal(colourForMode('leadingParty', result, false), '#6699ff');
  assert.equal(colourForMode('turnout', result), '#92400e');
  assert.equal(colourForMode('voteShare', result), '#fef3c7');
  assert.equal(colourForMode('majority', result), '#9ca3af');
  assert.equal(colourForMode('seats', result), '#92400e');
  assert.equal(colourForMode('quota', result), '#fef3c7');
  assert.equal(colourForMode('unknown', result), '#6b7280');
});

// w53-display-fixes (owner, 13 Dec 2026): Sinn Féin's map fill. #326760 at the map's 0.6 fill
// opacity over the land is a dull grey-teal (#7f9d97) the 1918 map could hardly be read by; its
// map fill (palettes.json mapFill) is a lighter green of the same hue, the party colour unchanged
// everywhere else (chips, tables, the pane).
test('mapFillColour lightens only the parties the palette gives a map fill', () => {
  assert.equal(mapFillColour('Sinn Féin', '#326760'), '#008c72');
  assert.equal(mapFillColour('sinn fein', '#326760'), '#008c72');
  assert.equal(mapFillColour('Fianna Fáil', '#66BB66'), '#66BB66');
  // C22 (owner, 22 Dec 2026): the UUP and Independents too; their colour elsewhere is unchanged.
  assert.equal(mapFillColour('UUP', '#6ca8c9'), '#48a5ee');
  assert.equal(mapFillColour('Independent', '#dcdcdc'), '#a1a09b');
  assert.equal(partyColour('UUP'), '#6ca8c9');
  assert.equal(partyColour('Sinn Féin'), '#326760');
  const result = { winnerParty: 'Sinn Féin', leadingParty: 'Sinn Féin', candidates: [{ name: 'X', party: 'Sinn Féin', elected: true }] };
  assert.equal(colourForMode('winner', result, false), '#008c72');
  assert.equal(colourForMode('leadingParty', result, false), '#008c72');
});

// w53-display-fixes: a tie for most seats was coloured by whichever tied party the file listed
// first (topCount's strict >). The winner named is now the tied party with most first preferences
// (the summaries' order), and the map draws the tie in stripes of the tied parties' colours.
test('a tie for most seats names the tied party with most first preferences and is drawn in stripes', () => {
  /** A count sheet of one count, as the result files are. @param {string} name @param {number} seats  0: not given @param {Array<[string, string, number, boolean]>} rows */
  const sheet = (name, seats, rows) => summarizeResult({ Constituency: {
    countInfo: { Constituency_Name: name, Number_Of_Seats: seats ? String(seats) : '' },
    countGroup: rows.map(([who, party, votes, won], id) => ({ Count_Number: '1', Firstname: who, Surname: who, candidateName: who, id, Party_Name: party, Candidate_First_Pref_Votes: String(votes), Total_Votes: String(votes), Status: won ? 'Elected' : 'Excluded', Occurred_On_Count: '1' }))
  } }, name);
  // Listed DUP first: the old rule took DUP; Sinn Féin's elected had more first preferences.
  const tied = sheet('North Antrim', 5, [['A', 'DUP', 9000, true], ['B', 'Sinn Féin', 12000, true], ['C', 'DUP', 6000, true], ['D', 'Sinn Féin', 4000, true], ['E', 'Alliance', 7000, true], ['F', 'UUP', 3000, false]]);
  assert.equal(tied.winnerParty, 'Sinn Féin');
  // A double return where the file gives no seat count: a tie, not shared.
  const single = sheet('Tyrone South', 0, [['X', 'UUP', 100, true], ['Y', 'Nationalist', 200, true]]);
  assert.equal(single.winnerParty, 'Nationalist');
  const clear = sheet('East Antrim', 1, [['Z', 'DUP', 10, true], ['W', 'UUP', 20, false]]);
  assert.equal(clear.winnerParty, 'DUP');

  const colourOf = (/** @type {unknown} */ _result, /** @type {string} */ party) => mapFillColour(party, partyColour(party));
  const ties = tiedResults([tied, single, clear], colourOf);
  assert.equal(ties.length, 2);
  const [antrim, tyrone] = ties;
  assert.equal(antrim.result, tied);
  assert.equal(antrim.lead.kind, 'shared');
  assert.deepEqual(antrim.lead.parties, ['Sinn Féin', 'DUP']);
  assert.equal(antrim.id, 'tie:DUP|Sinn Féin');
  assert.deepEqual(antrim.colours, [partyColour('DUP'), '#008c72']);
  assert.equal(tyrone.lead.kind, 'tie');
  // The key: one generic stripes swatch per kind, never an entry naming a tie's parties (owner, 13 Dec 2026).
  const notes = tieKeyNotes(ties);
  assert.deepEqual(notes.map((n) => [n.kind, n.text, n.count]), [
    ['stripes', 'Shared: no party won more seats than the others (stripes of their colours)', 1],
    ['stripes', "Tie for most seats: stripes of the tied parties' colours", 1]
  ]);
  assert.equal(tieKeyNotes([antrim, antrim]).length, 1);
  // summarizeResult names the tied parties, most first preferences first; none where no tie.
  assert.deepEqual(tied.tiedParties, ['Sinn Féin', 'DUP']);
  assert.deepEqual(single.tiedParties, ['Nationalist', 'UUP']);
  assert.equal('tiedParties' in clear, false);
});
