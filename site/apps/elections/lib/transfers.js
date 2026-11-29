/**
 * Transfer analysis (Elections benchmark improvement 2, approved 29 Nov 2026): "where each
 * candidate's votes went" from a contest's count sheet, and an election's modelled transfer shares
 * from the STV model's fitted weights (the extracts' transfer table). Pure: no DOM, no fetch.
 * unit test elections-app-improve.test.mjs.
 *
 * From the counts: each count that passed on one candidate's votes (their surplus, or all their
 * votes when excluded) gives where those votes went, by candidate and by party, with the
 * non-transferable papers; a non-transferable figure worked out from the totals (the source does
 * not print it) is marked derived. A count that passed on several candidates' votes together
 * gives each candidate's gain, not whose votes it came from, so it is listed as pooled.
 */

/** The words of the transfer parts (each a line of data/i18n/strings/elections.txt). */
export const TRANSFER_TEXT = Object.freeze({
  wentHeading: 'Where each candidate\'s votes went',
  wentLead: 'Each count that passed on one candidate\'s votes: who received them, and the share of the votes passed on.',
  wentNone: 'No count of this contest passed on one candidate\'s votes alone, so no candidate\'s transfers can be followed.',
  surplus: '{name}\'s surplus of {n} votes, at {count}',
  exclusion: '{name}\'s {n} votes on exclusion, at {count}',
  pooled: '{names}: passed on together at {count}, so where each one\'s votes went is not known.',
  byParty: 'By party',
  derived: 'worked out from the totals',
  nonTransferable: 'Non-transferable',
  modelHeading: 'Transfers between parties, as modelled',
  modelLead: 'The transfer model\'s estimate of how each party\'s votes would split if every party were still in the count: fitted to this election\'s counts and drawn towards the body\'s other elections (derived, not counted). The table above is what the counts show.',
  modelNone: 'The transfer model has no weights for this election.',
  modelCaption: 'Modelled transfers between parties: each row a party\'s votes, the share each party (or no one) would receive.',
  from: 'From',
  candidate: 'Candidate',
  party: 'Party',
  votes: 'Votes',
  share: 'Share',
  ownParty: 'Own party',
  notTransferred: 'Not transferred',
});

/**
 * @typedef {import('./stv.js').CountEvent} CountEvent
 * @typedef {{ name: string, party: string, colour: string, amount: number, share: number }} Recipient
 * @typedef {{ party: string, colour: string, amount: number, share: number }} PartyRecipient
 * @typedef {{ stage: number, kind: 'surplus' | 'exclusion', donor: { name: string, party: string, colour: string }, distributed: number,
 *   to: Recipient[], parties: PartyRecipient[], nonTransferable: number, ntShare: number, ntDerived: boolean }} VotesWent
 * @typedef {{ stage: number, donors: string[] }} Pooled
 */

const round2 = (/** @type {number} */ v) => Math.round(v * 100) / 100;
const pct = (/** @type {number} */ v, /** @type {number} */ of) => (of > 0 ? (100 * v) / of : 0);

/**
 * Where each single donor's votes went, count by count; pooled counts listed apart.
 * @param {CountEvent[]} events  lib/stv.js countEvents
 * @returns {{ went: VotesWent[], pooled: Pooled[] }}
 */
export function votesWent(events) {
  /** @type {VotesWent[]} */
  const went = [];
  /** @type {Pooled[]} */
  const pooled = [];
  for (const ev of events) {
    if (ev.index === 0) continue;
    const from = [...ev.surpluses, ...ev.exclusions, ...ev.unknown];
    if (!from.length) continue;
    if (from.length > 1 || ev.unknown.length) { pooled.push({ stage: ev.stage, donors: from.map((m) => m.name) }); continue; }
    const donor = /** @type {(typeof from)[number]} */ (from[0]);
    // The votes passed on: what the donor lost, or (when the sheet does not say) what was received.
    const distributed = donor.amount > 0 ? donor.amount : ev.distributed;
    const nt = Math.max(0, ev.nonTransferable || 0);
    const to = ev.gains.map((g) => ({ name: g.name, party: g.party, colour: g.colour, amount: round2(g.amount), share: pct(g.amount, distributed) }));
    /** @type {Map<string, PartyRecipient>} */
    const byParty = new Map();
    for (const g of to) {
      const p = byParty.get(g.party) || { party: g.party, colour: g.colour, amount: 0, share: 0 };
      p.amount = round2(p.amount + g.amount);
      p.share = pct(p.amount, distributed);
      byParty.set(g.party, p);
    }
    went.push({
      stage: ev.stage,
      kind: ev.surpluses.length ? 'surplus' : 'exclusion',
      donor: { name: donor.name, party: donor.party, colour: donor.colour },
      distributed: round2(distributed),
      to,
      parties: [...byParty.values()].sort((a, b) => b.amount - a.amount),
      nonTransferable: round2(nt),
      ntShare: pct(nt, distributed),
      ntDerived: nt > 0 && !ev.ntRecorded,
    });
  }
  return { went, pooled };
}

/**
 * The model's weights for one election as shares a row: each donor party's weight for each
 * recipient (its own party, every other party, not transferred) over the sum of that row. The
 * weights are a choice model's (packages/core/src/stv-model.mjs): a share is what the party's
 * votes would give if every party were still in the count, which no real count is.
 * @param {Record<string, Record<string, number>> | null | undefined} weights  table.elections[key]
 * @param {{ same: string, none: string, pooled: string }} keys  the model's SAME, NOT_TRANSFERRED and ANY_DONOR keys
 * @returns {{ donors: string[], recipients: string[], rows: Array<{ donor: string, shares: Map<string, number> }> }}
 */
export function modelShares(weights, keys) {
  if (!weights) return { donors: [], recipients: [], rows: [] };
  const donors = Object.keys(weights).filter((d) => d !== keys.pooled).sort();
  const recipients = new Set();
  const rows = donors.map((donor) => {
    const w = /** @type {Record<string, number>} */ (weights[donor]);
    const total = Object.values(w).reduce((s, v) => s + v, 0);
    /** @type {Map<string, number>} */
    const shares = new Map();
    for (const [k, v] of Object.entries(w)) {
      // The donor's own party is named as itself, so the table reads as party to party.
      const key = k === keys.same ? donor : k;
      shares.set(key, (shares.get(key) || 0) + pct(v, total));
      if (key !== keys.none) recipients.add(key);
    }
    return { donor, shares };
  });
  const order = [...recipients].sort((a, b) => (donors.includes(a) ? 0 : 1) - (donors.includes(b) ? 0 : 1) || a.localeCompare(b));
  return { donors, recipients: order, rows };
}
