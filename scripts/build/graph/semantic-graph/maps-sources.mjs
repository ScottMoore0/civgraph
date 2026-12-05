// Stage: Browse sources, maps and feature groups -> graph entities and statements.
import { isGraphExcludedSource } from '../graph-source-exclusions.mjs';
import { makeEntityId, slugify } from '../../../lib/graph-entity-id.mjs';
import { TYPE, PROP, PARENT_CARD_BODY } from './context.mjs';
import { urlValue, inferFileName, inferFormat, entityValue, stringValue, dateValue, numberValue, qualifier, compactObject, normalizeArray, normalizeKey, joinDistinct, searchHintList, formatNumberLike } from './records.mjs';
import { sourceByRecordKey, mapLayerByKey, addEntity, addStatement, getBodyEntity, getElectionEntity, getGenericSourceEntity, getProviderEntity, getMapCategoryEntity, addDateStatements, getMapLayerEntityId, getSourceFileEntity, normalizeDownloadLinks, addBrowseMappings } from './store.mjs';
/** @typedef {import('./types.mjs').SourceRecord} SourceRecord */
/** @typedef {import('./types.mjs').MapRecord} MapRecord */
/** @typedef {import('./types.mjs').FeatureGroupRecord} FeatureGroupRecord */

/** @param {SourceRecord[]} items */
export function buildSourceEntities(items) {
  for (const item of items) {
    if (isGraphExcludedSource(item)) continue;
    const id = makeEntityId('source', item.id || item.slug || item.title);
    addEntity(id, {
      typeIds: [TYPE.source],
      label: item.title || item.id || 'Source',
      description: item.description || item.subtitle || '',
      browseType: 'sources',
      browseSlug: item.slug || slugify(item.id || item.title),
      browseUrl: item.browseUrl,
      sourceUrl: item.url,
      attributes: compactObject({
        sourceCategory: item.category,
        provider: joinDistinct(item.provider),
        publicationStatus: item.publicationStatus,
        date: item.date,
        referenceCount: item.referenceCount,
        downloadCount: item.downloadCount
      })
    });
    addBrowseMappings('sources', item, id);
    if (item.id) sourceByRecordKey.set(normalizeKey(item.id), id);
    if (item.slug) sourceByRecordKey.set(normalizeKey(item.slug), id);
    if (item.title) sourceByRecordKey.set(normalizeKey(item.title), id);
    if (item.category) addStatement({
      subjectId: id,
      propertyId: PROP.sourceKind,
      value: stringValue(item.category)
    });
    if (item.date) addDateStatements(id, item.date);
    if (item.url) addStatement({
      subjectId: id,
      propertyId: PROP.url,
      value: urlValue(item.url)
    });
    for (const providerLabel of normalizeArray(item.provider)) {
      const providerId = getProviderEntity(providerLabel);
      addStatement({
        subjectId: id,
        propertyId: PROP.provider,
        value: entityValue(providerId)
      });
    }
    for (const download of normalizeDownloadLinks(item.downloads)) {
      const fileId = getSourceFileEntity(download, { parentLabel: item.title, relationship: 'source-download' });
      addStatement({
        subjectId: id,
        propertyId: PROP.download,
        value: entityValue(fileId),
        qualifiers: [
          qualifier(PROP.fileFormat, stringValue(download.type || inferFormat(download.url || download.label))),
          qualifier(PROP.url, urlValue(download.url))
        ].filter(Boolean)
      });
    }
    for (const reference of normalizeArray(item.references)) {
      if (!reference?.url) continue;
      const sourceId = getGenericSourceEntity(reference, { sourceKind: 'source-reference' });
      addStatement({
        subjectId: id,
        propertyId: PROP.source,
        value: entityValue(sourceId),
        qualifiers: [
          qualifier(PROP.url, urlValue(reference.url)),
          qualifier(PROP.sourceKind, stringValue(reference.role || reference.source || 'source-reference'))
        ].filter(Boolean)
      });
    }
  }
}

/** @param {MapRecord[]} items */
export function buildMapEntities(items) {
  for (const item of items) {
    const id = makeEntityId('map-layer', item.slug || item.id || item.title);
    addEntity(id, {
      typeIds: [TYPE.mapLayer],
      label: item.title || item.id || 'Map layer',
      description: item.description || item.subtitle || '',
      browseType: 'maps',
      browseSlug: item.slug || slugify(item.id || item.title),
      browseUrl: item.browseUrl,
      attributes: compactObject({
        category: item.category,
        categoryId: item.categoryId,
        group: item.group,
        date: item.date,
        years: item.years,
        provider: joinDistinct(item.provider),
        status: item.status,
        loadable: item.loadable,
        labelProperty: item.labelProperty,
        sourceMapId: item.sourceMapId,
        layerId: item.layerId,
        searchHints: searchHintList([
          item.category,
          item.categoryId,
          item.group,
          item.provider,
          item.sourceMapId,
          item.layerId
        ], 20)
      })
    });
    addBrowseMappings('maps', item, id);
    for (const key of [item.id, item.slug, item.sourceMapId, item.layerId, item.title].filter(Boolean)) {
      if (!mapLayerByKey.has(normalizeKey(key))) mapLayerByKey.set(normalizeKey(key), id);
    }
    if (item.category) addStatement({
      subjectId: id,
      propertyId: PROP.mapCategory,
      value: entityValue(getMapCategoryEntity(item.category)) || stringValue(item.category)
    });
    const electionBodyLabel = item.parentCard ? PARENT_CARD_BODY[slugify(item.parentCard)] : null;
    if (electionBodyLabel) addStatement({
      subjectId: id,
      propertyId: PROP.electedBody,
      value: entityValue(getBodyEntity(electionBodyLabel))
    });
    if (item.date) addDateStatements(id, item.date);
    if (item.interactiveUrl) addStatement({
      subjectId: id,
      propertyId: PROP.interactiveUrl,
      value: urlValue(item.interactiveUrl)
    });
    for (const providerLabel of normalizeArray(item.provider)) {
      const providerId = getProviderEntity(providerLabel);
      addStatement({
        subjectId: id,
        propertyId: PROP.provider,
        value: entityValue(providerId)
      });
    }
    for (const file of normalizeArray(item.sourceFiles)) {
      if (!file?.url) continue;
      const fileId = getSourceFileEntity(file, { parentLabel: item.title, relationship: 'map-source-file' });
      addStatement({
        subjectId: id,
        propertyId: PROP.sourceFile,
        value: entityValue(fileId),
        qualifiers: [
          qualifier(PROP.fileFormat, stringValue(file.label || inferFormat(file.url))),
          qualifier(PROP.url, urlValue(file.url))
        ].filter(Boolean)
      });
    }
    for (const download of normalizeDownloadLinks(item.downloads)) {
      const fileId = getSourceFileEntity(download, { parentLabel: item.title, relationship: 'map-download' });
      addStatement({
        subjectId: id,
        propertyId: PROP.download,
        value: entityValue(fileId),
        qualifiers: [
          qualifier(PROP.fileFormat, stringValue(download.type || inferFormat(download.url || download.label))),
          qualifier(PROP.url, urlValue(download.url))
        ].filter(Boolean)
      });
    }
    for (const reference of normalizeArray(item.references)) {
      if (!reference?.url) continue;
      const sourceId = getGenericSourceEntity(reference, { sourceKind: 'map-reference' });
      addStatement({
        subjectId: id,
        propertyId: PROP.source,
        value: entityValue(sourceId),
        qualifiers: [
          qualifier(PROP.url, urlValue(reference.url)),
          qualifier(PROP.sourceKind, stringValue(reference.role || reference.source || 'map-reference'))
        ].filter(Boolean)
      });
    }
  }
}

/** @param {FeatureGroupRecord[]} items */
export function buildFeatureEntities(items) {
  for (const item of items) {
    const id = makeEntityId('feature-group', item.slug || item.id || item.sourceMapId || item.title);
    const mapLayerId = getMapLayerEntityId(item.sourceMapId || item.mapId || item.id);
    addEntity(id, {
      typeIds: [TYPE.featureGroup],
      label: item.title || item.id || 'Feature group',
      description: item.description || `${formatNumberLike(item.featureCount)} features`.trim(),
      browseType: 'features',
      browseSlug: item.slug || slugify(item.id || item.title),
      browseUrl: item.browseUrl,
      attributes: compactObject({
        category: item.category,
        group: item.group,
        featureCount: item.featureCount,
        sourceMapId: item.sourceMapId,
        sourceFile: item.sourceFile,
        spatialIndexUrl: item.spatialIndexUrl,
        relatedElectionCount: item.relatedElectionCount,
        sampleFeatureCount: normalizeArray(item.sampleFeatures).length,
        searchHints: searchHintList([
          item.category,
          item.group,
          item.sourceMapId,
          normalizeArray(item.relatedElections).map((election) => [election.title, election.key, election.body]),
          normalizeArray(item.sampleFeatures).map((feature) => [feature.name, feature.label])
        ], 80)
      })
    });
    addBrowseMappings('features', item, id);
    if (mapLayerId) addStatement({
      subjectId: id,
      propertyId: PROP.featureInLayer,
      value: entityValue(mapLayerId)
    });
    if (item.featureCount !== undefined) addStatement({
      subjectId: id,
      propertyId: PROP.featureCount,
      value: numberValue(item.featureCount)
    });
    if (item.spatialIndexUrl) addStatement({
      subjectId: id,
      propertyId: PROP.spatialIndex,
      value: urlValue(item.spatialIndexUrl)
    });
    if (item.sourceFile) {
      const fileId = getSourceFileEntity({ label: inferFileName(item.sourceFile) || item.sourceFile, url: item.sourceFile }, {
        parentLabel: item.title,
        relationship: 'feature-source-file'
      });
      addStatement({
        subjectId: id,
        propertyId: PROP.sourceFile,
        value: entityValue(fileId),
        qualifiers: [
          qualifier(PROP.fileFormat, stringValue(inferFormat(item.sourceFile))),
          qualifier(PROP.url, urlValue(item.sourceFile))
        ].filter(Boolean)
      });
    }
    for (const election of item.relatedElections || []) {
      const electionId = getElectionEntity(election);
      addStatement({
        subjectId: id,
        propertyId: PROP.relatedElection,
        value: entityValue(electionId),
        qualifiers: [
          qualifier(PROP.date, dateValue(election.date))
        ].filter(Boolean)
      });
    }
    for (const feature of normalizeArray(item.sampleFeatures)) {
      const featureId = makeEntityId('geographic-feature', `${item.slug || item.id || item.sourceMapId || item.title}|${feature.name || feature.label || 'feature'}|${JSON.stringify(feature.bbox || [])}`);
      addEntity(featureId, {
        typeIds: [TYPE.geographicFeature],
        label: feature.name || feature.label || 'Unnamed feature',
        description: item.title || '',
        attributes: compactObject({
          featureGroupId: id,
          sourceMapId: item.sourceMapId,
          bbox: feature.bbox,
          createdFrom: 'feature-group-sample'
        })
      });
      addStatement({
        subjectId: id,
        propertyId: PROP.hasFeature,
        value: entityValue(featureId)
      });
      if (mapLayerId) addStatement({
        subjectId: featureId,
        propertyId: PROP.featureInLayer,
        value: entityValue(mapLayerId)
      });
      if (feature.bbox) addStatement({
        subjectId: featureId,
        propertyId: PROP.boundingBox,
        value: stringValue(normalizeArray(feature.bbox).join(','))
      });
    }
  }
}
