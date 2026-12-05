// Stage: the spatial index -> Browse feature groups.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT, SAMPLE_RELATED_LIMIT, FEATURE_SAMPLE_LIMIT } from './context.mjs';
import { cleanText, humanizeSlug, compactObject, slugify, interactiveLayerUrl } from './records.mjs';
/** @typedef {import('./types.mjs').BrowseElection} BrowseElection */
/** @typedef {import('./types.mjs').MapRecord} MapRecord */

/**
 * @param {{ maps?: { id: string, name?: string, category?: string, bounds?: unknown, file?: string }[], features?: ({ mapId?: string, name?: string, label?: string, bbox?: unknown } | null)[] }} spatialIndex
 * @param {MapRecord[]} maps
 * @param {BrowseElection[]} elections
 */
export function buildFeatureGroups(spatialIndex, maps, elections) {
  const mapById = new Map(maps.map((map) => [map.id, map]));
  const electionsBySourceMap = new Map();
  for (const election of elections) {
    if (!election.sourceMapId) continue;
    const current = electionsBySourceMap.get(election.sourceMapId) || [];
    current.push({ key: election.key, title: election.title, date: election.date, interactiveUrl: election.interactiveUrl });
    electionsBySourceMap.set(election.sourceMapId, current);
    // A national contest's results by area are drawn on a map of their own (a presidential
    // election on that year's Dáil constituencies): the election is related to that map too.
    const areas = election.areaResults;
    if (areas?.sourceMapId && areas.sourceMapId !== election.sourceMapId) {
      const onAreaMap = electionsBySourceMap.get(areas.sourceMapId) || [];
      onAreaMap.push({ key: election.key, title: `${election.title} (by ${String(areas.label || 'area').toLowerCase()})`, date: election.date, interactiveUrl: areas.interactiveUrl || election.interactiveUrl });
      electionsBySourceMap.set(areas.sourceMapId, onAreaMap);
    }
  }

  const sampleByMap = new Map();
  const countByMap = new Map();
  for (const feature of spatialIndex.features || []) {
    if (!feature?.mapId) continue;
    countByMap.set(feature.mapId, (countByMap.get(feature.mapId) || 0) + 1);
    const sample = sampleByMap.get(feature.mapId) || [];
    if (sample.length < FEATURE_SAMPLE_LIMIT) {
      sample.push(compactObject({
        name: cleanText(feature.name || feature.label || 'Unnamed feature'),
        bbox: Array.isArray(feature.bbox) ? feature.bbox : null
      }));
    }
    sampleByMap.set(feature.mapId, sample);
  }

  return (spatialIndex.maps || []).map((group) => {
    // a map that is not public: every field reads as missing
    const map = mapById.get(group.id) || /** @type {Partial<MapRecord>} */ ({});
    const relatedElections = electionsBySourceMap.get(group.id) || [];
    // The spatial index's own featureCount is not a count of features (it gave 27,464 for
    // the 52-seat 1929 Stormont map); the features it actually lists for the map are. A map it
    // lists none for, and that has no sidecar file, has no feature list here: the card says so
    // and the record points to the map's own features table rather than fetching a 404.
    const sidecar = existsSync(path.join(ROOT, 'data', 'database', 'spatial-index', `${group.id}.json`));
    const name = cleanText(group.name);
    return compactObject({
      id: group.id,
      type: 'feature-group',
      // A bare year ("2009") is the spatial index's short name for a Dáil map; the map's own
      // title says which map it is.
      title: (/^\d{4}$/.test(name) ? '' : name) || cleanText(map.title) || name || group.id,
      category: map.category || (group.category ? humanizeSlug(group.category) : null),
      group: map.group || null,
      featureCount: countByMap.get(group.id) || 0,
      bounds: Array.isArray(group.bounds) ? group.bounds : null,
      sourceMapId: group.id,
      // The map's Browse record, which has the full features table, when the map is public.
      mapSlug: mapById.has(group.id) ? slugify(group.id) : undefined,   // made exact in main()
      sourceFile: group.file || null,
      spatialIndexUrl: sidecar ? `/data/database/spatial-index/${encodeURIComponent(group.id)}.json` : null,
      relatedElections: relatedElections.slice(0, SAMPLE_RELATED_LIMIT),
      relatedElectionCount: relatedElections.length,
      sampleFeatures: sampleByMap.get(group.id) || [],
      thumbnail: map.thumbnail || null,
      interactiveUrl: interactiveLayerUrl(group.id),
      browseUrl: `/browse/features?map=${encodeURIComponent(group.id)}`
    });
  // Every group has a title (its map id at worst).
  }).sort((a, b) => (b.relatedElectionCount - a.relatedElectionCount) || (b.featureCount - a.featureCount) || /** @type {string} */ (a.title).localeCompare(/** @type {string} */ (b.title)));
}
