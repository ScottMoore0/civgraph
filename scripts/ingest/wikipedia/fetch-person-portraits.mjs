#!/usr/bin/env node
/**
 * Fetch the portraits of persons from Wikimedia Commons (owner-approved 28 Nov 2026): for each
 * person whose Wikidata item is confirmed, the image the item names (P18), its licence and
 * credit from the Commons API, and one thumbnail at each of Commons' standard widths
 * PORTRAITS.widths gives (330 px for the person page, 120 px for lists).
 *
 * Writes:
 *   data/portraits/person-portraits.json   committed: person id -> Commons file, stored file name,
 *                                          sizes, licence and its URL, author, Commons file page,
 *                                          restrictions, death date, fetched date; and the counts
 *   <CIVGRAPH_PORTRAITS_DIR>/<width>/<file> the thumbnails (default tmp/portraits, gitignored),
 *                                          for the upload to R2 under PORTRAITS.prefix
 *
 * Which persons, which files and which are shown: scripts/lib/person-portraits.mjs. A living
 * person (no death date in the record or on Wikidata) keeps an index entry but no thumbnail
 * while PORTRAITS.showLiving is off; turning it on and re-running fetches theirs.
 *
 * Reads the Browse person records (recordPaths().BROWSE_DIR person-shards: run build:browse
 * first), the person registry and the two Wikidata crosswalks. Requests: one SPARQL query per
 * 400 items, one Commons imageinfo request per 50 files and width, then the thumbnails, two at
 * a time (the Wikimedia robot policy's limit), honouring Retry-After. Every request takes its
 * headers from crawlHeaders(): the site's User-Agent, no personal identifiers.
 *
 * Usage: node scripts/ingest/wikipedia/fetch-person-portraits.mjs [--limit N] [--no-download]
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BUILD_VARS, PORTRAITS, REPO_ROOT, crawlHeaders, recordPaths } from '@civgraph/config/node';
import { classifyCommonsFile, hasDied, officialItemQids, portraitBasis, portraitFileName } from '../../lib/person-portraits.mjs';
import { loadWikidataPersons } from '../../lib/wikidata-persons.mjs';

/** @typedef {import('../../lib/person-portraits.mjs').PortraitEntry} PortraitEntry */
/** @typedef {import('../../lib/person-portraits.mjs').ImageInfo} ImageInfo */
/** @typedef {{ id: string, name?: string, title?: string, wikidata?: string, died?: string, spanImplausible?: boolean }} PersonRecord */

const OUT = path.join(REPO_ROOT, 'data', 'portraits', 'person-portraits.json');
const THUMB_DIR = path.resolve(REPO_ROOT, process.env['CIVGRAPH_PORTRAITS_DIR'] || BUILD_VARS['CIVGRAPH_PORTRAITS_DIR']?.default || 'tmp/portraits');
const SPARQL = 'https://query.wikidata.org/sparql';
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
const PAUSE_MS = 400;
const PAGE = PORTRAITS.widths.page;
const LIST = PORTRAITS.widths.list;
const args = process.argv.slice(2);
const LIMIT = args.includes('--limit') ? Number(args[args.indexOf('--limit') + 1]) : Infinity;
const DOWNLOAD = !args.includes('--no-download');
const TODAY = new Date().toISOString().slice(0, 10);

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** @param {string} file @param {unknown} fallback */
const readJson = (file, fallback) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback);
/** @param {Record<string, number>} tally @param {string} key */
const count = (tally, key) => { tally[key] = (tally[key] || 0) + 1; };

let requests = 0;
/**
 * A request with the politeness rules: a pause before each, 429 and 5xx retried after
 * Retry-After (or a back-off), a dropped connection retried.
 * @param {string} url @param {RequestInit & { headers?: Record<string, string> }} [init]
 * @returns {Promise<Response>}
 */
async function politeFetch(url, init = {}) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await sleep(PAUSE_MS * Math.min(attempt + 1, 4));
    requests += 1;
    let response;
    try {
      response = await fetch(url, { ...init, headers: crawlHeaders(init.headers || {}, { url }) });
    } catch {
      await sleep(5000);
      continue;
    }
    if (response.status === 429 || response.status >= 500) {
      const wait = Number(response.headers.get('retry-after')) || 5 * (attempt + 1);
      await response.body?.cancel();
      await sleep(wait * 1000);
      continue;
    }
    return response;
  }
  throw new Error(`gave up: ${url.slice(0, 160)}`);
}

/** @param {string} url @param {Record<string, string>} form @returns {Promise<any>} the service's JSON */
async function postJson(url, form, accept = 'application/json') {
  const response = await politeFetch(url, {
    method: 'POST',
    headers: { Accept: accept, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
  });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  const body = /** @type {{ error?: { code?: string } }} */ (await response.json());
  if (body?.error?.code === 'maxlag') { await sleep(10000); return postJson(url, form, accept); }
  return body;
}

// ------------------------------------------------------------------ the persons

const { BROWSE_DIR } = recordPaths();
const SHARDS = path.join(BROWSE_DIR || path.join(REPO_ROOT, 'data', 'browse'), 'person-shards');
if (!existsSync(SHARDS)) {
  console.error(`No Browse person records at ${SHARDS}: run npm run build:browse first.`);
  process.exit(1);
}
/** @type {PersonRecord[]} */
const records = readdirSync(SHARDS).filter((f) => f.endsWith('.json')).sort()
  .flatMap((f) => readJson(path.join(SHARDS, f), { items: [] }).items || []);
const registry = readJson(path.join(REPO_ROOT, 'data', 'elections', 'persons', 'person_registry.json'), { entities: [] });
/** @type {Map<string, { needsReview?: string, officialPersonIds?: string[] }>} */
const entities = new Map(registry.entities.map((/** @type {{ personId: number }} */ e) => [String(e.personId), e]));
const crosswalkIds = readJson(path.join(REPO_ROOT, 'data', 'elections', 'persons', 'official-person-crosswalk.json'), { ids: {} }).ids || {};
const wikidataPersons = loadWikidataPersons();

/** @type {Record<string, number>} */
const personSkips = {};
/** @type {{ record: PersonRecord, qid: string, basis: string }[]} */
const confirmed = [];
for (const record of records) {
  if (!record.wikidata) continue;
  const entity = entities.get(String(record.id));
  const verdict = portraitBasis({ qid: record.wikidata, spanImplausible: record.spanImplausible }, entity,
    officialItemQids(entity?.officialPersonIds || [], crosswalkIds), wikidataPersons.persons?.[String(record.id)]);
  if (!verdict.ok) { count(personSkips, verdict.reason); continue; }
  confirmed.push({ record, qid: record.wikidata, basis: verdict.basis });
}
const chosen = confirmed.slice(0, LIMIT);
console.log(`persons with a Wikidata item: ${records.filter((r) => r.wikidata).length}; confirmed: ${confirmed.length}${chosen.length < confirmed.length ? ` (first ${chosen.length})` : ''}`);
for (const [reason, n] of Object.entries(personSkips).sort((a, b) => b[1] - a[1])) console.log(`  not confirmed, ${reason}: ${n}`);

// ------------------------------------------------------------------ Wikidata: P18 and P570

/** @type {Map<string, { image: string | null, died: string | null }>} */
const items = new Map();
const qids = [...new Set(chosen.map((c) => c.qid))];
for (let i = 0; i < qids.length; i += 400) {
  const values = qids.slice(i, i + 400).map((q) => `wd:${q}`).join(' ');
  const body = await postJson(SPARQL, { query: `SELECT ?item ?image ?died WHERE { VALUES ?item { ${values} } OPTIONAL { ?item wdt:P18 ?image } OPTIONAL { ?item wdt:P570 ?died } }`, format: 'json' }, 'application/sparql-results+json');
  for (const row of body.results?.bindings || []) {
    const qid = String(row.item.value).replace(/^.*\//, '');
    const seen = items.get(qid) || { image: null, died: null };
    // An image: the first best-rank value in file-name order, so a re-run picks the same one.
    const image = row.image ? decodeURIComponent(String(row.image.value).replace(/^.*\/Special:FilePath\//, '')).replace(/_/g, ' ') : null;
    if (image && (!seen.image || image < seen.image)) seen.image = image;
    const died = row.died ? String(row.died.value).slice(0, 10) : null;
    if (died && (!seen.died || died < seen.died)) seen.died = died;
    items.set(qid, seen);
  }
}
const withImage = chosen.filter((c) => items.get(c.qid)?.image);
console.log(`items queried: ${qids.length}; persons whose item names an image (P18): ${withImage.length}`);

// ------------------------------------------------------------------ Commons: licence, credit, thumbnails

/**
 * imageinfo for the files at one width, by title.
 * @param {string[]} titles @param {number} width @param {boolean} withMeta
 * @returns {Promise<Map<string, ImageInfo | null>>}
 */
async function imageInfo(titles, width, withMeta) {
  /** @type {Map<string, ImageInfo | null>} */
  const out = new Map();
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    const body = await postJson(COMMONS_API, {
      action: 'query', format: 'json', formatversion: '2', maxlag: '5', prop: 'imageinfo',
      titles: batch.map((t) => `File:${t}`).join('|'),
      iiprop: withMeta ? 'url|size|mime|extmetadata' : 'url|size|mime',
      iiurlwidth: String(width),
      ...(withMeta ? { iiextmetadatafilter: 'LicenseShortName|LicenseUrl|License|Artist|Attribution|AttributionRequired|Restrictions|NonFree', iiextmetadatalanguage: 'en' } : {}),
    });
    /** @type {Map<string, string>} */
    const renamed = new Map();
    for (const n of body.query?.normalized || []) renamed.set(String(n.to), String(n.from));
    for (const p of body.query?.redirects || []) renamed.set(String(p.to), renamed.get(String(p.from)) || String(p.from));
    for (const page of body.query?.pages || []) {
      const asked = String(renamed.get(page.title) || page.title).replace(/^File:/, '');
      out.set(asked, page.missing || !page.imageinfo?.[0] ? null : page.imageinfo[0]);
    }
  }
  return out;
}

const titles = [...new Set(withImage.map((c) => /** @type {string} */ (items.get(c.qid)?.image)))].sort();
const pageInfo = await imageInfo(titles, PAGE, true);
const listInfo = await imageInfo(titles, LIST, false);
console.log(`Commons files: ${titles.length}`);

/**
 * Download one thumbnail unless it is already there. Returns true when the file is stored.
 * @param {string} url @param {string} target
 */
async function download(url, target) {
  if (existsSync(target) && statSync(target).size > 0) return true;
  const response = await politeFetch(url, { headers: { Accept: 'image/*' } });
  if (!response.ok) { await response.body?.cancel(); return false; }
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, Buffer.from(await response.arrayBuffer()));
  return true;
}

/** @type {Record<string, number>} */
const fileSkips = {};
/** @type {Record<string, number>} */
const byLicence = {};
/** @type {Record<string, PortraitEntry>} */
const persons = {};
/** @type {{ url: string, target: string, personId: string, width: number }[]} */
const jobs = [];
for (const { record, qid, basis } of withImage) {
  const title = /** @type {string} */ (items.get(qid)?.image);
  const info = pageInfo.get(title) ?? null;
  const verdict = classifyCommonsFile(info);
  if (!verdict.ok || !info) { count(fileSkips, verdict.ok ? 'file missing on Commons' : verdict.reason); continue; }
  const hash = createHash('sha256').update(title).digest('hex');
  const file = portraitFileName(hash, verdict.ext);
  const list = listInfo.get(title) ?? null;
  const died = items.get(qid)?.died || undefined;
  /** @type {PortraitEntry} */
  const entry = {
    qid, name: String(record.title || record.name || ''), basis,
    commonsFile: `File:${title}`,
    source: String(info.descriptionurl || `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(title.replace(/ /g, '_'))}`),
    file,
    width: Number(info.thumbwidth || info.width), height: Number(info.thumbheight || info.height),
    ...(list ? { listWidth: Number(list.thumbwidth || list.width), listHeight: Number(list.thumbheight || list.height) } : {}),
    licence: verdict.licence, family: verdict.family,
    ...(verdict.licenceUrl ? { licenceUrl: verdict.licenceUrl } : {}),
    ...(verdict.author ? { author: verdict.author } : {}),
    attributionRequired: verdict.attributionRequired,
    ...(verdict.restrictions.length ? { restrictions: verdict.restrictions } : {}),
    ...(verdict.personalityRights ? { personalityRights: true } : {}),
    ...(died ? { died } : {}),
    living: !hasDied(record, { died }),
    stored: [],
    fetched: TODAY,
  };
  count(byLicence, entry.licence);
  persons[String(record.id)] = entry;
  // A living person's files wait for PORTRAITS.showLiving.
  if (entry.living && !PORTRAITS.showLiving) continue;
  const pageUrl = String(info.thumburl || info.url);
  jobs.push({ url: pageUrl, target: path.join(THUMB_DIR, String(PAGE), file), personId: String(record.id), width: PAGE });
  if (list) jobs.push({ url: String(list.thumburl || list.url), target: path.join(THUMB_DIR, String(LIST), file), personId: String(record.id), width: LIST });
}

// Two downloads at a time; a file two persons share is fetched once.
/** @type {Map<string, Promise<boolean>>} */
const started = new Map();
let failed = 0;
if (DOWNLOAD) {
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const job = /** @type {(typeof jobs)[number]} */ (jobs[next]);
      next += 1;
      let pending = started.get(job.target);
      if (!pending) { pending = download(job.url, job.target).catch(() => false); started.set(job.target, pending); }
      const ok = await pending;
      if (ok) persons[job.personId]?.stored?.push(job.width);
      else failed += 1;
      if (next % 200 === 0) console.log(`  thumbnails: ${next} of ${jobs.length}`);
    }
  };
  await Promise.all([worker(), worker()]);
} else {
  // --no-download: what is already on disk counts as stored.
  for (const job of jobs) if (existsSync(job.target)) persons[job.personId]?.stored?.push(job.width);
}
for (const entry of Object.values(persons)) entry.stored = [...new Set(entry.stored)].sort((a, b) => b - a);

// ------------------------------------------------------------------ the index

/** @param {string} dir */
const dirBytes = (dir) => (existsSync(dir) ? readdirSync(dir).reduce((sum, f) => sum + statSync(path.join(dir, f)).size, 0) : 0);
const entries = Object.values(persons);
const counts = {
  personsWithItem: records.filter((r) => r.wikidata).length,
  confirmed: confirmed.length,
  notConfirmed: personSkips,
  withImage: withImage.length,
  commonsFiles: titles.length,
  accepted: entries.length,
  skipped: fileSkips,
  byLicence: Object.fromEntries(Object.entries(byLicence).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
  historical: entries.filter((e) => !e.living).length,
  living: entries.filter((e) => e.living).length,
  personalityRights: entries.filter((e) => e.personalityRights).length,
  stored: entries.filter((e) => e.stored?.includes(PAGE)).length,
  bytes: Object.fromEntries([PAGE, LIST].map((w) => [String(w), dirBytes(path.join(THUMB_DIR, String(w)))])),
  failedDownloads: failed,
};
const doc = {
  schemaVersion: 1,
  description: 'Portraits of Civgraph persons from Wikimedia Commons, keyed by Civgraph person id: the file the person\'s Wikidata item names (P18), its licence and credit, and the thumbnails stored for the public bucket (data.civgraph.net, under PORTRAITS.prefix in packages/config/src/config.js). Read by the Browse person records (scripts/lib/person-portraits.mjs recordPortrait), which show a portrait with its credit line. Living persons (no death date) are listed but have no stored file while PORTRAITS.showLiving is off. Written by scripts/ingest/wikipedia/fetch-person-portraits.mjs; never edited by hand.',
  source: {
    title: 'Wikidata (P18 image, P570 date of death) and Wikimedia Commons (imageinfo and extmetadata)',
    licence: 'Wikidata: CC0 1.0. Each file: its own licence, as `licence` and `licenceUrl` give it.',
    fetched: TODAY,
  },
  method: {
    persons: 'A person whose Wikidata item is confirmed: an official id Civgraph holds names it, or the Wikidata crosswalk (wikidata-persons.json) links it with confidence official or high; a record flagged for review takes an official link only, and one whose candidacies are too far apart for one career takes none.',
    files: 'Public domain, CC0, CC BY, CC BY-SA, OGL and plain attribution licences, credited to the author Commons gives (the creator\'s requested attribution first). Left out: non-free files, GFDL-only files, restrictions beyond personality rights, trademarks and insignia, attribution licences with no author, credits over 300 characters, files that are not images.',
    thumbnails: `Commons standard widths through the API's thumburl: ${PAGE} px (person page) and ${LIST} px (lists); stored as <width>/<file>, the file named by a hash of the Commons title. Scaled by Wikimedia Commons; no other change.`,
  },
  counts,
  persons: Object.fromEntries(Object.entries(persons).sort((a, b) => Number(a[0]) - Number(b[0]))),
};
mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, `${JSON.stringify(doc, null, 1)}\n`);
console.log(JSON.stringify(counts, null, 1));
console.log(`requests: ${requests}; index: ${path.relative(REPO_ROOT, OUT)}; thumbnails: ${THUMB_DIR}`);
