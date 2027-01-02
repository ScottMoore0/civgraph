#!/usr/bin/env node
/**
 * Write sitemap.xml (a sitemap index) and the sitemaps it lists under sitemaps/.
 *
 *   sitemaps/pages.xml                  the top-level public pages
 *   sitemaps/browse-<type>[-N].xml      every Browse record, at its path-style URL
 *                                       (/browse/<type>/<slug>, served with the record's
 *                                       own title by functions/browse/<type>/); for an entity
 *                                       type (constituencies, bodies, publishers, places) its
 *                                       list page /browse/<type>/ too
 *   sitemaps/proni.xml                  the PRONI catalogue's top-level collections
 *
 * Record URLs are path-style because a hash route (/browse/#/persons/...) is never sent
 * to the server: a search engine sees one page for all of Browse.
 *
 * WHERE THE RECORDS COME FROM, AND WHY A MISSING SOURCE KEEPS THE OLD FILE
 *
 * The Browse indexes (data/browse/*.json and their shards) are build output that is not
 * committed: they are uploaded to R2. A local build has them; the Pages build, which runs
 * `npm run build` on a clean checkout, does not. So the record sitemaps are committed, and
 * a type whose index is absent keeps its committed file rather than being written empty:
 * a deploy can never shrink the sitemap to the top-level pages. The entity types have no Browse
 * index: their records are rows of the records build (browse_entities), read from the database
 * recordPaths() names (CIVGRAPH_RECORDS_DB for a copy elsewhere), and a missing database or table
 * keeps their committed files the same way. The same holds for
 * sitemaps/proni.xml: proni-roots.json is no longer built (data phase 4; the roots come from
 * /_api/proni/node), so the roots are read from a Browse tree that holds one, else from the
 * committed proni.xml itself.
 *
 * Limits: a sitemap holds at most 50,000 URLs and 50 MB. Files are split at 45,000 URLs,
 * and the size is checked as each file is written.
 *
 * LASTMOD: EACH URL'S LAST-CHANGED DATE, DERIVED FROM ITS CONTENT (owner approved, 3 Dec 2026)
 *
 * Every URL is fingerprinted from what its page shows: a record page from its rows in the records
 * build (packages/loader/src/record-fingerprints.mjs), a top-level page from its source file
 * (PAGE_SOURCES, less scripts, styles and cache tokens). The ledger LEDGER_FILE keeps each URL's
 * fingerprint and date; an unchanged fingerprint keeps its date, a changed one or a new URL is
 * dated the day of the build (scripts/build/sitemap-lastmod.mjs). So unchanged inputs write the
 * same sitemaps on any day, and never the build date for everything (owner, 29 Nov 2026).
 * The first time a group is dated (no ledger lines for it), it takes a real date instead of today:
 * a register of interests entry its register date (recordLastmod), every other record the date of
 * the commit the records build was made from, a top-level page its source file's last commit.
 * A sitemap index entry carries the latest date of its sitemap. The PRONI roots are dated by the
 * catalogue's latest load (PRONI_LOADS_FILE, owner approved 4 Dec 2026): the catalogue is a
 * separate database loaded by hand and re-imported as a whole, and each load is recorded there
 * (docs/proni-search-deploy.md); a new load dates every root on its load day.
 * Record groups are rewritten (and dated) only when the records build is present; without it they
 * keep their committed files, as above. So does the persons group of a build made without the
 * division dataset (dataset votes_from 'none': a clean checkout, CI, check:clean), since a person's
 * fingerprint includes their votes (recordFingerprints returns null for it).
 *
 *   node scripts/build/build-sitemap.mjs           write
 *   node scripts/build/build-sitemap.mjs --check   fail if the files on disk are invalid or stale
 *   node scripts/build/build-sitemap.mjs --data-root ../boundaries-website
 *                                            read the Browse indexes from another checkout
 *   --out-root DIR   read and write site/ and the ledger under DIR (the tests)
 *   --today YYYY-MM-DD   the day a changed URL is dated (default: today, UTC; the tests)
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BROWSE_DIR, REPO_ROOT, localPathForUrl } from '@civgraph/loader/paths.mjs';
import { listFingerprint, recordFingerprints } from '@civgraph/loader/record-fingerprints.mjs';
import { SITE as SITE_CONFIG, recordPaths } from '@civgraph/config/node';
import { openSqlite, openSqliteHandle } from '@civgraph/storage/node';
import { BROWSE_ENTITIES } from '@civgraph/api/queries/browse-entities.js';
import { ENTITY_PAGE_TYPE_IDS, PAGE_TYPE_IDS } from '@civgraph/ui/page-types.mjs';
import { livePages } from '@civgraph/ui/templates/info-pages.js';
import { findCivgraphFast, recordsSitemapFingerprintFast } from '../lib/civgraph-fast.mjs';
import { PRONI_LOADS_FILE, dateGroup, formatLedger, isCalendarDay, latestDate, latestProniLoad, pageFingerprint, parseLedger } from './sitemap-lastmod.mjs';

/** @typedef {import('./sitemap-lastmod.mjs').Fingerprinted} Fingerprinted */
/** @typedef {import('./sitemap-lastmod.mjs').Ledger} Ledger */
/** @typedef {import('@civgraph/storage/node').RecordStore} RecordStore */

const SITE = SITE_CONFIG.origin;
const OUT_DIR = 'sitemaps';
const INDEX_FILE = 'sitemap.xml';
const argValue = (/** @type {string} */ flag) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? /** @type {string} */ (process.argv[i + 1]) : null;
};
// --out-root: where site/ and the ledger are read and written (the tests); the working directory by default.
const OUT_ROOT = argValue('--out-root') || '';
// OUT_DIR and INDEX_FILE are served paths; the files are in site/ (root tidy, 8 Nov 2026).
const onDisk = (/** @type {string} */ f) => path.join(OUT_ROOT, 'site', f);
/** The <lastmod> ledger: path, fingerprint, date (scripts/build/sitemap-lastmod.mjs). Read by this builder only. */
export const LEDGER_FILE = 'data/database/sitemap-lastmod.tsv';
const ledgerOnDisk = () => path.join(OUT_ROOT, LEDGER_FILE);
const TODAY_ARG = argValue('--today');
if (TODAY_ARG && !isCalendarDay(TODAY_ARG)) throw new Error(`--today ${TODAY_ARG}: not a YYYY-MM-DD date`);
const TODAY = TODAY_ARG || new Date().toISOString().slice(0, 10);
// --data-root reads the Browse indexes from another checkout (a git worktree has none).
const dataRootIndex = process.argv.indexOf('--data-root');
const DATA_ROOT = dataRootIndex >= 0 && process.argv[dataRootIndex + 1] ? process.argv[dataRootIndex + 1] : null;
const BROWSE = DATA_ROOT ? path.join(DATA_ROOT, 'data/browse') : BROWSE_DIR;
// A shard URL (/data/browse/person-shards/...) is read from the same tree as its index.
const shardPath = (/** @type {string} */ url) => (DATA_ROOT ? path.join(DATA_ROOT, String(url).replace(/^\/+/, '')) : localPathForUrl(url));
const MAX_URLS = 45000;
const MAX_BYTES = 50 * 1024 * 1024;
const CHECK = process.argv.includes('--check');
const ALLOW_SHRINK = process.argv.includes('--allow-shrink');

// The public pages a reader can reach from the site's navigation. /proni is the PRONI
// search app (functions/proni.js) and /qub the QUB Library search app (functions/qub.js);
// everything else is a static page.
export const TOP_LEVEL_PAGES = [
  '/',
  '/maps/',
  '/browse/',
  '/records/',
  '/catalogue/',
  '/apps/',
  '/elections/',
  '/lawmakers/',
  // The word counts, Words in parliament at /apps/words/ until 9 Dec 2026 (site/_redirects).
  '/lawmakers/words',
  '/proni',
  '/qub',
  '/pages/about',
  '/pages/census-explorer',
  '/pages/townlands',
  '/pages/census-answers',
  // Not /pages/status: off the menus and out of search engines since 18 Dec 2026 (owner approval);
  // its address still works, with a noindex line.
  '/pages/api',
  // Every download in one place (owner, 27 Dec 2026).
  '/pages/downloads',
  // Contact (Phelim Birch's text, owner approval 18 Dec 2026).
  '/pages/contact',
  // Phelim Birch's two forms (owner approval 18 Dec 2026).
  '/pages/report',
  '/pages/submit',
  // Two sections of the Ulster Year Book in full (owner, 23 Dec 2026).
  '/pages/ulster-year-book-1962',
  '/pages/ulster-year-book-1973',
  // One work's facts as tables (owner, 23 Dec 2026).
  '/pages/town-councils',
  '/pages/boundary-commission-1925',
  '/pages/boroughs-1835',
  // The information pages the owner has made public (none now: Licence and How to cite are sections of About).
  ...livePages().map((p) => p.path),
];

/**
 * The file a top-level page is served from (its content, for its <lastmod>): /x/ is site/x/index.html
 * and /pages/x is site/pages/x.html; the others are named. Repository-relative.
 * @param {string} page
 */
export function pageSource(page) {
  /** @type {Record<string, string>} */
  const named = {
    '/lawmakers/': 'site/apps/lawmakers/index.html',   // site/_redirects serves /lawmakers/ from it
    '/elections/': 'site/apps/elections/index.template.html',   // the app's shell (index.html is built from it)
    '/proni': 'site/apps/proni-search/index.html',     // the shell packages/api/src/handlers/proni/shell.js serves
    '/qub': 'site/apps/qub-catalogue/index.html',      // the shell packages/api/src/handlers/qub/page.js serves
    '/lawmakers/words': 'site/apps/lawmakers/words-view.js',   // the word counts' page (the shell is the app's)
  };
  if (named[page]) return /** @type {string} */ (named[page]);
  if (page.endsWith('/')) return `site${page}index.html`;
  return `site${page}.html`;
}

/**
 * The date of a git commit, or of the last commit that touched a file (YYYY-MM-DD), or null.
 * @param {string[]} args  git log arguments
 */
function gitDate(args) {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%cs', ...args], { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return isCalendarDay(out) ? out : null;
  } catch {
    return null;
  }
}

// Browse types with a path-style page (the page-types registry, packages/ui/src/page-types.mjs),
// sorted, and the index each is read from: data/browse/<type>.json.
export const BROWSE_SITEMAP_TYPES = [...PAGE_TYPE_IDS].sort();
const BROWSE_INDEX_FILES = Object.fromEntries(BROWSE_SITEMAP_TYPES.map((type) => [type, `${type}.json`]));

const xmlEscape = (/** @type {unknown} */ value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

/** The same slug rule as Browse (core's slugify) and build-browse-indexes.mjs. */
function slugify(/** @type {unknown} */ value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'entry';
}

/** @typedef {string | { loc: string, lastmod?: string | null }} SitemapEntry  a URL, with its last-changed date when known */

const entryLoc = (/** @type {SitemapEntry} */ entry) => (typeof entry === 'string' ? entry : entry.loc);

export function urlsetXml(/** @type {SitemapEntry[]} */ urls) {
  const body = urls.map((entry) => {
    const lastmod = typeof entry === 'string' ? null : entry.lastmod;
    return `  <url><loc>${xmlEscape(entryLoc(entry))}</loc>${lastmod ? `<lastmod>${xmlEscape(lastmod)}</lastmod>` : ''}</url>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

/** A sitemap index: each sitemap, with the latest <lastmod> of its URLs when it has one. */
export function sitemapIndexXml(/** @type {(string | { file: string, lastmod?: string | null })[]} */ files) {
  const body = files.map((entry) => {
    const file = typeof entry === 'string' ? entry : entry.file;
    const lastmod = typeof entry === 'string' ? null : entry.lastmod;
    return `  <sitemap><loc>${xmlEscape(`${SITE}/${file}`)}</loc>${lastmod ? `<lastmod>${xmlEscape(lastmod)}</lastmod>` : ''}</sitemap>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</sitemapindex>\n`;
}

/**
 * @param {string} type
 * @param {string} slug
 */
export function browseRecordUrl(type, slug) {
  return `${SITE}/browse/${type}/${encodeURIComponent(slug)}`;
}

/** /proni/AA/3: each part of the reference is a path segment. */
export function proniRecordUrl(/** @type {unknown} */ ref) {
  return `${SITE}/proni/${String(ref).split('/').map(encodeURIComponent).join('/')}`;
}

/**
 * The PRONI roots to date, sorted. The catalogue is a separate database re-imported as a whole, so
 * a root's content is the load it came from: its fingerprint names the load and a new load dates
 * every root on its load day (changedDate), not the day of the build. Without a recorded load the
 * roots stay undated. Pure.
 * @param {string[]} locs
 * @param {string | null} loadDate
 * @returns {(string | Fingerprinted)[]}
 */
export function proniEntries(locs, loadDate) {
  const sorted = [...new Set(locs)].sort();
  if (!isCalendarDay(loadDate)) return sorted;
  return sorted.map((loc) => ({ loc, fingerprint: `load-${loadDate}`, firstDate: loadDate, changedDate: loadDate }));
}

/** A sitemap <loc>'s text as a URL (the inverse of xmlEscape). */
const xmlUnescape = (/** @type {string} */ value) => value
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

function readJson(/** @type {string} */ file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** A Browse index's items, following a sharded layout as Browse (site/browse/data.js) does; null if absent. */
/**
 * @param {string} type
 * @returns {BrowseItem[] | null}
 */
function readBrowseItems(type) {
  const file = path.join(BROWSE, /** @type {string} */ (BROWSE_INDEX_FILES[type]));
  if (!existsSync(file)) return null;
  const index = readJson(file);
  if (index.indexLayout !== 'sharded') return Array.isArray(index.items) ? index.items : null;
  /** @type {BrowseItem[]} */
  const items = [];
  for (const shard of index.shards || []) {
    const shardFile = shard.url ? shardPath(shard.url) : '';
    if (!shardFile || !existsSync(shardFile)) return null;   // a partial index is no index
    items.push(...(readJson(shardFile).items || []));
  }
  return items;
}

/** @typedef {{ slug?: string, id?: string, key?: string, title?: string }} BrowseItem */

/**
 * An entity type's slugs from the records build (browse_entities, in its order), or null when the
 * database or its table is absent or holds none of the type: the caller keeps the committed file.
 * @param {string} type
 * @param {RecordStore | null} [store]  the records build, already open; opened here when absent
 * @returns {Promise<string[] | null>}
 */
export async function readEntitySlugs(type, store = null) {
  const file = recordPaths().RECORDS_DB;
  if (!store && !existsSync(file)) return null;
  const db = store || openSqlite(file, { readOnly: true });
  try {
    const total = Number(await db.value(BROWSE_ENTITIES.count, [type])) || 0;
    if (!total) return null;
    const rows = await db.all(BROWSE_ENTITIES.page, [type, total, 0]);
    return rows.map((row) => String(row['slug']));
  } catch {
    return null;   // a build from before migration 0008
  } finally {
    if (!store) await db.close();
  }
}

/**
 * The date to give a register of interests entry the first time its group is dated: the register
 * as published on its date, so that date is when the page's content last changed (owner, 29 Nov
 * 2026). Null for every other type (an election's, a map's or a source's date is what it is about,
 * not when its page changed): those take the records build's commit date.
 * @param {string} type
 * @param {BrowseItem & { date?: unknown }} item
 * @returns {string | null}
 */
export function recordLastmod(type, item) {
  if (type === 'register-interests' && isCalendarDay(item.date)) return /** @type {string} */ (item.date);
  return null;
}

function recordSlug(/** @type {BrowseItem} */ item) {
  return item.slug || slugify(item.id || item.key || item.title);
}

/**
 * @template T
 * @param {T[]} list
 * @param {number} size
 */
function chunk(list, size) {
  /** @type {T[][]} */
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** The files a type is written to: browse-persons.xml, or browse-sources-1.xml, -2... */
/**
 * @param {string} prefix
 * @param {number} count
 */
function typeFiles(prefix, count) {
  if (count <= 1) return [`${OUT_DIR}/${prefix}.xml`];
  return Array.from({ length: count }, (_, i) => `${OUT_DIR}/${prefix}-${i + 1}.xml`);
}

function existingFiles(/** @type {string} */ prefix) {
  if (!existsSync(onDisk(OUT_DIR))) return [];
  const pattern = new RegExp(`^${prefix}(?:-\\d+)?\\.xml$`);
  return readdirSync(onDisk(OUT_DIR)).filter((name) => pattern.test(name)).map((name) => `${OUT_DIR}/${name}`);
}

/**
 * The sitemap group a ledger path belongs to: pages, browse-<type> or proni. Pure.
 * @param {string} urlPathValue
 */
export function groupOfPath(urlPathValue) {
  if (TOP_LEVEL_PAGES.includes(urlPathValue)) return 'pages';
  const browse = /^\/browse\/([^/]+)\//.exec(urlPathValue);
  if (browse) return `browse-${browse[1]}`;
  return urlPathValue.startsWith('/proni/') ? 'proni' : null;
}

/** @typedef {{ files: Record<string, string>, lines: Ledger | null, lastmod: string | null }} GroupPlan */

/**
 * One group's files {file -> xml}, its new ledger lines and its latest date, or null to keep the
 * committed files: when the group's source is absent, or when it has lost more than a tenth of the
 * committed URLs. The second is a build missing an input, not a tenth of the site deleted;
 * --allow-shrink accepts a real removal. URLs with a fingerprint are dated against the ledger.
 * @param {string} prefix
 * @param {(string | Fingerprinted)[] | null} urls
 * @param {Ledger} ledger
 * @returns {GroupPlan | null}
 */
function planGroup(prefix, urls, ledger) {
  if (!urls) return null;
  /** @type {Map<string, string | Fingerprinted>} */
  const byLoc = new Map();
  for (const entry of urls) {
    const loc = typeof entry === 'string' ? entry : entry.loc;
    if (!byLoc.has(loc)) byLoc.set(loc, entry);
  }
  const unique = [...byLoc.values()];
  const committed = existingFiles(prefix)
    .reduce((sum, file) => sum + (readFileSync(onDisk(file), 'utf8').match(/<loc>/g) || []).length, 0);
  if (!ALLOW_SHRINK && committed && unique.length < committed * 0.9) {
    console.warn(`sitemap: ${prefix} would drop from ${committed} to ${unique.length} URLs; keeping the committed file (--allow-shrink to accept).`);
    return null;
  }
  const fingerprinted = unique.filter((entry) => typeof entry !== 'string');
  /** @type {SitemapEntry[]} */
  let entries = unique.map((entry) => (typeof entry === 'string' ? entry : entry.loc));
  /** @type {Ledger | null} */
  let lines = null;
  if (fingerprinted.length) {
    const result = dateGroup(/** @type {Fingerprinted[]} */ (fingerprinted), ledger, TODAY);
    const dates = new Map(result.dated.map((d) => [d.loc, d.lastmod]));
    entries = unique.map((entry) => {
      const loc = typeof entry === 'string' ? entry : entry.loc;
      return dates.has(loc) ? { loc, lastmod: dates.get(loc) || null } : loc;
    });
    lines = result.lines;
  }
  const parts = chunk(entries, MAX_URLS);
  const files = typeFiles(prefix, Math.max(1, parts.length));
  return {
    files: Object.fromEntries(files.map((file, i) => [file, urlsetXml(parts[i] || [])])),
    lines,
    lastmod: latestDate(entries.map((entry) => (typeof entry === 'string' ? null : entry.lastmod))),
  };
}

/** By loc, so a type's sitemap lists its URLs in one order whatever the index's. */
const byLocOrder = (/** @type {{ loc: string }} */ a, /** @type {{ loc: string }} */ b) => (a.loc < b.loc ? -1 : a.loc > b.loc ? 1 : 0);

/**
 * @param {Ledger} ledger
 * @returns {Promise<{ prefix: string, plan: GroupPlan | null }[]>}
 */
async function buildPlan(ledger) {
  const groups = [];
  groups.push({
    prefix: 'pages',
    plan: planGroup('pages', TOP_LEVEL_PAGES.map((page) => {
      const file = path.join(REPO_ROOT, pageSource(page));
      return {
        loc: `${SITE}${page}`,
        fingerprint: existsSync(file) ? pageFingerprint(readFileSync(file, 'utf8')) : 'absent',
        firstDate: gitDate(['--', pageSource(page)]),
      };
    }), ledger),
  });

  // The records build: the entity types' slugs and every record's fingerprint. Without it the
  // record groups keep their committed files (the Pages build, a worktree without a build).
  const dbFile = recordPaths().RECORDS_DB;
  const handle = existsSync(dbFile) ? openSqliteHandle(dbFile, { readOnly: true }) : null;
  const db = handle ? openSqlite(handle) : null;
  try {
    // The first date of a record (the first run): the date of the commit the records were built from.
    const builtFrom = db ? await db.value("SELECT value FROM dataset WHERE key = 'git_commit'").catch(() => null) : null;
    const recordsDate = builtFrom ? gitDate([String(builtFrom)]) : null;

    // When civgraph-fast is present, fingerprint every active Browse type in one parallel Rust pass.
    /** @type {Map<string, string[] | null>} */
    const entitySlugsByType = new Map();
    /** @type {Map<string, BrowseItem[] | null>} */
    const browseItemsByType = new Map();
    let fastFingerprints = null;
    if (handle && db && findCivgraphFast()) {
      /** @type {string[]} */
      const activeTypes = [];
      /** @type {Record<string, string[]>} */
      const slugsByType = {};
      for (const type of BROWSE_SITEMAP_TYPES) {
        if (ENTITY_PAGE_TYPE_IDS.includes(type)) {
          const slugs = await readEntitySlugs(type, db);
          entitySlugsByType.set(type, slugs);
          if (slugs) {
            activeTypes.push(type);
            slugsByType[type] = [...new Set(slugs)];
          }
        } else {
          const items = readBrowseItems(type);
          browseItemsByType.set(type, items);
          if (items) {
            activeTypes.push(type);
            slugsByType[type] = [...new Set(items.map(recordSlug))];
          }
        }
      }
      if (activeTypes.length) {
        fastFingerprints = recordsSitemapFingerprintFast({ db: dbFile, types: activeTypes, slugs: slugsByType });
      }
    }

    for (const type of BROWSE_SITEMAP_TYPES) {
      const fastType = fastFingerprints ? (fastFingerprints.types[type] ?? null) : undefined;
      const fingerprint = fastType !== undefined
        ? (fastType ? (/** @type {string} */ slug) => fastType.fingerprints[slug] ?? fastType.emptyFingerprint : null)
        : (handle ? recordFingerprints(handle, type) : null);
      if (ENTITY_PAGE_TYPE_IDS.includes(type)) {
        const slugs = entitySlugsByType.has(type) ? (entitySlugsByType.get(type) ?? null) : (db ? await readEntitySlugs(type, db) : null);
        const list = fastType !== undefined
          ? (fastType ? fastType.listFingerprint : null)
          : (handle ? listFingerprint(handle, type) : null);
        const urls = slugs && fingerprint && list
          ? [
            { loc: `${SITE}/browse/${type}/`, fingerprint: list, firstDate: recordsDate },
            ...slugs.map((slug) => ({ loc: browseRecordUrl(type, slug), fingerprint: fingerprint(slug), firstDate: recordsDate })).sort(byLocOrder),
          ]
          : null;
        groups.push({ prefix: `browse-${type}`, plan: planGroup(`browse-${type}`, urls, ledger) });
        continue;
      }
      const items = browseItemsByType.has(type) ? (browseItemsByType.get(type) ?? null) : (fingerprint ? readBrowseItems(type) : null);
      const urls = items && fingerprint
        ? items.map((item) => {
          const slug = recordSlug(item);
          return { loc: browseRecordUrl(type, slug), fingerprint: fingerprint(slug), firstDate: recordLastmod(type, item) || recordsDate };
        }).sort(byLocOrder)
        : null;
      groups.push({ prefix: `browse-${type}`, plan: planGroup(`browse-${type}`, urls, ledger) });
    }
  } finally {
    if (db) await db.close();
  }
  // The PRONI roots, from a Browse tree that holds proni-roots.json, else the committed sitemap's
  // own URLs; dated by the catalogue's latest load (see the header).
  const roots = existsSync(path.join(BROWSE, 'proni-roots.json'))
    ? readJson(path.join(BROWSE, 'proni-roots.json')).roots.map((/** @type {{ ref: string }} */ root) => proniRecordUrl(root.ref))
    : existingFiles('proni').flatMap((file) => [...readFileSync(onDisk(file), 'utf8').matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => xmlUnescape(/** @type {string} */ (m[1]))));
  const loadsFile = path.join(OUT_ROOT, PRONI_LOADS_FILE);
  const loadDate = latestProniLoad(existsSync(loadsFile) ? readJson(loadsFile) : null);
  groups.push({
    prefix: 'proni',
    plan: planGroup('proni', roots.length ? proniEntries(roots, loadDate) : null, ledger),
  });
  return groups;
}

/**
 * @param {string} file
 * @param {string} xml
 */
function validateUrlset(file, xml) {
  /** @type {string[]} */
  const problems = [];
  if (!xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')) problems.push('missing XML declaration');
  if (!/<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/.test(xml)) problems.push('missing urlset namespace');
  const locs = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => /** @type {string} */ (m[1]));
  if (!locs.length) problems.push('no URLs');
  if (locs.length > 50000) problems.push(`${locs.length} URLs (limit 50,000)`);
  if (Buffer.byteLength(xml) > MAX_BYTES) problems.push(`${Buffer.byteLength(xml)} bytes (limit 50 MB)`);
  const bad = locs.find((loc) => !loc.startsWith(`${SITE}/`) || /[\s<>"]/.test(loc));
  if (bad) problems.push(`bad URL ${bad}`);
  const badDate = [...xml.matchAll(/<lastmod>([^<]*)<\/lastmod>/g)].map((m) => m[1]).find((d) => !isCalendarDay(d));
  if (badDate !== undefined) problems.push(`bad lastmod ${badDate}`);
  return problems.map((problem) => `${file}: ${problem}`);
}

/** The <lastmod> dates in a sitemap's XML. */
const lastmodsOf = (/** @type {string} */ xml) => [...xml.matchAll(/<lastmod>([^<]*)<\/lastmod>/g)].map((m) => m[1]);

async function main() {
  const ledgerText = existsSync(ledgerOnDisk()) ? readFileSync(ledgerOnDisk(), 'utf8') : '';
  const ledger = parseLedger(ledgerText);
  const groups = await buildPlan(ledger);
  /** @type {{ file: string, lastmod: string | null }[]} */
  const listed = [];
  const problems = [];
  let written = 0;
  let kept = 0;
  let urlCount = 0;
  /** @type {Ledger} the ledger after this build: the kept groups' lines as they were, the rebuilt groups' new */
  const nextLedger = new Map();
  const rebuilt = new Set(groups.filter((g) => g.plan).map((g) => g.prefix));
  for (const [key, line] of ledger) if (!rebuilt.has(groupOfPath(key) || '')) nextLedger.set(key, line);

  if (!CHECK) mkdirSync(onDisk(OUT_DIR), { recursive: true });
  for (const { prefix, plan } of groups) {
    if (!plan) {
      // Source absent (the Pages build): keep and list what is committed.
      const existing = existingFiles(prefix);
      if (!existing.length) console.warn(`sitemap: no source for ${prefix} and no committed file; left out.`);
      for (const file of existing) {
        const xml = readFileSync(onDisk(file), 'utf8');
        problems.push(...validateUrlset(file, xml));
        urlCount += (xml.match(/<loc>/g) || []).length;
        listed.push({ file, lastmod: latestDate(lastmodsOf(xml)) });
        kept += 1;
      }
      continue;
    }
    for (const [key, line] of plan.lines || []) nextLedger.set(key, line);
    for (const [file, xml] of Object.entries(plan.files)) {
      problems.push(...validateUrlset(file, xml));
      urlCount += (xml.match(/<loc>/g) || []).length;
      listed.push({ file, lastmod: latestDate(lastmodsOf(xml)) });
      if (CHECK) {
        if (!existsSync(onDisk(file)) || readFileSync(onDisk(file), 'utf8') !== xml) problems.push(`${file}: stale; run node scripts/build/build-sitemap.mjs`);
      } else if (!existsSync(onDisk(file)) || readFileSync(onDisk(file), 'utf8') !== xml) {
        writeFileSync(onDisk(file), xml);
        written += 1;
      }
    }
    // A type that shrank from several files to fewer leaves no orphans behind.
    for (const file of existingFiles(prefix)) {
      if (plan.files[file]) continue;
      if (CHECK) problems.push(`${file}: no longer produced; run node scripts/build/build-sitemap.mjs`);
      else unlinkSync(onDisk(file));
    }
  }

  const indexXml = sitemapIndexXml(listed.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0)));
  if (CHECK) {
    if (!existsSync(onDisk(INDEX_FILE)) || readFileSync(onDisk(INDEX_FILE), 'utf8') !== indexXml) problems.push(`${INDEX_FILE}: stale; run node scripts/build/build-sitemap.mjs`);
  } else if (!existsSync(onDisk(INDEX_FILE)) || readFileSync(onDisk(INDEX_FILE), 'utf8') !== indexXml) {
    writeFileSync(onDisk(INDEX_FILE), indexXml);
    written += 1;
  }

  const nextLedgerText = formatLedger(nextLedger);
  if (CHECK) {
    if (nextLedgerText !== ledgerText) problems.push(`${LEDGER_FILE}: stale; run node scripts/build/build-sitemap.mjs`);
  } else if (nextLedgerText !== ledgerText) {
    mkdirSync(path.dirname(ledgerOnDisk()), { recursive: true });
    writeFileSync(ledgerOnDisk(), nextLedgerText);
    written += 1;
  }

  if (problems.length) {
    console.error(`FAIL: sitemap problems:\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }
  const dated = [...nextLedger.keys()].length;
  console.log(`sitemap: ${listed.length} sitemaps, ${urlCount.toLocaleString('en-GB')} URLs, ${dated.toLocaleString('en-GB')} dated`
    + (CHECK ? ' (checked)' : `; ${written} file(s) written, ${kept} kept from the last build`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
