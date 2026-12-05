// Browse's map records: the map panels, the feature tables, the variants and the thumbnails; and the
// feature groups; moved verbatim from browse.js (refactor R8c, 5 Dec 2026).
import { escapeHtml } from '../pkg/core/src/html.js';
import { slugify } from '../pkg/core/src/format.js';
import { SITE } from '../pkg/config/src/config.js';
import { browseColours } from '../pkg/registries/src/browser/colour-palettes.mjs';
import { announce, els, ENTITY_CONFIG, state, THUMBNAIL_ASSET_VERSION } from './context.js';
import { loadJson } from './data.js';
import { electionSlug } from './elections.js';
import { graphStatementValueText, loadGraphRelatedForEntity, loadGraphStatementsForEntity } from './graph.js';
import { announceList, renderCard, renderFilterSummary, renderListPage } from './lists.js';
import { setHero } from './portal.js';
import { renderNotFound, renderSeq } from './router.js';
import { renderDefinitionRows, renderTablePanel } from './tables.js';
import { renderTechnicalPanel } from './technical.js';
import {
  escapeAttr, fileName, filterItems, findItem, formatDate, formatNumber, joinList, normalizeArray, truncate,
} from './util.js';
/**
 * @typedef {import('./browse-types.js').UiElement} UiElement
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').EntityConfig} EntityConfig
 * @typedef {import('./browse-types.js').FeatureTable} FeatureTable
 * @typedef {import('./browse-types.js').Json} Json
 */

// Per-map feature attribute pages live on R2 (data.civgraph.net), sharded into
// pages and fetched lazily by the map detail page only — never by the homepage.
const MAP_FEATURES_BASE = `${SITE.dataOrigin}/data/browse/map-features`;

// Map page header: thumbnail box (with asset name + link) on the left; title,
// entry type, and year/date on the right. Every other attribute is a semantic
// statement in the body below, so nothing else lives here.
/** @param {BrowseItem} item */
export function renderMapHeaderPanel(item) {
  const dateLabel = item['subtitle'] || (item['date'] !== undefined && item['date'] !== null && item['date'] !== '' ? String(item['date']) : '') || joinList(item['years']);
  return `
    <section class="browse-detail__panel browse-map-lead browse-map-header">
      <div class="browse-map-lead__preview">
        ${renderThumbnail(item, 'detail')}
        ${renderMapThumbnailNote(item)}
      </div>
      <div class="browse-map-lead__content">
        <p class="browse-kicker">${item['type'] === 'data-entry' ? 'Census statistic' : 'Map'}</p>
        <h1 class="browse-title browse-map-header__title">${escapeHtml(item['title'] || '')}</h1>
        ${dateLabel ? `<p class="browse-map-header__subtitle">${escapeHtml(String(dateLabel))}</p>` : ''}
        ${item['approximate']?.note ? `<p class="browse-map-header__approx">${escapeHtml(item['approximate'].note)}</p>` : ''}
        ${item['dataNote'] ? `<p class="browse-map-header__description">${escapeHtml(String(item['dataNote']))}</p>` : ''}
        ${item['type'] === 'data-entry' ? renderStatisticSummary(item) : ''}
      </div>
    </section>
  `;
}

/** A census statistic says what it measures and cites its source and licence on its record:
 * a map's facts come from the graph, which has none for a statistic. */
/** @param {BrowseItem} item */
function renderStatisticSummary(item) {
  const refs = Array.isArray(item['references']) ? item['references'] : [];
  const link = (/** @type {BrowseItem} */ ref) => (ref['url']
    ? `<a href="${escapeAttr(ref['url'])}" target="_blank" rel="noopener noreferrer">${escapeHtml(ref['label'] || ref['url'])}</a>`
    : escapeHtml(ref['label'] || ''));
  const source = refs.filter((ref) => !/^Licence:/i.test(ref.label || '')).map(link).join('; ');
  const licence = refs.filter((ref) => /^Licence:/i.test(ref.label || '')).map((ref) => link({ ...ref, label: String(ref.label).replace(/^Licence:\s*/i, '') })).join('; ');
  return `
    ${item['description'] ? `<p class="browse-map-header__description">${escapeHtml(item['description'])}</p>` : ''}
    ${source ? `<p class="browse-map-header__source">Source: ${source}${licence ? `. Licence: ${licence}` : ''}</p>` : ''}
  `;
}

/**
 * Under a map's thumbnail, only a link to the picture at full size: the asset's id ("Thumbnail
 * asset: ded-1921-05-03") and the fallback's description were the build's captions, not the
 * reader's (Browse review C3, C11).
 * @param {BrowseItem} item
 */
function renderMapThumbnailNote(item) {
  const thumbnail = item['thumbnail'] || fallbackThumbnail(item);
  if (thumbnail.kind !== 'asset' || !thumbnail.url) return '';
  return `
    <p class="browse-thumb-caption browse-map-thumbnail-note">
      <a href="${escapeAttr(versionedThumbnailUrl(thumbnail.url))}" target="_blank" rel="noopener noreferrer">Open the picture at full size</a>
    </p>
  `;
}

// A "Downloads & files" statement group: the actual downloadable artifacts,
// rendered inside the Semantic statements panel rather than as a separate
// section. Each file is a single clickable line (the filename).
/** @param {BrowseItem[]} links */
export function renderDownloadStatementGroup(links) {
  return `
    <div class="browse-graph-group">
      <div class="browse-graph-group__property">Downloads &amp; files</div>
      <div class="browse-graph-group__values">
        ${links.map((link) => {
          const label = fileName(link['url']) || link['label'] || link['name'] || link['type'] || 'File';
          return `
            <div class="browse-graph-statement">
              <div class="browse-graph-statement__value">${link['url'] ? `<a href="${escapeAttr(link['url'])}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>` : escapeHtml(label)}</div>
            </div>`;
        }).join('')}
      </div>
    </div>
  `;
}

// Features table for a map layer. Prefers the full per-feature attributes
// extracted from the source .fgb (data/browse/map-features/<id>.json, fetched
// lazily only on this page); falls back to the sampled graph features (name +
// bounding box) when no attribute file exists.
/** @param {BrowseItem} item @param {string | null} entityId */
export async function renderMapFeaturesTable(item, entityId) {
  let related;
  try {
    related = entityId ? await loadGraphRelatedForEntity(entityId) : null;
  } catch (error) {
    related = null;
  }
  const features = normalizeArray(related?.reverse).filter((row) =>
    row.propertyId === 'cg:property:feature-in-layer' && (row.subjectTypeLabels || []).includes('Geographic feature'));

  // Preferred: sharded per-feature attribute pages on R2, fetched lazily.
  let meta = null;
  try {
    meta = await loadJson(`${MAP_FEATURES_BASE}/${encodeURIComponent(item['id'])}/meta.json`);
  } catch (error) {
    meta = null;
  }
  if (meta && meta.total) {
    const table = await renderMapFeaturesFromShards(item['id'], meta, features);
    if (table) return table;
  }

  if (!features.length) return '';
  const MAX = 60;
  const shown = features.slice(0, MAX);
  const attrMaps = await Promise.all(shown.map(async (feature) => {
    try {
      const detail = await loadGraphStatementsForEntity(feature.subjectId);
      /** @type {Record<string, string>} */
      const attrs = {};
      for (const statement of detail.statements || []) {
        if (['cg:property:name', 'cg:property:instance-of', 'cg:property:feature-in-layer'].includes(statement.propertyId)) continue;
        attrs[statement.propertyLabel || statement.propertyId] = graphStatementValueText(statement);
      }
      return attrs;
    } catch (error) {
      return {};
    }
  }));
  /** @type {string[]} */
  const columns = [];
  for (const attrs of attrMaps) for (const key of Object.keys(attrs)) if (!columns.includes(key)) columns.push(key);
  const headerRow = `<tr><th scope="col">Thumbnail</th><th scope="col">Feature</th>${columns.map((col) => `<th scope="col">${escapeHtml(col)}</th>`).join('')}</tr>`;
  const bodyRows = shown.map((feature, index) => {
    const link = `<a href="#/entities/${encodeURIComponent(feature.subjectId)}" data-browse-link>${escapeHtml(feature.subjectLabel || feature.subjectId)}</a>`;
    const cells = columns.map((col) => {
      const raw = /** @type {Record<string, string>} */ (attrMaps[index])[col] || '';
      return `<td>${isBoundingBoxColumn(col) ? renderBoundingBoxCell(raw) : escapeHtml(raw)}</td>`;
    }).join('');
    return `<tr><td class="browse-feature-thumb"></td><td>${link}</td>${cells}</tr>`;
  }).join('');
  const more = features.length > shown.length
    ? `<p class="browse-graph__more">Showing the first ${formatNumber(shown.length)} of ${formatNumber(features.length)} features.</p>`
    : '';
  return `
    <section class="browse-detail__panel">
      <h2>Features in this layer</h2>
      <div class="browse-table-wrap" tabindex="0" role="region" aria-label="${escapeAttr('Features in this layer')}">
        <table class="browse-table browse-table--compact browse-features-table">
          <thead>${headerRow}</thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
      ${more}
    </section>
  `;
}

// Render the features table from the sharded attribute pages on R2. The first
// page is fetched now; further pages load on demand via the "Load more" button,
// so even a 100k+ feature layer never fetches or renders more than is scrolled
// to. Each source property is a column, the bounding box uses the rounded/
// expandable cell, and each feature links to its graph entity when one exists.
/** @param {string} mapId @param {BrowseItem} meta @param {Json} graphFeatures */
async function renderMapFeaturesFromShards(mapId, meta, graphFeatures) {
  const base = `${MAP_FEATURES_BASE}/${encodeURIComponent(mapId)}`;
  let firstPage;
  try {
    firstPage = await loadJson(`${base}/0.json`);
  } catch (error) {
    return '';
  }
  /** @type {Record<string, Json>} */
  const linkBySlug = {};
  for (const feature of normalizeArray(graphFeatures)) {
    const key = feature.subjectSlug || slugify(feature.subjectLabel || '');
    if (key && !linkBySlug[key]) linkBySlug[key] = feature.subjectId;
  }
  const nameKeys = new Set(['name', 'Name', 'NAME']);
  const attrColumns = normalizeArray(meta['propertyKeys']).filter((key) => !nameKeys.has(key));
  const ctx = { base, attrColumns, linkBySlug, pageCount: meta['pageCount'], total: meta['total'], loaded: 0, nextPage: 1 };
  state.featureTables[mapId] = ctx;
  const rows = normalizeArray(firstPage).map((feature) => featureRowHtml(feature, ctx)).join('');
  ctx.loaded = normalizeArray(firstPage).length;
  const headerRow = `<tr><th scope="col">Thumbnail</th><th scope="col">Feature</th><th scope="col">Bounding box</th>${attrColumns.map((col) => `<th scope="col">${escapeHtml(col)}</th>`).join('')}</tr>`;
  const tbodyId = `feature-rows-${slugify(mapId)}`;
  const footer = ctx.nextPage < ctx.pageCount
    ? `<div class="browse-feature-more"><button type="button" class="browse-btn browse-btn--small" data-feature-load-more data-feature-map="${escapeAttr(mapId)}">Load more (${formatNumber(ctx.loaded)} of ${formatNumber(ctx.total)})</button></div>`
    : (ctx.total > ctx.loaded ? `<p class="browse-graph__more">Showing ${formatNumber(ctx.loaded)} of ${formatNumber(ctx.total)} features.</p>` : '');
  return `
    <section class="browse-detail__panel">
      <h2>Features in this layer</h2>
      <div class="browse-table-wrap" tabindex="0" role="region" aria-label="${escapeAttr('Features in this layer')}">
        <table class="browse-table browse-table--compact browse-features-table">
          <thead>${headerRow}</thead>
          <tbody id="${tbodyId}">${rows}</tbody>
        </table>
      </div>
      ${footer}
    </section>
  `;
}

/** @param {BrowseItem} feature @param {FeatureTable} ctx */
function featureRowHtml(feature, ctx) {
  const entityId = ctx.linkBySlug[slugify(feature['name'] || '')];
  const nameCell = entityId
    ? `<a href="#/entities/${encodeURIComponent(entityId)}" data-browse-link>${escapeHtml(feature['name'] || '(unnamed)')}</a>`
    : escapeHtml(feature['name'] || '(unnamed)');
  const bboxCell = Array.isArray(feature['bbox']) ? renderBoundingBoxCell(feature['bbox'].join(',')) : '';
  const attrCells = ctx.attrColumns.map((col) => {
    const value = feature['properties'] ? feature['properties'][col] : undefined;
    return `<td>${value === null || value === undefined ? '' : escapeHtml(String(value))}</td>`;
  }).join('');
  return `<tr><td class="browse-feature-thumb"></td><td>${nameCell}</td><td>${bboxCell}</td>${attrCells}</tr>`;
}

/** @param {UiElement} button */
export async function handleFeatureLoadMore(button) {
  const mapId = button.dataset['featureMap'];
  const ctx = state.featureTables[/** @type {string} the button carries data-feature-map */ (mapId)];
  if (!ctx) return;
  button.disabled = true;
  let page;
  try {
    page = await loadJson(`${ctx.base}/${ctx.nextPage}.json`);
  } catch (error) {
    button.disabled = false;
    return;
  }
  const tbody = document.getElementById(`feature-rows-${slugify(mapId)}`);
  if (tbody) tbody.insertAdjacentHTML('beforeend', normalizeArray(page).map((feature) => featureRowHtml(feature, ctx)).join(''));
  ctx.loaded += normalizeArray(page).length;
  ctx.nextPage += 1;
  if (ctx.nextPage >= ctx.pageCount) {
    button.closest('.browse-feature-more')?.remove();
  } else {
    button.disabled = false;
    button.textContent = `Load more (${formatNumber(ctx.loaded)} of ${formatNumber(ctx.total)})`;
  }
}

/** @param {string} col */
function isBoundingBoxColumn(col) {
  return /bounding box|bbox|extent/i.test(String(col));
}

// A bounding box cell shows the coordinates rounded to 3 decimal places by
// default; clicking it toggles the full-precision figures (pure <details>).
/** @param {string} raw */
function renderBoundingBoxCell(raw) {
  const parts = String(raw).split(',').map((part) => part.trim()).filter(Boolean);
  const numbers = parts.map(Number);
  if (!parts.length || numbers.some((n) => !Number.isFinite(n))) return escapeHtml(String(raw || ''));
  const rounded = numbers.map((n) => n.toFixed(3)).join(', ');
  const full = parts.join(', ');
  return `
    <details class="browse-bbox">
      <summary>
        <span class="browse-bbox__short">${escapeHtml(rounded)}</span>
        <span class="browse-bbox__full">${escapeHtml(full)}</span>
      </summary>
    </details>
  `;
}


// Variants are alternative editions/versions of the same map layer (e.g. a
// redrawn or differently-styled cut). Each opens as its own layer in the
// interactive map, so we give each one an Open button rather than a bare row.
/**
 * @param {BrowseItem} item
 */
export function renderMapVariants(item) {
  const variants = normalizeArray(item['variants']);
  if (!variants.length) return '';
  const rows = variants.map((variant) => {
    const layerId = variant.id || variant.slug;
    const open = layerId
      ? `<a class="browse-btn browse-btn--small" href="/#layers=${encodeURIComponent(layerId)}">Open in interactive map</a>`
      : '';
    return `
      <tr>
        <td>${escapeHtml(variant.title || layerId || 'Variant')}</td>
        <td>${escapeHtml(variant.date || '')}</td>
        <td>${open}</td>
      </tr>`;
  }).join('');
  return `
    <section class="browse-detail__panel">
      <h2>Variants</h2>
      <p class="browse-supporting-note">Alternative editions or versions of this map layer. Each opens as its own layer in the interactive map.</p>
      <div class="browse-table-wrap" tabindex="0" role="region" aria-label="${escapeAttr('Variants')}">
        <table class="browse-table browse-table--compact">
          <caption class="visually-hidden">Variants</caption>
          <thead><tr><th scope="col">Variant</th><th scope="col">Date</th><th scope="col">Open</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>
  `;
}

/**
 * @param {BrowseItem} item
 * @param {string} [context]
 */
export function renderThumbnail(item, context = 'card') {
  const thumbnail = normalizedThumbnail(item);
  if (!thumbnail) return '';
  if (thumbnail.kind === 'asset' && thumbnail.url) {
    const url = versionedThumbnailUrl(thumbnail.url);
    const smallUrl = thumbnail.smallUrl ? versionedThumbnailUrl(thumbnail.smallUrl) : null;
    const src = context === 'card' ? (smallUrl || url) : url;
    const srcset = context === 'card' && thumbnail.smallUrl && thumbnail.url
      ? ` srcset="${escapeAttr(smallUrl)} 60w, ${escapeAttr(url)} 120w" sizes="72px"`
      : '';
    // A card's thumbnail is decoration beside its own title link (alt=""), not the title again.
    const alt = context === 'card' ? '' : thumbnail.alt || item['title'] || '';
    return `
      <figure class="browse-thumb browse-thumb--${escapeAttr(context)}">
        <img src="${escapeAttr(src)}"${srcset} alt="${escapeAttr(alt)}" loading="lazy" decoding="async">
      </figure>
    `;
  }
  if (thumbnail.kind === 'external' && thumbnail.url) {
    const src = context === 'card' ? (thumbnail.smallUrl || thumbnail.url) : thumbnail.url;
    const srcset = context === 'card' && thumbnail.smallUrl && thumbnail.url
      ? ` srcset="${escapeAttr(thumbnail.smallUrl)} 120w, ${escapeAttr(thumbnail.url)} 480w" sizes="72px"`
      : '';
    return `
      <figure class="browse-thumb browse-thumb--${escapeAttr(context)} browse-thumb--external">
        <img src="${escapeAttr(src)}"${srcset} alt="${escapeAttr(context === 'card' ? '' : thumbnail.alt || item['title'] || '')}" loading="lazy" decoding="async" referrerpolicy="no-referrer">
      </figure>
    `;
  }
  if (thumbnail.kind === 'map-fallback') {
    return `
      <figure class="browse-thumb browse-thumb--${escapeAttr(context)} browse-thumb--map-fallback" aria-label="${escapeAttr(thumbnail.alt || item['title'] || 'Map thumbnail')}">
        ${renderMapFallbackSvg(item, thumbnail)}
      </figure>
    `;
  }
  return `
    <div class="browse-thumb browse-thumb--${escapeAttr(context)} browse-thumb--placeholder browse-thumb--${escapeAttr(thumbnail.type || item['type'] || 'entry')}" aria-hidden="true">
      <span>${escapeHtml(thumbnail.label || thumbnailInitials(item['title'] || item['name'] || item['id']))}</span>
    </div>
  `;
}

/**
 * @param {string} url
 */
function versionedThumbnailUrl(url) {
  if (!url || !url.startsWith('/assets/thumbnails/')) return url;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}v=${THUMBNAIL_ASSET_VERSION}`;
}

/**
 * @param {BrowseItem} item
 */
function normalizedThumbnail(item) {
  const thumbnail = item['thumbnail'] || fallbackThumbnail(item);
  if (thumbnail?.kind === 'placeholder' && (item?.['type'] === 'map' || item?.['type'] === 'data-entry')) {
    return fallbackThumbnail(item);
  }
  return thumbnail;
}

/**
 * @param {BrowseItem} item
 */
function fallbackThumbnail(item) {
  if (item?.['type'] === 'register-interest') {
    return {
      kind: 'placeholder',
      label: 'RI',
      type: 'register-interest'
    };
  }
  if (item?.['type'] === 'map' || item?.['type'] === 'data-entry' || item?.['category'] || item?.['parentCard']) {
    return {
      kind: 'map-fallback',
      label: item['category'] || item['parentCard'] || 'Map',
      alt: `${item['title'] || item['name'] || item['id'] || 'Map'} preview`,
      type: 'map'
    };
  }
  return {
    kind: 'placeholder',
    label: thumbnailInitials(item['title'] || item['name'] || item['id'] || item['key'] || 'C'),
    type: item['type'] || 'entry'
  };
}

/**
 * @param {BrowseItem} item
 * @param {BrowseItem} thumbnail
 */
function renderMapFallbackSvg(item, thumbnail) {
  const color = mapFallbackColor(item);
  // The preview's colours: the colours registry's browse.mapPreview (data/registries/colours.json).
  const ink = browseColours.mapPreview;
  const label = thumbnail['label'] || item['category'] || item['parentCard'] || 'Map';
  const title = item['title'] || item['name'] || item['id'] || 'Map';
  return `
    <svg class="browse-map-fallback-svg" viewBox="0 0 120 120" role="img" aria-labelledby="map-fallback-${escapeAttr(slugify(title))}">
      <title id="map-fallback-${escapeAttr(slugify(title))}">${escapeHtml(title)} map preview</title>
      <rect width="120" height="120" rx="8" fill="${ink.paper}"/>
      <path d="M0 75 C18 68 31 73 46 66 C59 60 67 44 82 40 C98 35 108 44 120 38 L120 120 L0 120 Z" fill="${ink.land}"/>
      <path d="M76 13 C87 18 94 27 96 40 C99 57 88 70 76 80 C65 89 50 87 41 76 C31 64 31 49 38 36 C46 21 60 8 76 13 Z" fill="${ink.area}" stroke="${ink.edge}" stroke-width="1"/>
      <path d="M42 26 C50 34 48 46 41 55 C33 65 21 63 16 52 C10 39 18 24 31 21 C35 20 39 22 42 26 Z" fill="${ink.area}" stroke="${ink.edge}" stroke-width="1"/>
      <path d="M55 52 C58 56 57 62 52 65 C47 67 42 64 41 59 C40 53 45 49 50 49 C52 49 54 50 55 52 Z" fill="${ink.area}" stroke="${ink.edge}" stroke-width="1"/>
      <path d="M14 77 C24 72 34 76 46 70 C58 64 67 55 81 52 C94 49 104 54 114 50" fill="none" stroke="${ink.edge}" stroke-width="1" opacity=".7"/>
      <path d="M20 82 C31 79 38 84 50 78 C63 72 71 63 86 61 C99 59 107 63 117 60" fill="none" stroke="${ink.edge}" stroke-width="1" opacity=".45"/>
      <circle cx="60" cy="60" r="25" fill="${escapeAttr(color)}" opacity=".12"/>
      <path d="M35 74 C47 58 54 49 71 43 C82 40 91 41 101 45" fill="none" stroke="${escapeAttr(color)}" stroke-width="3" stroke-linecap="round" opacity=".9"/>
      <path d="M31 84 C42 78 52 79 63 72 C74 65 80 58 92 57" fill="none" stroke="${escapeAttr(color)}" stroke-width="2" stroke-linecap="round" opacity=".75"/>
      <rect x="8" y="91" width="104" height="21" rx="5" fill="${ink.labelPlate}"/>
      <text x="60" y="104" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="8" font-weight="700" fill="${ink.labelText}">${escapeHtml(truncate(label, 24))}</text>
    </svg>
  `;
}

/**
 * @param {BrowseItem} item
 */
function mapFallbackColor(item) {
  const source = item['rawMetadata']?.style?.color || item['color'] || '';
  if (/^#[0-9a-f]{6}$/i.test(source)) return source;
  const palette = browseColours.mapPreviewAccents;
  const seed = String(item['categoryId'] || item['category'] || item['parentCard'] || item['id'] || '').split('').reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return palette[seed % palette.length];
}

/**
 * @param {unknown} value
 */
function thumbnailInitials(value) {
  const words = String(value || '').trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((word) => word[0]).join('').toUpperCase() || 'C';
}

/**
 * @param {Json} data
 */
export async function renderFeatureGroups(data) {
  const items = filterItems(data.items || [], state.query);
  const selectedId = state.activeId || state.selectedFeatureMap;
  const selected = selectedId ? findItem(items, selectedId) || findItem(data.items || [], selectedId) : null;
  const token = renderSeq;
  const selectedHtml = selected ? await renderFeatureGroupDetail(selected) : '';
  if (token !== renderSeq) return;
  if (selectedId && !selected) {
    renderNotFound(/** @type {EntityConfig} */ (ENTITY_CONFIG['features']), selectedId);
    return;
  }
  // A feature group's page is titled by its map, as every other record is by itself; it kept
  // the heading "Features".
  if (selected) setHero(/** @type {EntityConfig} */ (ENTITY_CONFIG['features']), { ...selected, description: selected.category || '' });
  els.results.innerHTML = `
    ${selected ? selectedHtml : `
      <p class="browse-supporting-note">Each map's boundaries by name, grouped by map.</p>
      ${renderFilterSummary(items.length, data.items?.length || 0)}
      ${renderListPage(items, (entry) => renderCard('features', entry, /** @type {EntityConfig} */ (ENTITY_CONFIG['features'])))}
    `}
  `;
  if (!selected) {
    state.lastListRender = () => renderFeatureGroups(data);
    announceList(/** @type {EntityConfig} */ (ENTITY_CONFIG['features']), items.length);
  } else {
    announce(`Loaded ${selected.title}.`);
  }
}

/**
 * @param {BrowseItem} item
 */
async function renderFeatureGroupDetail(item) {
  // Only a group with a sidecar file has one to fetch (the build leaves spatialIndexUrl out
  // otherwise); the old code asked for every group's and 404ed on maps like stormont-1929,
  // after which the features table silently vanished.
  let featureData = null;
  if (item['spatialIndexUrl']) {
    try {
      featureData = await loadJson(item['spatialIndexUrl']);
      state.loadedFeatureMap = item['id'];
    } catch {
      featureData = null;
    }
  }
  const allFeatures = featureData?.features || item['sampleFeatures'] || [];
  const features = filterItems(allFeatures, state.query).slice(0, 500);
  const mapLink = item['mapSlug'] ? `<a href="#/maps/${encodeURIComponent(item['mapSlug'])}" data-browse-link>map's record</a>` : 'map';
  const related = item['relatedElections'] || [];
  return `
    <div class="browse-detail">
      <div class="browse-actions">
        <a class="browse-btn" href="#/features" data-browse-link>Back to feature groups</a>
        ${item['mapSlug'] ? `<a class="browse-btn" href="#/maps/${encodeURIComponent(item['mapSlug'])}" data-browse-link>Map record</a>` : ''}
        ${item['interactiveUrl'] ? `<a class="browse-btn browse-btn--primary" href="${escapeAttr(item['interactiveUrl'])}">Open source map</a>` : ''}
      </div>
      <section class="browse-detail__panel">
        <div class="browse-detail__body">
          ${renderDefinitionRows([
            ['Features', item['featureCount'] || null],
            ['Category', item['category']],
            ['Elections on this map', item['relatedElectionCount']]
          ], 'browse-reader-facts')}
        </div>
      </section>
      ${related.length ? renderTablePanel(
        item['relatedElectionCount'] > related.length ? `Elections on this map (${formatNumber(related.length)} of ${formatNumber(item['relatedElectionCount'])})` : 'Elections on this map',
        ['Date', 'Election'],
        related.map((/** @type {BrowseItem} */ row) => [
          formatDate(row['date']),
          row['key']
            ? `<a href="#/elections/${encodeURIComponent(electionSlug(row['key']))}" data-browse-link>${escapeHtml(row['title'])}</a>`
            : row['interactiveUrl'] ? `<a href="${escapeAttr(row['interactiveUrl'])}">${escapeHtml(row['title'])}</a>` : escapeHtml(row['title'])
        ])) : ''}
      ${features.length
        ? renderTablePanel('Features', ['Name', 'Bounds'], features.map((feature) => [
          escapeHtml(feature.name || feature.label || 'Unnamed feature'),
          escapeHtml(Array.isArray(feature.bbox) ? feature.bbox.map((/** @type {Json} */ value) => Number(value).toFixed(5)).join(', ') : '')
        ]))
        : `<section class="browse-detail__panel"><h2>Features</h2><p class="browse-note">The feature list for this map is not available here. The ${mapLink} has its full features table.</p></section>`}
      ${allFeatures.length > 500 ? `<p class="browse-description">Showing the first 500 of ${formatNumber(allFeatures.length)} features. Use search to narrow the list.</p>` : ''}
      ${renderTechnicalPanel('features', item)}
    </div>
  `;
}
