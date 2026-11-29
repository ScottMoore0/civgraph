/**
 * Browse's entity pages (constituencies, bodies, publishers, places; Browse review phases 2 and 3,
 * 28 Nov 2026): one record's page JSON, and one page of a type's list, from D1 browse_entities
 * (packages/loader/src/ingest-browse-entities.mjs). Read once per page; templates never query.
 *
 * Absent and unknown are told apart, as for the other record types: a lookup answers null when
 * the record certainly does not exist (the table has rows, none of them this one), and undefined
 * when that cannot be told (no table, as in a database built before migration 0008, an empty one,
 * or a failed query), so an outage or an old database never turns real pages into 404s.
 */
import { asStore } from '@civgraph/storage/d1.js';
import { BROWSE_ENTITIES } from '../queries/browse-entities.js';

/**
 * @typedef {import('@civgraph/storage/store.js').RecordStore} RecordStore
 * @typedef {Record<string, unknown> & { slug: string, title: string }} EntityRecord
 *   a browse_entities detail (its fields are the type's; templates/records/<type>.js reads them)
 * @typedef {{ slug: string, title: string, yearFrom: number | null, yearTo: number | null, card: Record<string, unknown> }} EntityListItem
 * @typedef {{ type: string, total: number, page: number, perPage: number, items: EntityListItem[] }} EntityListPage
 */

/** How many rows a list page shows. */
export const ENTITY_LIST_PER_PAGE = 50;

/**
 * A JSON column's object, or null.
 * @param {unknown} text
 * @returns {Record<string, unknown> | null}
 */
function parseObject(text) {
  try {
    const value = JSON.parse(String(text ?? ''));
    return value && typeof value === 'object' && !Array.isArray(value) ? /** @type {Record<string, unknown>} */ (value) : null;
  } catch {
    return null;
  }
}

/**
 * Whether the database holds any entity rows: false for a missing or empty table.
 * @param {RecordStore} db
 * @returns {Promise<boolean>}
 */
async function hasEntities(db) {
  try {
    return Boolean(await db.first(BROWSE_ENTITIES.any));
  } catch {
    return false;
  }
}

/**
 * One entity's page record: its detail JSON (with its slug and title always set), null when it
 * certainly does not exist, undefined when that cannot be told.
 * @param {RecordStore | D1Database} source
 * @param {string} type  an entity page type (constituencies, bodies, publishers, places)
 * @param {string} slug
 * @returns {Promise<EntityRecord | null | undefined>}
 */
export async function loadEntity(source, type, slug) {
  const db = asStore(source);
  let row;
  try {
    row = await db.first(BROWSE_ENTITIES.bySlug, [type, String(slug).toLowerCase()]);
  } catch {
    return undefined;   // no browse_entities table
  }
  if (!row) return (await hasEntities(db)) ? null : undefined;
  const detail = parseObject(row['detail']) || {};
  return { ...detail, slug: String(row['slug']), title: String(detail['title'] || row['title'] || row['slug']) };
}

/**
 * A page of a type's list, in the build's order (browse_entities.ord), or undefined when the
 * table is missing, empty or unreadable. `page` counts from 1; a page past the end has no items.
 * @param {RecordStore | D1Database} source
 * @param {string} type
 * @param {number} page
 * @param {{ perPage?: number }} [options]
 * @returns {Promise<EntityListPage | undefined>}
 */
export async function loadEntityList(source, type, page, { perPage = ENTITY_LIST_PER_PAGE } = {}) {
  const db = asStore(source);
  const at = Number.isInteger(page) && page > 0 ? page : 1;
  try {
    const total = Number(await db.value(BROWSE_ENTITIES.count, [type])) || 0;
    if (!total && !(await hasEntities(db))) return undefined;
    const rows = total ? await db.all(BROWSE_ENTITIES.page, [type, perPage, (at - 1) * perPage]) : [];
    return {
      type,
      total,
      page: at,
      perPage,
      items: rows.map((row) => ({
        slug: String(row['slug']),
        title: String(row['title'] || row['slug']),
        yearFrom: Number.isFinite(Number(row['yearFrom'])) && row['yearFrom'] !== null ? Number(row['yearFrom']) : null,
        yearTo: Number.isFinite(Number(row['yearTo'])) && row['yearTo'] !== null ? Number(row['yearTo']) : null,
        card: parseObject(row['card']) || {},
      })),
    };
  } catch {
    return undefined;
  }
}
