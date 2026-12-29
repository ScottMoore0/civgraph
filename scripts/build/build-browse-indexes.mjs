#!/usr/bin/env node
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { resolveApprovedPublicationSources } from '../lib/approved-publication-index.mjs';
import { withoutInternalNotes } from '../lib/map-licence.mjs';
import { publisherDescription } from '../lib/source-description.mjs';
import { isPublicMap, isPublicStatistic, statisticGeographyIds } from '@civgraph/map/public-map.mjs';
import { loadFactsModel } from '../lib/facts-model.mjs';
import { ELECTION_MANIFEST } from '@civgraph/loader/paths.mjs';
import { accountNames, recordWithoutAccounts } from '@civgraph/core/publisher-accounts.mjs';
import { registerEntryWithoutAddresses } from '@civgraph/core/register-addresses.mjs';
import { ROOT, OUT_DIR, DETAILS_DIR, GENERATED_AT, FEATURE_SAMPLE_LIMIT, SOURCE_DETAIL_SHARD_DIR, SOURCE_DETAIL_SHARD_SIZE, REGISTER_INTEREST_INDEX_SHARD_DIR, REGISTER_INTEREST_INDEX_SHARD_SIZE, SOURCE_INDEX_SHARD_DIR, SOURCE_INDEX_SHARD_SIZE, PERSON_INDEX_SHARD_DIR, PERSON_INDEX_SHARD_SIZE } from './browse-indexes/context.mjs';
import { ensureUniqueSlugs, normalizeArray, compactObject, slugify } from './browse-indexes/records.mjs';
import { readJson, writeJson } from './browse-indexes/json-io.mjs';
import { readThumbnailManifest } from './browse-indexes/thumbnails.mjs';
import { buildMaps, buildMapClassInfo } from './browse-indexes/maps.mjs';
import { buildElections, buildNiLocalGroupRecords, applyElectionReaderFixes, readElectionDetails, buildElectionResultSubEntries, applyGazetteElectionExtras, applyRoundCompleteness, readCouncilStatistics, readBallotPaperStatistics, readAgreeingArticles, buildStatisticsOnlyRounds, buildPartyTotalsRounds } from './browse-indexes/elections.mjs';
import { buildFeatureGroups } from './browse-indexes/features.mjs';
import { buildParties, addListFacets } from './browse-indexes/parties.mjs';
import { buildPersons } from './browse-indexes/persons.mjs';
import { linkRegisterInterestsToPersons, buildRegisterInterests, browsePublisherIndex } from './browse-indexes/register-interests.mjs';
import { councilMinuteBookSources } from './browse-indexes/council-minute-books.mjs';
import { mergeSourceEnrichmentInputs, applySourceReaderLabels, buildSources, mergeDuplicateSources, linkListedSources, referenceWorkSources, sourceRawMetadata } from './browse-indexes/sources.mjs';
import { reportPartyLabelFolds, writeElectionContestShards, writeElectionListIndex, writeDetailFiles, buildSourceDetailShardAssignments, writeSourceDetailShards, writePersonIndexShards, writeRegisterInterestIndexShards, writeSourceIndexShards, compactSourceIndexRecord, compactRegisterInterestIndexRecord } from './browse-indexes/writers.mjs';
/** @typedef {import('./browse-indexes/types.mjs').RawMapsFile} RawMapsFile */

const ENTITY_GROUPS = [
  { id: 'maps', label: 'Maps', description: 'Catalogue map entries, metadata, downloads, source credits, and interactive-map links.' },
  { id: 'elections', label: 'Elections', description: 'Election entries by election, with links to open the corresponding election layer.' },
  { id: 'features', label: 'Features', description: 'Boundary features by source map, including election geography groups where available.' },
  { id: 'parties', label: 'Parties / Labels', description: 'Party and ticket labels observed in election data.' },
  { id: 'persons', label: 'Persons', description: 'Candidate and elected-person entries observed in election bundles.' },
  { id: 'offices', label: 'Offices', description: 'Offices people held (ministries, mayoralties, party leaderships) and who held them, each tenure cited.' },
  { id: 'register-interests', label: 'Register Interests', description: 'MLA and Northern Ireland MP register of interests records, linked back to source editions and datasets.' },
  { id: 'sources', label: 'Books / Tables / Sources', description: 'Books, tables, datasets, map downloads, source files, and references.' },
  { id: 'proni', label: 'PRONI Records', description: 'Archival catalogue records from the PRONI eCatalogue (Public Record Office of Northern Ireland), browsable by their original hierarchy. Open Government Licence.' }
];

main();

function main() {
  mkdirSync(DETAILS_DIR, { recursive: true });

  const mapsData = /** @type {RawMapsFile} */ (readJson('data/database/maps.json', { categories: [], maps: [] }));
  const dataEntriesData = readJson('data/database/data-entries.json', { dataEntries: [] });
  const booksData = readJson('data/database/books.json', { categories: [], books: [] });
  const externalSourcesData = readJson('data/database/external-sources.json', { sources: [] });
  const approvedPublicationSourcesData = readJson('data/database/approved-publication-sources.json', { sources: [] });
  approvedPublicationSourcesData.sources = resolveApprovedPublicationSources(approvedPublicationSourcesData);
  const rawSourceDocumentsData = readJson('data/database/raw-source-documents.json', { sources: [] });
  const mediumPriorityPublicationSourcesData = readJson('data/database/medium-priority-publication-sources.json', { sources: [] });
  const peatlandGeoportalSourcesData = readJson('data/database/peatland-geoportal-sources.json', { sources: [], targets: [], reviewRows: [] });
  const niRegisterSourcesData = readJson('data/database/ni-register-sources.json', { sources: [] });
  const niRegisterInterestsData = readJson('data/database/ni-register-interests.json', { interests: [], shards: [] });
  const alreadyOnSiteEnrichmentsData = readJson('data/database/already-on-site-enrichments.json', { targets: [], reviewRows: [] });
  const browseSourceInputs = {
    sources: [
      ...normalizeArray(externalSourcesData.sources || externalSourcesData.items),
      ...normalizeArray(approvedPublicationSourcesData.sources || approvedPublicationSourcesData.items),
      ...normalizeArray(rawSourceDocumentsData.sources || rawSourceDocumentsData.items),
      ...normalizeArray(mediumPriorityPublicationSourcesData.sources || mediumPriorityPublicationSourcesData.items),
      ...normalizeArray(peatlandGeoportalSourcesData.sources || peatlandGeoportalSourcesData.items),
      ...normalizeArray(niRegisterSourcesData.sources || niRegisterSourcesData.items),
      ...councilMinuteBookSources(readJson('data/database/council-minute-books.json', { volumes: [] })),
      ...referenceWorkSources()
    ]
  };
  const sourceEnrichmentInputs = mergeSourceEnrichmentInputs(alreadyOnSiteEnrichmentsData, peatlandGeoportalSourcesData);
  const spatialIndex = readJson('data/database/spatial-index.json', { maps: [], features: [] });
  const partyIds = readJson('data/elections-source/data/party-ids.json', { party_ids: [], aliases: {} });
  const electionManifest = readJson(ELECTION_MANIFEST, { elections: [], totals: {} });
  const thumbnailIds = readThumbnailManifest();

  const categoriesById = new Map((mapsData.categories || []).map((category) => [category.id, category]));
  const mapClassInfoById = buildMapClassInfo(mapsData);
  // Browse lists the PUBLIC maps -- visible, loadable, not a placeholder -- using the
  // shared rule in src/public-map.mjs. It used to apply its own filter and report 993
  // while the homepage said 1,0xx and the file held 1,031 entries: three answers to one
  // question, none of them wrong on its own terms. Loadability is decided by the RENDER
  // record, since the DoBIH layers carry no catalogue `files` yet draw perfectly.
  const renderLayerIds = new Set(
    (readJson('render/metadata/maps-test.json', { layers: [] }).layers || [])
      .map((/** @type {{ sourceMapId?: string }} */ layer) => layer.sourceMapId).filter(Boolean));
  const rawMaps = mapsData.maps || [];
  const rawById = new Map(rawMaps.map((map) => [map.id, map]));
  const publicIds = new Set(rawMaps
    .filter((map) => isPublicMap(map, (id) => rawById.get(id), (id) => renderLayerIds.has(id)))
    .map((map) => map.id));
  // A census statistic is public when the boundary map it is drawn on is (isPublicStatistic):
  // the filter used to test the statistic's own id against maps.json, which never holds it, so
  // all 80 dropped out and /browse/maps/data-2021-religion-catholic-ward said "Map not found".
  const rawEntriesById = new Map(normalizeArray(dataEntriesData.dataEntries).map((entry) => [entry.id, entry]));
  const statisticGeographies = statisticGeographyIds(rawMaps.filter((map) => publicIds.has(map.id)));
  const maps = buildMaps(mapsData, dataEntriesData, categoriesById, mapClassInfoById, thumbnailIds, readJson('data/catalogue/map-about.json', { maps: {} }).maps)
    .filter((entry) => (entry.type === 'data-entry'
      ? isPublicStatistic(rawEntriesById.get(entry.id), (id) => statisticGeographies.has(id))
      : publicIds.has(/** @type {string} */ (entry.id))));   // buildMaps keeps only records with an id
  let elections = buildElections(electionManifest, thumbnailIds);
  const parentElections = elections;
  const electionDetails = readElectionDetails(parentElections);
  applyElectionReaderFixes(parentElections, electionDetails);
  const electionResultEntries = buildElectionResultSubEntries(parentElections, electionDetails);
  for (const parent of parentElections) {
    parent.resultEntries = electionResultEntries
      .filter((entry) => entry.parentElectionKey === parent.key)
      .map((entry) => compactObject({
        key: entry.key,
        title: entry.title,
        resultName: entry.resultName,
        resultKind: entry.resultKind,
        browseUrl: entry.browseUrl
      }));
    parent.resultEntryCount = parent.resultEntries.length;
  }
  // The pre-1973 Northern Ireland council rounds, one entry a year in the list and in search
  // (src/ni-local-groups.mjs); each round keeps its own record, page and address.
  const niLocalGroupRecords = buildNiLocalGroupRecords(parentElections, electionDetails);
  // The Department of Housing's council statistics, on the detail only (not the list cards), and
  // the polling days of 1934, 1955 and 1960 Civgraph holds those figures for and no contests.
  const { byKey: councilStatistics, days: statisticsDays } = readCouncilStatistics(parentElections);
  const statisticsOnlyRounds = buildStatisticsOnlyRounds(statisticsDays, councilStatistics);
  // Rejected ballot papers, and postal and proxy votes, on the detail only.
  const ballotPaperStatistics = readBallotPaperStatistics(parentElections);
  const agreeingArticles = readAgreeingArticles(parentElections);
  // The elections held as party totals only, under their own body (owner, 22 Dec 2026, w62-1901-cork).
  const partyTotalsRounds = buildPartyTotalsRounds();
  elections = [...parentElections, ...niLocalGroupRecords, ...statisticsOnlyRounds, ...partyTotalsRounds, ...electionResultEntries];
  applyGazetteElectionExtras(parentElections, electionResultEntries);
  applyRoundCompleteness(parentElections, electionResultEntries);
  const featureGroups = buildFeatureGroups(spatialIndex, maps, parentElections);
  const withoutMap = new Set(parentElections.filter((election) => election.placeholder).map((election) => String(election.key)));
  const { parties, partyDetails, partyNames, folds: partyFolds } = buildParties(partyIds, electionDetails, withoutMap);
  reportPartyLabelFolds(partyFolds);
  const { persons } = buildPersons(electionDetails, parties, partyNames, withoutMap);
  // Payers' and donors' postal addresses never reach Browse (owner, 29 Nov 2026).
  const registerInterests = buildRegisterInterests(niRegisterInterestsData).map(registerEntryWithoutAddresses);
  const sources = buildSources(booksData, dataEntriesData, maps, parentElections, thumbnailIds, browseSourceInputs, sourceEnrichmentInputs);
  for (const source of sources) applySourceReaderLabels(source);
  // A source page shows the publisher's own description, or Phelim Birch's, and never one the
  // pipeline wrote (owner, 29 Nov 2026; scripts/lib/source-description.mjs says how they are told apart).
  const catalogueMaps = new Map((mapsData.maps || []).map((map) => [String(map.id), map]));
  for (const source of sources) source.description = publisherDescription(source, (id) => catalogueMaps.get(id));
  const sourceMerges = mergeDuplicateSources(sources);
  // System accounts are not publishers (owner, 29 Nov 2026): out of the provider lists and the
  // texts Browse shows, before anything reads them (lists, facets, pages, the graph).
  const publishers = browsePublisherIndex();
  const accounts = accountNames([...sources, ...maps], publishers);
  sources.forEach((source, i) => { sources[i] = recordWithoutAccounts(source, publishers, accounts); });
  maps.forEach((map, i) => { maps[i] = recordWithoutAccounts(map, publishers, accounts); });
  // The record as maps.json holds it, for a contributor's raw view, without the notes kept for the
  // owner only (a held-back licence's terms, why a map is hidden; owner, 29 Nov 2026).
  const rawMapsById = new Map((mapsData.maps || []).map((map) => [map.id, withoutInternalNotes(map)]));
  const rawDataEntriesById = new Map(normalizeArray(dataEntriesData.dataEntries || dataEntriesData.entries).map((entry) => [entry.id || entry.slug || slugify(entry.name || entry.title), entry]));
  const rawElectionsByKey = new Map(normalizeArray(electionManifest.elections).map((entry) => [entry.key, entry]));
  const rawBooksById = new Map(normalizeArray(booksData.books || booksData.items).map((book) => [`book:${book.id || book.slug || slugify(book.title || book.name)}`, book]));
  const rawExternalSourcesById = new Map(normalizeArray(browseSourceInputs.sources).map((entry) => [entry.id || `external:${slugify(entry.title || entry.url || '')}`, entry]));
  ensureUniqueSlugs(maps);
  ensureUniqueSlugs(elections);
  ensureUniqueSlugs(featureGroups);
  ensureUniqueSlugs(parties);
  ensureUniqueSlugs(persons);
  ensureUniqueSlugs(registerInterests);
  ensureUniqueSlugs(sources);
  linkListedSources(sources, normalizeArray(mediumPriorityPublicationSourcesData.sources), maps);
  linkRegisterInterestsToPersons(registerInterests, persons);
  const personFacets = addListFacets(parties, partyDetails, persons, electionDetails, partyNames);
  // A feature group links to its map's record by the map's final slug.
  const mapSlugById = new Map(maps.map((map) => [map.id, map.slug]));
  for (const group of featureGroups) {
    if (mapSlugById.has(group.sourceMapId)) group.mapSlug = /** @type {string} ensureUniqueSlugs gave every map a slug */ (mapSlugById.get(group.sourceMapId));
    else delete group.mapSlug;
  }
  const sourceDetailShardByKey = buildSourceDetailShardAssignments(sources);
  const sourceIndexItems = sources.map((source) => compactSourceIndexRecord(source, sourceDetailShardByKey));
  const registerInterestIndexItems = registerInterests.map(compactRegisterInterestIndexRecord);
  const registerInterestIndexShards = writeRegisterInterestIndexShards(registerInterestIndexItems);

  writeJson('maps.json', { schemaVersion: 1, generatedAt: GENERATED_AT, total: maps.length, items: maps });
  writeJson('elections.json', { schemaVersion: 1, generatedAt: GENERATED_AT, total: elections.length, items: elections });
  writeElectionListIndex(elections);
  writeJson('features.json', {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    totalFeatureRecords: spatialIndex.features?.length || 0,
    totalFeatureGroups: featureGroups.length,
    featureSampleLimit: FEATURE_SAMPLE_LIMIT,
    items: featureGroups
  });
  writeJson('parties.json', { schemaVersion: 1, generatedAt: GENERATED_AT, total: parties.length, items: parties });
  // Sharded for the same reason as the source index: a single persons.json reached
  // 25.18 MB across 13,113 people and breached Cloudflare Pages' 25 MB per-file limit,
  // failing the deploy gate. The runtime loader (site/browse/data.js loadIndex) and the graph
  // build/validators resolve shards generically via indexLayout === 'sharded', so no
  // consumer needed changing.
  const personIndexShards = writePersonIndexShards(persons);
  writeJson('persons.json', {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    total: persons.length,
    indexLayout: 'sharded',
    indexShardStrategy: 'fixed-size',
    indexShardSize: PERSON_INDEX_SHARD_SIZE,
    indexShardDir: `/data/browse/${PERSON_INDEX_SHARD_DIR}`,
    shards: personIndexShards
  });
  // The People filter options (body, decade, elected, party with every spelling of it in the
  // person records), so Browse can offer them without reading the 16 MB person index.
  writeJson('persons-facets.json', { schemaVersion: 1, generatedAt: GENERATED_AT, total: persons.length, facets: personFacets }, { compact: true });
  writeJson('register-interests.json', {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    total: registerInterests.length,
    indexLayout: 'sharded',
    indexShardStrategy: 'fixed-size',
    indexShardSize: REGISTER_INTEREST_INDEX_SHARD_SIZE,
    indexShardDir: `/data/browse/${REGISTER_INTEREST_INDEX_SHARD_DIR}`,
    detailLayout: 'external-shards',
    defaultSort: { key: 'date', direction: 'desc' },
    sortOptions: [
      { key: 'date', label: 'Date' },
      { key: 'memberName', label: 'Politician' },
      { key: 'electedBody', label: 'Elected body' },
      { key: 'constituency', label: 'Constituency' },
      { key: 'interestCount', label: 'Interests' },
      { key: 'sourceCount', label: 'Source rows' }
    ],
    filterFields: ['electedBody', 'memberType', 'chamber', 'constituency', 'categories', 'sourceKinds', 'isNone'],
    shards: registerInterestIndexShards
  });
  // The aggregate search index is split into fixed-size shards so the manifest
  // (data/browse/sources.json) and every shard stay under the 25 MB Cloudflare
  // Pages per-file limit as the source corpus grows. The runtime loader and the
  // validators/graph build resolve shards via indexLayout === 'sharded'.
  const sourceIndexShards = writeSourceIndexShards(sourceIndexItems);
  writeJson('sources.json', {
    schemaVersion: 2,
    generatedAt: GENERATED_AT,
    total: sources.length,
    indexLayout: 'sharded',
    indexShardStrategy: 'fixed-size',
    indexShardSize: SOURCE_INDEX_SHARD_SIZE,
    indexShardDir: `/data/browse/${SOURCE_INDEX_SHARD_DIR}`,
    detailLayout: 'sharded',
    detailShardStrategy: 'fixed-size',
    detailShardSize: SOURCE_DETAIL_SHARD_SIZE,
    detailShardDir: `/data/browse/details/${SOURCE_DETAIL_SHARD_DIR}`,
    shards: sourceIndexShards
  });

  writeDetailFiles('maps', maps, (record) => ({
    rawMetadata: record.type === 'data-entry'
      ? rawDataEntriesById.get(record.id)
      : rawMapsById.get(/** @type {string} */ (record.id))   // a map record has its id
  }));
  writeDetailFiles('elections', [...parentElections, ...niLocalGroupRecords, ...statisticsOnlyRounds, ...partyTotalsRounds], (record) => ({
    councilStatistics: councilStatistics.get(/** @type {string} */ (record.key)),
    ballotPaperStatistics: ballotPaperStatistics.get(/** @type {string} */ (record.key)),
    agreeingArticles: agreeingArticles.get(/** @type {string} */ (record.key)),
    rawMetadata: compactObject({
      manifest: rawElectionsByKey.get(record.parentElectionKey || record.key),
      result: record.resultMetadata || null,
      resultUrl: record.resultUrl,
      anchorUrl: record.anchorUrl
    })
  }), { prune: true });
  writeElectionContestShards(parentElections, electionResultEntries);
  writeDetailFiles('parties', Object.values(partyDetails));
  // A folded label's old address: its detail file now holds its party, so the path-style page
  // (packages/api/src/pages/browse-page.js) redirects /browse/parties/<old> to the party's own address.
  for (const party of Object.values(partyDetails)) {
    for (const oldSlug of party.previousSlugs || []) {
      writeJson(path.join('details', 'parties', `${oldSlug}.json`), { schemaVersion: 1, generatedAt: GENERATED_AT, item: compactObject(party) });
    }
  }
  writeJson('party-names.json', { schemaVersion: 1, generatedAt: GENERATED_AT, items: partyNames }, { compact: true });
  // Every source record merged into another, so the merges can be read and checked.
  writeJson('source-merges.json', {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    note: 'Source records that were the same work listed more than once (same title and address, or a table staged from the record it repeats), each merged into one record. The old addresses open the merged record. Built by scripts/build/build-browse-indexes.mjs mergeDuplicateSources.',
    total: sourceMerges.length,
    items: sourceMerges
  });
  writeSourceDetailShards(sources, (record) => ({
    rawMetadata: sourceRawMetadata(record, {
      rawMapsById,
      rawDataEntriesById,
      rawElectionsByKey,
      rawBooksById,
      rawExternalSourcesById,
      electionDetails
    })
  }), sourceDetailShardByKey);

  writeJson('index.json', {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    groups: ENTITY_GROUPS,
    counts: {
      maps: maps.length,
      elections: elections.length,
      featureGroups: featureGroups.length,
      featureRecords: spatialIndex.features?.length || 0,
      parties: parties.length,
      persons: persons.length,
      // Offices with at least one recorded holder: scripts/build/build-office-pages.mjs writes their pages.
      offices: (() => { const model = loadFactsModel(ROOT); const held = new Set(model.tenures.map((t) => t.officeId)); return model.offices.filter((o) => held.has(o.id)).length; })(),
      'register-interests': registerInterests.length,
      sources: sources.length,
      proni: 1538177
    },
    entrypoints: {
      maps: '/data/browse/maps.json',
      elections: '/data/browse/elections.json',
      // The Elections list reads this; elections.json has every field of every record.
      electionsList: '/data/browse/elections-list.json',
      features: '/data/browse/features.json',
      parties: '/data/browse/parties.json',
      persons: '/data/browse/persons.json',
      'register-interests': '/data/browse/register-interests.json',
      sources: '/data/browse/sources.json'
    },
    notes: [
      'Browse is generated from static repository data.',
      'Feature records are grouped by map and loaded lazily from existing spatial-index sidecars to avoid creating thousands of static files.',
      'Open in interactive map and Open election layer links target the main site route with hash state.'
    ]
  });

  console.log(`Browse indexes written to ${path.relative(ROOT, OUT_DIR)}`);
  console.log(`- maps: ${maps.length}`);
  console.log(`- elections: ${elections.length}`);
  console.log(`- feature groups: ${featureGroups.length} (${spatialIndex.features?.length || 0} feature records)`);
  console.log(`- parties: ${parties.length}`);
  console.log(`- persons: ${persons.length}`);
  console.log(`- register interests: ${registerInterests.length}`);
  console.log(`- sources: ${sources.length}`);
}
