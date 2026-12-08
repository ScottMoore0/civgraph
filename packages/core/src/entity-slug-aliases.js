/**
 * Retired slugs of Browse's entity pages (constituencies, bodies, publishers, places) and of its map
 * and source pages, and the slugs that replaced them.
 *
 * An entity page whose slug changed after it was published keeps its old address: the Browse page
 * Function (packages/api/src/pages/browse-page.js) answers it with a 301 to the new one. _redirects cannot do
 * this, because Pages does not apply redirects to routes a Function serves (/browse/publishers/*
 * is one). This module is the only copy of the list (entity-slug-aliases.test.mjs).
 *
 * Each entry is [type, old slug, new slug]; a slug matches whole, in any case.
 *
 * Besides the list, one rule: a place slug ending in a feature id numbered under its layer's old
 * id (abbey-tailte-centres-of-population-vector-test-1557, until 29 Nov 2026) is the same place
 * under the layer id's new spelling (abbey-tailte-centres-of-population-vector-1557; launch
 * decision D6, renameNumberedFeatureId in layer-renames.mjs, which the records build uses too).
 */
import { renameNumberedFeatureId } from './layer-renames.mjs';

export const ENTITY_SLUG_ALIASES = /** @type {const} */ ([
  // The publisher page of the OpenDataNI account went when system-account publishers were dropped
  // (Browse decisions of 29 Nov 2026): the account spells the registered publisher Open Data NI.
  ['publishers', 'opendatani', 'open-data-ni'],
  // Antrim's 1977 Area B was listed under its import spreadsheet name ("Lg77-ANT-Area-B"), and so had
  // a constituency page of its own, until it took its name (owner approval, 5 Dec 2026).
  ['constituencies', 'local-government-lg77-ant-area-b', 'local-government-antrim-area-b'],
  // The NI DEDs of 1926 were the map of 24 Jun 1925 again (owner, 8 Dec 2026).
  ['maps', 'deds-ni-1926', 'ded-1925-06-24'],
  ['sources', 'map-source-deds-ni-1926', 'map-source-ded-1925-06-24'],
]);

/**
 * The slug an entity page has now: the new slug of a retired one, or the slug as given.
 * @param {string} type  the page type (publishers, places, ...)
 * @param {string} slug
 * @returns {string}
 */
export function resolveEntitySlugAlias(type, slug) {
  const wanted = String(slug || '').toLowerCase();
  const hit = ENTITY_SLUG_ALIASES.find(([t, from]) => t === type && from === wanted);
  if (hit) return hit[2];
  if (type === 'places') {
    const renamed = renameNumberedFeatureId(wanted);
    if (renamed !== wanted) return renamed;
  }
  return slug;
}

/**
 * The map page of the census statistic a source slug was made for. Until 8 Dec 2026 each statistic
 * had two pages, /browse/maps/<id> and /browse/sources/table-<id>; now it has the first (owner).
 * Asked only once no source has the slug: a hidden statistic keeps its source page, its only one.
 * @param {string} slug  a source page's slug
 * @returns {string | null}
 */
export function statisticOfSourceSlug(slug) {
  return /^table-(.+)$/i.exec(String(slug || ''))?.[1]?.toLowerCase() ?? null;
}
