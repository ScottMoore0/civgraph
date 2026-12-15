// Browse's PRONI catalogue pages: landing, search, a record and its children; moved verbatim from
// browse.js (refactor R8c, 5 Dec 2026).
import { escapeHtml } from '../pkg/core/src/html.js';
import { PRONI_ROOTS_URL, proniNodeUrl, proniSearchUrl } from './browse-api.js';
import { els, ENTITY_CONFIG, state } from './context.js';
import { loadJson } from './data.js';
import { setHero } from './portal.js';
import { renderSeq } from './router.js';
import { escapeAttr, formatNumber } from './util.js';
/**
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').EntityConfig} EntityConfig
 * @typedef {import('./browse-types.js').ProniNode} ProniNode
 * @typedef {import('./browse-types.js').Json} Json
 */

// --- PRONI Records: hierarchical archival catalogue ---------------------------
// PRONI has ~1.4M nodes, so records are NOT held in the index. Every container
// node has a self-contained shard (data/browse/details/proni/<slug>.json) listing
// its children; leaf Items carry their full detail inside the parent shard. The
// route renders directly from shards rather than the generic index lookup.
// The site's line icons (Lucide "folder" and "file-text", as the header uses), not emoji, which a
// screen reader could read aloud and which drew in another style (Browse review J4).
const PRONI_ICON = Object.freeze({
  folder: '<svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>',
  page: '<svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>',
});
const PRONI_LICENCE_NOTE = 'Catalogue data from the PRONI eCatalogue (Public Record Office of Northern Ireland), Crown copyright, published under the Open Government Licence.';
const PRONI_ECAT_URL = 'https://apps.proni.gov.uk/eCatNI_IE/Default.aspx';

/** @param {string} slug */
function proniSlugToRef(slug) { return String(slug).replace(/~/g, '/'); }

// Browse data is served from D1 via the node API (not static shards), so it
// scales to the full ~1.5M-record tree without shipping shard files.
/** @param {string} slug @returns {Promise<ProniNode | null>} */
async function loadProniNode(slug) {
  const ref = proniSlugToRef(slug);
  const data = await loadJson(proniNodeUrl(ref)).catch(() => null);
  if (!data || !data.item) return null;
  const item = { ...data.item, path: data.ancestors || [], children: data.children || [] };
  return { item };
}

/** @param {string | null} id */
export async function renderProniRoute(id) {
  const token = renderSeq;
  const config = /** @type {EntityConfig} */ (ENTITY_CONFIG['proni']);
  state.currentDetail = null;
  if (!id) {
    setHero(config, null);
    els.results.innerHTML = '<div class="browse-loading">Loading PRONI records...</div>';
    // Every top-level record, from the PRONI database (edge-cached for a day). The static copy,
    // /data/browse/proni-roots.json, was retired in data design phase 3 and answers 301 here.
    const data = await loadJson(PRONI_ROOTS_URL).catch(() => null);
    if (token !== renderSeq) return;
    renderProniLanding(config, (data && data.roots) || []);
    return;
  }
  els.results.innerHTML = '<div class="browse-loading">Loading record...</div>';
  const node = await loadProniNode(id);
  if (token !== renderSeq) return;
  if (!node) {
    els.results.innerHTML = '<div class="browse-empty">PRONI record not found.</div>';
    setHero(config, { title: proniSlugToRef(id) });
    return;
  }
  state.currentDetail = { type: 'proni', item: node.item };
  setHero(config, { title: node.item['title'] || node.item['ref'], description: node.item['dates'] || '' });
  els.results.innerHTML = renderProniDetailPage(node);
}

/** @param {EntityConfig} _config @param {BrowseItem[]} items */
function renderProniLanding(_config, items) {
  // Reached from the index page's search (#/proni?q=...): its words are the PRONI search's.
  if (!state.proniQuery && state.query) state.proniQuery = state.query;
  els.results.innerHTML = `
    <section class="proni-search">
      <input type="search" id="proni-search-input" class="proni-search-input" autocomplete="off"
             placeholder="Search ${formatNumber(1538177)} PRONI records - title, reference, or dates…"
             value="${escapeAttr(state.proniQuery || '')}" aria-label="Search PRONI records">
      <div id="proni-search-results" class="proni-search-results"></div>
    </section>
    <section class="proni-fonds">
      <h2 class="proni-section-title">Browse by collection${items.length ? ` (${formatNumber(items.length)})` : ''}</h2>
      <ul class="proni-child-list">
        ${items.slice(0, 800).map((it) => `
          <li class="proni-child proni-child--container">
            <a href="#/proni/${encodeURIComponent(it['slug'])}" data-browse-link>
              <span class="proni-child-icon" aria-hidden="true">${PRONI_ICON.folder}</span>
              <span class="proni-child-main">
                <span class="proni-child-title">${escapeHtml(it['title'] || it['ref'])}</span>
                <span class="proni-child-meta">${escapeHtml(it['ref'])}${it['level'] ? `<span class="proni-child-level">${escapeHtml(it['level'])}</span>` : ''}</span>
              </span>
            </a>
          </li>`).join('')}
      </ul>
      ${items.length > 800 ? `<p class="browse-description">Showing the first 800 of ${formatNumber(items.length)} collections. Use the search box above to find any record.</p>` : ''}
    </section>`;
  const input = /** @type {HTMLInputElement | null} */ (document.getElementById('proni-search-input'));
  if (input) {
    input.addEventListener('input', () => scheduleProniSearch(input.value));
    if ((state.proniQuery || '').trim().length >= 2) runProniSearch(state.proniQuery);
    // No autofocus: it ran on every render, including the first, and opened a phone's keyboard
    // over the page.
  }
}

/** @type {number | null} */
let proniSearchTimer = null;
/** @param {string} query */
export function scheduleProniSearch(query) {
  state.proniQuery = query;
  clearTimeout(/** @type {number | undefined} clearTimeout ignores null as it does undefined */ (proniSearchTimer));
  proniSearchTimer = setTimeout(() => runProniSearch(query), 250);
}

/** @param {string | null} query */
async function runProniSearch(query) {
  const box = document.getElementById('proni-search-results');
  if (!box) return;
  const q = (query || '').trim();
  if (q.length < 2) { box.innerHTML = ''; return; }
  box.innerHTML = '<div class="browse-loading">Searching…</div>';
  try {
    const data = await fetchProniSearch(q, PRONI_SEARCH_LIMIT);
    if ((state.proniQuery || '').trim() !== q) return; // stale response
    renderProniSearchResults(box, data);
  } catch (error) {
    // Said on production too, where "not available in this local preview" was untrue.
    if ((state.proniQuery || '').trim() !== q) return;
    box.innerHTML = '<div class="browse-empty">PRONI search is not available just now. Please try again in a moment.</div>';
  }
}

export const PRONI_SEARCH_LIMIT = 30;

/**
 * The PRONI search's answer for `query`: at most `limit` matches, and one more when there are more.
 * @param {string} query
 * @param {number} limit
 * @returns {Promise<BrowseItem>}
 */
export async function fetchProniSearch(query, limit) {
  const resp = await fetch(proniSearchUrl(query, limit));
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

/** One PRONI search match, as the PRONI page lists it. @param {BrowseItem} r */
export function proniResultRow(r) {
  return `
        <li class="proni-child proni-child--${r['hasChildren'] ? 'container' : 'item'}">
          <a href="#/proni/${encodeURIComponent(String(r['slug']))}" data-browse-link>
            <span class="proni-child-icon" aria-hidden="true">${r['hasChildren'] ? PRONI_ICON.folder : PRONI_ICON.page}</span>
            <span class="proni-child-main">
              <span class="proni-child-title">${escapeHtml(r['title'])}</span>
              <span class="proni-child-meta">${escapeHtml(r['ref'])}${r['level'] ? `<span class="proni-child-level">${escapeHtml(r['level'])}</span>` : ''}${r['dates'] ? `<span class="proni-child-dates">${escapeHtml(r['dates'])}</span>` : ''}</span>
            </span>
          </a>
        </li>`;
}

/** @param {HTMLElement} box @param {BrowseItem} data */
function renderProniSearchResults(box, data) {
  const results = data['results'] || [];
  if (!results.length) {
    box.innerHTML = `<div class="browse-empty">No matches for &ldquo;${escapeHtml(data['query'] || '')}&rdquo;.</div>`;
    return;
  }
  // A full page means there may be more: the search returns at most PRONI_SEARCH_LIMIT.
  const count = results.length >= PRONI_SEARCH_LIMIT
    ? `The first ${formatNumber(results.length)} matches. There may be more: add a word, a reference or a date to narrow the search.`
    : `${formatNumber(results.length)} result${results.length === 1 ? '' : 's'}`;
  box.innerHTML = `
    <p class="proni-search-count">${count}</p>
    <ul class="proni-child-list">
      ${results.map(proniResultRow).join('')}
    </ul>`;
}

/** @param {ProniNode} node */
function proniBreadcrumb(node) {
  // The node API returns the full ancestor chain for any node.
  const ancestors = (node.item['path'] || []).map((/** @type {BrowseItem} */ a) => ({ slug: a['slug'], title: a['title'] || a['ref'] }));
  const crumbs = ['<a href="#/proni" data-browse-link>PRONI Records</a>'];
  ancestors.forEach((/** @type {{ slug: Json, title: Json }} */ a) => {
    crumbs.push(`<a href="#/proni/${encodeURIComponent(a.slug)}" data-browse-link>${escapeHtml(a.title)}</a>`);
  });
  crumbs.push(`<span aria-current="page">${escapeHtml(node.item['title'] || node.item['ref'])}</span>`);
  return `<nav class="proni-breadcrumb" aria-label="Record hierarchy">${crumbs.join('<span class="proni-crumb-sep">/</span>')}</nav>`;
}

/** @param {BrowseItem} it */
function proniMetaRows(it) {
  const rows = [
    ['Reference', it['ref']],
    ['Level', it['level']],
    ['Dates', it['dates']],
    ['Access', it['access']],
    ['Digitised', it['digitalRecord'] ? 'Yes - digital image held by PRONI' : ''],
    ['Repository', it['repository']]
  ].filter(([, v]) => v);
  return rows.map(([k, v]) => `
    <div class="proni-meta-row"><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join('');
}

/** @param {BrowseItem} c */
function proniChildRow(c) {
  const badge = c['hasChildren'] ? 'container' : 'item';
  const icon = c['hasChildren'] ? PRONI_ICON.folder : PRONI_ICON.page;
  const dates = c['dates'] ? `<span class="proni-child-dates">${escapeHtml(c['dates'])}</span>` : '';
  const lvl = c['level'] ? `<span class="proni-child-level">${escapeHtml(c['level'])}</span>` : '';
  return `
    <li class="proni-child proni-child--${badge}">
      <a href="#/proni/${encodeURIComponent(c['slug'])}" data-browse-link>
        <span class="proni-child-icon" aria-hidden="true">${icon}</span>
        <span class="proni-child-main">
          <span class="proni-child-title">${escapeHtml(c['title'] || c['ref'])}</span>
          <span class="proni-child-meta">${escapeHtml(c['ref'])}${lvl}${dates}</span>
        </span>
      </a>
    </li>`;
}

const PRONI_DESC_LIMIT = 280;

// Descriptions over the limit collapse to a preview with a Show more/less toggle.
// Both the preview and the full text are rendered; CSS shows one at a time.
// Render description text as HTML paragraphs, preserving the line/paragraph
// breaks captured from PRONI: blank lines (\n\n) split paragraphs, single
// newlines become <br>. Every segment is escaped before any markup is added.
/** @param {string} text */
function proniDescParas(text) {
  return String(text)
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** @param {string | null | undefined} text */
function renderProniDescription(text) {
  if (!text) return '';
  const heading = '<h2 class="proni-section-title">Description</h2>';
  if (text.length <= PRONI_DESC_LIMIT) {
    return `<section class="proni-description">${heading}${proniDescParas(text)}</section>`;
  }
  let cut = text.slice(0, PRONI_DESC_LIMIT);
  const sp = cut.lastIndexOf(' ');
  if (sp > PRONI_DESC_LIMIT * 0.6) cut = cut.slice(0, sp);
  const short = cut.replace(/[\s.,;:]+$/, '') + '…';
  return `
    <section class="proni-description" data-proni-desc data-expanded="false">
      ${heading}
      <div class="proni-desc-short">${proniDescParas(short)}</div>
      <div class="proni-desc-full">${proniDescParas(text)}</div>
      <button type="button" class="proni-desc-toggle" data-proni-desc-toggle aria-expanded="false">Show more</button>
    </section>`;
}

/** @param {ProniNode} node */
function renderProniDetailPage(node) {
  const it = node.item;
  const children = it['children'] || [];
  const childList = children.length
    ? `<section class="proni-children">
         <h2 class="proni-section-title">Contains ${formatNumber(children.length)} ${children.length === 1 ? 'record' : 'records'}</h2>
         <ul class="proni-child-list">${children.map(proniChildRow).join('')}</ul>
       </section>`
    : '';
  const description = renderProniDescription(it['description']);
  return `
    <div class="browse-detail browse-detail--reader proni-detail">
      ${proniBreadcrumb(node)}
      <section class="proni-summary">
        <dl class="proni-meta">${proniMetaRows(it)}</dl>
      </section>
      ${description}
      ${childList}
      <section class="proni-provenance">
        <p>${escapeHtml(PRONI_LICENCE_NOTE)}</p>
        <p><a href="${escapeAttr(PRONI_ECAT_URL)}" target="_blank" rel="noopener noreferrer">Search this reference at the PRONI eCatalogue &#8599;</a></p>
      </section>
    </div>
  `;
}
