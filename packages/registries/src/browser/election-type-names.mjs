// The election-types slice's words as named exports, for the served pages that import it from /pkg/
// (site/apps/elections/lib/format.js, site/browse/list-render.js): a page reaches a package module through a
// site/pkg/ shim, which is `export *` and so carries no default export (tests/unit/served-pkg.test.mjs).
import electionTypes from './election-types.mjs';
import { countWordOf, isPagesOnlyContest, pagesOnlyBodies, paperValueInFigures } from './count-rules.mjs';

/** Voting system id -> the system in words (the Elections app's systemName). @type {Readonly<Record<string, string>>} */
export const votingSystemNames = electionTypes.votingSystemNames;
/**
 * A voting system in a reader's words; blank for one the registry does not name. Never the code:
 * the Seanad's by-elections of 1923-29 read "repeated-ballot" on the live site (29 Dec 2026).
 * Every page that names a system takes it from here (tests/unit/voting-system-words.test.mjs).
 * @param {unknown} id @returns {string}
 */
export const votingSystemWords = (id) => (Object.hasOwn(votingSystemNames, String(id)) ? votingSystemNames[String(id)] || '' : '');
/** Kind of election -> its list label (Browse's Type filter). @type {Readonly<Record<string, string>>} */
export const electionKindLabels = electionTypes.electionKindLabels;
/** The voting systems whose count transfers votes (the registry's `transfers`): a seat estimate from first preferences leaves the transfers out. @type {readonly string[]} */
export const votingSystemsWithTransfers = electionTypes.votingSystemsWithTransfers;
/** The count word by body (the registry's countWords): the default and the bodies that say count. @type {Readonly<{ default: string, count: readonly string[] }>} */
export const countWords = electionTypes.countWords;

/**
 * The word a body's STV count sheets use for one round of the count: 'count' (Ireland) or 'stage'
 * (Northern Ireland), from the registry's countWords (packages/registries/src/election-types.mjs
 * countWordOf): a contest the registry names (the university seats of the House of Commons
 * 1918-45) takes its own word.
 * @param {unknown} bodySlug  an election's bodySlug
 * @param {unknown} [contestName]  the contest's name (its constituency)
 * @returns {'stage' | 'count'}
 */
export function countWordFor(bodySlug, contestName) {
  return countWordOf(electionTypes, bodySlug, contestName);
}

/** A contest's record name -> how the Elections app writes it, with its hyphen or accent (contestNames). @type {Readonly<Record<string, string>>} */
export const contestNames = electionTypes.contestNames;

/** @typedef {{ bodySlug?: unknown, votingSystem?: unknown, contest?: unknown, validPoll?: unknown }} CountContest */

/**
 * The first rule whose fields all match a contest (its body, voting system and count word): the
 * browser half of packages/registries/src/election-types.mjs matchCountRule.
 * @template {{ body?: string, votingSystem?: string, word?: string }} R
 * @param {readonly R[]} rules @param {CountContest} contest
 * @returns {R | null}
 */
function firstRule(rules, contest) {
  const word = countWordFor(contest.bodySlug, contest.contest);
  return rules.find((rule) => (!rule.body || rule.body === String(contest.bodySlug ?? ''))
    && (!rule.votingSystem || rule.votingSystem === String(contest.votingSystem ?? ''))
    && (!rule.word || rule.word === word)) || null;
}

/**
 * Which note a contest's non-transferable row carries ('ni', 'irish' or 'seanad-panels'), from
 * the registry's nonTransferableNotes; null when no rule matches.
 * @param {CountContest} contest
 * @returns {string | null}
 */
export function nonTransferableNoteFor(contest) {
  return firstRule(electionTypes.nonTransferableNotes, contest)?.note ?? null;
}

/**
 * The value of one ballot paper in a contest's printed count figures (the registry's
 * paperValues): 1,000 for a Seanad panel, else 1. With the contest's valid poll, that of its own
 * figures (paperValueInFigures).
 * @param {CountContest} contest
 * @returns {number}
 */
export function paperValueFor(contest) {
  return paperValueInFigures(firstRule(electionTypes.paperValues, contest)?.value ?? 1, contest.validPoll);
}

/**
 * Whether a contest is shown on its own pages only, out of the Elections app's tools (the
 * registry's pagesOnly: the Seanad's vocational panels, owner O7, 29 Nov 2026).
 * @param {unknown} bodySlug @param {unknown} contestName
 */
export const pagesOnlyContest = (bodySlug, contestName) => isPagesOnlyContest(electionTypes, bodySlug, contestName);

/** The bodies that have contests out of the tools. @type {readonly string[]} */
export const bodiesWithPagesOnlyContests = pagesOnlyBodies(electionTypes);
