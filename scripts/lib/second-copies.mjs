// @ts-check
/**
 * Which sources of the holdings list (scripts/lib/holdings.mjs) have a second copy, worked out from
 * where their copies are and never typed (owner, 23 Dec 2026: 21 typed answers were wrong). A second
 * copy is on a different disk: two files on one disk count as one.
 *
 * What has to be covered is each location that holds something of ours (an `original` or a `part`;
 * the `copy` itself where a row has nothing else). It is covered by a `copy` elsewhere, or by a
 * snapshot of its drive that has it. Two originals never cover each other: rows use the role for
 * different files of one source. A copy covers the whole row unless its `copyOf` says which paths.
 *
 * Also the plan of a second copy for a row that lacks one (scripts/build/holdings-copy.mjs makes it).
 */
import path from 'node:path';
import { DRIVE_STORES, norm } from './holdings.mjs';
import { PRIVATE_WORDS, privateWordsIn } from './private-words.mjs';

/** @typedef {import('./holdings.mjs').Master} Master */
/** @typedef {import('./holdings.mjs').Source} Source */
/** @typedef {import('./holdings.mjs').Location} Location */
/**
 * `lastMatched`: the oldest of the days its covered places last matched by checksum; null when one
 * was never checked. `single`: the places with no second copy.
 * @typedef {{ status: 'yes' | 'part' | 'no' | 'not-held', lastMatched: string | null, single: string[] }} SecondCopy
 */

/** A drive, a home folder or its Downloads, Desktop or Documents: far more than the source a row means. */
const TOO_BROAD = /^[a-z]:(\/users\/[^/]+(\/onedrive[^/]*)?(\/(downloads|desktop|documents))?)?$/;
/** A folder no tool enters. */
export const isRestricted = (/** @type {string} */ name) => /restricted/i.test(name);

/** A saved sign-in (cookies, a session's state, an .env): never a source, so never copied. */
export const isSignIn = (/** @type {string} */ name) => /^\.env(\.|$)|session[ _-]?(cookies?|state|tokens?)|(^|[ ._-])cookies?\.(json|txt|sqlite|db)$/i.test(name);

/** The disk or service a location is on: a drive letter (each letter is a disk of its own), else its store. @param {Location} l */
const placeOf = (l) => (/^[a-z]:/i.test(l.path) && l.store !== 'google-drive' ? l.path.slice(0, 1).toUpperCase() : l.store);

/**
 * Where a path is inside a snapshot, or null when it is not in what was copied.
 * @param {string} p @param {import('./holdings.mjs').Snapshot} snapshot
 */
function inSnapshot(p, snapshot) {
  const of = norm(snapshot.of);
  if (norm(p) !== of && !norm(p).startsWith(`${of}/`)) return null;
  return `${snapshot.at.replace(/[\\/]+$/, '')}/${p.replace(/\\/g, '/').slice(of.length).replace(/^\/+/, '')}`;
}

/**
 * @param {Source} source
 * @param {Pick<Master, 'snapshots'>} master
 * @param {(p: string) => boolean} exists
 * @returns {SecondCopy}
 */
export function secondCopy(source, master, exists) {
  // What D1 serves is built from the sources: it is neither one nor a copy of one.
  const held = source.locations.filter((l) => l.role !== 'derived' && l.store !== 'd1');
  const copies = held.filter((l) => l.role === 'copy');
  const own = held.filter((l) => l.role !== 'copy');
  const items = own.length ? own : copies;
  if (!items.length) return { status: 'not-held', lastMatched: null, single: [] };
  /** @type {string[]} */
  const single = [];
  /** @type {(string | null)[]} */
  const matched = [];
  for (const item of items) {
    /** @type {(string | null)[]} */
    const covers = copies.filter((c) => c !== item && placeOf(c) !== placeOf(item) && (!c.copyOf || c.copyOf.includes(item.path))).map((c) => c.verified ?? null);
    for (const s of master.snapshots ?? []) {
      const at = inSnapshot(item.path, s);
      if (at && placeOf(item) !== at.slice(0, 1).toUpperCase() && exists(at)) covers.push(s.date);
    }
    if (covers.length) matched.push(covers.reduce((a, b) => ((b ?? '') > (a ?? '') ? b : a)));
    else single.push(item.path);
  }
  const lastMatched = matched.length && matched.every((d) => d !== null) ? /** @type {string} */ ([...matched].sort()[0]) : null;
  return { status: single.length ? (matched.length ? 'part' : 'no') : 'yes', lastMatched, single };
}

/**
 * Every source's answer, by id.
 * @param {Master} master @param {(p: string) => boolean} exists
 * @returns {Map<string, SecondCopy>}
 */
export const secondCopies = (master, exists) => new Map(master.sources.map((s) => [s.id, secondCopy(s, master, exists)]));

/**
 * The sources at risk: they cannot be had again, wholly or in part, and some or all of what we hold
 * is in one place.
 * @param {Master} master @param {(p: string) => boolean} exists
 * @returns {string[]}
 */
export function atRisk(master, exists) {
  return master.sources.flatMap((s) => {
    if (s.replaceable !== 'no' && s.replaceable !== 'part') return [];
    const { status, single } = secondCopy(s, master, exists);
    if (!single.length) return [];
    return [`${s.id} (${s.replaceable === 'no' ? 'cannot' : 'can only partly'} be had again; ${status === 'no' ? 'one copy' : `one copy of ${single.length} of its places`}: ${single.slice(0, 3).join(', ')}${single.length > 3 ? ', ...' : ''})`];
  });
}

/**
 * What a second copy of a row takes: each place on a drive that has none, and those the row's copy
 * under `root` already holds (`again`: so that files added since are taken too). Each goes to
 * `<root>/<id>/<its own name>`, with its drive and folder named when an earlier place has that name.
 * `elsewhere`: single places this tool cannot copy (R2, the Internet Archive, Google Drive).
 * `refused`: places off limits, and shared folders such as Downloads, whose files the row must name.
 * @param {Source} source @param {Master} master @param {(p: string) => boolean} exists
 * @param {string} root the folder the copies are in (the list's `copyRoot`), on another drive
 * `r2`: take the places on R2 too (their `from` is a prefix, `store` r2), but not one several rows
 * name, such as data/maps/: that is not this source.
 * @param {{ again?: boolean, r2?: boolean }} [options]
 * @returns {{ jobs: { from: string, to: string, bytes: number | null, files: number | null, store: string }[], elsewhere: string[], refused: string[] }}
 */
export function copyPlan(source, master, exists, root, { again = false, r2 = false } = {}) {
  const { single } = secondCopy(source, master, exists);
  const own = source.locations.filter((l) => l.role !== 'derived' && l.role !== 'copy').map((l) => l.path);
  const ours = again ? source.locations.find((l) => norm(l.path) === norm(`${root}/${source.id}`)) : undefined;
  const wanted = new Set([...single, ...(ours ? ours.copyOf ?? own : [])]);
  const offLimits = master.folders.filter((f) => f.class === 'off-limits').map((f) => norm(f.path));
  /** @type {{ from: string, to: string, bytes: number | null, files: number | null, store: string }[]} */
  const jobs = [];
  /** @type {string[]} */
  const elsewhere = [];
  /** @type {string[]} */
  const refused = [];
  /** @type {Map<string, string>} */
  const names = new Map();
  for (const p of own) {
    const whole = p.replace(/\\/g, '/').replace(/\/+$/, '');
    const base = path.posix.basename(whole);
    names.set(p, [...names.values()].some((n) => n.toLowerCase() === base.toLowerCase()) ? whole.replace(':', '').split('/').join('__') : base);
  }
  const inside = (/** @type {string} */ p) => [...wanted].some((o) => norm(p).startsWith(`${norm(o)}/`));
  for (const from of wanted) {
    if (inside(from)) continue; // goes with the folder it is in
    const l = /** @type {Location} */ (source.locations.find((x) => x.path === from));
    if (r2 && l.store === 'r2') {
      if (master.sources.some((s) => s.id !== source.id && s.locations.some((x) => x.store === 'r2' && x.path === from))) refused.push(from);
      else jobs.push({ from, to: `${root}/${source.id}/${names.get(from)}`, bytes: l.bytes, files: l.files, store: l.store });
      continue;
    }
    if (!DRIVE_STORES.includes(l.store) || l.store === 'google-drive' || placeOf(l) === root.slice(0, 1).toUpperCase()) { elsewhere.push(from); continue; }
    const at = norm(from);
    if (TOO_BROAD.test(at) || from.split(/[\\/]/).some(isRestricted) || offLimits.some((o) => at === o || at.startsWith(`${o}/`) || o.startsWith(`${at}/`)) || privateWordsIn(at, PRIVATE_WORDS.neverCopied).length > 0) { refused.push(from); continue; }
    jobs.push({ from, to: `${root}/${source.id}/${names.get(from) ?? path.posix.basename(at)}`, bytes: l.bytes, files: l.files, store: l.store });
  }
  return { jobs, elsewhere, refused };
}

/**
 * The row with a finished copy recorded: the location of its folder, added or brought up to
 * date. `copyOf` lists what is in it unless that is the whole row.
 * @param {Source} source
 * @param {{ at: string, from: string[], files: number, bytes: number, date: string }} done
 * @returns {Source}
 */
export function withCopy(source, { at, from, files, bytes, date }) {
  const before = source.locations.find((l) => norm(l.path) === norm(at));
  const covered = [...new Set([...(before?.copyOf ?? []), ...from])];
  const own = source.locations.filter((l) => l.role !== 'copy' && l.role !== 'derived').map((l) => l.path);
  const whole = Boolean(before && !before.copyOf) || own.every((p) => covered.includes(p));
  /** @type {Location} */
  const row = {
    store: at.slice(0, 1).toUpperCase(), path: at, files, bytes, measured: date, role: 'copy', verified: date,
    ...(whole ? {} : { copyOf: covered }),
    note: `second copy; every file checked by SHA-256 on ${date} (manifest in _manifests beside it)`,
  };
  return { ...source, locations: before ? source.locations.map((l) => (l === before ? row : l)) : [...source.locations, row] };
}
