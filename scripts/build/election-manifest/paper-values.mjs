// Stage: an election's totals in ballot papers, where a count's printed figures give a paper more
// than one vote (the Seanad panels, 1,000 a paper: data/registries/election-types.json paperValues).
import { paperValueOf } from '@civgraph/registries/election-types.mjs';

/** @typedef {import('./types.mjs').ContestResult} ContestResult */
/** @typedef {Parameters<typeof paperValueOf>[0]} Registry */

/**
 * The results with each weighted contest's votes as papers, for an election's totals only (a
 * contest keeps its printed figures). `mixed`: weighted contests beside others, which is the
 * Seanad, its panels elected by members of the Oireachtas and councils and its university seats by
 * graduates. Their votes must not be added up as one electorate's, so no party share is given
 * ("Valid votes 4,548,357" at the Seanad of 2016, benchmark of 6 Dec 2026, bug 2). Null where no
 * contest is weighted.
 * @param {ContestResult[]} results @param {string} body @param {Registry} registry
 * @returns {{ results: ContestResult[], mixed: boolean, validPoll: number } | null}
 */
export function resultsInPapers(results, body, registry) {
  const values = results.map((r) => paperValueOf(registry, { body, votingSystem: r['votingSystem'], contest: r.constituency, validPoll: r.validPoll }));
  if (!values.some((v) => v > 1)) return null;
  const scaled = results.map((r, i) => {
    const value = values[i] ?? 1;
    if (value === 1) return r;
    const papers = (/** @type {unknown} */ v) => (Number(v) > 0 ? Number(v) / value : 0);
    return {
      ...r,
      validPoll: papers(r.validPoll),
      candidates: (r.candidates || []).map((c) => ({ ...c, firstPrefs: c.firstPrefs === null || c.firstPrefs === undefined ? null : papers(c.firstPrefs) })),
    };
  });
  return {
    results: scaled,
    mixed: values.some((v) => v === 1),
    validPoll: scaled.reduce((s, r) => s + (Number(r.validPoll) || (r.candidates || []).reduce((n, c) => n + (Number(c.firstPrefs) || 0), 0)), 0),
  };
}
