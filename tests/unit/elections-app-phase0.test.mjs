/**
 * The Elections app's phase-0 fixes (review of 28 Nov 2026): STV seat estimates hidden (owner O2),
 * the tools' body pickers (D1), one by-election classifier for the home page and the tracker (D3),
 * and the merged party with its label as printed (owner O3).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NOTE, seatEstimatesShown, seatsHiddenLimit } from '../../site/apps/elections/lib/limits.js';
import { bodySummaries, fitsTool, pickerBodies, toolBodySlugs } from '../../site/apps/elections/lib/body-list.js';
import { NAME_TEXT, PARTY_TEXT, asPrintedHtml, nameAsPrintedHtml, partyKey, rowLabelsAsPrinted } from '../../site/apps/elections/lib/party.js';
import { NO_PARTY_IDS as SEAT_NO_PARTY_IDS, seatParty } from '../../site/apps/elections/lib/most-seats.js';
import { countSheet } from '../../site/apps/elections/lib/count.js';
import { CHART_TEXT } from '../../site/apps/elections/lib/chart-data.js';
import { METHODS } from '../../site/apps/elections/lib/methods.js';
import { partyRows } from '../../site/apps/elections/views/election.js';
import { EXTRACT_COLUMNS, NO_PARTY, NO_PARTY_IDS, bodyToolStats, extractRow, partyOf } from '../../scripts/build/elections-app/model.mjs';
import { buildTables, byElectionCounts } from '../../scripts/build/elections-app/bodies-model.mjs';
import { PUBLISHABLE_COLUMNS } from '../../scripts/build/elections-app/data.mjs';
import { loadLanguageStrings } from '../../scripts/i18n/bundles.mjs';

const esc = (/** @type {string} */ s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const en = new Set(Object.values(loadLanguageStrings('en').strings));

// ------------------------------------------------------------------ O2: STV seat estimates hidden

test('O2 and plan 1.1: STV seat estimates only with the transfer model; first past the post keeps them', () => {
  assert.equal(seatEstimatesShown('stv-gregory'), false);
  assert.equal(seatEstimatesShown('stv-hare'), false);
  assert.equal(seatEstimatesShown('stv-hare', true), true, 'with the transfer model');
  assert.equal(seatEstimatesShown('fptp'), true);
  assert.equal(seatEstimatesShown('block-vote'), true);
  assert.deepEqual(seatsHiddenLimit('stv-hare'), { id: 'seats-hidden', sentences: [NOTE.seatsHidden] });
  assert.deepEqual(seatsHiddenLimit('stv-hare', false, true), { id: 'seats-hidden', sentences: [NOTE.seatsHiddenUntested] }, 'a body whose test did not beat quotas');
  assert.equal(seatsHiddenLimit('stv-hare', true), null);
  assert.equal(seatsHiddenLimit('fptp'), null);
  for (const s of [NOTE.seatsHidden, NOTE.seatsHiddenUntested, NOTE.transfersModelled]) assert.ok(en.has(s), `the note is keyed (R10): ${s.slice(0, 40)}`);
  const p = METHODS.find((m) => m.id === 'seat-estimates')?.paragraphs || [];
  assert.ok(p.some((s) => /It is used only for a body where it gives fewer seats to the wrong party/.test(s)), 'the methods page says when the model is used');
  for (const s of p) assert.ok(en.has(s), `methods paragraph keyed: ${s.slice(0, 40)}`);
});

test('O2 and plan 1.1: the swingometer and notional views ask the registry rule and the transfer model', () => {
  for (const view of ['swing', 'notional']) {
    const src = readFileSync(new URL(`../../site/apps/elections/views/${view}.js`, import.meta.url), 'utf8');
    assert.match(src, /seatEstimatesShown\(el\.votingSystem, !!model\)/, `${view} decides by the voting system and the model`);
    assert.match(src, /seatsHiddenLimit\(el\.votingSystem, !!model, !!table\)/, `${view} shows the note`);
    assert.match(src, /stvModel\(table, el\)/, `${view} takes the election's transfer model`);
  }
  for (const s of [CHART_TEXT.notionalLargest, CHART_TEXT.largestShare]) assert.ok(en.has(s), `keyed: ${s}`);
});

// ------------------------------------------------------------------ D1: the tools' bodies

test('D1: body tool figures from extract rows', () => {
  const row = (/** @type {string} */ key, /** @type {number} */ seq, /** @type {number | null} */ votes, extra = {}) => ({ election_key: key, kind: 'general', contest_seq: seq, votes, unopposed: false, ...extra });
  const stats = bodyToolStats([
    row('a__1', 0, 100, { seats: 1 }), row('a__1', 1, 50, { seats: 1 }), row('a__1', 2, null, { seats: 1 }),
    row('a__2', 0, 10), row('a__2', 1, 20),
    // mostly unopposed: votes for one contest of three
    row('a__3', 0, 5), row('a__3', 1, null, { unopposed: true }), row('a__3', 2, null, { unopposed: true }),
    // a by-election never counts as a general election
    row('a__4', 0, 99, { kind: 'by-election' }), row('a__4', 1, 99, { kind: 'by-election' }),
  ], new Set(['a__2']));
  assert.deepEqual(stats, { generalElections: 3, votedElections: 2, maxContests: 3, maxSeats: 3, mapped: true });
  assert.deepEqual(bodyToolStats([row('l__1', 0, 400, { seats: 1 }), row('l__2', 0, 300, { seats: 1 })]), { generalElections: 2, votedElections: 2, maxContests: 1, maxSeats: 1, mapped: false }, 'a one-contest body (a leadership vote): votes, but one contest and one seat');
  assert.equal(bodyToolStats([row('e__1', 0, 5, { seats: 1 }), row('e__1', 0, 4, { seats: 1 }), row('e__1', 0, 3, { seats: 1 })]).maxSeats, 3, 'one three-seat contest');
});

test('D1: each picker lists only the bodies its tool can show', () => {
  const t = (/** @type {number} */ voted, /** @type {number} */ contests, /** @type {boolean} */ mapped, seats = contests) => ({ generalElections: voted + 1, votedElections: voted, maxContests: contests, maxSeats: seats, mapped });
  const bodies = [
    { slug: 'assembly', tools: t(6, 18, true) },
    { slug: 'leadership', tools: t(0, 1, false) },
    { slug: 'president', tools: t(0, 1, false) },
    { slug: 'seanad', tools: t(3, 5, false) },
    { slug: 'old-council', tools: t(1, 8, false) },
    // Northern Ireland's European elections: one three-seat contest
    { slug: 'euro-ni', tools: t(9, 1, true, 3) },
  ];
  assert.deepEqual([...(toolBodySlugs('swing', bodies) || [])], ['assembly']);
  assert.deepEqual([...(toolBodySlugs('compare', bodies) || [])], ['assembly', 'seanad', 'euro-ni']);
  // One area, however many seats, is no map (benchmark of 29 Nov 2026, fix 9).
  assert.deepEqual([...(toolBodySlugs('map', bodies) || [])], ['assembly']);
  assert.equal(toolBodySlugs('swing', [{ slug: 'x' }]), null, 'extracts without tool figures: no filter');
  assert.equal(toolBodySlugs('swing', null), null);
  assert.equal(fitsTool('swing', t(2, 2, true)), true);
  assert.equal(fitsTool('swing', t(1, 2, true)), false);
  const index = /** @type {any[]} */ ([
    { bodySlug: 'assembly', body: 'Assembly' }, { bodySlug: 'leadership', body: 'Leadership' }, { bodySlug: 'assembly', body: 'Assembly' },
  ]);
  assert.deepEqual(pickerBodies(index, new Set(['assembly']), 'assembly'), [['assembly', 'Assembly']]);
  assert.deepEqual(pickerBodies(index, new Set(['assembly']), 'leadership'), [['assembly', 'Assembly'], ['leadership', 'Leadership']], 'the current body stays in its picker');
  assert.equal(pickerBodies(index, null, 'assembly').length, 2);
});

// ------------------------------------------------------------------ D3: one by-election classifier

test('D3: the home page and the tracker count by-elections by the same classifier', () => {
  const c = (/** @type {string} */ slug, more = {}) => ({ seq: 1, name: slug, slug, seats: 1, electorate: null, turnout: null, majority: null, majorityPct: null, validPoll: null, unopposed: false, notes: [], cands: [{ name: slug, personId: null, party: 'p', votes: null, elected: true }], ...more });
  const vacancy = { notes: [{ label: 'Note', text: 'By-election to fill a casual vacancy.' }] };
  const els = /** @type {any[]} */ ([
    // Westminster: a by-election of two seats on one day is two contests
    { key: 'hoc__1900-01-01', body: 'hoc', unit: 'hoc', council: false, kind: 'general', date: '1900-01-01', contests: [c('a'), c('b')] },
    { key: 'hoc__1901-01-01', body: 'hoc', unit: 'hoc', council: false, kind: 'by-election', date: '1901-01-01', contests: [c('a'), c('b', { seq: 2 })] },
    { key: 'hoc__1902-01-01', body: 'hoc', unit: 'hoc', council: false, kind: 'by-election', date: '1902-01-01', contests: [c('a')] },
    // a council: a whole-council election, then casual vacancies filed under the ordinary kind
    { key: 'cbc__1920-01-15', body: 'cbc', unit: 'cbc', council: true, kind: 'general', date: '1920-01-15', contests: [c('w1'), c('w2')] },
    { key: 'cbc__1921-03-01', body: 'cbc', unit: 'cbc', council: true, kind: 'general', date: '1921-03-01', contests: [c('w1', vacancy)] },
    { key: 'cbc__1922-01-15', body: 'cbc', unit: 'cbc', council: true, kind: 'general', date: '1922-01-15', contests: [c('w1'), c('w2', vacancy)] },
  ]);
  const counts = byElectionCounts(els);
  assert.deepEqual(counts, { cbc: { byElections: 2, filedAsGeneral: 1 }, hoc: { byElections: 3, filedAsGeneral: 0 } });
  // The tracker's own rows agree, body by body.
  const { rows } = buildTables(els);
  for (const [body, n] of Object.entries(counts)) assert.equal(rows.filter((r) => r.type === 'by-election' && r.body === body).length, n.byElections, body);
  // And the home page shows them.
  const index = /** @type {any[]} */ (els.map((e) => ({ key: e.key, body: e.body, bodySlug: e.body, date: e.date, kind: e.kind, displayTitle: e.key, year: 0 })));
  const home = bodySummaries(index, () => [], counts);
  assert.deepEqual([home.get('hoc')?.general, home.get('hoc')?.by], [1, 3]);
  assert.deepEqual([home.get('cbc')?.general, home.get('cbc')?.by], [2, 2]);
  const old = bodySummaries(index, () => []);
  assert.deepEqual([old.get('hoc')?.general, old.get('hoc')?.by, old.get('cbc')?.by], [1, 2, 0], 'without the tracker counts the election kind decides, as before');
});

// ------------------------------------------------------------------ O3: the merged party

test('O3: a candidacy\'s party is its party id with the merged name; the label as printed is kept', () => {
  const lm = new Map([['ir lab', 'ir-lab']]);
  assert.deepEqual(partyOf({ party_id: 'irish-labour', party_label: 'Ir Lab', meta: { partyName: 'Labour Party' } }, lm), { key: 'irish-labour', name: 'Labour Party', asPrinted: 'Ir Lab' });
  assert.deepEqual(partyOf({ party_id: 'irish-labour', party_label: 'Labour Party', meta: { partyName: 'Labour Party' } }), { key: 'irish-labour', name: 'Labour Party', asPrinted: null });
  assert.deepEqual(partyOf({ party_id: null, party_label: 'Ir Lab', meta: {} }, lm), { key: 'ir-lab', name: 'Ir Lab', asPrinted: null }, 'no party id: the label fold, as before');
  for (const id of NO_PARTY_IDS) assert.deepEqual(partyOf({ party_id: id, party_label: '', meta: {} }), { key: null, name: null, asPrinted: null });
  assert.deepEqual([...SEAT_NO_PARTY_IDS], [...NO_PARTY_IDS], 'the app and the build name the same no-party ids');
});

test('O3: extract rows carry the merged party (party_slug, party_name) beside the label as printed (party)', () => {
  assert.equal(EXTRACT_COLUMNS.at(-1), 'party_name', 'added last: the earlier columns keep their places');
  for (const c of EXTRACT_COLUMNS) assert.ok(PUBLISHABLE_COLUMNS.includes(c), c);
  const el = { key: 'dail-eireann__1927-09-15', slug: 'dail-eireann-1927-09-15', body_slug: 'dail-eireann', date: '1927-09-15', year: 1927 };
  const contest = { seq: 0, name: 'Cork Borough', slug: 'cork-borough', meta: { validPoll: 1000 } };
  const r = extractRow(el, contest, { name: 'A', party_label: 'Labour Party (Ireland)', party_id: 'irish-labour', first_prefs: 100, meta: { partyName: 'Irish Labour' } });
  assert.deepEqual([r.party, r.party_slug, r.party_name], ['Labour Party (Ireland)', 'irish-labour', 'Irish Labour']);
  const none = extractRow(el, contest, { name: 'B', party_label: '', party_id: 'no-label', meta: {} });
  assert.deepEqual([none.party, none.party_slug, none.party_name], [NO_PARTY, null, NO_PARTY]);
});

test('O3: tables match parties by id and show the label as printed where it differs', () => {
  assert.equal(partyKey({ partyId: 'irish-labour', party: 'Irish Labour' }), 'irish-labour');
  assert.equal(partyKey({ party: 'Irish Labour' }), 'Irish Labour');
  assert.equal(asPrintedHtml('Irish Labour', 'Ir Lab', esc), ' <span class="el-muted el-as-printed">as printed: Ir Lab</span>');
  assert.equal(asPrintedHtml('Fianna Fáil', 'Fianna Fail', esc), '', 'accents and case aside, the same label');
  assert.equal(asPrintedHtml('Irish Labour', null, esc), '');
  assert.equal(rowLabelsAsPrinted({ party: 'Irish Labour', labels: ['Irish Labour', 'Ir Lab', 'Labour Party (Ireland)', 'Ir Lab'] }), 'Ir Lab, Labour Party (Ireland)');
  assert.ok(en.has(PARTY_TEXT.asPrinted), 'keyed (R10)');
  // A row renamed between elections still finds its previous result by id.
  const rows = partyRows([{ party: 'Irish Labour', partyId: 'irish-labour', seats: 13, stood: 20, votes: 100, colour: '' }],
    [{ party: 'Labour Party (Ireland)', partyId: 'irish-labour', seats: 22 }], { votes: false, prevVotes: false });
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.seatChange, -9);
  assert.equal(rows[0]?.isNew, false);
});

test('O5: a candidate shown by the cleaned name, the name as printed beside it where it differs (as Browse)', () => {
  const sheet = countSheet([
    { id: 1, name: "Wm. Jas. M'Clenahan", displayName: 'William James McClenahan', nameAsPrinted: "Wm. Jas. M'Clenahan", party: 'U', firstPrefs: 10, elected: 1, counts: [] },
    { id: 2, name: 'John Glasgow', nameAsPrinted: 'John Glasgow', party: 'Lab', firstPrefs: 5, counts: [] },
    { id: 3, name: 'Ann Bell', party: 'Lab', firstPrefs: 4, counts: [] },
  ]);
  const byId = new Map(sheet.rows.map((r) => [r.id, r]));
  assert.equal(byId.get('1')?.name, 'William James McClenahan');
  assert.equal(byId.get('1')?.nameAsPrinted, "Wm. Jas. M'Clenahan");
  assert.equal(byId.get('3')?.nameAsPrinted, null);
  const html = (/** @type {import('../../site/apps/elections/lib/count.js').SheetRow | undefined} */ r) => nameAsPrintedHtml(r?.name, r?.nameAsPrinted, esc);
  assert.equal(html(byId.get('1')), ` <span class="el-muted el-as-printed">(as printed: Wm. Jas. M'Clenahan)</span>`);
  assert.equal(html(byId.get('2')), '', 'the same name: nothing beside it');
  assert.equal(html(byId.get('3')), '');
  assert.equal(nameAsPrintedHtml('A', '<b>', esc), ' <span class="el-muted el-as-printed">(as printed: &lt;b>)</span>', 'escaped');
  assert.ok(en.has(NAME_TEXT.asPrinted), 'keyed (R10)');
});

test('O3: counts and seats read the merged party, the label kept as printed', () => {
  const sheet = countSheet([{ id: 1, name: 'A', party: 'Ir Lab', partyName: 'Irish Labour', partyId: 'irish-labour', firstPrefs: 10, elected: 1, counts: [] }, { id: 2, name: 'B', party: 'Fine Gael', firstPrefs: 5, counts: [] }]);
  assert.deepEqual(sheet.rows.map((r) => [r.party, r.partyAsPrinted]), [['Irish Labour', 'Ir Lab'], ['Fine Gael', null]]);
  assert.equal(seatParty({ party: 'Ir Lab', partyName: 'Irish Labour' }), 'Irish Labour');
  assert.equal(seatParty({ party: 'Ir Lab' }), 'Ir Lab');
  assert.equal(seatParty({ party: '', partyId: 'no-label' }), 'No party recorded');
});

test('a party= address written before party ids still opens the party (party=DUP -> its merged row)', async () => {
  const { partyFromParam } = await import('../../site/apps/elections/lib/party.js');
  const rows = [{ party: 'Sinn Féin', partyId: 'sinn-fein', labels: ['Sinn Féin'] }, { party: 'Democratic Unionist Party', partyId: 'dup', labels: ['DUP'] }];
  assert.equal(partyFromParam(rows, 'DUP'), 'Democratic Unionist Party');
  assert.equal(partyFromParam(rows, 'dup'), 'Democratic Unionist Party');
  assert.equal(partyFromParam(rows, 'Democratic Unionist Party'), 'Democratic Unionist Party');
  assert.equal(partyFromParam(rows, 'Nobody'), null);
  assert.equal(partyFromParam(rows, ''), null);
});

test('a swing or target address reads the party by id, or by the label or name it was written with', async () => {
  const { partyParam, idLike } = await import('../../site/apps/elections/lib/party.js');
  const q = new URLSearchParams('e=x&d.Alliance=8&d.sinn-fein=2&d.Democratic%20Unionist%20Party=-1&t.alliance=25');
  assert.equal(partyParam(q, 'd.', 'Alliance Party of Northern Ireland', 'alliance'), '8');
  assert.equal(partyParam(q, 'd.', 'Sinn Féin', 'sinn-fein'), '2');
  assert.equal(partyParam(q, 'd.', 'Democratic Unionist Party', 'dup'), '-1');
  assert.equal(partyParam(q, 'd.', 'Ulster Unionist Party', 'uup'), null);
  assert.equal(partyParam(q, 't.', 'Alliance Party of Northern Ireland', 'alliance'), '25');
  assert.equal(idLike('Sinn Féin'), 'sinn-fein');
});
