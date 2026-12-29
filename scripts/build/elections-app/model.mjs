/**
 * The Civgraph Elections app's data model at build time: pure functions over the records build's
 * rows (contests, candidacies, r_elections), shared by the Phase 0 audit and the pivot extracts
 * (scripts/build/elections-app/data.mjs). No I/O here; elections-app-model.test.mjs.
 *
 * Conventions read from the records (audit, 11 Nov 2026):
 * - an unopposed return is a candidacy whose status is "Elected unopposed" (the `unopposed`
 *   column is never filled), or any candidacy in an election whose contest_status is
 *   "uncontested" that has no votes;
 * - stage-by-stage counts are candidacies' meta.counts arrays; a contest "has stages" when any
 *   candidate has more than one count with a total;
 * - "No party recorded" is the explicit no-label marker; an empty label is the same;
 * - the party of a candidacy is its party id (candidacies.party_id, the one party resolver of the
 *   records build, with the party's name in the candidacy's meta as `partyName`) when the records
 *   carry one; a build without party ids folds the label through party_label_map (lowercased
 *   label -> party slug), as before (partyOf).
 */
import { ballotsOf } from '@civgraph/core/repeated-ballots.mjs';

export const NO_PARTY = 'No party recorded';

/** @param {unknown} v */
export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** @param {unknown} v */
export const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * @param {string | null | undefined} text
 * @returns {any}
 */
export function parseMeta(text) {
  if (!text) return {};
  try { return JSON.parse(text); } catch { return {}; }
}

/** @param {{ status?: string | null }} cand */
export const isUnopposedStatus = (cand) => /unopposed/i.test(String(cand?.status || ''));

/**
 * A candidacy's first-preference votes, or null when there was no poll for it: an unopposed or
 * auto-returned row carries 0 in 252 older rows (packages/core/src/unopposed.mjs, QA H4).
 * @param {{ status?: string | null, first_prefs?: number | null }} cand
 */
export function votesOf(cand) {
  const v = num(cand?.first_prefs);
  if (!v && /unopposed|auto[- ]?returned/i.test(String(cand?.status || ''))) return null;
  return v;
}

/** @param {string | null | undefined} label */
export const hasPartyLabel = (label) => !!label && String(label).trim() !== '' && label !== NO_PARTY;

/**
 * Fold a ballot label the way party_label_map stores it (build-browse-indexes.mjs normalizeName:
 * accents dropped, lowercase, every run of non-alphanumerics one space).
 */
export const foldLabel = (/** @type {unknown} */ label) => String(label || '').replace(/\s+/g, ' ').trim()
  .normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The party ids of a candidacy with no party: the records' sentinels for a blank label and "No party recorded". */
export const NO_PARTY_IDS = Object.freeze(['no-label', 'no-party-recorded']);

/**
 * A candidacy's party: its key (the party id, else the label folded through party_label_map),
 * the merged party's name (the records' `partyName`, else the label), and the label as printed
 * when it differs from that name. Null key and name for no party.
 * @param {{ party_id?: string | null, party_label?: string | null, meta?: any }} c
 * @param {Map<string, string>} [labelMap]
 * @returns {{ key: string | null, name: string | null, asPrinted: string | null }}
 */
export function partyOf(c, labelMap = new Map()) {
  const label = hasPartyLabel(c.party_label) ? String(c.party_label).trim() : null;
  const id = c.party_id ? String(c.party_id) : (c.meta?.partyId ? String(c.meta.partyId) : null);
  if (id && NO_PARTY_IDS.includes(id)) return { key: null, name: null, asPrinted: null };
  if (id) {
    const name = c.meta?.partyName ? String(c.meta.partyName) : label;
    const printed = c.meta?.partyAsPrinted ? String(c.meta.partyAsPrinted) : label;
    return { key: id, name: name || id, asPrinted: printed && name && foldLabel(printed) !== foldLabel(name) ? printed : null };
  }
  if (!label) return { key: null, name: null, asPrinted: null };
  return { key: labelMap.get(foldLabel(label)) || null, name: label, asPrinted: null };
}

/**
 * The stages (count numbers) a candidacy's counts carry with a total.
 * @param {any} meta
 */
export function stagesOf(meta) {
  const counts = Array.isArray(meta?.counts) ? meta.counts : [];
  return counts.filter((/** @type {any} */ c) => isNum(num(c?.total))).length;
}

/**
 * The candidacy's gender, M or F: the value its own return gives, else the gender its person's
 * record holds (scripts/lib/person-gender.mjs: from sources only, each cited on the person's page,
 * Wikidata P21 among them; never from a name), else null.
 * @param {{ gender?: string | null, person_id?: string | null }} c
 * @param {Map<string, string>} [personGender]  person id -> M or F
 * @returns {'M' | 'F' | null}
 */
export function candidacyGender(c, personGender) {
  if (c.gender === 'M' || c.gender === 'F') return c.gender;
  const g = c.person_id ? personGender?.get(String(c.person_id)) : undefined;
  return g === 'M' || g === 'F' ? g : null;
}

/**
 * Facts about one contest, from its row, parsed meta and candidacies.
 * @param {{ electorate?: number | null, turnout_pct?: number | null, quota?: number | null, seats_total?: number | null }} contest
 * @param {any} contestMeta
 * @param {Array<{ status?: string | null, first_prefs?: number | null, party_label?: string | null, person_id?: string | null, gender?: string | null, meta: any }>} cands
 * @param {{ contestStatus?: string | null, labelMap?: Map<string, string> }} [opts]
 */
export function contestFacts(contest, contestMeta, cands, opts = {}) {
  const labelMap = opts.labelMap || new Map();
  // Repeated ballots: fresh votes, so no transfer and no order of election, and no first preferences.
  const ballots = ballotsOf(contestMeta);
  let stages = 0;
  let transfers = false;
  let order = false;
  let votes = false;
  let unopposedCands = 0;
  let labelled = 0;
  let linkedParty = 0;
  let persons = 0;
  let gender = 0;
  for (const c of cands) {
    const s = stagesOf(c.meta);
    if (s > stages) stages = s;
    // Transfers: a non-zero transfer field, or a total that changes between stages (some
    // sources give the running totals only).
    let prev = null;
    for (const k of (Array.isArray(c.meta?.counts) ? c.meta.counts : [])) {
      const t = num(k?.transfers);
      const total = num(k?.total);
      if (t !== null && t !== 0) transfers = true;
      if (prev !== null && total !== null && total !== prev) transfers = true;
      if (total !== null) prev = total;
    }
    if (votesOf(c) !== null) votes = true;
    if ((num(c.meta?.electedAt) || 0) > 1 || (num(c.meta?.excludedAt) || 0) > 1) order = true;
    if (isUnopposedStatus(c)) unopposedCands += 1;
    if (hasPartyLabel(c.party_label)) {
      labelled += 1;
      if (labelMap.has(foldLabel(c.party_label))) linkedParty += 1;
    }
    if (c.person_id) persons += 1;
    if (c.gender === 'M' || c.gender === 'F') gender += 1;
  }
  if (ballots) { transfers = false; order = false; votes = stages > 0; }
  const n = cands.length;
  const unopposed = n > 0 && !votes
    && (unopposedCands > 0 || opts.contestStatus === 'uncontested');
  // A count padded to several stages with unchanged totals (the scraper-style "synthetic
  // stages" of some Irish sources) carries the order of election and exclusion, not stage
  // totals: it is one stage of figures here.
  if (!transfers && !ballots) stages = Math.min(stages, 1);
  return {
    candidates: n,
    votes,
    stages,
    hasStages: stages > 1,
    transfers,
    order: order || (stages > 1 && !ballots),
    electorate: isNum(num(contest.electorate)),
    turnout: isNum(num(contest.turnout_pct)),
    quota: isNum(num(contest.quota)),
    validPoll: isNum(num(contestMeta?.validPoll)),
    spoiled: isNum(num(contestMeta?.spoiled)),
    seats: isNum(num(contest.seats_total)),
    unopposed,
    labelled,
    linkedParty,
    persons,
    gender,
  };
}

/** The decade label ("1920s") of a year. */
export const decadeOf = (/** @type {number | null | undefined} */ year) => (isNum(year) ? `${Math.floor(Number(year) / 10) * 10}s` : 'undated');

/**
 * A fresh tally for the audit.
 * @returns {Tally}
 */
export function emptyTally() {
  return {
    elections: 0, byElections: 0, referendums: 0, withPrevious: 0, systems: {},
    contests: 0, withCandidates: 0, votes: 0, stages: 0, order: 0, transfers: 0, electorate: 0, turnout: 0,
    quota: 0, validPoll: 0, spoiled: 0, seats: 0, unopposed: 0,
    candidacies: 0, labelled: 0, linkedParty: 0, persons: 0, gender: 0,
    provenance: { verified: 0, cited: 0, recorded: 0, none: 0 },
  };
}
/**
 * @typedef {{
 *   elections: number, byElections: number, referendums: number, withPrevious: number, systems: Record<string, number>,
 *   contests: number, withCandidates: number, votes: number, stages: number, order: number, transfers: number,
 *   electorate: number, turnout: number, quota: number, validPoll: number, spoiled: number, seats: number, unopposed: number,
 *   candidacies: number, labelled: number, linkedParty: number, persons: number, gender: number,
 *   provenance: { verified: number, cited: number, recorded: number, none: number },
 * }} Tally
 */

/**
 * Add one election (its row) to a tally.
 * @param {Tally} t
 * @param {{ kind?: string | null, contest_type?: string | null, voting_system?: string | null, previous_key?: string | null }} el
 */
export function tallyElection(t, el) {
  t.elections += 1;
  if (el.kind === 'by-election') t.byElections += 1;
  if (el.contest_type && el.contest_type !== 'election') t.referendums += 1;
  if (el.previous_key) t.withPrevious += 1;
  const sys = el.voting_system || 'unknown';
  t.systems[sys] = (t.systems[sys] || 0) + 1;
}

/**
 * Add one contest's facts to a tally.
 * @param {Tally} t
 * @param {ReturnType<typeof contestFacts>} f
 * @param {string | null | undefined} provenanceStatus
 */
export function tallyContest(t, f, provenanceStatus) {
  t.contests += 1;
  if (f.candidates > 0) t.withCandidates += 1;
  for (const k of /** @type {const} */ (['votes', 'order', 'transfers', 'electorate', 'turnout', 'quota', 'validPoll', 'spoiled', 'seats', 'unopposed'])) {
    if (f[k]) t[k] += 1;
  }
  if (f.hasStages) t.stages += 1;
  t.candidacies += f.candidates;
  t.labelled += f.labelled;
  t.linkedParty += f.linkedParty;
  t.persons += f.persons;
  t.gender += f.gender;
  const p = /** @type {'verified' | 'cited' | 'recorded' | 'none'} */ (['verified', 'cited', 'recorded'].includes(String(provenanceStatus)) ? provenanceStatus : 'none');
  t.provenance[p] += 1;
}

/** A share as a whole percentage string ("—" for 0 of 0). */
export const pct = (/** @type {number} */ part, /** @type {number} */ whole) => (whole ? `${Math.round((100 * part) / whole)}%` : '—');

// ------------------------------------------------------------------ pivot extract rows

/**
 * The columns of the pivot extract (one row per candidacy), in order. Dimensions first, then
 * measures. Kept in step with site/apps/elections/pivot.js FIELDS.
 */
export const EXTRACT_COLUMNS = Object.freeze([
  // dimensions
  'election_key', 'election_slug', 'election', 'body', 'body_slug', 'kind', 'voting_system', 'date', 'year', 'decade',
  'contest_seq', 'area', 'area_slug', 'candidate', 'person_id', 'party', 'party_slug', 'gender', 'incumbent',
  'outcome', 'unopposed',
  // measures
  'votes', 'share', 'final_votes', 'transfers_received', 'seats', 'stages', 'electorate', 'turnout_pct', 'quota', 'valid_poll',
  // added 28 Nov 2026 (owner O3): the merged party's name (the records' party resolver), the
  // label as printed staying in `party`; last, so the earlier columns keep their places
  'party_name',
]);

/**
 * The outcome of a candidacy in words: elected, elected unopposed, excluded, not elected.
 * @param {{ elected?: number | boolean | null, status?: string | null, excluded?: number | boolean | null }} c
 */
export function outcomeOf(c) {
  if (isUnopposedStatus(c)) return 'elected unopposed';
  if (c.elected === 1 || c.elected === true) return 'elected';
  if (c.excluded === 1 || c.excluded === true) return 'excluded';
  return 'not elected';
}

/**
 * Transfers a candidacy received over the count (positive transfers only), or null without stages.
 * @param {any} meta
 */
export function transfersReceived(meta) {
  const counts = Array.isArray(meta?.counts) ? meta.counts : [];
  if (counts.length < 2) return null;
  let sum = 0;
  let any = false;
  for (const c of counts) {
    const t = num(c?.transfers);
    if (t !== null) { any = true; if (t > 0) sum += t; }
  }
  return any ? Math.round(sum * 100) / 100 : null;
}

/**
 * One extract row per candidacy.
 * @param {{ key: string, slug: string, display_title?: string | null, body?: string | null, body_slug: string, kind?: string | null, voting_system?: string | null, date: string, year?: number | null }} el
 * @param {{ seq: number, name: string, slug: string, electorate?: number | null, turnout_pct?: number | null, quota?: number | null, meta: any }} contest
 * @param {{ name?: string | null, person_id?: string | null, party_label?: string | null, gender?: string | null, first_prefs?: number | null, final_votes?: number | null, elected?: number | null, excluded?: number | null, status?: string | null, meta: any }} c
 * @param {{ labelMap?: Map<string, string>, incumbents?: Set<string> | undefined, unopposed?: boolean, stages?: number }} [opts]
 */
export function extractRow(el, contest, c, opts = {}) {
  const labelMap = opts.labelMap || new Map();
  const party = hasPartyLabel(c.party_label) ? String(c.party_label) : NO_PARTY;
  const resolved = partyOf(c, labelMap);
  const valid = num(contest.meta?.validPoll) ?? num(contest.meta?.totalVotes);
  const votes = votesOf(c);
  const share = votes !== null && valid ? Math.round((10000 * votes) / valid) / 100 : null;
  const elected = c.elected === 1 || isUnopposedStatus(c);
  return {
    election_key: el.key,
    election_slug: el.slug,
    election: el.display_title || el.key,
    body: el.body || el.body_slug,
    body_slug: el.body_slug,
    kind: el.kind || '',
    voting_system: el.voting_system || '',
    date: el.date,
    year: num(el.year) ?? num(String(el.date).slice(0, 4)),
    decade: decadeOf(num(el.year) ?? num(String(el.date).slice(0, 4))),
    contest_seq: contest.seq,
    area: contest.name,
    area_slug: contest.slug,
    candidate: c.name || '',
    person_id: c.person_id || null,
    party,
    party_slug: resolved.key,
    gender: c.gender === 'M' || c.gender === 'F' ? c.gender : null,
    incumbent: c.person_id && opts.incumbents ? opts.incumbents.has(String(c.person_id)) : null,
    outcome: outcomeOf(c),
    unopposed: !!opts.unopposed,
    votes,
    share,
    final_votes: num(c.final_votes),
    transfers_received: transfersReceived(c.meta),
    seats: elected ? 1 : 0,
    stages: opts.stages ?? stagesOf(c.meta),
    electorate: num(contest.electorate),
    turnout_pct: num(contest.turnout_pct),
    quota: num(contest.quota),
    valid_poll: valid,
    party_name: resolved.name || NO_PARTY,
  };
}

/**
 * What one body's extract rows say about the tools that can use them (index.json `tools`): its
 * general elections, those with votes for most of their contests, the most contests and the most
 * seats (members returned) one general election had, and whether any of its elections is drawn on
 * a map layer. Pure.
 * @param {ReadonlyArray<{ election_key: string, kind?: string | null, contest_seq: number, votes?: number | null, unopposed?: boolean, seats?: number | null }>} rows
 * @param {ReadonlySet<string>} [layered]  the body's election keys that have a map layer
 * @returns {{ generalElections: number, votedElections: number, maxContests: number, maxSeats: number, mapped: boolean }}
 */
export function bodyToolStats(rows, layered = new Set()) {
  /** @type {Map<string, { contests: Set<number>, voted: Set<number>, seats: number }>} */
  const byElection = new Map();
  let mapped = false;
  for (const r of rows) {
    if (layered.has(r.election_key)) mapped = true;
    if (r.kind === 'by-election') continue;
    const e = byElection.get(r.election_key) || { contests: new Set(), voted: new Set(), seats: 0 };
    e.contests.add(r.contest_seq);
    e.seats += Number(r.seats) || 0;
    if (!r.unopposed && isNum(r.votes) && Number(r.votes) > 0) e.voted.add(r.contest_seq);
    byElection.set(r.election_key, e);
  }
  let votedElections = 0;
  let maxContests = 0;
  let maxSeats = 0;
  for (const e of byElection.values()) {
    maxContests = Math.max(maxContests, e.contests.size);
    maxSeats = Math.max(maxSeats, e.seats);
    // Votes for at least half of its contests (and two of them, where it had two or more): an
    // election mostly returned unopposed, or whose votes are mostly not recorded, has no swing to
    // measure.
    if (e.voted.size >= Math.min(2, e.contests.size) && e.voted.size > 0 && 2 * e.voted.size >= e.contests.size) votedElections += 1;
  }
  return { generalElections: byElection.size, votedElections, maxContests, maxSeats, mapped };
}

/**
 * The person ids elected at an election (for the incumbency of the next one).
 * @param {Array<{ person_id?: string | null, elected?: number | null, status?: string | null }>} cands
 */
export function electedPersons(cands) {
  const out = new Set();
  for (const c of cands) if (c.person_id && (c.elected === 1 || isUnopposedStatus(c))) out.add(String(c.person_id));
  return out;
}

/** CSV text of rows over columns (RFC 4180 quoting; null -> empty). */
export function toCsv(/** @type {string[]} */ columns, /** @type {Array<Record<string, unknown>>} */ rows) {
  const cell = (/** @type {unknown} */ v) => {
    if (v === null || v === undefined) return '';
    const s = typeof v === 'boolean' ? (v ? 'true' : 'false') : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.join(','), ...rows.map((r) => columns.map((c) => cell(r[c])).join(','))].join('\n') + '\n';
}
