/**
 * The extra sentences of an election's results text: each rule gives a sentence when it applies,
 * and "" when it does not. The words say which rules a body has and in what order
 * (data/registries/election-text.json `bodies.<body>.extras`). Pure.
 */
import { earlier, previous, ranked } from './facts.mjs';
import { capital, joined, seatsInWords, sentences, shareText, small, spelled } from './words.mjs';

/** @typedef {import('./writer.mjs').Writer} Writer */
/** @typedef {import('./facts.mjs').Tallied} Tallied */
/** @typedef {import('./facts.mjs').Contest} Contest */
/** @typedef {import('./facts.mjs').Candidate} Candidate */
/** @typedef {import('./facts.mjs').PollFacts} PollFacts */
/** @typedef {Candidate & { year: string }} Holder a member, with the year of the election that returned them */
/** @typedef {{ contest: Contest, who: Candidate, held: string }} Defeat held: the seat they had */
/**
 * What a rule is given.
 * @typedef {{ w: Writer, e: Tallied, prev: Tallied | undefined, defeats: Defeat[], shown: Set<string> }} Case
 *   prev: the last election of the series; defeats: sitting members who lost; shown: parties whose
 *   change of fortune the defeats sentence already shows
 */

/** "general election to the Parliament" and the rest. @param {Case} c */
const seriesOf = ({ w, e }) => /** @type {string} a body with a series has its name */ (w.words.bodies[e.body]?.series || '');
/** @param {Case} c */
const firstWords = (c) => ({ series: seriesOf(c), where: c.w.words.bodies[c.e.body]?.seriesPlace || '' });
/** The prefix of the sentences the councils have their own words for. @param {Case} c */
const own = ({ e }) => (e.kind === 'district' ? 'district' : 'extra');

/** The system most contests of an election used, in words. @param {Writer} w @param {Tallied} e */
export function systemOf(w, e) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const c of e.contests) {
    const name = w.words.systems[c.system || ''] || '';
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts].reduce((best, row) => (row[1] > best[1] ? row : best), /** @type {[string, number]} */ (['', 0]))[0];
}

/** The party with the most seats, or '' where two share first place. @param {Writer} w @param {Tallied} e */
function largest(w, e) {
  const [first, second] = ranked(e, w.isParty).filter(([p]) => w.isParty(p));
  return first && (!second || first[1] > second[1]) ? first[0] : '';
}

/** Parties by votes, most first. @param {Writer} w @param {Tallied} e @returns {[string, number][]} */
const byVotes = (w, e) => Object.entries(e.votes).filter(([p]) => w.isParty(p)).sort(([a, n], [b, m]) => m - n || (a < b ? 1 : -1));
/** A party's share (%) of the votes. @param {Tallied} e @param {string} p */
const share = (e, p) => (e.validVotes ? ((e.votes[p] || 0) * 100) / e.validVotes : 0);
/** Seats of the parties of a bloc. @param {Writer} w @param {Tallied} e @param {'unionist' | 'nationalist'} name */
const bloc = (w, e, name) => w.words.blocs[name].reduce((n, p) => n + (e.bySeats[p] || 0), 0);

/** The number of seats changed. @param {Case} c */
function seats({ w, e, prev }) {
  if (!prev || prev.seats === e.seats) return '';
  const now = new Set(e.contests.map((c) => c.name));
  const before = new Set(prev.contests.map((c) => c.name));
  const added = [...now].filter((n) => !before.has(n));
  const values = { before: prev.seats, now: e.seats };
  if (e.seats > prev.seats && added.length === 1 && [...before].every((n) => now.has(n))) return w.say('extra.seats-up-new', { ...values, name: /** @type {string} */ (added[0]) });
  return w.say(e.seats > prev.seats ? 'extra.seats-up' : 'extra.seats-down', values);
}

/** The voting system is new to the series. @param {Case} c */
function newSystem(c) {
  const { w, e, prev } = c;
  const system = systemOf(w, e);
  if (!prev || systemOf(w, prev) === system || earlier(e).some((x) => systemOf(w, x) === system)) return '';
  // One count settles a first-past-the-post seat: more than one means its votes were transferred.
  const single = system === w.words.systems['fptp'];
  const kept = e.contests.filter((x) => w.words.systems[x.system || ''] !== system || (single && x.counts > 1)).map((x) => x.name);
  const values = { series: seriesOf(c), system, old: systemOf(w, prev) };
  return kept.length ? w.say('extra.new-system-except', { ...values, exception: joined(kept) }) : w.say('extra.new-system', values);
}

/** A party won the most seats for the first time. @param {Case} c */
function firstLargest(c) {
  const { w, e, prev } = c;
  const top = largest(w, e);
  if (!prev || !top || earlier(e).some((x) => largest(w, x) === top)) return '';
  return w.say(`${own(c)}.first-largest`, { party: w.party(top), ...firstWords(c) });
}

/** Nationalists ahead of unionists, or unionists without a majority, for the first time. @param {Case} c */
function blocs({ w, e, prev }) {
  if (!prev) return '';
  const past = earlier(e);
  const [nationalists, unionists] = [bloc(w, e, 'nationalist'), bloc(w, e, 'unionist')];
  if (nationalists > unionists && !past.some((x) => bloc(w, x, 'nationalist') > bloc(w, x, 'unionist'))) return w.say('extra.nationalists-ahead', { nationalists, unionists });
  if (2 * unionists <= e.seats && !past.some((x) => 2 * bloc(w, x, 'unionist') <= x.seats)) return w.say('extra.unionists-below-half', { unionists: small(unionists), number: e.seats });
  return '';
}

/** Most votes but not most seats. @param {Case} c */
function votesNotSeats({ w, e, prev }) {
  const second = largest(w, e);
  const top = byVotes(w, e)[0]?.[0];
  if (!e.allContested || !second || !top || top === second) return '';
  const first = prev && !earlier(e).some((x) => x.validVotes && byVotes(w, x)[0]?.[0] === top);
  return w.say(first ? 'extra.votes-not-seats-first' : 'extra.votes-not-seats', {
    party: w.party(top), share: shareText(e.votes[top] || 0, e.validVotes), second: w.party(second), second_share: shareText(e.votes[second] || 0, e.validVotes)
  });
}

/**
 * Who last won each Westminster seat before the election: at the last general election, then at any by-election.
 * @param {Writer} w
 * @param {Tallied} e
 * @param {Tallied} prev
 */
function holders(w, e, prev) {
  /** @type {Map<string, Holder[]>} */
  const held = new Map();
  /** @type {PollFacts[]} */
  const polls = [prev, ...w.facts.westminsterByElections.filter((b) => prev.date < b.date && b.date < e.date)];
  for (const poll of polls) {
    for (const c of poll.contests) {
      const winners = (c.candidates || []).filter((x) => x.elected).map((x) => ({ ...x, year: poll.date.slice(0, 4) }));
      // A by-election for one seat of two, or a vacancy with no winner: who sat is not worked out.
      held.set(c.name, winners.length >= (held.get(c.name)?.length || 0) ? winners : []);
    }
  }
  return held;
}

/**
 * Members who held a seat, stood again and were not elected anywhere, by the seat they fought.
 * @param {Writer} w
 * @param {Tallied} e
 * @param {Tallied} prev
 * @returns {Defeat[]}
 */
export function defeatsOf(w, e, prev) {
  /** @type {Map<string, string>} */
  const seatOf = new Map();
  for (const [name, members] of holders(w, e, prev)) for (const m of members) if (m.person) seatOf.set(m.person, name);
  const elected = new Set(e.contests.flatMap((c) => (c.candidates || []).filter((x) => x.elected).map((x) => x.person)));
  const order = (/** @type {Contest} */ a, /** @type {Contest} */ b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  /** @type {Map<string, Defeat>} */
  const lost = new Map();
  for (const contest of [...e.contests].sort(order)) {
    for (const who of contest.candidates || []) {
      const held = who.person ? seatOf.get(who.person) : undefined;
      if (!who.person || !held || elected.has(who.person)) continue;
      if (!lost.has(who.person) || held === contest.name) lost.set(who.person, { contest, who, held });
    }
  }
  return [...lost.values()].sort((a, b) => order(a.contest, b.contest));
}

/** Sitting members who lost. @param {Case} c */
function defeats({ w, e, defeats: lost, shown }) {
  if (!lost.length) return '';
  const office = new Map(lost.map((d) => [d, w.officeOf(d.who, e.date)]));
  const comma = (/** @type {Defeat} */ d) => (office.get(d) ? w.say('extra.office', { office: /** @type {{ text: string }} */ (office.get(d)).text }) : '');
  const Number = capital(spelled(lost.length));
  if (lost.length > w.setting('name_defeats_up_to')) {
    const known = lost.filter((d) => office.get(d));
    if (!known.length) return w.say('extra.defeated-many', { Number });
    return w.say('extra.defeated-many-office', { Number, list: joined(known.map((d) => w.say('extra.defeated-office-name', { name: d.who.name, seat: d.contest.name, office: /** @type {{ text: string }} */ (office.get(d)).text }))) });
  }
  for (const d of lost) {
    shown.add(d.who.party);
    if (lost.length <= 2) for (const x of d.contest.candidates || []) if (x.elected) shown.add(x.party);
  }
  if (lost.length <= 2 && lost.every((d) => d.held === d.contest.name && d.contest.seats === 1)) {
    /** @type {Record<string, string>} */
    const values = {};
    lost.forEach((d, i) => {
      const n = i ? '2' : '';
      const winner = /** @type {Candidate} a contest with a loser has a winner */ ((d.contest.candidates || []).find((x) => x.elected));
      Object.assign(values, { [`winner${n}`]: w.person(winner), [`seat${n}`]: d.contest.name, [`loser${n}`]: office.get(d)?.namesParty ? d.who.name : w.person(d.who), [`office${n}`]: comma(d) });
    });
    return w.say(lost.length === 2 ? 'extra.took-two' : 'extra.took', values);
  }
  const parties = [...new Set(lost.map((d) => d.who.party))];
  const one = parties.length === 1 && w.isParty(/** @type {string} */ (parties[0]));
  const list = joined(lost.map((d) => w.say('extra.defeated-name', { name: d.who.name, seat: d.contest.name, office: comma(d) })));
  return w.say(one ? 'extra.defeated-one-party' : 'extra.defeated', { Number, list, party: one ? w.party(/** @type {string} */ (parties[0])) : '' });
}

/** Members who kept a seat under another party. @param {Case} c */
function kept({ w, e, prev }) {
  if (!prev) return '';
  const held = holders(w, e, prev);
  const out = e.contests.flatMap((c) => (c.candidates || []).flatMap((x) => {
    const before = x.elected && (held.get(c.name) || []).find((h) => h.person === x.person);
    if (!before || before.party === x.party || !w.isParty(before.party)) return [];
    const values = { name: x.name, old: w.party(before.party), year: before.year, seat: c.name };
    return [w.isParty(x.party) ? w.say('extra.kept-for', { ...values, new: w.party(x.party) }) : w.say('extra.kept', { ...values, new: w.aMember(x.party) })];
  }));
  return out.length <= 2 ? sentences(out) : '';
}

/** Parties that had seats and won none. @param {Case} c */
function lostAll({ w, e, prev, shown }) {
  if (!prev || e.seats !== prev.seats) return '';
  const year = prev.date.slice(0, 4);
  const big = (/** @type {string} */ p) => share(e, p) >= w.setting('no_seats_vote_share');
  const gone = ranked(prev, w.isParty).filter(([p, n]) => w.isParty(p) && !e.bySeats[p] && e.votes[p]
    && (n >= w.setting('lost_all_from') || big(p)) && !(n === 1 && shown.has(p)));
  const [first, second] = gone;
  if (first && second && gone.length === 2) return w.say('extra.lost-all-two', { party: w.party(first[0]), before: small(first[1]), party2: w.party(second[0]), before2: small(second[1]), year });
  return sentences(gone.map(([p, n]) => (big(p)
    ? w.say('extra.lost-all-share', { party: w.party(p), before: seatsInWords(n), year, share: shareText(e.votes[p] || 0, e.validVotes) })
    : w.say('extra.lost-all', { party: w.party(p), before: seatsInWords(n), year }))));
}

/** Parties with votes but no seats. @param {Case} c */
function noSeats({ w, e, prev }) {
  return sentences(byVotes(w, e).filter(([p]) => !e.bySeats[p] && share(e, p) >= w.setting('no_seats_vote_share') && !prev?.bySeats[p])
    .map(([p, v]) => w.say('extra.no-seats', { party: w.party(p), share: shareText(v, e.validVotes) })));
}

/** A party back after an election without seats. @param {Case} c */
function returned({ w, e, prev, shown }) {
  if (!prev) return '';
  const least = w.words.bodies[e.body]?.returnedFrom || 1;
  const out = ranked(e, w.isParty).filter(([p, n]) => w.isParty(p) && !prev.bySeats[p] && n >= least && !shown.has(p) && earlier(e).some((x) => x.bySeats[p]));
  const [only] = out;
  return only && out.length === 1 ? w.say('extra.returned', { party: w.party(only[0]), year: prev.date.slice(0, 4), now: small(only[1]) }) : '';
}

/** Parties' first seats in the series. @param {Case} c */
function firstSeats(c) {
  const { w, e, prev } = c;
  if (!prev) return '';
  const least = e.kind === 'district' ? (w.setting('new_party_council') * e.seats) / 100 : 1;
  const top = largest(w, e);
  const later = e.series.slice(e.series.indexOf(e) + 1);
  const added = ranked(e, w.isParty).map(([p, n]) => ({ p, n })).filter(({ p, n }) => w.isParty(p) && n >= least && p !== top
    && !earlier(e).some((x) => x.bySeats[p]) && !(w.facts.wonBefore[e.body] || []).includes(p)
    // Worth a sentence only where the party lasted: it won seats again, or this is the latest election.
    && !w.words.notNewParties.includes(p) && (!later.length || later.some((x) => x.bySeats[p])));
  const [only] = added;
  if (!only) return '';
  if (added.length === 1 && only.n === 1) return w.say(`${own(c)}.first-seats-one`, { party: w.party(only.p), ...firstWords(c) });
  return w.say(`${own(c)}.first-seats-many`, { parties: joined(added.map(({ p }) => w.party(p))), ...firstWords(c) });
}

/** The biggest gain and the biggest loss. @param {Case} c */
function changes({ w, e, prev }) {
  if (!prev || prev.seats !== e.seats) return '';
  const rows = [...new Set([...Object.keys(e.bySeats), ...Object.keys(prev.bySeats)])].filter(w.isParty)
    .map((p) => ({ p, d: (e.bySeats[p] || 0) - (prev.bySeats[p] || 0) })).sort((a, b) => b.d - a.d || (a.p < b.p ? 1 : -1));
  const [up, down] = [rows[0], rows.at(-1)];
  if (!up || !down) return '';
  const bar = (w.setting(e.kind === 'district' ? 'big_change_council' : 'big_change_parliament') * e.seats) / 100;
  // A total sources disagree on gives no gain or loss either: only the other party's change is stated.
  const stated = (/** @type {{ p: string }} */ { p }) => !e.withheld.has(p) && !prev.withheld.has(p);
  const gain = stated(up) ? up.d : 0;
  const loss = stated(down) ? -down.d : 0;
  if (Math.max(gain, loss) < bar) return '';
  const year = prev.date.slice(0, 4);
  // Beside the big change, the other one is named only if it was at least half that bar.
  if (gain < bar / 2) return w.say('extra.changes-down', { year, down_party: w.party(down.p), down: seatsInWords(loss) });
  if (loss < bar / 2) return w.say('extra.changes-up', { year, up_party: w.party(up.p), up: seatsInWords(gain) });
  return w.say('extra.changes', { year, up_party: w.party(up.p), up: seatsInWords(gain), down_party: w.party(down.p), down: small(loss) });
}

/** The lowest or highest turnout in the unbroken run of elections with every seat contested. @param {Case} c */
function turnout(c) {
  const { w, e } = c;
  /** @type {Tallied[]} */
  const run = [];
  for (const x of [...e.series].reverse()) {
    if (!x.allContested || !x.contests.every((k) => k.electorate)) break;
    run.push(x);
  }
  if (!run.includes(e) || run.length < 4) return '';
  const parts = (/** @type {Tallied} */ x) => ({ polled: x.contests.reduce((n, k) => n + (k.totalPoll || k.validPoll || 0), 0), all: x.contests.reduce((n, k) => n + (k.electorate || 0), 0) });
  const rate = (/** @type {Tallied} */ x) => parts(x).polled / parts(x).all;
  const rest = run.filter((x) => x !== e).map(rate);
  const key = rate(e) < Math.min(...rest) ? 'extra.turnout-low' : rate(e) > Math.max(...rest) ? 'extra.turnout-high' : '';
  const since = run.length < e.series.length ? w.say('extra.turnout-since', { year: /** @type {Tallied} */ (run.at(-1)).date.slice(0, 4) }) : '';
  return key && w.say(key, { turnout: shareText(parts(e).polled, parts(e).all), series: seriesOf(c), since });
}

/** The rules, by the name the words' `extras` lists use. @type {Record<string, (c: Case) => string>} */
export const EXTRA_RULES = {
  seats, 'new-system': newSystem, 'first-largest': firstLargest, blocs, 'votes-not-seats': votesNotSeats, defeats,
  'lost-all': lostAll, 'no-seats': noSeats, returned, 'first-seats': firstSeats, changes, kept, turnout
};

/**
 * The extra sentences: the body's rules in order, up to the limit. A sitting First Minister, Prime
 * Minister or party leader who lost a seat comes before every other (owner, 20 December 2026).
 * @param {Writer} w
 * @param {Tallied} e
 * @param {readonly string[]} rules
 * @returns {string[]}
 */
export function extraSentences(w, e, rules) {
  const prev = previous(e);
  const lost = prev && rules.includes('defeats') ? defeatsOf(w, e, prev) : [];
  /** @type {Case} */
  const c = { w, e, prev, defeats: lost, shown: new Set() };
  const first = lost.some((d) => w.officeOf(d.who, e.date)) ? ['defeats'] : [];
  /** @type {string[]} */
  const out = [];
  for (const name of new Set([...first, ...rules])) {
    if (out.length >= w.setting('most_extra_sentences')) break;
    const rule = EXTRA_RULES[name];
    if (!rule) throw new Error(`no rule "${name}" for the extra sentences`);
    const text = rule(c);
    if (text) out.push(text);
  }
  return out;
}
