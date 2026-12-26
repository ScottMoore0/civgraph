// A party registry id's Browse page slug (party_registry.json id -> data/browse/parties.json slug),
// the page a row's party opens, and the label folding both match by. Pure, no imports: the Browse and graph builds use it
// (scripts/lib/facts-model.mjs re-exports it), and so does the Elections app's party-strength
// table, served at /pkg/ (w59-seats, 18 Dec 2026). Unit tests: the facts model.test.mjs and
// elections-app-party-strength.test.mjs.

/**
 * Folded as build-browse-indexes.mjs normalizeName folds the party-names.json keys.
 * @param {string | null | undefined} value
 */
export function normalizeLabel(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** @type {WeakMap<object, Set<string>>} the party pages a names list knows, worked out once a list */
const pagesOf = new WeakMap();

/**
 * The Browse page of the party a row stands under: the party's record where the row carries it,
 * else what its wording names. One wording can be two records' ("Protestant Unionist": the party
 * of 1966-71, and the label of 1985-97), so the record is asked first (26 Dec 2026).
 * @param {Record<string, string> | null | undefined} names  folded label -> Browse slug (party-names.json, /_api/parties?view=names)
 * @param {unknown} label  the wording shown
 * @param {{ partyId?: unknown, partySlug?: unknown } | null} [row]  partyId: the party the results count the row under;
 *   partySlug: its page, which the Browse build gives a row only where the wording would open another
 * @returns {string | null}
 */
export function partyPageSlug(names, label, row) {
  if (!names) return null;
  let pages = pagesOf.get(names);
  if (!pages) pagesOf.set(names, pages = new Set(Object.values(names)));
  for (const id of [row?.partySlug, row?.partyId]) if (id && pages.has(String(id))) return String(id);
  return names[normalizeLabel(String(label ?? ''))] || null;
}

/**
 * A party's record in person_card_parties, beside the names the cards print: no printed name has
 * this form. `/_api/persons?party=id:<slug>` finds the people counted under it, whatever their
 * labels say.
 * @param {string} slug
 */
export const partyRecordKey = (slug) => `id:${slug}`;

/**
 * The party pages a person's contests are counted under, each once: by the record where a contest
 * carries it, else by its wording; and any name the card lists that no contest of it has.
 * @param {{ elections?: unknown, parties?: unknown }} card
 * @param {Record<string, string> | null | undefined} names  folded label -> Browse slug
 * @returns {string[]}
 */
export function personPartyPages(card, names) {
  const rows = /** @type {{ party?: unknown, partySlug?: unknown }[]} */ (Array.isArray(card.elections) ? card.elections : []).filter((row) => row?.party);
  const shown = new Set(rows.map((row) => row.party));
  const others = /** @type {{ name?: unknown }[]} */ (Array.isArray(card.parties) ? card.parties : []).map((party) => party?.name).filter((name) => name && !shown.has(name));
  const pages = [...rows.map((row) => partyPageSlug(names, row.party, row)), ...others.map((name) => partyPageSlug(names, name))];
  return [...new Set(pages.filter((slug) => slug !== null))];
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
