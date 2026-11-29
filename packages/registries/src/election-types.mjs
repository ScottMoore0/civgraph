/**
 * The election-types registry (data/registries/election-types.json, REG-2): the voting systems and
 * the kinds of election, with the words the site shows for them. Pure: the views take the loaded
 * value, so the browser slice (packages/registries/src/browser/election-types.json) is computed by
 * the same functions.
 */

/** @typedef {import('@civgraph/types').ElectionTypesRegistry} ElectionTypesRegistry */

/**
 * The voting system ids, in registry order.
 * @param {ElectionTypesRegistry} registry
 * @returns {string[]}
 */
export function votingSystemIds(registry) {
  return Object.keys(registry.votingSystems);
}

/**
 * The kinds of election (general, by-election), in registry order.
 * @param {ElectionTypesRegistry} registry
 * @returns {string[]}
 */
export function electionKindIds(registry) {
  return Object.keys(registry.electionKinds);
}

/**
 * The kind a poll of a contest type other than an election is listed under: the kind whose
 * contestTypes names it (a recall petition is listed with the by-elections); null when no kind
 * names it (a referendum, and an election, whose kind is its own: general or by-election).
 * @param {ElectionTypesRegistry} registry
 * @param {unknown} contestType  the poll's contestType ('referendum', 'recall-petition')
 * @returns {string | null}
 */
export function kindOfContestType(registry, contestType) {
  const type = String(contestType ?? '');
  return Object.entries(registry.electionKinds).find(([, kind]) => kind.contestTypes?.includes(type))?.[0] ?? null;
}

/**
 * Every contest type other than an election that some kind lists (the recall petition, the
 * Union's roll of members), in registry order: the contest types a bundle may carry besides
 * 'election' and 'referendum'.
 * @param {ElectionTypesRegistry} registry
 * @returns {string[]}
 */
export function kindContestTypes(registry) {
  return Object.values(registry.electionKinds).flatMap((kind) => kind.contestTypes || []);
}

/**
 * Errors the schema cannot state: a contest type two kinds both name (ids are unique as object keys).
 * @param {ElectionTypesRegistry} registry
 * @returns {string[]}
 */
export function checkElectionTypes(registry) {
  /** @type {string[]} */
  const errors = [];
  const seen = new Map();
  for (const [id, kind] of Object.entries(registry.electionKinds)) {
    for (const type of kind.contestTypes || []) {
      if (seen.has(type)) errors.push(`electionKinds: ${type} is listed under ${seen.get(type)} and ${id}`);
      seen.set(type, id);
    }
  }
  return errors;
}

/** The word for one round of an STV count: 'stage' (Northern Ireland) or 'count' (Ireland). @typedef {'stage' | 'count'} CountWord */

/** A contest name for matching: lower case, no accents, letters and digits only. @param {unknown} name */
export const contestNameKey = (name) => String(name ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * The word a contest names for itself (countWords.contests: the university seats of the House of
 * Commons 1918-45), or null when its own body's word stands.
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
 * Whether a contest is shown on its own pages only, out of the Elections app's tools (pagesOnly:
 * the Seanad's vocational panels, owner O7, 29 Nov 2026).
 * @param {{ pagesOnly?: { rules: ReadonlyArray<{ body: string, contests: readonly string[] }> } }} registry
 * @param {unknown} bodySlug @param {unknown} contestName
 */
export function isPagesOnlyContest(registry, bodySlug, contestName) {
  const key = contestNameKey(contestName);
  return (registry.pagesOnly?.rules || []).some((rule) => rule.body === String(bodySlug ?? '') && rule.contests.some((n) => contestNameKey(n) === key));
}

/** The bodies with contests out of the tools (pagesOnly). @param {{ pagesOnly?: { rules: ReadonlyArray<{ body: string }> } }} registry */
export const pagesOnlyBodies = (registry) => [...new Set((registry.pagesOnly?.rules || []).map((r) => r.body))];

/** A contest a count rule is matched against. @typedef {{ body?: unknown, votingSystem?: unknown, contest?: unknown }} CountContest */
/** @typedef {'ni' | 'irish' | 'seanad-panels'} NonTransferableNote */

/**
 * The first rule whose fields all match a contest (body, voting system and the body's count word).
 * @template {{ body?: string, votingSystem?: string, word?: string }} R
 * @param {readonly R[] | undefined} rules @param {CountContest} contest @param {CountWord} word
 * @returns {R | null}
 */
export function matchCountRule(rules, contest, word) {
  return (rules || []).find((rule) => (!rule.body || rule.body === String(contest.body ?? ''))
    && (!rule.votingSystem || rule.votingSystem === String(contest.votingSystem ?? ''))
    && (!rule.word || rule.word === word)) || null;
}

/**
 * The note a contest's non-transferable row carries (nonTransferableNotes), or null.
 * @param {Pick<ElectionTypesRegistry, 'countWords' | 'nonTransferableNotes'>} registry @param {CountContest} contest
 * @returns {NonTransferableNote | null}
 */
export function nonTransferableNoteOf(registry, contest) {
  return /** @type {NonTransferableNote | null} */ (matchCountRule(registry.nonTransferableNotes?.rules, contest, countWordOf(registry, contest.body, contest.contest))?.note ?? null);
}

/**
 * The value of one ballot paper in a contest's printed count figures (paperValues): 1 unless a
 * rule says otherwise (the Seanad panels, 1,000).
 * @param {Pick<ElectionTypesRegistry, 'countWords' | 'paperValues'>} registry @param {CountContest} contest
 * @returns {number}
 */
export function paperValueOf(registry, contest) {
  return matchCountRule(registry.paperValues?.rules, contest, countWordOf(registry, contest.body, contest.contest))?.value ?? 1;
}

/**
 * The browser's slice: each voting system's name (where it has one), each kind's list label, the
 * voting systems whose count transfers votes (the swingometer's caveat beside its seat estimate),
 * the count word by body (countWords: the default and the bodies that say count), and the rules
 * for the non-transferable row's note and the value of a paper (nonTransferableNotes, paperValues).
 * @param {ElectionTypesRegistry} registry
 * @returns {{ votingSystemNames: Record<string, string>, electionKindLabels: Record<string, string>, votingSystemsWithTransfers: string[], countWords: { default: CountWord, count: string[], contests?: { bodies: string[], count: string[], stage: string[] } }, nonTransferableNotes: Array<{ body?: string, votingSystem?: string, word?: string, note: string }>, paperValues: Array<{ body?: string, votingSystem?: string, value: number }>, pagesOnly: { rules: Array<{ body: string, contests: string[] }> } }}
 */
export function browserElectionTypes(registry) {
  return {
    votingSystemNames: Object.fromEntries(Object.entries(registry.votingSystems).filter(([, system]) => system.name).map(([id, system]) => [id, /** @type {string} */ (system.name)])),
    electionKindLabels: Object.fromEntries(Object.entries(registry.electionKinds).map(([id, kind]) => [id, kind.listLabel])),
    votingSystemsWithTransfers: Object.entries(registry.votingSystems).filter(([, system]) => system.transfers === true).map(([id]) => id),
    countWords: { default: registry.countWords?.default ?? 'stage', count: [...(registry.countWords?.count ?? [])], ...(registry.countWords?.contests ? { contests: { bodies: [...registry.countWords.contests.bodies], count: [...(registry.countWords.contests.count ?? [])], stage: [...(registry.countWords.contests.stage ?? [])] } } : {}) },
    nonTransferableNotes: (registry.nonTransferableNotes?.rules ?? []).map((rule) => ({ ...rule })),
    paperValues: (registry.paperValues?.rules ?? []).map((rule) => ({ ...rule })),
    pagesOnly: { rules: (registry.pagesOnly?.rules ?? []).map((rule) => ({ body: rule.body, contests: [...rule.contests] })) },
  };
}
