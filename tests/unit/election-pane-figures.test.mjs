// The map's election results pane after the review of 28 Nov 2026 (phase 0): unknown figures stay
// unknown (A10), party control is a hold or gain only when both winners are known (A11), missing
// seat winners are a stated shortfall (A12), every source is listed (C4/E3), the column menu is
// placed inside the visible viewport (E2), a canonical party groups its labels (O3), and the
// catalogue list never takes over from a page the address is opening (E1).
//
//   node --test election-pane-figures.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  candidateNameDisplay,
  candidatePartyDisplay,
  candidatePartyKey,
  printedLabelAddsSomething,
  knownChange,
  knownTotal,
  partyControlChange,
  seatLeader,
  seatShortfall,
  shareOf,
  turnoutFigures
} from '@civgraph/map/election/pane-figures.mjs';
import { groupElectionSources, sourceItemHtml, sourceListHtml } from '@civgraph/map/election/source-list.mjs';
import { menuViewport, placeColumnMenu } from '@civgraph/map/column-menu-placement.mjs';
import { citationsUrl, fetchCitations } from '@civgraph/map/election/transport.mjs';
import { catalogueListMayTakeOver } from '@civgraph/map/src/app/helpers.mjs';

test('a total no source gives is unknown, not 0, and its shares are unknown, not 0% or 100%', () => {
  assert.equal(knownTotal(0), null);
  assert.equal(knownTotal(''), null);
  assert.equal(knownTotal(null), null);
  assert.equal(knownTotal('1200'), 1200);
  assert.equal(shareOf(50, 0), null);
  assert.equal(shareOf(50, null), null);
  assert.equal(shareOf(null, 100), null);
  assert.equal(shareOf(25, 100), 25);
  const none = turnoutFigures({ electorate: 0, totalPoll: 0, validPoll: 0, spoiled: null });
  assert.deepEqual(
    [none.electorate, none.turnoutPct, none.validPct, none.didNotVote, none.didNotVotePct, none.electoratePct],
    [null, null, null, null, null, null]
  );
  const known = turnoutFigures({ electorate: 1000, totalPoll: 600, validPoll: 590, spoiled: 10 });
  assert.equal(known.turnoutPct, 60);
  assert.equal(known.didNotVote, 400);
  assert.equal(known.electoratePct, 100);
  // An electorate without a poll: no "No vote" figure (it used to be the whole electorate).
  const noPoll = turnoutFigures({ electorate: 1000, totalPoll: null, validPoll: null, spoiled: null });
  assert.equal(noPoll.didNotVote, null);
  assert.equal(noPoll.electoratePct, 100);
  assert.equal(knownChange(5, null), null);
  assert.equal(knownChange(5, 3), 2);
});

test('party control: a hold or a gain only when both winners are known; ties and blanks say nothing', () => {
  assert.equal(partyControlChange(null, { key: 'sf', party: 'Sinn Féin' }), null);
  assert.equal(partyControlChange({ key: 'sf', party: 'Sinn Féin' }, null), null);
  assert.deepEqual(partyControlChange({ key: 'sf', party: 'Sinn Féin' }, { key: 'sf', party: 'Sinn Fein' }), { kind: 'hold', party: 'Sinn Féin' });
  assert.deepEqual(partyControlChange({ key: 'dup', party: 'DUP' }, { key: 'uup', party: 'UUP' }), { kind: 'gain', party: 'DUP', from: 'UUP' });
  assert.equal(seatLeader([{ seats: 2 }, { seats: 2 }]), null);
  assert.equal(seatLeader([{ seats: 0 }]), null);
  assert.deepEqual(seatLeader([{ seats: 1, party: 'A' }, { seats: 3, party: 'B' }]), { seats: 3, party: 'B' });
  // The results maps' tie rule (core's seat-ties.mjs): parties level on seats are a tie however
  // their first preferences differ, so no party holds or gains a seat the map draws in stripes.
  assert.equal(seatLeader([{ seats: 1, party: 'DUP', firstPrefs: 9000 }, { seats: 1, party: 'SF', firstPrefs: 12000 }, { seats: 1, party: 'AP', firstPrefs: 5000 }]), null);
  assert.deepEqual(seatLeader([{ seats: 2, party: 'DUP', firstPrefs: 9000 }, { seats: 1, party: 'SF', firstPrefs: 12000 }]), { seats: 2, party: 'DUP', firstPrefs: 9000 });
});

test('seats whose winners are not recorded are a shortfall, never filled', () => {
  assert.deepEqual(seatShortfall(5, 3), { seats: 5, named: 3, missing: 2 });
  assert.deepEqual(seatShortfall(5, 5), { seats: 5, named: 5, missing: 0 });
  assert.deepEqual(seatShortfall(null, 2), { seats: 2, named: 2, missing: 0 });
});

test('a canonical party groups its ballot labels and shows the label as printed where it differs', () => {
  assert.equal(candidatePartyKey({ partyId: 'irish-labour', party: 'Ir Lab' }), 'irish-labour');
  assert.equal(candidatePartyKey({ party: 'Ir Lab' }), 'Ir Lab');
  assert.deepEqual(candidatePartyDisplay({ partyId: 'irish-labour', partyName: 'Labour Party', party: 'Ir Lab' }), { name: 'Labour Party', asPrinted: 'Ir Lab' });
  assert.deepEqual(candidatePartyDisplay({ partyId: 'sinn-fein', partyName: 'Sinn Féin', party: 'Sinn Fein' }), { name: 'Sinn Féin', asPrinted: null });
  assert.deepEqual(candidatePartyDisplay({ partyName: 'Workers\' Party', party: 'Republican Clubs', partyAsPrinted: 'Rep. Clubs' }), { name: 'Workers\' Party', asPrinted: 'Rep. Clubs' });
  assert.deepEqual(candidatePartyDisplay({ party: 'Fine Gael' }), { name: 'Fine Gael', asPrinted: null });
});

test('the printed label is in brackets only when it adds something: not "DUP (DUP)" (owner, 18 Dec 2026)', () => {
  // The table shows the party by its abbreviation: a printed label that is that abbreviation, or the full name, is not repeated.
  assert.deepEqual(candidatePartyDisplay({ partyId: 'dup', partyName: 'Democratic Unionist Party', party: 'DUP' }), { name: 'Democratic Unionist Party', asPrinted: null });
  assert.deepEqual(candidatePartyDisplay({ partyId: 'uup', partyName: 'Ulster Unionist Party', party: 'UUP' }), { name: 'Ulster Unionist Party', asPrinted: null });
  assert.equal(printedLabelAddsSomething('dup', 'DUP'), false);
  assert.equal(printedLabelAddsSomething('Democratic Unionist Party', 'DUP'), false);
  assert.equal(printedLabelAddsSomething('', 'DUP'), false);
  // A label that says more is kept: another spelling, or a party under its earlier name.
  assert.deepEqual(candidatePartyDisplay({ partyId: 'alliance', partyName: 'Alliance Party', party: 'Alliance' }), { name: 'Alliance Party', asPrinted: 'Alliance' });
  assert.equal(printedLabelAddsSomething('Rep. Clubs', 'Workers\' Party'), true);
});

test('every source is listed: titles linked as the pages link them, checks and counts said', () => {
  assert.equal(sourceListHtml([]), '');
  assert.equal(sourceListHtml(null), '');
  const html = sourceListHtml([
    { title: 'Walker', publisher: 'RIA', checked: 1, scope: 'every figure' },
    { title: 'ElectionsIreland', url: 'https://electionsireland.org/x', checked: 0 },
    { title: 'Gone', url: 'https://gone.example/x', urlDead: 1, archiveUrl: 'https://web.archive.org/x' }
  ]);
  assert.match(html, /<details class="test2-election-sources"><summary[^>]*>All sources \(3\)<\/summary>/);
  assert.match(html, /<cite>Walker<\/cite> \(RIA\)/);
  assert.match(html, /checked: every figure/);
  assert.match(html, /not checked against these figures/);
  assert.match(html, /web\.archive\.org\/x[^>]*>Gone<\/a> \(archived copy\)/);
  assert.match(html, /<s><a href="https:\/\/gone\.example\/x"/);
  assert.match(sourceListHtml([{ title: 'Gallagher', contests: 30 }], { scope: 'election' }), /Sources for this election \(1\)[\s\S]*cited for 30 contests/);
  assert.match(sourceItemHtml({ title: '<b>' }), /&lt;b&gt;/);
  // A provenance note replaces the plain "not checked" line rather than repeating it.
  assert.doesNotMatch(sourceItemHtml({ title: 'EI', checked: 0, checkNote: 'recorded when imported' }), /not checked against these figures/);
});

test('an election lists each work once: the pages of one site are one source, cited for all their contests', () => {
  const grouped = groupElectionSources([
    { host: 'electionsireland.org', url: 'https://electionsireland.org/a', contests: 1 },
    { host: 'electionsireland.org', url: 'https://electionsireland.org/b', contests: 1 },
    { title: 'Walker', publisher: 'RIA', contests: 40 }
  ]);
  assert.equal(grouped.length, 2);
  assert.deepEqual(grouped[0], { host: 'electionsireland.org', url: null, archiveUrl: null, urlDead: null, contests: 2 });
  assert.equal(grouped[1]?.contests, 40);
  const one = groupElectionSources([{ title: 'T', url: 'https://x/1', contests: 3 }]);
  assert.equal(one[0]?.url, 'https://x/1');
});

test('citations come from the one elections API door the app uses, and a failure is null', async () => {
  assert.equal(citationsUrl('dail-eireann__1927-09-15', 3), '/_api/elections?view=citations&key=dail-eireann__1927-09-15&constituency=3');
  assert.equal(citationsUrl('k'), '/_api/elections?view=citations&key=k');
  const ok = /** @type {any} */ (async () => ({ ok: true, json: async () => ({ citations: [{ title: 'A' }], sources: [{ title: 'B' }] }) }));
  assert.deepEqual(await fetchCitations('k', 0, { fetchImpl: ok }), [{ title: 'A' }]);
  assert.deepEqual(await fetchCitations('k', null, { fetchImpl: ok }), [{ title: 'B' }]);
  const down = /** @type {any} */ (async () => ({ ok: false }));
  assert.equal(await fetchCitations('k', 0, { fetchImpl: down }), null);
  const thrown = /** @type {any} */ (async () => { throw new Error('offline'); });
  assert.equal(await fetchCitations('k', 0, { fetchImpl: thrown }), null);
});

test('the column menu stays inside the visible viewport, above its header when there is more room', () => {
  const view = menuViewport({ innerWidth: 400, innerHeight: 800, visualViewport: { width: 375, height: 400, offsetLeft: 0, offsetTop: 300 } });
  assert.deepEqual(view, { left: 0, top: 300, width: 375, height: 400 });
  assert.deepEqual(menuViewport({ innerWidth: 1280, innerHeight: 800 }, { clientWidth: 1265, clientHeight: 790 }), { left: 0, top: 0, width: 1280, height: 800 });
  const desk = { left: 0, top: 0, width: 1280, height: 800 };
  // Right-aligned under a header near the right edge: never past the edge.
  const right = placeColumnMenu({ top: 100, bottom: 120, right: 1200 }, { width: 248, height: 300 }, desk, { topBoundary: 64 });
  assert.equal(right.left, 1200 - 248);
  assert.equal(right.top, 124);
  const nearRight = placeColumnMenu({ top: 100, bottom: 120, right: 1300 }, { width: 248, height: 300 }, desk, { topBoundary: 64 });
  assert.equal(nearRight.left, 1280 - 248 - 8);
  // A header low on the screen opens upwards and stays below the site header.
  const low = placeColumnMenu({ top: 700, bottom: 720, right: 600 }, { width: 248, height: 500 }, desk, { topBoundary: 64 });
  assert.equal(low.above, true);
  assert.ok(low.top >= 64 && low.top + Math.min(500, low.maxHeight) <= 700);
  // A phone with the keyboard up: inside the visual viewport.
  const phone = placeColumnMenu({ top: 320, bottom: 340, right: 370 }, { width: 248, height: 600 }, view, { topBoundary: 64 });
  assert.ok(phone.top >= 300 + 8);
  assert.ok(phone.top + Math.min(600, phone.maxHeight) <= 700 - 8 + 0.001);
});

test('the catalogue list never takes over while a page is open or the address is opening one (E1)', () => {
  assert.equal(catalogueListMayTakeOver({}), true);
  assert.equal(catalogueListMayTakeOver({ pendingPage: { kind: 'person', key: 'x' } }), false);
  assert.equal(catalogueListMayTakeOver({ currentPage: { kind: 'person' }, detailViewOpen: true }), false);
  assert.equal(catalogueListMayTakeOver({ currentDetailMapId: 'pc-2023', detailViewOpen: true }), false);
  assert.equal(catalogueListMayTakeOver({ currentPage: { kind: 'person' }, detailViewOpen: false }), true);
});

test('candidateNameDisplay: the cleaned name, the name as printed beside it where it differs (decision O5)', () => {
  assert.deepEqual(candidateNameDisplay({ name: "Wm. M'Clenahan", displayName: 'William McClenahan', nameAsPrinted: "Wm. M'Clenahan" }), { name: 'William McClenahan', asPrinted: "Wm. M'Clenahan" });
  assert.deepEqual(candidateNameDisplay({ name: 'John Glasgow', nameAsPrinted: 'John Glasgow' }), { name: 'John Glasgow', asPrinted: null });
  assert.deepEqual(candidateNameDisplay({ candidate: 'Ann Bell' }), { name: 'Ann Bell', asPrinted: null });
});
