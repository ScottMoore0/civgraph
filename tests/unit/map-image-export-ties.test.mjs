// The map image export draws a tie for most seats in stripes, as the map does, with one generic
// stripes row in its key (owner, 13 Dec 2026, w53-display-fixes).
import test from 'node:test';
import assert from 'node:assert/strict';

const { electionColouring } = await import('@civgraph/map/app/map-image-export.js');
const { MODE_HINTS } = await import('@civgraph/map/views/mode-hints.mjs');

/** A fake election manager: two areas, North Antrim tied (SF, DUP), East Antrim won by DUP. */
function fakeApp(mode = 'winner') {
  const results = [
    { constituency: 'North Antrim', winnerParty: 'Sinn Féin' },
    { constituency: 'East Antrim', winnerParty: 'DUP' },
  ];
  return {
    elections: {
      activeBundle: { sourceMapId: 'm', displayTitle: 'Assembly 2022', date: '2022-05-05' },
      activeEntry: { displayTitle: 'Assembly 2022' },
      activeMode: mode,
      resultsByLayer: new Map([['m', results]]),
      getActiveElectionStyleSourceMapId: () => 'm',
      findResultForFeature: (/** @type {unknown} */ _r, /** @type {{ name: string }} */ t) => results.find((r) => r.constituency === t.name) || null,
      colourForMode: (/** @type {string} */ _m, /** @type {{ winnerParty: string }} */ r) => (r.winnerParty === 'DUP' ? '#d46a4c' : '#008c72'),
      tieStripes: (/** @type {string} */ m) => (m === 'winner' ? { tied: [{ result: results[0], lead: { kind: 'shared' }, colours: ['#d46a4c', '#008c72'] }] } : null),
    },
  };
}

test('a tied area is filled with its stripes; the key has one generic stripes row and counts it apart', () => {
  const election = electionColouring(fakeApp(), ['m']);
  assert.ok(election);
  const tied = election.colourFor({}, 'North Antrim');
  assert.deepEqual(tied, { colour: 'url(#TieStripes1)', party: '', matched: true });
  assert.equal(election.colourFor({}, 'East Antrim').party, 'DUP');
  const legend = election.legend();
  assert.deepEqual(legend.map((row) => [row.party.slice(0, 7), row.count, Boolean(row.pattern)]), [['DUP', 1, false], ['Shared:', 1, true]]);
  assert.match(election.patternDefs(), /^<pattern id="TieStripes1" [^>]*>(<rect [^>]*#d46a4c[^>]*\/>)(<rect [^>]*#008c72[^>]*\/>)<\/pattern>$/);
  assert.equal(election.hint, MODE_HINTS.winner);
});

test('the leading-party mode draws no stripes', () => {
  const election = electionColouring(fakeApp('leadingParty'), ['m']);
  assert.ok(election);
  assert.equal(election.patternDefs(), '');
  assert.equal(election.hint, MODE_HINTS.leadingParty);
});
