/**
 * The HTML of Browse's server-paged lists, its search page and its typeahead (Browse review phase
 * 1, 28 Nov 2026), from their answers: pure string builders over the site's components (cg-table,
 * cg-pager, cg-tabs, cg-segmented, cg-search's listbox) and the catalogue's Where names. browse.js
 * puts them on the page and wires their controls; the browse-list-view unit test holds them.
 */
import { escapeHtml } from '../pkg/core/src/html.js';
import { filterPanelHtml } from './filter-panel.js';
import { electionKindLabels } from '../pkg/registries/src/browser/election-type-names.mjs';
import { jurisdictions } from '../pkg/registries/src/browser/jurisdiction-names.mjs';
import { LIST_VIEWS, PAGE_SIZES, activeFilterCount, defaultDir, listAddressParams, pageStatus, searchKindValue } from './list-view.js';

/** @typedef {import('./list-view.js').ListAddress} ListAddress */
/** @typedef {import('./browse-api.js').ListAnswer} ListAnswer */
/** @typedef {import('./browse-api.js').FoundRecord} FoundRecord */
/** How numbers and dates are written (browse.js's formatNumber and formatDate). @typedef {{ number: (n: unknown) => string, date: (d: unknown) => string }} Formats */

/** @param {unknown} value */
const attr = (value) => escapeHtml(String(value ?? '')).replace(/"/g, '&quot;');

/** The jurisdictions' short names, as the catalogue's Where buttons have them (data/registries/jurisdictions.json). @type {Readonly<Record<string, { short: string, electionShort: string }>>} */
export const SCOPES = Object.freeze(Object.fromEntries(jurisdictions.map((j) => [j.name, { short: j.filter, electionShort: j.electionFilter }])));

/** What a list's entry kinds are called (the Show filter). @type {Readonly<Record<string, string>>} */
const ENTRY_LABELS = Object.freeze({ election: 'Elections only', result: 'Constituency and overall results only', map: 'Maps', statistic: 'Census statistics' });

/**
 * An option's words: a kind of election as the election-types registry names it, an entry kind,
 * a jurisdiction's short name, or the value's own label.
 * @param {string} type @param {string} param @param {{ value: string, label: string }} option
 */
export function optionLabel(type, param, option) {
  if (param === 'kind' && type === 'elections') return electionKindLabels[option.value] || (option.value === 'referendum' ? 'Referendums' : option.value === 'other' ? 'Other' : option.label);
  if (param === 'show') return ENTRY_LABELS[option.value] || option.label;
  if (param === 'scope') return (type === 'elections' ? SCOPES[option.value]?.electionShort : SCOPES[option.value]?.short) || option.label;
  return option.label || option.value;
}

/**
 * The address of a list in a given state (a filter link, a page link).
 * @param {string} type @param {ListAddress} address
 */
export function listHref(type, address) {
  const query = listAddressParams(type, address).toString();
  return `#/${type}${query ? `?${query}` : ''}`;
}

/**
 * The filter bar: Where as the catalogue's buttons, the other filters as selects whose options
 * carry their counts under the other filters, the years, and how many entries the list holds.
 * @param {string} type @param {ListAddress} address @param {ListAnswer} answer @param {Formats} fmt
 * @param {boolean} [open]  whether a phone shows the filters (filter-panel.js)
 */
export function listControlsHtml(type, address, answer, fmt, open = false) {
  const view = LIST_VIEWS[type];
  if (!view) return '';
  const facets = answer.facets || {};
  const parts = view.filters.map((filter) => {
    const options = facets[filter.param] || [];
    const current = address.filters[filter.param] || filter.fallback || '';
    if (filter.control === 'chips') {
      const total = options.reduce((sum, o) => sum + o.count, 0);
      const chip = (/** @type {string} */ value, /** @type {string} */ label, /** @type {number} */ count) => {
        const next = { ...address, filters: { ...address.filters }, page: 1 };
        if (value) next.filters[filter.param] = value; else delete next.filters[filter.param];
        return `<a href="${attr(listHref(type, next))}" data-list-link${current === value ? ' aria-current="true"' : ''}><span>${escapeHtml(label)}</span> <small>${escapeHtml(fmt.number(count))}</small></a>`;
      };
      const ordered = Object.keys(SCOPES).map((name) => options.find((o) => o.value === name)).filter((o) => o !== undefined);
      return `<div class="browse-filter browse-filter--chips"><span id="list-${attr(filter.param)}-label">${escapeHtml(filter.label)}</span>
        <nav class="cg-segmented" aria-labelledby="list-${attr(filter.param)}-label">${chip('', 'All', total)}${ordered.map((o) => chip(o.value, optionLabel(type, filter.param, o), o.count)).join('')}</nav></div>`;
    }
    if (options.length < 2 && !address.filters[filter.param]) return '';
    const all = filter.all ? `<option value="${attr(filter.all)}"${current === filter.all ? ' selected' : ''}>${escapeHtml(filter.allLabel || 'All')}</option>` : `<option value="">All</option>`;
    const known = options.some((o) => o.value === current);
    return `<label class="browse-filter"><span>${escapeHtml(filter.label)}</span>
      <select data-list-param="${attr(filter.param)}" aria-label="${attr(filter.label)}">${all}
        ${!known && current && current !== filter.all ? `<option value="${attr(current)}" selected>${escapeHtml(current)} (0)</option>` : ''}
        ${options.map((o) => `<option value="${attr(o.value)}"${o.value === current ? ' selected' : ''}>${escapeHtml(optionLabel(type, filter.param, o))} (${escapeHtml(fmt.number(o.count))})</option>`).join('')}
      </select></label>`;
  }).join('');
  const years = answer.years || { min: null, max: null };
  const yearBox = (/** @type {'from' | 'to'} */ end, /** @type {number | null} */ value, /** @type {string} */ label) =>
    `<input type="number" inputmode="numeric" class="browse-years__box" data-list-year="${end}" min="${attr(years.min ?? '')}" max="${attr(years.max ?? '')}" step="1" value="${attr(value ?? '')}" placeholder="${attr(end === 'from' ? years.min ?? '' : years.max ?? '')}" aria-label="${attr(label)}">`;
  const active = activeFilterCount(type, address);
  /** @type {Array<{ label: string, value: string, removeAttr: string }>} */
  const tokens = [];
  if (address.q) tokens.push({ label: 'Search', value: address.q, removeAttr: 'data-list-token-remove="q"' });
  for (const filter of view.filters) {
    const val = address.filters[filter.param];
    if (!val || (filter.fallback && val === filter.fallback)) continue;
    const match = (facets[filter.param] || []).find((o) => o.value === val);
    const display = match ? optionLabel(type, filter.param, match) : val;
    tokens.push({ label: filter.label, value: display, removeAttr: `data-list-token-remove="filter:${attr(filter.param)}"` });
  }
  if (address.from !== null) tokens.push({ label: 'From', value: String(address.from), removeAttr: 'data-list-token-remove="from"' });
  if (address.to !== null) tokens.push({ label: 'To', value: String(address.to), removeAttr: 'data-list-token-remove="to"' });

  return filterPanelHtml({
    label: `Filter the ${view.noun[1]}`,
    fields: `${parts}
        <div class="browse-filter browse-years" role="group" aria-labelledby="list-years-label"><span id="list-years-label">Years</span>
          <span class="browse-years__boxes">${yearBox('from', address.from, 'Earliest year')}<span aria-hidden="true">–</span>${yearBox('to', address.to, 'Latest year')}</span></div>`,
    status: `${fmt.number(answer.total)} ${view.noun[answer.total === 1 ? 0 : 1]}${address.q ? ` matching “${address.q}”` : ''}`,
    active: active - (address.q ? 1 : 0),
    clear: active ? 'data-list-clear' : '',
    open,
    tokens,
  });
}

/**
 * One row's cells, by column.
 * @param {string} type @param {string} key @param {Record<string, import('./browse-api.js').Json>} row @param {Formats} fmt
 */
function cellHtml(type, key, row, fmt) {
  const scope = SCOPES[String(row['scope'] || '')];
  switch (key) {
    case 'date': return escapeHtml(fmt.date(row['date']));
    case 'title': return `<a href="#/${attr(type)}/${attr(encodeURIComponent(String(row['slug'])))}" data-browse-link>${escapeHtml(row['title'] || row['slug'])}</a>${row['election'] ? `<span class="browse-list-sub">${escapeHtml(row['entry'] === 'overall' ? 'Overall result' : row['entry'] === 'regional-list' ? 'Regional list result' : 'Constituency result')}</span>` : ''}${row['statistic'] ? '<span class="browse-list-sub">Census statistic</span>' : ''}`;
    case 'body': return escapeHtml(row['body'] || '');
    case 'scope': return scope ? `<span title="${attr(row['scope'])}">${escapeHtml(type === 'elections' ? scope.electionShort : scope.short)}</span>` : '';
    case 'size': return row['constituencies'] ? escapeHtml(fmt.number(row['constituencies'])) : '';
    case 'years': return Array.isArray(row['years']) ? escapeHtml(row['years'][0] === row['years'][1] ? String(row['years'][0]) : `${row['years'][0]}–${row['years'][1]}`) : '';
    case 'category': return escapeHtml(row['category'] || '');
    case 'provider': return escapeHtml((Array.isArray(row['provider']) ? row['provider'] : []).join(', '));
    case 'map': return /^\/(maps|test2)\//.test(String(row['interactiveUrl'] || '')) ? `<a href="${attr(row['interactiveUrl'])}" aria-label="${attr(`Open ${row['title'] || ''} on the map`)}">Open map</a>` : '';
    default: return '';
  }
}

/**
 * The table: sortable column headers (buttons, with aria-sort on the sorted one) and a row an entry.
 * Below 600px each row is two or three lines led by its title (table.css cg-table--cards).
 * @param {string} type @param {ListAddress} address @param {ListAnswer} answer @param {Formats} fmt
 */
export function listTableHtml(type, address, answer, fmt) {
  const view = LIST_VIEWS[type];
  if (!view) return '';
  if (!answer.items.length) {
    const active = activeFilterCount(type, address);
    return `<div class="cg-empty-state browse-empty"><span class="cg-empty-state__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.3-4.3"></path></svg></span><h2 class="cg-empty-state__title">No ${escapeHtml(view.noun[1])} match these filters.</h2><p class="cg-empty-state__reason">Try removing a filter or widening the year range.</p>${active ? '<div class="cg-empty-state__actions"><button type="button" class="cg-button cg-button--primary" data-list-clear>Reset filters</button></div>' : ''}</div>`;
  }
  const head = view.columns.map((column) => {
    const sorted = column.sort && address.sort === column.sort;
    const dir = sorted ? (address.dir || defaultDir(column.sort || '')) : null;
    const aria = sorted ? ` aria-sort="${dir === 'asc' ? 'ascending' : 'descending'}"` : '';
    const cls = column.numeric ? ' class="cg-num"' : '';
    if (!column.sort) return `<th scope="col"${cls}>${escapeHtml(column.label)}</th>`;
    const arrow = sorted ? (dir === 'asc' ? '▲' : '▼') : '↕';
    return `<th scope="col"${cls}${aria}><button type="button" class="browse-sort" data-list-sort-col="${attr(column.sort)}">${escapeHtml(column.label)} <span aria-hidden="true">${arrow}</span></button></th>`;
  }).join('');
  const body = answer.items.map((row) => `<tr>${view.columns.map((column) => `<td data-label="${attr(column.label)}"${column.numeric ? ' class="cg-num"' : column.key === 'title' ? ' class="browse-list-title cg-cell--lead"' : ''}>${cellHtml(type, column.key, row, fmt)}</td>`).join('')}</tr>`).join('');
  return `
    <div class="cg-table-wrap browse-list-table" tabindex="0" role="region" aria-label="${attr(view.noun[1])}">
      <table class="cg-table cg-table--cards cg-table--compact">
        <caption class="visually-hidden">${escapeHtml(pageStatus(address.page, address.size, answer.total, view.noun, (n) => fmt.number(n)))}</caption>
        <thead><tr>${head}</tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>`;
}

/**
 * The pager: where the page is in the list, the previous and next pages, rows a page, and the
 * list as CSV.
 * @param {string} type @param {ListAddress} address @param {ListAnswer} answer @param {Formats} fmt @param {string} csvHref
 */
export function listPagerHtml(type, address, answer, fmt, csvHref) {
  const view = LIST_VIEWS[type];
  if (!view) return '';
  const pages = Math.max(1, Math.ceil(answer.total / address.size));
  const link = (/** @type {number} */ page, /** @type {string} */ rel, /** @type {string} */ text) => `<a href="${attr(listHref(type, { ...address, page }))}" rel="${rel}" data-list-link>${escapeHtml(text)}</a>`;
  return `
    <nav class="cg-pager browse-list-pager" aria-label="${attr(`Pages of ${view.noun[1]}`)}">
      <p class="cg-pager__status" role="status">${escapeHtml(pageStatus(address.page, address.size, answer.total, view.noun, (n) => fmt.number(n)))}${pages > 1 ? ` <span class="browse-muted">(page ${escapeHtml(fmt.number(address.page))} of ${escapeHtml(fmt.number(pages))})</span>` : ''}</p>
      <p class="cg-pager__links">
        ${address.page > 1 ? link(1, 'first', 'First') : ''}
        ${address.page > 1 ? link(address.page - 1, 'prev', 'Previous') : ''}
        ${address.page < pages ? link(address.page + 1, 'next', 'Next') : ''}
        ${address.page < pages ? link(pages, 'last', 'Last') : ''}
      </p>
      <label class="browse-filter browse-list-size"><span>Rows</span><select data-list-size aria-label="Rows a page">${PAGE_SIZES.map((n) => `<option value="${n}"${n === address.size ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      ${answer.total ? `<a class="browse-btn" href="${attr(csvHref)}" download>Download this list (CSV)</a>` : ''}
    </nav>`;
}

/**
 * The search page's tabs: all types, each type that has matches, and PRONI's archive catalogue
 * (its own search; its count is not known before it is opened).
 * @param {string} q @param {string} current @param {Record<string, number>} counts
 * @param {{ type: string, label: string }[]} types  every type in the site's order
 * @param {Formats} fmt @param {(search: import('./list-view.js').SearchAddress) => string} route
 * @param {string} [section]  the catalogue section the search is limited to, which the tabs keep
 */
export function searchTabsHtml(q, current, counts, types, fmt, route, section = '') {
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const tab = (/** @type {string} */ type, /** @type {string} */ label, /** @type {number | null} */ n) =>
    `<li><a class="cg-tabs__tab" href="${attr(route({ q, type, section, page: 1 }))}" data-browse-link${current === type ? ' aria-current="true"' : ''}>${escapeHtml(label)}${n === null ? '' : ` <small>${escapeHtml(fmt.number(n))}</small>`}</a></li>`;
  return `<ul class="cg-tabs__list browse-search-tabs" aria-label="Kinds of record">${tab('', 'All', total)}${types
    .filter((t) => t.type === 'proni' || counts[t.type] || current === t.type)
    .map((t) => tab(t.type, t.label, t.type === 'proni' ? null : counts[t.type] || 0)).join('')}</ul>`;
}

/**
 * The options of the search box's Kind select: every type of record in the site's order, with the
 * kinds of source (Books, Tables, Sources) indented under theirs.
 * @param {{ type: string, label: string }[]} types @param {readonly (readonly [string, string])[]} sourceKinds  [id, name]
 */
export function searchKindOptions(types, sourceKinds) {
  const option = (/** @type {string} */ value, /** @type {string} */ label, indent = '') => `<option value="${attr(value)}">${indent}${escapeHtml(label)}</option>`;
  return `${option('', 'All')}${types.map(({ type, label }) => option(type, label) + (type === 'sources' ? sourceKinds.map(([kind, name]) => option(searchKindValue({ type, kind }), name, '\u00a0\u00a0')).join('') : '')).join('')}`;
}

/**
 * A register entry's title as the site writes it: "Gerry Adams – Assembly – 29 Nov 2010", not
 * "Gerry Adams - Assembly - 2010-11-29".
 * @param {unknown} label @param {Formats} fmt
 */
function registerLabel(label, fmt) {
  return String(label).replace(/ - (\d{4}-\d{2}-\d{2})$/, (_m, d) => ` – ${fmt.date(d)}`).replace(/ - /g, ' – ');
}

/**
 * One found record: its kind, its label linked to its page, and its facts.
 * @param {FoundRecord} item @param {string} kind @param {Formats} fmt
 */
export function foundRecordHtml(item, kind, fmt) {
  const years = item.yearFrom && item.yearTo && item.yearFrom !== item.yearTo ? `${item.yearFrom}–${item.yearTo}` : String(item.yearFrom || item.yearTo || '');
  const label = item.type === 'register-interests' ? registerLabel(item.label, fmt) : item.label;
  const facts = [item.detail, item.type === 'register-interests' ? '' : years].filter(Boolean).join(' · ');
  return `<li class="browse-result"><span class="browse-result__kind">${escapeHtml(kind)}</span>
    <a class="browse-result__label" href="#/${attr(item.type)}/${attr(encodeURIComponent(item.slug))}" data-browse-link>${escapeHtml(label)}</a>
    ${facts ? `<span class="browse-result__facts">${escapeHtml(facts)}</span>` : ''}</li>`;
}

/**
 * The typeahead's options, grouped by kind, then one to search for the words on the search page.
 * Each option is a link the keyboard moves through (aria-activedescendant on the box).
 * @param {string} q @param {{ type: string, items: FoundRecord[] }[]} groups
 * @param {(type: string) => string} kindOf @param {Formats} fmt @param {string} searchHref
 */
export function suggestionsHtml(q, groups, kindOf, fmt, searchHref) {
  let index = 0;
  const option = (/** @type {string} */ href, /** @type {string} */ inner) => `<li role="option" id="browseSuggest-${index++}" aria-selected="false" data-suggest-href="${attr(href)}">${inner}</li>`;
  const rows = groups.map((group) => `<li role="presentation" class="browse-suggest__group">${escapeHtml(kindOf(group.type))}</li>${group.items.map((item) => option(`#/${item.type}/${encodeURIComponent(item.slug)}`,
    `<span class="browse-suggest__label">${escapeHtml(item.type === 'register-interests' ? registerLabel(item.label, fmt) : item.label)}</span>${item.detail || item.yearFrom ? `<small>${escapeHtml([item.detail, item.yearFrom && item.yearTo && item.yearFrom !== item.yearTo ? `${item.yearFrom}–${item.yearTo}` : item.yearFrom].filter(Boolean).join(' · '))}</small>` : ''}`)).join('')}`).join('');
  return `${rows}${option(searchHref, `<span class="browse-suggest__label">Search for “${escapeHtml(q)}”</span><small>${escapeHtml(groups.length ? 'all matches, by kind' : 'no quick matches')}</small>`)}`;
}
