// Stage: corrections applied to raw result files (Walker, source-checked fixes, ballot descriptions, printed names, party labels).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import * as ElectionDomain from '@civgraph/core/election-domain.mjs';
import { createPartyLabelInterpreter } from '../../lib/party-label-interpretations.mjs';
import { readRoundCompleteness } from '../../lib/round-completeness.mjs';
import { restoreStageFractions } from '../../lib/stage-fractions.mjs';
import { OLDER_NOTE, fingerprint, noteCheckOf, officialCount } from '../../lib/note-tables.mjs';
import { subPanelIndex } from '../../lib/candidate-sub-panels.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { labelInterpretationRules } from '@civgraph/registries/parties.mjs';
import { createPartyColours, createPartyResolver } from '@civgraph/registries/party-resolver.mjs';
import { nameWithoutTitles, personNameParts } from '@civgraph/core/person-name-parts.mjs';
import { printedGeneration } from '@civgraph/core/name-suffixes.mjs';
import { statesOf } from '@civgraph/registries/statuses.mjs';
import { cleanedNameParts, cleanedWithFill, cleanPrintedName, fillText } from '@civgraph/core/printed-names.mjs';
import { petitionsByContest } from '@civgraph/core/election-petitions.mjs';
import { statisticsByElection } from '@civgraph/core/ballot-paper-statistics.mjs';
import { ROOT, ELECTION_ROOT, PRE1973_COUNCIL_BODY_SLUGS } from './context.mjs';
import { normalizeName, parseNumber, readJson, slash, wikipediaElectorateSource } from './records.mjs';
/** @typedef {import('./types.mjs').SourceRow} SourceRow */
/** @typedef {import('./types.mjs').SourceConstituency} SourceConstituency */
/** @typedef {import('./types.mjs').ScraperCandidate} ScraperCandidate */
/** @typedef {import('./types.mjs').RawResult} RawResult */
/** @typedef {import('./types.mjs').WalkerValues} WalkerValues */
/** @typedef {import('./types.mjs').WalkerCorrection} WalkerCorrection */
/** @typedef {import('./types.mjs').WalkerRecord} WalkerRecord */
/** An overlay file: its records, and (walker-1973-electorates.json) the 1863 return's notes. @typedef {{ records?: WalkerRecord[], return1864?: { contests?: Array<{ sourceFile: string, electorateNote?: string }> } }} WalkerOverlayFile */
/** @typedef {import('./types.mjs').SourceCheckedFix} SourceCheckedFix */

// Election source-backed corrections (generated from the 2026-06-28/30 Wikipedia gap audit).
// - Source-file aliases reconnect manifest constituency rows to existing authoritative raw files whose
//   names predate the current slugify: NI local-government (e.g. 'Area-G' -> belfast-area-g.json,
//   "Giant's Causeway" -> giant-s-causeway.json) and Dáil combined 1921/1922 constituencies
//   (e.g. "Cork East & North East" -> cork-east-north-east.json).
// - Valid-poll corrections overlay a Wikipedia-sourced Valid_Poll where the imported aggregate is corrupt
//   (negative/truncated) while the candidate first-preference rows are intact.
const ELECTION_SOURCE_ALIASES = path.join(ROOT, 'data', 'elections', 'corrections', 'election-source-file-aliases.json');
const NI_LOCAL_VALID_POLL_CORRECTIONS = path.join(ROOT, 'data', 'elections', 'corrections', 'ni-local-valid-poll-corrections.json');
// Pre-1973 council polls that are by-elections on every contest (owner's decision, 13 Dec 2026):
// classifyElection files them as by-elections. The councils are whole-area bodies, so the
// contest-count test never makes one a by-election.
const COUNCIL_BY_ELECTIONS = path.join(ROOT, 'data', 'elections', 'corrections', 'council-by-elections.json');
/** @type {{ records?: Array<{ electionKey: string }> }} */
const councilByElectionDoc = existsSync(COUNCIL_BY_ELECTIONS) ? readJson(COUNCIL_BY_ELECTIONS) : { records: [] };
/** The keys of the pre-1973 council polls filed as by-elections. */
export const COUNCIL_BY_ELECTION_KEYS = new Set((councilByElectionDoc.records || []).map((record) => record.electionKey));
// Northern Ireland council rounds 1921-67 that hold fewer divisions or wards than the council
// elected (often only the contested ones): one line each, "Results for 3 of 22 district electoral
// divisions. ...", shown at the head of the map panel's results so a partial round is not read as
// the whole result. Browse shows the same line (build-browse-indexes.mjs).
export const roundCompleteness = readRoundCompleteness(ROOT);
/** @type {{ aliases?: Record<string, Record<string, string>> }} */
const electionSourceAliasDoc = existsSync(ELECTION_SOURCE_ALIASES) ? readJson(ELECTION_SOURCE_ALIASES) : { aliases: {} };
/** @type {{ records?: Array<{ electionKey: string, constituency: string, validPoll: number, spoilt?: number | null, electorate?: number | null }> }} */
const niLocalValidPollDoc = existsSync(NI_LOCAL_VALID_POLL_CORRECTIONS) ? readJson(NI_LOCAL_VALID_POLL_CORRECTIONS) : { records: [] };
const electionSourceAliasIndex = new Map(
  Object.entries(electionSourceAliasDoc.aliases || {}).map(([electionKey, byConstituency]) => [
    electionKey,
    new Map(Object.entries(byConstituency).map(([constituency, file]) => [normalizeName(constituency), file]))
  ])
);
const niLocalValidPollIndex = new Map(
  (niLocalValidPollDoc.records || []).map((record) => [`${record.electionKey}::${normalizeName(record.constituency)}`, record])
);

/**
 * @param {string} electionKey
 * @param {string} constituency
 * @param {string} dateDir
 */
export function electionSourceAliasFile(electionKey, constituency, dateDir) {
  const byConstituency = electionSourceAliasIndex.get(electionKey);
  if (!byConstituency) return null;
  const file = byConstituency.get(normalizeName(constituency));
  if (!file) return null;
  const full = path.join(dateDir, file);
  return existsSync(full) ? full : null;
}

/**
 * @template {RawResult | null | undefined} R
 * @param {string} electionKey
 * @param {string} constituency
 * @param {R} rawResult
 * @returns {R}
 */
export function applyNiLocalValidPollCorrection(electionKey, constituency, rawResult) {
  const info = rawResult?.Constituency?.countInfo;
  if (!info) return rawResult;
  const record = niLocalValidPollIndex.get(`${electionKey}::${normalizeName(constituency)}`)
    || (info['Constituency_Name']
      ? niLocalValidPollIndex.get(`${electionKey}::${normalizeName(info['Constituency_Name'])}`)
      : null);
  if (!record) return rawResult;
  info['Valid_Poll'] = String(record.validPoll);
  if (record.spoilt != null) info['Spoiled'] = String(record.spoilt);
  if (record.electorate != null && !parseNumber(info['Total_Electorate'])) info['Total_Electorate'] = String(record.electorate);
  const spoiled = parseNumber(info['Spoiled']) || 0;
  const totalPoll = parseNumber(info['Total_Poll']);
  if (totalPoll === null || totalPoll < record.validPoll) info['Total_Poll'] = String(record.validPoll + spoiled);
  return rawResult;
}

// Walker corrections overlay electorate and seat figures read from Walker's two volumes (and, for
// 1832-1880, each seat's own general-election date and party labels he prints), keyed by
// the imported source file. Only records marked 'applied' in the review file are used; the
// pre-1918 electorates fill a field every imported pre-1918 file leaves empty, so they never
// overwrite a figure that is already held.
const WALKER_CORRECTIONS_DIR = path.join(ROOT, 'data', 'elections', 'corrections');
// The correction record statuses (statuses registry, RG-05): the value that marks a record applied,
// and the others a review may give (records with those are not used).
const CORRECTIONS = /** @type {import('@civgraph/types').StatusesRegistry & { machines: { correction: import('@civgraph/types').StatusesRegistry['machines'][string] } }} */ (loadRegistry('statuses'));
const CORRECTION_APPLIED = CORRECTIONS.machines.correction['appliedValue'];
const CORRECTION_STATES = new Set(statesOf(CORRECTIONS, 'correction'));
/** @type {Map<string, WalkerCorrection>} */
const walkerCorrectionIndex = new Map();
/**
 * @template {keyof WalkerValues} K
 * @param {string | undefined} sourceFile
 * @param {K} field
 * @param {WalkerValues[K] | null | undefined} value
 * @param {boolean} [onlyIfEmpty]
 */
function addWalkerCorrection(sourceFile, field, value, onlyIfEmpty = false) {
  if (!sourceFile || value == null) return;
  const key = sourceFile.replace(/\\/g, '/');
  const record = walkerCorrectionIndex.get(key) || {};
  // value is of field's own type (the parameter says so); TS cannot match a generic key's write.
  record[field] = /** @type {WalkerCorrection[K]} */ ({ value, onlyIfEmpty });
  walkerCorrectionIndex.set(key, record);
}
for (const [file, read] of /** @type {Array<[string, (doc: WalkerOverlayFile) => void]>} */ ([
  ['walker-electorate-review.json', (doc) => (doc.records || [])
    .filter((r) => r.status === CORRECTION_APPLIED && r.field === 'electorate')
    .forEach((r) => addWalkerCorrection(r.sourceFile, 'electorate', r.proposedValue))],
  // A contest the review above already corrects keeps that correction (the 1918 records point at
  // the Dail 1918 files, three of which the review replaces with the same Walker figure).
  ['walker-pre1918-electorates.json', (doc) => (doc.records || []).forEach((r) => {
    if (walkerCorrectionIndex.get(String(r.sourceFile).replace(/\\/g, '/'))?.electorate) return;
    addWalkerCorrection(r.sourceFile, 'electorate', r.electorate, true);
  })],
  // Gallagher's electorate for every 1922-44 Dail contest: supplied where the site has none,
  // and put in place of the site's figure only where a recorded tiebreak decided for it.
  ['gallagher-dail-electorates.json', (doc) => (doc.records || [])
    .forEach((r) => addWalkerCorrection(r.sourceFile, 'electorate', r.gallagher?.electorate, r.decision !== 'gallagher'))],
  // The Dail's 1948-89 electorates, from the official result volumes (1954-89) and Walker (1948, 1951);
  // the volumes of 1969-89 also print the total and invalid votes. 'replace' puts the official figure
  // in place of the one imported; 'kept' leaves the imported one.
  ['dail-electorates-1948-89.json', (doc) => (doc.records || []).filter((r) => r.status !== 'kept').forEach((r) => {
    addWalkerCorrection(r.sourceFile, 'electorate', r.electorate, r.status !== 'replace');
    if (r.totalPoll != null && r.spoilt != null) addWalkerCorrection(r.sourceFile, 'poll', { totalPoll: r.totalPoll, spoilt: r.spoilt });
  })],
  // The total poll and spoiled votes of 49 contests that had none (the general election of 1997, the
  // European elections of 1999 and 2009), from Nealon's Guides (w65-nealon).
  ['nealon-polls.json', (doc) => (doc.records || []).forEach((r) => {
    if (r.totalPoll != null && r.spoilt != null) addWalkerCorrection(r.sourceFile, 'poll', { totalPoll: r.totalPoll, spoilt: r.spoilt });
  })],
  // Electorates from Wikipedia's constituency election boxes, for contests whose files record none;
  // the article is named in the panel's Electorate note. A printed compilation read above (Walker,
  // Gallagher) wins: where one already gives the contest an electorate, the Wikipedia record is not
  // applied (owner's rule of 5 Dec 2026: Walker's figure stands unless a second independent source
  // backs Wikipedia's, and then the record belongs in the Walker review, citing both).
  // A record the History of Parliament's constituency page agrees with (alsoIn) credits that page too.
  ['wikipedia-electorates.json', (doc) => (doc.records || []).forEach((r) => {
    if (walkerCorrectionIndex.get(String(r.sourceFile).replace(/\\/g, '/'))?.electorate) return;
    addWalkerCorrection(r.sourceFile, 'electorate', r.electorate, true);
    addWalkerCorrection(r.sourceFile, 'electorateSource', wikipediaElectorateSource(r), true);
  })],
  // NI House of Commons electorates 1921-69 printed by Elliott (1973) and given identically by
  // Boothroyd's Stormont results site, for contests whose files record none.
  ['elliott-stormont-electorates.json', (doc) => (doc.records || []).forEach((r) => {
    addWalkerCorrection(r.sourceFile, 'electorate', r.electorate, true);
    addWalkerCorrection(r.sourceFile, 'electorateSource', 'Sydney Elliott, Northern Ireland Parliamentary Election Results 1921-1972 (1973); the same figure in David Boothroyd, Northern Ireland House of Commons Election Results', true);
  })],
  // Electorates from Walker's tables of the Irish electorate (Irish Historical Studies, 1973), for
  // the 1868-1915 contests that hold none after every source above: only records marked applied
  // (the others agree with, or differ from, the figure held, which stays). The table and page are
  // named in the panel's Electorate note.
  // A record the owner decided for Walker's figure ('replaces': Dungarvan 1880, 13 Dec 2026) puts it in
  // place of the one imported, and its Electorate note names both sources; so does a 'held' record's
  // note (the figure shown and the article's differ). The 1863 contests' notes name H.C. 1864 (350),
  // the return whose 1863 column is their source.
  ['walker-1973-electorates.json', (doc) => {
    for (const r of doc.records || []) {
      if (r.status === CORRECTION_APPLIED && r.replaces != null) {
        addWalkerCorrection(r.sourceFile, 'electorate', r.electorate);
        addWalkerCorrection(r.sourceFile, 'electorateNote', r.electorateNote);
        continue;
      }
      if (r.status === 'held') addWalkerCorrection(r.sourceFile, 'electorateNote', r.electorateNote);
      if (r.status !== CORRECTION_APPLIED) continue;
      if (walkerCorrectionIndex.get(String(r.sourceFile).replace(/\\/g, '/'))?.electorate) continue;
      addWalkerCorrection(r.sourceFile, 'electorate', r.electorate, true);
      // A medium-confidence figure had scan digits repaired from the table's totals: the note says so.
      const repaired = r.confidence === 'medium' ? "; digits repaired from the table's totals" : '';
      // A second printed source of the same figure (Walker 1978 for Cavan 1885).
      const also = (r.alsoPrintedIn || []).map((x) => `; the same in ${x.cite}`).join('');
      addWalkerCorrection(r.sourceFile, 'electorateSource', `B. M. Walker, Irish Historical Studies 18 (1973), Table ${r.table}, p. ${r.page}${repaired}${also}`, true);
    }
    for (const c of doc.return1864?.contests || []) addWalkerCorrection(c.sourceFile, 'electorateNote', c.electorateNote);
  }],
  // By-election causes from Wikipedia's lists, for contests whose files record none.
  ['wikipedia-byelection-causes.json', (doc) => (doc.records || [])
    .forEach((r) => addWalkerCorrection(r.sourceFile, 'cause', `${r.cause} (Wikipedia, ${r.source?.title || 'list of by-elections'})`, true))],
  ['walker-seat-corrections.json', (doc) => (doc.records || [])
    .filter((r) => r.status === CORRECTION_APPLIED && r.field === 'seats')
    .forEach((r) => addWalkerCorrection(r.sourceFile, 'seats', r.proposedValue))],
  // Each seat's own date in the 1832-1880 general elections, as Walker prints it. The contest keeps
  // the election's date (so the election stays whole); this only adds a note to the panel.
  ['walker-constituency-dates-1832-1880.json', (doc) => (doc.records || [])
    .filter((r) => r.status === CORRECTION_APPLIED)
    .forEach((r) => addWalkerCorrection(r.sourceFile, 'dateNote', {
      label: r.dateKind === 'return' ? 'Date of return' : r.contested ? 'Polling day' : 'Returned unopposed',
      date: r.date,
      page: r.page
    }))],
  // Party labels Walker prints differently from the import (Wikipedia's "Peelite" where he prints L or C).
  ['walker-party-corrections.json', (doc) => (doc.records || [])
    .filter((r) => r.status === CORRECTION_APPLIED && r.field === 'party')
    .forEach((r) => {
      const key = r.sourceFile.replace(/\\/g, '/');
      const held = walkerCorrectionIndex.get(key)?.party?.value || [];
      addWalkerCorrection(r.sourceFile, 'party', [...held, { candidate: r.candidate, party: r.proposedValue }]);
    })],
  // 1832-1880 figures Walker prints differently, settled for him: electorates replace the held figure
  // (listed last, so they win over the fill-if-empty electorates above); votes go on the named candidate.
  ['walker-1832-1880-figure-corrections.json', (doc) => (doc.records || [])
    .filter((r) => r.status === CORRECTION_APPLIED)
    .forEach((r) => {
      if (r.field === 'electorate') addWalkerCorrection(r.sourceFile, 'electorate', r.proposedValue);
      if (r.field === 'votes') {
        const held = walkerCorrectionIndex.get(r.sourceFile.replace(/\\/g, '/'))?.votes?.value || [];
        addWalkerCorrection(r.sourceFile, 'votes', [...held, { candidate: r.candidate, votes: r.proposedValue }]);
      }
    })],
  // 1818-1831 contests whose date is Walker's date of return, not the day polling began.
  ['walker-1818-1831-return-dates.json', (doc) => (doc.records || [])
    .filter((r) => r.status === CORRECTION_APPLIED)
    .forEach((r) => addWalkerCorrection(r.sourceFile, 'pollDateKind', r.dateKind))]
])) {
  const full = path.join(WALKER_CORRECTIONS_DIR, file);
  if (!existsSync(full)) continue;
  /** @type {WalkerOverlayFile} */
  const doc = readJson(full);
  // A Walker review status outside the registry's list is not applied, as before; the build names it.
  const unknown = !file.startsWith('walker-') ? [] : [...new Set((doc.records || []).map((r) => r.status).filter((s) => s != null && !CORRECTION_STATES.has(s)))];
  if (unknown.length) console.warn(`WARNING: ${file}: unknown correction status(es) ${unknown.join(', ')} (known: ${[...CORRECTION_STATES].join(', ')}); those records are not applied`);
  read(doc);
}

/**
 * @template {RawResult | null | undefined} R
 * @param {string | null | undefined} resultPath
 * @param {R} rawResult
 * @returns {R}
 */
export function applyWalkerCorrections(resultPath, rawResult) {
  if (!resultPath || !rawResult) return rawResult;
  const record = walkerCorrectionIndex.get(slash(path.relative(ROOT, resultPath)));
  if (!record) return rawResult;
  const info = rawResult.Constituency?.countInfo;
  const meta = !info && rawResult.meta ? rawResult.meta : null;
  if (record.electorate) {
    const { value, onlyIfEmpty } = record.electorate;
    const held = parseNumber(info?.['Total_Electorate']) || parseNumber(meta?.['Total_Electorate'] ?? meta?.['electorate']);
    if (!held && record.electorateSource && !rawResult.electorateSource) rawResult.electorateSource = record.electorateSource.value;
    if (info && !(onlyIfEmpty && parseNumber(info['Total_Electorate']))) info['Total_Electorate'] = String(value);
    if (meta && !(onlyIfEmpty && parseNumber(meta['Total_Electorate'] ?? meta['electorate']))) {
      meta['electorate'] = value;
      if ('Total_Electorate' in meta) meta['Total_Electorate'] = value;
    }
  }
  // The printed total and invalid votes; a turnout the file gives is replaced by theirs.
  const target = info || meta;
  if (record.poll && target) {
    const { totalPoll, spoilt } = record.poll.value;
    const electorate = parseNumber(target['Total_Electorate'] ?? target['electorate']);
    target['Total_Poll'] = String(totalPoll);
    target['Spoiled'] = String(spoilt);
    if (electorate) target['Turnout_Pct'] = String(totalPoll / electorate * 100);
  }
  // A note on the Electorate line naming the sources of the figure shown (walker-1973-electorates.json).
  if (record.electorateNote && !String(rawResult.electorateNote || '').includes(record.electorateNote.value)) {
    rawResult.electorateNote = [rawResult.electorateNote, record.electorateNote.value].filter(Boolean).join('. ');
  }
  if (record.cause && !(typeof rawResult.cause === 'string' && rawResult.cause.trim())) rawResult.cause = record.cause.value;
  if (record.dateNote && !rawResult.pollDate) rawResult.dateNote = record.dateNote.value;
  for (const { candidate, party } of record.party?.value || []) {
    const rows = (rawResult.Constituency?.countGroup || []).filter((row) => fixCandidateName(row) === normalizeName(candidate));
    if (!rows.length) throw new Error(`walker-party-corrections: ${slash(path.relative(ROOT, resultPath))} has no candidate "${candidate}"`);
    for (const row of rows) row['Party_Name'] = party;
  }
  for (const { candidate, votes } of record.votes?.value || []) {
    const rows = (rawResult.Constituency?.countGroup || []).filter((row) => fixCandidateName(row) === normalizeName(candidate));
    if (!rows.length) throw new Error(`walker-1832-1880-figure-corrections: ${slash(path.relative(ROOT, resultPath))} has no candidate "${candidate}"`);
    for (const row of rows) {
      row['Total_Votes'] = String(votes);
      if ('Candidate_First_Pref_Votes' in row) row['Candidate_First_Pref_Votes'] = String(votes);
    }
  }
  if (record.pollDateKind && rawResult.pollDate && !rawResult.pollDateKind) rawResult.pollDateKind = record.pollDateKind.value;
  if (record.seats && info) {
    // walker-seat-corrections.json gives each seat count as a number.
    const seats = /** @type {number} */ (record.seats.value);
    info['Number_Of_Seats'] = String(seats);
    // The second member was imported as defeated. Top the poll by votes; an unopposed double
    // return carries no votes, and then every candidate returned was elected.
    // info is this Constituency's countInfo, so the Constituency is there.
    const rows = /** @type {SourceConstituency} */ (rawResult.Constituency).countGroup || [];
    const isElected = (/** @type {SourceRow} */ row) => /^elected$/i.test(String(row['Status'] || '').trim());
    if (rows.filter(isElected).length < seats) {
      // A row with no figure (null) compares as no votes.
      const polled = rows.filter((row) => /** @type {number} */ (parseNumber(row['Total_Votes'])) > 0);
      // Every polled row has a figure.
      const winners = polled.length
        ? [...polled].sort((a, b) => /** @type {number} */ (parseNumber(b['Total_Votes'])) - /** @type {number} */ (parseNumber(a['Total_Votes']))).slice(0, seats)
        : (rows.length <= seats ? rows : []);
      for (const row of winners) row['Status'] = 'Elected';
    }
  }
  return rawResult;
}

// Source-checked fixes: corrections found by comparing contests with a named source
// (data/elections/corrections/source-checked-fixes.json). Each record names the imported file,
// the source page that shows the right figure, and why; the raw file is left as imported and the
// fix is laid over it at build time, so every changed figure traces to its source. Operations:
//   set              { path: 'meta.quota' | 'Constituency.countInfo.Valid_Poll', value }
//   candidate        { name, votes?, set: { field: value } } -- every row of that candidate (votes: the first preferences, for two of one name)
//   candidateById    { candidateId, set } -- every row with that Candidate_Id (unnamed rows)
//   candidateCount   { name, count, set } -- that candidate's row for one count only
//   addCandidate     { row } -- a row in the file's own format; skipped if the name is present
//   addCandidateRows { rows } -- every count row of one missing candidate, in the file's own
//                    format (one row per count stage); skipped if the name is present
//   candidateStages  { name, stages: [{ count, transfer, total }] } -- later count stages of a candidate the file
//                    has only to an earlier one; the rows follow the candidate's last
//   replaceCandidates{ candidates } -- the whole list (scraper format), for contests imported empty
//   replaceCountRows { rows } -- every count row of the contest, in the file's own format, for a
//                    contest whose counts were rebuilt from a complete source
//   restoreStageFractions {} -- stage totals the import cut to whole votes, rebuilt from the
//                    transfers (scripts/lib/stage-fractions.mjs); after the other operations
// The older notes on Irish council contests as fields, read from the records' reasons (scripts/lib/note-tables.mjs).
const NOTE_TABLES = path.join(ROOT, 'data', 'elections', 'corrections', 'note-tables.json');
const SOURCE_CHECKED_FIXES = path.join(ROOT, 'data', 'elections', 'corrections', 'source-checked-fixes.json');
/** @type {Map<string, SourceCheckedFix>} */
const sourceCheckedFixIndex = new Map(
  (existsSync(SOURCE_CHECKED_FIXES) ? readJson(SOURCE_CHECKED_FIXES).records || [] : [])
    .map((/** @type {SourceCheckedFix} */ record) => [String(record.sourceFile).replace(/\\/g, '/'), record])
);

/** @param {SourceRow | null | undefined} row */
function fixCandidateName(row) {
  return normalizeName(row?.['candidateName'] || row?.['name'] || `${row?.['Firstname'] || ''} ${row?.['Surname'] || ''}`);
}

/**
 * Later count stages of a candidate the file has only to an earlier one, copied from the candidate's
 * last row and put after it. The stages must follow on, one by one, and add up.
 * @param {string} sourceFile
 * @param {SourceRow[] | undefined} list
 * @param {string} name
 * @param {Array<{ count: string, transfer: string, total: string }>} stages
 */
export function addCandidateStages(sourceFile, list, name, stages) {
  const want = normalizeName(name);
  const at = (list || []).findLastIndex((row) => fixCandidateName(row) === want);
  if (!list || at < 0) throw new Error(`source-checked-fixes: ${sourceFile} has no count rows for "${name}"`);
  const last = /** @type {SourceRow} */ (list[at]);
  if (!stages.length) throw new Error(`source-checked-fixes: ${sourceFile} candidateStages has no stages for "${name}"`);
  let id = Math.max(...list.map((row) => Number(row['id']) || 0));
  let held = last;
  const added = stages.map(({ count, transfer, total }) => {
    if (Number(count) !== Number(held['Count_Number']) + 1) throw new Error(`source-checked-fixes: ${sourceFile}: stage ${count} of "${name}" does not follow stage ${held['Count_Number']}`);
    if (Math.abs(Number(held['Total_Votes']) + Number(transfer) - Number(total)) > 0.005) throw new Error(`source-checked-fixes: ${sourceFile}: stage ${count} of "${name}" does not add up`);
    held = { ...last, Count_Number: count, Transfers: transfer, Total_Votes: total, id: id += 1 };
    return held;
  });
  list.splice(at + 1, 0, ...added);
}

// `lenient` is for the copy the national totals are built from when a Wikipedia count sidecar
// has replaced a Dáil contest's rows: a fix written against the sidecar's spelling of a name may
// not find the flat file's row, and the totals should then keep the row as it is, not fail.
// The national party and candidate totals are built from each contest's flat rows. Where no
// count sidecar replaced them, the source-checked fixes have already corrected those same rows
// in place; where one did, the fixes landed on the sidecar's copy, so apply them (and the electorate
// overlays, or the national turnout is a few constituencies') to a copy of the flat rows as well, or
// the totals keep figures the contest itself no longer shows.
/**
 * @param {string | null} resultPath
 * @param {RawResult | null} officialRawResult
 * @param {RawResult | null} wikiEnrichedRawResult
 */
export function rawForTotals(resultPath, officialRawResult, wikiEnrichedRawResult) {
  if (!officialRawResult || wikiEnrichedRawResult === officialRawResult) return officialRawResult;
  const flat = structuredClone(officialRawResult);
  // The overlays' electorate, total and invalid votes are read from meta when the totals are summed.
  flat.meta ??= {};
  return applyPartyLabelInterpretations(resultPath,
    applySourceCheckedFixes(resultPath, applyWalkerCorrections(resultPath, flat), { lenient: true }));
}

// Printed party labels -> the party or independent label the site reads them as
// (data/elections/party-label-interpretations.json, applied by scripts/lib/party-label-interpretations.mjs).
// Applied to every contest after the source-checked fixes, so a fix that names a candidate's
// party wins; the printed label (Party_As_Printed) is never changed. Honours (J.P., M.B.E.) and
// anything no rule settles stay blank, which the site shows as "No label".
// The file is part of the parties registry (data/registries/parties.json parts.labelInterpretations).
const partyLabelInterpreter = createPartyLabelInterpreter(labelInterpretationRules(loadRegistry('parties')));
// The one party resolver (Elections review of 28 Nov 2026, phase 0.1): every candidacy carries the
// party it is counted under, however its label was printed.
const PARTY_RESOLVER = createPartyResolver(/** @type {import('@civgraph/registries/party-resolver.mjs').PartyResolverRegistry} */ (/** @type {unknown} */ (loadRegistry('parties'))));
// Each party's one colour, by its id and the election (the palettes' `electionsById`, with the
// owner's rule of 20 Dec 2026 in that file's description).
const PARTY_COLOUR_OF = createPartyColours(/** @type {Parameters<typeof createPartyColours>[0]} */ (/** @type {unknown} */ (loadRegistry('parties'))));

/**
 * Each candidate's partyId and partyName (party-resolver.mjs) and nameParts, in place; `party`
 * stays the label as the source prints it. The body and date pick the registry's narrowed aliases ("Republican" is
 * Sinn Féin in the Dáil of 1923-27).
 *
 * The parts are read by one rule set per candidacy: a pre-1973 NI council's are those of its
 * cleaned name (printed-names.mjs: the contest's candidacies carry them from applyPrintedNames,
 * fill and all; a summary row, which no fill is keyed to, takes the table's cleaning of its name),
 * never a second reading by personNameParts; every other candidacy's are personNameParts' reading.
 * @param {Array<{ candidates?: Array<Record<string, unknown>> }>} results
 * @param {{ bodySlug?: string | null, bodyGroup?: string | null, date?: string | null }} entry
 */
export function stampCandidateParties(results, entry) {
  const context = { body: entry.bodySlug || null, bodyGroup: entry.bodyGroup || null, date: entry.date || null };
  const printedNames = printedNamesApply(entry);
  for (const result of results) {
    for (const candidate of result.candidates || []) {
      const party = PARTY_RESOLVER.resolve(candidate['party'], context);
      candidate['partyId'] = party.id;
      candidate['partyName'] = party.name;
      // The registry's colour for the party, whatever its result file says.
      candidate['colour'] = PARTY_COLOUR_OF(party.id, context) || candidate['colour'];
      // The cleaned name in its parts (owner decision O5); nameAsPrinted stays verbatim, titles and all.
      if (printedNames) {
        if (!candidate['nameParts'] && candidate['name'] && candidate['name'] !== 'Non-transferable') {
          const parts = cleanedNameParts(cleanPrintedName(String(candidate['name']), /** @type {NonNullable<typeof nameTable>} */ (nameTable)));
          if (parts.last) candidate['nameParts'] = parts;
        }
      } else {
        // A source-checked fix that names a candidate in full (Name_Parts, beside Name_Display and
        // Name_As_Printed) keeps its parts; the rest are read from the name.
        const parts = personNameParts(candidate['name']);
        if (parts.last && !candidate['nameParts']) candidate['nameParts'] = parts;
      }
      // A generation the print shows and the cleaned name lost ("S. Moore (sen.)"): the parts carry it too
      // (packages/core/src/name-suffixes.mjs); the name as printed is never changed.
      const shownParts = /** @type {Record<string, string> | undefined} */ (candidate['nameParts']);
      if (shownParts?.['last'] && !shownParts['suffix']) {
        const generation = printedGeneration(String(candidate['nameAsPrinted'] || candidate['Name_As_Printed'] || ''));
        if (generation) candidate['nameParts'] = { ...shownParts, suffix: generation };
      }
      if (printedNames) continue;
      // Honorifics and ranks are left to the name as printed (Elections plan 2.12; the pre-1973
      // councils' table does the same): the shown name is the name without them. `name`, which the
      // person ids are keyed on, is unchanged.
      const shown = typeof candidate['name'] === 'string' ? nameWithoutTitles(candidate['name']) : '';
      if (shown && shown !== candidate['name'] && !candidate['displayName']) {
        candidate['displayName'] = shown;
        if (!candidate['nameAsPrinted']) candidate['nameAsPrinted'] = candidate['name'];
      }
    }
    stampResultColours(result);
    stampRowColours(result, (label) => PARTY_COLOUR_OF(PARTY_RESOLVER.resolve(label, context).id, context));
  }
}

/**
 * The colour of a contest's other rows that name a party -- the count by count, the count's animation
 * and the members returned -- from its stamped candidates of that label, else the registry's for the
 * label at that election. They kept the result file's colour: the Nationalist Party of 1973 was green
 * in Browse and lilac in the map's results (29 Dec 2026).
 * @param {Record<string, any>} result
 * @param {(label: string) => string} colourOf
 */
function stampRowColours(result, colourOf) {
  /** @type {Map<string, string>} */
  const byLabel = new Map();
  for (const candidate of result['candidates'] || []) if (candidate.party && candidate.colour && !byLabel.has(candidate.party)) byLabel.set(candidate.party, candidate.colour);
  /** @param {unknown} rows @param {string} field */
  const stamp = (rows, field) => {
    for (const row of Array.isArray(rows) ? rows : []) {
      const label = row?.Party_Name || row?.party;
      if (!label || typeof label !== 'string' || !row[field]) continue;
      if (!byLabel.has(label)) byLabel.set(label, colourOf(label));
      row[field] = byLabel.get(label) || row[field];
    }
  };
  stamp(result['countGroup'], 'Party_Colour');
  stamp(result['animationPayload']?.Constituency?.countGroup, 'Party_Colour');
  stamp(result['elected'], 'colour');
}

/**
 * A contest's own colours (its winner's and its leader's) from its stamped candidates of that party:
 * they were looked up by the party's name, which does not say which election it is.
 * @param {{ candidates?: Array<Record<string, unknown>>, colour?: unknown, leadingColour?: unknown, winnerParty?: unknown, leadingParty?: unknown }} result
 */
function stampResultColours(result) {
  const of = (/** @type {unknown} */ party) => (party ? (result.candidates || []).find((candidate) => candidate['party'] === party)?.['colour'] : undefined);
  if (result.colour) result.colour = of(result.winnerParty || result.leadingParty) || result.colour;
  if (result.leadingColour) result.leadingColour = of(result.leadingParty) || result.leadingColour;
}

/**
 * @template {RawResult | null | undefined} R
 * @param {string | null | undefined} resultPath
 * @param {R} rawResult
 * @returns {R}
 */
export function applyPartyLabelInterpretations(resultPath, rawResult) {
  if (!resultPath || !rawResult) return rawResult;
  const [body = '', date = ''] = slash(path.relative(ELECTION_ROOT, resultPath)).split('/');
  return partyLabelInterpreter.apply({ body, date }, rawResult);
}

// A flat contest file whose candidate list a replaceCandidates fix replaces -- one imported empty,
// or with another contest's rows (a 1927 file holding the later by-election) -- takes the new list
// as soon as it is read, before anything else looks at it. A Dáil contest's Wikipedia count
// sidecar then finds the candidates it matches its rows to, and the national totals, built from
// the flat rows, count the right votes; replaced later, the list would overwrite the sidecar's
// count-by-count rows instead.
//
// So do the figures a fix sets on the file's own `meta` (electorate, quota, total poll, spoiled).
// A count sidecar writes its countInfo from that meta, and the page reads countInfo first: set
// after the sidecar, 471 corrected figures of 24 Dec 2026 never reached the site (the electorate
// of European 2009 South, 802,696, still read 861,727). The overlays that settle a figure later
// (Walker, Gallagher, the official volumes) still win, as they did.
/** @type {Set<string>} */
const prefilledImports = new Set();
/**
 * @param {string} resultPath
 * @param {RawResult} rawResult
 * @returns {RawResult}
 */
export function fillReplacedImport(resultPath, rawResult) {
  if (!resultPath || !rawResult || rawResult.Constituency?.countGroup) return rawResult;
  if (!Array.isArray(rawResult.candidates)) return rawResult;
  const key = slash(path.relative(ROOT, resultPath));
  const operations = sourceCheckedFixIndex.get(key)?.operations || [];
  const figures = fileFigures(operations);
  const filled = figures ? { ...rawResult, meta: { ...rawResult.meta, ...figures } } : rawResult;
  const fill = operations.find((op) => op.op === 'replaceCandidates');
  if (!fill) return filled;
  prefilledImports.add(key);
  // A replaceCandidates operation carries its list.
  return { ...filled, candidates: /** @type {ScraperCandidate[]} */ (fill.candidates).map((candidate) => ({ ...candidate })) };
}

/**
 * The figures a source-checked fix sets on the contest file's own `meta`, by field; null for none.
 * @param {Array<{ op?: string, path?: string, value?: unknown }>} operations
 * @returns {Record<string, unknown> | null}
 */
export function fileFigures(operations) {
  /** @type {Record<string, unknown>} */
  const figures = {};
  for (const { op, path: where, value } of operations) {
    const field = op === 'set' ? /^meta\.(\w+)$/.exec(String(where))?.[1] : undefined;
    if (field) figures[field] = value;
  }
  return Object.keys(figures).length ? figures : null;
}

/**
 * @template {RawResult | null | undefined} R
 * @param {string | null | undefined} resultPath
 * @param {R} rawResult
 * @param {{ lenient?: boolean }} [options]
 * @returns {R}
 */
export function applySourceCheckedFixes(resultPath, rawResult, { lenient = false } = {}) {
  if (!resultPath || !rawResult) return rawResult;
  const record = sourceCheckedFixIndex.get(slash(path.relative(ROOT, resultPath)));
  if (!record) return rawResult;
  const rows = () => rawResult.Constituency?.countGroup || rawResult.candidates || [];
  for (const op of record.operations || []) {
    // A totalsOnly op corrects the flat rows the national totals are built from, for a contest
    // whose displayed rows come from a count sidecar that already carries the right figures.
    if (op.totalsOnly && !lenient) continue;
    // The totals' copy takes only fixes to a candidate's own row; structural ops (paths, added or
    // replaced rows) are written against the displayed rows' shape and would misread the flat file.
    // A totalsOnly addCandidate carries a row in the flat file's own shape.
    if (lenient && !['candidate', 'candidateById', 'candidateCount'].includes(op.op) && !(op.op === 'addCandidate' && op.totalsOnly)) continue;
    // A list that filled an empty import has already been laid in by fillReplacedImport.
    if (op.op === 'replaceCandidates' && prefilledImports.has(slash(path.relative(ROOT, resultPath)))) continue;
    if (op.op === 'set') {
      const keys = String(op.path).split('.');
      /** @type {SourceRow} */
      let target = rawResult;
      // Each step of the path is an object, or is made one.
      for (const key of keys.slice(0, -1)) target = /** @type {SourceRow} */ (target[key] ??= {});
      // split() returns at least one part.
      target[/** @type {string} */ (keys.at(-1))] = op.value;
    } else if (op.op === 'candidate') {
      const want = normalizeName(op.name);
      // Two of one name in a contest (Cavan 1954) are told apart by their first preferences.
      const matched = rows().filter((row) => fixCandidateName(row) === want
        && (op.votes === undefined || Number(row['Candidate_First_Pref_Votes'] ?? row['first_pref']) === op.votes));
      if (!matched.length && lenient) continue;
      if (!matched.length) throw new Error(`source-checked-fixes: ${record.sourceFile} has no candidate "${op.name}"`);
      for (const row of matched) {
        Object.assign(row, op.set);
        // A fix written against the import's field (`party`) also corrects the count rows a count sidecar
        // made from that import, which carry the label and its colour as Party_Name and Party_Colour.
        const party = op.set?.['party'];
        if (party && 'Party_Name' in row && !op.set?.['Party_Name']) {
          row['Party_Name'] = party;
          if (!op.set?.['Party_Colour']) row['Party_Colour'] = ElectionDomain.partyColour(party);
        }
      }
    } else if (op.op === 'candidateCount') {
      const matched = rows().filter((row) => fixCandidateName(row) === normalizeName(op.name) && String(row['Count_Number']) === String(op.count));
      if (!matched.length && lenient) continue;
      if (!matched.length) throw new Error(`source-checked-fixes: ${record.sourceFile} has no count ${op.count} row for "${op.name}"`);
      for (const row of matched) Object.assign(row, op.set);
    } else if (op.op === 'candidateById') {
      // Rows the source left without a usable name ("Party") are told apart by their id.
      const matched = rows().filter((row) => String(row['Candidate_Id'] ?? row['candidateId'] ?? '') === String(op.candidateId));
      if (!matched.length && lenient) continue;
      if (!matched.length) throw new Error(`source-checked-fixes: ${record.sourceFile} has no candidate id "${op.candidateId}"`);
      for (const row of matched) Object.assign(row, op.set);
    } else if (op.op === 'addCandidate') {
      const list = rawResult.Constituency?.countGroup || (rawResult.candidates ??= []);
      if (!list.some((row) => fixCandidateName(row) === fixCandidateName(op.row))) list.push({ ...op.row });
    } else if (op.op === 'addCandidateRows') {
      const list = rawResult.Constituency?.countGroup || (rawResult.candidates ??= []);
      if (!op.rows?.length) throw new Error(`source-checked-fixes: ${record.sourceFile} addCandidateRows has no rows`);
      // op.rows was found non-empty on the line above.
      if (!list.some((row) => fixCandidateName(row) === fixCandidateName(/** @type {SourceRow[]} */ (op.rows)[0]))) list.push(...op.rows.map((row) => ({ ...row })));
    } else if (op.op === 'candidateStages') {
      addCandidateStages(record.sourceFile, rawResult.Constituency?.countGroup, String(op.name), op.stages || []);
    } else if (op.op === 'replaceCandidates') {
      // A replaceCandidates operation carries its list.
      rawResult.candidates = /** @type {ScraperCandidate[]} */ (op.candidates).map((candidate) => ({ ...candidate }));
    } else if (op.op === 'replaceCountRows') {
      if (!rawResult.Constituency?.countGroup) throw new Error(`source-checked-fixes: ${record.sourceFile} has no count rows to replace`);
      if (!op.rows?.length) throw new Error(`source-checked-fixes: ${record.sourceFile} replaceCountRows has no rows`);
      rawResult.Constituency.countGroup = op.rows.map((row) => ({ ...row }));
    } else if (op.op === 'restoreStageFractions') {
      if (!rawResult.Constituency?.countGroup) throw new Error(`source-checked-fixes: ${record.sourceFile} has no count rows to restore`);
      restoreStageFractions(rawResult.Constituency.countGroup);
    } else {
      throw new Error(`source-checked-fixes: unknown operation ${op.op} for ${record.sourceFile}`);
    }
  }
  const source = record.source || {};
  const named = [source.publisher, source.title].filter(Boolean).join(', ');
  // A record may also carry a sourceNote: something about the source's own figures (an official
  // sheet that does not add up), shown as a source note, not as a correction. A record with
  // only a sourceNote changes nothing and adds no correction note.
  // The older notes on Irish council contests reach readers as a table, never as their text.
  const table = noteTableOf(record);
  if (record.reason && !table) {
    const note = `${record.reason}${named ? ` (${named})` : ''}`;
    rawResult.correctionNote = rawResult.correctionNote ? `${rawResult.correctionNote} ${note}` : note;
  }
  if (record.sourceNote) rawResult.sourceNote = record.sourceNote;
  if (record.officialResults) rawResult.officialCheck = officialCheckOf(record);
  if (table) {
    const counts = path.join(ROOT, 'data', 'elections', 'roi-local-counts', table.sourceFile.replace(/^ireland-local\//, ''));
    rawResult.officialCheck = noteCheckOf(table, record, officialCount(existsSync(counts) ? readJson(counts) : null));
  }
  return rawResult;
}

/** @type {Map<string, import('../../lib/note-tables.mjs').NoteTable> | null} */
let noteTableIndex = null;

/**
 * An older note's fields (data/elections/corrections/note-tables.json), null for any other record.
 * A note that has changed since it was read stops the build: its table would say something else.
 * @param {SourceCheckedFix} record
 */
export function noteTableOf(record) {
  if (!OLDER_NOTE.test(record.reason || '')) return null;
  noteTableIndex ??= new Map(/** @type {import('../../lib/note-tables.mjs').NoteTable[]} */ (readJson(NOTE_TABLES).records).map((t) => [`data/elections-source/data/elections/${t.sourceFile}`, t]));
  const table = noteTableIndex.get(record.sourceFile);
  if (!table || table.note !== fingerprint(String(record.reason))) throw new Error(`note-tables.json: ${record.sourceFile} is ${table ? 'read from an earlier note' : 'missing'}: run node scripts/build/build-note-tables.mjs`);
  return table;
}

/**
 * A contest checked against its official results (packages/core/src/official-check.mjs): the record's
 * officialResults with the valid poll and seats its own operations set, and the official book it
 * cites ("<title> (<month> <year>), p. N" of its official additional source).
 * @param {SourceCheckedFix} record
 * @returns {import('@civgraph/core/official-check.mjs').OfficialCheck}
 */
export function officialCheckOf(record) {
  const set = (/** @type {string} */ field) => Number(record.operations?.find((op) => op.op === 'set' && op.path === field)?.value);
  const book = (record.additionalSources || []).find((source) => source.kind === 'official' && /\(\w+ \d{4}\), pp?\. /.test(String(source.title)));
  const printed = /\((?:\w+ )?(\d{4})\), (pp?\. .+)$/.exec(String(book?.title || ''));
  if (!book || !printed || !Number.isFinite(set('meta.valid_poll')) || !Number.isFinite(set('seats'))) {
    throw new Error(`source-checked-fixes: ${record.sourceFile} has officialResults without its valid poll, seats and official book`);
  }
  return {
    .../** @type {Omit<import('@civgraph/core/official-check.mjs').OfficialCheck, 'validPoll' | 'seats' | 'book'>} */ (record.officialResults),
    validPoll: set('meta.valid_poll'),
    seats: set('seats'),
    book: { publisher: String(book.publisher), year: String(printed[1]), pages: String(printed[2]) },
  };
}

// Ballot paper descriptions (data/elections/ballot-descriptions.json): what a candidate's ballot
// paper said, kept apart from the party they stood for (the All Night Party's joke descriptions,
// "Democratic Unionist Party - D.U.P."). Each contest names the sheet the descriptions come from;
// candidates are matched by name as the contest finally reads, after the source-checked fixes.
const BALLOT_DESCRIPTIONS = path.join(ROOT, 'data', 'elections', 'ballot-descriptions.json');
// Election petition outcomes as dated facts on the contests petitioned against (owner decision #6,
// 30 Nov 2026; packages/core/src/election-petitions.mjs), keyed by contest file.
const WESTMINSTER_PETITIONS = path.join(ROOT, 'data', 'elections', 'westminster-petitions.json');
export const PETITIONS_BY_CONTEST = petitionsByContest(existsSync(WESTMINSTER_PETITIONS) ? JSON.parse(readFileSync(WESTMINSTER_PETITIONS, 'utf8')) : null);
// Rejected ballot papers by reason, and postal and proxy votes, by election
// (packages/core/src/ballot-paper-statistics.mjs): each contest carries its own figures.
const BALLOT_PAPER_STATISTICS = path.join(ROOT, 'data', 'elections', 'ballot-paper-statistics.json');
export const BALLOT_PAPERS_BY_ELECTION = statisticsByElection(existsSync(BALLOT_PAPER_STATISTICS) ? readJson(BALLOT_PAPER_STATISTICS) : { licence: { name: '', url: '' }, rounds: [] });
// Notes on electorates that are right as printed but mislead (the lists of 1833-49; owner approval of
// 23 Dec 2026, item 4): packages/core/src/electorate-notes.mjs says which contests carry one.
const ELECTORATE_NOTES_FILE = path.join(ROOT, 'data', 'elections', 'electorate-notes.json');
/** @type {import('@civgraph/core/electorate-notes.mjs').ElectorateNotes} */
export const ELECTORATE_NOTES = existsSync(ELECTORATE_NOTES_FILE) ? readJson(ELECTORATE_NOTES_FILE) : { notes: [] };
/** @type {Map<string, { candidates?: Record<string, string> }>} */
const ballotDescriptionIndex = new Map(
  Object.entries(existsSync(BALLOT_DESCRIPTIONS) ? readJson(BALLOT_DESCRIPTIONS).contests || {} : {})
    .map(([sourceFile, contest]) => [sourceFile.replace(/\\/g, '/'), contest])
);

/**
 * @template {RawResult | null | undefined} R
 * @param {string | null | undefined} resultPath
 * @param {R} rawResult
 * @returns {R}
 */
export function applyBallotDescriptions(resultPath, rawResult) {
  if (!resultPath || !rawResult) return rawResult;
  const contest = ballotDescriptionIndex.get(slash(path.relative(ROOT, resultPath)));
  if (!contest) return rawResult;
  // The file keeps every description as the sheet gives it. All are carried, including those a
  // contest's sameAsParty lists as only restating the party ("Democratic Unionist Party - D.U.P."):
  // they are the verbatim label the "Show labels as printed" column shows; the default view shows
  // the party alone.
  const byName = new Map(Object.entries(contest.candidates || {})
    .map(([name, text]) => [normalizeName(name), text]));
  for (const row of rawResult.Constituency?.countGroup || []) {
    const text = byName.get(fixCandidateName(row));
    if (text) row['Ballot_Description'] = text;
  }
  for (const candidate of rawResult.candidates || []) {
    const text = byName.get(normalizeName(candidate.name || ''));
    if (text) candidate['ballotDescription'] = text;
  }
  return rawResult;
}

// Names as the notices of an election print them (data/elections/ballot-names.json, 25 Dec 2026):
// Gerry Fitt stood in October 1974 as "Fitt, Gerard". The name shown stays the one the candidate is
// known by and the notice's stands beside it as the name as printed; candidateName, which the person
// ids are keyed on, is untouched. Applied after the source-checked fixes, whose corrected name
// (Name_Display) wins. A name with no row in its contest stops the build: it would be lost unseen.
const BALLOT_NAMES = path.join(ROOT, 'data', 'elections', 'ballot-names.json');
/** @type {Map<string, Record<string, string>>} */
const ballotNameIndex = new Map(
  Object.entries(existsSync(BALLOT_NAMES) ? readJson(BALLOT_NAMES).contests || {} : {})
    .map(([sourceFile, contest]) => [sourceFile, contest.candidates || {}])
);

/**
 * @template {RawResult | null | undefined} R
 * @param {string | null | undefined} resultPath
 * @param {R} rawResult
 * @returns {R}
 */
export function applyBallotNames(resultPath, rawResult) {
  if (!resultPath || !rawResult) return rawResult;
  const file = slash(path.relative(ROOT, resultPath));
  for (const [name, printed] of Object.entries(ballotNameIndex.get(file) || {})) {
    const rows = (rawResult.Constituency?.countGroup || []).filter((row) => fixCandidateName(row) === normalizeName(name));
    if (!rows.length) throw new Error(`ballot-names: ${file} has no candidate "${name}"`);
    for (const row of rows) {
      row['Name_Display'] ||= name;
      row['Name_As_Printed'] = printed;
    }
  }
  return rawResult;
}

// The order in which members were declared elected, where the official sheet prints it
// (data/elections/order-of-election.json, 29 Dec 2026): Order_Of_Election on each count row, which the
// summary shows in place of the order worked out from the count (core electionOrder). A name with no
// row in its contest stops the build: it would be lost unseen.
const ORDER_OF_ELECTION = path.join(ROOT, 'data', 'elections', 'order-of-election.json');
/** @type {Map<string, string[]>} */
const orderOfElectionIndex = new Map(
  Object.entries(existsSync(ORDER_OF_ELECTION) ? readJson(ORDER_OF_ELECTION).contests || {} : {})
    .map(([sourceFile, contest]) => [sourceFile, contest.order || []])
);

/**
 * @template {RawResult | null | undefined} R
 * @param {string | null | undefined} resultPath
 * @param {R} rawResult
 * @returns {R}
 */
export function applyOrderOfElection(resultPath, rawResult) {
  if (!resultPath || !rawResult) return rawResult;
  const file = slash(path.relative(ROOT, resultPath));
  (orderOfElectionIndex.get(file) || []).forEach((name, i) => {
    const rows = (rawResult.Constituency?.countGroup || []).filter((row) => fixCandidateName(row) === normalizeName(name));
    if (!rows.length) throw new Error(`order-of-election: ${file} has no candidate "${name}"`);
    for (const row of rows) row['Order_Of_Election'] = i + 1;
  });
  return rawResult;
}

// The results sheets' own wording, council elections of 1973 to 1997 (owner approval of 23 Dec 2026;
// data/elections/ni-local/declaration-sheet-wording.json): what the Electoral Office's declaration
// sheet prints beside each candidate. It is the sheet's wording, not the ballot paper's, so it is
// Party_As_Printed and never Ballot_Description. Applied after the label interpretations, so it is
// shown beside the party and never decides it; the sheet's full wording takes the place of an
// abbreviated one an earlier fix recorded.
const DECLARATION_SHEETS = path.join(ROOT, 'data', 'elections', 'ni-local', 'declaration-sheet-wording.json');
/** @type {Map<string, Map<string, string>>} sourceFile -> name key (or "name #id") -> wording */
const declarationSheetIndex = new Map(
  Object.entries(existsSync(DECLARATION_SHEETS) ? readJson(DECLARATION_SHEETS).contests || {} : {})
    .map(([sourceFile, contest]) => [sourceFile, new Map(Object.entries(/** @type {Record<string, string>} */ (contest.candidates || {}))
      .map(([name, text]) => { const [plain = '', id] = name.split(' #'); return [id ? `${normalizeName(plain)} #${id}` : normalizeName(name), text]; }))])
);

/**
 * @template {RawResult | null | undefined} R
 * @param {string | null | undefined} resultPath
 * @param {R} rawResult
 * @returns {R}
 */
export function applyDeclarationSheetWording(resultPath, rawResult) {
  if (!resultPath || !rawResult) return rawResult;
  const wording = declarationSheetIndex.get(slash(path.relative(ROOT, resultPath)));
  if (!wording) return rawResult;
  const of = (/** @type {string} */ name, /** @type {unknown} */ id) => wording.get(`${name} #${id ?? ''}`) ?? wording.get(name);
  for (const row of rawResult.Constituency?.countGroup || []) {
    const text = of(fixCandidateName(row), row['Candidate_Id']);
    if (text) row['Party_As_Printed'] = text;
  }
  for (const candidate of rawResult.candidates || []) {
    const text = of(normalizeName(candidate.name || ''), candidate['id']);
    if (text) candidate['partyAsPrinted'] = text;
  }
  return rawResult;
}

// The cleaned names of the pre-1973 Northern Ireland council candidates (owner approval of 28 Nov
// 2026): the printer's conventions read by the table (data/elections/ni-local/name-abbreviations.json)
// and the forenames the same person's other candidacies write out (forename-fills.json, written by
// scripts/ingest/ni-local/build-forename-fills.mjs), by packages/core/src/printed-names.mjs. Each
// count row gains Name_Display, Name_Parts, Name_Changes and (for a fill) Name_Fill_Evidence; the
// candidacy carries them as displayName, nameParts, nameChanges and nameFillEvidence. candidateName
// and Name_As_Printed are untouched: the person ids are keyed on the one, and the other is verbatim.
const NAME_TABLE = path.join(ROOT, 'data', 'elections', 'ni-local', 'name-abbreviations.json');
const FORENAME_FILLS = path.join(ROOT, 'data', 'elections', 'ni-local', 'forename-fills.json');
const nameTable = existsSync(NAME_TABLE) ? readJson(NAME_TABLE) : null;
/** @type {Map<string, Record<string, import('@civgraph/core/printed-names.mjs').ForenameFill>>} */
const forenameFillIndex = new Map(Object.entries(existsSync(FORENAME_FILLS) ? readJson(FORENAME_FILLS).fills || {} : {}));

/**
 * Whether a body's candidates are named by the printed-names cleaning (the pre-1973 NI councils).
 * @param {{ bodySlug?: string | null }} entry
 */
const printedNamesApply = (entry) => Boolean(nameTable && entry.bodySlug && PRE1973_COUNCIL_BODY_SLUGS.has(entry.bodySlug));

/**
 * @template {RawResult | null | undefined} R
 * @param {{ bodySlug: string }} entry
 * @param {string | null | undefined} resultPath
 * @param {R} rawResult
 * @returns {R}
 */
export function applyPrintedNames(entry, resultPath, rawResult) {
  if (!resultPath || !rawResult || !printedNamesApply(entry)) return rawResult;
  const fills = forenameFillIndex.get(slash(path.relative(ROOT, resultPath))) || {};
  for (const row of rawResult.Constituency?.countGroup || []) {
    const name = ElectionDomain.candidateDisplayName(row);
    if (!name || name === 'Non-transferable') continue;
    const fill = fills[name];
    const typed = cleanedWithFill(name, nameTable, fill);
    // The generation the print shows where the name as typed left it out ("John Adrain" printed "John Adrain, jun."):
    // the cleaned name carries it too (name-suffixes.mjs), so the display shows it; the name as printed is unchanged.
    const printedSuffix = typed.parsed && typed.parts.last && !typed.parts.suffix ? printedGeneration(String(row['Name_As_Printed'] || '')) : '';
    const cleaned = printedSuffix
      ? { ...typed, parts: { ...typed.parts, suffix: printedSuffix }, display: `${typed.display} ${printedSuffix}`,
        changes: [...typed.changes, { rule: 'suffix-as-printed', from: '', to: printedSuffix }] }
      : typed;
    row['Name_Display'] = cleaned.display;
    const parts = cleanedNameParts(cleaned);
    if (parts.last) row['Name_Parts'] = parts;
    if (cleaned.changes.length) row['Name_Changes'] = cleaned.changes;
    if (fill?.evidence?.length && cleaned.changes.some((c) => c.rule === fill.rule && c.to === fillText(fill))) row['Name_Fill_Evidence'] = fill.evidence;
  }
  return rawResult;
}

// The sub-panel each Seanad panel candidate stood on (data/elections/seanad-sub-panels.json, from the
// Seanad Returning Officer's panels of candidates and statements of the candidates elected), carried
// on the count rows as Sub_Panel and in the summaries as subPanel (scripts/lib/candidate-sub-panels.mjs).
const SUB_PANELS = path.join(ROOT, 'data', 'elections', 'seanad-sub-panels.json');
export const subPanels = subPanelIndex(existsSync(SUB_PANELS) ? readJson(SUB_PANELS) : null, (name) => normalizeName(name));

// An unopposed return was imported with its columns shifted: the member's name in the vote
// columns and the party split across Firstname and Surname, so the pane named "Irish Unionist"
// as the MP. 446 of 1,355 pre-1918 Westminster rows came in this way. Restore name and party;
// an unopposed return has no vote. Checked against Wikipedia's lists of MPs elected: 410 of the
// 411 restored names that could be matched to a seat name the member Wikipedia gives.
/**
 * @template {RawResult | null | undefined} R
 * @param {R} rawResult
 * @returns {R}
 */
export function repairShiftedUnopposedRows(rawResult) {
  const rows = rawResult?.Constituency?.countGroup;
  if (!Array.isArray(rows)) return rawResult;
  for (const row of rows) {
    const shifted = String(row['Total_Votes'] || '').trim();
    if (!shifted || /^[\d,.\s]+$/.test(shifted) || !/[A-Za-z]{2}/.test(shifted)) continue;
    if (String(row['Candidate_First_Pref_Votes'] || '').trim() !== shifted) continue;
    const party = String(row['candidateName'] || `${row['Firstname'] || ''} ${row['Surname'] || ''}`).trim();
    const member = shifted.replace(/\s*\[[^\]]*\]/g, '').trim();   // "J. J. Shee [ n 1 ]"
    const parts = member.split(/\s+/);
    row['Party_Name'] = row['Party_Name'] || party;
    row['candidateName'] = member;
    row['Surname'] = parts.pop();
    row['Firstname'] = parts.join(' ');
    row['Total_Votes'] = '';
    row['Candidate_First_Pref_Votes'] = '';
    row['unopposed'] = true;
  }
  return rawResult;
}
