#!/usr/bin/env node
/**
 * Upload an XYZ tile pyramid directory tree to R2 via the S3-compatible
 * endpoint. Much faster than the Cloudflare REST API path because it
 * doesn't share the account-level rate limit.
 *
 * Usage:
 *   (credentials: .env.local at the repository root, loaded by r2-env.mjs; the environment wins)
 *   node scripts/publish/r2-upload-tree.mjs <local-dir> <r2-key-prefix> [--concurrency=N] [--dry-run] [--check]
 *
 *   --check         HEAD each key first and skip if already uploaded (default: skip checks)
 *   --changed-only  list the prefix once and skip files whose MD5 matches the object's ETag,
 *                   so a re-sync uploads only what changed (thumbnails: 3,542 files, ~1 new)
 *   --dry-run       upload nothing; with --changed-only it lists the prefix and says what is new,
 *                   what would be replaced and what stays
 *
 * The order is held by scripts/lib/r2-upload-order.mjs: files at new addresses, then replacements, then
 * every index.json and manifest.json; a failed file stops the run before the lists are written.
 */
import { readFileSync, statSync, readdirSync } from 'fs';
import { createHash } from 'crypto';
import { join, relative, sep, resolve as resolvePath } from 'path';
import { execFileSync } from 'child_process';
import { openS3BlobStore } from '@civgraph/storage/s3.mjs';
import { runSteps, uploadSteps } from '../lib/r2-upload-order.mjs';
import { assertPublishable } from '../lib/r2-publication-gate.mjs';
import { DOWNLOADS_PREFIX } from '@civgraph/loader/downloads-guard.mjs';
import { r2CredentialsOrExit, s3ClientOptions } from './r2-env.mjs';

const args = process.argv.slice(2);
const flags = new Set(args.filter(a => a.startsWith('--') && !a.includes('=')));
const opts = Object.fromEntries(args.filter(a => a.startsWith('--') && a.includes('=')).map(a => a.slice(2).split('=')));
const positional = args.filter(a => !a.startsWith('--'));

if (positional.length < 2) {
    console.error('Usage: node scripts/publish/r2-upload-tree.mjs <local-dir> <r2-key-prefix> [--concurrency=N] [--dry-run] [--check]');
    process.exit(1);
}

const [LOCAL_DIR, KEY_PREFIX] = /** @type {[string, string, ...string[]]} two or more (checked above) */ (positional);
// The bulk downloads have their own upload, which never overwrites a published snapshot version.
if (`${KEY_PREFIX.replace(/^\/+/, '')}/`.startsWith(`${DOWNLOADS_PREFIX}/`)) {
    console.error(`Refused: ${DOWNLOADS_PREFIX}/ is uploaded by node scripts/publish/r2-upload-downloads.mjs, which keeps every snapshot version.`);
    process.exit(1);
}
const DRY_RUN = flags.has('--dry-run');
const GATE_OVERRIDE = flags.has('--i-have-reviewed-this-publication');
const CHECK_FIRST = flags.has('--check');
const CHANGED_ONLY = flags.has('--changed-only');
const CONCURRENCY = parseInt(opts.concurrency || '32', 10);

// .env.local is loaded here (r2-env.mjs), so npm run sync:thumbnails needs no sourced shell.
const R2 = r2CredentialsOrExit();
const BUCKET = R2.bucket;

// Kept identical to scripts/publish/r2-cache-control.mjs. If you change one, change
// both -- objects uploaded after a divergence would quietly differ from the ones
// backfilled before it, and nothing downstream would notice.
const CACHE_CONTROL = 'public, max-age=3600, stale-while-revalidate=86400';

// The HEADs, listing and PUTs go through the S3 blob store (packages/storage/src/s3.mjs).
const store = await openS3BlobStore({ bucket: BUCKET, clientOptions: s3ClientOptions(R2, { forcePathStyle: false, maxAttempts: 5 }) });

/**
 * @param {string} dir
 * @param {string[]} [files]
 * @returns {string[]}
 */
function walk(dir, files = []) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p, files);
        else files.push(p);
    }
    return files;
}

/**
 * @param {string} name
 */
function ctOf(name) {
    if (name.endsWith('.png')) return 'image/png';
    if (name.endsWith('.webp')) return 'image/webp';
    if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
    if (name.endsWith('.pdf')) return 'application/pdf';
    if (name.endsWith('.geojson')) return 'application/geo+json'; // as r2-upload-manifest.mjs sets it
    if (name.endsWith('.json')) return 'application/json';
    if (name.endsWith('.txt')) return 'text/plain; charset=utf-8';
    if (name.endsWith('.csv')) return 'text/csv; charset=utf-8';
    return 'application/octet-stream';
}

/**
 * The running counts of one upload run (runPool).
 * @typedef {object} PoolStats
 * @property {number} total
 * @property {number} done
 * @property {number} uploaded
 * @property {number} skipped
 * @property {number} planned   dry run: what would be uploaded
 * @property {number} errors
 * @property {number} start     Date.now() at the start
 */

/** A file's key on the bucket. @param {string} localPath */
const keyOf = (localPath) => `${KEY_PREFIX}/${relative(LOCAL_DIR, localPath).split(sep).join('/')}`;

/**
 * @param {string} localPath
 * @param {PoolStats} stats
 */
async function uploadOne(localPath, stats) {
    const key = keyOf(localPath);
    const ct = ctOf(localPath);
    const unchanged = (/** @type {Buffer} */ bytes) => CHANGED_ONLY && remoteEtags.get(key) === createHash('md5').update(bytes).digest('hex');

    if (DRY_RUN) {
        if (CHANGED_ONLY && unchanged(readFileSync(localPath))) {
            stats.skipped++;
            return;
        }
        stats.planned++;
        if (stats.planned <= 3) console.log(`[dry] ${key}`);
        return;
    }

    if (CHECK_FIRST) {
        // There already: skip it. Absent (null), or the HEAD failed: upload anyway.
        let present = false;
        try {
            present = (await store.head(key)) !== null;
        } catch {
            // proceed to upload anyway
        }
        if (present) {
            stats.skipped++;
            stats.done++;
            return;
        }
    }

    const body = readFileSync(localPath);
    if (unchanged(body)) {
        stats.skipped++;
        stats.done++;
        return;
    }
    await store.put(key, body, {
        contentType: ct,
        // Set at upload so new objects arrive correct rather than needing a
        // sweep. Nothing set this until 2026-08-16, and the consequence was that
        // data.civgraph.net served objects with NO Cache-Control at all --
        // which does not mean "do not cache", it hands the decision to the
        // browser's heuristic, roughly 10% of the file's age. On four-month-old
        // objects that bought about thirteen days of not even revalidating, and
        // it is how a corrected boundary layer went live byte-verified and
        // stayed invisible to the contributor who supplied it.
        //
        // Same value scripts/publish/r2-cache-control.mjs backfilled onto the
        // existing 13,653 non-tile objects; keep the two in step.
        //
        // Note this only matters for extensions Cloudflare does not already
        // treat as cacheable. A .png tile gets a zone-level 4-hour Browser Cache
        // TTL and an edge HIT regardless; a .fgb or .pmtiles gets nothing unless
        // it carries its own header.
        cacheControl: CACHE_CONTROL,
    });
    stats.uploaded++;
    stats.done++;
    if (stats.done % 500 === 0) {
        const pct = ((stats.done / stats.total) * 100).toFixed(1);
        const rate = (stats.done / ((Date.now() - stats.start) / 1000)).toFixed(1);
        process.stdout.write(`\r  ${stats.done}/${stats.total} (${pct}%) up=${stats.uploaded} skip=${stats.skipped} ${rate}/s   `);
    }
}

// ETags of the objects already under the prefix. A single-part PUT's ETag is the MD5 of its
// body, which is all this script ever does, so equal MD5 means the object is already current.
/** @type {Map<string, string>} key -> ETag without its quotes */
const remoteEtags = new Map();
/**
 * @param {string} prefix
 */
async function loadRemoteEtags(prefix) {
    for await (const o of store.listAll({ prefix: `${prefix}/` })) remoteEtags.set(o.key, String(o.etag || '').replace(/"/g, ''));
}

/**
 * @param {string[]} items
 * @param {(item: string, stats: PoolStats) => Promise<void>} worker
 * @param {number} n   how many run at once
 * @returns {Promise<PoolStats>}
 */
async function runPool(items, worker, n) {
    let i = 0;
    /** @type {PoolStats} */
    const stats = { total: items.length, done: 0, uploaded: 0, skipped: 0, planned: 0, errors: 0, start: Date.now() };
    const workers = Array.from({ length: n }, async () => {
        while (i < items.length) {
            const idx = i++;
            try { await worker(/** @type {string} idx is within the list */ (items[idx]), stats); }
            catch (e) {
                stats.errors++;
                if (stats.errors <= 5) console.error(`\n  ✗ ${items[idx]}: ${/** @type {Error} */ (e).message || e}`);
            }
        }
    });
    await Promise.all(workers);
    return stats;
}

(async () => {
    console.log(`Walking ${LOCAL_DIR}...`);
    let files = walk(LOCAL_DIR);

    // --tracked-only: publish only what git tracks.
    //
    // The allowlist gate below governs PREFIXES. It cannot see that a directory
    // holds local working files alongside the approved ones, because it never
    // looks at individual paths -- so an approved prefix silently authorises
    // anything sitting under it on disk.
    //
    // That gap nearly published two sets on 2026-08-12. data/timeline-transitions
    // is 6 tracked files and 139 on disk: the other 133 are gitignored QA
    // sidecars, 5.4 GB of them. data/census carries data/census/statistical-
    // staging/, also gitignored. Approval had been given for the tracked
    // contents; nobody had looked at the rest, and there is no unpublish.
    //
    // Being gitignored is the closest thing to an explicit "this is local only"
    // marker the repository has, so it is the right filter.
    if (args.includes('--tracked-only')) {
        const tracked = new Set(
            execFileSync('git', ['ls-files', LOCAL_DIR], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
                .split(/\r?\n/).filter(Boolean).map((f) => resolvePath(f.replace(/\\/g, '/')))
        );
        const before = files.length;
        files = files.filter((f) => tracked.has(resolvePath(f.replace(/\\/g, '/'))));
        const skipped = before - files.length;
        if (skipped) console.log(`  --tracked-only: skipping ${skipped} untracked file(s) that git does not track`);
        if (!files.length) {
            console.error('FAIL: --tracked-only left nothing to upload. Is this directory entirely untracked?');
            process.exit(1);
        }
    }

    const totalBytes = files.reduce((s, f) => s + statSync(f).size, 0);
    console.log(`  ${files.length} files, ${(totalBytes / 1024 / 1024).toFixed(1)} MB`);
    console.log(`  → s3://${BUCKET}/${KEY_PREFIX}/  (concurrency=${CONCURRENCY}${DRY_RUN ? ' [DRY]' : ''}${CHECK_FIRST ? ' [check]' : ''})`);
    if (!files.length) return;

    // Fail closed before the first PUT. Objects under this bucket are served
    // publicly at data.civgraph.net, so an upload is a publication event and
    // there is no unpublish. Runs even under --dry-run so the gate can be
    // rehearsed safely. Override: --i-have-reviewed-this-publication
    assertPublishable([`${KEY_PREFIX}/`], { override: GATE_OVERRIDE });

    // Read under --dry-run too: the rehearsal then says what is new, what would be replaced and what stays.
    if (CHANGED_ONLY) {
        await loadRemoteEtags(KEY_PREFIX);
        console.log(`  --changed-only: ${remoteEtags.size} object(s) already under the prefix`);
    }

    // New addresses first, then replacements, then the lists that name them (r2-upload-order.mjs):
    // each step ends before the next begins, and a failure stops the run before any list is written.
    const start = Date.now();
    const sum = { uploaded: 0, skipped: 0, planned: 0, errors: 0 };
    const { notRun } = await runSteps(uploadSteps(files, keyOf, new Set(remoteEtags.keys())), async (items, name) => {
        const s = await runPool(items, uploadOne, CONCURRENCY);
        for (const k of /** @type {const} */ (['uploaded', 'skipped', 'planned', 'errors'])) sum[k] += s[k];
        console.log(`\n  ${name}: ${DRY_RUN ? `would upload=${s.planned}` : `uploaded=${s.uploaded}`} unchanged=${s.skipped} errors=${s.errors}`);
        return s.errors;
    });
    if (notRun.length) console.error(`  ✗ stopped: ${notRun.join(' and ')} not uploaded, so nothing published names a file that is not there`);
    const secs = ((Date.now() - start) / 1000).toFixed(1);
    console.log(`\nDone in ${secs}s — ${DRY_RUN ? `would upload=${sum.planned}` : `uploaded=${sum.uploaded}`} skipped=${sum.skipped} errors=${sum.errors}`);
    // A failed file fails the run, so a caller never goes on to upload an index that names it.
    if (sum.errors) process.exitCode = 1;
})();
