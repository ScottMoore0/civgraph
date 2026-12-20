// The five parties of the Irish local elections of 2024 that were drawn grey, and the short names
// Browse gives 100% Redress and Right to Change (owner, 18 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { partyColour, partyColourForId, resolvePartyColour } from '@civgraph/core/election-domain.mjs';
import { stampCandidateParties } from '../../scripts/build/election-manifest/corrections.mjs';
import { buildParties } from '../../scripts/build/browse-indexes/parties.mjs';

test('the four parties keyed by name have a colour by every spelling the results use', () => {
  assert.equal(partyColour('Irish Freedom Party', ''), '#006633');
  assert.equal(partyColour('Right to Change', ''), '#ee4035');
  assert.equal(partyColour('Right 2 Change', ''), '#ee4035');
  assert.equal(partyColour('Kerry Independent Alliance', ''), '#97285b');
  for (const name of ['Wexford Ind. Alliance', 'Wexford Independent Alliance', 'Wexford Independents']) {
    assert.equal(partyColour(name, ''), '#ff7f00', name);
  }
});

test('the National Party of 2016 is coloured by its id, not by a name it shares with the party of 1995', () => {
  assert.equal(partyColourForId('national-party'), '#264a3c');
  assert.equal(partyColourForId('national-party-1995'), '#8a8ae0');
  const candidacy = (/** @type {string} */ date) => {
    const results = [{ candidates: [{ name: 'A Candidate', party: 'National Party', colour: '#6b7280' }] }];
    stampCandidateParties(results, { bodySlug: 'ireland-local', date });
    return /** @type {Record<string, unknown>} */ (results[0]?.candidates[0]);
  };
  const of2024 = candidacy('2024-06-07');
  assert.equal(of2024['partyId'], 'national-party');
  assert.equal(of2024['colour'], '#264a3c');
  const of1999 = candidacy('1999-06-11');
  assert.equal(of1999['partyId'], 'national-party-1995');
  assert.equal(of1999['colour'], '#8a8ae0');
  // The name alone does not settle which: the candidacy's stamped colour stands.
  assert.equal(resolvePartyColour('National Party', '#8a8ae0'), '#8a8ae0');
});

test('a file colour never overrides the registry (owner, 20 Dec 2026)', () => {
  const results = [{ candidates: [{ name: 'A Candidate', party: 'National Party', colour: '#123456' }] }];
  stampCandidateParties(results, { bodySlug: 'dail-eireann', date: '2024-11-29' });
  assert.equal(results[0]?.candidates[0]?.colour, '#264a3c');
});

test('Browse gives 100% Redress and Right to Change the short names the Maps tab shows', () => {
  const partyIds = {
    party_ids: [
      { party_id: 'party:100-redress', canonical_name: '100% Redress', observed_names: ['100% Redress'], known_aliases: [], occurrence_count: 1, file_count: 1 },
      { party_id: 'party:right-to-change', canonical_name: 'Right to Change', observed_names: ['Right to Change'], known_aliases: [], occurrence_count: 1, file_count: 1 },
      { party_id: 'party:irish-freedom-party', canonical_name: 'Irish Freedom Party', observed_names: ['Irish Freedom Party'], known_aliases: [], occurrence_count: 1, file_count: 1 }
    ]
  };
  const { partyDetails } = buildParties(/** @type {any} */ (partyIds), new Map());
  const bySlug = new Map(Object.values(partyDetails).map((detail) => [detail.slug, detail]));
  assert.equal(bySlug.get('100-redress')?.title, '100% Redress');
  assert.equal(bySlug.get('100-redress')?.shortName, '100R');
  assert.equal(bySlug.get('right-to-change')?.title, 'Right to Change');
  assert.equal(bySlug.get('right-to-change')?.shortName, 'R2C');
  assert.equal(bySlug.get('right-to-change')?.canonicalName, 'Right to Change');
  // A registry short name that is not the tables' abbreviation is not shown as one.
  assert.equal(bySlug.get('irish-freedom-party')?.shortName, null);
});
