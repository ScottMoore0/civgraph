#!/usr/bin/env node
// @ts-check
/**
 * Refresh the public election files after a records build: make them, test them, and say what an
 * upload would add, replace and leave to be deleted (docs/public-downloads.md). A rehearsal unless
 * told otherwise: it writes only to this computer. Not part of scripts/publish/publish.sh.
 *
 *   node scripts/publish/downloads-refresh.mjs [--db FILE] [--out-dir DIR] [--before DIR] [--listing FILE] [--no-build]
 *       Rehearsal. Makes the files (scripts/build/elections-app/open-data.mjs) and runs its --check; asks the API's own
 *       handler for every election by key and slug, and for every one the published index names;
 *       compares the files with what is published, by content; and writes plan.json and
 *       to-be-deleted.csv to tmp/downloads-refresh. The last line is the plan's id, and why the
 *       owner must be asked first, if he must.
 *         --db         the records database (default: the build in place)
 *         --out-dir    where the files are made (default tmp/open-data/elections)
 *         --before     index.json and the two contests lists of the published release (default
 *                      tmp/open-data/published, kept by the last upload), to see a change of licence
 *         --listing    a saved listing of the published files ("key size date etag" a line), so that
 *                      nothing is asked of R2
 *         --no-build   use the files already in --out-dir
 *   node scripts/publish/downloads-refresh.mjs --upload ID [--yes "HIS WORDS, DATE"] [--out-dir DIR] [--before DIR]
 *       Only with the owner's approval. Uploads that plan: refused when the files or what is published have changed
 *       since, and when there was a reason to ask and --yes does not give his answer. New files go
 *       first, then replacements, then index.json (scripts/lib/r2-upload-order.mjs); then every file is compared again.
 *
 * It never deletes: to-be-deleted.csv is a list, for a step of its own at least an hour later.
 * Credentials: .env.local (r2-env.mjs), read only for the listing.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { retiredSlugRedirect } from '@civgraph/api/handlers/elections/index.js';
import { openDataView } from '@civgraph/api/handlers/elections/open-data.js';
import { parseCsv, toCsv } from '@civgraph/core/csv.mjs';
import { REPO_ROOT } from '@civgraph/config/node';
import { openS3BlobStore } from '@civgraph/storage/s3.mjs';
import { OPEN_DATA_PREFIX } from '../../site/apps/elections/config.js';
import { licenceChanges, reasonsToAsk, refreshPlan, uploadCounts } from '../lib/downloads-refresh.mjs';
import { r2CredentialsOrExit, s3ClientOptions } from './r2-env.mjs';

/** @typedef {import('../lib/downloads-refresh.mjs').FileFacts} FileFacts */
/** @typedef {import('../lib/downloads-refresh.mjs').Contest} Contest */

const { values: opt } = parseArgs({ options: {
  db: { type: 'string' }, 'out-dir': { type: 'string' }, before: { type: 'string' }, listing: { type: 'string' },
  'no-build': { type: 'boolean' }, upload: { type: 'string' }, yes: { type: 'string' },
} });
const OUT = path.resolve(opt['out-dir'] ?? path.join(REPO_ROOT, 'tmp/open-data/elections'));
const BEFORE = path.resolve(opt.before ?? path.join(REPO_ROOT, 'tmp/open-data/published'));
const RECORD = path.join(REPO_ROOT, 'tmp/downloads-refresh');
const PLAN = path.join(RECORD, 'plan.json');
const PREFIX = OPEN_DATA_PREFIX.replace(/\/?$/, '/');
const LISTS = ['bulk/civgraph-elections-contests.csv', 'bulk/civgraph-elections-share-alike-contests.csv'];
const md5 = (/** @type {Buffer} */ b) => createHash('md5').update(b).digest('hex');
const fail = (/** @type {string} */ why) => { console.error(`STOPPED: ${why}`); process.exit(1); };
const run = (/** @type {string[]} */ args) => {
  const r = spawnSync(process.execPath, args, { cwd: REPO_ROOT, stdio: 'inherit' });
  if (r.status !== 0) fail(`${args[0]} ended with ${r.status}`);
};

/** The files made, by path in the set. @returns {Map<string, FileFacts>} */
function madeFiles() {
  /** @type {Map<string, FileFacts>} */
  const out = new Map();
  for (const e of readdirSync(OUT, { withFileTypes: true, recursive: true })) {
    if (!e.isFile()) continue;
    const file = path.join(e.parentPath, e.name);
    const bytes = readFileSync(file);
    out.set(path.relative(OUT, file).split(path.sep).join('/'), { size: bytes.length, md5: md5(bytes) });
  }
  return out;
}

/** The files published, by path in the set. @returns {Promise<Map<string, FileFacts>>} */
async function publishedFiles() {
  /** @type {Map<string, FileFacts>} */
  const out = new Map();
  if (opt.listing) {
    for (const line of readFileSync(opt.listing, 'utf8').split(/\r?\n/).filter(Boolean)) {
      const m = /^(\S+) (\d+) \S+ "?([0-9a-f-]+)"?$/.exec(line);
      if (!m?.[1]?.startsWith(PREFIX)) fail(`${opt.listing}: not a line of a listing of ${PREFIX}: ${line}`);
      else out.set(m[1].slice(PREFIX.length), { size: Number(m[2]), md5: String(m[3]) });
    }
    return out;
  }
  const R2 = r2CredentialsOrExit();
  const store = await openS3BlobStore({ bucket: R2.bucket, clientOptions: s3ClientOptions(R2, { forcePathStyle: false, maxAttempts: 5 }) });
  for await (const o of store.listAll({ prefix: PREFIX })) out.set(o.key.slice(PREFIX.length), { size: Number(o.size), md5: String(o.etag || '').replace(/"/g, '') });
  return out;
}

/** A release's contests with their licence, or null when it is not all in `dir`. @param {string} dir @returns {Contest[] | null} */
function contestsOf(dir) {
  /** @type {Contest[]} */
  const out = [];
  for (const [i, name] of LISTS.entries()) {
    const plain = path.join(dir, name);
    const text = existsSync(`${plain}.gz`) ? gunzipSync(readFileSync(`${plain}.gz`)).toString('utf8') : existsSync(plain) ? readFileSync(plain, 'utf8') : null;
    if (text === null) return null;
    for (const r of /** @type {Record<string, string>[]} */ (parseCsv(text).rows)) out.push({ election_key: String(r['election_key']), contest: String(r['contest']), licence: i ? 'share-alike' : 'cc-by' });
  }
  return out;
}

/**
 * Every election by key and by slug, and every one the published index names, asked of the API's
 * handler over the files just made. @param {any[]} before the elections of the published index
 */
async function unanswered(before) {
  const get = async (/** @type {string} */ key) => {
    const file = path.join(OUT, key.slice(PREFIX.length));
    if (!key.startsWith(PREFIX) || !existsSync(file)) return null;
    const text = readFileSync(file, 'utf8');
    return { body: text, text: async () => text, json: async () => JSON.parse(text) };
  };
  const env = /** @type {any} */ ({ MAPS_BUCKET: { get, head: get } });
  const answer = /** @type {any} */ ((/** @type {any} */ body, /** @type {number} */ status = 200) => ({ body: typeof body === 'string' ? JSON.parse(body) : body, status }));
  const now = JSON.parse(readFileSync(path.join(OUT, 'index.json'), 'utf8')).elections;
  const names = new Set([...now, ...before].flatMap((/** @type {any} */ e) => [e.key, e.slug]).filter(Boolean));
  /** @type {string[]} */
  const bad = [];
  for (const name of names) {
    // An old address is sent on (a 301) before the files are read, as on the site.
    const asked = new URL(`https://local/_api/elections?view=open-data&key=${encodeURIComponent(name)}`);
    const moved = retiredSlugRedirect(asked)?.headers.get('location');
    const a = /** @type {any} */ (await openDataView(env, moved ? new URL(moved, asked) : asked, answer));
    const pointer = a.body?.shareAlike?.json;
    if (a.status !== 200 || (!a.body.contests?.length && !pointer && !a.body.withheld?.length) || (pointer && !existsSync(path.join(OUT, pointer)))) bad.push(name);
  }
  return { asked: names.size, bad };
}

const idOf = (/** @type {Map<string, FileFacts>} */ made, /** @type {Map<string, FileFacts>} */ published) => createHash('sha256')
  .update(JSON.stringify([made, published].map((m) => [...m].map(([k, f]) => `${k} ${f.md5}`).sort()))).digest('hex').slice(0, 12);

/** What the plan is, from the files made and the files published. */
async function compare() {
  const made = madeFiles();
  const published = await publishedFiles();
  const plan = refreshPlan(made, published);
  const beforeIndex = path.join(BEFORE, 'index.json');
  const known = existsSync(beforeIndex) && md5(readFileSync(beforeIndex)) === published.get('index.json')?.md5;
  const was = known ? contestsOf(BEFORE) : null;
  const is = contestsOf(OUT);
  if (!is) return fail(`${OUT} has no list of contests`);
  const licences = was ? licenceChanges(was, is) : null;
  return { id: idOf(made, published), plan, licences, reasons: reasonsToAsk(plan, { published: published.keys(), licences }), before: known ? JSON.parse(readFileSync(beforeIndex, 'utf8')).elections : [] };
}

async function rehearse() {
  const build = 'scripts/build/elections-app/open-data.mjs';
  if (!opt['no-build']) run([build, '--out-dir', OUT, ...(opt.db ? ['--db', opt.db] : [])]);
  run([build, '--check', '--out-dir', OUT]);
  const { id, plan, licences, reasons, before } = await compare();
  const { asked, bad } = await unanswered(before);
  if (bad.length) fail(`${bad.length} of ${asked} elections are not answered: ${bad.slice(0, 5).join(', ')}`);
  const n = uploadCounts(plan);
  mkdirSync(RECORD, { recursive: true });
  writeFileSync(PLAN, `${JSON.stringify({ id, made: new Date().toISOString(), outDir: OUT, counts: { ...n, unchanged: plan.unchanged, gone: plan.gone.length }, reasons, licences, plan }, null, 1)}\n`);
  writeFileSync(path.join(RECORD, 'to-be-deleted.csv'), toCsv(['file', 'bytes'], plan.gone.map((f) => [PREFIX + f.key, f.size])));
  console.log(`API: ${asked} elections asked for by key and slug, all answered`);
  console.log(`To upload: ${n.new} new, ${n.changed} replaced, ${n.lists} list(s) last; ${n.bytes} bytes. Unchanged: ${plan.unchanged}`);
  console.log(`To be deleted, in a step of its own: ${plan.gone.length} files, ${plan.gone.reduce((t, f) => t + f.size, 0)} bytes`);
  for (const c of (licences ?? []).slice(0, 5)) console.log(`  licence: ${c.contest}: ${c.was} -> ${c.is}`);
  console.log(reasons.length ? `Plan ${id}: ASK THE OWNER FIRST: ${reasons.join('; ')}` : `Plan ${id}: routine`);
}

/** @param {string} id */
async function upload(id) {
  if (opt.listing) fail('--listing is for a rehearsal');
  const held = existsSync(PLAN) ? JSON.parse(readFileSync(PLAN, 'utf8')) : null;
  if (held?.id !== id || held.outDir !== OUT) fail(`plan ${id} is not the last one rehearsed for ${OUT}`);
  if (held.reasons.length && !opt.yes) fail(`the owner must be asked first (${held.reasons.join('; ')}); give his answer with --yes`);
  if ((await compare()).id !== id) fail('the files, or what is published, have changed since the rehearsal: rehearse again');
  run(['scripts/publish/r2-upload-tree.mjs', OUT, PREFIX.replace(/\/$/, ''), '--changed-only']);
  const after = refreshPlan(madeFiles(), await publishedFiles());
  if (after.added.length || after.changed.length) fail(`${after.added.length + after.changed.length} files are still not what was made`);
  mkdirSync(path.join(BEFORE, 'bulk'), { recursive: true });
  for (const name of ['index.json', ...LISTS.map((l) => `${l}.gz`)]) copyFileSync(path.join(OUT, name), path.join(BEFORE, name));
  writeFileSync(path.join(RECORD, `uploaded-${id}.json`), `${JSON.stringify({ ...held, uploaded: new Date().toISOString(), yes: opt.yes ?? null }, null, 1)}\n`);
  console.log(`Uploaded plan ${id}; every file is there. ${after.gone.length} files are named by no list any more: to-be-deleted.csv`);
}

await (opt.upload ? upload(opt.upload) : rehearse());
