/**
 * Server-rendered record pages (frontend-plan.md section 4, step F3a): persons, sources and
 * register-of-interests entries, rendered completely on the server from their browse_* D1
 * rows, in the shared shell. Elections, contests and parties follow with D2, maps with D3. The
 * entity types (constituencies, bodies, publishers, places; Browse phases 2 and 3) are rendered
 * from browse_entities, and their lists from entity-list.js.
 *
 * ON BY DEFAULT, BEHIND A FLAG (Browse review phase 2, owner-approved 28 Nov 2026). Server rendering
 * is the one renderer of record pages: with CIVGRAPH_SSR_RECORDS unset, every type in the page-types
 * registry with `ssr` is rendered here (its configured default is 'all'). The deployment can say
 * otherwise:
 *
 *   CIVGRAPH_SSR_RECORDS = "none"
 *       the Browse app shell with the record's head (packages/api/src/pages/browse-page.js), rendered in the
 *       browser, as before phase 2 (a list such as "persons,sources" keeps only those on the server).
 *   CIVGRAPH_SSR_PREVIEW = "1"
 *       additionally honour ?ssr=1 on a type that is off, as a noindex, uncached preview.
 */
import { RUNTIME_VARS, SITE, runtimeVar } from '@civgraph/config';
import { raw, toHtmlString } from '@civgraph/core/html.js';
import { page, sectionNav } from '../shell.js';
import { FOLD_ON_PHONES, breadcrumbJsonLd } from '../components/index.js';
import { CITE_COPY, citeSection } from '../components/cite.js';
import { bodyBody } from './body.js';
import { constituencyBody } from './constituency.js';
import { electionBody } from './election.js';
import { mapBody } from './map.js';
import { officeBody } from './office.js';
import { partyBody } from './party.js';
import { personBody } from './person.js';
import { placeBody } from './place.js';
import { publisherBody } from './publisher.js';
import { registerInterestBody } from './register-interest.js';
import { sourceBody } from './source.js';
import { PAGE_TYPES } from '../../page-types.mjs';

/**
 * @typedef {import('@civgraph/core/html.js').SafeHtml} SafeHtml
 * @typedef {import('./links.js').RecordLinks} RecordLinks
 * @typedef {{ canonical?: string, links?: RecordLinks | null }} BodyOptions  what renderRecordPage passes every body
 * @typedef {{ body: SafeHtml, jsonLd: object, prevNext?: SafeHtml | string | null }} BodyResult
 *   a body template's answer; prevNext, when given, is shown under the breadcrumbs
 */

/** Each server-rendered page type's body template (the page-types registry's `ssr` types). */
const SSR_BODIES = {
  persons: personBody,
  sources: sourceBody,
  'register-interests': registerInterestBody,
  elections: electionBody,
  parties: partyBody,
  maps: mapBody,
  offices: officeBody,
  constituencies: constituencyBody,
  bodies: bodyBody,
  publishers: publisherBody,
  places: placeBody,
};

/**
 * The types rendered on the server, with their body template, breadcrumb and Browse list: the
 * page-types registry's `ssr` types (packages/ui/src/page-types.mjs), in its order.
 * listHref is the breadcrumb's link to the type's list: an entity type's server-rendered list page
 * (/browse/<type>/, entity-list.js), else Browse's list (/browse/#/<type>).
 * @type {{ [type: string]: { body: (typeof SSR_BODIES)[keyof typeof SSR_BODIES], crumb: string, listHash: string, listHref: string, entity: boolean } }}
 */
export const SSR_RECORD_TYPES = Object.fromEntries(PAGE_TYPES.filter((type) => type.ssr).map((type) => [type.id, {
  body: SSR_BODIES[/** @type {keyof typeof SSR_BODIES} */ (type.id)],
  crumb: /** @type {string} */ (type.crumb),
  listHash: `#/${type.id}`,
  listHref: type.entity ? `/browse/${type.id}/` : `/browse/#/${type.id}`,
  entity: Boolean(type.entity),
}]));

/**
 * How a record page is served (refactor FN-L, a mode, not a machine: chosen per request from
 * the environment, with no transitions):
 *   legacy        the Browse shell, rendered in the browser
 *   ssr           the server-rendered page (the type is listed in CIVGRAPH_SSR_RECORDS, or 'all')
 *   ssr-preview   the server-rendered page as a preview (CIVGRAPH_SSR_PREVIEW=1 and ?ssr=1)
 * @typedef {'legacy' | 'ssr' | 'ssr-preview'} SsrMode
 */
export const SSR_MODES = Object.freeze(/** @type {SsrMode[]} */ (['legacy', 'ssr', 'ssr-preview']));

/** The two flags each mode means; no mode is a preview that is not server-rendered. */
const SSR_MODE_FLAGS = Object.freeze(/** @type {Record<SsrMode, { ssr: boolean, preview: boolean }>} */ ({
  legacy: Object.freeze({ ssr: false, preview: false }),
  ssr: Object.freeze({ ssr: true, preview: false }),
  'ssr-preview': Object.freeze({ ssr: true, preview: true }),
}));

/**
 * CIVGRAPH_SSR_RECORDS as this request sees it: the deployment's value when it sets one, else the
 * configuration's default ('all': server rendering is the one renderer; 'none' turns it off).
 * @param {{ CIVGRAPH_SSR_RECORDS?: string } | null | undefined} env
 * @returns {string}
 */
export function ssrRecordsSetting(env) {
  const set = env?.CIVGRAPH_SSR_RECORDS;
  return set === undefined || set === null ? RUNTIME_VARS.CIVGRAPH_SSR_RECORDS.default : runtimeVar(env, 'CIVGRAPH_SSR_RECORDS');
}

/**
 * The mode of this request.
 * @param {{ CIVGRAPH_SSR_RECORDS?: string, CIVGRAPH_SSR_PREVIEW?: string } | null | undefined} env  the Function's env
 * @param {string} type
 * @param {URL} [url]
 * @returns {SsrMode}
 */
export function ssrModeName(env, type, url) {
  if (!SSR_RECORD_TYPES[type]) return 'legacy';
  const listed = ssrRecordsSetting(env).split(',').map((s) => s.trim()).filter(Boolean);
  if (listed.includes('all') || listed.includes(type)) return 'ssr';
  const previewAllowed = String(env?.CIVGRAPH_SSR_PREVIEW || '') === '1';
  if (previewAllowed && url?.searchParams?.get('ssr') === '1') return 'ssr-preview';
  return 'legacy';
}

/**
 * Whether this request gets the server-rendered page, and whether as a preview.
 * @param {Parameters<typeof ssrModeName>[0]} env  the Function's env
 * @param {string} type
 * @param {URL} [url]
 * @returns {{ ssr: boolean, preview: boolean }}
 */
export function ssrMode(env, type, url) {
  return { ...SSR_MODE_FLAGS[ssrModeName(env, type, url)] };
}

/**
 * The whole page as a string: the breadcrumbs, the body's previous/next links when it gives them,
 * the body, its Cite section (citeFields) and the script that folds its long sections on a phone; its JSON-LD is the body's own followed by the breadcrumbs' BreadcrumbList.
 * @param {object} p
 * @param {string} p.type        a server-rendered page type (SSR_RECORD_TYPES)
 * @param {object} p.record      the record JSON of that type
 * @param {{title: string, description: string}} p.meta   the head the Browse page already computes
 * @param {string} p.pageTitle   <title>
 * @param {string} p.canonical
 * @param {boolean} [p.preview]
 * @param {RecordLinks | null} [p.links]  what links to the record and what it links to (loadRecordLinks)
 * @param {string} [p.accessed]  the day the page is rendered (YYYY-MM-DD), for the Cite section's "accessed"
 */
export function renderRecordPage({ type, record, meta, pageTitle, canonical, preview = false, links = null, accessed = new Date().toISOString().slice(0, 10) }) {
  const config = SSR_RECORD_TYPES[type];
  if (!config) throw new Error(`no server-rendered template for ${type}`);
  // Each type's body takes that type's record; the caller passes the record of `type`.
  const { body, jsonLd, prevNext } = /** @type {(record: object, options: BodyOptions) => BodyResult} */ (config.body)(record, { canonical, links });
  const fields = citeFields(type, record, meta.title, canonical, accessed);
  const cite = fields ? citeSection(fields) : '';
  const items = [
    { href: '/browse/', label: 'Browse' },
    { href: config.listHref, label: config.crumb },
    { label: meta.title },
  ];
  return toHtmlString(page({
    title: pageTitle,
    description: meta.description,
    canonical,
    // A person's link preview is a profile, as the Browse shell's head always said.
    og: type === 'persons' ? { 'og:type': 'profile' } : {},
    section: 'browse',
    robots: preview ? 'noindex' : undefined,
    jsonLd: [jsonLd, breadcrumbJsonLd(items, SITE.origin)],
    // On a phone the long sections start folded (FOLD_ON_PHONES, after the content it folds).
    body: [sectionNav({ items }), prevNext || '', body, cite ? [cite, raw(CITE_COPY)] : '', raw(FOLD_ON_PHONES)],
  }));
}

/**
 * What a record is called in a citation, by type: the types a citation makes sense for (a
 * publisher's page is a directory of others' work, so it has none).
 * @type {Record<string, string>}
 */
const CITE_KIND = {
  maps: 'map layer', elections: 'election', persons: 'person', parties: 'party', offices: 'office',
  constituencies: 'constituency', bodies: 'body', places: 'place', sources: 'source', 'register-interests': 'register entry',
};

/**
 * The Cite section's fields from the record's own: a map credits its providers and is dated by
 * its year, an election by its date; any other record is Civgraph's, undated.
 * @param {string} type @param {{ date?: string | number, provider?: string | string[] } | null | undefined} record
 * @param {string} title @param {string} canonical @param {string} accessed
 * @returns {import('@civgraph/core/citation-styles.mjs').CitationFields | null}
 */
export function citeFields(type, record, title, canonical, accessed) {
  const kind = CITE_KIND[type];
  if (!kind || !title || !canonical) return null;
  const year = /^(\d{4})/.exec(String(record?.date ?? ''))?.[1];
  const providers = type === 'maps' ? [record?.provider].flat().filter(Boolean).join(', ') : '';
  return { who: providers || 'Civgraph', title, year: type === 'maps' || type === 'elections' ? year : undefined, kind, url: canonical, accessed };
}
