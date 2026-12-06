/**
 * Seat change (Elections benchmark improvement 1, approved 29 Nov 2026): the ± seats by party, the
 * seats that changed hands contest by contest, a contest's shares against the previous election,
 * and the designation blocks of a body whose members designate (the NI Assembly from 1998).
 *
 * Pure: no DOM, no fetch. The views (views/seat-change.js) only write the HTML. Every comparison
 * is made only where it is fair: the same boundaries (the same boundary map), or a notional result
 * from a held boundary pair, which is labelled an estimate wherever it is shown. For the bodies of
 * the registry's sameNameComparison (the Dáil), constituencies of the same name are also compared
 * across a boundary change, and each place that does says the boundaries changed (6 Dec 2026).
 * unit test elections-app-improve.test.mjs.
 */
import { foldArea, notionalVotes } from './notional.js';

/** The words of the seat-change parts (each a line of data/i18n/strings/elections.txt). */
export const SEAT_CHANGE_TEXT = Object.freeze({
  barTitle: 'Change in seats by party since {previous}',
  barCaption: 'Seats gained and lost by each party since the previous general election.',
  seatsChange: 'Change in seats',
  handsHeading: 'Seats changing hands',
  handsLead: 'Each contest whose seats by party differ from the same contest at {previous}.',
  handsLeadNotional: 'Each contest whose result differs from the notional result of {previous} on the same boundaries (an estimate: the old votes carried onto the new boundaries).',
  handsNone: 'No contest changed hands: every seat went to the same party as at {previous}.',
  handsBoundaries: 'The boundaries changed at this election, and Civgraph holds no notional result for the change, so seats are compared only in total.',
  handsUnknown: 'Civgraph holds no boundary map for one of the two elections, so it cannot say the contests are the same areas: seats are compared only in total.',
  contestUnknown: 'Civgraph holds no boundary map for one of the two elections, so it cannot say this is the same area: no change is given.',
  handsUnmatched: 'Not compared (no contest of the same name before): {names}.',
  gain: '{party} gain from {from}',
  gainNotional: '{party} gain from {from} (notional)',
  gainPlain: '{party} +{n}',
  lossPlain: '{party} −{n}',
  contestHeading: 'Change since the previous election',
  contestLead: 'Each party\'s share of the first preferences here, against the same contest at {previous}.',
  contestLeadVotes: 'Each party\'s share of the vote here, against the same contest at {previous}.',
  contestNotional: 'Against the notional result of {previous} on these boundaries: an estimate, the old votes carried onto the new boundaries by where people live (not an official notional result).',
  contestBoundaries: 'The boundaries changed at this election and Civgraph holds no notional result for the change, so no change is given.',
  otherBody: 'The election before this one, {previous}, was to another body on other boundaries, so seats are not compared one by one.',
  contestNoPrevious: 'This contest was not held under this name at {previous}, so no change is given.',
  contestNoVotes: 'No change is given: one of the two contests has no recorded votes.',
  handsLeadSameName: 'The boundaries changed at this election. Each constituency is compared with the one of the same name at {previous}, which may have covered a different area.',
  handsCompared: '{n} of the {total} constituencies can be compared.',
  handsSeats: '{before} seats, now {now}',
  handsSameSeats: '{now} seats, as before',
  handsNoneSameName: 'In every constituency compared, each party won as many seats as at {previous}.',
  handsGone: 'At {previous} only (no constituency of the same name now): {names}.',
  contestSameName: 'The boundaries changed at this election. This compares {name} with the constituency of the same name at {previous}, which may have covered a different area. The shares are of the first preferences.',
  contestSeatsSame: '{now} seats at both elections.',
  contestSeatsChanged: '{now} seats, where there were {before}.',
  contestSeatsParties: 'Seats won: {changes}.',
  contestSeatsNoChange: 'Each party won as many seats as before.',
  party: 'Party',
  share: 'Share',
  previousShare: 'Before',
  change: '± pts',
  designationHeading: 'Designations',
  designationLead: 'Seats by the designation members take in the Assembly.',
  designationCaption: 'Seats by designation',
  designationNotKnown: 'Not designated by party',
  basis: 'Basis',
});

/**
 * @typedef {{ party: string, seats: number, colour: string, seatChange: number | null, gone?: boolean }} PartyChangeRow
 * @typedef {{ label: string, value: number, colour: string }} ChangeBar
 */

/**
 * The ± bars: every party whose seats changed, largest gain first.
 * @param {PartyChangeRow[]} rows  views/election.js partyRows
 * @returns {ChangeBar[]}
 */
export function seatChangeBars(rows) {
  return rows.filter((r) => r.seatChange !== null && r.seatChange !== 0)
    .map((r) => ({ label: r.party, value: /** @type {number} */ (r.seatChange), colour: r.colour }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

/**
 * @typedef {{ constituency: string, seatsTotal?: number | null, seatsByParty?: Record<string, unknown> | null, winnerParty?: string | null }} SummaryRow
 */

/**
 * A summary row's seats by party label: its seatsByParty, else (one seat) its winner's party.
 * @param {SummaryRow} row
 * @returns {Map<string, number>}
 */
export function contestSeats(row) {
  if (row.seatsByParty && typeof row.seatsByParty === 'object') {
    return new Map(Object.entries(row.seatsByParty).filter(([, n]) => Number(n) > 0).map(([p, n]) => [p, Number(n)]));
  }
  if (row.winnerParty && (Number(row.seatsTotal) || 1) === 1) return new Map([[row.winnerParty, 1]]);
  return new Map();
}

/**
 * @typedef {{ name: string, seats: number, seatsBefore: number, gains: Array<[string, number]>, losses: Array<[string, number]> }} ContestChange
 * @typedef {{ changes: ContestChange[], compared: number, unmatched: string[], gone: string[] }} SeatChanges
 */

/**
 * The contests whose seats by party changed against `previous` (matched by name, the boundary
 * files' fold). `previous` maps a folded name to its seats; by name, as a notional result is.
 * Parties are named as `party` names a label (so both elections' labels fold to one party).
 * @param {SummaryRow[]} current
 * @param {Map<string, Map<string, number>>} previous  folded contest name -> seats by party
 * @param {(label: string) => string} [party]
 * @param {readonly string[]} [names]  the previous election's contest names, for `gone`: those with no contest of the name now
 * @returns {SeatChanges}
 */
export function seatChanges(current, previous, party = (l) => l, names = []) {
  /** @type {ContestChange[]} */
  const changes = [];
  /** @type {string[]} */
  const unmatched = [];
  let compared = 0;
  for (const row of current) {
    const now = byParty(contestSeats(row), party);
    if (!now.size) continue;
    const before = previous.get(foldArea(row.constituency));
    if (!before) { unmatched.push(row.constituency); continue; }
    compared += 1;
    const then = byParty(before, party);
    /** @type {Array<[string, number]>} */
    const gains = [];
    /** @type {Array<[string, number]>} */
    const losses = [];
    for (const p of new Set([...now.keys(), ...then.keys()])) {
      const d = (now.get(p) || 0) - (then.get(p) || 0);
      if (d > 0) gains.push([p, d]);
      else if (d < 0) losses.push([p, -d]);
    }
    if (gains.length || losses.length) {
      gains.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      losses.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      changes.push({ name: row.constituency, seats: seatSum(now), seatsBefore: seatSum(then), gains, losses });
    }
  }
  const held = new Set(current.map((r) => foldArea(r.constituency)));
  return { changes, compared, unmatched, gone: names.filter((n) => !held.has(foldArea(n))) };
}

const seatSum = (/** @type {Map<string, number>} */ m) => [...m.values()].reduce((s, n) => s + n, 0);

/** A contest's winners as the summary row seatChanges reads. @param {string} name @param {ReadonlyArray<{ party: string, elected?: boolean }>} rows @returns {SummaryRow} */
export function wonRow(name, rows) {
  /** @type {Record<string, number>} */
  const seatsByParty = {};
  for (const r of rows) if (r.elected) seatsByParty[r.party] = (seatsByParty[r.party] || 0) + 1;
  return { constituency: name, seatsByParty };
}

/**
 * Whether two general elections on different boundaries are compared constituency by constituency,
 * by name: both to the same body, one the registry lists.
 * @param {{ bodySlug?: string, kind?: string | null | undefined }} now @param {{ bodySlug?: string, kind?: string | null | undefined }} then @param {readonly string[]} bodies
 */
export const comparedByName = (now, then, bodies) => now.bodySlug === then.bodySlug && bodies.includes(String(now.bodySlug)) && now.kind === 'general' && then.kind === 'general';

/** @param {Map<string, number>} seats @param {(label: string) => string} party */
function byParty(seats, party) {
  /** @type {Map<string, number>} */
  const out = new Map();
  for (const [label, n] of seats) out.set(party(label), (out.get(party(label)) || 0) + n);
  return out;
}

/**
 * A previous election's seats by folded contest name, from its summary rows.
 * @param {SummaryRow[]} rows
 */
export function seatsByContest(rows) {
  return new Map(rows.map((r) => [foldArea(r.constituency), contestSeats(r)]));
}

/**
 * The notional winners of a first-past-the-post election carried onto new boundaries: each new
 * area's largest notional vote. Only for one seat a contest (more seats need a count, which a
 * notional vote cannot give without the transfer model).
 * @param {Array<{ area: string, party: string, votes: number }>} rows  the old election's votes by area and party
 * @param {Array<[string, string, number]>} weights  [old area, new area, share of old in new]
 * @returns {{ seats: Map<string, Map<string, number>>, votes: Map<string, Map<string, number>>, unmatched: string[] }}
 */
export function notionalWinners(rows, weights) {
  const { areas, unmatched } = notionalVotes(rows, weights);
  /** @type {Map<string, Map<string, number>>} */
  const seats = new Map();
  /** @type {Map<string, Map<string, number>>} */
  const votes = new Map();
  for (const [area, byParty] of areas) {
    const top = [...byParty].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    seats.set(foldArea(area), top ? new Map([[top[0], 1]]) : new Map());
    votes.set(foldArea(area), byParty);
  }
  return { seats, votes, unmatched };
}

/**
 * One sentence per changed contest: "SF gain from DUP" for one seat; else "+n"/"−n" by party.
 * @param {ContestChange} c
 * @param {{ fill: (pattern: string, params: Record<string, string | number>) => string, notional?: boolean }} o
 */
export function changeSentence(c, o) {
  const one = c.seats === 1 && c.gains.length === 1 && c.losses.length === 1;
  if (one) {
    return o.fill(o.notional ? SEAT_CHANGE_TEXT.gainNotional : SEAT_CHANGE_TEXT.gain, { party: /** @type {[string, number]} */ (c.gains[0])[0], from: /** @type {[string, number]} */ (c.losses[0])[0] });
  }
  return [...c.gains.map(([party, n]) => o.fill(SEAT_CHANGE_TEXT.gainPlain, { party, n })), ...c.losses.map(([party, n]) => o.fill(SEAT_CHANGE_TEXT.lossPlain, { party, n }))].join(', ');
}

/**
 * @typedef {{ key: string, party: string, colour: string, share: number | null, previous: number | null, change: number | null }} ShareRow
 */

/**
 * Each party's share now and before (percentages of the votes each contest counted), with the
 * change; parties in either, largest share now first.
 * @param {Map<string, { votes: number, colour?: string | undefined }>} now  party -> votes
 * @param {Map<string, { votes: number, colour?: string | undefined }>} before
 * @returns {ShareRow[]}
 */
export function shareChanges(now, before) {
  const total = (/** @type {Map<string, { votes: number }>} */ m) => [...m.values()].reduce((s, v) => s + (v.votes || 0), 0);
  const tNow = total(now);
  const tBefore = total(before);
  if (!tNow || !tBefore) return [];
  return [...new Set([...now.keys(), ...before.keys()])].map((key) => {
    const a = now.get(key);
    const b = before.get(key);
    const share = a ? (100 * a.votes) / tNow : null;
    const previous = b ? (100 * b.votes) / tBefore : null;
    return { key, party: key, colour: a?.colour || b?.colour || '', share, previous, change: round1((share ?? 0) - (previous ?? 0)) };
  }).sort((x, y) => (y.share ?? -1) - (x.share ?? -1) || (y.previous ?? -1) - (x.previous ?? -1));
}

/** Votes by party from a contest's candidates (first preferences, the vote where one count). @param {Array<{ party: string, colour?: string, firstPrefs: number | null }>} rows */
export function votesByParty(rows) {
  /** @type {Map<string, { votes: number, colour?: string | undefined }>} */
  const out = new Map();
  for (const r of rows) {
    if (r.firstPrefs === null) continue;
    const v = out.get(r.party) || { votes: 0, colour: r.colour };
    v.votes += r.firstPrefs;
    out.set(r.party, v);
  }
  return out;
}

const round1 = (/** @type {number} */ v) => Math.round(v * 10) / 10;

/**
 * @typedef {import('../../../pkg/registries/src/browser/election-context-facts.mjs').Designation} Designation
 * @typedef {{ id: string, label: string, seats: number, previous: number | null, parties: string[] }} Block
 */

/**
 * The designation rules of a body at a date (none before the rules' first election).
 * @param {Designation[]} designations @param {string} body @param {string} date
 */
export function designationFor(designations, body, date) {
  return designations.find((d) => d.body === body && date >= d.from) || null;
}

/**
 * Seats by designation block, with the change against the previous election where it is under the
 * same rules. A party the rules do not name is counted apart ("not designated by party"), never
 * guessed into a block.
 * @param {Designation} rules
 * @param {Array<{ party: string, partyId?: string | null, seats: number }>} parties
 * @param {Array<{ party: string, partyId?: string | null, seats: number }> | null} previous
 * @returns {{ blocks: Block[], unassigned: Array<{ party: string, seats: number }> }}
 */
export function designationBlocks(rules, parties, previous) {
  const tally = (/** @type {Array<{ party: string, partyId?: string | null, seats: number }>} */ list) => {
    /** @type {Map<string, number>} */
    const by = new Map();
    /** @type {Map<string, string[]>} */
    const who = new Map();
    /** @type {Array<{ party: string, seats: number }>} */
    const unassigned = [];
    for (const p of list) {
      if (!(p.seats > 0)) continue;
      const block = p.partyId ? rules.parties[p.partyId] : undefined;
      if (!block) { unassigned.push({ party: p.party, seats: p.seats }); continue; }
      by.set(block, (by.get(block) || 0) + p.seats);
      who.set(block, [...(who.get(block) || []), p.party]);
    }
    return { by, who, unassigned };
  };
  const now = tally(parties);
  const before = previous ? tally(previous) : null;
  return {
    blocks: rules.blocks.map((b) => ({ id: b.id, label: b.label, seats: now.by.get(b.id) || 0, previous: before ? before.by.get(b.id) || 0 : null, parties: now.who.get(b.id) || [] })),
    unassigned: now.unassigned,
  };
}
