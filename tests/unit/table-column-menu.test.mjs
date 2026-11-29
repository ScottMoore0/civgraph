/**
 * The map app's table column menu (packages/map/src/table-column-menu.mjs): date and year
 * columns sort "Newest to Oldest" / "Oldest to Newest" and list their values as the table
 * shows them ("24 May 2007"), still found by "2009" or "Jun" and still in date order (owner,
 * 28 Nov 2026). Numbers, ranks and text keep their wording.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chronologicalColumnKind,
  columnDateValue,
  columnMenuHtml,
  columnSortActions,
  columnValueLabel,
  columnValueMatches,
  compareColumnValues,
  headerMenuState
} from '@civgraph/map/table-column-menu.mjs';

test('a date or year column offers newest to oldest first, then oldest to newest', () => {
  for (const kind of ['date', 'year']) {
    assert.deepEqual(columnSortActions(kind), [
      { action: 'sort-desc', label: 'Sort Newest to Oldest' },
      { action: 'sort-asc', label: 'Sort Oldest to Newest' }
    ]);
  }
});

test('numbers, ranks and text keep their wording, ascending first', () => {
  assert.deepEqual(columnSortActions('numeric').map((item) => item.label), ['Sort Smallest to Largest', 'Sort Largest to Smallest']);
  assert.deepEqual(columnSortActions('ordinal').map((item) => item.label), ['Sort Lowest to Highest', 'Sort Highest to Lowest']);
  assert.deepEqual(columnSortActions('text').map((item) => item.label), ['Sort A to Z', 'Sort Z to A']);
  assert.deepEqual(columnSortActions(undefined).map((item) => item.action), ['sort-asc', 'sort-desc']);
});

test('a date column lists its ISO values as the table writes them', () => {
  assert.equal(columnValueLabel('date', '2007-05-24'), '24 May 2007');
  assert.equal(columnValueLabel('date', '2009-06-05'), '05 Jun 2009');
  // A referendum's date carries its question; the day is what shows.
  assert.equal(columnValueLabel('date', '2024-03-08-care'), '08 Mar 2024');
  // Display text, blanks and other kinds are unchanged.
  assert.equal(columnValueLabel('date', '05 Jun 2009'), '05 Jun 2009');
  assert.equal(columnValueLabel('date', ''), '');
  assert.equal(columnValueLabel('text', '2009-06-05'), '2009-06-05');
});

test('the search box finds a date by its year, its month or its ISO form', () => {
  for (const needle of ['2009', 'Jun', 'jun 2009', '05 Jun', '2009-06', '']) {
    assert.equal(columnValueMatches('date', '2009-06-05', needle), true, needle);
  }
  assert.equal(columnValueMatches('date', '2009-06-05', 'May'), false);
  assert.equal(columnValueMatches('text', 'Longford Westmeath', 'west'), true);
});

test('dates and years read chronologically, in every form the tables show', () => {
  assert.equal(columnDateValue('2009-06-05'), Date.UTC(2009, 5, 5));
  assert.equal(columnDateValue('05 Jun 2009'), Date.UTC(2009, 5, 5));
  assert.equal(columnDateValue('5 June 2009'), Date.UTC(2009, 5, 5));
  assert.equal(columnDateValue('29 Sept 2009'), Date.UTC(2009, 8, 29));
  assert.equal(columnDateValue('2024-03-08-care'), Date.UTC(2024, 2, 8));
  assert.equal(columnDateValue('1983-04'), Date.UTC(1983, 3, 1));
  assert.equal(columnDateValue('1997'), Date.UTC(1997, 0, 1));
  assert.equal(columnDateValue('1997–02'), Date.UTC(1997, 0, 1));
  assert.equal(columnDateValue('Longford'), null);
  assert.equal(columnDateValue(''), null);
});

test('a date column sorts by date, not by its text; values that are not dates go last', () => {
  const shown = ['05 Jun 2009', '24 May 2007', '', '29 Nov 2024', '11 Feb 2011'];
  assert.deepEqual([...shown].sort((a, b) => compareColumnValues('date', a, b)), ['24 May 2007', '05 Jun 2009', '11 Feb 2011', '29 Nov 2024', '']);
  const iso = ['2009-06-05', '2007-05-24', '2024-11-29'];
  assert.deepEqual([...iso].sort((a, b) => compareColumnValues('date', a, b)), ['2007-05-24', '2009-06-05', '2024-11-29']);
  const years = ['2002–07', '1997', '2011–24'];
  assert.deepEqual([...years].sort((a, b) => compareColumnValues('year', a, b)), ['1997', '2002–07', '2011–24']);
  assert.deepEqual(['b10', 'b9', 'a'].sort((a, b) => compareColumnValues('text', a, b)), ['a', 'b9', 'b10']);
});

test('a column is a date or year column from its values and header', () => {
  assert.equal(chronologicalColumnKind(['24 May 2007', '05 Jun 2009'], 'Election'), 'date');
  assert.equal(chronologicalColumnKind(['2007-05-24', '2009-06-05'], ''), 'date');
  assert.equal(chronologicalColumnKind(['1997', '2002', '2007'], 'Year'), 'year');
  assert.equal(chronologicalColumnKind(['1997–02', '2007'], 'Years'), 'year');
  // Four-digit numbers under any other header stay numbers; names and counts are not dates.
  assert.equal(chronologicalColumnKind(['1997', '2002', '2007'], 'Votes'), null);
  assert.equal(chronologicalColumnKind(['Peter Burke', 'Sorca Clarke'], 'Name'), null);
  assert.equal(chronologicalColumnKind(['10,864', '8,868'], '1st pref'), null);
  assert.equal(chronologicalColumnKind([], 'Date'), null);
});

// One menu and one header state for every sortable table: the election pane's, the left pane's
// person, party and area tables, a layer's feature table (owner, 28 Nov 2026).
test('the menu markup is the same for every table, its sort items by kind', () => {
  const html = columnMenuHtml('date');
  assert.match(html, /data-action="sort-desc">Sort Newest to Oldest<\/button>\s*<button[^>]*data-action="sort-asc">Sort Oldest to Newest/);
  for (const action of ['reset-sort', 'select-all', 'deselect-all', 'clear-filter', 'apply']) assert.match(html, new RegExp(`data-action="${action}"`));
  assert.match(html, /data-role="values"/);
  assert.match(columnMenuHtml('numeric'), /Sort Smallest to Largest/);
});

test('a header shows an arrow for its sort, a dot for a filter, and says so', () => {
  assert.deepEqual(headerMenuState('asc', false), { glyph: '↑', state: 'sorted ascending', ariaSort: 'ascending', active: true });
  assert.deepEqual(headerMenuState('desc', true), { glyph: '↓', state: 'sorted descending', ariaSort: 'descending', active: true });
  assert.deepEqual(headerMenuState(null, true), { glyph: '•', state: 'filtered', ariaSort: null, active: true });
  assert.deepEqual(headerMenuState('default', false), { glyph: '', state: '', ariaSort: null, active: false });
});
