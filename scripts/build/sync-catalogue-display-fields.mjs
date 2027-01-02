#!/usr/bin/env node
/**
 * Propagate catalogue-owned display fields into the render record.
 *
 * WHY 234 OF 371 BASELINED PARITY FINDINGS ARE ONE BUG
 *
 * The catalogue/render parity check carries 371 pinned findings. Classified in full on
 * 2026-08-22 they are not 371 problems but a handful of causes, and the two largest are
 * the same shape:
 *
 *   164  render record dropped a keyword the catalogue records (search terms lost)
 *    70  render record dropped a style property the catalogue sets
 *
 * The render records were assembled once, by promote-test-converted-layers.mjs, which
 * merged the catalogue's keywords at that moment. Nothing re-synced them afterwards. So
 * every keyword added to the catalogue since — every search term, every jurisdiction tag
 * — exists in maps.json and not in the record the renderer actually reads. Measured
 * before this script: 166 layers losing keywords, 66 losing style properties.
 *
 * It is a live defect, not bookkeeping. Those keywords are search terms, so a layer
 * tagged "connacht" or "civil parish" in the catalogue is not findable by them in the
 * app.
 *
 * MERGE, DO NOT REPLACE, in both directions:
 *
 *   keywords  UNION. The render record legitimately adds its own ("maplibre",
 *             "vector tiles", the category and group names). Replacing with the
 *             catalogue's set would delete those.
 *   style     FILL MISSING KEYS ONLY. A render record may deliberately override a
 *             colour for the vector renderer; the finding is that it DROPPED a property,
 *             not that it changed one. Overwriting would trade 70 findings for however
 *             many deliberate overrides exist.
 *
 * Runs inside `npm run build`, so it cannot drift again. --check fails instead of
 * writing, which is what the gate uses.
 *
 *   node scripts/build/sync-catalogue-display-fields.mjs
 *   node scripts/build/sync-catalogue-display-fields.mjs --check
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { labelFieldsFromCatalogue } from '../lib/catalogue-label-fields.mjs';
import { documentDescription, soleMapRows } from '../lib/document-descriptions.mjs';
import { formatMapsTestJson } from '@civgraph/maps-pipeline/compact-metadata.mjs';

const CATALOGUE = 'data/database/maps.json';
const RENDER = 'render/metadata/maps-test.json';
const DESCRIPTIONS = 'data/catalogue/descriptions.json';
/** The fill the render records of plain boundary maps carry; the app draws none unless the catalogue asks for one. */
const OUTLINE_FILL = 0.18;
const CHECK = process.argv.includes('--check');

const catalogue = JSON.parse(readFileSync(CATALOGUE, 'utf8'));
const render = JSON.parse(readFileSync(RENDER, 'utf8'));
const descriptions = JSON.parse(readFileSync(DESCRIPTIONS, 'utf8'));
const soleRows = soleMapRows(JSON.parse(readFileSync('data/catalogue/catalogue.source.json', 'utf8')).series);

/** @typedef {{ id: string, keywords?: unknown[], provider?: unknown, approximateSegments?: unknown, style?: Record<string, unknown>, [field: string]: unknown }} CatalogueMap */
const catalogueById = new Map((catalogue.maps || []).map((/** @type {CatalogueMap} */ m) => [m.id, m]));

/** The map each version or part is of ("eds-1971-connacht" is a part of eds-1971). @type {Map<string, CatalogueMap>} */
const wholeOf = new Map((catalogue.maps || []).flatMap((/** @type {CatalogueMap & { variants?: { id?: string }[] }} */ m) => (m.variants || []).flatMap((v) => (v.id ? [[v.id, m]] : []))));

let keywordLayers = 0;
let keywordsAdded = 0;
let styleLayers = 0;
let providerLayers = 0;
let providersAdded = 0;
let stylePropsAdded = 0;
let textLayers = 0;
let textFieldsAdded = 0;
let labelLayers = 0;
let dateLayers = 0;
let documentTexts = 0;

// THE DOCUMENT'S TEXT, WHERE A MAP HAS ONE, REPLACES THE RECORD'S OLDER DESCRIPTION
// (Phelim Birch, 28 Dec 2026; scripts/lib/document-descriptions.mjs). A record with none is left without:
// the catalogue and Details show the document's text itself.
for (const map of catalogue.maps || []) {
  if (!map.description) continue;
  const wanted = documentDescription(map, descriptions, soleRows);
  if (!wanted || (map.description === wanted.description && map.descriptionBy === wanted.descriptionBy)) continue;
  documentTexts += 1;
  if (!CHECK) Object.assign(map, wanted);
}

for (const layer of render.layers || []) {
  const mapId = layer.sourceMapId || String(layer.id || '').replace(/-vector$/, '');
  const map = catalogueById.get(mapId);
  // A layer with no record of its own, drawn from another map's part (`aliasOf`): the text of the map it is
  // part of. A version's own words ("OSNI largescale boundary resolution") say what tells it apart, and stay.
  const whole = map ? undefined : wholeOf.get(mapId);
  const partText = whole && layer.aliasOf && layer.description ? documentDescription(whole, descriptions) : null;
  if (partText && layer.description !== partText.description) {
    textLayers += 1;
    textFieldsAdded += 1;
    if (!CHECK) layer.description = partText.description;
  }
  if (!map) continue;

  const wanted = (map.keywords || []).filter(Boolean);
  if (wanted.length) {
    const have = new Set(layer.keywords || []);
    const missing = wanted.filter((/** @type {unknown} */ k) => !have.has(k));
    if (missing.length) {
      keywordLayers += 1;
      keywordsAdded += missing.length;
      if (!CHECK) layer.keywords = [...(layer.keywords || []), ...missing];
    }
  }

  // provider is ATTRIBUTION, and unlike keywords it is REPLACED, not unioned.
  //
  // It was unioned at first, by analogy with keywords. That is wrong, and the flaw only
  // showed when a credit had to be CORRECTED rather than added: admin-areas-1966-07-04
  // was changed from ["OSNI"] to ["XrysD"] on 2026-08-23, and the union left the render
  // record claiming ["OSNI","XrysD"] -- asserting a joint provenance that does not exist
  // and that nobody wrote. A union can only ever add, so a wrong credit is permanent.
  //
  // The catalogue is the reviewed source of truth for attribution, so the render record
  // mirrors it exactly. Keywords stay a union because the render record legitimately adds
  // its own ("maplibre", "vector tiles", the category name); no such case exists for
  // provider -- a renderer has no credits of its own to contribute.
  const wantedProvider = Array.isArray(map.provider) ? map.provider.filter(Boolean) : [];
  if (wantedProvider.length) {
    const current = Array.isArray(layer.provider) ? layer.provider : (layer.provider ? [layer.provider] : []);
    if (JSON.stringify(current) !== JSON.stringify(wantedProvider)) {
      providerLayers += 1;
      providersAdded += Math.abs(wantedProvider.length - current.length) || wantedProvider.length;
      if (!CHECK) layer.provider = [...wantedProvider];
    }
  }

  // NAME AND DESCRIPTION are catalogue-owned too, and REPLACED like provider.
  //
  // The parity check already fails when these disagree, but nothing propagated them, so
  // renaming a layer in the catalogue produced a gate failure with no way to clear it
  // except editing the render record by hand. Found renaming wards-2022-final-recommendations
  // from "2022 (Final Recommendations)" to "Wards 2023": providers and keywords synced,
  // name and description did not, and the gate stayed red.
  //
  // Not unioned, for the same reason as provider: a rename means the old value is wrong,
  // and keeping both would leave the renderer showing the name the catalogue just retired.
  for (const field of ['name', 'description']) {
    const wanted = typeof map[field] === 'string' ? map[field].trim() : '';
    if (!wanted) continue;
    const current = typeof layer[field] === 'string' ? layer[field].trim() : '';
    if (current !== wanted) {
      textLayers += 1;
      textFieldsAdded += 1;
      if (!CHECK) layer[field] = map[field];
    }
  }

  // A layer whose map's record has no description, only the document's text: its own older one is replaced.
  if (!map['description'] && layer.description) {
    const wanted = documentDescription(map, descriptions, soleRows);
    if (wanted && layer.description !== wanted.description) {
      textLayers += 1;
      textFieldsAdded += 1;
      if (!CHECK) layer.description = wanted.description;
    }
  }

  // THE DATE is catalogue-owned and REPLACED: the day, month or year of the map's source
  // (Phelim Birch's comments of 2026). A layer does not keep a date the catalogue has corrected.
  for (const field of ['date', 'dateEffective', 'dateEnd']) {
    const value = map[field] ?? null;
    if ((layer[field] ?? null) === value || (field === 'date' && value === null)) continue;
    dateLayers += 1;
    if (CHECK) continue;
    if (value === null && field === 'dateEnd') delete layer[field];
    else layer[field] = value;
  }

  // APPROXIMATE STRETCHES (boundary audit, 7 Nov 2026) are catalogue-owned and REPLACED, like the
  // name: the renderer draws the edition's approximate lines dotted from this field, and a stale copy
  // would keep dots on lines a later audit confirmed. Removed from the render record when the
  // catalogue no longer has it.
  const wantedApprox = map.approximateSegments && typeof map.approximateSegments === 'object' ? map.approximateSegments : null;
  if (JSON.stringify(layer.approximateSegments ?? null) !== JSON.stringify(wantedApprox)) {
    textLayers += 1;
    textFieldsAdded += 1;
    if (!CHECK) {
      if (wantedApprox) layer.approximateSegments = wantedApprox;
      else delete layer.approximateSegments;
    }
  }

  // WHAT THE LABELS ARE READ FROM is catalogue-owned and REPLACED (scripts/lib/catalogue-label-fields.mjs):
  // a map's Details page names the catalogue's label property, so the labels must use the same one.
  const labelFields = labelFieldsFromCatalogue(map, layer);
  if (labelFields) {
    labelLayers += 1;
    if (!CHECK) Object.assign(layer, labelFields);
  }

  // ONE STYLE FOR BOUNDARY MAPS (Phelim Birch, 27 Nov 2026): a polygon map the catalogue gives no fill
  // is the catalogue's outline, so its line and colour replace what the conversion wrote, and a fill
  // the conversion gave it goes to the same default as the rest.
  if (layer.geometryType === 'polygon' && map.style && map.style['fillOpacity'] === undefined && layer.style) {
    const outline = Object.entries(map.style).filter(([key, value]) => JSON.stringify(layer.style[key]) !== JSON.stringify(value));
    if (outline.length) {
      styleLayers += 1;
      stylePropsAdded += outline.length;
      if (!CHECK) layer.style = { ...layer.style, ...map.style, fillColor: map.style['color'] ?? layer.style.fillColor, fillOpacity: OUTLINE_FILL };
    }
  }

  if (map.style && typeof map.style === 'object') {
    const target = layer.style && typeof layer.style === 'object' ? layer.style : null;
    const missingProps = Object.keys(map.style).filter((k) => !target || !(k in target));
    if (missingProps.length) {
      styleLayers += 1;
      stylePropsAdded += missingProps.length;
      if (!CHECK) {
        layer.style = { ...(target || {}) };
        for (const key of missingProps) layer.style[key] = map.style[key];
      }
    }
  }
}

if (CHECK) {
  if (keywordLayers || styleLayers || providerLayers || textLayers || labelLayers || dateLayers || documentTexts) {
    console.error('FAIL: the render record is missing catalogue display fields.');
    console.error(`  - ${keywordLayers} layer(s) missing ${keywordsAdded} keyword(s)`);
    console.error(`  - ${styleLayers} layer(s) missing ${stylePropsAdded} style propert(ies)`);
    console.error(`  - ${providerLayers} layer(s) missing ${providersAdded} provider credit(s)`);
    console.error(`  - ${textLayers} layer(s) with a stale name or description`);
    console.error(`  - ${documentTexts} map record(s) whose description is not the text in the descriptions document`);
    console.error(`  - ${dateLayers} date field(s) the catalogue has changed`);
    console.error(`  - ${labelLayers} layer(s) whose labels do not use the catalogue's label property`);
    console.error('');
    console.error('  Keywords are search terms: a layer tagged in the catalogue and not in the');
    console.error('  render record cannot be found by that term in the app.');
    console.error('  Fix: node scripts/build/sync-catalogue-display-fields.mjs');
    process.exit(1);
  }
  console.log('PASS: the render record carries every catalogue keyword and style property.');
  process.exit(0);
}

if (documentTexts) writeFileSync(CATALOGUE, `${JSON.stringify(catalogue, null, 2)}\n`);
writeFileSync(RENDER, formatMapsTestJson(render));
console.log(`Synced ${keywordsAdded} keyword(s) into ${keywordLayers} layer(s), `
  + `${stylePropsAdded} style propert(ies) into ${styleLayers} layer(s), `
  + `${providersAdded} provider credit(s) into ${providerLayers} layer(s), `
  + `${textFieldsAdded} name/description field(s) into ${textLayers} layer(s), `
  + `${documentTexts} description(s) from the descriptions document, ${dateLayers} date field(s), and the label property of ${labelLayers} layer(s).`);
