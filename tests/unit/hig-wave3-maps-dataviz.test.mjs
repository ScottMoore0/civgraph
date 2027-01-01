/**
 * Unit tests for HIG Wave 3: Maps ergonomics, point clustering, Share/Cite & download metadata,
 * split-drag keyboard clamping, mobile bottom-sheet detents, and chart takeaways/encodings.
 *
 *   node --test tests/unit/hig-wave3-maps-dataviz.test.mjs
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_FEATURES_IN_VIEW_LIMIT,
  FEATURES_IN_VIEW_PANEL,
  extractFeaturesInView,
  filterFeaturesInView,
  formatFeaturesInViewSummary,
  resolveFeatureLabel,
} from '../../packages/map/src/ui/features-in-view-model.mjs';
import {
  DEFAULT_CLUSTER_THRESHOLD,
  attachClusterClickExpansion,
  buildClusterLayerSpecs,
  buildClusteredGeoJsonSource,
  countGeoJsonFeatures,
  shouldClusterPointSource,
} from '../../packages/map/src/renderer/point-cluster.mjs';
import {
  DEFAULT_SPLIT_PERCENT,
  SPLIT_SHIFT_STEP_PX,
  SPLIT_STEP_PX,
  clampSplitPercent,
  percentForSplitState,
  resolveSplitKeyAction,
  splitStateForPercent,
  stepSplitPercent,
} from '../../packages/map/src/ui/split-drag-model.mjs';
import {
  MAP_FULLSCREEN,
  fullscreenButtonMeta,
  shouldToggleFullscreenKey,
} from '../../packages/map/src/ui/map-fullscreen-model.mjs';
import {
  SHEET_DETENT,
  nextDetentFromDrag,
  sheetGrabberMeta,
  sheetHeightVh,
} from '../../packages/map/src/ui/bottom-sheet-model.mjs';
import {
  SHARE_POPOVER,
  buildCitationText,
  buildShareActions,
  deterministicDownloadFilename,
  formatDownloadBadge,
  formatFileSize,
} from '../../packages/ui/assets/share-popover-model.js';
import {
  buildTrendChartModel,
  layoutTrendChart,
  renderTrendChartSvg,
  trendChartTakeaway,
  trendDashPattern,
} from '../../packages/map/src/views/election-trend-chart.mjs';
import {
  chartTableHtml,
  chartTakeawayHtml,
  seatTakeaway,
  seriesDashPattern,
  seriesMarkerShape,
  shareTakeaway,
  trendTakeaway,
  turnoutTakeaway,
} from '../../site/apps/elections/lib/chart-takeaway.js';
import { trendLines } from '../../site/apps/elections/lib/charts.js';

// ---------------------------------------------------------------------------
// 1. Features in View pure model (R7, R12)
// ---------------------------------------------------------------------------

test('FEATURES_IN_VIEW_PANEL toggle obeys closed <-> open', () => {
  const run = FEATURES_IN_VIEW_PANEL.start();
  assert.equal(run.state(), 'closed');
  assert.equal(run.to('open'), 'open');
  assert.equal(run.to('closed'), 'closed');
  assert.throws(() => run.to('closed'), /is not a transition/);
});

test('extractFeaturesInView deduplicates tile fragments by layer + feature name and caps sensibly', () => {
  const raw = [
    { id: 1, mapId: 'wards-2014', layerName: 'Wards 2014', properties: { WARDNAME: 'Botanic' }, geometry: { type: 'Polygon' } },
    // Tile fragment duplicate with different whitespace/case
    { id: 1, mapId: 'wards-2014', layerName: 'Wards 2014', properties: { WARDNAME: '  botanic  ' }, geometry: { type: 'Polygon' } },
    { id: 2, mapId: 'wards-2014', layerName: 'Wards 2014', properties: { WARDNAME: 'Andersonstown' }, geometry: { type: 'Polygon' } },
    { id: 3, mapId: 'counties', layerName: 'Counties', properties: { COUNTY: 'Antrim' }, geometry: { type: 'Polygon' } },
    // Same name in a different layer is preserved as distinct
    { id: 4, mapId: 'constituencies', layerName: 'Constituencies', properties: { Name: 'Botanic' }, geometry: { type: 'Polygon' } },
  ];
  const res = extractFeaturesInView(raw, { limit: 3 });
  assert.equal(res.totalUnique, 4);
  assert.equal(res.truncated, true);
  assert.equal(res.items.length, 3);
  assert.equal(res.layerCount, 3);
  // Sorted alphabetically by layerName then name
  assert.deepEqual(res.items.map((x) => `${x.layerName}:${x.name}`), [
    'Constituencies:Botanic',
    'Counties:Antrim',
    'Wards 2014:Andersonstown',
  ]);
  assert.equal(DEFAULT_FEATURES_IN_VIEW_LIMIT, 100);
});

test('resolveFeatureLabel honours layer labelProperty then fallbacks', () => {
  assert.equal(resolveFeatureLabel({ properties: { CUSTOM_TITLE: 'Derry', Name: 'Fallback' } }, { labelProperty: 'CUSTOM_TITLE' }), 'Derry');
  assert.equal(resolveFeatureLabel({ id: 42, properties: {} }), 'Feature 42');
  assert.equal(resolveFeatureLabel({ properties: {} }), 'Unnamed feature');
});

test('filterFeaturesInView filters by feature name or layer name and summarizes cleanly', () => {
  const { items } = extractFeaturesInView([
    { id: 1, mapId: 'wards', layerName: 'Wards', properties: { Name: 'Falls' } },
    { id: 2, mapId: 'counties', layerName: 'Counties', properties: { Name: 'Armagh' } },
  ]);
  assert.equal(filterFeaturesInView(items, 'arm').length, 1);
  assert.equal(filterFeaturesInView(items, 'wards').length, 1);
  assert.equal(filterFeaturesInView(items, 'xyz').length, 0);
  assert.equal(formatFeaturesInViewSummary({ shown: 0, filteredTotal: 0, totalUnique: 0, truncated: false }), 'No visible features in current view');
  assert.equal(formatFeaturesInViewSummary({ shown: 1, filteredTotal: 1, totalUnique: 5, truncated: false }), '1 matching of 5 visible features');
  assert.equal(formatFeaturesInViewSummary({ shown: 100, filteredTotal: 100, totalUnique: 240, truncated: true }), 'Showing 100 of 240 visible features');
});

// ---------------------------------------------------------------------------
// 2. MapLibre point clustering helper (R8, R9, R12)
// ---------------------------------------------------------------------------

test('shouldClusterPointSource clusters only dense GeoJSON point layers and never polygons/lines/PMTiles', () => {
  assert.equal(shouldClusterPointSource({ id: 'pts', sourceType: 'geojson', geometryType: 'point' }, DEFAULT_CLUSTER_THRESHOLD), true);
  assert.equal(shouldClusterPointSource({ id: 'pts', sourceType: 'geojson', geometryType: 'point' }, DEFAULT_CLUSTER_THRESHOLD - 1), false);
  assert.equal(shouldClusterPointSource({ id: 'pts', sourceType: 'geojson', geometryType: 'point', cluster: true }, 5), true);
  assert.equal(shouldClusterPointSource({ id: 'pts', sourceType: 'geojson', geometryType: 'point', cluster: false }, 500), false);
  // Never cluster non-point or non-GeoJSON layers
  assert.equal(shouldClusterPointSource({ id: 'poly', sourceType: 'geojson', geometryType: 'polygon' }, 500), false);
  assert.equal(shouldClusterPointSource({ id: 'line', sourceType: 'geojson', geometryType: 'line' }, 500), false);
  assert.equal(shouldClusterPointSource({ id: 'pm', sourceType: 'pmtiles', geometryType: 'point' }, 500), false);
  assert.equal(shouldClusterPointSource({ id: 'mvt', sourceType: 'mvt', geometryType: 'point' }, 500), false);
  assert.equal(shouldClusterPointSource({ id: 'pc', sourceType: 'point-cloud', geometryType: 'point' }, 500), false);
});

test('buildClusteredGeoJsonSource and buildClusterLayerSpecs produce valid MapLibre specs', () => {
  const fc = {
    type: /** @type {const} */ ('FeatureCollection'),
    features: Array.from({ length: 50 }, (_, i) => ({
      type: /** @type {const} */ ('Feature'),
      geometry: { type: /** @type {const} */ ('Point'), coordinates: [-6 + i * 0.01, 54.6] },
      properties: { id: i },
    })),
  };
  assert.equal(countGeoJsonFeatures(fc), 50);
  const src = buildClusteredGeoJsonSource(fc, { clusterRadius: 50, clusterMaxZoom: 12 });
  assert.equal(src.type, 'geojson');
  assert.equal(src.cluster, true);
  assert.equal(src.clusterRadius, 50);
  assert.equal(src.clusterMaxZoom, 12);

  const specs = buildClusterLayerSpecs({ id: 'pts', sourceType: 'geojson', geometryType: 'point' }, {
    sourceId: 'pts-source',
    clusterCircleId: 'pts-clusters',
    clusterCountId: 'pts-count',
    unclusteredId: 'pts-unclustered',
  });
  assert.equal(specs.clusterCircleLayer.type, 'circle');
  assert.deepEqual(specs.clusterCircleLayer.filter, ['has', 'point_count']);
  assert.equal(specs.clusterCountLayer.type, 'symbol');
  assert.deepEqual(specs.unclusteredPointLayer.filter, ['!', ['has', 'point_count']]);
});

test('attachClusterClickExpansion eases to expansion zoom and cleans up on AbortSignal', async () => {
  /** @type {Map<string, Function>} */
  const handlers = new Map();
  let eased = null;
  const fakeMap = {
    on: (ev, layer, fn) => handlers.set(`${ev}:${layer}`, fn),
    off: (ev, layer) => handlers.delete(`${ev}:${layer}`),
    queryRenderedFeatures: () => [{
      properties: { cluster_id: 7 },
      geometry: { type: 'Point', coordinates: [-5.93, 54.6] },
    }],
    getSource: () => ({ getClusterExpansionZoom: async () => 11 }),
    easeTo: (opts) => { eased = opts; },
  };
  const ac = new AbortController();
  attachClusterClickExpansion(fakeMap, { sourceId: 's', clusterLayerId: 'c', signal: ac.signal });
  assert.equal(handlers.size, 3);
  await handlers.get('click:c')?.({ point: [10, 10] });
  assert.deepEqual(eased?.center, [-5.93, 54.6]);
  assert.equal(eased?.zoom, 11);
  ac.abort();
  assert.equal(handlers.size, 0);
});

// ---------------------------------------------------------------------------
// 3. Split-drag clamping & keyboard stepping (R12)
// ---------------------------------------------------------------------------

test('split-drag clamping and keyboard steps behave predictably', () => {
  assert.equal(clampSplitPercent(-10, 1000), 0.5);
  assert.equal(clampSplitPercent(120, 1000), 99.5);
  assert.equal(clampSplitPercent(50, 1000), 50);

  const right = stepSplitPercent(50, SPLIT_STEP_PX, 1000);
  assert.equal(Number(right.toFixed(2)), 52.4);

  const shiftLeft = stepSplitPercent(50, -SPLIT_SHIFT_STEP_PX, 1000);
  assert.equal(Number(shiftLeft.toFixed(2)), 42.8);

  const keyRight = resolveSplitKeyAction({ key: 'ArrowRight' }, 50, 1000);
  assert.equal(Number(keyRight?.percent.toFixed(2)), 52.4);
  assert.equal(keyRight?.stateId, 'balanced');

  const keyShiftRight = resolveSplitKeyAction({ key: 'ArrowRight', shiftKey: true }, 50, 1000);
  assert.equal(Number(keyShiftRight?.percent.toFixed(2)), 57.2);

  assert.deepEqual(resolveSplitKeyAction({ key: 'Home' }, 50, 1000), { percent: 0, stateId: 'map-full' });
  assert.deepEqual(resolveSplitKeyAction({ key: 'End' }, 50, 1000), { percent: 100, stateId: 'info-full' });
  assert.deepEqual(resolveSplitKeyAction({ key: 'Enter' }, 25, 1000), { percent: DEFAULT_SPLIT_PERCENT, stateId: 'balanced' });
  assert.equal(resolveSplitKeyAction({ key: 'Tab' }, 50, 1000), null);

  assert.equal(splitStateForPercent(5), 'map-full');
  assert.equal(splitStateForPercent(20), 'map-75');
  assert.equal(splitStateForPercent(50), 'balanced');
  assert.equal(splitStateForPercent(75), 'info-75');
  assert.equal(splitStateForPercent(95), 'info-full');
  assert.equal(percentForSplitState('balanced'), 50);
  assert.equal(percentForSplitState('map-full'), 0);
});

// ---------------------------------------------------------------------------
// 4. Full-Screen Map Focus Mode & Mobile Bottom Sheet Detents (R7, R12)
// ---------------------------------------------------------------------------

test('MAP_FULLSCREEN toggle and F-key guards work cleanly', () => {
  const run = MAP_FULLSCREEN.start();
  assert.equal(run.state(), 'normal');
  assert.equal(run.to('fullscreen'), 'fullscreen');
  assert.equal(fullscreenButtonMeta('fullscreen').pressed, 'true');
  assert.equal(run.to('normal'), 'normal');
  assert.equal(fullscreenButtonMeta('normal').pressed, 'false');

  assert.equal(shouldToggleFullscreenKey({ key: 'f' }, null), true);
  assert.equal(shouldToggleFullscreenKey({ key: 'F' }, { tagName: 'DIV' }), true);
  assert.equal(shouldToggleFullscreenKey({ key: 'f', ctrlKey: true }, null), false);
  assert.equal(shouldToggleFullscreenKey({ key: 'f' }, { tagName: 'INPUT' }), false);
  assert.equal(shouldToggleFullscreenKey({ key: 'f' }, { tagName: 'TEXTAREA' }), false);
  assert.equal(shouldToggleFullscreenKey({ key: 'f' }, { tagName: 'DIV', isContentEditable: true }), false);
  assert.equal(shouldToggleFullscreenKey({ key: 'f' }, null, { modalOpen: true }), false);
});

test('SHEET_DETENT toggle and drag outcomes transition between medium, full, and dismiss', () => {
  const run = SHEET_DETENT.start();
  assert.equal(run.state(), 'medium');
  assert.equal(sheetHeightVh('medium'), 45);
  assert.equal(sheetHeightVh('full'), 85);
  assert.equal(sheetGrabberMeta('medium').expanded, 'false');
  assert.equal(run.to('full'), 'full');
  assert.equal(sheetGrabberMeta('full').expanded, 'true');

  assert.equal(nextDetentFromDrag({ currentDetent: 'medium', deltaY: -60 }), 'full');
  assert.equal(nextDetentFromDrag({ currentDetent: 'full', deltaY: 60 }), 'medium');
  assert.equal(nextDetentFromDrag({ currentDetent: 'medium', deltaY: 140, viewportHeight: 812 }), 'dismiss');
  assert.equal(nextDetentFromDrag({ currentDetent: 'medium', deltaY: 12 }), 'medium');
});

// ---------------------------------------------------------------------------
// 5. Share / Cite Popover & Download Metadata Helpers (R7, R12)
// ---------------------------------------------------------------------------

test('SHARE_POPOVER toggle and download badge / filename helpers are deterministic', () => {
  const run = SHARE_POPOVER.start();
  assert.equal(run.state(), 'closed');
  assert.equal(run.to('open'), 'open');
  assert.equal(run.to('closed'), 'closed');

  assert.equal(formatFileSize(840), '840 B');
  assert.equal(formatFileSize(43008), '42 KB');
  assert.equal(formatFileSize(1887437), '1.8 MB');
  assert.equal(formatFileSize(0), '');

  assert.equal(formatDownloadBadge('CSV', 43008), 'CSV · 42 KB');
  assert.equal(formatDownloadBadge('GeoJSON', 1887437), 'GeoJSON · 1.8 MB');
  assert.equal(formatDownloadBadge('CSV', null), 'CSV');

  assert.equal(
    deterministicDownloadFilename('Belfast West Results (NI)', '.CSV', '2027-01-01'),
    'civgraph-belfast-west-results-ni-2027-01-01.csv',
  );
  assert.equal(
    deterministicDownloadFilename('civgraph-Dáil Éireann', 'geojson', new Date('2026-11-29T12:00:00Z')),
    'civgraph-dail-eireann-2026-11-29.geojson',
  );
  assert.equal(deterministicDownloadFilename('wards', 'fgb'), 'civgraph-wards.fgb');

  const cite = buildCitationText({
    title: 'NI Assembly 2022',
    publisher: 'Civgraph',
    date: '2022-05-05',
    url: 'https://civgraph.net/elections/ni-assembly-2022/',
  });
  assert.equal(cite, 'NI Assembly 2022. Civgraph (2022-05-05). https://civgraph.net/elections/ni-assembly-2022/');

  assert.deepEqual(buildShareActions({ canNativeShare: false }).map((a) => a.id), ['copy-link', 'copy-citation', 'print']);
  assert.deepEqual(buildShareActions({ canNativeShare: true }).map((a) => a.id), ['copy-link', 'copy-citation', 'print', 'native-share']);
});

// ---------------------------------------------------------------------------
// 6. Chart Takeaways & Non-Colour Secondary Encodings (R12)
// ---------------------------------------------------------------------------

test('chart takeaways and non-colour stroke/marker encodings render cleanly', () => {
  assert.equal(seriesDashPattern(0), '');
  assert.equal(seriesDashPattern(1), '6 3');
  assert.equal(seriesDashPattern(2), '2 3');
  assert.equal(seriesMarkerShape(0), 'circle');
  assert.equal(seriesMarkerShape(1), 'square');
  assert.equal(seriesMarkerShape(2), 'diamond');
  assert.equal(seriesMarkerShape(3), 'triangle');
  assert.equal(trendDashPattern(1), '6 3');

  assert.match(seatTakeaway([{ party: 'SF', seats: 27 }, { party: 'DUP', seats: 25 }], 90), /SF won the most seats \(27 of 90\), ahead of DUP \(25\)\./);
  assert.match(seatTakeaway([{ party: 'UUP', seats: 30 }, { party: 'SDLP', seats: 20 }], 50), /majority of 30 of 50 seats/);
  assert.match(shareTakeaway([{ label: 'Alliance', value: 13.5 }, { label: 'UUP', value: 11.2 }]), /Alliance led with 13\.5% of the vote, 2\.3 points ahead of UUP/);
  assert.match(turnoutTakeaway([{ label: '2016', value: 54.9 }, { label: '2017', value: 64.8 }, { label: '2022', value: 63.6 }]), /54\.9% \(2016\) to 64\.8% \(2017\).*63\.6% in 2022/);
  assert.match(chartTakeawayHtml('Test <takeaway>'), /<p class="cg-chart__takeaway">Test &lt;takeaway&gt;<\/p>/);
  assert.match(
    chartTableHtml({
      caption: 'Votes by party',
      columns: [{ label: 'Party' }, { label: 'Share', num: true }],
      rows: [['Alliance', '13.5%']],
    }),
    /<details class="cg-chart__table">.*<caption>Votes by party<\/caption>.*<th scope="row">Alliance<\/th>/,
  );

  // Multi-series trend SVG includes non-colour stroke-dasharray and takeaway
  const model = buildTrendChartModel([
    { party: 'Party A', share: 30, colour: '#0077bb', entry: { key: 'e1', date: '2017-03-02', body: 'Assembly' } },
    { party: 'Party B', share: 25, colour: '#d55e00', entry: { key: 'e1', date: '2017-03-02', body: 'Assembly' } },
    { party: 'Party A', share: 34, colour: '#0077bb', entry: { key: 'e2', date: '2022-05-05', body: 'Assembly' } },
    { party: 'Party B', share: 22, colour: '#d55e00', entry: { key: 'e2', date: '2022-05-05', body: 'Assembly' } },
  ]);
  const svg = renderTrendChartSvg(model, layoutTrendChart(model, { width: 640 }));
  assert.match(svg, /stroke-dasharray="6 3"/);
  assert.match(trendChartTakeaway(model), /Party A led in 2022 at 34\.0%, ahead of Party B at 22\.0%\./);
  assert.match(trendTakeaway(model), /Party A led in 2022 at 34\.0%, ahead of Party B at 22\.0%\./);

  // Elections trendLines multi-series includes dash pattern, non-circle marker, and direct end-label
  const pollsSvg = trendLines([
    { label: 'Party A', colour: '#0077bb', line: [['2024-01-01', 30], ['2024-06-01', 32]], dots: [['2024-01-01', 30]] },
    { label: 'Party B', colour: '#d55e00', line: [['2024-01-01', 25], ['2024-06-01', 24]], dots: [['2024-01-01', 25]] },
  ], { title: 'Sample polls' });
  assert.match(pollsSvg, /stroke-dasharray="6 3"/);
  assert.match(pollsSvg, /data-marker-shape="square"/);
  assert.match(pollsSvg, /<rect /);
  assert.match(pollsSvg, />Party A<\/text>/);
});
