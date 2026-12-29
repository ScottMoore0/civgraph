// One authority for party colours (owner, 20 Dec 2026): Wikipedia's colour for each party, but the
// SDLP's last green before it turned red and, for the loyalist coalitions of the early 1970s,
// shades close to the TUV's. Read by party id from data/registries/parties/palettes.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import { partyColour, partyColourForId, resolvePartyColour, summaryPartyColour } from '@civgraph/core/election-domain.mjs';
import { knownPartyColour, mainPanePartyColour, stampedPartyColour } from '@civgraph/map/election/palette.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyColours, createPartyResolver, electionNameColours, mapFillColours, paletteColours } from '@civgraph/registries/party-resolver.mjs';
import { mapFillColour } from '@civgraph/core/election-domain.mjs';
import { stampCandidateParties } from '../../scripts/build/election-manifest/corrections.mjs';

const registry = /** @type {any} */ (loadRegistry('parties'));
const { palettes } = registry;
const colourOf = createPartyColours(registry);
const { resolve } = createPartyResolver(registry);
const rows = /** @type {Array<{ party: string, colour: string, note: string, when?: Array<{ colour: string, note: string }> }>} */ (palettes.electionsById);

/** A candidacy stamped as the build stamps it. @param {string} party @param {string} bodySlug @param {string} date @param {string} [colour] */
function stamped(party, bodySlug, date, colour = '#123456') {
  const result = { winnerParty: party, leadingParty: party, colour, leadingColour: colour, candidates: [{ name: 'A Candidate', party, colour }] };
  stampCandidateParties([result], { bodySlug, date });
  return /** @type {any} */ (result);
}

test('each party has one row, and each row says where its colour comes from', () => {
  assert.equal(new Set(rows.map((row) => row.party)).size, rows.length);
  const unsourced = rows.flatMap((row) => [row, ...(row.when || [])]).filter(({ note }) => !(
    /^Wikipedia's party colour: .*(Module:Political party\/|infobox of).*revision \d+ of \d+ \w+ \d{4}, read \d+ \w+ \d{4}/.test(note)
    || /^No Wikipedia colour \(Module:Political party, read \d+ \w+ \d{4}\)/.test(note)
    || /^The owner's exception of 20 Dec 2026:/.test(note)
    || /^Not a party:/.test(note)
    || /Wikipedia has no colour for it: the site's own colour kept\.$/.test(note)));
  assert.deepEqual(unsourced, []);
});

test('no name-keyed palette holds a colour of its own for a party the authority has', () => {
  const drift = ['elections', 'mapLocal', 'mapRoi', 'viewer'].flatMap((palette) => palettes[palette]
    .filter((/** @type {any} */ row) => (row.id ? !colourOf(row.id) : colourOf(resolve(row.party).id) && resolve(row.party).id !== 'catholic-democrats'))
    .map((/** @type {any} */ row) => `${palette}: ${row.party}`));
  assert.deepEqual(drift, []);
  for (const palette of /** @type {const} */ (['mapLocal', 'mapRoi', 'viewer'])) {
    for (const [name, colour] of paletteColours(registry, palette)) assert.match(colour, /^#[0-9a-f]{6}$/i, `${palette}: ${name}`);
  }
});

test('every name of the election palette has its own party\'s colour', () => {
  const { colours, fileWins } = electionNameColours(registry);
  const open = new Set(fileWins);
  const own = new Set(palettes.elections.map((/** @type {any} */ row) => row.party));
  for (const [name, colour] of colours) {
    if (!open.has(name) && !own.has(name)) assert.equal(colour, colourOf(resolve(name).id), name);
  }
});

test('the owner\'s exceptions: the SDLP\'s green, the loyalist coalitions near the TUV, Sinn Féin\'s two greens', () => {
  assert.equal(partyColourForId('sdlp'), '#2aa82c');
  assert.equal(partyColourForId('tuv'), '#201863');
  for (const label of ['Loyalist', 'United Loyalist', 'Loyalist Coalition', 'United Loyalist Coalition', 'Unionist Loyalist', 'United Unionist']) {
    const { partyId, colour } = stamped(label, 'local-government', '1973-05-30').candidates[0];
    assert.match(String(rows.find((row) => row.party === partyId)?.when?.find((when) => when.colour === colour)?.note || rows.find((row) => row.party === partyId)?.note), /^The owner's exception of 20 Dec 2026: the loyalist coalitions/, label);
  }
  assert.equal(stamped('West Belfast Loyalist Coalition', 'northern-ireland-assembly', '1973-06-28').candidates[0].colour, '#123e86');
  // The label after 1973, and the party of 1998, are not those coalitions.
  assert.equal(stamped('Loyalist', 'local-government', '1977-05-18').candidates[0].colour, '#ffd700');
  assert.equal(stamped('United Unionist Assembly Party', 'northern-ireland-assembly', '1998-06-25').candidates[0].colour, '#888888');
  assert.equal(partyColourForId('sinn-fein'), '#326760');
  assert.equal(mapFillColours(registry).names.find(([name]) => name === 'Sinn Féin')?.[1], '#008c72');
});

test('a candidacy and its contest take the registry\'s colour, whatever the result file says', () => {
  const uup = stamped('UUP', 'northern-ireland-assembly', '2022-05-05', '#48a5ee');
  assert.equal(uup.candidates[0].colour, '#6ca8c9');
  assert.equal(uup.colour, '#6ca8c9');
  assert.equal(uup.leadingColour, '#6ca8c9');
  assert.equal(resolvePartyColour('UUP', '#48a5ee'), '#6ca8c9');
  assert.equal(mainPanePartyColour('UUP', '#48a5ee'), '#6ca8c9');
  assert.equal(stamped('Nobody In Particular', 'northern-ireland-assembly', '2022-05-05').candidates[0].colour, '#123456', 'a party with no colour keeps its file\'s');
});

test('the Greens take the colour of their jurisdiction\'s party', () => {
  const ni = stamped('Green', 'northern-ireland-assembly', '2022-05-05', '#22ac6f');
  const irish = stamped('Green', 'dail-eireann', '2024-11-29', '#8dc63f');
  assert.deepEqual([ni.candidates[0].partyId, ni.candidates[0].colour, ni.colour], ['green', '#8dc63f', '#8dc63f']);
  assert.deepEqual([irish.candidates[0].partyId, irish.candidates[0].colour], ['green', '#22ac6f']);
  // The stamped colour is kept by every reader.
  assert.equal(mainPanePartyColour('Green', '#8dc63f'), '#8dc63f');
  assert.equal(mainPanePartyColour('Green', '#22ac6f', true), '#22ac6f');
  assert.equal(summaryPartyColour({ partyId: 'green', party: 'Green' }, new Map([['#8dc63f', 2]])), '#8dc63f');
  assert.equal(summaryPartyColour({ partyId: 'green', party: 'Green' }), '#22ac6f');
  // With no candidacy to hand the map's own palette says which.
  assert.equal(knownPartyColour('Green Party', false), '#8dc63f');
  assert.equal(knownPartyColour('Green Party', true), '#22ac6f');
});

test('a label only its brackets tell from another party\'s has its own colour', () => {
  assert.equal(partyColour('Communist Party of Ireland'), '#e3170d');
  assert.equal(partyColour('Communist Party of Ireland (Marxist-Leninist)'), '#660000');
  assert.equal(resolvePartyColour('Labour Party (UK)', '#123456'), '#e41c3e');
});

// C22 (owner, 22 Dec 2026): on map area fills only, a stronger UUP blue (his choice A) and a darker Independent
// grey, as Sinn Féin's map fill is. Chosen by measurement (CIEDE2000 at the fill opacities over the
// default base map, normal vision and three colour blindnesses):
// research/w61-colours/fills.json in the wave's intake folder.
test('the map fills: UUP and Independents darker on map areas only; dots, tables and labels keep Wikipedia\'s colour', () => {
  const fills = new Map(/** @type {Array<{ party: string, colour: string }>} */ (palettes.mapFill).map((row) => [row.party, row.colour]));
  assert.equal(fills.get('uup'), '#48a5ee');
  assert.equal(fills.get('independent'), '#a1a09b');
  assert.equal(fills.get('sinn-fein'), '#008c72');
  for (const id of fills.keys()) assert.ok(rows.some((row) => row.party === id), `${id} has a party colour row`);
  // By name, and by the party's own colour where a label resolves only in context (a council's "Unionist").
  assert.equal(mapFillColour('UUP', '#6ca8c9'), '#48a5ee');
  assert.equal(mapFillColour('Ulster Unionist Party', '#6ca8c9'), '#48a5ee');
  assert.equal(mapFillColour('Unionist', '#6ca8c9'), '#48a5ee');
  assert.equal(mapFillColour('Independent', '#dcdcdc'), '#a1a09b');
  assert.equal(mapFillColour('Ind', '#dcdcdc'), '#a1a09b');
  // Other parties keep their colour; a bracketed label is not read as the party it names.
  assert.equal(mapFillColour('DUP', '#d46a4c'), '#d46a4c');
  assert.equal(mapFillColour('Independent Unionist', '#aadfff'), '#aadfff');
  assert.equal(mapFillColour('Pro-Treaty Sinn Féin', '#326760'), '#326760');
  // Everywhere but the map's areas: Wikipedia's colour.
  assert.equal(partyColourForId('uup'), '#6ca8c9');
  assert.equal(partyColourForId('independent'), '#dcdcdc');
  assert.equal(stamped('UUP', 'local-government', '2005-05-05').candidates[0].colour, '#6ca8c9');
  assert.equal(stamped('Independent', 'local-government', '2005-05-05').candidates[0].colour, '#dcdcdc');
  assert.equal(summaryPartyColour({ partyId: 'uup', party: 'UUP' }), '#6ca8c9');
  assert.equal(mainPanePartyColour('Independent', '#123456'), '#dcdcdc');
});

test('the four parties that had no row: Wikipedia\'s colour where it has one, else grey', () => {
  assert.equal(partyColourForId('labour-party-of-northern-ireland-1985'), '#dc241f');
  assert.equal(partyColourForId('militant-labour'), '#ed1941');
  assert.equal(partyColourForId('antrim-labour-leag'), '#6b7280');
  assert.equal(partyColourForId('fer-lab-league'), '#6b7280');
  // The six ids of w61-facts: Independent Loyalist keeps the site's own blue (an independent's
  // label, not a loyalist coalition of the early 1970s); the five Labour names of 1997 are grey.
  assert.equal(partyColourForId('independent-loyalist'), '#1e90ff');
  assert.equal(stamped('Independent Loyalist', 'northern-ireland-assembly', '1973-06-28').candidates[0].colour, '#1e90ff');
  for (const id of ['community-labour', 'upper-bann-labour', 'foyle-labour', 'labour-foyle-c-l-p', 'east-belfast-labour']) assert.equal(partyColourForId(id), '#6b7280', id);
  assert.equal(stamped('Labour (Foyle C.L.P.)', 'local-government', '1997-05-21', '#dc241f').candidates[0].colour, '#6b7280');
});

// A parallel stream (w61-facts) adds party labels: a label the registry does not know yet, or a
// party with no colour row, must fall back cleanly, never throw or take another party's colour.
test('an unknown party falls back cleanly everywhere', () => {
  const label = 'A Party Nobody Has Heard Of (1999)';
  // The resolver makes it an id of its own, which has no colour.
  assert.ok(!colourOf(resolve(label).id));
  const result = stamped(label, 'local-government', '2005-05-05', '#abcdef');
  assert.equal(result.candidates[0].colour, '#abcdef', 'the file\'s colour stays');
  const bare = stamped(label, 'local-government', '2005-05-05', '');
  assert.ok(!bare.candidates[0].colour || /^#[0-9a-f]{6}$/i.test(bare.candidates[0].colour));
  assert.equal(resolvePartyColour(label, '#abcdef'), '#abcdef');
  assert.equal(mapFillColour(label, '#abcdef'), '#abcdef');
  assert.equal(mapFillColour(label, ''), '');
  assert.equal(mapFillColour(undefined, undefined), undefined);
  assert.match(String(summaryPartyColour({ party: label })), /^#[0-9a-f]{6}$/i);
  assert.match(String(summaryPartyColour({ partyId: resolve(label).id, party: label })), /^#[0-9a-f]{6}$/i);
  assert.match(String(mainPanePartyColour(label, '')), /^#[0-9a-f]{6}$/i);
  assert.ok(!partyColourForId('no-such-party-id'));
});

test('every row of a contest that names a party has the candidates\' colour, not the result file\'s', () => {
  const label = 'Nationalist Party (Northern Ireland)';
  const row = () => [{ Party_Name: label, Party_Colour: '#B9A8F0' }, { Party_Name: 'Alliance Party of Northern Ireland', Party_Colour: '#123456' }, { Party_Name: '', Party_Colour: '#abcdef' }];
  const result = /** @type {any} */ ({
    candidates: [{ name: 'A Candidate', party: label, colour: '#B9A8F0' }],
    countGroup: row(),
    animationPayload: { Constituency: { countGroup: row() } },
    elected: [{ name: 'A Candidate', party: label, colour: '#B9A8F0' }],
  });
  stampCandidateParties([result], { bodySlug: 'local-government', date: '1973-05-30' });
  assert.equal(result.candidates[0].colour, '#32cd32');
  // A party of the count with no candidate row of its label takes the registry's; a row with no party is left.
  const want = ['#32cd32', colourOf(resolve('Alliance Party of Northern Ireland').id), '#abcdef'];
  assert.deepEqual(result.countGroup.map((/** @type {any} */ r) => r.Party_Colour), want);
  assert.deepEqual(result.animationPayload.Constituency.countGroup.map((/** @type {any} */ r) => r.Party_Colour), want);
  assert.equal(result.elected[0].colour, '#32cd32');
});

test('the map pane: a name two parties have shows the colour its candidates have in the election open', () => {
  const election = (/** @type {string} */ party, /** @type {string} */ body, /** @type {string} */ date) => ({ results: [stamped(party, body, date)] });
  const of1918 = election('Nationalist Party', 'dail-eireann', '1918-12-14');
  const of1973 = election('Nationalist Party', 'local-government', '1973-05-30');
  assert.equal(stampedPartyColour(of1918, 'Nationalist Party'), '#99ff66');
  assert.equal(stampedPartyColour(of1973, 'nationalist party'), '#32cd32');
  assert.equal(stampedPartyColour(of1973, 'Sinn Féin'), '');
  assert.equal(stampedPartyColour(null, 'Nationalist Party'), '');
  // A label folded into a party, with no election to hand.
  assert.equal(mainPanePartyColour('Communist (Marxist-Leninist)', '', false), '#660000');
  assert.equal(mainPanePartyColour('Irish Independence Party', '', false), '#32cd32');
});
