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
 * /_api/proni/node), so it is rewritten only from a Browse tree that holds one.
 *
 * Limits: a sitemap holds at most 50,000 URLs and 50 MB. Files are split at 45,000 URLs,
 * and the size is checked as each file is written.
 *
 * <lastmod> only where the record itself carries the date its content last changed (recordLastmod):
 * a register of interests entry is the register as published on its date, so that date is when the
 * page's content last changed. Every other type carries no such date (an election's, a map's or a
 * source's date is what it is about, not when its page changed), so its URLs have no <lastmod>
 * rather than an invented one; and never the build date, which would mark every page changed on
 * every build (owner, 29 Nov 2026).
 *
 *   node scripts/build/build-sitemap.mjs           write
 *   node scripts/build/build-sitemap.mjs --check   fail if the files on disk are invalid or stale
 *   node scripts/build/build-sitemap.mjs --data-root ../boundaries-website
 *                                            read the Browse indexes from another checkout
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BROWSE_DIR, localPathForUrl } from '@civgraph/loader/paths.mjs';
import { SITE as SITE_CONFIG, recordPaths } from '@civgraph/config/node';
import { openSqlite } from '@civgraph/storage/node';
import { BROWSE_ENTITIES } from '@civgraph/api/queries/browse-entities.js';
import { ENTITY_PAGE_TYPE_IDS, PAGE_TYPE_IDS } from '@civgraph/ui/page-types.mjs';
import { livePages } from '@civgraph/ui/templates/info-pages.js';

const SITE = SITE_CONFIG.origin;
const OUT_DIR = 'sitemaps';
const INDEX_FILE = 'sitemap.xml';
// OUT_DIR and INDEX_FILE are served paths; the files are in site/ (root tidy, 8 Nov 2026).
const onDisk = (/** @type {string} */ f) => path.join('site', f);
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
  '/apps/words/',
  '/lawmakers/',
  '/proni',
  '/qub',
  '/pages/about',
  '/pages/census-explorer',
  '/pages/status',
  '/pages/api',
  // The information pages the owner has made public (Licence and How to cite since 24 Nov 2026).
  ...livePages().map((p) => p.path),
];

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

/** The same slug rule as browse.js and build-browse-indexes.mjs. */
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

export function sitemapIndexXml(/** @type {string[]} */ files) {
  const body = files.map((file) => `  <sitemap><loc>${xmlEscape(`${SITE}/${file}`)}</loc></sitemap>`).join('\n');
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

function readJson(/** @type {string} */ file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** A Browse index's items, following a sharded layout as browse.js does; null if absent. */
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
 * @returns {Promise<string[] | null>}
 */
export async function readEntitySlugs(type) {
  const file = recordPaths().RECORDS_DB;
  if (!existsSync(file)) return null;
  const db = openSqlite(file, { readOnly: true });
  try {
    const total = Number(await db.value(BROWSE_ENTITIES.count, [type])) || 0;
    if (!total) return null;
    const rows = await db.all(BROWSE_ENTITIES.page, [type, total, 0]);
    return rows.map((row) => String(row['slug']));
  } catch {
    return null;   // a build from before migration 0008
  } finally {
    await db.close();
  }
}

/** A W3C date (YYYY-MM-DD) that is a real calendar day. */
const isCalendarDay = (/** @type {unknown} */ v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

/**
 * The date a record's page content last changed, from the record's own data, or null when the
 * record does not carry one (see the header): a register of interests entry's register date.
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
 * {file -> xml} for one group of URLs, or null to keep the committed files: when the
 * group's source is absent, or when it has lost more than a tenth of the committed URLs.
 * The second is a build missing an input, not a tenth of the site deleted; --allow-shrink
 * accepts a real removal.
 */
/**
 * @param {string} prefix
 * @param {SitemapEntry[] | null} urls
 */
function planGroup(prefix, urls) {
  if (!urls) return null;
  /** @type {Map<string, SitemapEntry>} */
  const byLoc = new Map();
  for (const entry of urls) if (!byLoc.has(entryLoc(entry))) byLoc.set(entryLoc(entry), entry);
  const unique = [...byLoc.values()];
  const committed = existingFiles(prefix)
    .reduce((sum, file) => sum + (readFileSync(onDisk(file), 'utf8').match(/<loc>/g) || []).length, 0);
  if (!ALLOW_SHRINK && committed && unique.length < committed * 0.9) {
    console.warn(`sitemap: ${prefix} would drop from ${committed} to ${unique.length} URLs; keeping the committed file (--allow-shrink to accept).`);
    return null;
  }
  const parts = chunk(unique, MAX_URLS);
  const files = typeFiles(prefix, Math.max(1, parts.length));
  return Object.fromEntries(files.map((file, i) => [file, urlsetXml(parts[i] || [])]));
}

async function buildPlan() {
  const groups = [];
  groups.push({ prefix: 'pages', files: planGroup('pages', TOP_LEVEL_PAGES.map((page) => `${SITE}${page}`)) });
  for (const type of BROWSE_SITEMAP_TYPES) {
    if (ENTITY_PAGE_TYPE_IDS.includes(type)) {
      const slugs = await readEntitySlugs(type);
      const urls = slugs ? [`${SITE}/browse/${type}/`, ...slugs.map((slug) => browseRecordUrl(type, slug)).sort()] : null;
      groups.push({ prefix: `browse-${type}`, files: planGroup(`browse-${type}`, urls) });
      continue;
    }
    const items = readBrowseItems(type);
    const urls = items
      ? items.map((item) => {
        const loc = browseRecordUrl(type, recordSlug(item));
        const lastmod = recordLastmod(type, item);
        return lastmod ? { loc, lastmod } : loc;
      }).sort((a, b) => (entryLoc(a) < entryLoc(b) ? -1 : entryLoc(a) > entryLoc(b) ? 1 : 0))
      : null;
    groups.push({ prefix: `browse-${type}`, files: planGroup(`browse-${type}`, urls) });
  }
  const roots = existsSync(path.join(BROWSE, 'proni-roots.json')) ? readJson(path.join(BROWSE, 'proni-roots.json')).roots : null;
  groups.push({
    prefix: 'proni',
    files: planGroup('proni', roots ? roots.map((/** @type {{ ref: string }} */ root) => proniRecordUrl(root.ref)).sort() : null),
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

async function main() {
  const groups = await buildPlan();
  const listed = [];
  const problems = [];
  let written = 0;
  let kept = 0;
  let urlCount = 0;

  if (!CHECK) mkdirSync(onDisk(OUT_DIR), { recursive: true });
  for (const { prefix, files } of groups) {
    if (!files) {
      // Source absent (the Pages build): keep and list what is committed.
      const existing = existingFiles(prefix);
      if (!existing.length) console.warn(`sitemap: no source for ${prefix} and no committed file; left out.`);
      for (const file of existing) {
        const xml = readFileSync(onDisk(file), 'utf8');
        problems.push(...validateUrlset(file, xml));
        urlCount += (xml.match(/<loc>/g) || []).length;
        listed.push(file);
        kept += 1;
      }
      continue;
    }
    for (const [file, xml] of Object.entries(files)) {
      problems.push(...validateUrlset(file, xml));
      urlCount += (xml.match(/<loc>/g) || []).length;
      listed.push(file);
      if (CHECK) {
        if (!existsSync(onDisk(file)) || readFileSync(onDisk(file), 'utf8') !== xml) problems.push(`${file}: stale; run node scripts/build/build-sitemap.mjs`);
      } else if (!existsSync(onDisk(file)) || readFileSync(onDisk(file), 'utf8') !== xml) {
        writeFileSync(onDisk(file), xml);
        written += 1;
      }
    }
    // A type that shrank from several files to fewer leaves no orphans behind.
    for (const file of existingFiles(prefix)) {
      if (files[file]) continue;
      if (CHECK) problems.push(`${file}: no longer produced; run node scripts/build/build-sitemap.mjs`);
      else unlinkSync(file);
    }
  }

  const indexXml = sitemapIndexXml(listed.sort());
  if (CHECK) {
    if (!existsSync(onDisk(INDEX_FILE)) || readFileSync(onDisk(INDEX_FILE), 'utf8') !== indexXml) problems.push(`${INDEX_FILE}: stale; run node scripts/build/build-sitemap.mjs`);
  } else if (!existsSync(onDisk(INDEX_FILE)) || readFileSync(onDisk(INDEX_FILE), 'utf8') !== indexXml) {
    writeFileSync(onDisk(INDEX_FILE), indexXml);
    written += 1;
  }

  if (problems.length) {
    console.error(`FAIL: sitemap problems:\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }
  console.log(`sitemap: ${listed.length} sitemaps, ${urlCount.toLocaleString('en-GB')} URLs`
    + (CHECK ? ' (checked)' : `; ${written} file(s) written, ${kept} kept from the last build`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
