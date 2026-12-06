/**
 * The Elections app's body stories and records (Elections benchmark improvements 5 and 10,
 * approved 29 Nov 2026; tmp/reviews/elections-benchmark-2026-11-29.md section 4a, phases I-3 and
 * I-6): pure derivations from rows story.mjs reads out of the records build. No I/O.
 * unit test elections-app-improve.test.mjs.
 *
 *   bodyStories   per body, each general election: seats by party, the size of the house, the
 *                 valid poll and the turnout (core's electionTurnout: the votes cast over the
 *                 electorate, where every contest that went to a poll has both).
 *   recordsTables the records pages' lists: closest last seats (STV, at the final count),
 *                 narrowest majorities (one seat), largest and smallest quotas, most counts, most
 *                 candidates, highest and lowest turnout, longest careers. Each row names its
 *                 contest (whose page cites its sources) and the contest's first source. The
 *                 reader (story.mjs) leaves out results under review and limits careers to
 *                 parliaments, assemblies and offices.
 */
import { electionTurnout } from '@civgraph/core/turnout.mjs';

/** How many rows each list keeps. */
export const RECORDS_LIMIT = 25;
/** A turnout outside this range is a data fault, not a record. */
export const TURNOUT_RANGE = Object.freeze(/** @type {const} */ ({ min: 5, max: 100 }));

/**
 * @typedef {{ partyId?: string | null, party: string, seats: number, colour?: string | null }} PartySeats
 * @typedef {{ key: string, bodySlug: string, body: string, title: string, date: string, kind: string, contestType: string, placeholder?: boolean,
 *   parties: PartySeats[], seats: number | null, validPoll: number | null,
 *   contests: Array<{ electorate: number | null, totalPoll: number | null, validPoll?: number | null, oneVote?: boolean, polled: boolean }> }} StoryElection
 * @typedef {{ key: string, title: string, date: string, seats: number, validPoll: number | null, turnout: number | null, turnoutContests: number, polledContests: number, parties: Array<[string, number]> }} StoryRow
 * @typedef {{ body: string, elections: StoryRow[] }} BodyStory
 */

/**
 * Each body's general elections, oldest first, with seats by party (party ids; `parties` names
 * each once with its name and colour).
 * @param {StoryElection[]} elections
 * @returns {{ schemaVersion: 1, parties: Record<string, { name: string, colour: string | null }>, bodies: Record<string, BodyStory> }}
 */
export function bodyStories(elections) {
  /** @type {Record<string, { name: string, colour: string | null }>} */
  const parties = {};
  /** @type {Record<string, BodyStory>} */
  const bodies = {};
  const sorted = [...elections].sort((a, b) => a.bodySlug.localeCompare(b.bodySlug) || a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  for (const e of sorted) {
    if (e.kind !== 'general' || e.contestType !== 'election' || e.placeholder) continue;
    /** @type {Array<[string, number]>} */
    const seats = [];
    for (const p of e.parties) {
      if (!(p.seats > 0)) continue;
      const id = p.partyId || `label:${p.party}`;
      if (!parties[id]) parties[id] = { name: p.party, colour: p.colour || null };
      seats.push([id, p.seats]);
    }
    seats.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const polled = e.contests.filter((c) => c.polled);
    // The election page's own rule, so the two agree: a figure only where every polled contest has
    // its votes and electorate (1997's Dáil was drawn at one constituency's turnout).
    const { overall } = electionTurnout(polled.map((c) => ({ ...c, oneVote: c.oneVote === true })));
    const turnout = overall ? Math.round(100 * overall.pct) / 100 : null;
    if (!bodies[e.bodySlug]) bodies[e.bodySlug] = { body: e.body, elections: [] };
    /** @type {BodyStory} */ (bodies[e.bodySlug]).elections.push({
      key: e.key, title: e.title, date: e.date,
      seats: e.seats ?? seats.reduce((s, [, n]) => s + n, 0),
      validPoll: e.validPoll && e.validPoll > 0 ? e.validPoll : null,
      turnout, turnoutContests: turnout === null ? 0 : polled.length, polledContests: polled.length,
      parties: seats,
    });
  }
  return { schemaVersion: 1, parties, bodies };
}

/**
 * @typedef {{ election: string, electionTitle: string, body: string, bodySlug: string, date: string, contest: string, contestSlug: string,
 *   system: string, seats: number, quota: number | null, majority: number | null, validPoll: number | null, turnout: number | null,
 *   candidates: number, counts: number, source: { title: string, url: string | null } | null,
 *   final: Array<{ name: string, elected: boolean, total: number | null }> | null, pagesOnly?: boolean }} RecordContest
 * @typedef {{ personId: string, personSlug: string | null, name: string, date: string, body: string, elected: boolean }} RecordCandidacy
 * @typedef {{ value: number, election: string, electionTitle: string, body: string, date: string, contest: string, contestSlug: string, source: { title: string, url: string | null } | null, note?: string }} RecordRow
 */

/**
 * The closest last seat of an STV contest at its final count: the lowest elected candidate who held
 * a total there against the highest candidate not elected who did. Null when the runner-up holds
 * no total at the final count (their votes had already gone), or the last seat was won from behind.
 * @param {NonNullable<RecordContest['final']>} final
 * @returns {{ margin: number, lastElected: string, runnerUp: string } | null}
 */
export function finalCountMargin(final) {
  const held = final.filter((c) => c.total !== null && c.total > 0);
  const elected = held.filter((c) => c.elected);
  const losers = held.filter((c) => !c.elected);
  if (!elected.length || !losers.length) return null;
  const last = elected.reduce((a, b) => (/** @type {number} */ (b.total) < /** @type {number} */ (a.total) ? b : a));
  const runner = losers.reduce((a, b) => (/** @type {number} */ (b.total) > /** @type {number} */ (a.total) ? b : a));
  const margin = Math.round((/** @type {number} */ (last.total) - /** @type {number} */ (runner.total)) * 100) / 100;
  // A margin of 0 at the final count is a tie the totals cannot settle (a lot, or a sheet fault): left out.
  return margin <= 0 ? null : { margin, lastElected: last.name, runnerUp: runner.name };
}

/**
 * The records pages' lists.
 * @param {RecordContest[]} contests  every contest of every election (referendums left out by the reader)
 * @param {RecordCandidacy[]} candidacies  every elected or not candidacy with a person id
 * @param {number} [limit]
 */
export function recordsTables(contests, candidacies, limit = RECORDS_LIMIT) {
  const stv = (/** @type {RecordContest} */ c) => /^stv/.test(c.system) && !c.pagesOnly;
  /** @param {RecordContest} c @param {number} value @param {string} [note] @returns {RecordRow} */
  const row = (c, value, note) => ({
    value, election: c.election, electionTitle: c.electionTitle, body: c.body, date: c.date, contest: c.contest, contestSlug: c.contestSlug, source: c.source,
    ...(note ? { note } : {}),
  });
  /** @param {RecordRow[]} rows @param {1 | -1} dir */
  const top = (rows, dir) => rows.sort((a, b) => dir * (a.value - b.value) || a.date.localeCompare(b.date) || a.contest.localeCompare(b.contest)).slice(0, limit);

  /** @type {RecordRow[]} */
  const closest = [];
  for (const c of contests) {
    if (!stv(c) || !c.final || c.counts < 2) continue;
    const m = finalCountMargin(c.final);
    if (m) closest.push(row(c, m.margin, `${m.lastElected} / ${m.runnerUp}`));
  }
  const single = contests.filter((c) => !/^stv/.test(c.system) && c.seats === 1 && (c.majority || 0) > 0 && (c.validPoll || 0) > 0);
  // Quotas of contests for two seats or more (a one-seat STV contest's quota is half its poll).
  const quotas = contests.filter((c) => stv(c) && c.seats > 1 && (c.quota || 0) > 0);
  const counted = contests.filter((c) => stv(c) && c.counts > 1);
  const turnouts = contests.filter((c) => c.turnout !== null && c.turnout >= TURNOUT_RANGE.min && c.turnout <= TURNOUT_RANGE.max);

  /** @type {Map<string, { personId: string, personSlug: string | null, name: string, first: string, last: string, wins: number, bodies: Set<string> }>} */
  const careers = new Map();
  for (const k of candidacies) {
    if (!k.elected || !k.personId) continue;
    const p = careers.get(k.personId) || { personId: k.personId, personSlug: k.personSlug, name: k.name, first: k.date, last: k.date, wins: 0, bodies: new Set() };
    if (k.date < p.first) p.first = k.date;
    if (k.date >= p.last) { p.last = k.date; p.name = k.name; }
    p.wins += 1;
    p.bodies.add(k.body);
    careers.set(k.personId, p);
  }
  const years = (/** @type {string} */ a, /** @type {string} */ b) => Math.round(((Date.parse(b) - Date.parse(a)) / (365.25 * 864e5)) * 10) / 10;
  const longest = [...careers.values()].filter((p) => p.wins > 1)
    .map((p) => ({ personId: p.personId, personSlug: p.personSlug, name: p.name, first: p.first, last: p.last, years: years(p.first, p.last), wins: p.wins, bodies: [...p.bodies].sort() }))
    .sort((a, b) => b.years - a.years || b.wins - a.wins || a.name.localeCompare(b.name)).slice(0, limit);

  return {
    schemaVersion: 1,
    closestLastSeats: top(closest, 1),
    narrowestMajorities: top(single.map((c) => row(c, /** @type {number} */ (c.majority))), 1),
    largestQuotas: top(quotas.map((c) => row(c, /** @type {number} */ (c.quota))), -1),
    smallestQuotas: top(quotas.map((c) => row(c, /** @type {number} */ (c.quota))), 1),
    mostCounts: top(counted.map((c) => row(c, c.counts)), -1),
    mostCandidates: top(contests.filter((c) => !c.pagesOnly).map((c) => row(c, c.candidates)), -1),
    highestTurnout: top(turnouts.map((c) => row(c, /** @type {number} */ (c.turnout))), -1),
    lowestTurnout: top(turnouts.map((c) => row(c, /** @type {number} */ (c.turnout))), 1),
    longestCareers: longest,
  };
}
