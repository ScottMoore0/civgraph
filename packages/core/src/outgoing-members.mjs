// @ts-check
/**
 * The sitting members who lost their seats at a general election, and those who did not stand
 * (the election page of the Elections app, owner's approval C15 of 7 Dec 2026).
 *
 * The sitting members are worked out, never listed by hand:
 *   - the members elected at the previous general election, seat by seat;
 *   - each by-election since adds its winner and takes off the member who left: the one on record as
 *     leaving that seat, else the one member of a single-member seat, else the one sitting member
 *     the by-election's cause names, else the one member who also sat for another seat (elected for
 *     two, and gave this one up). Where none of these says who left, the seat is `unknown` and
 *     nobody is listed for it;
 *   - where members are replaced without by-elections (the Northern Ireland Assembly), the official
 *     membership on a date near the end of the term says who left and who came in (`replaced`);
 *   - a member on record as having left or died before the poll was not sitting (a seat still
 *     empty when the election came).
 * A member who stood anywhere in the election, under the same person id, stood. A member who is not
 * linked to any candidate, but whose name a candidate shares who is not linked to any sitting
 * member, is `unsure` and is not listed: the records may hold one person twice. Two ids of one
 * source are two people (a father and son), so those are told apart.
 *
 * "Did not stand" is all the records say: such a member may have retired, or moved to another body.
 */

/**
 * @typedef {{ personId: string | null, name: string, party: string | null, elected: boolean, slug?: string | null, partyId?: string | null, colour?: string | null, ids?: readonly string[] }} Candidate
 *   ids: the person's ids in other systems ("ei:4423", "oireachtas:...")
 * @typedef {{ name: string, slug: string, seats: number | null, keys?: readonly string[], cause?: string | null, candidates: readonly Candidate[] }} Contest
 *   keys: the seat's identities besides its name (its slug, the map area it matched)
 * @typedef {{ date: string, contests: readonly Contest[] }} Poll
 * @typedef {{ personId: string, left: string }} Departure
 * @typedef {{ left: readonly string[], joined: ReadonlyArray<{ personId: string | null, name: string, party: string | null, seat: string, slug?: string | null, partyId?: string | null, colour?: string | null, ids?: readonly string[] }> }} Replaced
 *   left: person ids; joined: who came in, by the seat's name; a member who changed seats is in both
 * @typedef {{ personId: string | null, personSlug: string | null, name: string, party: string | null, partyId: string | null, colour: string | null, seat: string, seatSlug: string, byElection: string | null, replacement?: boolean }} Member
 *   byElection: the date of the by-election the member came in at, else null; replacement: came in between elections without one
 * @typedef {Member & { stoodIn: string, stoodInSlug: string }} Loser
 * @typedef {{ lost: Loser[], notStanding: Member[], unknown: string[], unsure: string[], sitting: number, vacant: number }} Outgoing
 */

/** A name's words without accents, case or punctuation; Mac and M' read Mc. @param {unknown} s */
export function foldWords(s) {
  return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\bm['’]/g, 'mc').replace(/\bmac(?=[a-z]{3})/g, 'mc').replace(/\bo['’] ?/g, 'o').replace(/['’]/g, '')
    .replace(/&/g, ' and ').replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}

const SUFFIX = /^(?:jr|jnr|sr|snr|jp|mp|kc|qc|md|dr|sir|rev|rt|hon|capt|col|major)$/;
/** @param {unknown} name */
const nameWords = (name) => foldWords(name).split(' ').filter((w) => w && !SUFFIX.test(w));

/** Whether two names could be one person's: the same surname and first initial. @param {string} a @param {string} b */
export function couldBeOne(a, b) {
  const [x, y] = [nameWords(a), nameWords(b)];
  return x.length > 0 && y.length > 0 && x.at(-1) === y.at(-1) && String(x[0])[0] === String(y[0])[0];
}

/** Whether a source both people are in holds them as two people. @param {readonly string[]} a @param {readonly string[]} b */
export function heldApart(a, b) {
  const system = (/** @type {string} */ id) => id.slice(0, id.indexOf(':'));
  return a.some((x) => b.some((y) => system(x) === system(y)) && !b.includes(x) && !a.some((z) => system(z) === system(x) && b.includes(z)));
}

/** The sitting members a cause names ("Death of Jim Kemmy (Lab)"), by surname. @param {readonly Member[]} members @param {string | null | undefined} cause */
function namedIn(members, cause) {
  const words = ` ${foldWords(cause)} `;
  const hits = members.filter((m) => { const s = nameWords(m.name).at(-1); return Boolean(s) && words.includes(` ${s} `); });
  if (hits.length < 2) return hits;
  return hits.filter((m) => words.includes(` ${nameWords(m.name).join(' ')} `));
}

/** @typedef {{ name: string, size: number, members: Member[], known: boolean }} Seat */
/**
 * The seat of a by-election whose name is spelt otherwise ("Laois-Offaly", "Leix Offaly"): the one
 * the member its cause names sat for; of two, the one whose name starts with the same word.
 * @param {readonly Seat[]} seats @param {Contest} c
 */
function seatOfCause(seats, c) {
  const hits = c.cause ? seats.filter((s) => namedIn(s.members, c.cause).length === 1 && namedIn(seats.flatMap((x) => x.members), c.cause).some((m) => s.members.includes(m))) : [];
  const own = hits.length > 1 ? hits.filter((s) => foldWords(s.name).split(' ')[0] === foldWords(c.name).split(' ')[0]) : hits;
  return own.length === 1 ? own[0] : undefined;
}

/** A contest's identities: its folded name, then its own keys. @param {Contest} c */
const identities = (c) => [`name:${foldWords(c.name)}`, ...(c.keys || [])];

/** The constituency a by-election's name begins with, where two seats of one were filled on one day: "Irish Free State (seat of …)", "Agricultural Panel (Oireachtas Sub-Panel)". @param {Contest} c */
const wholeName = (c) => `name:${foldWords(c.name.replace(/ \((?:seat of .+|.+ Sub-Panel)\)$/, ''))}`;

/**
 * @param {{ previous: Poll, between: readonly Poll[], current: Poll, departures?: readonly Departure[], replaced?: Replaced | undefined }} input
 * @returns {Outgoing}
 */
export function outgoingMembers({ previous, between, current, departures = [], replaced }) {
  /** @type {Map<string, string>} when each person left, the first time since the previous election */
  const left = new Map();
  for (const d of [...departures].sort((a, b) => a.left.localeCompare(b.left))) {
    if (d.left >= previous.date && d.left <= current.date && !left.has(d.personId)) left.set(d.personId, d.left);
  }
  /** @type {Seat[]} */
  const seats = [];
  /** @type {Map<string, Seat>} */
  const byKey = new Map();
  /** @param {Contest} c @param {string | null} since @returns {Member[]} */
  const returned = (c, since) => c.candidates.filter((x) => x.elected).map((x) => ({
    personId: x.personId, personSlug: x.slug || null, name: x.name, party: x.party, partyId: x.partyId || null, colour: x.colour || null, seat: c.name, seatSlug: c.slug, byElection: since,
  }));
  for (const c of previous.contests) {
    const members = returned(c, null);
    const size = Math.max(c.seats || 0, members.length);
    const seat = { name: c.name, size, members, known: members.length > 0 && members.length === size };
    seats.push(seat);
    for (const k of identities(c)) if (!byKey.has(k)) byKey.set(k, seat);
  }
  /** @type {Set<string>} departures a by-election has already filled */
  const filled = new Set();
  /** @type {string[]} */
  const unplaced = [];
  for (const poll of [...between].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const c of poll.contests) {
      const key = [...identities(c), wholeName(c)].find((k) => byKey.has(k));
      const seat = key ? byKey.get(key) : seatOfCause(seats, c);
      if (!seat) { unplaced.push(c.name); continue; }
      const winners = returned(c, poll.date);
      if (!winners.length) seat.known = false;
      for (const w of winners) {
        const recorded = seat.members.filter((m) => m.personId && !filled.has(m.personId) && m.byElection !== poll.date && String(left.get(m.personId) || '9') <= poll.date);
        const gone = seat.size === 1 && seat.members.length === 1 ? seat.members
          : recorded.length === 1 ? recorded
            : c.cause ? namedIn(seat.members.filter((m) => m.byElection !== poll.date), c.cause)
              : seat.members.filter((m) => m.personId && seats.some((s) => s !== seat && s.members.some((x) => x.personId === m.personId)));
        if (gone.length === 1) {
          const out = /** @type {Member} */ (gone[0]);
          seat.members = seat.members.filter((m) => m !== out);
          if (out.personId) filled.add(out.personId);
        } else if (seat.members.length >= seat.size) seat.known = false;
        seat.members = [...seat.members, w];
      }
    }
  }
  /** @type {Map<string, readonly string[]>} */
  const idsOf = new Map();
  if (replaced) {
    for (const seat of seats) seat.members = seat.members.filter((m) => !m.personId || !replaced.left.includes(m.personId));
    for (const j of replaced.joined) {
      const contest = previous.contests.find((c) => foldWords(c.name) === foldWords(j.seat));
      const seat = contest && byKey.get(`name:${foldWords(contest.name)}`);
      if (!seat) { unplaced.push(j.seat); continue; }
      seat.members = [...seat.members, { personId: j.personId, personSlug: j.slug || null, name: j.name, party: j.party, partyId: j.partyId || null, colour: j.colour || null, seat: contest.name, seatSlug: contest.slug, byElection: null, replacement: true }];
      if (seat.members.length > seat.size) seat.known = false;
      idsOf.set(j.personId || `${j.name}|${contest.name}`, j.ids || []);
    }
  }

  const standing = current.contests.flatMap((c) => c.candidates.map((x) => ({ ...x, contest: c.name, contestSlug: c.slug })));
  for (const poll of [previous, ...between]) for (const c of poll.contests) for (const x of c.candidates) if (x.personId && x.ids?.length) idsOf.set(x.personId, x.ids);
  /** @type {Map<string, typeof standing>} */
  const byPerson = new Map();
  for (const s of standing) if (s.personId) byPerson.set(s.personId, [...(byPerson.get(s.personId) || []), s]);
  const sittingIds = new Set(seats.flatMap((s) => s.members.map((m) => m.personId)));
  /** @type {Outgoing} */
  const out = { lost: [], notStanding: [], unknown: [...unplaced], unsure: [], sitting: 0, vacant: 0 };
  /** @type {Set<string>} a member for two seats is one member */
  const seen = new Set();
  for (const seat of seats) {
    if (!seat.known) { out.unknown.push(seat.name); continue; }
    for (const m of seat.members) {
      // A member who left and came back at a by-election since is sitting.
      const gone = m.personId ? left.get(m.personId) : undefined;
      if (gone && (!m.byElection || m.byElection < gone)) { out.vacant += 1; continue; }
      const id = m.personId || `${m.name}|${m.seat}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.sitting += 1;
      const stood = (m.personId && byPerson.get(m.personId)) || [];
      if (stood.some((s) => s.elected)) continue;
      const own = stood.find((s) => foldWords(s.contest) === foldWords(m.seat)) || stood[0];
      if (own) { out.lost.push({ ...m, stoodIn: own.contest, stoodInSlug: own.contestSlug }); continue; }
      const same = nameWords(m.name).join(' ');
      const mine = idsOf.get(id) || [];
      const unsure = standing.some((s) => !(s.personId && sittingIds.has(s.personId)) && couldBeOne(s.name, m.name)
        && (nameWords(s.name).join(' ') === same || foldWords(s.contest) === foldWords(m.seat)) && !heldApart(mine, s.ids || []));
      if (unsure) { out.unsure.push(m.name); continue; }
      out.notStanding.push(m);
    }
  }
  const order = (/** @type {Member} */ a, /** @type {Member} */ b) => a.seat.localeCompare(b.seat) || a.name.localeCompare(b.name);
  out.lost.sort(order);
  out.notStanding.sort(order);
  out.unknown = [...new Set(out.unknown)].sort((a, b) => a.localeCompare(b));
  return out;
}
