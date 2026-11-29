/**
 * The live bugs of the Elections benchmark review of 29 Nov 2026 (stream w33-elections-bugs):
 * one section per fix of its "Top 10 fixes".
 *
 *   node --test elections-benchmark-fixes.test.mjs (in the unit tests folder)
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { NEUTRAL_PARTY_COLOUR, buildPartySummary, isPlaceholderPartyColour, partyColourForId, summaryPartyColour } from '@civgraph/core/election-domain.mjs';

// ------------------------------------------------------------------ 1. party colours by id

// Every party that won a seat in Northern Ireland since 1973 (Assembly, Convention, Forum,
// Westminster, European Parliament and the 1973- district councils), as the records' party
// resolver ids them: taken from the election records of 29 Nov 2026.
const NI_PARTIES_WITH_SEATS_SINCE_1973 = ['uup', 'dup', 'sdlp', 'sinn-fein', 'alliance', 'independent',
  'vanguard-unionist-progressive-party', 'tuv', 'pup', 'green', 'workers-party', 'iip', 'united-loyalist',
  'ulster-popular-unionist-party', 'independent-unionist', 'ukup', 'loyalist', 'conservative', 'uuup',
  'unionist-party-of-northern-ireland', 'united-unionist-coalition', 'pbp', 'nationalist-party', 'ni-labour',
  'unity', 'ulster-democratic-party', 'newtownabbey-labour', 'ni-womens-coalition', 'protestant-unionist',
  'newtownabbey-ratepayers', 'ukip', 'loyalist-coalition', 'independent-nationalist', 'anti-h-block',
  'people-s-democracy', 'irsp', 'democratic-left', 'labour-coalition', 'independent-other',
  'united-loyalist-coalition', 'labour-87', 'ni21', 'aontu', 'cross-community-labour-alternative'];

test('fix 1: every NI party with seats since 1973 has a colour of its own by party id', () => {
  const missing = NI_PARTIES_WITH_SEATS_SINCE_1973.filter((id) => {
    const colour = partyColourForId(id);
    return !colour || colour === NEUTRAL_PARTY_COLOUR || (isPlaceholderPartyColour(colour) && !/^independent/.test(id));
  });
  assert.deepEqual(missing, []);
});

test('fix 1: the big NI parties are drawn in their own colours, not grey', () => {
  const colours = Object.fromEntries(['dup', 'uup', 'sdlp', 'alliance', 'tuv', 'pbp', 'sinn-fein'].map((id) => [id, partyColourForId(id)]));
  assert.equal(colours['dup'], '#d46a4c');
  assert.equal(colours['uup'], '#48a5ee');
  assert.equal(colours['sdlp'], '#2aa82c');
  assert.equal(colours['alliance'], '#f6cb2f');
  assert.equal(colours['tuv'], '#0c3a6a');
  assert.equal(colours['sinn-fein'], '#326760');
  assert.ok(colours['pbp'] && colours['pbp'] !== NEUTRAL_PARTY_COLOUR);
  assert.equal(new Set(Object.values(colours)).size, 7, 'seven parties, seven colours');
});

test('fix 1: a summary row named as the registry names it takes its colour by id', () => {
  const results = [{ candidates: [
    { party: 'DUP', partyId: 'dup', partyName: 'Democratic Unionist Party', elected: true, firstPrefs: 100, colour: '#d46a4c' },
    { party: 'Alliance', partyId: 'alliance', partyName: 'Alliance Party of Northern Ireland', elected: true, firstPrefs: 90 },
    { party: 'Workers Party', partyId: 'workers-party', partyName: "Workers' Party", elected: false, firstPrefs: 10 }
  ] }];
  const rows = Object.fromEntries(buildPartySummary(/** @type {any} */ (results)).map((r) => [r.partyId, r.colour]));
  assert.equal(rows['dup'], '#d46a4c');
  assert.equal(rows['alliance'], '#f6cb2f');
  assert.equal(rows['workers-party'], '#930c1a');
});

test('fix 1: an id the registry does not colour falls back to its name, then to its files, then to neutral', () => {
  assert.equal(summaryPartyColour({ partyId: 'not-a-party', party: 'DUP' }), '#d46a4c', 'the short-name palette');
  assert.equal(summaryPartyColour({ partyId: 'not-a-party', party: 'Nobody', labels: ['SDLP'] }), '#2aa82c', 'a label as printed');
  assert.equal(summaryPartyColour({ partyId: 'not-a-party', party: 'Nobody' }, new Map([['#888888', 9], ['#123456', 2]])), '#123456', 'the files, placeholders aside');
  assert.equal(summaryPartyColour({ party: 'Nobody' }), NEUTRAL_PARTY_COLOUR);
});
