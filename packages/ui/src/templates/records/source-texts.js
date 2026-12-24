/**
 * "Read in full" on a body's and an election's record page: the sections of books the site gives in
 * full that describe the body at the time (the election-context registry's sourceTexts; owner, 23 Dec
 * 2026), each linked, with its pages. Rendered with the shared components.
 */
import { html, join } from '@civgraph/core/html.js';
import { sourceTextsFor } from '@civgraph/registries/browser/election-context-facts.mjs';
import { link, recordSection } from '../components/index.js';

/**
 * The section, or '' where no text describes the body then.
 * @param {{ bodySlug: unknown, from: unknown, to: unknown }} subject  dates as YYYY-MM-DD or a year
 * @returns {import('@civgraph/core/html.js').SafeHtml | string}
 */
export function sourceTextsSection(subject) {
  const texts = sourceTextsFor(subject);
  if (!texts.length) return '';
  return recordSection({
    id: 'source-texts',
    title: 'Read in full',
    body: html`<ul>${join(texts.map((t) => html`<li>${link(t.path, t.title)} <span>pages ${t.pages}</span></li>`))}</ul>`,
  });
}
