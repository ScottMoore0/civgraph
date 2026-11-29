/**
 * Retired slugs of Browse's entity pages (constituencies, bodies, publishers, places), and the
 * slugs that replaced them.
 *
 * An entity page whose slug changed after it was published keeps its old address: the Browse page
 * Function (functions/_browse-page.js) answers it with a 301 to the new one. _redirects cannot do
 * this, because Pages does not apply redirects to routes a Function serves (/browse/publishers/*
 * is one). This module is the only copy of the list (tests/functions/entity-slug-aliases.test.mjs).
 *
 * Each entry is [type, old slug, new slug]; a slug matches whole, in any case.
 */
export const ENTITY_SLUG_ALIASES = /** @type {const} */ ([
  // The publisher page of the OpenDataNI account went when system-account publishers were dropped
  // (Browse decisions of 29 Nov 2026): the account spells the registered publisher Open Data NI.
  ['publishers', 'opendatani', 'open-data-ni'],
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
  return hit ? hit[2] : slug;
}
