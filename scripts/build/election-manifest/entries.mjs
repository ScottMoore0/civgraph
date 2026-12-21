// Stage: the unique election entries and each one's previous comparable election.
import { existsSync } from 'node:fs';
import { isRoiStaggeredRound } from '@civgraph/core/roi-local-years.mjs';
import { canonicalElectionTitle, isPartyInternalBody, sameYearGeneralElections } from '../../lib/election-names.mjs';
import { OUT_MANIFEST, PRE1973_COUNCIL_BODY_SLUGS, LOCAL_GOVERNMENT_BODIES } from './context.mjs';
import { normalizeName, unique, readJson } from './records.mjs';
import { classifyElection, electionKey } from './classify.mjs';
/** @typedef {import('./types.mjs').ElectionIndex} ElectionIndex */
/** @typedef {import('./types.mjs').ElectionEntry} ElectionEntry */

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

/**
 * @param {ElectionIndex} index
 * @returns {ElectionEntry[]}
 */
export function buildUniqueElectionEntries(index) {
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
export function preserveExistingSummaryUrls(entries) {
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
export function buildPreviousElectionKeyLookup(entries) {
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
  // One polling day of 1928, 1934, 1955 or 1960 holds only the councils that polled that day
  // (roi-local-years.mjs), so it is compared with no other round, and no other round with it.
  if (isRoiStaggeredRound(entry)) return null;

  const entryDate = String(entry.date || '');
  const entryKey = electionKey(entry);
  const previousEntries = orderedEntries.filter((candidate) => {
    const candidateMetadata = classifyElection(candidate);
    if (candidateMetadata.contestType !== 'election') return false;
    const candidateKey = electionKey(candidate);
    if (candidateKey === entryKey) return false;
    if (isRoiStaggeredRound(candidate)) return false;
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
