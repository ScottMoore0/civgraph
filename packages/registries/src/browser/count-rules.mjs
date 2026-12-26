// The election-types registry's contest rules, for the browser and Node alike (no imports, so a
// served page can import it from /pkg/): the word for one round of an STV count (countWords, with
// the contests that take their own word: the university seats of the House of Commons 1918-45,
// owner 29 Nov 2026), and the contests shown on their own pages only (pagesOnly: the Seanad's
// vocational panels, owner O7, 29 Nov 2026). packages/registries/src/election-types.mjs
// re-exports these for the registry's Node readers; election-type-names.mjs applies them to the
// browser slice.

/** The word for one round of an STV count: 'stage' (Northern Ireland) or 'count' (Ireland). @typedef {'stage' | 'count'} CountWord */

/** A contest name for matching: lower case, no accents, letters and digits only. @param {unknown} name */
export const contestNameKey = (name) => String(name ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * The word a contest names for itself (countWords.contests), or null when its body's word stands.
 * @param {{ bodies: readonly string[], count?: readonly string[], stage?: readonly string[] } | undefined} rule
 * @param {unknown} bodySlug @param {unknown} contestName
 * @returns {CountWord | null}
 */
export function contestCountWordOf(rule, bodySlug, contestName) {
  if (!rule || !contestName || !rule.bodies.includes(String(bodySlug ?? ''))) return null;
  const key = contestNameKey(contestName);
  if ((rule.count || []).some((n) => contestNameKey(n) === key)) return 'count';
  if ((rule.stage || []).some((n) => contestNameKey(n) === key)) return 'stage';
  return null;
}

/**
 * The word a body's count sheets use for one round of an STV count (countWords): a contest's own
 * word where countWords.contests names it, else 'count' for a body listed under count, else the
 * default ('stage' when the registry has no countWords).
 * @param {{ countWords?: { default: string, count: readonly string[], contests?: { bodies: readonly string[], count?: readonly string[], stage?: readonly string[] } } }} registry
 *   the registry, or its browser slice
 * @param {unknown} bodySlug  an election bundle's bodySlug
 * @param {unknown} [contestName]  the contest's name (its constituency)
 * @returns {CountWord}
 */
export function countWordOf(registry, bodySlug, contestName) {
  const words = registry.countWords;
  if (!words) return 'stage';
  const own = contestCountWordOf(words.contests, bodySlug, contestName);
  if (own) return own;
  return words.count.includes(String(bodySlug ?? '')) || words.default === 'count' ? 'count' : 'stage';
}

/**
 * Whether a contest is shown on its own pages only, out of the Elections app's tools (pagesOnly).
 * @param {{ pagesOnly?: { rules: ReadonlyArray<{ body: string, contests: readonly string[] }> } }} registry
 * @param {unknown} bodySlug @param {unknown} contestName
 */
export function isPagesOnlyContest(registry, bodySlug, contestName) {
  const key = contestNameKey(contestName);
  return (registry.pagesOnly?.rules || []).some((rule) => rule.body === String(bodySlug ?? '') && rule.contests.some((n) => contestNameKey(n) === key));
}

/** The bodies with contests out of the tools (pagesOnly). @param {{ pagesOnly?: { rules: ReadonlyArray<{ body: string }> } }} registry */
export const pagesOnlyBodies = (registry) => [...new Set((registry.pagesOnly?.rules || []).map((r) => r.body))];

/**
 * The value of a paper in one contest's figures: the rule's, unless the contest's valid poll shows
 * that its source printed papers. Papers worth 1,000 each add up to whole thousands: the by-election
 * of 2014 (193) and the popular election of 1925 (305,701) are votes, and were shown as thousandths.
 * @param {number} value  the rule's value
 * @param {unknown} validPoll  the contest's valid poll, where the records have one
 * @returns {number}
 */
export function paperValueInFigures(value, validPoll) {
  const valid = Number(validPoll) || 0;
  return value > 1 && valid % value !== 0 ? 1 : value;
}
