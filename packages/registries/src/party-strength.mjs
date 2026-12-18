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
 */

/**
 * @param {Partial<PartyStrengthDocument>} doc  the facts file
 * @param {RegistryParty[]} registry  party_registry.json entities
 * @param {Array<{ body?: string, name: string }>} jurisdictions  the jurisdictions registry's, whose `body` names an area
 * @returns {BrowserPartyStrength}
 */
export function browserPartyStrength(doc, registry, jurisdictions) {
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
  const used = new Set(snapshots.flatMap((s) => s.seats.map((r) => r.partyId).filter(Boolean)));
  const parties = registry.filter((e) => used.has(e.id)).map((e) => ({
    id: e.id,
    name: e.name || e.id,
    ...(e.shortName ? { shortName: e.shortName } : {}),
    // The plain aliases (a corrupted spelling of the records finds no page).
    aliases: (e.aliases || []).flatMap((a) => (typeof a === 'string' ? [a] : (a && a.string && !a.corrupted ? [a.string] : []))),
  })).sort((a, b) => a.id.localeCompare(b.id));
  return { snapshots, parties };
}
