/**
 * The figures the Northern Ireland elections' results texts are filled from, read from the records
 * build (the election manifest and its result bundles), the offices registry and the election
 * context registry. Nothing is worded here; the same records give the same facts. The shapes are
 * packages/core/src/election-text/facts.mjs's.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ELECTION_MANIFEST, localPathForUrl } from '@civgraph/loader/paths.mjs';
import { buildNiLocalGroupEntry, groupNiLocalRounds, isIrelandLocalYear, isNiLocalCouncilRound, NI_COUNCIL_SLUGS, niLocalGroupKey } from '@civgraph/map/ni-local-groups.mjs';
import { NOT_RECORDED } from '@civgraph/core/election-text/facts.mjs';
import { isUncontestedResult } from '@civgraph/core/unopposed.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { allTenures, officesById } from '@civgraph/registries/offices.mjs';

/** @typedef {import('@civgraph/core/election-text/facts.mjs').Facts} Facts */
/** @typedef {import('@civgraph/core/election-text/facts.mjs').ElectionFacts} ElectionFacts */
/** @typedef {import('@civgraph/core/election-text/facts.mjs').Contest} Contest */
/** @typedef {import('@civgraph/core/election-text/facts.mjs').CouncilRound} CouncilRound */
/** @typedef {import('@civgraph/core/election-text/facts.mjs').Tenure} Tenure */
/** @typedef {{ key: string, body: string, bodySlug: string, date: string, kind: string, displayTitle: string, resultUrl: string, isByElection?: boolean }} Entry a manifest election */
/**
 * A contest of a result bundle, as far as the texts read it.
 * @typedef {{
 *   constituency: string, seatsTotal?: number | null, electorate?: number | null, totalPoll?: number | null, validPoll?: number | null,
 *   votingSystem?: string | null, contestStatus?: string | null, countNumbers?: unknown[], localBody?: string | null,
 *   candidates?: { personId?: string | number | null, name: string, party?: string, partyId?: string | null, firstPrefs?: number | null, elected?: boolean }[],
 *   forum?: { rows: { party: string, allocated_seats: number }[] } | null
 * }} BundleContest
 */

const UK = 'house-of-commons-of-the-united-kingdom';
const ASSEMBLY = 'northern-ireland-assembly';
/** The House of Commons: Northern Ireland's first general election, and the Assembly of today's first. */
const NI_FROM = '1922-11-15';
const ASSEMBLY_FROM = '1998';
/** The 1918 general election, filed as the election of the First Dáil: it was also the House of Commons'. */
const ELECTION_1918 = 'dail-eireann__1918-12-14';
/** Fifteen by-elections on one day, filed as one election. */
const BY_ELECTIONS_1986 = `${UK}__1986-01-23`;
const DISTRICTS = 'local-government-local-government-districts__';
const REFERENDUMS = 'northern-ireland-referendum';
/** The bodies whose general elections are described, with the House of Commons and the districts. */
const PARLIAMENTS = ['parliament-of-northern-ireland', ASSEMBLY, 'northern-ireland-constitutional-convention', 'northern-ireland-forum-for-political-dialogue'];
/** Whether the general elections of a body count its parliaments: "the 7th Parliament of Northern Ireland". */
const NUMBERED = new Set(['parliament-of-northern-ireland', ASSEMBLY]);
const PRIME_MINISTER = 'Prime Minister of Northern Ireland';

/** The council's slug without its aldermanic bench. @param {string} slug */
const councilOf = (slug) => slug.replace(/-aldermen$/, '');
/** "House of Commons 1922": the plain order of keys and dates. @param {{ date: string }} a @param {{ date: string }} b */
const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

/**
 * @param {string} root the repository
 * @returns {Facts}
 */
export function readElectionFacts(root) {
  const read = (/** @type {string} */ rel) => JSON.parse(readFileSync(path.join(root, rel), 'utf8'));
  /** @type {Entry[]} */
  const entries = JSON.parse(readFileSync(ELECTION_MANIFEST, 'utf8')).elections;
  const byKey = new Map(entries.map((e) => [e.key, e]));
  const words = loadRegistry('election-text', { root });

  /** @param {Entry} entry @returns {BundleContest[]} */
  const bundle = (entry) => JSON.parse(readFileSync(/** @type {string} a results address is a local path */ (localPathForUrl(entry.resultUrl)), 'utf8')).results || [];
  /** @param {Entry} entry @returns {Contest[]} */
  const contestsOf = (entry) => bundle(entry).map(contestFacts);
  /** A council round's contests: its members by party, without the candidates. @param {Entry} entry */
  const seatsOnly = (entry) => contestsOf(entry).map(({ candidates = [], ...contest }) => ({ ...contest, members: countBy(candidates.filter((x) => x.elected).map((x) => x.party)) }));
  const generals = (/** @type {string} */ body) => entries.filter((e) => e.bodySlug === body && e.kind === 'general' && e.key !== BY_ELECTIONS_1986).sort(byDate);

  /** @type {ElectionFacts[]} */
  const elections = [];
  const add = (/** @type {ElectionFacts['kind']} */ kind, /** @type {Entry} */ entry, /** @type {Partial<ElectionFacts>} */ more) => {
    elections.push({ key: entry.key, kind, body: entry.bodySlug, date: entry.date.slice(0, 10), title: entry.displayTitle, ...more });
  };

  // The House of Commons. A Parliament's number counts the general elections back to the Union.
  const uk = generals(UK);
  const union = entries.filter((e) => e.bodySlug === UK && e.kind === 'union').length;
  const dates = [...uk.map((e) => e.date), ...(byKey.has(ELECTION_1918) ? [byKey.get(ELECTION_1918)?.date || ''] : [])].sort();
  const places = new Set();
  for (const entry of uk.filter((e) => e.date >= NI_FROM)) {
    const contests = contestsOf(entry);
    for (const c of contests) places.add(c.name);
    add('parliament', entry, { number: union + dates.indexOf(entry.date) + 1, contests });
  }
  const westminsterByElections = entries.filter((e) => e.bodySlug === UK && e.kind === 'by-election' && e.date > NI_FROM).sort(byDate)
    .map((e) => ({ key: e.key, date: e.date, contests: contestsOf(e).filter((c) => places.has(c.name)) })).filter((e) => e.contests.length);
  const day1986 = byKey.get(BY_ELECTIONS_1986);
  if (day1986) add('by-elections', day1986, { title: '1986 Northern Ireland by-elections', contests: contestsOf(day1986) });
  // Parties that won an Irish seat before Northern Ireland's elections began, so that "for the first time" is never claimed for them.
  const wonBefore = new Set(entries.filter((e) => (e.bodySlug === UK && e.date < NI_FROM) || e.key === ELECTION_1918)
    .flatMap((e) => bundle(e).flatMap((c) => (c.candidates || []).flatMap((x) => (x.elected && x.partyId ? [x.partyId] : [])))));

  for (const body of PARLIAMENTS) {
    let number = 0;
    for (const entry of generals(body)) {
      // The assemblies of 1973 and 1982 were bodies of their own; today's starts in 1998.
      const own = body === ASSEMBLY && entry.date < ASSEMBLY_FROM;
      if (NUMBERED.has(body) && !own) number += 1;
      add('parliament', entry, { body: own ? `${body}.unnumbered` : body, number: own ? null : number || null, contests: contestsOf(entry) });
    }
  }
  for (const entry of entries.filter((e) => e.key.startsWith(DISTRICTS) && e.kind === 'general').sort(byDate)) add('district', entry, { contests: seatsOnly(entry) });
  for (const entry of entries.filter((e) => e.bodySlug === REFERENDUMS).sort(byDate)) {
    add('referendum', entry, { question: questionOf(root, entry), contests: contestsOf(entry).map((c) => ({ ...c, candidates: (c.candidates || []).map((x) => ({ ...x, party: x.name.toLowerCase() })) })) });
  }

  // The councils of 1921 to 1972: one entry for each year that has a page (the years with a
  // general round: a council's by-election is a record of its own, owner, 13 December 2026).
  const byElections = entries.filter((e) => e.kind === 'by-election' && !isNiLocalCouncilRound(e) && NI_COUNCIL_SLUGS.has(councilOf(e.bodySlug || '')));
  for (const [year, rounds] of groupNiLocalRounds(/** @type {(Entry & Record<string, unknown>)[]} */ (entries))) {
    if (isIrelandLocalYear(year)) continue;
    const file = `render/metadata/ni-local/${year}.json`;
    /** @type {{ bodySlug: string }[]} */
    const missing = existsSync(path.join(root, file)) ? read(file).missing : [];
    const all = [...rounds, ...byElections.filter((e) => e.date.startsWith(`${year}`))];
    elections.push({
      key: niLocalGroupKey(year), kind: 'council-year', body: 'ni-local', date: String(year), title: buildNiLocalGroupEntry(year, rounds).displayTitle,
      rounds: all.map((e) => ({ key: e.key, council: councilOf(e.bodySlug), name: e.body, date: e.date, kind: e.kind, systems: [...new Set(bundle(e).map((c) => c.votingSystem || ''))] })),
      councilsMissing: [...new Set(missing.map((m) => councilOf(m.bodySlug)))].sort()
    });
  }

  const context = loadRegistry('election-context', { root });
  return {
    elections, westminsterByElections, wonBefore: { [UK]: [...wonBefore].sort() },
    otherPolls: entries.filter((e) => e.bodySlug in words.otherPolls && e.kind === 'general').sort(byDate).map((e) => ({ key: e.key, body: e.bodySlug, date: e.date.slice(0, 10) })),
    linkedReferendums: Object.fromEntries(Object.values(words.referendums.linked).flatMap((key) => {
      const entry = byKey.get(key);
      return entry ? [[key, contestsOf(entry)]] : [];
    })),
    governments: context.governments.filter((g) => g.body === ASSEMBLY).map((g) => ({ appointed: g.appointed, head: g.head, deputy: g.deputy || '' })).sort((a, b) => (a.appointed < b.appointed ? -1 : 1)),
    ...officeFacts(root, read, elections)
  };
}

/** @param {BundleContest} c @returns {Contest} */
function contestFacts(c) {
  const candidates = (c.candidates || []).map((x) => ({
    person: x.personId ? String(x.personId) : null, name: x.name, party: x.partyId || /** @type {string} */ (NOT_RECORDED[1]), label: x.party || '', votes: x.firstPrefs ?? null, elected: Boolean(x.elected)
  }));
  /** @type {Contest} */
  const contest = {
    name: c.constituency, seats: c.seatsTotal || 0, uncontested: isUncontestedResult(/** @type {Parameters<typeof isUncontestedResult>[0]} */ (c)), system: c.votingSystem || null,
    counts: (c.countNumbers || []).length, electorate: c.electorate ?? null, totalPoll: c.totalPoll ?? null, validPoll: c.validPoll ?? null, council: c.localBody || null, candidates
  };
  if (!c.forum) return contest;
  // The 1996 Forum: seats went to party lists, several to a list.
  const seats = new Map(c.forum.rows.map((r) => [r.party, r.allocated_seats]));
  return { ...contest, listSeats: Object.fromEntries(candidates.filter((x) => x.elected).map((x) => [x.party, seats.get(x.label) || 0])), regional: c.constituency === 'Northern Ireland' };
}

/** @param {string[]} items @returns {Record<string, number>} */
function countBy(items) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const item of items) out[item] = (out[item] || 0) + 1;
  return out;
}

/** The question a referendum asked, as its source files give it. @param {string} root @param {Entry} entry */
function questionOf(root, entry) {
  const dir = path.join(root, 'data/elections-source/data/elections', REFERENDUMS, entry.key.split('__')[1] || '');
  const questions = new Set(readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('_')).map((f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')).topic));
  if (questions.size !== 1) throw new Error(`${entry.key}: ${questions.size} questions in its source files`);
  return String([...questions][0]);
}

/**
 * Who held the offices the texts name: the Prime Ministers of Northern Ireland, the Chief Executive
 * of 1974, and the leaders and presidents of parties.
 * @param {string} root
 * @param {(rel: string) => any} read
 * @param {ElectionFacts[]} elections
 * @returns {Pick<Facts, 'primeMinisters' | 'chiefExecutives' | 'partyOffices'>}
 */
function officeFacts(root, read, elections) {
  const registry = loadRegistry('offices', { root });
  const offices = officesById(registry);
  const tenures = allTenures(registry);
  // A holder's name as an election of their own has it, without a title: "James Craig".
  const nameOf = (/** @type {string} */ person) => {
    const names = elections.flatMap((e) => (e.contests || []).flatMap((c) => (c.candidates || []).filter((x) => x.person === person).map((x) => x.name.split(',')[0] || x.name)));
    if (!names[0]) throw new Error(`no election names the office holder ${person}`);
    return names[0];
  };
  const holders = (/** @type {string} */ officeId) => tenures.filter((t) => t.officeId === officeId).map((t) => ({ person: String(t.personId), start: t.start, end: t.end }));

  // The early Prime Ministers' years are in a reference work; the later dates, to the month, among the tenures.
  /** @type {Map<string, Tenure>} */
  const pms = new Map();
  /** @type {Record<string, { value: string, start?: string, end?: string }[]>} */
  const people = read('data/elections/persons/reference-offices.json').people;
  for (const [person, held] of Object.entries(people)) for (const o of held) if (o.value === PRIME_MINISTER) pms.set(person, { person, start: o.start || null, end: o.end || null });
  for (const t of holders('ni-prime-minister')) {
    const known = pms.get(t.person);
    const finer = (/** @type {string | null | undefined} */ a, /** @type {string | null} */ b) => ((b || '').length > (a || '').length ? b : a || null);
    pms.set(t.person, { person: t.person, start: finer(known?.start, t.start), end: finer(known?.end, t.end) });
  }
  return {
    primeMinisters: [...pms.values()].filter((t) => t.start).map((t) => ({ ...t, name: nameOf(t.person) })).sort((a, b) => (String(a.start) < String(b.start) ? -1 : 1)),
    chiefExecutives: holders('ni-executive-chief-executive').map((t) => ({ ...t, name: nameOf(t.person) })),
    partyOffices: tenures.flatMap((t) => {
      const office = offices.get(t.officeId);
      if (!office?.partyId || (office.kind !== 'party-leader' && office.kind !== 'party-president')) return [];
      return [{ person: String(t.personId), office: t.officeId, kind: office.kind, party: office.partyId, start: t.start, end: t.end }];
    })
  };
}
