#!/usr/bin/env node
// @ts-check
/**
 * What is published behind each address the Downloads page links: size, day and checksum, in
 * data/database/download-files.json, so that the page is built offline and a file that is not
 * there is not offered. It reads only public addresses (the CDN, the site's API and the Internet
 * Archive's metadata), sends no email address or name, and downloads no data file (HEAD).
 *
 *   node scripts/build/downloads/files.mjs            read every address again and rewrite the file
 *   node scripts/build/downloads/files.mjs --live     every link the page gives answers, at the size
 *                                                     shown, and every map offered has an open page on
 *                                                     the site; exit 1 with the ones that do not
 *                                                     (after an upload, before or after a publish)
 * npm run build:download-files, npm run check:downloads-live.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT, SITE } from '@civgraph/config/node';
import { ELECTION_DATA } from '@civgraph/config';
import { BUCKET, bucketKey } from '../../lib/downloads/catalogue.mjs';
import { FILES, readBundles, readCatalogue, readFiles } from '../../lib/downloads/inputs.mjs';
import { ARCHIVE_ITEMS, BUNDLE_PREFIX, LISTS } from '../../lib/downloads/other.mjs';

const ARCHIVE = 'https://archive.org';
const AT_ONCE = 12;

/** @param {string} url @returns {Promise<any>} */
async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

/**
 * A published file's size, day and ETag; null when the address does not answer 200.
 * @param {string} url
 * @returns {Promise<import('../../lib/downloads/inputs.mjs').FileFacts | null>}
 */
async function head(url) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const res = await fetch(url, { method: 'HEAD', headers: { 'Accept-Encoding': 'identity' } });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      const modified = new Date(res.headers.get('last-modified') || 0);
      return [Number(res.headers.get('content-length')) || 0, modified.toISOString().slice(0, 10), (res.headers.get('etag') || '').replace(/^W\/|"/g, '')];
    } catch (error) {
      if (attempt === 4) throw error;
      await new Promise((resolve) => { setTimeout(resolve, 1000 * attempt); });
    }
  }
}

/**
 * Every item's result, `AT_ONCE` at a time, in order.
 * @template T, R
 * @param {T[]} items @param {(item: T) => Promise<R>} run
 * @returns {Promise<R[]>}
 */
async function each(items, run) {
  /** @type {R[]} */
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < items.length) { const i = next; next += 1; out[i] = await run(/** @type {T} */ (items[i])); }
  }));
  return out;
}

/** The addresses of the maps' and the statistics' files, each once. */
function catalogueUrls() {
  const { maps, statistics } = readCatalogue();
  const rows = [...maps.groups.flatMap((g) => g.maps), ...maps.confirmed];
  return [...new Set([...rows.flatMap((m) => m.files.map((f) => f.url)), ...statistics.flatMap((g) => g.tables.map((t) => t.url))])];
}

async function write() {
  const urls = catalogueUrls().sort();
  const facts = await each(urls, head);
  const manifest = await getJson(`${BUCKET}data/downloads/manifest.json`);
  const release = await getJson(`${BUCKET}${ELECTION_DATA.openData}index.json`);
  /** @type {import('../../lib/downloads/inputs.mjs').DownloadFiles['lists']} */
  const lists = {};
  for (const list of LISTS) {
    const body = await (await fetch(`${SITE.origin}${list.path}`)).text();
    // A list's rows, each on a line of its own, after the heading.
    const rows = body.trimEnd().split('\n').length - 1;
    lists[list.id] = { bytes: Buffer.byteLength(body), rows };
  }
  /** @type {import('../../lib/downloads/inputs.mjs').DownloadFiles['archive']} */
  const archive = {};
  for (const { item } of ARCHIVE_ITEMS) {
    const { metadata, files } = /** @type {{ metadata: Record<string, string>, files: { name: string, source: string, size?: string }[] }} */ (await getJson(`${ARCHIVE}/metadata/${item}`));
    archive[item] = {
      title: String(metadata['title']),
      published: String(metadata['publicdate']).slice(0, 10),
      licence: String(metadata['licenseurl'] || ''),
      files: files.filter((f) => f.source === 'original' && /\.(csv|csv\.gz)$/.test(f.name)).map((f) => ({ name: f.name, bytes: Number(f.size) || 0 })).sort((a, b) => a.name.localeCompare(b.name, 'en')),
    };
  }
  const recordsFile = await head(`${BUCKET}data/downloads/civgraph-records-latest.sqlite.gz`);
  const bulk = [...release.bulk, ...release.shareAlike.bulk || []];
  const readme = await head(`${BUCKET}${ELECTION_DATA.openData}README.txt`);
  /** @type {import('../../lib/downloads/inputs.mjs').DownloadFiles} */
  const out = {
    schemaVersion: 1,
    about: 'What is published behind each address the Downloads page links, as read from the public addresses on asOf (scripts/build/downloads/files.mjs; npm run build:download-files). files: a bucket key -> [bytes, the day it was last written, ETag]. missing: files the catalogue names that did not answer; the page does not offer them.',
    asOf: new Date().toISOString().slice(0, 10),
    records: { version: manifest.version, modified: recordsFile?.[1] || '', files: manifest.files },
    elections: { modified: readme?.[1] || '', totals: release.totals, files: bulk },
    lists,
    archive,
    files: Object.fromEntries(urls.flatMap((url, i) => (facts[i] ? [[bucketKey(url), facts[i]]] : []))),
    missing: urls.filter((_, i) => !facts[i]).map(bucketKey),
  };
  // One file a line, so a change is one line of the diff.
  const { files, ...rest } = out;
  const lines = Object.entries(files).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`);
  writeFileSync(path.join(REPO_ROOT, FILES), `${JSON.stringify(rest, null, 1).slice(0, -2)},\n "files": {\n${lines.join(',\n')}\n }\n}\n`);
  console.log(`download files: ${lines.length} published, ${out.missing.length} missing -> ${FILES}`);
  for (const key of out.missing) console.log(`  missing: ${key}`);
}

async function live() {
  const known = readFiles();
  const want = new Map(Object.entries(known.files).map(([key, [bytes]]) => [`${BUCKET}${key.split('/').map(encodeURIComponent).join('/')}`, bytes]));
  for (const f of known.elections.files) want.set(`${BUCKET}${ELECTION_DATA.openData}${f.path}`, f.bytes);
  for (const f of known.records.files) want.set(`${BUCKET}data/downloads/${f.name}`, f.bytes);
  for (const b of readBundles()) want.set(`${BUCKET}${BUNDLE_PREFIX}${b.name}`, b.bytes);
  const entries = [...want];
  const got = await each(entries, ([url]) => head(url));
  const wrong = entries.flatMap(([url, bytes], i) => {
    const facts = got[i];
    if (!facts) return [`${url}: not there`];
    return facts[0] === bytes ? [] : [`${url}: ${facts[0]} bytes, the page says ${bytes}`];
  });
  // A map's page as a visitor asks for it (the site answers HEAD on a Browse page with 404).
  const { groups, confirmed } = readCatalogue().maps;
  const pages = [...new Set([...groups.flatMap((g) => g.maps), ...confirmed].map((m) => m.page))];
  const closed = (await each(pages, async (page) => {
    const res = await fetch(`${SITE.origin}${page}`);
    await res.body?.cancel();
    return res.ok ? '' : `${page}: ${res.status}, so its map is not open`;
  })).filter(Boolean);
  for (const line of [...wrong, ...closed]) console.error(`FAIL ${line}`);
  console.log(`${pages.length - closed.length} of ${pages.length} maps offered have an open page`);
  console.log(`${entries.length - wrong.length} of ${entries.length} downloads answer at the size shown`);
  if (wrong.length || closed.length) process.exitCode = 1;
}

await (process.argv.includes('--live') ? live() : write());
