/**
 * A fingerprint of each record page's content, from the records build: the rows its page is drawn
 * from, as the row hashes the build already stores. The sitemap dates a page by it
 * (scripts/build/build-sitemap.mjs): a page whose fingerprint is unchanged keeps its date.
 *
 * WHAT A PAGE IS DRAWN FROM (FINGERPRINT_SOURCES)
 *
 * Per page type, the tables of the rows its page shows (functions/_browse-page.js, the record
 * templates and the /_api views Browse reads), each read as COUNT(*) and SUM(row_hash_n) per
 * record: a changed, added or removed row changes the pair (row_hash_n is the first 32 bits of the
 * row's SHA-1, packages/loader/src/db.mjs), so the pair stands for the rows. One GROUP BY per
 * table, so the whole read is a few seconds over the full build.
 *
 *   persons             its card, what links to it, and by person id its facts, names, results
 *                       (candidacies) and votes
 *   elections           its card and detail; by election key the election, its summaries,
 *                       aggregates, contests and candidacies; by its own key (a contest's
 *                       election_key::slug) its counts and citations. So a contest page moves when
 *                       anything in its election's results moves: the page shows the election.
 *   sources, register-interests, parties, offices, maps
 *                       its card row (card, detail and profile are columns of it) and what links to it
 *   constituencies, bodies, publishers, places
 *                       its browse_entities row and what links to it; the list page /browse/<type>/
 *                       every row of the type (listFingerprint)
 *
 * A page's look (templates, styles, scripts) is not its content and is not fingerprinted.
 * Changing these sources changes every fingerprint once, so every page of the type is dated anew:
 * say so when landing such a change.
 */
import { createHash } from 'node:crypto';

/** @typedef {import('@civgraph/storage/node').RecordStore} RecordStore */
/**
 * @typedef {object} FingerprintPart
 * @property {string} sql   [type] -> { k, n, s }: per record key, the count and sum of row_hash_n
 * @property {string} [by]  the keys column k is matched on (FingerprintSource.keys); the slug when absent
 */
/**
 * @typedef {object} FingerprintSource
 * @property {string} [keys]  [type] -> { slug, <column>... }: the other keys of each slug, when a part is not by slug
 * @property {FingerprintPart[]} parts
 */

/** COUNT and SUM(row_hash_n) of a table's rows per key expression. */
const per = (/** @type {string} */ key, /** @type {string} */ from) => `SELECT ${key} AS k, COUNT(*) AS n, SUM(row_hash_n) AS s FROM ${from} GROUP BY 1`;

/** What links to a record of the type: its "What links here". */
const LINKS = { sql: per('target_slug', 'browse_links WHERE target_type = ?1') };

/** A type whose page is its card row: the row, and what links to it. */
const cardOnly = (/** @type {string} */ table) => /** @type {FingerprintSource} */ ({ parts: [{ sql: per('slug', table) }, LINKS] });

/** @type {Readonly<Record<string, FingerprintSource>>} */
export const FINGERPRINT_SOURCES = Object.freeze({
  persons: {
    keys: 'SELECT slug, id FROM person_cards',
    parts: [
      { sql: per('slug', 'person_cards') },
      LINKS,
      { by: 'id', sql: per('person_id', 'persons') },
      { by: 'id', sql: per('person_id', 'person_names') },
      { by: 'id', sql: per('person_id', 'person_facts') },
      { by: 'id', sql: per('person_id', 'candidacies WHERE person_id IS NOT NULL') },
      { by: 'id', sql: per('person_id', 'vote_persons') },
    ],
  },
  elections: {
    keys: 'SELECT slug, key, election_key FROM election_cards',
    parts: [
      { sql: per('slug', 'election_cards') },
      { sql: per('slug', 'election_details') },
      LINKS,
      { by: 'election_key', sql: per('key', 'r_elections') },
      { by: 'election_key', sql: per('election_key', 'election_summaries') },
      { by: 'election_key', sql: per('election_key', 'election_aggregates') },
      { by: 'election_key', sql: per('election_key', 'contests') },
      { by: 'election_key', sql: per('election_key', 'candidacies') },
      {
        by: 'key',
        sql: "SELECT c.election_key || '::' || c.slug AS k, COUNT(*) AS n, SUM(x.row_hash_n) AS s FROM r_counts x "
          + 'JOIN contests c ON c.election_key = x.election_key AND c.seq = x.contest_seq GROUP BY 1',
      },
      {
        by: 'key',
        sql: "SELECT c.election_key || '::' || c.slug AS k, COUNT(*) AS n, SUM(x.row_hash_n) AS s FROM citations x "
          + "JOIN contests c ON x.subject_type = 'contest' AND x.subject_key = c.source_file GROUP BY 1",
      },
    ],
  },
  sources: cardOnly('sources'),
  'register-interests': cardOnly('register_entries'),
  parties: cardOnly('party_cards'),
  offices: cardOnly('office_cards'),
  maps: cardOnly('map_cards'),
  // The entity types (PAGE_TYPES `entity`): one table for all four, the type its first column.
  constituencies: { parts: [{ sql: per('slug', 'browse_entities WHERE type = ?1') }, LINKS] },
  bodies: { parts: [{ sql: per('slug', 'browse_entities WHERE type = ?1') }, LINKS] },
  publishers: { parts: [{ sql: per('slug', 'browse_entities WHERE type = ?1') }, LINKS] },
  places: { parts: [{ sql: per('slug', 'browse_entities WHERE type = ?1') }, LINKS] },
});

/** An entity type's list page: every row of the type. */
const LIST_SQL = 'SELECT COUNT(*) AS n, SUM(row_hash_n) AS s FROM browse_entities WHERE type = ?1';

/** The parameters a statement takes: the type, when it names ?1. */
const paramsFor = (/** @type {string} */ sql, /** @type {string} */ type) => (sql.includes('?1') ? [type] : []);

/**
 * A fingerprint of a list of [count, sum] pairs: 12 hex digits of their SHA-1. Pure.
 * @param {readonly (readonly [number, number])[]} pairs
 */
export function fingerprintOf(pairs) {
  return createHash('sha1').update(JSON.stringify(pairs)).digest('hex').slice(0, 12);
}

/**
 * Each record's fingerprint of one type, by slug: a function, since a slug the build does not hold
 * still has one (every part empty). Null when the type has no sources or a table is missing (a
 * build from before its migration): the caller then dates nothing.
 * @param {RecordStore} db
 * @param {string} type
 * @returns {Promise<((slug: string) => string) | null>}
 */
export async function recordFingerprints(db, type) {
  const source = FINGERPRINT_SOURCES[type];
  if (!source) return null;
  try {
    /** @type {Map<string, Record<string, unknown>>} */
    const keys = new Map();
    if (source.keys) for (const row of await db.all(source.keys, paramsFor(source.keys, type))) keys.set(String(row['slug']), row);
    /** @type {Map<string, [number, number]>[]} */
    const parts = [];
    for (const part of source.parts) {
      /** @type {Map<string, [number, number]>} */
      const byKey = new Map();
      for (const row of await db.all(part.sql, paramsFor(part.sql, type))) byKey.set(String(row['k']), [Number(row['n']) || 0, Number(row['s']) || 0]);
      parts.push(byKey);
    }
    return (slug) => fingerprintOf(source.parts.map((part, i) => {
      const key = part.by ? keys.get(slug)?.[part.by] : slug;
      return (key === null || key === undefined ? undefined : parts[i]?.get(String(key))) || [0, 0];
    }));
  } catch {
    return null;
  }
}

/**
 * An entity type's list page fingerprint (/browse/<type>/), or null as recordFingerprints.
 * @param {RecordStore} db
 * @param {string} type
 * @returns {Promise<string | null>}
 */
export async function listFingerprint(db, type) {
  try {
    const row = await db.first(LIST_SQL, [type]);
    return fingerprintOf([[Number(row?.['n']) || 0, Number(row?.['s']) || 0]]);
  } catch {
    return null;
  }
}
