// Ties for most seats, shared by the Elections app's results map and the map app's Maps tab
// (packages/core/src/seat-ties.mjs; w53-display-fixes, owner 13 Dec 2026).
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TIE_PATTERNS, TIE_WORDS, TIES_LISTED, resultSeatLead, resultTiedParties, stripeGradient, stripeImage, stripePatternSvg, tieKeyEntries, tieKind, tieLabel, tieLabelHtml, tiePatternId, tieText, topOfSeats
} from '@civgraph/core/seat-ties.mjs';
import { NO_LABEL } from '@civgraph/core/election-domain.mjs';
import { MAP_PATTERNS, MAP_TEXT, TIES_LISTED as APP_TIES_LISTED, stripeImage as appStripeImage } from '../../site/apps/elections/lib/map-modes.js';
import { topOfSeats as appTopOfSeats } from '../../site/apps/elections/lib/most-seats.js';

test('the Elections app reads the one module: the rule, the words and the stripes are not copies', () => {
  assert.equal(appTopOfSeats, topOfSeats);
  assert.equal(appStripeImage, stripeImage);
  assert.equal(APP_TIES_LISTED, TIES_LISTED);
  assert.equal(MAP_TEXT.keyTies, TIE_WORDS.keyTies);
  assert.equal(MAP_TEXT.keyShared, TIE_WORDS.keyShared);
  for (const key of ['tieOne', 'tieMany', 'sharedOne', 'sharedMany', 'keyTie']) assert.equal(MAP_PATTERNS[key], TIE_PATTERNS[key], key);
});

test('the rule: the parties level at the top, a tie when more than one; shared in a contest of several seats', () => {
  const rows = [{ party: 'DUP', seats: 2, votes: 0 }, { party: 'Alliance', seats: 2, votes: 0 }, { party: 'UUP', seats: 1, votes: 0 }];
  assert.deepEqual(topOfSeats(rows).parties, ['DUP', 'Alliance']);
  assert.equal(topOfSeats([]).tie, false);
  assert.equal(tieKind(false, 5), 'one');
  assert.equal(tieKind(true, 5), 'shared');
  assert.equal(tieKind(true, 1), 'tie');
  assert.equal(tieKind(true, null), 'tie');
});

test('a result\'s lead: its elected in the summaries\' order (first preferences break no tie, they order it)', () => {
  const lead = resultSeatLead({ seatsTotal: 5, elected: [
    { party: 'DUP', firstPrefs: 6256 }, { party: 'Alliance', firstPrefs: 5000 }, { party: 'DUP', firstPrefs: 4000 },
    { party: 'Alliance', firstPrefs: 5900 }, { party: 'UUP', firstPrefs: 3000 }
  ] });
  assert.deepEqual(lead, { parties: ['Alliance', 'DUP'], seats: 2, tie: true, kind: 'shared' });
  assert.deepEqual(resultSeatLead({ elected: [{ party: 'X' }] }), { parties: ['X'], seats: 1, tie: false, kind: 'one' });
  assert.deepEqual(resultSeatLead({ elected: [] }).kind, 'none');
  assert.deepEqual(resultSeatLead(null).kind, 'none');
  // A result with its candidates only (the map app's): those elected, as summarizeResult finds them.
  assert.deepEqual(resultSeatLead({ seatsTotal: 2, candidates: [
    { name: 'A', party: 'SF', firstPrefs: 900, elected: true }, { name: 'B', party: 'DUP', firstPrefs: 800, elected: true }, { name: 'C', party: 'UUP', firstPrefs: 700, elected: false },
  ] }), { parties: ['SF', 'DUP'], seats: 1, tie: true, kind: 'shared' });
  // A blank party is "No label", as the result's winnerParty calls it.
  assert.deepEqual(resultSeatLead({ elected: [{ party: '' }] }).parties, [NO_LABEL]);
});

test('words, pattern ids and the key', () => {
  assert.equal(tiePatternId(['Sinn Féin', 'DUP']), 'tie:DUP|Sinn Féin');
  assert.equal(tiePatternId(['DUP', 'Sinn Féin']), tiePatternId(['Sinn Féin', 'DUP']));
  assert.equal(tieText({ parties: ['SF', 'DUP'], seats: 1, tie: true, kind: 'tie' }), 'Tie: SF, DUP, 1 seat each');
  assert.equal(tieText({ parties: ['SF', 'DUP'], seats: 2, tie: true, kind: 'shared' }), 'Shared: SF, DUP, 2 seats each');
  assert.equal(tieText({ parties: ['Sinn Féin'], seats: 2, tie: true, kind: 'shared' }, () => 'SF'), 'Shared: SF, 2 seats each');
  const entries = tieKeyEntries([
    { kind: 'shared', parties: ['A', 'B'], colours: ['#111111', '#222222'] },
    { kind: 'shared', parties: ['C', 'D'], colours: ['#333333', '#444444'] },
    { kind: 'tie', parties: ['B', 'A'], colours: ['#111111', '#222222'] },
    { kind: 'tie', parties: ['A', 'B'], colours: ['#111111', '#222222'] },
    { kind: 'one', parties: ['A'], colours: ['#111111'] },
  ]);
  assert.deepEqual(entries.map((e) => [e.kind, e.text, e.count]), [['shared', TIE_WORDS.keyShared, 2], ['tie', 'Tie: A, B', 2]]);
  // More ties than the key lists share one entry.
  const many = tieKeyEntries(Array.from({ length: TIES_LISTED + 1 }, (_, i) => ({ kind: /** @type {const} */ ('tie'), parties: [`P${i}`, `Q${i}`], colours: ['#000000', '#ffffff'] })));
  assert.deepEqual(many.map((e) => [e.text, e.count]), [[TIE_WORDS.keyTies, TIES_LISTED + 1]]);
});

test('stripes: a pattern image for the map and the same bands for a key swatch', () => {
  const img = stripeImage(['#ff0000', '#0000ff'], { stripe: 2 });
  assert.equal(img.width, img.height);
  assert.equal(img.width % 4, 0);
  assert.deepEqual([...img.data.slice(0, 4)], [255, 0, 0, 255]);
  assert.deepEqual([...img.data.slice(8, 12)], [0, 0, 255, 255]);
  assert.equal(stripeGradient(['#ff0000', '#0000ff']), 'repeating-linear-gradient(45deg, #ff0000 0px 4px, #0000ff 4px 8px)');
});

test('a tie where one party would be named: words, HTML and an SVG pattern (owner, 13 Dec 2026)', () => {
  assert.equal(tieLabel(['Ulster Unionist Party', 'Sinn Féin'], (p) => ({ 'Ulster Unionist Party': 'UUP', 'Sinn Féin': 'SF' })[p] || p), 'Tie (UUP, SF)');
  const esc = (/** @type {string} */ t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  assert.match(tieLabelHtml(['Sinn Féin', 'DUP'], esc), /^Tie \(.*SF.*, .*DUP.*\)$/);
  assert.deepEqual(resultTiedParties({ tiedParties: ['A', 'B'] }), ['A', 'B']);
  assert.equal(resultTiedParties({ tiedParties: ['A'] }), null);
  assert.equal(resultTiedParties({ elected: [{ party: 'A' }, { party: 'A' }, { party: 'B' }] }), null);
  assert.deepEqual(resultTiedParties({ seatsTotal: 2, elected: [{ party: 'A', firstPrefs: 1 }, { party: 'B', firstPrefs: 2 }] }), ['B', 'A']);
  const svg = stripePatternSvg('Tie-1', ['#111111', '#222222']);
  assert.match(svg, /^<pattern id="Tie-1" patternUnits="userSpaceOnUse" width="8" height="8" patternTransform="rotate\(45\)">/);
  assert.equal((svg.match(/<rect /g) || []).length, 2);
});
