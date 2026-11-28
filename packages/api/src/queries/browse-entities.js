/**
 * Named queries of Browse's entity pages (constituencies, bodies, publishers, places) and of
 * "what links here" for a record of any type, over browse_entities and browse_links
 * (packages/loader/src/ingest-browse-entities.mjs; Browse review phases 2 and 3, 28 Nov 2026).
 * Every value reaches the database as a parameter.
 */

export const BROWSE_ENTITIES = Object.freeze({
  /** [type, slug] -> { type, slug, title, detail }: one record's page */
  bySlug: 'SELECT type, slug, title, detail FROM browse_entities WHERE type = ?1 AND slug = ?2',
  /** [type, limit, offset] -> { slug, title, yearFrom, yearTo, card }: one page of a type's list */
  page: 'SELECT slug, title, year_from AS yearFrom, year_to AS yearTo, card FROM browse_entities WHERE type = ?1 ORDER BY ord LIMIT ?2 OFFSET ?3',
  /** [type] -> { n } */
  count: 'SELECT COUNT(*) AS n FROM browse_entities WHERE type = ?1',
  /** [] -> { one } or nothing: whether the database has the entity pages at all */
  any: 'SELECT 1 AS one FROM browse_entities LIMIT 1',
});

export const BROWSE_LINKS = Object.freeze({
  /** [target type, target slug, limit] -> { fromType, fromSlug, fromLabel, relation, year }: its links, in order */
  forTarget: 'SELECT from_type AS fromType, from_slug AS fromSlug, from_label AS fromLabel, relation, year FROM browse_links WHERE target_type = ?1 AND target_slug = ?2 ORDER BY ord LIMIT ?3',
  /** [target type, target slug, relation, from type, limit] -> the same, of one relation and type */
  forRelation: 'SELECT from_type AS fromType, from_slug AS fromSlug, from_label AS fromLabel, relation, year FROM browse_links WHERE target_type = ?1 AND target_slug = ?2 AND relation = ?3 AND from_type = ?4 ORDER BY ord LIMIT ?5',
  /** [target type, target slug] -> { relation, fromType, n }: how many links of each relation and type */
  counts: 'SELECT relation, from_type AS fromType, COUNT(*) AS n FROM browse_links WHERE target_type = ?1 AND target_slug = ?2 GROUP BY relation, from_type',
  /** [from type, from slug] -> { targetType, targetSlug, relation }: the links a record's own page makes (browse_links_from) */
  fromSource: 'SELECT target_type AS targetType, target_slug AS targetSlug, relation FROM browse_links WHERE from_type = ?1 AND from_slug = ?2 ORDER BY target_type, ord',
});
