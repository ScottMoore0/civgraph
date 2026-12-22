import { fetchCataloguePaneCore } from '../api-client.mjs';

/**
 * Whether the rebuilt catalogue (packages/map/src/catalogue/) replaces the classic pane. It is the site's
 * catalogue since 2026-10-12 (civgraph.net/maps): only the archived classic page
 * (civgraph.net/maps/classic/, window.CIVGRAPH_CATALOGUE = 'classic') or ?catalogue=classic
 * shows the classic pane. Kept apart from the catalogue itself so that checking the switch never
 * loads the catalogue's code.
 */
export function catalogueNextRequested() {
  if (typeof window === 'undefined') return false;
  if (window.CIVGRAPH_CATALOGUE === 'classic') return false;
  try {
    return new URLSearchParams(window.location.search).get('catalogue') !== 'classic';
  } catch {
    return true;
  }
}

/**
 * The catalogue view the page was opened at (#...&cat=<route>, or an old #flat-card-<id> link, or
 * a link that opens one map or set, #layers=<id>, as Browse's links do: its row),
 * read when this module first runs: the app rewrites the address while it starts, before the
 * catalogue's own code has loaded, so the catalogue cannot read it from the address itself.
 */
const INITIAL = (() => {
  if (typeof window === 'undefined') return '';
  const hash = String(window.location.hash || '').replace(/^#/, '');
  if (hash.startsWith('flat-card-')) return hash;
  try {
    const params = new URLSearchParams(hash);
    const layers = (params.get('layers') || '').split(',').filter(Boolean);
    const cat = params.get('cat') || '';
    // One map and at most a section (a link copied before links named their row): the map's row.
    if (layers.length === 1 && /^(maps|boundaries|places|statistics|historic)?$/.test(cat)) return `map/${layers[0]}`;
    return cat;
  } catch { return ''; }
})();
export const initialCatalogueRoute = () => INITIAL;

/**
 * The catalogue's data, asked for as the app starts rather than after the map index, the port
 * plan and the catalogue's code have loaded one after another: that wait was most of the two or
 * three seconds the pane stood empty on a first visit (Alessio Coci, 2026-10-18). The catalogue
 * takes the response once (takeCatalogueData); a second call fetches afresh.
 */
// From D1 since data design phase 3 (the file URL /data/catalogue/catalogue.json still answers, from the same rows).
// The first load is the pane without its contest index (a third of the whole, read only by
// search) and without its maps' notes; the index comes from CATALOGUE_CONTESTS_URL on the first
// search, the notes from CATALOGUE_MAP_NOTES_URL when a row is first opened. ?view=pane still
// answers the whole document.
// The maps' own descriptions and the rows' source lists (CATALOGUE_MAP_ABOUT_URL): asked for when a
// map's Details page first opens (CatalogueNext.ensureMapAbout), never by the first load.
// The addresses are the API client's (packages/map/src/api-client.mjs), named here as before.
export { CATALOGUE_PANE_CORE_URL as CATALOGUE_DATA_URL, CATALOGUE_CONTESTS_URL, CATALOGUE_MAP_ABOUT_URL, CATALOGUE_MAP_NOTES_URL } from '../api-client.mjs';
/** @type {Promise<Response> | null} */
let prefetched = null;
export function prefetchCatalogueData() {
  if (!prefetched && catalogueNextRequested() && typeof fetch === 'function') {
    prefetched = fetchCataloguePaneCore();
    prefetched.catch(() => {});
  }
  return prefetched;
}
export function takeCatalogueData() {
  const p = prefetched;
  prefetched = null;
  return p || fetchCataloguePaneCore();
}
