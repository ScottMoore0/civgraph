#!/usr/bin/env node
// @ts-check
/**
 * Second copies of the sources in the private holdings list, on another disk, each file proved by
 * checksum (scripts/lib/verified-copy.mjs says how; scripts/lib/second-copies.mjs says which).
 * Without --yes it only lists what it would copy. It adds files and never overwrites, moves or
 * deletes one; it skips links, folders named RESTRICTED and the list's off-limits folders.
 *
 *   npm run holdings:copy                               what has no second copy, and its size
 *   npm run holdings:copy -- --ids a,b [--measure]      the same for some; --measure counts the files
 *   npm run holdings:copy -- --ids a,b --yes            copy them, or add what is new since the last copy
 *   npm run holdings:copy -- --ids a,b --verify         read the copies again against their manifests
 *   ... --record                                        and write the date into the list (backed up first)
 *   ... --root <folder>                                 for a source whose only copy is on the usual drive
 *
 * The copies go to the list's `copyRoot`, a folder for each source, with the manifests in _manifests.
 *
 * A folder on R2, the Internet Archive or Google Drive is listed but not copied: this reads disks.
 */
import { copyFileSync, existsSync, readFileSync, renameSync, statfsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MASTER_FILE, masterDir, readMaster, soundPart } from '../lib/holdings.mjs';
import { atRisk, copyPlan, withCopy } from '../lib/second-copies.mjs';
import { copyAll, listFiles, verifyAll } from '../lib/verified-copy.mjs';

const argv = process.argv.slice(2);
const FLAGS = ['--ids', '--root', '--yes', '--verify', '--record', '--measure'];
const unknown = argv.filter((a, i) => (a.startsWith('--') ? !FLAGS.includes(a) : !['--ids', '--root'].includes(argv[i - 1] ?? '')));
const valueOf = (/** @type {string} */ flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] ?? '' : ''; };
const has = (/** @type {string} */ flag) => argv.includes(flag);
/** @param {string} why @returns {never} */
const stop = (why) => { console.error(`FAIL: ${why}`); process.exit(2); };

const ids = valueOf('--ids').split(',').map((s) => s.trim()).filter(Boolean);
if (unknown.length) stop(`unknown argument ${unknown.join(' ')}`);
if (has('--ids') && !ids.length) stop('--ids was given with no ids');
if ((has('--yes') || has('--verify')) && !ids.length) stop('--yes and --verify need --ids');
if (has('--yes') && has('--verify')) stop('--yes or --verify, not both');
if (has('--record') && !has('--yes') && !has('--verify')) stop('--record goes with --yes or --verify');

const held = readMaster();
if (!held) { console.log('holdings-copy: no master list on this machine; nothing to copy'); process.exit(0); }
const { sound, broken } = soundPart(held.master);
const root = (valueOf('--root') || sound.copyRoot || '').replace(/\\/g, '/').replace(/\/+$/, '');
if (!/^[A-Z]:\/(.*\/)?[^/]*second-copies$/i.test(root)) stop('the list has no copyRoot, or --root is not a folder called ...second-copies');
for (const b of broken) console.log(`note: ${b.id} is a broken row (npm run holdings:check); left out`);
const missing = ids.filter((id) => !sound.sources.some((s) => s.id === id));
if (missing.length) stop(`not in the list: ${missing.join(', ')}`);
const chosen = sound.sources.filter((s) => !ids.length || ids.includes(s.id));
const gb = (/** @type {number | null} */ b) => (b === null ? 'size not recorded' : `${(b / 1e9).toFixed(b < 1e8 ? 3 : 1)} GB`);
const manifestOf = (/** @type {string} */ id) => `${root}/_manifests/${id}.tsv`;
const today = () => new Date().toLocaleDateString('sv');

/**
 * The list as it is now, with one row's copy recorded: read again first, since others edit it.
 * @param {string} id @param {{ from: string[], files: number, bytes: number }} done
 */
function record(id, done) {
  const dir = /** @type {string} */ (masterDir());
  const file = path.join(dir, MASTER_FILE);
  const text = readFileSync(file, 'utf8');
  const master = /** @type {import('../lib/holdings.mjs').Master} */ (JSON.parse(text));
  const i = master.sources.findIndex((s) => s.id === id);
  const row = master.sources[i];
  if (!row) return console.error(`FLAG: ${id} has left the list; not recorded`);
  master.sources[i] = withCopy(row, { at: `${root}/${id}`, date: today(), ...done });
  copyFileSync(file, `${file}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}-holdings-copy`);
  writeFileSync(`${file}.new`, `${JSON.stringify(master, null, 1)}${text.endsWith('\n') ? '\n' : ''}`);
  renameSync(`${file}.new`, file);
  console.log(`  recorded in the list: ${root}/${id}`);
}

if (has('--verify')) {
  for (const s of chosen) {
    if (!existsSync(manifestOf(s.id))) { console.error(`FLAG: ${s.id}: no manifest at ${manifestOf(s.id)}`); process.exitCode = 1; continue; }
    const { files, bytes, problems, roots } = await verifyAll(manifestOf(s.id));
    for (const p of problems) console.error(`FLAG: ${s.id}: ${p}`);
    console.log(`${s.id}: ${files} files, ${gb(bytes)}, ${problems.length} wrong`);
    if (problems.length || !files) process.exitCode = 1;
    else if (has('--record')) {
      const inside = s.locations.map((l) => l.path).filter((p) => roots.some((r) => r.toLowerCase() === p.toLowerCase() || r.toLowerCase().startsWith(`${p.toLowerCase().replace(/\/+$/, '')}/`)));
      record(s.id, { from: inside, files, bytes });
    }
  }
  process.exit();
}

let total = 0;
let unsized = 0;
/** @type {string[]} */
const elsewhereAll = [];
for (const s of chosen) {
  const { jobs, elsewhere, refused } = copyPlan(s, sound, existsSync, root, { again: ids.length > 0 });
  elsewhereAll.push(...elsewhere.map((p) => `${s.id}: ${p}`));
  for (const p of refused) console.log(`${s.id}: ${p} is never copied: it is off limits, or a shared folder whose files the row should name`);
  if (!jobs.length) { if (ids.length) console.log(`${s.id}: nothing to copy to ${root}`); continue; }
  console.log(`${s.id} (${s.replaceable === 'yes' ? 'can be downloaded again' : `can be downloaded again: ${s.replaceable}`})`);
  let bytes = 0;
  for (const j of jobs) {
    if (!existsSync(j.from)) { console.log(`  gone: ${j.from}`); continue; }
    const seen = has('--measure') || has('--yes') ? listFiles(j.from, j.to) : null;
    const size = seen ? seen.files.reduce((sum, f) => sum + f.bytes, 0) : j.bytes;
    if (size === null) unsized += 1; else { bytes += size; total += size; }
    console.log(`  ${j.from} -> ${j.to}  ${gb(size)}${seen ? `, ${seen.files.length} files, ${seen.skipped.length} left out` : ''}`);
    for (const k of (seen?.skipped ?? []).slice(0, 5)) console.log(`    left out (${k.why}): ${k.path}`);
  }
  if (!has('--yes')) continue;
  const free = statfsSync(`${root.slice(0, 2)}/`);
  if (free.bavail * free.bsize < bytes + 20e9) stop(`${root.slice(0, 2)} has not the room for ${gb(bytes)} with 20 GB to spare`);
  const done = await copyAll(jobs.filter((j) => existsSync(j.from)), { manifest: manifestOf(s.id), log: console.log });
  for (const p of done.problems) console.error(`FLAG: ${p}`);
  console.log(`  ${done.copied} copied, ${done.already} already there, ${done.different} different (left alone), ${done.failed} failed, ${done.skipped.length} left out`);
  const unread = done.skipped.filter((k) => k.why === 'online-only' || k.why === 'unreadable').length;
  if (done.problems.length || unread || jobs.some((j) => !existsSync(j.from))) { process.exitCode = 1; console.error(`FLAG: ${s.id} is not wholly copied; not recorded`); }
  else if (has('--record')) record(s.id, { from: jobs.map((j) => j.from), files: done.files, bytes: done.bytes });
}
if (!has('--yes')) {
  console.log(`\n${gb(total)} to copy${ids.length ? ' or check' : ''}${unsized ? `, and ${unsized} places whose size is not recorded` : ''}. Nothing was written.`);
  if (elsewhereAll.length) console.log(`One copy, and not on a disk this can read to ${root}:\n  ${elsewhereAll.join('\n  ')}`);
  const risk = atRisk(sound, existsSync);
  if (!ids.length) console.log(`${risk.length} sources cannot wholly be had again and lack a second copy:\n  ${risk.join('\n  ')}`);
}
