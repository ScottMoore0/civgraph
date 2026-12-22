/**
 * The results texts of Northern Ireland elections: plain sentences filled in from the records by
 * rule (owner, 20 December 2026). Each is credited "Generated from Civgraph's records" (the words'
 * `credit`); nothing here is written by a model, and the same records always give the same text.
 * The sentences and settings are in data/registries/election-text.json. Pure.
 */
import { commonest, previous, ranked, talliedElections } from './facts.mjs';
import { defeatsOf, EXTRA_RULES, extraSentences, systemOf } from './extras.mjs';
import { UnnamedPartyError, writer } from './writer.mjs';
import { byText, capital, daysBetween, joined, longDate, monthText, monthsBetween, ordinal, sentences, shareText, small, spelled } from './words.mjs';

/** @typedef {import('./facts.mjs').Facts} Facts */
/** @typedef {import('./facts.mjs').Words} Words */
/** @typedef {import('./facts.mjs').Tallied} Tallied */
/** @typedef {import('./facts.mjs').CouncilRound} CouncilRound */
/** @typedef {import('./facts.mjs').WithheldFigure} WithheldFigure */
/** @typedef {import('./facts.mjs').Wording} Wording */
/** @typedef {import('./writer.mjs').Writer} Writer */

// ---- Openings

/** The Northern Ireland polls an opening may mention: date, name and which poll it is. @param {Writer} w */
function pollsOf(w) {
  const { bodies, referendums, districtPoll, otherPolls } = w.words;
  return [
    ...w.elections.flatMap((e) => {
      const name = e.kind === 'parliament' ? bodies[e.body]?.poll : e.kind === 'district' ? districtPoll : e.kind === 'referendum' ? referendums.polls[e.key] : '';
      return name ? [{ date: e.date, name, key: e.key }] : [];
    }),
    ...w.facts.otherPolls.map((p) => ({ date: p.date, name: otherPolls[p.body] || '', key: '' }))
  ];
}

/** An opening with its addition after a comma: the first of these that applies. @param {Writer} w @param {Tallied} e @param {string} opening */
function opened(w, e, opening) {
  const end = (/** @type {string} */ id, /** @type {Record<string, string | number>} */ values) => `${opening}, ${w.say(id, values)}.`;
  const others = pollsOf(w).filter((p) => p.key !== e.key && p.name);
  const same = others.filter((p) => p.date === e.date).map((p) => p.name);
  if (same.length) return end('addition.same-day', { polls: joined(same) });
  const prev = previous(e);
  if (prev) {
    const months = monthsBetween(prev.date, e.date);
    if (months <= w.setting('short_gap_months')) return end('addition.short-gap', { months: small(months) });
    if (months >= 12 * w.setting('long_gap_years')) return end('addition.long-gap', { year: prev.date.slice(0, 4) });
  }
  const [near] = others.map((p) => ({ name: p.name, days: daysBetween(p.date, e.date) })).filter((p) => Math.abs(p.days) <= w.setting('near_poll_days'))
    .sort((a, b) => Math.abs(a.days) - Math.abs(b.days) || byText(a.name, b.name));
  if (near) return end(near.days > 0 ? 'addition.before' : 'addition.after', { days: small(Math.abs(near.days)), polls: near.name });
  return `${opening}.`;
}

// ---- Parliaments, assemblies, the Convention and the Forum

/** Seats filled without a contest: always given, straight after the results. @param {Writer} w @param {Tallied} e */
function uncontested(w, e) {
  const without = e.contests.filter((c) => c.uncontested);
  const n = without.reduce((sum, c) => sum + c.seats, 0);
  const all = e.contests.length;
  if (!n) return '';
  const { uncontestedBy, uncontestedRecord, series } = /** @type {Words['bodies'][string]} describe() has checked it */ (w.words.bodies[e.body]);
  if (uncontestedBy === 'constituency' && all !== e.seats) return w.say(without.length > 1 ? 'extra.uncontested-constituencies' : 'extra.uncontested-one', { Number: capital(spelled(without.length)), all });
  if (without.length <= 2 && n > without.length) return w.say('extra.uncontested-named', { names: joined(without.map((c) => c.name)), was: without.length === 1 ? 'was' : 'were' });
  if (n === 1) return w.say('extra.uncontested-one-seat', { all: e.seats });
  const unopposed = (/** @type {Tallied} */ x) => x.contests.reduce((sum, c) => sum + (c.uncontested ? c.seats : 0), 0);
  const most = uncontestedRecord && e.series.every((x) => x === e || unopposed(x) < n);
  return w.say('extra.uncontested-seats', { Number: capital(spelled(n)), all: e.seats, record: most ? w.say('extra.uncontested-record', { series: series || '' }) : '' });
}

/** The Prime Ministers between this election and the next. @param {Writer} w @param {Tallied} e @param {string} end */
function primeMinisters(w, e, end) {
  const pms = w.facts.primeMinisters;
  const year = e.date.slice(0, 4);
  const when = (/** @type {{ start: string | null }} */ p) => longDate(String(p.start).slice(0, 7));
  const out = [];
  // The earlier dates of taking office are held to the year only, so whole years are compared.
  if (pms[0]?.start === year) out.push(w.say('government.first-pm', { name: pms[0].name }));
  const now = pms.filter((p) => p.start && p.start.slice(0, 4) < year && p.end && p.end > e.date.slice(0, p.end.length));
  if (now.length === 1) out.push(w.say('government.pm', { name: /** @type {{ name: string }} */ (now[0]).name }));
  const [next, second, third] = pms.filter((p) => p.start && e.date.slice(0, p.start.length) < p.start && p.start < end.slice(0, p.start.length));
  if (next && !second) out.push(w.say('government.pm-next', { name: next.name, date: when(next) }));
  if (next && second && !third) out.push(w.say('government.pm-next-two', { name: next.name, date: when(next), name2: second.name, date2: when(second) }));
  return out;
}

/** The first ministers the election led to. @param {Writer} w @param {Tallied} e @param {string} end */
function firstMinisters(w, e, end) {
  const { governments } = w.facts;
  const first = governments.find((g) => e.date < g.appointed && g.appointed < end);
  if (!first) {
    w.notes.push(`${e.title}: no First Minister's appointment is recorded between it and the next election`);
    return [];
  }
  const who = { head: first.head, deputy: first.deputy };
  const before = governments.filter((g) => g.appointed <= e.date).at(-1);
  if (before && before.head === who.head && before.deputy === who.deputy) return [w.say('government.first-ministers-again', who)];
  const late = daysBetween(e.date, first.appointed) > w.setting('late_appointment_days') ? w.say('government.late', { months: small(monthsBetween(e.date, first.appointed)) }) : '';
  return [w.say('government.first-ministers', { ...who, date: longDate(first.appointed.slice(0, 7)), late })];
}

/** Who governed afterwards: the last sentence. @param {Writer} w @param {Tallied} e @returns {string[]} */
function government(w, e) {
  const end = e.series[e.series.indexOf(e) + 1]?.date || '9999';
  switch (w.words.bodies[e.body]?.government) {
    case 'prime-ministers': return primeMinisters(w, e, end);
    case 'first-ministers': return firstMinisters(w, e, end);
    case 'chief-executive': return w.facts.chiefExecutives.flatMap((t) => {
      const days = t.start ? daysBetween(e.date, t.start) : 0;
      if (!t.start || !t.end || days <= 0 || days > 365) return [];
      return [w.say('government.chief-executive', { name: t.name, start: longDate(t.start.slice(0, 7), t.start.slice(0, 4) !== t.end.slice(0, 4)), end: longDate(t.end.slice(0, 7)) })];
    });
    default: return [];
  }
}

/** A general election. @param {Writer} w @param {Tallied} e */
function parliament(w, e) {
  const body = w.words.bodies[e.body];
  if (!body) throw new Error(`no words for ${e.body} in data/registries/election-text.json bodies`);
  const won = Object.values(e.bySeats).reduce((n, v) => n + v, 0);
  if (won !== e.seats) throw new Error(`${e.title}: ${won} members recorded for ${e.seats} seats`);
  const last = body.lastOpening && e.series.at(-1) === e;
  const opening = w.fill(last ? /** @type {string} */ (body.lastOpening) : body.opening, { nth: e.number ? ordinal(e.number) : '', year: e.date.slice(0, 4) }, `bodies.${e.body}`);
  const lists = e.contests.filter((c) => c.regional);
  const constituencies = e.contests.length - lists.length;
  const values = { number: e.seats, members: body.members, constituencies };
  const many = e.contests.length !== e.seats;
  const rows = ranked(e, w.isParty);
  const [top] = rows;
  let results;
  if (lists.length) {
    const second = lists.reduce((n, c) => n + Object.values(c.listSeats || {}).reduce((a, b) => a + b, 0), 0);
    results = w.say('results.list-two-tiers', { ...values, first: e.seats - second, second, list: w.seatList(e) });
  } else if (top && rows.length === 1 && w.isParty(top[0])) {
    const share = e.allContested ? w.say('results.one-party-share', { share: shareText(e.votes[top[0]] || 0, e.validVotes) }) : '';
    results = w.say(many ? 'results.one-party-constituencies' : 'results.one-party', { ...values, party: w.party(top[0]), share });
  } else results = w.say(many ? 'results.list-constituencies' : 'results.list', { ...values, list: w.seatList(e) });
  return [opened(w, e, opening), results, uncontested(w, e), ...extraSentences(w, e, body.extras), ...government(w, e)];
}

/** The by-elections of 23 January 1986. @param {Writer} w @param {Tallied} e */
function byElections(w, e) {
  const last = w.elections.filter((x) => x.kind === 'parliament' && x.body === e.body && x.date < e.date).sort((a, b) => byText(a.date, b.date)).at(-1);
  const body = w.words.bodies[e.body];
  if (!last || !body) return [];
  const defeats = EXTRA_RULES['defeats'];
  return [
    w.say('results.by-elections', { date: longDate(e.date), number: e.contests.length, all: last.contests.length }),
    w.say('results.by-elections-list', { number: e.seats, members: body.members, list: w.seatList(e) }),
    defeats ? defeats({ w, e, prev: last, defeats: defeatsOf(w, e, last), shown: new Set() }) : ''
  ];
}

// ---- The district councils (1973 on)

/** @param {Writer} w @param {Tallied} e */
function district(w, e) {
  const prev = previous(e);
  const councils = (/** @type {Tallied} */ x) => new Set(x.contests.map((c) => c.council)).size;
  const kind = !prev ? 'opening-first' : councils(prev) !== councils(e) ? 'opening-new' : e.seats > prev.seats ? 'opening-up' : 'opening';
  const out = [opened(w, e, w.say(`district.${kind}`, { councils: councils(e), seats: e.seats, before: prev?.seats || '', old_councils: prev ? councils(prev) : '' }))];
  if (!prev) {
    // The councils these replaced: the system at the last round before them.
    const rounds = w.elections.filter((x) => x.kind === 'council-year' && generals(x).length).sort((a, b) => byText(a.date, b.date)).at(-1);
    const old = commonest((rounds ? generals(rounds) : []).flatMap((r) => r.systems.map((s) => w.words.systems[s] || '')));
    if (old && old !== systemOf(w, e)) out.push(w.say('district.system', { old }));
  }
  const rows = ranked(e, w.isParty).filter(([p]) => w.isParty(p)).slice(0, w.setting('parties_named'));
  // A total in words a person approved is a sentence of its own, before the other parties'.
  for (const [p, n] of rows) if (e.wordings.has(p)) out.push(`${w.say(/** @type {string} */ (e.wordings.get(p)), { party: w.party(p), n, seats: e.seats, share: shareText(n, e.seats) })}.`);
  const rest = rows.filter(([p]) => !e.wordings.has(p));
  if (rest.length) out.push(`${joined(rest.map(([p, n], i) => w.say(`district.${i ? 'others' : 'parties'}${e.withheld.has(p) ? '-no-figure' : ''}`, { party: w.party(p), n, share: shareText(n, e.seats) })))}.`);
  out.push(...extraSentences(w, e, ['first-largest', 'first-seats', 'changes']));
  const without = e.contests.filter((c) => c.uncontested);
  if (without.length) {
    const areas = without.map((c) => (c.name.startsWith(c.council || '') ? c.name : w.say('district.area', { name: c.name, council: c.council || '' })));
    out.push(w.say('district.uncontested', { Number: capital(spelled(without.reduce((n, c) => n + c.seats, 0))), areas: joined(areas) }));
  }
  return out;
}

// ---- The councils of 1921 to 1972: which voted, and when

/** The rounds of a year that were not by-elections. @param {{ rounds?: CouncilRound[] }} e */
const generals = (e) => (e.rounds || []).filter((r) => r.kind === 'general');
/** "Larne Borough Council": a name without its note. @param {CouncilRound} r */
const councilName = (r) => r.name.split(' (')[0] || r.name;
/** @param {Writer} w @param {string} slug */
const councilKind = (w, slug) => {
  const { kinds } = w.words.councils;
  return /** @type {typeof kinds[number]} one kind has no suffix, for the rest */ (kinds.find((k) => k.suffix && slug.endsWith(k.suffix)) || kinds.find((k) => !k.suffix));
};

/** "on 18 May 1949", "mainly on 2 June 1949", "in May and June 1936". @param {Writer} w @param {CouncilRound[]} rounds @param {string} year */
function roundDates(w, rounds, year) {
  const dates = rounds.map((r) => r.date).filter((d) => d.length === 10);
  const top = commonest(dates);
  const n = dates.filter((d) => d === top).length;
  if (top && !w.words.councils.nominalDays.value.includes(Number(top.slice(8))) && n >= 0.8 * dates.length) return w.say(n === dates.length ? 'dates.exact' : 'dates.mainly', { date: longDate(top) });
  const months = [...new Set(dates.map((d) => d.slice(5, 7)))].sort(byText).filter((m) => dates.filter((d) => d.slice(5, 7) === m).length >= 0.1 * dates.length);
  return w.say('dates.months', { months: joined(months.map(monthText)), year });
}

/** "in March and May 1936", "between March and October 1936". @param {Writer} w @param {CouncilRound[]} rounds @param {string} year */
function byElectionDates(w, rounds, year) {
  const months = [...new Set(rounds.map((r) => r.date.slice(5, 7)))].filter(Boolean).sort(byText).map(monthText);
  if (months.length > 2) return w.say('dates.between', { first: months[0] || '', last: months.at(-1) || '', year });
  return w.say('dates.months', { months: joined(months), year });
}

/** Dates whose year another date of the sentence, or the one before it, gives. @param {string} dates @param {string} year */
const withoutYear = (dates, year) => (dates.endsWith(` ${year}`) ? dates.slice(0, -year.length - 1) : dates);

/** A year of council elections: the councils that voted and when, and no result (owner, 20 December 2026). @param {Writer} w @param {Tallied} e */
function councilYear(w, e) {
  const year = e.date.slice(0, 4);
  const rounds = generals(e);
  const named = w.setting('councils_named');
  /** @type {Map<string, string>} */
  const councils = new Map([...rounds.map((r) => /** @type {[string, string]} */ ([r.council, councilName(r)])), ...(e.councilsMissing || []).map((s) => /** @type {[string, string]} */ ([s, '']))]);
  const out = [];
  const voted = [...councils.values()].sort(byText);
  const rural = rounds.filter((r) => councilKind(w, r.council).rural);
  const urban = rounds.filter((r) => !councilKind(w, r.council).rural);
  if (voted.length <= named && voted.every(Boolean)) out.push(w.say(voted.length === 1 ? 'councils.opening-named-one' : 'councils.opening-named', { list: joined(voted), dates: roundDates(w, rounds, year) }));
  else if (rural.length) {
    const breakdown = joined(w.words.councils.kinds.flatMap((k) => {
      const n = [...councils.keys()].filter((s) => councilKind(w, s) === k).length;
      return n ? [`${n} ${n === 1 ? k.one : k.many}`] : [];
    }));
    // The year is given once, with the second date.
    out.push(w.say('councils.opening', { number: councils.size, breakdown, urban_dates: withoutYear(roundDates(w, urban, year), year), rural_dates: roundDates(w, rural, year) }));
  } else out.push(w.say('councils.opening-urban', { number: councils.size, dates: roundDates(w, rounds, year) }));
  const by = (e.rounds || []).filter((r) => r.kind !== 'general');
  if (by.length) {
    const names = [...new Map(by.map((r) => [r.council, councilName(r)])).values()].sort(byText);
    const id = `councils.also${by.length === 1 ? '-one' : names.length > named ? '-many' : ''}`;
    out.push(w.say(id, { list: joined(names), number: small(names.length), dates: withoutYear(byElectionDates(w, by, year), year) }));
  }
  return out;
}

// ---- Referendums

/** @param {Writer} w @param {Tallied} e */
function referendum(w, e) {
  const { ukWide, areaWord, linked } = w.words.referendums;
  const turnout = shareText(e.contests.reduce((n, c) => n + (c.totalPoll || 0), 0), e.contests.reduce((n, c) => n + (c.electorate || 0), 0));
  const out = [opened(w, e, w.say(ukWide.includes(e.key) ? 'referendum.opening-uk' : 'referendum.opening', { question: e.question || '' })), w.say('referendum.result', { turnout, ...twoShares(e.votes) })];
  if (e.contests.length > 1) {
    const first = commonest(Object.entries(e.votes).sort(([, a], [, b]) => b - a).map(([p]) => p));
    const won = e.contests.filter((c) => c.candidates?.some((x) => x.party === first && x.elected)).length;
    out.push(w.say('referendum.areas', { first: capital(first), won: small(won), all: small(e.contests.length), area_word: areaWord[e.key] || '' }));
  }
  const other = linked[e.key];
  if (other) {
    /** @type {Record<string, number>} */
    const votes = {};
    for (const c of w.facts.linkedReferendums[other] || []) for (const x of c.candidates || []) votes[x.name.toLowerCase()] = (votes[x.name.toLowerCase()] || 0) + (x.votes || 0);
    out.push(w.say('referendum.linked-result', twoShares(votes)));
  }
  return out;
}

/** Yes before No, Remain before Leave, whichever won. @param {Record<string, number>} votes */
function twoShares(votes) {
  const [a, b] = 'yes' in votes ? ['yes', 'no'] : ['remain', 'leave'];
  const [first, second] = [votes[a] || 0, votes[b] || 0];
  return { first: capital(a), second: capital(b), first_share: shareText(first, first + second), second_share: shareText(second, first + second) };
}

// ---- Putting it together

const KINDS = { parliament, 'by-elections': byElections, district, 'council-year': councilYear, referendum };

/** Marks that meet: "..., an independent," closes its own comma unless another mark follows; straight quotes curled. @param {string} text */
function tidy(text) {
  return text.replaceAll(',,', ',').replaceAll(',.', '.').replaceAll('?”.', '?”').replace(/(^|[\s“(])'/g, '$1‘').replaceAll("'", '’');
}

/**
 * The results text of every election: its text, or the party the words have no name for.
 * @param {Facts} facts
 * @param {Words} words
 * @param {{ withheld?: readonly WithheldFigure[], wordings?: readonly Wording[], notes?: string[] }} [options]  withheld: party
 *   totals left unstated because sources disagree; wordings: totals stated in words a person approved;
 *   notes: filled with what a person should know
 * @returns {{ key: string, title: string, text: string, unnamedParty?: string, bySeats: Record<string, number> }[]}
 */
export function describeElections(facts, words, { withheld = [], wordings = [], notes = [] } = {}) {
  const elections = talliedElections(facts.elections, words, withheld, wordings);
  const w = writer(facts, elections, words, notes);
  return elections.map((e) => {
    const { key, title, bySeats } = e;
    try {
      return { key, title, text: tidy(sentences(KINDS[e.kind](w, e))), bySeats };
    } catch (error) {
      if (error instanceof UnnamedPartyError) return { key, title, text: '', unnamedParty: error.party, bySeats };
      throw error;
    }
  });
}
