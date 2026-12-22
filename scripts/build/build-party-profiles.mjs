#!/usr/bin/env node
/**
 * Party profiles for Browse: data/browse/party-profiles/<slug>.json, one per party record.
 *
 * Browse shows them on a party's page (site/browse/party.js renderPartyProfilePanels): a summary
 * with the founding and lineage timeline, the leaders, a seats-and-votes chart and table for
 * every body the party contested, its most-elected members and the sources.
 *
 * Built from what is already built or curated; nothing here calls out to the web:
 *   data/browse/parties.json, details/parties/<slug>.json   the party records and the party
 *                                                            rows of every election's summary
 *   data/browse/elections.json                              each election's body, kind, seats
 *                                                            and valid poll
 *   data/browse/person-shards/*.json                        every candidacy: contests,
 *                                                            candidates and members
 *   data/browse/party-names.json                            ballot-paper label -> party
 *   data/elections/parties/party_registry.json              curated dates (owner-supplied), and which party
 *                                                            is a subsidiary of which
 *   data/elections/parties/party-lineage.json               cited founding/split/rename events
 *   data/elections/parties/party-wikidata.json              Wikidata (CC0) facts, fetched by
 *                                                            scripts/ingest/wikipedia/fetch-party-wikidata.mjs
 *   the facts model (docs/facts-model.md, scripts/lib/facts-model.mjs):
 *     data/offices/                                         the party's offices and who held them
 *     data/elections/parties/party-events.json              cited founding, renaming, split ... events
 *   data/elections-source/data/elections_index.json         the party's own ballots (bodyType
 *     + render/metadata/elections-test2/<key>.json          "party-internal": leadership and
 *                                                            nomination contests) and their results
 *
 * Precedence for a date: the curated registry, then a cited lineage event, then Wikidata.
 * Every fact carries its source; a registry date also carries the citations of the party's cited
 * events (party-events.json, party-lineage.json) that give that date to its precision, and says
 * what they record (launched, a convention, formed by a split, deregistered ...; the name then).
 * A registry date that is only a candidacy-matching window (matchingWindowOnly) is not shown.
 * The profile is facts only, as the party pages are (owner, 29 Nov 2026): each event is a date, a
 * kind, a name, links and citations; no stored text, basis or note. Run after
 * scripts/build/build-browse-indexes.mjs (npm run build:browse).
 *
 * Usage: node scripts/build/build-party-profiles.mjs [--check]
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { BROWSE_DIR, ELECTION_BUNDLE_DIR } from '@civgraph/loader/paths.mjs';
import { browsePartySlugResolver, datedFactEvents, formatSpan, indexFactsModel, loadFactsModel, registryEntryOfPage } from '../lib/facts-model.mjs';
import { PARTY_EVENT_LABELS } from '@civgraph/core/party-events.mjs';
import { isPartyInternalBody } from '../lib/election-names.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { parentPartiesOf, subsidiariesOf } from '@civgraph/registries/parties.mjs';
import { partyCharts } from '@civgraph/registries/election-bodies.mjs';
import { firstGroup } from '@civgraph/registries/browser/body-groups.mjs';

const ROOT = process.cwd();
const BROWSE = BROWSE_DIR;
const OUT_DIR = path.join(BROWSE, 'party-profiles');
const CHECK = process.argv.includes('--check');
const NOTABLE_LIMIT = 15;
/** party-events.json's contest event types, as the timeline's contest kinds. @type {Record<string, string>} */
const CONTEST_KINDS = { 'first-contested': 'first-contest', 'last-contested': 'last-contest' };

/**
 * compact's result: a field that is null, undefined, '' or an empty array is dropped, so only a
 * number, a boolean or a non-empty string literal is sure to be there.
 * @template T
 * @typedef {[T] extends [number | boolean] ? true : [T] extends [string] ? (string extends T ? false : '' extends T ? false : true) : false} Kept
 */
/**
 * @template T
 * @typedef {{ [K in keyof T as Kept<T[K]> extends true ? K : never]: T[K] }
 *   & { [K in keyof T as Kept<T[K]> extends true ? never : K]?: Exclude<T[K], null | undefined> }} Compacted
 */
/** A party of parties.json. @typedef {{ slug: string, title?: string, previousSlugs?: string[] }} PartyItem */
/** An election's summary row for the party (details/parties/<slug>.json). @typedef {{ key: string, title?: string, date?: string, seats?: unknown, stood?: unknown, votes?: unknown, share?: unknown }} SummaryRow */
/** @typedef {{ seats?: unknown, validPoll?: unknown }} ElectionTotals */
/** An election of elections.json. @typedef {{ key: string, entryKind?: string, title?: string, date?: string, kind?: string, body?: string, totals?: ElectionTotals }} ElectionItem */
/**
 * A party of party_registry.json.
 * @typedef {{ id: string, type?: string, name?: string, shortName?: string, aliases?: (string | { string?: string } | null)[], source?: string, founded?: string,
 *   foundedPrecision?: string, foundedNote?: string, dissolved?: string, dissolvedPrecision?: string, matchingWindowOnly?: boolean, status?: string, nameHistory?: { name: string }[],
 *   splitFrom?: string | string[], predecessor?: string | string[], successor?: string | string[] }} RegistryEntity
 */
/** A related party of a lineage event, or the party it resolves to. @typedef {{ party?: string, slug?: string, title?: string, relation?: string }} RelatedParty */
/**
 * A cited event of party-lineage.json.
 * @typedef {{ party: string, kind?: string, date?: string, precision?: string, name?: string, formerName?: string, basis?: unknown, text?: string, note?: string,
 *   related?: RelatedParty[], citations?: unknown[] }} LineageEvent
 */
/** @typedef {{ events?: LineageEvent[], sources?: { irda?: string } }} LineageFile */
/** @typedef {{ date: string, precision?: string }} WdDate */
/** @typedef {{ civgraphSlug?: string, label?: string, qid?: string }} WdLink */
/** @typedef {{ name?: string, qid?: string, start?: { date?: string }, end?: { date?: string }, officeLabel?: string, office?: string }} WdLeader */
/**
 * A party's Wikidata match (party-wikidata.json).
 * @typedef {{ qid: string, label?: string, description?: string, enwiki?: string, inception?: WdDate & { refs?: { url?: string }[] }, dissolved?: WdDate,
 *   replaces?: WdLink[], replacedBy?: WdLink[], follows?: WdLink[], followedBy?: WdLink[], leaders?: WdLeader[], offices?: unknown,
 *   ideologies?: { label?: string, qid?: string }[], alignment?: { label?: string, qid?: string }[] }} WdMatch
 */
/** @typedef {{ matches?: Record<string, WdMatch>, retrieved?: string }} WikidataFile */
/** A candidacy of a person shard. @typedef {{ key?: string, party?: string, elected?: unknown, firstPrefs?: unknown, constituency?: string, year?: unknown, date?: string }} PersonElection */
/** A person of a person shard. @typedef {{ id: string | number, slug: string, name?: string, title?: string, wikidata?: string, elections?: PersonElection[] }} PersonItem */
/** A party-internal body of the elections index. @typedef {{ slug: string, name: string, bodyType?: string, partyId?: string, dates?: { date: string }[] }} IndexBody */
/**
 * A party ballot's bundle, the fields read.
 * @typedef {{ displayTitle?: string, results?: { constituency?: string, candidates?: { personId?: string, name?: string, firstPrefs?: unknown, votes?: unknown, elected?: unknown }[] }[] }} InternalBundle
 */
/**
 * A dated fact with its source: what the source records (kind: founded, launched, convention,
 * split-from, reunited; dissolved, merged-into, deregistered-..., struck-off) and the party's name
 * then, when it gives one.
 * @typedef {{ date: string, precision?: string | undefined, kind?: string | undefined, name?: string | undefined, source: string,
 *   related?: RelatedParty[] | undefined, citations?: unknown[] | undefined }} DateFact
 */
/**
 * An election in a body's chart.
 * @typedef {{ key?: string, title?: string, date?: string, kind?: string, body?: string, contests?: number, candidates?: number, seats?: number,
 *   seatsTotal?: number, votes?: number, validPoll?: number, share?: number }} ElectionRow
 */
/** @typedef {{ id: string, label: string, note?: string | undefined, elections: ElectionRow[] }} BodyChart */
/**
 * A dated item of a party's timeline: facts only (owner, 29 Nov 2026), the date, the event's kind,
 * the name it gives (a rename's with the one it had: the party keeps its id), what it links
 * (election, parties, persons) and its citations; no text.
 * @typedef {{ date?: string | undefined, precision?: string | undefined, kind?: string | undefined, name?: string | undefined, formerName?: string | undefined, source?: string, related?: RelatedParty[] | undefined,
 *   persons?: unknown[], citations?: unknown[] | undefined, electionKey?: string | undefined, electionTitle?: string | undefined }} TimelineItem
 */
/** @typedef {{ relation?: string, slug?: string, title?: string, label?: string, qid?: string, source?: string }} Relation */
/**
 * A party this one is a subsidiary of, or a subsidiary of it: the registry's `subsidiaryOf`, and its
 * derived inverse. slug is left out where this same page holds it.
 * @typedef {import('@civgraph/registries/parties.mjs').SubsidiaryOf} SubsidiaryOf
 */

/** @type {<T>(rel: string, fallback: T) => T} */
const readJson = (rel, fallback) => {
  const full = path.isAbsolute(rel) ? rel : path.join(ROOT, rel);
  return existsSync(full) ? JSON.parse(readFileSync(full, 'utf8')) : fallback;
};
const normalizeName = (/** @type {unknown} */ value) => String(value || '').replace(/\s+/g, ' ').trim()
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/**
 * @template {object} T
 * @param {T} object
 * @returns {Compacted<T>}
 */
// object's own fields, less the empty ones
const compact = (object) => /** @type {Compacted<typeof object>} */ (Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== null && value !== ''
  && !(Array.isArray(value) && !value.length))));
/** @type {(value: number, places?: number) => number | null} */
const round = (value, places = 2) => (Number.isFinite(value) ? Math.round(value * 10 ** places) / 10 ** places : null);
const num = (/** @type {unknown} */ value) => (value === null || value === undefined || value === '' ? null : (Number.isFinite(Number(value)) ? Number(value) : null));

// The bodies a profile charts, in the order they are shown: the election-bodies registry's
// partyCharts (data/registries/election-bodies.json groups), then a chart for each body it gives
// one of its own (the Mayor of Limerick). A key's prefix is its body.
const BODY_GROUPS = partyCharts(loadRegistry('election-bodies'));
/** @type {(key: string) => { id: string, label: string, note?: string } | null} */
const bodyGroupOf = (key) => {
  const prefix = /** @type {string} */ (String(key).split('__')[0]);
  if (/referendum/.test(prefix)) return null;
  // A party's own leadership and nomination ballots are listed under internalContests, never
  // charted as a body: a leadership won is not a seat, nor the party's whole vote 100% of a poll.
  if (isPartyInternalBody({ bodySlug: prefix })) return null;
  return firstGroup(BODY_GROUPS, prefix) || { id: prefix, label: prefix };
};

function readPersons() {
  const manifest = readJson(path.join(BROWSE, 'persons.json'), /** @type {{ shards?: { name: string }[] }} */ ({ shards: [] }));
  /** @type {PersonItem[]} */
  const persons = [];
  for (const shard of manifest.shards || []) {
    const data = readJson(path.join(BROWSE, 'person-shards', shard.name), /** @type {{ items?: PersonItem[] }} */ ({ items: [] }));
    persons.push(...(data.items || []));
  }
  return persons;
}

/**
 * @param {string} qid
 * @param {string} [label]
 */
function wikidataCitation(qid, label) {
  return { title: `Wikidata ${qid}${label ? ` (${label})` : ''}`, url: `https://www.wikidata.org/wiki/${qid}` };
}

function main() {
  // each file's shape, or its fallback
  const parties = readJson(path.join(BROWSE, 'parties.json'), /** @type {{ items?: PartyItem[] }} */ ({ items: [] })).items || [];
  const partyBySlug = new Map(parties.map((party) => [party.slug, party]));
  const partyNames = readJson(path.join(BROWSE, 'party-names.json'), /** @type {{ items?: Record<string, string> }} */ ({ items: {} })).items || {};
  const elections = (readJson(path.join(BROWSE, 'elections.json'), /** @type {{ items?: ElectionItem[] }} */ ({ items: [] })).items || [])
    .filter((entry) => !entry.entryKind || entry.entryKind === 'election');
  const electionByKey = new Map(elections.map((entry) => [entry.key, entry]));
  const registry = new Map((readJson('data/elections/parties/party_registry.json', /** @type {{ entities?: RegistryEntity[] }} */ ({ entities: [] })).entities || []).map((entry) => [entry.id, entry]));
  const lineage = readJson('data/elections/parties/party-lineage.json', /** @type {LineageFile} */ ({ events: [] }));
  const wikidata = readJson('data/elections/parties/party-wikidata.json', /** @type {WikidataFile} */ ({ matches: {} }));
  const persons = readPersons();
  const slugOfLabel = (/** @type {unknown} */ label) => partyNames[normalizeName(label)] || null;

  // The facts model: registry ids map to Browse slugs (several ids can fold into one slug).
  const factsModel = loadFactsModel(ROOT);
  const factsIndex = indexFactsModel(factsModel);
  const registryEntities = readJson('data/elections/parties/party_registry.json', /** @type {{ entities?: RegistryEntity[] }} */ ({ entities: [] })).entities || [];
  const slugOfParty = browsePartySlugResolver(registryEntities, partyNames, new Set(parties.map((p) => p.slug)));
  /** @type {Map<string, string[]>} */
  const registryIdsBySlug = new Map();
  for (const e of registryEntities) {
    const s = slugOfParty(e.id);
    if (!s) continue;
    if (!registryIdsBySlug.has(s)) registryIdsBySlug.set(s, []);
    // the key was set on the line before if it was missing
    /** @type {string[]} */ (registryIdsBySlug.get(s)).push(e.id);
  }
  const partiesRegistry = loadRegistry('parties');
  const registryName = new Map(partiesRegistry.entities.entities.map((e) => [e.id, e.name]));
  const personById = new Map(persons.map((p) => [String(p.id), p]));
  // A Wikidata leader is linked to the Civgraph person of the same Q-id, when exactly one person
  // record carries it (Browse review C10: the leaders linked only to wikidata.org).
  /** @type {Map<string, string | null>} */
  const personSlugByQid = new Map();
  for (const p of persons) {
    const qid = typeof p.wikidata === 'string' ? p.wikidata : '';
    if (!qid) continue;
    personSlugByQid.set(qid, personSlugByQid.has(qid) ? null : String(p.slug));
  }
  const personRef = (/** @type {unknown} */ id) => {
    const p = personById.get(String(id));
    return p ? { personSlug: p.slug, name: p.name || p.title } : { name: `person ${id}` };
  };
  const shortCitation = (/** @type {{ title?: string, url?: string | null }} */ c) => compact({ title: c.title, url: c.url || undefined });
  /** A citation list, each title and address once. @param {{ title?: string, url?: string }[]} list */
  const uniqueCitations = (list) => list.filter((c, i) => list.findIndex((o) => o.title === c.title && o.url === c.url) === i);
  // The party's own ballots: bodies the elections index declares party-internal.
  const electionIndex = readJson('data/elections-source/data/elections_index.json', /** @type {{ bodies?: IndexBody[] }} */ ({ bodies: [] }));
  const internalBodies = (electionIndex.bodies || []).filter((b) => b.bodyType === 'party-internal');
  const OFFICE_ORDER = ['party-leader', 'party-deputy-leader', 'party-president', 'party-vice-president', 'party-chair', 'party-vice-chair',
    'party-general-secretary', 'party-secretary', 'party-chief-whip', 'party-group-leader'];
  const officeRank = (/** @type {string} */ kind) => (OFFICE_ORDER.includes(kind) ? OFFICE_ORDER.indexOf(kind) : OFFICE_ORDER.length);
  const titleOf = (/** @type {string} */ slug) => partyBySlug.get(slug)?.title || registry.get(slug)?.name || slug;

  // Candidacies by party and election, and each party's members.
  /** @type {Map<string, Map<string, { candidates: number, elected: number, votes: number, votesKnown: number, constituencies: Set<string> }>>} */
  const candidacies = new Map(); // slug -> key -> { candidates, elected, votes, constituencies:Set }
  /** @type {Map<string, Map<string, { slug: string, name?: string | undefined, elected: number, contests: number, years: number[], bodies: Set<string> }>>} */
  const members = new Map(); // slug -> personSlug -> stats
  for (const person of persons) {
    for (const row of person.elections || []) {
      const slug = slugOfLabel(row.party);
      if (!slug || !row.key) continue;
      // each Map key below was set on the line before if it was missing
      if (!candidacies.has(slug)) candidacies.set(slug, new Map());
      const byKey = /** @type {NonNullable<ReturnType<typeof candidacies.get>>} */ (candidacies.get(slug));
      if (!byKey.has(row.key)) byKey.set(row.key, { candidates: 0, elected: 0, votes: 0, votesKnown: 0, constituencies: new Set() });
      const cell = /** @type {NonNullable<ReturnType<typeof byKey.get>>} */ (byKey.get(row.key));
      cell.candidates += 1;
      if (row.elected) cell.elected += 1;
      // num() was not null on the test before
      if (num(row.firstPrefs) !== null) { cell.votes += /** @type {number} */ (num(row.firstPrefs)); cell.votesKnown += 1; }
      if (row.constituency) cell.constituencies.add(row.constituency);
      if (!members.has(slug)) members.set(slug, new Map());
      const byPerson = /** @type {NonNullable<ReturnType<typeof members.get>>} */ (members.get(slug));
      if (!byPerson.has(person.slug)) byPerson.set(person.slug, { slug: person.slug, name: person.name || person.title, elected: 0, contests: 0, years: [], bodies: new Set() });
      const member = /** @type {NonNullable<ReturnType<typeof byPerson.get>>} */ (byPerson.get(person.slug));
      member.contests += 1;
      const year = Number(row.year || String(row.date || '').slice(0, 4)) || null;
      if (year) member.years.push(year);
      if (row.elected) {
        member.elected += 1;
        const group = bodyGroupOf(row.key);
        if (group) member.bodies.add(group.label);
      }
    }
  }

  /** @type {Map<string, LineageEvent[]>} */
  const lineageByParty = new Map();
  for (const event of lineage.events || []) {
    if (!lineageByParty.has(event.party)) lineageByParty.set(event.party, []);
    // the key was set on the line before if it was missing
    /** @type {LineageEvent[]} */ (lineageByParty.get(event.party)).push(event);
  }

  if (!CHECK) {
    if (existsSync(OUT_DIR)) rmSync(OUT_DIR, { recursive: true, force: true });
    mkdirSync(OUT_DIR, { recursive: true });
  }

  let written = 0;
  let withHistory = 0;
  let withLeaders = 0;
  for (const party of parties) {
    const slug = party.slug;
    const detail = readJson(path.join(BROWSE, 'details', 'parties', `${slug}.json`), /** @type {{ item?: { relatedElections?: SummaryRow[] } }} */ ({ item: {} })).item || {};
    const wd = wikidata.matches?.[slug];
    const events = lineageByParty.get(slug) || [];
    const registryIds = registryIdsBySlug.get(slug) || [];
    const entry = registryEntryOfPage(slug, registryIds, registry);

    // Elections: the party row of each election's summary, completed from the candidacies.
    /** @type {Map<string, { key: string, summary?: SummaryRow }>} */
    const byKey = new Map();
    for (const row of detail.relatedElections || []) byKey.set(row.key, { key: row.key, summary: row });
    for (const key of candidacies.get(slug)?.keys() || []) if (!byKey.has(key)) byKey.set(key, { key });
    /** @type {Map<string, BodyChart>} */
    const bodies = new Map();
    for (const { key, summary } of byKey.values()) {
      const group = bodyGroupOf(key);
      if (!group) continue;
      // an election missing from elections.json reads as one with no fields
      const election = electionByKey.get(key) || /** @type {Partial<ElectionItem>} */ ({});
      const cell = candidacies.get(slug)?.get(key);
      const seats = num(summary?.seats) ?? (cell ? cell.elected : null);
      const candidates = num(summary?.stood) || (cell ? cell.candidates : null);
      // An election returned unopposed carries a count of returns, not votes, in some summaries
      // (1921: 124 "votes" for 124 Sinn Féin members, a "valid poll" of 128). A poll under ten
      // votes a seat, or votes no more than the candidates, is that count: no votes, no share.
      const seatsTotal = num(election.totals?.seats);
      // the test before saw totals.validPoll, a number
      const pollIsReturns = num(election.totals?.validPoll) !== null && seatsTotal && /** @type {number} */ (num(/** @type {ElectionTotals} */ (election.totals).validPoll)) <= seatsTotal * 10;
      const rawVotes = num(summary?.votes) || (cell && cell.votesKnown ? cell.votes : null);
      const votes = pollIsReturns || (rawVotes && candidates && rawVotes <= candidates) ? null : rawVotes;
      const validPoll = pollIsReturns ? null : num(election.totals?.validPoll);
      const share = votes === null ? null : num(summary?.share) ?? (validPoll ? (votes / validPoll) * 100 : null);
      if (!bodies.has(group.id)) bodies.set(group.id, { id: group.id, label: group.label, note: group.note, elections: [] });
      // the key was set on the line before if it was missing
      /** @type {BodyChart} */ (bodies.get(group.id)).elections.push(compact({
        key,
        title: election.title || summary?.title || key,
        date: election.date || summary?.date,
        kind: election.kind === 'by-election' ? 'by-election' : undefined,
        body: election.body,
        contests: cell ? cell.constituencies.size : undefined,
        candidates: candidates || undefined,
        seats: seats ?? undefined,
        seatsTotal: num(election.totals?.seats) || undefined,
        votes: votes || undefined,
        validPoll: validPoll || undefined,
        share: share === null ? undefined : round(share, 2)
      }));
    }
    const bodyList = [...bodies.values()].map((body) => {
      body.elections.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
      const sum = (/** @type {'candidates' | 'seats' | 'votes'} */ field) => body.elections.reduce((total, row) => total + (Number(row[field]) || 0), 0);
      // A council round is many elections on one day; the chart takes one point per day.
      /** @type {Map<string, { date: string, seats: number, candidates: number, votes: number, validPoll: number, pollKnown: boolean, shares: number[], count: number }>} */
      const points = new Map();
      for (const row of body.elections) {
        if (row.kind === 'by-election' || !row.date) continue;
        const point = points.get(row.date) || { date: row.date, seats: 0, candidates: 0, votes: 0, validPoll: 0, pollKnown: true, shares: [], count: 0 };
        point.seats += Number(row.seats) || 0;
        point.candidates += Number(row.candidates) || 0;
        point.votes += Number(row.votes) || 0;
        if (row.validPoll) point.validPoll += row.validPoll; else point.pollKnown = false;
        if (row.share !== undefined) point.shares.push(row.share);
        point.count += 1;
        points.set(row.date, point);
      }
      const series = [...points.values()].map((point) => compact({
        date: point.date,
        seats: point.seats,
        candidates: point.candidates || undefined,
        votes: point.votes || undefined,
        share: point.count === 1 ? point.shares[0]
          : point.pollKnown && point.validPoll && point.votes ? round((point.votes / point.validPoll) * 100, 2) : undefined
      }));
      return compact({
        id: body.id,
        label: body.label,
        // a missing date compares as not before 1973
        note: body.id === 'councils-ni' && body.elections.some((row) => /** @type {string} */ (row.date) < '1973') ? body.note : undefined,
        totals: compact({ elections: body.elections.length, candidates: sum('candidates') || undefined, seats: sum('seats'), votes: sum('votes') || undefined }),
        series,
        elections: body.elections
      });
    }).sort((a, b) => BODY_GROUPS.findIndex((g) => g.id === a.id) - BODY_GROUPS.findIndex((g) => g.id === b.id));

    // Dates, each with its source. A registry date is cited by the party's events that give it
    // (Civgraph's own registry is where it was compiled, never a reference), and says what those
    // events record: a launch, a convention, a deregistration (owner, 29 Nov 2026). A registry
    // date that is only a candidacy-matching window (matchingWindowOnly) is no founding or end.
    const registryCitation = entry?.source ? { title: `Civgraph party registry (${entry.source})` } : null;
    const factEvents = registryIds.flatMap((id) => factsIndex.eventsByParty.get(id) || []);
    /**
     * Both event files as one list: a fact event's `type` is a lineage event's `kind`.
     * @typedef {LineageEvent & { from: 'lineage' | 'party-events', relatedParties?: { partyId: string, relation: string }[], persons?: unknown[] }} CitedEvent
     */
    /** @type {CitedEvent[]} */
    const cited = [
      // A cited first or last contest is the timeline's contest row (first-contested: first-contest).
      ...factEvents.map((e) => ({ ...e, party: e.partyId, kind: CONTEST_KINDS[e.type] || e.type, from: /** @type {'party-events'} */ ('party-events') })),
      ...events.map((e) => ({ ...e, from: /** @type {'lineage'} */ ('lineage') }))
    ];
    /** @type {(e: CitedEvent) => RelatedParty[]} */
    const relatedOf = (e) => e.related || (e.relatedParties || []).map((r) => ({ party: r.partyId, relation: r.relation }));
    /** @type {(e: CitedEvent) => { title?: string, url?: string }[]} */
    const citationsOf = (e) => (e.from === 'party-events'
      ? (e.citations || []).map((c) => shortCitation(/** @type {{ title?: string, url?: string | null }} */ (c)))
      : /** @type {{ title?: string, url?: string }[]} */ (e.citations || []));
    /**
     * A registry date as a fact, with what its events record: the first event of a kind more
     * exact than the plain one wins, and the first name given.
     * @param {'founded' | 'dissolved'} fact
     * @param {string} date
     * @param {string} precision
     * @returns {{ fact: DateFact, used: Set<CitedEvent> }}
     */
    const registryDate = (fact, date, precision) => {
      const matched = datedFactEvents(fact, date, precision, cited);
      const exact = matched.find((e) => e.kind !== fact);
      /** @type {RelatedParty[]} */
      const related = [];
      for (const r of matched.flatMap(relatedOf)) if (!related.some((o) => o.party === r.party)) related.push(r);
      return {
        fact: {
          date, precision, kind: exact?.kind || fact, name: matched.find((e) => e.name)?.name, source: 'registry', related,
          citations: uniqueCitations([...(registryCitation ? [registryCitation] : []), ...matched.flatMap(citationsOf)])
        },
        used: new Set(matched)
      };
    };
    const useRegistry = Boolean(entry?.source && !entry.matchingWindowOnly);
    const fromRegistry = {
      founded: useRegistry && entry?.founded ? registryDate('founded', entry.founded, entry.foundedPrecision || 'day') : null,
      dissolved: useRegistry && entry?.dissolved ? registryDate('dissolved', entry.dissolved, entry.dissolvedPrecision || 'day') : null
    };
    const lineageFounding = fromRegistry.founded ? null : events.find((e) => e.kind === 'founded' && e.date) || null;
    /** @type {DateFact | null} */
    const founded = fromRegistry.founded?.fact || (() => {
      // the find kept an event with a date
      if (lineageFounding) return { date: /** @type {string} */ (lineageFounding.date), precision: lineageFounding.precision, kind: 'founded', name: lineageFounding.name, source: 'lineage', related: lineageFounding.related, citations: lineageFounding.citations };
      // A sourced entry whose founding is null with a note says no date is settled: Wikidata's is not shown.
      if (wd?.inception && !(entry?.source && entry.founded === null && entry.foundedNote)) return { date: wd.inception.date, precision: wd.inception.precision, source: 'wikidata', citations: [wikidataCitation(wd.qid, wd.label), ...(wd.inception.refs || []).filter((r) => r.url).map((r) => ({ title: 'Reference given on Wikidata', url: r.url }))] };
      return null;
    })();
    /** @type {DateFact | null} */
    const dissolved = fromRegistry.dissolved?.fact
      || (wd?.dissolved ? { date: wd.dissolved.date, precision: wd.dissolved.precision, source: 'wikidata', citations: [wikidataCitation(wd.qid, wd.label)] } : null);
    // The party's registration, a row of its own (TUV registered 10 October 2007, launched 7 December).
    const registration = factEvents.find((e) => e.type === 'registered');
    const registered = registration ? { date: registration.date, precision: registration.precision, citations: (registration.citations || []).map(shortCitation) } : null;
    // No dissolution date is not proof a party still exists, so 'active' comes only from the registry.
    const status = entry?.status && entry.status !== 'unknown' && entry.source ? entry.status : dissolved ? 'dissolved' : undefined;
    /** @type {DateFact[]} */
    const otherFoundingDates = [];
    if (founded && wd?.inception && founded.source !== 'wikidata' && wd.inception.date.slice(0, 4) !== founded.date.slice(0, 4)) {
      otherFoundingDates.push({ date: wd.inception.date, source: 'wikidata', citations: [wikidataCitation(wd.qid, wd.label)] });
    }

    // Lineage: cited events, the registry's links, and Wikidata's follows / followed by. Facts
    // only: an event that is only text (a lineage note) has no fact to show and is left out.
    /** @type {Set<CitedEvent | LineageEvent>} */
    const used = new Set([...(fromRegistry.founded?.used || []), ...(fromRegistry.dissolved?.used || [])]);
    /** @type {TimelineItem[]} */
    const timeline = [];
    // The parties an event that is only text links (a lineage note): no timeline row, but its
    // links stay under the party's splits and mergers.
    /** @type {TimelineItem[]} */
    const linksOnly = [];
    if (founded) timeline.push({ date: founded.date, precision: founded.precision, kind: founded.kind || 'founded', name: founded.name, related: founded.related, source: founded.source, citations: founded.citations });
    if (dissolved) timeline.push({ date: dissolved.date, precision: dissolved.precision, kind: dissolved.kind || 'dissolved', name: dissolved.name, related: dissolved.related, source: dissolved.source, citations: dissolved.citations });
    for (const event of cited) {
      if (used.has(event) || (lineageFounding && event.from === 'lineage' && event.kind === 'founded' && event.date === lineageFounding.date)) continue;
      if (!PARTY_EVENT_LABELS[String(event.kind)]) {
        if (relatedOf(event).length) linksOnly.push({ related: relatedOf(event) });
        continue;
      }
      const citations = citationsOf(event);
      // A facts-model event the timeline already holds (the same kind on the same date, to the
      // less exact of the two) gains the citations instead of appearing twice.
      const same = event.from === 'party-events'
        ? timeline.find((t) => t.kind === event.kind && t.date && event.date && (String(t.date).startsWith(event.date) || event.date.startsWith(String(t.date)))
          // two renames in one year (the PUP in 1979) are two events
          && !(event.name && t.name && event.name !== t.name))
        : null;
      if (same) {
        same.citations = uniqueCitations([.../** @type {{ title?: string, url?: string }[]} */ (same.citations || []), ...citations]);
        // A rename's names, where only this event records them.
        if (event.name && !same.name) Object.assign(same, compact({ name: event.name, formerName: event.formerName }));
        continue;
      }
      timeline.push(compact({
        date: event.date, precision: event.precision, kind: event.kind, name: event.name, formerName: event.kind === 'renamed' ? event.formerName : undefined, related: relatedOf(event),
        persons: (event.persons || []).map((p) => {
          const person = /** @type {{ personId?: unknown, role?: string }} */ (p);
          return { ...personRef(person.personId), role: person.role };
        }),
        source: event.from, citations
      }));
    }
    // a body is charted only with its elections
    const firstElection = bodyList.flatMap((b) => /** @type {ElectionRow[]} */ (b.elections)).sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
    const lastElection = bodyList.flatMap((b) => /** @type {ElectionRow[]} */ (b.elections)).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
    if (firstElection?.date) timeline.push({ date: firstElection.date, precision: 'day', kind: 'first-contest', electionKey: firstElection.key, electionTitle: firstElection.title, source: 'elections' });
    if (lastElection?.date && lastElection.key !== firstElection?.key) timeline.push({ date: lastElection.date, precision: 'day', kind: 'last-contest', electionKey: lastElection.key, electionTitle: lastElection.title, source: 'elections' });
    // A cited event of that contest (UKUP: McCartney elected on 15 June 1995 as an independent "UK
    // Unionist") is the contest row's name and references, not a second row.
    for (const cited of timeline.filter((t) => t.source === 'party-events' && (t.kind === 'first-contest' || t.kind === 'last-contest'))) {
      const row = timeline.find((t) => t.source === 'elections' && t.kind === cited.kind && t.date === cited.date);
      if (!row) continue;
      Object.assign(row, compact({ name: cited.name, citations: cited.citations }));
      timeline.splice(timeline.indexOf(cited), 1);
    }
    timeline.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    for (const item of [...timeline, ...linksOnly]) {
      if (item.related) item.related = item.related.map((r) => {
        // before this pass every related party names its party
        const target = partyBySlug.has(/** @type {string} */ (r.party)) ? r.party : slugOfParty(r.party);
        return compact({ slug: target || undefined, title: target ? titleOf(target) : titleOf(/** @type {string} */ (r.party)), relation: r.relation });
      });
    }

    /** @type {Relation[]} */
    const relations = [];
    /**
     * @param {string} relation
     * @param {{ slug?: string | undefined, title?: string | undefined, label?: string | undefined, qid?: string | undefined, source: string }} target
     */
    const addRelation = (relation, target) => {
      if (!target.title || relations.some((r) => (r.slug ? r.slug === target.slug : r.title === target.title))) return;
      relations.push(compact({ relation, ...target }));
    };
    for (const item of [...timeline, ...linksOnly]) for (const r of item.related || []) {
      // every related party names its relation
      const relation = /split from|renamed from|stood as|merger of/.test(/** @type {string} */ (r.relation)) ? 'predecessor' : /split into|renamed|merged into/.test(/** @type {string} */ (r.relation)) ? 'successor' : 'related';
      addRelation(relation, { slug: r.slug, title: r.title, label: r.relation, source: 'lineage' });
    }
    for (const [field, relation] of /** @type {['splitFrom' | 'predecessor' | 'successor', string][]} */ ([['splitFrom', 'predecessor'], ['predecessor', 'predecessor'], ['successor', 'successor']])) {
      // filter(Boolean) dropped the missing
      for (const target of /** @type {string[]} */ ([entry?.[field]].flat().filter(Boolean))) {
        addRelation(relation, { slug: partyBySlug.has(target) ? target : undefined, title: titleOf(target), label: field === 'splitFrom' ? 'split from' : field, source: 'registry' });
      }
    }
    // Wikidata's replaces / replaced by is succession; its looser follows / followed by is
    // shown only as a related party, labelled as Wikidata states it. An item Wikidata keeps apart
    // that is this record under an earlier name (the registry's nameHistory: the PUP was the
    // Independent Unionist Group) is no other party.
    const ownNames = new Set((entry?.nameHistory || []).map((n) => normalizeName(n.name)));
    for (const [list, relation, label] of /** @type {[WdLink[] | undefined, string, string][]} */ ([[wd?.replaces, 'predecessor', 'replaces, per Wikidata'], [wd?.replacedBy, 'successor', 'replaced by, per Wikidata'],
      [wd?.follows, 'related', 'follows, per Wikidata'], [wd?.followedBy, 'related', 'followed by, per Wikidata']])) {
      for (const target of list || []) {
        if (!target.civgraphSlug && ownNames.has(normalizeName(target.label))) continue;
        addRelation(relation, { slug: target.civgraphSlug && partyBySlug.has(target.civgraphSlug) ? target.civgraphSlug : undefined, title: target.civgraphSlug ? titleOf(target.civgraphSlug) : target.label, qid: target.qid, label, source: 'wikidata' });
      }
    }

    // The parties it is or was a subsidiary of, and its own subsidiaries. A page can hold several of the
    // registry's parties (Browse lists every party printed as Green on one page): a relation between two
    // of them is listed once, under Subsidiaries, with no link to the page it is on.
    const related = (/** @type {SubsidiaryOf} */ s) => {
      const target = slugOfParty(s.party);
      return compact({
        partyId: s.party, slug: target === slug ? undefined : target, title: registryName.get(s.party), from: s.from, until: s.until,
        citations: s.citations.map(shortCitation)
      });
    };
    const subsidiaryOf = registryIds.flatMap((id) => parentPartiesOf(partiesRegistry, id)).filter((s) => !registryIds.includes(s.party)).map(related);
    const subsidiaries = registryIds.flatMap((id) => subsidiariesOf(partiesRegistry, id)).map(related);

    // Leaders and officers from the facts model's tenures (each cited), leader first.
    const officerOffices = registryIds.flatMap((id) => factsIndex.officesByParty.get(id) || []);
    const officers = officerOffices.flatMap((office) => (factsIndex.tenuresByOffice.get(office.id) || []).map((t) => compact({
      office: office.name, officeSlug: office.id, kind: office.kind, ...personRef(t.personId),
      start: t.start, end: t.end, held: formatSpan(t.start, t.end), began: t.began || undefined, ended: t.ended || undefined,
      contestKey: t.contest || undefined, citations: (t.citations || []).map(shortCitation)
    }))).sort((a, b) => (officeRank(a.kind) - officeRank(b.kind))
      // every office has a name
      || /** @type {string} */ (a.office).localeCompare(/** @type {string} */ (b.office)) || 0);
    // The party's own ballots (leadership and nomination contests) and their results.
    // an undefined partyId is in no list
    const internalContests = internalBodies.filter((b) => registryIds.includes(/** @type {string} */ (b.partyId))).flatMap((b) => (b.dates || []).map((d) => {
      const key = `${b.slug}__${d.date}`;
      const bundle = readJson(path.join(ELECTION_BUNDLE_DIR, `${key}.json`), /** @type {InternalBundle | null} */ (null));
      // an election missing from elections.json reads as one with no fields
      const election = electionByKey.get(key) || /** @type {Partial<ElectionItem>} */ ({});
      return compact({
        key, body: b.name, date: d.date, title: election.title || bundle?.displayTitle || `${d.date} ${b.name}`,
        ballots: (bundle?.results || []).map((r) => compact({
          name: r.constituency,
          candidates: (r.candidates || []).map((c) => compact({
            ...(c.personId ? personRef(c.personId) : {}), name: c.name,
            votes: num(c.firstPrefs ?? c.votes) ?? undefined, elected: c.elected ? true : undefined
          }))
        }))
      });
    })).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const leaders = (wd?.leaders || []).map((leader) => compact({
      name: leader.name, qid: leader.qid, personSlug: (leader.qid && personSlugByQid.get(leader.qid)) || undefined,
      start: leader.start?.date, end: leader.end?.date, office: leader.officeLabel, officeQid: leader.office
    }));
    const notable = [...(members.get(slug)?.values() || [])]
      .filter((member) => member.elected > 0)
      // a person row has a name or a title
      .sort((a, b) => (b.elected - a.elected) || (b.contests - a.contests) || /** @type {string} */ (a.name).localeCompare(/** @type {string} */ (b.name)))
      .slice(0, NOTABLE_LIMIT)
      .map((member) => ({
        slug: member.slug,
        name: member.name,
        elected: member.elected,
        contests: member.contests,
        firstYear: Math.min(...member.years),
        lastYear: Math.max(...member.years),
        bodies: [...member.bodies]
      }));

    /** @type {{ title: string, url?: string, use: string }[]} */
    const sources = [];
    if (registryCitation && (founded?.source === 'registry' || dissolved?.source === 'registry')) sources.push({ ...registryCitation, use: 'founding and dissolution dates' });
    if (events.length) sources.push({ title: lineage.sources?.irda || 'Party lineage research', use: 'lineage events (each event cites its documents)' });
    if (wd) sources.push({ title: `Wikidata ${wd.qid}, ${wd.label} (CC0, retrieved ${wikidata.retrieved})`, url: `https://www.wikidata.org/wiki/${wd.qid}`, use: [leaders.length ? 'leaders' : null, wd.ideologies?.length ? 'ideology' : null, founded?.source === 'wikidata' ? 'founding date' : null, dissolved?.source === 'wikidata' ? 'dissolution date' : null].filter(Boolean).join(', ') || 'identification' });
    if (bodyList.length) sources.push({ title: 'Civgraph election records', use: 'contests, candidates, seats and votes; each election\'s page lists the sources of its results' });

    const profile = compact({
      schemaVersion: 1,
      slug,
      title: party.title,
      founded: founded ? compact({ ...founded, related: undefined }) : undefined,
      dissolved: dissolved ? compact({ ...dissolved, related: undefined }) : undefined,
      registered: registered ? compact(registered) : undefined,
      otherFoundingDates,
      status,
      subsidiaryOf,
      subsidiaries,
      timeline: timeline.map(compact),
      relations,
      officers,
      internalContests,
      leaders,
      // leaders come only from wd
      leadersSource: leaders.length ? compact({ qid: /** @type {WdMatch} */ (wd).qid, offices: /** @type {WdMatch} */ (wd).offices, retrieved: wikidata.retrieved }) : undefined,
      ideologies: (wd?.ideologies || []).map((i) => ({ label: i.label, qid: i.qid })),
      alignment: (wd?.alignment || []).map((i) => ({ label: i.label, qid: i.qid })),
      wikidata: wd ? compact({ qid: wd.qid, label: wd.label, description: wd.description, enwiki: wd.enwiki, retrieved: wikidata.retrieved }) : undefined,
      bodies: bodyList,
      notableMembers: notable,
      sources
    });
    if (factEvents.length || officers.length) sources.push({ title: 'Civgraph facts model: offices, tenures and party events', use: 'leaders and officers, and dated events (each cites its source and page)' });
    if (!bodyList.length && !wd && !events.length && !founded && !officers.length && !factEvents.length) continue;
    if (timeline.some((t) => t.source !== 'elections')) withHistory += 1;
    if (leaders.length || officers.length) withLeaders += 1;
    written += 1;
    if (!CHECK) writeFileSync(path.join(OUT_DIR, `${slug}.json`), JSON.stringify(profile));
    // A folded label's old address opens its party, so its profile does too.
    for (const old of party.previousSlugs || []) if (!CHECK) writeFileSync(path.join(OUT_DIR, `${old}.json`), JSON.stringify(profile));
  }
  console.log(`${CHECK ? 'would write' : 'wrote'} ${written} party profiles (${withHistory} with dated history, ${withLeaders} with leaders) -> data/browse/party-profiles/`);
}

main();
