// The party with the most votes in a contest or a council (the map's "Most votes" colouring).
import test from 'node:test';
import assert from 'node:assert/strict';

const { voteLead } = await import('@civgraph/core/vote-lead.mjs');

/** @param {Array<[string, number | null, boolean?]>} rows @param {object} [more] */
const contest = (rows, more = {}) => ({ seatsTotal: 3, ...more, candidates: rows.map(([party, firstPrefs, elected = false], i) => ({ name: `C${i}`, party, firstPrefs, elected })) });

test('a party\'s candidates are added up: two on 1,500 lead one on 2,000', () => {
  assert.deepEqual(voteLead([contest([['Fianna Fáil', 1500, true], ['Sinn Féin', 2000, true], ['Fianna Fáil', 1500]])]), { kind: 'one', parties: ['Fianna Fáil'], votes: 3000, total: 5000 });
});

test('votes where a file gives no first preferences (first past the post)', () => {
  assert.deepEqual(voteLead([{ candidates: [{ party: 'DUP', votes: '20' }, { party: 'UUP', votes: 10 }] }]).parties, ['DUP']);
});

test('one party under two labels is one party, named by the label with more votes', () => {
  const lead = voteLead([{ candidates: [
    { party: 'Alliance Party', partyId: 'alliance', firstPrefs: 40 }, { party: 'Alliance', partyId: 'alliance', firstPrefs: 60 }, { party: 'DUP', partyId: 'dup', firstPrefs: 90 }] }]);
  assert.deepEqual([lead.kind, lead.parties, lead.votes], ['one', ['Alliance'], 100]);
});

test('equal totals are a tie, in name order, never the first listed', () => {
  assert.deepEqual(voteLead([contest([['UUP', 100], ['Nationalist Party', 100], ['', 40]])]), { kind: 'tie', parties: ['Nationalist Party', 'UUP'], votes: 100, total: 240 });
});

test('no poll, no votes on record, and no candidates', () => {
  const unopposed = { candidates: [{ party: 'UUP', firstPrefs: 0, elected: true, unopposed: true }] };
  assert.equal(voteLead([unopposed]).kind, 'unopposed');
  assert.equal(voteLead([contest([['UUP', null, true], ['NILP', null]])]).kind, 'not-recorded');
  assert.equal(voteLead([{ candidates: [], validPoll: 650 }]).kind, 'not-recorded');
  assert.equal(voteLead([]).kind, 'not-recorded');
});

test('a candidate whose votes are missing leaves no leader; a recorded 0 is a figure', () => {
  assert.equal(voteLead([contest([['UUP', 500], ['NILP', null]])]).kind, 'incomplete');
  assert.equal(voteLead([contest([['UUP', 500], ['NILP', 0]])]).kind, 'one');
});

test('a Ceann Comhairle returned without a poll adds nothing and hides nothing', () => {
  const lead = voteLead([{ candidates: [{ party: 'Fianna Fáil', firstPrefs: null, status: 'Elected (auto returned)', elected: true }, { party: 'Fine Gael', firstPrefs: 10 }] }]);
  assert.deepEqual([lead.kind, lead.parties], ['one', ['Fine Gael']]);
});

test('a council: its contests together, the unopposed ones adding no votes, one unrecorded leaving it incomplete', () => {
  const unopposed = { candidates: [{ party: 'UUP', firstPrefs: null, elected: true, unopposed: true }] };
  const a = contest([['SDLP', 300], ['DUP', 250]]);
  const b = contest([['SDLP', 10], ['DUP', 100]]);
  assert.deepEqual(voteLead([a, b, unopposed]), { kind: 'one', parties: ['DUP'], votes: 350, total: 660 });
  assert.equal(voteLead([a, contest([['UUP', null], ['DUP', null]])]).kind, 'incomplete');
});
