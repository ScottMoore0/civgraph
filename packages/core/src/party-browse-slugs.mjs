// A party registry id's Browse page slug (party_registry.json id -> data/browse/parties.json slug),
// and the label folding it matches by. Pure, no imports: the Browse and graph builds use it
// (scripts/lib/facts-model.mjs re-exports it), and so does the Elections app's party-strength
// table, served at /pkg/ (w59-seats, 18 Dec 2026). Unit tests: tests/facts/model.test.mjs,
// tests/unit/elections-app-party-strength.test.mjs.

/**
 * Folded as build-browse-indexes.mjs normalizeName folds the party-names.json keys.
 * @param {string | null | undefined} value
 */
export function normalizeLabel(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * party_registry.json id -> the Browse party slug (data/browse/parties.json), or null. Browse
 * keys parties by label, the registry by identity, and the two coincide for most parties
 * (uup, alliance, fianna-fail); otherwise the registry entity's name and aliases are looked up
 * in party-names.json (label -> slug), as a candidacy's label is.
 * @param {{ id: string, name?: string, shortName?: string | null, aliases?: (string | { string?: string } | null)[] }[]} registryEntities
 *   party_registry.json entities
 * @param {Record<string, string>} partyNames  party-names.json: folded label -> Browse slug
 * @param {Set<string>} browseSlugs
 * @returns {(id: string | null | undefined) => string | null}
 */
export function browsePartySlugResolver(registryEntities, partyNames, browseSlugs) {
  const byId = new Map(registryEntities.map((e) => [e.id, e]));
  /** @type {Map<string, string | null>} */
  const cache = new Map();
  return (id) => {
    if (!id) return null;
    if (cache.has(id)) return /** @type {string | null} */ (cache.get(id));
    let slug = browseSlugs.has(id) ? id : null;
    const e = byId.get(id);
    if (!slug && e) {
      for (const label of [e.name, e.shortName, ...(e.aliases || []).map((a) => (typeof a === 'string' ? a : a?.string))]) {
        const hit = partyNames[normalizeLabel(label)];
        if (hit && browseSlugs.has(hit)) { slug = hit; break; }
      }
    }
    cache.set(id, slug);
    return slug;
  };
}
