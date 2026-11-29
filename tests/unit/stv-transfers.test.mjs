/**
 * The SVG transfers view's pure half: the stage model on real contests of every regime (NI
 * fractional stages, Dáil and Irish local whole-paper counts, presidential, Seanad panel values,
 * the 1996 Forum's D'Hondt lists), its labels by the owner's exclusion rule, the layout maths,
 * the SVG and table renderers, the engine switch and the playback machine.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildTransfersModel, formatTransferVotes, transferRowOrder, transferStageHeading, transferStageNotes, transferStatusText,
  transfersJurisdiction, transfersModelNotes, transferParcels,
} from '@civgraph/map/views/stv-transfers-model.mjs';
import {
  COMPACT_BELOW, MIN_FONT, NT_ROW_ID, estimateTransfersText, fitTransfersText, layoutTransfersBars, layoutTransfersFlow, transfersFrame,
} from '@civgraph/map/views/stv-transfers-layout.mjs';
import { renderTransfersBarsSvg, renderTransfersFlowSvg, transfersExportSvg, transfersTableHtml } from '@civgraph/map/views/stv-transfers-svg.mjs';
import { transfersEngine } from '@civgraph/map/election/transfers-engine.mjs';
import { TRANSFERS_PLAYBACK } from '@civgraph/map/election/transfers-playback-state.mjs';

const { contests } = JSON.parse(readFileSync(new URL('../fixtures/stv-transfers/contests.json', import.meta.url), 'utf8'));
/** @param {string} id */
const contest = (id) => {
  const c = contests.find((x) => x.id === id);
  assert.ok(c, id);
  return c;
};
/** @param {string} id */
const modelOf = (id) => {
  const c = contest(id);
  return buildTransfersModel({ payload: c.payload, constituency: c.constituency, bodySlug: c.bodySlug, body: c.body });
};
const heading = (m, i) => transferStageHeading(m, i).full;
const idOf = (m, name) => m.candidates.find((c) => c.name === name)?.id;
const byName = (m, name) => m.candidates.find((c) => c.name === name);

test('every fixture: the elected are the source\'s, and the totals add up at every stage', () => {
  for (const c of contests) {
    const m = buildTransfersModel({ payload: c.payload, constituency: c.constituency, bodySlug: c.bodySlug, body: c.body });
    const ours = m.candidates.filter((x) => x.elected).map((x) => x.name.replace(/ list$/, '')).sort();
    const theirs = c.elected.map((n) => n.replace(/ list$/, '')).sort();
    assert.deepEqual(ours, theirs, c.id);
    if (m.kind !== 'stv') continue;
    const first = m.candidates.reduce((s, x) => s + (x.totals[0] ?? 0), 0);
    m.stages.forEach((_, i) => {
      const held = m.candidates.reduce((s, x) => s + (x.totals[i] ?? 0), 0) + (m.nonTransferable[i] ?? 0);
      assert.ok(Math.abs(held - first) < (m.fractional ? 0.06 : 1), `${c.id} stage ${i + 1}: ${held} against ${first}`);
    });
  }
});

test('NI Assembly 2022 Belfast East: stages, fractional values, a deferred surplus, the owner\'s exclusion rule', () => {
  const m = modelOf('ni-assembly-2022-belfast-east');
  assert.equal(m.kind, 'stv');
  assert.equal(m.unit, 'stage');
  assert.equal(m.quota, 7209);
  assert.equal(m.fractional, true);
  assert.deepEqual(m.stages.map((s) => s.kind), ['first', 'surplus', 'exclusion', 'surplus', 'exclusion', 'exclusion', 'exclusion', 'exclusion', 'exclusion', 'surplus', 'exclusion']);
  assert.equal(heading(m, 1), "Stage 2: Transfer of Naomi Long's surplus");
  assert.equal(heading(m, 2), 'Stage 3: Exclusion of Eoin MacNeill');
  // MacNeill is excluded at the end of stage 2; his votes move at stage 3.
  assert.equal(byName(m, 'Eoin MacNeill').excludedAt, 1);
  assert.deepEqual(m.stages[1].excluded, [idOf(m, 'Eoin MacNeill')]);
  assert.equal(transferStatusText(m, byName(m, 'Eoin MacNeill'), 1), 'Excluded');
  assert.equal(byName(m, 'Eoin MacNeill').totals[1], 75.6);
  // Bunting reached the quota at stage 1; her surplus of 44 waited until stage 4 and went to nobody.
  assert.equal(byName(m, 'Joanne Bunting').electedAt, 0);
  assert.deepEqual(m.stages[2].deferred, [{ id: idOf(m, 'Joanne Bunting'), amount: 44 }]);
  assert.ok(transferStageNotes(m, 2).includes("Joanne Bunting's surplus of 44 was not transferred at this stage."));
  assert.equal(m.stages[3].nonTransferable, 44);
  assert.equal(m.stages[1].nonTransferable, 15.2);
  // Brooks and Allen reach the quota at the last stage; Smyth is left over: not elected, never excluded.
  assert.deepEqual(m.stages[10].elected.map((id) => m.candidates.find((c) => c.id === id).name), ['David Brooks', 'Andy Allen']);
  assert.equal(byName(m, 'Brian Smyth').excludedAt, null);
  assert.equal(transferStatusText(m, byName(m, 'Brian Smyth'), 10), 'Not elected');
  assert.equal(formatTransferVotes(8961.24), '8,961.24');
  assert.equal(formatTransferVotes(7209), '7,209');
  assert.ok(transfersModelNotes(m)[0].startsWith('Non-transferable: no further preference'));
});

test('Dáil 2024 Tipperary North: counts, a bulk exclusion, elected without the quota', () => {
  const m = modelOf('dail-2024-tipperary-north');
  assert.equal(m.unit, 'count');
  assert.equal(heading(m, 1), "Count 2: Transfer of Michael Lowry's surplus");
  assert.equal(heading(m, 2), 'Count 3: Exclusion of Justin Phelan, Liam Minehan');
  assert.equal(byName(m, 'Justin Phelan').excludedAt, 1);
  assert.equal(byName(m, 'Liam Minehan').excludedAt, 1);
  assert.ok(transferStageNotes(m, 2).some((n) => n.includes('one parcel')));
  assert.equal(heading(m, 9), 'Count 10: Exclusion of Michael Smith');
  const omeara = byName(m, "Ryan O'Meara");
  assert.equal(omeara.elected, true);
  assert.equal(omeara.reachedQuota, false);
  assert.equal(omeara.electedAt, 9);
  assert.equal(transferStatusText(m, omeara, 9), 'Elected without reaching the quota');
  assert.equal(transferStatusText(m, byName(m, 'Jim Ryan'), 9), 'Not elected');
  // The bulk exclusion's parcel: two donors, no split by source.
  const parcel = transferParcels(m).find((p) => p.stage === 2);
  assert.equal(parcel.from.length, 2);
});

test('Dáil 2024 Carlow–Kilkenny: a waiting surplus is found by the gains no loss explains', () => {
  const m = modelOf('dail-2024-carlow-kilkenny');
  assert.equal(heading(m, 1), "Count 2: Exclusion of David Egan, Noel Walsh, John O'Leary");
  assert.equal(heading(m, 11), 'Count 12: Exclusion of Patricia Stephenson');
  assert.ok(transferStageNotes(m, 11).includes("John McGuinness's surplus of 422 was not transferred at this count."));
  assert.equal(heading(m, 12), "Count 13: Transfer of John McGuinness's surplus");
  assert.equal(m.stages[12].distributed, 422);
  assert.equal(m.stages[12].nonTransferable, 0);
  assert.equal(heading(m, 14), "Count 15: Transfer of Catherine Callaghan's surplus");
  assert.equal(byName(m, 'Catherine Callaghan').totals[14], 11627);
});

test('Dáil 1927 Cork Borough (Wikipedia columns): surpluses in order, largest first', () => {
  const m = modelOf('dail-1927-09-cork-borough');
  assert.deepEqual([1, 2, 3].map((i) => heading(m, i)), [
    "Count 2: Transfer of W T Cosgrave's surplus",
    "Count 3: Transfer of Seán French's surplus",
    "Count 4: Transfer of Barry M Egan's surplus",
  ]);
  assert.equal(heading(m, 4), 'Count 5: Exclusion of Luke Duffy');
});

test('Irish local 2024 Adare-Rathkeale and NI local 2023 Botanic', () => {
  const a = modelOf('ireland-local-2024-adare-rathkeale');
  assert.equal(a.unit, 'count');
  assert.equal(heading(a, 2), 'Count 3: Exclusion of Joanne Collins, Robert Daly');
  assert.equal(heading(a, 4), "Count 5: Transfer of Adam Teskey's surplus");
  assert.equal(a.stages[3].deferred.length, 1);
  const b = modelOf('ni-local-2023-botanic');
  assert.equal(b.unit, 'stage');
  assert.equal(heading(b, 2), 'Stage 3: Exclusion of Neil Moore, Paddy Lynn, Idris Maiga');
  // The source's non-transferable row is used where it gives one.
  assert.equal(b.stages[7].ntRecorded, true);
  assert.equal(b.stages[7].nonTransferable, 494.9);
});

test('NI European 2019: a five-candidate exclusion at stage 2', () => {
  const m = modelOf('ni-european-2019');
  assert.equal(m.unit, 'stage');
  assert.equal(m.stages[1].exclusions.length, 5);
  assert.equal(heading(m, 3), "Stage 4: Transfer of Diane Dodds's surplus");
});

test('presidential: no surplus count; a single count when the quota is reached on the first', () => {
  const m = modelOf('president-1990');
  assert.equal(m.unit, 'count');
  assert.ok(!m.stages.some((s) => s.kind === 'surplus'));
  assert.equal(heading(m, 1), 'Count 2: Exclusion of Austin Currie');
  assert.equal(byName(m, 'Mary Robinson').electedAt, 1);
  const one = modelOf('president-2018');
  assert.equal(one.stages.length, 1);
  assert.equal(transferStatusText(one, byName(one, 'Peter Casey'), 0), 'Not elected');
});

test('Seanad panels: values of 1,000 a paper are said so', () => {
  const m = modelOf('seanad-2016-labour-panel');
  assert.equal(m.unit, 'count');
  assert.equal(m.paperValue, 1000);
  assert.ok(transfersModelNotes(m).includes('Totals are values: each ballot paper counts 1,000.'));
  assert.equal(heading(m, 15), "Count 16: Transfer of Jennifer Murnane O'Connor's surplus");
});

test('the 1996 Forum: D\'Hondt seat by seat, matching the seats the source records', () => {
  const m = modelOf('forum-1996-belfast-east');
  assert.equal(m.kind, 'dhondt');
  assert.equal(m.unit, 'seat');
  assert.equal(m.seatMismatch, false);
  assert.deepEqual(m.stages.map((s) => m.candidates.find((c) => c.id === s.elected[0]).name), ['DUP', 'UUP', 'Alliance', 'DUP', 'UUP']);
  assert.equal(heading(m, 3), 'Seat 4: DUP: 11,270 ÷ 2');
  assert.equal(byName(m, 'DUP').seats[4], 2);
  assert.ok(transfersModelNotes(m)[0].includes("D'Hondt"));
});

test('the statute\'s word: Stage for NI bodies, Count for Irish ones', () => {
  assert.equal(transfersJurisdiction({ bodySlug: 'dail-eireann' }), 'ireland');
  assert.equal(transfersJurisdiction({ bodySlug: 'seanad-eireann' }), 'ireland');
  assert.equal(transfersJurisdiction({ bodySlug: 'ireland-european' }), 'ireland');
  assert.equal(transfersJurisdiction({ body: 'European Parliament (Ireland)' }), 'ireland');
  assert.equal(transfersJurisdiction({ bodySlug: 'european-parliament' }), 'ni');
  assert.equal(transfersJurisdiction({ bodySlug: 'northern-ireland-assembly' }), 'ni');
  assert.equal(transfersJurisdiction({ bodySlug: 'local-government-belfast' }), 'ni');
  assert.equal(buildTransfersModel({ payload: null }).kind, 'none');
});

test('layout: compact below the breakpoint, no text under 11px, rows fill the height between their floor and ceiling', () => {
  const m = modelOf('dail-2024-carlow-kilkenny');
  for (const [width, height] of [[320, 120], [375, 400], [480, 900], [768, 500], [1400, 2000]]) {
    const L = layoutTransfersBars(m, { width, height });
    assert.equal(L.compact, width < COMPACT_BELOW, `${width}`);
    assert.ok(L.font >= MIN_FONT && L.smallFont >= MIN_FONT, `${width}x${height} font`);
    assert.ok(L.plotWidth > 0 && L.plotX + L.plotWidth <= L.width, `${width}x${height} plot`);
    // Every candidate is drawn: a short box gets a taller drawing, never a clipped one.
    assert.ok(L.height >= L.top + L.rows * L.rowHeight, `${width}x${height} height`);
    if (!L.compact) assert.ok(L.nameWidth <= width * 0.34 + 1 && L.plotWidth >= width * 0.39, `${width} columns`);
    for (const [id, text] of Object.entries(L.names)) {
      if (text.endsWith('…')) assert.ok(estimateTransfersText(text, L.font) <= L.nameWidth, id);
    }
  }
  const tall = layoutTransfersBars(m, { width: 1000, height: 4000 });
  assert.equal(tall.rowHeight, 34);
  const short = layoutTransfersBars(m, { width: 1000, height: 200 });
  assert.equal(short.rowHeight, 22);
  assert.equal(fitTransfersText('Jennifer Murnane O\'Connor', 60, 12, estimateTransfersText).endsWith('…'), true);
  assert.equal(fitTransfersText('Long', 60, 12, estimateTransfersText), 'Long');
});

test('frames: bars never pass the plot, the quota line is inside it, the elected stand first', () => {
  const m = modelOf('ni-assembly-2022-belfast-east');
  const L = layoutTransfersBars(m, { width: 900, height: 500 });
  m.stages.forEach((_, i) => {
    const f = transfersFrame(m, L, i);
    assert.equal(f.rows.length, m.candidates.length + 1);
    assert.equal(f.rows[f.rows.length - 1].id, NT_ROW_ID);
    for (const r of f.rows) assert.ok(r.length >= 0 && r.length <= L.plotWidth + 0.01, `stage ${i} ${r.id}`);
    assert.ok(f.thresholdX > L.plotX && f.thresholdX < L.plotX + L.plotWidth);
  });
  const order = transferRowOrder(m, 10).map((id) => m.candidates.find((c) => c.id === id).name);
  assert.deepEqual(order.slice(0, 5).sort(), ['Andy Allen', 'David Brooks', 'Joanne Bunting', 'Naomi Long', 'Peter McReynolds']);
  assert.equal(order[5], 'Brian Smyth');
  assert.equal(order[6], 'John Ross'); // the latest excluded first among the excluded
});

test('the flow view: every band a well-formed path, a parcel for a bulk exclusion, wider than the box when the count is long', () => {
  const m = modelOf('dail-2024-tipperary-north');
  const flow = layoutTransfersFlow(m, { width: 900, height: 400 });
  assert.ok(flow.links.length > m.stages.length);
  for (const l of flow.links) assert.match(l.d, /^M[-\d.]+,[-\d.]+C/);
  assert.ok(!flow.links.some((l) => /NaN|Infinity/.test(l.d)));
  assert.ok(flow.nodes.some((n) => n.kind === 'parcel' && n.stage === 2));
  const seanad = modelOf('seanad-2016-labour-panel');
  const narrow = layoutTransfersFlow(seanad, { width: 375, height: 300 });
  assert.ok(narrow.width > 375);
  assert.ok(narrow.labels.every((l) => l.y <= narrow.height));
});

test('renderers: the stage SVG, the flow SVG, the table and a standalone export', () => {
  const m = modelOf('ni-assembly-2022-belfast-east');
  const L = layoutTransfersBars(m, { width: 640, height: 480 });
  const svg = renderTransfersBarsSvg(m, L, transfersFrame(m, L, 2));
  assert.match(svg, /role="img"/);
  assert.match(svg, /aria-label="Stage 3: Exclusion of Eoin MacNeill"/);
  assert.equal((svg.match(/data-row=/g) || []).length, m.candidates.length + 1);
  assert.ok(!/NaN|undefined/.test(svg));
  const flow = renderTransfersFlowSvg(m, layoutTransfersFlow(m, { width: 640, height: 400 }));
  assert.ok(!/NaN|undefined/.test(flow));
  const table = transfersTableHtml(m);
  assert.equal((table.match(/<th scope="col">/g) || []).length, m.stages.length + 1);
  assert.match(table, /Stage 11: Exclusion of John Ross/);
  assert.match(table, /75\.60 \(\+3\.60\)/);
  const out = transfersExportSvg(svg, { width: L.width, height: L.height, font: L.font, title: 'Belfast East', subtitle: 'Stage 3' });
  assert.match(out.svg, /^<\?xml/);
  assert.match(out.svg, /<style>/);
  assert.ok(!out.svg.includes('var('), 'an exported file reads no page tokens');
  assert.ok(out.width > L.width && out.height > L.height);
  const forum = modelOf('forum-1996-belfast-east');
  const FL = layoutTransfersBars(forum, { width: 375, height: 600 });
  const forumSvg = renderTransfersBarsSvg(forum, FL, transfersFrame(forum, FL, 4));
  assert.match(forumSvg, /Highest average 4,304/);
  assert.match(forumSvg, /2 seats/);
});

test('the engine switch: the address, then the browser, then the config (svg)', () => {
  assert.equal(transfersEngine({ location: { search: '?transfers=svg' } }), 'svg');
  assert.equal(transfersEngine({ location: { search: '?transfers=legacy' }, localStorage: { getItem: () => 'svg' } }), 'legacy');
  assert.equal(transfersEngine({ location: { search: '' }, localStorage: { getItem: () => 'svg' } }), 'svg');
  assert.equal(transfersEngine({ location: { search: '' }, localStorage: { getItem: () => 'legacy' } }), 'legacy');
  assert.equal(transfersEngine({ location: { search: '?transfers=bogus' } }), 'svg');
  assert.equal(transfersEngine({}), 'svg');
  assert.equal(transfersEngine({ location: { search: '' }, localStorage: { getItem: () => { throw new Error('blocked'); } } }), 'svg');
});

test('TRANSFERS_PLAYBACK: every allowed move, and the forbidden ones throw', () => {
  TRANSFERS_PLAYBACK.assertPath(['playing', 'paused', 'stepping', 'paused', 'finished', 'playing', 'finished', 'paused']);
  const forbidden = [['finished', 'stepping'], ['paused', 'paused'], ['playing', 'playing'], ['finished', 'finished'], ['stepping', 'stepping']];
  for (const [from, to] of forbidden) {
    assert.throws(() => TRANSFERS_PLAYBACK.assertTransition(from, to), /transfers playback/);
  }
  for (const from of TRANSFERS_PLAYBACK.states) {
    for (const to of TRANSFERS_PLAYBACK.states) {
      const listed = TRANSFERS_PLAYBACK.transitions[from].includes(to);
      assert.equal(TRANSFERS_PLAYBACK.can(from, to), listed, `${from} -> ${to}`);
    }
  }
});
