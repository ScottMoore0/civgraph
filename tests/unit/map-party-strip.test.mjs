// The party strip above the map's timeline (packages/map/src/views/party-strip-view.mjs): owner-approved
// 28 Nov 2026, with an election's other keys since 9 Dec 2026.
//   node --test map-party-strip.test.mjs (from the unit tests' folder)
import test from 'node:test';
import assert from 'node:assert/strict';

const { electionNotesHtml, partyStripGroup, partyStripHtml, partyChipText, partyStripCountLabel, legendCount } = await import('@civgraph/map/views/party-strip-view.mjs');
const { PARTY_STRIP_SAMPLE } = await import('@civgraph/map/views/specimens.mjs');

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

test('a colour ramp with no seats has no chips', () => {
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

test('the strip has the keys that are not a party: the colour scale first, the rest behind a button', () => {
  const ramp = { title: 'Turnout', low: '35%', high: '80%', gradient: 'linear-gradient(90deg, red, blue)' };
  const notes = [{ kind: 'note', text: 'Deeper colour: a larger share of the vote' }, { kind: 'hatch', text: 'Results not available or incomplete', count: 2 }];
  const html = partyStripHtml({ ...PARTY_STRIP_SAMPLE, ramp, notes, coloured: 'Areas coloured by party holding the seats' });
  assert.match(html, /^<p class="test2-party-strip__ramp"><b>Turnout<\/b> <span>35%<\/span>/);
  assert.match(html, /data-election-notes[^>]*>(?:<i class="test2-map-legend__swatch test2-map-legend__swatch--hatch" aria-hidden="true"><\/i>)<span>Key</);
  assert.match(electionNotesHtml({ ...PARTY_STRIP_SAMPLE, notes }), /Results not available or incomplete<\/span><span class="test2-map-legend__count">2</);
  assert.match(html, /title="Areas coloured by party holding the seats\. One dot per seat/);
  // A scale with no seats: the scale and the download alone.
  const alone = partyStripHtml({ groups: [], ramp, seatDots: false, bars: false, electionMapId: 'x' });
  assert.match(alone, /__ramp[\s\S]*data-map-image-export="x"/);
  assert.doesNotMatch(alone, /<ul/);
});

test('the key heading says what the colours are based on, on hover and for a screen reader (owner, 13 Dec 2026)', async () => {
  const { MODE_HINTS } = await import('@civgraph/map/views/mode-hints.mjs');
  const item = { party: 'Sinn Féin', abbreviation: 'SF', name: 'Sinn Féin', colour: '#326760', count: 3 };
  const won = partyStripHtml({ groups: [{ label: null, count: 'constituencies-won', items: [item] }], seatDots: false, bars: false, electionMapId: null });
  assert.ok(won.includes(`title="${MODE_HINTS.winner}"`));
  assert.ok(won.includes(`<span class="visually-hidden">. ${MODE_HINTS.winner}</span>`));
  assert.ok(won.includes('>Constituencies won</span>'), 'the heading itself is unchanged');
  const led = partyStripHtml({ groups: [{ label: null, count: 'constituencies-led', items: [item] }], seatDots: false, bars: false, electionMapId: null });
  assert.ok(led.includes(`title="${MODE_HINTS.leadingParty}"`));
  const seats = partyStripHtml({ groups: [{ label: null, count: 'seats', items: [item] }], seatDots: false, bars: false, electionMapId: null });
  assert.ok(!seats.includes(MODE_HINTS.winner));
});
