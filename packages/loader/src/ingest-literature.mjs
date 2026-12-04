/**
 * Election literature as rows (w40-leaflets, owner decision 23 of 30 Nov 2026; per-contest design
 * approved 4 Dec 2026): data/elections/election-literature.json, links to the items an archive holds
 * (Irish Election Literature), matched to the contests and candidates they are for, becomes one
 * election_literature row per item. Links and titles only: no copy of an item is held.
 *
 * Every item is checked against the records just ingested: its election exists, its contest file is a
 * contest of that election, and each candidate it names is a candidacy of that contest. A failure is a
 * build error, so a renamed candidate or a moved contest file never drops a link unnoticed.
 */
import { readFileSync } from 'node:fs';
import { TableWriter, transaction, txt } from './db.mjs';

const SOURCE_PREFIX = 'data/elections-source/data/elections/';

/**
 * One item of the file.
 * @typedef {{ post: number, title: string, url: string, published?: string, kind?: string, election: string,
 *   contest?: string, candidates?: string[], match?: string }} LiteratureItem
 * @typedef {{ archive: { id: string, name: string, url: string }, items: LiteratureItem[] }} LiteratureFile
 */

/**
 * The problems of a literature file against the records: [] when every item fits.
 * Pure over its inputs: unit test election-literature.test.mjs.
 * @param {LiteratureFile} doc
 * @param {{ elections: Set<string>, contests: Map<string, { electionKey: string, names: Set<string> }> }} records
 *   contests keyed by their file relative to data/elections-source/data/elections/
 * @returns {string[]}
 */
export function literatureProblems(doc, records) {
  /** @type {string[]} */
  const out = [];
  if (!doc?.archive?.id || !doc.archive.name || !/^https:\/\//.test(String(doc.archive.url))) out.push('archive: id, name and an https url are required');
  const seen = new Set();
  for (const item of doc?.items || []) {
    const at = `post ${item.post}`;
    if (!Number.isInteger(item.post)) out.push(`${at}: post is not an integer`);
    if (!String(item.title || '').trim()) out.push(`${at}: no title`);
    if (!/^https:\/\//.test(String(item.url || '')) || (doc.archive?.url && !String(item.url).startsWith(doc.archive.url))) out.push(`${at}: url is not at ${doc.archive?.url}`);
    if (!records.elections.has(item.election)) { out.push(`${at}: no election ${item.election}`); continue; }
    const id = `${item.post}|${item.election}|${item.contest || ''}`;
    if (seen.has(id)) out.push(`${at}: listed twice for ${item.election} ${item.contest || ''}`);
    seen.add(id);
    if (!item.contest) {
      if (item.candidates?.length) out.push(`${at}: candidates named without a contest`);
      continue;
    }
    const contest = records.contests.get(item.contest);
    if (!contest || contest.electionKey !== item.election) { out.push(`${at}: ${item.contest} is not a contest of ${item.election}`); continue; }
    for (const name of item.candidates || []) if (!contest.names.has(name)) out.push(`${at}: ${name} is not a candidate in ${item.contest}`);
  }
  return out;
}

/**
 * @param {import('@civgraph/storage/node').SqliteHandle} db
 * @param {{ file: string }} options  the literature file (data/elections/election-literature.json)
 */
export function ingestLiterature(db, { file }) {
  const doc = /** @type {LiteratureFile} */ (JSON.parse(readFileSync(file, 'utf8')));
  const elections = new Set(db.prepare('SELECT key FROM r_elections').all().map((r) => String(r['key'])));
  /** @type {Map<string, { electionKey: string, names: Set<string> }>} */
  const contests = new Map();
  const rows = db.prepare('SELECT k.election_key, k.source_file, c.name FROM contests k LEFT JOIN candidacies c '
    + 'ON c.election_key = k.election_key AND c.contest_seq = k.seq WHERE k.source_file IS NOT NULL').all();
  for (const r of rows) {
    const rel = String(r['source_file']).startsWith(SOURCE_PREFIX) ? String(r['source_file']).slice(SOURCE_PREFIX.length) : String(r['source_file']);
    const entry = contests.get(rel) || { electionKey: String(r['election_key']), names: new Set() };
    if (r['name'] !== null) entry.names.add(String(r['name']));
    contests.set(rel, entry);
  }
  const problems = literatureProblems(doc, { elections, contests });
  if (problems.length) throw new Error(`${file}: ${problems.length} item(s) do not fit the records:\n  ${problems.slice(0, 20).join('\n  ')}`);
  const counts = transaction(db, () => {
    const w = new TableWriter(db, 'election_literature');
    /** @type {Map<string, number>} */
    const ords = new Map();
    for (const item of doc.items) {
      const subject = `${item.election}|${item.contest || ''}`;
      const ord = ords.get(subject) || 0;
      ords.set(subject, ord + 1);
      w.add({
        election_key: item.election, source_file: item.contest || '', ord, post_id: item.post,
        title: item.title, url: item.url, published: txt(item.published), kind: txt(item.kind),
        candidates: JSON.stringify(item.candidates || []), archive: doc.archive.name,
      });
    }
    return { election_literature: w.finish() };
  });
  return { counts };
}
