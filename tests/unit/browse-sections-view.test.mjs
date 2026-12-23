// The catalogue's sections in Browse (site/browse/sections-view.js, list-view.js, list-render.js;
// owner approval, 23 Dec 2026): the sources list's section controls and contents, the search page's
// Section filter and the search box's Kind select, their addresses, and what an old category opens.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOURCE_KINDS } from '@civgraph/core/browse-groups.mjs';
import { findSection, headingTrail, searchSectionHtml, sourceDirectoryHtml, sourceSectionControls, sourcesHref, withoutOldCategory } from '../../site/browse/sections-view.js';
import { parseSearchAddress, searchKindOf, searchKindValue, searchRoute } from '../../site/browse/list-view.js';
import { searchKindOptions, searchTabsHtml } from '../../site/browse/list-render.js';

const number = (/** @type {unknown} */ n) => Number(n).toLocaleString('en-GB');
const heading = (/** @type {string} */ path, /** @type {string} */ name, /** @type {Record<string, number>} */ counts, /** @type {any[]} */ headings = []) => ({ path, name, counts, headings });
const answer = {
  sections: [
    heading('areas', 'Areas & <Edges>', { maps: 5, sources: 1500 }, [heading('areas/old', 'Old', { maps: 5, sources: 1500 })]),
    heading('figures', 'Figures', { sources: 9 }, [
      heading('figures/census', 'Census', { sources: 5 }, [heading('figures/census/housing', 'Housing', { sources: 5 })]),
      heading('figures/other', 'Other', { sources: 4 }, [heading('figures/other/housing', 'Housing', { sources: 4 })]),
    ]),
    heading('votes', 'Votes', { elections: 3 }),
  ],
  kinds: [{ id: 'books', name: 'Books', count: 2 }, { id: 'tables', name: 'Tables', count: 1507 }],
  categories: { Tables: { section: '', kind: 'tables' }, 'Census sources': { section: 'figures/census', kind: '' } },
};

test('a section is found by its path, and a heading is named in full', () => {
  assert.equal(findSection(answer.sections, 'figures/other/housing')?.counts['sources'], 4);
  assert.equal(findSection(answer.sections, 'figures/none'), null);
  assert.equal(headingTrail(answer.sections, 'figures/census/housing'), 'Figures › Census › Housing');
  assert.equal(headingTrail(answer.sections, 'figures'), 'Figures');
  assert.equal(headingTrail(answer.sections, ''), '');
  assert.equal(headingTrail(answer.sections, 'figures/none'), '');
});

test('an old category address opens the group that took its place, and only when it is alone', () => {
  assert.deepEqual(withoutOldCategory({ category: 'Census sources', provider: 'CSO' }, answer.categories), { category: '', provider: 'CSO', section: 'figures/census', kind: '' });
  const mixed = { category: 'Open data (data.gov.ie)' };
  assert.equal(withoutOldCategory(mixed, answer.categories), mixed, 'a category that went several ways still filters');
  const both = { category: 'Tables', section: 'areas' };
  assert.equal(withoutOldCategory(both, answer.categories), both);
  assert.equal(sourcesHref({ section: 'figures/census', kind: '' }), '#/sources?f.section=figures%2Fcensus');
  assert.equal(sourcesHref({ section: 'x' }, { section: '' }), '#/sources');
});

test('the sources list’s sections are buttons, the chosen one’s headings a select', () => {
  const html = sourceSectionControls(answer, { section: 'figures/census/housing' }, number);
  assert.match(html, /data-source-section="figures" aria-current="true"><span>Figures<\/span> <small>9<\/small>/);
  assert.equal((html.match(/aria-current/g) || []).length, 1);
  assert.match(html, /<option value="figures">All<\/option>/);
  assert.match(html, /<option value="figures\/census\/housing" selected>\u00a0\u00a0Housing \(5\)<\/option>/);
  assert.doesNotMatch(html, /Votes/, 'a section with no source is not offered');
  assert.match(html, /Areas &amp; &lt;Edges&gt;/);
  const narrowed = sourceSectionControls(answer, { section: 'figures', kind: 'tables' }, number);
  assert.doesNotMatch(narrowed, /<small>|\(\d/, 'whole-section counts are left out while another filter is set');
  assert.match(narrowed, /<option value="tables" selected>Tables<\/option>/);
  assert.doesNotMatch(sourceSectionControls(answer, {}, number, 'ward'), /<small>/);
  assert.equal(sourceSectionControls(null, {}, number), '', 'no sections (an older database): the other filters alone');
});

test('the contents list every section with its headings', () => {
  const html = sourceDirectoryHtml(answer, number);
  assert.match(html, /<h2><a href="#\/sources\?f\.section=areas" data-source-section="areas">.*1,500/);
  assert.equal((html.match(/<h3>/g) || []).length, 2, 'Census and Other head their own headings');
  assert.equal((html.match(/<h2>/g) || []).length, 2);
  assert.equal(sourceDirectoryHtml(null, number), '');
});

test('the search page’s Section filter is for the types that have sections', () => {
  assert.match(searchSectionHtml(answer, '', 'figures'), /<optgroup label="Votes">[^]*|value="figures" selected/);
  assert.doesNotMatch(searchSectionHtml(answer, 'maps', ''), /Figures|Votes/);
  assert.equal(searchSectionHtml(answer, 'persons', ''), '');
  assert.equal(searchSectionHtml(null, '', ''), '');
});

test('a search’s address carries its kind and section, and drops what its type has not', () => {
  const search = parseSearchAddress(new URLSearchParams('q=ward&type=sources&kind=books&section=figures/census&page=2'));
  assert.deepEqual(search, { q: 'ward', type: 'sources', kind: 'books', section: 'figures/census', page: 2 });
  assert.equal(searchRoute(search), '#/search?q=ward&type=sources&kind=books&section=figures%2Fcensus&page=2');
  assert.deepEqual(parseSearchAddress(new URLSearchParams('q=a&type=persons&kind=books&section=x')), { q: 'a', type: 'persons', page: 1 });
  assert.equal(searchRoute({ q: 'a', type: 'persons', kind: 'books', section: 'x', page: 1 }), '#/search?q=a&type=persons');
  assert.equal(searchKindValue(search), 'sources/books');
  assert.deepEqual(searchKindOf('sources/books'), { type: 'sources', kind: 'books' });
  assert.deepEqual(searchKindOf(''), { type: '', kind: '' });
});

test('the Kind select offers every type once, with the kinds of source; the tabs keep the section', () => {
  const types = [{ type: 'maps', label: 'Maps' }, { type: 'sources', label: 'Books / Tables / Sources' }, { type: 'proni', label: 'PRONI Records' }];
  const html = searchKindOptions(types, SOURCE_KINDS);
  assert.deepEqual([...html.matchAll(/value="([^"]*)"/g)].map((m) => m[1]), ['', 'maps', 'sources', 'sources/books', 'sources/tables', 'sources/sources', 'proni']);
  const tabs = searchTabsHtml('ward', 'maps', { maps: 2 }, types, { number, date: String }, searchRoute, 'figures');
  assert.match(tabs, /href="#\/search\?q=ward&amp;type=maps&amp;section=figures"/);
  assert.match(tabs, /href="#\/search\?q=ward&amp;type=proni"/);
});
