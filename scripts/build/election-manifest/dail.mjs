// Stage: Dáil and other Republic results enriched from the official results and the Wikipedia counts.
import { existsSync } from 'node:fs';
import path from 'node:path';
import * as ElectionDomain from '@civgraph/core/election-domain.mjs';
import { namesCompatible } from '../../lib/name-compatibility.mjs';
import { fixText } from '../../lib/manifest-name-key.mjs';
import { ROOT } from './context.mjs';
import { setIntersects, normalizeName, slugify, parseNumber, numberOrZero, compactObject, readJson } from './records.mjs';
import { nameKeys } from './name-keys.mjs';
/** @typedef {import('./types.mjs').SourceRow} SourceRow */
/** @typedef {import('./types.mjs').ScraperCandidate} ScraperCandidate */
/** @typedef {import('./types.mjs').RawResult} RawResult */
/** @typedef {import('./types.mjs').ElectionEntry} ElectionEntry */
/** @typedef {import('./types.mjs').OfficialDailRecord} OfficialDailRecord */
/** @typedef {import('./types.mjs').OfficialDailCandidate} OfficialDailCandidate */
/** @typedef {import('./types.mjs').DailCandidateAlias} DailCandidateAlias */
/** @typedef {import('./types.mjs').IndexedDailCandidateAlias} IndexedDailCandidateAlias */
/** @typedef {import('./types.mjs').SidecarCandidate} SidecarCandidate */
/** @typedef {import('./types.mjs').CountSidecar} CountSidecar */

const DAIL_WIKIPEDIA_COUNTS_ROOT = path.join(ROOT, 'data', 'elections', 'dail-wikipedia-counts');
const PRESIDENT_COUNTS_ROOT = path.join(ROOT, 'data', 'elections', 'president-counts');
// Irish local elections' count-by-count results, from the Department's results books
// (data/elections/roi-local-counts/<date>/<area file>.json), in the Dail count sidecars' shape.
const ROI_LOCAL_COUNTS_ROOT = path.join(ROOT, 'data', 'elections', 'roi-local-counts');
// The Irish European elections' counts, from ElectionsIreland.org's count pages (used with credit,
// owner 29 Nov 2026; scripts/ingest/electionsireland/ei_count_sidecars.py), in the same shape.
const EUROPE_COUNTS_ROOT = path.join(ROOT, 'data', 'elections', 'europe-counts');
const DAIL_OFFICIAL_RESULTS = path.join(ROOT, 'data', 'elections', 'dail-official-results.json');
const DAIL_APPROVED_CANDIDATE_ALIASES = path.join(ROOT, 'data', 'elections', 'dail-approved-candidate-aliases.json');
/** @type {{ elections?: Record<string, { constituencies?: Record<string, OfficialDailRecord> }> }} */
const dailOfficialResults = existsSync(DAIL_OFFICIAL_RESULTS)
  ? readJson(DAIL_OFFICIAL_RESULTS)
  : { elections: {} };
/** @type {{ aliases?: DailCandidateAlias[] }} */
const dailApprovedCandidateAliases = existsSync(DAIL_APPROVED_CANDIDATE_ALIASES)
  ? readJson(DAIL_APPROVED_CANDIDATE_ALIASES)
  : { aliases: [] };
/** @type {Map<string, IndexedDailCandidateAlias[]>} */
let dailApprovedCandidateAliasIndex = new Map();

dailApprovedCandidateAliasIndex = buildDailApprovedCandidateAliasIndex(dailApprovedCandidateAliases);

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
export function enrichDailResultWithOfficialData(entry, rawResult, fallbackConstituency = '') {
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
 * @param {ElectionEntry} entry
 * @param {string | null} resultPath
 * @param {RawResult | null} rawResult
 * @param {string} [fallbackConstituency]
 * @returns {RawResult | null}
 */
export function enrichDailResultWithWikipediaCounts(entry, resultPath, rawResult, fallbackConstituency = '') {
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
