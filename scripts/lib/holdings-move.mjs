// @ts-check
/**
 * Moving a source of the holdings list from one stage to the next (npm run holdings:move), and to
 * `live` after a finished publish (npm run holdings:live). The table of moves and their proofs is
 * packages/intake/src/source-stages.mjs; here the proof is written into the row first, the move is
 * judged, and one line is added to the row's history. Nothing here reads or writes a file.
 */
import { checkSourceMove } from '@civgraph/intake/source-stages.mjs';
import { byName, masterErrors } from './holdings.mjs';
import { secondCopy } from './second-copies.mjs';

/** @typedef {import('./holdings.mjs').Master} Master */
/** @typedef {import('./holdings.mjs').Source} Source */
/** @typedef {import('./holdings.mjs').Move} Move */
/**
 * What a move may record in the row before it is judged.
 * @typedef {{ download?: import('./holdings.mjs').Download, quality?: import('./holdings.mjs').Quality, extracted?: string, live?: string }} RowProof
 */
/** @typedef {{ to: string, by: Move['by'], proof: string, date: string, row?: RowProof }} MoveRequest */

/**
 * Move one source, in place. Throws, changing nothing, when the move is not allowed or its proof is
 * missing.
 * @param {Master} master @param {string} id @param {MoveRequest} move
 * @param {(p: string) => boolean} exists whether a path is on this machine
 * @returns {{ id: string, from: string, to: string }}
 */
export function moveSource(master, id, { to, by, proof, date, row = {} }, exists) {
  const source = master.sources.find((s) => s.id === id);
  if (!source) throw new Error(`${id}: not in the holdings list`);
  const from = source.stage.reached;
  const last = source.history?.at(-1);
  if (last && date < last.date) throw new Error(`${id}: ${date} is before its last move (${last.date})`);
  if (row.download && !exists(row.download.manifest)) throw new Error(`${id}: there is no file list at ${row.download.manifest}`);
  const download = row.download ?? source.download;
  const quality = row.quality ?? source.quality;
  const extracted = row.extracted ?? source.stage.extracted;
  const judged = checkSourceMove(from, to, {
    rights: source.rights.class, replaceable: source.replaceable, extracted, download, quality,
    secondCopy: secondCopy(source, master, exists).status,
  }, { by, proof });
  if (!judged.ok) throw new Error(`${id}: ${judged.reason}`);
  const stage = /** @type {import('./holdings.mjs').SourceStage} */ (to);
  if (row.download) source.download = row.download;
  if (row.quality) source.quality = row.quality;
  source.stage = { ...source.stage, reached: stage, extracted, live: row.live ?? source.stage.live };
  source.history = [...(source.history ?? []), { stage, date, by, proof: proof.trim() }];
  return { id, from, to: stage };
}

/**
 * A change tried on the list in memory, as the writer would judge it: it throws on a new error.
 * @template T
 * @param {Master} master changed in place @param {(master: Master) => T} change
 * @returns {T}
 */
export function rehearse(master, change) {
  const before = new Set(masterErrors(master));
  const result = change(master);
  const wrong = masterErrors(master).filter((e) => !before.has(e));
  if (wrong.length) throw new Error(`the holdings list would be wrong:\n  ${wrong.join('\n  ')}`);
  return result;
}

/**
 * The commit a finished publish pushed, in full. The publish pushes last of all, so a commit that
 * the public branch holds was published.
 * @param {string} commit
 * @param {(args: string[]) => string | null} git what git answers, or null when it fails
 */
export function publishedCommit(commit, git) {
  const full = /^[0-9a-f]{7,40}$/i.test(commit) ? git(['rev-parse', '--verify', '--quiet', `${commit}^{commit}`]) : null;
  if (!full) throw new Error(`${commit || 'nothing'}: not a commit here`);
  if (git(['merge-base', '--is-ancestor', full, 'origin/main']) === null) throw new Error(`${commit}: not on origin/main, so it was not published`);
  return full.slice(0, 10);
}

/**
 * The rows a published batch draws on, by the source ids in its batch.json.
 * @param {Master} master
 * @param {{ id: string, status: string, approvals?: { step: string }[], sources: { id: string }[] }} batch
 * @returns {{ ids: string[], unknown: string[] }}
 */
export function batchRows(master, batch) {
  if (batch.status !== 'published') throw new Error(`${batch.id}: its status is ${batch.status}, not published`);
  if (!(batch.approvals ?? []).some((a) => a.step === 'publish')) throw new Error(`${batch.id}: it records no approval of the publish`);
  const batches = byName(master, 'batches');
  const plugins = byName(master, 'plugins');
  const rows = batch.sources.map(({ id }) => ({ id, found: batches.get(id) ?? plugins.get(id) ?? [] }));
  return {
    ids: [...new Set(rows.flatMap((r) => r.found.map((s) => s.id)))],
    unknown: rows.filter((r) => !r.found.length).map((r) => r.id),
  };
}

/**
 * After a finished publish: every named source that is `checked` goes live. The rest are said, with
 * the reason, and left as they are: a publish cannot stand in for a missing check.
 * @param {Master} master @param {string[]} ids
 * @param {{ commit: string, date: string }} publish
 * @param {(p: string) => boolean} exists
 * @returns {{ moved: string[], left: string[] }}
 */
export function goLive(master, ids, { commit, date }, exists) {
  /** @type {string[]} */
  const moved = [];
  /** @type {string[]} */
  const left = [];
  for (const id of ids) {
    const source = master.sources.find((s) => s.id === id);
    if (source?.stage.reached === 'live') { left.push(`${id}: already live`); continue; }
    try {
      const live = source && ['part', 'all'].includes(source.stage.live) ? source.stage.live : 'part';
      moveSource(master, id, { to: 'live', by: 'publish', proof: `published in commit ${commit}`, date, row: { live } }, exists);
      moved.push(id);
    } catch (err) { left.push(/** @type {Error} */ (err).message); }
  }
  return { moved, left };
}
