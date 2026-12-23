/**
 * The data of a server-rendered register-of-interests page (Browse review phase 2, 28 Nov 2026):
 * the entry's full record, register_entries.detail (its interests' texts and sources), which its
 * card (the list's summary) does not hold. Read once per page; templates never query.
 */
import { RECORD_PAGE_QUERIES } from '../queries/record-pages.js';
import { withDetail } from './record-detail.js';

/**
 * The entry's full record merged over its card (the card's fields kept where the full record has
 * none), or the card alone when the full record cannot be read.
 * @template {Record<string, unknown>} T
 * @param {import('@civgraph/storage/store.js').RecordStore | D1Database} source
 * @param {T} card  the entry's card, as the page found it (its slug is the canonical one)
 * @returns {Promise<T & Record<string, unknown>>}
 */
export function loadRegisterInterestPage(source, card) {
  return withDetail(source, card, RECORD_PAGE_QUERIES.registerDetail);
}
