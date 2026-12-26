/**
 * The site's own result screens, run in Node for the screen comparison (scripts/check/screen-results.mjs):
 * the map's results panel (the election manager and its pane contract), the Elections app's contest
 * page and Browse's contest panel. Nothing here chooses, matches or totals a contest: each function
 * calls what the page calls, on the answers of the real API handlers over the local records build
 * (packages/loader/src/local-api.mjs), and hands back what came out.
 */
import { SITE } from '@civgraph/config/config.js';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
import { REPO_ROOT } from '@civgraph/loader/paths.mjs';
import { answerRecordApi } from '@civgraph/loader/local-api.mjs';

/**
 * The parts of the election manager the comparison uses (packages/map/app/election-manager.js).
 * @typedef {Record<string, unknown>} Row
 * @typedef {Row & { constituency?: string, localBody?: string, matchName?: string, candidates?: Row[], featureMatches?: Array<{ id?: unknown, name?: unknown }>, countGroup?: Row[] | null, previous?: Row | null }} PanelResult
 * @typedef {Row & { key: string, results: PanelResult[], provenance?: Record<string, Row> | null }} PanelBundle
 * @typedef {{
 *   catalogue: { elections: Array<Row & { key: string }> }, activeEntry: Row | null, activeBundle: PanelBundle | null, previousBundle: PanelBundle | null,
 *   resultsByLayer: Map<string, PanelResult[]>, activeLocalMode: string, app: unknown, mapController: unknown,
 *   loadBundle(entry: Row): Promise<PanelBundle>, loadPreviousBundle(entry: Row): Promise<PanelBundle | null>,
 *   previousBundleFor(entry: Row, previous: PanelBundle | null, bundle: PanelBundle): PanelBundle | null, indexBundle(bundle: PanelBundle): void,
 *   currentResults(): PanelResult[], findPreviousSelectedResult(result: PanelResult): PanelResult | null, findResultByKey(key: unknown): PanelResult | null,
 *   ensureAnimationPayload(result: PanelResult, bundle?: PanelBundle | null): Promise<unknown>, enrichFeature(feature: Row): Row & { electionResult?: PanelResult },
 *   normalizePanelView(view: string, result: PanelResult | null): string, isLocalGovernmentElection(): boolean,
 *   mainPaneContract: { renderPanelContent(result: PanelResult | null, view: string): string, renderTitle(result: PanelResult | null): string },
 *   getActiveElectionStyleLayer(): Row | null, countStages(result: PanelResult, candidates: Row[]): { visibleCounts: unknown[] }, resultHasAnimation(result: PanelResult): boolean, bundleCache: Map<string, unknown>,
 * }} Manager
 */

/** What the modules read of the page they are on as they load: its address, and an empty document. */
function installPage() {
  if ('location' in globalThis) return;
  const nothing = { addEventListener() {}, removeEventListener() {} };
  Object.assign(globalThis, {
    location: new URL(`${SITE.origin}/`),
    history: { state: null, pushState() {}, replaceState() {} },
    document: { ...nothing, title: '', documentElement: { dataset: {}, lang: 'en', setAttribute() {}, removeAttribute() {} }, body: null, head: null, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null },
    window: globalThis,
    ...nothing,
  });
}

/** Answers /_api/ from the records build and any other address from the site's files, as the test server does. */
function installFetch() {
  installPage();
  /** @param {string | URL | Request} input */
  globalThis.fetch = /** @type {typeof fetch} */ (async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    const answered = await answerRecordApi(url);
    if (answered) return answered;
    const { pathname } = new URL(url, 'http://127.0.0.1');
    for (const file of [path.join(REPO_ROOT, 'site', pathname), path.join(REPO_ROOT, pathname)]) {
      try { return new Response(readFileSync(file), { status: 200 }); } catch { /* not there */ }
    }
    return new Response('not found', { status: 404 });
  });
}

/** The election manager, bundled as the map app bundles it, with maplibre-gl stubbed out. */
async function managerClass() {
  const out = await esbuild.build({
    stdin: {
      contents: `export { Test2ElectionManager } from './packages/map/app/election-manager.js';
        export { selectedResultKey } from './packages/map/src/election/panel-model.mjs';
        export { fetchElectionManifest } from './packages/map/src/election/transport.mjs';`,
      resolveDir: REPO_ROOT, loader: 'js',
    },
    bundle: true, write: false, format: 'esm', platform: 'neutral', absWorkingDir: REPO_ROOT, logLevel: 'error',
    plugins: [{
      name: 'stub-maplibre',
      setup(build) {
        build.onResolve({ filter: /^maplibre-gl$/ }, () => ({ path: 'maplibre-gl', namespace: 'stub' }));
        build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export default {};', loader: 'js' }));
      },
    }],
  });
  // From a file, not a data: address, which would put the whole bundle in every stack trace.
  const dir = mkdtempSync(path.join(os.tmpdir(), 'civgraph-screens-'));
  try {
    const file = path.join(dir, 'manager.mjs');
    writeFileSync(file, /** @type {import('esbuild').OutputFile} */ (out.outputFiles[0]).text);
    return await import(pathToFileURL(file).href);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/**
 * The map's layers as the app looks them up: by id and by source map id.
 * @returns {{ getLayer(id: unknown): Row | null }}
 */
function layerService() {
  const index = JSON.parse(readFileSync(path.join(REPO_ROOT, 'render/metadata/maps-test-index.json'), 'utf8'));
  /** @type {Map<string, Row>} */
  const byId = new Map();
  for (const layer of index.layers) for (const id of [layer.id, layer.sourceMapId]) if (id && !byId.has(id)) byId.set(id, layer);
  return { getLayer: (id) => byId.get(String(id)) || null };
}

/** The map app's results panel. */
export async function openMapPanel() {
  installFetch();
  const { Test2ElectionManager, selectedResultKey, fetchElectionManifest } = await managerClass();
  const metadataService = layerService();
  const mapController = { resolveLayer: (/** @type {unknown} */ id) => metadataService.getLayer(id) };
  /** @type {Manager} */
  const manager = new Test2ElectionManager({ app: { metadataService }, mapController, onError() {} });
  manager.catalogue = await fetchElectionManifest();
  /** @param {string} key */
  async function open(key) {
    const entry = manager.catalogue.elections.find((e) => e.key === key);
    if (!entry) return null;
    // As load() does (packages/map/app/election-manager.js), without the map.
    const bundle = await manager.loadBundle(entry);
    manager.resultsByLayer.clear();
    manager.activeEntry = entry;
    manager.activeBundle = bundle;
    manager.previousBundle = manager.previousBundleFor(entry, await manager.loadPreviousBundle(entry), bundle);
    manager.indexBundle(bundle);
    manager.activeLocalMode = 'dea';
    return { entry, bundle, previous: manager.previousBundle };
  }
  return { manager, open, selectedResultKey: /** @type {(result: PanelResult) => string} */ (selectedResultKey) };
}

/** An element the views can write into and look nothing up in. @param {Record<string, unknown>} [found] */
function fakeRoot(found = {}) {
  return { innerHTML: '', querySelector: (/** @type {string} */ selector) => found[selector] ?? null, querySelectorAll: () => [] };
}

/** The Elections app's contest page: its HTML, and its change since the previous general election. */
export async function openElectionsApp() {
  installFetch();
  const { render } = await import('../../../site/apps/elections/views/contest.js');
  const { mountContestChange } = await import('../../../site/apps/elections/views/seat-change.js');
  const { contestCitations, contestResult, electionDetail } = await import('../../../site/apps/elections/lib/api.js');
  const { countSheet } = await import('../../../site/apps/elections/lib/count.js');
  const { isStv } = await import('../../../site/apps/elections/lib/format.js');
  const ctx = /** @type {never} */ ({ stale: () => false, signal: new AbortController().signal, navigate() {} });
  return {
    /** @param {string} election the election's slug @param {string} contest the contest's */
    async contest(election, contest) {
      const root = fakeRoot();
      const title = await render(/** @type {never} */ (root), /** @type {never} */ ({ election, contest, query: new URLSearchParams() }), ctx);
      return { title: String(title || ''), html: root.innerHTML };
    },
    /** The election's totals and parties, as its overview reads them. @param {string} key */
    async election(key) {
      return /** @type {{ totals?: Record<string, unknown>, partySummary?: Array<Record<string, unknown>> }} */ (/** @type {unknown} */ (await electionDetail(key)));
    },
    /** The sources the page lists. @param {string} election the election's key @param {number} seq */
    async sources(election, seq) {
      const { citations } = /** @type {{ citations?: Array<Record<string, unknown>> }} */ (await contestCitations(election, seq));
      return (citations || []).map((c) => String(c['title'] || c['publisher'] || ''));
    },
    /** The page's "change since" section, which it fills after it draws: here awaited. @param {string} election @param {string} contest */
    async change(election, contest) {
      const body = { innerHTML: '' };
      const section = { hidden: true, querySelector: () => body };
      const detail = await electionDetail(election);
      const result = await contestResult(detail.key, contest);
      const c = result.constituency || {};
      const system = c['votingSystem'] || detail.votingSystem;
      const sheet = countSheet(/** @type {Array<Record<string, unknown>>} */ (result.candidates || []), { bodySlug: detail.bodySlug, votingSystem: system });
      await mountContestChange(/** @type {never} */ (fakeRoot({ '[data-contest-change]': section })), { detail, name: String(c['name'] || c['constituency'] || ''), rows: sheet.rows, stv: isStv(system) }, ctx);
      return section.hidden ? '' : body.innerHTML;
    },
  };
}

/** Browse's contest panel, for a record as the election's page lists it. */
export async function openBrowse() {
  installFetch();
  const { renderContestResultPanel } = await import('../../../site/browse/elections.js');
  return { panel: (/** @type {Row} */ item) => renderContestResultPanel(/** @type {never} */ (item)) };
}
