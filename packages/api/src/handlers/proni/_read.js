/**
 * How the PRONI endpoints read PRONI_DB: from a nearby D1 read replica (Sessions API,
 * 'first-unconstrained'; the catalogue is a static snapshot, so any replica is current), with
 * one retry on the primary when the replica fails. A cold replica answered three searches in a
 * row with errors on 11 Nov 2026 (the production benchmark in LANDING/proni-app); each was a
 * 500 the reader saw. Results are the same either way: only where they are read from differs.
 */
import { fromD1 } from '@civgraph/storage/d1.js';
import { PRONI } from '../../queries/proni.js';

/** @typedef {import('@civgraph/storage/store.js').RecordStore} RecordStore */

/**
 * The catalogue is closed: every full-text document is a record, and every Extracted Dates row
 * belongs to one record. The index was filled from proni's own rows (and since by its insert
 * trigger), ext from proni's references, and no load has ever deleted or replaced a record (the
 * import history and the read-only queries that confirm it are in LANDING/proni-app). So a count
 * with no filters reads the index alone, a year-range count reads ext alone, and a relevance page
 * cut off at its score needs no second look. False restores the joins and the second look.
 */
export const CATALOGUE_IS_CLOSED = true;

/**
 * The catalogue's version: the day of its latest load into PRONI_DB, as recorded in
 * data/proni/catalogue-loads.json (scripts/records/proni/record-load.mjs). Every PRONI edge-cache
 * key carries it, so recording a reload and deploying retires every cached answer and page at
 * once; a unit test (proni-search.test.mjs) fails while the two disagree.
 */
export const PRONI_DATASET = '2026-07-04';

/**
 * Try `replica`, and on any error try `primary` once.
 * @template T
 * @param {() => Promise<T>} replica
 * @param {() => Promise<T>} primary
 * @returns {Promise<T>}
 */
export async function withPrimaryRetry(replica, primary) {
  try {
    return await replica();
  } catch {
    return primary();
  }
}

/**
 * A RecordStore over PRONI_DB whose reads (first, all, value, batch) go to a replica and retry
 * on the primary.
 * @param {D1Database} bound the PRONI_DB binding
 * @returns {RecordStore}
 */
export function proniReader(bound) {
  const replica = fromD1(bound, { session: 'first-unconstrained' });
  const primary = fromD1(bound);
  return {
    ...primary,
    first: (sql, params) => withPrimaryRetry(() => replica.first(sql, params), () => primary.first(sql, params)),
    all: (sql, params) => withPrimaryRetry(() => replica.all(sql, params), () => primary.all(sql, params)),
    value: (sql, params) => withPrimaryRetry(() => replica.value(sql, params), () => primary.value(sql, params)),
    batch: (statements) => withPrimaryRetry(() => replica.batch(statements), () => primary.batch(statements)),
  };
}

/** The last answer and when it was asked. @type {{ at: number, ready: Promise<boolean> } | null} */
let yearsAnswer = null;
// A "not yet" is asked again after this long, so isolates notice the migration soon after it runs.
const YEARS_RECHECK_MS = 10 * 60 * 1000;

/**
 * Has migration 0002 run (scripts/records/proni/migrations/0002-proni-years/)? Then proni's own
 * start_year and end_year hold the Extracted Dates years and the year walk's indexes exist, so a
 * search may filter and sort on them; before it, the searches read ext as they always did. A yes
 * is kept for the isolate's life, a no for ten minutes; a failed ask answers no and is not kept.
 * @param {RecordStore} db
 * @param {number} [now]
 * @returns {Promise<boolean>}
 */
export async function yearsOnProni(db, now = Date.now()) {
  if (yearsAnswer && (await yearsAnswer.ready || now - yearsAnswer.at < YEARS_RECHECK_MS)) return yearsAnswer.ready;
  /** @type {{ at: number, ready: Promise<boolean> }} */
  const answer = { at: now, ready: Promise.resolve(false) };
  answer.ready = db.first(PRONI.yearsReady, []).then(
    (row) => Number(row?.['n'] || 0) === 2,
    () => { answer.at = -Infinity; return false; }, // a failed ask is asked again next time
  );
  yearsAnswer = answer;
  return answer.ready;
}

/** Forget the answer (tests that swap the database). */
export function resetYearsOnProni() { yearsAnswer = null; }
