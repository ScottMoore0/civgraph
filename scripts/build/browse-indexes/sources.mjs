// Stage: books, data entries, maps, elections and external sources -> Browse source records.
import { normalizeLinks } from '../../lib/browse-links.mjs';
import { sourceAvailabilityDisplay, sourceAvailabilityLinks } from '../../lib/source-availability.mjs';
import { isWorkingKeyword, LISTED_SOURCE_TYPE } from '../../lib/listed-sources.mjs';
import { statisticCsvs } from '@civgraph/map/public-map.mjs';
import { CDN_BASE } from '@civgraph/map/cdn-url.js';
import { RENAMED_ELECTION_DATES } from '@civgraph/map/src/app/url-compat.mjs';
import { readProvenance } from '@civgraph/loader/election-provenance.mjs';
import { formatCount, cleanText, humanizeSlug, normalizeArray, normalizeReferences, compactJoin, compactObject, slugify, sortByTitle } from './records.mjs';
import { readJson } from './json-io.mjs';
import { thumbnailForCandidates, normalizeExternalThumbnail } from './thumbnails.mjs';
import { dedupeReferences } from './election-references.mjs';
import { applyAlreadyOnSiteEnrichments, mergeKeywordLists } from './source-enrichments.mjs';
/** @typedef {import('./types.mjs').RawCategory} RawCategory */
/** @typedef {import('./types.mjs').RawDataEntriesFile} RawDataEntriesFile */
/** @typedef {import('./types.mjs').RawBooksFile} RawBooksFile */
/** @typedef {import('./types.mjs').ElectionDetail} ElectionDetail */
/** @typedef {import('./types.mjs').LabelsCache} LabelsCache */
/** @typedef {import('./types.mjs').BrowseElection} BrowseElection */
/** @typedef {import('./types.mjs').EnrichmentTarget} EnrichmentTarget */
/** @typedef {import('./types.mjs').EnrichmentInput} EnrichmentInput */
/** @typedef {import('./types.mjs').RawExternalSource} RawExternalSource */
/** @typedef {import('./types.mjs').SourceRecord} SourceRecord */
/** @typedef {import('./types.mjs').MapRecord} MapRecord */

/**
 * @param {...EnrichmentInput} inputs
 */
export function mergeSourceEnrichmentInputs(...inputs) {
  return {
    targets: inputs.flatMap((input) => normalizeArray(input?.targets)),
    reviewRows: inputs.flatMap((input) => normalizeArray(input?.reviewRows))
  };
}

/**
 * Catalogue words a reader can use, in the record, the D1 column and the facet alike (UX review
 * M3). The publication pipeline's categories carry its own stage names ("Approved tables",
 * "Medium-priority: Local authority planning/property/open-data layers"); a licence was spelt
 * five ways ("CC BY 4.0", "Creative Commons Attribution 4.0", "cc-by", ...), each its own
 * filter option; and emitted descriptions end "Published as a Books/Tables/Sources source
 * record under CC BY 4.0", which is the pipeline describing itself.
 */
// A function, not a module const: main() runs on import, before a later const is initialised.
function licenceLabels() {
  return new Map([
    ['creative commons attribution 4.0', 'CC BY 4.0'],
    // data.gov.ie's licence ids: its "cc-by" is Creative Commons Attribution 4.0.
    ['cc-by', 'CC BY 4.0'],
    ['cc-by-sa', 'CC BY-SA 4.0'],
    ['creative commons attribution share-alike 4.0', 'CC BY-SA 4.0'],
    ['cc-by-nc', 'CC BY-NC 4.0'],
    ['cc-by-nc-sa', 'CC BY-NC-SA 4.0'],
    ['creative commons attribution-noncommercial-noderivatives 4.0', 'CC BY-NC-ND 4.0'],
    ['cc-zero', 'CC0 1.0'],
    ['open government licence v3.0', 'OGL v3.0'],
    ['uk open government licence (ogl)', 'OGL v3.0'],
    ['license not specified', 'Not specified'],
    ['licence not specified', 'Not specified']
  ]);
}

/**
 * @template V
 * @param {V} value
 * @returns {V | string}
 */
function readerLicence(value) {
  if (typeof value !== 'string') return value;
  const text = cleanText(value);
  /** @type {LabelsCache} */ (readerLicence).labels ||= licenceLabels();
  // set on the line before
  return /** @type {Map<string, string>} */ (/** @type {LabelsCache} */ (readerLicence).labels).get(text.toLowerCase()) || text;
}

/**
 * @template V
 * @param {V} value
 * @returns {V | string}
 */
function readerSourceCategory(value) {
  if (typeof value !== 'string') return value;
  const text = cleanText(value)
    .replace(/^Approved\s+(?=\S)/i, '');
  if (text === 'data-population') return 'Population data';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * @param {{ category?: unknown, license?: unknown, description?: unknown }} source
 */
export function applySourceReaderLabels(source) {
  if (source.category) source.category = readerSourceCategory(source.category);
  if (source.license) source.license = readerLicence(source.license);
  if (typeof source.description === 'string') {
    source.description = source.description
      .replace(/\s*Published as a Books\/Tables\/Sources source(?:[- ]table)? record(?: under ([^.]+))?\./,
        (_match, licence) => (licence ? ` Licence: ${readerLicence(licence)}.` : ''))
      .trim();
  }
}

/**
 * @param {RawBooksFile} booksData
 * @param {RawDataEntriesFile} dataEntriesData
 * @param {MapRecord[]} maps
 * @param {BrowseElection[]} elections
 * @param {Set<string>} thumbnailIds
 * @param {{ sources?: RawExternalSource[], items?: RawExternalSource[] }} [externalSourcesData]
 * @param {{ targets?: EnrichmentTarget[] }} [alreadyOnSiteEnrichmentsData]
 * @returns {SourceRecord[]}
 */
export function buildSources(booksData, dataEntriesData, maps, elections, thumbnailIds, externalSourcesData = {}, alreadyOnSiteEnrichmentsData = {}) {
  /** @type {SourceRecord[]} */
  const sources = [];
  const bookCategories = new Map((booksData.categories || []).map((category) => [category.id, category]));
  for (const book of normalizeArray(booksData.books || booksData.items)) {
    const id = `book:${book.id || book.slug || slugify(book.title || book.name)}`;
    /** @type {RawCategory} */
    const category = bookCategories.get(book.category) || {};
    sources.push(compactObject({
      id,
      slug: slugify(id),
      type: 'book',
      title: cleanText(book.title || book.name || id),
      subtitle: compactJoin([book.year, book.publisher, category.name]),
      category: category.name || book.category || 'Books',
      date: book.date || book.year || null,
      provider: normalizeArray(book.provider || book.publisher),
      description: cleanText(book.description || ''),
      thumbnail: thumbnailForCandidates(thumbnailIds, [`book-${book.id || book.slug}`, book.thumbnailId], book.title || book.name || id, 'book'),
      references: normalizeReferences(book.references),
      downloads: normalizeLinks([book.downloads, book.file, book.pdf, book.url, book.archiveUrl].filter(Boolean)),
      browseUrl: `/browse/sources/${encodeURIComponent(slugify(id))}`
    }));
  }
  // A census statistic has one page, among the maps (owner, 8 Dec 2026); its old source address
  // redirects there (core statistic-source-slug.mjs). Only one without that page (hidden) is here.
  const statisticPages = new Set(maps.filter((map) => map.type === 'data-entry').map((map) => map.id));
  for (const entry of normalizeArray(dataEntriesData.dataEntries || dataEntriesData.entries)) {
    if (statisticPages.has(entry.id)) continue;
    const id = `table:${entry.id || entry.slug || slugify(entry.title || entry.name)}`;
    sources.push(compactObject({
      id,
      slug: slugify(id),
      type: 'table',
      title: cleanText(entry.title || entry.name || id),
      subtitle: compactJoin([entry.year, normalizeArray(entry.provider).join(', '), entry.category]),
      category: entry.category || 'Tables',
      date: entry.date || entry.year || null,
      provider: normalizeArray(entry.provider || entry.providers),
      description: cleanText(entry.description || ''),
      thumbnail: thumbnailForCandidates(thumbnailIds, [entry.layerId, entry.mapId, entry.sourceMapId, entry.geography, entry.id], entry.title || entry.name || id, 'table'),
      license: entry.source?.licence?.short || entry.source?.licence?.name || null,
      references: normalizeReferences(entry.references || entry.sources || entry.source),
      downloads: normalizeLinks([entry.downloads, entry.sourceDownload, entry.file, entry.files, ...statisticCsvs(entry).map((file) => `${CDN_BASE}/${file}`)].filter(Boolean)),
      browseUrl: `/browse/sources/${encodeURIComponent(slugify(id))}`
    }));
  }
  for (const map of maps) {
    if (map.type !== 'map') continue;
    if (!map.sourceFiles?.length && !map.downloads?.length && !map.references?.length) continue;
    const id = `map-source:${map.id}`;
    sources.push(compactObject({
      id,
      slug: slugify(id),
      type: 'map-source',
      title: `${map.title} source files`,
      subtitle: compactJoin([map.category, map.provider?.join(', ')]),
      category: 'Map sources',
      date: map.date || null,
      provider: map.provider,
      description: map.description,
      sourceMapId: map.id,
      thumbnail: map.thumbnail || null,
      references: map.references,
      downloads: [...(map.downloads || []), ...(map.sourceFiles || [])],
      interactiveUrl: map.interactiveUrl,
      browseUrl: `/browse/sources/${encodeURIComponent(slugify(id))}`
    }));
  }
  for (const election of elections) {
    if (!election.resultUrl && !election.anchorUrl) continue;
    const id = `election-source:${election.key}`;
    // An election whose date was corrected keeps its old source address (/_api/sources and
    // /browse/sources/<old slug> answer it through source_aliases): Belfast's 1961 round was
    // "...__1961" until its poll date was found (url-compat.mjs RENAMED_ELECTION_DATES).
    const [bodySlug, date] = String(election.key).split('__');
    const renamedFrom = RENAMED_ELECTION_DATES.filter(([body, , to]) => body === bodySlug && to === date)
      .map(([body, from]) => slugify(`election-source:${body}__${from}`));
    sources.push(compactObject({
      id,
      slug: slugify(id),
      ...(renamedFrom.length ? { previousSlugs: renamedFrom } : {}),
      type: 'election-source',
      title: `${election.title} ${election.date || ''}`.trim(),
      subtitle: compactJoin([election.body, election.subtitle]),
      category: 'Election sources',
      date: election.date || null,
      provider: normalizeArray(election.provider),
      description: `Generated election bundle for ${election.title}.`,
      sourceMapId: election.sourceMapId,
      thumbnail: election.thumbnail || null,
      references: normalizeReferences(election.references || []),
      downloads: normalizeLinks([election.resultUrl, election.anchorUrl].filter(Boolean)),
      interactiveUrl: election.interactiveUrl,
      browseUrl: `/browse/sources/${encodeURIComponent(slugify(id))}`
    }));
  }
  for (const entry of normalizeArray(externalSourcesData.sources || externalSourcesData.items)) {
    const id = entry.id || `external:${slugify(entry.title || entry.url || '')}`;
    const title = cleanText(entry.title || entry.name || id);
    const slug = entry.slug || slugify(id);
    // A source gone from its publisher links its archived copy, and keeps its original address
    // as originalUrl (scripts/lib/source-availability.mjs); a reference to that address does too.
    const links = sourceAvailabilityLinks(entry.url, entry.availability);
    const references = normalizeReferences(entry.references || entry.sourceReferences || entry.source || entry.url)
      .map((ref) => (links.originalUrl && ref.url === links.originalUrl ? { ...ref, url: links.url, originalUrl: links.originalUrl } : ref));
    const downloads = normalizeLinks([entry.downloads, entry.links, entry.downloadUrl].filter(Boolean));
    const availability = sourceAvailabilityDisplay(entry.availability);
    const statusChips = [...normalizeArray(entry.statusChips), ...(availability ? [availability.chip] : [])];
    sources.push(compactObject({
      id,
      slug,
      type: entry.type || 'external-source',
      title,
      subtitle: cleanText(entry.subtitle || compactJoin([entry.date || entry.year, entry.provider, entry.category])),
      category: entry.category || 'External sources',
      date: entry.date || entry.year || null,
      provider: normalizeArray(entry.provider || entry.providers || entry.source),
      description: cleanText(entry.description || ''),
      url: links.url || references.find((ref) => ref.url)?.url || null,
      originalUrl: links.originalUrl,
      thumbnail: normalizeExternalThumbnail(entry.thumbnail, title),
      references,
      downloads,
      keywords: normalizeArray(entry.keywords),
      sourceItems: normalizeArray(entry.sourceItems),
      status: entry.status || availability?.status || statusChips[0] || null,
      statusChips,
      sourceHierarchy: normalizeArray(entry.sourceHierarchy),
      viewport: entry.viewport || null,
      shortCitation: entry.shortCitation || null,
      fullCitation: entry.fullCitation || null,
      relatedRecords: normalizeArray(entry.relatedRecords),
      duplicateCount: entry.duplicateCount || null,
      license: entry.license || null,
      approval: entry.approval || null,
      publicationStatus: entry.publicationStatus || null,
      proposedBrowsePath: entry.proposedBrowsePath || null,
      variantOf: entry.variantOf || null,
      parentId: entry.parentId || null,
      parentTitle: entry.parentTitle || null,
      parentSlug: entry.parentSlug || null,
      dateDisplay: entry.dateDisplay || null,
      temporalCoverage: entry.temporalCoverage || null,
      archiveItemUrl: entry.archiveItemUrl || null,
      facts: normalizeArray(entry.facts),
      permission: entry.permission || null,
      relationship: entry.relationship || null,
      browseUrl: `/browse/sources/${encodeURIComponent(slug)}`
    }));
  }
  applyAlreadyOnSiteEnrichments(sources, alreadyOnSiteEnrichmentsData);
  return sources.sort(sortByTitle);
}

/**
 * Merge source records that are the same work listed more than once (UX review 2026-10-31,
 * M3: "(Continue to) Make Inroads ..." appeared three times under three pipeline categories).
 *
 * Conservative: two records are merged only on direct evidence that they are one work --
 *   1. the same title (folded) AND the same address (scheme, www, query and trailing slash
 *      ignored); or
 *   2. the same title AND one record's approval names the other as the record it was
 *      staged from (approval.stagingId, medium-prep:x = medium-priority:x).
 * A shared title alone is not enough: the CSO publishes several different census tables
 * called "Population" in one year, each with its own matrix code.
 *
 * The surviving record gains the others' providers, keywords, references and downloads, lists
 * them in mergedFrom (id, slug, type, category, approval, variant parent) and keeps their
 * slugs in previousSlugs, which the browse index, /_api/sources and /browse/sources/<slug>
 * resolve to it. Returns the merges for the report. Mutates `sources`.
 * @param {SourceRecord[]} sources
 */
export function mergeDuplicateSources(sources) {
  // The pipeline record types a work can be listed under more than once: the publication gate,
  // the medium-priority tranches, variants and the raw source tables and documents. Books,
  // maps, elections and external sources are curated one record per work and never merged.
  const MERGEABLE_SOURCE_TYPE = /^(approved-|raw-source-|medium-priority|peatland-geoportal-)/;
  // Which record of a merged group keeps its address, other things equal: the reader-facing
  // reference or book record before a table or variant staged from it.
  const SOURCE_SURVIVOR_ORDER = [
    'approved-book-or-report-source', 'approved-source-reference-source', 'approved-spatial-source-source',
    'approved-medium-priority-source', 'approved-table-source', 'approved-variant-source',
    'raw-source-document', 'raw-source-table'
  ];
  const foldTitle = (/** @type {unknown} */ value) => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const canonicalUrl = (/** @type {unknown} */ value) => String(value || '').trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '')
    .replace(/[#?].*$/, '').replace(/\/+$/, '').toLowerCase();
  const stagingKey = (/** @type {unknown} */ value) => String(value || '').replace(/^medium-prep:/, 'medium-priority:');
  const mergeable = sources.filter((source) => MERGEABLE_SOURCE_TYPE.test(String(source.type || '')) && foldTitle(source.title));

  const parent = new Map(mergeable.map((source) => [source, source]));
  const find = (/** @type {SourceRecord} */ source) => {
    let root = source;
    // every mergeable record is a key of parent, and its value another of them
    while (parent.get(root) !== root) root = /** @type {SourceRecord} */ (parent.get(root));
    parent.set(source, root);
    return root;
  };
  const union = (/** @type {SourceRecord} */ a, /** @type {SourceRecord} */ b) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent.set(rb, ra); };

  const byTitleUrl = new Map();
  const byId = new Map(mergeable.map((source) => [String(source.id), source]));
  for (const source of mergeable) {
    if (!source.url) continue;
    const key = `${foldTitle(source.title)}\u0000${canonicalUrl(source.url)}`;
    if (byTitleUrl.has(key)) union(byTitleUrl.get(key), source);
    else byTitleUrl.set(key, source);
  }
  for (const source of mergeable) {
    const staged = byId.get(stagingKey(source.approval?.stagingId));
    if (staged && staged !== source && foldTitle(staged.title) === foldTitle(source.title)) union(staged, source);
  }

  /** @type {Map<SourceRecord, SourceRecord[]>} */
  const groups = new Map();
  for (const source of mergeable) {
    const root = find(source);
    if (!groups.has(root)) groups.set(root, []);
    /** @type {SourceRecord[]} */ (groups.get(root)).push(source);   // set on the line before
  }
  const rank = (/** @type {SourceRecord} */ source) => {
    // a mergeable record's type matched MERGEABLE_SOURCE_TYPE
    const order = SOURCE_SURVIVOR_ORDER.indexOf(/** @type {string} */ (source.type));
    return [
      source.url ? 1 : 0,
      normalizeArray(source.references).length + normalizeArray(source.downloads).length,
      source.description ? 1 : 0,
      -(order === -1 ? SOURCE_SURVIVOR_ORDER.length : order)
    ];
  };
  const better = (/** @type {SourceRecord} */ a, /** @type {SourceRecord} */ b) => {
    const x = rank(a);
    const y = rank(b);
    for (let i = 0; i < x.length; i += 1) if (x[i] !== y[i]) return /** @type {number} */ (x[i]) > /** @type {number} */ (y[i]);
    return String(a.id) < String(b.id);
  };

  const merges = [];
  const removed = new Set();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    // Only a record of the approved-publication gate is merged away: its validator
    // (validate-approved-publication-path.mjs) finds it in the survivor's mergedFrom. The
    // medium-priority, raw-source and peatland validators require each of their records to
    // stand on its own, so those are only ever the record that survives.
    const removable = (/** @type {SourceRecord} */ source) => /^approved-(publication|variant):/.test(String(source.id || ''));
    const keepers = group.filter((source) => !removable(source));
    const pool = keepers.length ? keepers : group;
    const survivor = pool.reduce((best, source) => (better(source, best) ? source : best));
    const others = group.filter((source) => source !== survivor && removable(source));
    if (!others.length) continue;
    survivor.provider = [...new Set([...normalizeArray(survivor.provider), ...others.flatMap((source) => normalizeArray(source.provider))])];
    survivor.keywords = mergeKeywordLists(survivor.keywords, ...others.map((source) => source.keywords));
    survivor.references = dedupeReferences([...normalizeReferences(survivor.references), ...others.flatMap((source) => normalizeReferences(source.references))]);
    const downloads = new Map();
    for (const link of [...normalizeArray(survivor.downloads), ...others.flatMap((source) => normalizeArray(source.downloads))]) {
      const key = typeof link === 'string' ? link : (link?.url || JSON.stringify(link));
      if (!downloads.has(key)) downloads.set(key, link);
    }
    survivor.downloads = [...downloads.values()];
    if (!survivor.description) survivor.description = others.find((source) => source.description)?.description;
    if (!survivor.license) survivor.license = others.find((source) => source.license)?.license;
    if (!survivor.date) survivor.date = others.find((source) => source.date)?.date;
    survivor.mergedFrom = others.map((source) => compactObject({
      id: source.id,
      slug: source.slug,
      type: source.type,
      category: source.category,
      approval: compactObject({ recommendedAction: source.approval?.recommendedAction }),
      variantOf: source.variantOf?.id ? { id: source.variantOf.id } : undefined
    }));
    survivor.previousSlugs = [...new Set([...normalizeArray(survivor.previousSlugs), ...others.map((source) => source.slug).filter(Boolean)])];
    for (const source of others) removed.add(source);
    merges.push({
      id: survivor.id,
      slug: survivor.slug,
      title: survivor.title,
      merged: others.map((source) => ({ id: source.id, slug: source.slug, type: source.type, category: source.category }))
    });
  }
  for (let i = sources.length - 1; i >= 0; i -= 1) if (removed.has(sources[i])) sources.splice(i, 1);
  const byRule = merges.length ? `${merges.length} record(s) now stand for ${removed.size + merges.length}` : 'none';
  console.log(`- sources: merged duplicate listings of one work: ${byRule}; ${removed.size} record(s) removed, their addresses kept as previousSlugs (data/browse/source-merges.json)`);
  for (const merge of merges.slice(0, 5)) {
    console.log(`    ${merge.title} <- ${merge.merged.map((m) => m.type).join(', ')}`);
  }
  // a mergeable record has a title (foldTitle above)
  return merges.sort((a, b) => /** @type {string} */ (a.title).localeCompare(/** @type {string} */ (b.title)));
}

/**
 * The listed sources' pages (scripts/lib/listed-sources.mjs): each one Civgraph has a map of links
 * its maps, none cites its own page, and none shows a catalogue working code among its keywords,
 * its own or a merged record's. A map that is named and not on the site stops the build. Mutates `sources`.
 * @param {SourceRecord[]} sources  after mergeDuplicateSources
 * @param {RawExternalSource[]} listed  data/database/medium-priority-publication-sources.json
 * @param {MapRecord[]} maps  the public maps, their slugs final
 */
export function linkListedSources(sources, listed, maps) {
  const mapsById = new Map(maps.map((map) => [map.id, map]));
  const heldById = new Map(listed.map((record) => [record.id, record.civgraphMap?.maps || []]));
  for (const source of sources) {
    if (source.type !== LISTED_SOURCE_TYPE) continue;
    source.keywords = normalizeArray(source.keywords).filter((keyword) => !isWorkingKeyword(keyword));
    // An enrichment row names the record it was matched to: here that is this very page.
    source.references = normalizeArray(source.references).filter((ref) => !(/^matched-(?:source|existing)-record$/.test(String(ref.role)) && String(ref.url).startsWith('/browse/sources/')));
    const held = (heldById.get(source.id) || []).map((id) => {
      const map = mapsById.get(id);
      if (!map) throw new Error(`${source.id} names a map that is not on the site: ${id}`);
      // A map named only by its date ("April 2023") is named with its group.
      const dateOnly = /^(?:[A-Z][a-z]+ )?\d{4}$/.test(String(map.title));
      return { kind: 'browse-map', id: map.slug, title: dateOnly && map.category ? `${map.category}, ${map.title}` : map.title };
    });
    if (held.length) source.relatedRecords = held;
  }
}

/**
 * The reference works the election results are taken from or checked against
 * (data/database/reference-works.json), as source records, each saying how many contests cite
 * it (the election provenance, packages/loader/src/election-provenance.mjs) so a reader following a citation finds the work
 * and what Civgraph takes from it (UX review 2026-10-31, L12).
 */
export function referenceWorkSources() {
  const works = normalizeArray(readJson('data/database/reference-works.json', { sources: [] }).sources);
  if (!works.length) return [];
  const provenance = normalizeArray(readProvenance()?.contests);
  return works.map((work) => {
    const cites = (/** @type {{ title?: unknown, url?: unknown } | null | undefined} */ source) => normalizeArray(work.citedAs).some((text) => String(source?.title || '').includes(text) || String(source?.url || '').includes(text));
    let contests = 0;
    let checked = 0;
    const bodies = new Set();
    for (const contest of provenance) {
      const matching = normalizeArray(contest.sources).filter(cites);
      if (!matching.length) continue;
      contests += 1;
      if (matching.some((source) => source['checked'])) checked += 1;
      if (contest['body']) bodies.add(contest['body']);
    }
    const electorates = work.electorateFile
      ? normalizeArray(readJson(work.electorateFile, { records: [] }).records).length
      : 0;
    const authors = normalizeArray(work.authors);
    const byline = work.editorNote ? `${work.editorNote.charAt(0).toUpperCase()}${work.editorNote.slice(1)}` : authors.join(', ');
    const imprint = [work.place, work.publisher, work.date].filter(Boolean).join(', ');
    const usage = [
      contests ? `${formatCount(contests)} contest ${contests === 1 ? 'record cites' : 'records cite'} it as a source${checked ? `, ${formatCount(checked)} of them with figures checked against it` : ''}.` : '',
      electorates ? `Electorates for ${formatCount(electorates)} contests are read from it.` : ''
    ].filter(Boolean).join(' ');
    const references = [
      work.url ? { label: work.archiveUrl ? 'The work online' : 'The work', url: work.url, source: work.publisher, role: 'source-work' } : null,
      work.archiveUrl ? { label: 'Internet Archive copy', url: work.archiveUrl, source: 'Internet Archive', role: 'source-mirror' } : null,
      ...normalizeArray(work.pages).map(([label, url]) => ({
        label: `${label} (Internet Archive copy, 2020)`,
        url: `https://web.archive.org/web/2020/${url}`,
        source: 'Internet Archive',
        role: 'source-page'
      }))
    ].filter(Boolean);
    const fullCitation = `${authors.length ? `${authors.join(', ')}${work.editorNote && /edited/.test(work.editorNote) ? ' (ed.)' : ''}, ` : ''}${work.title}${imprint ? ` (${imprint})` : ''}${work.isbn ? `, ISBN ${work.isbn}` : ''}.${work.reprint ? ` ${work.reprint}` : ''}`;
    return compactObject({
      id: work.id,
      slug: slugify(work.id),
      type: 'reference-work',
      title: work.title,
      subtitle: compactJoin([byline, imprint]),
      category: work.category || 'Reference works',
      date: work.date || null,
      provider: [work.publisher].filter(Boolean),
      description: [work.description, work.reprint && !String(work.description || '').includes('Reprinted') ? work.reprint : '',
        `How Civgraph uses it: ${work.uses}`, usage, work.copyright].filter(Boolean).join(' '),
      url: work.url || null,
      references,
      keywords: [...normalizeArray(work.keywords), ...authors, ...[...bodies].map(humanizeSlug)],
      shortCitation: `${authors[0]?.split(/[,(]/)[0].trim() || work.publisher}${work.date ? ` (${work.date})` : ''}`,
      fullCitation,
      license: work.copyright ? { status: 'provider-specific', note: work.copyright } : null,
      publicationStatus: 'reference'
    });
  });
}

/**
 * @param {SourceRecord} record
 * @param {{ rawMapsById: Map<unknown, unknown>, rawDataEntriesById: Map<unknown, unknown>, rawElectionsByKey: Map<unknown, unknown>, rawBooksById: Map<unknown, unknown>, rawExternalSourcesById?: Map<unknown, unknown>, electionDetails: Map<string, ElectionDetail> }} context
 */
export function sourceRawMetadata(record, context) {
  if (record.type === 'book') return context.rawBooksById.get(record.id);
  if (record.type === 'table') return context.rawDataEntriesById.get(String(record.id || '').replace(/^table:/, ''));
  if (record.type === 'map-source') return context.rawMapsById.get(record.sourceMapId);
  if (record.type === 'election-source') {
    const key = String(record.id || '').replace(/^election-source:/, '');
    return compactObject({
      manifest: context.rawElectionsByKey.get(key),
      resultUrl: record.downloads?.[0]?.url,
      anchorUrl: record.downloads?.[1]?.url
    });
  }
  if (/^(wikipedia-article|internet-archive-raster-map|external-source|approved-[a-z-]+-source|raw-source-[a-z-]+|register-source-[a-z-]+)$/.test(/** @type {string} */ (record.type)) || /^(external|approved-publication|approved-variant|raw-source|medium-priority|ni-register):/.test(String(record.id || ''))) {
    return context.rawExternalSourcesById?.get(record.id) || null;
  }
  return null;
}
