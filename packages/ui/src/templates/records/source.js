/**
 * The server-rendered source page: /browse/sources/<slug> (Browse review phase 2, C.4), from the
 * browse_sources record and the record's links (its publisher pages, what cites it). Facts only:
 * label: value rows, tables and lists; a description the catalogue holds is shown as the
 * catalogue's, a description the pipeline wrote is not.
 */
import { html, join } from '@civgraph/core/html.js';
import { dateText, megabytesText, numberText, safeUrl } from '@civgraph/core/format.js';
import { backlinks, createRefs, dataTable, infobox, link, recordHeader, recordLayout, recordSection, refList } from '../components/index.js';
import { recordPagePath } from '../../page-types.mjs';
import { backlinkGroups, linkedSlugs } from './links.js';
import { publisherLinks } from './page-facts.js';

/**
 * The browse_sources record fields this page reads (every one may be absent).
 * @typedef {string | { name?: string, status?: string, note?: string, url?: string } | null} SourceLicence
 * @typedef {{ kind?: string, slug?: string, id?: string, title?: string, group?: string, score?: number }} RelatedRecord  group: the heading it is listed under
 * @typedef {object} SourceRecord
 * @property {string} [title]
 * @property {string} [slug]
 * @property {string} [type]
 * @property {string | string[]} [provider]
 * @property {{ canonicalDatasetUrl?: string, waybackUrl?: string }} [viewport]
 * @property {string} [url]
 * @property {string} [originalUrl]   the publisher's address when url is an archived copy
 * @property {string} [description]
 * @property {string} [shortCitation]
 * @property {string} [category]
 * @property {string} [date]
 * @property {SourceLicence} [license]
 * @property {string} [dateDisplay]   the dates a volume covers, in words, where one date would not say it
 * @property {string} [temporalCoverage]   the same, as ISO 8601 (start/end)
 * @property {string} [archiveItemUrl]   the record's item on the Internet Archive, where its files are
 * @property {{ label: string, value: string }[]} [facts]   facts of its own kind of source (a minute book's council)
 * @property {string} [permission]   whose permission it is shown by, when the record says
 * @property {string} [parentTitle]
 * @property {string} [parentSlug]   the source page of parentTitle
 * @property {string | string[]} [sourceHierarchy]
 * @property {number} [referenceCount]
 * @property {number} [downloadCount]
 * @property {string | string[]} [keywords]
 * @property {string} [interactiveUrl]
 * @property {RelatedRecord[]} [relatedRecords]
 * @property {{ title?: string, slug?: string, id?: string }[]} [mergedFrom]
 * @property {{ label?: string, url?: string, name?: string, type?: string, size?: number }[]} [downloads]
 * @property {{ label?: string, url?: string, note?: string }[]} [references]
 * @typedef {import('./links.js').RecordLinks} RecordLinks
 */

/**
 * A value that is a list, one item or nothing, as a list without empty items.
 * @template T
 * @param {T | T[] | null | undefined} value
 * @returns {T[]}
 */
const asList = (value) => (Array.isArray(value) ? value : value ? [value] : []).filter(Boolean);

/** @param {SourceLicence | undefined} licence */
function licenceText(licence) {
  if (!licence) return '';
  if (typeof licence === 'string') return licence;
  return [licence.name || licence.status, licence.note].filter(Boolean).join(': ');
}

/**
 * The sentences the catalogue pipeline wrote into a description ("Generated election bundle for
 * …", "Open data dataset published on … Catalogue reference record; …"): not the source's words.
 */
const PIPELINE_SENTENCES = [
  /^Generated election bundle for .*?\.(?=\s+[A-Z]|\s*$)\s*/,
  /^Open data dataset published on .*?\.(?=\s+[A-Z]|\s*$)\s*/,
  /^Catalogue reference record;.*?\.(?=\s+[A-Z]|\s*$)\s*/,
  /^[^.]*\bis published as a source record\.\s*/,
];

/**
 * A source's description as the catalogue holds it, with the pipeline's own sentences taken out;
 * '' when nothing else is left.
 * @param {unknown} description
 */
export function catalogueDescription(description) {
  let text = String(description || '').trim();
  for (let changed = true; changed;) {
    const before = text;
    for (const re of PIPELINE_SENTENCES) text = text.replace(re, '').trim();
    changed = text !== before;
  }
  return /[a-z]/i.test(text) && text.split(/\s+/).length > 2 ? text : '';
}

/**
 * The records a reader is offered as related: each title once, and none that a word match only guessed
 * at (those carry its score: a report on adoption was "related" to the bus routes).
 * @param {RelatedRecord[] | undefined} items
 */
export function relatedRecords(items) {
  const titles = new Set();
  const linked = asList(items).filter((item) => item.score == null).sort((a, b) => Number(!relatedHref(a)) - Number(!relatedHref(b)));
  return linked.filter((item) => { const name = `${item.group || ''}|${item.title || item.id}`; return !titles.has(name) && titles.add(name); });
}

/** Where a related record lives on the site, when that is known. */
/** @param {RelatedRecord} item */
function relatedHref(item) {
  const id = item.slug || item.id || '';
  if (!id) return '';
  if (item.kind === 'browse-source') return recordPagePath('sources', id);
  if (item.kind === 'browse-map') return recordPagePath('maps', id);
  return '';
}

/**
 * The related records as a list, or as one list under each heading when they are grouped (the
 * council minute books by council).
 * @param {RelatedRecord[]} items
 */
function relatedLists(items) {
  if (!items.length) return '';
  const groups = [...new Set(items.map((item) => item.group || ''))];
  return groups.map((group) => html`${group ? html`<h3>${group}</h3>` : ''}<ul>${items.filter((item) => (item.group || '') === group).map((item) => html`<li>${relatedHref(item) ? link(relatedHref(item), item.title || item.id) : item.title || item.id}</li>`)}</ul>`);
}

/**
 * @param {SourceRecord} record  a browse_sources record
 * @param {{ canonical?: string, links?: RecordLinks | null }} [options]
 */
export function sourceBody(record, { canonical, links } = {}) {
  const title = record.title || record.slug || '';
  const refs = createRefs();
  const related = relatedRecords(record.relatedRecords);
  const providers = publisherLinks(asList(record.provider), linkedSlugs(links, 'publishers'));
  const viewport = record.viewport || {};
  const description = catalogueDescription(record.description);
  const files = asList(record.downloads).filter((d) => safeUrl(d.url));
  const sized = files.some((f) => megabytesText(f.size));
  const linkRows = [
    { label: 'At its publisher', url: record.originalUrl || record.url },
    record.originalUrl && record.url !== record.originalUrl ? { label: 'Archived copy', url: record.url } : null,
    viewport.canonicalDatasetUrl && viewport.canonicalDatasetUrl !== record.url ? { label: 'Dataset page', url: viewport.canonicalDatasetUrl } : null,
    record.archiveItemUrl ? { label: 'Internet Archive', url: record.archiveItemUrl } : null,
    viewport.waybackUrl ? { label: 'Internet Archive', url: viewport.waybackUrl } : null,
  ].filter((item) => item && safeUrl(item.url));
  for (const r of asList(record.references)) refs.cite({ label: r.label, url: r.url, note: r.note });

  const header = recordHeader({
    kicker: 'Source',
    title,
    actions: record.interactiveUrl ? [{ href: record.interactiveUrl, label: 'Open on the map', primary: true }] : [],
  });

  const box = infobox({
    label: 'Source',
    rows: [
      { label: 'Publisher', value: join(providers.map((p) => (p.href ? link(p.href, p.name) : html`${p.name}`)), ', ') },
      ...asList(record.facts),
      { label: record.dateDisplay ? 'Dates' : 'Date', value: record.dateDisplay || (record.date ? dateText(record.date) : '') },
      { label: 'Category', value: record.category || '' },
      { label: 'Licence', value: licenceText(record.license) },
      { label: 'Permission', value: record.permission || '' },
      { label: 'Part of', value: record.parentTitle && record.parentSlug ? link(recordPagePath('sources', record.parentSlug), record.parentTitle) : record.parentTitle || '' },
      { label: 'Filed under', value: asList(record.sourceHierarchy).join(' › ') },
      { label: 'Downloads', value: record.downloadCount ? numberText(record.downloadCount) : files.length ? numberText(files.length) : '' },
      { label: 'Cited by', value: record.referenceCount ? numberText(record.referenceCount) : '' },
    ],
  });

  const main = [
    recordSection({
      id: 'description',
      title: 'Description',
      note: description ? 'From the catalogue record' : '',
      body: description ? html`<p>${description}</p>` : '',
    }),
    recordSection({
      id: 'citation',
      title: 'Citation',
      body: record.shortCitation ? html`<blockquote class="cg-citation-block"><p>${record.shortCitation}</p></blockquote>` : '',
    }),
    recordSection({
      id: 'links',
      title: 'Links',
      count: linkRows.length || null,
      body: dataTable({
        label: 'Links',
        cards: true,
        columns: [{ label: 'Link', rowHeader: true }, { label: 'Address' }],
        rows: linkRows.map((item) => [/** @type {{ label: string }} */ (item).label, link(/** @type {{ url: string }} */ (item).url, /** @type {{ url: string }} */ (item).url)]),
      }),
    }),
    recordSection({
      id: 'downloads',
      title: 'Downloads',
      count: files.length || null,
      body: dataTable({
        label: 'Downloads',
        cards: true,
        columns: [{ label: 'File', rowHeader: true }, { label: 'Format' }, ...(sized ? [{ label: 'Size', num: true }] : [])],
        rows: files.map((f) => [link(f.url, f.label || f.name || f.url), f.type || '', ...(sized ? [megabytesText(f.size)] : [])]),
      }),
    }),
    recordSection({
      id: 'related',
      title: 'Related records',
      count: related.length || null,
      body: relatedLists(related),
    }),
    recordSection({
      id: 'merged',
      title: 'Also catalogued as',
      count: record.mergedFrom?.length || null,
      body: record.mergedFrom?.length ? html`<ul>${record.mergedFrom.map((item) => html`<li>${item.title || item.slug || item.id}</li>`)}</ul>` : '',
    }),
    recordSection({
      id: 'keywords',
      title: 'Keywords',
      open: false,
      body: asList(record.keywords).length ? html`<p>${asList(record.keywords).join(' · ')}</p>` : '',
    }),
  ];

  // "Cited by": the records that cite this source (what links here, by kind).
  const body = html`${recordLayout({
    header,
    infobox: box,
    main,
    after: [backlinks({ groups: backlinkGroups(links), title: 'Cited by' }), refList(refs)],
  })}`;

  const licence = licenceText(record.license);
  const licenceUrl = typeof record.license === 'object' && record.license && safeUrl(record.license.url) ? record.license.url : '';
  // A minute book is a document with files, not a dataset.
  const dataset = record.type !== 'council-minute-book' && (Number(record.downloadCount) > 0 || files.length > 0);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': dataset ? 'Dataset' : 'CreativeWork',
    name: title,
    ...(canonical ? { url: canonical } : {}),
    ...(providers.length ? { publisher: providers.map((p) => ({ '@type': 'Organization', name: p.name })) } : {}),
    ...(record.temporalCoverage ? { temporalCoverage: record.temporalCoverage } : /^\d{4}/.test(String(record.date || '')) ? { datePublished: String(record.date) } : {}),
    ...(licenceUrl || licence ? { license: licenceUrl || licence } : {}),
    ...(safeUrl(record.url) && /^https?:/i.test(String(record.url)) ? { sameAs: [record.url] } : {}),
    ...(dataset && files.length ? { distribution: files.map((f) => ({ '@type': 'DataDownload', contentUrl: f.url, ...(f.type || f.label ? { encodingFormat: f.type || f.label } : {}) })) } : {}),
  };
  return { body, jsonLd };
}
