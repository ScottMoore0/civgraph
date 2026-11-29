/**
 * The licence of a catalogue map that records none of its own, from the standing licences of its
 * providers (data/database/provider-licences.json; owner decision D1, 29 Nov 2026).
 *
 * The rule, in order:
 *
 *   1. own       the map's own `licence` (or `license`) always wins;
 *   2. derived   a derived edition (`cloneOf`) takes its source map's licence, resolved by the
 *                same rule;
 *   3. standing  every provider of the map, and every listed provider its `sourceCredits` name,
 *                has an entry in the table, and each entry's `sourceHosts` (when it has any) is
 *                matched by a link of the map (references, downloads, source downloads);
 *
 * and the licences found by 2 and 3 must agree. A map whose providers or credited sources resolve
 * to different licences, or that has a provider with no entry (or whose entry's hosts it does not
 * link to), gets none: it is listed for the owner (`reason`), never chosen for.
 *
 * Pure: the table and the maps come in as arguments (the builds read the files).
 */

/**
 * @typedef {{ id: string, names: string[], licence: string, sourceHosts?: string[], appliesTo?: string,
 *   citations?: { label: string, url?: string, says?: string }[], checked?: string }} StandingEntry
 * @typedef {{ schemaVersion?: number, asOf?: string, providers: StandingEntry[] }} StandingTable
 * @typedef {{ id?: unknown, licence?: unknown, license?: unknown, provider?: unknown, cloneOf?: unknown,
 *   sourceCredits?: unknown, references?: unknown, downloads?: unknown, sourceDownloads?: unknown }} LicensableMap
 * @typedef {'own' | 'derived' | 'standing'} LicenceBasis
 * @typedef {'no-provider' | 'not-in-table' | 'not-from-portal' | 'mixed'} NoLicenceReason
 * @typedef {{ licence: string, basis: LicenceBasis, entries: string[] }
 *   | { licence: null, reason: NoLicenceReason, providers: string[], licences?: string[] }} LicenceResolution
 */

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
 * Every web address a map links to (its references, downloads and source downloads), as hosts.
 * @param {LicensableMap} map
 * @returns {Set<string>}
 */
export function linkedHosts(map) {
  /** @type {Set<string>} */
  const hosts = new Set();
  /** @param {unknown} value */
  const walk = (value) => {
    if (typeof value === 'string') {
      if (!/^https?:\/\//i.test(value)) return;
      try { hosts.add(new URL(value).hostname.toLowerCase()); } catch { /* not an address */ }
    } else if (Array.isArray(value)) {
      for (const item of value) walk(item);
    } else if (value && typeof value === 'object') {
      for (const item of Object.values(value)) walk(item);
    }
  };
  walk(map.references);
  walk(map.downloads);
  walk(map.sourceDownloads);
  return hosts;
}

/**
 * Whether a host is one of the given hosts or a subdomain of one.
 * @param {Set<string>} hosts
 * @param {string[]} wanted
 */
function linksTo(hosts, wanted) {
  return [...hosts].some((host) => wanted.some((w) => host === w.toLowerCase() || host.endsWith(`.${w.toLowerCase()}`)));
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
      result = { licence: own, basis: 'own', entries: [] };
    } else {
      /** @type {{ licence: string, basis: LicenceBasis, entries: string[] }[]} */
      const found = [];
      /** @type {LicenceResolution | null} */
      let failure = null;
      const sourceId = text(map.cloneOf);
      const source = sourceId && !seen.has(sourceId) ? mapsById.get(sourceId) : undefined;
      if (source) {
        const derived = resolve(source, new Set([...seen, id]));
        if (derived.licence) found.push({ licence: derived.licence, basis: 'derived', entries: derived.entries });
      }
      const named = [...providers, ...creditedProviders(map, byName, providers)];
      if (named.length) {
        const hosts = linkedHosts(source ? { references: [map.references, source.references], downloads: [map.downloads, source.downloads], sourceDownloads: [map.sourceDownloads, source.sourceDownloads] } : map);
        const missing = named.filter((name) => !byName.has(name));
        const offPortal = named.filter((name) => {
          const entry = byName.get(name);
          return entry?.sourceHosts?.length ? !linksTo(hosts, entry.sourceHosts) : false;
        });
        if (missing.length) failure = { licence: null, reason: 'not-in-table', providers: missing };
        else if (offPortal.length) failure = { licence: null, reason: 'not-from-portal', providers: offPortal };
        else {
          for (const name of named) {
            const entry = /** @type {StandingEntry} */ (byName.get(name));
            found.push({ licence: entry.licence, basis: 'standing', entries: [entry.id] });
          }
        }
      }
      const licences = [...new Map(found.map((f) => [licenceKey(f.licence), f.licence])).values()];
      if (licences.length > 1) {
        result = { licence: null, reason: 'mixed', providers: named, licences };
      } else if (licences.length === 1 && !(failure && !source)) {
        // A derived edition whose own providers are not in the table still takes its source's
        // licence; one whose providers are in the table must agree with it (checked above).
        const basis = found.some((f) => f.basis === 'derived') ? 'derived' : 'standing';
        result = { licence: /** @type {string} */ (licences[0]), basis, entries: [...new Set(found.flatMap((f) => f.entries))] };
      } else {
        result = failure || { licence: null, reason: named.length ? 'not-in-table' : 'no-provider', providers: named };
      }
    }
    if (id) memo.set(id, result);
    return result;
  }

  return resolve;
}
