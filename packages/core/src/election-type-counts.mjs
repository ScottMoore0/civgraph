/**
 * The elections counted by type, for the site's figures (owner, 13 Dec 2026, w53-display-fixes):
 * general elections, by-elections and recall petitions, each apart. Pure: unit test
 * election-type-counts.test.mjs; read by scripts/build/build-site-stats.mjs, and mirrored in SQL by
 * packages/api/src/queries/stats.js (the same columns, contest_type and kind).
 *
 *   general elections  contestType "election", kind "general": every general election of a body
 *                      (a council's elections included);
 *   by-elections       contestType "election", kind "by-election";
 *   recall petitions   contestType "recall-petition" (North Antrim 2018), though its kind is
 *                      "by-election": a petition is not a poll of candidates.
 *
 * Counted in the total only, in none of the three: referendums and party ballots (contestType
 * "referendum", a party's ballot of its members filed as one) and the 1801 union roll
 * (contestType "union-roll", the members who sat by the Act of Union, no poll). An entry of
 * contestType "election" with any other kind is an error, not a guess.
 *
 * The entries are whatever the caller counts as one election: each election file, or (after the
 * council rounds, w53-council-rounds) the elections as listed, a calendar year's pre-1973 council
 * polls one round. Each needs only its kind and contestType.
 */

/** @typedef {{ kind?: unknown, contestType?: unknown, key?: unknown }} ElectionHead */
/**
 * @typedef {object} ElectionTypeCounts
 * @property {number} total            every entry
 * @property {number} generalElections
 * @property {number} byElections
 * @property {number} recallPetitions
 * @property {Record<string, number>} others  the rest by contestType (referendum, union-roll)
 */

/**
 * @param {Iterable<ElectionHead>} entries
 * @returns {ElectionTypeCounts}
 */
export function electionTypeCounts(entries) {
  /** @type {ElectionTypeCounts} */
  const counts = { total: 0, generalElections: 0, byElections: 0, recallPetitions: 0, others: {} };
  for (const entry of entries) {
    counts.total += 1;
    const contestType = String(entry.contestType ?? '');
    const kind = String(entry.kind ?? '');
    if (contestType === 'recall-petition') counts.recallPetitions += 1;
    else if (contestType === 'election') {
      if (kind === 'general') counts.generalElections += 1;
      else if (kind === 'by-election') counts.byElections += 1;
      else throw new Error(`election ${String(entry.key ?? '?')} has contestType "election" and kind "${kind}": neither general nor by-election`);
    } else {
      const other = contestType || '(none)';
      counts.others[other] = (counts.others[other] || 0) + 1;
    }
  }
  return counts;
}
