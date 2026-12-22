/**
 * The records page (Elections benchmark improvement 10, approved 29 Nov 2026): the lists of the
 * extracts' records table (scripts/build/elections-app/story-model.mjs recordsTables), each with
 * its heading, what its figure is, and how to write the figure. Pure.
 * unit test elections-app-improve.test.mjs.
 */

/** The words of the records page (each a line of data/i18n/strings/elections.txt). */
export const RECORDS_TEXT = Object.freeze({
  title: 'Closest results and records',
  lead: 'Records across every election Civgraph holds, worked out from the results on file. Each figure links to its contest, whose page lists all its sources; the first source is named beside it.',
  underReview: 'Rounds of Northern Ireland\'s councils still under review (1921-1967) are left out; rounds that have passed review are included.',
  none: 'The records are read from the app\'s data files, which are not available here.',
  rank: 'Rank',
  contest: 'Contest',
  election: 'Election',
  figure: 'Figure',
  source: 'First source',
  person: 'Person',
  years: 'Years',
  wins: 'Elections won',
  span: 'First and last won',
  bodies: 'Bodies',
  closestLastSeats: 'Closest last seats',
  closestLastSeatsAbout: 'Single transferable vote: the last member elected against the best-placed candidate not elected, both still in the count at its final count (votes).',
  narrowestMajorities: 'Narrowest majorities',
  narrowestMajoritiesAbout: 'One seat, decided by the most votes: the winner\'s majority over the runner-up (votes).',
  largestQuotas: 'Largest quotas',
  largestQuotasAbout: 'Single transferable vote, two seats or more: the quota (votes).',
  smallestQuotas: 'Smallest quotas',
  smallestQuotasAbout: 'Single transferable vote, two seats or more: the quota (votes).',
  mostCounts: 'Most counts',
  mostCountsAbout: 'Single transferable vote: the number of counts (or stages) on record.',
  mostCandidates: 'Most candidates',
  mostCandidatesAbout: 'The number of candidates in one contest.',
  highestTurnout: 'Highest turnout',
  highestTurnoutAbout: 'The turnout of one contest (%), as recorded or worked out.',
  lowestTurnout: 'Lowest turnout',
  lowestTurnoutAbout: 'The turnout of one contest (%), as recorded or worked out.',
  longestCareers: 'Longest careers',
  longestCareersAbout: 'Parliaments, assemblies and offices: the years from a person\'s first election won to their last (bye-elections included).',
});

/**
 * The contest lists in page order: each list's key in the table, its heading and note keys, and
 * how its figure is written ('votes', 'count', 'pct').
 * @type {ReadonlyArray<{ key: 'closestLastSeats' | 'narrowestMajorities' | 'largestQuotas' | 'smallestQuotas' | 'mostCounts' | 'mostCandidates' | 'highestTurnout' | 'lowestTurnout', unit: 'votes' | 'count' | 'pct' }>}
 */
export const RECORD_LISTS = Object.freeze([
  { key: 'closestLastSeats', unit: 'votes' },
  { key: 'narrowestMajorities', unit: 'votes' },
  { key: 'largestQuotas', unit: 'votes' },
  { key: 'smallestQuotas', unit: 'votes' },
  { key: 'mostCounts', unit: 'count' },
  { key: 'mostCandidates', unit: 'count' },
  { key: 'highestTurnout', unit: 'pct' },
  { key: 'lowestTurnout', unit: 'pct' },
]);

/**
 * Ranks with ties: equal figures share the rank of the first of them ("1, 1, 3").
 * @param {Array<{ value: number }>} rows
 * @returns {number[]}
 */
export function ranks(rows) {
  /** @type {number[]} */
  const out = [];
  rows.forEach((r, i) => { out.push(i > 0 && r.value === rows[i - 1]?.value ? /** @type {number} */ (out[i - 1]) : i + 1); });
  return out;
}
