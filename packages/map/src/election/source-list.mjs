/**
 * Every source of a contest, or of an election, as the map's results pane lists them under the
 * figures (review of 28 Nov 2026, C4/E3: the pane showed only the provenance's one "best" source,
 * and nothing on the whole election's view). The same answers the Elections app reads:
 * /_api/elections?view=citations&key=&constituency=<seq> for a contest, and
 * view=citations&key= for an election's distinct sources with how many contests cite each.
 * Pure: HTML strings from the answers.
 */
import { escapeHtml } from '../../../core/src/html.js';
import { citationLinkOrder } from '../../../core/src/link-health.mjs';
import { countNoun } from '../../../core/src/format.js';

/**
 * @typedef {{ title?: string | null, publisher?: string | null, url?: string | null, archiveUrl?: string | null,
 *   host?: string | null, kind?: string | null, basis?: string | null, checked?: number | boolean | null,
 *   scope?: string | null, checkNote?: string | null, urlDead?: number | boolean | null, contests?: number | null }} PaneCitation
 */

/**
 * @param {string | null} url
 * @param {string} text
 */
const link = (url, text) => (url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>` : escapeHtml(text));

/**
 * One source as a list item: its title (linked as the pages link it), publisher, and for a
 * contest's citation what it was checked for.
 * @param {PaneCitation} citation
 * @returns {string}
 */
export function sourceItemHtml(citation) {
  const label = String(citation.title || citation.publisher || citation.host || 'Source');
  const at = citationLinkOrder({ url: citation.url ?? null, archiveUrl: citation.archiveUrl ?? null, urlDead: citation.urlDead });
  const title = !citation.url && !citation.archiveUrl ? `<cite>${escapeHtml(label)}</cite>`
    : `${link(at.main, label)}${at.mainIsArchive ? ' (archived copy)' : ''}`;
  const publisher = citation.title && citation.publisher && citation.publisher !== citation.title ? ` (${escapeHtml(citation.publisher)})` : '';
  const dead = at.deadOriginal ? ` <s>${link(at.deadOriginal, 'Original link, no longer available')}</s>` : '';
  const archive = at.archive ? ` ${link(at.archive, 'Archived copy')}` : '';
  /** @type {string[]} */
  const notes = [];
  if (citation.checked === true || citation.checked === 1) notes.push(citation.scope ? `checked: ${citation.scope}` : 'checked');
  // The provenance's own note says how far an unchecked source goes; else it is said plainly.
  if (citation.checkNote) notes.push(String(citation.checkNote));
  else if (citation.checked === false || citation.checked === 0) notes.push('not checked against these figures');
  if (Number(citation.contests) > 0) notes.push(`cited for ${countNoun(Number(citation.contests), 'contest')}`);
  return `<li>${title}${publisher}${archive}${dead}${notes.length ? ` <span class="test2-election-sources__note">(${escapeHtml(notes.join('; '))})</span>` : ''}</li>`;
}

/**
 * An election's sources with one entry per work: the answer lists each page apart (a results
 * site's 40 constituency pages are 40 sources), so pages of one title and publisher are one
 * entry, cited for the contests they cover together, linked only when they share one address.
 * @param {readonly PaneCitation[]} sources
 * @returns {PaneCitation[]}
 */
export function groupElectionSources(sources) {
  /** @type {Map<string, PaneCitation & { urls: Set<string> }>} */
  const byWork = new Map();
  for (const source of sources) {
    const key = `${String(source.title || source.host || '').trim().toLowerCase()}|${String(source.publisher || '').trim().toLowerCase()}`;
    const entry = byWork.get(key);
    if (!entry) {
      byWork.set(key, { ...source, contests: Number(source.contests) || 0, urls: new Set(source.url ? [source.url] : []) });
      continue;
    }
    entry.contests = (Number(entry.contests) || 0) + (Number(source.contests) || 0);
    if (source.url) entry.urls.add(source.url);
  }
  return [...byWork.values()].map(({ urls, ...entry }) => (urls.size > 1
    ? { ...entry, url: null, archiveUrl: null, urlDead: null }
    : entry));
}

/**
 * How many entries sourceListHtml lists for these citations (an election's pages of one work are one).
 * @param {readonly PaneCitation[] | null | undefined} citations
 * @param {{ scope?: 'contest' | 'election' }} [options]
 */
export function sourceListCount(citations, { scope = 'contest' } = {}) {
  const named = (citations || []).filter((c) => c && (c.title || c.publisher || c.url || c.host));
  return (scope === 'election' ? groupElectionSources(named) : named).length;
}

/**
 * Every source, or nothing when there are none. A contest's are its citations; an election's
 * are the distinct sources its contests cite.
 * @param {readonly PaneCitation[] | null | undefined} citations
 * `open`: the list itself under its heading, for a disclosure that is already closed (the pane's
 * sources line, contest-aside.mjs), not one more closed line inside it.
 * @param {{ scope?: 'contest' | 'election', open?: boolean }} [options]
 * @returns {string}
 */
export function sourceListHtml(citations, { scope = 'contest', open = false } = {}) {
  const named = (citations || []).filter((c) => c && (c.title || c.publisher || c.url || c.host));
  const list = scope === 'election' ? groupElectionSources(named) : named;
  if (!list.length) return '';
  const heading = scope === 'election'
    ? `Sources for this election (${list.length})`
    : `All sources (${list.length})`;
  if (open) {
    return `<div class="test2-election-sources test2-election-sources--open"><p class="test2-election-sources__heading">${escapeHtml(heading)}</p>`
      + `<ol class="test2-election-sources__list">${list.map(sourceItemHtml).join('')}</ol></div>`;
  }
  // Closed, one line under the figures, as the map display's controls are: the results table
  // fills the pane and scrolls, and an open list below it took its height.
  return `<details class="test2-election-sources"><summary class="test2-election-sources__heading">${escapeHtml(heading)}</summary>`
    + `<ol class="test2-election-sources__list">${list.map(sourceItemHtml).join('')}</ol></details>`;
}
