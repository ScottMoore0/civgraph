// @ts-check
/**
 * What the downloaded copy of the records database holds beside the database itself: one column,
 * candidacies.excluded_shown_at. It is the stage or
 * count the contest page shows for an excluded candidate, the one that passes their votes on
 * (core contest-outcomes.mjs stagesShown), where excluded_at is the one at whose end they were
 * lowest. It is written into the copy as the copy is made (export-formats.mjs), so the schema, its
 * migrations and D1 know nothing of it, and row_hash does not cover it.
 */
import { stageOutcomes, stagesShown } from '@civgraph/core/contest-outcomes.mjs';
import { transaction } from './db.mjs';

/** @typedef {import('@civgraph/storage/node').SqliteHandle} SqliteHandle */
/** @typedef {{ electionKey: string, seq: number, ord: number, elected: number | null, excluded: number | null, electedAt: number | null, excludedAt: number | null, held: number | null }} Row */

export const SHOWN_COLUMN = 'excluded_shown_at';

/**
 * Every contest with an excluded candidate, its candidacies and their counts, as its page reads them.
 * @param {SqliteHandle} db
 * @param {string} held  the SQL of the value to compare (the column, or NULL before it is there)
 */
function* contestsWithExclusions(db, held) {
  const contests = db.prepare('SELECT election_key AS electionKey, seq, quota FROM contests k WHERE EXISTS (SELECT 1 FROM candidacies c WHERE c.election_key = k.election_key AND c.contest_seq = k.seq AND c.excluded = 1) ORDER BY election_key, seq').all();
  const rowsOf = db.prepare(`SELECT election_key AS electionKey, contest_seq AS seq, ord, elected, excluded, elected_at AS electedAt, excluded_at AS excludedAt, ${held} AS held FROM candidacies WHERE election_key = ? AND contest_seq = ? ORDER BY ord`);
  const countsOf = db.prepare('SELECT candidacy_ord AS ord, count_number AS count, total_votes AS total, transfers FROM r_counts WHERE election_key = ? AND contest_seq = ?');
  for (const contest of contests) {
    const at = /** @type {[string, number]} */ ([contest['electionKey'], contest['seq']]);
    /** @type {Map<unknown, unknown[]>} */
    const counts = new Map();
    for (const k of countsOf.iterate(...at)) counts.set(k['ord'], [...(counts.get(k['ord']) || []), k]);
    const rows = /** @type {Row[]} */ (/** @type {unknown} */ (rowsOf.all(...at)));
    yield {
      rows,
      quota: contest['quota'],
      // arch-ok R6: the field names of the stage rules' input (core stv-stages contestStages), not status values
      candidates: rows.map((r) => ({ elected: r.elected === 1, excluded: r.excluded === 1, electedAt: r.electedAt, excludedAt: r.excludedAt, counts: counts.get(r.ord) || [] })),
    };
  }
}

/**
 * Add the column to a copy and fill it for every excluded candidate; returns how many were filled.
 * @param {SqliteHandle} db  the copy, never the records database itself
 */
export function addShownExclusions(db) {
  /** @type {[number, string, number, number][]} */
  const shownRows = [];
  for (const { rows, candidates, quota } of contestsWithExclusions(db, 'NULL')) {
    const { shown } = stagesShown(candidates, { quota });
    rows.forEach((r, i) => {
      const at = shown[i]?.excludedAt ?? null;
      if (r.excluded === 1 && at !== null) shownRows.push([at, r.electionKey, r.seq, r.ord]);
    });
  }
  db.exec(`ALTER TABLE candidacies ADD COLUMN ${SHOWN_COLUMN} INTEGER`);
  transaction(db, () => {
    const set = db.prepare(`UPDATE candidacies SET ${SHOWN_COLUMN} = ? WHERE election_key = ? AND contest_seq = ? AND ord = ?`);
    for (const row of shownRows) set.run(...row);
  });
  return shownRows.length;
}

/**
 * The rows whose column is not the number in the contest page's own words ("Excluded Count 15 of
 * 19"), read back from the copy: an excluded candidate with another number or none, and anyone else
 * with a number. Empty when the column is right.
 * @param {SqliteHandle} db
 * @returns {string[]}
 */
export function shownExclusionFaults(db) {
  /** @type {string[]} */
  const faults = [];
  for (const { rows, candidates, quota } of contestsWithExclusions(db, SHOWN_COLUMN)) {
    const words = stageOutcomes(candidates, { quota });
    rows.forEach((r, i) => {
      const page = r.excluded === 1 ? Number(/^Excluded \w+ (\d+) of/.exec(words[i] || '')?.[1]) || null : null;
      if (page !== r.held) faults.push(`${r.electionKey} #${r.seq} candidacy ${r.ord}: ${SHOWN_COLUMN} ${r.held}, the page ${page}`);
    });
  }
  const stray = Number(db.prepare(`SELECT COUNT(*) AS n FROM candidacies WHERE ${SHOWN_COLUMN} IS NOT NULL AND COALESCE(excluded, 0) <> 1`).get()?.['n']);
  if (stray) faults.push(`${stray} candidacies not excluded have an ${SHOWN_COLUMN}`);
  return faults;
}
