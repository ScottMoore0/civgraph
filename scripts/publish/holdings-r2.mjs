#!/usr/bin/env node
// @ts-check
/**
 * The R2 side of the holdings check (scripts/check/rules/holdings.mjs): does the private master
 * list name every key prefix in the bucket, and is every prefix it names still there? Read-only:
 * it lists the bucket (ListObjectsV2 through packages/storage/src/s3.mjs) and changes nothing.
 * A command of its own because it needs the network and the R2 credentials.
 *
 *   node scripts/publish/holdings-r2.mjs              one delimited listing per folder above the
 *                                                     listed prefixes: a few seconds
 *   node scripts/publish/holdings-r2.mjs --measure FILE
 *                                                     also count every object and write the count
 *                                                     and bytes of each prefix found as JSON: many
 *                                                     minutes, about one request per 1,000 objects
 *
 * Exits 1 when something is flagged; 0 with a note where the master list does not exist. The
 * credentials are the main checkout's (r2-env.mjs); none is ever printed.
 */
import { writeFileSync } from 'node:fs';
import { openS3BlobStore } from '@civgraph/storage/s3.mjs';
import { mapWithConcurrency } from '@civgraph/map/election/cache.mjs';
import { r2Credentials, s3ClientOptions } from './r2-env.mjs';
import { mainCheckout } from '../dev/worktree/lib.mjs';
import { prefixProblems, r2Folders, readMaster } from '../lib/holdings.mjs';

const at = process.argv.indexOf('--measure');
const measureFile = at >= 0 ? process.argv[at + 1] : undefined;
if (at >= 0 && !measureFile) {
  console.error('FAIL: --measure needs a file to write to');
  process.exit(2);
}
const held = readMaster();
if (!held && !measureFile) {
  console.log('holdings-r2: no master list on this machine; nothing to compare');
  process.exit(0);
}

const creds = r2Credentials({ required: false, root: mainCheckout() });
if (!creds.ok) {
  console.error(`FAIL: missing R2 credentials: ${creds.missing.join(', ')}`);
  process.exit(2);
}
const store = await openS3BlobStore({ bucket: creds.bucket, clientOptions: s3ClientOptions(creds, { maxAttempts: 5 }) });

/** @type {string[]} the prefixes found: every folder one level below each folder opened */
const found = [];
/** Folders opened rather than reported: those above a listed prefix. */
const open = held ? r2Folders(held.master) : ['', 'data/', 'assets/', 'data/sources/'];
for (const folder of open) {
  /** @type {string | undefined} */
  let cursor;
  do {
    const page = await store.list({ prefix: folder, delimiter: '/', cursor });
    found.push(...page.prefixes.filter((p) => !open.includes(p)));
    cursor = page.cursor || undefined;
  } while (cursor);
}

if (measureFile) {
  const rows = await mapWithConcurrency(found, 6, async (/** @type {string} */ prefix) => {
    let objects = 0;
    let bytes = 0;
    /** @type {string | undefined} */
    let cursor;
    do {
      const page = await store.list({ prefix, cursor });
      objects += page.entries.length;
      for (const entry of page.entries) bytes += entry.size ?? 0;
      cursor = page.cursor || undefined;
    } while (cursor);
    return { prefix, objects, bytes };
  });
  writeFileSync(measureFile, `${JSON.stringify({ measuredAt: new Date().toISOString(), prefixes: rows }, null, 1)}\n`);
  console.log(`holdings-r2: measured ${rows.length} prefixes`);
}
if (held) {
  const problems = prefixProblems(held.master, found);
  for (const p of problems) console.error(`FLAG: ${p}`);
  console.log(`holdings-r2: ${found.length} prefixes in the bucket, ${problems.length} flagged`);
  if (problems.length) process.exitCode = 1;
}
