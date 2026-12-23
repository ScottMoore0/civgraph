/**
 * A server-rendered record page's full record: the row's `detail` column (the whole record the
 * records build wrote), which its card (the list's summary: capped lists, counts in place of its
 * references and downloads) does not hold. Read once per page; templates never query. Used by the
 * register-of-interests page (Browse review phase 2, 28 Nov 2026) and the source page (w63-combined,
 * 23 Dec 2026: the source page had rendered the card, so a source showed none of its references,
 * downloads or Internet Archive link, and at most five related records).
 */
import { parseJson } from '../handlers/_records.js';
import { asStore } from '@civgraph/storage/d1.js';

/**
 * The full record merged over the card (the card's fields kept where the full record has none),
 * or the card alone when the full record cannot be read.
 * @template {Record<string, unknown>} T
 * @param {import('@civgraph/storage/store.js').RecordStore | D1Database} source
 * @param {T} card  the record's card, as the page found it (its slug is the canonical one)
 * @param {string} query  [slug] -> { detail }
 * @returns {Promise<T & Record<string, unknown>>}
 */
export async function withDetail(source, card, query) {
  const slug = typeof card?.['slug'] === 'string' ? card['slug'] : '';
  if (!slug) return card;
  try {
    const row = await asStore(source).first(query, [slug]);
    const detail = /** @type {Record<string, unknown> | null} */ (parseJson(row?.['detail'] ?? null));
    return detail && typeof detail === 'object' ? { ...card, ...detail, slug } : card;
  } catch {
    return card;
  }
}
