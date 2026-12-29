// @ts-check
/**
 * What goes into each combined download, and where: one folder a licence, with that licence named
 * in it, so that nothing is relicensed by being in the same file. Pure: scripts/build/downloads/bundles.mjs
 * reads the files and writes the ZIP.
 */
import { toCsv } from '@civgraph/core/csv.mjs';
import { megabytesText, numberText } from '@civgraph/core/format.js';
import { licenceRights } from '@civgraph/core/licence-rights.mjs';
import { SITE } from '@civgraph/config/node';
import { RIGHTS } from '../../build/build-licence-page.mjs';

/** @typedef {{ path: string, compression?: string, schema: { fields: { name: string, description?: string }[] } }} ReleaseTable  a table of the release's datapackage.json */

/** The election release's licences, by its ids. */
export const RELEASE_LICENCES = Object.freeze({ 'CC-BY-4.0': 'CC BY 4.0', 'CC-BY-SA-4.0': 'CC BY-SA 4.0' });

/** The release's list of the contests left out, with the reason. */
export const WITHHELD = 'bulk/civgraph-elections-withheld.csv';

/** @type {Record<string, string>} */
const FOLDERS = { 'CC-BY-4.0': 'CC-BY-4.0', 'CC-BY-SA': 'CC-BY-SA-4.0', 'OGL-3.0': 'OGL-3.0', 'CC0': 'CC0-1.0', 'ODbL': 'ODbL-1.0' };

/**
 * The folder of a licence, or of the licences that cover the same file: "OGL-3.0-and-CC-BY-4.0".
 * @param {string[]} licences  by their usual names
 */
export function licenceFolder(licences) {
  return licences.map((name) => FOLDERS[licenceRights(name) || ''] || name.replace(/[^A-Za-z0-9.]+/g, '-').replace(/^-|-$/g, '')).join('-and-');
}

/**
 * Where a file of the election release (scripts/build/elections-app/open-data.mjs) goes. The bulk
 * files are unzipped on the way in.
 * @param {string} file  its path in the release
 * @param {string} licence  its licence id in the release's index
 */
export function electionPath(file, licence) {
  const folder = licence === 'CC-BY-SA-4.0' ? 'CC-BY-SA-4.0' : 'CC-BY-4.0';
  if (file === WITHHELD) return 'withheld/civgraph-elections-withheld.csv';
  if (file.startsWith('bulk/')) return `${folder}/${file.slice('bulk/'.length).replace(/\.gz$/, '')}`;
  return `${folder}/${file}`;
}

/**
 * The release's README or its data package, naming the files where the bundle has them.
 * @param {string} text
 * @param {{ path: string, licence: string }[]} bulk  the release's bulk files
 */
export function withBundlePaths(text, bulk) {
  let out = text;
  for (const f of [...bulk].sort((a, b) => b.path.length - a.path.length)) out = out.replaceAll(f.path, electionPath(f.path, f.licence));
  return out
    .replaceAll('elections/<election_key>-share-alike', 'CC-BY-SA-4.0/elections/<election_key>-share-alike')
    .replace(/(^|[^/])elections\/<election_key>/gm, '$1CC-BY-4.0/elections/<election_key>');
}

/**
 * The release's README or a column's note without the list of contests left out, for a bundle of a
 * release that leaves none out: the list is empty, so neither it nor its folder is in the bundle.
 * @param {string} text
 */
export const withoutWithheld = (text) => text
  .replace(/^Left out: 0 contests, listed in .*:\n(?:\n|$)/m, '')
  .replaceAll(` (${WITHHELD})`, '');

/**
 * The release's data package for the bundle: its files where the bundle has them, unzipped.
 * @template {{ path: string, compression?: string }} R
 * @param {{ resources: R[] }} pkg
 * @param {{ path: string, licence: string }[]} bulk
 */
export function bundlePackage(pkg, bulk) {
  const licences = new Map(bulk.map((f) => [f.path, f.licence]));
  return {
    ...pkg,
    resources: pkg.resources.map(({ compression: _unzipped, ...r }) => {
      const licence = licences.get(r.path);
      if (!licence) throw new Error(`the data package names ${r.path}, which the release does not hold`);
      return { ...r, path: electionPath(r.path, licence) };
    }),
  };
}

/**
 * The data dictionary as a table: every column of every table, described.
 * @param {{ resources: Pick<ReleaseTable, 'path' | 'schema'>[] }} pkg
 */
export function dataDictionary(pkg) {
  const rows = pkg.resources.flatMap((r) => r.schema.fields.map((f) => [r.path, f.name, f.description || '']));
  return toCsv(['file', 'column', 'description'], rows);
}

/**
 * LICENCE.txt of a folder: each licence, its address, what it allows (as the site's Licensing
 * section says) and the credits asked for.
 * @param {{ name: string, url?: string }[]} licences
 * @param {{ credits?: string[], statements?: string[] }} [asked]
 */
export function folderLicence(licences, { credits = [], statements = [] } = {}) {
  /** @type {string[]} */
  const lines = [];
  for (const { name, url } of licences) {
    const rights = /** @type {Record<string, { url?: string, may?: string }>} */ (RIGHTS)[licenceRights(name) || ''];
    lines.push(`Licence: ${name}`);
    const address = url || rights?.url;
    if (address) lines.push(address);
    if (rights?.may) lines.push(rights.may);
    lines.push('');
  }
  if (credits.length) lines.push('Credit:', ...credits.map((c) => `- ${c}`), '');
  if (statements.length) lines.push('Licence statements:', ...statements.map((s) => `- ${s}`), '');
  lines.push(`${SITE.origin}/pages/about#licence`, '');
  return lines.join('\n');
}

/** @typedef {{ path: string, bytes: number, sha256: string, licence: string }} Listed */

/** MANIFEST.csv: every file of the bundle but itself, with its checksum and its licence. @param {Listed[]} files */
export const manifestCsv = (files) => toCsv(['path', 'bytes', 'sha256', 'licence'], files.map((f) => [f.path, String(f.bytes), f.sha256, f.licence]));

/**
 * The bundle's folders with their licences, files and sizes, in the order first met.
 * @param {Listed[]} files
 * @returns {{ licence: string, folder: string, files: number, bytes: number }[]}
 */
export function folderTotals(files) {
  /** @type {Map<string, { licence: string, folder: string, files: number, bytes: number }>} */
  const out = new Map();
  for (const f of files) {
    if (!f.path.includes('/')) continue;
    const folder = /** @type {string} */ (f.path.split('/')[0]);
    const row = out.get(folder) || { licence: f.licence, folder, files: 0, bytes: 0 };
    row.files += 1;
    row.bytes += f.bytes;
    out.set(folder, row);
  }
  return [...out.values()];
}

/**
 * The head of a bundle's README.txt: what it is, where it came from, and its folders by licence.
 * @param {{ title: string, day: string, note: string, folders: ReturnType<typeof folderTotals> }} bundle
 */
export function readmeHead({ title, day, note, folders }) {
  const rows = [['Folder', 'Licence', 'Files', 'Size'], ...folders.map((f) => [`${f.folder}/`, f.licence, numberText(f.files), megabytesText(f.bytes)])];
  const width = [0, 1, 2].map((i) => Math.max(...rows.map((r) => /** @type {string} */ (r[i]).length)));
  return [
    `Civgraph: ${title}`,
    `${SITE.origin}/pages/downloads`,
    day,
    '',
    ...rows.map((r) => r.map((cell, i) => (i < 3 ? cell.padEnd(/** @type {number} */ (width[i])) : cell)).join('  ').trimEnd()),
    '',
    note,
    '',
  ].join('\n');
}
