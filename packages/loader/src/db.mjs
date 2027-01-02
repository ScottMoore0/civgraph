/**
 * Shared helpers of the records loader: a fresh database from the migrations, row hashes, and a
 * table writer that fills one table in one transaction.
 *
 * A row's hash is SHA-1 over JSON.stringify of its values in the schema's column order (row_hash
 * and row_hash_n left out). The column order is fixed by packages/schema/src/schema.mjs, so this is
 * canonical: the same row always hashes the same, on any machine. Numbers are bound as numbers,
 * absent values as null. The one exception is a build stamp inside a JSON column the schema names
 * (`volatileJson`, documents only), which is left out (hashValues).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { publicText } from '@civgraph/core/internal-notes.mjs';
import { openSqliteHandle } from '@civgraph/storage/node';
import { recordsValidateFast } from './civgraph-fast.mjs';
import { REPO_ROOT } from './paths.mjs';
import { TABLE } from '@civgraph/schema';

/** @typedef {import('@civgraph/storage/node').SqliteHandle} SqliteHandle */
/** @typedef {import('@civgraph/schema').TableSpec} TableSpec */
/** A row as an ingest builds it: column name to value (bindable() normalises the value). @typedef {Record<string, unknown>} RowObject */
/** A value the SQLite handle binds. @typedef {string | number | bigint | null} BoundValue */
/** A documents row: a whole small document, stored as its JSON text. @typedef {{ name: string, body: string }} DocumentRow */

export const MIGRATIONS_DIR = path.join(REPO_ROOT, 'packages', 'schema', 'migrations');

/** @param {string} [dir] */
export function migrationFiles(dir = MIGRATIONS_DIR) {
  return readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort().map((f) => path.join(dir, f));
}

/** High-throughput SQLite PRAGMAs for building a temporary `.next.sqlite` database from scratch. */
export const BUILD_PRAGMAS = 'PRAGMA journal_mode = MEMORY; PRAGMA synchronous = OFF; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -512000; PRAGMA foreign_keys = OFF;';

/**
 * Apply high-throughput build PRAGMAs on an open writable temporary database.
 * Call `finalizeDatabase(db)` before closing and renaming the finished file into place.
 * @param {SqliteHandle} db
 */
export function applyBuildPragmas(db) {
  db.exec(BUILD_PRAGMAS);
}

/**
 * Switch a finished build database back to standard crash-safe rollback-journal mode before
 * closing and atomically renaming it into place.
 * @param {SqliteHandle} db
 */
export function finalizeDatabase(db) {
  db.exec('PRAGMA journal_mode = DELETE; PRAGMA synchronous = NORMAL;');
}

/**
 * A new SQLite file with every migration applied and build PRAGMAs active. Replaces any file at `file`.
 * @param {string} file
 */
export function createDatabase(file) {
  mkdirSync(path.dirname(file), { recursive: true });
  for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(file + suffix, { force: true });
  const db = openSqliteHandle(file);
  applyBuildPragmas(db);
  for (const migration of migrationFiles()) db.exec(readFileSync(migration, 'utf8'));
  return db;
}

/**
 * @param {string} file
 * @param {{ readOnly?: boolean }} [options]
 */
export function openDatabase(file, { readOnly = false } = {}) {
  if (!existsSync(file)) throw new Error(`no database at ${file}`);
  return openSqliteHandle(file, { readOnly });
}

/**
 * @param {BoundValue[]} values
 * @returns {[string, number]}
 */
export function rowHash(values) {
  const hex = createHash('sha1').update(JSON.stringify(values)).digest('hex');
  return [hex, parseInt(hex.slice(0, 8), 16)];
}

/**
 * The values a row's hash is taken over: its values, except that a table with `volatileJson`
 * (schema.mjs: documents) has the named top-level keys left out of that JSON column, so a build
 * stamp alone never changes the hash. A value that is not a JSON object hashes as it is.
 */
/**
 * @param {TableSpec} spec
 * @param {RowObject} row
 * @param {BoundValue[]} values
 * @param {string[]} [valueColumns]
 * @returns {BoundValue[]}
 */
export function hashValues(spec, row, values, valueColumns = spec.columns.map((c) => c.name).filter((n) => n !== 'row_hash' && n !== 'row_hash_n')) {
  const v = spec.volatileJson;
  if (!v) return values;
  const i = valueColumns.indexOf(v.column);
  const text = values[i];
  const keys = v.keys(row);
  if (typeof text !== 'string' || !keys.some((k) => text.includes(`"${k}"`))) return values;
  let doc;
  try { doc = JSON.parse(text); } catch { return values; }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return values;
  for (const k of keys) delete doc[k];
  const out = [...values];
  out[i] = JSON.stringify(doc);
  return out;
}

/**
 * The SQLite handle binds null, numbers, strings, bigints and bytes; everything else is normalised.
 * @param {unknown} value
 * @returns {BoundValue}
 */
export function bindable(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' || typeof value === 'bigint') return value;
  return JSON.stringify(value);
}

export const txt = (/** @type {unknown} */ v) => {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') return v;
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};
export const num = (/** @type {unknown} */ v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
export const int = (/** @type {unknown} */ v) => {
  const n = num(v);
  return n === null ? null : Math.trunc(n);
};
export const bool = (/** @type {unknown} */ v) => (v === null || v === undefined ? null : v ? 1 : 0);

/**
 * Writes rows into one table. `add(row)` takes an object keyed by column name
 * (row_hash/row_hash_n are computed); unknown keys throw, so a typo cannot drop a value
 * silently. Every text goes in without Civgraph's working notes (packages/core/src/internal-notes.mjs):
 * what this database holds, the site and the records download make public. Transactions are the
 * caller's: wrap an ingest in transaction().
 */
export class TableWriter {
  /**
   * @param {SqliteHandle} db
   * @param {string} tableName
   */
  constructor(db, tableName) {
    const spec = TABLE[tableName];
    if (!spec) throw new Error(`unknown table ${tableName}`);
    this.db = db;
    this.spec = spec;
    this.valueColumns = spec.columns.map((c) => c.name).filter((n) => n !== 'row_hash' && n !== 'row_hash_n');
    this.known = new Set(this.valueColumns);
    this.notNullChecks = spec.columns
      .filter((col) => col.notNull && col.name !== 'row_hash' && col.name !== 'row_hash_n')
      .map((col) => ({ index: this.valueColumns.indexOf(col.name), name: col.name }));
    this.hasVolatile = Boolean(spec.volatileJson);
    const cols = spec.columns.map((c) => c.name);
    this.stmt = db.prepare(`INSERT INTO ${spec.name} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`);
    this.count = 0;
  }

  /** @param {RowObject} row */
  add(row) {
    for (const key in row) {
      if (Object.prototype.hasOwnProperty.call(row, key) && !this.known.has(key)) {
        throw new Error(`${this.spec.name}: unknown column ${key}`);
      }
    }
    const len = this.valueColumns.length;
    /** @type {BoundValue[]} */
    const values = new Array(len);
    for (let i = 0; i < len; i += 1) {
      const v = bindable(row[/** @type {string} */ (this.valueColumns[i])]);
      values[i] = typeof v === 'string' ? publicText(v) : v;
    }
    for (let i = 0; i < this.notNullChecks.length; i += 1) {
      const check = /** @type {{ index: number, name: string }} */ (this.notNullChecks[i]);
      if (values[check.index] === null) {
        throw new Error(`${this.spec.name}: ${check.name} is null in ${JSON.stringify(row).slice(0, 300)}`);
      }
    }
    if (this.spec.hashed) {
      const [h, hn] = rowHash(this.hasVolatile ? hashValues(this.spec, row, values, this.valueColumns) : values);
      values.push(h, hn);
    }
    this.stmt.run(...values);
    this.count += 1;
  }

  finish() {
    return this.count;
  }
}

/**
 * Run fn inside one transaction (rolled back if it throws).
 * @template T
 * @param {SqliteHandle} db
 * @param {() => T} fn
 * @returns {T}
 */
export function transaction(db, fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * Fill a table from an iterable of row objects, in one transaction; returns the row count.
 * @param {SqliteHandle} db
 * @param {string} tableName
 * @param {Iterable<RowObject>} rows
 */
export function fillTable(db, tableName, rows) {
  return transaction(db, () => {
    const writer = new TableWriter(db, tableName);
    for (const row of rows) writer.add(row);
    return writer.finish();
  });
}

/** Minimum SQLite file size (32 MB) before spawning parallel Rust table checksums pays off. */
const FAST_CHECKSUM_MIN_BYTES = 32 * 1024 * 1024;

/**
 * Per table: count and SUM(row_hash_n), the figures verify compares.
 * When `dbPath` is supplied, the database is at least `minFastBytes` (default 32 MB), and the
 * optional `civgraph-fast` binary is available, scans all hashed tables in parallel in Rust with
 * automatic pure-Node fallback.
 * @param {SqliteHandle} db
 * @param {Pick<TableSpec, 'name'>[]} tables
 * @param {{ dbPath?: string | undefined, minFastBytes?: number | undefined }} [options]
 */
export function tableChecksums(db, tables, { dbPath, minFastBytes = FAST_CHECKSUM_MIN_BYTES } = {}) {
  if (dbPath && existsSync(dbPath) && statSync(dbPath).size >= minFastBytes) {
    const specs = /** @type {TableSpec[]} */ (tables.map((t) => TABLE[t.name]).filter((s) => Boolean(s && s.hashed)));
    if (specs.length === tables.length) {
      const fast = recordsValidateFast({ db: dbPath, tables: specs, skipIntegrity: true });
      if (fast && tables.every((t) => fast.tables[t.name])) {
        /** @type {Record<string, { n: number, s: number }>} */
        const out = {};
        for (const t of tables) {
          const entry = /** @type {{ n: number, s: number }} */ (fast.tables[t.name]);
          out[t.name] = { n: Number(entry.n), s: Number(entry.s) };
        }
        return out;
      }
    }
  }
  /** @type {Record<string, { n: number, s: number }>} */
  const out = {};
  for (const t of tables) {
    const row = /** @type {{ n: number, s: number }} */ (db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(row_hash_n), 0) AS s FROM ${t.name}`).get());
    out[t.name] = { n: Number(row.n), s: Number(row.s) };
  }
  return out;
}

/**
 * A generated JSON document (or `fallback` when the file is absent and a fallback is given).
 * @param {string | null} file
 * @param {unknown} [fallback]
 * @returns {unknown} the parsed JSON: each document is a transform's output, read by the ingest
 *   that knows its shape, which says so with a JSDoc type
 */
export function readJson(file, fallback) {
  if (!existsSync(/** @type {string} */ (file))) { // existsSync(null) is false: a URL that resolves to no file
    if (fallback !== undefined) return fallback;
    throw new Error(`missing ${file}`);
  }
  return JSON.parse(readFileSync(/** @type {string} */ (file), 'utf8'));
}

/**
 * Replace the keys named in `sentinels` ({key: '$where-it-lives'}) with that marker string,
 * keeping their place, so the stored JSON keeps the document's key order and the
 * compatibility routes can put each value back where it was. A marker is a string beginning
 * with '$' that no source value takes (packages/api/src/handlers/_records.js isMarker).
 * @param {object} object
 * @param {Record<string, string>} sentinels
 */
export function withPlaceholders(object, sentinels) {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [k, v] of Object.entries(object)) {
    if (v === undefined) continue;
    out[k] = Object.prototype.hasOwnProperty.call(sentinels, k) ? sentinels[k] : v;
  }
  return out;
}

/**
 * The record without the wrapper fields a generator adds (schemaVersion, generatedAt).
 * @param {unknown} doc
 */
export function unwrapItem(doc) {
  return doc && typeof doc === 'object' ? /** @type {{ item?: unknown }} */ (doc).item ?? doc : doc;
}

/**
 * The name to read table `t` of an attached snapshot by: `<schema>.<table>`, or, when the snapshot
 * predates the table (a migration added it since: the phase-3 maps tables against a phase-2
 * last-loaded snapshot), an empty TEMP view of the same columns, so every row of the build reads
 * as new and nothing as deleted.
 * @param {SqliteHandle} db
 * @param {string} schema
 * @param {Pick<TableSpec, 'name'>} t
 */
export function snapshotTable(db, schema, t) {
  const has = db.prepare(`SELECT 1 FROM ${schema}.sqlite_master WHERE type = 'table' AND name = ?`).get(t.name);
  if (has) return `${schema}.${t.name}`;
  const view = `${schema}_absent_${t.name}`;
  db.exec(`CREATE TEMP VIEW IF NOT EXISTS ${view} AS SELECT * FROM main.${t.name} WHERE 0`);
  return view;
}
