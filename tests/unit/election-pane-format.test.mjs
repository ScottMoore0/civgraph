// The results pane's formatting helpers (packages/map/src/election/pane-format.mjs) and the
// name and key matching (result-match.mjs), moved verbatim out of
// packages/map/app/election-manager.js (R8b, 5 Dec 2026). These pin what they return today.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  escapeHtml,
  formatChange,
  formatElectionDate,
  formatFixedPercent,
  formatNumber,
  formatPercent,
  formatSignedPercent,
  NO_POLL_LABELS,
  NO_VOTES_CELL,
  NOT_RECORDED_CELL,
  rankLabel,
  shortElectionBody,
  valueWithChange
} from '@civgraph/map/election/pane-format.mjs';
import { councilFeatureAliases, electionIdProperty, normalizeName, resultKeys } from '@civgraph/map/election/result-match.mjs';

test('numbers and percentages: empty stays empty, a non-number is printed as given', () => {
  assert.equal(formatNumber(''), '');
  assert.equal(formatNumber(null), '');
  assert.equal(formatNumber('n/a'), 'n/a');
  assert.equal(formatNumber(12), (12).toLocaleString());
  assert.equal(formatPercent(12.5), '12.50%');
  assert.equal(formatPercent(12), '12%');
  assert.equal(formatPercent(undefined), '');
  assert.equal(formatSignedPercent(2), '+2%');
  assert.equal(formatSignedPercent(-1.25), '-1.25%');
  assert.equal(formatSignedPercent('x'), '');
  assert.equal(formatFixedPercent(3), '3.00%');
  assert.equal(formatFixedPercent('x'), '');
  assert.equal(rankLabel(0), '1');
});

test('a change: signed with a real minus, its kind kept, nothing for no number', () => {
  assert.equal(formatChange('x'), '');
  assert.match(formatChange(-2.1, 'percent'), /election-delta--share election-delta--neg">−2\.10%</);
  assert.match(formatChange(3, 'points'), /election-delta--pos">\+3\.00</);
  assert.match(formatChange(0), /<span class="election-delta">0<\/span>/);
});

test('a value with its change: false shows the value alone, null says there is no previous result', () => {
  assert.equal(valueWithChange('10', false), '10');
  assert.match(valueWithChange('10', null), /no previous result/);
  assert.match(valueWithChange('10', 2), /change <\/span><span class="election-delta election-delta--pos">\+2</);
});

test('bodies, dates and markup', () => {
  assert.equal(shortElectionBody('Dáil Éireann'), 'Dáil');
  assert.equal(shortElectionBody('Some council'), 'Some council');
  assert.equal(formatElectionDate('not a date'), 'not a date');
  assert.equal(formatElectionDate(''), '');
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  assert.equal(escapeHtml(null), '');
  assert.deepEqual(Object.keys(NO_POLL_LABELS), ['unopposed', 'auto-returned']);
  assert.match(NO_VOTES_CELL, /No poll/);
  assert.match(NOT_RECORDED_CELL, /Not recorded/);
});

test('names match without accents, brackets, punctuation or case', () => {
  assert.equal(normalizeName("Dún Laoghaire (4)"), 'dun laoghaire');
  assert.equal(normalizeName('Newry & Armagh'), 'newry and armagh');
  assert.equal(normalizeName("O'Neill-Smith"), 'oneill smith');
  assert.equal(normalizeName(undefined), '');
});

test('a result\'s keys, a council\'s aliases and a layer\'s id property', () => {
  const keys = resultKeys({ matchName: 'Belfast North', featureName: '', constituency: 'Belfast North', featureAliases: ['B. North'], featureMatches: [{ name: 'North Belfast', aliases: ['N Belfast'] }] });
  assert.deepEqual(keys, ['belfast north', 'belfast north', 'b north', 'north belfast', 'n belfast']);
  assert.equal(councilFeatureAliases('Armagh City, Banbridge and Craigavon').length, 4);
  // Derry City Council is Londonderry on the 1972 council map (B19, owner 22 Dec 2026).
  assert.deepEqual(councilFeatureAliases(' Derry '), ['Derry', 'Londonderry']);
  assert.deepEqual(councilFeatureAliases('Ards'), ['Ards']);
  assert.equal(electionIdProperty({ promoteId: 'civ_fid' }), 'civ_fid');
  assert.equal(electionIdProperty(null), null);
});
