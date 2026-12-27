/**
 * The figures the election results texts are filled from, and the sums the rules read. The records
 * are read by scripts/build/election-text/facts.mjs; nothing here reads a file. Pure.
 */
import { byText } from './words.mjs';

/** @typedef {import('@civgraph/types').ElectionTextRegistry} Words */
/**
 * @typedef {{ person: string | null, name: string, party: string, label: string, votes: number | null, elected: boolean }} Candidate
 *   party: the registry's id, or NOT_RECORDED; label: the label on the ballot
 */
/**
 * @typedef {{
 *   name: string, seats: number, uncontested: boolean, system: string | null, counts: number,
 *   electorate: number | null, totalPoll: number | null, validPoll: number | null, council?: string | null,
 *   candidates?: Candidate[],
 *   members?: Record<string, number>,
 *   listSeats?: Record<string, number>, regional?: boolean
 * }} Contest
 *   members: seats by party, in place of the candidates, for a council; listSeats: the 1996 Forum's
 *   seats by list; regional: the Forum's regional list
 */
/** @typedef {{ key: string, council: string, name: string, date: string, kind: string, systems: string[] }} CouncilRound */
/**
 * @typedef {{
 *   key: string, kind: 'parliament' | 'by-elections' | 'district' | 'council-year' | 'referendum',
 *   body: string, date: string, title: string, number?: number | null, contests?: Contest[],
 *   rounds?: CouncilRound[], councilsMissing?: string[], question?: string
 * }} ElectionFacts
 *   body: the body's slug, as the words' `bodies` has it; number: which Parliament or Assembly
 */
/** @typedef {{ key: string, date: string, contests: Contest[] }} PollFacts */
/** @typedef {{ person: string, start: string | null, end: string | null }} Tenure */
/**
 * @typedef {{
 *   elections: ElectionFacts[], westminsterByElections: PollFacts[], wonBefore: Record<string, string[]>,
 *   otherPolls: { key: string, body: string, date: string }[], linkedReferendums: Record<string, Contest[]>,
 *   primeMinisters: (Tenure & { name: string })[], governments: { appointed: string, head: string, deputy: string }[],
 *   chiefExecutives: (Tenure & { name: string })[], partyOffices: (Tenure & { office: string, kind: string, party: string })[]
 * }} Facts
 *   wonBefore: by body, the parties that won a seat there before its series starts;
 *   otherPolls: the elections an opening may mention that get no results text (the European Parliament's)
 */
/** @typedef {{ election: string, party: string }} WithheldFigure */
/** @typedef {{ election: string, party: string, sentence: string }} Wording  a party total stated in words a person approved: the id of its sentence */
/**
 * An election with its sums.
 * @typedef {ElectionFacts & {
 *   contests: Contest[], bySeats: Record<string, number>, votes: Record<string, number>, seats: number,
 *   allContested: boolean, validVotes: number, series: Tallied[], withheld: Set<string>, wordings: Map<string, string>
 * }} Tallied
 *   series: the elections of the same body, oldest first (empty when it is not one of a series);
 *   withheld: parties whose totals are not stated, because sources disagree;
 *   wordings: party -> the id of the sentence its total is stated in, where a person approved one
 */

/** Parties the records give for "no party recorded". */
export const NOT_RECORDED = Object.freeze(['no-label', 'no-party-recorded']);

/**
 * One election's seats and votes by party. A ballot label the records file under a later party
 * keeps its own name (words.ballotLabels).
 * @param {ElectionFacts} election
 * @param {Words} words
 * @param {readonly WithheldFigure[]} withheld
 * @param {readonly Wording[]} wordings
 * @returns {Tallied}
 */
function tally(election, words, withheld, wordings) {
  /** @type {Record<string, number>} */
  const bySeats = {};
  /** @type {Record<string, number>} */
  const votes = {};
  const add = (/** @type {Record<string, number>} */ to, /** @type {string} */ party, /** @type {number} */ n) => { to[party] = (to[party] || 0) + n; };
  const contests = (election.contests || []).map((contest) => {
    const candidates = contest.candidates?.map((x) => ({ ...x, party: words.ballotLabels.labels.find((l) => l.party === x.party && l.label === x.label)?.use || x.party }));
    for (const x of candidates || []) {
      add(votes, x.party, x.votes || 0);
      if (x.elected && !contest.listSeats) add(bySeats, x.party, 1);
    }
    for (const [party, n] of Object.entries(contest.listSeats || contest.members || {})) add(bySeats, party, n);
    return candidates ? { ...contest, candidates } : contest;
  });
  return {
    ...election, contests, bySeats, votes,
    seats: contests.reduce((n, c) => n + c.seats, 0),
    allContested: contests.length > 0 && !contests.some((c) => c.uncontested),
    validVotes: Object.values(votes).reduce((n, v) => n + v, 0),
    series: [],
    withheld: new Set(withheld.filter((w) => w.election === election.key).map((w) => w.party)),
    wordings: new Map(wordings.filter((w) => w.election === election.key).map((w) => [w.party, w.sentence]))
  };
}

/**
 * Every election with its sums and its series.
 * @param {ElectionFacts[]} elections
 * @param {Words} words
 * @param {readonly WithheldFigure[]} [withheld]
 * @param {readonly Wording[]} [wordings]
 * @returns {Tallied[]}
 */
export function talliedElections(elections, words, withheld = [], wordings = []) {
  const all = elections.map((e) => tally(e, words, withheld, wordings));
  /** @type {Map<string, Tallied[]>} */
  const series = new Map();
  for (const e of [...all].sort((a, b) => byText(a.date, b.date))) {
    // Only a body with a series: the assemblies of 1973 and 1982 were separate bodies.
    if (e.kind !== 'district' && !(e.kind === 'parliament' && words.bodies[e.body]?.series)) continue;
    const mine = series.get(e.body) || [];
    series.set(e.body, mine);
    mine.push(e);
    e.series = mine;
  }
  return all;
}

/** The elections of the series before this one, oldest first. @param {Tallied} e */
export const earlier = (e) => e.series.slice(0, Math.max(0, e.series.indexOf(e)));
/** The last election of the series before this one. @param {Tallied} e @returns {Tallied | undefined} */
export const previous = (e) => earlier(e).at(-1);

/**
 * Parties by seats, then votes, then id; people without a party last.
 * @param {Tallied} e
 * @param {(party: string) => boolean} isParty
 * @returns {[party: string, seats: number][]}
 */
export function ranked(e, isParty) {
  return Object.entries(e.bySeats).filter(([, n]) => n)
    .sort(([a, n], [b, m]) => Number(isParty(b)) - Number(isParty(a)) || m - n || (e.votes[b] || 0) - (e.votes[a] || 0) || byText(a, b));
}

/** The value most of the items have (the first met, when tied). @param {string[]} items */
export function commonest(items) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const item of items) counts.set(item, (counts.get(item) || 0) + 1);
  return [...counts].reduce((best, row) => (row[1] > best[1] ? row : best), /** @type {[string, number]} */ (['', 0]))[0];
}
