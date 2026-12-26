// The imported candidates in a contest's raw copy (`animationPayload.candidates`) take the parties the contest
// shows (owner, 26 Dec 2026): whatever step corrects a label, the copy cannot keep the old one.
import assert from 'node:assert/strict';
import test from 'node:test';
import { withShownParties } from '@civgraph/core/raw-copy-parties.mjs';
import { summarizeResult } from '@civgraph/core/election-domain.mjs';

const row = (/** @type {string} */ name, /** @type {string} */ party, /** @type {number} */ votes) => ({ name, party, first_pref: votes, counts: [votes], status: '' });

test('the raw copy takes the shown label, by name whatever the accents, and leaves the import alone', () => {
  const imported = { candidates: [row('Noel Browne', 'Independent', 4717), row('Ann Moore', 'Fine Gael', 900)] };
  const out = withShownParties(imported, [
    { name: 'Noël Browne', party: 'National Progressive Democrat', firstPrefs: 4717 }, { name: 'Ann Moore', party: 'Fine Gael', firstPrefs: 900 }]);
  assert.deepEqual(out.candidates.map((c) => c.party), ['National Progressive Democrat', 'Fine Gael']);
  assert.equal(imported.candidates[0]?.party, 'Independent');
  assert.equal(out.candidates[1], imported.candidates[1], 'an unchanged row is the same row');
});

test('two candidates of one name are told apart by their first preferences', () => {
  const out = withShownParties({ candidates: [row("Patrick O'Reilly", 'Independent', 4280), row("Patrick O'Reilly", 'Independent', 3597)] }, [
    { name: "Patrick O'Reilly", party: 'Independent Farmer', firstPrefs: 3597 }, { name: "Patrick O'Reilly", party: 'Fine Gael', firstPrefs: 4280 }]);
  assert.deepEqual(out.candidates.map((c) => c.party), ['Fine Gael', 'Independent Farmer']);
});

test('a name the contest does not have keeps the import\'s label, and a payload without candidates is returned as it is', () => {
  const out = withShownParties({ candidates: [row('B Smith', 'Labour', 5)] }, [{ name: 'Barry Smith', party: 'Irish Labour', firstPrefs: 5 }]);
  assert.equal(out.candidates[0]?.party, 'Labour');
  for (const nothing of [null, undefined, { candidates: [] }]) assert.equal(withShownParties(nothing, []), nothing);
});

test('a label corrected on the count rows alone reaches the raw copy too', () => {
  const count = (/** @type {string} */ id, /** @type {string} */ first, /** @type {string} */ last, /** @type {string} */ party, /** @type {string} */ votes, /** @type {string} */ status) => ({
    Candidate_Id: id, Firstname: first, Surname: last, Party_Name: party, Count_Number: '1', Candidate_First_Pref_Votes: votes, Total_Votes: votes, Transfers: '0', Status: status, Occurred_On_Count: status ? '1' : '',
  });
  const raw = {
    candidates: [row('Ann Moore', 'Independent', 900), row('Tom Byrne', 'Fine Gael', 1200)],
    Constituency: {
      countInfo: { Constituency_Name: 'Somewhere', Number_Of_Seats: '1', Valid_Poll: '2100', Quota: '1051' },
      countGroup: [count('1', 'Ann', 'Moore', 'Independent Farmer', '900', ''), count('2', 'Tom', 'Byrne', 'Fine Gael', '1200', 'Elected')],
    },
  };
  const result = /** @type {any} */ (summarizeResult(/** @type {any} */ (raw), 'Somewhere'));
  assert.equal(result.candidates.find((/** @type {any} */ c) => /moore/i.test(c.name)).party, 'Independent Farmer');
  assert.deepEqual(result.animationPayload.candidates.map((/** @type {any} */ c) => c.party), ['Independent Farmer', 'Fine Gael']);
});
