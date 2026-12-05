/**
 * The person-id dry run of check:stream (scripts/check/stream.mjs): which PUBLISHED person ids a
 * stream's election data would change, before the lander re-stamps them.
 *
 * The re-stamp (scripts/ingest/persons/rebuild-person-ids.mjs: the election manifest, the
 * summaries, the registry, the apply and merge loop, the name registry and the audit) never writes
 * the records database. It writes the election bundles (into CIVGRAPH_BUILD_DIR, here a scratch
 * folder, so the worktree's tmp/records and the shared snapshot are untouched) and tracked files
 * (data/elections/persons/*, the election anchors), which check:stream puts back afterwards
 * (stream-tree.mjs). So it runs whole, in about two minutes, and its own gates (the audit's
 * "published person ids" check: a published id handed to someone else, a lost redirect, a
 * confirmed merge missing from the merge log) speak as they would at landing.
 *
 * Then the result is compared with the published database the last publish loaded
 * (.claude/publish/work/last-loaded.sqlite in the main checkout, read-only):
 *   persons      published ids that would be merged away (a new redirect), whose redirect would
 *                point elsewhere or go, or that would vanish (no person and no redirect);
 *   candidacies  in the elections the stream touched, each candidacy (election key and candidate
 *                id) whose person id would change, and how many would get a person id the site has
 *                never published.
 * What it cannot see: what the records build itself derives from the ids (person pages, cards,
 * the graph, the published-address ledger), which the lander's rebuild and records:check hold.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { openSqliteHandle } from '@civgraph/storage/node';
import { readPersonMerges } from '@civgraph/loader/ingest-registries.mjs';

/** @typedef {{ persons: Set<string>, merges: Map<string, string> }} PersonState */
/** @typedef {{ key: string, candidateId: string, personId: string }} CandidacyRow */
/**
 * @typedef {{
 *   redirected: { id: string, keep: string }[], retargeted: { id: string, from: string, to: string }[],
 *   unredirected: { id: string, was: string }[], vanished: string[], minted: number,
 * }} PersonChanges
 */

/** The first id of the registered non-candidates' block (published_person_ids.py NONCANDIDATE_FIRST). */
export const NONCANDIDATE_FIRST = 900001;

/**
 * Which published person ids the re-stamp would change. Pure.
 * @param {PersonState} published  the published database's persons and merges
 * @param {PersonState} after      the registry and merge log after the re-stamp
 * @returns {PersonChanges}
 */
export function personIdChanges(published, after) {
  /** @type {PersonChanges} */
  const out = { redirected: [], retargeted: [], unredirected: [], vanished: [], minted: 0 };
  for (const id of published.persons) {
    if (after.persons.has(id)) continue;
    const keep = after.merges.get(id);
    if (keep) out.redirected.push({ id, keep });
    else if (Number(id) < NONCANDIDATE_FIRST) out.vanished.push(id);
  }
  for (const [id, was] of published.merges) {
    const now = after.merges.get(id);
    if (now === was) continue;
    if (now) out.retargeted.push({ id, from: was, to: now });
    else if (!after.persons.has(id)) out.unredirected.push({ id, was });
  }
  for (const id of after.persons) if (!published.persons.has(id) && !published.merges.has(id)) out.minted += 1;
  const byId = (/** @type {{ id: string }} */ a, /** @type {{ id: string }} */ b) => Number(a.id) - Number(b.id);
  out.redirected.sort(byId);
  out.retargeted.sort(byId);
  out.unredirected.sort(byId);
  out.vanished.sort((a, b) => Number(a) - Number(b));
  return out;
}

/**
 * The candidacies of the touched elections whose person ids would change, matched on election key
 * and the name part of the candidate id ("<name>|<party>": a label fill changes the party part and
 * must not read as a change). A name can repeat within an election, so the ids are compared as
 * sorted lists. Pure.
 * @param {CandidacyRow[]} published
 * @param {CandidacyRow[]} after
 * @param {Set<string>} publishedIds  every person id and redirect the site has published
 * @returns {{ changed: { key: string, candidateId: string, from: string[], to: string[] }[], newIds: number, compared: number }}
 */
export function candidacyChanges(published, after, publishedIds) {
  const group = (/** @type {CandidacyRow[]} */ rows) => {
    /** @type {Map<string, string[]>} */
    const m = new Map();
    for (const r of rows) {
      const k = `${r.key}\u0000${r.candidateId.split('|')[0]}`;
      if (!m.has(k)) m.set(k, []);
      /** @type {string[]} */ (m.get(k)).push(r.personId);
    }
    for (const list of m.values()) list.sort();
    return m;
  };
  const a = group(published);
  const b = group(after);
  /** @type {{ key: string, candidateId: string, from: string[], to: string[] }[]} */
  const changed = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const from = a.get(k) || [];
    const to = b.get(k) || [];
    if (from.join(',') === to.join(',')) continue;
    const [key, candidateId] = /** @type {[string, string]} */ (k.split('\u0000'));
    changed.push({ key, candidateId, from, to });
  }
  changed.sort((x, y) => (x.key + x.candidateId < y.key + y.candidateId ? -1 : 1));
  const newIds = after.filter((r) => r.personId && !publishedIds.has(r.personId)).length;
  return { changed, newIds, compared: after.length };
}

/**
 * The election keys a stream touched: <body>__<date folder> of each election source file under
 * data/elections-source/data/elections/<body>/<date>/.
 * @param {string[]} files
 */
export function touchedElectionKeys(files) {
  const keys = new Set();
  for (const f of files) {
    const m = /^data\/elections-source\/data\/elections\/([^/]+)\/([^/]+)\//.exec(f);
    if (m) keys.add(`${m[1]}__${m[2]}`);
  }
  return [...keys].sort();
}

/**
 * The published side, read-only.
 * @param {string} dbFile
 * @param {string[]} keys
 * @returns {PersonState & { candidacies: CandidacyRow[], builtAt: string }}  builtAt: the commit the database was built at ('' unknown)
 */
export function readPublished(dbFile, keys) {
  const db = openSqliteHandle(dbFile, { readOnly: true });
  try {
    const persons = new Set(db.prepare('SELECT person_id FROM persons ORDER BY person_id').all().map((r) => String(r['person_id'])));
    const merges = new Map(db.prepare('SELECT drop_id, keep_id FROM person_merges ORDER BY drop_id').all().map((r) => /** @type {[string, string]} */ ([String(r['drop_id']), String(r['keep_id'])])));
    const stmt = db.prepare('SELECT candidate_id, person_id FROM candidacies WHERE election_key = ? ORDER BY contest_seq, ord');
    /** @type {CandidacyRow[]} */
    const candidacies = [];
    for (const key of keys) {
      for (const r of stmt.all(key)) candidacies.push({ key, candidateId: String(r['candidate_id'] ?? ''), personId: String(r['person_id'] ?? '') });
    }
    let builtAt = '';
    try { builtAt = String(db.prepare("SELECT value FROM dataset WHERE key = 'git_commit'").get()?.['value'] || ''); } catch { builtAt = ''; }
    return { persons, merges, candidacies, builtAt };
  } finally {
    db.close();
  }
}

/**
 * The side after the dry run: the registry and merge log it wrote, and the touched bundles.
 * @param {string} root
 * @param {string} bundleDir
 * @param {string[]} keys
 * @returns {PersonState & { candidacies: CandidacyRow[], missing: string[] }}
 */
export function readAfter(root, bundleDir, keys) {
  const registry = JSON.parse(readFileSync(path.join(root, 'data', 'elections', 'persons', 'person_registry.json'), 'utf8'));
  const persons = new Set(/** @type {{ personId?: number | string, id?: string }[]} */ (registry.entities || []).map((p) => String(p.personId ?? p.id)));
  const merges = new Map(readPersonMerges(root).map((m) => /** @type {[string, string]} */ ([m.drop, m.keep])));
  /** @type {CandidacyRow[]} */
  const candidacies = [];
  /** @type {string[]} */
  const missing = [];
  for (const key of keys) {
    const file = path.join(bundleDir, `${key}.json`);
    if (!existsSync(file)) { missing.push(key); continue; }
    const bundle = JSON.parse(readFileSync(file, 'utf8'));
    for (const contest of bundle.results || []) {
      for (const c of contest.candidates || []) candidacies.push({ key, candidateId: String(c.id ?? ''), personId: c.personId === null || c.personId === undefined ? '' : String(c.personId) });
    }
  }
  return { persons, merges, candidacies, missing };
}
