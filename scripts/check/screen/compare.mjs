/**
 * The screen comparison's rules: what a result screen shows of a contest (shown.mjs) against the
 * contest's own rows in the records build (stored.mjs). Pure: each function answers the differences.
 */

/** @typedef {import('./shown.mjs').Shown} Shown */
/** @typedef {import('./stored.mjs').StoredContest} StoredContest */
/** @typedef {{ check: string, shown: string, stored: string }} Difference */

/** @param {unknown} value */
const text = (value) => (value === null || value === undefined ? 'nothing' : String(value));
/** A name for comparing: case, accents, spacing and punctuation aside. @param {unknown} name */
export const plainName = (name) => String(name ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Whether a printed figure is the stored one, to the places it is printed to.
 * @param {number | null | undefined} shown @param {number | null | undefined} stored @param {number} [places]
 */
export function sameFigure(shown, stored, places = 0) {
  if (shown === null || shown === undefined) return stored === null || stored === undefined;
  if (stored === null || stored === undefined) return false;
  return Math.abs(shown - stored) <= 0.5 * 10 ** -places + 1e-6;
}

/**
 * The candidates a screen lists against the contest's: everyone, once, with their votes and whether
 * they were elected; and each count's total where the screen shows the counts. Of repeated ballots,
 * every ballot: each one's votes both ways round, and the votes in all as the sum of them.
 * @param {Shown} shown @param {StoredContest} stored
 * @returns {Difference[]}
 */
export function compareCandidates(shown, stored) {
  /** @type {Difference[]} */
  const out = [];
  const list = shown.candidates;
  if (!list) return out;
  const left = [...stored.candidates];
  for (const c of list) {
    const named = (/** @type {StoredContest['candidates'][number]} */ s) => s.names.some((n) => plainName(n) === plainName(c.name));
    let at = left.findIndex((s) => named(s) && sameFigure(c.votes, s.votes, stored.places));
    if (at < 0) at = left.findIndex(named);
    if (at < 0) { out.push({ check: 'candidate', shown: `${c.name} (${text(c.votes)})`, stored: 'no such candidate in this contest' }); continue; }
    const [s] = /** @type {[StoredContest['candidates'][number]]} */ (left.splice(at, 1));
    // A return without a poll, or votes not recorded, is written in words or left out, or printed 0.
    if (!sameFigure(c.votes, s.votes, stored.places) && !((c.votes ?? 0) === 0 && (s.votes ?? 0) === 0)) out.push({ check: 'votes', shown: `${c.name} ${text(c.votes)}`, stored: text(s.votes) });
    if (!stored.referendum && c.elected !== null && c.elected !== s.elected) out.push({ check: 'elected', shown: `${c.name} ${c.elected ? 'elected' : 'not elected'}`, stored: s.elected ? 'elected' : 'not elected' });
    if (shown.ballots) {
      const wrong = [...new Set([...c.counts.keys(), ...s.counts.keys()])].find((n) => !sameFigure(c.counts.get(n), s.counts.get(n)));
      if (wrong !== undefined) out.push({ check: 'counts', shown: `${c.name} ballot ${wrong}: ${text(c.counts.get(wrong))}`, stored: text(s.counts.get(wrong)) });
      continue;
    }
    for (const [n, v] of c.counts) {
      const held = s.counts.get(n);
      // The count after an exclusion or an election, where the source stops giving the candidate's
      // total: the panel writes what is left, nothing or the quota.
      const left = held === undefined && (v === 0 || sameFigure(v, stored.facts['quota'], stored.places));
      const gone = v === 0 && !s.elected && held !== undefined && s.excludedAt !== null && n > s.excludedAt;
      if (n > 1 && !left && !gone && !sameFigure(v, held, stored.places)) { out.push({ check: 'counts', shown: `${c.name} count ${n}: ${v}`, stored: text(held) }); break; }
    }
  }
  for (const [n, v] of shown.ballots || []) {
    const sum = stored.candidates.reduce((total, s) => total + (s.counts.get(n) ?? 0), 0);
    if (!sameFigure(v, sum)) out.push({ check: 'counts', shown: `ballot ${n}: ${v} votes in all`, stored: text(sum) });
  }
  if (left.length) out.push({ check: 'candidate', shown: `${list.length} candidates`, stored: `${stored.candidates.length}: also ${left.slice(0, 4).map((s) => s.names[0]).join(', ')}` });
  return out;
}

/** The places each fact is printed to. */
const PLACES = /** @type {Record<string, number>} */ ({ turnout: 1 });

/** The contest's facts (seats, electorate, polls, turnout, quota) the screen prints. @param {Shown} shown @param {StoredContest} stored @returns {Difference[]} */
export function compareFacts(shown, stored) {
  /** @type {Difference[]} */
  const out = [];
  for (const [name, value] of Object.entries(shown.facts)) {
    if (value === null || !(name in stored.facts)) continue;
    const held = stored.facts[name];
    // What a page works out where the records hold none: the comparison is with its parts.
    const parts = stored.derived[name] || [];
    if (![held, ...parts].some((v) => sameFigure(value, v, PLACES[name] ?? stored.places))) out.push({ check: name, shown: text(value), stored: text(held ?? parts[0]) });
  }
  return out;
}

/** Party totals: the party table's rows against the sums over the contest's candidates. @param {Shown} shown @param {StoredContest} stored @returns {Difference[]} */
export function compareParties(shown, stored) {
  /** @type {Difference[]} */
  const out = [];
  if (!shown.parties) return out;
  const sum = (/** @type {'stood' | 'elected' | 'votes'} */ field, /** @type {Array<Record<string, unknown>>} */ rows) => rows.reduce((n, r) => n + Number(r[field] || 0), 0);
  const rows = [...stored.parties];
  for (const p of shown.parties) {
    const at = rows.findIndex((s) => s.stood === p.stood && s.elected === p.elected && sameFigure(p.votes ?? 0, s.votes, stored.places));
    if (at >= 0) rows.splice(at, 1);
    else out.push({ check: 'party', shown: `${p.party}: ${text(p.stood)} stood, ${text(p.elected)} elected, ${text(p.votes)} votes`, stored: stored.parties.map((s) => `${s.party}: ${s.stood}, ${s.elected}, ${s.votes}`).join('; ').slice(0, 300) });
  }
  if (rows.length) out.push({ check: 'party', shown: `${shown.parties.length} parties, ${sum('stood', shown.parties)} stood, ${sum('elected', shown.parties)} elected`, stored: `also ${rows.map((s) => `${s.party}: ${s.stood} stood, ${s.elected} elected, ${s.votes} votes`).join('; ').slice(0, 300)}` });
  return out;
}

/**
 * The changes in the party table's votes, against the earlier contest's stored figures. A party
 * that did not stand then has none.
 * @param {Shown} shown @param {StoredContest} stored @param {StoredContest | null | undefined} before
 * @returns {Difference[]}
 */
export function comparePartyChanges(shown, stored, before) {
  /** @type {Difference[]} */
  const out = [];
  for (const p of shown.parties || []) {
    if (p.votesChange === null) continue;
    const now = stored.parties.filter((s) => s.stood === p.stood && s.elected === p.elected && sameFigure(p.votes ?? 0, s.votes, stored.places));
    const held = now.flatMap((s) => before?.parties.filter((b) => b.id === s.id).map((b) => s.votes - b.votes) || []);
    if (now.length && !held.some((v) => sameFigure(p.votesChange, v, stored.places))) out.push({ check: 'party-change', shown: `${p.party} ${p.votesChange}`, stored: held.length ? held.join(' or ') : before ? 'did not stand last time' : 'no contest of this name last time' });
  }
  return out;
}

/**
 * The shares a page gives for the election before, against those of the contest they should be of.
 * @param {Array<number | null>} before the shares shown
 * @param {StoredContest | null | undefined} contest
 * @returns {Difference[]}
 */
export function compareChange(before, contest) {
  const shown = before.filter((v) => v !== null).sort((a, b) => a - b);
  if (!shown.length) return [];
  if (!contest) return [{ check: 'change', shown: `${shown.length} parties' earlier shares`, stored: 'no contest of this name last time' }];
  const total = contest.parties.reduce((n, p) => n + p.votes, 0);
  const held = contest.parties.filter((p) => p.votes).map((p) => (100 * p.votes) / total);
  const wrong = shown.filter((v) => !held.some((h) => sameFigure(v, h, 1)));
  return wrong.length ? [{ check: 'change', shown: wrong.slice(0, 5).join(', '), stored: held.map((h) => h.toFixed(1)).join(', ').slice(0, 200) }] : [];
}

/**
 * The contest a change is worked out from: the one of the same name (and council) at the election
 * before, where there is exactly one.
 * @template {{ name: string, body: string }} C
 * @param {{ name: string, body: string }} contest
 * @param {C[]} before
 * @returns {C | null}
 */
export function contestBefore(contest, before) {
  const same = before.filter((b) => plainName(b.name) === plainName(contest.name) && b.body === contest.body);
  return same.length === 1 ? /** @type {C} */ (same[0]) : null;
}

/** The points of the compass and joining words as the returns abbreviate them. @type {Record<string, string>} */
const WORDS = { n: 'north', s: 'south', e: 'east', w: 'west', ne: 'north east', nw: 'north west', se: 'south east', sw: 'south west', northwest: 'north west', northeast: 'north east', southwest: 'south west', southeast: 'south east', '&': 'and' };

/**
 * Whether two contests' names are one area's, written differently: "Antrim E" and "East Antrim",
 * "Carrickfergus (6 seats)" and "Carrickfergus". A ward's alderman is another contest than its councillors.
 * @param {string} a @param {string} b
 */
export function sameAreaName(a, b) {
  const office = (/** @type {string} */ n) => /\(\s*alderm[ae]n\s*\)/i.test(n);
  const words = (/** @type {string} */ n) => plainName(n.replace(/\([^)]*\)/g, ' ').replace(/['’]/g, '').replace(/&/g, ' and ')).split(' ').flatMap((w) => (WORDS[w] || w).split(' ')).filter((w) => !['the', 'city', 'county', 'borough', 'and'].includes(w)).sort().join(' ');
  return office(a) === office(b) && words(a) === words(b);
}

/**
 * An election's own totals against the sum of its contests: each party's candidates, seats and votes.
 * A party's candidates may leave out those returned without a poll (the outgoing Ceann Comhairle).
 * @param {{ totals?: Record<string, unknown>, partySummary?: Array<Record<string, unknown>> }} shown
 * @param {import('./stored.mjs').StoredContest[]} contests
 * @returns {Array<{ check: string, shown: string, stored: string }>}
 */
export function compareElection(shown, contests) {
  /** @type {Array<{ check: string, shown: string, stored: string }>} */
  const out = [];
  // A contest that repeats the others' votes adds its seats only.
  const polls = contests.filter((c) => !c.repeats);
  const cast = polls.reduce((n, c) => n + c.parties.reduce((m, p) => m + p.votes, 0), 0);
  const poll = Number(shown.totals?.['validPoll']) || 0;
  const valid = polls.reduce((n, c) => n + (c.facts['valid'] || 0), 0);
  // A thousandth out, or a contest's poll left out or counted twice: not a printed total that differs by a few.
  if (poll && (cast || valid) && ![cast, valid].some((v) => v && Math.abs(v - poll) <= Math.max(2, v * 0.005))) out.push({ check: 'election-valid', shown: String(poll), stored: `${valid} valid, ${cast} first preferences` });
  /** @type {Map<string, { stood: number, elected: number, votes: number }>} */
  const parties = new Map();
  for (const c of contests) for (const p of c.parties) {
    const row = parties.get(p.id) || { stood: 0, elected: 0, votes: 0 };
    // A party list returns as many members as it won seats.
    row.elected += p.seats ?? p.elected;
    if (!c.repeats) { row.stood += p.stood; row.votes += p.votes; }
    parties.set(p.id, row);
  }
  const noPoll = contests.reduce((n, c) => n + c.candidates.filter((p) => p.elected && !p.votes).length, 0);
  for (const row of shown.partySummary || []) {
    const stored = parties.get(String(row['partyId'] || row['party']));
    if (!stored) continue;
    /** @type {[number, number, number]} */
    const said = [Number(row['stood']) || 0, Number(row['seats']) || 0, Number(row['votes']) || 0];
    /** @type {[number, number, number]} */
    const want = [stored.stood, stored.elected, stored.votes];
    if (said[1] !== want[1] || Math.abs(said[2] - want[2]) > 1 || said[0] > want[0] || want[0] - said[0] > noPoll) out.push({ check: 'election-party', shown: `${row['party']}: ${said.join(', ')}`, stored: `${want.join(', ')} (stood, elected, votes)` });
  }
  return out;
}
