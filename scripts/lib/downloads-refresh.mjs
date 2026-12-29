/**
 * What a refresh of the public election files would change, and whether the owner must be asked
 * first (scripts/publish/downloads-refresh.mjs; docs/public-downloads.md). Pure: no I/O.
 */
import { isList } from './r2-upload-order.mjs';

/** At and under these limits a refresh is routine. */
export const LIMITS = Object.freeze({ deletions: 50, shrink: 0.05 });

/** @typedef {{ size: number, md5: string }} FileFacts */
/** @typedef {{ key: string, size: number, was?: number }} Change */
/** @typedef {{ added: Change[], changed: Change[], gone: Change[], unchanged: number }} RefreshPlan */

/**
 * The files made now against the files published.
 * @param {ReadonlyMap<string, FileFacts>} made       by path in the set
 * @param {ReadonlyMap<string, FileFacts>} published  by path in the set
 * @returns {RefreshPlan}
 */
export function refreshPlan(made, published) {
  /** @type {RefreshPlan} */
  const plan = { added: [], changed: [], gone: [], unchanged: 0 };
  for (const [key, f] of [...made].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const was = published.get(key);
    if (!was) plan.added.push({ key, size: f.size });
    else if (was.md5 !== f.md5) plan.changed.push({ key, size: f.size, was: was.size });
    else plan.unchanged += 1;
  }
  for (const [key, f] of [...published].sort(([a], [b]) => (a < b ? -1 : 1))) if (!made.has(key)) plan.gone.push({ key, size: f.size });
  return plan;
}

/** The kind of a file: its folder and its name without the election's key. @param {string} key */
export function fileKind(key) {
  const m = /^elections\/.+?((?:-share-alike)?(?:-counts)?\.[a-z0-9]+)$/.exec(key);
  return m ? `elections/*${m[1]}` : key;
}

/** @typedef {'cc-by' | 'share-alike'} Licence */
/** One contest of a release: its election, place and name. @typedef {{ election_key: string, contest: string, licence: Licence }} Contest */

/**
 * Contests in both releases whose licence is another one now. Told by election and name: the
 * number a contest has in its election moves when one is split. A name an election holds twice is
 * compared as a set of licences.
 * @param {Iterable<Contest>} before
 * @param {Iterable<Contest>} now
 * @returns {{ contest: string, was: string, is: string }[]}
 */
export function licenceChanges(before, now) {
  const sets = (/** @type {Iterable<Contest>} */ list) => {
    /** @type {Map<string, Set<string>>} */
    const out = new Map();
    for (const c of list) {
      const id = `${c.election_key} | ${c.contest}`;
      const held = out.get(id) ?? new Set();
      out.set(id, held.add(c.licence));
    }
    return out;
  };
  const a = sets(before);
  const text = (/** @type {Set<string>} */ s) => [...s].sort().join(' and ');
  return [...sets(now)].flatMap(([contest, is]) => {
    const was = a.get(contest);
    return was && text(was) !== text(is) ? [{ contest, was: text(was), is: text(is) }] : [];
  });
}

/**
 * Why the owner must be asked before this refresh goes up; empty when it is routine.
 * @param {RefreshPlan} plan
 * @param {{ published: Iterable<string>, licences: { contest: string, was: string, is: string }[] | null }} facts
 *   published: the paths published now; licences: null when the last published release is not here to compare
 * @returns {string[]}
 */
export function reasonsToAsk(plan, { published, licences }) {
  const kinds = new Set([...published].map(fileKind));
  const fresh = [...new Set(plan.added.map((f) => fileKind(f.key)))].filter((k) => !kinds.has(k));
  const small = plan.changed.filter((f) => f.was && f.size < f.was * (1 - LIMITS.shrink));
  /** @type {string[]} */
  const why = [];
  if (fresh.length) why.push(`a kind of file not published before: ${fresh.join(', ')}`);
  if (licences === null) why.push('the last published release is not on this computer, so no change of licence can be seen');
  else if (licences.length) why.push(`${licences.length} contest(s) change licence`);
  if (plan.gone.length > LIMITS.deletions) why.push(`${plan.gone.length} files would be deleted (up to ${LIMITS.deletions} is routine)`);
  if (small.length) why.push(`${small.length} file(s) shrink by more than ${LIMITS.shrink * 100}%`);
  return why;
}

/** The order the files go up in, in words. @param {RefreshPlan} plan */
export function uploadCounts(plan) {
  const all = [...plan.added, ...plan.changed];
  const lists = all.filter((f) => isList(f.key)).length;
  return { new: plan.added.filter((f) => !isList(f.key)).length, changed: plan.changed.filter((f) => !isList(f.key)).length, lists, bytes: all.reduce((n, f) => n + f.size, 0) };
}
