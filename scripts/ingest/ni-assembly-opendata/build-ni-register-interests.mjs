#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { decodePage } from '../../lib/decode-page.mjs';
import { titleCaseName } from '../../lib/title-case-name.mjs';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { headingGuard, joinedHeading, memberHeadingParts, pageBlocks } from './register-reader.mjs';
import { formerRegisterRecords, titlePageDate } from './register-title-dates.mjs';

const ROOT = process.cwd();
const SCRATCH_DIR = path.join(ROOT, 'tmp', 'ni-assembly-registers');
const INVENTORY_PATH = path.join(SCRATCH_DIR, 'register-document-inventory.json');
const OUTPUT_SOURCE_PATH = path.join(ROOT, 'data', 'database', 'ni-register-sources.json');
const OUTPUT_INTEREST_PATH = path.join(ROOT, 'data', 'database', 'ni-register-interests.json');
const OUTPUT_INTEREST_SHARD_DIR = path.join(ROOT, 'data', 'database', 'ni-register-interests');
const OUTPUT_CANONICAL_INTEREST_SHARD_DIR = path.join(ROOT, 'data', 'database', 'ni-register-canonical-interests');
const OUTPUT_BROWSE_REGISTER_SHARD_DIR = path.join(ROOT, 'data', 'database', 'ni-register-browse-records');
const PDF_TEXT_SCRIPT = path.join(ROOT, 'tools', 'extract-pdf-text.py');
const STRUCTURED_DATA_URL = '/data/database/ni-register-interests.json';
const GENERATED_AT = new Date().toISOString();
const INTEREST_SHARD_SIZE = 750;
const BROWSE_REGISTER_SHARD_TARGET_BYTES = 24 * 1024 * 1024; // budget ceiling exposed to the validator (< 25 MB Pages limit)
const BROWSE_REGISTER_SHARD_PACK_TARGET_BYTES = 16 * 1024 * 1024; // smaller pack target: re-shards to ~16 MB with headroom under the ceiling
/** The marks of HTML's accented letters. */
const ACCENTS = /** @type {const} */ ({ acute: '\u0301', grave: '\u0300', circ: '\u0302', uml: '\u0308', cedil: '\u0327', tilde: '\u0303' });
/**
 * Editions held and not read, so that none of their entries is on the site: any other edition with no
 * member stops the build. register2.htm is the fifth edition as updated on 14 October 2009, whose
 * headings stand in two tags.
 */
const EDITIONS_NOT_READ = new Set(['https://archive.niassembly.gov.uk/members/expenses/register2.htm']);
/**
 * Editions read whole and held back. register.htm, the third edition (26 November 2001), prints members'
 * addresses with house numbers, some of them homes: it waits for the owner's decision (28 December 2026).
 * Until then it gave two members one false entry each. Without its line here its 108 members are published.
 */
const EDITIONS_HELD_BACK = new Set(['https://archive.niassembly.gov.uk/members/expenses/register.htm']);
/** What the reader could not take, one line each: any stops the build. @type {string[]} */
const unreadHeadings = [];
/** The member headings read in each edition, by the edition's address. @type {Map<string, string[]>} */
const registerMembers = new Map();
/** Each edition's date, by its address. @type {Map<string, string | null>} */
const editionDates = new Map();
/** The headings of a page that are neither a member nor a category, and how often. @type {Map<string, number>} */
const pageHeadings = new Map();
const PDF_EMPTY_INTEREST_TEXT = 'No registrable interests included under this category in the PDF text.';

/**
 * One scraped source in register-document-inventory.json.
 * @typedef {{ url: string, finalUrl?: string, sourcePageId: string, sourcePageUrl?: string, kind?: string, title?: string, linkText?: string,
 *   localPath?: string, contentType?: string, httpStatus?: number, bytes?: number, sha256?: string, lastModified?: string, ok?: boolean }} InventoryRecord
 * @typedef {{ records?: InventoryRecord[], byKind?: Record<string, number>, downloadedBytes?: number }} Inventory
 * A supplied MP CSV extract's summary.
 * @typedef {{ filteredRows?: number, matchedNiMembersInCsv?: number, totalCsvRows?: number, members?: { earliest_declaration?: string, latest_declaration?: string }[] }} MpSummary
 */
/**
 * An object with its null, undefined and empty fields dropped (compactObject).
 * @template T
 * @typedef {{ [K in keyof T]?: NonNullable<T[K]> }} Compact
 */
/**
 * A source row: one interest as one source states it (the API, an HTML or PDF edition, an MP CSV).
 * @typedef {{ id?: string, type?: string, memberName?: string, memberType?: string, chamber?: string, jurisdiction?: string, memberId?: string,
 *   publicWhipId?: string, constituency?: string, constituencies?: string[], parties?: string[], provider?: string[], keywords?: unknown[],
 *   category?: string, categoryId?: string, categoryNumber?: number, interestText?: string, isNone?: boolean, date?: string, editionDate?: string,
 *   startDate?: string, earliestDeclaration?: string, latestDeclaration?: string, sourceKind?: string, sourceRecordId?: string, sourceTitle?: string,
 *   sourceUrl?: string, sourcePageStart?: number, sourcePageEnd?: number, extractionMethod?: string, extractionConfidence?: string,
 *   sourceExtractIds?: string[], sourceExtracts?: { id?: string, sourceFile?: string, title?: string }[], [field: string]: unknown }} InterestRow
 * @typedef {ReturnType<typeof canonicalSourceRef>} SourceRef
 * @typedef {{ memberName?: string, heading?: string, constituency?: string }} MemberHeading
 * @typedef {{ page?: number | string, text?: string }} PdfPage
 * @typedef {{ page: number, text: string }} PdfLine
 * One row of the current register's JSON API.
 * @typedef {{ RegisterEntry?: string, registerEntry?: string, RegisterCategory?: string, registerCategory?: string, MemberName?: string, memberName?: string,
 *   RegisterEntryStartDate?: string, registerEntryStartDate?: string, PersonId?: number | string, RegisterCategoryId?: number | string }} ApiRow
 */

/** @type {Record<string, string>} */
const START_PAGES = {
  current: 'https://www.niassembly.gov.uk/your-mlas/register-of-interests/',
  archive: 'https://archive.niassembly.gov.uk/members/expenses/register_home.htm'
};

const MP_EXTRACTS = [
  {
    id: 'full-csv',
    title: 'Northern Ireland MPs extracted from supplied Westminster register CSV',
    sourceFile: 'register_of_interests.csv',
    path: path.join(SCRATCH_DIR, 'register-of-interests-ni-mps.csv'),
    summaryPath: path.join(SCRATCH_DIR, 'register-of-interests-ni-mps-summary.json')
  },
  {
    id: 'recent-csv-1',
    title: 'Northern Ireland MPs extracted from supplied Westminster register CSV 1',
    sourceFile: 'register_of_interests (1).csv',
    path: path.join(SCRATCH_DIR, 'register-of-interests-1-ni-mps.csv'),
    summaryPath: path.join(SCRATCH_DIR, 'register-of-interests-1-ni-mps-summary.json')
  },
  {
    id: 'recent-csv-2',
    title: 'Northern Ireland MPs extracted from supplied Westminster register CSV 2',
    sourceFile: 'register_of_interests (2).csv',
    path: path.join(SCRATCH_DIR, 'register-of-interests-2-ni-mps.csv'),
    summaryPath: path.join(SCRATCH_DIR, 'register-of-interests-2-ni-mps-summary.json')
  }
];

main();

function main() {
  if (!existsSync(INVENTORY_PATH)) {
    throw new Error(`Missing ${path.relative(ROOT, INVENTORY_PATH)}. Run the NI Assembly register scraper before building this sidecar.`);
  }

  const inventory = /** @type {Inventory} */ (readJson(INVENTORY_PATH));
  const inventoryRecords = normalizeArray(inventory.records);
  /** @type {Map<string | undefined, string>} */
  const sourceIdByInventoryUrl = new Map();
  const sources = buildSourceRecords(inventory, inventoryRecords, sourceIdByInventoryUrl);
  const currentAssemblyInterests = buildCurrentAssemblyInterests(inventoryRecords, sourceIdByInventoryUrl);
  const historicalAssemblyInterests = buildHistoricalAssemblyHtmlInterests(inventoryRecords, sourceIdByInventoryUrl);
  const historicalAssemblyPdfInterests = buildHistoricalAssemblyPdfInterests(inventoryRecords, sourceIdByInventoryUrl);
  // For a check of the readings against the editions: --members <file> writes them and stops.
  const membersOut = process.argv.indexOf('--members') > 0 ? process.argv[process.argv.indexOf('--members') + 1] : null;
  if (membersOut) {
    writeFileSync(membersOut, JSON.stringify({ members: Object.fromEntries(registerMembers), pageHeadings: Object.fromEntries(pageHeadings), unread: unreadHeadings }, null, 1));
    return;
  }
  if (unreadHeadings.length) {
    throw new Error(`Register of interests: ${unreadHeadings.length} place(s) where a member's heading may be unread, so entries would be filed under the member before it. Teach register-reader.mjs the heading:\n${unreadHeadings.slice(0, 40).join('\n')}`);
  }
  const mpInterests = buildMpInterests();
  const interests = [
    ...currentAssemblyInterests,
    ...historicalAssemblyInterests,
    ...historicalAssemblyPdfInterests,
    ...mpInterests
  ].sort(sortInterests);

  const interestShards = writeInterestShards(interests);
  const canonicalInterests = buildCanonicalInterests(interests).sort(sortInterests);
  const canonicalInterestShards = writeCanonicalInterestShards(canonicalInterests);
  const browseRegisterRecords = buildBrowseRegisterRecords(interests).sort(sortBrowseRegisterRecords);
  const browseRegisterShards = writeBrowseRegisterShards(browseRegisterRecords);
  const sourcePayload = {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    title: 'Northern Ireland register of interests source records',
    summary: compactObject({
      scrapedAssemblySourceCount: inventoryRecords.length,
      sourceRecordCount: sources.length,
      assemblyCurrentSourceUrl: START_PAGES['current'],
      assemblyArchiveSourceUrl: START_PAGES['archive'],
      mpExtractCount: MP_EXTRACTS.length
    }),
    sources
  };

  const interestPayload = {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    title: 'Northern Ireland register of interests structured data',
    detailLayout: 'sharded',
    shardSize: INTEREST_SHARD_SIZE,
    shardDir: '/data/database/ni-register-interests',
    canonicalLayout: 'sharded',
    canonicalShardSize: INTEREST_SHARD_SIZE,
    canonicalShardDir: '/data/database/ni-register-canonical-interests',
    browseLayout: 'sharded',
    browseShardSize: INTEREST_SHARD_SIZE,
    browseShardMaxBytes: BROWSE_REGISTER_SHARD_TARGET_BYTES,
    browseShardDir: '/data/database/ni-register-browse-records',
    summary: compactObject({
      totalInterests: interests.length,
      totalSourceRows: interests.length,
      totalCanonicalInterests: canonicalInterests.length,
      totalBrowseRegisterRecords: browseRegisterRecords.length,
      duplicateSourceRowsMerged: interests.length - canonicalInterests.length,
      assemblyCurrentApiInterests: currentAssemblyInterests.length,
      assemblyHistoricalHtmlInterests: historicalAssemblyInterests.length,
      assemblyHistoricalPdfInterests: historicalAssemblyPdfInterests.length,
      mpInterests: mpInterests.length,
      assemblySourceRecords: inventoryRecords.length,
      mpExtracts: MP_EXTRACTS.length,
      pdfSourceRecords: inventoryRecords.filter((record) => record.kind === 'pdf').length,
      note: 'Structured MLA rows are extracted from the current provider JSON API, historical HTML register pages, and PDF register editions. NI MP rows are extracted from the supplied CSV files after NI-only filtering.'
    }),
    // The members' headings read in each edition, a nil return's too (the check holds them to the Assembly's size).
    editions: inventoryRecords.flatMap((record) => {
      const url = String(record.finalUrl || record.url);
      const members = registerMembers.get(url)?.length;
      return members && !EDITIONS_HELD_BACK.has(url) ? [{ url, date: editionDates.get(url), members }] : [];
    }),
    shards: interestShards,
    canonicalShards: canonicalInterestShards,
    browseShards: browseRegisterShards
  };

  writeJson(OUTPUT_SOURCE_PATH, sourcePayload);
  writeJson(OUTPUT_INTEREST_PATH, interestPayload);

  console.log(`NI register sources written: ${path.relative(ROOT, OUTPUT_SOURCE_PATH)} (${sources.length} records)`);
  console.log(`NI register interests written: ${path.relative(ROOT, OUTPUT_INTEREST_PATH)} (${interests.length} records)`);
  console.log(`- Canonical Browse interests: ${canonicalInterests.length}`);
  console.log(`- Grouped Browse register records: ${browseRegisterRecords.length}`);
  console.log(`- Duplicate source rows merged: ${interests.length - canonicalInterests.length}`);
  console.log(`- Current MLA API rows: ${currentAssemblyInterests.length}`);
  console.log(`- Historical MLA HTML rows: ${historicalAssemblyInterests.length}`);
  console.log(`- Historical MLA PDF rows: ${historicalAssemblyPdfInterests.length}`);
  console.log(`- NI MP rows: ${mpInterests.length}`);
}

/** @param {Inventory} inventory @param {InventoryRecord[]} inventoryRecords @param {Map<string | undefined, string>} sourceIdByInventoryUrl */
function buildSourceRecords(inventory, inventoryRecords, sourceIdByInventoryUrl) {
  /** @type {Record<string, unknown>[]} */
  const records = [];
  records.push(compactObject({
    id: 'ni-register:assembly:collection',
    slug: 'ni-register-assembly-collection',
    type: 'register-source-collection',
    title: 'Northern Ireland Assembly Register of Members Interests',
    subtitle: `${inventoryRecords.length} scraped source records`,
    category: 'Registers of interests',
    date: null,
    provider: ['Northern Ireland Assembly'],
    description: 'Public current and archived Northern Ireland Assembly register of interests pages, HTML editions, PDF editions, and machine-readable API payloads.',
    url: START_PAGES['current'],
    references: [
      { label: 'Current NI Assembly register page', url: START_PAGES['current'] },
      { label: 'Archived NI Assembly register page', url: START_PAGES['archive'] }
    ],
    downloads: [
      { label: 'Structured NI register interest data', url: STRUCTURED_DATA_URL, type: 'json' }
    ],
    keywords: ['register of interests', 'MLA', 'Northern Ireland Assembly', 'standards', 'transparency'],
    sourceHierarchy: ['Browse', 'Registers of interests', 'Northern Ireland Assembly'],
    status: 'Structured',
    statusChips: ['Source inventory', 'Structured current API', 'Historical HTML parsed'],
    sourceItems: [
      {
        kind: 'scrape-inventory',
        sourceCount: inventoryRecords.length,
        htmlCount: inventory.byKind?.['html'] || 0,
        pdfCount: inventory.byKind?.['pdf'] || 0,
        jsonCount: inventory.byKind?.['json'] || 0,
        xmlCount: inventory.byKind?.['xml'] || 0,
        downloadedBytes: inventory.downloadedBytes || null
      }
    ]
  }));

  for (const record of inventoryRecords) {
    const source = assemblyInventorySourceRecord(record);
    records.push(source);
    // a source record always has its id
    sourceIdByInventoryUrl.set(record.url, /** @type {string} */ (source.id));
    sourceIdByInventoryUrl.set(record.finalUrl || record.url, /** @type {string} */ (source.id));
  }

  records.push(compactObject({
    id: 'ni-register:mp:collection',
    slug: 'ni-register-mp-collection',
    type: 'register-source-collection',
    title: 'Northern Ireland MPs register of interests extracts',
    subtitle: `${MP_EXTRACTS.length} supplied CSV extracts filtered to NI MPs`,
    category: 'Registers of interests',
    provider: ['UK Parliament', 'TheyWorkForYou/Public Whip derived identifiers'],
    description: 'Filtered extracts from the supplied Westminster register CSV files, retaining only MPs matched to Northern Ireland House of Commons constituencies.',
    references: [
      { label: 'Structured NI register interest data', url: STRUCTURED_DATA_URL }
    ],
    downloads: [
      { label: 'Structured NI register interest data', url: STRUCTURED_DATA_URL, type: 'json' }
    ],
    keywords: ['register of interests', 'MP', 'Northern Ireland', 'House of Commons', 'Westminster'],
    sourceHierarchy: ['Browse', 'Registers of interests', 'Northern Ireland MPs'],
    status: 'Structured',
    statusChips: ['CSV filtered', 'NI MPs only'],
    sourceItems: MP_EXTRACTS.map((extract) => {
      const summary = existsSync(extract.summaryPath) ? /** @type {MpSummary} */ (readJson(extract.summaryPath)) : {};
      return compactObject({
        id: extract.id,
        sourceFile: extract.sourceFile,
        filteredRows: summary.filteredRows,
        matchedNiMembersInCsv: summary.matchedNiMembersInCsv,
        totalCsvRows: summary.totalCsvRows
      });
    })
  }));

  for (const extract of MP_EXTRACTS) {
    const summary = existsSync(extract.summaryPath) ? /** @type {MpSummary} */ (readJson(extract.summaryPath)) : {};
    records.push(compactObject({
      id: `ni-register:mp:${extract.id}`,
      slug: `ni-register-mp-${slugify(extract.id)}`,
      type: 'register-source-dataset',
      title: extract.title,
      subtitle: compactJoin([extract.sourceFile, summary.filteredRows ? `${summary.filteredRows} NI-only rows` : null]),
      category: 'Registers of interests',
      provider: ['UK Parliament', 'TheyWorkForYou/Public Whip derived identifiers'],
      description: 'A generated NI-only extract from a supplied Westminster register of interests CSV. England, Scotland, and Wales MPs are excluded by matching member names to local Northern Ireland Westminster election winners.',
      references: [
        { label: 'Structured NI register interest data', url: STRUCTURED_DATA_URL }
      ],
      downloads: [
        { label: 'Structured NI register interest data', url: STRUCTURED_DATA_URL, type: 'json' }
      ],
      keywords: ['register of interests', 'MP', 'Northern Ireland', 'CSV extract'],
      sourceHierarchy: ['Browse', 'Registers of interests', 'Northern Ireland MPs', extract.sourceFile],
      status: 'Structured',
      statusChips: ['CSV filtered', 'NI MPs only'],
      sourceItems: [
        compactObject({
          id: extract.id,
          sourceFile: extract.sourceFile,
          totalCsvRows: summary.totalCsvRows,
          matchedNiMembersInCsv: summary.matchedNiMembersInCsv,
          filteredRows: summary.filteredRows,
          declarationDateStart: summary.members ? minString(summary.members.map((member) => member.earliest_declaration)) : null,
          declarationDateEnd: summary.members ? maxString(summary.members.map((member) => member.latest_declaration)) : null,
          filterBasis: 'Matched to Northern Ireland Westminster election winners from local election result bundles.'
        })
      ]
    }));
  }

  return records.sort(sortByTitle);
}

/** @param {unknown[]} interests */
function writeInterestShards(interests) {
  rmSync(OUTPUT_INTEREST_SHARD_DIR, { recursive: true, force: true });
  mkdirSync(OUTPUT_INTEREST_SHARD_DIR, { recursive: true });
  const shards = [];
  for (let index = 0; index < interests.length; index += INTEREST_SHARD_SIZE) {
    const shardIndex = Math.floor(index / INTEREST_SHARD_SIZE);
    const shardName = `ni-register-interests-${String(shardIndex).padStart(3, '0')}.json`;
    const shardItems = interests.slice(index, index + INTEREST_SHARD_SIZE);
    writeJson(path.join(OUTPUT_INTEREST_SHARD_DIR, shardName), {
      schemaVersion: 1,
      generatedAt: GENERATED_AT,
      kind: 'ni-register-interests',
      shard: shardName,
      total: shardItems.length,
      interests: shardItems
    });
    shards.push({
      name: shardName,
      url: `/data/database/ni-register-interests/${shardName}`,
      count: shardItems.length
    });
  }
  return shards;
}

/** @param {unknown[]} interests */
function writeCanonicalInterestShards(interests) {
  rmSync(OUTPUT_CANONICAL_INTEREST_SHARD_DIR, { recursive: true, force: true });
  mkdirSync(OUTPUT_CANONICAL_INTEREST_SHARD_DIR, { recursive: true });
  const shards = [];
  for (let index = 0; index < interests.length; index += INTEREST_SHARD_SIZE) {
    const shardIndex = Math.floor(index / INTEREST_SHARD_SIZE);
    const shardName = `ni-register-canonical-interests-${String(shardIndex).padStart(3, '0')}.json`;
    const shardItems = interests.slice(index, index + INTEREST_SHARD_SIZE);
    writeJson(path.join(OUTPUT_CANONICAL_INTEREST_SHARD_DIR, shardName), {
      schemaVersion: 1,
      generatedAt: GENERATED_AT,
      kind: 'ni-register-canonical-interests',
      shard: shardName,
      total: shardItems.length,
      interests: shardItems
    });
    shards.push({
      name: shardName,
      url: `/data/database/ni-register-canonical-interests/${shardName}`,
      count: shardItems.length
    });
  }
  return shards;
}

/** @param {unknown[]} records */
function writeBrowseRegisterShards(records) {
  rmSync(OUTPUT_BROWSE_REGISTER_SHARD_DIR, { recursive: true, force: true });
  mkdirSync(OUTPUT_BROWSE_REGISTER_SHARD_DIR, { recursive: true });
  const shards = [];
  let index = 0;
  let shardIndex = 0;
  while (index < records.length) {
    const shardName = `ni-register-browse-records-${String(shardIndex).padStart(3, '0')}.json`;
    const shardItems = findByteBudgetedBrowseShard(records, index, shardName);
    const payload = browseRegisterShardPayload(shardName, shardItems);
    const bytes = Buffer.byteLength(`${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    if (bytes > BROWSE_REGISTER_SHARD_PACK_TARGET_BYTES) {
      throw new Error(`NI register Browse shard ${shardName} is ${(bytes / 1024 / 1024).toFixed(2)} MB, over target`);
    }
    writeJson(path.join(OUTPUT_BROWSE_REGISTER_SHARD_DIR, shardName), payload);
    shards.push({
      name: shardName,
      url: `/data/database/ni-register-browse-records/${shardName}`,
      count: shardItems.length,
      bytes
    });
    index += shardItems.length;
    shardIndex += 1;
  }
  return shards;
}

/** @param {unknown[]} records @param {number} startIndex @param {string} shardName */
function findByteBudgetedBrowseShard(records, startIndex, shardName) {
  let low = startIndex + 1;
  let high = Math.min(records.length, startIndex + INTEREST_SHARD_SIZE);
  let best = low;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const shardItems = records.slice(startIndex, mid);
    const bytes = browseRegisterShardPayloadBytes(shardName, shardItems);
    if (bytes <= BROWSE_REGISTER_SHARD_PACK_TARGET_BYTES) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return records.slice(startIndex, best);
}

/** @param {string} shardName @param {unknown[]} shardItems */
function browseRegisterShardPayloadBytes(shardName, shardItems) {
  return Buffer.byteLength(`${JSON.stringify(browseRegisterShardPayload(shardName, shardItems), null, 2)}\n`, 'utf8');
}

/** @param {string} shardName @param {unknown[]} shardItems */
function browseRegisterShardPayload(shardName, shardItems) {
  return {
      schemaVersion: 1,
      generatedAt: GENERATED_AT,
      kind: 'ni-register-browse-records',
      shard: shardName,
      total: shardItems.length,
      interests: shardItems
    };
}

/** @param {InterestRow[]} sourceRows */
function buildBrowseRegisterRecords(sourceRows) {
  /** @type {Map<string, InterestRow[]>} */
  const groups = new Map();
  for (const row of sourceRows) {
    const electedBody = electedBodyForInterest(row);
    const date = registerRecordDate(row) || 'undated';
    const key = [
      canonicalMemberName(row.memberName),
      electedBody,
      date || 'undated'
    ].join('|');
    if (!groups.has(key)) groups.set(key, []);
    // the key was set on the line before
    /** @type {InterestRow[]} */ (groups.get(key)).push(row);
  }

  return [...groups.entries()].map(([key, rows]) => {
    const sortedRows = [...rows].sort(sortSourceRowsForCanonical);
    const representative = /** @type {InterestRow} */ (sortedRows[0]);
    const electedBody = electedBodyForInterest(representative);
    const date = registerRecordDate(representative) || 'undated';
    const interests = buildBrowseRecordInterestGroups(key, sortedRows);
    // every interest group has at least one row, so its sourceRefs list is kept
    const sourceRefs = interests.flatMap((interest) => /** @type {SourceRef[]} */ (interest.sourceRefs));
    const categories = uniqueCleanStrings(interests.map((interest) => interest.category));
    const sourceKinds = uniqueCleanStrings(sourceRefs.map((ref) => ref.sourceKind));
    const sourceRecordIds = uniqueCleanStrings(sourceRefs.map((ref) => ref.sourceRecordId));
    const sourceTitles = uniqueCleanStrings(sourceRefs.map((ref) => ref.sourceTitle));
    const sourceUrls = uniqueCleanStrings(sourceRefs.map((ref) => ref.sourceUrl));
    const memberName = representative.memberName;
    const constituencies = uniqueCleanStrings(sortedRows.flatMap((row) => normalizeArray(row.constituencies || row.constituency)));
    const parties = uniqueCleanStrings(sortedRows.flatMap((row) => normalizeArray(row.parties)));
    const nonNilInterestCount = interests.filter((interest) => !interest.isNone).length;
    const title = `${memberName} - ${electedBody} - ${date || 'Undated register'}`;
    const sourceCount = sourceRefs.length;
    const former = electedBody === 'Assembly' ? formerRegisterRecords(String(memberName || ''), date) : [];
    return compactObject({
      id: `ni-register-record:${shortHash(key)}`,
      previousSlugs: former.length ? former.map((was) => `ni-register-record-${shortHash([canonicalMemberName(was.memberName), electedBody, was.date].join('|'))}`) : null,
      type: 'register-interest',
      recordKind: 'politician-body-date-register',
      title,
      chamber: representative.chamber,
      electedBody,
      memberType: representative.memberType,
      jurisdiction: representative.jurisdiction,
      memberId: representative.memberId,
      publicWhipId: representative.publicWhipId,
      memberName,
      constituency: representative.constituency || constituencies[0] || null,
      constituencies,
      parties,
      date,
      dateStart: date,
      dateEnd: date,
      earliestDeclaration: minString(sortedRows.map((row) => row.earliestDeclaration || row.startDate || row.date)),
      latestDeclaration: maxString(sortedRows.map((row) => row.latestDeclaration || row.date)),
      categories,
      category: categories.length === 1 ? categories[0] : `${categories.length} categories`,
      categoryCount: categories.length,
      interestCount: interests.length,
      nonNilInterestCount,
      hasNilInterests: interests.some((interest) => interest.isNone),
      isNone: interests.length > 0 && nonNilInterestCount === 0,
      interests,
      interestSummary: summarizeBrowseRegisterInterests(interests),
      description: summarizeBrowseRegisterRecord(memberName, electedBody, date, interests, sourceRefs),
      sourceKind: sourceKinds[0],
      sourceKinds,
      sourceRecordIds,
      sourceTitles,
      sourceUrls,
      sourceCount,
      duplicateSourceRowCount: Math.max(0, sourceCount - interests.length),
      sourceRefs,
      sourceRowIds: sourceRefs.map((ref) => ref.sourceRowId),
      provider: uniqueCleanStrings(sortedRows.flatMap((row) => normalizeArray(row.provider))),
      extractionConfidence: sourceRefs.some((ref) => ref.extractionConfidence === 'high') ? 'high' : 'medium',
      extractionMethod: 'politician-body-date-grouping',
      keywords: uniqueCleanStrings([
        'register of interests',
        memberName,
        electedBody,
        representative.memberType,
        representative.chamber,
        representative.jurisdiction,
        representative.constituency,
        ...constituencies,
        ...parties,
        ...categories,
        ...sourceKinds
      ]).slice(0, 32)
    });
  });
}

/** @param {string} recordKey @param {InterestRow[]} rows */
function buildBrowseRecordInterestGroups(recordKey, rows) {
  /** @type {Map<string, InterestRow[]>} */
  const groups = new Map();
  for (const row of rows) {
    const key = [
      canonicalCategory(row.category),
      canonicalInterestText(row.interestText)
    ].join('|');
    if (!groups.has(key)) groups.set(key, []);
    // the key was set on the line before
    /** @type {InterestRow[]} */ (groups.get(key)).push(row);
  }

  return [...groups.entries()].map(([key, groupRows]) => {
    const sortedRows = [...groupRows].sort(sortSourceRowsForCanonical);
    const representative = /** @type {InterestRow} */ (sortedRows[0]);
    const sourceRefs = sortedRows.map((row) => canonicalSourceRef(row));
    const sourceKinds = uniqueCleanStrings(sourceRefs.map((ref) => ref.sourceKind));
    const sourceRecordIds = uniqueCleanStrings(sourceRefs.map((ref) => ref.sourceRecordId));
    const sourceTitles = uniqueCleanStrings(sourceRefs.map((ref) => ref.sourceTitle));
    const sourceUrls = uniqueCleanStrings(sourceRefs.map((ref) => ref.sourceUrl));
    return compactObject({
      id: `ni-register-record-interest:${shortHash(`${recordKey}|${key}`)}`,
      type: 'register-interest-entry',
      categoryId: representative.categoryId,
      categoryNumber: representative.categoryNumber,
      category: representative.category,
      interestText: representative.interestText,
      interestSummary: truncateText(representative.interestText, 500),
      isNone: sortedRows.every((row) => row.isNone),
      sourceCount: sourceRefs.length,
      duplicateSourceRowCount: Math.max(0, sourceRefs.length - 1),
      sourceKinds,
      sourceRecordIds,
      sourceTitles,
      sourceUrls,
      sourceRefs,
      sourceRowIds: sourceRefs.map((ref) => ref.sourceRowId),
      extractionConfidence: sourceRefs.some((ref) => ref.extractionConfidence === 'high') ? 'high' : 'medium'
    });
  }).sort(sortBrowseRecordInterests);
}

/** @param {InterestRow} row */
function electedBodyForInterest(row) {
  if (row.memberType === 'MP' || /House of Commons/i.test(row.chamber || '')) return 'House of Commons';
  return 'Assembly';
}

/** @param {InterestRow} row */
function registerRecordDate(row) {
  return row.editionDate || row.latestDeclaration || row.date || row.startDate || row.earliestDeclaration || null;
}

/** @param {{ categoryNumber?: unknown, category?: unknown, interestText?: unknown, id?: unknown }} a @param {{ categoryNumber?: unknown, category?: unknown, interestText?: unknown, id?: unknown }} b */
function sortBrowseRecordInterests(a, b) {
  return Number(a.categoryNumber || 999) - Number(b.categoryNumber || 999)
    || String(a.category || '').localeCompare(String(b.category || ''))
    || String(a.interestText || '').localeCompare(String(b.interestText || ''))
    || String(a.id || '').localeCompare(String(b.id || ''));
}

/** @param {{ date?: unknown, memberName?: unknown, electedBody?: unknown, id?: unknown }} a @param {{ date?: unknown, memberName?: unknown, electedBody?: unknown, id?: unknown }} b */
function sortBrowseRegisterRecords(a, b) {
  return sortableRegisterDate(b.date).localeCompare(sortableRegisterDate(a.date))
    || String(a.memberName || '').localeCompare(String(b.memberName || ''))
    || String(a.electedBody || '').localeCompare(String(b.electedBody || ''))
    || String(a.id || '').localeCompare(String(b.id || ''));
}

/** @param {unknown} value */
function sortableRegisterDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value) : '';
}

/** @param {{ isNone?: boolean, interestText?: string, category?: string }[]} interests */
function summarizeBrowseRegisterInterests(interests) {
  const nonNil = normalizeArray(interests).filter((interest) => !interest.isNone);
  const rows = nonNil.length ? nonNil : normalizeArray(interests);
  return rows.slice(0, 3).map((interest) => {
    const text = truncateText(interest.interestText || '', 120);
    return compactJoin([interest.category, text], ': ');
  }).filter(Boolean).join(' / ');
}

/** @param {unknown} memberName @param {string} electedBody @param {string} date @param {{ isNone?: boolean }[]} interests @param {unknown[]} sourceRefs */
function summarizeBrowseRegisterRecord(memberName, electedBody, date, interests, sourceRefs) {
  const count = normalizeArray(interests).length;
  const nonNil = normalizeArray(interests).filter((interest) => !interest.isNone).length;
  const sourceCount = normalizeArray(sourceRefs).length;
  const nilText = nonNil === 0 ? 'all nil/no-interest entries' : `${nonNil} non-nil ${nonNil === 1 ? 'entry' : 'entries'}`;
  return `${memberName} ${electedBody} register record for ${date || 'an undated register'} with ${count} grouped ${count === 1 ? 'interest' : 'interests'} (${nilText}) and ${sourceCount} source ${sourceCount === 1 ? 'row' : 'rows'}.`;
}

/** @param {InterestRow[]} sourceRows */
function buildCanonicalInterests(sourceRows) {
  /** @type {Map<string, InterestRow[]>} */
  const groups = new Map();
  for (const row of sourceRows) {
    const key = canonicalInterestKey(row);
    if (!groups.has(key)) groups.set(key, []);
    // the key was set on the line before
    /** @type {InterestRow[]} */ (groups.get(key)).push(row);
  }

  return [...groups.entries()].map(([key, rows]) => {
    const sortedRows = [...rows].sort(sortSourceRowsForCanonical);
    const representative = /** @type {InterestRow} */ (sortedRows[0]);
    const sourceRefs = sortedRows.map(canonicalSourceRef);
    const dates = uniqueCleanStrings(sourceRefs.map((ref) => ref.date || ref.editionDate));
    const sourceKinds = uniqueCleanStrings(sourceRefs.map((ref) => ref.sourceKind));
    const sourceRecordIds = uniqueCleanStrings(sourceRefs.map((ref) => ref.sourceRecordId));
    const sourceTitles = uniqueCleanStrings(sourceRefs.map((ref) => ref.sourceTitle));
    const sourceUrls = uniqueCleanStrings(sourceRefs.map((ref) => ref.sourceUrl));
    const category = representative.category;
    const memberName = representative.memberName;
    const dateStart = minString(dates);
    const dateEnd = maxString(dates);
    return compactObject({
      id: `ni-register-canonical-interest:${shortHash(key)}`,
      type: 'register-interest',
      canonicalKey: key,
      chamber: representative.chamber,
      memberType: representative.memberType,
      jurisdiction: representative.jurisdiction,
      memberId: representative.memberId,
      publicWhipId: representative.publicWhipId,
      memberName,
      constituency: representative.constituency || normalizeArray(representative.constituencies)[0] || null,
      constituencies: uniqueCleanStrings(sortedRows.flatMap((row) => normalizeArray(row.constituencies || row.constituency))),
      parties: uniqueCleanStrings(sortedRows.flatMap((row) => normalizeArray(row.parties))),
      categoryId: representative.categoryId,
      category,
      interestText: representative.interestText,
      isNone: sortedRows.every((row) => row.isNone),
      date: dateEnd || representative.date,
      dateStart,
      dateEnd,
      sourceCount: sourceRefs.length,
      duplicateSourceRowCount: Math.max(0, sourceRefs.length - 1),
      sourceKinds,
      sourceRecordIds,
      sourceTitles,
      sourceUrls,
      sourceRefs,
      sourceRowIds: sourceRefs.map((ref) => ref.sourceRowId),
      provider: uniqueCleanStrings(sortedRows.flatMap((row) => normalizeArray(row.provider))),
      extractionConfidence: sourceRefs.some((ref) => ref.extractionConfidence === 'high') ? 'high' : 'medium',
      extractionMethod: 'canonical-deduplication',
      keywords: uniqueCleanStrings(sortedRows.flatMap((row) => normalizeArray(row.keywords))).slice(0, 24)
    });
  });
}

/** @param {InterestRow} row */
function canonicalInterestKey(row) {
  return [
    row.memberType || '',
    row.jurisdiction || '',
    canonicalMemberName(row.memberName),
    canonicalCategory(row.category),
    canonicalInterestText(row.interestText)
  ].join('|');
}

/** @param {unknown} value */
function canonicalMemberName(value) {
  return normalizeKey(value)
    .replace(/^(dr|mr|mrs|ms|miss|sir|dame)\s+/, '')
    .replace(/\s+(obe|mbe|cbe|qpm|kc|pc|mla|mp)$/, '')
    .trim();
}

/** @param {unknown} value */
function canonicalCategory(value) {
  return normalizeKey(value)
    .replace(/\binterests\b/g, 'interest')
    .replace(/\s+/g, ' ')
    .trim();
}

/** @param {unknown} value */
function canonicalInterestText(value) {
  return normalizeKey(value)
    .replace(/\bnone registered \d{1,2} [a-z]+ \d{4}\b/g, 'none')
    .replace(/\bnone\b\.?/g, 'none')
    .replace(/\s+/g, ' ')
    .trim();
}

/** @param {InterestRow} a @param {InterestRow} b */
function sortSourceRowsForCanonical(a, b) {
  return sourceKindPriority(a.sourceKind) - sourceKindPriority(b.sourceKind)
    || String(b.date || '').localeCompare(String(a.date || ''))
    || String(a.sourceTitle || '').localeCompare(String(b.sourceTitle || ''))
    || String(a.id || '').localeCompare(String(b.id || ''));
}

/** @param {unknown} kind */
function sourceKindPriority(kind) {
  if (kind === 'current-provider-json-api') return 0;
  if (kind === 'historical-pdf-register') return 1;
  if (kind === 'historical-html-register') return 2;
  if (kind === 'filtered-westminster-csv') return 3;
  return 9;
}

/** @param {InterestRow} row */
function canonicalSourceRef(row) {
  return compactObject({
    sourceRowId: row.id,
    sourceKind: row.sourceKind,
    sourceRecordId: row.sourceRecordId,
    sourceTitle: row.sourceTitle,
    sourceUrl: row.sourceUrl,
    category: row.category,
    categoryId: row.categoryId,
    categoryNumber: row.categoryNumber,
    date: row.date,
    editionDate: row.editionDate,
    startDate: row.startDate,
    earliestDeclaration: row.earliestDeclaration,
    latestDeclaration: row.latestDeclaration,
    sourcePageStart: row.sourcePageStart,
    sourcePageEnd: row.sourcePageEnd,
    extractionMethod: row.extractionMethod,
    extractionConfidence: row.extractionConfidence,
    sourceExtractIds: normalizeArray(row.sourceExtractIds)
  });
}

/** @param {InventoryRecord} record */
function assemblyInventorySourceRecord(record) {
  const date = inferAssemblyRecordDate(record);
  const dateLabel = date ? humanDate(date) : null;
  const format = record.kind === 'landing-html' ? 'landing page' : record.kind;
  const title = assemblySourceTitle(record, dateLabel);
  const id = `ni-register:assembly:${record.kind}:${shortHash(record.finalUrl || record.url)}`;
  return compactObject({
    id,
    slug: `ni-register-assembly-${slugify(record.kind)}-${slugify(title).slice(0, 80)}-${shortHash(id).slice(0, 8)}`,
    type: record.kind === 'json' || record.kind === 'xml' ? 'register-source-dataset' : 'register-source-document',
    title,
    subtitle: compactJoin([record.sourcePageId === 'archive' ? 'Archive' : 'Current', format, dateLabel]),
    category: 'Registers of interests',
    date,
    provider: ['Northern Ireland Assembly'],
    description: compactJoin([
      `NI Assembly register of interests ${format}`,
      dateLabel ? `edition dated ${dateLabel}` : null,
      record.contentType ? `content type ${record.contentType}` : null
    ], '. '),
    url: record.finalUrl || record.url,
    references: [
      { label: record.sourcePageId === 'archive' ? 'Archive register landing page' : 'Current register landing page', url: record.sourcePageUrl || START_PAGES[record.sourcePageId] },
      { label: 'Provider source URL', url: record.finalUrl || record.url }
    ],
    downloads: [
      { label: `${record.kind || 'source'} source`, url: record.finalUrl || record.url, type: record.kind }
    ],
    keywords: ['register of interests', 'MLA', 'Northern Ireland Assembly', record.kind, record.sourcePageId],
    sourceHierarchy: ['Browse', 'Registers of interests', 'Northern Ireland Assembly', record.sourcePageId === 'archive' ? 'Archive' : 'Current'],
    status: record.ok ? 'Available' : 'Unavailable',
    statusChips: [record.kind, record.httpStatus ? `HTTP ${record.httpStatus}` : null, record.sourcePageId],
    parentId: 'ni-register:assembly:collection',
    parentTitle: 'Northern Ireland Assembly Register of Members Interests',
    sourceItems: [
      compactObject({
        sourcePageId: record.sourcePageId,
        sourcePageUrl: record.sourcePageUrl,
        title: record.title,
        linkText: record.linkText,
        kind: record.kind,
        contentType: record.contentType,
        httpStatus: record.httpStatus,
        bytes: record.bytes,
        sha256: record.sha256,
        lastModified: record.lastModified,
        providerUrl: record.finalUrl || record.url
      })
    ]
  });
}

/** @param {InventoryRecord} record @param {string | null} dateLabel */
function assemblySourceTitle(record, dateLabel) {
  const url = record.finalUrl || record.url || '';
  if (/GetAllRegisteredInterests_JSON/i.test(url)) return 'NI Assembly current registered interests JSON API';
  if (/GetAllRegisteredInterests_XML/i.test(url)) return 'NI Assembly current registered interests XML API';
  if (/GetAllRegisteredInterests_JSONP/i.test(url)) return 'NI Assembly current registered interests JSONP API';
  if (record.kind === 'landing-html') {
    return record.sourcePageId === 'archive'
      ? 'NI Assembly archive register landing page'
      : 'NI Assembly current register landing page';
  }
  if (dateLabel) return `NI Assembly Register of Members Interests (${dateLabel})`;
  const title = cleanText(record.title || record.linkText || '');
  if (title && !/^PDF\)?$/i.test(title)) return `NI Assembly ${title}`;
  return `NI Assembly register source ${shortHash(url)}`;
}

/** @param {InventoryRecord[]} inventoryRecords @param {Map<string | undefined, string>} sourceIdByInventoryUrl */
function buildCurrentAssemblyInterests(inventoryRecords, sourceIdByInventoryUrl) {
  const apiRecord = inventoryRecords.find((record) => /GetAllRegisteredInterests_JSON$/i.test(record.url || record.finalUrl || ''));
  if (!apiRecord) return [];
  const fullPath = path.join(ROOT, apiRecord.localPath || '');
  if (!existsSync(fullPath)) return [];
  const sourceRecordId = sourceIdByInventoryUrl.get(apiRecord.url) || sourceIdByInventoryUrl.get(apiRecord.finalUrl) || `ni-register:assembly:json:${shortHash(apiRecord.url)}`;
  // the GetAllRegisteredInterests_JSON payload, in whichever wrapping the API used
  const payload = /** @type {ApiRow[] | { AllRegisteredInterests?: { RegisteredInterest?: ApiRow[] | ApiRow }, RegisteredInterest?: ApiRow[] | ApiRow, items?: ApiRow[] } | null} */ (readJson(fullPath));
  const rows = Array.isArray(payload)
    ? payload
    : normalizeArray(payload?.AllRegisteredInterests?.RegisteredInterest || payload?.RegisteredInterest || payload?.items);
  return normalizeArray(rows).map((row, index) => {
    const interestText = cleanText(row.RegisterEntry || row.registerEntry || '');
    const category = cleanText(row.RegisterCategory || row.registerCategory || 'Uncategorised');
    const memberName = cleanText(row.MemberName || row.memberName || '');
    const startDate = isoDateOnly(row.RegisterEntryStartDate || row.registerEntryStartDate);
    return compactObject({
      id: `ni-register-interest:mla-current:${shortHash(`${row.PersonId}|${row.RegisterCategoryId}|${startDate}|${interestText}|${index}`)}`,
      type: 'register-interest',
      chamber: 'Northern Ireland Assembly',
      memberType: 'MLA',
      jurisdiction: 'Northern Ireland',
      memberId: row.PersonId ? String(row.PersonId) : null,
      memberName,
      categoryId: row.RegisterCategoryId ? String(row.RegisterCategoryId) : null,
      category,
      interestText,
      isNone: isNoneEntry(interestText),
      date: startDate,
      startDate,
      provider: ['Northern Ireland Assembly'],
      sourceKind: 'current-provider-json-api',
      sourceRecordId,
      sourceTitle: 'NI Assembly current registered interests JSON API',
      sourceUrl: apiRecord.finalUrl || apiRecord.url,
      extractionMethod: 'provider-json-api',
      extractionConfidence: 'high',
      keywords: ['register of interests', 'MLA', 'Northern Ireland Assembly', category, memberName]
    });
  });
}

/** @param {InventoryRecord[]} inventoryRecords @param {Map<string | undefined, string>} sourceIdByInventoryUrl */
function buildHistoricalAssemblyHtmlInterests(inventoryRecords, sourceIdByInventoryUrl) {
  const interests = [];
  const seen = new Set();
  const htmlRecords = inventoryRecords.filter((record) => {
    if (record.kind !== 'html') return false;
    const url = record.finalUrl || record.url || '';
    if (/aims\.niassembly\.gov\.uk|data\.niassembly\.gov\.uk/i.test(url)) return false;
    return /register/i.test(url) || /register/i.test(record.title || '') || /register/i.test(record.localPath || '');
  });

  for (const record of htmlRecords) {
    const fullPath = path.join(ROOT, record.localPath || '');
    if (!existsSync(fullPath)) continue;
    const html = decodePage(readFileSync(fullPath));
    const sourceRecordId = sourceIdByInventoryUrl.get(record.url) || sourceIdByInventoryUrl.get(record.finalUrl) || `ni-register:assembly:html:${shortHash(record.url)}`;
    const rows = extractAssemblyHtmlRows(html, record, sourceRecordId);
    if (EDITIONS_HELD_BACK.has(String(record.finalUrl || record.url))) continue;
    for (const row of rows) {
      const key = [
        row.sourceRecordId,
        normalizeKey(row.memberName),
        normalizeKey(row.constituency),
        normalizeKey(row.category),
        normalizeKey(row.interestText)
      ].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      interests.push(row);
    }
  }
  return interests;
}

/** @param {InventoryRecord[]} inventoryRecords @param {Map<string | undefined, string>} sourceIdByInventoryUrl */
function buildHistoricalAssemblyPdfInterests(inventoryRecords, sourceIdByInventoryUrl) {
  const interests = [];
  const seen = new Set();
  const pdfRecords = inventoryRecords.filter((record) => record.kind === 'pdf');
  for (const record of pdfRecords) {
    const fullPath = path.join(ROOT, record.localPath || '');
    if (!existsSync(fullPath)) continue;
    const sourceRecordId = sourceIdByInventoryUrl.get(record.url) || sourceIdByInventoryUrl.get(record.finalUrl) || `ni-register:assembly:pdf:${shortHash(record.url)}`;
    const pages = extractPdfPages(fullPath);
    const rows = extractAssemblyPdfRows(pages, record, sourceRecordId);
    for (const row of rows) {
      const key = [
        row.sourceRecordId,
        normalizeKey(row.memberName),
        normalizeKey(row.constituency),
        normalizeKey(row.category),
        normalizeKey(row.interestText)
      ].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      interests.push(row);
    }
  }
  return interests;
}

/** @param {PdfPage[]} pages @param {InventoryRecord} record @param {string} sourceRecordId */
function extractAssemblyPdfRows(pages, record, sourceRecordId) {
  const editionDate = inferAssemblyRecordDate(record) || isoDateFromPdfPages(pages);
  const dateLabel = editionDate ? humanDate(editionDate) : null;
  const sourceTitle = assemblySourceTitle(record, dateLabel);
  const lines = pdfLines(pages, editionDate);
  /** @type {InterestRow[]} */
  const rows = [];
  const seenLocal = new Set();
  /** @type {MemberHeading | null} */
  let currentMember = null;
  /** @type {string | null} */
  let currentCategory = null;
  /** @type {number | null} */
  let currentCategoryNumber = null;
  /** @type {string[]} */
  let currentTexts = [];
  /** @type {number | null} */
  let currentPageStart = null;
  /** @type {number | null} */
  let currentPageEnd = null;
  let sequence = 0;

  const flush = () => {
    if (!currentMember || !currentCategory) {
      currentTexts = [];
      currentPageStart = null;
      currentPageEnd = null;
      return;
    }
    const body = cleanText(currentTexts.join(' '))
      .replace(/\bN one\b/g, 'None')
    .replace(/\bMem ber\b/g, 'Member')
    .replace(/\bResid ential\b/g, 'Residential');
    const inferredEmptyCategory = !body;
    const interestText = inferredEmptyCategory ? PDF_EMPTY_INTEREST_TEXT : body;
    currentTexts = [];
    if (!interestText || isNavigationText(interestText)) return;
    const key = `${currentMember.memberName}|${currentMember.constituency || ''}|${currentCategory}|${interestText}|${currentPageStart || ''}`;
    if (seenLocal.has(key)) return;
    seenLocal.add(key);
    sequence += 1;
    rows.push(compactObject({
      id: `ni-register-interest:mla-pdf:${shortHash(`${sourceRecordId}|${key}|${sequence}`)}`,
      type: 'register-interest',
      chamber: 'Northern Ireland Assembly',
      memberType: 'MLA',
      jurisdiction: 'Northern Ireland',
      memberName: currentMember.memberName,
      memberHeading: currentMember.heading,
      constituency: currentMember.constituency,
      category: currentCategory,
      categoryNumber: currentCategoryNumber,
      interestText,
      isNone: inferredEmptyCategory || isNoneEntry(interestText),
      inferredEmptyCategory,
      date: editionDate,
      editionDate,
      provider: ['Northern Ireland Assembly'],
      sourceKind: 'historical-pdf-register',
      sourceRecordId,
      sourceTitle,
      sourceUrl: record.finalUrl || record.url,
      sourcePageStart: currentPageStart,
      sourcePageEnd: currentPageEnd,
      extractionMethod: 'pdf-text-heading-parser',
      extractionConfidence: 'medium',
      keywords: ['register of interests', 'MLA', 'Northern Ireland Assembly', currentCategory, currentMember.memberName, currentMember.constituency, 'PDF']
    }));
  };

  const guard = headingGuard(String(record.finalUrl || record.url), unreadHeadings);
  for (let index = 0; index < lines.length; index += 1) {
    const item = /** @type {{ page: number; text: string; }} */ (lines[index]);
    const text = item.text;
    // A long heading may run on to the next line.
    const joined = joinedHeading(text, lines[index + 1]?.text);
    const member = parseMemberHeading(joined || text);
    if (member) {
      if (joined) index += 1;
      flush();
      guard.member(/** @type {string} */ (member.heading));
      currentMember = member;
      currentCategory = null;
      currentCategoryNumber = null;
      continue;
    }
    const category = parsePdfCategoryHeading(lines, index);
    if (currentMember && category) {
      flush();
      guard.category(category.category);
      currentCategory = category.category;
      currentCategoryNumber = category.number;
      currentPageStart = item.page;
      currentPageEnd = item.page;
      index += category.consumed;
      continue;
    }
    // The printer's note closes the register: it is no member's entry.
    if (/^(?:Printed in Northern Ireland by|Published by Authority of the Northern Ireland Assembly)/i.test(text)) {
      flush();
      currentCategory = null;
      continue;
    }
    if (currentMember) guard.text(text);
    if (currentMember && currentCategory) {
      currentTexts.push(text);
      currentPageEnd = item.page;
      if (!currentPageStart) currentPageStart = item.page;
    }
  }
  flush();
  noteMembers(record, guard.members(), editionDate);
  return rows;
}

/** Keeps the members read in an edition; one with none is a fault. @param {InventoryRecord} record @param {string[]} members @param {string | null} date */
function noteMembers(record, members, date) {
  const edition = String(record.finalUrl || record.url);
  editionDates.set(edition, date);
  registerMembers.set(edition, members);
  if (!members.length && !EDITIONS_NOT_READ.has(edition)) unreadHeadings.push(`${edition}: no member's heading was read`);
}

/** @param {PdfPage[]} pages @param {string | null} editionDate */
function pdfLines(pages, editionDate) {
  const lines = [];
  for (const page of normalizeArray(pages)) {
    const pageNumber = Number(page.page);
    const rawLines = String(page.text || '').split(/\r?\n/);
    for (const rawLine of rawLines) {
      const text = cleanPdfLine(rawLine);
      if (!text || isPdfBoilerplateLine(text, editionDate)) continue;
      lines.push({ page: pageNumber, text });
    }
  }
  return lines;
}

/** @param {unknown} value */
function cleanPdfLine(value) {
  return cleanText(String(value || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/\bpr ofession\b/gi, 'profession')
    .replace(/\ba nd\b/gi, 'and')
    .replace(/\bDonat ions\b/gi, 'Donations')
    .replace(/\bam ount\b/gi, 'amount')
    .replace(/\baverag e\b/gi, 'average')
    .replace(/\bregist er\b/gi, 'register'));
}

/** @param {string} text @param {string | null} editionDate */
function isPdfBoilerplateLine(text, editionDate) {
  const normalized = cleanText(text);
  if (!normalized) return true;
  if (/^\d+$/.test(normalized)) return true;
  if (/^parsing for Object Streams$/i.test(normalized)) return true;
  if (/^Register of Members[?'’] Interests(?:\s*[?–-]\s*(?:Sixth|First|Second|Third|Fourth|Fifth|Seventh|Eighth|Ninth|Tenth) Edition)?$/i.test(normalized)) return true;
  if (/^Register of Members' Interests$/i.test(normalized)) return true;
  if (/^(Sixth|First|Second|Third|Fourth|Fifth|Seventh|Eighth|Ninth|Tenth) Edition$/i.test(normalized)) return true;
  if (/^SESSION\s+\d{4}\/\d{4}$/i.test(normalized)) return true;
  if (/^Ordered by The Committee on Standards and Privileges/i.test(normalized)) return true;
  if (/^Report:\s*NIA/i.test(normalized)) return true;
  if (/^PUBLISHED BY AUTHORITY/i.test(normalized)) return true;
  if (/^BELFAST:/i.test(normalized)) return true;
  if (/^This document is available/i.test(normalized)) return true;
  if (/^For more information please contact/i.test(normalized)) return true;
  if (/^Northern Ireland Assembly, Printed Paper Office/i.test(normalized)) return true;
  if (/^Tel:\s*/i.test(normalized)) return true;
  if (/^Session\s+\d{4}\/\d{4}$/i.test(normalized)) return true;
  if (/^(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}$/i.test(normalized)) return true;
  if (editionDate && normalized === humanDate(editionDate)) return true;
  return false;
}

/** @param {PdfLine[]} lines @param {number} index */
function parsePdfCategoryHeading(lines, index) {
  const text = lines[index]?.text || '';
  const match = text.match(/^(\d{1,2})\.\s*(.*)$/);
  if (!match) return null;
  const number = Number(match[1]);
  if (!Number.isFinite(number) || number < 1 || number > 12) return null;
  let category = cleanText(match[2] || '');
  let consumed = 0;
  if (shouldJoinPdfCategoryContinuation(category) && lines[index + 1]) {
    const next = /** @type {PdfLine} */ (lines[index + 1]).text;
    if (!memberHeadingParts(next) && !/^(\d{1,2})\.\s*/.test(next)) {
      category = cleanText(`${category} ${next}`);
      consumed = 1;
    }
  }
  const knownCategory = normalizePdfKnownCategory(category, number);
  if (!knownCategory) return null;
  return {
    number,
    category: knownCategory,
    consumed
  };
}

/** @param {string} category @param {number} number */
function normalizePdfKnownCategory(category, number) {
  const value = normalizeCategory(category)
    .replace(/\bDonat ions\b/gi, 'Donations')
    .replace(/\bpr ofession\b/gi, 'profession')
    .replace(/\(\s+/g, '(')
    .replace(/[�\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/[.]+$/g, '')
    .trim();
  /** @type {[number, RegExp, string][]} */
  const tests = [
    [1, /^Directorships$/i, 'Directorships'],
    [1, /^Employment and Earnings$/i, 'Employment and Earnings'],
    [2, /^Remunerated employment,\s*office,\s*profession,\s*etc$/i, 'Remunerated Employment, Office, Profession, etc'],
    [2, /^Donations and other support$/i, 'Donations and other support'],
    [3, /^Elected\/Public Office$/i, 'Elected/Public Office'],
    [3, /^Gifts,\s*benefits and hospitality(?:\s*\(UK\))?$/i, 'Gifts, benefits and hospitality'],
    [4, /^Electoral Support and Political Donations$/i, 'Electoral Support and Political Donations'],
    [4, /^Visits$/i, 'Visits'],
    [5, /^Gifts,\s*Benefits and Hospitality\s*\(U\.?K\.?\)$/i, 'Gifts, benefits and hospitality (UK)'],
    [5, /^Shareholdings$/i, 'Shareholdings'],
    [6, /^Overseas Visits$/i, 'Overseas visits'],
    [6, /^Land and Property$/i, 'Land and Property'],
    [7, /^Overseas Benefits and Gifts$/i, 'Overseas benefits and gifts'],
    [7, /^Miscellaneous(?: Interests)?$/i, 'Miscellaneous'],
    [8, /^Land and property$/i, 'Land and Property'],
    [8, /^Unremunerated interests$/i, 'Unremunerated interests'],
    [9, /^Shareholdings$/i, 'Shareholdings'],
    [9, /^Family members who benefit from Office Cost Expenditure$/i, 'Family members who benefit from Office Cost Expenditure'],
    [10, /^Miscellaneous(?: Interests)?$/i, 'Miscellaneous Interests'],
    [11, /^Unremunerated Interests$/i, 'Unremunerated Interests'],
    [12, /^Family members who benefit from Office Cost Expenditure$/i, 'Family members who benefit from Office Cost Expenditure'],
    [12, /^Family Members who benefit from Assembly Members['?] Allowances$/i, "Family members who benefit from Assembly Members' Allowances"]
  ];
  const match = tests.find(([expectedNumber, pattern]) => expectedNumber === number && pattern.test(value));
  return match ? match[2] : null;
}

/** @param {string} category */
function shouldJoinPdfCategoryContinuation(category) {
  if (!category) return true;
  if (isLikelyCategory(category) && !/\b(from|of|and|with|who|pr|Donat|Expenditure)$/i.test(category)) return false;
  if (/\bDonat$/i.test(category)) return true;
  if (/\b(from|of|and|with|who|pr|Office Cost)$/i.test(category)) return true;
  if (category.length < 12 && !isLikelyCategory(category)) return true;
  return false;
}

/** @param {string} fullPath @returns {PdfPage[]} */
function extractPdfPages(fullPath) {
  const python = findPythonWithPypdf();
  const result = spawnSync(python, [PDF_TEXT_SCRIPT, fullPath], {
    cwd: ROOT,
    encoding: 'utf8',
    // Python on Windows writes to a pipe in the system's code page: every fada and dash was lost.
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    maxBuffer: 128 * 1024 * 1024
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`PDF text extraction failed for ${path.relative(ROOT, fullPath)}: ${result.stderr || result.stdout}`);
  }
  // tools/extract-pdf-text.py prints { pages: [{ page, text }] }
  const parsed = /** @type {{ pages?: PdfPage[] }} */ (JSON.parse(result.stdout));
  return normalizeArray(parsed.pages);
}

/** @type {string | null} */
var cachedPythonWithPypdf = null;
function findPythonWithPypdf() {
  if (cachedPythonWithPypdf) return cachedPythonWithPypdf;
  const candidates = uniqueCleanStrings([
    process.env['CIVGRAPH_PYTHON'],
    process.env['PYTHON'],
    'python',
    'python3'
  ]);
  for (const candidate of candidates) {
    const result = spawnSync(candidate, ['-c', 'import pypdf'], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024
    });
    if (result.status === 0) {
      cachedPythonWithPypdf = candidate;
      return candidate;
    }
  }
  throw new Error('Python with the pypdf package is required to extract NI Assembly register PDF text. Set CIVGRAPH_PYTHON to a suitable Python executable.');
}

/** @param {PdfPage[]} pages */
function isoDateFromPdfPages(pages) {
  const text = normalizeArray(pages).slice(0, 4).map((page) => page.text).join(' ');
  return isoDateFromText(text);
}

/** @param {string} html @param {InventoryRecord} record @param {string} sourceRecordId */
function extractAssemblyHtmlRows(html, record, sourceRecordId) {
  const tokens = tokenizeHtml(html);
  const titleToken = tokens.find((token) => token.tag === 'h1')?.text || record.title || '';
  const editionDate = inferAssemblyRecordDate(record) || isoDateFromText(titleToken);
  /** @type {InterestRow[]} */
  const rows = [];
  const seenLocal = new Set();
  /** @type {MemberHeading | null} */
  let currentMember = null;
  /** @type {string | null} */
  let currentCategory = null;
  /** @type {string[]} */
  let currentTexts = [];
  let categorySequence = 0;

  const flush = () => {
    if (!currentMember || !currentCategory) {
      currentTexts = [];
      return;
    }
    const interestText = cleanText(currentTexts.join(' '));
    currentTexts = [];
    if (!interestText || isNavigationText(interestText)) return;
    const key = `${currentMember.memberName}|${currentMember.constituency || ''}|${currentCategory}|${interestText}`;
    if (seenLocal.has(key)) return;
    seenLocal.add(key);
    categorySequence += 1;
    rows.push(compactObject({
      id: `ni-register-interest:mla-html:${shortHash(`${sourceRecordId}|${key}|${categorySequence}`)}`,
      type: 'register-interest',
      chamber: 'Northern Ireland Assembly',
      memberType: 'MLA',
      jurisdiction: 'Northern Ireland',
      memberName: currentMember.memberName,
      memberHeading: currentMember.heading,
      constituency: currentMember.constituency,
      category: currentCategory,
      interestText,
      isNone: isNoneEntry(interestText),
      date: editionDate,
      editionDate,
      provider: ['Northern Ireland Assembly'],
      sourceKind: 'historical-html-register',
      sourceRecordId,
      sourceTitle: assemblySourceTitle(record, editionDate ? humanDate(editionDate) : null),
      sourceUrl: record.finalUrl || record.url,
      extractionMethod: 'html-heading-parser',
      extractionConfidence: 'medium',
      keywords: ['register of interests', 'MLA', 'Northern Ireland Assembly', currentCategory, currentMember.memberName, currentMember.constituency]
    }));
  };

  const guard = headingGuard(String(record.finalUrl || record.url), unreadHeadings);
  for (const token of tokens) {
    const text = cleanText(token.text);
    if (!text || isNavigationText(text)) continue;
    const member = parseMemberHeading(text, token.tag);
    if (member) {
      flush();
      guard.member(/** @type {string} */ (member.heading));
      currentMember = member;
      currentCategory = null;
      continue;
    }
    if (currentMember && token.tag && isCategoryToken(token, text)) {
      flush();
      currentCategory = normalizeCategory(text);
      guard.category(currentCategory);
      continue;
    }
    // A heading of the page itself (a letter of the alphabet, "Find MLAs") closes the member's entries.
    if (currentMember && /^h[1-4]$/.test(token.tag)) {
      flush();
      guard.text(text);
      if (!/^\p{L}$|^\d+\.?$/u.test(text)) pageHeadings.set(text, (pageHeadings.get(text) || 0) + 1);
      currentCategory = null;
      continue;
    }
    if (currentMember) guard.text(text);
    if (!token.tag) continue;   // outside every block: a heading may stand there, an entry never does
    if (currentMember && currentCategory && isBodyToken(token, text)) {
      currentTexts.push(text);
    }
  }
  flush();
  noteMembers(record, guard.members(), editionDate);
  return rows;
}

/** @param {string} html */
function tokenizeHtml(html) {
  return pageBlocks(html).flatMap((block) => {
    const text = cleanHtmlText(block.html);
    return text ? [{ tag: block.tag, text }] : [];
  });
}

/** @param {unknown} value */
function cleanHtmlText(value) {
  return cleanText(decodeEntities(String(value || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|td|th)>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')));
}

/** @param {string} text @param {string} [tag]  the page's tag, where there is one */
function parseMemberHeading(text, tag = '') {
  const parts = memberHeadingParts(text, { inHeadingTag: /^h[2-6]$/.test(tag) });
  if (!parts) return null;
  return {
    memberName: titleCaseName(`${parts.given} ${parts.surname}`),
    heading: parts.heading,
    constituency: parts.constituency
  };
}

/** @param {{ tag?: string }} _token @param {string} text */
function isCategoryToken(_token, text) {
  if (!text || /^\d+\.?$/.test(text)) return false;
  if (/^(back to top|register of|members|member|contents|category|categories|purpose|form|advocacy|complaints|general|find mlas|accessibility|contact us|copyright|news|events|committees|assembly business)$/i.test(text)) return false;
  if (/^appendix\b/i.test(text)) return false;
  return Boolean(normalizeKnownAssemblyCategory(text));
}

/** @param {string} text */
function isLikelyCategory(text) {
  const normalized = cleanText(text).replace(/^\d+[.)]?\s*/, '');
  return /(directorship|employment|earnings|office|profession|trade|vocation|land|property|shareholding|shareholdings|miscellaneous|unremunerated|gift|benefit|hospitality|visit|overseas|client|services|sponsorship|donation|support|family|lobby|all-party|nil return|assembly allowance|travel|financial|remunerated|public funds|contracts|interests)/i.test(normalized);
}

/** @param {string} text */
function normalizeCategory(text) {
  return normalizeKnownAssemblyCategory(text) || cleanText(text)
    .replace(/^\d+[.)]?\s*/, '')
    .replace(/^[a-z][.)]\s*/i, '')
    .replace(/\s+for\s+which\s+remuneration\s+is\s+received/ig, ' for which remuneration is received');
}

/** @param {string} text */
function normalizeKnownAssemblyCategory(text) {
  const value = cleanText(text)
    .replace(/^\d+[.)]?\s*/, '')
    .replace(/^[a-z][.)]\s*/i, '')
    .replace(/\bDonat ions\b/gi, 'Donations')
    .replace(/\bpr ofession\b/gi, 'profession')
    .replace(/\(\s+/g, '(')
    .replace(/[�\u2019]/g, "'")
    .replace(/[.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  /** @type {[RegExp, string][]} */
  const patterns = [
    [/^Directorships$/i, 'Directorships'],
    [/^Employment and Earnings$/i, 'Employment and Earnings'],
    [/^(?:Remunerated|Renumerative) employment,\s*office,\s*profession,\s*etc$/i, 'Remunerated Employment, Office, Profession, etc'],
    [/^Donations and other support$/i, 'Donations and other support'],
    [/^Elected\/Public Office$/i, 'Elected/Public Office'],
    [/^Gifts,\s*benefits and hospitality(?:\s*\(UK\))?$/i, /UK/i.test(value) ? 'Gifts, benefits and hospitality (UK)' : 'Gifts, benefits and hospitality'],
    [/^Electoral Support and Political Donations$/i, 'Electoral Support and Political Donations'],
    [/^Visits$/i, 'Visits'],
    [/^Shareholdings$/i, 'Shareholdings'],
    [/^Land and Property$/i, 'Land and Property'],
    [/^Overseas Visits$/i, 'Overseas visits'],
    [/^Overseas Benefits and Gifts$/i, 'Overseas benefits and gifts'],
    [/^Miscellaneous(?: Interests)?$/i, /Interests/i.test(value) ? 'Miscellaneous Interests' : 'Miscellaneous'],
    [/^Unremunerated interests$/i, 'Unremunerated interests'],
    [/^Family members who benefit from Office Cost Expenditure$/i, 'Family members who benefit from Office Cost Expenditure'],
    [/^Family Members who benefit from Assembly Members['?] Allowances$/i, "Family members who benefit from Assembly Members' Allowances"]
  ];
  const match = patterns.find(([pattern]) => pattern.test(value));
  return match ? match[1] : null;
}

/** @param {{ tag?: string }} token @param {string} text */
function isBodyToken(token, text) {
  if (!text || isNavigationText(text)) return false;
  if (token.tag && /^h[1-6]$/.test(token.tag)) return false;
  if (/^\d+\.?$/.test(text)) return false;
  return true;
}

/** @param {string} text */
function isNavigationText(text) {
  return /^(back to top|top|home|email|print this page|register of interests|members' register of interests|(?:[a-z] )?alphabetical index|[a-z])$/i.test(cleanText(text));
}

function buildMpInterests() {
  /** @type {Map<string, InterestRow>} */
  const byKey = new Map();
  for (const extract of MP_EXTRACTS) {
    if (!existsSync(extract.path)) {
      throw new Error(`Missing NI MP extract ${path.relative(ROOT, extract.path)}. Run the CSV extraction step before building this sidecar.`);
    }
    const rows = parseCsv(readFileSync(extract.path, 'utf8'));
    for (const row of rows) {
      const memberName = cleanText(row['member_name']);
      const category = cleanText(row['category_name'] || 'Uncategorised');
      const interestText = cleanText(row['free_text']);
      if (!memberName || !interestText) continue;
      const key = [
        normalizeKey(row['public_whip_id']),
        normalizeKey(memberName),
        normalizeKey(category),
        normalizeKey(interestText),
        row['earliest_declaration'] || '',
        row['latest_declaration'] || ''
      ].join('|');
      const existing = byKey.get(key);
      const sourceExtract = compactObject({
        id: extract.id,
        sourceFile: extract.sourceFile,
        title: extract.title
      });
      if (existing) {
        // every MP row is built with a non-empty sourceExtracts list
        /** @type {NonNullable<InterestRow['sourceExtracts']>} */ (existing.sourceExtracts).push(sourceExtract);
        existing.sourceExtractIds = uniqueCleanStrings(/** @type {NonNullable<InterestRow['sourceExtracts']>} */ (existing.sourceExtracts).map((item) => item.id));
        continue;
      }
      byKey.set(key, compactObject({
        id: `ni-register-interest:mp:${shortHash(key)}`,
        type: 'register-interest',
        chamber: 'House of Commons of the United Kingdom',
        memberType: 'MP',
        jurisdiction: 'Northern Ireland',
        publicWhipId: cleanText(row['public_whip_id']),
        memberName,
        category,
        interestText,
        isNone: isNoneEntry(interestText),
        date: row['latest_declaration'] || row['earliest_declaration'] || null,
        earliestDeclaration: row['earliest_declaration'] || null,
        latestDeclaration: row['latest_declaration'] || null,
        newInLatest: parseBoolean(row['new_in_latest']),
        declaredInLatest: parseBoolean(row['declared_in_latest']),
        extractedOrganisations: splitList(row['extracted_orgs']),
        extractedSum: cleanText(row['extracted_sum']) || null,
        constituencies: splitList(row['ni_constituencies']),
        electionDates: splitList(row['ni_election_dates']),
        parties: splitList(row['ni_parties']),
        filterBasis: cleanText(row['ni_filter_basis']),
        provider: ['UK Parliament', 'TheyWorkForYou/Public Whip derived identifiers'],
        sourceKind: 'filtered-westminster-csv',
        sourceRecordId: `ni-register:mp:${extract.id}`,
        sourceTitle: extract.title,
        extractionMethod: 'ni-mp-csv-name-match',
        extractionConfidence: 'high',
        sourceExtracts: [sourceExtract],
        sourceExtractIds: [extract.id],
        keywords: ['register of interests', 'MP', 'Northern Ireland', category, memberName]
      }));
    }
  }
  return [...byKey.values()];
}

/** @param {string} text */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (char === '"' && next === '"') {
        value += '"';
        i += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        value += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(value);
      value = '';
    } else if (char === '\n') {
      row.push(value);
      rows.push(row);
      row = [];
      value = '';
    } else if (char !== '\r') {
      value += char;
    }
  }
  if (value || row.length) {
    row.push(value);
    rows.push(row);
  }
  const headers = rows.shift()?.map((header) => header.trim()) || [];
  return rows
    .filter((current) => current.some((cell) => String(cell || '').trim()))
    .map((current) => Object.fromEntries(headers.map((header, index) => [header, current[index] || ''])));
}

/** @param {InventoryRecord} record */
function inferAssemblyRecordDate(record) {
  const printed = titlePageDate(record.url) || titlePageDate(record.finalUrl);
  if (printed) return printed;
  const text = [record.title, record.linkText, record.url, record.finalUrl].filter(Boolean).join(' ');
  return isoDateFromText(text);
}

/** @param {unknown} value */
function isoDateFromText(value) {
  const text = cleanText(value);
  const namedMonth = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?[-\s]+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[-\s]+(\d{2,4})\b/i);
  if (namedMonth) return buildIsoDate(Number(namedMonth[1]), monthNumber(namedMonth[2]), Number(normalizeYear(/** @type {string} */ (namedMonth[3]))));
  const compactDate = text.match(/\bregister[_-]?(\d{2})(\d{2})(\d{2})\b/i);
  if (compactDate) return buildIsoDate(Number(compactDate[1]), Number(compactDate[2]), Number(normalizeYear(/** @type {string} */ (compactDate[3]))));
  const dashedDate = text.match(/\b(\d{1,2})[-_](jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[-_](\d{2,4})\b/i);
  if (dashedDate) return buildIsoDate(Number(dashedDate[1]), monthNumber(dashedDate[2]), Number(normalizeYear(/** @type {string} */ (dashedDate[3]))));
  return null;
}

/** @param {number} day @param {number | null} month @param {number} year */
function buildIsoDate(day, month, year) {
  if (!day || !month || !year) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** @param {string} value */
function normalizeYear(value) {
  const year = Number(value);
  if (String(value).length === 2) return year >= 70 ? 1900 + year : 2000 + year;
  return year;
}

/** @param {unknown} value */
function monthNumber(value) {
  const key = String(value || '').slice(0, 3).toLowerCase();
  return /** @type {Record<string, number>} */ ({
    jan: 1,
    feb: 2,
    mar: 3,
    apr: 4,
    may: 5,
    jun: 6,
    jul: 7,
    aug: 8,
    sep: 9,
    oct: 10,
    nov: 11,
    dec: 12
  })[key] || null;
}

/** @param {string | null} isoDate */
function humanDate(isoDate) {
  if (!isoDate) return null;
  const [year, month, day] = /** @type {[number, number, number | undefined]} */ (isoDate.split('-').map(Number));
  const monthName = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][month - 1];
  return day ? `${day} ${monthName} ${year}` : `${monthName} ${year}`;
}

/** @param {unknown} value */
function isoDateOnly(value) {
  const match = String(value || '').match(/\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : null;
}

/** @param {unknown} value */
function decodeEntities(value) {
  /** @type {Record<string, string>} */
  const named = {
    amp: '&',
    apos: "'",
    copy: '(c)',
    dagger: '†',
    mdash: '—',
    gt: '>',
    hellip: '...',
    laquo: '<<',
    ldquo: '"',
    lsquo: "'",
    nbsp: ' ',
    ndash: '-',
    pound: 'GBP',
    quot: '"',
    raquo: '>>',
    rdquo: '"',
    rsquo: "'"
  };
  return String(value || '')
    // An accented letter, in its own case: "Caitr&Iacute;ona" in a heading, "F&eacute;ile" in a text.
    .replace(/&([A-Za-z])(acute|grave|circ|uml|cedil|tilde);/g, (_, letter, accent) => (letter + ACCENTS[/** @type {keyof typeof ACCENTS} */ (accent)]).normalize('NFC'))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, number) => String.fromCodePoint(Number(number)))
    .replace(/&([a-z]+);/gi, (match, name) => Object.hasOwn(named, name.toLowerCase()) ? /** @type {string} hasOwn checked it */ (named[name.toLowerCase()]) : match);
}

/** @param {unknown} value */
function splitList(value) {
  return uniqueCleanStrings(String(value || '').split(';'));
}

/** @param {unknown} values */
function uniqueCleanStrings(values) {
  return [...new Set(normalizeArray(values).map(cleanText).filter(Boolean))];
}

/** @param {unknown} value */
function parseBoolean(value) {
  if (value === true || value === false) return value;
  if (/^true$/i.test(String(value || ''))) return true;
  if (/^false$/i.test(String(value || ''))) return false;
  return null;
}

/** @param {unknown} value */
function isNoneEntry(value) {
  return /^(none\.?|nil\.?|no registrable interests?\.?|no interests?\.?)$/i.test(cleanText(value).replace(/[;:]+$/, ''));
}

/** @param {{ memberName?: unknown, date?: unknown, category?: unknown, id?: unknown }} a @param {{ memberName?: unknown, date?: unknown, category?: unknown, id?: unknown }} b */
function sortInterests(a, b) {
  return String(a.memberName || '').localeCompare(String(b.memberName || ''))
    || String(a.date || '').localeCompare(String(b.date || ''))
    || String(a.category || '').localeCompare(String(b.category || ''))
    || String(a.id || '').localeCompare(String(b.id || ''));
}

/** @param {{ title?: unknown, id?: unknown }} a @param {{ title?: unknown, id?: unknown }} b */
function sortByTitle(a, b) {
  return String(a.title || '').localeCompare(String(b.title || ''))
    || String(a.id || '').localeCompare(String(b.id || ''));
}

/** @param {unknown} values */
function maxString(values) {
  const clean = uniqueCleanStrings(values);
  return clean.length ? clean.sort().at(-1) : null;
}

/** @param {unknown} values */
function minString(values) {
  const clean = uniqueCleanStrings(values);
  return clean.length ? clean.sort()[0] : null;
}

/** @param {unknown[]} parts @param {string} [separator] */
function compactJoin(parts, separator = ' / ') {
  return parts.filter((part) => part !== null && part !== undefined && String(part).trim()).map(cleanText).join(separator) || null;
}

/** @param {unknown} value */
function truncateText(value, maxLength = 360) {
  const text = cleanText(value);
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 3)).trim()}...`;
}

/** @param {unknown} value */
function normalizeKey(value) {
  return cleanText(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** @param {unknown} value */
function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120) || 'item';
}

/** @param {unknown} value */
function shortHash(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex').slice(0, 16);
}

/** @param {unknown} value */
function cleanText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

/** @template T @param {T[] | T | null | undefined} value @returns {T[]} */
function normalizeArray(value) {
  if (Array.isArray(value)) return value.filter((item) => item !== null && item !== undefined && item !== '');
  if (value === null || value === undefined || value === '') return [];
  return [value];
}

/** @template {Record<string, unknown>} T @param {T} object @returns {Compact<T>} */
function compactObject(object) {
  /** @type {Record<string, unknown>} */
  const output = {};
  for (const [key, value] of Object.entries(object)) {
    if (value === null || value === undefined || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    if (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0) continue;
    output[key] = value;
  }
  // only the null, undefined and empty fields were dropped
  return /** @type {Compact<T>} */ (output);
}

/** @param {string} filePath @returns {unknown} */
function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

/** @param {string} filePath @param {unknown} value */
function writeJson(filePath, value) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  const nextText = `${JSON.stringify(value, null, 2)}\n`;
  if (existsSync(filePath) && readFileSync(filePath, 'utf8') === nextText) return;
  writeFileSync(filePath, nextText);
}
