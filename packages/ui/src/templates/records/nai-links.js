// @ts-check
/**
 * The "National Archives of Ireland" section of server-rendered Browse record pages
 * (owner-approved #17, 31 Dec 2026): reference codes, plain years, optional constituency labels
 * and links to the Archives' own entries. Rendered with the shared components; pure.
 */
import { html, join } from '@civgraph/core/html.js';
import { NAI_SECTION_HEADING, naiEntryUrl, naiLinksFor, naiPageKey } from '@civgraph/core/nai-links.mjs';
import { link, recordSection } from '../components/index.js';

/**
 * @typedef {import('@civgraph/core/html.js').SafeHtml} SafeHtml
 * @typedef {import('@civgraph/core/nai-links.mjs').NaiLinkItem} NaiLinkItem
 * @typedef {import('@civgraph/core/nai-links.mjs').NaiLinkGroup} NaiLinkGroup
 * @typedef {import('@civgraph/core/nai-links.mjs').NaiPageLinks} NaiPageLinks
 */

/**
 * Render one NAI link item: optional constituency label, linked reference code, optional muted year.
 * @param {NaiLinkItem} item
 * @returns {SafeHtml}
 */
function renderNaiItem(item) {
  const href = naiEntryUrl(item.priref);
  return html`${item.place ? html`${item.place}: ` : ''}${link(href, item.ref)}${item.years ? html`<span class="cg-muted"> (${item.years})</span>` : ''}`;
}

/**
 * Render one grouped list item ("Heading: link1, link2"; uses "; " when items carry constituency labels).
 * @param {NaiLinkGroup} group
 * @returns {SafeHtml}
 */
function renderNaiGroup(group) {
  const separator = group.items.some((item) => Boolean(item.place)) ? '; ' : ', ';
  return html`<li>${group.head}: ${join(group.items.map(renderNaiItem), separator)}</li>`;
}

/**
 * Render the National Archives of Ireland section from resolved page links, or '' when absent.
 * @param {NaiPageLinks | null | undefined} entry
 * @returns {SafeHtml | string}
 */
export function renderNaiLinksSection(entry) {
  if (!entry?.groups.length || !entry.total) return '';
  return recordSection({
    id: 'nai',
    title: NAI_SECTION_HEADING,
    count: entry.total,
    note: entry.note,
    body: html`<ul class="cg-citations">${entry.groups.map(renderNaiGroup)}</ul>`,
  });
}

/**
 * The National Archives of Ireland section for a Browse record page (`type`, `slug`), or ''.
 * @param {string} type
 * @param {string | null | undefined} slug
 * @returns {SafeHtml | string}
 */
export function naiLinksSection(type, slug) {
  return renderNaiLinksSection(naiLinksFor(naiPageKey(type, slug)));
}
