// Stage: registers of interests -> Browse register-interest records, linked to persons.
// A person's slug ("naomi-long-51102"): the one rule the pages' person links use too.
import { placeNameKey } from '@civgraph/core/format.js';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { publisherIndex } from '@civgraph/core/publisher-accounts.mjs';
import { truncateText, cleanText, normalizeArray, normalizeReferences, compactJoin, compactObject, slugify, normalizeName } from './records.mjs';
import { readJson } from './json-io.mjs';
import { uniqueCleanStrings } from './source-enrichments.mjs';
/** @typedef {import('./types.mjs').RegisterInterestEntry} RegisterInterestEntry */
/** @typedef {import('./types.mjs').RawRegisterInterest} RawRegisterInterest */
/** @typedef {import('./types.mjs').RegisterInterestsFile} RegisterInterestsFile */
/** @typedef {import('./types.mjs').PersonItem} PersonItem */
/** @typedef {import('./types.mjs').RegisterInterestRecord} RegisterInterestRecord */

/**
 * A register entry names its member but not their person record, so its page could link only
 * to the graph's entity view. The member is matched to a person by name and by having stood in
 * the entry's constituency; only a single match is linked, so two people of one name who both
 * stood there are left unlinked rather than guessed between.
 * @param {RegisterInterestRecord[]} records
 * @param {PersonItem[]} persons
 */
export function linkRegisterInterestsToPersons(records, persons) {
  /** @type {Map<string, PersonItem[]>} */
  const byName = new Map();
  for (const person of persons) {
    const key = normalizeName(person['name'] || person['title']);
    if (!key) continue;
    if (!byName.has(key)) byName.set(key, []);
    /** @type {PersonItem[]} */ (byName.get(key)).push(person);   // set on the line before
  }
  let linked = 0;
  for (const record of records) {
    const candidates = byName.get(normalizeName(record.memberName)) || [];
    // By the place's words, in any order: the register writes "West Belfast" where the results
    // write "Belfast West" (Browse review C8).
    const places = new Set([record.constituency, ...normalizeArray(record.constituencies)].map(placeNameKey).filter(Boolean));
    const matches = candidates.filter((person) => normalizeArray(person['constituencies'])
      .some((place) => places.has(placeNameKey(place?.name || place))));
    if (matches.length === 1) {
      record.personSlug = /** @type {(typeof matches)[number]} */ (matches[0])['slug'];
      linked += 1;
    }
  }
  console.log(`- register interests linked to a person: ${linked} of ${records.length}`);
}

/**
 * @param {RegisterInterestsFile} data
 */
export function buildRegisterInterests(data) {
  return expandRegisterInterestRecords(data).map((entry) => {
    const interests = normalizeArray(entry.interests);
    const categories = uniqueCleanStrings(entry.categories || interests.map((interest) => interest.category) || entry.category);
    const id = entry.id || `register-interest:${slugify(`${entry.memberName || 'member'}-${entry.electedBody || entry.memberType || 'body'}-${entry.date || ''}`)}`;
    const date = entry.date || entry.latestDeclaration || entry.earliestDeclaration || entry.editionDate || entry.startDate || null;
    const memberName = cleanText(entry.memberName || 'Unknown member');
    const category = cleanText(entry.category || (categories.length === 1 ? categories[0] : `${categories.length || interests.length || 1} categories`));
    const constituency = entry.constituency || normalizeArray(entry.constituencies)[0] || null;
    const chamber = cleanText(entry.chamber || '');
    const electedBody = cleanText(entry.electedBody || (/House of Commons/i.test(chamber) ? 'House of Commons' : 'Assembly'));
    const memberType = cleanText(entry.memberType || '');
    const title = cleanText(entry.title || `${memberName} - ${electedBody} - ${date || 'Undated register'}`);
    const slug = entry.slug || slugify(id);
    const sourceRefs = normalizeArray(entry.sourceRefs);
    const sourceUrls = normalizeArray(entry.sourceUrls || sourceRefs.map((ref) => ref.sourceUrl)).filter(Boolean);
    const sourceTitles = normalizeArray(entry.sourceTitles || sourceRefs.map((ref) => ref.sourceTitle)).filter(Boolean);
    const sourceKinds = normalizeArray(entry.sourceKinds || sourceRefs.map((ref) => ref.sourceKind)).filter(Boolean);
    const sourceUrl = entry.sourceUrl || sourceUrls[0] || null;
    const references = normalizeReferences(entry.references || sourceRefs.map((ref) => ({ label: ref.sourceTitle || ref.sourceKind || 'Register source', url: ref.sourceUrl })).filter((ref) => ref.url));
    const interestSummary = truncateText(entry.interestSummary || entry.interestText || entry.description || summarizeRegisterInterestEntries(interests), 500);
    return compactObject({
      id,
      slug,
      previousSlugs: entry.previousSlugs,
      type: 'register-interest',
      recordKind: entry.recordKind,
      title,
      subtitle: compactJoin([memberType, electedBody, constituency, date]),
      category,
      categories,
      categoryCount: entry.categoryCount || categories.length || null,
      date,
      provider: normalizeArray(entry.provider),
      description: truncateText(interestSummary, 240),
      interestSummary,
      interests,
      interestCount: entry.interestCount || interests.length || null,
      nonNilInterestCount: entry.nonNilInterestCount,
      hasNilInterests: entry.hasNilInterests,
      chamber,
      electedBody,
      memberType,
      jurisdiction: entry.jurisdiction,
      memberName,
      constituency,
      constituencies: normalizeArray(entry.constituencies),
      parties: normalizeArray(entry.parties),
      publicWhipId: entry.publicWhipId,
      sourceRecordId: entry.sourceRecordId,
      sourceTitle: entry.sourceTitle || sourceTitles[0],
      sourceTitles,
      sourceKind: entry.sourceKind || sourceKinds[0],
      sourceKinds,
      sourceUrl,
      sourceUrls,
      sourceCount: entry.sourceCount || sourceRefs.length || sourceUrls.length || null,
      duplicateSourceRowCount: entry.duplicateSourceRowCount,
      sourceRefs,
      dateStart: entry.dateStart,
      dateEnd: entry.dateEnd,
      extractionMethod: entry.extractionMethod,
      extractionConfidence: entry.extractionConfidence,
      isNone: entry.isNone,
      references,
      keywords: normalizeArray(entry.keywords).slice(0, 16),
      detailUrl: entry.detailUrl,
      browseUrl: `/browse/register-interests/${encodeURIComponent(slug)}`
    });
  }).sort(sortRegisterInterestRecords);
}

/**
 * The registered publishers (the providers registry and the attribution registry), for telling a
 * publisher from a system account (packages/core/src/publisher-accounts.mjs).
 */
export function browsePublisherIndex() {
  const providers = loadRegistry('providers');
  const attribution = /** @type {{ providers?: { name: string, aliases?: string[] }[] }} */ (readJson('data/database/providers.json', { providers: [] }));
  return publisherIndex([
    ...providers.providers.map((p) => ({ name: p.name, spellings: [p.full, ...(p.aliases || [])] })),
    ...(attribution.providers || []).map((d) => ({ name: d.name, spellings: d.aliases || [] })),
  ]);
}

/**
 * @param {RegisterInterestsFile} data
 * @returns {RawRegisterInterest[]}
 */
function expandRegisterInterestRecords(data) {
  const direct = normalizeArray(data?.interests || data?.items);
  if (direct.length) return direct;
  return normalizeArray(data?.browseShards || data?.canonicalShards || data?.shards).flatMap((shard) => {
    const relPath = String(shard.path || shard.url || '').replace(/^\/+/, '').replace(/[?#].*$/, '');
    if (!relPath) return [];
    const shardData = /** @type {RegisterInterestsFile} */ (readJson(relPath, { interests: [], items: [] }));
    const detailUrl = shard.url || `/${relPath.replace(/\\/g, '/')}`;
    return normalizeArray(shardData.interests || shardData.items).map((entry) => compactObject({ ...entry, detailUrl }));
  });
}

/**
 * @param {{ date?: unknown, memberName?: unknown, electedBody?: unknown, id?: unknown }} a
 * @param {{ date?: unknown, memberName?: unknown, electedBody?: unknown, id?: unknown }} b
 */
function sortRegisterInterestRecords(a, b) {
  return sortableRegisterDate(b.date).localeCompare(sortableRegisterDate(a.date))
    || String(a.memberName || '').localeCompare(String(b.memberName || ''))
    || String(a.electedBody || '').localeCompare(String(b.electedBody || ''))
    || String(a.id || '').localeCompare(String(b.id || ''));
}

/**
 * @param {unknown} value
 */
function sortableRegisterDate(value) {
  return /^\d{4}-\d{2}(-\d{2})?$/.test(String(value || '')) ? String(value) : '';
}

/**
 * @param {RegisterInterestEntry[]} interests
 */
function summarizeRegisterInterestEntries(interests) {
  const rows = normalizeArray(interests);
  const nonNil = rows.filter((interest) => !interest.isNone);
  return (nonNil.length ? nonNil : rows).slice(0, 3).map((interest) => {
    const text = truncateText(interest.interestText || '', 120);
    return compactJoin([interest.category, text], ': ');
  }).filter(Boolean).join(' / ');
}
