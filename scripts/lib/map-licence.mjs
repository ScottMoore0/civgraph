/**
 * A map's licence, attribution statement and source credits, as the Browse map page shows them.
 *
 * The catalogue (data/database/maps.json) spells a licence several ways ("CC-BY-4.0",
 * "CC BY 4.0", "OGL v3.0", "Open Government Licence v3.0", "CC-BY-SA-4.0") under two keys
 * (`licence`, `license`), with its link under `licenceUrl` or `licenseUrl` and a note under
 * `licenceNote` or `licenseNote`. buildMaps() in scripts/build/build-browse-indexes.mjs used to
 * drop all of them, with `attribution` and `sourceCredits`; this reads them into one shape:
 *
 *   licence        { name, url?, page }  the licence by its usual name, its own terms page,
 *                  and the section of Civgraph's Licence page (/pages/about#licence) for it
 *   licenceNote    the catalogue's note on how the licence applies
 *   attribution    the statement the licence asks a reuser to give
 *   sourceCredits  the bodies and people the map's sources come from
 *
 * The Licence page's sections are the source ledger's rights values (build-licence-page.mjs
 * RIGHTS), with ids "rights-<value in lower case>".
 *
 * A map that records no licence takes one from its providers' standing licences, or its source
 * map's (scripts/lib/provider-licences.mjs, data/database/provider-licences.json; owner decision
 * D1, 29 Nov 2026) when the caller passes a resolver: `licenceBasis` says which ('own', 'derived'
 * or 'standing'), and a standing licence links to its row of the Licence page's table
 * ("standing-<entry id>"). A map whose providers' licences differ is under each of them
 * (`licences`, each with the providers it covers), and the sources its credits name keep their
 * own licences (`sourceLicences`) (owner, 29 Nov 2026).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { licenceRights } from '@civgraph/core/licence-rights.mjs';
import { RIGHTS } from '../build/build-licence-page.mjs';
import { licenceResolver } from './provider-licences.mjs';

/** The table of standing licences by provider (owner decision D1, 29 Nov 2026). */
export const STANDING_LICENCES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'database', 'provider-licences.json');

/**
 * The standing-licence resolver for a catalogue's maps, over the table on disk.
 * @param {import('./provider-licences.mjs').LicensableMap[]} maps  every map of data/database/maps.json
 * @param {string} [file]
 */
export function catalogueLicenceResolver(maps, file = STANDING_LICENCES) {
  const table = JSON.parse(readFileSync(file, 'utf8'));
  return licenceResolver(table, new Map(maps.map((m) => [String(m.id), m])));
}

// Which licence a text names is the core package's (also read by the map image export).
export { licenceRights };

/** The Licence section of the About page (the Licence page until 18 Dec 2026, owner approval). */
export const LICENCE_PAGE = '/pages/about#licence';
/** The page the Licence section is on: a part of it is this with its own anchor. */
const LICENCE_ON = '/pages/about';

/**
 * The usual name of a licence written in one of its common spellings, keyed by the spelling in
 * lower case with hyphens and spaces folded to one space.
 */
const NAMES = new Map([
  ['cc by 4.0', 'CC BY 4.0'],
  ['cc by', 'CC BY 4.0'],
  ['creative commons attribution 4.0', 'CC BY 4.0'],
  ['cc by sa 4.0', 'CC BY-SA 4.0'],
  ['creative commons attribution share alike 4.0', 'CC BY-SA 4.0'],
  ['ogl', 'Open Government Licence v3.0'],
  ['ogl v3.0', 'Open Government Licence v3.0'],
  ['ogl 3.0', 'Open Government Licence v3.0'],
  ['open government licence v3.0', 'Open Government Licence v3.0'],
  ['uk open government licence (ogl)', 'Open Government Licence v3.0'],
  ['cc0', 'CC0 1.0'],
  ['cc0 1.0', 'CC0 1.0'],
  ['odbl', 'Open Database Licence (ODbL)'],
  ['odbl 1.0', 'Open Database Licence (ODbL)'],
]);

/** @param {string} text */
function fold(text) {
  return text.toLowerCase().replace(/[\s-]+/g, ' ').trim();
}

/** @param {unknown} value @returns {string} */
function clean(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

/**
 * A licence as Browse shows it.
 * @param {unknown} raw  the catalogue's licence text
 * @param {unknown} [url]  the catalogue's link to the licence terms
 * @returns {{ name: string, url?: string, page: string } | null}
 */
export function licenceDisplay(raw, url) {
  const text = clean(raw);
  if (!text) return null;
  const rights = licenceRights(text);
  const terms = clean(url) || (rights && /** @type {Record<string, { url?: string }>} */ (RIGHTS)[rights]?.url) || '';
  return {
    name: NAMES.get(fold(text)) || text,
    ...(/^https?:\/\//.test(terms) ? { url: terms } : {}),
    page: rights ? `${LICENCE_ON}#rights-${rights.toLowerCase()}` : `${LICENCE_ON}#sources`,
  };
}

/**
 * @typedef {{
 *   licence?: unknown, license?: unknown, licenceUrl?: unknown, licenseUrl?: unknown,
 *   licenceNote?: unknown, licenseNote?: unknown, attribution?: unknown, sourceCredits?: unknown
 * } & import('./provider-licences.mjs').LicensableMap} MapRightsFields
 */

/**
 * @typedef {{ name: string, url?: string, page: string }} LicenceShown
 * @typedef {LicenceShown & { credit: string[] }} CreditedLicence  a licence with the providers or
 *   sources it covers
 */

/**
 * The licence, attribution and source credits of one catalogue map, each null or empty when the
 * map records none. A map under more than one licence (its providers' standing licences differ)
 * has `licence` null and each licence, with the providers it covers, in `licences`; the sources
 * its credits name are listed under their own licences in `sourceLicences`.
 * @param {MapRightsFields} map
 * @param {((map: MapRightsFields) => import('./provider-licences.mjs').LicenceResolution) | null} [resolve]
 *   the standing-licence resolver (provider-licences.mjs licenceResolver); without it only the
 *   map's own licence is read
 * @returns {{ licence: LicenceShown | null, licences: CreditedLicence[], sourceLicences: CreditedLicence[], licenceBasis: import('./provider-licences.mjs').LicenceBasis | null, licenceNote: string | null, attribution: string | null, sourceCredits: string[] }}
 */
export function mapRights(map, resolve = null) {
  const credits = Array.isArray(map.sourceCredits) ? map.sourceCredits : [map.sourceCredits];
  const own = licenceDisplay(map.licence ?? map.license, map.licenceUrl ?? map.licenseUrl);
  const resolved = !own && resolve ? resolve(map) : null;
  const found = resolved && 'parts' in resolved ? resolved : null;
  /** @param {import('./provider-licences.mjs').LicencePart} part @returns {CreditedLicence} */
  const shown = (part) => {
    const display = /** @type {LicenceShown} */ (licenceDisplay(part.licence, part.licenceUrl));
    // A licence one row of the table gives links that row of the Licence page.
    if (part.entries.length === 1) display.page = `${LICENCE_ON}#standing-${part.entries[0]}`;
    return { ...display, credit: part.providers };
  };
  const parts = found ? found.parts.map(shown) : [];
  const single = parts.length === 1 ? /** @type {CreditedLicence} */ (parts[0]) : null;
  return {
    licence: own || (single ? { name: single.name, ...(single.url ? { url: single.url } : {}), page: single.page } : null),
    licences: parts.length > 1 ? parts : [],
    sourceLicences: found ? found.sources.map(shown) : [],
    licenceBasis: own ? 'own' : found ? found.basis : null,
    licenceNote: clean(map.licenceNote ?? map.licenseNote) || null,
    attribution: clean(map.attribution) || null,
    sourceCredits: [...new Set(credits.map(clean).filter(Boolean))],
  };
}

/** maps.json fields that are notes for the owner only, never published (owner, 29 Nov 2026). */
export const INTERNAL_MAP_FIELDS = ['licenceReview', 'hiddenReason'];

/**
 * A maps.json record without the owner's internal notes, for the Browse raw view.
 * @template {object} T
 * @param {T} map
 * @returns {T}
 */
export function withoutInternalNotes(map) {
  const copy = /** @type {Record<string, unknown>} */ ({ ...map });
  for (const field of INTERNAL_MAP_FIELDS) delete copy[field];
  return /** @type {T} */ (copy);
}
