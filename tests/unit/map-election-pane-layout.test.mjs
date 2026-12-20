// The Maps page's Elections tab after the owner's requests of 18 Dec 2026 (w59-elections-ui):
// the results pane's notes and sources closed into one line beside or under the table, the pane
// opening at a readable height, the party strip scrolled by buttons and a drag, and its chips in
// the map's colours whatever name the records give a party.
//   node --test map-election-pane-layout.test.mjs (from the unit tests' folder)
import test from 'node:test';
import assert from 'node:assert/strict';

const { BESIDE_VIEWS, contestAsideHtml, contestAsideSummary, contestNoteLabels, contestSourceCount, paneLayoutHtml } = await import('@civgraph/map/election/contest-aside.mjs');
const { openingPaneHeight, READABLE_PANE } = await import('@civgraph/map/election/pane-height.mjs');
const { isStripDrag, stripDragScrollLeft, stripScrollState, stripScrollTarget, DRAG_THRESHOLD } = await import('@civgraph/map/views/strip-scroll.mjs');
const { partyStripHtml, stripChipColour, SCROLL_WORDS } = await import('@civgraph/map/views/party-strip-view.mjs');
const { sourceListCount, sourceListHtml } = await import('@civgraph/map/election/source-list.mjs');

test('the sources line: how many sources and the notes\' labels, in one short line', () => {
  assert.equal(contestAsideSummary({ sources: null }), 'Sources');
  assert.equal(contestAsideSummary({ sources: 5 }), 'Sources (5)');
  assert.equal(contestAsideSummary({ sources: 5, noteLabels: ['Corrected', 'Counts', 'Corrected'] }), 'Sources (5) · Notes: Corrected, Counts');
  assert.equal(contestAsideSummary({ sources: 0, noteLabels: ['Corrected'] }), 'Notes: Corrected');
  assert.equal(contestAsideSummary({ sources: 0 }), 'Sources');
  assert.deepEqual(contestNoteLabels([{ label: 'Corrected' }, { label: '' }, { label: 'Counts' }, { label: 'Corrected' }]), ['Corrected', 'Note', 'Counts']);
  assert.deepEqual(contestNoteLabels(null), []);
  // The source note cites one source even before (or without) the list.
  assert.equal(contestSourceCount(0, true), 1);
  assert.equal(contestSourceCount(5, true), 5);
  assert.equal(contestSourceCount(0, false), 0);
});

test('a contest\'s notes and sources are one closed disclosure, nothing dropped, hidden only when there is nothing yet', () => {
  const html = contestAsideHtml({ notesHtml: '<dl>NOTE</dl>', sourceNoteHtml: '<div>SOURCE</div>', noteLabels: ['Corrected'], slotHtml: '<div data-election-sources="contest"></div>' });
  assert.match(html, /^<details class="election-contest-aside" data-election-aside/);
  assert.doesNotMatch(html, /<details[^>]* open/);
  assert.match(html, /<summary[^>]*>Sources · Notes: Corrected<\/summary>/);
  assert.ok(html.indexOf('NOTE') < html.indexOf('SOURCE') && html.indexOf('SOURCE') < html.indexOf('data-election-sources'));
  assert.match(html, /data-source-note="1"/);
  assert.doesNotMatch(html, / hidden/);
  const empty = contestAsideHtml({ slotHtml: '<div data-election-sources="contest"></div>' });
  assert.match(empty, /<details[^>]* hidden>/);
});

test('the layout puts the secondary content beside the table only for views that leave room', () => {
  assert.deepEqual([...BESIDE_VIEWS], ['party', 'candidate', 'local-party', 'results']);
  const beside = paneLayoutHtml({ main: 'T', aside: 'A', beside: true });
  assert.equal(beside, '<div class="election-contest-layout election-contest-layout--beside"><div class="election-contest-layout__main">T</div><aside class="election-contest-layout__aside">A</aside></div>');
  assert.doesNotMatch(paneLayoutHtml({ main: 'T', aside: 'A' }), /--beside/);
  assert.doesNotMatch(paneLayoutHtml({ main: 'T', aside: '' }), /<aside/);
});

test('inside the closed line the list of sources is open, and counted as listed', () => {
  const list = [{ title: 'Results', url: 'https://example.org/a' }, { title: 'Results', url: 'https://example.org/b' }, { publisher: 'Council' }, {}];
  assert.equal(sourceListCount(list), 3);
  assert.equal(sourceListCount(list, { scope: 'election' }), 2);
  const open = sourceListHtml(list, { open: true });
  assert.match(open, /^<div class="test2-election-sources test2-election-sources--open"><p class="test2-election-sources__heading">All sources \(3\)<\/p><ol/);
  assert.doesNotMatch(open, /<details/);
  assert.match(sourceListHtml(list), /^<details class="test2-election-sources">/);
});

test('the results pane opens at a readable height, or the reader\'s own, within its limits', () => {
  assert.equal(READABLE_PANE.share, 0.46);
  // 1920x1000: 46% of the window; 1280x800: the 380px floor, unless the map's minimum leaves less.
  assert.equal(openingPaneHeight({ viewportHeight: 1000, minHeight: 120, maxHeight: 620 }), 460);
  assert.equal(openingPaneHeight({ viewportHeight: 800, minHeight: 120, maxHeight: 420 }), 380);
  assert.equal(openingPaneHeight({ viewportHeight: 700, minHeight: 120, maxHeight: 330 }), 330);
  // A height the reader set wins, clamped.
  assert.equal(openingPaneHeight({ viewportHeight: 1000, minHeight: 120, maxHeight: 620, saved: 200 }), 200);
  assert.equal(openingPaneHeight({ viewportHeight: 1000, minHeight: 120, maxHeight: 620, saved: 900 }), 620);
  assert.equal(openingPaneHeight({ viewportHeight: 1000, minHeight: 120, maxHeight: 620, saved: Number.NaN }), 460);
  // A window too short for the map's minimum still gets the pane's own minimum.
  assert.equal(openingPaneHeight({ viewportHeight: 400, minHeight: 120, maxHeight: 60 }), 120);
});

test('the strip\'s buttons: hidden when the chips fit, disabled at an end, a page of most of the width', () => {
  assert.deepEqual(stripScrollState({ scrollLeft: 0, scrollWidth: 500, clientWidth: 500 }), { overflow: false, back: false, forward: false });
  assert.deepEqual(stripScrollState({ scrollLeft: 0, scrollWidth: 501, clientWidth: 500 }), { overflow: false, back: false, forward: false });
  assert.deepEqual(stripScrollState({ scrollLeft: 0, scrollWidth: 900, clientWidth: 500 }), { overflow: true, back: false, forward: true });
  assert.deepEqual(stripScrollState({ scrollLeft: 200, scrollWidth: 900, clientWidth: 500 }), { overflow: true, back: true, forward: true });
  assert.deepEqual(stripScrollState({ scrollLeft: 399.6, scrollWidth: 900, clientWidth: 500 }), { overflow: true, back: true, forward: false });
  assert.equal(stripScrollTarget({ scrollLeft: 0, scrollWidth: 900, clientWidth: 500 }, 1), 400);
  assert.equal(stripScrollTarget({ scrollLeft: 0, scrollWidth: 2000, clientWidth: 500 }, 1), 400);
  assert.equal(stripScrollTarget({ scrollLeft: 300, scrollWidth: 2000, clientWidth: 500 }, -1), 0);
  assert.equal(stripScrollTarget({ scrollLeft: 1400, scrollWidth: 2000, clientWidth: 500 }, 1), 1500);
});

test('a drag moves the row with the pointer, within its ends; a short one is a click', () => {
  const start = { scrollLeft: 100, scrollWidth: 900, clientWidth: 500 };
  assert.equal(stripDragScrollLeft(start, 300, 250), 150);
  assert.equal(stripDragScrollLeft(start, 300, 400), 0);
  assert.equal(stripDragScrollLeft(start, 300, -500), 400);
  assert.equal(DRAG_THRESHOLD, 4);
  assert.equal(isStripDrag(10, 13), false);
  assert.equal(isStripDrag(10, 14), true);
  assert.equal(isStripDrag(10, 6), true);
});

test('the strip\'s markup has a labelled, hidden-until-needed button at each end of the chips', () => {
  const html = partyStripHtml({ groups: [{ label: null, count: 'seats', items: [{ party: 'DUP', abbreviation: 'DUP', name: 'Democratic Unionist Party', colour: '#d46a4c', count: 122 }] }], seatDots: true, bars: false, electionMapId: null });
  const back = html.indexOf('data-strip-scroll="back"');
  const list = html.indexOf('<ul class="test2-party-strip__list" tabindex="0" aria-labelledby="electionPartyStripHeading" id="electionPartyStripList"');
  const forward = html.indexOf('data-strip-scroll="forward"');
  assert.ok(back > 0 && back < list && list < forward, 'back, the chips, forward');
  assert.match(html, new RegExp(`<button type="button" class="test2-party-strip__scroll test2-party-strip__scroll--back" data-strip-scroll="back" aria-label="${SCROLL_WORDS.back}" title="${SCROLL_WORDS.back}" aria-controls="electionPartyStripList" hidden>`));
  assert.match(html, new RegExp(`aria-label="${SCROLL_WORDS.forward}"`));
});

test('a chip is drawn as the map draws the party: its areas\' colour, else its seat dots\', by name or label; else the fallback', () => {
  // The legend and the dots know a party by its label; the seat summary names it (NI 2023: every party but two was grey).
  const fold = (/** @type {string} */ name) => name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const areas = new Map([['dup', '#d46a4c'], ['sinn fein', '#008c72']]);
  const dots = new Map([['dup', '#D46A4C'], ['green', '#8DC63F'], ['sinn fein', '#326760']]);
  const lookups = [(/** @type {string} */ name) => areas.get(fold(name)), (/** @type {string} */ name) => dots.get(fold(name))];
  const fallback = (/** @type {string} */ name, /** @type {string} */ explicit) => `fallback:${name}:${explicit}`;
  assert.equal(stripChipColour(lookups, 'Democratic Unionist Party', { party: 'Democratic Unionist Party', seats: 122, labels: ['DUP'], colour: '#d46a4c' }, fallback), '#d46a4c');
  // An area colour wins over the dots' (Sinn Féin's map fill, owner 13 Dec 2026).
  assert.equal(stripChipColour(lookups, 'Sinn Féin', { party: 'Sinn Féin', seats: 144 }, fallback), '#008c72');
  // Seats won but no area coloured: the dots' colour, not the registry's (Green: #8DC63F on the map and in the table).
  assert.equal(stripChipColour(lookups, 'Green Party', { party: 'Green Party', seats: 5, labels: ['Green'], colour: '#22ac6f' }, fallback), '#8DC63F');
  assert.equal(stripChipColour(lookups, 'Nobody', undefined, fallback), 'fallback:Nobody:');
});
