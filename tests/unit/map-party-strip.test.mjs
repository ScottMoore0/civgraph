// The party strip above the map's timeline (packages/map/src/views/party-strip-view.mjs) and the
// legend box it took the parties from (legend-view.mjs, partyStrip): owner-approved 28 Nov 2026.
//   node --test map-party-strip.test.mjs (from the unit tests' folder)
import test from 'node:test';
import assert from 'node:assert/strict';

const { partyStripGroup, partyStripHtml, partyChipText, partyStripCountLabel, legendCount } = await import('@civgraph/map/views/party-strip-view.mjs');
const { legendBodyHtml, electionKeptInBox, legendSummaryText } = await import('@civgraph/map/views/legend-view.mjs');
const { LEGEND_SAMPLE, PARTY_STRIP_SAMPLE } = await import('@civgraph/map/views/specimens.mjs');

const NAMES = { ff: ['FF', 'Fianna Fáil', '#66bb66'], sf: ['SF', 'Sinn Féin', '#326760'], fg: ['FG', 'Fine Gael', '#6699ff'], ind: ['Ind', 'Independent', '#dddddd'] };
/** @param {string} party */
const describe = (party) => {
  const [abbreviation, name, colour] = NAMES[/** @type {keyof typeof NAMES} */ (party)] || [party, party, '#999999'];
  return { abbreviation, name, colour };
};

test('a group counts seats won, largest first, and leaves out parties with none', () => {
  const group = partyStripGroup({
    seatRows: [{ party: 'fg', seats: 38 }, { party: 'ff', seats: 48 }, { party: 'lab', seats: 0 }, { party: 'sf', seats: 39 }],
    legend: { title: 'Winner', unit: 'constituency', items: [{ party: 'ff', abbreviation: 'FF', name: 'Fianna Fáil', colour: '#66bb66', count: 12 }], ramp: null, seats: true },
    describe
  });
  assert.equal(group?.count, 'seats');
  assert.deepEqual(group?.items.map((item) => [item.abbreviation, item.count]), [['FF', 48], ['SF', 39], ['FG', 38]]);
  assert.equal(group?.items[0]?.name, 'Fianna Fáil');
  assert.equal(group?.items[0]?.colour, '#66bb66');
});

test('a party listed twice (two spellings normalised to one) is one chip', () => {
  const group = partyStripGroup({ seatRows: [{ party: 'ind', seats: 3 }, { party: 'ind', seats: 2 }], describe });
  assert.deepEqual(group?.items.map((item) => item.count), [5]);
});

test('with no seats counted, the legend rows are kept and labelled for what they count', () => {
  const legend = { title: 'Winner', unit: 'area', items: [{ party: 'x', abbreviation: 'MDH', name: 'Michael D. Higgins', colour: '#123456', count: 20 }, { party: 'y', abbreviation: 'SG', name: 'Seán Gallagher', colour: '#654321', count: 23 }], ramp: null, seats: false };
  const group = partyStripGroup({ seatRows: [], legend, describe });
  assert.equal(group?.count, 'areas-won');
  assert.deepEqual(group?.items.map((item) => item.name), ['Seán Gallagher', 'Michael D. Higgins']);
  assert.equal(partyStripCountLabel('areas-won'), 'Areas won');
  assert.equal(partyChipText(/** @type {any} */ (group?.items[1]), 'areas-won'), 'Michael D. Higgins: 20 areas won');
  assert.equal(legendCount({ title: 'Leading party', unit: 'constituency', items: [], ramp: null, seats: false }), 'constituencies-led');
  assert.equal(legendCount({ title: 'Votes', unit: 'council', items: [], ramp: null, seats: false }), 'councils-led');
});

test('a colour ramp with no seats has no strip', () => {
  assert.equal(partyStripGroup({ seatRows: [], legend: { title: 'Turnout', items: [], ramp: { low: '35%', high: '80%', gradient: '' }, seats: false }, describe }), null);
  assert.equal(partyStripHtml(null), '');
  assert.equal(partyStripHtml({ groups: [{ label: null, count: 'seats', items: [] }], seatDots: false, bars: false, electionMapId: null }), '');
});

test('the markup: a labelled, focusable list; each chip names its party and count in words', () => {
  const html = partyStripHtml(PARTY_STRIP_SAMPLE);
  assert.match(html, /<p class="test2-party-strip__heading" id="electionPartyStripHeading"><span class="test2-party-strip__dots" aria-hidden="true">/);
  assert.match(html, /<span>Seats won<\/span><span class="visually-hidden">\. One dot per seat on the map/);
  assert.match(html, /<ul class="test2-party-strip__list" tabindex="0" aria-labelledby="electionPartyStripHeading"/);
  assert.match(html, /<li class="test2-party-strip__chip" title="Fianna Fáil: 48 seats" data-party="fianna fail">/);
  assert.match(html, /<span class="test2-party-strip__label" aria-hidden="true">FF<\/span><span class="test2-party-strip__count" aria-hidden="true">48<\/span><span class="visually-hidden">Fianna Fáil: 48 seats<\/span>/);
  assert.match(html, /title="Green Party: 1 seat"/, 'one seat, singular');
  assert.match(html, /data-map-image-export="election-dil-ireann-2024-11-29"/);
  assert.equal((html.match(/class="test2-party-strip__chip"/g) || []).length, PARTY_STRIP_SAMPLE.groups[0]?.items.length);
  // Party names are text, never markup.
  const hostile = partyStripHtml({ groups: [{ label: null, count: 'seats', items: [{ party: '<b>', abbreviation: '<i>', name: '"x"', colour: '#000000', count: 1 }] }], seatDots: false, bars: false, electionMapId: null });
  assert.doesNotMatch(hostile, /<b>|<i>/);
  assert.match(hostile, /&quot;x&quot;: 1 seat/);
});

test('a grouped entry: a labelled group a member', () => {
  const html = partyStripHtml({
    groups: [
      { label: 'Panel A', count: 'seats', items: [{ party: 'ff', abbreviation: 'FF', name: 'Fianna Fáil', colour: '#66bb66', count: 2 }] },
      { label: 'Panel B', count: 'seats', items: [{ party: 'fg', abbreviation: 'FG', name: 'Fine Gael', colour: '#6699ff', count: 3 }] }
    ],
    seatDots: false, bars: false, electionMapId: null
  });
  assert.deepEqual([...html.matchAll(/test2-party-strip__group-label">([^<]+)</g)].map((m) => m[1]), ['Panel A', 'Panel B']);
});

test('with the strip, the legend box keeps only what is not a party list', () => {
  const html = legendBodyHtml({ ...LEGEND_SAMPLE, partyStrip: true });
  assert.doesNotMatch(html, /test2-map-legend__abbr">\(FF\)/, 'no party rows');
  assert.doesNotMatch(html, /One dot per seat/, 'the seat-dot note is in the strip');
  assert.doesNotMatch(html, /data-map-image-export/, 'the SVG download is in the strip');
  assert.match(html, /Constituencies coloured by winner/, 'the hatching keeps its heading');
  assert.match(html, /Results not available or incomplete/);
  assert.match(html, /data-census-legend="census-1911-population"/);
  // An election with parties and nothing else: the box has nothing of it.
  const plain = { ...LEGEND_SAMPLE.election, keyNotes: [] };
  assert.equal(legendBodyHtml({ election: plain, statistics: [], layers: [], showLayers: false, approximate: [], electionMapId: 'x', partyStrip: true }), '');
  assert.equal(electionKeptInBox(plain), false);
  // A ramp stays in the box.
  const ramp = { ...plain, items: [], title: 'Turnout', unit: undefined, ramp: { low: '35%', high: '80%', gradient: 'linear-gradient(90deg, red, blue)' } };
  assert.equal(electionKeptInBox(ramp), true);
  assert.match(legendBodyHtml({ election: ramp, statistics: [], layers: [], showLayers: false, approximate: [], electionMapId: 'x', partyStrip: true }), /test2-map-legend__ramp/);
  assert.equal(legendSummaryText(null, []), 'Legend');
});
