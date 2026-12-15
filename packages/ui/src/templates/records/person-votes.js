/**
 * A person's votes in the chamber, page by page: /browse/persons/<slug>/votes (?chamber=&year=&page=N),
 * rendered on the server (w33-division-votes, owner-approved 29 Nov 2026). It replaces the person
 * page's old "All votes" link, which opened the votes answer's raw JSON.
 *
 * Every division the person voted in, newest first, 50 a page: the date, the chamber, the division
 * (its title as recorded, linked to the division's page, with the question put where the record gives
 * more than a lead-in), the member's vote in the chamber's own words (Tá, Níl, Staon in the Dáil and
 * the Seanad; Aye, No elsewhere; tellers marked), the result as recorded with the totals, and the
 * source (linked to the official record where there is one). Filters by chamber and by year are links,
 * so nothing needs JavaScript. Under the table, each chamber's source with its licence and the
 * attribution statement the licence asks for, and the records' own notes on coverage.
 *
 * The unfiltered pages are canonical and indexed as other Browse pages; a filtered page is its own
 * canonical but not indexed (each is a slice of the unfiltered list).
 */
import { html, toHtmlString } from '@civgraph/core/html.js';
import { dateText, numberText } from '@civgraph/core/format.js';
import { divisionQuestionText, divisionTotals, divisionVoteText } from '@civgraph/core/division-votes.mjs';
import { attributionStatement } from '@civgraph/core/licence-rights.mjs';
import { SITE } from '@civgraph/config';
import { breadcrumbJsonLd, dataTable, facts, link, recordHeader, recordSection } from '../components/index.js';
import { page, sectionNav } from '../shell.js';
import { recordPagePath } from '../../page-types.mjs';
import { counted, factLine, listPager, pagerState } from './entity-list.js';
import { personVotesPath } from './person.js';

/**
 * How many votes a person cast in one body in one year (VOTES.personFacets).
 * @typedef {{ body: string, year: number, n: number }} PersonVoteFacet
 *
 * One of a person's votes with its division, as the votes page reads it (VOTES.personPage).
 * @typedef {object} PersonDivisionVoteRow
 * @property {string} id         the division's id
 * @property {string | null} [body]
 * @property {string | null} [date]
 * @property {string | null} [number]
 * @property {string | null} [title]
 * @property {string | null} [question]
 * @property {string | null} [result]
 * @property {string | number | null} [ayes]
 * @property {string | number | null} [noes]
 * @property {string | number | null} [abstain]
 * @property {string | null} [source]
 * @property {string | null} [sourceUrl]
 * @property {string | null} [vote]     aye | no | abstain, or '' (a teller whose lobby is not recorded)
 * @property {number | string | null} [teller]
 * @property {string | null} [party]
 *
 * The votes index document (votes/index.json), as far as this page reads it.
 * @typedef {{ title?: string, url?: string, licence?: string, licenceUrl?: string, body?: string }} VotesSource
 * @typedef {{ bodies?: Record<string, { label?: string }>, sources?: VotesSource[], notes?: string[] }} VotesIndex
 *
 * The filters a votes page's address carries: a body ('' for every one) and a year (null for every one).
 * @typedef {{ chamber: string, year: number | null }} VotesFilter
 *
 * @typedef {{ name: string, slug: string }} VotesPerson
 * @typedef {{ person: VotesPerson, facets: PersonVoteFacet[], rows: PersonDivisionVoteRow[], index: VotesIndex | null,
 *   filter: VotesFilter, page: number, perPage: number, preview?: boolean }} PersonVotesPage
 */

export { personVotesPath };

/**
 * The filters and the page number in a votes page's address: null when one is malformed (the page
 * is then a 404). A chamber is a body's code (dail, niassembly); a year is four digits.
 * @param {URLSearchParams} params
 * @returns {{ filter: VotesFilter, page: number } | null}
 */
export function votesQuery(params) {
  const chamber = params.get('chamber') ?? '';
  const year = params.get('year') ?? '';
  const pageText = params.get('page') ?? '';
  if (chamber && !/^[a-z][a-z-]{1,30}$/.test(chamber)) return null;
  if (year && !/^\d{4}$/.test(year)) return null;
  if (pageText && !/^[1-9]\d{0,6}$/.test(pageText)) return null;
  return { filter: { chamber, year: year ? Number(year) : null }, page: pageText ? Number(pageText) : 1 };
}

/**
 * Whether the person cast any vote the filter asks for (a filter naming a body or year they never
 * voted in is a page that does not exist).
 * @param {readonly PersonVoteFacet[]} facets
 * @param {VotesFilter} filter
 */
export function votesFilterExists(facets, filter) {
  return votesTotal(facets, filter) > 0;
}

/**
 * How many of the person's votes the filter keeps.
 * @param {readonly PersonVoteFacet[]} facets
 * @param {VotesFilter} filter
 */
export function votesTotal(facets, filter) {
  return facets.filter((f) => (!filter.chamber || f.body === filter.chamber) && (!filter.year || f.year === filter.year))
    .reduce((sum, f) => sum + (Number(f.n) || 0), 0);
}

/**
 * A body's name as the votes index gives it, else its code.
 * @param {VotesIndex | null} index
 * @param {string} body
 */
export function chamberLabel(index, body) {
  return index?.bodies?.[body]?.label || body;
}

/**
 * The bodies the person voted in, the most votes first, and the years they voted in (in the
 * chosen body when there is one), newest first, each with its count.
 * @param {readonly PersonVoteFacet[]} facets
 * @param {VotesFilter} filter
 * @returns {{ chambers: { body: string, n: number }[], years: { year: number, n: number }[] }}
 */
export function votesFacetLists(facets, filter) {
  /** @type {Map<string, number>} */
  const byBody = new Map();
  /** @type {Map<number, number>} */
  const byYear = new Map();
  for (const f of facets) {
    byBody.set(f.body, (byBody.get(f.body) || 0) + f.n);
    if (!filter.chamber || f.body === filter.chamber) byYear.set(f.year, (byYear.get(f.year) || 0) + f.n);
  }
  return {
    chambers: [...byBody].map(([body, n]) => ({ body, n })).sort((a, b) => b.n - a.n || a.body.localeCompare(b.body)),
    years: [...byYear].map(([year, n]) => ({ year, n })).sort((a, b) => b.year - a.year),
  };
}

/**
 * A member's vote, in the chamber's word, with the English beside an Irish word and "teller" for
 * a teller.
 * @param {PersonDivisionVoteRow} row
 */
export function voteCell(row) {
  const v = divisionVoteText(row.body, row.vote ?? '', row.teller);
  const word = v.lang ? html`<span lang="${v.lang}">${v.word}</span>` : v.word;
  const gloss = v.english ? html` <span class="cg-muted">(${v.english})</span>` : '';
  const teller = v.teller && v.word !== 'Teller' ? html` <span class="cg-muted">(teller)</span>` : '';
  // One element per cell: a card row's cell is a grid of its label and one child (table.css).
  return html`<span>${word}${gloss}${teller}</span>`;
}

/**
 * The result as recorded, with the totals in the chamber's words ("Carried · Tá 79, Níl 71").
 * @param {PersonDivisionVoteRow} row
 */
export function resultCell(row) {
  const totals = divisionTotals(row.body, { ayes: row.ayes, noes: row.noes, abstain: row.abstain });
  const counts = totals.map((t, i) => html`${i ? ', ' : ''}${t.lang ? html`<span lang="${t.lang}">${t.label}</span>` : t.label} ${numberText(t.count)}`);
  const result = String(row.result || '').trim();
  return html`<span>${result}${result && totals.length ? html`<br>` : ''}${totals.length ? html`<span class="cg-muted">${counts}</span>` : ''}</span>`;
}

/**
 * The division: its title (else the question) linked to its page in Browse, and the question put
 * below where it says more than the title.
 * @param {PersonDivisionVoteRow} row
 */
export function divisionCell(row) {
  const title = String(row.title || '').trim();
  const question = divisionQuestionText(title, row.question);
  const name = title || question || `Division ${row.number || row.id}`;
  const named = link(`/browse/#/divisions/${encodeURIComponent(row.id)}`, name);
  return title && question ? html`<span>${named}<br><span class="cg-muted">${question}</span></span>` : named;
}

/**
 * The source: linked to the official record where the division has a web address.
 * @param {PersonDivisionVoteRow} row
 */
export function sourceCell(row) {
  const name = String(row.source || '').trim();
  const url = String(row.sourceUrl || '').trim();
  return /^https?:\/\//i.test(url) ? link(url, name || 'Official record') : name;
}

/**
 * The table's cells for one vote.
 * @param {PersonDivisionVoteRow} row
 * @param {VotesIndex | null} index
 */
export function voteRowCells(row, index) {
  return [
    row.date ? dateText(row.date) : '',
    chamberLabel(index, String(row.body || '')),
    divisionCell(row),
    voteCell(row),
    resultCell(row),
    sourceCell(row),
  ];
}

/**
 * The filters as links: each chamber and each year with its count, the current one unlinked.
 * Changing chamber keeps the year where the new chamber sat that year.
 * @param {VotesPerson} person
 * @param {readonly PersonVoteFacet[]} facets
 * @param {VotesFilter} filter
 * @param {VotesIndex | null} index
 */
function filterLinks(person, facets, filter, index) {
  const { chambers, years } = votesFacetLists(facets, filter);
  const item = (/** @type {boolean} */ current, /** @type {string} */ href, /** @type {string} */ text) => (current
    ? html`<li><span class="cg-badge" aria-current="true">${text}</span></li>`
    : html`<li>${link(href, text)}</li>`);
  const keepYear = (/** @type {string} */ body) => (filter.year && facets.some((f) => (!body || f.body === body) && f.year === filter.year) ? filter.year : null);
  const all = votesTotal(facets, { chamber: '', year: keepYear('') });
  const chamberList = chambers.length > 1 ? html`<ul class="cg-badge-list">${[
    item(!filter.chamber, personVotesPath(person.slug, { year: keepYear('') }), `All (${numberText(all)})`),
    ...chambers.map((c) => item(filter.chamber === c.body, personVotesPath(person.slug, { chamber: c.body, year: keepYear(c.body) }), `${chamberLabel(index, c.body)} (${numberText(c.n)})`)),
  ]}</ul>` : '';
  const yearList = years.length > 1 || filter.year ? html`<ul class="cg-badge-list">${[
    item(!filter.year, personVotesPath(person.slug, { chamber: filter.chamber }), 'All years'),
    ...years.map((y) => item(filter.year === y.year, personVotesPath(person.slug, { chamber: filter.chamber, year: y.year }), `${y.year} (${numberText(y.n)})`)),
  ]}</ul>` : '';
  return facts([{ label: 'Chamber', value: chamberList }, { label: 'Year', value: yearList }]);
}

/**
 * Each chamber's source on the page: the source linked, its licence linked, and the attribution
 * statement the licence asks for; then the records' notes on the coverage of those chambers.
 * @param {readonly string[]} bodies
 * @param {VotesIndex | null} index
 */
export function sourcesBody(bodies, index) {
  const sources = (index?.sources || []).filter((s) => s.body && bodies.includes(s.body));
  const labels = bodies.map((b) => chamberLabel(index, b));
  const notes = (index?.notes || []).filter((note) => typeof note === 'string' && labels.some((label) => note.startsWith(label)));
  if (!sources.length && !notes.length) return '';
  return html`${sources.length ? html`<ul>${sources.map((s) => {
    const statement = attributionStatement(s.licence);
    return html`<li><strong>${chamberLabel(index, String(s.body))}</strong>: ${link(s.url, s.title || s.url || '')}${s.licence ? html`. Licence: ${link(s.licenceUrl, s.licence)}.` : ''}${statement ? html` ${statement}` : ''}</li>`;
  })}</ul>` : ''}${notes.map((note) => html`<p class="cg-muted">${note}</p>`)}`;
}

/**
 * The whole page as a string.
 * @param {PersonVotesPage} p
 * @returns {string}
 */
export function renderPersonVotesPage({ person, facets, rows, index, filter, page: pageNumber, perPage, preview = false }) {
  const total = votesTotal(facets, filter);
  const state = pagerState(total, pageNumber, perPage);
  const personPath = recordPagePath('persons', person.slug);
  const filtered = Boolean(filter.chamber || filter.year);
  const pathOf = (/** @type {number} */ n) => personVotesPath(person.slug, { ...filter, page: n });
  const canonical = new URL(pathOf(state.page), SITE.origin).href;
  const title = `${person.name}: votes in the chamber`;
  const narrowed = [filter.chamber ? chamberLabel(index, filter.chamber) : '', filter.year ? String(filter.year) : ''].filter(Boolean).join(', ');
  const crumbItems = [{ href: '/browse/', label: 'Browse' }, { href: '/browse/#/persons', label: 'People' }, { href: personPath, label: person.name }, { label: 'Votes in the chamber' }];
  const table = dataTable({
    label: 'Votes in the chamber',
    cards: true,
    className: 'cg-table--sticky-first',
    columns: [
      { label: 'Date', rowHeader: true, className: 'cg-table__nowrap' }, { label: 'Chamber' }, { label: 'Division', className: 'cg-cell--lead' }, { label: 'Vote' }, { label: 'Result' }, { label: 'Source' },
    ],
    rows: rows.map((row) => voteRowCells(row, index)),
  });
  const bodies = filter.chamber ? [filter.chamber] : votesFacetLists(facets, { chamber: '', year: null }).chambers.map((c) => c.body);
  const sources = recordSection({ id: 'sources', title: 'Sources and licences', body: sourcesBody(bodies, index) });
  const body = html`${sectionNav({ items: crumbItems })}<article class="cg-record">${recordHeader({
    kicker: 'Person',
    title,
    note: html`${factLine([counted(total, 'vote in a division', 'votes in divisions'), narrowed])}, newest first.`,
    actions: [{ href: personPath, label: person.name }],
  })}${filterLinks(person, facets, filter, index)}${table}${listPager('persons', state, pathOf)}${sources}</article>`;
  return toHtmlString(page({
    title: `${title}${narrowed ? ` (${narrowed})` : ''}${state.page > 1 ? ` – ${numberText(state.page)}` : ''} – Civgraph`,
    description: factLine([person.name, 'Votes in the chamber', narrowed, counted(total, 'vote', 'votes')]),
    canonical,
    section: 'browse',
    ...(preview || filtered ? { robots: 'noindex' } : {}),
    jsonLd: [
      { '@context': 'https://schema.org', '@type': 'CollectionPage', name: title, url: canonical },
      breadcrumbJsonLd(crumbItems, SITE.origin),
    ],
    body,
  }));
}
