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
 *   npm run holdings:page    the page alone, whatever else is wrong
 *   npm run holdings:check   what is unlisted, gone or unchecked (scripts/check/rules/holdings.mjs)
 *   npm run holdings:r2      the same for the R2 bucket (scripts/publish/holdings-r2.mjs)
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { validate } from '@civgraph/api/v1/json-schema.js';
import { REPO_ROOT, buildVar } from '@civgraph/config/node';
import { mainCheckout } from '../dev/worktree/lib.mjs';

/**
 * `verified`: the day this copy last matched what it is a copy of, by checksum. `copyOf`: the
 * paths of this row it is a copy of, where it is not a copy of them all (second-copies.mjs).
 * @typedef {{ store: string, path: string, files: number | null, bytes: number | null, measured: string | null, role: string, note?: string, verified?: string, copyOf?: string[] }} Location
 */
/** A whole drive or folder copied at one date, every file checked: what was in `of` then is also in `at`. @typedef {{ of: string, at: string, date: string, note?: string }} Snapshot */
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
/** @typedef {import('@civgraph/intake/source-stages.mjs').SourceStage} SourceStage */
/** Its ids elsewhere. @typedef {{ leads?: string[], plugins?: string[], batches?: string[], datasets?: string[] }} Aka */
/** How it is recognised on the site: regular expressions, a named count, or why there is nothing to look for. @typedef {{ citations?: string, maps?: string, statistics?: string, records?: string, counts?: string[], none?: string }} Match */
/** @typedef {{ date: string, from: string, licence: string, licenceRead: string, manifest: string, note?: string }} Download */
/** @typedef {{ stage: SourceStage, date: string, by: 'owner' | 'session' | 'publish' | 'copy-tool', proof: string }} Move */
/** @typedef {{ date: string, sample: number, errors: number, how: string }} Quality */
/** @typedef {import('@civgraph/intake/source-watch.mjs').Watch} Watch */
/** @typedef {{ why: 'finished' | 'ours' | 'cited-only' | 'not-held' | 'always-changing' | 'private' | 'covered', note?: string, ids: string[] }} Settled  sources that need no watch */
/** @typedef {{ who: 'owner' | 'rights' | 'work' | 'outside', since: string, why: string }} BlockedBy */
/** A source the site cites and Civgraph has no copy of. @typedef {{ kind: 'website' | 'newspaper' | 'book' | 'paper' | 'publisher' | 'record', noted: string }} CitedOnly */
/** Whether we may say we hold a source, which is not whether it may be published. @typedef {'named' | 'cite-only' | 'never'} Disclosure */
/**
 * @typedef {{
 *   id: string, name: string, category: string, publisher: string, url: string | null,
 *   rights: { class: string, terms: string, licence?: string, decisions: { date: string, text: string }[] },
 *   locations: Location[], hosting: string, secondCopy?: string, replaceable: string,
 *   completeness: { held: string, exists: string, gaps: string },
 *   stage: { reached: SourceStage, extracted: string, live: string, amounts: string, scripts: string[], feeds: string[] },
 *   upkeep: { lastChecked: string, how: string, nextStep: string },
 *   notes?: string, itemList?: import('./item-lists.mjs').ItemList, aka?: Aka, match?: Match, download?: Download, history?: Move[], quality?: Quality, watch?: Watch, blockedBy?: BlockedBy, citedOnly?: CitedOnly, disclosure?: Disclosure,
 *   coveredBy?: string, public?: PublicWords
 * }} Source
 */
/** @typedef {{ path: string, files: boolean, ignore: string[] }} Root */
/** @typedef {{ path: string, class: string, note: string, bytes?: number | null, files?: number | null }} Folder */
/**
 * @typedef {{
 *   schemaVersion: number, asOf: string, description?: string, staleAfterDays: number, copyTo?: string, copyRoot?: string, leadsFile?: string, settled?: Settled[],
 *   ledger?: { asOf: string, description: string, policy: string, liveStores: Record<string, unknown> },
 *   roots: Root[], folders: Folder[], snapshots?: Snapshot[], sources: Source[]
 * }} Master
 */

export const MASTER_FILE = 'sources.json';
export const SCHEMA_FILE = path.join(REPO_ROOT, 'config', 'holdings.schema.json');
/** The lettered drives of this machine: each is a disk of its own. */
const DRIVES = ['C', 'D', 'E', 'F', 'H'];
/** Stores whose paths are on a drive of this machine. */
export const DRIVE_STORES = [...DRIVES, 'google-drive'];
/** How each store is named in the public ledger: a drive is only ever 'local'. @type {Record<string, string>} */
const PUBLIC_WHERE = { ...Object.fromEntries(DRIVE_STORES.map((d) => [d, 'local'])), r2: 'r2', 'internet-archive': 'internet-archive', d1: 'd1' };

/** The folder the master list is in on the owner's machine (or CIVGRAPH_HOLDINGS_DIR, for a trial on a made-up list), or null outside a git checkout. */
export function masterDir() {
  const given = buildVar('CIVGRAPH_HOLDINGS_DIR');
  if (given) return given;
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
 * The list without its broken entries, and what is wrong with them: a source, folder or root whose
 * shape is wrong is reported by its id or path and set aside, so that it cannot switch off the
 * checks of the rest. The paths a set-aside row names are kept in `paths`: they are still listed.
 * @param {Master} master
 * @returns {{ errors: string[], sound: Master, broken: { id: string, public: boolean }[], paths: string[] }}
 */
export function soundPart(master) {
  const raw = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (master));
  const found = validate(JSON.parse(readFileSync(SCHEMA_FILE, 'utf8')), master, { limit: Infinity });
  /** @type {Record<string, Set<number>>} */
  const bad = { sources: new Set(), folders: new Set(), roots: new Set(), snapshots: new Set() };
  const listOf = (/** @type {string} */ key) => /** @type {unknown[]} */ (Array.isArray(raw[key]) ? raw[key] : []);
  const nameOf = (/** @type {unknown} */ row) => {
    const r = /** @type {{ id?: unknown, path?: unknown } | null} */ (row && typeof row === 'object' ? row : null);
    return String(r?.id ?? r?.path ?? 'an unnamed entry');
  };
  const errors = found.map((e) => {
    const at = /^\$\.(sources|folders|roots|snapshots)\[(\d+)\]\.?/.exec(e);
    if (!at) return e;
    const [whole, key, index] = /** @type {string[]} */ (/** @type {unknown} */ (at));
    /** @type {Set<number>} */ (bad[/** @type {string} */ (key)]).add(Number(index));
    return `${nameOf(listOf(/** @type {string} */ (key))[Number(index)])}: ${e.slice(/** @type {string} */ (whole).length)}`;
  });
  const keep = (/** @type {string} */ key) => listOf(key).filter((_, i) => !bad[key]?.has(i));
  const brokenRows = [...(bad['sources'] ?? [])].map((i) => /** @type {Partial<Source> | null} */ (listOf('sources')[i]));
  const sound = /** @type {Master} */ (/** @type {unknown} */ ({
    ...raw, sources: keep('sources'), folders: keep('folders'), roots: keep('roots'), snapshots: keep('snapshots'),
    staleAfterDays: typeof raw['staleAfterDays'] === 'number' ? raw['staleAfterDays'] : 120,
  }));
  return {
    errors,
    sound,
    broken: brokenRows.map((r) => ({ id: nameOf(r), public: Boolean(r && typeof r === 'object' && r.public) })),
    paths: brokenRows.flatMap((r) => (r && typeof r === 'object' && Array.isArray(r.locations) ? r.locations : []))
      .filter((l) => l && typeof l.path === 'string' && isDrivePath(l.path)).map((l) => l.path),
  };
}

/** Whether a location's path is on a drive of this machine. @param {string} p */
const isDrivePath = (p) => /^[a-z]:[\\/]/i.test(p);

/**
 * Whether we may say we hold a source: what the row says, or, where it says nothing, `never` for
 * private and personal material and `undecided` for the rest, which waits for the owner.
 * @param {Source} source
 * @returns {Disclosure | 'undecided'}
 */
export const disclosureOf = ({ disclosure, rights }) => disclosure ?? (['never-public', 'personal'].includes(rights.class) ? 'never' : 'undecided');

/** The answers that keep a source out of the public ledger, which is a list of what we hold. @type {string[]} */
export const NOT_TO_SAY = ['never', 'cite-only'];

/**
 * What is wrong with the list itself: its shape, and what a shape cannot say. A row whose shape is
 * wrong is reported and the others are still checked.
 * @param {Master} master
 * @returns {string[]}
 */
export function masterErrors(master) {
  const { errors, sound, broken } = soundPart(master);
  const ids = new Set(broken.map((b) => b.id));
  for (const s of sound.sources) {
    if (ids.has(s.id)) errors.push(`${s.id}: listed twice`);
    ids.add(s.id);
    if (s.public && s.rights.class !== 'public') errors.push(`${s.id}: has a public entry but its rights are ${s.rights.class}`);
    if (s.public && !s.rights.licence) errors.push(`${s.id}: has a public entry but no rights.licence`);
    if (s.public && NOT_TO_SAY.includes(disclosureOf(s))) errors.push(`${s.id}: has a public entry but its disclosure is ${disclosureOf(s)}`);
    if (s.citedOnly && (s.locations.length || s.stage.reached !== 'not-held' || s.replaceable !== 'not-held')) errors.push(`${s.id}: is marked cited, not held, but has a copy or a stage: take citedOnly off it`);
    if (s.citedOnly && !['citations', 'maps', 'statistics', 'records'].some((k) => /** @type {Record<string, unknown>} */ (s.match ?? {})[k])) errors.push(`${s.id}: is marked cited, not held, but has no rule to find its credits by`);
    for (const l of s.locations) {
      if (DRIVES.includes(l.store) && !l.path.toUpperCase().startsWith(`${l.store}:`)) errors.push(`${s.id}: ${l.path} is listed as on drive ${l.store}`);
      for (const p of l.copyOf ?? []) if (!s.locations.some((o) => o !== l && o.path === p)) errors.push(`${s.id}: ${l.path} is a copy of ${p}, which the row does not list`);
    }
  }
  errors.push(...threadErrors(sound.sources), ...settledErrors(sound, ids));
  const publicBroken = new Set(broken.filter((b) => b.public).map((b) => b.id));
  for (const s of sound.sources) {
    const owner = s.coveredBy && sound.sources.find((x) => x.id === s.coveredBy);
    if (s.coveredBy && !(owner && owner.public) && !publicBroken.has(s.coveredBy)) errors.push(`${s.id}: coveredBy ${s.coveredBy} is not a row with a public entry`);
  }
  return errors;
}

/** Whether a source is watched for new versions, needs no watch, or has had no decision. @param {Pick<Master, 'sources' | 'settled'>} master */
export function watchDecisions({ sources, settled = [] }) {
  const done = new Set(settled.flatMap((g) => g.ids));
  const asked = sources.filter((s) => s.watch && s.watch.how !== 'by-hand');
  const byHand = sources.filter((s) => s.watch?.how === 'by-hand');
  const rest = sources.filter((s) => !s.watch);
  return { asked, byHand, settled: rest.filter((s) => done.has(s.id)), undecided: rest.filter((s) => !done.has(s.id)) };
}

/** @param {Master} master @param {Set<string>} ids every row's id, broken ones too @returns {string[]} */
function settledErrors({ sources, settled = [] }, ids) {
  const watched = new Set(sources.filter((s) => s.watch).map((s) => s.id));
  const all = settled.flatMap((g) => g.ids);
  return all.flatMap((id, i) => [
    ...(ids.has(id) ? [] : [`settled: ${id} is not a row`]),
    ...(watched.has(id) ? [`${id}: has a watch and is also under settled`] : []),
    ...(all.indexOf(id) === i ? [] : [`settled: ${id} is there twice`]),
  ]);
}

/** The kinds of name a source has elsewhere. */
export const AKA_KINDS = /** @type {const} */ (['leads', 'plugins', 'batches', 'datasets']);

/**
 * What is wrong with the thread from a lead to the site: a name elsewhere that is another row's own
 * id, a rule that is not a regular expression, or a history that is out of order or stops short of
 * the stage the row says. Rows without these fields are left alone.
 * @param {Source[]} sources
 * @returns {string[]}
 */
function threadErrors(sources) {
  /** @type {string[]} */
  const errors = [];
  const ids = new Set(sources.map((s) => s.id));
  for (const s of sources) {
    for (const kind of AKA_KINDS) {
      for (const name of s.aka?.[kind] ?? []) if (ids.has(name)) errors.push(`${s.id}: ${kind} ${name} is a row's own id; it needs no other name`);
    }
    for (const [part, rule] of Object.entries(s.match ?? {})) {
      if (typeof rule !== 'string' || part === 'none') continue;
      try { new RegExp(rule, 'i'); } catch { errors.push(`${s.id}: match.${part} is not a regular expression`); }
    }
    if (s.match?.none && Object.keys(s.match).length > 1) errors.push(`${s.id}: match.none says there is nothing to look for, beside a rule`);
    if (s.watch && s.watch.how !== 'by-hand' && !s.watch.url) errors.push(`${s.id}: watch has no url`);
    if (s.watch && ['json', 'page'].includes(s.watch.how) && !s.watch.key) errors.push(`${s.id}: a watch of the kind ${s.watch.how} needs a key`);
    const moves = s.history ?? [];
    moves.forEach((m, i) => { if (i && m.date < /** @type {Move} */ (moves[i - 1]).date) errors.push(`${s.id}: history is out of order at ${m.date}`); });
    const last = moves[moves.length - 1];
    if (last && last.stage !== s.stage.reached) errors.push(`${s.id}: stage is ${s.stage.reached} but its history ends at ${last.stage}`);
  }
  return errors;
}

/**
 * The rows by every name they go by in one place (plugins, batches, leads or the data index): their
 * own id, and the names under `aka`. One name may be several rows: a plug-in or a website that
 * draws on several sources has one name for them all ("census" is the reports of every year).
 * @param {Master} master @param {typeof AKA_KINDS[number]} kind
 * @returns {Map<string, Source[]>}
 */
export function byName(master, kind) {
  /** @type {Map<string, Source[]>} */
  const names = new Map(master.sources.map((s) => [s.id, [s]]));
  for (const s of master.sources) for (const name of s.aka?.[kind] ?? []) names.set(name, [...(names.get(name) ?? []), s]);
  return names;
}

/**
 * The source ids no row goes by. A batch's ids may be either kind: one that a plug-in made keeps
 * the plug-in's ids.
 * @param {Master} master @param {readonly string[]} ids
 */
export function unknownSourceIds(master, ids) {
  const known = [byName(master, 'plugins'), byName(master, 'batches')];
  return ids.filter((id) => !known.some((names) => names.has(id)));
}

/**
 * Whether Civgraph has anything of a source: a stage past `not-held`, or, where the stage is not
 * known, a place that is not made from it. (A source read on its own site may have no place here.)
 * @param {Source} source
 */
export const holdsSomething = ({ stage, locations }) => (stage.reached === 'unknown'
  ? locations.some((l) => l.role !== 'derived' && l.store !== 'd1')
  : stage.reached !== 'not-held');

/** A path as compared: forward slashes, no trailing slash, lower case (Windows drives). @param {string} p */
export const norm = (p) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/** Whether one path is the other or inside it. @param {string} a @param {string} b */
const related = (a, b) => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);

/** The drive paths the list knows: every row's copies, and the folders that are not sources. @param {Master} master */
function knownPaths(master) {
  return [
    ...master.sources.flatMap((s) => s.locations.filter((l) => DRIVE_STORES.includes(l.store)).map((l) => l.path)),
    ...master.folders.map((f) => f.path),
    ...(master.snapshots ?? []).map((f) => f.at),
  ];
}

/**
 * Unlisted entries under the known roots, and listed places that have gone. A root that is not
 * there (a drive unplugged) is reported in `skipped`, and nothing on its drive counts as gone.
 * @param {Master} master
 * @param {{ list: (dir: string) => { name: string, dir: boolean }[] | null, exists: (p: string) => boolean }} disk
 * @param {string[]} [alsoListed] paths named by rows set aside as broken (soundPart)
 * @returns {{ unlisted: string[], gone: string[], skipped: string[] }}
 */
export function driveProblems(master, disk, alsoListed = []) {
  const known = [...knownPaths(master), ...alsoListed];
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
 * Rows not checked within the list's `staleAfterDays`, or never. One that is only cited has no copy
 * to check: holdings:index shows whether it is still cited.
 * @param {Master} master
 * @param {Date} today
 */
export function staleRows(master, today) {
  const oldest = new Date(today.getTime() - master.staleAfterDays * 86_400_000).toISOString().slice(0, 10);
  return master.sources.filter((s) => !s.citedOnly && (s.upkeep.lastChecked === 'unknown' || s.upkeep.lastChecked < oldest))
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
    if (NOT_TO_SAY.includes(disclosureOf(s))) throw new Error(`${s.id} may not be said to be held (disclosure: ${disclosureOf(s)}), so it cannot be in the public ledger`);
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
