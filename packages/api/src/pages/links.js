/**
 * A record page's links to and from other records (Browse review phase 2, 28 Nov 2026), from
 * browse_links (packages/loader/src/ingest-browse-entities.mjs): what links here (incoming, a few
 * of each relation with their true totals) and the records this one links to (outgoing: a source's
 * publisher, a person's constituencies, an election's body). Read once per page; templates never
 * query. A database without the table (one built before migration 0008) gives no links, never an
 * error.
 */
import { asStore } from '@civgraph/storage/d1.js';
import { BROWSE_LINKS } from '../queries/browse-entities.js';

/**
 * @typedef {{ fromType: string, fromSlug: string, fromLabel: string, relation: string, year: number | null }} IncomingLink
 * @typedef {{ relation: string, fromType: string, n: number, items: IncomingLink[] }} IncomingGroup
 * @typedef {{ targetType: string, targetSlug: string, relation: string }} OutgoingLink
 * @typedef {{ incoming: IncomingGroup[], outgoing: OutgoingLink[] }} RecordLinks
 */

/** How many of each incoming group a page lists (the group's total is shown beside it). */
export const LINKS_PER_GROUP = 20;

/** No links: what a page gets when the table is missing or the lookup fails. */
export const NO_LINKS = Object.freeze(/** @type {RecordLinks} */ ({ incoming: [], outgoing: [] }));

/**
 * @param {import('@civgraph/storage/store.js').RecordStore | D1Database} source
 * @param {string} type  the record's page type (persons, constituencies, ...)
 * @param {string} slug  its canonical slug
 * @param {{ perGroup?: number }} [options]
 * @returns {Promise<RecordLinks>}
 */
export async function loadRecordLinks(source, type, slug, { perGroup = LINKS_PER_GROUP } = {}) {
  const db = asStore(source);
  try {
    const [counts, outgoing] = await Promise.all([
      /** @type {Promise<{ relation: string, fromType: string, n: number }[]>} */ (/** @type {unknown} */ (db.all(BROWSE_LINKS.counts, [type, slug]))),
      /** @type {Promise<OutgoingLink[]>} */ (/** @type {unknown} */ (db.all(BROWSE_LINKS.fromSource, [type, slug]))),
    ]);
    const incoming = await Promise.all(counts.filter((c) => Number(c.n) > 0).map(async (c) => ({
      relation: c.relation,
      fromType: c.fromType,
      n: Number(c.n),
      items: /** @type {IncomingLink[]} */ (/** @type {unknown} */ (await db.all(BROWSE_LINKS.forRelation, [type, slug, c.relation, c.fromType, perGroup]))),
    })));
    return { incoming, outgoing };
  } catch {
    return NO_LINKS;
  }
}
