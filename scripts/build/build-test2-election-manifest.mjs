#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { deserialize } from 'flatgeobuf/lib/mjs/geojson.js';
import { centreInIreland } from '@civgraph/maps-pipeline/label-data.mjs';
import * as ElectionDomain from '@civgraph/core/election-domain.mjs';
import { namesCompatible } from '../lib/name-compatibility.mjs';
import { fixText, manifestNameKey } from '../lib/manifest-name-key.mjs';

// Decorations on the Republic's local electoral area names; see buildFeatureLookup.
const LEA_SEAT_SUFFIX = /\s*\(\d+\)\s*$/;
// Usually " LEA-6", but some 2019 names join it with a hyphen ("BALLINAMORE-LEA-6").
const LEA_CODE_SUFFIX = /[\s-]+LEA-\d+\s*$/i;
import { canonicalElectionTitle, compareElectionsNewestFirst, isElectionByElectionScope, isPartyInternalBody, sameYearGeneralElections } from '../lib/election-names.mjs';
import { createPartyLabelInterpreter } from '../lib/party-label-interpretations.mjs';
import { bracketedResultFile, seatTypeResultFile } from '../lib/election-result-files.mjs';
import { writeStableGeneratedJson } from '../lib/stable-generated-json.mjs';
import { restoreStageFractions } from '../lib/stage-fractions.mjs';
import { applySubPanels, subPanelIndex } from '../lib/candidate-sub-panels.mjs';
import { scrubUnopposedPlaceholderVotes } from '../lib/unopposed-placeholders.mjs';
import { ELECTION_BUNDLE_DIR, ELECTION_MANIFEST, ELECTION_REPORT } from '@civgraph/loader/paths.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { manifestCouncilSets } from '@civgraph/registries/councils.mjs';
import { labelInterpretationRules } from '@civgraph/registries/parties.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';
import { nameWithoutTitles, personNameParts } from '@civgraph/core/person-name-parts.mjs';
import { printedGeneration } from '@civgraph/core/name-suffixes.mjs';
import { statesOf } from '@civgraph/registries/statuses.mjs';
import { electionBody, geographyRuleFor, votingSystemOf } from '@civgraph/registries/election-bodies.mjs';
import { kindOfContestType } from '@civgraph/registries/election-types.mjs';
import { countNoun } from '@civgraph/core/format.js';
import { cleanedNameParts, cleanedWithFill, cleanPrintedName, fillText } from '@civgraph/core/printed-names.mjs';
import { areaCandidateColours, areaCountSheet, areaFeatureNames, areaResultsFirst, areaResultsSubtitle } from '@civgraph/core/area-results.mjs';
import { markSharedFeatureNames } from '@civgraph/map/election/area-join.mjs';
import { petitionNote, petitionsByContest } from '@civgraph/core/election-petitions.mjs';

/** @typedef {import('@civgraph/core/election-domain.mjs').SourceRow} SourceRow */
/** @typedef {import('@civgraph/core/election-domain.mjs').SourceConstituency} SourceConstituency */
/** @typedef {import('@civgraph/core/election-domain.mjs').ContestResult} ContestResult */
/** @typedef {import('@civgraph/core/election-domain.mjs').ResultCandidate} ResultCandidate */
/**
 * A contest as a bundle holds it: summarizeResult's result with its classification and map
 * match. Its localBody is null outside the NI district councils, where election-domain's
 * ContestResult has only a string.
 * @typedef {{ [K in keyof ContestResult as K extends 'localBody' ? never : K]: ContestResult[K] } & { localBody?: string | null }} BundleResult
 */

/**
 * A candidate of a scraper payload (a contest file's `candidates[]`, an official Dail record's,
 * a fix's replacement list): the fields this build reads by name; the rest stay unknown.
 * @typedef {SourceRow & {
 *   name?: string,
 *   candidateName?: string,
 *   party?: string,
 *   Party?: string,
 *   counts?: unknown[],
 *   first_pref?: unknown,
 *   firstPrefs?: unknown,
 *   ei_candidate_id?: string,
 *   status?: string,
 *   gender?: string,
 *   sourcePersonId?: string
 * }} ScraperCandidate
 */

/** A seat's own date in an 1832-1880 general election (Walker overlay). @typedef {{ label: string, date?: string | undefined, page?: unknown }} WalkerDateNote */

/**
 * One contest file as read (election-domain's RawResult: a count-group file or a scraper
 * payload), with the fields the overlays below read and set.
 * @typedef {import('@civgraph/core/election-domain.mjs').RawResult & {
 *   candidates?: ScraperCandidate[],
 *   ei_candidates?: Array<{ id?: string, name?: string }>,
 *   officialDail?: (SourceRow & { constituencyNumber?: unknown, constituencyId?: unknown }) | null,
 *   constituency?: string,
 *   cause?: string | undefined,
 *   note?: string,
 *   pollDate?: string,
 *   pollDateKind?: string | undefined,
 *   dateNote?: WalkerDateNote | undefined,
 *   electorateNote?: string,
 *   electorateSource?: string | undefined,
 *   franchise?: string,
 *   boundaryNote?: string,
 *   correctionNote?: string | undefined,
 *   sourceNote?: string | undefined,
 *   countSourceNote?: string | undefined
 * }} RawResult
 */

/**
 * One body of the elections index (data/elections-source/data/elections_index.json) and the
 * election dates it holds.
 * @typedef {{
 *   name: string,
 *   slug: string,
 *   bodyType?: string,
 *   partyId?: string,
 *   dates?: Array<{ date: string, constituencies?: string[], totalAreas?: number, contestType?: string, title?: string }>
 * }} ElectionIndexBody
 * @typedef {{ bodies?: ElectionIndexBody[] }} ElectionIndex
 */

/**
 * One election to build: an index body's date, or (the NI district councils) every council's
 * contests of one date grouped under 'local-government'.
 * @typedef {{
 *   body: string,
 *   bodySlug: string,
 *   bodyGroup: string | null,
 *   bodyType?: string,
 *   partyId?: string,
 *   date: string,
 *   bodyIndexes: number[],
 *   constituencies: string[],
 *   totalAreas?: number | null,
 *   contestType?: string,
 *   bodies?: string[],
 *   localBodyByConstituency?: Record<string, string>,
 *   displayTitle?: string,
 *   displayProvider?: string
 * }} ElectionEntry
 */

/**
 * A map layer of render/metadata/maps-test.json, by the fields this build reads.
 * @typedef {{
 *   id: string,
 *   sourceMapId?: string,
 *   aliasOf?: string,
 *   aliasTargetLayerId?: string,
 *   labelProperty?: string,
 *   promoteId?: string,
 *   geometryType?: string,
 *   sourceFile?: string,
 *   featureIndexUrl?: string,
 *   bounds?: unknown
 * }} MapLayer
 */

/** @typedef {[number, number]} LonLat */
/** @typedef {{ west: number, south: number, east: number, north: number }} Bounds */
/**
 * Where a contest's label or seat circle goes.
 * @typedef {{ center: unknown, bounds?: Bounds | null, method: string, area: number | null }} Anchor
 */

/**
 * A feature of a layer's feature index (render/metadata/feature-indexes/<layer>.json).
 * @typedef {{ id?: string | number | null, name: string, aliases?: string[], center?: unknown, bounds?: Partial<Bounds> | null, anchor?: Anchor }} FeatureItem
 * @typedef {{ items?: FeatureItem[] }} FeatureIndex
 */

/**
 * Feature lookup by every name key, with the features themselves for pinned matches.
 * @typedef {Map<string, FeatureItem> & { items?: FeatureItem[] }} FeatureLookup
 */

/**
 * A layer's anchor index (render/metadata/election-anchors-test2/<layer>.json, plus a lookup
 * by name key).
 * @typedef {{ id: unknown, name: string, aliases: string[], anchor: Anchor, center: unknown, area: number | null, bounds?: Partial<Bounds> | null }} AnchorItem
 * @typedef {{
 *   schemaVersion: number,
 *   layerId: string,
 *   sourceMapId: string | null,
 *   generatedFrom: string | null,
 *   generatedFromSourceGeometry: boolean,
 *   url: string,
 *   items: AnchorItem[],
 *   byName: Map<string, AnchorItem>
 * }} AnchorIndex
 */

/**
 * The map an election is drawn on (resolveElectionGeography).
 * @typedef {{
 *   sourceMapId: string | null,
 *   singleConstituency?: boolean,
 *   featureNamePrefix?: string,
 *   featureOverrides?: Record<string, string>
 * }} Geography
 */

/** A matched feature as a result records it. @typedef {{ id: string | number | null, name: string, aliases: string[] }} FeatureMatch */

/**
 * A result with no polygon of its own (a university seat, the Forum's regional list), placed
 * off the north-east of the map.
 * @typedef {{ id: string, name: string, aliases: string[], syntheticRegion: string, syntheticNonGeographic: true, anchor: Anchor }} SyntheticRegion
 */

/**
 * The election-level classification (classifyElection, classifyElectionResult).
 * @typedef {{
 *   contestType: string,
 *   kind: string | null,
 *   votingSystem: string | null,
 *   contestStatus: string,
 *   candidateRowsExpected: boolean,
 *   transferDataExpected: boolean,
 *   votesPerElector: number | null
 * }} ElectionMetadata
 */

const ROOT = process.cwd();
const ELECTION_ROOT = path.join(ROOT, 'data/elections-source', 'data', 'elections');
const ELECTION_INDEX = path.join(ROOT, 'data/elections-source', 'data', 'elections_index.json');
const MAP_METADATA = path.join(ROOT, 'render', 'metadata', 'maps-test.json');
const FEATURE_INDEX_DIR = path.join(ROOT, 'render', 'metadata', 'feature-indexes');
const FEATURE_INDEX_BASELINE = path.join(ROOT, 'data', 'database', 'election-feature-index-baseline.json');
const OUT_DIR = ELECTION_BUNDLE_DIR;
const OUT_ANCHOR_DIR = path.join(ROOT, 'render', 'metadata', 'election-anchors-test2');
const OUT_MANIFEST = ELECTION_MANIFEST;
const OUT_REPORT = ELECTION_REPORT;
const DAIL_WIKIPEDIA_COUNTS_ROOT = path.join(ROOT, 'data', 'elections', 'dail-wikipedia-counts');
const PRESIDENT_COUNTS_ROOT = path.join(ROOT, 'data', 'elections', 'president-counts');
// Irish local elections' count-by-count results, from the Department's results books
// (data/elections/roi-local-counts/<date>/<area file>.json), in the Dail count sidecars' shape.
const ROI_LOCAL_COUNTS_ROOT = path.join(ROOT, 'data', 'elections', 'roi-local-counts');
// The Irish European elections' counts, from ElectionsIreland.org's count pages (used with credit,
// owner 29 Nov 2026; scripts/ingest/electionsireland/ei_count_sidecars.py), in the same shape.
const EUROPE_COUNTS_ROOT = path.join(ROOT, 'data', 'elections', 'europe-counts');
// What the site knows of a body as data (data/registries/election-bodies.json): the map its
// elections are drawn on, its voting system, and the area results that break a national contest
// down. A body not listed there keeps the rules written below.
const ELECTION_BODIES = loadRegistry('election-bodies');
// The kinds of election, and the contest types listed under one (data/registries/election-types.json).
const ELECTION_TYPES = loadRegistry('election-types');
const DAIL_OFFICIAL_RESULTS = path.join(ROOT, 'data', 'elections', 'dail-official-results.json');
const DAIL_APPROVED_CANDIDATE_ALIASES = path.join(ROOT, 'data', 'elections', 'dail-approved-candidate-aliases.json');
// Birth and death dates ElectionsIreland publishes for source person ids whose careers
// look impossible. Written by scripts/ingest/electionsireland/harvest_ei_candidate_ids.py --lifespans.
const EI_CANDIDATE_LIFESPANS = path.join(ROOT, 'data', 'elections', 'persons', 'ei-candidate-lifespans.json');
/**
 * One Dail contest of the official results (data/elections/dail-official-results.json).
 * @typedef {{
 *   constituency?: string,
 *   constituencyId?: string,
 *   constituencyNumber?: unknown,
 *   constituencyIrish?: unknown,
 *   sourceFiles?: unknown[],
 *   electorate?: unknown,
 *   totalPoll?: unknown,
 *   spoiled?: unknown,
 *   validPoll?: unknown,
 *   turnoutPct?: unknown,
 *   seats?: unknown,
 *   quota?: unknown,
 *   countCount?: unknown,
 *   candidateCount?: unknown,
 *   candidates?: Record<string, OfficialDailCandidate>
 * }} OfficialDailRecord
 * @typedef {{
 *   candidateId?: string | number | null,
 *   name?: string,
 *   party?: string,
 *   firstPref?: unknown,
 *   gender?: unknown,
 *   dailAbbreviation?: unknown,
 *   officialStatus?: unknown
 * }} OfficialDailCandidate
 */
/** @type {{ elections?: Record<string, { constituencies?: Record<string, OfficialDailRecord> }> }} */
const dailOfficialResults = existsSync(DAIL_OFFICIAL_RESULTS)
  ? readJson(DAIL_OFFICIAL_RESULTS)
  : { elections: {} };
/**
 * An approved alias of a Dail candidate's name (data/elections/dail-approved-candidate-aliases.json).
 * @typedef {{
 *   electionDate?: string,
 *   electionId?: string,
 *   sourceCandidateName?: string,
 *   canonicalCandidateName?: string,
 *   canonicalCandidateId?: string | number | null,
 *   sourceConstituency?: string,
 *   canonicalConstituency?: string,
 *   canonicalConstituencyId?: string
 * }} DailCandidateAlias
 * @typedef {DailCandidateAlias & { sourceNameKeys: Set<string>, canonicalNameKeys: Set<string>, constituencyKeys: Set<string> }} IndexedDailCandidateAlias
 */
/** @type {{ aliases?: DailCandidateAlias[] }} */
const dailApprovedCandidateAliases = existsSync(DAIL_APPROVED_CANDIDATE_ALIASES)
  ? readJson(DAIL_APPROVED_CANDIDATE_ALIASES)
  : { aliases: [] };
/** @type {Map<string, IndexedDailCandidateAlias[]>} */
let dailApprovedCandidateAliasIndex = new Map();

// Election source-backed corrections (generated from the 2026-06-28/30 Wikipedia gap audit).
// - Source-file aliases reconnect manifest constituency rows to existing authoritative raw files whose
//   names predate the current slugify: NI local-government (e.g. 'Area-G' -> belfast-area-g.json,
//   "Giant's Causeway" -> giant-s-causeway.json) and Dáil combined 1921/1922 constituencies
//   (e.g. "Cork East & North East" -> cork-east-north-east.json).
// - Valid-poll corrections overlay a Wikipedia-sourced Valid_Poll where the imported aggregate is corrupt
//   (negative/truncated) while the candidate first-preference rows are intact.
const ELECTION_SOURCE_ALIASES = path.join(ROOT, 'data', 'elections', 'corrections', 'election-source-file-aliases.json');
const NI_LOCAL_VALID_POLL_CORRECTIONS = path.join(ROOT, 'data', 'elections', 'corrections', 'ni-local-valid-poll-corrections.json');
// Northern Ireland council rounds 1921-67 that hold fewer divisions or wards than the council
// elected (often only the contested ones): one line each, "Results for 3 of 22 district electoral
// divisions. ...", shown at the head of the map panel's results so a partial round is not read as
// the whole result. Browse shows the same line (build-browse-indexes.mjs).
const ROUND_COMPLETENESS = path.join(ROOT, 'data', 'elections', 'round-completeness.json');
/** @type {Record<string, { text?: string }>} */
const roundCompleteness = existsSync(ROUND_COMPLETENESS) ? readJson(ROUND_COMPLETENESS).rounds || {} : {};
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
function electionSourceAliasFile(electionKey, constituency, dateDir) {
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
function applyNiLocalValidPollCorrection(electionKey, constituency, rawResult) {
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
/**
 * What each Walker (and Wikipedia, Elliott, Gallagher) overlay field holds.
 * @typedef {{
 *   electorate: unknown,
 *   electorateSource: string,
 *   cause: string,
 *   seats: unknown,
 *   dateNote: WalkerDateNote,
 *   party: Array<{ candidate?: string | undefined, party: unknown }>,
 *   votes: Array<{ candidate?: string | undefined, votes: unknown }>,
 *   pollDateKind: string
 * }} WalkerValues
 * @typedef {{ [K in keyof WalkerValues]?: { value: WalkerValues[K], onlyIfEmpty: boolean } }} WalkerCorrection
 */
/**
 * A record of the overlay files, by the fields the readers below use.
 * @typedef {{
 *   sourceFile: string,
 *   status?: string,
 *   field?: string,
 *   proposedValue?: unknown,
 *   electorate?: unknown,
 *   gallagher?: { electorate?: unknown },
 *   decision?: string,
 *   source?: { title?: string },
 *   cause?: string,
 *   dateKind?: string,
 *   contested?: boolean,
 *   date?: string,
 *   page?: unknown,
 *   candidate?: string
 * }} WalkerRecord
 */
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
for (const [file, read] of /** @type {Array<[string, (doc: { records?: WalkerRecord[] }) => void]>} */ ([
  ['walker-electorate-review.json', (doc) => (doc.records || [])
    .filter((r) => r.status === CORRECTION_APPLIED && r.field === 'electorate')
    .forEach((r) => addWalkerCorrection(r.sourceFile, 'electorate', r.proposedValue))],
  ['walker-pre1918-electorates.json', (doc) => (doc.records || [])
    .forEach((r) => addWalkerCorrection(r.sourceFile, 'electorate', r.electorate, true))],
  // Gallagher's electorate for every 1922-44 Dail contest: supplied where the site has none,
  // and put in place of the site's figure only where a recorded tiebreak decided for it.
  ['gallagher-dail-electorates.json', (doc) => (doc.records || [])
    .forEach((r) => addWalkerCorrection(r.sourceFile, 'electorate', r.gallagher?.electorate, r.decision !== 'gallagher'))],
  // Electorates from Wikipedia's constituency election boxes, for contests whose files record none;
  // the article is named in the panel's Electorate note. A printed compilation read above (Walker,
  // Gallagher) wins: where one already gives the contest an electorate, the Wikipedia record is not
  // applied (owner's rule of 5 Dec 2026: Walker's figure stands unless a second independent source
  // backs Wikipedia's, and then the record belongs in the Walker review, citing both).
  ['wikipedia-electorates.json', (doc) => (doc.records || []).forEach((r) => {
    if (walkerCorrectionIndex.get(String(r.sourceFile).replace(/\\/g, '/'))?.electorate) return;
    addWalkerCorrection(r.sourceFile, 'electorate', r.electorate, true);
    addWalkerCorrection(r.sourceFile, 'electorateSource', `Wikipedia, ${r.source?.title || 'constituency article'}`, true);
  })],
  // NI House of Commons electorates 1921-69 printed by Elliott (1973) and given identically by
  // Boothroyd's Stormont results site, for contests whose files record none.
  ['elliott-stormont-electorates.json', (doc) => (doc.records || []).forEach((r) => {
    addWalkerCorrection(r.sourceFile, 'electorate', r.electorate, true);
    addWalkerCorrection(r.sourceFile, 'electorateSource', 'Sydney Elliott, Northern Ireland Parliamentary Election Results 1921-1972 (1973); the same figure in David Boothroyd, Northern Ireland House of Commons Election Results', true);
  })],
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
  /** @type {{ records?: WalkerRecord[] }} */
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
function applyWalkerCorrections(resultPath, rawResult) {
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
//   candidate        { name, set: { field: value } } -- every row of that candidate
//   candidateById    { candidateId, set } -- every row with that Candidate_Id (unnamed rows)
//   candidateCount   { name, count, set } -- that candidate's row for one count only
//   addCandidate     { row } -- a row in the file's own format; skipped if the name is present
//   addCandidateRows { rows } -- every count row of one missing candidate, in the file's own
//                    format (one row per count stage); skipped if the name is present
//   replaceCandidates{ candidates } -- the whole list (scraper format), for contests imported empty
//   replaceCountRows { rows } -- every count row of the contest, in the file's own format, for a
//                    contest whose counts were rebuilt from a complete source
//   restoreStageFractions {} -- stage totals the import cut to whole votes, rebuilt from the
//                    transfers (scripts/lib/stage-fractions.mjs); after the other operations
const SOURCE_CHECKED_FIXES = path.join(ROOT, 'data', 'elections', 'corrections', 'source-checked-fixes.json');
/**
 * One operation of a source-checked fix (the list above): `op` names it, and it carries the
 * fields that operation uses.
 * @typedef {{
 *   op: string,
 *   totalsOnly?: boolean,
 *   path?: string,
 *   value?: unknown,
 *   name?: string,
 *   set?: SourceRow,
 *   count?: unknown,
 *   candidateId?: unknown,
 *   row?: SourceRow,
 *   rows?: SourceRow[],
 *   candidates?: ScraperCandidate[]
 * }} SourceCheckedFixOp
 * @typedef {{
 *   sourceFile: string,
 *   operations?: SourceCheckedFixOp[],
 *   source?: { publisher?: string, title?: string },
 *   reason?: string,
 *   sourceNote?: string
 * }} SourceCheckedFix
 */
/** @type {Map<string, SourceCheckedFix>} */
const sourceCheckedFixIndex = new Map(
  (existsSync(SOURCE_CHECKED_FIXES) ? readJson(SOURCE_CHECKED_FIXES).records || [] : [])
    .map((/** @type {SourceCheckedFix} */ record) => [String(record.sourceFile).replace(/\\/g, '/'), record])
);

/** @param {SourceRow | null | undefined} row */
function fixCandidateName(row) {
  return normalizeName(row?.['candidateName'] || row?.['name'] || `${row?.['Firstname'] || ''} ${row?.['Surname'] || ''}`);
}

// `lenient` is for the copy the national totals are built from when a Wikipedia count sidecar
// has replaced a Dáil contest's rows: a fix written against the sidecar's spelling of a name may
// not find the flat file's row, and the totals should then keep the row as it is, not fail.
// The national party and candidate totals are built from each contest's flat rows. Where no
// count sidecar replaced them, the source-checked fixes have already corrected those same rows
// in place; where one did, the fixes landed on the sidecar's copy, so apply them to a copy of the
// flat rows as well, or the totals keep figures the contest itself no longer shows.
/**
 * @param {string | null} resultPath
 * @param {RawResult | null} officialRawResult
 * @param {RawResult | null} wikiEnrichedRawResult
 */
function rawForTotals(resultPath, officialRawResult, wikiEnrichedRawResult) {
  if (!officialRawResult || wikiEnrichedRawResult === officialRawResult) return officialRawResult;
  return applyPartyLabelInterpretations(resultPath,
    applySourceCheckedFixes(resultPath, structuredClone(officialRawResult), { lenient: true }));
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
function stampCandidateParties(results, entry) {
  const context = { body: entry.bodySlug || null, bodyGroup: entry.bodyGroup || null, date: entry.date || null };
  const printedNames = printedNamesApply(entry);
  for (const result of results) {
    for (const candidate of result.candidates || []) {
      const party = PARTY_RESOLVER.resolve(candidate['party'], context);
      candidate['partyId'] = party.id;
      candidate['partyName'] = party.name;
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
  }
}

/**
 * @template {RawResult | null | undefined} R
 * @param {string | null | undefined} resultPath
 * @param {R} rawResult
 * @returns {R}
 */
function applyPartyLabelInterpretations(resultPath, rawResult) {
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
/** @type {Set<string>} */
const prefilledImports = new Set();
/**
 * @param {string} resultPath
 * @param {RawResult} rawResult
 * @returns {RawResult}
 */
function fillReplacedImport(resultPath, rawResult) {
  if (!resultPath || !rawResult || rawResult.Constituency?.countGroup) return rawResult;
  if (!Array.isArray(rawResult.candidates)) return rawResult;
  const key = slash(path.relative(ROOT, resultPath));
  const fill = sourceCheckedFixIndex.get(key)?.operations?.find((op) => op.op === 'replaceCandidates');
  if (!fill) return rawResult;
  prefilledImports.add(key);
  // A replaceCandidates operation carries its list.
  return { ...rawResult, candidates: /** @type {ScraperCandidate[]} */ (fill.candidates).map((candidate) => ({ ...candidate })) };
}

/**
 * @template {RawResult | null | undefined} R
 * @param {string | null | undefined} resultPath
 * @param {R} rawResult
 * @param {{ lenient?: boolean }} [options]
 * @returns {R}
 */
function applySourceCheckedFixes(resultPath, rawResult, { lenient = false } = {}) {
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
    if (lenient && !['candidate', 'candidateById', 'candidateCount'].includes(op.op)) continue;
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
      const matched = rows().filter((row) => fixCandidateName(row) === want);
      if (!matched.length && lenient) continue;
      if (!matched.length) throw new Error(`source-checked-fixes: ${record.sourceFile} has no candidate "${op.name}"`);
      for (const row of matched) Object.assign(row, op.set);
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
  if (record.reason) {
    const note = `${record.reason}${named ? ` (${named})` : ''}`;
    rawResult.correctionNote = rawResult.correctionNote ? `${rawResult.correctionNote} ${note}` : note;
  }
  if (record.sourceNote) rawResult.sourceNote = record.sourceNote;
  return rawResult;
}

// Ballot paper descriptions (data/elections/ballot-descriptions.json): what a candidate's ballot
// paper said, kept apart from the party they stood for (the All Night Party's joke descriptions,
// "Democratic Unionist Party - D.U.P."). Each contest names the sheet the descriptions come from;
// candidates are matched by name as the contest finally reads, after the source-checked fixes.
const BALLOT_DESCRIPTIONS = path.join(ROOT, 'data', 'elections', 'ballot-descriptions.json');
// Election petition outcomes as dated facts on the contests petitioned against (owner decision #6,
// 30 Nov 2026; packages/core/src/election-petitions.mjs), keyed by contest file.
const WESTMINSTER_PETITIONS = path.join(ROOT, 'data', 'elections', 'westminster-petitions.json');
const PETITIONS_BY_CONTEST = petitionsByContest(existsSync(WESTMINSTER_PETITIONS) ? JSON.parse(readFileSync(WESTMINSTER_PETITIONS, 'utf8')) : null);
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
function applyBallotDescriptions(resultPath, rawResult) {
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
function applyPrintedNames(entry, resultPath, rawResult) {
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
const subPanels = subPanelIndex(existsSync(SUB_PANELS) ? readJson(SUB_PANELS) : null, (name) => normalizeName(name));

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
function repairShiftedUnopposedRows(rawResult) {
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

const STYLE_MODES = ['winner', 'leadingParty', 'voteShare', 'turnout', 'majority', 'seats', 'quota'];
// Northern Ireland borough and urban district councils before the 1973 reorganisation, from the
// owner's newspaper scans and research notes. Each is its own body: their wards are the DEDs of
// the period, not the post-1973 DEAs the 'local-government' group is drawn on. Belfast's aldermen
// are a separate body because an aldermanship and the ward's councillorships were separate
// contests on the same day in the same ward: kept in one election, two results would claim one
// polygon and the map could colour only one of them.
//
// The council sets are the councils registry's (data/registries/councils.json, REG-1), each a flag
// on the councils it names, with the reasons above kept there as notes:
//   pre1973             every pre-1973 council body filed on its own (Belfast and its aldermen,
//                       Strabane, Londonderry's 1920 PR round, the County Armagh pilot of
//                       2026-10-31 and the NI councils 1923-67 intake)
//   resultsOnly1923to67 the 1923-67 councils and Londonderry's later rounds: the 1923 warding
//                       orders and their revisions have no confirmed layer, so results only
//   pr1920Only          bodies whose only results are the January 1920 PR electoral areas
//   armaghPilot         the County Armagh pilot (British Newspaper Archive transcriptions): results only
//   localGovernmentBodies the 1973 and 2014 district councils, by elections-index name
const COUNCIL_SETS = manifestCouncilSets(loadRegistry('councils'));
const PRE1973_COUNCIL_BODY_SLUGS = COUNCIL_SETS.pre1973;
const NI_COUNCILS_1923_67_RESULTS_ONLY_BODY_SLUGS = COUNCIL_SETS.resultsOnly1923to67;
const PR1920_ONLY_COUNCIL_BODY_SLUGS = COUNCIL_SETS.pr1920Only;
const ARMAGH_PILOT_RESULTS_ONLY_BODY_SLUGS = COUNCIL_SETS.armaghPilot;
const LOCAL_GOVERNMENT_BODIES = COUNCIL_SETS.localGovernmentBodies;

const NAME_ALIASES = new Map([
  ['laoighis offaly', 'laois offaly'],
  ['dun laoghaire', 'dun laoghaire'],
  ['dunlaoghaire', 'dun laoghaire'],
  ['connaught ulster', 'connacht ulster'],
  ['midlands north west', 'midlands north-west'],
  ['cavan monaghan', 'cavan-monaghan'],
  ['carlow kilkenny', 'carlow-kilkenny'],
  ['roscommon south leitrim', 'roscommon leitrim south'],
  ['wicklow wexford3', 'wicklow wexford'],
  ['ireland', 'republic of ireland'],
  ['derry area a', 'londonderry area a'],
  ['derry area b', 'londonderry area b'],
  ['derry area c', 'londonderry area c'],
  ['derry area d', 'londonderry area d']
]);

dailApprovedCandidateAliasIndex = buildDailApprovedCandidateAliasIndex(dailApprovedCandidateAliases);

/** @type {Map<string, Map<string, string | string[]>>} */
const SOURCE_NAME_ALIASES = new Map([
  // The 1929-72 Stormont seat for Antrim town is "Antrim Borough" in every result, but the 1929
  // constituency map labels it plain ANTRIM, so it was the one seat left uncoloured. Not for the
  // 1969 map: it has no Antrim seat (redrawn in 1968, not in its file), and every Co. Antrim seat
  // there carries ANTRIM as its county, so the alias drew Antrim Borough on Mid Antrim.
  ['stormont-1929', new Map([['ANTRIM', 'Antrim Borough']])],
  // Strabane Urban District's wards as its council results name them (strabane-urban-district-council).
  ['eds-ulster-1911', new Map([
    ['STRABANE NORTH URBAN', 'North Ward'],
    ['STRABANE SOUTH URBAN', 'South Ward'],
    ['STRABANE EAST URBAN', 'East Ward'],
    ['STRABANE WEST URBAN', 'West Ward']
  ])],
  ['ded-1921-05-03', new Map([
    ['STRABANE NORTH URBAN', 'North Ward'],
    ['STRABANE SOUTH URBAN', 'South Ward'],
    ['STRABANE EAST URBAN', 'East Ward'],
    ['STRABANE WEST URBAN', 'West Ward']
  ])],
  ['ded-1930-04-01', new Map([
    ['STRABANE NORTH URBAN', 'North Ward'],
    ['STRABANE SOUTH URBAN', 'South Ward'],
    ['STRABANE EAST URBAN', 'East Ward'],
    ['STRABANE WEST URBAN', 'West Ward']
  ])],
  // normalizeName() deletes parenthetical content, so both
  // "TIPPERARY (NORTH RIDING) COUNTY COUNCIL" and its South counterpart normalise to
  // the same "tipperary county council" and neither can match the North/South
  // Tipperary the 1979 and 1984 referendums report. LEIX is the period spelling of
  // Laois; these two layers use LAOIGHIS, others use LEIX, so both are aliased.
  // Aliasing the raw names restores the distinction before normalisation.
  ['local-authorities-1977', new Map([
    ['TIPPERARY (NORTH RIDING) COUNTY COUNCIL', 'North Tipperary'],
    ['TIPPERARY (SOUTH RIDING) COUNTY COUNCIL', 'South Tipperary'],
    ['LAOIGHIS COUNTY COUNCIL', 'Laois'],
    ['LEIX COUNTY COUNCIL', 'Laois']
  ])],
  ['local-authorities-1980', new Map([
    ['TIPPERARY (NORTH RIDING) COUNTY COUNCIL', 'North Tipperary'],
    ['TIPPERARY (SOUTH RIDING) COUNTY COUNCIL', 'South Tipperary'],
    ['LAOIGHIS COUNTY COUNCIL', 'Laois'],
    ['LEIX COUNTY COUNCIL', 'Laois']
  ])],
  // ElectionsIreland's spellings of Republic local electoral areas, where the boundary file
  // spells them otherwise.
  ['roi-lea-2008', new Map([
    ['Muinebeag', 'Muinebheag'],
    ['Ennistimon', 'Ennistymon'],
    ['Connamara', 'Conamara'],
    ['Castleblayney', 'Castleblaney']
  ])],
  ['roi-lea-2014', new Map([
    ['MUINEBEAG (8)', 'Muinebheag'],
    ['CAPPAMORE — KILMALLOCK (7)', 'Cappaghmore Kilmallock'],
    ['CARRICKMACROSS — CASTLEBLAYNEY (6)', 'Carrickmacross Castleblaney']
  ])],
  ['roi-lea-2019', new Map([
    ['MUINEBEAG LEA-5', 'Muinebheag']
  ])],
  // Dail layers whose city constituencies never matched. Each is settled by elimination:
  // every other Cork and Dublin feature in the layer already matches a result, and what is
  // left pairs one-to-one with the results left over.
  //   dail-1947: normalizeName() deletes brackets, so all six "Dublin North (Central)"-style
  //     names collapsed to "dublin north"/"dublin south" and could match nothing. "Cork"
  //     is the only unclaimed Cork feature beside Cork East/North/South/West: Cork Borough.
  //   dail-1961: "Cork" beside Mid-, North-East and South-West Cork is again Cork Borough.
  //   dail-1969: the 1969 Act's two city seats, filed here by compass point ("Cork
  //     North-West", "Cork South-East") and in the results as Cork City North and South.
  ['dail-1947', new Map([
    ['Cork', 'Cork Borough'],
    // Filed by its period name; the 1959 referendum's results call it Laois–Offaly.
    ['Leix-Offaly', /** @type {string | string[]} */ (['Leix Offaly', 'Laois Offaly'])],
    ['Dublin North (Central)', 'Dublin North Central'],
    ['Dublin North (East)', 'Dublin North East'],
    ['Dublin North (West)', 'Dublin North West'],
    ['Dublin South (Central)', 'Dublin South Central'],
    ['Dublin South (East)', 'Dublin South East'],
    ['Dublin South (West)', 'Dublin South West']
  ])],
  ['dail-1961', new Map([
    ['Cork', 'Cork Borough']
  ])],
  //   dail-1974: the 1974 Act's Dublin seats (fought in 1977) are filed "Dublin (Artane)", which
  //     normalizeName() reduces to "dublin"; the results name them "Dublin Artane". The layer's
  //     "Dublin (Rathmines West)" is the results' "Dublin Rathmines".
  ['dail-1974', new Map([
    ['Dublin (Artane)', 'Dublin Artane'],
    ['Dublin (Ballyfermot)', 'Dublin Ballyfermot'],
    ['Dublin (Cabra)', 'Dublin Cabra'],
    ['Dublin (Clontarf)', 'Dublin Clontarf'],
    ['Dublin (Finglas)', 'Dublin Finglas'],
    ['Dublin (Rathmines West)', 'Dublin Rathmines']
  ])],
  ['dail-1969', new Map([
    ['Cork North-West', 'Cork City North'],
    ['Cork South-East', 'Cork City South']
  ])],
  ['dail-2023', new Map([
    ['Limerick County (3)', 'Limerick']
  ])],
  ['dail-2017', new Map([
    ['Limerick County (3)', 'Limerick']
  ])],
  ['dail-2009', new Map([
    ['Kerry North-West Limerick', 'Kerry North Limerick West'],
    ['Laois-Offaly', 'Laoighis Offaly'],
    ['Roscommon-South Leitrim', 'Roscommon Leitrim South'],
    ['Sligo-North Leitrim', 'Sligo Leitrim North']
  ])],
  ['dail-2005', new Map([
    ['Cork North-Centrla', 'Cork North Central'],
    ['Laois-Offaly', 'Laoighis Offaly'],
    ['Roscommon-South Leitrim', 'Roscommon Leitrim South'],
    ['Sligo-North Leitrim', 'Sligo Leitrim North']
  ])],
  ['pc-1918-ireland', new Map([
    ['Connemara', 'Galway Connemara'],
    ['Pembroke', 'Dublin Pembroke'],
    ['Rathmines', 'Dublin Rathmines'],
    ['Dublin County N', 'Dublin North'],
    ['Dublin County S', 'Dublin South'],
    ["Dublin St Stephen's Green", "Dublin St Stephen's"],
    ['Cork City', 'Cork'],
    ['LimerickCity', 'Limerick'],
    ['Londonderry City', 'Londonderry'],
    ['Waterford City', 'Waterford'],
    ['Waterford', 'Waterford County'],
    ['Waterford E', 'Waterford County'],
    ['Leitrim S', 'Leitrim'],
    ['Longford S', 'Longford'],
    ['Louth S', 'Louth'],
    ['Westmeath S', 'Westmeath'],
    ['Birr', "King's County"],
    ['Leix', "Queen's County"]
  ])],
  ['mep-1979', new Map([
    ['CONNACHT-ULSTER', 'Connaught Ulster']
  ])],
  ['local-authorities-1994', new Map([
    ['DUBLIN CORPORATION', 'Dublin City'],
    ['LAOIGHIS COUNTY COUNCIL', 'County Laois'],
    ['TIPPERARY (NORTH RIDING) COUNTY COUNCIL', 'Tipperary North'],
    ['TIPPERARY (SOUTH RIDING) COUNTY COUNCIL', 'Tipperary South']
  ])],
  ['local-authorities-2002', new Map([
    ['NORTH TIPPERARY COUNTY COUNCIL', 'Tipperary North'],
    ['SOUTH TIPPERARY COUNTY COUNCIL', 'Tipperary South']
  ])],
  ['deas-1993', new Map([
    ['KNOCKIVEAGH', 'Knockveagh'],
    ['DUNMURRY CROSS', 'Dunmurray Cross']
  ])],
  ['deas-1984', new Map([
    ['BRAID VALLEY', 'Braid'],
    ['LAGANSIDE', 'Laganbank']
  ])],
  // The 1885-1918 Westminster files abbreviate the county divisions ('Antrim E', 'Cork NE') and
  // prefix the Dublin city divisions; the boundary layer spells them out ('EAST ANTRIM',
  // 'North-East Cork', 'College Green'). Every imported seat resolves to one feature.
  ['pc-1885-ireland', new Map([
    ['EAST ANTRIM', 'Antrim E'],
    ['NORTH ANTRIM', 'Antrim N'],
    ['SOUTH ANTRIM', 'Antrim S'],
    ['NORTH ARMAGH', 'Armagh N'],
    ['SOUTH ARMAGH', 'Armagh S'],
    ['East Cavan', 'Cavan E'],
    ['West Cavan', 'Cavan W'],
    ['East Clare', 'Clare E'],
    ['West Clare', 'Clare W'],
    ['East Cork', 'Cork E'],
    ['Mid Cork', 'Cork Mid'],
    ['North Cork', 'Cork N'],
    ['North-East Cork', 'Cork NE'],
    ['South Cork', 'Cork S'],
    ['South-East Cork', 'Cork SE'],
    ['West Cork', 'Cork W'],
    ['East Donegal', 'Donegal E'],
    ['North Donegal', 'Donegal N'],
    ['South Donegal', 'Donegal S'],
    ['West Donegal', 'Donegal W'],
    ['EAST DOWN', 'Down E'],
    ['NORTH DOWN', 'Down N'],
    ['SOUTH DOWN', 'Down S'],
    ['WEST DOWN', 'Down W'],
    ['College Green', 'Dublin College Green'],
    ['North Dublin', 'Dublin County N'],
    ['South Dublin', 'Dublin County S'],
    ['St Patricks', "Dublin St Patrick's"],
    ['St Stephens Green', "Dublin St Stephen's Green"],
    ['NORTH FERMANAGH', 'Fermanagh N'],
    ['SOUTH FERMANAGH', 'Fermanagh S'],
    ['East Galway', 'Galway E'],
    ['North Galway', 'Galway N'],
    ['South Galway', 'Galway S'],
    ['East Kerry', 'Kerry E'],
    ['North Kerry', 'Kerry N'],
    ['South Kerry', 'Kerry S'],
    ['West Kerry', 'Kerry W'],
    ['North Kildare', 'Kildare N'],
    ['South Kildare', 'Kildare S'],
    ['North Kilkenny', 'Kilkenny N'],
    ['South Kilkenny', 'Kilkenny S'],
    ['North Leitrim', 'Leitrim N'],
    ['South Leitrim', 'Leitrim S'],
    ['East Limerick', 'Limerick E'],
    ['West Limerick', 'Limerick W'],
    ['NORTH LONDONDERRY', 'Londonderry N'],
    ['SOUTH LONDONDERRY', 'Londonderry S'],
    ['North Longford', 'Longford N'],
    ['South Longford', 'Longford S'],
    ['North Louth', 'Louth N'],
    ['South Louth', 'Louth S'],
    ['East Mayo', 'Mayo E'],
    ['North Mayo', 'Mayo N'],
    ['South Mayo', 'Mayo S'],
    ['West Mayo', 'Mayo W'],
    ['North Meath', 'Meath N'],
    ['South Meath', 'Meath S'],
    ['North Monaghan', 'Monaghan N'],
    ['South Monaghan', 'Monaghan S'],
    ['North Roscommon', 'Roscommon N'],
    ['South Roscommon', 'Roscommon S'],
    ['North Sligo', 'Sligo N'],
    ['South Sligo', 'Sligo S'],
    ['East Tipperary', 'Tipperary E'],
    ['North Tipperary', 'Tipperary N'],
    ['South Tipperary', 'Tipperary S'],
    ['EAST TYRONE', 'Tyrone E'],
    ['NORTH TYRONE', 'Tyrone N'],
    ['SOUTH TYRONE', 'Tyrone S'],
    ['East Waterford', 'Waterford E'],
    ['West Waterford', 'Waterford W'],
    ['North Westmeath', 'Westmeath N'],
    ['South Westmeath', 'Westmeath S'],
    ['North Wexford', 'Wexford N'],
    ['South Wexford', 'Wexford S'],
    ['East Wicklow', 'Wicklow E'],
    ['West Wicklow', 'Wicklow W']
  ])]
]);

const OFFICIAL_DAIL_NAME_ALIASES = new Map([
  ['2016-02-26', new Map([
    ['limerick', 'limerick-county']
  ])],
  ['2020-02-08', new Map([
    ['limerick', 'limerick-county']
  ])],
  ['2024-11-29', new Map([
    ['limerick', 'limerick-county']
  ])]
]);

const LOCAL_GOVERNMENT_CODE_PREFIXES = new Map([
  ['Antrim', 'AnT'],
  ['Ards', 'ArD'],
  ['Armagh', 'ArM'],
  ['Ballymena', 'Bal'],
  ['Ballymoney', 'Bly'],
  ['Banbridge', 'Ban'],
  ['Belfast', 'Bel'],
  ['Carrickfergus', 'Car'],
  ['Castlereagh', 'Cas'],
  ['Coleraine', 'Col'],
  ['Cookstown', 'Ckt'],
  ['Craigavon', 'Crg'],
  ['Derry', 'Der'],
  ['Down', 'Dow'],
  ['Dungannon', 'Dun'],
  ['Fermanagh', 'Fer'],
  ['Larne', 'Lar'],
  ['Limavady', 'Lim'],
  ['Lisburn', 'Lis'],
  ['Magherafelt', 'Mag'],
  ['Moyle', 'Moy'],
  ['Newry and Mourne', 'NaM'],
  ['Newtownabbey', 'New'],
  ['North Down', 'NoD'],
  ['Omagh', 'Oma'],
  ['Strabane', 'Str']
]);

const LOCAL_GOVERNMENT_DUPLICATE_RESULT_ALIASES = new Map([
  ['local-government-local-government-districts__1973-05-30', new Map([
    ['Area-F', 'Belfast Area F'],
    ['Area-G', 'Belfast Area G'],
    ['Area-H', 'Belfast Area H']
  ])],
  ['local-government-local-government-districts__1977-05-18', new Map([
    ['Area-A-corrected', 'Belfast Area A'],
    ['Area-F', 'Belfast Area F'],
    ['Area-G', 'Belfast Area G'],
    ['Area-H', 'Belfast Area H']
  ])],
  ['local-government-local-government-districts__1981-05-20', new Map([
    ['Area-F', 'Belfast Area F'],
    ['Area-G', 'Belfast Area G'],
    ['Area-H-corrected', 'Belfast Area H']
  ])]
]);

const PARTY_COLOURS = new Map([
  ['alliance', '#f6cb2f'],
  ['aontu', '#44532a'],
  ['conservative', '#0087dc'],
  ['dup', '#d46a4c'],
  ['fianna fail', '#66bb66'],
  ['fianna fail', '#66bb66'],
  ['fine gael', '#6699ff'],
  ['green', '#22ac6f'],
  ['green party', '#22ac6f'],
  ['independent', '#b8b8b8'],
  ['independent ireland', '#3bee56'],
  ['irish labour', '#cc0000'],
  ['labour', '#cc0000'],
  ['pbp', '#ff0090'],
  ['sdlp', '#2aa82c'],
  ['sinn fein', '#326760'],
  ['social democrats', '#752f8b'],
  ['solidarity pbp', '#8e2420'],
  ['solidarity-pbp', '#8e2420'],
  ['tuv', '#0c3a6a'],
  ['uup', '#48a5ee'],
  ['yes', '#2aa82c'],
  ['no', '#d46a4c'],
  ['remain', '#2aa82c'],
  ['leave', '#d46a4c']
]);

/**
 * A geography mode of an election (geographyModes): the main results, or a second geography
 * (turnout by constituency, area results) with its own results.
 * @typedef {{ id: string, results?: unknown[], mainLikeTotals?: unknown, [field: string]: unknown }} GeographyMode
 */

/**
 * An election bundle as written (ELECTION_BUNDLE_DIR/<key>.json): buildElectionBundle's object,
 * and the geography modes main adds.
 * @typedef {Awaited<ReturnType<typeof buildElectionBundle>> & { geographyModes?: GeographyMode[] }} ElectionBundle
 */

async function main() {
  /** @type {ElectionIndex} */
  const electionIndex = readJson(ELECTION_INDEX);
  /** @type {{ layers?: MapLayer[] }} */
  const mapMetadata = readJson(MAP_METADATA);
  const layers = Array.isArray(mapMetadata.layers) ? mapMetadata.layers : [];
  const layerBySource = buildLayerLookup(layers);
  const featureIndexes = loadFeatureIndexes(layers);
  const entries = buildUniqueElectionEntries(electionIndex);

  // Before the wipe, not after. Refusing to build is only an improvement if the previous
  // good output survives the refusal; checking after rmSync would delete every bundle and
  // then decline to replace them, which is worse than the silent corruption it guards
  // against. I made exactly that mistake in the first version of this check.
  const withheld = assertFeatureIndexesPresent(entries, layerBySource, featureIndexes);
  const buildable = withheld.size ? entries.filter((entry) => !withheld.has(electionKey(entry))) : entries;
  // Chained over the BUILDABLE set, not every entry. A withheld election must not
  // become some later election's `previous`: the trend would point at a bundle that
  // was never written, and the comparison would silently come back empty.
  const previousKeyByKey = buildPreviousElectionKeyLookup(buildable);

  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });
  mkdirSync(OUT_ANCHOR_DIR, { recursive: true });

  const manifestEntries = [];
  const reportEntries = [];
  let totalMatched = 0;
  let totalUnmatched = 0;

  for (const entry of buildable) {
    const geography = resolveElectionGeography(entry);
    const councilGeography = resolveLocalGovernmentCouncilGeography(entry);
    const layer = geography?.sourceMapId ? layerBySource.get(geography.sourceMapId) : null;
    const councilLayer = councilGeography?.sourceMapId ? layerBySource.get(councilGeography.sourceMapId) : null;
    const featureIndex = featureIndexForLayer(featureIndexes, layer);
    /** @type {ElectionBundle} */
    const bundle = await buildElectionBundle(entry, geography, layer, featureIndex, previousKeyByKey.get(electionKey(entry)) || null, {
      councilGeography,
      councilLayer
    });
    const builtModes = await buildReferendumGeographyModes(entry, bundle, layerBySource, featureIndexes)
      || await buildAreaResultsGeographyModes(entry, bundle, layerBySource, featureIndexes);
    // A national contest counted by area (a presidential election by Dáil constituency) opens on
    // its areas: their mode comes first (the default geography), the manifest entry names their
    // map (the one the election opens on, its thumbnail in the catalogue) and the subtitle counts
    // them ("43 constituencies", not "1 constituencies"). The bundle keeps the national result's
    // own map, which its results and the records tables are keyed by.
    const geographyModes = builtModes ? areaResultsFirst(builtModes) : null;
    /** @type {{ sourceMapId?: string, layerId?: string, labelProperty?: string, stylingModes?: string[] } | null} */
    const areaMode = /** @type {{ sourceMapId?: string, layerId?: string, labelProperty?: string, stylingModes?: string[] } | undefined} */ (geographyModes?.find((mode) => mode['dataKind'] === 'area-results')) || null;
    if (geographyModes) bundle.geographyModes = geographyModes;
    const areaResults = electionBody(ELECTION_BODIES, entry.bodySlug)?.areaResults;
    const areaSubtitle = areaResultsSubtitle(geographyModes, areaResults?.units, areaResults?.unit);
    if (areaSubtitle) bundle.displaySubtitle = areaSubtitle;
    const bundlePath = path.join(OUT_DIR, `${bundle.key}.json`);
    writeJson(bundlePath, bundle);

    totalMatched += bundle.matchedCount;
    totalUnmatched += bundle.unmatchedCount;
    const manifestEntry = {
      key: bundle.key,
      body: bundle.body,
      date: bundle.date,
      bodySlug: bundle.bodySlug,
      bodyGroup: bundle.bodyGroup,
      ...(bundle.bodyType ? { bodyType: bundle.bodyType, partyId: bundle.partyId } : {}),
      displayTitle: bundle.displayTitle,
      displaySubtitle: bundle.displaySubtitle,
      displayProvider: bundle.displayProvider,
      contestType: bundle.contestType,
      kind: bundle.kind,
      votingSystem: bundle.votingSystem,
      contestStatus: bundle.contestStatus,
      candidateRowsExpected: bundle.candidateRowsExpected,
      transferDataExpected: bundle.transferDataExpected,
      votesPerElector: bundle.votesPerElector,
      localBodies: bundle.localBodies,
      constituencies: bundle.constituencies,
      isByElection: bundle.isByElection,
      sourceMapId: areaMode?.sourceMapId || bundle.sourceMapId,
      layerId: areaMode?.layerId || bundle.layerId,
      labelProperty: areaMode?.labelProperty || bundle.labelProperty,
      councilSourceMapId: bundle.councilSourceMapId,
      councilLayerId: bundle.councilLayerId,
      councilLabelProperty: bundle.councilLabelProperty,
      loadable: bundle.loadable,
      // An RoI local election with results but no boundary layer for its year (1991-2004:
      // the LEA maps are not yet obtained). Not loadable -- nothing to draw -- but not a
      // placeholder either: the catalogue lists it and the election pane shows its results
      // with no map layer.
      resultsOnly: resultsOnlyElection(bundle),
      placeholder: !bundle.loadable && !resultsOnlyElection(bundle),
      matchedCount: bundle.matchedCount,
      unmatchedCount: bundle.unmatchedCount,
      totalConstituencies: bundle.totalConstituencies,
      unmatchedConstituencySample: bundle.unmatchedConstituencies.slice(0, 30),
      unmatchedConstituencySampleLimit: 30,
      unmatchedConstituencies: bundle.unmatchedConstituencies.length <= 30 ? bundle.unmatchedConstituencies : undefined,
      resultUrl: `/render/metadata/elections-test2/${bundle.key}.json`,
      anchorUrl: bundle.anchorUrl,
      previousKey: bundle.previousKey,
      previousDate: bundle.previousDate,
      stylingModes: areaMode?.stylingModes || bundle.availableStyleModes,
      geographyModes: geographyModes
        ? geographyModes.map(({ results, mainLikeTotals, ...meta }) => meta)
        : undefined
    };
    manifestEntries.push(manifestEntry);
    if (!bundle.loadable || bundle.unmatchedCount > 0) {
      const unmatchedDetails = buildUnmatchedDetails(bundle);
      reportEntries.push({
        key: bundle.key,
        body: bundle.body,
        date: bundle.date,
        bodyGroup: bundle.bodyGroup,
        sourceMapId: bundle.sourceMapId,
        layerId: bundle.layerId,
        loadable: bundle.loadable,
        matchedCount: bundle.matchedCount,
        unmatchedCount: bundle.unmatchedCount,
        unmatchedConstituencies: bundle.unmatchedConstituencies,
        unmatchedDetails,
        residualSummary: summarizeResiduals(unmatchedDetails)
      });
    }
  }

  const manifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    source: 'data/elections-source/data/elections',
    totals: {
      elections: manifestEntries.length,
      loadable: manifestEntries.filter((entry) => entry.loadable).length,
      placeholders: manifestEntries.filter((entry) => entry.placeholder).length,
      matchedConstituencies: totalMatched,
      unmatchedConstituencies: totalUnmatched
    },
    elections: preserveExistingSummaryUrls(manifestEntries).sort(compareElectionEntries)
  };

  const report = {
    schemaVersion: 1,
    generatedAt: manifest.generatedAt,
    totals: manifest.totals,
    unmatchedElections: reportEntries.length,
    residualSummary: summarizeResiduals(reportEntries.flatMap((entry) => entry.unmatchedDetails || [])),
    closureSummary: summarizeClosure(reportEntries.flatMap((entry) => entry.unmatchedDetails || [])),
    entries: reportEntries.sort(compareElectionEntries)
  };

  writeJson(OUT_MANIFEST, manifest);
  writeJson(OUT_REPORT, report);

  console.log('Test2 election manifest');
  console.log(`- elections: ${manifest.totals.elections}`);
  console.log(`- loadable: ${manifest.totals.loadable}`);
  console.log(`- placeholders: ${manifest.totals.placeholders}`);
  console.log(`- matched constituencies: ${manifest.totals.matchedConstituencies}`);
  console.log(`- unmatched constituencies: ${manifest.totals.unmatchedConstituencies}`);
  console.log(`- report: ${path.relative(ROOT, OUT_REPORT)}`);
}

/**
 * @param {ElectionIndex} index
 * @returns {ElectionEntry[]}
 */
function buildUniqueElectionEntries(index) {
  /** @type {Map<string, ElectionEntry>} */
  const byKey = new Map();
  /** @type {Map<string, ElectionEntry & { bodies: string[], localBodyByConstituency: Record<string, string> }>} */
  const localByDate = new Map();
  for (const [bodyIndex, body] of (index.bodies || []).entries()) {
    for (const dateEntry of body.dates || []) {
      const bodyGroup = body.slug === 'local-government' || LOCAL_GOVERNMENT_BODIES.has(body.name) ? 'local-government' : null;
      if (bodyGroup === 'local-government') {
        const dateKey = dateEntry.date;
        if (!localByDate.has(dateKey)) {
          localByDate.set(dateKey, {
            body: 'Local Government Districts',
            bodySlug: 'local-government',
            bodyGroup,
            date: dateEntry.date,
            bodyIndexes: [],
            bodies: [],
            constituencies: [],
            localBodyByConstituency: {}
          });
        }
        // Set on the line before when it was not there.
        const group = /** @type {ElectionEntry & { bodies: string[], localBodyByConstituency: Record<string, string> }} */ (localByDate.get(dateKey));
        group.bodyIndexes.push(bodyIndex);
        if (!group.bodies.includes(body.name)) group.bodies.push(body.name);
        for (const constituency of dateEntry.constituencies || []) {
          if (!group.constituencies.includes(constituency)) group.constituencies.push(constituency);
          if (constituency && !group.localBodyByConstituency[constituency]) {
            group.localBodyByConstituency[constituency] = body.name;
          }
        }
        continue;
      }
      const key = `${body.name}|${dateEntry.date}`;
      const existing = byKey.get(key);
      if (existing) {
        existing.constituencies = unique([...existing.constituencies, ...(dateEntry.constituencies || [])]);
        existing.bodyIndexes.push(bodyIndex);
        continue;
      }
      byKey.set(key, {
        body: body.name,
        bodySlug: body.slug,
        bodyGroup,
        // A party's own ballots (bodyType "party-internal") name the party whose ballot it is.
        ...(body.bodyType ? { bodyType: body.bodyType } : {}),
        ...(body.partyId ? { partyId: body.partyId } : {}),
        date: dateEntry.date,
        bodyIndexes: [bodyIndex],
        constituencies: unique(dateEntry.constituencies || []),
        // How many areas the election had, where the index lists only those with results
        // (the Republic's local elections, which ElectionsIreland holds only in part).
        totalAreas: dateEntry.totalAreas || null,
        // A poll that is not an election names its contest type and title in the index: the
        // Irish members of the Commons at the Union (1801), a kind of its own (the election-types
        // registry lists which kind each contest type is filed under).
        ...(dateEntry.contestType ? { contestType: dateEntry.contestType } : {}),
        ...(dateEntry.title ? { displayTitle: dateEntry.title } : {})
      });
    }
  }
  for (const group of localByDate.values()) {
    if (group.bodies.length > 1) {
      group.displayTitle = canonicalElectionTitle(group);
      group.displayProvider = 'Local Government Districts';
      byKey.set(`${group.body}|${group.date}`, applyDuplicateLocalGovernmentResultAliases({
        ...group,
        constituencies: unique(group.constituencies),
        bodies: [...group.bodies].sort((a, b) => a.localeCompare(b)),
        bodyIndexes: unique(group.bodyIndexes)
      }));
    } else {
      const body = group.bodies[0] || group.body;
      byKey.set(`${body}|${group.date}`, applyDuplicateLocalGovernmentResultAliases({
        ...group,
        body,
        displayTitle: canonicalElectionTitle({ ...group, body }),
        displayProvider: `Local government: ${body}`,
        constituencies: unique(group.constituencies),
        bodies: [body],
        bodyIndexes: unique(group.bodyIndexes)
      }));
    }
  }
  // A body that held two general elections in one year gives each its month ("June 1927 Irish
  // general election", "September 1927 ..."): which those are needs every election of the body.
  const entries = [...byKey.values()];
  const sameYear = sameYearGeneralElections(entries, (entry) => classifyElection(entry).kind === 'general');
  return entries.map((entry) => ({
    ...entry,
    displayTitle: entry.displayTitle || canonicalElectionTitle({ ...entry, sameYearGeneral: sameYear.has(entry) })
  }));
}

/**
 * @param {ElectionEntry} entry
 * @returns {ElectionEntry}
 */
function applyDuplicateLocalGovernmentResultAliases(entry) {
  const aliases = LOCAL_GOVERNMENT_DUPLICATE_RESULT_ALIASES.get(electionKey(entry));
  if (!aliases?.size) return entry;
  const constituencySet = new Set(entry.constituencies || []);
  /** @type {Array<{ constituency: string, canonical: string }>} */
  const suppressed = [];
  const constituencies = (entry.constituencies || []).filter((constituency) => {
    const canonical = aliases.get(constituency);
    if (!canonical || !constituencySet.has(canonical)) return true;
    suppressed.push({ constituency, canonical });
    return false;
  });
  if (!suppressed.length) return entry;
  const localBodyByConstituency = { ...(entry.localBodyByConstituency || {}) };
  for (const { constituency } of suppressed) {
    delete localBodyByConstituency[constituency];
  }
  return {
    ...entry,
    constituencies,
    localBodyByConstituency
  };
}

/**
 * @template {{ key: string, summaryUrl?: string }} T
 * @param {T[]} entries
 * @returns {T[]}
 */
function preserveExistingSummaryUrls(entries) {
  if (!existsSync(OUT_MANIFEST)) return entries;
  /** @type {{ elections?: Array<{ key?: string, summaryUrl?: string }> }} */
  let existing;
  try {
    existing = readJson(OUT_MANIFEST);
  } catch {
    return entries;
  }
  const summaryUrls = new Map((existing.elections || [])
    .filter((entry) => entry?.key && entry?.summaryUrl)
    .map((entry) => [entry.key, entry.summaryUrl]));
  return entries.map((entry) => {
    const summaryUrl = summaryUrls.get(entry.key);
    return summaryUrl && !entry.summaryUrl ? { ...entry, summaryUrl } : entry;
  });
}

/**
 * @param {ElectionEntry[]} entries
 * @returns {Map<string, string>}
 */
function buildPreviousElectionKeyLookup(entries) {
  /** @type {Map<string, string>} */
  const previousByKey = new Map();
  const ordered = [...entries].sort((a, b) => String(a.date).localeCompare(String(b.date)) || electionKey(a).localeCompare(electionKey(b)));
  for (const entry of ordered) {
    const previous = findPreviousComparableElection(entry, ordered);
    if (previous) previousByKey.set(electionKey(entry), electionKey(previous));
  }
  return previousByKey;
}

/**
 * @param {ElectionEntry} entry
 * @param {ElectionEntry[]} orderedEntries
 * @returns {ElectionEntry | null}
 */
function findPreviousComparableElection(entry, orderedEntries) {
  const metadata = classifyElection(entry);
  const group = comparableElectionGroup(entry);
  if (!group || metadata.contestType !== 'election') return null;

  const entryDate = String(entry.date || '');
  const entryKey = electionKey(entry);
  const previousEntries = orderedEntries.filter((candidate) => {
    const candidateMetadata = classifyElection(candidate);
    if (candidateMetadata.contestType !== 'election') return false;
    const candidateKey = electionKey(candidate);
    if (candidateKey === entryKey) return false;
    if (String(candidate.date || '') >= entryDate) return false;
    if (!sameCouncilWardScheme(entry, candidate)) return false;
    return comparableElectionGroup(candidate) === group;
  });

  if (metadata.kind === 'by-election') {
    const matchingArea = previousEntries
      .filter((candidate) => electionsOverlapByArea(entry, candidate))
      .sort(compareElectionEntriesAsc);
    return matchingArea.at(-1) || null;
  }

  const previousGeneral = previousEntries
    .filter((candidate) => classifyElection(candidate).kind === 'general')
    .sort(compareElectionEntriesAsc)
    .at(-1);
  if (previousGeneral) return previousGeneral;

  if (group === 'dail') {
    return orderedEntries
      .filter((candidate) => {
        const candidateMetadata = classifyElection(candidate);
        return candidateMetadata.contestType === 'election'
          && candidateMetadata.kind === 'general'
          && comparableElectionGroup(candidate) === 'westminster'
          && String(candidate.date || '') < entryDate;
      })
      .sort(compareElectionEntriesAsc)
      .at(-1) || null;
  }

  return null;
}

// Belfast's nine PR wards of January 1920 were replaced by the fifteen wards again from 1923, so
// a later Belfast election is never compared with 1920: wards of the same name were different areas.
/**
 * @param {ElectionEntry} entry
 * @param {ElectionEntry} candidate
 */
function sameCouncilWardScheme(entry, candidate) {
  if (entry?.bodySlug !== 'belfast-county-borough-council') return true;
  const pr1920 = (/** @type {ElectionEntry} */ e) => String(e?.date || '').startsWith('1920');
  return pr1920(entry) === pr1920(candidate);
}

/** @param {ElectionEntry} entry */
function comparableElectionGroup(entry) {
  const bodySlug = String(entry?.bodySlug || '');
  if (bodySlug === 'house-of-commons-of-the-united-kingdom') return 'westminster';
  if (bodySlug === 'dail-eireann') return 'dail';
  if (bodySlug === 'ireland-president' || bodySlug === 'president-of-ireland') return 'ireland-president';
  if (bodySlug === 'ireland-european') return 'european-roi';
  if (bodySlug === 'european-parliament') return 'european-ni';
  if (bodySlug === 'local-government') return 'ni-local';
  if (bodySlug === 'ireland-local') return 'roi-local';
  if (PRE1973_COUNCIL_BODY_SLUGS.has(bodySlug)) return bodySlug;
  if (isPartyInternalBody({ bodySlug })) return bodySlug;
  if ([
    'northern-ireland-assembly',
    'northern-ireland-constitutional-convention',
    'northern-ireland-forum-for-political-dialogue',
    'parliament-of-northern-ireland'
  ].includes(bodySlug)) {
    return 'ni-devolved';
  }
  return null;
}

/**
 * @param {ElectionEntry} entry
 * @param {ElectionEntry} candidate
 */
function electionsOverlapByArea(entry, candidate) {
  const current = normalizedElectionAreas(entry);
  if (!current.size) return true;
  const previous = normalizedElectionAreas(candidate);
  if (!previous.size) return true;
  for (const key of current) {
    if (previous.has(key)) return true;
  }
  return false;
}

/** @param {ElectionEntry & { localBodies?: string[] | null }} entry */
function normalizedElectionAreas(entry) {
  /** @type {Set<string>} */
  const names = new Set();
  for (const name of entry?.constituencies || []) {
    const normalized = normalizeName(name);
    if (normalized) names.add(normalized);
  }
  for (const name of entry?.localBodies || []) {
    const normalized = normalizeName(name);
    if (normalized) names.add(normalized);
  }
  return names;
}

/**
 * @param {ElectionEntry} a
 * @param {ElectionEntry} b
 */
function compareElectionEntriesAsc(a, b) {
  return String(a.date || '').localeCompare(String(b.date || '')) || electionKey(a).localeCompare(electionKey(b));
}

/** The 2019 mayoral plebiscites' councils, as the 2019 council-areas layer names them. */
const MAYOR_PLEBISCITE_FEATURES = Object.freeze({
  'Cork City': 'CORK CITY COUNCIL',
  'Limerick City and County': 'LIMERICK CITY AND COUNTY COUNCIL',
  'Waterford City and County': 'WATERFORD CITY AND COUNTY COUNCIL'
});

/**
 * @param {ElectionEntry} entry
 * @returns {Geography}
 */
function resolveElectionGeography(entry) {
  const year = Number(String(entry.date).slice(0, 4));
  const body = entry.body;
  // A body the election-bodies registry gives a map for (the Mayor of Limerick: the 2024 council
  // areas, its one contest drawn on Limerick City and County).
  const registered = geographyRuleFor(electionBody(ELECTION_BODIES, entry.bodySlug), entry.date);
  if (registered) {
    return registered.featureOverrides
      ? { sourceMapId: registered.sourceMapId, featureOverrides: registered.featureOverrides }
      : { sourceMapId: registered.sourceMapId };
  }
  if (entry.bodySlug === 'ireland-local') {
    // The Republic's local electoral areas. There is no layer before 2008, so 1991-2004
    // publish as results without a map. 2024 was contested on areas revised in 2023; until
    // a 2024 layer exists it is matched against the 2019 set, and areas that changed stay
    // unmatched rather than drawn on the wrong shape.
    return sourceByYear(year, [
      [2019, 'roi-lea-2019'],
      [2014, 'roi-lea-2014'],
      [2009, 'roi-lea-2008']
    ]);
  }
  if (PRE1973_COUNCIL_BODY_SLUGS.has(entry.bodySlug)) return pre1973CouncilGeography(entry);
  // A party's own ballot (leader, nominee): the electorate is a party body, so no map.
  if (isPartyInternalBody(entry)) return { sourceMapId: null };
  if (entry.bodyGroup === 'local-government') {
    return sourceByYear(year, [
      [2014, 'deas-2012'],
      [1993, 'deas-1993'],
      [1984, 'deas-1984'],
      [-Infinity, 'deas-1972']
    ]);
  }
  if (body === 'House of Commons of the United Kingdom') {
    // Before the redistribution of 1885 Ireland's seats were counties and boroughs no
    // converted layer draws; the 1885 divisions would be the wrong map. Results only.
    if (String(entry.date || '') < '1885-11-01') return { sourceMapId: null };
    // By the day, not the year: the 1918 by-elections before December were fought on the
    // 1885 divisions, and the 1918 map served until the Northern Ireland election of 1922.
    if (String(entry.date || '') < '1918-12-14') return { sourceMapId: 'pc-1885-ireland' };
    if (String(entry.date || '') < '1922-11-15') return { sourceMapId: 'pc-1918-ireland' };
    // The 1995 and 2008 orders took effect at the next general election (1 May 1997, 6 May
    // 2010): the 1995 North Down by-election was fought on the 1982 seats, the 2005 general
    // election on the 1995 ones.
    if (String(entry.date || '') >= '2010-05-06' && year < 2024) return { sourceMapId: 'pc-2008' };
    if (String(entry.date || '') >= '1997-05-01' && year < 2024) return { sourceMapId: 'pc-1995' };
    return sourceByYear(year, [
      [2024, 'pc-2023'],
      [1983, 'pc-1982'],
      [1970, 'pc-1970'],
      [1950, 'pc-1948'],
      [1922, 'pc-1920'],
      [1918, 'pc-1918-ireland'],
      [-Infinity, 'pc-1885-ireland']
    ]);
  }
  if (body === 'Northern Ireland Assembly') {
    // The Assembly is elected in the Westminster constituencies. The 2008 order took effect at the
    // 2010 general election, so the Assembly first used them in 2011; 2007 was on the 1995 seats.
    if (year >= 2011) return { sourceMapId: 'assembly-areas-2008' };
    if (year >= 1998) return { sourceMapId: 'assembly-areas-1995' };
    if (year === 1982) return { sourceMapId: 'assembly-areas-1982' };
    return { sourceMapId: 'assembly-areas-1970' };
  }
  if (body === 'Northern Ireland Constitutional Convention') return { sourceMapId: 'constitutional-convention-1975' };
  if (body === 'Northern Ireland Forum for Political Dialogue') return { sourceMapId: 'forum-1995' };
  // The Electoral Law Act (NI) 1968 replaced the four Queen's University seats with four new
  // territorial ones, first fought at the February 1969 general election.
  if (body === 'Parliament of Northern Ireland') {
    if (year >= 1969) return { sourceMapId: 'stormont-1969' };
    return { sourceMapId: year >= 1929 ? 'stormont-1929' : 'stormont-1920' };
  }
  if (body === 'European Parliament') return { sourceMapId: 'ni-1921', singleConstituency: true };
  if (body === 'D\u00e1il \u00c9ireann') {
    if (String(entry.date).startsWith('1918-12-14')) return { sourceMapId: 'pc-1918-ireland' };
    const date = String(entry.date || '');
    if (date >= '2024-11-29') return { sourceMapId: 'dail-2023' };
    if (date >= '2020-02-08') return { sourceMapId: 'dail-2017' };
    if (date >= '2016-02-26') return { sourceMapId: 'dail-2013' };
    if (date >= '2011-02-25') return { sourceMapId: 'dail-2009' };
    if (date >= '2007-05-24') return { sourceMapId: 'dail-2005' };
    // The Electoral (Amendment) Act 1995's constituencies were fought in 1997, the 1998 Act's in
    // 2002 (as DAIL_SETS_BY_FIRST_USE below has it).
    if (date >= '2002-05-17') return { sourceMapId: 'dail-1998' };
    if (date >= '1997-06-06') return { sourceMapId: 'dail-1995' };
    if (date >= '1992-11-25') return { sourceMapId: 'dail-1990' };
    if (date >= '1987-02-17') return { sourceMapId: 'dail-1983' };
    if (date >= '1981-06-11') return { sourceMapId: 'dail-1980' };
    if (date >= '1977-06-16') return { sourceMapId: 'dail-1974' };
    // Pre-1974 assignments were verified by scoring each election's constituency
    // names against every candidate layer's feature names -- see
    // scripts/diagnose-election-geography.mjs. Rates on a token-set comparison,
    // because word order is not stable (the election says "Cork Mid" where the
    // layer says "Mid Cork"):
    //   1969        dail-1969  40/42  95.2%
    //   1961, 1965  dail-1961  38/38  100%
    //   1948-1957   dail-1947  40/40  100%
    if (date >= '1969-06-18') return { sourceMapId: 'dail-1969' };
    if (date >= '1961-10-04') return { sourceMapId: 'dail-1961' };
    if (date >= '1948-02-04') return { sourceMapId: 'dail-1947' };
    // 1921-1944 stay unassigned deliberately. No converted layer fits -- the best
    // candidate is dail-1947 at 35-70%, i.e. the wrong boundary set. The catalogue
    // has dail-1923 and dail-1935 entries but neither has a source file, so they
    // cannot be converted from anything currently held.
    return { sourceMapId: null };
  }
  if (body === 'President of Ireland') return { sourceMapId: 'roi-1938', singleConstituency: true };
  if (body === 'Referendum (Northern Ireland)') {
    const d = String(entry.date || '');
    if (d.startsWith('2016')) return { sourceMapId: 'eu-referendum-2016' };
    if (d.startsWith('2011')) return { sourceMapId: 'av-referendum-2011' };
    if (d.startsWith('1998')) return { sourceMapId: 'ni-1921', singleConstituency: true };
    if (d.startsWith('1975')) return { sourceMapId: 'common-market-1975', singleConstituency: true };
    if (d.startsWith('1973')) return { sourceMapId: 'border-poll-1973', singleConstituency: true };
    return { sourceMapId: 'ni-1921', singleConstituency: true };
  }
  if (body === 'Referendum (Ireland)') {
      const date = String(entry.date || '');
    if (isNationalAggregateElection(entry)) return { sourceMapId: 'roi-1938', singleConstituency: true };
    // The directly-elected-mayor plebiscites of 24 May 2019 were polled in each council's area,
    // Cork City's as extended on 31 May 2019 (its 151,149 electors are those of the five 2019
    // Cork City local electoral areas), so all three are drawn on the 2019 council areas.
    if (date.startsWith('2019-05-24-directly-elected-mayor-')) return { sourceMapId: 'local-authorities-2024', featureOverrides: MAYOR_PLEBISCITE_FEATURES };
    // The Cork city boundary moved in law on 31 May 2019, a week after polling day, but the
    // polls of 24 May 2019 were already counted on the extended city: the divorce referendum's
    // Cork City electorate (142,627) is near the 2019 local elections' five Cork City LEAs
    // (150,863), not the 2014 city's six (81,103). So results by council from 24 May 2019 are
    // drawn on the 2019 council areas, as the mayor plebiscites above are.
    const councilSet = date < '2019-05-24' ? 'local-authorities-2014' : 'local-authorities-2024';
    if (looksLikeRoiLocalAuthorityResults(entry)) {
      if (year >= 2014) return { sourceMapId: councilSet };
      if (year >= 2002) return { sourceMapId: 'local-authorities-2002' };
      if (year >= 1992) return { sourceMapId: 'local-authorities-1994' };
    }
    if (year === 2019) return { sourceMapId: councilSet };
    // 1979 and 1984 are reported by local authority, not constituency: 31 units,
    // being 27 county councils plus the Cork, Dublin, Limerick and Waterford
    // corporations. roi-counties-2011 has 26 features and no cities, so it scored
    // 29/31 partly by folding "Cork City" onto Cork County -- worse than a miss --
    // and has a single "Tipperary County" where these report the North and South
    // Ridings separately. The era-correct local-authority layers have exactly 31.
    // (entry.date for a referendum carries the question slug too, e.g.
    // "1984-06-14-extension-of-...", so these are prefix tests.)
    if (date.startsWith('1979-07-05')) return { sourceMapId: 'local-authorities-1977' };
    if (date.startsWith('1984-06-14')) return { sourceMapId: 'local-authorities-1980' };
    // Everything else is reported by Dáil constituency. A revision of the constituencies
    // only applies from the next general election, so each referendum takes the set in
    // force on its day: the set first used at the latest general election on or before
    // it (a referendum held on the day of a general election is fought on the new set).
    for (const [firstUsed, sourceMapId] of DAIL_SETS_BY_FIRST_USE) {
      if (date.slice(0, 10) >= firstUsed) return { sourceMapId };
    }
    // 1937 was fought on the 1935 constituencies, which have no map yet: results only.
    return { sourceMapId: null };
  }
  if (body === 'European Parliament (Ireland)') {
    return sourceByYear(year, [
      [2024, 'mep-2024'],
      [2019, 'mep-2019'],
      [2014, 'mep-2014'],
      [2004, 'mep-2004'],
      [-Infinity, 'mep-1979']
    ]);
  }
  return { sourceMapId: null };
}

// Pre-1973 council wards were District Electoral Divisions, so the DED layers draw them.
// Belfast's nine PR electoral areas of January 1920 (Cromac, Duncairn, Falls, Ormeau, Pottinger,
// St. Anne's, Shankill, Victoria, Woodvale) share names with wards of the fifteen-ward set but not
// their boundaries: each is one or two whole wards (Clifton split), constituted by the Local
// Government Board Order of 26 Nov 1919 adopting the Corporation's scheme of 4 Aug 1919, in the
// same words as the nine Belfast divisions of the Redistribution of Seats (Ireland) Act 1918.
// So the 1918 Northern Ireland parliamentary map draws them, restricted to its nine BELFAST
// features ("BELFAST CROMAC" matched as "Cromac"; no other division can take a 1920 result).
// Belfast's fifteen wards (1896-1973) are drawn from the 1921 set for every other year: in the 1930
// set two Co. Down DEDs share Belfast ward names (CLIFTON, VICTORIA), and the map colours by
// label, so it would paint them too. Strabane's four urban wards take the set in force: the
// 1911 Ulster divisions before partition, 1921 to 1930, then 1930. Its whole-town poll of 1899
// and the two combined PR areas of 1920 have no polygon of their own and are shown as results.
/**
 * @param {ElectionEntry} entry
 * @returns {Geography}
 */
function pre1973CouncilGeography(entry) {
  const date = String(entry.date || '');
  if (PR1920_ONLY_COUNCIL_BODY_SLUGS.has(entry.bodySlug)) return { sourceMapId: null };
  // County Armagh pilot bodies: whole-town polls, 1920 PR areas, county electoral divisions and
  // rural DEDs with no layer confirmed to draw them, so shown as results without a map.
  if (ARMAGH_PILOT_RESULTS_ONLY_BODY_SLUGS.has(entry.bodySlug)) return { sourceMapId: null };
  if (NI_COUNCILS_1923_67_RESULTS_ONLY_BODY_SLUGS.has(entry.bodySlug)) return { sourceMapId: null };
  if (entry.bodySlug !== 'strabane-urban-district-council') {
    if (entry.bodySlug === 'belfast-county-borough-council' && date.startsWith('1920')) {
      return { sourceMapId: 'pc-1918', featureNamePrefix: 'BELFAST ' };
    }
    return { sourceMapId: 'ded-1921-05-03' };
  }
  if (date.startsWith('1899') || date.startsWith('1920')) return { sourceMapId: null };
  if (date < '1921') return { sourceMapId: 'eds-ulster-1911' };
  if (date < '1931') return { sourceMapId: 'ded-1921-05-03' };
  return { sourceMapId: 'ded-1930-04-01' };
}

// Referendums whose result was declared on a coarse geography (a single NI
// count, or eight counting areas) but whose TURNOUT was published per
// Westminster constituency. These carry a second, constituency-level
// "turnout" geography that the viewer exposes via a geography toggle.
/** @type {Readonly<Record<string, { resultsLabel: string, sourceMapId: string, note: string }>>} */
const NI_REFERENDUM_TURNOUT_GEOGRAPHY = Object.freeze({
  '1998-05-22-belfast-agreement': {
    resultsLabel: 'NI',
    sourceMapId: 'belfast-agreement-1998',
    note: 'Ballots were counted at a single central location, so the Yes/No result is not available by constituency. Turnout, however, was published for each Westminster constituency.'
  },
  '2011-05-05-alternative-vote': {
    resultsLabel: 'Counting Area',
    sourceMapId: 'av-turnout-2011',
    note: 'Yes/No results were declared by eight counting areas. Turnout was published separately for each of the 18 Westminster constituencies.'
  }
});

/**
 * @param {ElectionEntry} entry
 * @param {ElectionBundle} bundle
 * @param {Map<string, MapLayer>} layerBySource
 * @param {Map<string, FeatureIndex>} featureIndexes
 * @returns {Promise<GeographyMode[] | null>}
 */
async function buildReferendumGeographyModes(entry, bundle, layerBySource, featureIndexes) {
  const config = NI_REFERENDUM_TURNOUT_GEOGRAPHY[String(entry.date || '')];
  if (!config) return null;
  const dateDir = path.join(ELECTION_ROOT, entry.bodySlug, entry.date);
  const sidecarPath = path.join(dateDir, '_turnout_by_constituency.json');
  if (!existsSync(sidecarPath)) return null;
  /** @type {{ rows?: Array<{ constituency: string, turnout_pct?: number | null }>, overall_turnout_pct?: number | null, source_url?: string }} */
  const sidecar = readJson(sidecarPath);
  const layer = layerBySource.get(config.sourceMapId);
  if (!layer) return null;
  const featureIndex = featureIndexForLayer(featureIndexes, layer, config.sourceMapId);
  const featureLookup = buildFeatureLookup(featureIndex, config.sourceMapId);
  const anchorIndex = await loadOrBuildAnchorIndex(layer, featureIndex);
  const labelProperty = layer.labelProperty || bundle.labelProperty || 'name';

  const turnoutResults = [];
  let matched = 0;
  for (const row of sidecar.rows || []) {
    const name = row.constituency;
    const feature = matchFeature(featureLookup, name, entry);
    const match = feature ? normalizeFeatureMatch(feature) : null;
    if (match) matched += 1;
    turnoutResults.push({
      constituency: name,
      turnoutPct: row.turnout_pct,
      matched: Boolean(match),
      featureId: match?.id ?? null,
      featureName: match?.name ?? null,
      matchName: match?.name ?? null,
      featureAliases: match?.aliases || [],
      colour: null,
      anchor: match ? findAnchorForMatch(anchorIndex, match, { constituency: name }) : null
    });
  }
  markSharedFeatureNames(turnoutResults, featureIndex?.items);

  const resultsMode = {
    id: 'results',
    label: config.resultsLabel,
    dataKind: 'results',
    sourceMapId: bundle.sourceMapId,
    layerId: bundle.layerId,
    labelProperty: bundle.labelProperty,
    geometryType: bundle.geometryType || 'polygon',
    stylingModes: bundle.availableStyleModes || ['winner'],
    defaultMode: (bundle.availableStyleModes || ['winner'])[0] || 'winner'
  };
  const turnoutMode = {
    id: 'turnout',
    label: 'Constituency',
    dataKind: 'turnout',
    sourceMapId: config.sourceMapId,
    layerId: layer.id,
    labelProperty,
    geometryType: layer.geometryType || 'polygon',
    stylingModes: ['turnout'],
    defaultMode: 'turnout',
    note: config.note,
    overallTurnoutPct: sidecar.overall_turnout_pct ?? null,
    sourceUrl: sidecar.source_url || null,
    matchedCount: matched,
    totalConstituencies: turnoutResults.length,
    mainLikeTotals: { turnoutPct: sidecar.overall_turnout_pct ?? null },
    results: turnoutResults
  };
  return [resultsMode, turnoutMode];
}

// The style modes an area-results geography can colour by: who led in each area, by how much, and
// the turnout. No seats are won in an area, so none of the seat modes.
const AREA_RESULT_STYLE_MODES = ['winner', 'voteShare', 'majority', 'turnout'];

/**
 * A national contest broken down by area (the registry's areaResults: the presidential elections
 * by Dail constituency) as a second geography of the one election, on the map its areas were
 * counted on that year (the date's _constituencies.json names it). Each area is summarised as a
 * contest is, but stays inside the geography mode: the bundle's results, the candidacies the
 * records tables and the person scripts read, are the national contest alone. An area's
 * candidates carry the national candidate's id (nationalCandidateId) and no person id.
 * @param {ElectionEntry} entry
 * @param {ElectionBundle} bundle
 * @param {Map<string, MapLayer>} layerBySource
 * @param {Map<string, FeatureIndex>} featureIndexes
 * @returns {Promise<GeographyMode[] | null>}
 */
async function buildAreaResultsGeographyModes(entry, bundle, layerBySource, featureIndexes) {
  const config = electionBody(ELECTION_BODIES, entry.bodySlug)?.areaResults;
  if (!config) return null;
  const dateDir = path.join(ROOT, config.dir, entry.date);
  const indexPath = path.join(dateDir, '_constituencies.json');
  if (!existsSync(indexPath)) return null;
  /** @type {{ sourceMapId: string, counting_basis?: string, references?: unknown[], numCounts?: number }} */
  const index = readJson(indexPath);
  const layer = layerBySource.get(index.sourceMapId);
  const featureIndex = featureIndexForLayer(featureIndexes, layer);
  if (!layer || !featureIndex) {
    console.warn(`[area results] ${electionKey(entry)}: no layer or feature index for ${index.sourceMapId}; its area results are left out.`);
    return null;
  }
  const national = (bundle.results || [])[0];
  if (!national || bundle.results.length !== 1) return null;
  // The national contest's candidates are summarizeResult's, each with its id, name, party and colour.
  const nationalByName = new Map(/** @type {import('@civgraph/core/area-results.mjs').NationalCandidate[]} */ (national.candidates || []).map((candidate) => [normalizeName(candidate.name), candidate]));
  const colours = areaCandidateColours(/** @type {import('@civgraph/core/area-results.mjs').NationalCandidate[]} */ (national.candidates || []));
  const featureByName = new Map((featureIndex.items || []).map((item) => [normalizeName(item.name), item]));
  const anchorIndex = await loadOrBuildAnchorIndex(layer, featureIndex);
  const electionMetadata = classifyElection(entry);
  // An index with no counting basis looks up 'undefined', which no label has.
  const label = config.labels[/** @type {string} */ (index.counting_basis)] || Object.values(config.labels)[0];
  /** @type {ContestResult[]} */
  const results = [];
  for (const file of readdirSync(dateDir).filter((name) => name.endsWith('.json') && !name.startsWith('_')).sort()) {
    /** @type {import('@civgraph/core/area-results.mjs').AreaFile} */
    const area = readJson(path.join(dateDir, file));
    const sheet = areaCountSheet(area, (name) => nationalByName.get(normalizeName(name)), colours);
    if (sheet.unmatchedCandidates.length) {
      throw new Error(`[area results] ${config.dir}/${entry.date}/${file}: ${sheet.unmatchedCandidates.join(', ')} not among the national candidates`);
    }
    // countGroup is the animation payload's own rows again and nobody is elected in an area: both
    // left out (the map app takes the rows from the payload), as the lite bundle does.
    const { countGroup: _rows, elected: _elected, ...result } = ElectionDomain.summarizeResult(sheet, area.constituency);
    // summarizeResult always lists the candidates.
    const leader = /** @type {ResultCandidate[]} */ (result.candidates).find((candidate) => candidate.name === result.leadingName);
    result.candidates = /** @type {ResultCandidate[]} */ (result.candidates).map((candidate) => ({ ...candidate, nationalCandidateId: candidate.id }));
    const names = areaFeatureNames(area);
    // An area reported for two features together (1945: the second count of County Limerick and
    // Limerick County Borough) is listed, not drawn: each feature has its own first count.
    const features = names.length === 1 ? [featureByName.get(normalizeName(names[0]))].filter(Boolean) : [];
    const match = features[0] ? normalizeFeatureMatch(features[0]) : null;
    if (names.length === 1 && !match) console.warn(`[area results] ${electionKey(entry)}: ${area.constituency} names ${names[0]}, which ${index.sourceMapId} does not have`);
    results.push({
      ...result,
      ...classifyElectionResult(entry, result, electionMetadata),
      colour: leader?.colour || result.colour,
      leadingColour: leader?.colour || result.leadingColour,
      sourceFile: slash(path.relative(ROOT, path.join(dateDir, file))),
      ...(names.length > 1 ? { reportedFor: names } : {}),
      ...(area.note ? { contestNotes: [{ label: 'Note', text: area.note }] } : {}),
      ...(area.erratum ? { erratum: area.erratum } : {}),
      references: area.references || [],
      featureId: match?.id ?? null,
      featureName: match?.name ?? null,
      featureAliases: match?.aliases || [],
      matchName: match?.name ?? null,
      anchor: match && anchorIndex ? findAnchorForMatch(anchorIndex, match, result) : null,
      matched: Boolean(match)
    });
  }
  if (!results.length) return null;
  markSharedFeatureNames(results, featureIndex.items);
  const stylingModes = AREA_RESULT_STYLE_MODES.filter((mode) => modeAvailable(mode, results));
  const nationalMode = {
    id: 'results',
    label: 'Ireland',
    dataKind: 'results',
    sourceMapId: bundle.sourceMapId,
    layerId: bundle.layerId,
    labelProperty: bundle.labelProperty,
    geometryType: bundle.geometryType || 'polygon',
    stylingModes: bundle.availableStyleModes || ['winner'],
    defaultMode: (bundle.availableStyleModes || ['winner'])[0] || 'winner'
  };
  const areaMode = {
    id: config.modeId,
    label,
    dataKind: 'area-results',
    countingBasis: index.counting_basis || null,
    sourceMapId: index.sourceMapId,
    layerId: layer.id,
    labelProperty: layer.labelProperty || 'name',
    geometryType: layer.geometryType || 'polygon',
    stylingModes,
    defaultMode: stylingModes[0] || 'winner',
    note: config.note,
    references: index.references || [],
    numCounts: index.numCounts || null,
    matchedCount: results.filter((result) => result.matched).length,
    totalConstituencies: results.length,
    results
  };
  return [nationalMode, areaMode];
}

/**
 * @param {ElectionEntry} entry
 * @returns {Geography | null}
 */
function resolveLocalGovernmentCouncilGeography(entry) {
  if (entry?.bodyGroup !== 'local-government') return null;
  const year = Number(String(entry.date).slice(0, 4));
  return sourceByYear(year, [
    [2014, 'lgd-2012'],
    [1993, 'lgd-1993'],
    [1984, 'lgd-1984'],
    [-Infinity, 'lgd-1972']
  ]);
}

/** @param {ElectionEntry} entry */
function isNationalAggregateElection(entry) {
  const constituencies = entry.constituencies || [];
  return constituencies.length === 1 && ['ireland', 'republic of ireland'].includes(normalizeName(constituencies[0]));
}

// Dáil constituency sets, newest first, with the general election each was first used at.
/** @type {Array<[string, string]>} */
const DAIL_SETS_BY_FIRST_USE = [
  ['2024-11-29', 'dail-2023'],
  ['2020-02-08', 'dail-2017'],
  ['2016-02-26', 'dail-2013'],
  ['2011-02-25', 'dail-2009'],
  ['2007-05-24', 'dail-2005'],
  ['2002-05-17', 'dail-1998'],
  ['1997-06-06', 'dail-1995'],
  ['1992-11-25', 'dail-1990'],
  ['1987-02-17', 'dail-1983'],
  ['1981-06-11', 'dail-1980'],
  ['1977-06-16', 'dail-1974'],
  ['1969-06-18', 'dail-1969'],
  ['1961-10-04', 'dail-1961'],
  ['1948-02-04', 'dail-1947']
];

/** @param {ElectionEntry} entry */
function looksLikeRoiLocalAuthorityResults(entry) {
  const constituencies = entry.constituencies || [];
  const localAuthorityLikeCount = constituencies.filter((name) => {
    const normalized = normalizeName(name);
    return /\b(city|county|borough)\b/.test(normalized)
      || /\bfingal\b/.test(normalized)
      || /\bdun laoghaire\b/.test(normalized)
      || /\bsouth dublin\b/.test(normalized);
  }).length;
  return localAuthorityLikeCount >= 10 && localAuthorityLikeCount / Math.max(constituencies.length, 1) >= 0.5;
}

/**
 * @param {ElectionEntry} entry
 * @returns {Partial<ElectionMetadata>}
 */
function classifyElection(entry) {
  const contestType = contestTypeForElection(entry);
  const votingSystem = votingSystemForElection(entry);
  // Another contest type takes the kind the election-types registry lists it under: a recall
  // petition is listed with the by-elections, under its own title (Phelim Birch's review, #99).
  const kind = contestType === 'election' ? (isElectionByElectionScope({ ...entry, specialType: contestType }) ? 'by-election' : 'general')
    : kindOfContestType(ELECTION_TYPES, contestType);
  const candidateRowsExpected = contestType === 'election';
  const transferDataExpected = transferDataExpectedForElection(entry, { votingSystem, contestType, contestStatus: 'contested' });
  const votesPerElector = votingSystem === 'block-vote' ? 2 : null;
  return compactObject({
    contestType,
    kind,
    votingSystem,
    contestStatus: 'contested',
    candidateRowsExpected,
    transferDataExpected,
    votesPerElector
  });
}

/**
 * @param {ElectionEntry} entry
 * @param {ContestResult} result
 * @param {Partial<ElectionMetadata>} [parentMetadata]
 * @returns {Partial<ElectionMetadata>}
 */
function classifyElectionResult(entry, result, parentMetadata = classifyElection(entry)) {
  const contestType = parentMetadata.contestType || contestTypeForElection(entry);
  const votingSystem = votingSystemForElection(entry, result) || parentMetadata.votingSystem;
  const contestStatus = ElectionDomain.contestStatusForResult(result, { shortNominationsUnopposed: PRE1973_COUNCIL_BODY_SLUGS.has(entry.bodySlug) });
  const candidateRowsExpected = contestType === 'election' && contestStatus !== 'uncontested';
  const transferDataExpected = transferDataExpectedForElection(entry, {
    result,
    votingSystem,
    contestType,
    contestStatus
  });
  const votesPerElector = votingSystem === 'block-vote'
    ? Math.max(2, parseNumber(result?.seatsTotal) || parseNumber(result?.seatsWon) || 2)
    : null;
  return compactObject({
    contestType,
    kind: parentMetadata.kind,
    votingSystem,
    contestStatus,
    candidateRowsExpected,
    transferDataExpected,
    votesPerElector
  });
}

/** @param {ElectionEntry | null | undefined} entry */
function contestTypeForElection(entry) {
  if (entry?.contestType) return entry.contestType;
  const bodySlug = String(entry?.bodySlug || '');
  const text = normalizeName(`${entry?.body || ''} ${entry?.displayTitle || canonicalElectionTitle(entry || {}) || ''} ${entry?.date || ''}`);
  if (bodySlug === 'ireland-referendum' || /\breferendum\b/.test(text)) return 'referendum';
  if (/\brecall petition\b/.test(text)) return 'recall-petition';
  if (bodySlug === 'house-of-commons-of-the-united-kingdom' && String(entry?.date || '').slice(0, 10) === '2018-08-29') return 'recall-petition';
  return 'election';
}

/**
 * @param {ElectionEntry} entry
 * @param {ContestResult | null} [result]
 * @returns {string}
 */
function votingSystemForElection(entry, result = null) {
  const contestType = contestTypeForElection(entry);
  if (contestType === 'referendum' || contestType === 'recall-petition') return 'ordinal';
  const bodySlug = String(entry?.bodySlug || '');
  const year = Number(String(entry?.date || '').slice(0, 4));
  const resultName = normalizeName(result?.constituency || result?.featureName || result?.matchName || '');
  // A registered body's system, or its contest's where the body counts some contests otherwise
  // (the Seanad's university constituencies).
  const registeredSystem = votingSystemOf(electionBody(ELECTION_BODIES, bodySlug), result?.constituency || '');
  if (registeredSystem) return registeredSystem;
  if (bodySlug === 'dail-eireann') return 'stv-hare';
  if (bodySlug === 'president-of-ireland' || bodySlug === 'ireland-president') return 'stv-hare';
  if (bodySlug === 'ireland-local') return 'stv-hare';
  if (bodySlug === 'ireland-european') return 'stv-hare';
  if (bodySlug === 'european-parliament') return 'stv-gregory';
  if (bodySlug === 'local-government') return 'stv-gregory';
  // Each ballot of a party's leadership or nomination contest is one vote a member: a later
  // ballot is a fresh vote, not a transfer, so each is its own contest.
  if (isPartyInternalBody({ bodySlug })) return 'fptp';
  if (PRE1973_COUNCIL_BODY_SLUGS.has(bodySlug)) {
    // 1920 counts moved whole ballot papers, never fractions (Proportional Representation
    // (Ireland) Order 1919): the Hare-type rules the Dail kept, not Gregory.
    if (String(entry?.date || '').startsWith('1920')) return 'stv-hare';
    const seats = parseNumber(result?.seatsTotal) || parseNumber(result?.seatsWon);
    return seats && seats > 1 ? 'block-vote' : 'fptp';
  }
  if (bodySlug === 'northern-ireland-assembly') return 'stv-gregory';
  if (bodySlug === 'northern-ireland-constitutional-convention') return 'stv-gregory';
  if (bodySlug === 'northern-ireland-forum-for-political-dialogue') {
    return resultName === 'northern ireland' ? 'ordinal' : 'party-list-dhondt';
  }
  // Stormont 1921 and 1925 counted under the Representation of the People Act 1918 rules
  // (Government of Ireland Act 1920 s.14(3)): whole-paper transfers, as Elliott's tables show.
  if (bodySlug === 'parliament-of-northern-ireland') return year > 0 && year < 1929 ? 'stv-hare' : 'fptp';
  if (bodySlug === 'house-of-commons-of-the-united-kingdom') {
    const seats = parseNumber(result?.seatsTotal) || parseNumber(result?.seatsWon);
    return seats && seats > 1 ? 'block-vote' : 'fptp';
  }
  return 'fptp';
}

// The winners of an unopposed return read "Elected unopposed", and only they do: a contested
// win is plain "Elected". "Made Quota" goes too, since no count was held (the 1921 Dail
// returns carry it with a placeholder vote of 1). A status that says more than "Elected" (the
// Ceann Comhairle's "Elected (auto returned)") is the record's own and is kept.
const PLAIN_ELECTED_STATUS = /^(|elected|deemed elected|made quota)$/i;
/**
 * @param {ContestResult} result
 * @param {Partial<ElectionMetadata>} resultMetadata
 */
function markUnopposedReturns(result, resultMetadata) {
  if (resultMetadata?.contestStatus !== 'uncontested') return;
  const relabel = (/** @type {ResultCandidate} */ candidate) => (candidate?.elected && PLAIN_ELECTED_STATUS.test(String(candidate.status || '').trim())
    ? {
      ...candidate,
      status: 'Elected unopposed',
      ...(Array.isArray(candidate.counts) ? {
        counts: candidate.counts.map((count) => (PLAIN_ELECTED_STATUS.test(String(count?.status || '').trim()) && count?.status
          ? { ...count, status: 'Elected unopposed' }
          : count))
      } : {})
    }
    : candidate);
  if (Array.isArray(result.candidates)) result.candidates = result.candidates.map(relabel);
  if (Array.isArray(result.elected)) result.elected = result.elected.map(relabel);
  // Placeholder votes of 1 (and the valid poll they sum to) go: no poll was held.
  // It tests countInfo and the payload's sheet before it reads them, so a null countInfo and whatever
  // payload it holds are safe; its parameter type is narrower than what it accepts.
  scrubUnopposedPlaceholderVotes(/** @type {Parameters<typeof scrubUnopposedPlaceholderVotes>[0]} */ (result));
}

/**
 * @param {ElectionEntry} entry
 * @param {{ result?: ContestResult | null, votingSystem?: string | null | undefined, contestType?: string | null, contestStatus?: string }} [options]
 */
function transferDataExpectedForElection(entry, { result = null, votingSystem = null, contestType = null, contestStatus = 'contested' } = {}) {
  const type = contestType || contestTypeForElection(entry);
  if (type !== 'election' || contestStatus === 'uncontested') return false;
  // Sources that name only the winners give no count to transfer.
  if (ElectionDomain.isWinnersOnlyRecord(result)) return false;
  const system = votingSystem || votingSystemForElection(entry, result);
  if (!['stv-hare', 'stv-gregory'].includes(system)) return false;
  const seats = parseNumber(result?.seatsTotal) || parseNumber(result?.seatsWon);
  if (seats !== null && seats <= 1) return false;
  return true;
}

/**
 * @param {ElectionEntry} entry
 * @param {Geography} geography
 * @param {MapLayer | null | undefined} layer
 * @param {FeatureIndex | null} featureIndex
 * @param {string | null} [previousKey]
 * @param {{ councilGeography?: Geography | null, councilLayer?: MapLayer | null | undefined }} [options]
 */
async function buildElectionBundle(entry, geography, layer, featureIndex, previousKey = null, options = {}) {
  const key = electionKey(entry);
  const publicDisplayTitle = entry.displayTitle || canonicalElectionTitle({ ...entry, key });
  const electionMetadata = classifyElection(entry);
  const featureLookup = buildFeatureLookup(featureIndex, geography?.sourceMapId, geography);
  const dateDir = path.join(ELECTION_ROOT, entry.bodySlug, entry.date);
  const dirExists = existsSync(dateDir);
  const singleFeature = geography?.singleConstituency ? firstFeature(featureIndex) : null;
  const anchorIndex = layer ? await loadOrBuildAnchorIndex(layer, featureIndex) : null;
  /** @type {BundleResult[]} */
  const results = [];
  /** @type {import('@civgraph/core/election-domain.mjs').RawResultEntry[]} */
  const rawEntries = [];
  /** @type {Array<string | undefined>} */
  const unmatched = [];
  const syntheticAnchorState = { count: 0 };

  for (const constituency of entry.constituencies || []) {
    const resultPath = electionSourceAliasFile(key, constituency, dateDir) || findResultFile(dateDir, constituency);
    const rawResult = resultPath ? fillReplacedImport(resultPath, readJson(resultPath)) : null;
    const officialRawResult = enrichDailResultWithOfficialData(entry, rawResult, constituency);
    const wikiEnrichedRawResult = enrichDailResultWithWikipediaCounts(entry, resultPath, officialRawResult, constituency);
    const enrichedRawResult = applyPrintedNames(entry, resultPath, applyPartyLabelInterpretations(resultPath, applyBallotDescriptions(resultPath, applySubPanels(subPanels, resultPath && slash(path.relative(ROOT, resultPath)), applySourceCheckedFixes(resultPath, applyWalkerCorrections(resultPath,
      repairShiftedUnopposedRows(applyNiLocalValidPollCorrection(key, constituency, wikiEnrichedRawResult)))), (name) => normalizeName(name)))));
    if (officialRawResult) rawEntries.push({ constituency, raw: rawForTotals(resultPath, officialRawResult, wikiEnrichedRawResult) });
    const result = ElectionDomain.summarizeResult(enrichedRawResult, constituency);
    // A cause supplied by an overlay (Wikipedia's by-election lists) counts as the file's own.
    const notes = contestNotes(rawResult ? {
      ...rawResult,
      cause: rawResult.cause || enrichedRawResult?.cause,
      electorateSource: rawResult.electorateSource || enrichedRawResult?.electorateSource,
      correctionNote: enrichedRawResult?.correctionNote,
      sourceNote: enrichedRawResult?.sourceNote,
      countSourceNote: enrichedRawResult?.countSourceNote,
      dateNote: enrichedRawResult?.dateNote,
      pollDateKind: rawResult.pollDateKind || enrichedRawResult?.pollDateKind,
      Constituency: rawResult.Constituency?.countInfo?.['Total_Electorate'] ? rawResult.Constituency : (enrichedRawResult?.Constituency || rawResult.Constituency),
    } : rawResult);
    // A petition's outcome, as dated facts: the entries for this contest file, and their line.
    const petitions = resultPath ? PETITIONS_BY_CONTEST.get(slash(path.relative(ELECTION_ROOT, resultPath))) || [] : [];
    const petitionLine = petitionNote(petitions);
    if (petitionLine) notes.push(petitionLine);
    if (petitions.length) result['petitions'] = petitions.map(({ contest: _contest, ...fact }) => fact);
    if (notes.length) result['contestNotes'] = notes;
    // A contest file whose source printed only the members elected says so (losersNotPrinted: true);
    // the Elections app notes it on that contest (site/apps/elections/lib/limits.js).
    if (rawResult?.['losersNotPrinted'] === true) result['losersNotPrinted'] = true;
    applyLifespanEvidence(entry, result);
    attachOfficialPersonIds(key, result, constituency);
    const resultMetadata = classifyElectionResult(entry, result, electionMetadata);
    // An unopposed return polled nothing: drop the placeholder vote some records carry, so
    // the pane says "Unopposed" rather than "1".
    if (resultMetadata.contestStatus === 'uncontested' && Array.isArray(result.candidates)) {
      result.candidates = result.candidates.map((candidate) => (parseNumber(candidate?.firstPrefs) === 1 ? { ...candidate, firstPrefs: 0 } : candidate));
    }
    markUnopposedReturns(result, resultMetadata);
    // A contest renamed by a source-checked fix ("lg85-NaM-Crotlieve" -> "Crotlieve") is still
    // listed in the elections index under its import name: look its council up by that too.
    const matchEntry = matchEntryForConstituency(entry, result.constituency || constituency, constituency);
    const localBody = entry.bodyGroup === 'local-government' ? matchEntry.body : null;
    if (localBody && Array.isArray(result.candidates)) {
      result.candidates = result.candidates.map((candidate) => ({
        ...candidate,
        localBody,
        district: localBody,
        dea: result.constituency || constituency
      }));
    }
    const matchSet = matchFeaturesForResult(featureLookup, entry, geography, result, matchEntry, singleFeature);
    const match = matchSet[0] || null;
    const syntheticRegion = !match && isSyntheticNonGeographicResult(entry, result.constituency || constituency)
      ? syntheticNonGeographicMatch(anchorIndex, layer, result.constituency || constituency, syntheticAnchorState)
      : null;
    if (!match && !syntheticRegion && !geography?.singleConstituency) unmatched.push(result.constituency || constituency);
    // A synthetic region always makes a match, and filter(Boolean) dropped the nulls.
    const featureMatches = /** @type {FeatureMatch[]} */ (syntheticRegion
      ? [normalizeFeatureMatch(syntheticRegion)]
      : matchSet.map(normalizeFeatureMatch).filter(Boolean));
    const featureMatchFields = buildFeatureMatchFields(featureMatches, match, syntheticRegion);
    results.push({
      ...result,
      ...resultMetadata,
      localBody,
      sourceFile: resultPath ? slash(path.relative(ROOT, resultPath)) : null,
      featureId: match?.id ?? syntheticRegion?.id ?? null,
      featureName: match?.name ?? syntheticRegion?.name ?? null,
      featureAliases: featureMatchFields.featureAliases,
      ...featureMatchFields.extra,
      matchName: match?.name ?? syntheticRegion?.name ?? null,
      anchor: syntheticRegion?.anchor || (anchorIndex ? findAnchorForMatch(anchorIndex, match, result) : null),
      syntheticRegion: syntheticRegion?.syntheticRegion || null,
      ...(syntheticRegion?.syntheticNonGeographic ? { syntheticNonGeographic: true } : {}),
      matched: Boolean(match || syntheticRegion)
    });
  }

  if (entry.constituencies.length === 0 && dirExists) {
    for (const file of readdirSync(dateDir).filter((name) => name.endsWith('.json') && name !== '_index.json')) {
      const resultPath = path.join(dateDir, file);
      const rawResult = fillReplacedImport(resultPath, readJson(resultPath));
      const constituency = file.replace(/\.json$/, '');
      const officialRawResult = enrichDailResultWithOfficialData(entry, rawResult, constituency);
      const wikiEnrichedRawResult = enrichDailResultWithWikipediaCounts(entry, resultPath, officialRawResult, constituency);
      const enrichedRawResult = applyPrintedNames(entry, resultPath, applyPartyLabelInterpretations(resultPath, applyBallotDescriptions(resultPath, applySubPanels(subPanels, resultPath && slash(path.relative(ROOT, resultPath)), applySourceCheckedFixes(resultPath, applyWalkerCorrections(resultPath,
        repairShiftedUnopposedRows(applyNiLocalValidPollCorrection(key, constituency, wikiEnrichedRawResult)))), (name) => normalizeName(name)))));
      rawEntries.push({ constituency, raw: rawForTotals(resultPath, officialRawResult, wikiEnrichedRawResult) });
      const result = ElectionDomain.summarizeResult(enrichedRawResult, constituency);
      applyLifespanEvidence(entry, result);
      attachOfficialPersonIds(key, result, constituency);
      const resultMetadata = classifyElectionResult(entry, result, electionMetadata);
      markUnopposedReturns(result, resultMetadata);
      const matchEntry = matchEntryForConstituency(entry, result.constituency);
      const localBody = entry.bodyGroup === 'local-government' ? matchEntry.body : null;
      if (localBody && Array.isArray(result.candidates)) {
        result.candidates = result.candidates.map((candidate) => ({
          ...candidate,
          localBody,
          district: localBody,
          dea: result.constituency || constituency
        }));
      }
      const matchSet = matchFeaturesForResult(featureLookup, entry, geography, result, matchEntry, singleFeature);
      const match = matchSet[0] || null;
      const syntheticRegion = !match && isSyntheticNonGeographicResult(entry, result.constituency)
        ? syntheticNonGeographicMatch(anchorIndex, layer, result.constituency, syntheticAnchorState)
        : null;
      if (!match && !syntheticRegion && !geography?.singleConstituency) unmatched.push(result.constituency);
      // A synthetic region always makes a match, and filter(Boolean) dropped the nulls.
      const featureMatches = /** @type {FeatureMatch[]} */ (syntheticRegion
        ? [normalizeFeatureMatch(syntheticRegion)]
        : matchSet.map(normalizeFeatureMatch).filter(Boolean));
      const featureMatchFields = buildFeatureMatchFields(featureMatches, match, syntheticRegion);
      results.push({
        ...result,
        ...resultMetadata,
        localBody,
        sourceFile: slash(path.relative(ROOT, resultPath)),
        featureId: match?.id ?? syntheticRegion?.id ?? null,
        featureName: match?.name ?? syntheticRegion?.name ?? null,
        featureAliases: featureMatchFields.featureAliases,
        ...featureMatchFields.extra,
        matchName: match?.name ?? syntheticRegion?.name ?? null,
        anchor: syntheticRegion?.anchor || (anchorIndex ? findAnchorForMatch(anchorIndex, match, result) : null),
        syntheticRegion: syntheticRegion?.syntheticRegion || null,
        ...(syntheticRegion?.syntheticNonGeographic ? { syntheticNonGeographic: true } : {}),
        matched: Boolean(match || syntheticRegion)
      });
    }
  }

  // A result whose area's label another area of the map shares (Victoria in Belfast and in
  // Newtownards) is joined to its area by id on the map, not by that label (area-join.mjs).
  const sharedNames = markSharedFeatureNames(results, featureIndex?.items);
  if (sharedNames) console.warn(`[test2 elections] ${key}: ${sharedNames} result(s) share their area's label with another area of ${geography?.sourceMapId}; joined by feature id`);

  // An election in which every return was unopposed (a president elected unopposed, or an
  // unopposed by-election) is itself uncontested.
  if (results.length && results.every((result) => result['contestStatus'] === 'uncontested')) {
    electionMetadata.contestStatus = 'uncontested';
    electionMetadata.candidateRowsExpected = false;
  }
  const matchedCount = results.filter((result) => result.matched).length;
  const unmatchedCount = results.length - matchedCount;
  const availableStyleModes = STYLE_MODES.filter((mode) => modeAvailable(mode, results));
  const year = Number(String(entry.date).slice(0, 4));
  const previousDate = previousKey ? previousKey.split('__').pop()?.replace(/-/g, '-') : null;
  const mainLikePartySummary = ElectionDomain.buildMainLikePartySummaryFromRawResults(rawEntries);
  const mainLikeCandidateSummary = ElectionDomain.buildMainLikeCandidateSummaryFromRawResults(rawEntries);
  // Summary rows now carry source person ids as well, so the same lifespan evidence has to
  // apply to them: otherwise the 2024 Laois candidate filed under Austin Stack's id would be
  // detached in the results and quietly re-attached through the summary.
  applyLifespanEvidence(entry, { candidates: mainLikeCandidateSummary.rows });
  stampCandidateParties(results, entry);
  stampCandidateParties([{ candidates: mainLikeCandidateSummary.rows }], entry);
  // A party's own ballots have no party summary: every candidate is of one party, and adding up
  // the ballots of an exhaustive ballot would count one vote several times. Every other body,
  // the Dáil included, is summed from the corrected results: the Dáil's table was summed from the
  // raw scraper rows, before the source-checked fixes and the de-duplication, and gave September
  // 1927 161 seats for a 153-seat Dáil (Elections review of 28 Nov 2026, A1).
  const partySummary = isPartyInternalBody(entry)
    ? []
    // Neither reads localBody, the one field whose type differs (null outside the councils).
    : ElectionDomain.buildPartySummary(/** @type {ContestResult[]} */ (results));
  const entityIndex = ElectionDomain.buildEntityIndex(/** @type {ContestResult[]} */ (results));
  return {
    schemaVersion: 1,
    key,
    body: entry.body,
    bodySlug: entry.bodySlug,
    bodyGroup: entry.bodyGroup,
    ...(entry.bodyType ? { bodyType: entry.bodyType, partyId: entry.partyId } : {}),
    // Only the Republic's local elections carry these, so no other bundle changes.
    ...(entry.bodySlug === 'ireland-local' ? { areaLabel: 'LEA', totalAreas: entry.totalAreas || null } : {}),
    displayTitle: publicDisplayTitle,
    ...electionMetadata,
    localBodies: entry.bodies || null,
    localBodyByConstituency: entry.localBodyByConstituency || null,
    date: entry.date,
    year,
    sourceMapId: geography?.sourceMapId || null,
    layerId: layer?.id || null,
    labelProperty: layer?.labelProperty || null,
    councilSourceMapId: options.councilGeography?.sourceMapId || null,
    councilLayerId: options.councilLayer?.id || null,
    councilLabelProperty: options.councilLayer?.labelProperty || null,
    councilGeometryType: options.councilLayer?.geometryType || null,
    geometryType: layer?.geometryType || null,
    anchorUrl: anchorIndex?.url || null,
    previousKey,
    previousDate,
    loadable: Boolean(layer && geography?.sourceMapId && results.length > 0 && matchedCount > 0),
    displaySubtitle: formatElectionSubtitle(entry, results, unmatchedCount, Boolean(layer && geography?.sourceMapId)),
    ...(roundCompleteness[key]?.text ? { completenessNote: roundCompleteness[key].text } : {}),
    displayProvider: entry.displayProvider || (entry.bodyGroup === 'local-government' ? `Local government: ${entry.body}` : entry.body),
    constituencies: entry.constituencies,
    isByElection: electionMetadata.kind === 'by-election',
    totalConstituencies: results.length,
    matchedCount,
    unmatchedCount,
    unmatchedConstituencies: unique(unmatched),
    availableStyleModes,
    partySummary,
    // The map pane's overall table reads this: the corrected table, as every other view has it.
    mainLikePartySummary: isPartyInternalBody(entry) ? mainLikePartySummary.rows : partySummary,
    mainLikeTotals: mainLikePartySummary.totals,
    mainLikeCandidateSummary: mainLikeCandidateSummary.rows,
    mainLikeCandidateTotals: mainLikeCandidateSummary.totals,
    entityIndex,
    results: results.sort((a, b) => String(a.constituency).localeCompare(String(b.constituency)))
  };
}

/**
 * @param {ElectionEntry} entry
 * @param {string | undefined} constituency
 * @param {string | null} [indexName]
 * @returns {ElectionEntry}
 */
function matchEntryForConstituency(entry, constituency, indexName = null) {
  if (entry?.bodyGroup !== 'local-government') return entry;
  // A contest with no name looks up 'undefined', which no contest is.
  const localBody = entry.localBodyByConstituency?.[/** @type {string} */ (constituency)]
    || entry.localBodyByConstituency?.[fixText(constituency || '').trim()]
    || (indexName ? entry.localBodyByConstituency?.[indexName] : null);
  if (!localBody || localBody === entry.body) return entry;
  return {
    ...entry,
    body: localBody
  };
}

/** @type {Readonly<Record<string, Record<string, string[]>>>} */
const REFERENDUM_RESULT_FEATURE_SPLITS = Object.freeze({
  'dail-2023': {
    'dublin fingal': ['Dublin Fingal East', 'Dublin Fingal West'],
    'laois offaly': ['Laois', 'Offaly'],
    'tipperary': ['Tipperary North', 'Tipperary South']
  },
  'dail-2013': {
    'laois offaly': ['Laois', 'Offaly']
  },
  'dail-2005': {
    'meath': ['Meath East', 'Meath West']
  },
  'dail-1998': {
    'kildare': ['Kildare North', 'Kildare South']
  }
});

// Results whose name loose matching sends to the wrong shape, pinned to the feature they
// belong to (by the feature's own name). The loose keys drop "City" and "County", and the
// first feature to claim a key keeps it: on dail-2009 "Limerick City" took "limerick", so
// the county constituency's result coloured the city; on the council layers "Cork City"
// fell to the county council (and, in 2002, "County Cork" to the city council).
const COUNCIL_RESULT_FEATURES = (/** @type {Record<string, string>} */ cities) => Object.fromEntries([
  ...['Carlow', 'Cavan', 'Clare', 'Cork', 'Donegal', 'Dublin', 'Galway', 'Kerry', 'Kildare', 'Kilkenny', 'Leitrim',
    'Limerick', 'Longford', 'Louth', 'Mayo', 'Meath', 'Monaghan', 'Offaly', 'Roscommon', 'Sligo', 'Waterford',
    'Westmeath', 'Wexford', 'Wicklow']
    .map((county) => [`county ${county.toLowerCase()}`, `${county.toUpperCase()} COUNTY COUNCIL`]),
  ...Object.entries(cities).map(([city, feature]) => [`${city.toLowerCase()} city`, feature])
]);
/** @type {Record<string, Record<string, string>>} */
const RESULT_FEATURE_OVERRIDES = {
  'dail-2009': { limerick: 'Limerick', 'limerick city': 'Limerick City' },
  // Its features carry seat counts, "Limerick City (4)" and "Limerick (3)".
  'dail-2013': { limerick: 'Limerick', 'limerick county': 'Limerick', 'limerick city': 'Limerick City' },
  'local-authorities-1977': COUNCIL_RESULT_FEATURES({ Cork: 'CORK CORPORATION', Dublin: 'DUBLIN CORPORATION', Limerick: 'LIMERICK CORPORATION', Waterford: 'WATERFORD CORPORATION' }),
  'local-authorities-1980': COUNCIL_RESULT_FEATURES({ Cork: 'CORK CORPORATION', Dublin: 'DUBLIN CORPORATION', Limerick: 'LIMERICK CORPORATION', Waterford: 'WATERFORD CORPORATION' }),
  'local-authorities-1994': COUNCIL_RESULT_FEATURES({ Cork: 'CORK CORPORATION', Dublin: 'DUBLIN CORPORATION', Galway: 'GALWAY CORPORATION', Limerick: 'LIMERICK CORPORATION', Waterford: 'WATERFORD CORPORATION' }),
  'local-authorities-2002': COUNCIL_RESULT_FEATURES({ Cork: 'CORK CITY COUNCIL', Dublin: 'DUBLIN CITY COUNCIL', Galway: 'GALWAY CITY COUNCIL', Limerick: 'LIMERICK CITY COUNCIL', Waterford: 'WATERFORD CITY COUNCIL' })
};

/**
 * @param {FeatureLookup} featureLookup
 * @param {Geography | null} geography
 * @param {unknown} resultName
 * @returns {FeatureItem | null}
 */
function overriddenFeature(featureLookup, geography, resultName) {
  const registered = Object.entries(geography?.featureOverrides || {})
    .find(([name]) => normalizeName(name) === normalizeName(resultName))?.[1];
  const target = registered || RESULT_FEATURE_OVERRIDES[geography?.sourceMapId || '']?.[normalizeName(resultName)];
  if (!target) return null;
  const want = normalizeName(target);
  return (featureLookup.items || []).find((item) => normalizeName(item.name) === want) || null;
}

// The 1918 layer draws seven of the one-seat 1918 counties as two polygons each: one under
// the 1918 name and one under its old 1885 division name ("Longford" and "Longford S",
// "King's County" and "Birr"). The result names one of them, so the other half stayed blank
// on the map (seven white patches in 1918). These results colour both halves.
/** @type {Readonly<Record<string, Record<string, string[]>>>} */
const RESULT_FEATURE_UNIONS = Object.freeze({
  'pc-1918-ireland': {
    longford: ['Longford', 'Longford S'],
    'kings county': ["King's County", 'Birr'],
    'queens county': ["Queen's County", 'Leix'],
    westmeath: ['Westmeath', 'Westmeath S'],
    leitrim: ['Leitrim', 'Leitrim S'],
    louth: ['Louth', 'Louth S'],
    'waterford county': ['Waterford', 'Waterford E']
  }
});

/**
 * @param {FeatureLookup} featureLookup
 * @param {Geography | null} geography
 * @param {unknown} resultName
 * @returns {FeatureItem[] | null}
 */
function unionFeatures(featureLookup, geography, resultName) {
  const targets = RESULT_FEATURE_UNIONS[geography?.sourceMapId || '']?.[normalizeName(resultName)];
  if (!targets) return null;
  const matches = targets.map((target) => (featureLookup.items || []).find((item) => normalizeName(item.name) === normalizeName(target)));
  // every(Boolean) found each of them.
  return matches.every(Boolean) ? /** @type {FeatureItem[]} */ (matches) : null;
}

/**
 * @param {FeatureLookup} featureLookup
 * @param {ElectionEntry} entry
 * @param {Geography} geography
 * @param {ContestResult} result
 * @param {ElectionEntry} matchEntry
 * @param {FeatureItem | null} [singleFeature]
 * @returns {FeatureItem[]}
 */
function matchFeaturesForResult(featureLookup, entry, geography, result, matchEntry, singleFeature = null) {
  if (singleFeature) return [singleFeature];
  const pinned = overriddenFeature(featureLookup, geography, result.constituency);
  if (pinned) return [pinned];
  const union = unionFeatures(featureLookup, geography, result.constituency);
  if (union) return union;
  const direct = matchFeature(featureLookup, result.constituency, matchEntry);
  if (direct) return [direct];
  const splitTargets = referendumSplitTargets(entry, geography, result);
  if (!splitTargets.length) return [];
  /** @type {FeatureItem[]} */
  const matches = [];
  for (const target of splitTargets) {
    const match = matchFeature(featureLookup, target, matchEntry);
    if (!match) return [];
    matches.push(match);
  }
  return matches;
}

/**
 * @param {ElectionEntry} entry
 * @param {Geography} geography
 * @param {ContestResult} result
 */
function referendumSplitTargets(entry, geography, result) {
  if (entry?.body !== 'Referendum (Ireland)') return [];
  const sourceMapId = geography?.sourceMapId || '';
  const targets = REFERENDUM_RESULT_FEATURE_SPLITS[sourceMapId]?.[normalizeName(result?.constituency)];
  return Array.isArray(targets) ? targets : [];
}

/**
 * @param {{ id?: string | number | null, name?: string, aliases?: string[] } | null | undefined} match
 * @returns {FeatureMatch | null}
 */
function normalizeFeatureMatch(match) {
  if (!match) return null;
  return {
    id: match.id ?? null,
    name: match.name || '',
    aliases: unique([match.name, ...(match.aliases || [])].filter(Boolean))
  };
}

/**
 * @param {FeatureMatch[]} featureMatches
 * @param {FeatureItem | null} match
 * @param {SyntheticRegion | null} syntheticRegion
 */
function buildFeatureMatchFields(featureMatches, match, syntheticRegion) {
  if (featureMatches.length <= 1) {
    return {
      featureAliases: match?.aliases || syntheticRegion?.aliases || [],
      extra: {}
    };
  }
  return {
    featureAliases: unique(featureMatches.flatMap((item) => [item.name, ...(item.aliases || [])]).filter(Boolean)),
    extra: {
      featureIds: unique(featureMatches.map((item) => item.id).filter((value) => value !== null && value !== undefined)),
      featureNames: unique(featureMatches.map((item) => item.name).filter(Boolean)),
      featureMatches
    }
  };
}

/**
 * @param {MapLayer[]} layers
 * @returns {Map<string, MapLayer>}
 */
function buildLayerLookup(layers) {
  /** @type {Map<string, MapLayer>} */
  const lookup = new Map();
  /** @type {Map<string, MapLayer>} */
  const defaultVariantByParent = new Map();
  for (const layer of layers) {
    if (layer.id) lookup.set(layer.id, layer);
    if (layer.sourceMapId) {
      lookup.set(layer.sourceMapId, layer);
      const parentSourceMapId = parentMapIdForVariant(layer.sourceMapId);
      if (parentSourceMapId && !defaultVariantByParent.has(parentSourceMapId)) {
        defaultVariantByParent.set(parentSourceMapId, layer);
      }
    }
  }
  for (const [sourceMapId, layer] of defaultVariantByParent) {
    if (!lookup.has(sourceMapId)) lookup.set(sourceMapId, layer);
  }
  return lookup;
}

/** @param {unknown} sourceMapId */
function parentMapIdForVariant(sourceMapId) {
  const match = String(sourceMapId || '').match(/^(.*)-v\d+$/);
  return match ? match[1] : null;
}

/**
 * Refuse to build when an election's geography layer has no feature index.
 *
 * Without an index every constituency falls through to unmatched, so the bundle is
 * written with matchedCount 0, unmatchedCount equal to the constituency count, and
 * loadable false -- and the build exits 0. Nothing distinguishes that from an election
 * that genuinely has no matching geography.
 *
 * On 2026-08-03 a build on a machine with an incomplete render/metadata/feature-indexes/
 * rewrote 246 elections that way. It was caught only because the diff was inspected by
 * hand; committed, it would have taken the constituency layer off every affected election
 * while leaving the site apparently healthy.
 *
 * Only 80 feature indexes are tracked, so this also states plainly that the committed
 * election data cannot currently be reproduced from a clean checkout. Better to stop with
 * a list of what is missing than to emit plausible, wrong output.
 */
function readBaselinedFeatureIndexGaps() {
  if (!existsSync(FEATURE_INDEX_BASELINE)) return new Set();
  try {
    /** @type {{ layers?: Array<{ layerId?: string }> }} */
    const doc = JSON.parse(readFileSync(FEATURE_INDEX_BASELINE, 'utf8'));
    return new Set((doc.layers || []).map((entry) => entry.layerId).filter(Boolean));
  } catch {
    return new Set();
  }
}

/**
 * Feature index for a layer, following an alias when it has one.
 *
 * Alias layers deliberately carry no geometry of their own -- assembly-areas-1970 is an
 * alias of pc-1970 because the boundaries are identical -- so they never get their own
 * index. The three lookups below used to check only layer.id and layer.sourceMapId, so
 * nine alias layers resolved to no index and their 18 elections matched nothing, while
 * the index they needed was sitting under the alias target the whole time.
 */
/**
 * @param {Map<string, FeatureIndex>} featureIndexes
 * @param {MapLayer | null | undefined} layer
 * @param {string | null} [extraKey]
 * @returns {FeatureIndex | null}
 */
function featureIndexForLayer(featureIndexes, layer, extraKey = null) {
  if (!layer) return null;
  // A layer with no sourceMapId looks up undefined, which finds nothing.
  return featureIndexes.get(layer.id)
    || featureIndexes.get(/** @type {string} */ (layer.sourceMapId))
    || (layer.aliasTargetLayerId ? featureIndexes.get(layer.aliasTargetLayerId) : null)
    || (extraKey ? featureIndexes.get(extraKey) : null)
    || null;
}

/**
 * Returns the election keys to withhold from this build (empty unless asked).
 * @param {ElectionEntry[]} entries
 * @param {Map<string, MapLayer>} layerBySource
 * @param {Map<string, FeatureIndex>} featureIndexes
 * @returns {Set<string>}
 */
function assertFeatureIndexesPresent(entries, layerBySource, featureIndexes) {
  /** @type {Map<string, string[]>} */
  let missing = new Map();
  for (const entry of entries) {
    const geography = resolveElectionGeography(entry);
    const layer = geography?.sourceMapId ? layerBySource.get(geography.sourceMapId) : null;
    if (!layer) continue; // no geography at all is a different, already-handled case
    if (featureIndexForLayer(featureIndexes, layer)) continue;
    if (!missing.has(layer.id)) missing.set(layer.id, []);
    // Set on the line before when it was not there.
    /** @type {string[]} */ (missing.get(layer.id)).push(electionKey(entry));
  }
  if (!missing.size) return new Set();

  // Layers already known to be missing an index are recorded in a committed baseline.
  // They still produce wrong output, but it is the output already deployed, so failing
  // the build on them would block every unrelated deploy over a pre-existing gap. New
  // ones fail. The baseline is version-controlled precisely so it cannot grow quietly:
  // adding to it is a visible diff, and shrinking it is the actual fix.
  const baseline = readBaselinedFeatureIndexGaps();
  const newlyMissing = new Map([...missing].filter(([layerId]) => !baseline.has(layerId)));
  const baselined = new Map([...missing].filter(([layerId]) => baseline.has(layerId)));

  if (baselined.size) {
    const n = [...baselined.values()].reduce((sum, list) => sum + list.length, 0);
    console.warn(`${baselined.size} geography layer(s) have no feature index (baselined), affecting ${n} election(s).`);
    console.warn(`Those elections will be written with matchedCount 0. See ${path.relative(ROOT, FEATURE_INDEX_BASELINE)}.`);
  }
  if (!newlyMissing.size) return new Set();

  missing = newlyMissing;
  const affected = [...missing.values()].reduce((sum, list) => sum + list.length, 0);
  const allowPartial = process.argv.includes('--allow-missing-feature-indexes');
  const log = allowPartial ? console.warn : console.error;

  log(`\n${missing.size} geography layer(s) have no feature index and are NOT baselined, affecting ${affected} election(s):`);
  for (const [layerId, keys] of [...missing].sort()) {
    log(`- ${layerId}  (${keys.length} election(s), e.g. ${keys.slice(0, 3).join(', ')})`);
  }
  log(`\nExpected at ${path.relative(ROOT, FEATURE_INDEX_DIR)}/<layer-id>.json.`);
  log('Build them with `npm run build:test:feature-indexes`, which needs the layer');
  log('sources present in render/source-cache/.');

  if (allowPartial) {
    // Deliberate partial build. The affected elections will be written with zero matched
    // constituencies, so the output is fine to inspect and must not be committed.
    log('\n--allow-missing-feature-indexes given: continuing. The elections listed above');
    log('will be written with matchedCount 0 and loadable false. DO NOT COMMIT THAT OUTPUT.\n');
    return new Set();
  }
  if (process.argv.includes('--withhold-unmappable')) {
    // Hold the election back rather than publish it empty. These are contests whose
    // results we have and whose geography we do not: the six Dail elections recovered
    // from the 1973-1997 gap are waiting on their constituency boundaries. Publishing
    // them with matchedCount 0 would put six elections on the site that draw nothing and
    // answer nothing, and refusing to build at all blocks every unrelated change to the
    // other 281. Withholding is the honest third option, and it is not silent: the keys
    // are listed above and the results stay in data/elections-source, so the day the
    // boundaries land the election appears with no further work.
    //
    // Only ever applies to NEWLY missing layers. A baselined gap keeps its current
    // behaviour, because that output is already deployed and withholding it would
    // silently remove live elections.
    log('\n--withhold-unmappable given: the elections listed above are held back from');
    log('this build. They will appear as soon as their feature index exists.\n');
    return new Set([...missing.values()].flat());
  }
  log('\nRefusing to write elections that would all report zero matched constituencies.');
  log('Pass --withhold-unmappable to hold them back and build the rest, or');
  log('--allow-missing-feature-indexes to build them empty for inspection.\n');
  process.exit(1);
}

/**
 * @param {MapLayer[]} layers
 * @returns {Map<string, FeatureIndex>}
 */
function loadFeatureIndexes(layers) {
  /** @type {Map<string, FeatureIndex>} */
  const indexes = new Map();
  for (const layer of layers) {
    const file = path.join(FEATURE_INDEX_DIR, `${layer.id}.json`);
    const aliasFile = layer.aliasOf ? path.join(FEATURE_INDEX_DIR, `${layer.aliasOf}-vector.json`) : null;
    const indexFile = existsSync(file) ? file : aliasFile && existsSync(aliasFile) ? aliasFile : null;
    if (!indexFile) continue;
    const index = readJson(indexFile);
    indexes.set(layer.id, index);
    if (layer.sourceMapId) indexes.set(layer.sourceMapId, index);
  }
  return indexes;
}

/** @type {Map<string, AnchorIndex>} */
const anchorCache = new Map();

/**
 * @param {MapLayer | null | undefined} layer
 * @param {FeatureIndex | null} featureIndex
 * @returns {Promise<AnchorIndex | null | undefined>}
 */
async function loadOrBuildAnchorIndex(layer, featureIndex) {
  if (!layer?.id) return null;
  if (anchorCache.has(layer.id)) return anchorCache.get(layer.id);
  const outputPath = path.join(OUT_ANCHOR_DIR, `${layer.id}.json`);
  const sourceFile = layer.sourceFile ? path.join(ROOT, layer.sourceFile) : null;
  if (existsSync(outputPath) && (!sourceFile || !existsSync(sourceFile))) {
    const persisted = readJson(outputPath);
    const anchorIndex = hydrateAnchorIndex(layer, persisted);
    anchorCache.set(layer.id, anchorIndex);
    return anchorIndex;
  }
  /** @type {AnchorItem[]} */
  const items = [];

  let generatedFromSourceGeometry = false;
  if (sourceFile && existsSync(sourceFile) && /\.fgb$/i.test(sourceFile)) {
    try {
      for await (const feature of lonLatFeatures(sourceFile)) {
        const props = feature.properties || {};
        // A layer with no labelProperty looks up 'undefined', which no feature has.
        const name = fixText(props[/** @type {string} */ (layer.labelProperty)] || props['NAME'] || props['Name'] || props['name'] || props['label_name'] || '').normalize('NFC');
        const anchor = geometryAnchor(feature.geometry);
        if (!anchor) continue;
        items.push({
          id: props[layer.promoteId || 'id'] ?? props['id'] ?? props['OBJECTID'] ?? null,
          name,
          aliases: name ? [name] : [],
          anchor,
          center: anchor.center,
          area: anchor.area
        });
      }
      // Anchors are lon/lat on the island of Ireland. A source whose coordinates are not
      // (an SRID-0 projected file) falls back to the feature index's centres, which are.
      const outside = items.filter((item) => !centreInIreland(item.center)).length;
      if (outside * 2 > items.length) {
        console.warn(`[test2 elections] ${layer.id}: ${outside} of ${items.length} source anchors are not lon/lat on the island of Ireland; using feature-index anchors`);
        items.length = 0;
      }
      generatedFromSourceGeometry = items.length > 0;
    } catch (error) {
      // What the reader and ogr2ogr throw are Errors.
      console.warn(`[test2 elections] Falling back to feature-index anchors for ${layer.id}: ${/** @type {Error} */ (error).message}`);
    }
  }

  if (!items.length) {
    for (const item of featureIndex?.items || []) {
      if (!Array.isArray(item.center)) continue;
      items.push({
        id: item.id ?? null,
        name: item.name || '',
        aliases: item.aliases || [],
        anchor: { center: item.center, method: 'feature-index-center', area: null },
        center: item.center,
        area: null
      });
    }
  }

  /** @type {Map<string, AnchorItem>} */
  const byName = new Map();
  for (const item of items) {
    for (const key of [item.name, ...(item.aliases || [])].flatMap((name) => nameKeys(name))) {
      if (key && !byName.has(key)) byName.set(key, item);
    }
  }

  /** @type {AnchorIndex} */
  const anchorIndex = {
    schemaVersion: 1,
    layerId: layer.id,
    sourceMapId: layer.sourceMapId || null,
    generatedFrom: layer.sourceFile || layer.featureIndexUrl || null,
    generatedFromSourceGeometry,
    url: `/render/metadata/election-anchors-test2/${layer.id}.json`,
    items,
    byName
  };
  writeJson(outputPath, {
    schemaVersion: anchorIndex.schemaVersion,
    layerId: anchorIndex.layerId,
    sourceMapId: anchorIndex.sourceMapId,
    generatedFrom: anchorIndex.generatedFrom,
    generatedFromSourceGeometry: anchorIndex.generatedFromSourceGeometry,
    items
  });
  anchorCache.set(layer.id, anchorIndex);
  return anchorIndex;
}

// The source's features in lon/lat. A FlatGeobuf in another CRS (dail-1998 is TM65 / Irish
// Grid, EPSG:29902) is read through ogr2ogr reprojected to EPSG:4326; before 11 Nov 2026 its
// metres went straight into the anchors, so the 1997 and 2002 Dail seat circles sat off the map.
/**
 * @param {string} sourceFile
 * @returns {AsyncGenerator<import('geojson').Feature>}
 */
async function* lonLatFeatures(sourceFile) {
  // Set by the header callback; typed so the callback's assignment is not narrowed away.
  let crs = /** @type {import('flatgeobuf/lib/mjs/crs-meta.js').CrsMeta | null} */ (null);
  const sourceBytes = new Uint8Array(readFileSync(sourceFile));
  const features = deserialize(sourceBytes, undefined, (header) => { crs = header?.crs || null; });
  const buffered = [];
  for await (const feature of features) {
    if (!buffered.length && crs && crs.code && Number(crs.code) !== 4326) break;
    buffered.push(feature);
  }
  if (!(crs && crs.code && Number(crs.code) !== 4326)) {
    yield* buffered;
    return;
  }
  const result = spawnSync('ogr2ogr', ['-f', 'GeoJSONSeq', '-t_srs', 'EPSG:4326', '/vsistdout/', sourceFile], {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 1024
  });
  if (result.status !== 0) throw new Error(`ogr2ogr could not reproject ${sourceFile} from ${crs.org || 'EPSG'}:${crs.code}: ${result.error?.message || result.stderr || 'failed'}`);
  for (const line of result.stdout.split(/\r?\n/)) {
    const text = line.replace(/^\x1e/, '').trim();
    if (text) yield JSON.parse(text);
  }
}

/**
 * @param {MapLayer} layer
 * @param {Partial<Omit<AnchorIndex, 'byName' | 'url'>> | null} persisted
 * @returns {AnchorIndex}
 */
function hydrateAnchorIndex(layer, persisted) {
  const items = Array.isArray(persisted?.items) ? persisted.items : [];
  /** @type {Map<string, AnchorItem>} */
  const byName = new Map();
  for (const item of items) {
    for (const key of [item.name, ...(item.aliases || [])].flatMap((name) => nameKeys(name))) {
      if (key && !byName.has(key)) byName.set(key, item);
    }
  }
  return {
    schemaVersion: persisted?.schemaVersion || 1,
    layerId: persisted?.layerId || layer.id,
    sourceMapId: persisted?.sourceMapId || layer.sourceMapId || null,
    generatedFrom: persisted?.generatedFrom || layer.sourceFile || layer.featureIndexUrl || null,
    generatedFromSourceGeometry: Boolean(persisted?.generatedFromSourceGeometry),
    url: `/render/metadata/election-anchors-test2/${layer.id}.json`,
    items,
    byName
  };
}

/**
 * @param {AnchorIndex | null | undefined} anchorIndex
 * @param {{ name?: string, aliases?: string[] } | null} match
 * @param {{ matchName?: unknown, constituency?: unknown } | null | undefined} result
 * @returns {Anchor | null}
 */
function findAnchorForMatch(anchorIndex, match, result) {
  if (!anchorIndex) return null;
  for (const value of [match?.name, ...(match?.aliases || []), result?.matchName, result?.constituency]) {
    for (const key of nameKeys(value)) {
      const hit = anchorIndex.byName.get(key);
      if (hit?.anchor?.center) return hit.anchor;
    }
  }
  return null;
}

/**
 * @param {ElectionEntry} entry
 * @param {unknown} constituency
 */
function isSyntheticNonGeographicResult(entry, constituency) {
  const name = normalizeName(constituency);
  if (!name) return false;
  if (entry?.body === 'Northern Ireland Forum for Political Dialogue' && name === 'northern ireland') return true;
  return /\buniversity\b|\buniveristy\b|\btrinity college\b/.test(name);
}

/**
 * @param {AnchorIndex | null | undefined} anchorIndex
 * @param {MapLayer | null | undefined} layer
 * @param {string | undefined} name
 * @param {{ count: number }} [state]
 * @returns {SyntheticRegion | null}
 */
function syntheticNonGeographicMatch(anchorIndex, layer, name, state = { count: 0 }) {
  const bounds = unionAnchorBounds(anchorIndex?.items || []) || layerBounds(layer?.bounds);
  if (!bounds) return null;
  const anchor = northEastSyntheticAnchor(anchorIndex?.items || [], bounds, state.count || 0);
  state.count = (state.count || 0) + 1;
  const center = anchor?.center || boundsCenter(bounds);
  const area = (bounds.east - bounds.west) * (bounds.north - bounds.south);
  const label = syntheticNonGeographicLabel(name);
  return {
    id: `synthetic:non-geographic:${normalizeName(name).replace(/\s+/g, '-')}`,
    name: label,
    aliases: unique([name, label]),
    syntheticRegion: normalizeName(name),
    syntheticNonGeographic: true,
    anchor: {
      center,
      bounds: anchor?.bounds || pointBounds(center) || bounds,
      method: 'synthetic-northeast-non-geographic',
      area: Math.abs(area)
    }
  };
}

/** @param {unknown} name */
function syntheticNonGeographicLabel(name) {
  const normalized = normalizeName(name);
  if (normalized === 'northern ireland') return 'Regional List';
  return fixText(name || '').trim() || 'Non-geographical constituency';
}

/**
 * @param {AnchorItem[]} items
 * @param {Bounds} unionBounds
 * @param {number} [index]
 */
function northEastSyntheticAnchor(items = [], unionBounds, index = 0) {
  const bounds = normalizeBounds(unionBounds);
  if (!bounds) return null;
  const width = Math.max(0.01, bounds.east - bounds.west);
  const height = Math.max(0.01, bounds.north - bounds.south);
  const padLng = width * 0.035;
  const padLat = height * 0.04;
  const stepLat = height * 0.055;
  const stepLng = width * 0.02;
  const neFeature = northEastAnchorItem(items, bounds);
  const featureBounds = normalizeBounds(neFeature?.anchor?.bounds || neFeature?.bounds) || bounds;
  const lng = clamp(featureBounds.east - padLng - (index % 2) * stepLng, bounds.west + padLng, bounds.east - padLng);
  const lat = clamp(featureBounds.north - padLat - Math.floor(index / 2) * stepLat, bounds.south + padLat, bounds.north - padLat);
  const center = [round(lng, 6), round(lat, 6)];
  return {
    center,
    bounds: pointBounds(center)
  };
}

/**
 * @param {AnchorItem[]} items
 * @param {Bounds} bounds
 */
function northEastAnchorItem(items = [], bounds) {
  const normalizedBounds = normalizeBounds(bounds);
  if (!normalizedBounds) return null;
  /** @type {{ item: AnchorItem, bounds: Bounds, score: number } | null} */
  let best = null;
  for (const item of items || []) {
    const itemBounds = normalizeBounds(item?.anchor?.bounds || item?.bounds);
    if (!itemBounds) continue;
    const score = Math.hypot(
      itemBounds.east - normalizedBounds.east,
      itemBounds.north - normalizedBounds.north
    );
    if (!best || score < best.score || (score === best.score && itemBounds.east > best.bounds.east)) {
      best = { item, bounds: itemBounds, score };
    }
  }
  return best?.item || null;
}

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** @param {AnchorItem[]} [items] */
function unionAnchorBounds(items = []) {
  /** @type {Bounds | null} */
  let union = null;
  for (const item of items) {
    const bounds = item?.anchor?.bounds || item?.bounds || null;
    union = mergeBounds(union, bounds);
  }
  return union;
}

/** @param {unknown} bounds */
function layerBounds(bounds) {
  if (!Array.isArray(bounds) || !Array.isArray(bounds[0]) || !Array.isArray(bounds[1])) return null;
  const [[south, west], [north, east]] = bounds;
  return normalizeBounds({ west, south, east, north });
}

/**
 * @param {import('geojson').Geometry | null} geometry
 * @returns {Anchor | null}
 */
function geometryAnchor(geometry) {
  if (!geometry) return null;
  if (geometry.type === 'Point') {
    const bounds = pointBounds(geometry.coordinates);
    return { center: geometry.coordinates, bounds, method: 'point', area: null };
  }
  if (geometry.type === 'MultiPoint' && Array.isArray(geometry.coordinates?.[0])) {
    const bounds = coordinateBounds(geometry.coordinates)?.bounds || pointBounds(geometry.coordinates[0]);
    return { center: geometry.coordinates[0], bounds, method: 'multipoint-first', area: null };
  }
  /** @type {Array<number[][] | undefined>} */
  const rings = [];
  if (geometry.type === 'Polygon') rings.push(geometry.coordinates?.[0]);
  if (geometry.type === 'MultiPolygon') {
    for (const polygon of geometry.coordinates || []) rings.push(polygon?.[0]);
  }
  /** @type {ReturnType<typeof ringStats>} */
  let best = null;
  for (const ring of rings) {
    const stats = ringStats(ring);
    if (!stats) continue;
    if (!best || stats.area > best.area) best = stats;
  }
  if (best) return { center: best.center, bounds: best.bounds, method: 'largest-ring-bounds-center', area: best.area };
  // A GeometryCollection has no coordinates, and flatCoordinates finds none in undefined.
  const bbox = coordinateBounds(flatCoordinates(/** @type {{ coordinates?: unknown }} */ (geometry).coordinates));
  return bbox ? { center: bbox.center, bounds: bbox.bounds, method: 'geometry-bounds-center', area: null } : null;
}

/** @param {number[][] | undefined} ring */
function ringStats(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return null;
  let area = 0;
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [lng1, lat1] = /** @type {[number, number]} */ (/** @type {number[]} */ (ring[j]));
    const [lng2, lat2] = /** @type {[number, number]} */ (/** @type {number[]} */ (ring[i]));
    area += (lng1 + lng2) * (lat1 - lat2);
    minLng = Math.min(minLng, lng2);
    maxLng = Math.max(maxLng, lng2);
    minLat = Math.min(minLat, lat2);
    maxLat = Math.max(maxLat, lat2);
  }
  return {
    area: Math.abs(area) * 0.5,
    center: [round((minLng + maxLng) / 2, 6), round((minLat + maxLat) / 2, 6)],
    bounds: normalizeBounds({ west: minLng, south: minLat, east: maxLng, north: maxLat })
  };
}

/**
 * @param {unknown} value
 * @param {number[][]} [out]
 * @returns {number[][]}
 */
function flatCoordinates(value, out = []) {
  if (!Array.isArray(value)) return out;
  if (typeof value[0] === 'number' && typeof value[1] === 'number') {
    out.push(value);
    return out;
  }
  value.forEach((child) => flatCoordinates(child, out));
  return out;
}

/** @param {number[][]} coords */
function coordinateBounds(coords) {
  if (!coords.length) return null;
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of /** @type {Array<[number, number]>} */ (coords)) {
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }
  const bounds = normalizeBounds({ west: minLng, south: minLat, east: maxLng, north: maxLat });
  return { center: boundsCenter(bounds), bounds };
}

/** @param {ArrayLike<unknown> | null | undefined} point */
function pointBounds(point) {
  const lng = Number(point?.[0]);
  const lat = Number(point?.[1]);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  return normalizeBounds({ west: lng, south: lat, east: lng, north: lat });
}

/**
 * @param {{ west?: unknown, south?: unknown, east?: unknown, north?: unknown } | null | undefined} bounds
 * @returns {Bounds | null}
 */
function normalizeBounds(bounds) {
  const west = Number(bounds?.west);
  const south = Number(bounds?.south);
  const east = Number(bounds?.east);
  const north = Number(bounds?.north);
  if (![west, south, east, north].every(Number.isFinite)) return null;
  return {
    west: round(Math.min(west, east), 6),
    south: round(Math.min(south, north), 6),
    east: round(Math.max(west, east), 6),
    north: round(Math.max(south, north), 6)
  };
}

/**
 * @param {Bounds | null} a
 * @param {{ west?: unknown, south?: unknown, east?: unknown, north?: unknown } | null | undefined} b
 */
function mergeBounds(a, b) {
  const right = normalizeBounds(b);
  if (!right) return a ? normalizeBounds(a) : null;
  const left = normalizeBounds(a);
  if (!left) return right;
  return normalizeBounds({
    west: Math.min(left.west, right.west),
    south: Math.min(left.south, right.south),
    east: Math.max(left.east, right.east),
    north: Math.max(left.north, right.north)
  });
}

/** @param {Bounds | null} bounds */
function boundsCenter(bounds) {
  const normalized = normalizeBounds(bounds);
  return normalized
    ? [round((normalized.west + normalized.east) / 2, 6), round((normalized.south + normalized.north) / 2, 6)]
    : null;
}

// A geography with featureNamePrefix uses only the features whose name carries the prefix and
// also matches them without it: Belfast's 1920 council areas are the "BELFAST ..." divisions
// of the 1918 parliamentary map, and no other division of that map may take a council result.
/**
 * @param {FeatureItem[]} items
 * @param {Geography | null} geography
 * @returns {FeatureItem[]}
 */
function scopeFeatureItems(items, geography) {
  const prefix = String(geography?.featureNamePrefix || '');
  if (!prefix) return items;
  const lower = prefix.toLowerCase();
  return items
    .filter((item) => String(item?.name || '').toLowerCase().startsWith(lower))
    .map((item) => {
      const stripped = String(item.name).slice(prefix.length).trim();
      return { ...item, aliases: unique([...(item.aliases || []), stripped].filter(Boolean)) };
    });
}

/**
 * @param {FeatureIndex | null} index
 * @param {string | null | undefined} sourceMapId
 * @param {Geography | null} [geography]
 * @returns {FeatureLookup}
 */
function buildFeatureLookup(index, sourceMapId, geography = null) {
  /** @type {FeatureLookup} */
  const byName = new Map();
  // A layer with no sourceMapId looks up undefined, which has no aliases.
  const sourceAliases = SOURCE_NAME_ALIASES.get(/** @type {string} */ (sourceMapId)) || new Map();
  const scopedItems = scopeFeatureItems(index?.items || [], geography);
  for (const item of scopedItems) {
    /** @type {string[]} */
    const explicitAliases = [];
    for (const name of [item.name, ...(item.aliases || [])]) {
      const alias = sourceAliases.get(name);
      if (Array.isArray(alias)) explicitAliases.push(...alias);
      else if (alias) explicitAliases.push(alias);
      // The pre-1922 layers abbreviate ("Down N", "Tyrone NE") where Wikipedia's by-election
      // records write the name out ("North Down") and call a borough a borough ("Galway
      // Borough" for the layer's "Galway City").
      if (sourceMapId === 'pc-1885-ireland' || sourceMapId === 'pc-1918-ireland') {
        /** @type {Record<string, string>} */
        const COMPASS = { N: 'North', S: 'South', E: 'East', W: 'West', NE: 'North East', NW: 'North West', SE: 'South East', Mid: 'Mid' };
        const m = String(name || '').match(/^(.+?) (N|S|E|W|NE|NW|SE|Mid)$/);
        if (m) explicitAliases.push(`${COMPASS[/** @type {string} */ (m[2])]} ${m[1]}`);
        const city = String(name || '').match(/^(.+) City$/i);
        if (city) explicitAliases.push(`${city[1]} Borough`);
      }
    }
    // The Republic's local electoral area files decorate their names: the 2014 set carries
    // each area's seat count ("WEXFORD (10)") and the 2019 set an LEA code ("WEXFORD LEA-7").
    // For those layers only, the name is also matched without the decoration.
    const roiLea = String(sourceMapId || '').startsWith('roi-lea');
    // Their aliases are not other names for the area: they are its county (and, in 2008, its
    // number). Taken as names, the first Cavan area in the file matched a result for the
    // Cavan LEA and the first Roscommon one, Athlone, a result for Roscommon. The county
    // only qualifies the name, so the two Athlones can be told apart: "Athlone Westmeath".
    const counties = roiLea
      ? (item.aliases || []).filter((alias) => alias && alias !== item.name && !/^\d+$/.test(alias))
      : [];
    const ownNames = roiLea ? [item.name] : [item.name, ...(item.aliases || [])];
    const undecorated = roiLea
      ? ownNames.map((name) => String(name || '').replace(LEA_SEAT_SUFFIX, '').replace(LEA_CODE_SUFFIX, '').trim())
        .filter((name) => name && !ownNames.includes(name))
      : [];
    const names = unique([...ownNames, ...explicitAliases, ...undecorated]);
    for (const name of names) {
      for (const key of nameKeys(name)) {
        if (!byName.has(key)) byName.set(key, item);
      }
    }
    for (const county of counties) {
      for (const name of unique([...undecorated, ...explicitAliases, item.name])) {
        for (const key of nameKeys(`${name} ${county}`)) {
          if (!byName.has(key)) byName.set(key, item);
        }
      }
    }
    for (const alias of explicitAliases) {
      for (const key of nameKeys(alias)) {
        byName.set(key, item);
      }
    }
  }
  // Every feature, including any that lost all its keys to an earlier one, for pinned matches.
  byName.items = scopedItems;
  return byName;
}

/**
 * @param {FeatureLookup} lookup
 * @param {unknown} name
 * @param {ElectionEntry | null} [entry]
 */
function matchFeature(lookup, name, entry = null) {
  for (const key of matchNameKeys(name, entry)) {
    if (lookup.has(key)) return lookup.get(key);
  }
  return null;
}

/**
 * @param {FeatureIndex | null} index
 * @returns {FeatureItem | null}
 */
function firstFeature(index) {
  return index?.items?.[0] || null;
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function nameKeys(value) {
  const normalized = normalizeName(value);
  const alias = NAME_ALIASES.get(normalized);
  return unique([
    normalized,
    alias ? normalizeName(alias) : null,
    normalized.replace(/\bthe\b/g, ''),
    normalized.replace(/\band\b/g, ''),
    normalized.replace(/\bcouncil\b/g, ''),
    normalized.replace(/\bdistrict council\b/g, ''),
    normalized.replace(/\bborough council\b/g, ''),
    normalized.replace(/\bcity council\b/g, ''),
    normalized.replace(/\bcity and district council\b/g, ''),
    normalized.replace(/\bcity and county council\b/g, ''),
    normalized.replace(/\bcounty council\b/g, ''),
    normalized.replace(/\bcounty\b/g, ''),
    normalized.replace(/\bcity\b/g, ''),
    normalized.replace(/\bnorth west\b/g, 'northwest'),
    normalized.replace(/\bsouth west\b/g, 'southwest'),
    normalized.replace(/\bnorth east\b/g, 'northeast'),
    normalized.replace(/\bsouth east\b/g, 'southeast'),
    expandCompassTokens(normalized),
    // Word order is not stable between results and boundary files: the 1961 election
    // reports "Cork Mid" and "Donegal North East" where dail-1961 has "Mid Cork" and
    // "North East Donegal". Every other variant above preserves order, so 57
    // constituencies across dail-1947/1961/1969 failed to match names that were in
    // the layer all along. The key is prefixed so it can only match another
    // sorted-token key, never a positional one.
    sortedTokenKey(normalized)
  ].map(compactNameKey).filter(Boolean));
}

/** @param {string} normalized */
function sortedTokenKey(normalized) {
  const tokens = String(normalized || '')
    .split(/\s+/)
    .filter((token) => token && !['the', 'and', 'county', 'city', 'borough', 'constituency'].includes(token))
    .sort();
  if (tokens.length < 2) return null;
  return `sorted:${tokens.join(' ')}`;
}

/** @param {unknown} value */
function compactNameKey(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

/**
 * @param {unknown} value
 * @param {ElectionEntry | null} [entry]
 */
function matchNameKeys(value, entry = null) {
  const candidates = candidateMatchNames(value, entry);
  return unique(candidates.flatMap((candidate) => nameKeys(candidate)));
}

/**
 * @param {unknown} value
 * @param {ElectionEntry | null} [entry]
 * @returns {string[]}
 */
function candidateMatchNames(value, entry = null) {
  const raw = fixText(value || '').trim();
  // An RoI local area name two councils share carries its council ("Athlone (Westmeath)"),
  // and normalizeName() deletes parentheses. Tried first, the council-qualified form reaches
  // the feature qualified by the same county before the bare name reaches either.
  const councilQualified = entry?.bodySlug === 'ireland-local' && /\([^)]+\)\s*$/.test(raw)
    ? raw.replace(/\s*\(([^)]+)\)\s*$/, ' $1')
    : null;
  const candidates = new Set(councilQualified ? [councilQualified, raw] : [raw]);
  const normalized = normalizeName(raw);
  if (!raw) return [];

  const strippedLocalCode = raw.replace(/^lg\d{2}-[A-Za-z]{3}-/i, '').trim();
  if (strippedLocalCode && strippedLocalCode !== raw) candidates.add(strippedLocalCode);
  if (strippedLocalCode) {
    candidates.add(strippedLocalCode.replace(/\bcorrected\b/ig, '').trim());
    candidates.add(`The ${strippedLocalCode}`);
  }

  const body = entry?.body || '';
  if (entry?.bodyGroup === 'local-government' && body) {
    candidates.add(`${body} ${strippedLocalCode || raw}`);
    const bodyPrefix = new RegExp(`^${escapeRegExp(body)}\\s+`, 'i');
    if (bodyPrefix.test(strippedLocalCode || raw)) candidates.add((strippedLocalCode || raw).replace(bodyPrefix, '').trim());
  }
  const bodyCode = LOCAL_GOVERNMENT_CODE_PREFIXES.get(body);
  const codedArea = raw.match(/^lg\d{2}-([A-Za-z]{3})-Area-([A-Z])$/i);
  if (codedArea && bodyCode && /** @type {string} */ (codedArea[1]).toLowerCase() === bodyCode.toLowerCase()) {
    candidates.add(`${body} Area ${/** @type {string} */ (codedArea[2]).toUpperCase()}`);
  }

  const councilArea = raw.match(/^(.+?)\s+Area\s+([A-Z])$/i);
  if (councilArea) {
    candidates.add(`${councilArea[1]} Area ${/** @type {string} */ (councilArea[2]).toUpperCase()}`);
    if (/^Derry$/i.test(/** @type {string} */ (councilArea[1]))) candidates.add(`Londonderry Area ${/** @type {string} */ (councilArea[2]).toUpperCase()}`);
  }

  if (/^derry\b/i.test(raw)) candidates.add(raw.replace(/^Derry\b/i, 'Londonderry'));
  if (/^londonderry\b/i.test(raw)) candidates.add(raw.replace(/^Londonderry\b/i, 'Derry'));
  if (/\bcorrected\b/i.test(raw)) {
    const corrected = raw.replace(/[-\s]*corrected\b/ig, '').trim();
    candidates.add(corrected);
    if (entry?.bodyGroup === 'local-government' && body) candidates.add(`${body} ${corrected}`);
  }
  if (/\bcounty borough\b/.test(normalized)) candidates.add(raw.replace(/\bCounty Borough\b/ig, 'City'));

  return [...candidates].filter(Boolean);
}

/** @param {unknown} value */
function expandCompassTokens(value) {
  /** @type {Record<string, string>} */
  const compassMap = {
    n: 'north',
    s: 'south',
    e: 'east',
    w: 'west',
    ne: 'north east',
    nw: 'north west',
    se: 'south east',
    sw: 'south west'
  };
  return normalizeName(value).replace(/\b(ne|nw|se|sw|n|s|e|w)\b/g, (match) => compassMap[match] || match);
}

/** @param {unknown} value */
function escapeRegExp(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * What a contest file says about the contest beyond its figures -- the cause of a by-election,
 * the day polling began where it differs from the election's date, the outcome of a petition,
 * an estimated electorate, the right of election -- for the result panel. The 1801-1832 files
 * carry these from Walker and the History of Parliament; until now none of it left the file.
 * @param {RawResult | null | undefined} raw
 * @returns {Array<{ label: string, text: string }>}
 */
function contestNotes(raw) {
  if (!raw || typeof raw !== 'object') return [];
  const day = (/** @type {unknown} */ iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    return m ? `${Number(m[3])} ${MONTH_NAMES[Number(m[2]) - 1]} ${m[1]}` : String(iso || '');
  };
  // The filter keeps the pairs whose text is a non-empty string.
  return /** @type {Array<[string, string]>} */ ([
    ['Cause', raw.cause],
    // Walker's dates are dates of return from 1818 (before that, the day polling began).
    [raw.pollDateKind === 'return' ? 'Date of return' : 'Polling began', raw.pollDate ? day(raw.pollDate) : null],
    // A seat's own date in an 1832-1880 general election (Walker overlay): date of return, or polling day.
    [raw.dateNote?.label || 'Date', raw.dateNote ? `${day(raw.dateNote.date)} (Walker, p. ${raw.dateNote.page})` : null],
    ['Note', raw.note && raw.note !== 'Returned unopposed.' ? raw.note : null],
    ['Electorate', raw.electorateNote
      || (raw.electorateSource && Number(raw.Constituency?.countInfo?.['Total_Electorate'])
        // The test above read a number from this countInfo.
        ? `${Number(/** @type {{ countInfo: SourceRow }} */ (raw.Constituency).countInfo['Total_Electorate']).toLocaleString('en-GB')}: ${raw.electorateSource.replace(/,\s*(\d{4})/, ' in $1')}`
        : null)],
    ['Right of election', raw.franchise],
    // What the contest's area was, where the map draws it from another layer (Belfast 1920).
    ['Boundaries', raw.boundaryNote],
    ['Corrected', raw.correctionNote],
    ['Source note', raw.sourceNote],
    // Where a contest's count-by-count figures come from (the Irish local elections' results books).
    ['Counts', raw.countSourceNote],
  ].filter(([, text]) => typeof text === 'string' && text.trim()))
    .map(([label, text]) => ({ label, text: text.trim() }));
}

/**
 * @param {string} dateDir
 * @param {string} constituency
 * @returns {string | null}
 */
function findResultFile(dateDir, constituency) {
  if (!existsSync(dateDir)) return null;
  // A bracket the file name spells out first ("East Central Ward (Alderman)"): the
  // bracket-dropped file beside it can be the same ward's councillor list (bracketedResultFile).
  const bracketed = bracketedResultFile(dateDir, fixText(constituency));
  if (bracketed) return bracketed;
  const direct = path.join(dateDir, `${slugify(constituency)}.json`);
  if (existsSync(direct)) return direct;
  // "Portadown (councillors)", "Lurgan (aldermen)": the list filed under its seat type. Without
  // this the 23 Lurgan and Portadown results of 1947-67 were built with no candidates.
  const bySeatType = seatTypeResultFile(dateDir, constituency);
  if (bySeatType) return bySeatType;
  // Two more spellings of the file name before any fuzzy match. With the bracket kept:
  // normalizeName drops "(Roscommon)", so both Athlones and all three "County Cork (...
  // Division)" counting areas looked for one file that does not exist. And with accented
  // letters dropped rather than decomposed, as the importer that wrote dn-laoghaire.json did.
  const plain = (/** @type {string} */ s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  for (const name of [
    fixText(constituency).normalize('NFKD').replace(/[̀-ͯ]/g, ''),
    fixText(constituency).replace(/[^\x00-\x7f]/g, '')
  ]) {
    const candidate = path.join(dateDir, `${plain(name)}.json`);
    if (existsSync(candidate)) return candidate;
  }
  const files = readdirSync(dateDir).filter((name) => name.endsWith('.json') && name !== '_index.json');
  const target = normalizeName(constituency);
  for (const file of files) {
    const base = file.replace(/\.json$/, '');
    if (normalizeName(base) === target || nameKeys(base).includes(target)) return path.join(dateDir, file);
  }
  // "King's County" is filed as king-s-county.json (the apostrophe became a hyphen) but
  // slugifies to kings-county: without this every King's and Queen's County contest built
  // with no candidates. Compared with spaces and hyphens ignored, as a last resort.
  const squashed = target.replace(/[\s-]+/g, '');
  for (const file of files) {
    if (normalizeName(file.replace(/\.json$/, '')).replace(/[\s-]+/g, '') === squashed) return path.join(dateDir, file);
  }
  return null;
}

/**
 * @param {{ aliases?: DailCandidateAlias[] }} data
 * @returns {Map<string, IndexedDailCandidateAlias[]>}
 */
function buildDailApprovedCandidateAliasIndex(data) {
  /** @type {Map<string, IndexedDailCandidateAlias[]>} */
  const byElectionDate = new Map();
  for (const alias of Array.isArray(data?.aliases) ? data.aliases : []) {
    const electionDate = alias.electionDate || String(alias.electionId || '').split('__').at(1);
    if (!electionDate) continue;
    if (!byElectionDate.has(electionDate)) byElectionDate.set(electionDate, []);
    // Set on the line before when it was not there.
    /** @type {IndexedDailCandidateAlias[]} */ (byElectionDate.get(electionDate)).push({
      ...alias,
      sourceNameKeys: new Set(nameKeys(alias.sourceCandidateName || '')),
      canonicalNameKeys: new Set(nameKeys(alias.canonicalCandidateName || '')),
      constituencyKeys: new Set([
        ...nameKeys(alias.sourceConstituency || ''),
        ...nameKeys(alias.canonicalConstituency || ''),
        ...nameKeys(alias.canonicalConstituencyId || '')
      ].filter(Boolean))
    });
  }
  return byElectionDate;
}

/**
 * @param {string | null} entryDate
 * @param {OfficialDailRecord} official
 * @param {ScraperCandidate} candidate
 * @param {Map<string, OfficialDailCandidate>} byCandidateId
 * @param {Map<string, OfficialDailCandidate>} byName
 * @returns {OfficialDailCandidate | null}
 */
function approvedDailOfficialCandidateFor(entryDate, official, candidate, byCandidateId, byName) {
  // A null date looks up no aliases.
  const aliases = dailApprovedCandidateAliasIndex.get(/** @type {string} */ (entryDate)) || [];
  if (!aliases.length) return null;
  const candidateNameKeys = new Set(nameKeys(candidate?.name || candidate?.candidateName || ''));
  const constituencyKeys = new Set([
    ...nameKeys(official?.constituency || ''),
    ...nameKeys(official?.constituencyId || '')
  ].filter(Boolean));
  for (const alias of aliases) {
    if (!setIntersects(alias.constituencyKeys, constituencyKeys)) continue;
    if (!setIntersects(alias.sourceNameKeys, candidateNameKeys) && !setIntersects(alias.canonicalNameKeys, candidateNameKeys)) continue;
    const byId = alias.canonicalCandidateId !== undefined && alias.canonicalCandidateId !== null
      ? byCandidateId.get(String(alias.canonicalCandidateId))
      : null;
    if (byId) return byId;
    for (const key of alias.canonicalNameKeys) {
      const byCanonicalName = byName.get(key);
      if (byCanonicalName) return byCanonicalName;
    }
  }
  return null;
}

/**
 * @param {Set<string>} a
 * @param {Set<string>} b
 */
function setIntersects(a, b) {
  if (!a?.size || !b?.size) return false;
  for (const value of a) {
    if (b.has(value)) return true;
  }
  return false;
}

/**
 * @param {ElectionEntry} entry
 * @param {RawResult} rawResult
 * @param {string} [fallbackConstituency]
 * @returns {OfficialDailRecord | null}
 */
function officialDailRecordFor(entry, rawResult, fallbackConstituency = '') {
  if (entry?.bodySlug !== 'dail-eireann') return null;
  const election = dailOfficialResults?.elections?.[entry.date];
  if (!election?.constituencies) return null;
  const candidates = [
    fallbackConstituency,
    rawResult?.constituency,
    rawResult?.Constituency?.countInfo?.['Constituency_Name'],
    rawResult?.meta?.['Constituency_Name']
  ].filter(Boolean);
  const datedAliases = OFFICIAL_DAIL_NAME_ALIASES.get(entry.date) || new Map();
  for (const name of candidates) {
    const aliasKey = datedAliases.get(normalizeName(name));
    if (aliasKey && election.constituencies[aliasKey]) return election.constituencies[aliasKey];
  }
  for (const name of candidates) {
    const direct = election.constituencies[slugify(name)];
    if (direct) return direct;
  }
  const targetKeys = new Set(candidates.flatMap((name) => nameKeys(name)));
  for (const record of Object.values(election.constituencies)) {
    if (nameKeys(record?.constituency).some((key) => targetKeys.has(key))) return record;
  }
  return null;
}

/**
 * @param {ElectionEntry} entry
 * @param {RawResult | null} rawResult
 * @param {string} [fallbackConstituency]
 * @returns {RawResult | null}
 */
function enrichDailResultWithOfficialData(entry, rawResult, fallbackConstituency = '') {
  if (!rawResult || entry?.bodySlug !== 'dail-eireann') return rawResult;
  const official = officialDailRecordFor(entry, rawResult, fallbackConstituency);
  if (!official) return rawResult;
  const officialDail = compactObject({
    constituencyId: official.constituencyId,
    constituencyNumber: official.constituencyNumber,
    constituencyIrish: official.constituencyIrish,
    sourceFiles: official.sourceFiles || [],
    electorate: official.electorate,
    totalPoll: official.totalPoll,
    spoiled: official.spoiled,
    validPoll: official.validPoll,
    turnoutPct: official.turnoutPct,
    seats: official.seats,
    quota: official.quota,
    countCount: official.countCount,
    candidateCount: official.candidateCount
  });
  const meta = compactObject({
    ...(rawResult.meta || {}),
    Constituency_Number: official.constituencyNumber || rawResult.meta?.['Constituency_Number'],
    Total_Electorate: official.electorate ?? rawResult.meta?.['Total_Electorate'],
    Total_Poll: official.totalPoll ?? rawResult.meta?.['Total_Poll'],
    Spoiled: official.spoiled ?? rawResult.meta?.['Spoiled'],
    Valid_Poll: official.validPoll ?? rawResult.meta?.['Valid_Poll'],
    Turnout_Pct: official.turnoutPct ?? rawResult.meta?.['Turnout_Pct'],
    Number_Of_Seats: official.seats ?? rawResult.meta?.['Number_Of_Seats'],
    Quota: official.quota ?? rawResult.meta?.['Quota']
  });
  return {
    ...rawResult,
    meta,
    officialDail,
    constituencyId: official.constituencyId || rawResult['constituencyId'] || null,
    constituencyNumber: official.constituencyNumber || rawResult['constituencyNumber'] || null,
    electorate: official.electorate ?? rawResult['electorate'] ?? null,
    totalPoll: official.totalPoll ?? rawResult['totalPoll'] ?? null,
    spoiled: official.spoiled ?? rawResult['spoiled'] ?? null,
    validPoll: official.validPoll ?? rawResult['validPoll'] ?? null,
    turnoutPct: official.turnoutPct ?? rawResult['turnoutPct'] ?? null,
    candidates: mergeOfficialDailCandidates(rawResult.candidates || [], official, entry.date)
  };
}

/**
 * @param {ScraperCandidate[]} candidates
 * @param {OfficialDailRecord} official
 * @param {string | null} [entryDate]
 * @returns {ScraperCandidate[]}
 */
function mergeOfficialDailCandidates(candidates, official, entryDate = null) {
  if (!Array.isArray(candidates) || !official?.candidates) return candidates;
  /** @type {Map<string, OfficialDailCandidate>} */
  const byName = new Map();
  /** @type {Map<string, OfficialDailCandidate>} */
  const byNameParty = new Map();
  /** @type {Map<string, OfficialDailCandidate>} */
  const byCandidateId = new Map();
  /** @type {Map<number | null, OfficialDailCandidate[]>} */
  const byFirstPref = new Map();
  for (const candidate of Object.values(official.candidates)) {
    if (candidate?.candidateId !== undefined && candidate?.candidateId !== null) byCandidateId.set(String(candidate.candidateId), candidate);
    const nameKey = normalizeName(candidate?.name || '');
    if (nameKey && !byName.has(nameKey)) byName.set(nameKey, candidate);
    const namePartyKey = `${nameKey}|${normalizeName(candidate?.party || '')}`;
    if (nameKey && !byNameParty.has(namePartyKey)) byNameParty.set(namePartyKey, candidate);
    const firstPref = parseNumber(candidate?.firstPref);
    if (firstPref !== null) {
      if (!byFirstPref.has(firstPref)) byFirstPref.set(firstPref, []);
      // Set on the line before when it was not there.
      /** @type {OfficialDailCandidate[]} */ (byFirstPref.get(firstPref)).push(candidate);
    }
  }
  return candidates.map((candidate) => {
    const nameKey = normalizeName(candidate?.name || candidate?.candidateName || '');
    const partyKey = normalizeName(candidate?.party || candidate?.Party || '');
    const firstPref = parseNumber(candidate?.first_pref ?? candidate?.firstPrefs ?? candidate?.counts?.[0]);
    const officialCandidate = approvedDailOfficialCandidateFor(entryDate, official, candidate, byCandidateId, byName)
      || byNameParty.get(`${nameKey}|${partyKey}`)
      || byName.get(nameKey)
      // The test before found exactly one.
      || ((byFirstPref.get(firstPref) || []).length === 1 ? /** @type {OfficialDailCandidate[]} */ (byFirstPref.get(firstPref))[0] : null);
    if (!officialCandidate) return candidate;
    // The candidate with the official fields, less its empty ones.
    return /** @type {ScraperCandidate} */ (compactObject({
      ...candidate,
      gender: candidate.gender || officialCandidate.gender,
      dailAbbreviation: candidate['dailAbbreviation'] || officialCandidate.dailAbbreviation,
      partyAbbreviation: candidate['partyAbbreviation'] || officialCandidate.dailAbbreviation,
      officialCandidateId: candidate['officialCandidateId'] || officialCandidate.candidateId,
      officialStatus: candidate['officialStatus'] || officialCandidate.officialStatus,
      party: candidate.party || officialCandidate.party
    }));
  });
}

/**
 * A count sidecar (data/elections/dail-wikipedia-counts, president-counts, roi-local-counts, europe-counts):
 * every candidate's running total at each count.
 * @typedef {{ id?: unknown, name?: string, party?: string, counts?: unknown[], electedAt?: unknown, lastCount?: unknown }} SidecarCandidate
 * @typedef {{
 *   candidates: SidecarCandidate[],
 *   numCounts?: unknown,
 *   note?: string,
 *   constituency?: string,
 *   pageTitle?: string,
 *   pageUrl?: string,
 *   sectionTitle?: string,
 *   importedAt?: string,
 *   meta?: SourceRow,
 *   metadata?: SourceRow
 * }} CountSidecar
 */
/**
 * @param {ElectionEntry} entry
 * @param {string | null} resultPath
 * @param {RawResult | null} rawResult
 * @param {string} [fallbackConstituency]
 * @returns {RawResult | null}
 */
function enrichDailResultWithWikipediaCounts(entry, resultPath, rawResult, fallbackConstituency = '') {
  if (!rawResult || !resultPath) return rawResult;
  // The presidential elections' later counts come from newspaper reports (data/elections/president-counts),
  // in the same shape as the Dail's Wikipedia count sidecars.
  // The Irish local elections' counts come from the Department's results books
  // (data/elections/roi-local-counts), in the same shape.
  const root = entry?.bodySlug === 'dail-eireann' ? DAIL_WIKIPEDIA_COUNTS_ROOT
    : entry?.bodySlug === 'ireland-president' ? PRESIDENT_COUNTS_ROOT
      : entry?.bodySlug === 'ireland-local' ? ROI_LOCAL_COUNTS_ROOT
        : entry?.bodySlug === 'ireland-european' ? EUROPE_COUNTS_ROOT : null;
  if (!root) return rawResult;
  const sidecarPath = path.join(root, entry.date, path.basename(resultPath));
  if (!existsSync(sidecarPath)) return rawResult;
  /** @type {CountSidecar} */
  const sidecar = readJson(sidecarPath);
  if (!Array.isArray(sidecar?.candidates) || !sidecar.candidates.length || Number(sidecar.numCounts || 0) < 2) return rawResult;
  // A local contest's candidates may carry their person id as sourcePersonId (the IrelandElection.com
  // ids of the gap-fills): the count rows replace them, so carry it. The Dail and presidential rows
  // keep the fields they always had.
  const payload = buildDailWikipediaCountPayload(rawResult, sidecar, fallbackConstituency, { carrySourcePersonId: entry.bodySlug === 'ireland-local' });
  // A local, European or presidential sidecar may name the book or page its counts come from; the
  // contest shows it as a note. The Dail's Wikipedia sidecars keep their own presentation.
  return entry.bodySlug !== 'dail-eireann' && sidecar.note ? { ...payload, countSourceNote: sidecar.note } : payload;
}

// Official person ids (data/elections/persons/official-person-ids.json): the Oireachtas member
// code, the NI Assembly's AIMS person id, the UK Parliament member id and Democracy Club's person
// id, as "<system>:<id>". One id is one person and two ids of one system are two people, which
// the person registry (build_person_registry_v2.py) reads from the candidacy's officialPersonIds.
const OFFICIAL_PERSON_IDS = path.join(ROOT, 'data', 'elections', 'persons', 'official-person-ids.json');
/** @typedef {{ election: string, constituency: string, name?: string, candidateId?: string, system: string, id: string }} OfficialIdLink */
/** @type {Map<string, OfficialIdLink[]> | null} */
let officialIdIndex = null;
/**
 * @param {string} electionKeyValue
 * @param {ContestResult} result
 * @param {string} [fallbackConstituency]
 */
function attachOfficialPersonIds(electionKeyValue, result, fallbackConstituency = '') {
  if (!officialIdIndex) {
    officialIdIndex = new Map();
    /** @type {OfficialIdLink[]} */
    const links = existsSync(OFFICIAL_PERSON_IDS) ? readJson(OFFICIAL_PERSON_IDS).links || [] : [];
    for (const l of links) {
      const k = `${l.election}::${normalizeName(l.constituency)}`;
      if (!officialIdIndex.has(k)) officialIdIndex.set(k, []);
      // Set on the line before when it was not there.
      /** @type {OfficialIdLink[]} */ (officialIdIndex.get(k)).push(l);
    }
  }
  const links = officialIdIndex.get(`${electionKeyValue}::${normalizeName(result?.constituency || fallbackConstituency)}`)
    || officialIdIndex.get(`${electionKeyValue}::${normalizeName(fallbackConstituency)}`);
  if (!links?.length || !Array.isArray(result?.candidates)) return result;
  for (const candidate of result.candidates) {
    // Two candidates of one name in a contest (the two Patrick O'Reillys of Cavan in 1951) are
    // told apart by the candidate id the link recorded, never by the name alone.
    const namesakes = result.candidates.filter((c) => c.name === candidate.name).length;
    const named = links.filter((l) => l.name === candidate.name);
    // The links of one name are one person unless one system gives two ids (the oireachtas and
    // wikidata links of one candidate are two links, not two people): the candidate id decides
    // only then, since a count sidecar numbers the candidates in its sheet's order.
    /** @type {Map<string, Set<string>>} */
    const systems = new Map();
    for (const l of named) systems.set(l.system, (systems.get(l.system) || new Set()).add(l.id));
    const twoPeople = [...systems.values()].some((ids) => ids.size > 1);
    const own = twoPeople || namesakes > 1 ? named.filter((l) => l.candidateId === String(candidate.id)) : named;
    const ids = [...new Set((own.length || namesakes > 1 ? own : links.filter((l) => l.candidateId === String(candidate.id) && normalizeName(l.name) === normalizeName(candidate.name)))
      .map((l) => `${l.system}:${l.id}`))].sort();
    if (ids.length) candidate['officialPersonIds'] = ids;
  }
  return result;
}

/** @type {Record<string, { born?: string, died?: string, url?: string }> | null} */
let eiLifespans = null;
function loadEiLifespans() {
  if (!eiLifespans) {
    eiLifespans = existsSync(EI_CANDIDATE_LIFESPANS) ? (/** @type {{ persons?: Record<string, { born?: string, died?: string, url?: string }> }} */ (readJson(EI_CANDIDATE_LIFESPANS)).persons || {}) : {};
  }
  return eiLifespans;
}

/**
 * Detach a candidacy from its source person id when the source's own lifespan for that
 * person rules it out.
 *
 * A source id is the best identity evidence in the data, but it is not infallible:
 * ElectionsIreland files a 2024 Laois candidate under ID 1021, which is Austin Stack,
 * born 1879 and dead since 1929, and its own page for 1021 gives both dates. Believing
 * the id over the dates would rebuild the 106-year career the ids were harvested to
 * break up. Only a stated lifespan decides anything here -- a contest after the death,
 * or before the age of 21. A long gap with no dates is left alone and stays flagged,
 * because splitting on it would be a guess.
 *
 * The id is kept on the candidacy as sourcePersonIdRejected, with the reason and the
 * page that gives the evidence, so the decision can be checked and reversed.
 * @template {{ candidates?: LifespanCandidate[], elected?: LifespanCandidate[] }} T
 * @param {ElectionEntry} entry
 * @param {T | null | undefined} result
 * @returns {T | null | undefined}
 */
function applyLifespanEvidence(entry, result) {
  const lifespans = loadEiLifespans();
  const date = String(entry?.date || '');
  if (!date || !result) return result;
  const people = [...(result.candidates || []), ...(result.elected || [])];
  for (const candidate of people) {
    const id = candidate?.sourcePersonId;
    const life = id ? lifespans[id] : null;
    if (!life) continue;
    let reason = null;
    if (life.died && date > life.died) {
      reason = `contest ${date} is after the death recorded for ${id} (${life.died})`;
    } else if (life.born && Number(date.slice(0, 4)) - Number(life.born.slice(0, 4)) < 21) {
      reason = `contest ${date} is before ${id} turned 21 (born ${life.born})`;
    }
    if (!reason) continue;
    candidate.sourcePersonIdRejected = { id, reason, evidence: life.url };
    delete candidate.sourcePersonId;
  }
  return result;
}

/** @typedef {{ sourcePersonId?: string, sourcePersonIdRejected?: unknown }} LifespanCandidate */

/**
 * @param {RawResult} rawResult
 * @param {CountSidecar} sidecar
 * @param {string} [fallbackConstituency]
 * @param {{ carrySourcePersonId?: boolean }} [options]
 * @returns {RawResult}
 */
function buildDailWikipediaCountPayload(rawResult, sidecar, fallbackConstituency = '', { carrySourcePersonId = false } = {}) {
  // Every candidate the ElectionsIreland page listed, by name. The sidecar supplies
  // candidacies our own scrape of that page missed -- 1,380 of them between 1922 and
  // 1969 -- and those people are on the page, just not in our file. Without this they
  // reach the site with no identity at all, and the same person ends up split between
  // the elections we named them in and the ones we did not.
  //
  // A name the page links to more than one id resolves to NOTHING. The 1923 Donegal
  // page links "Peter Ward" twice, to 961 (the sitting TD) and to 1126 (a Meath
  // candidate of 2002), and a plain map kept whichever came last -- filing the 1923
  // TD under a man who stood eighty years later. The matching pass in the harvester
  // already refuses such a name; this lookup has to refuse it too.
  /** @type {Map<string, Set<string>>} */
  const eiRosterIds = new Map();
  for (const entry of rawResult?.ei_candidates || []) {
    if (!entry?.id) continue;
    const key = normalizeName(entry.name || '');
    if (!eiRosterIds.has(key)) eiRosterIds.set(key, new Set());
    // Set on the line before when it was not there.
    /** @type {Set<string>} */ (eiRosterIds.get(key)).add(entry.id);
  }
  /** @type {Map<string, string>} */
  const eiRoster = new Map([...eiRosterIds].filter(([, ids]) => ids.size === 1).map(([key, ids]) => [key, /** @type {string} */ ([...ids][0])]));
  /** @type {Map<string, ScraperCandidate | null>} */
  const localCandidates = new Map();
  /** @type {Map<number, ScraperCandidate[]>} */
  const localCandidatesByFirstPref = new Map();
  for (const candidate of rawResult?.candidates || []) {
    // Two candidates of one name in one contest (the two Patrick O'Reillys of Cavan in 1951 and
    // 1954, the two Eoin O Broins of Dublin Mid-West in 2024) must not be matched by the name:
    // the map kept the last of them, so the Wikipedia count rows of BOTH took that one's party
    // and ElectionsIreland id. A shared name maps to nothing, and the match falls through to the
    // first-preference vote below, which tells them apart.
    const nameKey = normalizeName(candidate?.name || '');
    localCandidates.set(nameKey, localCandidates.has(nameKey) ? null : candidate);
    const firstPref = parseNumber(candidate?.first_pref ?? candidate?.counts?.[0]);
    if (firstPref !== null) {
      if (!localCandidatesByFirstPref.has(firstPref)) localCandidatesByFirstPref.set(firstPref, []);
      // Set on the line before when it was not there.
      /** @type {ScraperCandidate[]} */ (localCandidatesByFirstPref.get(firstPref)).push(candidate);
    }
  }
  // Second evidence, as in the harvester: a sidecar name that is the page's name written
  // differently ("Richard Mulcahy" for "General Richard Mulcahy"). Only a unique compatible
  // roster name nobody else has claimed, and only when no other unresolved sidecar name is
  // compatible with it, so two same-named candidates are never guessed between.
  /** @type {Map<number, string>} */
  const compatibleRosterIds = new Map();
  {
    const claimed = new Set((rawResult?.candidates || []).map((c) => c?.['ei_candidate_id']).filter(Boolean));
    /** @type {Array<{ index: number, name: string }>} */
    const unresolved = [];
    (sidecar?.candidates || []).forEach((candidate, index) => {
      const localCandidate = localCandidateForWikipediaCount(candidate, localCandidates, localCandidatesByFirstPref);
      const name = fixText(localCandidate?.name || candidate.name || '').trim();
      const exact = eiRoster.get(normalizeName(name));
      if (localCandidate?.ei_candidate_id) return;
      if (exact) { claimed.add(exact); return; }
      unresolved.push({ index, name });
    });
    const roster = (rawResult?.ei_candidates || []).filter((entry) => entry?.id && !claimed.has(entry.id));
    for (const row of unresolved) {
      const hits = roster.filter((entry) => namesCompatible(row.name, entry.name));
      if (hits.length !== 1) continue;
      if (unresolved.some((other) => other !== row && namesCompatible(other.name, /** @type {(typeof hits)[number]} */ (hits[0]).name))) continue;
      // The roster kept only entries with an id.
      compatibleRosterIds.set(row.index, /** @type {string} */ (/** @type {(typeof hits)[number]} */ (hits[0]).id));
    }
  }
  const numCounts = Number(sidecar.numCounts || 0) || Math.max(1, ...sidecar.candidates.flatMap((candidate) => candidate.counts?.map((value, index) => value !== null && value !== undefined ? index + 1 : 0) || []));
  /** @type {SourceRow[]} */
  const countGroup = sidecar.candidates.flatMap((candidate, index) => {
    const localCandidate = localCandidateForWikipediaCount(candidate, localCandidates, localCandidatesByFirstPref);
    const party = canonicalDailWikipediaParty(candidate.party, localCandidate);
    const name = fixText(localCandidate?.name || candidate.name || '').trim();
    const nameParts = candidateNameParts(name);
    const firstPref = parseNumber(candidate.counts?.[0]) ?? parseNumber(localCandidate?.first_pref) ?? parseNumber(localCandidate?.counts?.[0]) ?? 0;
    const occurrenceCount = candidate.electedAt || candidate.lastCount || '';
    /** @type {SourceRow[]} */
    const rows = [];
    /** @type {number | null} */
    let previousTotal = null;
    for (let countIndex = 0; countIndex < numCounts; countIndex += 1) {
      const countNumber = countIndex + 1;
      const total = parseNumber(candidate.counts?.[countIndex]);
      if (total === null) continue;
      const transfers = countNumber === 1 || previousTotal === null ? 0 : total - previousTotal;
      previousTotal = total;
      rows.push({
        Candidate_Id: String(candidate.id || index + 1),
        Candidate_First_Pref_Votes: String(firstPref),
        Constituency_Number: String(rawResult?.officialDail?.constituencyNumber || rawResult?.['constituencyNumber'] || ''),
        Count_Number: String(countNumber),
        Dail_Abbreviation: localCandidate?.['dailAbbreviation'] || localCandidate?.['partyAbbreviation'] || '',
        Firstname: nameParts.firstname,
        Gender: localCandidate?.gender || '',
        // Carried over from the matched local candidate, like Gender and the official
        // id above. These rows are rebuilt from the Wikipedia count sidecar, which knows
        // the votes but not who the person is; dropping this here is what left every
        // Dail election from 1923 on unable to tell two same-named candidates apart.
        ei_candidate_id: localCandidate?.ei_candidate_id ?? localCandidate?.['eiCandidateId']
          ?? eiRoster.get(normalizeName(name)) ?? compatibleRosterIds.get(index) ?? '',
        ...(carrySourcePersonId && localCandidate?.sourcePersonId ? { source_person_id: localCandidate.sourcePersonId } : {}),
        Official_Candidate_Id: localCandidate?.['officialCandidateId'] || '',
        Official_Status: localCandidate?.['officialStatus'] || '',
        Party_Abbreviation: localCandidate?.['partyAbbreviation'] || localCandidate?.['dailAbbreviation'] || '',
        Surname: nameParts.surname,
        Occurred_On_Count: String(occurrenceCount),
        Party_Colour: partyColour(party),
        Party_Name: party,
        // The label as printed, and an inferred label's flag and evidence, set on the imported
        // candidate by a source-checked fix: the count rows replace that candidate, so carry them.
        ...(localCandidate?.['Party_As_Printed'] ? { Party_As_Printed: localCandidate['Party_As_Printed'] } : {}),
        ...(localCandidate?.['partyInferred'] || localCandidate?.['Party_Inferred'] ? { Party_Inferred: true } : {}),
        ...(localCandidate?.['partyBasis'] || localCandidate?.['Party_Basis'] ? { Party_Basis: localCandidate['partyBasis'] || localCandidate['Party_Basis'] } : {}),
        Status: dailWikipediaCountStatus(candidate, localCandidate, countNumber, numCounts),
        Total_Votes: String(total),
        Transfers: String(transfers),
        Wikipedia_Count_Row: '1',
        Wikipedia_Count_Source: sidecar.pageUrl || '',
        candidateName: name,
        id: index
      });
    }
    return rows;
  });
  if (!countGroup.length) return rawResult;
  // The outgoing Ceann Comhairle is returned automatically and is not on the ballot, so
  // Wikipedia's count table leaves him out. The imported file has him, as a candidate whose
  // party is "Ceann Comhairle"; laying the table over the file dropped him, and the seat he
  // held went to whoever the count left nearest (Fiona O'Loughlin, "deemed elected" for
  // Kildare South in 2024 in Sean O Fearghail's place). He is kept, as the scraper path
  // keeps him: elected on the first count with no votes, under the party he sat for.
  const counted = new Set(countGroup.map((row) => normalizeName(row['candidateName'])));
  const autoReturned = (rawResult?.candidates || []).filter((candidate) => ElectionDomain.scraperCandidateIsAutoReturned(candidate)
    && !counted.has(normalizeName(fixText(candidate['name'] || '').trim())));
  // Numbered after the highest id the table's rows already use: those take the table's own
  // candidate ids where it has them, so a number by position could fall on one of them (1933
  // Galway: Frank Fahy's 15 was Robert Burke's, and the two became one candidate).
  const highestId = Math.max(sidecar.candidates.length, ...countGroup.map((row) => Number(row['Candidate_Id']) || 0));
  autoReturned.forEach((candidate, k) => {
    const position = highestId + k;
    const name = fixText(candidate['name'] || '').trim();
    const nameParts = candidateNameParts(name);
    const party = normalizeParty(ElectionDomain.scraperCandidateAffiliatedParty(candidate));
    countGroup.push({
      Auto_Returned_Ceann_Comhairle: '1',
      Candidate_Id: String(position + 1),
      Candidate_First_Pref_Votes: '0',
      Constituency_Number: String(rawResult?.officialDail?.constituencyNumber || rawResult?.['constituencyNumber'] || ''),
      Count_Number: '1',
      Dail_Abbreviation: candidate['dailAbbreviation'] || candidate['partyAbbreviation'] || '',
      Firstname: nameParts.firstname,
      Gender: candidate['gender'] || '',
      ei_candidate_id: candidate['ei_candidate_id'] ?? candidate['eiCandidateId'] ?? eiRoster.get(normalizeName(name)) ?? '',
      Official_Candidate_Id: candidate['officialCandidateId'] || '',
      Official_Status: candidate['officialStatus'] || '',
      Party_Abbreviation: candidate['partyAbbreviation'] || candidate['dailAbbreviation'] || '',
      Surname: nameParts.surname,
      Occurred_On_Count: '1',
      Party_Colour: partyColour(party),
      Party_Name: party,
      Status: 'Elected (auto returned)',
      Synthetic_Scraper_Row: '1',
      Synthetic_Scraper_Stage_Row: '',
      Total_Votes: '0',
      Transfers: '0',
      candidateName: name,
      id: position
    });
  });
  const meta = {
    ...(rawResult?.meta || {}),
    ...(sidecar?.meta || {}),
    ...(sidecar?.metadata || {})
  };
  const parseMetaNumber = (/** @type {unknown[]} */ ...values) => {
    for (const value of values) {
      const parsed = parseNumber(value);
      if (parsed !== null) return parsed;
    }
    return null;
  };
  const validPoll = parseNumber(meta['Valid_Poll'] ?? meta['valid_poll'] ?? meta['validPoll'])
    || countGroup
      .filter((row) => Number(row['Count_Number']) === 1)
      .reduce((sum, row) => sum + numberOrZero(row['Total_Votes']), 0);
  const sourceTurnoutPct = parseMetaNumber(meta['Turnout_Pct'], meta['turnoutPct'], meta['turnout_pct'], meta['turnout']);
  const totalPoll = parseMetaNumber(meta['Total_Poll'], meta['total_poll'], meta['totalPoll'], meta['poll'], meta['total_votes']);
  const spoiled = parseMetaNumber(meta['Spoiled'], meta['spoiled'], meta['Spoilt'], meta['spoilt'], meta['invalid_votes']);
  const electorate = parseMetaNumber(meta['Total_Electorate'], meta['total_electorate'], meta['electorate'], meta['electorate_total']);
  // A total poll inferred from the turnout must hold the valid poll: Gallagher's by-election
  // turnouts are of the valid vote, and electorate x a rounded turnout can fall a vote or two short.
  const turnoutPoll = electorate !== null && sourceTurnoutPct !== null ? Math.round(electorate * sourceTurnoutPct / 100) : null;
  const inferredTotalPoll = totalPoll !== null
    ? totalPoll
    : (turnoutPoll !== null && (!validPoll || turnoutPoll >= validPoll) ? turnoutPoll : null);
  const inferredSpoiled = spoiled !== null
    ? spoiled
    : (inferredTotalPoll !== null && validPoll !== null && inferredTotalPoll >= validPoll ? inferredTotalPoll - validPoll : null);
  const turnoutPct = sourceTurnoutPct !== null
    ? sourceTurnoutPct
    : (inferredTotalPoll !== null && electorate !== null && electorate > 0 ? inferredTotalPoll / electorate * 100 : null);
  const electedCount = sidecar.candidates.filter((candidate) => Number(candidate.electedAt || 0) > 0).length + autoReturned.length;
  // A sheet's seats are the seats contested: the outgoing Ceann Comhairle, returned without a
  // poll and kept above, holds one more (the official volumes' 1973-97 sheets print "2" for
  // Donegal-Leitrim in 1973, Cormac Breslin's constituency of three).
  const statedSeats = parseNumber(rawResult?.['seats'] ?? meta['Number_Of_Seats'] ?? meta['seats']);
  const fileStatesSeats = rawResult?.['seats'] != null || rawResult?.meta?.['Number_Of_Seats'] != null || rawResult?.meta?.['seats'] != null;
  const seatCount = statedSeats ? statedSeats + (fileStatesSeats ? 0 : autoReturned.length) : electedCount;
  return {
    ...rawResult,
    validPoll: validPoll || rawResult?.['validPoll'] || null,
    totalPoll: inferredTotalPoll ?? rawResult?.['totalPoll'] ?? null,
    spoiled: inferredSpoiled ?? rawResult?.['spoiled'] ?? null,
    electorate: electorate ?? rawResult?.['electorate'] ?? null,
    turnoutPct: turnoutPct ?? rawResult?.['turnoutPct'] ?? null,
    Constituency: {
      __wikipediaCountGroup: true,
      countInfo: {
        Constituency_Name: rawResult?.constituency || sidecar.constituency || fallbackConstituency || '',
        Constituency_Number: String(rawResult?.officialDail?.constituencyNumber || rawResult?.['constituencyNumber'] || meta['Constituency_Number'] || ''),
        Number_Of_Seats: seatCount ? String(seatCount) : '',
        Quota: meta['Quota'] != null || meta['quota'] != null ? String(meta['Quota'] ?? meta['quota']) : '',
        Spoiled: inferredSpoiled != null ? String(inferredSpoiled) : '',
        Total_Electorate: electorate != null ? String(electorate) : '',
        Total_Poll: inferredTotalPoll != null ? String(inferredTotalPoll) : '',
        Turnout_Pct: turnoutPct != null ? String(turnoutPct) : '',
        Valid_Poll: validPoll ? String(validPoll) : ''
      },
      countGroup
    },
    officialDail: rawResult?.officialDail || null,
    constituencyId: rawResult?.['constituencyId'] || rawResult?.officialDail?.constituencyId || null,
    constituencyNumber: rawResult?.['constituencyNumber'] || rawResult?.officialDail?.constituencyNumber || null,
    wikipediaCountSource: {
      pageTitle: sidecar.pageTitle || '',
      pageUrl: sidecar.pageUrl || '',
      sectionTitle: sidecar.sectionTitle || '',
      importedAt: sidecar.importedAt || ''
    }
  };
}

/**
 * @param {SidecarCandidate} candidate
 * @param {Map<string, ScraperCandidate | null>} localCandidates
 * @param {Map<number, ScraperCandidate[]>} localCandidatesByFirstPref
 * @returns {ScraperCandidate | null}
 */
function localCandidateForWikipediaCount(candidate, localCandidates, localCandidatesByFirstPref) {
  const direct = localCandidates.get(normalizeName(candidate.name || ''));
  if (direct) return direct;
  const firstPref = parseNumber(candidate.counts?.[0]);
  const byVote = firstPref !== null ? localCandidatesByFirstPref.get(firstPref) || [] : [];
  if (byVote.length === 1) return /** @type {ScraperCandidate} */ (byVote[0]);
  const party = normalizeName(candidate.party || '');
  return byVote.find((localCandidate) => {
    const localParty = normalizeName(localCandidate?.party || '');
    return localParty && (party.includes(localParty) || localParty.includes(party));
  }) || null;
}

/**
 * @param {unknown} wikipediaParty
 * @param {ScraperCandidate | null} [localCandidate]
 * @returns {string}
 */
function canonicalDailWikipediaParty(wikipediaParty, localCandidate = null) {
  const localParty = normalizeParty(String(localCandidate?.party || '').replace(/\s*Lozenge\s*$/i, '').trim());
  if (localParty && !/ceann comhairle/i.test(localParty)) return localParty;
  const normalized = normalizeName(wikipediaParty);
  if (!normalized || /\bindependent politician\b/.test(normalized)) return 'Independent';
  if (/\blabour party ireland\b/.test(normalized)) return 'Irish Labour';
  if (/\bpeople before profit\b/.test(normalized)) return 'PBP';
  if (normalized === 'social democrats ireland') return 'Social Democrats';
  if (normalized === 'workers party ireland') return "Workers' Party";
  if (normalized === 'the irish people party') return 'The Irish People';
  if (normalized === 'irish freedom party') return 'Irish Freedom Party';
  if (normalized === 'national party ireland') return 'National Party';
  return normalizeParty(wikipediaParty || 'Independent') || 'Independent';
}

/**
 * @param {SidecarCandidate} candidate
 * @param {ScraperCandidate | null} localCandidate
 * @param {number} countNumber
 * @param {number} numCounts
 */
function dailWikipediaCountStatus(candidate, localCandidate, countNumber, numCounts) {
  if (Number(candidate.electedAt || 0) === countNumber) {
    const localStatus = fixText(localCandidate?.status || '');
    return localStatus || 'Elected';
  }
  if (!candidate.electedAt && Number(candidate.lastCount || 0) === countNumber && countNumber < numCounts) return 'Excluded';
  if (!candidate.electedAt && Number(candidate.lastCount || 0) === countNumber && countNumber >= numCounts) return 'Not Elected';
  return '';
}

/** @param {unknown} name */
function candidateNameParts(name) {
  const clean = fixText(name || '').trim();
  const space = clean.indexOf(' ');
  return {
    firstname: space > 0 ? clean.slice(0, space) : clean,
    surname: space > 0 ? clean.slice(space + 1) : ''
  };
}

/**
 * @param {number} year
 * @param {Array<[number, string]>} rows
 * @returns {Geography}
 */
function sourceByYear(year, rows) {
  for (const [fromYear, sourceMapId] of rows) {
    if (year >= fromYear) return { sourceMapId };
  }
  return { sourceMapId: null };
}

/** @param {ElectionBundle} bundle */
function resultsOnlyElection(bundle) {
  // The Republic's local elections without an LEA map, and referendums on constituencies with
  // no map (1937, on the 1935 set): their results are shown without a layer.
  return !bundle.loadable
    && (['ireland-local', 'ireland-referendum'].includes(bundle.bodySlug) || PRE1973_COUNCIL_BODY_SLUGS.has(bundle.bodySlug) || isPartyInternalBody(bundle))
    && !bundle.sourceMapId
    && (bundle.results || []).some((result) => (result.candidates || []).length > 0);
}

/**
 * @param {ElectionEntry} entry
 * @param {unknown[]} results
 * @param {number} unmatchedCount
 * @param {boolean} [hasMap]
 */
function formatElectionSubtitle(entry, results, unmatchedCount, hasMap = true) {
  const total = results.length || entry.constituencies.length;
  const prefix = entry.bodySlug === 'ireland-local'
    // Coverage is stated, because ElectionsIreland holds results for only some areas of
    // some years: 2024 has 63 of 166.
    ? (entry.totalAreas && entry.totalAreas > total ? `results for ${total} of ${entry.totalAreas} LEAs` : countNoun(total, 'LEA'))
    : entry.bodyGroup === 'local-government'
      // No list (undefined) is not more than one.
      ? (/** @type {number} */ (entry.bodies?.length) > 1 ? countNoun(total, 'DEA') : entry.body)
      : PRE1973_COUNCIL_BODY_SLUGS.has(entry.bodySlug)
        ? countNoun(total, 'ward')
        : isPartyInternalBody(entry)
          ? `party ballot${total === 1 ? '' : `s (${total})`}`
          : countNoun(total, 'constituency', 'constituencies');
  // RoI local years with no boundary map (1991-2004) have nothing to match against, so a
  // count of every area as "unmatched" would read as a matching failure.
  if ((entry.bodySlug === 'ireland-local' || PRE1973_COUNCIL_BODY_SLUGS.has(entry.bodySlug) || isPartyInternalBody(entry)) && !hasMap) return prefix;
  return unmatchedCount > 0 ? `${prefix}; ${unmatchedCount} unmatched` : prefix;
}

/**
 * @param {string} mode
 * @param {Array<{ matched?: boolean, [field: string]: unknown }>} results
 */
function modeAvailable(mode, results) {
  const field = /** @type {string} */ (/** @type {Record<string, string>} */ ({
    winner: 'winnerParty',
    leadingParty: 'leadingParty',
    voteShare: 'leadingPct',
    turnout: 'turnoutPct',
    majority: 'majorityPct',
    seats: 'seatsWon',
    quota: 'quota'
  })[mode]);
  return results.some((result) => result.matched && result[field] !== null && result[field] !== undefined && result[field] !== '');
}

/** @param {unknown} value */
function normalizeParty(value) {
  const text = fixText(value || '').trim();
  if (!text) return '';
  return text
    .replace(/^Sinn Fein$/i, 'Sinn F\u00e9in')
    .replace(/^Fianna Fail$/i, 'Fianna F\u00e1il')
    .replace(/^Labour$/i, 'Irish Labour')
    .replace(/^People Before Profit(?: Alliance)?$/i, 'PBP');
}

/** @param {unknown} value */
function partyColour(value) {
  const key = normalizeName(value);
  // The shared registry (packages/core/src/election-domain.mjs) holds the historic and minor parties.
  return PARTY_COLOURS.get(key) || ElectionDomain.partyColour(value);
}

/** @param {{ bodySlug?: string | null, body?: unknown, date?: unknown }} entry */
function electionKey(entry) {
  const bodyKey = entry.bodySlug === 'local-government'
    ? `local-government-${slugify(entry.body)}`
    : (entry.bodySlug || slugify(entry.body));
  return `${bodyKey}__${slugify(entry.date)}`;
}

/**
 * @param {{ key?: string, bodySlug?: string | null, body?: unknown, date?: string }} a
 * @param {{ key?: string, bodySlug?: string | null, body?: unknown, date?: string }} b
 */
function compareElectionEntries(a, b) {
  const dateCompare = compareElectionsNewestFirst({ key: a.key || electionKey(a), date: a.date }, { key: b.key || electionKey(b), date: b.date });
  if (dateCompare !== 0) return dateCompare;
  return String(a.body).localeCompare(String(b.body));
}

/** @param {ElectionBundle} bundle */
function buildUnmatchedDetails(bundle) {
  return (bundle.unmatchedConstituencies || []).map((constituency) => ({
    constituency,
    ...classifyUnmatchedConstituency(bundle, constituency)
  }));
}

/** @param {Array<{ code?: string }>} details */
function summarizeResiduals(details) {
  /** @type {Record<string, number>} */
  const counts = {};
  for (const detail of details || []) {
    counts[detail.code || 'unclassified-needs-review'] = (counts[detail.code || 'unclassified-needs-review'] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}

/**
 * @template {{ parityStatus?: string }} D
 * @param {D[]} details
 */
function summarizeClosure(details) {
  /** @type {Record<string, number>} */
  const byStatus = {};
  /** @type {D[]} */
  const feasibleNow = [];
  for (const detail of details || []) {
    const status = detail.parityStatus || 'unclassified-needs-review';
    byStatus[status] = (byStatus[status] || 0) + 1;
    if (!/^blocked-on-/.test(status)) feasibleNow.push(detail);
  }
  return {
    byStatus: Object.fromEntries(Object.entries(byStatus).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
    feasibleUnmatchedRemaining: feasibleNow.length,
    feasibleExamples: feasibleNow.slice(0, 20)
  };
}

/**
 * @param {ElectionBundle} bundle
 * @param {unknown} constituency
 */
function classifyUnmatchedConstituency(bundle, constituency) {
  const name = normalizeName(constituency);
  const sourceMapId = bundle.sourceMapId || null;
  const body = bundle.body || '';

  if (!sourceMapId) {
    return {
      code: 'main-geography-unsourced',
      parityStatus: 'blocked-on-data',
      reason: 'The main-site geography rules do not identify a sourced boundary file for this election date/body, so /test2 cannot produce faithful MapLibre geometry yet.'
    };
  }

  if (/\buniversity\b|\buniveristy\b|\btrinity college\b/.test(name)) {
    return {
      code: 'university-seat-no-polygon',
      parityStatus: 'blocked-on-data',
      reason: 'The selected main-site geography source does not contain a polygon for this university seat.'
    };
  }

  if (body === 'Northern Ireland Forum for Political Dialogue' && name === 'northern ireland') {
    return {
      code: 'regional-list-seat-no-layer',
      parityStatus: 'blocked-on-implementation',
      reason: 'The main-site geography uses Westminster constituencies for the territorial Forum seats; the separate NI-wide top-up/list result needs a synthetic or secondary region layer.'
    };
  }

  if (body === 'Parliament of Northern Ireland') {
    return {
      code: 'stormont-seat-not-in-source',
      parityStatus: 'blocked-on-data',
      reason: 'This historical Stormont result name is absent from the selected Stormont boundary source; it is not safe to alias it to a different constituency.'
    };
  }

  if (body === 'House of Commons of the United Kingdom' && sourceMapId === 'pc-1920') {
    return {
      code: 'westminster-seat-not-in-source',
      parityStatus: 'blocked-on-data',
      reason: 'This result name is absent from the selected Westminster boundary source; it is not safe to alias it to a different constituency.'
    };
  }

  if (body === 'Referendum (Ireland)' && (sourceMapId?.startsWith('dail-') || sourceMapId === 'roi-counties-2011')) {
    return {
      code: 'referendum-boundary-split-merge',
      parityStatus: 'blocked-on-aggregation',
      reason: 'The result row is reported on a constituency scheme that is split from, merged into, or otherwise different from the selected referendum display boundary layer. This needs aggregation/splitting logic or a more exact boundary source, not a one-to-one alias.'
    };
  }

  if (body === 'D\u00e1il \u00c9ireann' && sourceMapId === 'dail-2023' && /wexford3/.test(name)) {
    return {
      code: 'source-result-name-error',
      parityStatus: 'blocked-on-data-cleanup',
      reason: 'The result constituency name appears to contain a source-data typo and should be cleaned upstream before map matching.'
    };
  }

  if (bundle.bodyGroup === 'local-government' && sourceMapId?.startsWith('deas-')) {
    return {
      code: 'historic-dea-not-in-source',
      parityStatus: 'blocked-on-data',
      reason: 'This local-government DEA result name is absent from the selected DEA boundary source; it is not safe to alias it without a documented one-to-one boundary equivalence.'
    };
  }

  if (PRE1973_COUNCIL_BODY_SLUGS.has(bundle.bodySlug)) {
    return {
      code: 'pre1973-ward-not-in-source',
      parityStatus: 'blocked-on-data',
      reason: 'This pre-1973 council ward has no District Electoral Division of the same name in the selected layer (Strabane\'s North-West Ward of 1902); it is not safe to alias it to a different ward.'
    };
  }

  if (sourceMapId === 'pc-1918-ireland') {
    return {
      code: 'historic-seat-not-in-source',
      parityStatus: 'blocked-on-data',
      reason: 'This 1918 result name is absent from the selected all-Ireland Westminster boundary source.'
    };
  }

  return {
    code: 'unclassified-needs-review',
    parityStatus: 'needs-review',
    reason: 'No safe deterministic mapping has been identified yet.'
  };
}

/** @typedef {{ cache?: Map<string, string> }} NameMemo */

// Memoised: a pure string function called hundreds of thousands of times on a few thousand
// distinct names (the largest single cost of the election manifest build). The cache lives on
// the function so it exists however early the module calls it.
/**
 * @param {unknown} value
 * @returns {string}
 */
function normalizeName(value) {
  if (typeof value !== 'string') return normalizeNameUncached(value);
  // The memo lives on the function (above).
  const cache = /** @type {NameMemo} */ (normalizeName).cache || (/** @type {NameMemo} */ (normalizeName).cache = new Map());
  let result = cache.get(value);
  if (result === undefined) {
    if (cache.size > 200000) cache.clear();
    result = normalizeNameUncached(value);
    cache.set(value, result);
  }
  return result;
}

// The key itself (scripts/lib/manifest-name-key.mjs): it reads ’ ‘ and ` as the straight
// apostrophe, as core's normalizeName does.
/** @param {unknown} value */
function normalizeNameUncached(value) {
  return manifestNameKey(value);
}

/** @param {unknown} value */
function slugify(value) {
  return normalizeName(value).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/**
 * @param {unknown} value
 * @returns {number | null}
 */
function parseNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(String(value).replace(/,/g, ''));
  return Number.isFinite(number) ? number : null;
}

/** @param {unknown} value */
function numberOrZero(value) {
  return Number.isFinite(Number(value)) ? Number(value) : 0;
}

/**
 * The object without its empty fields (null, undefined, '', [] and {}).
 * @template {object} T
 * @param {T | null | undefined} object
 * @returns {Partial<T>}
 */
function compactObject(object) {
  /** @type {Record<string, unknown>} */
  const output = {};
  for (const [key, value] of Object.entries(object || {})) {
    if (value === null || value === undefined || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    if (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0) continue;
    output[key] = value;
  }
  // Only T's own fields were copied, each with its own value.
  return /** @type {Partial<T>} */ (output);
}

/**
 * @param {number} value
 * @param {number} [decimals]
 */
function round(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * The distinct non-empty values, in first-seen order.
 * @template T
 * @param {T[]} values
 * @returns {NonNullable<T>[]}
 */
function unique(values) {
  // The filter dropped the null and undefined values.
  return /** @type {NonNullable<T>[]} */ ([...new Set(values.filter((value) => value !== null && value !== undefined && String(value).trim() !== ''))]);
}

/** @param {string} file */
function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/**
 * @param {string} file
 * @param {unknown} data
 */
function writeJson(file, data) {
  return writeStableGeneratedJson(file, data);
}

/** @param {unknown} value */
function slash(value) {
  return String(value).replace(/\\/g, '/');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
