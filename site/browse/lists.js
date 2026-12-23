// Browse's lists read whole from a static index: filters, sorts, the cards and the catalogue's facet
// bar; moved verbatim from browse.js (refactor R8c, 5 Dec 2026).
import { escapeHtml } from '../pkg/core/src/html.js';
import { slugify } from '../pkg/core/src/format.js';
import { PERSON_FACETS_URL } from './browse-api.js';
import { announce, els, ENTITY_CONFIG, LIST_PAGE_SIZE, state } from './context.js';
import { loadJson } from './data.js';
import { filterPanelHtml } from './filter-panel.js';
import { renderThumbnail } from './maps.js';
import { renderRegisterInterestList } from './register-interests.js';
import { ballotLabelsShown, councilCommitteesShown } from './router.js';
import { headingTrail, sourceSectionControls } from './sections-view.js';
import {
  cleanStatus, escapeAttr, filterItems, formatDate, formatNumber, metaForItem, normalizeArray,
  publicationStatusLabel, renderMeta, statusLabel, summaryForItem,
} from './util.js';
/**
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').EntityConfig} EntityConfig
 * @typedef {import('./browse-types.js').ListFilter} ListFilter
 * @typedef {import('./browse-types.js').ListSort} ListSort
 * @typedef {import('./browse-types.js').Json} Json
 */

// The Catalogue's facet bar, after its sections and kinds (sections-view.js). Each key is already a filter the /_api/sources endpoint
// accepts and a key in its precomputed facets blob, so adding one here is a server change
// (a column and a facet in packages/loader/src/browse-columns.mjs) plus a line below -- never a
// scan of the 40,553 records in the browser, which is what this listing used to do.
const SOURCE_FILTERS = [
  { key: 'provider', label: 'Publisher' },
  { key: 'license', label: 'Licence' },
  { key: 'publicationStatus', label: 'Publication status' },
];

// Filters for the lists read whole from a static index, so the options come from every record
// rather than a page of them. `value` reads the facet from an item; `label` names an option.
/** @type {Record<string, ListFilter[]>} */
export const LIST_FILTERS = {
  // `values` for a facet a record has several of: a party contested several bodies.
  parties: [
    { key: 'body', label: 'Body contested', values: (item) => item['bodies'] || [] },
    { key: 'decade', label: 'Active in', values: (item) => item['decades'] || [], order: 'desc' }
  ],
  // People: the options come from persons-facets.json (the list itself is paged from D1), and
  // the values below filter the whole index only when the API cannot (renderServerList).
  persons: [
    { key: 'body', label: 'Body', values: (item) => normalizeArray(item['bodies']) },
    { key: 'party', label: 'Party', values: (item) => personPartySlugs(item) },
    { key: 'decade', label: 'Stood in', values: (item) => personDecades(item), order: 'desc' },
    {
      key: 'elected',
      label: 'Elected',
      value: (item) => (Number(item['totals']?.elected) > 0 ? 'yes' : 'no'),
      optionLabel: (value) => (value === 'yes' ? 'Elected at least once' : 'Never elected'),
      allLabel: 'Elected or not'
    }
  ]
};

// Sort orders of the People and Parties lists (?sort=). The first is each list's own order.
// `dir` is sent to /_api/persons with the sort; `compare` sorts a list read whole.
/** @param {(item: BrowseItem) => Json} read @returns {(a: BrowseItem, b: BrowseItem) => number} */
const byNumberDesc = (read) => (a, b) => (Number(read(b)) || 0) - (Number(read(a)) || 0);
/**
 * @param {(item: BrowseItem) => Json} read @param {'asc' | 'desc'} dir
 * @returns {(a: BrowseItem, b: BrowseItem) => number}
 */
const byYear = (read, dir) => (a, b) => {
  const x = Number(read(a)) || null;
  const y = Number(read(b)) || null;
  if (x === y) return 0;
  if (x === null) return 1;
  if (y === null) return -1;
  return dir === 'desc' ? y - x : x - y;
};
/** @param {BrowseItem} a @param {BrowseItem} b */
const byTitle = (a, b) => String(a['title'] || a['name'] || '').localeCompare(String(b['title'] || b['name'] || ''));
/** @type {Record<string, ListSort[]>} */
export const LIST_SORTS = {
  persons: [
    { key: '', label: 'Most often elected' },
    { key: 'name', label: 'Name (A to Z)', dir: 'asc', compare: byTitle },
    { key: 'contests', label: 'Most contests', dir: 'desc', compare: byNumberDesc((item) => item['totals']?.stood) },
    { key: 'firstYear', label: 'Earliest first contest', dir: 'asc', compare: byYear((item) => item['firstYear'], 'asc') },
    { key: 'lastYear', label: 'Most recent contest', dir: 'desc', compare: byYear((item) => item['lastYear'], 'desc') }
  ],
  parties: [
    { key: '', label: 'Most candidacies' },
    { key: 'name', label: 'Name (A to Z)', compare: byTitle },
    { key: 'elections', label: 'Most elections', compare: byNumberDesc((item) => item['relatedElectionCount']) },
    { key: 'seats', label: 'Most seats won', compare: byNumberDesc((item) => item['totals']?.seats) },
    { key: 'firstYear', label: 'Earliest first election', compare: byYear((item) => item['firstYear'], 'asc') },
    { key: 'lastYear', label: 'Most recent election', compare: byYear((item) => item['lastYear'], 'desc') }
  ]
};
// The sorts /_api/persons answered before it reported what it applied (persons-4).
export const PERSON_SORTS_BEFORE_APPLIED = new Set(['name', 'firstYear', 'lastYear']);

/** @param {string} type */
export function listSortOption(type) {
  const options = LIST_SORTS[type] || [];
  return options.find((option) => option.key === (state.listSort[type] || '')) || options[0] || null;
}

/** @param {string} type @param {BrowseItem[]} items */
function sortListItems(type, items) {
  const option = listSortOption(type);
  return option?.compare ? [...items].sort((a, b) => /** @type {NonNullable<ListSort['compare']>} */ (option.compare)(a, b) || byTitle(a, b)) : items;
}

/** The decades a person stood in, from their contests. @param {BrowseItem} item */
function personDecades(item) {
  return [...new Set(normalizeArray(item['elections']).map((row) => Number(row.year || String(row.date || '').slice(0, 4)))
    .filter((year) => year > 0).map((year) => `${Math.floor(year / 10) * 10}s`))];
}

/** A person's parties as party slugs, through the spellings persons-facets.json lists. @param {BrowseItem} item */
function personPartySlugs(item) {
  const bySpelling = state.personFacets?.partyBySpelling;
  if (!bySpelling) return [];
  return [...new Set(normalizeArray(item['parties']).map((party) => bySpelling.get(party?.name || party)).filter(Boolean))];
}

/** The People filter options (/_api/persons?facets=1, from D1; was data/browse/persons-facets.json), loaded once. */
export async function loadPersonFacets() {
  if (state.personFacets) return state.personFacets;
  /** @type {Record<string, Json[]>} */
  let facets = {};
  try {
    facets = (await loadJson(PERSON_FACETS_URL)).facets || {};
  } catch { /* the list still shows, without its filters */ }
  const partyBySpelling = new Map();
  const partyNames = new Map();
  for (const party of facets['party'] || []) {
    partyNames.set(party.value, party.names || []);
    for (const name of party.names || []) partyBySpelling.set(name, party.value);
  }
  state.personFacets = { facets, partyBySpelling, partyNames };
  return state.personFacets;
}

/**
 * The note and button of the offices list's council committees.
 * @param {number} count  the committees the list's search leaves
 * @param {boolean} shown
 */
export function councilCommitteesNote(count, shown) {
  const n = formatNumber(count);
  const text = shown
    ? (count === 1 ? `Including ${n} council committee, listed last.` : `Including ${n} council committees, listed last.`)
    : (count === 1 ? `${n} council committee is not listed.` : `${n} council committees are not listed.`);
  return `
    <p class="browse-description browse-labels-note">
      ${text}
      <button type="button" class="browse-btn browse-btn--small" data-council-committees aria-pressed="${shown}">${shown ? 'Hide council committees' : 'Show council committees'}</button>
    </p>`;
}

/** @param {string} type @param {BrowseItem[]} items */
export function renderList(type, items) {
  if (type === 'register-interests') {
    renderRegisterInterestList(items);
    return;
  }
  const config = /** @type {EntityConfig} */ (ENTITY_CONFIG[type]);
  let filtered = sortListItems(type, filterItems(applyListFilters(type, items), state.query));
  // Parties: the ballot-paper labels (a spelling seen on a few ballot papers, in no election's
  // party table) wait behind a button, so the parties are not lost among them. The button is among
  // the filters, but under a search's count, where the labels may be all that matches.
  let labelsNote = '';
  if (type === 'parties') {
    const labels = filtered.filter((item) => item['ballotLabel']).length;
    const shown = ballotLabelsShown();
    if (!shown) filtered = filtered.filter((item) => !item['ballotLabel']);
    else filtered = [...filtered.filter((item) => !item['ballotLabel']), ...filtered.filter((item) => item['ballotLabel'])];
    if (labels) {
      labelsNote = `
        <p class="browse-description browse-labels-note">
          ${shown
            ? `Including ${formatNumber(labels)} ballot-paper ${labels === 1 ? 'label' : 'labels'}, listed last.`
            : `${formatNumber(labels)} ballot-paper ${labels === 1 ? 'label' : 'labels'} ${state.query ? 'also match' : 'are not listed'}: party names as printed on a few ballot papers that are in no election's party table.`}
          <button type="button" class="browse-btn browse-btn--small" data-ballot-labels aria-pressed="${shown}">${shown ? 'Hide' : 'Show'} ballot-paper labels</button>
        </p>`;
    }
  }
  // Offices: the councils' committees wait behind a button in the same way, so that the 130 of them
  // do not bury the other offices; a search finds them under the same button.
  if (type === 'offices') {
    const committees = filtered.filter((item) => item['councilCommittee']);
    const shown = councilCommitteesShown();
    filtered = [...filtered.filter((item) => !item['councilCommittee']), ...(shown ? committees : [])];
    if (committees.length) labelsNote = councilCommitteesNote(committees.length, shown);
  }
  els.results.innerHTML = `
    ${renderListFilterControls(type, items, listCountText(filtered.length, items.length), type === 'persons' ? state.personFacets?.facets : null, state.query ? '' : labelsNote)}
    ${state.query ? labelsNote : ''}
    ${renderListPage(filtered, (/** @type {BrowseItem} */ item) => renderCard(type, item, config))}
  `;
  state.lastListRender = () => renderList(type, items);
  announceList(config, filtered.length);
}

/** @param {string} type @param {BrowseItem[]} items */
function applyListFilters(type, items) {
  const filters = Object.entries(state.listFilters[type] || {}).filter(([, value]) => value);
  if (!filters.length || !LIST_FILTERS[type]) return items;
  const defs = new Map(LIST_FILTERS[type].map((filter) => [filter.key, filter]));
  return items.filter((item) => filters.every(([key, value]) => !defs.has(key) || filterValues(/** @type {ListFilter} it has the key */ (defs.get(key)), item).includes(value)));
}

/** @param {ListFilter} filter @param {BrowseItem} item */
function filterValues(filter, item) {
  return (filter.values ? filter.values(item) : [filter.value(item)])
    .filter((value) => value !== null && value !== undefined && value !== '').map(String);
}

/**
 * The filter bar of a static list: one select per LIST_FILTERS entry, options from every
 * record -- or, for a list paged from the server (People), from its precomputed `facets`
 * ({ key: [{ value, label?, count }] }). A sort select where the list has LIST_SORTS. With it the
 * list's count (status); a list with neither filter nor sort has the count alone.
 */
/** @param {string} type @param {Json[] | null} items @param {string} status @param {Record<string, Json[]> | null} [facets] @param {string} [more]  more of the bar's HTML, after the selects */
export function renderListFilterControls(type, items, status, facets = null, more = '') {
  const defs = LIST_FILTERS[type] || [];
  const current = state.listFilters[type] || {};
  const active = Object.values(current).filter(Boolean).length;
  const selects = defs.map((filter) => {
    /** @type {Map<string, number>} */
    const counts = new Map();
    /** @type {Map<string, string>} */
    const labels = new Map();
    if (facets) {
      for (const option of facets[filter.key] || []) {
        counts.set(String(option.value), option.count);
        if (option.label) labels.set(String(option.value), option.label);
      }
    } else {
      for (const item of items || []) {
        for (const value of filterValues(filter, item)) counts.set(value, (counts.get(value) || 0) + 1);
      }
    }
    const labelOf = (/** @type {string} */ option) => labels.get(option) || (filter.optionLabel ? filter.optionLabel(option) : option);
    const options = [...counts.keys()].sort((a, b) => (filter.order === 'desc' ? b.localeCompare(a) : labelOf(a).localeCompare(labelOf(b))));
    if (options.length < 2) return '';
    const value = current[filter.key] || '';
    return `
      <label class="browse-filter">
        <span>${escapeHtml(filter.label)}</span>
        <select data-list-filter="${escapeAttr(filter.key)}" aria-label="${escapeAttr(filter.label)}">
          <option value="">${escapeHtml(filter.allLabel || 'All')}</option>
          ${options.map((option) => `<option value="${escapeAttr(option)}"${option === value ? ' selected' : ''}>${escapeHtml(labelOf(option))} (${formatNumber(counts.get(option))})</option>`).join('')}
        </select>
      </label>
    `;
  }).join('');
  const sorts = LIST_SORTS[type];
  const sortKey = listSortOption(type)?.key || '';
  const sortSelect = sorts ? `
      <label class="browse-filter">
        <span>Sort by</span>
        <select data-list-sort aria-label="Sort by">
          ${sorts.map((option) => `<option value="${escapeAttr(option.key)}"${option.key === sortKey ? ' selected' : ''}>${escapeHtml(option.label)}</option>`).join('')}
        </select>
      </label>` : '';
  return filterPanelHtml({
    label: `${/** @type {EntityConfig} */ (ENTITY_CONFIG[type]).label} filters`,
    fields: `${selects}${sortSelect}${more}`,
    status,
    active,
    clear: active ? 'data-list-clear-filters' : '',
    open: filterPanelOpen(),
  });
}

/** Whether a phone shows the list's filters (state-machines.js FILTER_PANEL). */
export const filterPanelOpen = () => state.filterPanel.state() === 'open';

/**
 * Say what a list now holds through the polite announcer, once per change of list, search or
 * count: #browseResults is no longer a live region (a whole page of cards read out on every
 * view), so this is how a screen-reader user hears that a search did something.
 * @param {EntityConfig} config
 * @param {number} count
 */
export function announceList(config, count) {
  const key = `${config.label}|${state.query}|${JSON.stringify(state.activeType === 'sources' ? state.sourceFilters : state.listFilters[state.activeType] || {})}|${count}`;
  if (state.lastListAnnouncement === key) return;
  state.lastListAnnouncement = key;
  announce(`${config.label}: ${formatNumber(count)} ${count === 1 ? 'record' : 'records'}${state.query ? ` matching ${state.query}` : ''}.`);
}

/**
 * The Catalogue facet bar: the sections of the catalogue and the kinds of source, then publisher,
 * licence and status, each a single select over values precomputed server-side.
 *
 * Options come from `/_api/sources?facets=1`, never from the rendered page: a filter built
 * from the 200 records currently on screen would silently omit every value that appears
 * later in the 40,553.
 * @param {string} status  the list's count
 * @param {Record<string, Json> | null | undefined} facets
 * @param {import('./browse-api.js').SectionsAnswer | null} [sections]
 */
export function renderSourceControls(status, facets, sections = null) {
  const active = Object.values(state.sourceFilters).filter(Boolean).length;
  const selects = SOURCE_FILTERS.map((filter) => {
    const options = Array.isArray(facets?.[filter.key]) ? facets[filter.key] : [];
    if (!options.length) return '';
    const value = state.sourceFilters[filter.key] || '';
    return `
      <label class="browse-filter">
        <span>${escapeHtml(filter.label)}</span>
        <select data-source-filter="${escapeAttr(filter.key)}" aria-label="${escapeAttr(filter.label)}">
          <option value="">All</option>
          ${options.map((/** @type {string} */ option) => `<option value="${escapeAttr(option)}"${option === value ? ' selected' : ''}>${escapeHtml(filter.key === 'publicationStatus' ? `${publicationStatusLabel(option)} (${option.replace(/-/g, ' ')})` : option)}</option>`).join('')}
        </select>
      </label>
    `;
  }).join('');
  return filterPanelHtml({
    // The count names the section and heading in full, and an old address's category, which has no select of its own.
    label: 'Catalogue filters', fields: `${sourceSectionControls(sections, state.sourceFilters, formatNumber, state.query)}${selects}`,
    status: [headingTrail(sections?.sections || [], state.sourceFilters['section'] || ''), state.sourceFilters['category'], status].filter(Boolean).join(': '), active, clear: active ? 'data-source-clear-filters' : '', open: filterPanelOpen(),
  });
}

/**
 * One record of a list as a flat row: its picture where it has one, its title, its facts, its
 * links to the map and its source, and a two-line summary. On a phone the facts go under the title.
 * @param {string} type @param {BrowseItem} item @param {EntityConfig} config
 */
export function renderCard(type, item, config, level = 2) {
  const slug = item['slug'] || slugify(item['id'] || item['key'] || item['title']);
  // A card with a map link does not also say where it is on the map ("Not yet on the map" beside
  // "Open election layer" contradicted itself, Browse review C3).
  const status = item['interactiveUrl'] ? '' : cleanStatus(item['status']);
  const summary = item['description'] || summaryForItem(type, item);
  const title = readerTitle(type, item);
  return `
    <article class="browse-card">
      ${renderThumbnail(item, 'card')}
      <h${level} class="browse-card__title"><a href="#/${type}/${encodeURIComponent(slug)}" data-browse-link>${escapeHtml(title)}</a></h${level}>
      <p class="browse-card__meta">${renderMeta([...metaForItem(type, item), status ? statusLabel(item['status']) || status.replace(/-/g, ' ') : ''])}</p>
      ${renderInlineActions(config, item, title)}
      ${summary ? `<p class="browse-card__summary">${escapeHtml(summary)}</p>` : ''}
    </article>
  `;
}

// Short on the row ("Map", "Source"), in full for a screen reader and on hover, with the record's
// name ("Latest election on map: Ian Paisley"): a page of identical "Open" links said nothing
// (WCAG 2.4.4).
/** @param {EntityConfig} config @param {BrowseItem} item @param {string} title */
function renderInlineActions(config, item, title) {
  const button = (/** @type {string} */ href, /** @type {string} */ word, /** @type {string} */ label, /** @type {string} */ rest = '') => `<a class="browse-btn" href="${escapeAttr(href)}"${rest} title="${escapeAttr(label)}" aria-label="${escapeAttr(`${label}: ${title}`)}">${word}</a>`;
  const actions = [];
  if (item['interactiveUrl']) actions.push(button(item['interactiveUrl'], 'Map', config.action || 'Open in interactive map'));
  if (item['downloads']?.[0]?.url) actions.push(button(item['downloads'][0].url, 'Source', 'Download/source', ' target="_blank" rel="noopener noreferrer"'));
  return actions.length ? `<div class="browse-card__actions">${actions.join('')}</div>` : '';
}

/**
 * A record's title for display. A register entry's title ends in its ISO date ("David Trimble
 * - House of Commons - 2000-11-10"); it is shown as the site shows dates elsewhere.
 * @param {string} type
 * @param {BrowseItem} item
 */
export function readerTitle(type, item) {
  const title = item['title'] || item['name'] || item['id'] || '';
  if (type === 'register-interests') {
    return String(title).replace(/ - (\d{4}-\d{2}-\d{2})$/, (_match, date) => ` – ${formatDate(date)}`).replace(/ - /g, ' – ');
  }
  return title;
}

/**
 * T2-09: render one page of a listing, with a button for the next.
 *
 * Replaces a hard `.slice(0, 500)` plus a "narrow the search to find more"
 * notice. The notice was honest -- the truncation was never silent -- but there
 * was no way past it, so records 501+ of a section could only be reached by
 * guessing a narrower query. The count line above still reports the true total,
 * so this changes how many you can reach, not what you are told.
 * @param {Json[]} items
 * @param {(item: BrowseItem, index: number) => string} renderItem
 */
export function renderListPage(items, renderItem) {
  const shown = Math.min(state.listShown, items.length);
  const remaining = items.length - shown;
  const cards = items.slice(0, shown).map(renderItem).join('');
  const more = remaining > 0
    ? `<div class="browse-load-more">
         <button type="button" class="browse-btn" data-list-load-more>
           Show ${formatNumber(Math.min(LIST_PAGE_SIZE, remaining))} more
         </button>
         <p class="browse-description">Showing ${formatNumber(shown)} of ${formatNumber(items.length)}.</p>
       </div>`
    : '';
  return `<div class="browse-grid">${cards}</div>${more}`;
}

/**
 * How many records a list shows, and of how many when a filter or a search narrows it.
 * @param {number} count
 * @param {number} total
 */
export function listCountText(count, total) {
  const suffix = state.query ? ` matching "${state.query}"` : '';
  return count === total && !suffix ? `${formatNumber(total)} records` : `${formatNumber(count)} of ${formatNumber(total)} records${suffix}`;
}
