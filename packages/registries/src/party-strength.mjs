/**
 * The browser's view of the party-strength facts (data/elections/parties/party-strength.json, the
 * checked states of the parties the journal articles print; owner's yes of 18 Dec 2026, w59-seats):
 * what the Elections app's body and council pages show, and nothing else. The check's working, the
 * extraction fact ids and the citations' kinds stay in the facts file. Each party a snapshot names
 * comes with the labels its Browse page is found by (party_registry.json: name, short name and
 * aliases, packages/core/src/party-browse-slugs.mjs). Pure: unit test elections-app-party-strength.test.mjs.
 */

/**
 * @typedef {import('@civgraph/types').PartyStrengthDocument} PartyStrengthDocument
 * @typedef {PartyStrengthDocument['snapshots'][number]} PartyStrength
 * @typedef {{ id: string, name?: string, shortName?: string | null, aliases?: Array<string | { string?: string, corrupted?: boolean } | null> }} RegistryParty
 * @typedef {import('./browser/party-strength-facts.mjs').PartyStrength} BrowserStrength
 * @typedef {import('./browser/party-strength-facts.mjs').PartyStrengthParty} BrowserStrengthParty
 * @typedef {{ snapshots: BrowserStrength[], parties: BrowserStrengthParty[] }} BrowserPartyStrength
 * @typedef {{ resolve: (label: string) => { id: string }, nameOf: (id: string) => string | null }} SiteParties
 *   the site's party resolver (packages/registries/src/party-resolver.mjs), or the part of it used here
 */

/**
 * The name the site shows a party by (owner, 18 Dec 2026: Civgraph's own party names, "Fianna Fáil",
 * never a table's spelling): the party resolver's name for the party itself, else for the first of
 * its registry names and aliases the resolver knows as a party, as the results, the council control
 * tables and the party's Browse page show it (labour-party-ireland: "Irish Labour"; green-ie: "Green").
 * A party the registry entities lack (workers-and-unemployed-action-group, a party of the results) by
 * its own id. Null when the resolver knows none of them.
 * @param {SiteParties} site @param {string} id @param {RegistryParty | undefined} entity
 * @returns {string | null}
 */
export function sitePartyName(site, id, entity) {
  const own = site.nameOf(id);
  if (own) return own;
  const labels = entity ? [entity.name, entity.shortName, ...(entity.aliases || []).map((a) => (typeof a === 'string' ? a : a && !a.corrupted ? a.string : null))] : [];
  for (const label of labels) {
    const name = label ? site.nameOf(site.resolve(label).id) : null;
    if (name) return name;
  }
  return null;
}

/**
 * @param {Partial<PartyStrengthDocument>} doc  the facts file
 * @param {RegistryParty[]} registry  party_registry.json entities
 * @param {Array<{ body?: string, name: string }>} jurisdictions  the jurisdictions registry's, whose `body` names an area
 * @param {SiteParties} site  the site's party resolver: the name each party is shown by
 * @returns {BrowserPartyStrength}
 */
export function browserPartyStrength(doc, registry, jurisdictions, site) {
  const areaName = new Map(jurisdictions.filter((j) => j.body).map((j) => [j.body, j.name]));
  const snapshots = (doc.snapshots || []).map((s) => /** @type {BrowserStrength} */ ({
    id: s.id,
    body: s.body,
    ...(s.council ? { council: s.council } : {}),
    ...(s.area ? { area: s.area, areaName: areaName.get(s.area) || s.area } : {}),
    date: s.date,
    precision: s.precision,
    total: s.total,
    ...(s.vacant ? { vacant: s.vacant } : {}),
    ...(s.basis ? { basis: s.basis } : {}),
    ...(s.note ? { note: s.note } : {}),
    seats: s.seats.map(({ printedAs, kind, partyId, seats }) => ({ printedAs, kind, ...(partyId ? { partyId } : {}), seats })),
    citations: s.citations.map(({ title, page, url, note }) => ({ title, ...(page ? { page } : {}), ...(url ? { url } : {}), ...(note ? { note } : {}) })),
  }));
  const used = new Set(snapshots.flatMap((s) => s.seats.flatMap((r) => (r.partyId ? [r.partyId] : []))));
  const entities = new Map(registry.map((e) => [e.id, e]));
  const parties = [...used].map((id) => {
    const e = entities.get(id);
    const siteName = sitePartyName(site, id, e);
    if (!siteName) throw new Error(`party-strength: the party ${id} has no name on the site (party resolver)`);
    return {
      id,
      name: e?.name || siteName,
      siteName,
      ...(e?.shortName ? { shortName: e.shortName } : {}),
      // The plain aliases (a corrupted spelling of the records finds no page).
      aliases: (e?.aliases || []).flatMap((a) => (typeof a === 'string' ? [a] : (a && a.string && !a.corrupted ? [a.string] : []))),
    };
  }).sort((a, b) => a.id.localeCompare(b.id));
  return { snapshots, parties };
}
