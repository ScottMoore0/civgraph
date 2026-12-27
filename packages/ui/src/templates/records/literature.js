/**
 * The "Election literature" section of the record pages (w40-leaflets, owner decision 23; the
 * per-contest design of 4 Dec 2026): links to the leaflets, posters and other items an archive holds,
 * on a contest's page (with the candidates each is for), an election's (the items about the election
 * as a whole) and a person's (by candidacy). The archive's own titles as link text, the date it posted
 * each, and the credit line; no description of Civgraph's own. Rendered with the shared components.
 */
import { html, join } from '@civgraph/core/html.js';
import { dateText, personRecordPath } from '@civgraph/core/format.js';
import { AGREEING_ARTICLES_HEADING } from '@civgraph/core/article-agreements.mjs';
import { LITERATURE_TEXT } from '@civgraph/core/election-literature.mjs';
import { dataTable, link, recordSection } from '../components/index.js';

/**
 * @typedef {import('@civgraph/core/election-literature.mjs').LiteratureItem} LiteratureItem
 * @typedef {import('@civgraph/core/html.js').SafeHtml} SafeHtml
 */

/** An item's link: its title, at the archive (rel noopener, as every link out). @param {LiteratureItem} item */
const itemLink = (item) => link(item.url, item.title);

/** The day the archive posted an item. @param {LiteratureItem} item */
const postedText = (item) => (item.published ? dateText(item.published) : '');

/**
 * The candidates an item is for, each linked to their person page.
 * @param {LiteratureItem} item
 * @returns {SafeHtml | string}
 */
export function literatureCandidates(item) {
  const names = item.candidates.map((c) => {
    const href = personRecordPath({ personId: c.personId ?? undefined, name: c.name });
    return href ? link(href, c.name) : c.name;
  });
  return names.length ? join(names, ', ') : '';
}

/**
 * The section, or '' when there is nothing to list.
 * @param {ReadonlyArray<{ lead?: SafeHtml | string, item: LiteratureItem }>} rows
 * @param {{ leadLabel?: string, id?: string }} [options]  leadLabel: the first column's heading (none: no such column)
 * @returns {SafeHtml | string}
 */
export function literatureSection(rows, { leadLabel, id = 'literature' } = {}) {
  if (!rows.length) return '';
  return recordSection({
    id,
    title: LITERATURE_TEXT.heading,
    count: rows.length,
    note: LITERATURE_TEXT.credit,
    body: dataTable({
      label: LITERATURE_TEXT.heading,
      cards: true,
      columns: [...(leadLabel ? [{ label: leadLabel }] : []), { label: 'Item', rowHeader: true }, { label: 'Posted' }],
      rows: rows.map((r) => [...(leadLabel ? [r.lead ?? ''] : []), itemLink(r.item), postedText(r.item)]),
    }),
  });
}

/**
 * A contest's items, with the candidates each is for.
 * @param {ReadonlyArray<LiteratureItem>} items
 */
export const contestLiteratureSection = (items) => literatureSection(
  items.map((item) => ({ lead: literatureCandidates(item), item })),
  items.some((i) => i.candidates.length) ? { leadLabel: 'Candidates' } : {},
);

/**
 * An election's items about the election as a whole.
 * @param {ReadonlyArray<LiteratureItem>} items
 */
export const electionLiteratureSection = (items) => literatureSection(items.map((item) => ({ item })));

/**
 * The academic articles whose figures for the whole election agree with these results, folded: each
 * linked, with its pages and which figures agree (packages/core/src/article-agreements.mjs).
 * @param {ReadonlyArray<import('@civgraph/core/article-agreements.mjs').AgreeingArticle> | null | undefined} articles
 */
export function agreeingArticlesSection(articles) {
  if (!articles?.length) return '';
  return recordSection({
    id: 'articles',
    title: AGREEING_ARTICLES_HEADING,
    count: articles.length,
    open: false,
    body: html`<ul class="cg-citations">${articles.map((a) => html`<li>${link(a.url, a.label)}${a.note ? html` <span class="cg-muted">${a.note}</span>` : ''}</li>`)}</ul>`,
  });
}

/**
 * A person's items, by candidacy: the contest, linked, then the item.
 * @param {ReadonlyArray<{ constituency: string, contestHref: string, year: string, literature: LiteratureItem[] }>} candidacies
 */
export const personLiteratureSection = (candidacies) => literatureSection(
  candidacies.flatMap((c) => c.literature.map((item) => ({
    lead: c.contestHref ? link(c.contestHref, [c.constituency, c.year].filter(Boolean).join(' ')) : [c.constituency, c.year].filter(Boolean).join(' '),
    item,
  }))),
  { leadLabel: 'Contest' },
);

