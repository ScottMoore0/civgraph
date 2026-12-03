/**
 * Where the Elections app reads its pivot extracts and its libraries (11 Nov 2026). One place, so
 * pointing the app at another copy is a change here and nowhere else.
 *
 * LIBRARIES are self-hosted (scripts/build/elections-app/vendor.mjs; src/libs/elections-app-vendor.json
 * lists every file with its SHA-256): DuckDB-WASM, MapLibre GL and PMTiles at the versions below,
 * which are the versions the app loaded from jsDelivr until then (and MapLibre and PMTiles as
 * packages/map pins them). Pages serves the modules and workers from /src/libs/. The two DuckDB
 * WebAssembly files are over Pages' 25 MiB per-file limit, so production reads them from R2.
 *
 * DATA: the pivot extracts (scripts/build/elections-app/data.mjs --extracts) are built from the
 * records build. Production reads them from the public R2 bucket under R2_PREFIX; local
 * development reads the gitignored copies the build writes into site/apps/elections/extracts/ and
 * the vendor script beside the DuckDB module. Until the owner approves the upload
 * (scripts/publish/elections-app-r2-upload.mjs) nothing is at the R2 address, and the views that
 * need the extracts say so.
 *
 * R2 key layout (bucket boundaries-data, served at https://data.civgraph.net/):
 *
 *   data/elections-app/v1/extracts/index.json                 bodies, row counts, file names (short cache)
 *   data/elections-app/v1/extracts/manifest.json              every file's bytes and SHA-256 (short cache)
 *   data/elections-app/v1/extracts/<body>-<sha256:12>.parquet one per body, named by content (immutable)
 *   data/elections-app/v1/duckdb-wasm-1.29.0/duckdb-{eh,mvp}.wasm                            (immutable)
 *
 * v1 is the extracts' schema (index.json schemaVersion 1, model.mjs EXTRACT_COLUMNS); a change to
 * the columns that old pages cannot read makes a v2 beside it.
 *
 * Embedding the widget on other sites takes two switches, both off: EMBED below (the app's "Embed
 * this" panel) and the frame-ancestors line of the /apps/elections/embed/* block in site/_headers
 * ('self' by default).
 *
 * No DOM at the top level: scripts/build/elections-app/vendor.mjs and the unit tests import it (the
 * /pkg/ import resolves to site/pkg/, a re-export of the package, in Node).
 */
import { ELECTION_DATA, SITE } from '../../pkg/config/src/config.js';

export const DUCKDB_VERSION = '1.29.0';
export const MAPLIBRE_VERSION = '5.24.0';
export const PMTILES_VERSION = '4.5.0';

/** The public R2 bucket behind the CDN: the config's own (packages/config/src/config.js SITE.dataOrigin, served at /pkg/). */
export const DATA_ORIGIN = SITE.dataOrigin;
/** The app's key prefix in that bucket (data/database/r2-publication-allowlist.json must cover it before an upload). */
export const R2_PREFIX = 'data/elections-app/v1/';

/**
 * The open election data (owner decision O-A, 29 Nov 2026): CC BY 4.0 downloads, one CSV and JSON
 * per election and the bulk files, with index.json (scripts/build/elections-app/open-data.mjs).
 * Uploaded only with the owner's approval; /api/v1/elections?view=open-data reads index.json here.
 */
export const OPEN_DATA_PREFIX = ELECTION_DATA.openData;

/** The self-hosted libraries, served by Pages (src/libs/ is served at /src/libs/). */
export const VENDOR = Object.freeze({
  duckdb: `/src/libs/duckdb-wasm-${DUCKDB_VERSION}/`,
  maplibre: `/src/libs/maplibre-gl-${MAPLIBRE_VERSION}/`,
  pmtiles: `/src/libs/pmtiles-${PMTILES_VERSION}/`,
});

/**
 * The two copies of the data: `local` the files this server has (development), `r2` the bucket.
 * @type {Readonly<Record<'local' | 'r2', Readonly<{ extracts: string, duckdbWasm: string }>>>}
 */
export const SOURCES = Object.freeze({
  local: Object.freeze({ extracts: '/apps/elections/extracts/', duckdbWasm: VENDOR.duckdb }),
  r2: Object.freeze({ extracts: `${DATA_ORIGIN}/${R2_PREFIX}extracts/`, duckdbWasm: `${DATA_ORIGIN}/${R2_PREFIX}duckdb-wasm-${DUCKDB_VERSION}/` }),
});

/** localStorage key that picks a copy by hand: 'local' or 'r2' (e.g. to try the R2 copy from a local server). */
export const SOURCE_OVERRIDE_KEY = 'civgraph.electionsData';

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|[^.]+\.localhost)$/;

/**
 * Which copy a page on `hostname` reads: local development hosts the local one, every other host
 * (civgraph.net, Pages previews) R2, unless `override` names one.
 * @param {string} hostname
 * @param {string | null} [override]
 * @returns {'local' | 'r2'}
 */
export function sourceFor(hostname, override = null) {
  if (override === 'local' || override === 'r2') return override;
  return LOCAL_HOST.test(String(hostname || '')) ? 'local' : 'r2';
}

/** The copy this page reads (browser only). */
export function currentSources() {
  let override = null;
  try { override = localStorage.getItem(SOURCE_OVERRIDE_KEY); } catch { /* storage blocked */ }
  return SOURCES[sourceFor(location.hostname, override)];
}

/**
 * The area maps (lib/maplibre.js): how opaque the areas' fill is over the base map, light enough
 * for its place names to show through (review D9, 29 Nov 2026), and on a map drawn without one
 * (the small multiples).
 */
export const AREA_MAP = Object.freeze({ fillOpacity: 0.7, fillOpacityAlone: 0.85 });

/**
 * Embeds (el-context, 14 Nov 2026): whether the app offers the "Embed this" panel with its
 * copyable snippet. OFF until the owner approves the app going public. Switching embeds on is this
 * flag AND the frame-ancestors line of the /apps/elections/embed/* block in site/_headers (see
 * lib/embed.js). A local server can preview the panel (lib/embed.js EMBED_PREVIEW_KEY).
 */
export const EMBED = Object.freeze({ offered: false });

/**
 * Which bodies each tool's Body picker lists (review D1, 28 Nov 2026), read against the extracts'
 * per-body `tools` figures (scripts/build/elections-app/model.mjs bodyToolStats; lib/body-list.js
 * fitsTool): the swingometer and Compare need general elections with votes for most of their
 * contests (`minVotedElections` of them); the swingometer more than one contest (`minContests`)
 * and a map layer, the mark of a body elected by territorial constituencies; Compare more than
 * one seat (`minSeats`: not a leadership vote, a nomination, the presidency or a mayoralty).
 */
export const TOOL_BODIES = Object.freeze({ minVotedElections: 2, minContests: 2, minSeats: 2 });

/**
 * A breakdown by gender (the pivot table's Gender rows or columns) is drawn only where at least
 * this share of the candidacies in the selection have a recorded gender; below it the coverage
 * figure stands in its place (owner, 29 Nov 2026, O6). Gender is never inferred from a name.
 */
export const GENDER_BREAKDOWN = Object.freeze({ minCoverage: 0.95 });

/**
 * Polls and projections (owner decision O-C, 29 Nov 2026: built, not public; the server's
 * CIVGRAPH_ELECTIONS_POLLS switch holds the page and its data back). The average's and the
 * simulation's settings, which the page prints with its method (packages/core/src/poll-average.mjs
 * POLL_AVERAGE_DEFAULTS, seat-projection.mjs SIMULATION_DEFAULTS): `runs` simulations, drawn in
 * batches of `batch` so the page stays responsive.
 */
export const POLLS = Object.freeze({ runs: 400, batch: 20, defaultJurisdiction: 'ie-dail', defaultSwing: 'proportional' });

/**
 * Election night (owner decision O-D, 29 Nov 2026: built, not public; CIVGRAPH_ELECTIONS_LIVE).
 * `refreshSeconds` between reads of the live counts; the dry run replays an archived count, one
 * declaration every `replayMs` (×1 speed).
 */
export const LIVE = Object.freeze({ refreshSeconds: 30, replayMs: 1500, replayDefault: 'northern-ireland-assembly__2022-05-05' });
