/**
 * Unit tests for the Global Search Command Palette model, Map feature cross-app deep links,
 * and Elections -> Maps #fit= URL helpers.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PALETTE_DIALOG,
  buildJumpGroup,
  formatYearRange,
  groupSearchResults,
  nextActiveIndex,
  paletteItemHref,
} from '../../packages/ui/assets/command-palette-model.js';
import {
  buildFeatureCrossLinks,
  renderFeatureCrossLinksHtml,
} from '../../packages/map/src/ui/feature-cross-links.mjs';
import {
  formatFitParam,
  parseFitParam,
} from '../../packages/map/src/app/fit-param.mjs';
import { layerMapUrl, withMapFit } from '../../site/apps/elections/lib/place-urls.js';

test('PALETTE_DIALOG state machine toggles cleanly between closed and open', () => {
  const run = PALETTE_DIALOG.start();
  assert.equal(run.state(), 'closed');
  assert.equal(run.to('open'), 'open');
  assert.throws(() => run.to('open'));
  assert.equal(run.to('closed'), 'closed');
  assert.throws(() => run.to('closed'));
});

test('groupSearchResults groups items by entity category and preserves counts', () => {
  const items = [
    { type: 'persons', slug: 'gerry-adams-27771', label: 'Gerry Adams', detail: 'Sinn Féin', yearFrom: 1982, yearTo: 2020 },
    { type: 'elections', slug: 'ni-assembly-2022', label: '2022 Northern Ireland Assembly election', detail: 'NI Assembly', yearFrom: 2022, yearTo: 2022 },
    { type: 'maps', slug: 'pc-2023', label: 'Parliamentary Constituencies 2023', detail: 'Boundaries', yearFrom: 2023, yearTo: null },
    { type: 'constituencies', slug: 'belfast-west', label: 'Belfast West', detail: 'Constituency', yearFrom: 1885, yearTo: 2024 },
    { type: 'parties', slug: 'alliance-party', label: 'Alliance Party', detail: 'Northern Ireland', yearFrom: 1970, yearTo: null },
    { type: 'offices', slug: 'first-minister', label: 'First Minister', detail: 'NI Executive', yearFrom: 1998, yearTo: null },
    { type: 'sources', slug: 'eoni-2022', label: 'Electoral Office 2022 Return', detail: 'Official return', yearFrom: 2022, yearTo: 2022 },
  ];
  const counts = { persons: 12, elections: 4, maps: 7, constituencies: 3, parties: 2, offices: 1, sources: 15 };

  const groups = groupSearchResults(items, counts);
  assert.deepEqual(groups.map((g) => g.label), [
    'People',
    'Elections',
    'Maps & Statistics',
    'Places & Areas',
    'Offices & Parties',
    'Sources & Archives',
  ]);
  assert.equal(groups[0]?.total, 12);
  assert.equal(groups[0]?.items[0]?.href, '/browse/persons/gerry-adams-27771');
  assert.equal(groups[0]?.items[0]?.meta, '1982–2020');
  assert.equal(groups[1]?.items[0]?.meta, '2022');
  assert.equal(groups[4]?.total, 3);
  assert.equal(groups[4]?.items.length, 2);
});

test('paletteItemHref encodes type and slug cleanly and falls back to /browse/', () => {
  assert.equal(paletteItemHref({ type: 'persons', slug: 'john-o-neill' }), '/browse/persons/john-o-neill');
  assert.equal(paletteItemHref({ type: 'sources', slug: 'a/b' }), '/browse/sources/a%2Fb');
  assert.equal(paletteItemHref({ type: '', slug: 'x' }), '/browse/');
});

test('formatYearRange formats single years, spans and missing values', () => {
  assert.equal(formatYearRange(1921, 1972), '1921–1972');
  assert.equal(formatYearRange(1973, 1973), '1973');
  assert.equal(formatYearRange(1998, null), '1998');
  assert.equal(formatYearRange(null, null), '');
});

test('buildJumpGroup produces direct archive and app search links for a query', () => {
  const empty = buildJumpGroup('');
  assert.equal(empty.id, 'destinations');
  assert.ok(empty.items.some((i) => i.href === '/maps/'));
  assert.ok(empty.items.some((i) => i.href === '/apps/proni-search/'));

  const group = buildJumpGroup('Belfast West');
  assert.equal(group.id, 'jump-actions');
  assert.deepEqual(
    group.items.map((i) => i.href),
    [
      '/maps/#q=Belfast%20West',
      '/browse/?q=Belfast%20West',
      '/apps/proni-search/?q=Belfast%20West',
      '/apps/qub-catalogue/?q=Belfast%20West',
      '/apps/library-search/?q=Belfast%20West',
    ],
  );
});

test('nextActiveIndex wraps smoothly across options', () => {
  assert.equal(nextActiveIndex(-1, 1, 5), 0);
  assert.equal(nextActiveIndex(-1, -1, 5), 4);
  assert.equal(nextActiveIndex(4, 1, 5), 0);
  assert.equal(nextActiveIndex(0, -1, 5), 4);
  assert.equal(nextActiveIndex(0, 1, 0), -1);
});

test('buildFeatureCrossLinks produces valid PRONI, Browse and Elections URLs', () => {
  assert.deepEqual(buildFeatureCrossLinks('Unnamed Feature', 'constituency'), []);
  assert.deepEqual(buildFeatureCrossLinks('  ', null), []);

  const plain = buildFeatureCrossLinks('Ballymena', null);
  assert.deepEqual(plain.map((l) => l.href), [
    '/browse/?q=Ballymena',
    '/apps/proni-search/?q=Ballymena',
  ]);

  const electoral = buildFeatureCrossLinks('Belfast West', 'constituency');
  assert.deepEqual(electoral.map((l) => l.href), [
    '/elections/area/belfast-west/',
    '/browse/?q=Belfast%20West',
    '/apps/proni-search/?q=Belfast%20West',
  ]);

  const html = renderFeatureCrossLinksHtml('Belfast West', 'constituency', (v) => String(v));
  assert.match(html, /Search PRONI for Belfast West/);
  assert.match(html, /href="\/apps\/proni-search\/\?q=Belfast%20West"/);
  assert.match(html, /href="\/elections\/area\/belfast-west\/"/);
});

test('parseFitParam, formatFitParam, layerMapUrl and withMapFit handle #fit= deep links cleanly', () => {
  assert.deepEqual(parseFitParam('pc-2023:Belfast West'), { mapId: 'pc-2023', feature: 'Belfast West' });
  assert.deepEqual(parseFitParam('wards-1973:St. Anne: North'), { mapId: 'wards-1973', feature: 'St. Anne: North' });
  assert.equal(parseFitParam(''), null);
  assert.equal(parseFitParam('pc-2023'), null);
  assert.equal(parseFitParam(':Belfast'), null);
  assert.equal(formatFitParam('pc-2023', 'Belfast West'), 'pc-2023:Belfast West');
  assert.equal(formatFitParam('pc-2023', ''), '');

  assert.equal(layerMapUrl('pc-2023'), '/maps/#layers=pc-2023');
  assert.equal(layerMapUrl('pc-2023', 'Belfast West'), '/maps/#layers=pc-2023&fit=pc-2023%3ABelfast%20West');
  assert.equal(
    withMapFit('/maps/#layers=pc-2023&election=uk-2024', 'pc-2023', 'Belfast West'),
    '/maps/#layers=pc-2023&election=uk-2024&fit=pc-2023%3ABelfast+West',
  );
  // Preserves an existing fit parameter without overwriting it.
  assert.equal(
    withMapFit('/maps/#layers=pc-2023&fit=pc-2023%3AExisting', 'pc-2023', 'Belfast West'),
    '/maps/#layers=pc-2023&fit=pc-2023%3AExisting',
  );
});
