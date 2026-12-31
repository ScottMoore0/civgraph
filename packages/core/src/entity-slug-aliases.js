/**
 * Retired slugs of Browse's entity pages (constituencies, bodies, publishers, places) and of its office,
 * map and source pages, and the slugs that replaced them.
 *
 * An entity page whose slug changed after it was published keeps its old address: the Browse page
 * Function (packages/api/src/pages/browse-page.js) answers it with a 301 to the new one. _redirects cannot do
 * this, because Pages does not apply redirects to routes a Function serves (/browse/publishers/*
 * is one). This module is the only copy of the list (entity-slug-aliases.test.mjs);
 * the baronies' 339 are in barony-place-aliases.js, for their number.
 *
 * Each entry is [type, old slug, new slug]; a slug matches whole, in any case.
 *
 * Besides the list, one rule: a place slug ending in a feature id numbered under its layer's old
 * id (abbey-tailte-centres-of-population-vector-test-1557, until 29 Nov 2026) is the same place
 * under the layer id's new spelling (abbey-tailte-centres-of-population-vector-1557; launch
 * decision D6, renameNumberedFeatureId in layer-renames.mjs, which the records build uses too).
 */
import { BARONY_PLACE_ALIASES } from './barony-place-aliases.js';
import { ISLAND_STATISTIC_IDS, renameNumberedFeatureId } from './layer-renames.mjs';

export const ENTITY_SLUG_ALIASES = /** @type {const} */ ([
  // The publisher page of the OpenDataNI account went when system-account publishers were dropped
  // (Browse decisions of 29 Nov 2026): the account spells the registered publisher Open Data NI.
  ['publishers', 'opendatani', 'open-data-ni'],
  // Antrim's 1977 Area B was listed under its import spreadsheet name ("Lg77-ANT-Area-B"), and so had
  // a constituency page of its own, until it took its name (owner approval, 5 Dec 2026).
  ['constituencies', 'local-government-lg77-ant-area-b', 'local-government-antrim-area-b'],
  // Two electoral areas the import misspelt (area-names-2026-12-26, source-checked-fixes.json).
  ['constituencies', 'ireland-local-skibereen', 'ireland-local-skibbereen'],
  ['constituencies', 'ireland-local-muinebhheag', 'ireland-local-muinebeag'],
  ['constituencies', 'ireland-local-mhuinebeag', 'ireland-local-muinebeag'],
  // The NI DEDs of 1926 were the map of 24 Jun 1925 again (owner, 8 Dec 2026).
  ['maps', 'deds-ni-1926', 'ded-1925-06-24'],
  ['sources', 'map-source-deds-ni-1926', 'map-source-ded-1925-06-24'],
  // One barony had no name on its map; the full-detail map (owner's decision 5, 21 Dec 2026) named it
  // in Irish, and the all-island map of 26 Dec 2026 in English.
  ['places', 'feature-132-132', 'iveagh-lower-lower-half-12307654'],
  // OSNI is one provider under one name since the owner's decision of 21 Dec 2026 (Phelim Birch's C-O1):
  // the maps that were already under it had a publisher page of their own. Redirect approved by the
  // owner on 22 Dec 2026 (A10).
  ['publishers', 'lps-osni', 'osni'],
  // Their only maps changed hands under Phelim Birch's notes (owner's approval of B17, 22 Dec 2026): the
  // seas map is now credited to the Flanders Marine Institute, which published it (C-O60), and Stormont
  // 1969 to Paddy Matthews, who drew it (C-O10; the Commission stays in its credits). The owner approved
  // both redirects on 22 Dec 2026 ("Re the two publisher pages, I approve").
  ['publishers', 'iho', 'vliz'],
  ['publishers', 'ibc-ni-1967', 'paddy-matthews'],
  // One body under two names: the town commissioners of Bagnalstown are those of Muine Bheag, and Maryborough's
  // are Portlaoise's (the censuses of 1926, 1936 and 1946; RENAMED in import_ulster_directories.py). A renamed
  // office keeps its first id (docs/facts-model.md).
  ['offices', 'chair-muine-bheag-town-commissioners', 'chair-bagnalstown-town-commissioners'],
  ['offices', 'chair-portlaoise-town-commissioners', 'chair-maryborough-town-commissioners'],
  // The Republic's statistics the whole island's took in (owner, 26 Dec 2026).
  ...ISLAND_STATISTIC_IDS.map(([from, to]) => /** @type {const} */ (['maps', from, to])),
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
    const barony = BARONY_PLACE_ALIASES.find(([from]) => from === wanted);
    if (barony) return barony[1];
    const renamed = renameNumberedFeatureId(wanted);
    if (renamed !== wanted) return renamed;
  }
  return slug;
}
