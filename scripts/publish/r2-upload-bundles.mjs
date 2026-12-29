#!/usr/bin/env node
// @ts-check
/**
 * Upload the combined downloads (npm run build:download-bundles) to R2 under data/downloads/bundles/.
 * Only the files data/database/download-bundles.json names go, each at the size and SHA-256 it
 * gives, and a published one is never overwritten (scripts/lib/downloads/upload-plan.mjs).
 *
 *   node scripts/publish/r2-upload-bundles.mjs <local-dir> [--dry-run]
 *
 * Only with the owner's approval of that upload: R2 objects are public at data.civgraph.net.
 * --dry-run checks the files and asks R2 what is there; it writes nothing.
 * Credentials: .env.local at the repository root (r2-env.mjs); the environment wins.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { openS3BlobStore } from '@civgraph/storage/s3.mjs';
import { readBundles } from '../lib/downloads/inputs.mjs';
import { BUNDLE_PREFIX } from '../lib/downloads/other.mjs';
import { planBundlesUpload } from '../lib/downloads/upload-plan.mjs';
import { assertPublishable } from '../lib/r2-publication-gate.mjs';
import { r2CredentialsOrExit, s3ClientOptions } from './r2-env.mjs';

/** @typedef {import('../lib/downloads/upload-plan.mjs').Found} Found */

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const dir = args.find((a) => !a.startsWith('--'));
if (!dir || args.some((a) => a.startsWith('--') && a !== '--dry-run')) {
  console.error('Usage: node scripts/publish/r2-upload-bundles.mjs <local-dir> [--dry-run]');
  process.exit(2);
}

const sha256 = (/** @type {Buffer} */ body) => createHash('sha256').update(body).digest('hex');
const bundles = readBundles();
const R2 = r2CredentialsOrExit();
assertPublishable([BUNDLE_PREFIX]);
const store = await openS3BlobStore({ bucket: R2.bucket, clientOptions: s3ClientOptions(R2, { forcePathStyle: false, maxAttempts: 5 }) });

/** @type {Map<string, Found>} */
const local = new Map();
/** @type {Map<string, Found>} */
const remote = new Map();
for (const { name } of bundles) {
  const file = path.join(dir, name);
  if (existsSync(file)) { const body = readFileSync(file); local.set(name, { bytes: body.length, sha256: sha256(body) }); }
  const head = await store.head(`${BUNDLE_PREFIX}${name}`);
  if (head) remote.set(name, { bytes: typeof head.size === 'number' ? head.size : null, sha256: head.metadata?.['sha256'] || null });
}
const plan = planBundlesUpload(bundles, (name) => local.get(name) || null, (name) => remote.get(name) || null);
if (plan.refuse.length) {
  console.error('REFUSED: nothing was uploaded.');
  for (const reason of plan.refuse) console.error(`  ${reason}`);
  process.exit(1);
}
for (const name of plan.keep) console.log(`  kept       ${name} (already published, same file)`);
for (const name of plan.upload) {
  const body = readFileSync(path.join(dir, name));
  console.log(`  ${dryRun ? 'would put ' : 'put       '} ${BUNDLE_PREFIX}${name} (${body.length} bytes)`);
  if (dryRun) continue;
  await store.put(`${BUNDLE_PREFIX}${name}`, body, {
    contentType: name.endsWith('.zip') ? 'application/zip' : 'text/csv; charset=utf-8',
    cacheControl: 'public, max-age=31536000, immutable',
    metadata: { sha256: sha256(body) },
  });
}
console.log(dryRun ? `(dry run) ${plan.upload.length} file(s) would be uploaded; ${plan.keep.length} already there` : `Uploaded ${plan.upload.length} file(s); kept ${plan.keep.length}.`);
