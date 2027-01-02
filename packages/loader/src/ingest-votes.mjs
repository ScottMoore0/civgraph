/**
 * Parliamentary divisions and votes from the Browse votes tree that scripts/build/build_browse_votes.py
 * writes (index.json, divisions/<shard>.json, persons/<id>.json, parties/<slug>.json).
 *
 * The division dataset itself stays outside the repository (CIVGRAPH_VOTES_DIR, pinned by
 * checksum in data/database/votes-source.json); records:build runs the Python build into
 * tmp/records/browse/votes when the variable is set and otherwise carries the previous build's
 * rows forward (build-records-db.mjs transformVotes).
 *
 * A division's record keeps its key order with its votes replaced by "$votes"; each vote
 * (the tuple [name, personId, vote, ..., party]) is a division_votes row, verbatim in `entry`.
 *
 * Supports three inputs with identical row output:
 *   - `ingestVotesData(db, data)`     in-process handoff (zero JSON-shard roundtrip);
 *   - `ingestVotesStream(db, file)`   single-file NDJSON stream from build_browse_votes.py --handoff;
 *   - `ingestVotes(db, { votesDir, handoffFile })`  uses `handoffFile` when present, else reads
 *     the sharded JSON directory under `votesDir`.
 */
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs';
import path from 'node:path';
import { TableWriter, readJson, transaction, txt, withPlaceholders } from './db.mjs';

/** @typedef {import('@civgraph/storage/node').SqliteHandle} SqliteHandle */
/**
 * @typedef {{ body?: unknown, date?: unknown, number?: unknown, title?: unknown, votes?: unknown[], [key: string]: unknown }} DivisionRecord
 * @typedef {{ index: unknown, divisionShards: Iterable<{ shard: number, divisions: Record<string, DivisionRecord> }>, persons?: Iterable<[string, unknown]>, parties?: Iterable<[string, unknown]> }} VotesInMemoryData
 */

/**
 * Stream lines synchronously from a UTF-8 NDJSON file in fixed chunks.
 * @param {string} file
 * @returns {Generator<string, void, unknown>}
 */
function* iterLinesSync(file) {
  const fd = openSync(file, 'r');
  const buf = Buffer.allocUnsafe(1024 * 1024);
  let carry = '';
  try {
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      const chunk = carry + buf.toString('utf8', 0, n);
      let start = 0;
      for (;;) {
        const nl = chunk.indexOf('\n', start);
        if (nl < 0) break;
        const line = nl > start && chunk.charCodeAt(nl - 1) === 13 ? chunk.slice(start, nl - 1) : chunk.slice(start, nl);
        if (line.length) yield line;
        start = nl + 1;
      }
      carry = chunk.slice(start);
    }
    if (carry.length) yield carry;
  } finally {
    closeSync(fd);
  }
}

/**
 * Write one division record and its individual vote rows.
 * @param {TableWriter} div
 * @param {TableWriter} votes
 * @param {number} shardNo
 * @param {number} ord
 * @param {string} id
 * @param {DivisionRecord} record
 */
function writeDivision(div, votes, shardNo, ord, id, record) {
  div.add({
    division_id: id, shard: shardNo, ord, body: txt(record.body), date: txt(record.date),
    number: txt(record.number), title: txt(record.title),
    record: JSON.stringify(withPlaceholders(record, { votes: '$votes' })),
  });
  const list = record.votes || [];
  for (let i = 0; i < list.length; i += 1) {
    const v = list[i];
    votes.add({
      division_id: id, ord: i,
      person_id: Array.isArray(v) && v[1] !== null && v[1] !== undefined ? String(v[1]) : null,
      vote: Array.isArray(v) ? txt(v[2]) : null,
      party: Array.isArray(v) ? txt(v[v.length - 1]) : null,
      entry: JSON.stringify(v),
    });
  }
}

/**
 * Ingest pre-built in-memory votes structures directly into SQLite without reading JSON shards.
 * @param {SqliteHandle} db
 * @param {VotesInMemoryData} data
 */
export function ingestVotesData(db, data) {
  const out = transaction(db, () => {
    const div = new TableWriter(db, 'divisions');
    const votes = new TableWriter(db, 'division_votes');
    for (const shard of data.divisionShards) {
      let ord = 0;
      for (const [id, record] of Object.entries(shard.divisions || {})) {
        writeDivision(div, votes, shard.shard, ord, id, record);
        ord += 1;
      }
    }
    const persons = new TableWriter(db, 'vote_persons');
    for (const [personId, record] of data.persons || []) {
      persons.add({ person_id: personId, record: JSON.stringify(record) });
    }
    const parties = new TableWriter(db, 'vote_parties');
    for (const [slug, record] of data.parties || []) {
      parties.add({ slug, record: JSON.stringify(record) });
    }
    return { divisions: div.finish(), division_votes: votes.finish(), vote_persons: persons.finish(), vote_parties: parties.finish() };
  });
  return { counts: out, docs: [{ name: 'votes/index.json', body: JSON.stringify(data.index) }] };
}

/**
 * Stream votes records from a single sequential NDJSON handoff file directly into SQLite
 * (avoids opening and parsing ~4,400 individual shard/person/party JSON files).
 * @param {SqliteHandle} db
 * @param {string} streamFile
 */
export function ingestVotesStream(db, streamFile) {
  /** @type {unknown} */
  let index = null;
  const out = transaction(db, () => {
    const div = new TableWriter(db, 'divisions');
    const votes = new TableWriter(db, 'division_votes');
    const persons = new TableWriter(db, 'vote_persons');
    const parties = new TableWriter(db, 'vote_parties');
    /** @type {Map<number, number>} */
    const shardOrd = new Map();

    for (const line of iterLinesSync(streamFile)) {
      const rec = /** @type {Record<string, unknown>} */ (JSON.parse(line));
      switch (rec['t']) {
        case 'i':
          index = rec['d'];
          break;
        case 'd': {
          const shardNo = Number(rec['s']);
          const ord = shardOrd.get(shardNo) ?? 0;
          shardOrd.set(shardNo, ord + 1);
          writeDivision(div, votes, shardNo, ord, String(rec['id']), /** @type {DivisionRecord} */ (rec['r']));
          break;
        }
        case 'p':
          persons.add({ person_id: String(rec['id']), record: JSON.stringify(rec['r']) });
          break;
        case 'g':
          parties.add({ slug: String(rec['id']), record: JSON.stringify(rec['r']) });
          break;
        default:
          throw new Error(`ingestVotesStream: unknown record type ${String(rec['t'])}`);
      }
    }
    return { divisions: div.finish(), division_votes: votes.finish(), vote_persons: persons.finish(), vote_parties: parties.finish() };
  });
  return { counts: out, docs: [{ name: 'votes/index.json', body: JSON.stringify(index) }] };
}

/**
 * @param {SqliteHandle} db
 * @param {{ votesDir: string, handoffFile?: string | null }} options
 */
export function ingestVotes(db, { votesDir, handoffFile = null }) {
  if (handoffFile && existsSync(handoffFile)) return ingestVotesStream(db, handoffFile);

  const index = readJson(path.join(votesDir, 'index.json'));
  const out = transaction(db, () => {
    const div = new TableWriter(db, 'divisions');
    const votes = new TableWriter(db, 'division_votes');
    const dir = path.join(votesDir, 'divisions');
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
      const shard = JSON.parse(readFileSync(path.join(dir, file), 'utf8'));
      const shardNo = Number(shard.shard ?? file.slice(0, -5));
      Object.entries(shard.divisions || {}).forEach(([id, record], ord) => {
        writeDivision(div, votes, shardNo, ord, id, /** @type {DivisionRecord} */ (record));
      });
    }
    const persons = new TableWriter(db, 'vote_persons');
    const pdir = path.join(votesDir, 'persons');
    if (existsSync(pdir)) {
      for (const file of readdirSync(pdir).filter((f) => f.endsWith('.json')).sort()) {
        persons.add({ person_id: file.slice(0, -5), record: JSON.stringify(JSON.parse(readFileSync(path.join(pdir, file), 'utf8'))) });
      }
    }
    const parties = new TableWriter(db, 'vote_parties');
    const qdir = path.join(votesDir, 'parties');
    if (existsSync(qdir)) {
      for (const file of readdirSync(qdir).filter((f) => f.endsWith('.json')).sort()) {
        parties.add({ slug: file.slice(0, -5), record: JSON.stringify(JSON.parse(readFileSync(path.join(qdir, file), 'utf8'))) });
      }
    }
    return { divisions: div.finish(), division_votes: votes.finish(), vote_persons: persons.finish(), vote_parties: parties.finish() };
  });
  return { counts: out, docs: [{ name: 'votes/index.json', body: JSON.stringify(index) }] };
}
