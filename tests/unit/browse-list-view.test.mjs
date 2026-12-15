// Browse's server-paged lists and search page (site/browse/list-view.js, list-render.js; Browse
// review phase 1, 28 Nov 2026): a list's address <-> state <-> API parameters, the changes the
// controls make, and what the tables, pager, tabs and typeahead draw.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugify } from '@civgraph/core/format.js';
import { ESCOPE_SHORT, SCOPE_SHORT } from '@civgraph/map/catalogue/util.js';
import {
  activeFilterCount, changeList, listAddressParams, listApiQuery, pageStatus, parseListAddress, parseSearchAddress,
  listAddressOfApiUrl, searchRoute, suggestionGroups,
} from '../../site/browse/list-view.js';
import { FILTER_FIELDS_ID, filterButtonText, filterPanelHtml } from '../../site/browse/filter-panel.js';
import {
  SCOPES, foundRecordHtml, listControlsHtml, listPagerHtml, listTableHtml, optionLabel, searchTabsHtml, suggestionsHtml,
} from '../../site/browse/list-render.js';

const params = (/** @type {string} */ q) => new URLSearchParams(q);
const fmt = { number: (/** @type {unknown} */ n) => Number(n).toLocaleString('en-GB'), date: (/** @type {unknown} */ d) => `<${d}>` };

test("a list's address, state and API parameters round-trip, defaults left out", () => {
  const address = parseListAddress('elections', params('q=cork&scope=Republic%20of%20Ireland&kind=general&from=1900&to=1950&sort=date&dir=asc&page=3&size=100'), slugify);
  assert.deepEqual(address, { q: 'cork', filters: { scope: 'Republic of Ireland', kind: 'general' }, from: 1900, to: 1950, sort: 'date', dir: 'asc', page: 3, size: 100 });
  assert.equal(listAddressParams('elections', address).toString(), 'q=cork&scope=Republic+of+Ireland&kind=general&from=1900&to=1950&sort=date&dir=asc&size=100&page=3');
  const api = listApiQuery('elections', address);
  assert.equal(api.get('show'), 'election', 'the Elections list shows elections unless asked for their results');
  assert.equal(api.get('offset'), '200');
  assert.equal(api.get('limit'), '100');
  assert.equal(api.get('facets'), '1');
  const all = listApiQuery('elections', { ...address, filters: { show: 'all' } });
  assert.equal(all.has('show'), false, 'show=all asks for every entry');
  assert.equal(listAddressParams('elections', parseListAddress('elections', params(''), slugify)).toString(), '');
});

test('the addresses of the lists read whole still open the list they named', () => {
  const old = parseListAddress('elections', params('f.body=D%C3%A1il%20%C3%89ireann&f.decade=1920s&f.kind=general&f.results=elections&shown=400'), slugify);
  assert.deepEqual(old.filters, { body: 'dail-eireann', kind: 'general', show: 'election' });
  assert.equal(old.from, 1920);
  assert.equal(old.to, 1929);
  assert.equal(old.page, 8);
  assert.equal(parseListAddress('elections', params('f.body=Antrim'), slugify).filters['show'], 'all', 'an old filtered address listed results too');
  assert.equal(parseListAddress('elections', params('f.results=results'), slugify).filters['show'], 'result');
  assert.deepEqual(parseListAddress('maps', params('f.category=Townlands'), slugify).filters, { category: 'Townlands' });
  assert.deepEqual(parseListAddress('maps', params('from=1950&to=1900'), slugify).from, 1900, 'a reversed range is put the right way round');
});

test('a change goes back to page 1; sorting the sorted column turns it round', () => {
  const start = parseListAddress('maps', params('page=4&sort=title'), slugify);
  assert.equal(changeList('maps', start, { filter: ['scope', 'Ireland'] }).page, 1);
  assert.deepEqual(changeList('maps', start, { filter: ['scope', 'Ireland'] }).filters, { scope: 'Ireland' });
  assert.equal(changeList('maps', start, { sort: 'title' }).dir, 'desc');
  assert.deepEqual([changeList('maps', start, { sort: 'date' }).sort, changeList('maps', start, { sort: 'date' }).dir], ['date', '']);
  assert.equal(changeList('maps', start, { sort: 'nonsense' }).sort, '');
  assert.equal(changeList('maps', start, { page: 7 }).page, 7);
  const cleared = changeList('maps', { ...start, q: 'rail', from: 1900, filters: { scope: 'Ireland' } }, { clear: true });
  assert.deepEqual([cleared.q, cleared.from, cleared.filters], ['', null, {}]);
  assert.equal(activeFilterCount('elections', parseListAddress('elections', params('show=election&q=x&from=1900'), slugify)), 2);
});

test('the page status, the search address and the typeahead groups', () => {
  assert.equal(pageStatus(2, 50, 2737, ['election', 'elections'], fmt.number), 'Showing 51–100 of 2,737 elections');
  assert.equal(pageStatus(1, 50, 1, ['map', 'maps']), 'Showing 1–1 of 1 map');
  assert.equal(pageStatus(1, 50, 0, ['map', 'maps']), 'No maps');
  assert.deepEqual(parseSearchAddress(params('q=%20Gerry%20&type=persons&page=0')), { q: 'Gerry', type: 'persons', page: 1 });
  assert.equal(searchRoute({ q: 'Gerry Adams', type: '', page: 1 }), '#/search?q=Gerry+Adams');
  assert.equal(searchRoute({ q: 'x', type: 'maps', page: 2 }), '#/search?q=x&type=maps&page=2');
  const groups = suggestionGroups(['persons', 'persons', 'persons', 'persons', 'maps', 'register-interests'].map((type, i) => ({ type, i })), { perType: 3, max: 5 });
  assert.deepEqual(groups.map((g) => [g.type, g.items.length]), [['persons', 3], ['maps', 1], ['register-interests', 1]]);
});

test("the Where names are the catalogue's", () => {
  for (const [name, entry] of Object.entries(SCOPES)) {
    assert.equal(entry.short, SCOPE_SHORT[name], name);
    assert.equal(entry.electionShort, ESCOPE_SHORT[name], name);
  }
  assert.equal(optionLabel('elections', 'scope', { value: 'Ireland', label: 'Ireland' }), 'Pre-partition');
  assert.equal(optionLabel('maps', 'scope', { value: 'Ireland', label: 'Ireland' }), 'All-island');
  assert.equal(optionLabel('elections', 'kind', { value: 'referendum', label: 'referendum' }), 'Referendums');
  assert.equal(optionLabel('elections', 'show', { value: 'result', label: 'result' }), 'Constituency and overall results only');
});

test('the table, controls and pager draw the answer: sortable headings, live counts, CSV', () => {
  const address = parseListAddress('elections', params('sort=date&scope=Northern%20Ireland'), slugify);
  const answer = {
    type: 'elections', total: 120, limit: 50, offset: 0, applied: { filters: [], sort: 'date' },
    items: [{ slug: 'x-1', title: 'A <b> election', date: '1927-09-15', body: 'Dáil Éireann', scope: 'Ireland', constituencies: 30, interactiveUrl: '/maps/#layers=x' }],
    facets: { scope: [{ value: 'Northern Ireland', label: 'Northern Ireland', count: 100 }, { value: 'Ireland', label: 'Ireland', count: 20 }], kind: [{ value: 'general', label: 'general', count: 70 }, { value: 'by-election', label: 'by-election', count: 50 }] },
    years: { min: 1801, max: 2026 },
  };
  const table = listTableHtml('elections', address, answer, fmt);
  assert.match(table, /aria-sort="descending"><button type="button" class="browse-sort" data-list-sort-col="date">Date/);
  assert.match(table, /A &lt;b&gt; election/);
  assert.match(table, /<td data-label="Where"><span title="Ireland">Pre-partition<\/span><\/td>/);
  assert.match(table, /href="\/maps\/#layers=x"/);
  const controls = listControlsHtml('elections', address, answer, fmt);
  assert.match(controls, /aria-current="true">.*NI<\/span> <small>100<\/small>/s);
  assert.match(controls, /<option value="general">General elections \(70\)<\/option>/);
  assert.match(controls, /placeholder="1801"/);
  assert.match(controls, /aria-expanded="false" aria-controls="browseFilters">Filters \(1 set\)<\/button>/, 'the Where filter is set; the sort is not a filter');
  assert.match(controls, /<span>120 elections<\/span> <button type="button" class="browse-btn" data-list-clear>Clear filters<\/button>/);
  assert.match(listControlsHtml('elections', address, answer, fmt, true), /aria-expanded="true"/);
  assert.match(table, /<table class="[^"]*\bcg-table--cards\b/);
  const pager = listPagerHtml('elections', address, answer, fmt, '/_api/lists?type=elections&format=csv');
  assert.match(pager, /Showing 1–50 of 120 elections/);
  assert.match(pager, /rel="next"/);
  assert.doesNotMatch(pager, /rel="prev"/);
  assert.match(pager, /href="\/_api\/lists\?type=elections&amp;format=csv" download/);
  assert.match(listTableHtml('elections', address, { ...answer, items: [], total: 0 }, fmt), /No elections match/);
});

test('the filters bar: the button says how many are set and controls the fields; no fields, no button', () => {
  assert.equal(filterButtonText(0), 'Filters');
  assert.equal(filterButtonText(2), 'Filters (2 set)');
  const bar = { label: 'Person <filters>', fields: '<label>F</label>', status: '5 of 9 records', active: 2, clear: 'data-list-clear', open: false };
  const shut = filterPanelHtml(bar);
  assert.match(shut, /<section class="browse-controls" aria-label="Person &lt;filters&gt;">/);
  assert.match(shut, new RegExp(`<button type="button" [^>]*data-filters-toggle aria-expanded="false" aria-controls="${FILTER_FIELDS_ID}">Filters \\(2 set\\)</button>`));
  assert.match(shut, new RegExp(`<div id="${FILTER_FIELDS_ID}" class="browse-controls__fields"><label>F</label></div>`));
  const open = filterPanelHtml({ ...bar, open: true });
  assert.match(open, /aria-expanded="true"/);
  assert.match(open, /class="browse-controls__fields" data-open>/);
  const plain = filterPanelHtml({ ...bar, fields: '', active: 0, clear: '' });
  assert.match(plain, /<span>5 of 9 records<\/span>/);
  assert.doesNotMatch(plain, /<button/);
});

test('the search tabs, a found record and the typeahead options', () => {
  const route = (/** @type {{ q: string, type: string, page: number }} */ s) => searchRoute(s);
  const tabs = searchTabsHtml('adams', 'persons', { persons: 1, 'register-interests': 18 },
    [{ type: 'maps', label: 'Maps' }, { type: 'persons', label: 'Persons' }, { type: 'register-interests', label: 'Register Interests' }, { type: 'proni', label: 'PRONI Records' }], fmt, route);
  assert.match(tabs, /All <small>19<\/small>/);
  assert.match(tabs, /aria-current="true">Persons <small>1<\/small>/);
  assert.doesNotMatch(tabs, />Maps</, 'a type with no match has no tab');
  assert.match(tabs, />PRONI Records<\/a>/);
  const found = foundRecordHtml({ type: 'register-interests', slug: 'r-1', label: 'Gerry Adams - Assembly - 2010-11-29', detail: 'West Belfast', yearFrom: 2010, yearTo: 2010 }, 'Register interest', fmt);
  assert.match(found, /Gerry Adams – Assembly – &lt;2010-11-29&gt;/);
  assert.match(found, /href="#\/register-interests\/r-1"/);
  const options = suggestionsHtml('ger', [{ type: 'persons', items: [{ type: 'persons', slug: 'gerry-adams-27771', label: 'Gerry Adams', detail: 'Sinn Féin', yearFrom: 1982, yearTo: 2016 }] }], () => 'Person', fmt, '#/search?q=ger');
  assert.match(options, /role="option" id="browseSuggest-0" aria-selected="false" data-suggest-href="#\/persons\/gerry-adams-27771"/);
  assert.match(options, /Sinn Féin · 1982–2016/);
  assert.match(options, /id="browseSuggest-1".*Search for “ger”/s);
});

// A retired council round's record answers with /_api/lists of its by-elections (13 Dec 2026):
// loadElectionRecord reads the address that answered, and the router goes to that list.
test('a list the API answered with becomes its Browse list address', () => {
  assert.equal(listAddressOfApiUrl('https://civgraph.net/_api/lists?type=elections&group=Northern+Ireland+councils+before+1973&kind=by-election&from=1971&to=1971'),
    '#/elections?group=Northern%20Ireland%20councils%20before%201973&kind=by-election&from=1971&to=1971');
  assert.equal(listAddressOfApiUrl('/api/v1/lists?type=maps&q=down'), '#/maps?q=down');
  for (const other of ['https://civgraph.net/_api/elections?view=record&slug=ni-local-1949', '/_api/lists?type=nothing', '', null]) assert.equal(listAddressOfApiUrl(other), null, String(other));
});
