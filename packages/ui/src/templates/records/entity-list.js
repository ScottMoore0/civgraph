/**
 * The entity types' list pages, /browse/<type>/ (constituencies, bodies, publishers, places): a
 * server-rendered table of one page of browse_entities rows, 50 a page (?page=N), with a pager and
 * a link to Browse's search for the type. And the fact line a record of these types is described
 * by in its head ("Constituency · Dáil Éireann · 1923–2024 · 3–5 seats · 27 contests"): facts
 * joined by " · ", never a sentence (the owner's rule). Pure: the words are keyed in the Browse
 * strings for translation.
 */
import { attrs, html, toHtmlString } from '@civgraph/core/html.js';
import { numberText, yearSpan } from '@civgraph/core/format.js';
import { SITE } from '@civgraph/config';
import { breadcrumbJsonLd, dataTable, link, recordHeader } from '../components/index.js';
import { page, sectionNav } from '../shell.js';
import { pageType, recordPagePath } from '../../page-types.mjs';
import { seatRange } from './constituency.js';
import { publisherJurisdiction } from './publisher.js';

/**
 * @typedef {import('@civgraph/core/html.js').Interpolation} Interpolation
 * @typedef {{ slug: string, title: string, yearFrom: number | null, yearTo: number | null, card: Record<string, unknown> }} EntityListItem
 * @typedef {{ page: number, pages: number, from: number, to: number, total: number, previous: number | null, next: number | null }} PagerState
 */

/**
 * Facts joined by " · ", the empty ones left out.
 * @param {readonly unknown[]} parts
 * @returns {string}
 */
export function factLine(parts) {
  return parts.map((p) => String(p ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · ');
}

/**
 * "27 contests", "1 contest", or '' for none.
 * @param {unknown} n
 * @param {string} one
 * @param {string} many
 * @returns {string}
 */
export function counted(n, one, many) {
  const value = Number(n);
  if (!Number.isFinite(value) || value <= 0) return '';
  return `${numberText(value)} ${value === 1 ? one : many}`;
}

/** @param {unknown} v */
const text = (v) => (typeof v === 'string' ? v : '');
/** @param {unknown} v */
const year = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * A constituency's, body's, publisher's or place's facts, from its card (a list row) or its detail
 * (the page record), whichever is given: the parts of its fact line, without the type's name.
 * @param {string} type
 * @param {Record<string, unknown>} record
 * @returns {string[]}
 */
export function entityFacts(type, record) {
  const years = yearSpan(year(record['firstYear']) ?? year(record['yearFrom']), year(record['lastYear']) ?? year(record['yearTo']));
  if (type === 'constituencies') {
    const body = record['body'];
    const bodyName = typeof body === 'string' ? body : text(/** @type {{ name?: unknown } | null} */ (body)?.name);
    const seats = seatRange(/** @type {{ min?: number, max?: number } | null} */ (record['seats'] ?? null));
    return [bodyName, years, seats ? `${seats} ${seats === '1' ? 'seat' : 'seats'}` : '', counted(record['contestCount'], 'contest', 'contests')];
  }
  if (type === 'bodies') {
    return [text(record['jurisdiction']), years, counted(record['electionCount'], 'election', 'elections'), counted(record['constituencyCount'], 'constituency', 'constituencies')];
  }
  if (type === 'publishers') {
    const short = text(record['short']);
    return [short && short !== text(record['title']) ? short : '', publisherJurisdiction(text(record['jurisdiction'])), counted(record['sourceCount'], 'source', 'sources'), counted(record['mapCount'], 'map', 'maps')];
  }
  if (type === 'places') return [text(record['kind']), text(record['mapTitle'])];
  return [years];
}

/**
 * A record's head description: its type and its facts.
 * @param {string} type
 * @param {Record<string, unknown>} record
 * @returns {string}
 */
export function entityFactLine(type, record) {
  return factLine([pageType(type)?.singular || '', ...entityFacts(type, record)]);
}

/**
 * Where a list page is in its list: a page past the end has from > to and no next.
 * @param {number} total
 * @param {number} pageNumber  from 1
 * @param {number} perPage
 * @returns {PagerState}
 */
export function pagerState(total, pageNumber, perPage) {
  const count = Math.max(0, Math.floor(Number(total) || 0));
  const size = Math.max(1, Math.floor(Number(perPage) || 1));
  const pages = Math.max(1, Math.ceil(count / size));
  const at = Number.isInteger(pageNumber) && pageNumber > 0 ? pageNumber : 1;
  return {
    page: at,
    pages,
    total: count,
    from: count && at <= pages ? (at - 1) * size + 1 : 0,
    to: at <= pages ? Math.min(count, at * size) : 0,
    previous: at > 1 ? Math.min(at - 1, pages) : null,
    next: at < pages ? at + 1 : null,
  };
}

/**
 * The page number a list URL asks for (?page=N): 1 when absent, null when it is not a whole
 * number from 1 (the caller answers 404).
 * @param {string | null | undefined} value
 * @returns {number | null}
 */
export function listPageNumber(value) {
  if (value === null || value === undefined || value === '') return 1;
  return /^[1-9]\d{0,6}$/.test(value) ? Number(value) : null;
}

/**
 * A list page's own address: /browse/<type>/, with ?page=N after the first.
 * @param {string} type
 * @param {number} pageNumber
 * @returns {string}
 */
export function listPagePath(type, pageNumber) {
  return `/browse/${type}/${pageNumber > 1 ? `?page=${pageNumber}` : ''}`;
}

/**
 * Each type's list columns after the title, and a row's cells for them.
 * @type {Record<string, { columns: { label: string, num?: boolean }[], cells: (item: EntityListItem) => Interpolation[] }>}
 */
const LIST_COLUMNS = {
  constituencies: {
    columns: [{ label: 'Body' }, { label: 'In use' }, { label: 'Contests', num: true }],
    cells: (item) => {
      const slug = text(item.card['bodySlug']);
      const name = text(item.card['body']);
      return [slug ? link(recordPagePath('bodies', slug), name || slug) : name, yearSpan(item.yearFrom, item.yearTo), numberText(/** @type {number | undefined} */ (item.card['contestCount']))];
    },
  },
  bodies: {
    columns: [{ label: 'Jurisdiction' }, { label: 'Years' }, { label: 'Elections', num: true }, { label: 'Constituencies', num: true }],
    cells: (item) => [text(item.card['jurisdiction']), yearSpan(item.yearFrom, item.yearTo), numberText(/** @type {number | undefined} */ (item.card['electionCount'])), numberText(/** @type {number | undefined} */ (item.card['constituencyCount']))],
  },
  publishers: {
    columns: [{ label: 'Short name' }, { label: 'Jurisdiction' }, { label: 'Sources', num: true }, { label: 'Maps', num: true }],
    cells: (item) => {
      const short = text(item.card['short']);
      return [short && short !== item.title ? short : '', publisherJurisdiction(text(item.card['jurisdiction'])), numberText(/** @type {number | undefined} */ (item.card['sourceCount'])), numberText(/** @type {number | undefined} */ (item.card['mapCount']))];
    },
  },
  places: {
    columns: [{ label: 'Kind' }, { label: 'Map' }],
    cells: (item) => {
      const map = text(item.card['mapSlug']);
      return [text(item.card['kind']), map ? link(recordPagePath('maps', map), map) : ''];
    },
  },
};

/**
 * The pager: "51–100 of 31,240" and the previous and next pages' links.
 * @param {string} type
 * @param {PagerState} state
 * @param {(pageNumber: number) => string} [pathOf]  a page's address, for a list other than a type's (a person's results)
 */
export function listPager(type, state, pathOf = (n) => listPagePath(type, n)) {
  if (state.pages <= 1) return '';
  const status = state.from ? `${numberText(state.from)}–${numberText(state.to)} of ${numberText(state.total)}` : `${numberText(state.total)} in all`;
  return html`<nav class="cg-pager" aria-label="Pages"><p class="cg-pager__status">${status}</p><p class="cg-pager__links">${state.previous ? html`<a${attrs({ href: pathOf(state.previous), rel: 'prev' })}>Previous</a>` : ''} ${state.next ? html`<a${attrs({ href: pathOf(state.next), rel: 'next' })}>Next</a>` : ''}</p></nav>`;
}

/**
 * The whole list page as a string.
 * @param {{ type: string, items: readonly EntityListItem[], total: number, page: number, perPage: number }} list
 * @returns {string}
 */
export function renderEntityListPage({ type, items, total, page: pageNumber, perPage }) {
  const config = pageType(type);
  const crumb = config?.crumb || type;
  const state = pagerState(total, pageNumber, perPage);
  const path = listPagePath(type, state.page);
  const canonical = new URL(path, SITE.origin).href;
  const crumbItems = [{ href: '/browse/', label: 'Browse' }, { label: crumb }];
  const extra = LIST_COLUMNS[type] || { columns: [], cells: () => [] };
  const table = dataTable({
    label: crumb,
    cards: true,
    columns: [{ label: config?.singular || 'Record', rowHeader: true }, ...extra.columns],
    rows: items.map((item) => [link(recordPagePath(type, item.slug), item.title), ...extra.cells(item)]),
  });
  const search = `/browse/#/search?type=${encodeURIComponent(type)}`;
  const body = html`${sectionNav({ items: crumbItems })}<article class="cg-record">${recordHeader({
    kicker: 'Browse',
    title: crumb,
    actions: [{ href: search, label: 'Search' }],
  })}<p class="cg-muted">${counted(state.total, 'record', 'records')}</p>${table}${listPager(type, state)}</article>`;
  return toHtmlString(page({
    title: `${crumb}${state.page > 1 ? ` – ${numberText(state.page)}` : ''} – Civgraph`,
    description: factLine([crumb, counted(state.total, 'record', 'records')]),
    canonical,
    section: 'browse',
    jsonLd: [
      { '@context': 'https://schema.org', '@type': 'CollectionPage', name: crumb, url: canonical },
      breadcrumbJsonLd(crumbItems, SITE.origin),
    ],
    body,
  }));
}
