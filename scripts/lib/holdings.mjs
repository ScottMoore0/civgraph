// @ts-check
/**
 * The holdings master list: one private file that says, for every source Civgraph has, its rights,
 * where each copy is, how complete it is, how far it has got towards the site and when it was last
 * checked (owner, 7 Dec 2026). It names private material, so it is never committed, uploaded or
 * published: it lives in the main checkout's gitignored .claude/holdings/ (sources.json, in the
 * shape of config/holdings.schema.json), which every worktree reads from there. On another machine
 * and in CI it does not exist, and everything here answers null or nothing.
 *
 * What is made from it:
 *   - the public source ledger, data/database/source-ledger.json (toPublicLedger): only rows with
 *     a `public` block, whose words are written for the public; scripts/check/rules/source-ledger.mjs
 *     still refuses non-open rights, local paths and private-material words;
 *   - the searchable page beside it (scripts/build/holdings-page.mjs).
 *
 *   npm run holdings:build   write both (scripts/build/holdings.mjs)
 *   npm run holdings:check   what is unlisted, gone or unchecked (scripts/check/rules/holdings.mjs)
 *   npm run holdings:r2      the same for the R2 bucket (scripts/publish/holdings-r2.mjs)
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { validate } from '@civgraph/api/v1/json-schema.js';
import { REPO_ROOT } from '@civgraph/config/node';
import { mainCheckout } from '../dev/worktree/lib.mjs';

/** @typedef {{ store: string, path: string, files: number | null, bytes: number | null, measured: string | null, role: string, note?: string }} Location */
/**
 * The part of a public ledger entry that cannot be read off the row: words written for the public.
 * @typedef {{
 *   category: string, access: string, name?: string, rightsNote?: string,
 *   mirrored: { status: string, approxSize: string | null, asOf: string | null },
 *   extracted: { status: string, what: string, counts: Record<string, number>, targets: string[] },
 *   remaining: string, nextStep: string,
 *   match?: { hosts?: string[], titles?: string[] }, permission?: { decided: string, by: string, terms: string }
 * }} PublicWords
 */
/**
 * @typedef {{
 *   id: string, name: string, category: string, publisher: string, url: string | null,
 *   rights: { class: string, terms: string, licence?: string, decisions: { date: string, text: string }[] },
 *   locations: Location[], hosting: string, secondCopy: string, replaceable: string,
 *   completeness: { held: string, exists: string, gaps: string },
 *   stage: { reached: string, extracted: string, live: string, amounts: string, scripts: string[], feeds: string[] },
 *   upkeep: { lastChecked: string, how: string, nextStep: string },
 *   notes?: string, coveredBy?: string, public?: PublicWords
 * }} Source
 */
/** @typedef {{ path: string, files: boolean, ignore: string[] }} Root */
/** @typedef {{ path: string, class: string, note: string, bytes?: number | null, files?: number | null }} Folder */
/**
 * @typedef {{
 *   schemaVersion: number, asOf: string, description?: string, staleAfterDays: number, copyTo?: string,
 *   ledger?: { asOf: string, description: string, policy: string, liveStores: Record<string, unknown> },
 *   roots: Root[], folders: Folder[], sources: Source[]
 * }} Master
 */

export const MASTER_FILE = 'sources.json';
export const SCHEMA_FILE = path.join(REPO_ROOT, 'config', 'holdings.schema.json');
/** Stores whose paths are on a drive of this machine. */
const DRIVE_STORES = ['C', 'D', 'E', 'F', 'google-drive'];
/** How each store is named in the public ledger: a drive is only ever 'local'. @type {Record<string, string>} */
const PUBLIC_WHERE = { C: 'local', D: 'local', E: 'local', F: 'local', 'google-drive': 'local', r2: 'r2', 'internet-archive': 'internet-archive', d1: 'd1' };

/** The folder the master list is in on the owner's machine, or null outside a git checkout. */
export function masterDir() {
  try { return path.join(mainCheckout(), '.claude', 'holdings'); } catch { return null; }
}

/**
 * The master list, or null where there is none.
 * @param {string | null} [dir]
 * @returns {{ dir: string, master: Master } | null}
 */
export function readMaster(dir = masterDir()) {
  const file = dir && path.join(dir, MASTER_FILE);
  if (!dir || !file || !existsSync(file)) return null;
  return { dir, master: JSON.parse(readFileSync(file, 'utf8')) };
}

/**
 * What is wrong with the list itself: its shape, and what a shape cannot say.
 * @param {Master} master
 * @returns {string[]}
 */
export function masterErrors(master) {
  const errors = validate(JSON.parse(readFileSync(SCHEMA_FILE, 'utf8')), master);
  if (errors.length) return errors;
  const ids = new Set();
  for (const s of master.sources) {
    if (ids.has(s.id)) errors.push(`${s.id}: listed twice`);
    ids.add(s.id);
    if (s.public && s.rights.class !== 'public') errors.push(`${s.id}: has a public entry but its rights are ${s.rights.class}`);
    if (s.public && !s.rights.licence) errors.push(`${s.id}: has a public entry but no rights.licence`);
    if (s.secondCopy === 'not-held' && s.locations.some((l) => l.role === 'original' || l.role === 'copy')) errors.push(`${s.id}: has a copy but secondCopy says not-held`);
  }
  for (const s of master.sources) {
    const owner = s.coveredBy && master.sources.find((x) => x.id === s.coveredBy);
    if (s.coveredBy && !(owner && owner.public)) errors.push(`${s.id}: coveredBy ${s.coveredBy} is not a row with a public entry`);
  }
  return errors;
}

/** A path as compared: forward slashes, no trailing slash, lower case (Windows drives). @param {string} p */
const norm = (p) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/** Whether one path is the other or inside it. @param {string} a @param {string} b */
const related = (a, b) => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);

/** The drive paths the list knows: every row's copies, and the folders that are not sources. @param {Master} master */
function knownPaths(master) {
  return [
    ...master.sources.flatMap((s) => s.locations.filter((l) => DRIVE_STORES.includes(l.store)).map((l) => l.path)),
    ...master.folders.map((f) => f.path),
  ];
}

/**
 * Unlisted entries under the known roots, and listed places that have gone. A root that is not
 * there (a drive unplugged) is reported in `skipped`, and nothing on its drive counts as gone.
 * @param {Master} master
 * @param {{ list: (dir: string) => { name: string, dir: boolean }[] | null, exists: (p: string) => boolean }} disk
 * @returns {{ unlisted: string[], gone: string[], skipped: string[] }}
 */
export function driveProblems(master, disk) {
  const known = knownPaths(master);
  const knownNorm = known.map(norm);
  /** @type {string[]} */
  const unlisted = [];
  /** @type {string[]} */
  const skipped = [];
  const drive = (/** @type {string} */ p) => norm(p).split('/')[0] ?? '';
  const missingDrives = new Set();
  for (const root of master.roots) {
    const entries = disk.list(root.path);
    if (!entries) {
      skipped.push(root.path);
      if (!disk.exists(`${drive(root.path)}/`)) missingDrives.add(drive(root.path));
      continue;
    }
    const ignore = root.ignore.map((p) => new RegExp(`^(?:${p})$`, 'i'));
    for (const e of entries) {
      if ((!e.dir && !root.files) || ignore.some((re) => re.test(e.name))) continue;
      const at = `${root.path.replace(/[\\/]+$/, '')}/${e.name}`;
      if (!knownNorm.some((k) => related(k, norm(at)))) unlisted.push(at);
    }
  }
  const gone = [...new Set(known)].filter((p) => !missingDrives.has(drive(p)) && !disk.exists(p));
  return { unlisted, gone, skipped };
}

/**
 * Rows not checked within the list's `staleAfterDays`, or never.
 * @param {Master} master
 * @param {Date} today
 */
export function staleRows(master, today) {
  const oldest = new Date(today.getTime() - master.staleAfterDays * 86_400_000).toISOString().slice(0, 10);
  return master.sources.filter((s) => s.upkeep.lastChecked === 'unknown' || s.upkeep.lastChecked < oldest)
    .map((s) => `${s.id} (last checked ${s.upkeep.lastChecked})`);
}

/** The R2 key prefixes the list names. @param {Master} master */
const listedPrefixes = (master) => [...new Set(master.sources.flatMap((s) => s.locations.filter((l) => l.store === 'r2').map((l) => l.path)))];

/** The R2 folders above the listed prefixes: where an unlisted one would show. @param {Master} master */
export function r2Folders(master) {
  const listed = listedPrefixes(master);
  const folders = new Set(['']);
  for (const p of listed) {
    const parts = p.replace(/\/$/, '').split('/').slice(0, -1);
    parts.forEach((_, i) => folders.add(`${parts.slice(0, i + 1).join('/')}/`));
  }
  // A folder that is itself listed is covered whole: what is inside it needs no row.
  return [...folders].filter((f) => !listed.some((p) => f && f.startsWith(p))).sort();
}

/**
 * @param {Master} master
 * @param {string[]} found the prefixes in the bucket, one level below each of r2Folders
 * @returns {string[]}
 */
export function prefixProblems(master, found) {
  const listed = listedPrefixes(master);
  return [
    ...found.filter((f) => !listed.some((p) => f.startsWith(p))).map((f) => `R2 prefix not in the list: ${f}`),
    ...listed.filter((p) => !found.some((f) => f.startsWith(p) || p.startsWith(f))).map((p) => `listed R2 prefix has gone: ${p}`),
  ];
}

/**
 * The public source ledger: the rows with a public entry, in the list's order. A citation count
 * is kept from the ledger being replaced (source-ledger.mjs --write counts them).
 * @param {Master} master
 * @param {{ sources: { id: string, extracted: { counts: Record<string, number> } }[] }} before
 */
export function toPublicLedger(master, before) {
  if (!master.ledger) throw new Error('the master list has no `ledger` block (the public ledger\'s own wording)');
  const cited = new Map(before.sources.map((s) => [s.id, s.extracted.counts['provenanceCitations']]));
  const sources = master.sources.flatMap((s) => {
    const p = s.public;
    if (!p) return [];
    const where = [...new Set(s.locations.filter((l) => l.role !== 'derived').map((l) => PUBLIC_WHERE[l.store]).filter((w) => w !== undefined))];
    const citations = cited.get(s.id);
    return [{
      id: s.id, name: p.name ?? s.name, category: p.category, publisher: s.publisher, url: s.url,
      rights: s.rights.licence ?? '', ...(p.rightsNote ? { rightsNote: p.rightsNote } : {}), access: p.access,
      mirrored: { status: p.mirrored.status, where: p.mirrored.status === 'none' ? [] : where, approxSize: p.mirrored.approxSize, asOf: p.mirrored.asOf },
      extracted: { ...p.extracted, counts: { ...p.extracted.counts, ...(p.match ? { provenanceCitations: citations ?? 0 } : {}) } },
      remaining: p.remaining, nextStep: p.nextStep, lastChecked: s.upkeep.lastChecked,
      ...(p.match ? { match: p.match } : {}), ...(p.permission ? { permission: p.permission } : {}),
    }];
  });
  const { asOf, description, policy, liveStores } = master.ledger;
  return { schemaVersion: 1, asOf, description, policy, liveStores, sources };
}
