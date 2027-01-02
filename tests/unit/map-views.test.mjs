// The map's pure drawing code, packages/map/src/views/ (rf10-gallery, 13 Nov 2026): the component
// renderers the map app and the design system's gallery both import. The modules moved there from
// packages/map/src/ and packages/map/src/app/. Their old paths answered with one-line re-exports
// until 19 Nov 2026 (w19-refactor-now, owner decision 7.2), when every importer was pointed at
// views/ and the re-exports were removed. Each old served address answers 301 with the module at
// its new one (site/_redirects), so a cached page or an outside link keeps working.
//
//   Run with node --test on this file.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { servedOf, siteFiles } from '../../scripts/build/site.mjs';
import { allowed, edges, unitOf } from '../../scripts/check/boundaries.mjs';
import { matchRedirect, parseRedirects } from '../../scripts/lib/pages-redirects.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// old path -> its module in views/. Add to it; never take one out: an old path stays retired.
/** @type {Record<string, string>} */
const MOVED = {
  'packages/map/src/app/legend-view.mjs': 'packages/map/src/views/legend-view.mjs',
  'packages/map/src/app/timeline/timeline-view.mjs': 'packages/map/src/views/timeline-view.mjs',
  'packages/map/src/election-renderer.mjs': 'packages/map/src/views/election-renderer.mjs',
  'packages/map/src/colours.mjs': 'packages/map/src/views/colours.mjs',
  'packages/map/src/specimens.mjs': 'packages/map/src/views/specimens.mjs',
};

// The address each old path was served at (packages/served.json), which now answers 301.
/** @type {Record<string, string>} */
const OLD_SERVED = {
  'packages/map/src/app/legend-view.mjs': 'src/map/app/legend-view.mjs',
  'packages/map/src/app/timeline/timeline-view.mjs': 'src/map/app/timeline/timeline-view.mjs',
  'packages/map/src/election-renderer.mjs': 'src/election-renderer.mjs',
  'packages/map/src/colours.mjs': 'src/map/colours.mjs',
  'packages/map/src/specimens.mjs': 'src/map/specimens.mjs',
};

const load = (/** @type {string} */ file) => import(new URL(`../../${file}`, import.meta.url).href);

test('every old path is gone, and its old address answers 301 with the views module the site serves', () => {
  const rules = parseRedirects(readFileSync(path.join(ROOT, 'site/_redirects'), 'utf8'));
  const served = new Set(siteFiles(ROOT).files);
  for (const [old, moved] of Object.entries(MOVED)) {
    assert.ok(!existsSync(path.join(ROOT, old)), `${old} is back: import ${moved} instead`);
    assert.ok(existsSync(path.join(ROOT, moved)), `${moved} is missing`);
    const from = OLD_SERVED[old];
    const to = servedOf(moved);
    assert.equal(to, `src/map/${moved.slice('packages/map/src/'.length)}`, moved);
    assert.ok(served.has(to), `${to} is not published`);
    assert.ok(!served.has(String(from)), `${from} is still published`);
    const hit = matchRedirect(rules, `/${from}`);
    assert.ok(hit, `/${from} has no redirect`);
    assert.equal(hit.status, 301, `/${from}`);
    assert.equal(hit.location, `/${to}`, `/${from}`);
    assert.ok(!hit.rule.from.includes('*'), `/${from} is answered by a splat rule, not its own`);
  }
});

test('nothing in the tree imports an old path (a JSDoc or .d.ts import of one fails the type checks)', () => {
  const left = edges().filter((e) => e.target in MOVED).map((e) => `${e.file} -> ${e.target}`);
  assert.deepEqual(left, [], 'import the views/ module instead');
});


test('the trend chart: the pure half is in views/, the browser half re-exports it under its old names', async () => {
  const [old, pure] = await Promise.all([load('packages/map/src/election-trend-chart.mjs'), load('packages/map/src/views/election-trend-chart.mjs')]);
  // The names the old module has always had, and no more.
  assert.deepEqual(Object.keys(old).sort(), ['buildTrendChartModel', 'formatShare', 'layoutTrendChart', 'mountTrendChart', 'renderTrendChartSvg']);
  for (const name of ['buildTrendChartModel', 'formatShare', 'layoutTrendChart', 'renderTrendChartSvg']) assert.equal(old[name], pure[name], name);
  assert.equal(typeof old.mountTrendChart, 'function');
  assert.equal(pure.mountTrendChart, undefined, 'the browser half stays in the map app');
});

test('views/ is the map-views unit: map and ui may import it; it imports neither', () => {
  for (const file of Object.values(MOVED)) assert.equal(unitOf(file), 'map-views', file);
  assert.equal(unitOf('packages/map/src/views/election-trend-chart.mjs'), 'map-views');
  assert.equal(unitOf('packages/map/src/election-trend-chart.mjs'), 'map');
  assert.equal(allowed('map', 'map-views'), true);
  assert.equal(allowed('ui', 'map-views'), true, 'the gallery draws the map components');
  assert.equal(allowed('ui', 'map'), false, 'map imports ui: ui -> map would be a cycle');
  for (const unit of ['map', 'ui', 'config', 'api', 'storage']) assert.equal(allowed('map-views', unit), false, `map-views -> ${unit}`);
});

test('the views modules are pure: no DOM, no window, no document at all', () => {
  for (const file of [...Object.values(MOVED), 'packages/map/src/views/election-trend-chart.mjs', 'packages/map/src/views/party-strip-view.mjs', 'packages/map/src/views/election-hover-card.mjs', 'packages/map/src/views/stv-transfers-model.mjs', 'packages/map/src/views/stv-transfers-layout.mjs', 'packages/map/src/views/stv-transfers-svg.mjs']) {
    const code = readFileSync(path.join(ROOT, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\b(document|window|globalThis|localStorage|getComputedStyle|querySelector|addEventListener)\b/, file);
  }
});

test('the gallery draws the map components with the views renderers, from views/ only', async () => {
  const route = await import('@civgraph/ui/gallery/route.js');
  const source = readFileSync(path.join(ROOT, 'packages/ui/src/gallery/route.js'), 'utf8');
  const mapImports = [...source.matchAll(/from '(@civgraph\/map\/[^']*|[^']*\/map\/[^']*)'/g)].map((m) => m[1]);
  assert.ok(mapImports.length > 0);
  for (const spec of mapImports) assert.match(spec, /^@civgraph\/map\/views\//, `the gallery imports ${spec}: only views/ is open to ui`);
  const map = route.APP_SPECIMENS.filter((s) => s.app === 'map');
  assert.deepEqual(map.map((s) => s.id), ['map-party-strip', 'map-hover-card', 'map-results', 'map-trends', 'map-transfers', 'map-stv-viewer', 'map-timeline', 'map-statistic-strip', 'map-statistic-compare', 'map-statistic-key', 'map-timeline-changes']);
  const expect = {
    'map-party-strip': /<section id="electionPartyStrip" class="test2-party-strip"[^>]*><p class="test2-party-strip__heading"[\s\S]*<span>Seats won<\/span>[\s\S]*title="Fianna Fáil: 48 seats"/,
    'map-hover-card': /<div class="test2-hover-card" role="tooltip"[^>]*><p class="test2-hover-card__title">Longford Westmeath[\s\S]*<dt>Quota<\/dt>/,
    'map-results': /data-election-renderer="shared"[\s\S]*data-election-view="party"/,
    'map-trends': /<svg class="test2-election-trends__svg"[\s\S]*class="test2-election-trends__legend-item"|class="test2-election-trends__legend-item"[\s\S]*<svg class="test2-election-trends__svg"/,
    'map-transfers': /<section class="stv-transfers"[^>]*><div class="stv-transfers__toolbar"[\s\S]*<svg class="stv-transfers__svg stv-transfers__svg--wide"[\s\S]*stv-transfers__svg--compact[\s\S]*<svg class="stv-transfers__svg stv-flow"/,
    // The STV count viewer: the app's markup for it (renderAnimationNotice); its classic scripts draw in the browser.
    'map-stv-viewer': /<div id="electionAnimationContainer" class="election-animation-container"[\s\S]*<a href="#" id="pause-replay"[\s\S]*<div id="animation"><\/div>/,
    'map-timeline': /<div class="timeline-track"><input type="range" class="timeline-range"[^>]*><div class="timeline-ticks" aria-hidden="true"><span class="timeline-tick/,
    'map-statistic-strip': /<section id="statisticStrip" class="test2-party-strip test2-statistic-strip"[^>]*><div class="test2-statistic-strip__items"><div class="test2-statistic-strip__item" data-census-legend="sample-2022-county"[\s\S]*data-statistic-choice="year"[\s\S]*class="test2-statistic-strip__bar"/,
    'map-statistic-compare': /data-census-legend="sample-1926-county"[^>]*data-behind[\s\S]*<div class="compare-controls" role="group"[^>]*><button type="button" data-compare-flip[\s\S]*data-compare-fade[\s\S]*data-compare-end/,
    'map-statistic-key': /<div class="test2-statistic-key" role="dialog"[^>]*><h2 class="test2-statistic-key__name">Sample subject 2022<\/h2>[\s\S]*75%\+/,
    'map-timeline-changes': /<section class="timeline-changes-panel" aria-label="Boundary changes">[\s\S]*Changes, 1985</,
  };
  for (const s of map) {
    assert.ok(s.render, s.id);
    assert.match(String(s.render()), expect[s.id], s.id);
    // The count viewer's drawing is its classic scripts' (w41-r7-stv); its markup is still views/.
    assert.ok(s.source.startsWith(s.id === 'map-stv-viewer' ? 'packages/map/stv-viewer/' : 'packages/map/src/views/'), s.id);
    // The election pane, trends chart and Transfers view add their lazy sheets (packages/map/src/lazy-stylesheet.mjs),
    // the count viewer its own two (packages/map/stv-viewer/, served at /app/election-viewer-package/css/).
    const electionPane = new Set(['map-results', 'map-trends', 'map-transfers', 'map-stv-viewer']).has(s.id)
      ? ['app/src/election-pane.css']
      : [];
    const lazy = {
      'map-trends': ['app/src/election-trends.css'],
      'map-transfers': ['app/src/stv-transfers.css'],
      'map-statistic-strip': ['app/src/statistic-strip.css'],
      'map-statistic-compare': ['app/src/statistic-strip.css'],
      'map-statistic-key': ['app/src/statistic-strip.css'],
      'map-stv-viewer': ['app/election-viewer-package/css/election-viewer.css', 'app/election-viewer-package/css/stages.css'],
    }[s.id] || [];
    assert.deepEqual(s.stylesheets, ['assets/css/main.css', ...electionPane, 'app/src/test2.css', ...lazy], s.id);
  }
  // Every frame style is rules for the frame's own #specimen, nothing global.
  for (const s of map.filter((x) => x.frameStyle)) {
    for (const rule of String(s.frameStyle).replace(/@media[^{]*\{/g, '').split('}').map((r) => r.trim()).filter(Boolean)) {
      assert.match(rule, /^#specimen\b/, `${s.id}: ${rule}`);
    }
  }
});
