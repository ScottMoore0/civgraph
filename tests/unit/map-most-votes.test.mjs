// The map's "Most votes" colouring and the party strip's switch to it (owner, 20 Dec 2026). The
// count itself is core's vote-lead.mjs (vote-lead.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';

const { MODE_LABELS, colourForMode, modeParty } = await import('@civgraph/map/election/palette.mjs');
const { offeredModes, stylingModeFor } = await import('@civgraph/map/election/panel-model.mjs');
const { STRIPE_WORDS, UNOPPOSED_NOTE, tieKeyNotes, voteStripes } = await import('@civgraph/map/election/tie-stripes.mjs');
const { partyStripHtml } = await import('@civgraph/map/views/party-strip-view.mjs');
const { constituencyCardHtml, constituencyCardModel } = await import('@civgraph/map/views/election-hover-card.mjs');
const { MODE_HINTS } = await import('@civgraph/map/views/mode-hints.mjs');
const { MAP_COLOURS } = await import('@civgraph/map/views/colours.mjs');
const { electionColouring } = await import('@civgraph/map/app/map-image-export.js');
const { mapFillColour, partyColour } = await import('@civgraph/core/election-domain.mjs');
const { rgbaOf, stripeImage, stripePatternSvg } = await import('@civgraph/core/seat-ties.mjs');
const { voteLead } = await import('@civgraph/core/vote-lead.mjs');
const { PARTY_STRIP_SAMPLE } = await import('@civgraph/map/views/specimens.mjs');
const { stampCandidateParties } = await import('../../scripts/build/election-manifest/corrections.mjs');

/** @typedef {import('@civgraph/core/election-view-model.mjs').ElectionResult} ElectionResult */
/** @param {string} constituency @param {Array<[string, number | null, number?]>} rows party, votes, seats @param {object} [more] @returns {any} */
const area = (constituency, rows, more = {}) => ({
  constituency, matched: true, seatsTotal: rows.reduce((n, [, , seats = 0]) => n + seats, 0), winnerParty: rows[0]?.[0], leadingParty: rows[0]?.[0], ...more,
  candidates: rows.map(([party, firstPrefs, seats = 0], i) => ({ name: `C${i}`, party, firstPrefs, elected: seats > 0, ...(more && 'unopposed' in more ? { unopposed: true } : {}) })),
  elected: rows.filter(([, , seats = 0]) => seats > 0).map(([party], i) => ({ name: `C${i}`, party, elected: true }))
});
const ordinary = ['winner', 'leadingParty', 'voteShare', 'turnout'];

test('offered after the default where an election has votes by party; the default is unchanged', () => {
  const entry = { stylingModes: ordinary, contestType: 'election' };
  assert.deepEqual(offeredModes(entry), ['winner', 'topVotes', 'leadingParty', 'voteShare', 'turnout']);
  assert.equal(stylingModeFor(entry, 'winner'), 'winner');
  assert.equal(stylingModeFor(entry, ''), 'winner');
  assert.equal(stylingModeFor(entry, 'topVotes'), 'topVotes');
  assert.equal(MODE_LABELS.topVotes, 'Most votes');
  assert.deepEqual(entry.stylingModes, ordinary, 'the entry itself is not changed');
});

test('not offered in a referendum, a presidential election by area, or without votes on record; a mode carried there falls back', () => {
  for (const entry of [
    { stylingModes: ordinary, contestType: 'referendum' },
    { stylingModes: ordinary, contestType: 'election', geographyModes: [{ dataKind: 'area-results' }, { dataKind: 'results' }] },
    { stylingModes: ['winner'], contestType: 'election' },
  ]) {
    assert.ok(!offeredModes(entry).includes('topVotes'), JSON.stringify(entry));
    assert.equal(stylingModeFor(entry, 'topVotes'), 'winner');
  }
  assert.deepEqual(offeredModes(null), []);
});

test('an area takes the colour of the party with most votes, from the party registry, not of the seat leader', () => {
  const result = area('North Down', [['DUP', 900, 2], ['Alliance', 1200, 1]]);
  assert.equal(modeParty('winner', result), 'DUP');
  assert.equal(modeParty('topVotes', result), 'Alliance');
  assert.equal(colourForMode('topVotes', result, false), mapFillColour('Alliance', partyColour('Alliance')));
  assert.notEqual(colourForMode('topVotes', result, false), colourForMode('winner', result, false));
});

test('returned unopposed: coloured by seats as the default mode is', () => {
  const result = area('Larne', [['DUP', null, 1]], { unopposed: true });
  assert.equal(modeParty('topVotes', result), 'DUP');
  assert.equal(colourForMode('topVotes', result, false), colourForMode('winner', result, false));
  assert.deepEqual(voteStripes([result], () => '#111111'), []);
});

test('level on votes is striped in both parties\' colours; missing votes are grey bars; each keyed once', () => {
  const results = [area('A', [['UUP', 100, 1], ['DUP', 100, 1]]), area('B', [['UUP', 50, 1], ['DUP', null]]), area('C', [['UUP', 5, 1], ['DUP', 9]]), area('D', [['UUP', null, 1], ['DUP', null]])];
  const stripes = voteStripes(results, (_r, party) => (party === 'DUP' ? '#d46a4c' : '#48a5ee'));
  assert.deepEqual(stripes.map((s) => [s.result.constituency, s.lead.kind, s.colours]), [
    ['A', 'votes', ['#d46a4c', '#48a5ee']],
    ['B', 'no-votes', [MAP_COLOURS.noFigure, 'transparent']],
    ['D', 'no-votes', [MAP_COLOURS.noFigure, 'transparent']]
  ]);
  assert.deepEqual(tieKeyNotes(stripes).map((n) => [n.text, n.count]), [[STRIPE_WORDS['votes'], 1], [STRIPE_WORDS['no-votes'], 2]]);
  for (const result of [results[0], results[1]]) assert.equal(modeParty('topVotes', result), '', 'no party is credited with it');
});

test('unopposed and tied for seats keeps the seat stripes; a council\'s row does not; the forum\'s regional list is no area', () => {
  const both = area('Two seats', [['UUP', null, 1], ['DUP', null, 1]], { unopposed: true });
  assert.equal(voteStripes([both], () => '#111111').length, 1);
  assert.equal(voteStripes([both], () => '#111111', { seatTies: false }).length, 0);
  assert.deepEqual(voteStripes([/** @type {any} */ ({ constituency: 'Northern Ireland', matched: true, forum: { totals: { is_regional_listing: true } } })], () => '#111111'), []);
});

test('a council\'s row is the votes of all its contests together', () => {
  const council = { ...area('Belfast', []), winnerParty: 'SDLP', memberResults: [area('x', [['SDLP', 100, 3], ['DUP', 90, 2]]), area('y', [['DUP', 80, 3], ['SDLP', 20, 1]])] };
  assert.equal(modeParty('topVotes', council), 'DUP');
  assert.equal(colourForMode('topVotes', council, false), mapFillColour('DUP', partyColour('DUP')));
});

// B20 (owner, 22 Dec 2026): Independents stay added together as one group under "Most votes", as
// the build stamps them (every Independent label to the one party id), in an area and a council.
test('Independents are one group under Most votes, however their label is printed', () => {
  const contest = area('x', [['Independent', 400, 1], ['Ind', 400, 1], ['DUP', 1000, 1], ['Independent Unionist', 300, 0], ['Independent', 400, 0]]);
  stampCandidateParties([contest], { bodySlug: 'local-government', date: '2005-05-05' });
  assert.deepEqual(contest.candidates.map((/** @type {any} */ c) => c.partyId), ['independent', 'independent', 'dup', 'independent-unionist', 'independent']);
  assert.deepEqual(voteLead([contest]), { kind: 'one', parties: ['Independent'], votes: 1200, total: 2500 });
  assert.equal(modeParty('topVotes', contest), 'Independent');
  assert.equal(colourForMode('topVotes', contest, false), '#a1a09b');
  // A council's row: Independents of two contests together.
  const other = area('y', [['DUP', 500, 1], ['Independent', 450, 1]]);
  stampCandidateParties([other], { bodySlug: 'local-government', date: '2005-05-05' });
  const council = { ...area('Fermanagh', []), winnerParty: 'DUP', memberResults: [contest, other] };
  assert.equal(modeParty('topVotes', council), 'Independent');
  // Unstamped, two spellings of one label still count together.
  assert.equal(voteLead([area('z', [['Independent', 10], ['independent', 10], ['DUP', 15]])]).votes, 20);
});

test('a clear stripe: no bytes on the map, no band in the SVG', () => {
  assert.deepEqual(rgbaOf('transparent'), [0, 0, 0, 0]);
  const { data } = stripeImage(['#888888', 'transparent']);
  const alphas = new Set([...data].filter((_, i) => i % 4 === 3));
  assert.deepEqual([...alphas].sort(), [0, 255]);
  assert.equal((stripePatternSvg('p', ['#888888', 'transparent']).match(/<rect /g) || []).length, 1);
});

test('the switch: a named group of two buttons, the one shown pressed, neither in another mode, none where not offered', () => {
  const html = (/** @type {string | null} */ mode) => partyStripHtml({ ...PARTY_STRIP_SAMPLE, mode, colourings: mode ? { mode } : null });
  const pressed = (/** @type {string} */ s) => [...s.matchAll(/data-election-colouring="(\w+)" aria-pressed="(\w+)" aria-label="([^"]+)"/g)].map((m) => m.slice(1));
  assert.match(html('winner'), /role="group" aria-label="Colour the map by"/);
  assert.deepEqual(pressed(html('winner')), [['topVotes', 'false', 'Most votes'], ['winner', 'true', 'Most seats']]);
  assert.deepEqual(pressed(html('topVotes')), [['topVotes', 'true', 'Most votes'], ['winner', 'false', 'Most seats']]);
  assert.deepEqual(pressed(html('turnout')).map((b) => b[1]), ['false', 'false']);
  assert.ok(!html(null).includes('data-election-colouring'));
});

test('the hover card names who has most votes, only when the map is coloured by it', () => {
  const describe = (/** @type {string} */ label) => ({ label, name: label, colour: '#111111' });
  const result = area('Foyle', [['SDLP', 100, 1], ['Sinn Féin', 200]]);
  const card = (/** @type {any} */ lead) => constituencyCardHtml(constituencyCardModel(result, /** @type {any} */ ({ describe, lead })));
  assert.match(card(voteLead([result])), /<dt>Most votes<\/dt><dd>.*Sinn Féin/);
  assert.match(card(voteLead([area('F', [['SDLP', null, 1], ['PUP', null]])])), /<dt>Most votes<\/dt><dd>votes not recorded</);
  assert.ok(!card(null).includes('Most votes'));
});

test('the SVG export follows the mode: its parties, stripes, the unopposed line and the hint', () => {
  const results = [area('A', [['DUP', 10, 1], ['Alliance', 20]]), area('B', [['UUP', 5, 1], ['DUP', 5]]), area('C', [['UUP', null, 1]], { unopposed: true })];
  const election = electionColouring(/** @type {any} */ ({ elections: {
    activeBundle: { sourceMapId: 'm', displayTitle: 'T', date: '1973' }, activeEntry: {}, activeMode: 'topVotes',
    resultsByLayer: new Map([['m', results]]), getActiveElectionStyleSourceMapId: () => 'm',
    findResultForFeature: (/** @type {unknown} */ _r, /** @type {{ name: string }} */ t) => results.find((r) => r.constituency === t.name) || null,
    colourForMode: (/** @type {string} */ mode, /** @type {ElectionResult} */ r) => colourForMode(mode, r, false),
    tieStripes: () => ({ tied: voteStripes(results, () => '#48a5ee') })
  } }), ['m']);
  assert.ok(election);
  assert.equal(election.colourFor({}, 'A').party, 'Alliance');
  assert.match(election.colourFor({}, 'B').colour, /^url\(#TieStripes1\)$/);
  assert.equal(election.colourFor({}, 'C').party, 'UUP');
  assert.deepEqual(election.legend().map((r) => [r.party, r.count]), [['Alliance', 1], ['UUP', 1], [STRIPE_WORDS['votes'], 1], [UNOPPOSED_NOTE, 1]]);
  assert.equal(election.modeLabel, 'party with the most votes');
  assert.equal(election.hint, MODE_HINTS['topVotes']);
});
