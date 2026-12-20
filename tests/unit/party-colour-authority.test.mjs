// One authority for party colours (owner, 20 Dec 2026): Wikipedia's colour for each party, but the
// SDLP's last green before it turned red and, for the loyalist coalitions of the early 1970s,
// shades close to the TUV's. Read by party id from data/registries/parties/palettes.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import { partyColour, partyColourForId, resolvePartyColour, summaryPartyColour } from '@civgraph/core/election-domain.mjs';
import { knownPartyColour, mainPanePartyColour } from '@civgraph/map/election/palette.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyColours, createPartyResolver, electionNameColours, paletteColours } from '@civgraph/registries/party-resolver.mjs';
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
  assert.deepEqual(paletteColours(registry, 'mapFill'), [['sinn fein', '#008c72']]);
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
