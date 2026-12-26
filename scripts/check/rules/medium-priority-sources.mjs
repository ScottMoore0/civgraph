#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { resolveBrowseSourceItems } from '../../lib/browse-source-index.mjs';
import { namesLocalPlace } from '../../lib/local-places.mjs';
import { isWorkingKeyword, NO_MAP_SENTENCE, WORKING_CHIPS, WORKING_TEXT } from '../../lib/listed-sources.mjs';
import { BROWSE_DIR } from '@civgraph/loader/paths.mjs';
import { catalogueSections } from '@civgraph/loader/source-sections.mjs';

const ROOT = process.cwd();
const SIDE_CAR = path.join(ROOT, 'data', 'database', 'medium-priority-publication-sources.json');
const BROWSE_SOURCES = path.join(BROWSE_DIR, 'sources.json');
const BROWSE_MAPS = path.join(BROWSE_DIR, 'maps.json');
const SOURCE_SHARD_DIR = path.join(BROWSE_DIR, 'details', 'source-shards');
const EXPECTED_TOTAL = 2346;
const EXPECTED_READY = 1121;
const EXPECTED_REVIEW = 1225;
// Whether Civgraph has a map of the source (scripts/lib/listed-sources.mjs): each record's page
// links it, says nothing, or has the owner's sentence. When a map is added, its record moves here too.
const EXPECTED_HELD = { yes: 321, unsure: 392, no: 1633 };
const EXPECTED_GROUPS = new Map([
  ['Irish election source/enrichment data', 176],
  ['Authoritative boundary variants from Tailte/OSI/Open Data NI/NISRA', 270],
  ['Open Data NI boundary and statistical-geography files', 93],
  ['Local authority planning/property/open-data layers', 1637],
  ['Transport, roads, infrastructure, public assets', 170]
]);

main();

function main() {
  // See validate-raw-source-documents.mjs: data/browse is untracked build output
  // as of 2026-08-12, served from R2 in production and absent from a clean
  // checkout until `npm run build` has run.
  if (!existsSync(BROWSE_SOURCES)) {
    console.log('SKIP: data/browse/sources.json is absent.');
    console.log('  Browse data is build output, not tracked in git. Generate it first:  npm run build:browse');
    return;
  }

  const sidecar = readJson(SIDE_CAR);
  assert(sidecar.schemaVersion === 1, 'medium-priority sidecar must use schemaVersion 1');
  assert(!namesLocalPlace(sidecar), 'medium-priority sidecar leaks a local filesystem path');

  const sources = normalizeArray(sidecar.sources);
  assert(sources.length === EXPECTED_TOTAL, `expected ${EXPECTED_TOTAL} medium-priority source records, found ${sources.length}`);
  assert(sidecar.summary?.byPublicationStatus?.['approved-source-record'] === EXPECTED_READY, `expected ${EXPECTED_READY} approved source records`);
  assert(sidecar.summary?.byPublicationStatus?.['source-record-with-runtime-review'] === EXPECTED_REVIEW, `expected ${EXPECTED_REVIEW} runtime-review source records`);

  const ids = new Set();
  const heldCounts = new Map();
  const subjects = siteHeadings();
  const mapsByAddress = publicMapsByAddress();
  const groupCounts = new Map();
  for (const source of sources) {
    assert(source.id?.startsWith('medium-priority:'), `invalid medium-priority source id: ${source.id}`);
    assert(!ids.has(source.id), `duplicate medium-priority source id: ${source.id}`);
    ids.add(source.id);
    assert(source.type === 'approved-medium-priority-source', `invalid medium-priority type for ${source.id}: ${source.type}`);
    assert(source.title, `medium-priority source ${source.id} needs title`);
    assert(subjects.has(source.category), `medium-priority source ${source.id} has a category that is not one of the site's headings: ${source.category}`);
    assert(!workingText(source), `medium-priority source ${source.id} shows working text: ${workingText(source)}`);
    const held = source.civgraphMap?.held;
    heldCounts.set(held, (heldCounts.get(held) || 0) + 1);
    const heldMaps = normalizeArray(source.civgraphMap?.maps);
    if (held === 'no') {
      assert(source.description === NO_MAP_SENTENCE, `medium-priority source ${source.id} needs the approved sentence exactly: ${source.description}`);
      const mapped = mapsByAddress.get(address(source.url));
      assert(!mapped, `medium-priority source ${source.id} says Civgraph has no map of it, and map ${mapped} is made from its address`);
    } else {
      assert(!source.description, `medium-priority source ${source.id} must have no sentence: ${source.description}`);
      assert(source.civgraphMap?.by, `medium-priority source ${source.id} does not say why it has no sentence`);
    }
    assert(held === 'yes' ? heldMaps.length > 0 : heldMaps.length === 0, `medium-priority source ${source.id} (map held: ${held}) names ${heldMaps.length} maps`);
    assert(normalizeArray(source.provider).length > 0, `medium-priority source ${source.id} needs provider`);
    assert(normalizeArray(source.statusChips).includes('Source record'), `medium-priority source ${source.id} needs Source record status chip`);
    assert(source.viewport?.status, `medium-priority source ${source.id} needs viewport metadata`);
    assert(source.shortCitation && source.fullCitation, `medium-priority source ${source.id} needs citation text`);
    assert(normalizeArray(source.sourceItems).length === 1, `medium-priority source ${source.id} should preserve one source item`);
    assert(source.approval?.recommendedAction, `medium-priority source ${source.id} lost approval action`);
    assert(!namesLocalPlace(source), `medium-priority source ${source.id} leaks a local filesystem path`);

    const group = source.sourceItems[0]?.groupTitle || 'Unknown';
    groupCounts.set(group, (groupCounts.get(group) || 0) + 1);
    if (source.publicationStatus === 'approved-source-record') {
      assert(!normalizeArray(source.approval?.residualBlockers).length, `approved source ${source.id} still has residual blockers`);
    } else {
      assert(source.publicationStatus === 'source-record-with-runtime-review', `review source ${source.id} has publication status ${source.publicationStatus}`);
      assert(source.approval?.approvalState, `review source ${source.id} lost its approval state`);
    }
  }

  for (const [group, expected] of EXPECTED_GROUPS.entries()) {
    assert(groupCounts.get(group) === expected, `expected ${expected} rows for ${group}, found ${groupCounts.get(group) || 0}`);
  }

  for (const [held, expected] of Object.entries(EXPECTED_HELD)) {
    assert(heldCounts.get(held) === expected, `expected ${expected} records with map held "${held}", found ${heldCounts.get(held) || 0}`);
    assert(sidecar.summary?.byCivgraphMap?.[held] === expected, `the file's summary says ${sidecar.summary?.byCivgraphMap?.[held]} records have map held "${held}", not ${expected}`);
  }

  const mapSlugs = new Set(normalizeArray(readJson(BROWSE_MAPS).items).map((/** @type {{ slug: string }} */ map) => map.slug));
  const browse = readJson(BROWSE_SOURCES);
  browse.items = resolveBrowseSourceItems(browse, ROOT);
  assert(Array.isArray(browse.items), 'data/browse/sources.json must contain items');
  const browseById = new Map(browse.items.map((/** @type {{ id: string }} */ item) => [item.id, item]));
  const shardCache = new Map();
  let verifiedDetails = 0;
  for (const source of sources) {
    const indexItem = browseById.get(source.id);
    assert(indexItem, `missing Browse source index item for ${source.id}`);
    assert(indexItem?.publicationStatus === source.publicationStatus, `Browse source ${source.id} lost publication status`);
    assert(indexItem?.approval?.recommendedAction === source.approval.recommendedAction, `Browse source ${source.id} lost approval metadata`);
    assert(indexItem?.detailUrl, `Browse source ${source.id} has no detailUrl`);
    const detail = readDetail(indexItem.detailUrl, shardCache, source.id);
    assert(detail, `detail shard does not contain ${source.id}`);
    assert(detail?.fullCitation, `detail ${source.id} lost full citation`);
    assert(detail?.viewport?.status, `detail ${source.id} lost viewport metadata`);
    const detailSourceItems = normalizeArray(detail?.sourceItems);
    assert(detailSourceItems.length >= 1, `detail ${source.id} lost source item`);
    assert(
      detailSourceItems.some((item) => item.stagingId === source.approval.stagingId || item.auditRowNumber === source.sourceItems?.[0]?.auditRowNumber || item.title === source.title),
      `detail ${source.id} lost its medium-priority source item`
    );
    assert(detail?.approval?.recommendedAction === source.approval.recommendedAction, `detail ${source.id} lost approval action`);
    assert(!namesLocalPlace(detail), `detail ${source.id} leaks a local filesystem path`);
    // What the page shows: the sentence, the links to the maps, or neither; and no working text.
    assert((detail?.description || '') === (source.description || ''), `detail ${source.id} shows "${detail?.description}", not "${source.description || ''}"`);
    const linked = normalizeArray(detail?.relatedRecords).filter((record) => record.kind === 'browse-map');
    assert(linked.length === normalizeArray(source.civgraphMap.maps).length, `detail ${source.id} links ${linked.length} of its ${normalizeArray(source.civgraphMap.maps).length} maps`);
    for (const record of linked) assert(record.title && mapSlugs.has(record.id), `detail ${source.id} links a map that is not on the site: ${record.id}`);
    assert(detail?.category === source.category, `detail ${source.id} has category ${detail?.category}, not ${source.category}`);
    for (const [where, record] of [['detail', detail], ['index item', indexItem]]) assert(!workingText(record), `${where} ${source.id} shows working text: ${workingText(record)}`);
    verifiedDetails += 1;
  }

  console.log(`Medium-priority publication validation passed: ${sources.length} records, ${verifiedDetails} Browse details verified, no local paths exposed.`);
}

/**
 * The first field a reader meets that has working text, as "field: value", or ''.
 * @param {Record<string, unknown>} record
 */
function workingText(record) {
  for (const field of ['title', 'subtitle', 'category', 'description', 'provider', 'date', 'license', 'sourceHierarchy', 'statusChips', 'status', 'viewport', 'shortCitation', 'fullCitation', 'references', 'downloads', 'relatedRecords', 'keywords']) {
    // An address may hold any word; the words of a field may not.
    const shown = JSON.stringify(record[field] ?? '').replace(/https?:\/\/[^"\s]+/g, '');
    if (WORKING_TEXT.test(shown)) return `${field}: ${shown.slice(0, 160)}`;
  }
  const chip = normalizeArray(record['statusChips']).find((value) => WORKING_CHIPS.has(value));
  const keyword = normalizeArray(record['keywords']).find((value) => isWorkingKeyword(value));
  return chip ? `statusChips: ${chip}` : keyword ? `keywords: ${keyword}` : '';
}

/** The names a listed source's category may be: the site's headings, and the two open data portals'. */
function siteHeadings() {
  const read = (/** @type {string} */ file) => readJson(path.join(ROOT, file));
  const { sections } = catalogueSections(read('data/catalogue/catalogue.json'), read('data/registries/catalogue-kinds.json').kinds,
    read('data/registries/election-bodies.json').groups.electionsHome.order, read('data/catalogue/source-sections.json').browseHeadings);
  /** @param {import('@civgraph/loader/source-sections.mjs').Heading[]} list @returns {string[]} */
  const names = (list) => list.flatMap((heading) => [heading.name, ...names(heading.headings)]);
  return new Set([...names(sections).filter((name) => name !== 'Other'), 'Open data (data.gov.ie)', 'Open data (Open Data NI)']);
}

/** A dataset's address as it is compared: no scheme, "www.", query or closing slash. @param {unknown} url */
function address(url) {
  return String(url || '').toLowerCase().replace(/^https?:\/\/(?:www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
}

/** Each address a visible map gives as its source, with the map's id. @returns {Map<string, string>} */
function publicMapsByAddress() {
  const byAddress = new Map();
  for (const map of normalizeArray(readJson(path.join(ROOT, 'data', 'database', 'maps.json')).maps)) {
    if (map.hidden) continue;
    for (const reference of normalizeArray(map.references)) if (/\/dataset\/./.test(String(reference?.url))) byAddress.set(address(reference.url), map.id);
  }
  return byAddress;
}

/**
 * @param {string} detailUrl
 * @param {Map<string, { items?: unknown }>} cache
 * @param {string} id
 */
function readDetail(detailUrl, cache, id) {
  const shardName = detailUrl.split('/').pop();
  assert(shardName, `invalid detail URL for ${id}: ${detailUrl}`);
  if (!cache.has(shardName)) {
    cache.set(shardName, readJson(path.join(SOURCE_SHARD_DIR, shardName)));
  }
  // set just above when it was missing
  return normalizeArray(/** @type {{ items?: unknown }} */ (cache.get(shardName)).items).find((item) => item.id === id);
}

function readJson(/** @type {string} */ filePath) {
  assert(existsSync(filePath), `missing required file: ${path.relative(ROOT, filePath)}`);
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function normalizeArray(/** @type {unknown} */ value) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * @param {unknown} condition
 * @param {string} message
 * @returns {asserts condition}
 */
function assert(condition, message) {
  if (!condition) throw new Error(message);
}
