/**
 * The licence of a catalogue map that records none of its own, from the standing licences of its
 * providers (data/database/provider-licences.json; owner decision D1, 29 Nov 2026).
 *
 * The rule, in order:
 *
 *   1. own       the map's own `licence` (or `license`) always wins;
 *      held      a map whose licence is left blank on purpose, with the reason in its
 *                `licenceReview` (kept off the site), gets none: no standing licence is inferred
 *                for it (owner, 29 Nov 2026: the OPW and GSI flood maps and the West Fermanagh
 *                habitat map, whose publishers' terms are not open);
 *   2. derived   a derived edition (`cloneOf`) takes its source map's licence, resolved by the
 *                same rule;
 *   3. standing  every provider of the map, and every listed provider its `sourceCredits` name,
 *                has an entry in the table, and each entry's `sourceHosts` (when it has any) is
 *                matched by a link of the map (references, downloads, source downloads; an
 *                archived copy counts as a link to the page it copies). A `sourceHosts` value with
 *                a path ("host/path") is matched only by links under that path.
 *
 * A map whose providers' licences differ is under each of them, part by part (owner, 29 Nov
 * 2026): `parts` lists each licence with the providers it covers, and `licence` is set only when
 * there is one part. A derived edition's own providers must agree with its source map's licences.
 *
 * A source the credits name ("Derived from Paddy Matthews' maps") is credited under its own
 * licence (`sources`), which must be the map's licence or one a ShareAlike map may take in (CC BY
 * 4.0 into CC BY-SA 4.0: the owner's decision of 29 Nov 2026 for Scott Moore's maps assembled from
 * Paddy Matthews' DED maps; confirmed for Paddy Matthews' CC BY 4.0 by the owner on 4 Dec 2026).
 *
 * Anything else gets none: a provider with no entry (or whose entry's hosts the map does not link
 * to), or sources or a source map whose licences do not fit, is listed for the owner (`reason`),
 * never chosen for.
 *
 * Pure: the table and the maps come in as arguments (the builds read the files).
 */

/**
 * @typedef {{ id: string, names: string[], licence: string, licenceUrl?: string, sourceHosts?: string[], appliesTo?: string,
 *   citations?: { label: string, url?: string, says?: string }[], checked?: string }} StandingEntry
 * @typedef {{ schemaVersion?: number, asOf?: string, providers: StandingEntry[] }} StandingTable
 * @typedef {{ id?: unknown, licence?: unknown, license?: unknown, provider?: unknown, cloneOf?: unknown,
 *   sourceCredits?: unknown, references?: unknown, downloads?: unknown, sourceDownloads?: unknown, licenceReview?: unknown }} LicensableMap
 * @typedef {'own' | 'derived' | 'standing'} LicenceBasis
 * @typedef {'no-provider' | 'not-in-table' | 'not-from-portal' | 'mixed' | 'held'} NoLicenceReason
 * @typedef {{ licence: string, licenceUrl?: string, providers: string[], entries: string[] }} LicencePart
 *   one licence of a map, with the providers (or credited sources) it covers and their table entries
 * @typedef {{ licence: string | null, basis: LicenceBasis, entries: string[], parts: LicencePart[], sources: LicencePart[] }} LicenceFound
 *   `licence` is the one licence, or null when `parts` holds more than one
 * @typedef {{ licence: null, reason: NoLicenceReason, providers: string[], licences?: string[] }} LicenceFailure
 * @typedef {LicenceFound | LicenceFailure} LicenceResolution
 */

/**
 * Licences a ShareAlike map may take its sources in under, by licenceKey (owner, 29 Nov 2026).
 * @type {Record<string, string[]>}
 */
const SHARE_ALIKE_TAKES = { 'cc by sa 4.0': ['cc by 4.0'] };

/** @param {unknown} value @returns {string} */
const text = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

/** @param {unknown} value @returns {string[]} */
const list = (value) => (Array.isArray(value) ? value : value == null ? [] : [value]).map(text).filter(Boolean);

/**
 * A licence's usual spelling folded, so "CC-BY-4.0" and "CC BY 4.0" agree.
 * @param {string} licence
 */
export function licenceKey(licence) {
  const folded = licence.toLowerCase().replace(/[\s-]+/g, ' ').trim();
  if (/^(ogl|open government licence)( v?3(\.0)?)?$/.test(folded) || folded === 'uk open government licence (ogl)') return 'ogl 3.0';
  return folded;
}

/**
 * Every web address a map links to (its references, downloads and source downloads), as
 * "host/path" without the scheme; an archived copy (web.archive.org/web/<time>/<address>) also
 * as the address it copies.
 * @param {LicensableMap} map
 * @returns {string[]}
 */
export function linkedAddresses(map) {
  /** @type {Set<string>} */
  const found = new Set();
  /** @param {string} value */
  const add = (value) => {
    try {
      const url = new URL(value);
      found.add(`${url.hostname.toLowerCase()}${url.pathname}`);
      const copied = url.hostname.toLowerCase() === 'web.archive.org' ? /^\/web\/[^/]+\/(https?:\/\/.+)$/i.exec(`${url.pathname}${url.search}`) : null;
      if (copied?.[1]) add(copied[1]);
    } catch { /* not an address */ }
  };
  /** @param {unknown} value */
  const walk = (value) => {
    if (typeof value === 'string') {
      if (/^https?:\/\//i.test(value)) add(value);
    } else if (Array.isArray(value)) {
      for (const item of value) walk(item);
    } else if (value && typeof value === 'object') {
      for (const item of Object.values(value)) walk(item);
    }
  };
  walk(map.references);
  walk(map.downloads);
  walk(map.sourceDownloads);
  return [...found];
}

/**
 * The hosts a map links to (linkedAddresses, host only).
 * @param {LicensableMap} map
 * @returns {Set<string>}
 */
export function linkedHosts(map) {
  return new Set(linkedAddresses(map).map((address) => /** @type {string} */ (address.split('/')[0])));
}

/**
 * Whether a link is to one of the given hosts (or a subdomain of one), or, for a value with a
 * path ("host/path"), under that path.
 * @param {string[]} addresses  linkedAddresses
 * @param {string[]} wanted
 */
function linksTo(addresses, wanted) {
  return addresses.some((address) => {
    const host = /** @type {string} */ (address.split('/')[0]);
    return wanted.some((w) => {
      const want = w.toLowerCase();
      if (want.includes('/')) return address.toLowerCase().startsWith(want);
      return host === want || host.endsWith(`.${want}`);
    });
  });
}

/**
 * The table's entry for each provider name.
 * @param {StandingTable} table
 * @returns {Map<string, StandingEntry>}
 */
export function entriesByName(table) {
  /** @type {Map<string, StandingEntry>} */
  const byName = new Map();
  for (const entry of table.providers || []) for (const name of entry.names || []) byName.set(text(name), entry);
  return byName;
}

/**
 * The table's providers a map's source credits name ("Derived from Paddy Matthews' district
 * electoral division maps; ..."), other than its own providers.
 * @param {LicensableMap} map
 * @param {Map<string, StandingEntry>} byName
 * @param {string[]} providers
 */
function creditedProviders(map, byName, providers) {
  const credits = list(map.sourceCredits).join(' ; ');
  return [...byName.keys()].filter((name) => !providers.includes(name) && credits.includes(name));
}

/**
 * A resolver over one table and one catalogue: `resolve(map)` is the map's licence and how it was
 * found, or none and why. Derived editions are followed through `cloneOf` (a loop resolves to none).
 * @param {StandingTable} table
 * @param {Map<string, LicensableMap>} mapsById
 */
export function licenceResolver(table, mapsById) {
  const byName = entriesByName(table);
  /** @type {Map<string, LicenceResolution>} */
  const memo = new Map();

  /**
   * The standing licence of each named provider, as parts: one per licence, in the order the
   * providers first name it.
   * @param {string[]} names  providers, every one in the table
   * @returns {LicencePart[]}
   */
  function partsOf(names) {
    /** @type {Map<string, LicencePart>} */
    const parts = new Map();
    for (const name of names) {
      const entry = /** @type {StandingEntry} */ (byName.get(name));
      const key = licenceKey(entry.licence);
      const part = parts.get(key) || { licence: entry.licence, ...(entry.licenceUrl ? { licenceUrl: entry.licenceUrl } : {}), providers: [], entries: [] };
      if (!part.providers.includes(name)) part.providers.push(name);
      if (!part.entries.includes(entry.id)) part.entries.push(entry.id);
      parts.set(key, part);
    }
    return [...parts.values()];
  }

  /**
   * @param {LicensableMap} map
   * @param {Set<string>} [seen]
   * @returns {LicenceResolution}
   */
  function resolve(map, seen = new Set()) {
    const id = text(map.id);
    if (id && memo.has(id)) return /** @type {LicenceResolution} */ (memo.get(id));
    const own = text(map.licence ?? map.license);
    const providers = list(map.provider);
    /** @type {LicenceResolution} */
    let result;
    if (own) {
      result = { licence: own, basis: 'own', entries: [], parts: [{ licence: own, providers, entries: [] }], sources: [] };
    } else if (text(map.licenceReview)) {
      result = { licence: null, reason: 'held', providers };
    } else {
      const sourceId = text(map.cloneOf);
      const source = sourceId && !seen.has(sourceId) ? mapsById.get(sourceId) : undefined;
      const derived = source ? resolve(source, new Set([...seen, id])) : null;
      const derivedParts = derived && 'parts' in derived ? derived.parts : [];
      const credited = creditedProviders(map, byName, providers);
      const named = [...providers, ...credited];
      const links = linkedAddresses(source ? { references: [map.references, source.references], downloads: [map.downloads, source.downloads], sourceDownloads: [map.sourceDownloads, source.sourceDownloads] } : map);
      const missing = named.filter((name) => !byName.has(name));
      const offPortal = named.filter((name) => {
        const entry = byName.get(name);
        return entry?.sourceHosts?.length ? !linksTo(links, entry.sourceHosts) : false;
      });
      /** @type {LicenceFailure | null} */
      const failure = missing.length ? { licence: null, reason: 'not-in-table', providers: missing }
        : offPortal.length ? { licence: null, reason: 'not-from-portal', providers: offPortal }
          : null;
      /** @type {LicencePart[]} */
      let parts = [];
      /** @type {LicenceBasis} */
      let basis = 'standing';
      if (!failure && providers.length) {
        parts = partsOf(providers);
        // A derived edition's own providers must agree with its source map's licences.
        const keys = new Set(parts.map((p) => licenceKey(p.licence)));
        if (derivedParts.some((p) => !keys.has(licenceKey(p.licence)))) {
          result = { licence: null, reason: 'mixed', providers: named, licences: [...new Set([...parts, ...derivedParts].map((p) => p.licence))] };
          if (id) memo.set(id, result);
          return result;
        }
        if (derivedParts.length) basis = 'derived';
      } else if (derivedParts.length) {
        // A derived edition whose own providers are not in the table takes its source map's licence.
        parts = derivedParts;
        basis = 'derived';
      }
      if (!parts.length) {
        result = failure || { licence: null, reason: named.length ? 'not-in-table' : 'no-provider', providers: named };
      } else {
        // Sources the credits name: each under its own licence, which must be the map's, or one a
        // ShareAlike map may take in (an attribution-only licence).
        const sources = credited.length && !failure ? partsOf(credited) : [];
        const keys = parts.map((p) => licenceKey(p.licence));
        const accepted = (/** @type {LicencePart} */ s) => keys.includes(licenceKey(s.licence))
          || (keys.length === 1 && SHARE_ALIKE_TAKES[/** @type {string} */ (keys[0])]?.includes(licenceKey(s.licence)));
        const refused = sources.filter((s) => !accepted(s));
        if (refused.length) {
          result = { licence: null, reason: 'mixed', providers: named, licences: [...new Set([...parts, ...refused].map((p) => p.licence))] };
        } else {
          result = {
            licence: parts.length === 1 ? /** @type {LicencePart} */ (parts[0]).licence : null,
            basis,
            entries: [...new Set(parts.flatMap((p) => p.entries))],
            parts,
            sources,
          };
        }
      }
    }
    if (id) memo.set(id, result);
    return result;
  }

  return resolve;
}
