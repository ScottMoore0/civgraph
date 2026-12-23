#!/usr/bin/env node
/**
 * Writes data/database/council-minute-books.json from the upload's two files: the list of volumes
 * (volumes.json) and the manifest of what the Internet Archive reports (manifest.jsonl). Only a
 * volume whose every file is there with the MD5 we sent is written, so the site never links a file
 * that is not up. Run again as the upload goes on: volumes are only added, and a licence,
 * permission, rights state or recorded second address already in the registry is kept.
 *
 *   node scripts/ingest/council-minutes/build-registry.mjs <volumes.json> <manifest.jsonl>
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const REGISTRY = 'data/database/council-minute-books.json';
/** The permission line, the owner's words (23 Dec 2026, item 1g: "I approve"), for every volume. */
export const PERMISSION = 'Published with the permission of the archive that holds it.';
const ABOUT = 'Minute books of councils in the Republic of Ireland, scanned by their archives, with copies on the Internet Archive. The permission line is the owner\'s, approved word for word on 23 Dec 2026 (item 1g); the licence is blank until he gives it.';

/**
 * @typedef {{ name: string, pages: number, bytes: number, md5: string }} UploadFile
 * @typedef {{ identifier: string, id: string, council: string, body: string, kind: string, reference: string, start: string, end: string, publisher: string, page: string, files: UploadFile[] }} UploadVolume
 * @typedef {{ identifier: string, file: string, md5: string, archiveMd5: string, match: boolean, verifiedAt: string }} ManifestRow
 * @typedef {import('../../build/browse-indexes/council-minute-books.mjs').MinuteBook} MinuteBook
 */

/**
 * The registry of the volumes that are wholly up.
 * @param {UploadVolume[]} volumes
 * @param {ManifestRow[]} manifest
 * @param {{ volumes?: MinuteBook[] }} [held]  the registry as it stands
 * @param {string} [asked]  the day the owner was asked for the licence wording
 */
export function buildRegistry(volumes, manifest, held = {}, asked = '2026-12-22') {
  const up = new Map(manifest.filter((row) => row.match).map((row) => [`${row.identifier}/${row.file}/${row.archiveMd5}`, row.verifiedAt.slice(0, 10)]));
  const before = new Map((held.volumes || []).map((volume) => [volume.id, volume]));
  /** @type {MinuteBook[]} */
  const out = [];
  for (const volume of volumes) {
    const files = volume.files.map((file) => ({ name: file.name, pages: file.pages, bytes: file.bytes, md5: file.md5, verified: up.get(`${volume.identifier}/${file.name}/${file.md5}`) || '' }));
    if (files.some((file) => !file.verified)) continue;
    const old = before.get(volume.id);
    const rights = old ? { licence: old.licence, permission: old.permission, ...(old.rightsState ? { rightsState: old.rightsState, rightsAsked: old.rightsAsked } : {}) }
      : { licence: '', permission: PERMISSION, rightsState: 'licence-awaiting-owner', rightsAsked: asked };
    out.push({
      id: volume.id, council: volume.council, body: volume.body, kind: volume.kind, reference: volume.reference, start: volume.start, end: volume.end,
      publisher: volume.publisher, publisherPage: volume.page, internetArchiveItem: volume.identifier, ...rights,
      // A second address the owner approved, with its reason, is kept (owner, 23 Dec 2026, item 1f).
      ...(old?.secondAddress ? { secondAddress: old.secondAddress } : {}), files,
    });
  }
  return { schemaVersion: 1, about: ABOUT, volumes: out.sort((a, b) => (a.id < b.id ? -1 : 1)) };
}

function main() {
  const [volumesFile, manifestFile] = process.argv.slice(2);
  if (!volumesFile || !manifestFile) throw new Error('usage: build-registry.mjs <volumes.json> <manifest.jsonl>');
  /** @type {UploadVolume[]} */
  const volumes = JSON.parse(readFileSync(volumesFile, 'utf8'));
  /** @type {ManifestRow[]} */
  const manifest = readFileSync(manifestFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const registry = buildRegistry(volumes, manifest, existsSync(REGISTRY) ? JSON.parse(readFileSync(REGISTRY, 'utf8')) : {});
  writeFileSync(REGISTRY, `${JSON.stringify(registry, null, 1)}\n`);
  console.log(`${REGISTRY}: ${registry.volumes.length} of ${volumes.length} volumes are up; ${registry.volumes.filter((volume) => 'rightsState' in volume).length} await the owner's licence wording`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
