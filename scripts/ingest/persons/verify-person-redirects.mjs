#!/usr/bin/env node
/**
 * Where every person id answers, by each reader of the merge files: a snapshot to compare before and
 * after a change to the merge log or the registry's `mergedFrom` (confirmed_merge_log.py, 5 Dec 2026),
 * which must change no redirect.
 *
 * The readers: the loader and the published-address ledger (readPersonMerges: the confirmed file
 * first, then the log; resolvePersonId), the Wikidata re-key (personRedirects: `mergedFrom` first,
 * then the confirmed file, the log and the crosswalk), and the division data
 * (build_browse_votes.merged_person_ids: `mergedFrom`, then the log, then the confirmed file). The
 * ids: every id in the published-address ledger, every drop in the three files and every id in a
 * `mergedFrom`.
 *
 *   node scripts/ingest/persons/verify-person-redirects.mjs --out before.json [--root <checkout>]
 *   node scripts/ingest/persons/verify-person-redirects.mjs --out after.json --against before.json
 *
 * With --against it prints every id whose answer changed under any reader and exits 1 if there is one.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from '@civgraph/loader/ingest-registries.mjs';
import { personKeepOf, resolvePersonId } from '../../lib/person-address-ledger.mjs';
import { personRedirects } from '../../lib/wikidata-persons.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');

/** @param {string[]} argv */
function parseArgs(argv) {
  /** @type {{ root: string, out: string | null, against: string | null }} */
  const opts = { root: REPO, out: null, against: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--root') opts.root = path.resolve(String(argv[++i]));
    else if (a === '--out') opts.out = String(argv[++i]);
    else if (a === '--against') opts.against = String(argv[++i]);
    else throw new Error(`unknown argument ${a}`);
  }
  return opts;
}

/**
 * @param {string} root
 * @returns {{ ids: string[], readers: Record<string, Record<string, string | null>> }}
 */
export function snapshot(root) {
  const pers = path.join(root, 'data', 'elections', 'persons');
  const read = (/** @type {string} */ f) => readFileSync(path.join(pers, f), 'utf8');
  const { entities } = /** @type {{ entities: { personId: number | string, mergedFrom?: (number | string)[] }[] }} */ (JSON.parse(read('person_registry.json')));
  const ledger = /** @type {{ ids?: (string | number)[] }} */ (JSON.parse(read('published-person-addresses.json')));
  const files = ['person_id_confirmed_merges.csv', 'person_id_merges.csv', 'ie-ei-crosswalk.csv'];
  const rows = files.map((f) => /** @type {{ keep?: string, drop?: string }[]} */ (parseCsv(read(f))));
  const ids = new Set((ledger.ids || []).map(String));
  for (const table of rows) for (const r of table) if (/^\d+$/.test(String(r.drop || '').trim())) ids.add(String(r.drop).trim());
  for (const e of entities) for (const m of e.mergedFrom || []) ids.add(String(m));
  const sorted = [...ids].sort((a, b) => Number(a) - Number(b));

  const live = new Set(entities.map((e) => String(e.personId)));
  const keepOf = personKeepOf(root);
  const wikidata = personRedirects(entities, rows.flat());
  const votesOut = execFileSync(process.env['CIVGRAPH_PYTHON'] || 'python', ['-c', [
    'import sys, json',
    `sys.path.insert(0, ${JSON.stringify(path.join(REPO, 'scripts', 'build'))})`,
    'import build_browse_votes as b',
    'print(json.dumps({str(k): str(v) for k, v in b.merged_person_ids().items()}))',
  ].join('\n')], { encoding: 'utf8', env: { ...process.env, CIVGRAPH_REPO: root }, maxBuffer: 256 * 1024 * 1024 });
  const votes = /** @type {Record<string, string>} */ (JSON.parse(votesOut.trim().split('\n').pop() || '{}'));

  /** @type {Record<string, Record<string, string | null>>} */
  const readers = { loader: {}, wikidata: {}, votes: {} };
  for (const id of sorted) {
    /** @type {Record<string, string | null>} */ (readers['loader'])[id] = resolvePersonId(id, live, keepOf);
    /** @type {Record<string, string | null>} */ (readers['wikidata'])[id] = wikidata(id);
    /** @type {Record<string, string | null>} */ (readers['votes'])[id] = live.has(id) ? id : (votes[id] ?? null);
  }
  return { ids: sorted, readers };
}

/**
 * Every id whose answer differs between two snapshots, under any reader (an id only one side lists
 * counts as answering null on the other).
 * @param {ReturnType<typeof snapshot>} a
 * @param {ReturnType<typeof snapshot>} b
 */
export function differences(a, b) {
  const out = [];
  const ids = new Set([...a.ids, ...b.ids]);
  for (const reader of Object.keys(a.readers)) {
    const x = a.readers[reader] || {}, y = b.readers[reader] || {};
    for (const id of ids) if ((x[id] ?? null) !== (y[id] ?? null)) out.push(`${reader} ${id}: ${x[id] ?? null} -> ${y[id] ?? null}`);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2));
  const snap = snapshot(opts.root);
  const answering = Object.values(snap.readers['loader'] || {}).filter(Boolean).length;
  console.log(`ids ${snap.ids.length} (answering a person by the loader: ${answering})`);
  if (opts.out) writeFileSync(opts.out, `${JSON.stringify(snap)}\n`);
  if (opts.against) {
    const diff = differences(/** @type {ReturnType<typeof snapshot>} */ (JSON.parse(readFileSync(opts.against, 'utf8'))), snap);
    for (const line of diff.slice(0, 200)) console.log(`  ${line}`);
    console.log(diff.length ? `REDIRECTS CHANGED: ${diff.length}` : 'REDIRECTS IDENTICAL');
    process.exitCode = diff.length ? 1 : 0;
  }
}
