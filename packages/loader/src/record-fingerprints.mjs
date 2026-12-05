/**
 * A fingerprint of each record page's content, from the records build: the rows its page is drawn
 * from. The sitemap dates a page by it (scripts/build/build-sitemap.mjs): a page whose fingerprint
 * is unchanged keeps its date.
 *
 * WHAT A PAGE IS DRAWN FROM (FINGERPRINT_SOURCES)
 *
 * Per page type, the tables of the rows its page shows (packages/api/src/pages/browse-page.js, the record
 * templates and the /_api views Browse reads), each read once and hashed per record: SHA-1 over the
 * JSON of each row's values in primary-key order, less the sort key the stable-order pass rewrites
 * (the schema's `stableOrder.sort`, packages/loader/src/stable-order.mjs). That key is where a row
 * sits in a list, set against the last-loaded snapshot, so it differs between a build with that
 * snapshot and one without (a worktree) and can move when a neighbour is inserted: it is not the
 * page's content, and row_hash, which covers it, cannot be used. Reading every row costs about
 * 15 s over the full build.
 *
 *   persons             its card, what links to it, and by person id its persons row, names, facts,
 *                       results (candidacies) and votes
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
import { TABLE } from '@civgraph/schema';

/** @typedef {import('@civgraph/storage/node').SqliteHandle} SqliteHandle */
/** @typedef {import('node:crypto').Hash} Hash */
/**
 * One table's rows, hashed per record key.
 * @typedef {object} FingerprintPart
 * @property {string} table   the table (alias x in key, join and where)
 * @property {string} key     the SQL expression of the record key a row belongs to
 * @property {string} [join]  a join that key needs
 * @property {string} [where] a condition (? is the type)
 * @property {string} [by]    the column of FingerprintSource.keys the key is matched on; the slug when absent
 */
/**
 * @typedef {object} FingerprintSource
 * @property {string} [keys]  [type?] -> { slug, <column>... }: the other keys of each slug, when a part is not by slug
 * @property {FingerprintPart[]} parts
 */

/** What links to a record of the type: its "What links here". */
const LINKS = { table: 'browse_links', key: 'x.target_slug', where: 'x.target_type = ?' };
/** A type whose page is its card row: the row, and what links to it. */
const cardOnly = (/** @type {string} */ table) => /** @type {FingerprintSource} */ ({ parts: [{ table, key: 'x.slug' }, LINKS] });
/** An entity type: its browse_entities row, and what links to it. */
const ENTITY = /** @type {FingerprintSource} */ ({ parts: [{ table: 'browse_entities', key: 'x.slug', where: 'x.type = ?' }, LINKS] });
const CONTEST_KEY = "c.election_key || '::' || c.slug";

/** @type {Readonly<Record<string, FingerprintSource>>} */
export const FINGERPRINT_SOURCES = Object.freeze({
  persons: {
    keys: 'SELECT slug, id FROM person_cards',
    parts: [
      { table: 'person_cards', key: 'x.slug' },
      LINKS,
      { by: 'id', table: 'persons', key: 'x.person_id' },
      { by: 'id', table: 'person_names', key: 'x.person_id' },
      { by: 'id', table: 'person_facts', key: 'x.person_id' },
      { by: 'id', table: 'candidacies', key: 'x.person_id', where: 'x.person_id IS NOT NULL' },
      { by: 'id', table: 'vote_persons', key: 'x.person_id' },
    ],
  },
  elections: {
    keys: 'SELECT slug, key, election_key FROM election_cards',
    parts: [
      { table: 'election_cards', key: 'x.slug' },
      { table: 'election_details', key: 'x.slug' },
      LINKS,
      { by: 'election_key', table: 'r_elections', key: 'x.key' },
      { by: 'election_key', table: 'election_summaries', key: 'x.election_key' },
      { by: 'election_key', table: 'election_aggregates', key: 'x.election_key' },
      { by: 'election_key', table: 'contests', key: 'x.election_key' },
      { by: 'election_key', table: 'candidacies', key: 'x.election_key' },
      { by: 'key', table: 'r_counts', key: CONTEST_KEY, join: 'JOIN contests c ON c.election_key = x.election_key AND c.seq = x.contest_seq' },
      { by: 'key', table: 'citations', key: CONTEST_KEY, join: "JOIN contests c ON x.subject_type = 'contest' AND x.subject_key = c.source_file" },
    ],
  },
  sources: cardOnly('sources'),
  'register-interests': cardOnly('register_entries'),
  parties: cardOnly('party_cards'),
  offices: cardOnly('office_cards'),
  maps: cardOnly('map_cards'),
  // The entity types (PAGE_TYPES `entity`): one table for all four, the type its first column.
  constituencies: ENTITY,
  bodies: ENTITY,
  publishers: ENTITY,
  places: ENTITY,
});

/**
 * A table's content columns: every column less its row hashes and the sort key the stable-order
 * pass rewrites. Pure.
 * @param {string} table
 */
export function contentColumns(table) {
  const spec = TABLE[table];
  if (!spec) throw new Error(`unknown table ${table}`);
  const sortKey = new Set(spec.stableOrder?.sort || []);
  return spec.columns.map((c) => c.name).filter((n) => n !== 'row_hash' && n !== 'row_hash_n' && !sortKey.has(n));
}

/**
 * The SELECT of one part: k, then the content columns, in primary-key order.
 * @param {FingerprintPart} part
 */
export function partSql(part) {
  const spec = TABLE[part.table];
  if (!spec) throw new Error(`unknown table ${part.table}`);
  const columns = contentColumns(part.table).map((n) => `x.${n}`);
  return `SELECT ${part.key} AS k, ${columns.join(', ')} FROM ${part.table} x ${part.join || ''}`
    + `${part.where ? ` WHERE ${part.where}` : ''} ORDER BY ${spec.pk.map((n) => `x.${n}`).join(', ')}`;
}

/** The parameters a statement takes: the type, when it has a placeholder. */
const paramsFor = (/** @type {string} */ sql, /** @type {string} */ type) => (sql.includes('?') ? [type] : []);

/**
 * Each record key's digest of one part's rows: SHA-1 over each row's values (less k) as JSON.
 * @param {SqliteHandle} db
 * @param {FingerprintPart} part
 * @param {string} type
 * @returns {Map<string, string>}
 */
function partDigests(db, part, type) {
  const sql = partSql(part);
  /** @type {Map<string, Hash>} */
  const hashes = new Map();
  for (const row of db.prepare(sql).iterate(...paramsFor(sql, type))) {
    const { k, ...values } = /** @type {Record<string, unknown>} */ (row);
    const key = String(k);
    let hash = hashes.get(key);
    if (!hash) hashes.set(key, (hash = createHash('sha1')));
    hash.update(`${JSON.stringify(Object.values(values))}\n`);
  }
  return new Map([...hashes].map(([key, hash]) => [key, hash.digest('hex')]));
}

/**
 * Whether a fingerprint source reads a table of the schema's votes group (vote_persons and the
 * rest), which only a build given the division dataset (CIVGRAPH_VOTES_DIR) fills. Pure.
 * @param {FingerprintSource} source
 */
export function readsVotes(source) {
  return source.parts.some((part) => TABLE[part.table]?.group === 'votes');
}

/**
 * Whether the build was made with no votes at all (dataset votes_from 'none': no division
 * dataset and no previous build to carry them from), so its votes tables are empty by absence,
 * not by content. A build from before votes_from was recorded counts as having them.
 * @param {SqliteHandle} db
 */
function lacksVotes(db) {
  try {
    return db.prepare("SELECT value FROM dataset WHERE key = 'votes_from'").get()?.['value'] === 'none';
  } catch {
    return false;
  }
}

/**
 * A fingerprint of a record's part digests ('' for a part with no rows): 12 hex digits. Pure.
 * @param {readonly string[]} digests
 */
export function fingerprintOf(digests) {
  return createHash('sha1').update(JSON.stringify(digests)).digest('hex').slice(0, 12);
}

/**
 * Each record's fingerprint of one type, by slug: a function, since a slug the build does not hold
 * still has one (every part empty). Null when the type has no sources or a table is missing (a
 * build from before its migration), or when the type reads the votes tables and the build was made
 * without the division dataset (lacksVotes: a clean checkout, CI, check:clean): the caller then
 * dates nothing and keeps the committed files.
 * @param {SqliteHandle} db
 * @param {string} type
 * @returns {((slug: string) => string) | null}
 */
export function recordFingerprints(db, type) {
  const source = FINGERPRINT_SOURCES[type];
  if (!source) return null;
  try {
    if (readsVotes(source) && lacksVotes(db)) return null;
    /** @type {Map<string, Record<string, unknown>>} */
    const keys = new Map();
    if (source.keys) for (const row of db.prepare(source.keys).all(...paramsFor(source.keys, type))) keys.set(String(row['slug']), row);
    const digests = source.parts.map((part) => partDigests(db, part, type));
    return (slug) => fingerprintOf(source.parts.map((part, i) => {
      const key = part.by ? keys.get(slug)?.[part.by] : slug;
      return (key === null || key === undefined ? undefined : digests[i]?.get(String(key))) || '';
    }));
  } catch {
    return null;
  }
}

/**
 * An entity type's list page fingerprint (/browse/<type>/): every row of the type, or null as
 * recordFingerprints.
 * @param {SqliteHandle} db
 * @param {string} type
 * @returns {string | null}
 */
export function listFingerprint(db, type) {
  try {
    const digest = partDigests(db, { table: 'browse_entities', key: "'list'", where: 'x.type = ?' }, type).get('list');
    return fingerprintOf([digest || '']);
  } catch {
    return null;
  }
}
