/**
 * The server-rendered map page: /browse/maps/<slug> (Browse review phase 2, C.4 "Map layer"), from
 * map_cards.detail (the Browse build's map pages) and the record's links (its publisher pages, the
 * constituencies drawn on it). The preview is the map's thumbnail, served from the data host; the
 * licence row follows the client's map-licence block (a map that records no licence points at the
 * Licence page). Facts only: label: value rows, tables and lists.
 */
import { attrs, html, join } from '@civgraph/core/html.js';
import { dateText, numberText, safeUrl } from '@civgraph/core/format.js';
import { backlinks, createRefs, dataTable, infobox, link, recordHeader, recordLayout, recordSection, refList } from '../components/index.js';
import { recordPagePath } from '../../page-types.mjs';
import { backlinkGroups, linkedSlugs } from './links.js';
import { publisherLinks, leadingYear } from './page-facts.js';

/**
 * The map_cards.detail fields this page reads (every one may be absent).
 * @typedef {{ label?: string, url?: string, note?: string, further?: boolean }} MapLink
 * @typedef {object} MapRecord
 * @property {string} [id]
 * @property {string} [slug]
 * @property {string} [title]
 * @property {string} [type]           'map', or 'data-entry' for a census statistic
 * @property {string} [category]
 * @property {string} [parentCard]     the series the map belongs to
 * @property {string | number} [date]
 * @property {(string | number)[]} [years]
 * @property {string | string[]} [provider]
 * @property {string} [description]
 * @property {string} [descriptionBy]  who wrote the description, credited under it
 * @property {string} [dataNote]       a plain fact about the data (records it cannot place)
 * @property {{ kind?: string, url?: string, smallUrl?: string, alt?: string }} [thumbnail]
 * @property {MapLink[]} [downloads]
 * @property {MapLink[]} [sourceFiles]
 * @property {MapLink[]} [references]
 * @property {string} [interactiveUrl]
 * @property {{ name?: string, url?: string, page?: string } | null} [licence]
 * @property {CreditedLicence[]} [licences]       a map under more than one licence: each, with whom it covers
 * @property {CreditedLicence[]} [sourceLicences] the sources its credits name, under their own licences
 * @property {string} [license]        a licence named as text (census statistics)
 * @property {string} [licenceNote]
 * @property {string} [attribution]
 * @property {string[]} [sourceCredits]
 * @property {{ id?: string, slug?: string, title?: string, date?: string }[]} [variants]
 * @property {{ note?: string }} [approximate]
 * @property {{ slug?: string, title?: string, date?: string }[]} [elections]  the elections drawn on it, when the build lists them
 * @typedef {import('./links.js').RecordLinks} RecordLinks
 * @typedef {{ name?: string, url?: string, page?: string, credit?: string[] }} CreditedLicence
 */

/** The Licence page, where a map with no licence of its own sends the reader. */
const MAP_LICENCE_PAGE = '/pages/about#licence';

/** A same-site path or an http(s) address, or ''. @param {unknown} value */
const href = (value) => {
  const text = typeof value === 'string' ? value.trim() : '';
  return /^(\/(?!\/)|https?:\/\/)/.test(text) ? text : '';
};

/**
 * A licence linked to its section of the Licence page, with its own terms.
 * @param {{ name?: string, url?: string, page?: string }} licence
 */
const licenceLink = (licence) => {
  const terms = href(licence.url);
  return html`${link(href(licence.page) || MAP_LICENCE_PAGE, String(licence.name || '').trim())}${terms ? html` (${link(terms, 'terms')})` : ''}`;
};

/**
 * Licences each with whom they cover ("OSNI: Open Government Licence v3.0; Tailte Éireann: CC BY
 * 4.0"), as the client's map-licence block shows them (owner, 29 Nov 2026); '' when none.
 * @param {CreditedLicence[] | undefined} licences
 */
export const creditedLicences = (licences) => {
  const named = (licences || []).filter((l) => String(l?.name || '').trim());
  if (!named.length) return '';
  return join(named.map((l) => {
    const who = (l.credit || []).filter(Boolean).join(', ');
    return html`${who ? `${who}: ` : ''}${licenceLink(l)}`;
  }), '; ');
};

/** A file's name from its address ("…/PC2008.fgb" is "PC2008.fgb"). @param {unknown} url */
export const downloadName = (url) => {
  const path = String(url || '').split(/[?#]/)[0] || '';
  const name = path.slice(path.lastIndexOf('/') + 1);
  try { return decodeURIComponent(name); } catch { return name; }
};

/** Whether an address is a pattern of tiles ({z}/{x}/{y}), which nothing answers as it stands. @param {string} url */
const isPattern = (url) => /\{[a-z]\}/.test(url);

/**
 * The map's files, each once (by address): its downloads, then its source files.
 * @param {MapRecord} record
 * @returns {{ label: string, url: string }[]}
 */
export function mapFiles(record) {
  /** @type {Map<string, { label: string, url: string }>} */
  const seen = new Map();
  for (const f of [...(record.downloads || []), ...(record.sourceFiles || [])]) {
    const url = href(f.url);
    if (!url || seen.has(url)) continue;
    seen.set(url, { label: String(f.label || '').trim() || downloadName(url), url });
  }
  return [...seen.values()];
}

/** "1921–1936", "2008" or '' from the map's years or date. @param {MapRecord} record */
export function mapYears(record) {
  const years = (Array.isArray(record.years) && record.years.length ? record.years : [record.date]).map(leadingYear).filter((y) => y !== null);
  if (!years.length) return '';
  const min = Math.min(...years);
  const max = Math.max(...years);
  return min === max ? String(min) : `${min}–${max}`;
}

/**
 * @param {MapRecord} record  a map_cards.detail record
 * @param {{ canonical?: string, links?: RecordLinks | null }} [options]
 */
export function mapBody(record, { canonical, links } = {}) {
  const title = record.title || record.slug || '';
  const refs = createRefs();
  const refNumbers = (record.references || []).map((r) => refs.cite({ label: r.label, url: r.url, note: r.note, ...(r.further ? { further: true } : {}) }));
  // Ours that add to Phelim Birch's sources come last, under their own heading (owner, 23 Dec 2026).
  const further = refs.items().findIndex((r) => /** @type {MapLink} */ (r).further) + 1;
  const providers = publisherLinks(Array.isArray(record.provider) ? record.provider : [record.provider], linkedSlugs(links, 'publishers'));
  const files = mapFiles(record);
  const thumb = record.thumbnail?.kind === 'asset' && /^https?:\/\//.test(href(record.thumbnail.url)) ? record.thumbnail : null;
  const licenceName = String(record.licence?.name || '').trim();
  const licencePage = href(record.licence?.page) || MAP_LICENCE_PAGE;
  const licenceTerms = href(record.licence?.url);
  const statistic = record.type === 'data-entry';

  const header = recordHeader({
    kicker: statistic ? 'Census statistic' : 'Map',
    title,
    actions: record.interactiveUrl ? [{ href: record.interactiveUrl, label: 'Open in the map app', primary: true }] : [],
  });

  const date = typeof record.date === 'string' && /^\d{4}-\d{2}/.test(record.date) ? dateText(record.date) : mapYears(record);
  const box = infobox({
    label: statistic ? 'Census statistic' : 'Map',
    media: thumb ? html`<a${attrs({ href: safeUrl(thumb.url) })}><img${attrs({ src: safeUrl(thumb.url), alt: thumb.alt || title, loading: 'lazy', decoding: 'async' })}></a>` : '',
    rows: [
      { label: 'Credit', value: join(providers.map((p) => (p.href ? link(p.href, p.name) : html`${p.name}`)), ', '), refs: refNumbers },
      {
        label: 'Licence',
        value: licenceName
          ? html`${link(licencePage, licenceName)}${licenceTerms ? html` (${link(licenceTerms, 'terms')})` : ''}`
          : record.licences?.length ? creditedLicences(record.licences)
            : record.license ? record.license : link(MAP_LICENCE_PAGE, 'Not recorded'),
      },
      { label: 'Licence note', value: record.licenceNote || '' },
      { label: 'Attribution', value: record.attribution || '' },
      { label: 'Sources', value: (record.sourceCredits || []).filter(Boolean).join('; ') },
      { label: 'Source licence', value: creditedLicences(record.sourceLicences) },
      { label: 'Date', value: date },
      { label: 'Category', value: record.category || '' },
      { label: 'Series', value: record.parentCard || '' },
      { label: 'Approximation', value: record.approximate?.note || '' },
      { label: 'Data note', value: record.dataNote || '' },
    ],
  });

  const constituencies = (links?.incoming || []).find((g) => g.relation === 'constituency');
  const elections = (record.elections || []).filter((e) => e.slug);
  const main = [
    recordSection({
      id: 'description',
      title: 'Description',
      // A description is credited to whoever wrote it, as an election's is (owner, 29 Nov 2026).
      note: !record.description ? '' : record.descriptionBy ? `By ${record.descriptionBy}` : 'From the catalogue record',
      body: record.description ? html`<p>${record.description}</p>` : '',
    }),
    recordSection({
      id: 'downloads',
      title: 'Downloads',
      count: files.length || null,
      body: dataTable({
        label: 'Downloads',
        cards: true,
        columns: [{ label: 'Download', rowHeader: true }, { label: 'File' }],
        // A tile address is a pattern for a map program, not a file: shown to copy, never a link.
        rows: files.map((f) => [f.label, isPattern(f.url) ? f.url : link(f.url, downloadName(f.url) || f.url)]),
      }),
    }),
    recordSection({
      id: 'variants',
      title: 'Variants',
      count: record.variants?.length || null,
      body: dataTable({
        label: 'Variants',
        cards: true,
        columns: [{ label: 'Variant', rowHeader: true }, { label: 'Date' }, { label: 'Map' }],
        rows: (record.variants || []).map((v) => {
          const id = v.id || v.slug || '';
          return [v.title || id, v.date ? dateText(v.date) : '', id ? link(`/maps/#layers=${encodeURIComponent(id)}`, 'Open in the map app') : ''];
        }),
      }),
    }),
    recordSection({
      id: 'constituencies',
      title: 'Constituencies drawn on this map',
      count: constituencies?.n || null,
      note: constituencies && constituencies.n > constituencies.items.length ? `${numberText(constituencies.items.length)} of ${numberText(constituencies.n)}` : '',
      body: constituencies?.items.length
        ? html`<ul class="cg-columns-list">${constituencies.items.map((item) => html`<li>${link(recordPagePath(item.fromType, item.fromSlug), item.fromLabel)}${item.year ? html` <span class="cg-muted">${item.year}</span>` : ''}</li>`)}</ul>`
        : '',
    }),
    recordSection({
      id: 'elections',
      title: 'Elections on this map',
      count: elections.length || null,
      body: elections.length
        ? html`<ul>${elections.map((e) => html`<li>${link(recordPagePath('elections', /** @type {string} */ (e.slug)), e.title || e.slug)}${e.date ? html` <span class="cg-muted">${dateText(e.date)}</span>` : ''}</li>`)}</ul>`
        : '',
    }),
  ];

  // What links here, less the constituencies listed above.
  const elsewhere = links ? { ...links, incoming: links.incoming.filter((g) => g.relation !== 'constituency') } : null;

  const body = html`${recordLayout({
    header,
    infobox: box,
    main,
    after: [backlinks({ groups: backlinkGroups(elsewhere) }), refList(refs, { title: 'Sources', ...(further ? { then: { from: further, title: 'Further sources' } } : {}) })],
  })}`;

  const years = mapYears(record);
  const names = providers.map((p) => p.name);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name: title,
    ...(canonical ? { url: canonical } : {}),
    ...(licenceTerms || licenceName || record.license ? { license: licenceTerms || licenceName || record.license }
      : record.licences?.length ? { license: record.licences.map((l) => href(l.url) || String(l.name || '')).filter(Boolean) } : {}),
    ...(names.length ? { creator: names.map((name) => ({ '@type': 'Organization', name })) } : {}),
    ...(years ? { temporalCoverage: years.replace('–', '/') } : {}),
    ...(thumb ? { image: String(thumb.url) } : {}),
    ...(files.some((f) => !isPattern(f.url)) ? { distribution: files.filter((f) => !isPattern(f.url)).map((f) => ({ '@type': 'DataDownload', contentUrl: f.url, encodingFormat: f.label })) } : {}),
  };
  return { body, jsonLd };
}
