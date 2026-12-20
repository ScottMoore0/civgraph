/**
 * The party strength of a body or a council between elections (owner's yes of 18 Dec 2026,
 * w59-seats): the checked states of the parties a cited table printed (data/elections/parties/
 * party-strength.json, through its browser slice), shown on the body's page (/elections/body/<slug>/)
 * and the council's (/elections/control/?council=<id>). Pure: picks a page's snapshots and shapes
 * each into its table; views/party-strength.js draws them. Unit test elections-app-party-strength.test.mjs.
 */
import { browsePartySlugResolver } from '../../../pkg/core/src/party-browse-slugs.mjs';
import { fill } from './bodies-text.js';
import { fmtDate } from './format.js';
import { partyBrowseUrl } from './place-urls.js';

/**
 * @typedef {import('../../../pkg/registries/src/browser/party-strength-facts.mjs').PartyStrength} PartyStrength
 * @typedef {import('../../../pkg/registries/src/browser/party-strength-facts.mjs').PartyStrengthParty} PartyStrengthParty
 * @typedef {{ label: string, printedAs: string, kind: 'party' | 'independents' | 'others', partyId: string | null, slug: string | null, seats: number, href: string | null }} StrengthRow
 * @typedef {{
 *   id: string, title: string, area: string | null, rows: StrengthRow[], vacant: number, total: number,
 *   basis: string | null, note: string | null, printed: string | null, citations: PartyStrength['citations'],
 * }} StrengthTable
 */

/** The words of the tables (each a line of data/i18n/strings/elections.txt, R10). */
export const STRENGTH_TEXT = Object.freeze({
  heading: 'Party strength between elections',
  lead: 'The seats each party held on a date, as a table in the cited source printed them. Each table was checked against a second record of the same date.',
  onDay: 'Party strength on {date}',
  inMonth: 'Party strength in {date}',
  areaOnly: 'The seats in {area} only.',
  party: 'Party',
  seats: 'Seats',
  vacant: 'Vacant',
  total: 'Total',
  source: 'Source',
  page: 'p. {page}',
  printed: 'The source prints {list}.',
  printedItem: '“{printed}” for {name}',
});

/**
 * The snapshots a page shows, oldest first: a body's page those of the body as a whole (and of an
 * area of it, as the Northern Ireland seats in the Commons), never a council's; a council's page
 * those of that council.
 * @param {readonly PartyStrength[]} snapshots
 * @param {{ body: string } | { council: string }} page
 * @returns {PartyStrength[]}
 */
export function strengthOf(snapshots, page) {
  const mine = 'council' in page
    ? snapshots.filter((s) => s.council === page.council)
    : snapshots.filter((s) => s.body === page.body && !s.council);
  return [...mine].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

/** Parties first, most seats first (the printed order kept between equals), then independents, then others. */
const KIND_ORDER = { party: 0, independents: 1, others: 2 };

/**
 * A party id's name on the site (owner, 18 Dec 2026: Civgraph's own party names, "Fianna Fáil", never
 * a source's spelling): the party resolver's, as the results and the council control tables show it
 * (packages/registries/src/party-strength.mjs, sitePartyName), or null for a party the slice lacks.
 * @param {readonly PartyStrengthParty[]} parties
 * @returns {(partyId: string | null | undefined) => string | null}
 */
export function strengthNames(parties) {
  const byId = new Map(parties.map((p) => [p.id, p.siteName]));
  return (partyId) => (partyId ? byId.get(partyId) || null : null);
}

/**
 * One snapshot as its table: its title, its rows in order, each party by its registry name with its
 * Browse page (where the party has one), the vacant seats, the total, the table's stated basis, note
 * and citations, and the source's own wording where it differs from the registry's names. A row
 * the registry has no party for (a grouping, independents, others) keeps the source's wording.
 * @param {PartyStrength} s
 * @param {(partyId: string | null | undefined) => string | null} slugOf  a party id's Browse slug, or null
 * @param {(partyId: string | null | undefined) => string | null} nameOf  a party id's registry name, or null
 * @returns {StrengthTable}
 */
export function strengthTable(s, slugOf, nameOf) {
  const rows = s.seats
    .map((r, i) => ({ r, i }))
    .sort((a, b) => KIND_ORDER[a.r.kind] - KIND_ORDER[b.r.kind] || (a.r.kind === 'party' ? b.r.seats - a.r.seats : 0) || a.i - b.i)
    .map(({ r }) => {
      const slug = r.partyId ? slugOf(r.partyId) : null;
      const label = (r.kind === 'party' && nameOf(r.partyId)) || r.printedAs;
      return { label, printedAs: r.printedAs, kind: r.kind, partyId: r.partyId || null, slug, seats: r.seats, href: slug ? partyBrowseUrl(slug) : null };
    });
  const renamed = rows.filter((r) => r.label !== r.printedAs).map((r) => fill(STRENGTH_TEXT.printedItem, { printed: r.printedAs, name: r.label }));
  return {
    id: s.id,
    title: fill(s.precision === 'day' ? STRENGTH_TEXT.onDay : STRENGTH_TEXT.inMonth, { date: s.precision === 'year' ? s.date.slice(0, 4) : fmtDate(s.date) }),
    area: s.area ? fill(STRENGTH_TEXT.areaOnly, { area: s.areaName || s.area }) : null,
    rows,
    vacant: s.vacant || 0,
    total: s.total,
    basis: s.basis || null,
    note: s.note || null,
    printed: renamed.length ? fill(STRENGTH_TEXT.printed, { list: renamed.join('; ') }) : null,
    citations: s.citations,
  };
}

/**
 * A party id's Browse slug from the parties' name list (/_api/parties?view=names: folded label ->
 * slug), by the party's id where it is a page's slug, else by its registry name, short name or
 * aliases (packages/core/src/party-browse-slugs.mjs, as the Browse build finds them).
 * @param {readonly PartyStrengthParty[]} parties
 * @param {Record<string, string>} names
 * @returns {(partyId: string | null | undefined) => string | null}
 */
export function strengthSlugs(parties, names) {
  return browsePartySlugResolver([...parties], names, new Set(Object.values(names)));
}

/**
 * A citation's page and table, as written after its title ("p. 26, Table 2.1").
 * @param {PartyStrength['citations'][number]} c
 */
export function citationPlace(c) {
  return [c.page ? fill(STRENGTH_TEXT.page, { page: c.page }) : '', c.note || ''].filter(Boolean).join(', ');
}
