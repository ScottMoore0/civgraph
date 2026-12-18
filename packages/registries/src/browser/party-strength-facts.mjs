// The party-strength slice as named exports, for the served page that imports it from /pkg/ (the
// Elections app's body and council pages, site/apps/elections/lib/party-strength.js): a page reaches a
// package module through a site/pkg/ shim, which is `export *` and so carries no default export.
import slice from './party-strength.mjs';

/**
 * One row as printed, one citation, one snapshot (its body, or council, or area of a body, and date),
 * and a party it names with the labels its Browse page is found by (packages/registries/src/party-strength.mjs).
 * @typedef {{ printedAs: string, kind: 'party' | 'independents' | 'others', partyId?: string, seats: number }} PartyStrengthRow
 * @typedef {{ title: string, page?: string, url?: string, note?: string }} PartyStrengthCitation
 * @typedef {{
 *   id: string, body: string, council?: string, area?: string, areaName?: string, date: string, precision: 'year' | 'month' | 'day',
 *   total: number, vacant?: number, basis?: string, note?: string, seats: PartyStrengthRow[], citations: PartyStrengthCitation[],
 * }} PartyStrength
 * @typedef {{ id: string, name: string, siteName: string, shortName?: string, aliases: string[] }} PartyStrengthParty  name: the registry's; siteName: the name the site shows it by
 */

/** The checked states of the parties, each with its body (or council, or area), date, rows and citations. @type {PartyStrength[]} */
export const strengthSnapshots = /** @type {PartyStrength[]} */ (slice.snapshots);
/** The parties they name, with the labels each one's Browse page is found by. @type {PartyStrengthParty[]} */
export const strengthParties = slice.parties;
