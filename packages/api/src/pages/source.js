/**
 * The data of a server-rendered source page: the source's full record, sources.detail (its
 * references, downloads, Internet Archive link, facts, dates and every related record), which its
 * card does not hold. Read once per page; templates never query.
 */
import { RECORD_PAGE_QUERIES } from '../queries/record-pages.js';
import { withDetail } from './record-detail.js';

/**
 * The source's full record merged over its card, or the card alone when it cannot be read.
 * @template {Record<string, unknown>} T
 * @param {import('@civgraph/storage/store.js').RecordStore | D1Database} source
 * @param {T} card
 * @returns {Promise<T & Record<string, unknown>>}
 */
export function loadSourcePage(source, card) {
  return withDetail(source, card, RECORD_PAGE_QUERIES.sourceDetail);
}
