// @ts-check
/**
 * The committed files the Downloads page and the combined files are made from, read once.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { catalogueLicenceResolver } from '../map-licence.mjs';
import { mapDownloads, statisticDownloads } from './catalogue.mjs';
import { openMaps } from './open-maps.mjs';

export const FILES = 'data/database/download-files.json';
export const BUNDLES = 'data/database/download-bundles.json';
const MAPS = 'data/database/maps.json';
const STATISTICS = 'data/database/data-entries.json';
/** Tables with no map of their own, in the form of a statistic (the parliamentary papers of 1825 to 1897). */
const TABLES = 'data/database/statistic-tables.json';
/** The layers the map draws, each with the map it is of, and the maps the catalogue keeps out. */
const LAYERS = 'render/metadata/maps-test-index.json';
const CATALOGUE = 'data/catalogue/catalogue.source.json';
const CONFIRMED = 'config/map-rights-confirmed.json';
const MINUTE_BOOKS = 'data/database/council-minute-books.json';

/**
 * @typedef {[bytes: number, modified: string, etag: string]} FileFacts  a published file's size, the day it was last written, and its ETag (its MD5 when it was uploaded whole)
 * @typedef {{ path: string, bytes: number, sha256: string, licence: string, rows: number }} ReleaseFile
 * @typedef {{ name: string, bytes: number }} ArchiveFile
 * @typedef {{ title: string, published: string, licence: string, files: ArchiveFile[] }} ArchiveItem
 * @typedef {{
 *   schemaVersion: 1, about: string, asOf: string,
 *   records: { version: string, modified: string, files: { name: string, bytes: number, sha256: string }[] },
 *   elections: { modified: string, totals: Record<string, number>, files: ReleaseFile[] },
 *   lists: Record<string, { bytes: number, rows: number }>,
 *   archive: Record<string, ArchiveItem>,
 *   files: Record<string, FileFacts>, missing: string[] }} DownloadFiles
 * @typedef {{ name: string, kind: string, date: string, bytes: number, unpacked: number, files: number, rows?: number, sha256: string, maps?: string[],
 *   licences: { licence: string, folder: string, files: number, bytes: number }[] }} Bundle
 * @typedef {{ council: string, start: string, end: string, publisher: string, permission: string, files: { bytes: number, pages: number }[] }} MinuteBook
 */

/** @param {string} file @param {string} root @returns {any} */
const readJson = (file, root) => JSON.parse(readFileSync(path.join(root, file), 'utf8'));

/** @param {string} [root] @returns {import('./open-maps.mjs').OpenMaps} */
export function readOpenMaps(root = REPO_ROOT) {
  const drawn = new Set(/** @type {{ sourceMapId?: string }[]} */ (readJson(LAYERS, root).layers).flatMap((l) => l.sourceMapId || []));
  const keptOut = new Set(/** @type {{ id: string }[]} */ (readJson(CATALOGUE, root).hidden).map((h) => h.id));
  return openMaps(readJson(MAPS, root).maps, drawn, keptOut);
}

/** @param {string} [root] */
export function readCatalogue(root = REPO_ROOT) {
  /** @type {import('./catalogue.mjs').CatalogueMap[]} */
  const maps = readJson(MAPS, root).maps;
  const confirmed = new Set(/** @type {{ id: string }[]} */ (readJson(CONFIRMED, root).maps).map((m) => m.id));
  /** @type {import('./catalogue.mjs').Statistic[]} */
  const statistics = [...readJson(STATISTICS, root).dataEntries, ...(existsSync(path.join(root, TABLES)) ? readJson(TABLES, root).tables : [])];
  return {
    maps: mapDownloads(maps, catalogueLicenceResolver(maps), readOpenMaps(root), confirmed),
    statistics: statisticDownloads(statistics),
    minuteBooks: /** @type {MinuteBook[]} */ (readJson(MINUTE_BOOKS, root).volumes),
  };
}

/** @param {string} [root] @returns {DownloadFiles} */
export const readFiles = (root = REPO_ROOT) => readJson(FILES, root);

/** The combined files made last, or none. @param {string} [root] @returns {Bundle[]} */
export const readBundles = (root = REPO_ROOT) => (existsSync(path.join(root, BUNDLES)) ? readJson(BUNDLES, root).bundles : []);
