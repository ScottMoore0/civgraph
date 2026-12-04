// The election-groups slice's lists as named exports, each with the function that places a value in
// it (body-groups.mjs), for the map app and the served pages that import it from /pkg/
// (site/apps/elections/views/home.js): a page reaches a package module through a site/pkg/ shim,
// which is `export *` and so carries no default export (tests/unit/served-pkg.test.mjs).
import electionGroups from './election-groups.mjs';
import { alsoListedUnder, firstGroup, groupLabel } from './body-groups.mjs';

/** The Elections home page's groups, in display order. @type {readonly string[]} */
export const ELECTIONS_HOME_ORDER = Object.freeze([...electionGroups.electionsHome.order]);

/**
 * The Elections home page's group of a body.
 * @param {string} slug
 * @returns {string}
 */
export function electionsHomeGroup(slug) {
  return groupLabel(electionGroups.electionsHome, slug);
}

/** The note on the pages of results under review (keyed in data/i18n/strings/elections.txt). */
export const UNDER_REVIEW_TEXT = Object.freeze({
  note: "These results are under review: some candidates' names, and candidates missing from the lists, are being checked against the sources.",
});

/**
 * Whether an election's results carry the under-review note (owner, 29 Nov 2026, O10): its body's
 * Elections home group has an `underReview` span (the registry: Northern Ireland councils
 * 1921-67), the election's date is in it, and the body is not one the span lists as `cleared`
 * (owner decision #11, 30 Nov 2026: the note is lifted council by council once all of that
 * council's rounds pass).
 * @param {unknown} slug  the election's body
 * @param {unknown} date  the election's date (YYYY-MM-DD)
 */
export function electionUnderReview(slug, date) {
  const body = String(slug ?? '');
  const span = /** @type {{ underReview?: { from: string, to: string, cleared?: Array<{ body: string }> } } | null} */ (firstGroup(electionGroups.electionsHome.groups, body))?.underReview;
  const d = String(date ?? '').slice(0, 10);
  if (!span || (span.cleared || []).some((c) => c.body === body)) return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= span.from && d <= span.to;
}

/** The groups of a person's or party's election history, in display order. @type {readonly string[]} */
export const ENTITY_HISTORY_ORDER = Object.freeze([...electionGroups.entityHistory.order]);

/**
 * The election-history group of an election type (the map app's electionTypeFromEntityKey).
 * @param {unknown} electionType
 * @returns {string}
 */
export function entityHistoryGroup(electionType) {
  return groupLabel(electionGroups.entityHistory, electionType);
}

/**
 * The keys of the elections a body's page lists though they are filed under another body (the
 * registry's groups.alsoListed): the 1918 election, filed under the Dáil, on the House of Commons'.
 * @param {string} slug
 * @returns {string[]}
 */
export function alsoListedUnderBody(slug) {
  return alsoListedUnder(electionGroups.alsoListed, [slug]);
}
