#!/usr/bin/env node
// @ts-check
/**
 * The combined downloads (owner, 27 Dec 2026: "combined bulk download links which include e.g. CC BY
 * election data, CC BY SA election data, related readmes etc all in one download"): one ZIP a
 * group, with a folder for each licence, a LICENCE.txt in each folder, a README.txt and MANIFEST.csv
 * (every file's size, SHA-256 and licence). A ZIP is a collection: no file changes its licence.
 *
 *   node scripts/build/downloads/bundles.mjs [elections] [people] [interests] [statistics] [maps-cc-by-sa]
 *        [map-files] [--date YYYY-MM-DD] [--from DIR]... [--records FILE] [--out DIR] [--letter b] [--sizes]        (npm run build:download-bundles)
 *     Writes tmp/download-bundles/civgraph-<name>-<date>.zip (people, interests, map-files: one CSV) and records each in
 *     data/database/download-bundles.json, which the Downloads page reads. Without names, all of them.
 *     --from: another folder to look for the maps' and statistics' files in, after this checkout.
 *     --records: the records database to read the people and the registers of interests from
 *     (tmp/records/civgraph-records.sqlite, npm run records:build): the one that is live, or going live.
 *     --out: the folder to write them to, in place of tmp/download-bundles (another drive, say).
 *     --sizes: say what each would hold and which files are not on this computer; write nothing.
 *
 * Every file is checked before it goes in: an election file against the release's index.json, and
 * a map or statistic against the published file (size, and MD5 where its ETag is one:
 * data/database/download-files.json). Files are never fetched: a bundle with one missing is
 * not written. One over 1 GB is not written either (ask the owner first).
 *
 * It uploads nothing. Published under data/downloads/bundles/ only with the owner's approval:
 *   node scripts/publish/r2-upload-bundles.mjs tmp/download-bundles
 * then npm run check:downloads-live.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { recordPaths, REPO_ROOT, SITE } from '@civgraph/config/node';
import { toCsv } from '@civgraph/core/csv.mjs';
import { dateText, megabytesText } from '@civgraph/core/format.js';
import { openSqliteHandle } from '@civgraph/storage/node';
import { bucketKey, zipFiles } from '../../lib/downloads/catalogue.mjs';
import { bundlePackage, dataDictionary, electionPath, folderLicence, folderTotals, licenceFolder, manifestCsv, readmeHead, RELEASE_LICENCES, WITHHELD, withBundlePaths, withoutWithheld } from '../../lib/downloads/bundle-files.mjs';
import { BUNDLES, readBundles, readCatalogue, readFiles } from '../../lib/downloads/inputs.mjs';
import { INTEREST_COLUMNS, interestRows, PEOPLE_COLUMNS, personRow } from '../../lib/downloads/people.mjs';
import { downloadWords } from '../../lib/downloads/words.mjs';
import { createZip } from '../../lib/downloads/zip.mjs';
import { licenceNotes } from '../build-map-licence-notes.mjs';

const RELEASE = path.join(REPO_ROOT, 'tmp', 'open-data', 'elections');
const MAX_BYTES = 1e9;
const NAMES = /** @type {const} */ (['elections', 'people', 'interests', 'statistics', 'maps-cc-by-sa', 'map-files']);

/**
 * @typedef {(typeof NAMES)[number]} BundleName
 * @typedef {{ path: string, licence: string, bytes: number, read: () => Buffer }} Entry
 * @typedef {{ title: string, entries: Entry[], readme: string, missing: string[], maps?: string[] }} Plan
 */

const args = process.argv.slice(2);
const valuesOf = (/** @type {string} */ name) => args.flatMap((a, i) => (a === name && args[i + 1] ? [/** @type {string} */ (args[i + 1])] : []));
const day = valuesOf('--date')[0] || new Date().toISOString().slice(0, 10);
/** A letter after the date, for a file made again the same day: a published name is never used twice. */
const stamp = `${day}${valuesOf('--letter')[0] || ''}`;
const roots = [REPO_ROOT, ...valuesOf('--from')];
const OUT = path.resolve(REPO_ROOT, valuesOf('--out')[0] || path.join('tmp', 'download-bundles'));
const releaseDir = valuesOf('--release')[0] || RELEASE;
const recordsDb = path.resolve(REPO_ROOT, valuesOf('--records')[0] || recordPaths().RECORDS_DB);
const sizesOnly = args.includes('--sizes');
const asked = NAMES.filter((n) => args.includes(n));
const w = downloadWords();

/** @param {string} algorithm @param {Buffer} bytes */
const digest = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');
/** @param {string} at @param {string} body @param {string} licence @returns {Entry} */
const written = (at, body, licence) => { const bytes = Buffer.from(body, 'utf8'); return { path: at, licence, bytes: bytes.length, read: () => bytes }; };

/** @returns {Plan} */
function elections() {
  const index = JSON.parse(readFileSync(path.join(releaseDir, 'index.json'), 'utf8'));
  /** @type {{ path: string, bytes: number, sha256: string, licence: keyof typeof RELEASE_LICENCES, rows: number }[]} */
  const all = [...index.bulk, ...(index.shareAlike.bulk || []), ...index.files, ...(index.shareAlike.files || [])];
  const listed = [...new Map(all.map((f) => [f.path, f])).values()];
  const release = (/** @type {string} */ file) => {
    const f = listed.find((x) => x.path === file);
    const bytes = readFileSync(path.join(releaseDir, file));
    if (!f || digest('sha256', bytes) !== f.sha256) throw new Error(`${file} is not the file the release's index names`);
    return bytes;
  };
  // The list of contests left out goes in only when the release leaves some out.
  const noneLeftOut = listed.find((f) => f.path === WITHHELD)?.rows === 0;
  const offered = listed.filter((f) => !(noneLeftOut && f.path === WITHHELD));
  const words = (/** @type {string} */ text) => (noneLeftOut ? withoutWithheld(text) : text);
  const bulk = offered.filter((f) => f.path.startsWith('bulk/'));
  const byPath = new Map(listed.map((f) => [f.path, f]));
  const data = offered.filter((f) => /^(bulk|elections)\//.test(f.path)).map((f) => ({
    path: electionPath(f.path, f.licence),
    licence: RELEASE_LICENCES[f.licence],
    bytes: f.bytes,
    read: () => {
      const bytes = readFileSync(path.join(releaseDir, f.path));
      if (digest('sha256', bytes) !== byPath.get(f.path)?.sha256) throw new Error(`${f.path} is not the file the release's index names`);
      return f.path.endsWith('.gz') ? gunzipSync(bytes) : bytes;
    },
  }));
  /** @type {{ resources: import('../../lib/downloads/bundle-files.mjs').ReleaseTable[] }} */
  const original = JSON.parse(words(release('datapackage.json').toString('utf8')));
  const pkg = bundlePackage({ ...original, resources: original.resources.filter((r) => !(noneLeftOut && r.path === WITHHELD)) }, bulk);
  const ccBy = RELEASE_LICENCES['CC-BY-4.0'];
  return {
    title: w('all_elections'),
    entries: [
      written('datapackage.json', `${JSON.stringify(pkg, null, 1)}\n`, ccBy),
      written('data-dictionary.csv', dataDictionary(pkg), ccBy),
      written('CC-BY-4.0/LICENCE.txt', folderLicence([{ name: ccBy, url: index.licence.url }], { credits: [index.licence.credit, ...index.attribution.credits], statements: index.attribution.statements }), ccBy),
      written('CC-BY-SA-4.0/LICENCE.txt', folderLicence([{ name: RELEASE_LICENCES['CC-BY-SA-4.0'], url: index.shareAlike.licence.url }], { credits: [index.shareAlike.licence.credit, ...index.shareAlike.attribution.credits], statements: index.shareAlike.attribution.statements }), RELEASE_LICENCES['CC-BY-SA-4.0']),
      ...data.sort((a, b) => (a.path < b.path ? -1 : 1)),
    ],
    readme: withBundlePaths(words(release('README.txt').toString('utf8')), bulk),
    missing: [],
  };
}

const published = readFiles().files;

/**
 * A published file's copy on this computer, checked against what is published when it is read.
 * @param {string} key  its key on the bucket
 * @returns {{ bytes: number, read: () => Buffer } | null}  null when no folder holds it at its size
 */
function localCopy(key) {
  const [bytes, , etag] = /** @type {import('../../lib/downloads/inputs.mjs').FileFacts} */ (published[key]);
  const matches = (/** @type {Buffer} */ body) => body.length === bytes && (!/^[0-9a-f]{32}$/.test(etag) || digest('md5', body) === etag);
  const file = roots.map((root) => path.join(root, key)).find((f) => existsSync(f) && matches(readFileSync(f)));
  return file ? { bytes, read: () => readFileSync(file) } : null;
}

/**
 * The entries of published files, and those not on this computer.
 * @param {{ key: string, path: string, licence: string }[]} wanted
 */
function copies(wanted) {
  /** @type {string[]} */
  const missing = [];
  /** @type {Entry[]} */
  const entries = [];
  for (const f of wanted) {
    if (!published[f.key]) continue; // not published, so not offered (nor in the bundle's own list)
    const copy = localCopy(f.key);
    if (copy) entries.push({ path: f.path, licence: f.licence, ...copy });
    else missing.push(f.key);
  }
  return { entries, missing };
}

const isPublished = (/** @type {string} */ key) => Boolean(published[key]);

/** @returns {Plan} */
function statistics() {
  const groups = readCatalogue().statistics;
  const inFolder = (/** @type {string} */ key) => key.replace(/^data\/census\/derived\//, '');
  const wanted = groups.flatMap((g) => g.tables.map((t) => ({ key: t.key, path: `${licenceFolder(g.licences.map((l) => l.name))}/${inFolder(t.key)}`, licence: g.key })));
  const placed = new Map(wanted.map((f) => [f.key, f.path]));
  const rows = groups.flatMap((g) => g.tables.filter((t) => isPublished(t.key)).flatMap((t) => t.statistics.map((s) => [
    s.id, s.name, placed.get(t.key), s.valueColumn, s.csvKeyColumn || s.joinKey, s.areaType, s.unit, s.period || s.year, s.provider,
    s.source.title, s.source.url, s.source.licence.name, s.source.licence.url,
  ].map((v) => String(v ?? '')))));
  const { entries, missing } = copies(wanted);
  return {
    title: w('all_statistics'),
    entries: [
      written('statistics.csv', toCsv(['id', 'statistic', 'file', 'column', 'area_column', 'areas', 'unit', 'year', 'publisher', 'source', 'source_url', 'licence', 'licence_url'], rows), 'CC BY 4.0'),
      ...groups.map((g) => written(`${licenceFolder(g.licences.map((l) => l.name))}/LICENCE.txt`, folderLicence(g.licences, { credits: [...new Set(g.tables.filter((t) => isPublished(t.key)).flatMap((t) => t.credit))].sort((a, b) => a.localeCompare(b, 'en')) }), g.key)),
      ...entries,
    ],
    readme: '',
    missing,
  };
}

/** The maps under CC BY-SA 4.0. @returns {Plan} */
function shareAlikeMaps() {
  const group = readCatalogue().maps.groups.find((g) => g.key === 'CC BY-SA 4.0');
  if (!group) throw new Error('no map is under CC BY-SA 4.0');
  const notes = licenceNotes(JSON.parse(readFileSync(path.join(REPO_ROOT, 'data/database/maps.json'), 'utf8')).maps);
  const folder = licenceFolder([group.key]);
  const files = [...new Map(group.maps.flatMap((m) => zipFiles(m.files)).map((f) => [bucketKey(f.url), f])).keys()];
  const at = (/** @type {string} */ key) => `${folder}/${key.replace(/^data\/maps\//, '')}`;
  const { entries, missing } = copies(files.map((key) => ({ key, path: at(key), licence: group.key })));
  const rows = group.maps.flatMap((m) => zipFiles(m.files).map((f) => bucketKey(f.url)).filter(isPublished).map((key) => [m.id, m.title, m.date, at(key), m.credit.join('; '), `${SITE.origin}${m.page}`]));
  return {
    title: w('all_maps', { licence: group.key }),
    entries: [
      written('maps.csv', toCsv(['id', 'map', 'date', 'file', 'credit', 'page'], rows), group.key),
      written(`${folder}/LICENCE.txt`, folderLicence(group.licences, { credits: [...new Set(group.maps.flatMap((m) => m.credit))] }), group.key),
      ...files.filter(isPublished).flatMap((key) => { const note = notes.get(`${key}.LICENCE.txt`); return note ? [written(`${at(key)}.LICENCE.txt`, note, group.key)] : []; }),
      ...entries,
    ],
    readme: '',
    missing,
    maps: idsOf(rows),
  };
}

/** The maps of a list's rows, each once. @param {unknown[][]} rows */
const idsOf = (rows) => [...new Set(rows.map((r) => String(r[0])))].sort();

/** Every map's file with its licence, credit, size and address, as one CSV. */
function mapFilesCsv() {
  const { groups, confirmed } = readCatalogue().maps;
  const rows = [...groups.map((g) => ({ licence: g.key, maps: g.maps })), { licence: '', maps: confirmed }]
    .flatMap((g) => g.maps.flatMap((m) => m.files.flatMap((f) => {
      const facts = published[bucketKey(f.url)];
      return facts ? [[m.id, m.title, f.label, m.date, f.format, String(facts[0]), g.licence, m.credit.join('; '), f.url, `${SITE.origin}${m.page}`]] : [];
    })));
  return { maps: idsOf(rows), rows: rows.length, body: Buffer.from(toCsv(['id', 'map', 'part', 'date', 'format', 'bytes', 'licence', 'credit', 'file', 'page'], rows), 'utf8') };
}

/**
 * The people, or the registers of interests, as one CSV: every one the records database holds.
 * @param {'people' | 'interests'} kind
 * @returns {{ rows: number, body: Buffer, maps?: string[] }}
 */
function recordsCsv(kind) {
  if (!existsSync(recordsDb)) throw new Error(`${kind}: no records database at ${recordsDb} (npm run records:build, or --records FILE)`);
  const db = openSqliteHandle(recordsDb, { readOnly: true });
  /** @type {unknown[][]} */
  const rows = [];
  let records = 0;
  if (kind === 'people') for (const r of db.prepare('SELECT card FROM person_cards ORDER BY title_norm, slug').iterate()) { rows.push(personRow(JSON.parse(String(r['card'])))); records += 1; }
  else for (const r of db.prepare('SELECT card, detail FROM register_entries ORDER BY date DESC, title_norm, slug').iterate()) { rows.push(...interestRows({ ...JSON.parse(String(r['card'])), ...JSON.parse(String(r['detail'] || '{}')) })); records += 1; }
  return { rows: records, body: Buffer.from(toCsv(kind === 'people' ? PEOPLE_COLUMNS : INTEREST_COLUMNS, /** @type {string[][]} */ (rows)), 'utf8') };
}

/** @param {import('../../lib/downloads/inputs.mjs').Bundle} bundle */
function recordBundle(bundle) {
  const others = readBundles().filter((b) => b.kind !== bundle.kind);
  const bundles = [...others, bundle].sort((a, b) => NAMES.indexOf(/** @type {BundleName} */ (a.kind)) - NAMES.indexOf(/** @type {BundleName} */ (b.kind)));
  writeFileSync(path.join(REPO_ROOT, BUNDLES), `${JSON.stringify({
    schemaVersion: 1,
    about: 'The combined downloads as made last (scripts/build/downloads/bundles.mjs; npm run build:download-bundles): the Downloads page links each at data/downloads/bundles/<name>. bytes: the file; unpacked: what it holds; licences: its folders. Upload the files before publishing the page.',
    bundles,
  }, null, 1)}\n`);
  console.log(`${bundle.kind}: ${bundle.name}, ${bundle.files} files, ${bundle.bytes} bytes (${megabytesText(bundle.bytes)}; ${megabytesText(bundle.unpacked)} unpacked) ${bundle.sha256}`);
}

/** @param {BundleName} kind @param {Plan} plan */
function writeZip(kind, plan) {
  const name = `civgraph-${kind}-${stamp}.zip`;
  const file = path.join(OUT, name);
  const partial = `${file}.partial`;
  /** @type {import('../../lib/downloads/bundle-files.mjs').Listed[]} */
  const listed = [];
  const zip = createZip(partial, day);
  // The README needs the folders' totals and is the first file a reader looks for, so the data is
  // read twice: once for its checksums, once into the ZIP.
  for (const e of plan.entries) { const body = e.read(); listed.push({ path: e.path, bytes: body.length, sha256: digest('sha256', body), licence: e.licence }); }
  const manifest = Buffer.from(manifestCsv(listed), 'utf8');
  const head = readmeHead({ title: plan.title, day: dateText(day), note: w('collection'), folders: folderTotals(listed) });
  const readme = Buffer.from(plan.readme ? `${head}\n${'-'.repeat(72)}\n\n${plan.readme}` : head, 'utf8');
  zip.add('README.txt', readme);
  zip.add('MANIFEST.csv', manifest);
  for (const e of plan.entries) zip.add(e.path, e.read());
  const { entries, bytes } = zip.close();
  if (bytes > MAX_BYTES) { rmSync(partial); throw new Error(`${name}: ${megabytesText(bytes)}, over 1 GB; not written (ask the owner first)`); }
  rmSync(file, { force: true });
  renameSync(partial, file);
  recordBundle({
    name, kind, date: day, bytes, unpacked: listed.reduce((sum, f) => sum + f.bytes, 0), files: entries,
    sha256: digest('sha256', readFileSync(file)), licences: folderTotals(listed), ...(plan.maps ? { maps: plan.maps } : {}),
  });
}

mkdirSync(OUT, { recursive: true });
for (const kind of asked.length ? asked : NAMES) {
  if (kind === 'map-files' || kind === 'people' || kind === 'interests') {
    const { rows, body, maps } = kind === 'map-files' ? mapFilesCsv() : recordsCsv(kind);
    if (sizesOnly) { console.log(`${kind}: ${rows} listed, ${megabytesText(body.length)}`); continue; }
    const name = `civgraph-${kind === 'interests' ? 'registers-of-interests' : kind}-${stamp}.csv`;
    writeFileSync(path.join(OUT, name), body);
    recordBundle({ name, kind, date: day, bytes: body.length, unpacked: body.length, files: kind === 'map-files' ? rows : 1, rows, sha256: digest('sha256', body), licences: [], ...(maps ? { maps } : {}) });
    continue;
  }
  const plan = kind === 'elections' ? elections() : kind === 'statistics' ? statistics() : shareAlikeMaps();
  const missingBytes = plan.missing.reduce((sum, key) => sum + (published[key]?.[0] || 0), 0);
  const total = plan.entries.reduce((sum, e) => sum + e.bytes, 0) + missingBytes;
  console.log(`${kind}: ${plan.entries.length + plan.missing.length} files, ${megabytesText(total)} before packing${plan.missing.length ? `; not on this computer: ${plan.missing.length} files, ${megabytesText(missingBytes)}` : ''}`);
  if (sizesOnly) continue;
  if (plan.missing.length) { console.error(`${kind}: not written, a file of it is missing (first: ${plan.missing[0]})`); process.exitCode = 1; continue; }
  writeZip(kind, plan);
}
