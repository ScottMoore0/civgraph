/**
 * The data of a server-rendered register-of-interests page (Browse review phase 2, 28 Nov 2026):
 * the entry's full record, register_entries.detail (its interests' texts and sources), which its
 * card (the list's summary) does not hold. Read once per page; templates never query.
 */
import { parseJson } from '../handlers/_records.js';
import { asStore } from '@civgraph/storage/d1.js';
import { RECORD_PAGE_QUERIES } from '../queries/record-pages.js';

/**
 * The entry's full record merged over its card (the card's fields kept where the full record has
 * none), or the card alone when the full record cannot be read.
 * @template {Record<string, unknown>} T
 * @param {import('@civgraph/storage/store.js').RecordStore | D1Database} source
 * @param {T} card  the entry's card, as the page found it (its slug is the canonical one)
 * @returns {Promise<T & Record<string, unknown>>}
 */
export async function loadRegisterInterestPage(source, card) {
  const slug = typeof card?.['slug'] === 'string' ? card['slug'] : '';
  if (!slug) return card;
  try {
    const row = await asStore(source).first(RECORD_PAGE_QUERIES.registerDetail, [slug]);
    const detail = /** @type {Record<string, unknown> | null} */ (parseJson(row?.['detail'] ?? null));
    return detail && typeof detail === 'object' ? { ...card, ...detail, slug } : card;
  } catch {
    return card;
  }
}
