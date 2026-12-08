/**
 * Sign-offs of a batch of statistics (catalogue.source.json `signedOff`), read by
 * scripts/check/rules/catalogue.mjs.
 *
 * A map is signed off by a row of its own ({id, by, date}). The statistics come by the hundred, so
 * the owner signs them off as a batch (8 Dec 2026): {topics, maps, sha256, by, date}. The row
 * names the topics, how many of their statistics it covers and the fingerprint of those
 * statistics' ids. A statistic added to one of the topics later changes both, so the row stops
 * covering any of them until the owner has signed off the new one.
 */
import { createHash } from 'node:crypto';

/** @typedef {{ id?: string, topics?: string[], maps?: number, sha256?: string, by?: string, date?: string }} SignOff */

/** @param {Iterable<string>} ids @returns {string} the fingerprint of a set of ids, whatever their order */
export const idsFingerprint = (ids) => createHash('sha256').update([...ids].sort().join('\n')).digest('hex');

/**
 * The ids the sign-offs cover, and the batch rows that no longer match.
 * @param {SignOff[]} rows
 * @param {Array<{ id: string, topic?: string }>} statistics  every statistic
 * @param {Set<string>} known  the maps placed before the rule, which need no sign-off
 * @returns {{ signed: Set<string>, batches: { row: SignOff, ids: string[], matches: boolean }[] }}
 */
export function readSignOffs(rows, statistics, known) {
  const signed = new Set(rows.flatMap((row) => (row.id ? [row.id] : [])));
  const single = new Set(signed);
  const batches = rows.filter((row) => row.topics).map((row) => {
    const topics = new Set(row.topics);
    const ids = statistics.filter((x) => topics.has(x.topic || '') && !known.has(x.id) && !single.has(x.id)).map((x) => x.id).sort();
    const matches = Boolean(row.by && row.date) && ids.length === row.maps && idsFingerprint(ids) === row.sha256;
    if (matches) for (const id of ids) signed.add(id);
    return { row, ids, matches };
  });
  return { signed, batches };
}
