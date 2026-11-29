/**
 * The data of a server-rendered party page beyond its card (Browse review phase 2, 29 Nov 2026):
 * the party's profile, party_cards.profile (its history, leaders and officers, lineage, seats and
 * votes by body, notable members and sources). Read once per page; templates never query. A
 * database without the column, or a party without a profile, gives the page without it.
 */
import { parseJson } from '../handlers/_records.js';
import { asStore } from '@civgraph/storage/d1.js';
import { RECORD_PAGE_QUERIES } from '../queries/record-pages.js';

/**
 * The party's profile, or null.
 * @param {import('@civgraph/storage/store.js').RecordStore | D1Database} source
 * @param {string | null | undefined} slug  the party's canonical slug (its card's)
 * @returns {Promise<Record<string, unknown> | null>}
 */
export async function loadPartyProfile(source, slug) {
  if (!slug) return null;
  try {
    const row = await asStore(source).first(RECORD_PAGE_QUERIES.partyProfile, [String(slug)]);
    const profile = parseJson(row?.['profile'] ?? null);
    return profile && typeof profile === 'object' && !Array.isArray(profile) ? /** @type {Record<string, unknown>} */ (profile) : null;
  } catch {
    return null;
  }
}
