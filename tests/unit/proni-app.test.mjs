// The Independent PRONI Search's URL state (site/apps/proni-search/url-state.js, w53-proni-speed):
// /proni?q=… opens that search, and the app writes the search back with history.replaceState.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELDS, parseSearch, searchPath, searchQuery, SORTS, yearToDateInput } from '../../site/apps/proni-search/url-state.js';

const EMPTY = { q: '', title: '', description: '', ref: '', dates: '', level: '', access: '', from: '', to: '', sort: 'relevance', dir: 'desc', letter: '', all: '' };

test('parseSearch: the plain /proni is the empty search with the defaults', () => {
  assert.deepEqual(parseSearch(''), EMPTY);
  assert.equal(searchQuery(EMPTY), '');
  assert.equal(searchPath(EMPTY), '/proni');
});

test('parseSearch / searchQuery round trip every field', () => {
  const s = { ...EMPTY, q: 'belfast lease', title: 'deed', description: 'ballymacarrett', ref: 'D1071', dates: '1850', level: 'Item', access: 'Open', from: '1850', to: '1860', sort: 'date', dir: 'asc', letter: 'D', all: '' };
  const q = searchQuery(s);
  assert.match(q, /^\?/);
  assert.deepEqual(parseSearch(q), s);
  assert.deepEqual(parseSearch(searchQuery({ ...EMPTY, all: '1' })), { ...EMPTY, all: '1' });
});

test('parseSearch: bad values fall back to the defaults', () => {
  const s = parseSearch('?q=%20church%20&sort=bogus&dir=up&letter=a&from=18x0&to=12345&all=yes');
  assert.equal(s.q, 'church');
  assert.equal(s.sort, 'relevance');
  assert.equal(s.dir, 'desc');
  assert.equal(s.letter, '');
  assert.equal(s.from, '');
  assert.equal(s.to, '');
  assert.equal(s.all, '');
  assert.equal(parseSearch(`?q=${'x'.repeat(900)}`).q.length, FIELDS.q.kind === 'text' ? FIELDS.q.max : 0);
});

test('searchQuery leaves defaults out, and the eCatalogue guide is not part of the search', () => {
  assert.equal(searchQuery({ ...EMPTY, q: 'map' }), '?q=map');
  assert.equal(searchQuery({ ...EMPTY, q: 'map', sort: 'relevance', dir: 'desc' }), '?q=map');
  assert.equal(parseSearch('?ecat=1').q, '');
});

test('SORTS are the search endpoint\'s sort keys', () => {
  assert.deepEqual([...SORTS], ['relevance', 'ref', 'title', 'date', 'level']);
});

test('yearToDateInput: From is the year\'s first day, To its last', () => {
  assert.equal(yearToDateInput('1850', 'from'), '1850-01-01');
  assert.equal(yearToDateInput('1860', 'to'), '1860-12-31');
  assert.equal(yearToDateInput('950', 'from'), '0950-01-01');
  assert.equal(yearToDateInput('', 'to'), '');
  assert.equal(yearToDateInput('abc', 'to'), '');
});
