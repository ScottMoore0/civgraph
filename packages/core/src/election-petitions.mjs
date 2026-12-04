/**
 * Election petition outcomes as dated facts on a contest (owner decision #6, 30 Nov 2026:
 * "Westminster petitions as dated facts").
 *
 * The facts are data/elections/westminster-petitions.json: one entry per outcome, keyed by the
 * file of the contest petitioned against, read on Walker's printed pages (the History of
 * Parliament's constituency pages give the date where Walker prints none, 1801-1832). The
 * election manifest attaches each contest's entries to its result as `petitions` and as a
 * "Petition" line of its contestNotes; this module holds the vocabulary, the check of an entry
 * and the line's wording, built from the entry's fields only (no text is copied from a source).
 */
import { dateText } from './format.js';

/**
 * What a petition achieved:
 *   unseated-and-seated       members unseated and others declared elected in their place
 *   unseated-new-writ         members unseated and a new writ issued (a by-election followed)
 *   void-new-writ             the election declared void and a new writ issued
 *   void-writ-suspended       the election declared void and the writ suspended
 *   void-disfranchised        the election declared void and the constituency disfranchised
 *   poll-amended-same-member  the poll amended, the member returned keeping the seat
 *   declared-ineligible       the member returned declared ineligible on petition
 * @typedef {'unseated-and-seated' | 'unseated-new-writ' | 'void-new-writ' | 'void-writ-suspended' | 'void-disfranchised' | 'poll-amended-same-member' | 'declared-ineligible'} PetitionOutcome
 */
export const PETITION_OUTCOMES = Object.freeze(/** @type {PetitionOutcome[]} */ ([
  'unseated-and-seated', 'unseated-new-writ', 'void-new-writ', 'void-writ-suspended', 'void-disfranchised',
  'poll-amended-same-member', 'declared-ineligible',
]));

/**
 * @typedef {object} PetitionCitation
 * @property {string} kind
 * @property {string} title
 * @property {string} [publisher]
 * @property {string} [page]
 * @property {string} [url]
 * @property {string} [citation]
 */

/**
 * @typedef {object} Petition
 * @property {string} contest  the contest file petitioned against, under data/elections-source/data/elections/
 * @property {PetitionOutcome} outcome
 * @property {string[]} unseated  surnames as Walker prints them
 * @property {string[]} seated
 * @property {string} [pollAmended]  the amended figures as printed
 * @property {string | null} date  the date of the outcome (ISO day, year-month or year), or null
 * @property {'day' | 'month' | 'year' | null} datePrecision
 * @property {'walker' | 'hop'} [dateSource]
 * @property {string} [followingByElection]  the by-election the outcome caused (contest file)
 * @property {PetitionCitation[]} citations
 */

const PRECISION_LENGTH = { day: 10, month: 7, year: 4 };

/**
 * What is wrong with one entry, as lines (none when it is sound).
 * @param {Petition} p
 * @param {(file: string) => boolean} [contestExists]  whether a contest file exists
 * @returns {string[]}
 */
export function petitionErrors(p, contestExists = () => true) {
  /** @type {string[]} */
  const out = [];
  const at = String(p?.contest || '(no contest)');
  const electionDate = /** @type {string} */ (at.split('/')[1] ?? '');
  if (!/^[a-z0-9-]+\/\d{4}-\d{2}-\d{2}\/[a-z0-9-]+\.json$/.test(at)) out.push(`${at}: contest is not a contest file path`);
  else if (!contestExists(at)) out.push(`${at}: no such contest file`);
  if (!PETITION_OUTCOMES.includes(p?.outcome)) out.push(`${at}: unknown outcome ${p?.outcome}`);
  if (!Array.isArray(p?.unseated) || !Array.isArray(p?.seated)) out.push(`${at}: unseated and seated must be lists`);
  if (p?.outcome === 'unseated-and-seated' && (!p.unseated?.length || !p.seated?.length)) out.push(`${at}: unseated-and-seated names nobody`);
  if (p?.date === null || p?.date === undefined) {
    if (p?.datePrecision) out.push(`${at}: a precision with no date`);
  } else {
    const want = PRECISION_LENGTH[/** @type {'day' | 'month' | 'year'} */ (p.datePrecision)];
    if (!want || String(p.date).length !== want || !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(String(p.date))) out.push(`${at}: date ${p.date} does not carry precision ${p.datePrecision}`);
    if (p.dateSource !== 'walker' && p.dateSource !== 'hop') out.push(`${at}: a date with no source`);
    if (String(p.date) < electionDate.slice(0, String(p.date).length)) out.push(`${at}: the outcome predates the election`);
  }
  if (p?.followingByElection) {
    if (!contestExists(p.followingByElection)) out.push(`${at}: no such following by-election ${p.followingByElection}`);
    else if (String(p.followingByElection.split('/')[1] ?? '') <= electionDate) out.push(`${at}: the following by-election is not later`);
  }
  if (!Array.isArray(p?.citations) || !p.citations.some((c) => c.kind === 'book' && c.page)) out.push(`${at}: no Walker page cited`);
  return out;
}

/** @param {string[]} names */
const both = (names) => (names.length > 2 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names.join(' and '));

/**
 * The words of one outcome, from its fields: "Somers unseated and Wynne declared elected; poll
 * amended: Wynne 148; Somers 147, 2 May 1833".
 * @param {Petition} p
 * @returns {string}
 */
export function petitionText(p) {
  const unseated = both(p.unseated || []);
  const seated = both(p.seated || []);
  /** @type {Record<PetitionOutcome, string>} */
  const head = {
    'unseated-and-seated': `${unseated} unseated and ${seated} declared elected`,
    'unseated-new-writ': `${unseated} unseated and a new writ issued`,
    'void-new-writ': `${unseated ? `${unseated}'s election` : 'The election'} declared void and a new writ issued`,
    'void-writ-suspended': 'The election declared void and the writ suspended',
    'void-disfranchised': 'The election declared void and the constituency disfranchised',
    'poll-amended-same-member': 'Poll amended; the member returned kept the seat',
    'declared-ineligible': `${unseated} declared ineligible${seated ? ` and ${seated} declared elected` : ''}`,
  };
  const parts = [head[p.outcome] || p.outcome];
  if (p.pollAmended) parts.push(`poll amended: ${p.pollAmended}`);
  return `${parts.join('; ')}${p.date ? `, ${dateText(p.date)}` : ''}`;
}

/**
 * The cited sources of one outcome, short: "Walker, p. 92; History of Parliament".
 * @param {Petition} p
 * @returns {string}
 */
export function petitionSourceText(p) {
  return (p.citations || []).map((c) => (c.kind === 'book' && c.page ? `Walker, p. ${c.page}` : /History of Parliament/.test(c.title) ? 'History of Parliament' : c.title)).join('; ');
}

/**
 * A contest's contestNotes line for its petitions (one or more outcomes, in date order of the
 * file), or null when it has none.
 * @param {Petition[]} petitions
 * @returns {{ label: string, text: string } | null}
 */
export function petitionNote(petitions) {
  if (!petitions?.length) return null;
  return { label: 'Petition', text: petitions.map((p) => `${petitionText(p)} (${petitionSourceText(p)})`).join('. ') };
}

/**
 * The entries of the facts file by contest file.
 * @param {{ petitions?: Petition[] } | null | undefined} doc
 * @returns {Map<string, Petition[]>}
 */
export function petitionsByContest(doc) {
  /** @type {Map<string, Petition[]>} */
  const out = new Map();
  for (const p of doc?.petitions || []) out.set(p.contest, [...(out.get(p.contest) || []), p]);
  return out;
}
