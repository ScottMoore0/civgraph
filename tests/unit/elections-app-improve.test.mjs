/**
 * The Elections app's benchmark improvements (approved 29 Nov 2026; tmp/reviews/elections-benchmark-2026-11-29.md
 * §4a): seat change and designations (I-1), and the registry they read (election-context). Pure
 * derivations and HTML only: no network, no records build.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadRegistry, registryErrors } from '@civgraph/registries/index.mjs';
import { browserElectionContext } from '@civgraph/registries/election-context.mjs';
import {
  SEAT_CHANGE_TEXT, changeSentence, contestSeats, designationBlocks, designationFor, notionalWinners, seatChangeBars, seatChanges,
  seatsByContest, shareChanges, votesByParty,
} from '../../site/apps/elections/lib/seat-change.js';
import { PAIR_MAPS, boundaryMapOf, pairFor } from '../../site/apps/elections/lib/notional.js';
import { changeBars, lineChart, stackedColumns } from '../../site/apps/elections/lib/charts.js';
import { fill } from '../../site/apps/elections/lib/stv.js';
import { designations, governments, resultVolumes } from '../../site/pkg/registries/src/browser/election-context-facts.mjs';

const registry = loadRegistry('election-context');
const en = new Set(Object.values(JSON.parse(readFileSync(new URL('../../site/assets/i18n/en.json', import.meta.url), 'utf8')).strings));

test('election-context: the registry passes its schema and checks, and its checks catch what they should', () => {
  assert.deepEqual(registryErrors('election-context', registry), []);
  const bad = structuredClone(registry);
  bad.designations[0].parties['dup'] = 'loyalist';
  bad.governments.push({ ...bad.governments[0] });
  bad.resultVolumes.push({ ...bad.resultVolumes[0] });
  bad.literature.push({ ...bad.literature[0], archive: 'nowhere' });
  const errors = registryErrors('election-context', bad);
  assert.ok(errors.some((e) => e.includes('block loyalist, which is not listed')));
  assert.ok(errors.some((e) => e.includes('is listed after one appointed')));
  assert.ok(errors.some((e) => e.includes('is given twice')));
  assert.ok(errors.some((e) => e.includes('archive nowhere is not listed')));
  // Every government and designation is sourced.
  for (const g of registry.governments) assert.ok(g.citations.length > 0, g.name);
  // The browser slice is the registry's facts.
  const slice = browserElectionContext(registry);
  assert.equal(slice.governments.length, governments.length);
  assert.equal(Object.keys(slice.resultVolumes).length, Object.keys(resultVolumes).length);
});

test('election-context: the Assembly blocks of 1998-2022 give the published totals (Unionist / Nationalist / Other)', () => {
  const rules = /** @type {NonNullable<ReturnType<typeof designationFor>>} */ (designationFor(designations, 'northern-ireland-assembly', '2022-05-05'));
  assert.ok(rules);
  // 2022: SF 27, DUP 25, Alliance 17, UUP 9, SDLP 8, Ind U 2, TUV 1, PBP 1.
  const y2022 = [['sinn-fein', 27], ['dup', 25], ['alliance', 17], ['uup', 9], ['sdlp', 8], ['independent-unionist', 2], ['tuv', 1], ['pbp', 1]];
  const y2017 = [['dup', 28], ['sinn-fein', 27], ['sdlp', 12], ['uup', 10], ['alliance', 8], ['green', 2], ['tuv', 1], ['pbp', 1], ['independent-unionist', 1]];
  const rows = (/** @type {Array<[string, number]>} */ l) => l.map(([partyId, seats]) => ({ party: partyId, partyId, seats }));
  const { blocks, unassigned } = designationBlocks(rules, rows(y2022), rows(y2017));
  assert.deepEqual(blocks.map((b) => [b.id, b.seats, b.previous]), [['unionist', 37, 40], ['nationalist', 35, 39], ['other', 18, 11]]);
  assert.deepEqual(unassigned, []);
  // A party the rules do not name is never guessed into a block.
  const odd = designationBlocks(rules, [{ party: 'Someone', partyId: 'no-such-party', seats: 1 }], null);
  assert.deepEqual(odd.unassigned, [{ party: 'Someone', seats: 1 }]);
  assert.equal(odd.blocks[0]?.previous, null);
  // None before 1998, and none for another body.
  assert.equal(designationFor(designations, 'northern-ireland-assembly', '1982-10-20'), null);
  assert.equal(designationFor(designations, 'dail-eireann', '2024-11-29'), null);
});

test('seat change: the bars, and the contests that changed hands (same boundaries)', () => {
  const bars = seatChangeBars([
    { party: 'A', seats: 5, colour: '#111111', seatChange: 2 }, { party: 'B', seats: 3, colour: '#222222', seatChange: -2 },
    { party: 'C', seats: 1, colour: '#333333', seatChange: 0 }, { party: 'D', seats: 0, colour: '', seatChange: null },
  ]);
  assert.deepEqual(bars.map((b) => [b.label, b.value]), [['A', 2], ['B', -2]]);
  const svg = changeBars(bars, { title: 'Change' });
  assert.match(svg, /<title>A: \+2<\/title>/);
  assert.match(svg, /<title>B: −2<\/title>/);
  assert.equal(changeBars([]), '');

  assert.deepEqual([...contestSeats({ constituency: 'X', seatsByParty: { DUP: 2, Alliance: 0 } })], [['DUP', 2]]);
  assert.deepEqual([...contestSeats({ constituency: 'X', seatsTotal: 1, winnerParty: 'SDLP' })], [['SDLP', 1]]);
  const before = seatsByContest([
    { constituency: 'Belfast East', seatsByParty: { DUP: 2, Alliance: 2, UUP: 1 } },
    { constituency: 'Foyle', seatsByParty: { 'Sinn Féin': 2, SDLP: 2, DUP: 1 } },
  ]);
  // Two labels of one party fold together (the resolver), so a relabel is no change.
  const party = (/** @type {string} */ l) => (l === 'Alliance Party' ? 'Alliance' : l);
  const ch = seatChanges([
    { constituency: 'Belfast East', seatsByParty: { DUP: 2, 'Alliance Party': 2, UUP: 1 } },
    { constituency: 'FOYLE', seatsByParty: { 'Sinn Féin': 2, SDLP: 1, DUP: 1, PBP: 1 } },
    { constituency: 'Newry', seatsByParty: { SDLP: 1 } },
  ], before, party);
  assert.equal(ch.compared, 2);
  assert.deepEqual(ch.unmatched, ['Newry']);
  assert.deepEqual(ch.changes, [{ name: 'FOYLE', seats: 5, gains: [['PBP', 1]], losses: [['SDLP', 1]] }]);
  assert.equal(changeSentence(/** @type {import('../../site/apps/elections/lib/seat-change.js').ContestChange} */ (ch.changes[0]), { fill }), 'PBP +1, SDLP −1');
  assert.equal(changeSentence({ name: 'X', seats: 1, gains: [['SF', 1]], losses: [['DUP', 1]] }, { fill, notional: true }), 'SF gain from DUP (notional)');
});

test('seat change: notional winners carry first-past-the-post votes onto new boundaries', () => {
  const rows = [
    { area: 'BELFAST NORTH', party: 'DUP', votes: 100 }, { area: 'BELFAST NORTH', party: 'SF', votes: 90 },
    { area: 'BELFAST SOUTH', party: 'SDLP', votes: 80 }, { area: 'BELFAST SOUTH', party: 'DUP', votes: 20 },
  ];
  /** @type {Array<[string, string, number]>} */
  const weights = [['BELFAST NORTH', 'BELFAST NORTH', 0.5], ['BELFAST NORTH', 'BELFAST SOUTH AND MID DOWN', 0.5], ['BELFAST SOUTH', 'BELFAST SOUTH AND MID DOWN', 1]];
  const { seats, votes } = notionalWinners(rows, weights);
  assert.deepEqual([...(seats.get('BELFAST NORTH') || [])], [['DUP', 1]]);
  assert.deepEqual([...(seats.get('BELFAST SOUTH AND MID DOWN') || [])], [['SDLP', 1]]);
  assert.equal(votes.get('BELFAST SOUTH AND MID DOWN')?.get('DUP'), 70);
  // The pair is found by boundary map, either way it is named.
  assert.equal(pairFor([...PAIR_MAPS], 'pc-2008', 'pc-2023'), 'pc-2008__pc-2023');
  assert.equal(pairFor([...PAIR_MAPS], 'assembly-areas-2008', 'assembly-areas-2023'), 'pc-2008__pc-2023');
  assert.equal(pairFor([...PAIR_MAPS], 'pc-2008', 'pc-2008'), null);
  assert.equal(pairFor([...PAIR_MAPS], 'dail-2017', 'dail-2023'), null);
  assert.equal(boundaryMapOf({ sourceMapId: 'pc-2023', layerId: 'pc-2023-vector' }), 'pc-2023');
  assert.equal(boundaryMapOf({ layerId: 'x' }), 'x');
  // The held pair's file names the same boundary sets as PAIR_MAPS.
  const file = JSON.parse(readFileSync(new URL('../../site/apps/elections/notional/pc-2008__pc-2023.json', import.meta.url), 'utf8'));
  const pair = /** @type {{ old: string[], new: string[] }} */ (PAIR_MAPS[0]);
  for (const id of [file.old.id, ...file.old.layers]) assert.ok(pair.old.includes(id), id);
  for (const id of [file.new.id, ...file.new.layers]) assert.ok(pair.new.includes(id), id);
});

test('seat change: a contest\'s shares against the previous election', () => {
  const now = votesByParty([{ party: 'A', colour: '#111111', firstPrefs: 60 }, { party: 'B', firstPrefs: 40 }, { party: 'C', firstPrefs: null }]);
  const before = votesByParty([{ party: 'A', firstPrefs: 50 }, { party: 'D', firstPrefs: 50 }]);
  const rows = shareChanges(now, before);
  assert.deepEqual(rows.map((r) => [r.party, r.share, r.previous, r.change]), [['A', 60, 50, 10], ['B', 40, null, 40], ['D', null, 50, -50]]);
  assert.deepEqual(shareChanges(now, new Map()), []);
});

test('charts: stacked columns and a line, each with a title and the figures in <title>s', () => {
  const cols = stackedColumns([{ label: '2016', parts: [{ key: 'FG', value: 50, colour: '#000000' }, { key: 'FF', value: 44 }] }, { label: '2020', parts: [{ key: 'FF', value: 38 }] }], { title: 'Seats' });
  assert.match(cols, /aria-label="Seats"/);
  assert.match(cols, /<title>2016: FG 50<\/title>/);
  assert.equal(stackedColumns([]), '');
  const line = lineChart([{ label: '2016', value: 65.1 }, { label: '2020', value: null }, { label: '2024', value: 59.7 }], { title: 'Turnout', max: 100 });
  assert.match(line, /<title>2024: [^<]+<\/title>/);
  assert.equal(lineChart([{ label: 'x', value: 1 }]), '');
});

test('every new word is keyed for translation (data/i18n/strings/elections.txt)', () => {
  for (const [k, v] of Object.entries(SEAT_CHANGE_TEXT)) assert.ok(en.has(v), `SEAT_CHANGE_TEXT.${k}: ${v}`);
});

test('transfers: where each candidate\'s votes went, from a count sheet (Dáil style, columns stop)', async () => {
  const { countSheet } = await import('../../site/apps/elections/lib/count.js');
  const { countEvents } = await import('../../site/apps/elections/lib/stv.js');
  const { votesWent, modelShares, TRANSFER_TEXT } = await import('../../site/apps/elections/lib/transfers.js');
  const c = (/** @type {string} */ name, /** @type {string} */ party, /** @type {Array<number | null>} */ totals, elected = false) => ({
    name, party, colour: '', elected: elected ? 1 : 0, firstPrefs: totals[0],
    counts: totals.map((t, i) => ({ count: i + 1, total: t })).filter((k) => k.total !== null),
  });
  // 3 candidates, 1 seat, quota 51: C excluded at count 1, its 20 votes go 12 to A, 6 to B, 2 non-transferable.
  const sheet = countSheet([c('A', 'P', [45, 57], true), c('B', 'Q', [35, 41]), c('C', 'P', [20, null])], { quota: 51, seatsTotal: 1, validPoll: 100, votingSystem: 'stv-gregory' });
  const { went, pooled } = votesWent(countEvents(sheet));
  assert.equal(pooled.length, 0);
  assert.equal(went.length, 1);
  const w = /** @type {(typeof went)[number]} */ (went[0]);
  assert.equal(w.kind, 'exclusion');
  assert.equal(w.donor.name, 'C');
  assert.equal(w.distributed, 20);
  assert.deepEqual(w.to.map((t) => [t.name, t.amount, t.share]), [['A', 12, 60], ['B', 6, 30]]);
  assert.deepEqual(w.parties.map((p) => [p.party, p.amount]), [['P', 12], ['Q', 6]]);
  assert.equal(w.nonTransferable, 2);
  assert.equal(w.ntDerived, true);
  for (const [k, v] of Object.entries(TRANSFER_TEXT)) assert.ok(en.has(v), `TRANSFER_TEXT.${k}: ${v}`);
  // The model's weights as shares of a row; the own-party weight named as the donor.
  const m = modelShares({ dup: { '@same': 3, uup: 1, '@nt': 1 }, '*': { '@nt': 1 } }, { same: '@same', none: '@nt', any: '*' });
  assert.deepEqual(m.donors, ['dup']);
  assert.deepEqual(m.recipients, ['dup', 'uup']);
  assert.deepEqual([...(m.rows[0]?.shares || [])], [['dup', 60], ['uup', 20], ['@nt', 20]]);
  assert.deepEqual(modelShares(null, { same: '@same', none: '@nt', any: '*' }).rows, []);
});
