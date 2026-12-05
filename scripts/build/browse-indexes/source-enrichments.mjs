// Stage helpers: already-on-site enrichments of source records (provenance summaries, references).
import { cleanText, normalizeArray, normalizeReferences, compactJoin, compactObject, slugify } from './records.mjs';
import { dedupeReferences } from './election-references.mjs';
/** @typedef {import('./types.mjs').Reference} Reference */
/** @typedef {import('./types.mjs').SourceItem} SourceItem */
/** @typedef {import('./types.mjs').EnrichmentTarget} EnrichmentTarget */
/** @typedef {import('./types.mjs').SourceRecord} SourceRecord */

/**
 * @param {SourceRecord[]} sources
 * @param {{ targets?: EnrichmentTarget[] }} [alreadyOnSiteEnrichmentsData]
 */
export function applyAlreadyOnSiteEnrichments(sources, alreadyOnSiteEnrichmentsData = {}) {
  const targets = normalizeArray(alreadyOnSiteEnrichmentsData.targets);
  if (!targets.length) return;

  const byId = new Map(sources.map((source) => [String(source.id || ''), source]));
  for (const target of targets) {
    const sourceTargetId = cleanText(target.sourceTargetId || '');
    if (!sourceTargetId) continue;
    const sourceItems = normalizeArray(target.sourceItems);
    if (!sourceItems.length) continue;

    const existing = byId.get(sourceTargetId);
    const provenanceSummary = sourceEnrichmentProvenanceSummary(target);
    const enrichment = compactObject({
      sourceTargetId,
      targetEntityKind: target.targetEntityKind,
      targetEntityId: target.targetEntityId,
      targetTitle: target.targetTitle,
      targetBrowseUrl: target.targetBrowseUrl,
      sourceItemCount: target.sourceItemCount || sourceItems.length,
      confidence: target.confidence,
      safetyClasses: normalizeArray(target.safetyClasses),
      formats: normalizeArray(target.formats),
      providers: normalizeArray(target.providers),
      categories: normalizeArray(target.categories),
      enrichmentTypes: normalizeArray(target.enrichmentTypes),
      arcgisItemIds: uniqueCleanStrings(sourceItems.map((item) => item.arcgisItemId)),
      arcgisItemPages: uniqueCleanStrings(sourceItems.map((item) => item.arcgisItemPage)),
      serviceUrls: uniqueCleanStrings(sourceItems.map((item) => item.serviceUrl)),
      modifiedDates: uniqueCleanStrings(sourceItems.map((item) => item.modified)),
      accessStates: uniqueCleanStrings(sourceItems.map((item) => item.access)),
      licenseNotes: uniqueCleanStrings(sourceItems.map((item) => item.licenseNote)),
      provenanceSummary,
      sourceItems,
      evidence: normalizeArray(target.evidence)
    });

    if (existing) {
      existing.alreadyOnSiteEnrichments = [...normalizeArray(existing.alreadyOnSiteEnrichments), enrichment];
      existing.sourceItems = mergeSourceItems(existing.sourceItems, sourceItems);
      existing.references = dedupeReferences([
        ...normalizeReferences(existing.references),
        ...sourceEnrichmentReferences(target)
      ]);
      existing.keywords = mergeKeywordLists(existing.keywords, [
        'already-on-site-enrichment',
        'duplicate-source-match',
        ...normalizeArray(target.enrichmentTypes)
      ]);
      existing.description = appendSentence(
        existing.description,
        provenanceSummary || `${sourceItems.length} additional already-on-site duplicate-match source ${sourceItems.length === 1 ? 'row is' : 'rows are'} staged as metadata/provenance enrichment for this existing record.`
      );
      existing.publicationStatus = existing.publicationStatus || 'enriched';
      continue;
    }

    const title = cleanText(target.targetTitle || sourceTargetId);
    const id = `already-on-site-enrichment:${slugify(sourceTargetId)}`;
    sources.push(compactObject({
      id,
      slug: slugify(id),
      type: 'already-on-site-enrichment-source',
      title: target.targetEntityKind === 'source-family' ? `${title} provenance enrichment` : `${title} source/provenance enrichment`,
      subtitle: compactJoin([
        `${sourceItems.length} duplicate-match source ${sourceItems.length === 1 ? 'row' : 'rows'}`,
        normalizeArray(target.providers).join(', '),
        normalizeArray(target.formats).join(', ')
      ]),
      category: 'Already-on-site source enrichments',
      provider: normalizeArray(target.providers),
      description: provenanceSummary || `Additional source/provenance metadata for an existing Civgraph record. This does not create a duplicate map or data parent record.`,
      references: sourceEnrichmentReferences(target),
      downloads: [],
      sourceItems,
      alreadyOnSiteEnrichments: [enrichment],
      publicationStatus: 'enrichment-staged',
      proposedBrowsePath: 'Books / Tables / Sources > Already-on-site source enrichments',
      parentId: target.targetEntityId || sourceTargetId,
      parentTitle: title,
      relationship: 'metadata-enrichment',
      approval: compactObject({
        recommendedAction: 'enrich existing record; do not create duplicate parent',
        stagingId: sourceTargetId,
        confidence: target.confidence,
        sourceType: 'already-on-site duplicate match',
        provider: normalizeArray(target.providers).join('; ')
      }),
      keywords: mergeKeywordLists(['already-on-site-enrichment', 'duplicate-source-match'], normalizeArray(target.enrichmentTypes)),
      browseUrl: `/browse/sources/${encodeURIComponent(slugify(id))}`
    }));
  }
}

/**
 * @param {SourceItem[] | undefined} existing
 * @param {SourceItem[]} additions
 * @returns {SourceItem[]}
 */
function mergeSourceItems(existing, additions) {
  const out = [];
  const seen = new Set();
  for (const item of [...normalizeArray(existing), ...normalizeArray(additions)]) {
    const key = JSON.stringify([
      item.arcgisItemId || '',
      item.arcgisItemPage || '',
      item.serviceUrl || '',
      item.auditRowNumber || '',
      item.title || '',
      normalizeArray(item.formats).join('|')
    ]);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * @param {EnrichmentTarget} target
 */
function sourceEnrichmentProvenanceSummary(target) {
  const sourceItems = normalizeArray(target.sourceItems);
  if (!sourceItems.length) return '';
  if (!sourceItems.some(isArcgisSourceItem)) return genericSourceEnrichmentProvenanceSummary(target);
  const corpusLabel = isPeatlandEnrichmentTarget(target) ? 'Peatland Geoportal ArcGIS' : 'ArcGIS';
  const providers = uniqueCleanStrings([
    ...sourceItems.map((item) => item.provider),
    ...normalizeArray(target.providers)
  ]);
  const itemIds = uniqueCleanStrings(sourceItems.map((item) => item.arcgisItemId));
  const serviceUrls = uniqueCleanStrings(sourceItems.map((item) => item.serviceUrl));
  const modifiedDates = uniqueCleanStrings(sourceItems.map((item) => formatArcgisDate(item.modified)));
  const accessStates = uniqueCleanStrings(sourceItems.map((item) => item.access));
  const licenseNotes = uniqueCleanStrings(sourceItems.map((item) => item.licenseNote)).map(stripTrailingSentencePunctuation);
  const relatedCount = sourceItems.reduce((sum, item) => sum + normalizeArray(item.siblingItems).length, 0);
  const parts = [
    `${sourceItems.length} ${corpusLabel} metadata ${sourceItems.length === 1 ? 'item' : 'items'} staged as provenance for this existing Civgraph record`
  ];
  if (providers.length) parts.push(`owner/provider: ${limitListForSentence(providers, 4)}`);
  if (itemIds.length) parts.push(`ArcGIS item ${itemIds.length === 1 ? 'ID' : 'IDs'}: ${limitListForSentence(itemIds, 4)}`);
  if (modifiedDates.length) parts.push(`modified: ${limitListForSentence(modifiedDates, 3)}`);
  if (accessStates.length) parts.push(`access: ${limitListForSentence(accessStates, 3)}`);
  if (serviceUrls.length) parts.push(`${serviceUrls.length} service ${serviceUrls.length === 1 ? 'link' : 'links'} preserved as references`);
  if (relatedCount) parts.push(`${relatedCount} related ArcGIS sibling/context ${relatedCount === 1 ? 'item' : 'items'} preserved as references`);
  if (licenseNotes.length) parts.push(`licence note: ${limitListForSentence(licenseNotes, 2)}`);
  return `${parts.join('; ')}.`;
}

/**
 * @param {EnrichmentTarget} target
 */
function genericSourceEnrichmentProvenanceSummary(target) {
  const sourceItems = normalizeArray(target.sourceItems);
  const targetLabel = target.targetEntityKind === 'source-family' ? 'this Civgraph source-family record' : 'this existing Civgraph record';
  const providers = uniqueCleanStrings([
    ...sourceItems.map((item) => item.provider),
    ...normalizeArray(target.providers)
  ]);
  const formats = uniqueCleanStrings([
    ...sourceItems.flatMap((item) => normalizeArray(item.formats)),
    ...normalizeArray(target.formats)
  ]);
  const datasetUrls = uniqueCleanStrings(sourceItems.map((item) => item.providerDatasetUrl));
  const relationships = uniqueCleanStrings(sourceItems.map((item) => item.relationship));
  const licenceTitles = uniqueCleanStrings(sourceItems.map((item) => item.licenseTitle));
  const parts = [
    `${sourceItems.length} related provider/source ${sourceItems.length === 1 ? 'row is' : 'rows are'} staged as provenance for ${targetLabel}`
  ];
  if (providers.length) parts.push(`provider: ${limitListForSentence(providers, 4)}`);
  if (formats.length) parts.push(`formats: ${limitListForSentence(formats, 6)}`);
  if (datasetUrls.length) parts.push(`${datasetUrls.length} provider dataset ${datasetUrls.length === 1 ? 'link' : 'links'} preserved as references`);
  if (licenceTitles.length) parts.push(`licence: ${limitListForSentence(licenceTitles, 3)}`);
  if (relationships.length) parts.push(`relationship: ${limitListForSentence(relationships, 2)}`);
  return `${parts.join('; ')}.`;
}

/**
 * @param {EnrichmentTarget} target
 * @returns {Reference[]}
 */
function sourceEnrichmentReferences(target) {
  /** @type {Reference[]} */
  const refs = [];
  if (target.targetBrowseUrl) {
    refs.push(compactObject({
      label: `Existing Civgraph record: ${cleanText(target.targetTitle || target.targetEntityId || target.sourceTargetId)}`,
      url: target.targetBrowseUrl,
      source: 'Civgraph',
      role: 'matched-existing-record'
    }));
  }
  if (target.sourceRecordBrowseUrl) {
    refs.push(compactObject({
      label: `Existing Civgraph source record: ${cleanText(target.sourceTargetId)}`,
      url: target.sourceRecordBrowseUrl,
      source: 'Civgraph',
      role: 'matched-source-record'
    }));
  }
  for (const item of normalizeArray(target.sourceItems)) {
    if (item.providerDatasetUrl) {
      refs.push(compactObject({
        label: `Provider dataset: ${cleanText(item.title || target.targetTitle || item.providerDatasetUrl)}`,
        url: item.providerDatasetUrl,
        source: cleanText(item.provider || 'Source provider'),
        role: 'canonical-provider-dataset',
        type: normalizeArray(item.formats)[0] || null,
        note: compactJoin([
          item.relationship,
          item.licenseTitle ? `licence: ${item.licenseTitle}` : ''
        ], '; ')
      }));
    }
    if (item.licenseUrl) {
      refs.push(compactObject({
        label: item.licenseTitle ? `Licence: ${item.licenseTitle}` : 'Source licence',
        url: item.licenseUrl,
        source: cleanText(item.provider || 'Source provider'),
        role: 'source-licence'
      }));
    }
    if (!isArcgisSourceItem(item)) continue;
    const title = cleanText(item.title || item.arcgisItemId || 'ArcGIS item');
    const provider = cleanText(item.provider || 'ArcGIS Online / Peatland Geoportal');
    if (item.arcgisItemPage) {
      refs.push(compactObject({
        label: `ArcGIS item: ${title}`,
        url: item.arcgisItemPage,
        source: provider,
        role: 'arcgis-item-page',
        type: normalizeArray(item.formats)[0] || null,
        note: compactJoin([
          item.arcgisItemId ? `Item ID ${item.arcgisItemId}` : '',
          item.modified ? `modified ${formatArcgisDate(item.modified)}` : '',
          item.access ? `access ${item.access}` : ''
        ], '; ')
      }));
    }
    if (item.serviceUrl) {
      refs.push(compactObject({
        label: `ArcGIS service: ${title}`,
        url: item.serviceUrl,
        source: provider,
        role: 'arcgis-service-url',
        type: 'ArcGIS service',
        note: compactJoin([
          normalizeArray(item.geometryTypes).length ? `geometry: ${normalizeArray(item.geometryTypes).join(', ')}` : '',
          normalizeArray(item.capabilities).length ? `capabilities: ${normalizeArray(item.capabilities).join(', ')}` : '',
          Number.isFinite(Number(item.serviceLayerCount)) ? `${item.serviceLayerCount} layers` : ''
        ], '; ')
      }));
    }
    for (const sibling of normalizeArray(item.siblingItems)) {
      const siblingTitle = cleanText(sibling.title || sibling.itemId || 'Related ArcGIS item');
      const siblingType = cleanText(sibling.type || 'ArcGIS item');
      if (sibling.itemPage) {
        refs.push(compactObject({
          label: `Related ArcGIS ${siblingType}: ${siblingTitle}`,
          url: sibling.itemPage,
          source: 'ArcGIS Online',
          role: 'arcgis-related-item',
          type: siblingType,
          note: sibling.itemId ? `Item ID ${sibling.itemId}` : ''
        }));
      }
      if (sibling.serviceUrl) {
        refs.push(compactObject({
          label: `Related ArcGIS service: ${siblingTitle}`,
          url: sibling.serviceUrl,
          source: 'ArcGIS Online',
          role: 'arcgis-related-service',
          type: siblingType
        }));
      }
    }
  }
  return refs;
}

/**
 * @param {SourceItem | null | undefined} item
 */
function isArcgisSourceItem(item) {
  return Boolean(
    item?.arcgisItemId ||
    item?.arcgisItemPage ||
    /arcgis\.com|FeatureServer|MapServer|ImageServer|SceneServer/i.test(cleanText(item?.serviceUrl || '')) ||
    normalizeArray(item?.siblingItems).some((sibling) => sibling?.itemId || sibling?.itemPage || sibling?.serviceUrl)
  );
}

/**
 * @param {EnrichmentTarget} target
 */
function isPeatlandEnrichmentTarget(target) {
  return /peatland-geoportal/i.test(JSON.stringify([
    target.sourceTargetId,
    target.categories,
    target.enrichmentTypes,
    target.sourceItems
  ]));
}

/**
 * @param {unknown} values
 * @returns {string[]}
 */
export function uniqueCleanStrings(values) {
  const out = [];
  const seen = new Set();
  for (const value of normalizeArray(values).flatMap((item) => normalizeArray(item))) {
    const clean = cleanText(value);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

/**
 * @param {unknown} values
 * @param {number} [limit]
 */
function limitListForSentence(values, limit = 3) {
  const cleanValues = uniqueCleanStrings(values);
  if (cleanValues.length <= limit) return cleanValues.join(', ');
  return `${cleanValues.slice(0, limit).join(', ')} and ${cleanValues.length - limit} more`;
}

/**
 * @param {unknown} value
 */
function formatArcgisDate(value) {
  const clean = cleanText(value);
  if (!clean) return '';
  const dateMatch = clean.match(/(\d{4}-\d{2}-\d{2})/);
  if (dateMatch) return dateMatch[1];
  const numeric = Number(clean);
  if (Number.isFinite(numeric) && numeric > 100000000000) {
    return new Date(numeric).toISOString().slice(0, 10);
  }
  return clean;
}

/**
 * @param {unknown} value
 */
function stripTrailingSentencePunctuation(value) {
  return cleanText(value).replace(/[.]+$/g, '');
}

/**
 * @param {...unknown} lists
 */
export function mergeKeywordLists(...lists) {
  /** @type {string[]} */
  const out = [];
  for (const list of lists) {
    for (const value of normalizeArray(list)) {
      const clean = cleanText(value);
      if (!clean || out.includes(clean)) continue;
      out.push(clean);
    }
  }
  return out;
}

/**
 * @param {unknown} value
 * @param {unknown} sentence
 */
function appendSentence(value, sentence) {
  const base = cleanText(value || '');
  const addition = cleanText(sentence || '');
  if (!addition || base.includes(addition)) return base;
  return base ? `${base} ${addition}` : addition;
}
