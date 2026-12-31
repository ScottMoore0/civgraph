/**
 * The facts model: offices and tenures, party events, and affiliation over time
 * (docs/facts-model.md). One loader and one set of rules, shared by the validator
 * (scripts/check/rules/facts-model.mjs), the Browse build (scripts/build/build-browse-indexes.mjs,
 * scripts/build/build-party-profiles.mjs) and the tests (tests/facts/).
 *
 *   data/offices/offices.json                          institutions and offices
 *   data/offices/tenures/*.json                        who held them, when
 *   data/elections/parties/party-events.json           founded, dissolved, renamed, split ...
 *   data/elections/persons/affiliations.json           party / independent / group / whip intervals
 *   data/elections/persons/non-candidate-persons.json  people who never stood, in their own id block
 *   data/elections/persons/honours.json                peerages, knighthoods, the Privy Council,
 *                                                      lieutenancies, and seats in appointed or
 *                                                      indirectly chosen bodies (memberships)
 *   data/elections/parties/party-strength.json         the seats each party held in a body on a date
 *                                                      (a printed state of the parties, checked)
 *
 * Internal contests (leadership elections, nomination contests) are not here: they are
 * ordinary elections under data/elections-source with a `party-internal` body.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

/**
 * The facts documents (packages/types, generated from data/schemas). A missing file reads as
 * the empty document loadFactsModel gives it, so each is Partial.
 * @typedef {import('@civgraph/types').OfficesDocument} OfficesDocument
 * @typedef {import('@civgraph/types').TenuresDocument} TenuresDocument
 * @typedef {import('@civgraph/types').PartyEventsDocument} PartyEventsDocument
 * @typedef {import('@civgraph/types').AffiliationsDocument} AffiliationsDocument
 * @typedef {import('@civgraph/types').NonCandidatePersonsDocument} NonCandidatePersonsDocument
 * @typedef {import('@civgraph/types').HonoursDocument} HonoursDocument
 * @typedef {import('@civgraph/types').PartyStrengthDocument} PartyStrengthDocument
 * @typedef {import('@civgraph/types').BodyFactsDocument} BodyFactsDocument
 * @typedef {import('@civgraph/types').Institution} Institution
 * @typedef {import('@civgraph/types').Office} Office
 * @typedef {import('@civgraph/types').Tenure} Tenure
 * @typedef {PartyEventsDocument['events'][number]} PartyEvent
 * @typedef {AffiliationsDocument['affiliations'][number]} Affiliation
 * @typedef {NonCandidatePersonsDocument['persons'][number]} NonCandidatePerson
 * @typedef {HonoursDocument['honours'][number]} Honour
 * @typedef {PartyStrengthDocument['snapshots'][number]} PartyStrength
 * @typedef {BodyFactsDocument['facts'][number]} BodyFact
 *
 * @typedef {object} FactsModel
 * @property {Partial<OfficesDocument>} officesDoc
 * @property {Record<string, Partial<TenuresDocument>>} tenureDocs  by file name
 * @property {Partial<PartyEventsDocument>} eventsDoc
 * @property {Partial<AffiliationsDocument>} affiliationsDoc
 * @property {Partial<NonCandidatePersonsDocument>} nonCandidatesDoc
 * @property {Partial<HonoursDocument>} [honoursDoc]
 * @property {Partial<PartyStrengthDocument>} [strengthDoc]
 * @property {Partial<BodyFactsDocument>} [bodyFactsDoc]
 * @property {Institution[]} institutions
 * @property {Office[]} offices
 * @property {Tenure[]} tenures
 * @property {PartyEvent[]} events
 * @property {Affiliation[]} affiliations
 * @property {NonCandidatePerson[]} nonCandidates
 * @property {Honour[]} [honours]
 * @property {PartyStrength[]} [strength]
 * @property {BodyFact[]} [bodyFacts]
 */

export const FACT_PATHS = {
  offices: 'data/offices/offices.json',
  tenuresDir: 'data/offices/tenures',
  partyEvents: 'data/elections/parties/party-events.json',
  affiliations: 'data/elections/persons/affiliations.json',
  nonCandidates: 'data/elections/persons/non-candidate-persons.json',
  honours: 'data/elections/persons/honours.json',
  partyStrength: 'data/elections/parties/party-strength.json',
  bodyFacts: 'data/offices/body-facts.json',
  schemas: 'data/schemas',
};

export const NONCANDIDATE_BLOCK = { from: 900001, to: 999999 };

/**
 * @template T
 * @param {string} file
 * @param {T} fallback  what a missing file reads as
 * @returns {T}
 */
const readJson = (file, fallback) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback);

/**
 * Every facts file under `root`, parsed; a missing file reads as empty.
 * @returns {FactsModel}
 */
export function loadFactsModel(root = process.cwd()) {
  const at = (/** @type {string} */ rel) => path.join(root, rel);
  /** @type {Partial<OfficesDocument>} */
  const officesDoc = readJson(at(FACT_PATHS.offices), { institutions: [], offices: [] });
  /** @type {Record<string, Partial<TenuresDocument>>} */
  const tenureDocs = {};
  const dir = at(FACT_PATHS.tenuresDir);
  if (existsSync(dir)) {
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
      tenureDocs[name] = readJson(path.join(dir, name), { tenures: [] });
    }
  }
  /** @type {Partial<PartyEventsDocument>} */
  const eventsDoc = readJson(at(FACT_PATHS.partyEvents), { events: [] });
  /** @type {Partial<AffiliationsDocument>} */
  const affiliationsDoc = readJson(at(FACT_PATHS.affiliations), { affiliations: [] });
  /** @type {Partial<NonCandidatePersonsDocument>} */
  const nonCandidatesDoc = readJson(at(FACT_PATHS.nonCandidates), { persons: [] });
  /** @type {Partial<HonoursDocument>} */
  const honoursDoc = readJson(at(FACT_PATHS.honours), { honours: [] });
  /** @type {Partial<PartyStrengthDocument>} */
  const strengthDoc = readJson(at(FACT_PATHS.partyStrength), { snapshots: [] });
  /** @type {Partial<BodyFactsDocument>} */
  const bodyFactsDoc = readJson(at(FACT_PATHS.bodyFacts), { facts: [] });
  return {
    officesDoc, tenureDocs, eventsDoc, affiliationsDoc, nonCandidatesDoc, honoursDoc, strengthDoc, bodyFactsDoc,
    institutions: officesDoc.institutions || [],
    offices: officesDoc.offices || [],
    tenures: Object.values(tenureDocs).flatMap((doc) => doc.tenures || []),
    events: eventsDoc.events || [],
    affiliations: affiliationsDoc.affiliations || [],
    nonCandidates: nonCandidatesDoc.persons || [],
    honours: honoursDoc.honours || [],
    strength: strengthDoc.snapshots || [],
    bodyFacts: bodyFactsDoc.facts || [],
  };
}

const DATE = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

/**
 * The precision a date string carries: year, month or day.
 * @param {string | null | undefined} date
 * @returns {'day' | 'month' | 'year' | null}
 */
export function precisionOf(date) {
  const m = DATE.exec(String(date || ''));
  if (!m) return null;
  return m[3] ? 'day' : m[2] ? 'month' : 'year';
}

/**
 * a <= b, comparing only as far as the less precise of the two goes ("1974" vs "1974-05").
 * @param {string | null | undefined} a
 * @param {string | null | undefined} b
 */
export function notAfter(a, b) {
  if (!a || !b) return true;
  const n = Math.min(a.length, b.length);
  return a.slice(0, n) <= b.slice(0, n);
}

/** "1974-05-28" -> "28 May 1974"; "1974-05" -> "May 1974"; "1974" -> "1974". */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** @param {string | null | undefined} date */
export function formatFactDate(date) {
  const m = DATE.exec(String(date || ''));
  if (!m) return '';
  if (m[3]) return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  if (m[2]) return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  return m[1];
}

/** The characters of a date each precision keeps. */
const PRECISION_LENGTH = /** @type {const} */ ({ year: 4, month: 7, day: 10 });

/**
 * The kinds of event that found a party, and those that end one: what a source records may be a
 * launch, a convention, a split or a reunion rather than a "founding", a deregistration or a
 * merger rather than a "dissolution" (party-events.json `type`, party-lineage.json `kind`).
 */
export const FOUNDING_EVENT_KINDS = Object.freeze(['founded', 'split-from', 'launched', 'convention', 'reunited']);
export const ENDING_EVENT_KINDS = Object.freeze(['dissolved', 'reported-defunct', 'merged-into', 'deregistered-voluntarily', 'deregistered-statutorily', 'struck-off']);

/**
 * The party's cited events that give its founding or end date (party-events.json, which name the
 * event `type`, and party-lineage.json, which name it `kind`): every event of a founding (or
 * ending) kind whose date is the fact's date to the fact's precision. An event less precise than
 * the fact is no reference for it: a source giving only "April 1970" does not cite "21 April
 * 1970". A fact's precision is the one recorded, or the date's own where that is coarser ("1984"
 * recorded as day-precise is a year).
 * @template {{ citations?: readonly unknown[] | null | undefined, type?: string | undefined, kind?: string | undefined, date?: string | null | undefined }} E
 * @param {'founded' | 'dissolved'} fact
 * @param {string | null | undefined} date  as stored; a year-precise date may be padded ("1977-01-01")
 * @param {string | null | undefined} precision  year, month or day
 * @param {readonly E[]} events
 * @returns {E[]}
 */
export function datedFactEvents(fact, date, precision, events) {
  const own = precisionOf(String(date || '').slice(0, 10));
  if (!own) return [];
  const stated = precision === 'year' || precision === 'month' || precision === 'day' ? precision : own;
  const effective = PRECISION_LENGTH[stated] < PRECISION_LENGTH[own] ? stated : own;
  const want = String(date).slice(0, PRECISION_LENGTH[effective]);
  /** @type {readonly string[]} */
  const kinds = fact === 'founded' ? FOUNDING_EVENT_KINDS : ENDING_EVENT_KINDS;
  return events.filter((e) => kinds.includes(String(e.type ?? e.kind)) && e.date === want);
}

/**
 * The citations a party's founding or dissolution date takes from those events (datedFactEvents).
 * @template {{ citations?: readonly unknown[] | null | undefined, type?: string | undefined, kind?: string | undefined, date?: string | null | undefined }} E
 * @param {'founded' | 'dissolved'} fact
 * @param {string | null | undefined} date
 * @param {string | null | undefined} precision
 * @param {readonly E[]} events
 * @returns {unknown[]}
 */
export function datedFactCitations(fact, date, precision, events) {
  return datedFactEvents(fact, date, precision, events).flatMap((e) => [...(e.citations || [])]);
}

/**
 * "1972-03 to 1974-01" as a reader's span: "March 1972 – January 1974", "from 1998", "until May
 * 1987". Where a source shows only that the person was in post by a date (startBy), and not when
 * they began, the span says so: "in post by June 1972", "in post by 1974 – 1983". Where the end is
 * not known but a source shows the person still in post on a later date (stillInPostOn), the span
 * says that and gives no end: "from March 1997; still in post on 3 February 2000".
 * @param {string | null | undefined} start
 * @param {string | null | undefined} end
 * @param {{ startBy?: string | null | undefined, stillInPostOn?: string | null | undefined }} [options]
 */
export function formatSpan(start, end, { startBy = null, stillInPostOn = null } = {}) {
  const a = formatFactDate(start) || (startBy ? `in post by ${formatFactDate(startBy)}` : '');
  const b = formatFactDate(end);
  const still = !end && stillInPostOn && stillInPostOn !== startBy
    ? `still in post ${/^\d{4}-\d{2}-\d{2}$/.test(stillInPostOn) ? 'on' : 'in'} ${formatFactDate(stillInPostOn)}` : '';
  if (a && b) return `${a} – ${b}`;
  if (a) return [start ? `from ${a}` : a, still].filter(Boolean).join('; ');
  if (b) return `until ${b}`;
  return still ? still.charAt(0).toUpperCase() + still.slice(1) : '';
}

/** The post held on a committee (a tenure's `role`), in a reader's words. @type {Readonly<Record<string, string>>} */
export const TENURE_ROLES = Object.freeze({ chair: 'Chair', 'vice-chair': 'Vice-chair', 'deputy-chair': 'Deputy chair', 'co-chair': 'Co-chair' });

/**
 * What a tenure's holder was, by its office's name: the name itself ("Mayor of Derry"), or for a
 * committee the post held on it first ("Vice-chair, Planning Committee (Derry City Council)").
 * @param {string} officeName
 * @param {{ role?: string | null | undefined }} tenure
 */
export const tenureTitle = (officeName, tenure) => (tenure.role ? `${TENURE_ROLES[tenure.role] || tenure.role}, ${officeName}` : officeName);

/**
 * The rules a JSON schema cannot state: ids unique, references resolve, a date's precision is
 * the precision it carries, a start comes before its end, registered people stay in their
 * block. `refs` supplies what lives outside the facts files (any may be omitted to skip it):
 *   personIds   Set of person ids in data/elections/persons/person_registry.json
 *   candidateOfficialIds  Map official id -> candidate person id (registered people must not share one)
 *   partyIds    Set of party_registry.json ids
 *   siteParties Set of the ids of the parties the site has of its own (the party resolver's, which
 *               include the parties of the results that party_registry.json lacks); a party-strength
 *               row may name one of these (the Workers and Unemployed Action Group, 18 Dec 2026)
 *   electionKeys  Set of "<body>__<date>" keys under data/elections-source
 *   bodySlugs   Set of elections bodies (the directories of data/elections-source/data/elections)
 *   councilIds  Set of data/registries/councils.json ids
 * Returns a list of error strings; empty means valid.
 * @param {FactsModel} model
 * @param {{ personIds?: Set<string>, candidateOfficialIds?: Map<string, string>, partyIds?: Set<string>, siteParties?: Set<string>, electionKeys?: Set<string>, bodySlugs?: Set<string>, councilIds?: Set<string> }} [refs]
 * @returns {string[]}
 */
export function checkFactsModel(model, refs = {}) {
  /** @type {string[]} */
  const errors = [];
  const err = (/** @type {string} */ msg) => errors.push(msg);
  const unique = (/** @type {{ id: string }[]} */ rows, /** @type {string} */ what) => {
    /** @type {Set<string>} */
    const seen = new Set();
    for (const row of rows) {
      if (seen.has(row.id)) err(`${what}: duplicate id ${row.id}`);
      seen.add(row.id);
    }
    return seen;
  };
  const institutionIds = unique(model.institutions, 'institution');
  const officeIds = unique(model.offices, 'office');
  unique(model.tenures, 'tenure');
  unique(model.events, 'party event');
  unique(model.affiliations, 'affiliation');
  unique(model.honours || [], 'honour');
  /** @type {Set<string>} */
  const registered = new Set();
  for (const p of model.nonCandidates) {
    const n = Number(p.personId);
    if (!(n >= NONCANDIDATE_BLOCK.from && n <= NONCANDIDATE_BLOCK.to)) err(`non-candidate ${p.personId}: outside the registered block ${NONCANDIDATE_BLOCK.from}-${NONCANDIDATE_BLOCK.to}`);
    if (registered.has(p.personId)) err(`non-candidate ${p.personId}: listed twice`);
    registered.add(p.personId);
    for (const o of p.officialPersonIds || []) {
      const holder = refs.candidateOfficialIds?.get(o);
      if (holder) err(`non-candidate ${p.personId} (${p.displayName}) shares ${o} with candidate ${holder}: merge them instead`);
    }
  }
  const knownPerson = (/** @type {string | undefined} */ id) => !refs.personIds || refs.personIds.has(String(id)) || registered.has(String(id));
  const knownParty = (/** @type {string} */ id) => !refs.partyIds || refs.partyIds.has(id);
  /**
   * @param {Record<string, unknown>} row
   * @param {string} what
   * @param {[string, string][]} pairs  [date field, its precision field]
   */
  const dates = (row, what, pairs) => {
    for (const [field, prec] of pairs) {
      const value = /** @type {string | null | undefined} */ (row[field]);
      if (value === null || value === undefined) {
        if (row[prec] !== null && row[prec] !== undefined) err(`${what}: ${prec} without a ${field}`);
        continue;
      }
      if (precisionOf(value) !== row[prec]) err(`${what}: ${field} ${value} is ${precisionOf(value)}-precise, recorded as ${row[prec]}`);
    }
  };
  for (const inst of model.institutions) {
    if (inst.partyId && !knownParty(inst.partyId)) err(`institution ${inst.id}: unknown party ${inst.partyId}`);
    let last = '';
    for (const d of inst.dissolutions || []) {
      const what = `institution ${inst.id}, dissolved ${d.dissolved}`;
      const until = d.restored || d.abolished;
      if (Boolean(d.restored) === Boolean(d.abolished)) err(`${what}: it is either restored or abolished`);
      if (!notAfter(d.dissolved, until)) err(`${what}: ends (${until}) before it starts`);
      if (last && !notAfter(last, d.dissolved)) err(`${what}: before the end of the dissolution above it (${last})`);
      if (d.commissioners && d.replacedBy !== 'commissioner') err(`${what}: names a commissioner, and says the ${d.replacedBy} took its place`);
      for (const c of d.commissioners || []) if (c.personId && !knownPerson(c.personId)) err(`${what}: unknown person ${c.personId}`);
      last = until || d.dissolved;
    }
  }
  for (const office of model.offices) {
    if (!institutionIds.has(office.institution)) err(`office ${office.id}: unknown institution ${office.institution}`);
    if (office.partyId && !knownParty(office.partyId)) err(`office ${office.id}: unknown party ${office.partyId}`);
    dates(office, `office ${office.id}`, [['start', 'startPrecision'], ['end', 'endPrecision']]);
  }
  for (const r of model.officesDoc.renames || []) {
    for (const id of [r.from, r.to]) if (id && !officeIds.has(id)) err(`rename ${r.fromName} -> ${r.toName} (${r.date}): unknown office ${id}`);
    if (!(r.citations || []).length) err(`rename ${r.fromName} -> ${r.toName} (${r.date}): no citation`);
  }
  const churchOf = new Map(model.offices.map((o) => [o.id, o.institution]));
  for (const s of model.officesDoc.sees || []) {
    for (const id of s.offices) if (!officeIds.has(id)) err(`see ${s.see}: unknown office ${id}`);
    if (new Set(s.offices.map((id) => churchOf.get(id))).size < 2) err(`see ${s.see}: its offices are all of one church`);
  }
  const officeKinds = new Map(model.offices.map((o) => [o.id, o.kind]));
  /** the last day a tenure is seen @param {{ end?: string | null, stillInPostOn?: string, start?: string | null, startBy?: string }} t */
  const lastSeen = (t) => t.end || t.stillInPostOn || t.start || t.startBy;
  for (const t of model.tenures) {
    const what = `tenure ${t.id}`;
    if (!officeIds.has(t.officeId)) err(`${what}: unknown office ${t.officeId}`);
    if (!knownPerson(t.personId)) err(`${what}: unknown person ${t.personId}`);
    for (const f of /** @type {const} */ (['predecessor', 'successor'])) if (t[f] && !knownPerson(t[f])) err(`${what}: unknown ${f} ${t[f]}`);
    // A post is shared both ways, and only between people seen in it over the same time.
    for (const other of t.sharedWith || []) {
      if (other === t.personId) err(`${what}: shared with its own holder`);
      const back = model.tenures.filter((u) => u.officeId === t.officeId && u.personId === other && u.sharedWith?.includes(t.personId));
      if (!back.length) err(`${what}: shared with ${other}, who has no tenure of ${t.officeId} shared with ${t.personId}`);
      else if (!back.some((u) => notAfter(t.start || t.startBy, lastSeen(u)) && notAfter(u.start || u.startBy, lastSeen(t)))) err(`${what}: shared with ${other}, who is not seen in post at the same time`);
    }
    if (t.role ? officeKinds.get(t.officeId) !== 'council-committee' : officeKinds.get(t.officeId) === 'council-committee') err(`${what}: a committee's tenure, and only a committee's, has a role`);
    if (!t.start && !t.end && !t.startBy && !t.stillInPostOn) err(`${what}: neither a start nor an end`);
    dates(t, what, [['start', 'startPrecision'], ['end', 'endPrecision']]);
    if (!notAfter(t.start, t.end)) err(`${what}: ends (${t.end}) before it starts (${t.start})`);
    if (t.startBy && t.start) err(`${what}: both a start and an in-post-by date`);
    if (!notAfter(t.startBy, t.end)) err(`${what}: ends (${t.end}) before the date it was in post by (${t.startBy})`);
    if (t.stillInPostOn && t.end) err(`${what}: both an end and a still-in-post date (the still-in-post date is for a tenure whose end is not known)`);
    if (!notAfter(t.start, t.stillInPostOn)) err(`${what}: still in post (${t.stillInPostOn}) before it starts (${t.start})`);
    if (!notAfter(t.startBy, t.stillInPostOn)) err(`${what}: still in post (${t.stillInPostOn}) before the date it was in post by (${t.startBy})`);
    if (t.contest && refs.electionKeys && !refs.electionKeys.has(t.contest)) err(`${what}: unknown contest ${t.contest}`);
    if (!(t.citations || []).length) err(`${what}: no citation`);
  }
  for (const e of model.events) {
    const what = `party event ${e.id}`;
    if (!knownParty(e.partyId)) err(`${what}: unknown party ${e.partyId}`);
    for (const r of e.relatedParties || []) if (!knownParty(r.partyId)) err(`${what}: unknown related party ${r.partyId}`);
    for (const p of e.persons || []) if (!knownPerson(p.personId)) err(`${what}: unknown person ${p.personId}`);
    if (precisionOf(e.date) !== e.precision) err(`${what}: date ${e.date} recorded as ${e.precision}`);
  }
  for (const a of model.affiliations) {
    const what = `affiliation ${a.id}`;
    if (!knownPerson(a.personId)) err(`${what}: unknown person ${a.personId}`);
    if (a.partyId && !knownParty(a.partyId)) err(`${what}: unknown party ${a.partyId}`);
    if (!a.partyId && !a.label) err(`${what}: neither a party nor a label`);
    if (!a.start && !a.end) err(`${what}: neither a start nor an end`);
    dates(a, what, [['start', 'startPrecision'], ['end', 'endPrecision']]);
    if (!notAfter(a.start, a.end)) err(`${what}: ends (${a.end}) before it starts (${a.start})`);
    if (Boolean(a.start) !== Boolean(a.startEvent) && a.start) err(`${what}: a start without a start event`);
    if (a.end && !a.endEvent) err(`${what}: an end without an end event`);
  }
  for (const h of model.honours || []) {
    const what = `honour ${h.id}`;
    if (!knownPerson(h.personId)) err(`${what}: unknown person ${h.personId}`);
    if (!h.start && !h.end && !h.startBy) err(`${what}: no date`);
    dates(h, what, [['start', 'startPrecision'], ['end', 'endPrecision']]);
    if (!notAfter(h.start, h.end)) err(`${what}: ends (${h.end}) before it starts (${h.start})`);
    if (h.startBy && h.start) err(`${what}: both a start and an in-post-by date`);
    if (!(h.citations || []).length) err(`${what}: no citation`);
  }
  unique(model.strength || [], 'party strength');
  for (const s of model.strength || []) {
    const what = `party strength ${s.id}`;
    const where = s.council || s.area;
    if (s.id !== [s.body, where, s.date].filter(Boolean).join(':')) err(`${what}: id is not body${where ? `:${where}` : ''}:date`);
    if (refs.bodySlugs && !refs.bodySlugs.has(s.body)) err(`${what}: unknown body ${s.body}`);
    if (s.council && refs.councilIds && !refs.councilIds.has(s.council)) err(`${what}: unknown council ${s.council}`);
    if (s.council && s.area) err(`${what}: both a council and an area`);
    if (precisionOf(s.date) !== s.precision) err(`${what}: date ${s.date} recorded as ${s.precision}`);
    for (const row of s.seats || []) {
      if (row.partyId && !knownParty(row.partyId) && !refs.siteParties?.has(row.partyId)) err(`${what}: unknown party ${row.partyId}`);
      if (row.partyId && row.kind !== 'party') err(`${what}: ${row.printedAs} is ${row.kind} but names a party`);
    }
    const held = (s.seats || []).reduce((n, row) => n + row.seats, 0) + (s.vacant || 0);
    if (held !== s.total) err(`${what}: seats and vacancies add up to ${held}, not the total ${s.total}`);
    if (!(s.citations || []).length) err(`${what}: no citation`);
  }
  bodyFactErrors(model).forEach(err);
  return errors;
}

/**
 * The rules of the facts about councils (data/offices/body-facts.json) a schema cannot state.
 * @param {FactsModel} model
 * @returns {string[]}
 */
export function bodyFactErrors(model) {
  /** @type {string[]} */
  const errors = [];
  const bodies = new Set([...model.institutions.map((i) => i.id), ...model.offices.map((o) => o.id).filter((id) => id.startsWith('irish-commons-'))]);
  const seen = new Set();
  for (const f of model.bodyFacts || []) {
    const err = (/** @type {string} */ text) => errors.push(`body fact ${f.id}: ${text}`);
    if (seen.has(f.id)) err('id used twice');
    seen.add(f.id);
    const stem = `${f.body}:${f.kind}:${f.date || 'undated'}`;
    if (f.id !== stem && !(f.id.startsWith(`${stem}:`) && /^\d+$/.test(f.id.slice(stem.length + 1)))) err('id is not body:kind:date');
    if (!bodies.has(f.body)) err(`unknown body ${f.body}`);
    if (!model.bodyFactsDoc?.sources?.[f.source]) err(`unknown source ${f.source}`);
    if (!f.date === !f.when) err('needs a date, or when it holds, and not both');
    if (f.date && precisionOf(f.date) !== f.precision) err(`date ${f.date} recorded as ${f.precision}`);
    const counts = [f.number, f.numberPrinted, f.definite, f.indefinite, f.total].some((n) => n !== undefined);
    if (!counts && !f.money && !f.quote) err('says nothing');
    if (f.money && !MONEY_KINDS.has(f.kind)) err(`money of ${f.kind}`);
    if (counts && (MONEY_KINDS.has(f.kind) || f.kind === 'patron')) err(`a number of ${f.kind}`);
    if (f.definite !== undefined && f.indefinite !== undefined && f.total !== undefined && f.definite + f.indefinite !== f.total) err(`${f.definite} and ${f.indefinite} are not ${f.total}`);
    if (f.quote && /[;,:]$/.test(f.quote)) err('the quotation stops at a comma');
  }
  return errors;
}

/** The facts about a council that are sums of money. */
const MONEY_KINDS = new Set(['revenue', 'expenditure', 'debt']);

/**
 * Validate every document against its JSON schema (data/schemas). Returns error strings.
 * @param {FactsModel} model
 * @returns {Promise<string[]>}
 */
export async function schemaErrors(model, root = process.cwd()) {
  const { default: Ajv } = await import('ajv');
  const ajv = new Ajv({ allErrors: true, jsonPointers: true });
  const dir = path.join(root, FACT_PATHS.schemas);
  for (const name of ['citation', 'offices', 'tenures', 'party-events', 'affiliations', 'non-candidate-persons', 'honours', 'party-strength', 'body-facts']) {
    ajv.addSchema(JSON.parse(readFileSync(path.join(dir, `${name}.schema.json`), 'utf8')), name);
  }
  /** @type {string[]} */
  const errors = [];
  const run = (/** @type {string} */ schema, /** @type {unknown} */ doc, /** @type {string} */ label) => {
    if (!ajv.validate(schema, doc)) {
      for (const e of (ajv.errors || []).slice(0, 20)) errors.push(`${label}${e.dataPath || ''}: ${e.message}${/** @type {{ allowedValues?: string[] }} */ (e.params)?.allowedValues ? ` (${/** @type {{ allowedValues: string[] }} */ (e.params).allowedValues.join(', ')})` : ''}`);
    }
  };
  run('offices', model.officesDoc, FACT_PATHS.offices);
  for (const [name, doc] of Object.entries(model.tenureDocs)) run('tenures', doc, `${FACT_PATHS.tenuresDir}/${name}`);
  run('party-events', model.eventsDoc, FACT_PATHS.partyEvents);
  run('affiliations', model.affiliationsDoc, FACT_PATHS.affiliations);
  run('non-candidate-persons', model.nonCandidatesDoc, FACT_PATHS.nonCandidates);
  if (model.honoursDoc) run('honours', model.honoursDoc, FACT_PATHS.honours);
  if (model.strengthDoc) run('party-strength', model.strengthDoc, FACT_PATHS.partyStrength);
  if (model.bodyFactsDoc) run('body-facts', model.bodyFactsDoc, FACT_PATHS.bodyFacts);
  return errors;
}

// normalizeLabel and browsePartySlugResolver are pure, shared with the Elections app's party-strength
// tables: packages/core/src/party-browse-slugs.mjs (w59-seats, 18 Dec 2026).
export { browsePartySlugResolver, normalizeLabel } from '@civgraph/core/party-browse-slugs.mjs';

/**
 * Lookups the Browse build uses: tenures by person and by office, events and leaders by party.
 * @param {FactsModel} model
 */
export function indexFactsModel(model) {
  const officeById = new Map(model.offices.map((o) => [o.id, o]));
  const institutionById = new Map(model.institutions.map((i) => [i.id, i]));
  /**
   * Rows grouped by an id field, or by what `key(row)` returns; rows without one are left out.
   * @template R
   * @param {R[]} rows
   * @param {keyof R | ((row: R) => string | null | undefined)} key  every key used is a string id
   * @returns {Map<string, R[]>}
   */
  const by = (rows, key) => {
    /** @type {Map<string, R[]>} */
    const map = new Map();
    for (const row of rows) {
      const k = /** @type {string | null | undefined} */ (typeof key === 'function' ? key(row) : row[key]);
      if (k === null || k === undefined) continue;
      if (!map.has(k)) map.set(k, []);
      /** @type {R[]} */ (map.get(k)).push(row);
    }
    return map;
  };
  // By start (or the date in post by), else end; at the same date a tenure that only ends there comes before one that
  // starts there (Faulkner's leadership ending January 1974 before West's beginning).
  /** @typedef {{ start?: string | null, startBy?: string | null, end?: string | null }} Dated */
  const from = (/** @type {Dated} */ t) => t.start || t.startBy;
  const known = (/** @type {Dated} */ t) => String(from(t) || t.end || '');
  const sortByStart = (/** @type {Dated} */ a, /** @type {Dated} */ b) => known(a).slice(0, 7).localeCompare(known(b).slice(0, 7))
    || (from(a) ? 1 : 0) - (from(b) ? 1 : 0) || known(a).localeCompare(known(b));
  const tenuresByPerson = by(model.tenures, 'personId');
  const tenuresByOffice = by(model.tenures, 'officeId');
  for (const list of [...tenuresByPerson.values(), ...tenuresByOffice.values()]) list.sort(sortByStart);
  const affiliationsByPerson = by(model.affiliations, 'personId');
  for (const list of affiliationsByPerson.values()) list.sort(sortByStart);
  const honoursByPerson = by(model.honours || [], 'personId');
  for (const list of honoursByPerson.values()) list.sort((a, b) => String(a.start || a.startBy || a.end || '').localeCompare(String(b.start || b.startBy || b.end || '')));
  const eventsByParty = by(model.events, 'partyId');
  for (const list of eventsByParty.values()) list.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  // A party's offices (leader, chair ...), through the institution or the office's own partyId.
  const officesByParty = by(model.offices, (o) => o.partyId || institutionById.get(o.institution)?.partyId);
  return { officeById, institutionById, tenuresByPerson, tenuresByOffice, affiliationsByPerson, honoursByPerson, eventsByParty, officesByParty };
}

/**
 * The registry entry whose dates and status a Browse party page gives: the party the page is named for
 * by id, else the one registry entry the page holds, when it is a party (NI Unionist Party, niup). A
 * page of several parties under none of their ids (Green, the two Vanguards) gives none of their dates.
 * @template {{ id: string, type?: string }} T
 * @param {string} slug
 * @param {string[]} registryIds  the registry ids that fold into the page
 * @param {Map<string, T>} byId
 * @returns {T | undefined}
 */
export function registryEntryOfPage(slug, registryIds, byId) {
  const own = byId.get(slug);
  if (own || registryIds.length !== 1) return own;
  const only = byId.get(String(registryIds[0]));
  return only?.type === 'party' ? only : undefined;
}
