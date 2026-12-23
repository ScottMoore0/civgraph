/**
 * The catalogue's sections in Browse (Phelim Birch's requests; owner approval, 23 Dec 2026): the
 * headings the Books / Tables / Sources list is grouped by, and the Section filter of the search
 * page. Every name, order and count comes from /_api/find?view=sections, which the records build
 * writes from the catalogue itself, so nothing here names a section. Pure, so the
 * browse-sections-view unit test holds it; server-list.js, lists.js and search.js draw with it.
 */
import { escapeHtml } from '../pkg/core/src/html.js';

/** @typedef {import('./browse-api.js').BrowseSection} BrowseSection */
/** @typedef {import('./browse-api.js').SectionsAnswer} SectionsAnswer */
/** The sources list's filters by key ('' or absent: not set). @typedef {Record<string, string>} SourceFilters */

/** @param {unknown} value */
const attr = (value) => escapeHtml(String(value ?? '')).replace(/"/g, '&quot;');

/** The types of record a section holds; a search of any other type has no sections. */
const SECTION_TYPES = new Set(['', 'maps', 'elections', 'sources']);
/** Whether a search of this type ('' for every type) can be narrowed to a section. @param {string} type */
export const searchHasSections = (type) => SECTION_TYPES.has(type);

/** How many records of a type (every type for '') a section holds. @param {BrowseSection} section @param {string} type */
export const sectionCount = (section, type) => (type ? section.counts[type] || 0 : Object.values(section.counts).reduce((sum, n) => sum + n, 0));

/**
 * A section or heading by its path, or null when the catalogue has none of that name.
 * @param {BrowseSection[]} sections @param {string} path @returns {BrowseSection | null}
 */
export function findSection(sections, path) {
  for (const section of sections) {
    if (section.path === path) return section;
    if (path.startsWith(`${section.path}/`)) return findSection(section.headings, path);
  }
  return null;
}

/**
 * A heading's name with the names it is under ("Statistics › Census › Housing"): two headings may
 * share a name. '' for a section itself, whose button says it, and for a path the catalogue lacks.
 * @param {BrowseSection[]} sections @param {string} path
 */
export function headingTrail(sections, path) {
  const ids = path.split('/');
  const names = ids.map((_id, i) => findSection(sections, ids.slice(0, i + 1).join('/'))?.name);
  return ids.length > 1 && names.every(Boolean) ? names.join(' › ') : '';
}

/**
 * The filters an old ?f.category= address opens with: the section and the kind that took the place
 * of that category, where the records build found them; the filters as they are otherwise (the old
 * category still filters the list then).
 * @param {SourceFilters} filters @param {SectionsAnswer['categories']} categories @returns {SourceFilters}
 */
export function withoutOldCategory(filters, categories) {
  const to = filters['category'] && !filters['section'] && !filters['kind'] ? categories[filters['category']] : undefined;
  return to ? { ...filters, category: '', section: to.section, kind: to.kind } : filters;
}

/** The sources list's address with some filters changed. @param {SourceFilters} filters @param {SourceFilters} [change] */
export function sourcesHref(filters, change = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...filters, ...change })) if (value) params.set(`f.${key}`, value);
  const query = params.toString();
  return `#/sources${query ? `?${query}` : ''}`;
}

/**
 * The options of a select for the headings under some sections, each with its count where that is
 * the count of what it would list; a heading of a heading is indented under it.
 * @param {BrowseSection[]} sections @param {string} type @param {string} current @param {((n: unknown) => string) | null} number @param {number} [depth]
 * @returns {string}
 */
function headingOptions(sections, type, current, number, depth = 0) {
  return sections.filter((s) => sectionCount(s, type)).map((s) => `<option value="${attr(s.path)}"${s.path === current ? ' selected' : ''}>${'\u00a0\u00a0'.repeat(depth)}${escapeHtml(s.name)}${number ? ` (${escapeHtml(number(sectionCount(s, type)))})` : ''}</option>${headingOptions(s.headings, type, current, number, depth + 1)}`).join('');
}

/**
 * The search page's Section filter: one select, a group of options a section, for the types the
 * section filter is for. '' when there is nothing to choose.
 * @param {SectionsAnswer | null} answer @param {string} type @param {string} current
 */
export function searchSectionHtml(answer, type, current) {
  const sections = searchHasSections(type) ? (answer?.sections || []).filter((s) => sectionCount(s, type)) : [];
  if (!sections.length) return '';
  const groups = sections.map((s) => `<optgroup label="${attr(s.name)}">${headingOptions([s], type, current, null)}</optgroup>`).join('');
  return `<div class="browse-controls browse-search-section"><label class="browse-filter"><span>Section</span>
      <select data-search-section aria-label="Section"><option value="">All</option>${groups}</select></label></div>`;
}

/**
 * The sources list's own controls: its sections as buttons, the headings of the chosen one as a
 * select, and the kinds (Books, Tables, Sources). The counts are of whole sections, so they are left
 * out while another filter or a search narrows the list.
 * @param {SectionsAnswer | null} answer @param {SourceFilters} filters @param {(n: unknown) => string} format @param {string} [query]
 */
export function sourceSectionControls(answer, filters, format, query = '') {
  const sections = (answer?.sections || []).filter((s) => sectionCount(s, 'sources'));
  if (!answer || !sections.length) return '';
  const current = filters['section'] || '';
  const number = query || Object.entries(filters).some(([key, value]) => value && key !== 'section') ? null : format;
  const total = sections.reduce((sum, s) => sum + sectionCount(s, 'sources'), 0);
  const chip = (/** @type {string} */ path, /** @type {string} */ name, /** @type {number} */ count) => {
    const on = path ? current === path || current.startsWith(`${path}/`) : !current;
    return `<a href="${attr(sourcesHref(filters, { section: path }))}" data-source-section="${attr(path)}"${on ? ' aria-current="true"' : ''}><span>${escapeHtml(name)}</span>${number ? ` <small>${escapeHtml(number(count))}</small>` : ''}</a>`;
  };
  const chosen = sections.find((s) => current === s.path || current.startsWith(`${s.path}/`));
  const headings = chosen?.headings.some((h) => sectionCount(h, 'sources')) ? `
      <label class="browse-filter"><span>Category</span>
        <select data-source-filter="section" aria-label="Category"><option value="${attr(chosen.path)}">All</option>${headingOptions(chosen.headings, 'sources', current, number)}</select></label>` : '';
  return `<div class="browse-filter browse-filter--chips"><span id="sources-section-label">Section</span>
        <nav class="cg-segmented" aria-labelledby="sources-section-label">${chip('', 'All', total)}${sections.map((s) => chip(s.path, s.name, sectionCount(s, 'sources'))).join('')}</nav></div>${headings}
      <label class="browse-filter"><span>Type</span>
        <select data-source-filter="kind" aria-label="Type"><option value="">All</option>${answer.kinds.map((k) => `<option value="${attr(k.id)}"${k.id === filters['kind'] ? ' selected' : ''}>${escapeHtml(k.name)}</option>`).join('')}</select></label>`;
}

/**
 * The whole list's contents: each section with its headings and their counts, over the records.
 * @param {SectionsAnswer | null} answer @param {(n: unknown) => string} number
 */
export function sourceDirectoryHtml(answer, number) {
  const link = (/** @type {BrowseSection} */ s) => `<a href="${attr(sourcesHref({}, { section: s.path }))}" data-source-section="${attr(s.path)}"><span>${escapeHtml(s.name)}</span> <span class="browse-count">${escapeHtml(number(sectionCount(s, 'sources')))}</span></a>`;
  const held = (/** @type {BrowseSection[]} */ list) => list.filter((s) => sectionCount(s, 'sources'));
  const items = (/** @type {BrowseSection[]} */ list) => `<ul>${held(list).map((s) => `<li>${link(s)}</li>`).join('')}</ul>`;
  const blocks = held(answer?.sections || []).map((s) => {
    const headings = held(s.headings);
    // A section whose headings have headings (Statistics: Census, Other) has a row for each.
    const rows = headings.some((h) => held(h.headings).length)
      ? headings.map((h) => `<div class="browse-sections__row"><h3>${link(h)}</h3>${items(h.headings)}</div>`).join('')
      : headings.length ? items(headings) : '';
    return `<section class="browse-sections__block"><h2>${link(s)}</h2>${rows}</section>`;
  });
  return blocks.length ? `<div class="browse-sections">${blocks.join('')}</div>` : '';
}
