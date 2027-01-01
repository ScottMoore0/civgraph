/**
 * Unit tests for the Citation Source Drawer model.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SOURCE_DRAWER,
  buildSourceDrawerView,
  cleanLinkUrl,
  isInternetArchiveUrl,
  sourceSlugFromHref,
} from '../../packages/ui/assets/source-drawer-model.js';

test('SOURCE_DRAWER state machine toggles cleanly between closed and open', () => {
  const run = SOURCE_DRAWER.start();
  assert.equal(run.state(), 'closed');
  assert.equal(run.to('open'), 'open');
  assert.throws(() => run.to('open'));
  assert.equal(run.to('closed'), 'closed');
  assert.throws(() => run.to('closed'));
});

test('cleanLinkUrl allows http(s) and root-relative URLs and blocks javascript: links', () => {
  assert.equal(cleanLinkUrl('https://archive.org/details/example'), 'https://archive.org/details/example');
  assert.equal(cleanLinkUrl('/browse/sources/eoni-2022'), '/browse/sources/eoni-2022');
  assert.equal(cleanLinkUrl('javascript:alert(1)'), '');
  assert.equal(cleanLinkUrl('data:text/html,hi'), '');
});

test('isInternetArchiveUrl and sourceSlugFromHref detect archive URLs and Browse slugs', () => {
  assert.equal(isInternetArchiveUrl('https://archive.org/details/foo'), true);
  assert.equal(isInternetArchiveUrl('https://web.archive.org/web/2024/https://example.org'), true);
  assert.equal(isInternetArchiveUrl('https://example.org/archive.org'), false);
  assert.equal(sourceSlugFromHref('/browse/sources/eoni-2022-return'), 'eoni-2022-return');
  assert.equal(sourceSlugFromHref('/browse/persons/gerry-adams'), null);
});

test('buildSourceDrawerView merges API detail record with inline citation fields and deduplicates links', () => {
  const view = buildSourceDrawerView(
    {
      title: 'Electoral Office Return',
      url: 'https://www.eoni.org.uk/results-2022',
      archiveUrl: 'https://web.archive.org/web/2023/https://www.eoni.org.uk/results-2022',
      note: 'Checked against official booklet',
    },
    {
      slug: 'eoni-2022-assembly',
      title: 'Northern Ireland Assembly Election 2022 Results',
      provider: ['Electoral Office for Northern Ireland'],
      dateDisplay: 'May 2022',
      category: 'Official returns',
      shortCitation: 'EONI, Northern Ireland Assembly Election 2022 Results (2022).',
      description: 'Official first-preference and transfer stage totals for all 18 constituencies.',
      originalUrl: 'https://www.eoni.org.uk/results-2022',
      archiveItemUrl: 'https://archive.org/details/eoni-2022',
      license: { name: 'OGL v3.0', url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/' },
      referenceCount: 18,
      downloads: [
        { label: 'Official results CSV', url: 'https://example.org/files/eoni-2022.csv', type: 'CSV' },
      ],
    },
  );

  assert.equal(view.title, 'Northern Ireland Assembly Election 2022 Results');
  assert.equal(view.publisher, 'Electoral Office for Northern Ireland');
  assert.equal(view.date, 'May 2022');
  assert.equal(view.licence?.name, 'OGL v3.0');
  assert.equal(view.licence?.url, 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/');
  assert.equal(view.citedByCount, 18);
  assert.equal(view.browseSourceUrl, '/browse/sources/eoni-2022-assembly');
  assert.equal(view.browseSourceLabel, 'View all records citing this source');
  assert.deepEqual(
    view.links.map((l) => [l.role, l.url]),
    [
      ['publisher', 'https://www.eoni.org.uk/results-2022'],
      ['archive', 'https://archive.org/details/eoni-2022'],
      ['archive', 'https://web.archive.org/web/2023/https://www.eoni.org.uk/results-2022'],
      ['file', 'https://example.org/files/eoni-2022.csv'],
    ],
  );
});

test('buildSourceDrawerView works cleanly with inline citation metadata alone', () => {
  const view = buildSourceDrawerView({
    title: 'Belfast News-Letter, 1921',
    publisher: 'British Newspaper Archive',
    url: 'https://archive.org/details/belfast-1921',
    licence: 'Public domain',
    kind: 'Newspaper',
  });

  assert.equal(view.slug, null);
  assert.equal(view.licence?.name, 'Public domain');
  assert.equal(view.links[0]?.role, 'archive');
  assert.equal(view.browseSourceUrl, '/browse/?q=Belfast%20News-Letter%2C%201921');
});
