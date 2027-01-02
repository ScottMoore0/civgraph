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

  /**
   * Precompute classification, group, and area sets once per entry (O(N)) rather than repeating
   * them across every (entry, candidate) pair (O(N^2), >8M calls).
   * @typedef {{
   *   entry: ElectionEntry,
   *   key: string,
   *   date: string,
   *   kind: string | null | undefined,
   *   contestType: string | null | undefined,
   *   group: string | null,
   *   staggered: boolean,
   *   pr1920Belfast: boolean,
   *   areas: Set<string> | null
   * }} IndexedEntry
   */

  /** @type {IndexedEntry[]} */
  const indexed = ordered.map((entry) => {
    const metadata = classifyElection(entry);
    return {
      entry,
      key: electionKey(entry),
      date: String(entry.date || ''),
      kind: metadata.kind,
      contestType: metadata.contestType,
      group: comparableElectionGroup(entry),
      staggered: isRoiStaggeredRound(entry),
      pr1920Belfast: entry?.bodySlug === 'belfast-county-borough-council' && String(entry?.date || '').startsWith('1920'),
      areas: null
    };
  });

  /** @param {IndexedEntry} item */
  const areasOf = (item) => {
    if (item.areas === null) item.areas = normalizedElectionAreas(item.entry);
    return item.areas;
  };

  /** @type {Map<string, IndexedEntry[]>} */
  const byGroup = new Map();
  /** @type {IndexedEntry[]} */
  const westminsterGenerals = [];
  for (const item of indexed) {
    if (item.contestType !== 'election' || item.staggered || !item.group) continue;
    let list = byGroup.get(item.group);
    if (!list) {
      list = [];
      byGroup.set(item.group, list);
    }
    list.push(item);
    if (item.group === 'westminster' && item.kind === 'general') westminsterGenerals.push(item);
  }

  for (const item of indexed) {
    if (!item.group || item.contestType !== 'election' || item.staggered) continue;
    const candidates = byGroup.get(item.group) || [];
    /** @type {IndexedEntry | null} */
    let previous = null;

    if (item.kind === 'by-election') {
      const currentAreas = areasOf(item);
      for (let i = candidates.length - 1; i >= 0; i -= 1) {
        const cand = /** @type {IndexedEntry} */ (candidates[i]);
        if (cand.date >= item.date || cand.key === item.key) continue;
        if (item.entry.bodySlug === 'belfast-county-borough-council' && item.pr1920Belfast !== cand.pr1920Belfast) continue;
        if (setsOverlapOrEmpty(currentAreas, areasOf(cand))) {
          previous = cand;
          break;
        }
      }
    } else {
      for (let i = candidates.length - 1; i >= 0; i -= 1) {
        const cand = /** @type {IndexedEntry} */ (candidates[i]);
        if (cand.date >= item.date || cand.key === item.key || cand.kind !== 'general') continue;
        if (item.entry.bodySlug === 'belfast-county-borough-council' && item.pr1920Belfast !== cand.pr1920Belfast) continue;
        previous = cand;
        break;
      }
      if (!previous && item.group === 'dail') {
        for (let i = westminsterGenerals.length - 1; i >= 0; i -= 1) {
          const cand = /** @type {IndexedEntry} */ (westminsterGenerals[i]);
          if (cand.date < item.date) {
            previous = cand;
            break;
          }
        }
      }
    }

    if (previous) previousByKey.set(item.key, previous.key);
  }
  return previousByKey;
}

/**
 * @param {Set<string>} current
 * @param {Set<string>} previous
 */
function setsOverlapOrEmpty(current, previous) {
  if (!current.size || !previous.size) return true;
  for (const key of current) {
    if (previous.has(key)) return true;
  }
  return false;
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
