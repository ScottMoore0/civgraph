/**
 * The server-rendered publisher page: /browse/publishers/<slug>, from browse_entities.detail
 * (packages/loader/src/ingest-browse-entities.mjs): a provider of sources and maps, as the
 * providers registry and the attribution registry name it, with the spellings the records use.
 * Facts only: tables, lists and label: value rows, no sentences.
 */
import { html } from '@civgraph/core/html.js';
import { dateText, numberText } from '@civgraph/core/format.js';
import { backlinks, dataTable, infobox, link, recordHeader, recordLayout, recordSection } from '../components/index.js';
import { recordPagePath } from '../../page-types.mjs';
import { backlinkGroups } from './links.js';

/**
 * The browse_entities.detail fields this page reads (every one may be absent).
 * @typedef {object} PublisherRecord
 * @property {string} [slug]
 * @property {string} [title]
 * @property {string | null} [short]
 * @property {string | null} [jurisdiction]  the providers registry's code: NI or IE
 * @property {string | null} [registryId]
 * @property {string[]} [aliases]             the spellings the sources and maps give
 * @property {number} [sourceCount]
 * @property {number} [mapCount]
 * @property {{ name?: string, count?: number }[]} [categories]
 * @property {{ slug?: string, title?: string, date?: string | null, category?: string | null }[]} [sources]  newest first, capped
 * @property {{ slug?: string, title?: string }[]} [maps]
 * @typedef {import('./links.js').RecordLinks} RecordLinks
 */

/**
 * The providers registry's jurisdiction codes (data/registries/providers.json: "NI or IE"), as the
 * site names the two jurisdictions (the election-bodies registry's JURISDICTION_LABELS words).
 */
const PROVIDER_JURISDICTIONS = Object.freeze(/** @type {Record<string, string>} */ ({ NI: 'Northern Ireland', IE: 'Republic of Ireland' }));

/**
 * A publisher's jurisdiction as the site names it, or the code as given ('' for none).
 * @param {string | null | undefined} code
 * @returns {string}
 */
export function publisherJurisdiction(code) {
  if (!code) return '';
  return PROVIDER_JURISDICTIONS[String(code).toUpperCase()] || String(code);
}

/**
 * @param {PublisherRecord} record  a browse_entities detail of type publishers
 * @param {{ canonical?: string, links?: RecordLinks | null }} [options]
 */
export function publisherBody(record, { canonical, links } = {}) {
  const title = record.title || record.slug || '';
  const sources = (record.sources || []).filter((s) => s.slug);
  const maps = (record.maps || []).filter((m) => m.slug);
  const sourceTotal = Number(record.sourceCount) || sources.length;
  const mapTotal = Number(record.mapCount) || maps.length;
  const categories = (record.categories || []).filter((c) => c.name);

  const header = recordHeader({
    kicker: 'Publisher',
    title,
    aliases: [...new Set((record.aliases || []).filter((a) => a && a !== title))],
    ids: record.registryId ? [{ label: 'Providers registry', value: record.registryId }] : [],
  });

  const box = infobox({
    title: 'Publisher',
    rows: [
      { label: 'Full name', value: title },
      { label: 'Short name', value: record.short && record.short !== title ? record.short : '' },
      { label: 'Jurisdiction', value: publisherJurisdiction(record.jurisdiction) },
      { label: 'Sources', value: numberText(sourceTotal || null) },
      { label: 'Maps', value: numberText(mapTotal || null) },
    ],
  });

  const shownOf = (/** @type {number} */ shown, /** @type {number} */ total) => (total > shown ? `${numberText(shown)} of ${numberText(total)}` : '');

  const sourceTable = dataTable({
    label: 'Sources',
    cards: true,
    columns: [{ label: 'Date' }, { label: 'Title', rowHeader: true }, { label: 'Category' }],
    rows: sources.map((s) => [dateText(s.date), link(recordPagePath('sources', /** @type {string} */ (s.slug)), s.title || s.slug || ''), s.category || '']),
  });
  const mapList = maps.length
    ? html`<ul class="cg-columns-list">${maps.map((m) => html`<li>${link(recordPagePath('maps', /** @type {string} */ (m.slug)), m.title || m.slug || '')}</li>`)}</ul>`
    : '';
  const categoryTable = dataTable({
    label: 'Categories',
    cards: true,
    columns: [{ label: 'Category', rowHeader: true }, { label: 'Sources', num: true }],
    rows: categories.map((c) => [c.name || '', numberText(c.count)]),
  });

  const main = [
    recordSection({ id: 'sources', title: 'Sources', count: sourceTotal || null, note: shownOf(sources.length, sourceTotal), body: sourceTable }),
    recordSection({ id: 'maps', title: 'Maps', count: mapTotal || null, note: shownOf(maps.length, mapTotal), body: mapList }),
    recordSection({ id: 'categories', title: 'Categories', count: categories.length || null, body: categoryTable }),
  ];

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: title,
    ...(canonical ? { url: canonical } : {}),
    ...(record.short && record.short !== title ? { alternateName: record.short } : {}),
  };
  return {
    body: recordLayout({ header, infobox: box, main, after: [backlinks({ groups: backlinkGroups(links) })] }),
    jsonLd,
  };
}
