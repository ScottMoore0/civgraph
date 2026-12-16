// Browse's technical panel: the fields a record carries for the pipeline, shown apart; moved verbatim
// from browse.js (refactor R8c, 5 Dec 2026).
import { escapeHtml } from '../pkg/core/src/html.js';
import { state } from './context.js';
import { escapeAttr, humanizeKey } from './util.js';
/**
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 */

const TECHNICAL_FIELD_KEYS = new Set([
  'anchorUrl',
  'bbox',
  'bounds',
  'browseUrl',
  'chunkIndexUrl',
  'cloneOf',
  'derivedFrom',
  'detailUrl',
  'featureIndexUrl',
  'id',
  'interactiveUrl',
  'key',
  'labelProperty',
  'layerId',
  'loadable',
  'mapId',
  'parentCardId',
  'pmtilesUrl',
  'publicWhipId',
  'rawMetadata',
  'resultUrl',
  'slug',
  'sourceMapId',
  'sourceMapUrl',
  'sourceRecordId',
  'sourceUrl',
  'spatialIndexUrl',
  'thumbnail',
  'tileUrl',
  'tilesUrl',
  'type'
]);

/**
 * @param {string} type
 * @param {BrowseItem} item
 */
export function renderTechnicalPanel(type, item) {
  // Internal ids and source-map wiring are for the people who maintain the records; a reader
  // saw "Technical data" at the foot of every page.
  if (!state.auth?.allowed) return '';
  const technicalRows = technicalFieldEntries(type, item);
  // A wholesale field dump and the inline raw JSON each re-list the entire
  // record, duplicating fields the curated panels already show. Keep raw JSON
  // only for signed-in contributors (who need it to debug source-map wiring);
  // regular readers get just the curated internal-ID fields.
  const showRaw = Boolean(state.auth?.allowed) && Boolean(item['rawMetadata']);
  const rawJson = showRaw ? JSON.stringify(item['rawMetadata'], null, 2) : '';
  if (!technicalRows.length && !rawJson) return '';
  return `
    <section class="browse-detail__panel browse-detail__panel--technical">
      <details class="browse-technical">
        <summary>
          <span>Technical data</span>
          <small>${rawJson ? 'Internal IDs and source-map wiring, plus raw JSON' : 'Internal IDs and source-map wiring'}</small>
        </summary>
        <div class="browse-technical__body">
          ${technicalRows.length ? renderTechnicalTable('Technical fields', technicalRows) : ''}
          ${rawJson ? `
            <section class="browse-technical__raw">
              <h3>Raw source metadata</h3>
              <pre class="browse-field-json">${escapeHtml(rawJson)}</pre>
            </section>
          ` : ''}
        </div>
      </details>
    </section>
  `;
}

/**
 * @param {string} type
 * @param {BrowseItem} item
 */
function technicalFieldEntries(type, item) {
  const entries = Object.entries(item)
    .filter(([key, value]) => isTechnicalField(type, key, value))
    .map(([key, value]) => [humanizeKey(key), renderFieldValue(value)]);
  return entries;
}

/**
 * @param {string} type
 * @param {string} key
 * @param {unknown} value
 */
function isTechnicalField(type, key, value) {
  if (isEmptyValue(value)) return false;
  if (key === 'rawMetadata') return false;
  if (key === 'url') return false;
  if (TECHNICAL_FIELD_KEYS.has(key)) return true;
  if (/^(.*Url|.*Id|.*Key)$/i.test(key)) return true;
  // arch-ok R6: fragments of technical field names (pmtiles, mvt), not layer types
  if (/(bbox|bounds|tile|pmtiles|spatial|index|geometry|geojson|mvt|chunk|lod)/i.test(key)) return true;
  if (type === 'maps' && ['featured', 'loadable', 'placeholder', 'slug', 'group', 'keywords', 'status'].includes(key)) return true;
  return false;
}

/**
 * @param {unknown} value
 */
export function isEmptyValue(value) {
  return value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
}

/**
 * @param {string} title
 * @param {string[][]} rows
 */
function renderTechnicalTable(title, rows) {
  return `
    <section class="browse-technical__group">
      <h3>${escapeHtml(title)}</h3>
      <div class="browse-table-wrap" tabindex="0" role="region" aria-label="${escapeAttr(title)}">
        <table class="browse-table browse-table--technical">
          <caption class="visually-hidden">Technical fields</caption>
          <thead><tr><th scope="col">Field</th><th scope="col">Value</th></tr></thead>
          <tbody>${rows.map(([key, value]) => `<tr><td>${escapeHtml(key)}</td><td>${value}</td></tr>`).join('')}</tbody>
        </table>
      </div>
    </section>
  `;
}

/**
 * @param {unknown} value
 */
function renderFieldValue(value) {
  if (Array.isArray(value)) {
    if (!value.length) return '';
    if (value.every((item) => item === null || ['string', 'number', 'boolean'].includes(typeof item))) {
      return escapeHtml(value.join(', '));
    }
    return `<pre class="browse-field-json">${escapeHtml(JSON.stringify(value, null, 2))}</pre>`;
  }
  if (typeof value === 'object') {
    return `<pre class="browse-field-json">${escapeHtml(JSON.stringify(value, null, 2))}</pre>`;
  }
  if (typeof value === 'string' && /^https?:\/\//i.test(value)) {
    return `<a href="${escapeAttr(value)}" target="_blank" rel="noopener noreferrer">${escapeHtml(value)}</a>`;
  }
  return escapeHtml(String(value));
}
