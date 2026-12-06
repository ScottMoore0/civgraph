// An election's overall poll figures (w47-data-merge, 6 Dec 2026): a total is given only where every
// contest that went to a poll has the figure, so no turnout rests on a short electorate; and the raw
// rows the national totals start from carry the overlays (electorate, total and invalid votes) even
// where the contest's counts come from a sidecar.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { completeSum, withCompletePoll } from '@civgraph/core/election-view-model.mjs';
import { buildCouncilSummary } from '@civgraph/map/election/results-model.mjs';
import { overallPoll } from '@civgraph/map/election/party-tables-methods.js';
import { turnoutFigures } from '@civgraph/map/election/pane-figures.mjs';
import { rawForTotals } from '../../scripts/build/election-manifest/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const contest = (/** @type {Record<string, unknown>} */ o) => ({ validPoll: 100, totalPoll: 102, spoiled: 2, electorate: 200, ...o });
const raw = { validPoll: 300, totalPoll: 204, totalElectorate: 400, totalSpoiled: 4, totalSeats: 9 };

test('one polled contest without its electorate leaves the election without a turnout (the Dail of 1951)', () => {
  const results = [contest({}), contest({}), contest({ electorate: null })];
  const totals = withCompletePoll(raw, results);
  assert.equal(totals.totalElectorate, null);
  assert.equal(totals.totalPoll, 306);
  assert.equal(totals.totalSeats, 9);
  const shown = turnoutFigures({ ...overallPoll(totals, results, totals.validPoll), electorate: overallPoll(totals, results, totals.validPoll).totalElectorate, validPoll: totals.validPoll });
  assert.equal(shown.turnoutPct, null);
  assert.equal(shown.validPct, null);
});

test('the same for a total poll and for spoilt votes; spoilt votes of 0 are a figure', () => {
  assert.equal(completeSum([contest({}), contest({ totalPoll: null })], 'totalPoll'), null);
  assert.equal(completeSum([contest({}), contest({ totalPoll: 0 })], 'totalPoll'), null);
  assert.equal(completeSum([contest({}), contest({ spoiled: null })], 'spoiled'), null);
  assert.equal(completeSum([contest({}), contest({ spoiled: 0 })], 'spoiled'), 2);
});

test('a contest without a poll needs no figure; a contest with first preferences only does', () => {
  assert.equal(completeSum([contest({}), { validPoll: null, electorate: null, candidates: [{ firstPrefs: null }] }], 'electorate'), 200);
  assert.equal(completeSum([contest({}), { validPoll: null, electorate: null, candidates: [{ firstPrefs: 7 }] }], 'electorate'), null);
});

test('the raw totals stand where no contest has votes, or they give no valid poll (a petition, the Forum)', () => {
  const petition = { ...raw, validPoll: 0 };
  assert.equal(withCompletePoll(petition, [contest({})]), petition);
  assert.equal(withCompletePoll(raw, [{ validPoll: null, totalPoll: 7090, electorate: 75428 }]), raw);
});

test('a table: a null total is unknown, a missing one is added up from its contests', () => {
  assert.deepEqual(overallPoll({ totalPoll: null, totalElectorate: null, totalSpoiled: null }, [contest({})], 100), { totalPoll: null, totalElectorate: null, totalSpoiled: null });
  assert.deepEqual(overallPoll(null, [contest({}), contest({})], 200), { totalPoll: 204, totalElectorate: 400, totalSpoiled: 4 });
  assert.equal(overallPoll(null, [contest({ electorate: null })], 100).totalElectorate, null);
});

test('a council with an area whose electorate is missing has no turnout', () => {
  const area = (/** @type {string} */ localBody, /** @type {Record<string, unknown>} */ o = {}) => /** @type {any} */ ({ ...contest(o), localBody, candidates: [] });
  const rows = buildCouncilSummary([area('A'), area('A'), area('B'), area('B', { electorate: null })]);
  assert.deepEqual(rows.map((r) => r.turnoutPct), [50, null]);
});

test('the national totals take the electorate, total and invalid vote overlays where a sidecar gives the counts', () => {
  const file = path.join(ROOT, 'data', 'elections-source', 'data', 'elections', 'dail-eireann', '1989-06-15', 'dublin-central.json');
  const flat = /** @type {any} */ ({ candidates: [], meta: { electorate: 65071 } });
  const out = /** @type {any} */ (rawForTotals(file, flat, /** @type {any} */ ({ Constituency: {} })));
  assert.equal(Number(out.meta.Total_Electorate ?? out.meta.electorate), 65971);
  assert.ok(Number(out.meta.Total_Poll) > 0);
  assert.ok(Number(out.meta.Spoiled) > 0);
  assert.equal(flat.meta.electorate, 65071, 'on a copy: the imported file is left alone');
  // With no meta at all the overlay still lands.
  const bare = /** @type {any} */ (rawForTotals(file, /** @type {any} */ ({ candidates: [] }), /** @type {any} */ ({ Constituency: {} })));
  assert.equal(Number(bare.meta.Total_Electorate ?? bare.meta.electorate), 65971);
  // No sidecar: the same object, already corrected in place.
  assert.equal(rawForTotals(file, flat, flat), flat);
});
