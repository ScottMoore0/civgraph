// Browse's Register of Interests list and record pages; moved verbatim from browse.js (refactor R8c, 5
// Dec 2026).
import { escapeHtml } from '../pkg/core/src/html.js';
import { withoutPayerAddresses } from '../pkg/core/src/register-addresses.mjs';
import { mergeInterestCategories, repairText } from './record-model.js';
import { els, ENTITY_CONFIG, state } from './context.js';
import { renderContributorDetailActions, renderDetailActions, renderRegisterSourcePanel } from './detail.js';
import { renderCard, renderFilterSummary, renderListPage } from './lists.js';
import { partyLinkHtml } from './printed-labels.js';
import { renderSimpleTable } from './tables.js';
import { renderTechnicalPanel } from './technical.js';
import {
  escapeAttr, escapeRegExp, filterItems, formatDate, formatNumber, joinList, normalizeArray, sourceKindLabel,
} from './util.js';
/**
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').EntityConfig} EntityConfig
 * @typedef {import('./browse-types.js').Json} Json
 */

const REGISTER_INTEREST_SORT_OPTIONS = [
  { key: 'date', label: 'Date' },
  { key: 'memberName', label: 'Politician' },
  { key: 'electedBody', label: 'Body' },
  { key: 'constituency', label: 'Constituency' },
  { key: 'interestCount', label: 'Interests' },
  { key: 'sourceCount', label: 'Sources' }
];

// Body only, not Body, Member type and Chamber as well: every entry is an MLA of the Assembly
// or an MP of the Commons, so the three asked the same question three ways. An address that
// still carries f.memberType or f.chamber filters as before.
const REGISTER_INTEREST_FILTERS = [
  { key: 'electedBody', label: 'Body' },
  { key: 'constituency', label: 'Constituency' },
  { key: 'categories', label: 'Category' },
  { key: 'sourceKinds', label: 'Source kind' },
  { key: 'nilStatus', label: 'Interest status' }
];

/** @param {BrowseItem[]} items */
export function renderRegisterInterestList(items) {
  const textFiltered = filterItems(items, state.query);
  const filtered = applyRegisterInterestFilters(textFiltered);
  const sorted = sortRegisterInterestItems(filtered);
  const config = /** @type {EntityConfig} */ (ENTITY_CONFIG['register-interests']);
  els.results.innerHTML = `
    ${renderRegisterInterestControls(items, sorted.length, items.length)}
    ${renderFilterSummary(sorted.length, items.length)}
    ${renderListPage(sorted, (/** @type {BrowseItem} */ item) => renderCard('register-interests', item, config))}
  `;
  state.lastListRender = () => renderRegisterInterestList(items);
}

/** @param {BrowseItem[] | null} items @param {number} filteredCount @param {number} totalCount @param {Record<string, Json> | null} [facets] */
export function renderRegisterInterestControls(items, filteredCount, totalCount, facets = null) {
  const controls = state.registerInterestControls;
  const activeFilters = Object.values(controls.filters || {}).filter(Boolean).length;
  return `
    <section class="browse-controls" aria-label="Register interest sorting and filters">
      <div class="browse-control-group">
        <span class="browse-control-label">Sort by</span>
        <div class="browse-segmented" role="group" aria-label="Sort attribute">
          ${REGISTER_INTEREST_SORT_OPTIONS.map((option) => `
            <button type="button" class="browse-control-btn${controls.sortKey === option.key ? ' browse-control-btn--active' : ''}" data-register-sort="${escapeAttr(option.key)}" aria-pressed="${controls.sortKey === option.key}">${escapeHtml(option.label)}</button>
          `).join('')}
        </div>
      </div>
      <div class="browse-control-group">
        <span class="browse-control-label">Order</span>
        <div class="browse-segmented" role="group" aria-label="Sort direction">
          <button type="button" class="browse-control-btn${controls.sortDir === 'desc' ? ' browse-control-btn--active' : ''}" data-register-direction="desc" aria-pressed="${controls.sortDir === 'desc'}">Newest / Desc</button>
          <button type="button" class="browse-control-btn${controls.sortDir === 'asc' ? ' browse-control-btn--active' : ''}" data-register-direction="asc" aria-pressed="${controls.sortDir === 'asc'}">Oldest / Asc</button>
        </div>
      </div>
      <div class="browse-filter-grid">
        ${REGISTER_INTEREST_FILTERS.map((filter) => renderRegisterInterestFilter(filter, items, facets)).join('')}
      </div>
      <div class="browse-control-footer">
        <span>${formatNumber(filteredCount)} of ${formatNumber(totalCount)} records after controls${activeFilters ? `, ${activeFilters} active ${activeFilters === 1 ? 'filter' : 'filters'}` : ''}.</span>
        <button type="button" class="browse-btn" data-register-clear-filters>Clear filters</button>
      </div>
    </section>
  `;
}

/** @param {{ key: string, label: string }} filter @param {BrowseItem[] | null} items @param {Record<string, Json> | null} [facets] */
function renderRegisterInterestFilter(filter, items, facets = null) {
  const value = state.registerInterestControls.filters[filter.key] || '';
  const options = registerInterestFilterOptions(filter.key, items, facets);
  return `
    <label class="browse-filter">
      <span>${escapeHtml(filter.label)}</span>
      <select data-register-filter="${escapeAttr(filter.key)}" aria-label="${escapeAttr(filter.label)}">
        <option value="">All</option>
        ${options.map((option) => `<option value="${escapeAttr(option.value)}"${option.value === value ? ' selected' : ''}>${escapeHtml(option.label)}</option>`).join('')}
      </select>
    </label>
  `;
}

/** @param {string} key @param {BrowseItem[] | null} items @param {Record<string, Json[]> | null} [facets] */
function registerInterestFilterOptions(key, items, facets = null) {
  if (key === 'nilStatus') {
    return [
      { value: 'has-registrable', label: 'Has registrable interests' },
      { value: 'nil-only', label: 'Nil / no interests only' },
      { value: 'includes-nil', label: 'Includes nil entries' }
    ];
  }
  // Precomputed options when the listing came from D1. Deriving them from `items` would
  // only ever see the page currently rendered -- so a filter built from page one would
  // silently omit every value that appears later in the index.
  if (facets && Array.isArray(facets[key])) {
    // Same label mapping as the in-memory branch below; sourceKinds are stored as codes.
    return facets[key].map((value) => ({ value, label: key === 'sourceKinds' ? sourceKindLabel(value) : value }));
  }
  const values = new Set();
  for (const item of items || []) {
    for (const value of registerInterestFilterValues(item, key)) {
      if (value) values.add(value);
    }
  }
  return [...values]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((value) => ({ value, label: key === 'sourceKinds' ? sourceKindLabel(value) : value }));
}

/** @param {BrowseItem} item @param {string} key */
function registerInterestFilterValues(item, key) {
  if (key === 'categories') return normalizeArray(item['categories'] || item['category']);
  if (key === 'sourceKinds') return normalizeArray(item['sourceKinds'] || item['sourceKind']);
  if (key === 'constituency') return normalizeArray(item['constituencies'] || item['constituency']);
  return normalizeArray(item[key]);
}

/** @param {BrowseItem[]} items */
function applyRegisterInterestFilters(items) {
  const filters = state.registerInterestControls.filters || {};
  return items.filter((item) => Object.entries(filters).every(([key, value]) => registerInterestMatchesFilter(item, key, value)));
}

/** @param {BrowseItem} item @param {string} key @param {string} value */
function registerInterestMatchesFilter(item, key, value) {
  if (!value) return true;
  if (key === 'nilStatus') {
    if (value === 'has-registrable') return Number(item['nonNilInterestCount'] || 0) > 0 || item['isNone'] === false;
    if (value === 'nil-only') return item['isNone'] === true;
    if (value === 'includes-nil') return item['hasNilInterests'] === true || item['isNone'] === true;
    return true;
  }
  return registerInterestFilterValues(item, key).some((itemValue) => String(itemValue) === String(value));
}

/** @param {BrowseItem[]} items */
function sortRegisterInterestItems(items) {
  const controls = state.registerInterestControls;
  const sortKey = REGISTER_INTEREST_SORT_OPTIONS.some((option) => option.key === controls.sortKey) ? controls.sortKey : 'date';
  const direction = controls.sortDir === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => {
    const compared = compareRegisterInterestValues(registerInterestSortValue(a, sortKey), registerInterestSortValue(b, sortKey), sortKey);
    return direction * compared
      || compareRegisterInterestValues(registerInterestSortValue(a, 'date'), registerInterestSortValue(b, 'date'), 'date') * -1
      || compareRegisterInterestValues(a['memberName'] || '', b['memberName'] || '', 'memberName')
      || compareRegisterInterestValues(a['id'] || '', b['id'] || '', 'id');
  });
}

/** @param {BrowseItem} item @param {string} key */
function registerInterestSortValue(item, key) {
  if (key === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(String(item['date'] || '')) ? item['date'] : '';
  if (key === 'constituency') return item['constituency'] || normalizeArray(item['constituencies'])[0] || '';
  if (key === 'interestCount' || key === 'sourceCount') return Number(item[key] || 0);
  return item[key] || '';
}

/** @param {Json} left @param {Json} right @param {string} key */
function compareRegisterInterestValues(left, right, key) {
  if (key === 'interestCount' || key === 'sourceCount') return Number(left || 0) - Number(right || 0);
  return String(left || '').localeCompare(String(right || ''), undefined, { numeric: true });
}

/** @param {EntityConfig} config @param {BrowseItem} item @param {string} graphPanel */
export function renderRegisterInterestDetailPage(config, item, graphPanel) {
  return `
    <div class="browse-detail browse-detail--reader browse-register-detail">
      ${renderDetailActions(config, item)}
      ${renderContributorDetailActions('register-interests', item)}
      ${renderRegisterInterestSummaryPanel(item)}
      ${renderRegisterInterestEntriesPanel(item)}
      ${renderRegisterSourcePanel(item)}
      ${graphPanel}
      ${renderTechnicalPanel('register-interests', item)}
    </div>
  `;
}

/** @param {BrowseItem} item */
function renderRegisterInterestSummaryPanel(item) {
  // The member and their party link to their own records (personSlug is matched at build by
  // name and constituency); the entry used to link only to graph entity pages.
  const member = item['personSlug']
    ? `<a href="#/persons/${encodeURIComponent(item['personSlug'])}" data-browse-link>${escapeHtml(item['memberName'] || '')}</a>`
    : escapeHtml(item['memberName'] || '');
  const parties = normalizeArray(item['parties']).map((party) => partyLinkHtml(party)).join(', ');
  const rows = [
    ['Politician', member],
    ['Body', escapeHtml(item['electedBody'] || '')],
    ['Chamber', escapeHtml(item['chamber'] || '')],
    ['Date', escapeHtml(formatDate(item['date']))],
    ['Constituency', escapeHtml(item['constituency'] || joinList(item['constituencies']))],
    ['Party', parties],
    ['Interests', item['interestCount'] === undefined || item['interestCount'] === null ? '' : formatNumber(item['interestCount'])],
    ['Non-nil', item['nonNilInterestCount'] === undefined || item['nonNilInterestCount'] === null ? '' : formatNumber(item['nonNilInterestCount'])]
  ];
  // Facts only (no sentence made from them): a nil return is its own row.
  if (item['isNone']) rows.push(['Return', 'Nil']);
  return `
    <section class="browse-detail__panel browse-reader-summary browse-register-summary">
      <div class="browse-detail__body">
        <dl class="browse-reader-facts">${rows.filter(([, value]) => value).map(([key, value]) => `<div><dt>${escapeHtml(key)}</dt><dd>${value}</dd></div>`).join('')}</dl>
      </div>
    </section>
  `;
}

/** @param {BrowseItem} item */
function renderRegisterInterestEntriesPanel(item) {
  // Categories that differ only in case are one (Browse review C8).
  const interests = mergeInterestCategories(normalizeArray(item['interests']));
  if (!interests.length) {
    const text = item['interestText'] || item['interestSummary'] || '';
    if (!text) return '';
    return `
      <section class="browse-detail__panel browse-register-interests-panel">
        <h2>Registered Interests</h2>
        <div class="browse-detail__body">
          <article class="browse-interest-entry">
            ${renderInterestText(text)}
          </article>
        </div>
      </section>
    `;
  }
  return `
    <section class="browse-detail__panel browse-register-interests-panel">
      <h2>Registered Interests</h2>
      <div class="browse-detail__body browse-interest-list">
        ${interests.map((interest, index) => renderInterestEntry(interest, index)).join('')}
      </div>
    </section>
  `;
}

/** @param {BrowseItem} interest @param {number} index */
function renderInterestEntry(interest, index) {
  // The entry's sources are listed once, under Sources at the foot of the page: they were the
  // same two links under each of 13 categories (Browse review C8).
  return `
    <article class="browse-interest-entry">
      <header class="browse-interest-entry__header">
        <div>
          <span class="browse-interest-entry__number">${formatNumber(index + 1)}</span>
          <h3>${escapeHtml(repairText(interest['category'] || 'Registered interest'))}</h3>
        </div>
        <span class="browse-interest-entry__status">${interest['isNone'] ? 'Nil' : 'Declared'}</span>
      </header>
      ${renderInterestText(withoutPayerAddresses(interest['interestText'] || interest['interestSummary'] || '', interest['category']))}
    </article>
  `;
}

/** @param {string} text */
function renderInterestText(text) {
  const parsed = parseInterestText(text);
  if (parsed.fields.length >= 2) {
    return `
      ${parsed.leading ? `<p class="browse-interest-entry__text">${escapeHtml(parsed.leading)}</p>` : ''}
      <dl class="browse-interest-facts">
        ${parsed.fields.map(([label, value]) => `
          <div>
            <dt>${escapeHtml(label)}</dt>
            <dd>${escapeHtml(value)}</dd>
          </div>
        `).join('')}
      </dl>
    `;
  }
  return `<p class="browse-interest-entry__text">${escapeHtml(cleanInterestText(text))}</p>`;
}

/** @param {string} text */
function parseInterestText(text) {
  const normalized = cleanInterestText(text);
  const labels = [
    'Summary',
    'Description',
    'Regularity Of Payment',
    'Period For Hours Worked',
    'Payment Type',
    'Monetary Value',
    'Hours Worked',
    'Registration Date',
    'Published Date',
    'Parent interest details',
    'Job Title',
    'Payer Name',
    'Payer Public Address',
    'Location',
    'Property Owner Details',
    'Is Land',
    'Country',
    'Land Use',
    'Miscellaneous Interest Type',
    'Name of donor',
    'Address of donor',
    'Amount of donation',
    'Date received',
    'Date accepted',
    'Destination',
    'Purpose of visit',
    'Who paid',
    'Value'
  ];
  const labelPattern = new RegExp(`(^|\\\\s)(${labels.map(escapeRegExp).join('|')}):\\\\s*`, 'gi');
  const matches = [...normalized.matchAll(labelPattern)];
  if (!matches.length) return { leading: normalized, fields: [] };
  const fields = [];
  const firstIndex = /** @type {RegExpExecArray} */ (matches[0]).index + /** @type {string} */ (/** @type {RegExpExecArray} */ (matches[0])[1]).length;
  const leading = normalized.slice(0, firstIndex).trim();
  for (let i = 0; i < matches.length; i += 1) {
    const match = /** @type {RegExpExecArray} */ (matches[i]);
    const label = canonicalInterestLabel(/** @type {string} */ (match[2]));
    const valueStart = match.index + match[0].length;
    const valueEnd = i + 1 < matches.length ? /** @type {RegExpExecArray} */ (matches[i + 1]).index : normalized.length;
    const value = normalized.slice(valueStart, valueEnd).trim();
    if (value) fields.push([label, value]);
  }
  return { leading, fields };
}

/** @param {string} text */
function cleanInterestText(text) {
  // Entities decoded and the source's broken pound signs and dashes repaired ("\ufffd9,600", Browse
  // review C8), before the text is escaped for the page.
  return repairText(text)
    .replace(/([a-z)])([A-Z][a-z]+ interest details:)/g, '$1 $2')
    .replace(/(\d{4})(Parent interest details:)/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

/** @param {string} label */
function canonicalInterestLabel(label) {
  return String(label || '').replace(/\b(Of|For|And|The|In|Uk)\b/g, (match) => match.toLowerCase() === 'uk' ? 'UK' : match.toLowerCase());
}

/**
 * @param {BrowseItem} item
 */
export function renderRegisterInterestRelated(item) {
  const interestRows = normalizeArray(item['interests']);
  const sourceRows = normalizeArray(item['sourceRefs']);
  return `
    ${renderSimpleTable('Register Interests', ['Category', 'Interest', 'Sources', 'Nil'], interestRows, (row) => [
      escapeHtml(row['category'] || ''),
      escapeHtml(row['interestText'] || ''),
      formatNumber(row['sourceCount'] || normalizeArray(row['sourceRefs']).length),
      row['isNone'] ? 'Yes' : 'No'
    ])}
    ${renderSimpleTable('Register Sources', ['Date', 'Category', 'Kind', 'Source', 'Page'], sourceRows, (row) => [
      formatDate(row['date'] || row['editionDate'] || row['latestDeclaration'] || row['earliestDeclaration']),
      escapeHtml(row['category'] || ''),
      escapeHtml(sourceKindLabel(row['sourceKind'] || '')),
      row['sourceUrl'] ? `<a href="${escapeAttr(row['sourceUrl'])}" target="_blank" rel="noopener noreferrer">${escapeHtml(row['sourceTitle'] || row['sourceUrl'])}</a>` : escapeHtml(row['sourceTitle'] || ''),
      escapeHtml([row['sourcePageStart'], row['sourcePageEnd'] && row['sourcePageEnd'] !== row['sourcePageStart'] ? row['sourcePageEnd'] : null].filter(Boolean).join('-'))
    ])}
  `;
}
