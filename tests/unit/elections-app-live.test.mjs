/**
 * Election night's renderers (site/apps/elections/lib/live.js, owner decision O-D): the map's
 * colours by the party with most seats in each declared contest, the count sheet, and every fixed
 * sentence keyed for translation (R10).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { LIVE_STRINGS, countSheetHtml, fillLive, mapColours, partyColours } from '../../site/apps/elections/lib/live.js';
import { applyLiveEvent } from '@civgraph/core/live-count.mjs';
import { loadLanguageStrings } from '../../scripts/i18n/bundles.mjs';

const setup = {
  op: /** @type {const} */ ('setup'),
  election: {
    key: 'sample', title: 'Sample', body: 's', previousTitle: null, layerId: 'layer',
    contests: [
      { slug: 'north', name: 'North', featureName: 'North', seats: 2, quota: 334, valid: 1000, electorate: null, previous: {},
        candidates: [{ name: 'A', party: 'P', colour: '#112233' }, { name: 'B', party: 'Q', colour: '#445566' }, { name: 'C', party: 'P', colour: '#112233' }] },
      { slug: 'south', name: 'South', featureName: null, seats: 1, quota: null, valid: null, electorate: null, previous: {},
        candidates: [{ name: 'D', party: 'Q', colour: null }, { name: 'E', party: 'R', colour: null }] },
    ],
  },
};

test('the map: declared contests take the colour of the party with the most seats; the rest stay unfilled', () => {
  let doc = applyLiveEvent(null, setup, 't');
  doc = applyLiveEvent(doc, { op: 'count', contest: 'north', n: 1, totals: [400, 300, 300], elected: [0] }, 't');
  assert.equal(mapColours(doc).fill.size, 0, 'counting: no fill');
  assert.match(/** @type {string} */ (mapColours(doc).labels.get('NORTH')), /^North: counting \(P\)$/);
  doc = applyLiveEvent(doc, { op: 'count', contest: 'north', n: 2, totals: [334, 360, 366], elected: [2] }, 't');
  assert.equal(mapColours(doc).fill.get('NORTH'), '#112233');
  assert.equal(partyColours(doc).get('Q'), '#445566');
  const sheet = countSheetHtml(/** @type {any} */ (doc.contests.north));
  assert.match(sheet, /Count 1<\/th><th scope="col" class="num">Count 2/);
  assert.match(sheet, /<caption>North: declared\. Quota 334<\/caption>/);
  assert.equal((sheet.match(/<strong>elected<\/strong>/g) || []).length, 2);
  assert.equal(fillLive('{a}/{b}', { a: 1 }), '1/{b}');
});

test('every fixed sentence of election night is keyed for translation in en.json (R10)', () => {
  const en = loadLanguageStrings('en').strings;
  const english = new Set(Object.values(en));
  for (const s of LIVE_STRINGS) assert.ok(english.has(s), `not keyed: ${s}`);
});
