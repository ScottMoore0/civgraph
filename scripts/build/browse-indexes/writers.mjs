// Writing Browse outputs: detail files, shards, the election list and contest-parent indexes.
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { isNiLocalCouncilRound, niLocalGroupKey } from '@civgraph/map/ni-local-groups.mjs';
import { OUT_DIR, DETAILS_DIR, GENERATED_AT, SOURCE_DETAIL_SHARD_DIR, SOURCE_DETAIL_SHARD_SIZE, REGISTER_INTEREST_INDEX_SHARD_DIR, REGISTER_INTEREST_INDEX_SHARD_SIZE, SOURCE_INDEX_SHARD_DIR, SOURCE_INDEX_SHARD_SIZE, PERSON_INDEX_SHARD_DIR, PERSON_INDEX_SHARD_SIZE, CONTEST_PARENT_BUCKETS } from './context.mjs';
import { truncateText, normalizeArray, compactObject, slugify } from './records.mjs';
import { writeJson } from './json-io.mjs';
/** @typedef {import('./types.mjs').NiElectionRecord} NiElectionRecord */
/** @typedef {import('./types.mjs').BrowseElection} BrowseElection */
/** @typedef {import('./types.mjs').Approval} Approval */
/** @typedef {import('./types.mjs').Viewport} Viewport */
/** @typedef {import('./types.mjs').SourceRecord} SourceRecord */
/** @typedef {import('./types.mjs').PartyFolds} PartyFolds */
/** @typedef {import('./types.mjs').Keyed} Keyed */
/** @typedef {import('./types.mjs').RegisterInterestRecord} RegisterInterestRecord */

/**
 * Print every party-label fold, and keep the list beside the data for audit
 * (data/browse/party-label-folds.json). A curated label that no longer exists, or a label that
 * looked like a misspelling of two parties, is reported and left alone.
 * @param {PartyFolds} folds
 */
export function reportPartyLabelFolds(folds) {
  const rows = [...folds].map(([source, fold]) => ({ source, ...fold }))
    .sort((a, b) => a.target.localeCompare(b.target) || a.label.localeCompare(b.label));
  console.log(`Party labels folded into their party: ${rows.length}`);
  for (const row of rows) console.log(`  ${row.label} (${row.occurrences}) -> ${row.target.replace(/^party:/, '')}: ${row.reason}`);
  if (folds.missing.length) console.log(`  Curated labels not found in party-ids.json: ${folds.missing.join('; ')}`);
  if (folds.ambiguous.length) console.log(`  Not folded, near two parties: ${folds.ambiguous.join('; ')}`);
  writeJson('party-label-folds.json', {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    curatedList: 'data/registries/parties/label-folds.json',
    total: rows.length,
    folds: rows,
    missing: folds.missing,
    ambiguous: folds.ambiguous
  });
}

/**
 * A constituency result is opened from its own election's file, not from elections.json (54 MB
 * with every contest in it, which a record page used to download and parse to find one entry).
 * Each election's contests are written to details/election-contests/<election slug>.json, and
 * election-contest-parents.json says which election a contest slug belongs to.
 * @param {BrowseElection[]} parents
 * @param {BrowseElection[]} contests
 */
export function writeElectionContestShards(parents, contests) {
  const kind = 'election-contests';
  const dir = path.join(DETAILS_DIR, kind);
  mkdirSync(dir, { recursive: true });
  const parentSlugByKey = new Map(parents.map((record) => [record.key, record.slug || slugify(record.id || record.key || record.title)]));
  const byParent = new Map();
  /** @type {Record<string, string>} */
  const parentOf = {};
  for (const contest of contests) {
    const parentSlug = parentSlugByKey.get(contest.parentElectionKey);
    if (!parentSlug) continue;
    const slug = contest.slug || slugify(contest.id || contest.key || contest.title);
    if (!byParent.has(parentSlug)) byParent.set(parentSlug, []);
    byParent.get(parentSlug).push(contest);
    parentOf[slug] = parentSlug;
  }
  const desired = new Set([...byParent.keys()].map((slug) => `${slug}.json`));
  for (const file of readdirSync(dir)) {
    if (file.endsWith('.json') && !desired.has(file)) rmSync(path.join(dir, file), { force: true });
  }
  for (const [parentSlug, items] of byParent) {
    writeJson(path.join('details', kind, `${parentSlug}.json`), { schemaVersion: 1, generatedAt: GENERATED_AT, items });
  }
  writeJson('election-contest-parents.json', { schemaVersion: 1, generatedAt: GENERATED_AT, items: parentOf }, { compact: true });
  // The same map in small pieces, by a hash of the contest slug (browse.js lookupBucket), so a
  // contest page reads about 20 KB to find its election rather than the whole 1.2 MB map. The
  // single file stays for anything that still reads it.
  const bucketDir = path.join(OUT_DIR, 'election-contest-parents');
  /** @type {Record<string, string>[]} */
  const buckets = Array.from({ length: CONTEST_PARENT_BUCKETS }, () => ({}));
  for (const [slug, parentSlug] of Object.entries(parentOf)) /** @type {Record<string, string>} */ (buckets[lookupBucket(slug, CONTEST_PARENT_BUCKETS)])[slug] = parentSlug;
  pruneStaleShards(bucketDir, new Set(buckets.map((_, index) => `${bucketName(index)}.json`)));
  buckets.forEach((items, index) => {
    writeJson(path.join('election-contest-parents', `${bucketName(index)}.json`), { schemaVersion: 1, generatedAt: GENERATED_AT, items }, { compact: true });
  });
}

/**
 * Which of `count` files a key lives in: FNV-1a over the key's UTF-16 code units. browse.js has
 * the same function (lookupBucket) and the graph build a third copy; the three must agree, or a
 * record page looks in the wrong file and finds nothing.
 * @param {unknown} key
 * @param {number} count
 */
function lookupBucket(key, count) {
  let hash = 0x811c9dc5;
  const text = String(key);
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % count;
}

/**
 * @param {number} index
 */
function bucketName(index) {
  return String(index).padStart(4, '0');
}

/**
 * The Elections list without the weight of the records behind it.
 *
 * elections.json is 54 MB: every contest with its references, result metadata and party
 * tables, which the list never shows. The list needs a card (title, date, body, status, a
 * thumbnail and the map link), the filters (body, decade, kind) and something to search, so
 * elections-list.json carries only those. Thumbnails are written once each and referred to by
 * id, since every constituency of an election shares its election's.
 * @param {BrowseElection[]} entries
 */
export function writeElectionListIndex(entries) {
  /** @type {Record<string, object>} */
  const thumbnails = {};
  const parentIndex = new Map();
  entries.forEach((entry, index) => {
    if (!entry.entryKind || entry.entryKind === 'election') parentIndex.set(entry.key, index);
  });
  const items = entries.map((entry) => {
    // A pre-1973 NI council round is listed under its year's entry: `grp` is that entry's place,
    // and browse.js leaves the round out of the list (its contests still name it).
    // isNiLocalCouncilRound reads the record's bodySlug (its type asks for whole party-table rows)
    const groupKey = (!entry.entryKind || entry.entryKind === 'election') && isNiLocalCouncilRound(/** @type {BrowseElection & NiElectionRecord} */ (entry))
      ? niLocalGroupKey(String(entry.date).slice(0, 4))
      : null;
    const grp = groupKey && parentIndex.has(groupKey) ? parentIndex.get(groupKey) : undefined;
    const slug = entry.slug || slugify(entry.id || entry.key || entry.title);
    // A contest or an overall result says which election it belongs to (`of`, that election's
    // place in this list) and inherits its date, body, kind, status, thumbnail and map link,
    // which browse.js copies back on load (expandElectionList).
    if (entry.entryKind && entry.entryKind !== 'election' && parentIndex.has(entry.parentElectionKey)) {
      return compactObject({
        slug,
        of: parentIndex.get(entry.parentElectionKey),
        result: entry.resultKind,
        title: entry.title,
        constituency: entry.constituency
      });
    }
    let thumb;
    if (entry.thumbnail?.kind === 'asset' && entry.thumbnail.url) {
      thumb = entry.thumbnail.id || entry.thumbnail.url;
      thumbnails[thumb] ||= compactObject({ kind: 'asset', id: entry.thumbnail.id, url: entry.thumbnail.url, smallUrl: entry.thumbnail.smallUrl });
    }
    return compactObject({
      slug,
      title: entry.title,
      date: entry.date,
      decade: entry.decade,
      body: entry.body,
      kind: entry.kind,
      subtitle: entry.subtitle,
      geography: entry.geography,
      status: entry.status,
      // Searched, never shown in full on a card.
      description: truncateText(entry.description, 240),
      constituencies: entry.constituencies,
      totalConstituencies: entry.totalConstituencies,
      unmatchedCount: entry.unmatchedCount,
      thumb,
      interactiveUrl: entry.interactiveUrl,
      previousSlugs: entry.previousSlugs?.length ? entry.previousSlugs : undefined,
      grp
    });
  });
  writeJson('elections-list.json', {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    total: items.length,
    note: 'The Elections list only. Each record is opened from details/elections/ or details/election-contests/; elections.json has every field.',
    thumbnails,
    items
  }, { compact: true });
}

/**
 * @template {Keyed} R
 * @param {string} kind
 * @param {R[]} records
 * @param {((record: R) => object | null | undefined) | null} [enhance]
 * @param {{ prune?: boolean }} [options]
 */
export function writeDetailFiles(kind, records, enhance = null, options = {}) {
  const dir = path.join(DETAILS_DIR, kind);
  mkdirSync(dir, { recursive: true });
  const desiredFiles = new Set();
  for (const record of records) {
    const slug = record.slug || slugify(record.id || record.key || record.title);
    desiredFiles.add(`${slug}.json`);
  }
  if (options.prune) {
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.json') || desiredFiles.has(file)) continue;
      rmSync(path.join(dir, file), { force: true });
    }
  }
  for (const record of records) {
    const slug = record.slug || slugify(record.id || record.key || record.title);
    const extra = enhance ? compactObject(enhance(record) || {}) : {};
    writeJson(path.join('details', kind, `${slug}.json`), { schemaVersion: 1, generatedAt: GENERATED_AT, item: compactObject({ ...record, ...extra }) });
  }
}

/**
 * @param {Keyed[]} records
 * @returns {Map<string, string>}
 */
export function buildSourceDetailShardAssignments(records) {
  const assignments = new Map();
  const sortedRecords = [...records].sort((a, b) => sourceDetailSlug(a).localeCompare(sourceDetailSlug(b)));
  for (const [index, record] of sortedRecords.entries()) {
    const shardIndex = Math.floor(index / SOURCE_DETAIL_SHARD_SIZE);
    const shardName = `sources-${String(shardIndex).padStart(3, '0')}.json`;
    for (const key of sourceDetailKeys(record)) assignments.set(key, shardName);
  }
  return assignments;
}

/**
 * @param {Keyed} record
 */
function sourceDetailSlug(record) {
  return record.slug || slugify(record.id || record.key || record.title);
}

/**
 * @param {Keyed} record
 */
function sourceDetailKeys(record) {
  return [sourceDetailSlug(record), record.id, record.key]
    .filter(Boolean)
    .map((value) => String(value).toLowerCase());
}

/**
 * @param {Keyed} record
 * @param {Map<string, string> | null} [assignments]
 */
function sourceShardNameForRecord(record, assignments = null) {
  if (assignments) {
    for (const key of sourceDetailKeys(record)) {
      const shardName = assignments.get(key);
      if (shardName) return shardName;
    }
  }
  return 'sources-misc.json';
}

/**
 * Delete only the shard files a run did not produce.
 *
 * Shard directories used to be removed wholesale before regeneration, which defeated
 * preserveGeneratedAtWhenPayloadMatches: with no file on disk to compare against, every
 * shard was rewritten with a fresh generatedAt whether or not its contents had changed.
 * A single build then produced hundreds of timestamp-only diffs, which buries real
 * changes and makes a bulk `git checkout` look like a routine tidy-up rather than the
 * destructive operation it is.
 * @param {string} dir
 * @param {Set<string>} desiredFiles
 */
function pruneStaleShards(dir, desiredFiles) {
  if (!existsSync(dir)) return;
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.json') || desiredFiles.has(file)) continue;
    rmSync(path.join(dir, file), { force: true });
  }
}

/**
 * @template {Keyed} R
 * @param {R[]} records
 * @param {((record: R) => object | null | undefined) | null} [enhance]
 * @param {Map<string, string> | null} [assignments]
 */
export function writeSourceDetailShards(records, enhance = null, assignments = null) {
  const legacyDir = path.join(DETAILS_DIR, 'sources');
  const shardDir = path.join(DETAILS_DIR, SOURCE_DETAIL_SHARD_DIR);
  const shardAssignments = assignments || buildSourceDetailShardAssignments(records);
  rmSync(legacyDir, { recursive: true, force: true });
  mkdirSync(shardDir, { recursive: true });

  const sortedRecords = [...records].sort((a, b) => sourceDetailSlug(a).localeCompare(sourceDetailSlug(b)));
  const byShard = new Map();
  for (const record of sortedRecords) {
    const shardName = sourceShardNameForRecord(record, shardAssignments);
    if (!byShard.has(shardName)) byShard.set(shardName, []);
    const extra = enhance ? compactObject(enhance(record) || {}) : {};
    byShard.get(shardName).push(compactObject({ ...record, ...extra }));
  }

  for (const [shardName, items] of [...byShard.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    writeJson(path.join('details', SOURCE_DETAIL_SHARD_DIR, shardName), {
      schemaVersion: 1,
      generatedAt: GENERATED_AT,
      kind: 'sources',
      shard: shardName,
      total: items.length,
      items
    });
  }
  pruneStaleShards(shardDir, new Set(byShard.keys()));
}

/**
 * @param {unknown[]} records
 */
export function writePersonIndexShards(records) {
  const shardDir = path.join(OUT_DIR, PERSON_INDEX_SHARD_DIR);
  mkdirSync(shardDir, { recursive: true });
  const shards = [];
  for (let index = 0; index < records.length; index += PERSON_INDEX_SHARD_SIZE) {
    const shardIndex = Math.floor(index / PERSON_INDEX_SHARD_SIZE);
    const shardName = `persons-${String(shardIndex).padStart(3, '0')}.json`;
    const items = records.slice(index, index + PERSON_INDEX_SHARD_SIZE);
    writeJson(path.join(PERSON_INDEX_SHARD_DIR, shardName), {
      schemaVersion: 1,
      generatedAt: GENERATED_AT,
      kind: 'person-index',
      shard: shardName,
      total: items.length,
      items
    });
    shards.push({
      name: shardName,
      url: `/data/browse/${PERSON_INDEX_SHARD_DIR}/${shardName}`,
      count: items.length
    });
  }
  pruneStaleShards(shardDir, new Set(shards.map((shard) => shard.name)));
  return shards;
}

/**
 * @param {unknown[]} records
 */
export function writeRegisterInterestIndexShards(records) {
  const shardDir = path.join(OUT_DIR, REGISTER_INTEREST_INDEX_SHARD_DIR);
  mkdirSync(shardDir, { recursive: true });
  const shards = [];
  for (let index = 0; index < records.length; index += REGISTER_INTEREST_INDEX_SHARD_SIZE) {
    const shardIndex = Math.floor(index / REGISTER_INTEREST_INDEX_SHARD_SIZE);
    const shardName = `register-interests-${String(shardIndex).padStart(3, '0')}.json`;
    const items = records.slice(index, index + REGISTER_INTEREST_INDEX_SHARD_SIZE);
    writeJson(path.join(REGISTER_INTEREST_INDEX_SHARD_DIR, shardName), {
      schemaVersion: 1,
      generatedAt: GENERATED_AT,
      kind: 'register-interest-index',
      shard: shardName,
      total: items.length,
      items
    });
    shards.push({
      name: shardName,
      url: `/data/browse/${REGISTER_INTEREST_INDEX_SHARD_DIR}/${shardName}`,
      count: items.length
    });
  }
  pruneStaleShards(shardDir, new Set(shards.map((shard) => shard.name)));
  return shards;
}

/**
 * @param {unknown[]} records
 */
export function writeSourceIndexShards(records) {
  const shardDir = path.join(OUT_DIR, SOURCE_INDEX_SHARD_DIR);
  // Not removed wholesale first (see pruneStaleShards): with the old files gone, every shard
  // took a fresh generatedAt, so all nine changed on every build and were re-uploaded to R2
  // on every publish whatever had changed.
  mkdirSync(shardDir, { recursive: true });
  const shards = [];
  for (let index = 0; index < records.length; index += SOURCE_INDEX_SHARD_SIZE) {
    const shardIndex = Math.floor(index / SOURCE_INDEX_SHARD_SIZE);
    const shardName = `sources-${String(shardIndex).padStart(3, '0')}.json`;
    const items = records.slice(index, index + SOURCE_INDEX_SHARD_SIZE);
    writeJson(path.join(SOURCE_INDEX_SHARD_DIR, shardName), {
      schemaVersion: 1,
      generatedAt: GENERATED_AT,
      kind: 'source-index',
      shard: shardName,
      total: items.length,
      items
    }, { compact: true });
    shards.push({
      name: shardName,
      url: `/data/browse/${SOURCE_INDEX_SHARD_DIR}/${shardName}`,
      count: items.length
    });
  }
  pruneStaleShards(shardDir, new Set(shards.map((shard) => shard.name)));
  return shards;
}

/**
 * @param {SourceRecord} record
 * @param {Map<string, string> | null} [assignments]
 */
export function compactSourceIndexRecord(record, assignments = null) {
  const slug = sourceDetailSlug(record);
  // Bulk homogeneous source tranches (census statistical cubes; local-authority /
  // open-data source-download records) carry a slim search-index entry — full metadata
  // lives in the detail shard. Keeps the aggregate sources.json index under the 25 MB
  // Pages/file limit as these corpora grow.
  if (typeof record.id === 'string'
    && (record.id.startsWith('approved-publication:census-')
      || record.id.startsWith('approved-publication:la-source-'))) {
    // Minimal search-index entry — full metadata (subtitle, approval, publicationStatus,
    // proposedBrowsePath, references, …) lives in the detail shard. sources.json is a
    // build/tooling artifact (not runtime-fetched), so this only needs the fields search
    // + validators consume; keeps the aggregate index under the 25 MB Pages/file limit.
    return compactObject({
      id: record.id,
      slug,
      type: record.type,
      title: record.title,
      category: record.category,
      date: record.date,
      provider: normalizeArray(record.provider),
      license: record.license,
      approval: compactApprovalSummary(record.approval),
      keywords: normalizeArray(record.keywords).slice(0, 4),
      previousSlugs: record.previousSlugs,
      mergedFrom: record.mergedFrom,
      browseUrl: record.browseUrl,
      detailUrl: `/data/browse/details/${SOURCE_DETAIL_SHARD_DIR}/${sourceShardNameForRecord(record, assignments)}`
    });
  }
  return compactObject({
    id: record.id,
    slug,
    type: record.type,
    title: record.title,
    subtitle: record.subtitle,
    category: record.category,
    date: record.date,
    provider: normalizeArray(record.provider),
    description: truncateText(record.description || '', 360),
    url: record.url,
    thumbnail: record.thumbnail,
    status: record.status,
    statusChips: normalizeArray(record.statusChips).slice(0, 8),
    sourceHierarchy: normalizeArray(record.sourceHierarchy).slice(0, 8),
    viewport: compactViewportSummary(record.viewport),
    shortCitation: record.shortCitation,
    publicationStatus: record.publicationStatus,
    approval: compactApprovalSummary(record.approval),
    proposedBrowsePath: record.proposedBrowsePath,
    variantOf: record.variantOf,
    parentId: record.parentId,
    parentTitle: record.parentTitle,
    relationship: record.relationship,
    sourceMapId: record.sourceMapId,
    duplicateCount: record.duplicateCount,
    license: record.license,
    referenceCount: normalizeArray(record.references).length,
    downloadCount: normalizeArray(record.downloads).length,
    relatedRecords: normalizeArray(record.relatedRecords).slice(0, 5),
    keywords: normalizeArray(record.keywords).slice(0, 16),
    // A record that stands for several listings of one work (mergeDuplicateSources): their
    // addresses still open it, and the publication validators find their ids here.
    previousSlugs: record.previousSlugs,
    mergedFrom: record.mergedFrom,
    interactiveUrl: record.interactiveUrl,
    browseUrl: record.browseUrl,
    detailUrl: `/data/browse/details/${SOURCE_DETAIL_SHARD_DIR}/${sourceShardNameForRecord(record, assignments)}`
  });
}

/**
 * @param {RegisterInterestRecord} record
 */
export function compactRegisterInterestIndexRecord(record) {
  return compactObject({
    id: record.id,
    slug: record.slug,
    type: record.type,
    recordKind: record.recordKind,
    title: record.title,
    category: record.category,
    categories: normalizeArray(record.categories).slice(0, 20),
    categoryCount: record.categoryCount,
    date: record.date,
    description: truncateText(record.description || record.interestSummary || '', 140),
    memberType: record.memberType,
    memberName: record.memberName,
    personSlug: record.personSlug,
    electedBody: record.electedBody,
    chamber: record.chamber,
    constituency: record.constituency,
    constituencies: normalizeArray(record.constituencies).slice(0, 12),
    parties: normalizeArray(record.parties).slice(0, 12),
    interestCount: record.interestCount,
    nonNilInterestCount: record.nonNilInterestCount,
    hasNilInterests: record.hasNilInterests,
    sourceKind: record.sourceKind,
    sourceKinds: normalizeArray(record.sourceKinds).slice(0, 5),
    sourceCount: record.sourceCount,
    duplicateSourceRowCount: record.duplicateSourceRowCount,
    // The addresses this record had before (another member's garbled name, an edition's wrong date):
    // the loader makes the redirects from them (register_entries_aliases).
    previousSlugs: record.previousSlugs,
    dateStart: record.dateStart,
    dateEnd: record.dateEnd,
    isNone: record.isNone,
    detailUrl: record.detailUrl
  });
}

/**
 * @param {Viewport | null | undefined} viewport
 */
function compactViewportSummary(viewport) {
  if (!viewport || typeof viewport !== 'object') return null;
  return compactObject({
    status: viewport.status,
    supportedViewportTypes: normalizeArray(viewport.supportedViewportTypes).slice(0, 8),
    canonicalDatasetUrl: viewport.canonicalDatasetUrl,
    internetArchiveUrl: viewport.internetArchiveUrl,
    waybackUrl: viewport.waybackUrl
  });
}

/**
 * @param {Approval | null | undefined} approval
 */
function compactApprovalSummary(approval) {
  if (!approval || typeof approval !== 'object') return approval || null;
  return compactObject({
    recommendedAction: approval.recommendedAction,
    stagingId: approval.stagingId,
    confidence: approval.confidence,
    sourceType: approval.sourceType,
    provider: approval.provider
  });
}
