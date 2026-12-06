/**
 * One election's candidacies as the swingometer, notional results and the polls page use them, from
 * the election's bundle (lib/api.js electionBundle): a row per candidacy with its contest, merged
 * party, first preferences and seat. The pivot extracts hold the same rows, but reading them takes
 * DuckDB, about 7 MB; these tools need one election, a few hundred KB at most (w47-elections-ux,
 * 6 Dec 2026). The rules are the extracts' own (scripts/build/elections-app/model.mjs partyOf,
 * votesOf, extractRow), so both give the same seats and shares.
 * Pure: unit test elections-app-ux.test.mjs.
 */
import { NO_PARTY_RECORDED } from '../../../pkg/core/src/election-domain.mjs';
import { pagesOnlyContest } from '../../../pkg/registries/src/browser/election-type-names.mjs';
import { candidateReturnWithoutPoll } from '../../../pkg/core/src/unopposed.mjs';
import { NO_PARTY_IDS } from './most-seats.js';

/**
 * @typedef {{ area: string, party: string, party_id: string | null, candidate: string, votes: number, seats: number }} CandidacyRow
 * @typedef {{ bodySlug?: string | undefined, results?: ReadonlyArray<object> | undefined }} CandidacyBundle
 */

/**
 * Every candidacy of an election, contest by contest. Contests shown on their own pages only (the
 * Seanad's vocational panels, owner O7) are left out, as the extracts leave them out.
 * @param {CandidacyBundle} bundle
 * @returns {CandidacyRow[]}
 */
export function candidacyRows(bundle) {
  return (bundle.results || []).flatMap((result) => {
    const r = /** @type {Record<string, unknown>} */ (result);
    const area = String(r['constituency'] || '');
    if (pagesOnlyContest(String(bundle.bodySlug || ''), area)) return [];
    return /** @type {Array<Record<string, unknown>>} */ (Array.isArray(r['candidates']) ? r['candidates'] : []).map((c) => {
      const label = String(c['party'] || '').trim();
      const id = c['partyId'] ? String(c['partyId']) : null;
      const none = id ? NO_PARTY_IDS.includes(id) : !label;
      return {
        area,
        party: none ? NO_PARTY_RECORDED : String((id && c['partyName']) || label || id),
        party_id: none ? null : id,
        candidate: String(c['displayName'] || c['name'] || ''),
        votes: Number(c['firstPrefs']) || 0,
        seats: c['elected'] === true || c['elected'] === 1 || candidateReturnWithoutPoll(c) === 'unopposed' ? 1 : 0,
      };
    });
  });
}

/**
 * Seats, votes and candidacies by party, most seats first.
 * @param {readonly CandidacyRow[]} rows
 * @returns {Array<{ party: string, partyId: string | undefined, seats: number, votes: number, share: number, stood: number }>}
 */
export function partyTotals(rows) {
  /** @type {Map<string, { party: string, partyId: string | undefined, seats: number, votes: number, share: number, stood: number }>} */
  const by = new Map();
  for (const r of rows) {
    const p = by.get(r.party) || { party: r.party, partyId: r.party_id || undefined, seats: 0, votes: 0, share: 0, stood: 0 };
    by.set(r.party, { ...p, seats: p.seats + r.seats, votes: p.votes + r.votes, stood: p.stood + 1 });
  }
  const all = rows.reduce((s, r) => s + r.votes, 0);
  return [...by.values()].map((p) => ({ ...p, share: all ? (100 * p.votes) / all : 0 })).sort((a, b) => b.seats - a.seats || b.votes - a.votes);
}
