// @ts-check
/**
 * Factory 6 — Internet Archive Mirroring & Link-Out Factory.
 *
 * Automates offloading bulky public-domain/open-licence sources to Internet Archive
 * while recording permanent citable URLs:
 *   1. Builds standardized `civgraph-*` IA identifiers & metadata (`mediatype`,
 *      `licenseurl`, `source`, `creator`, `date`, `subject`, `description`).
 *   2. Checks the owner's `ScottMoore0` IA account (`archive.org/advancedsearch.php?q=uploader:ScottMoore0...`
 *      or injected `fetcher` for unit tests) BEFORE any upload to guarantee ZERO duplicate uploads.
 *   3. Dry-run by default (`dryRun: true`); outputs the exact `ia upload` plan +
 *      `sources.json` / `source-ledger.json` link-out update payload + `batch.json` manifest.
 */
import path from 'node:path';
import {
  buildBatchManifest,
  isoDate,
  loadCheckpoint,
  saveCheckpoint,
  slugifyId,
  validateManifestSchema,
  writeBatchDirectory,
} from './common.mjs';

export const DEFAULT_OWNER_IA_ACCOUNT = 'ScottMoore0';
export const IA_ADVANCED_SEARCH_ENDPOINT = 'https://archive.org/advancedsearch.php';

/**
 * @typedef {'plan-upload' | 'skip-duplicate'} MirrorAction
 *
 * @typedef {object} IaMirrorItemSpec
 * @property {string} sourceId
 * @property {string} [identifier]
 * @property {string} title
 * @property {string} mediatype
 * @property {string} licenseurl
 * @property {string} source
 * @property {string} creator
 * @property {string} date
 * @property {string[]} subject
 * @property {string} description
 * @property {string[]} localFiles
 * @property {string} [collection]
 * @property {import('./common.mjs').SourceRights} [rights]
 *
 * @typedef {object} IaMetadata
 * @property {string} identifier
 * @property {string} title
 * @property {string} mediatype
 * @property {string} licenseurl
 * @property {string} source
 * @property {string} creator
 * @property {string} date
 * @property {string[]} subject
 * @property {string} description
 * @property {string} [collection]
 *
 * @typedef {object} IaSearchDoc
 * @property {string} identifier
 * @property {string} [title]
 * @property {string} [source]
 * @property {string} [originalurl]
 *
 * @typedef {(url: string) => Promise<{ ok: boolean, status?: number, json: () => Promise<unknown> }>} IaFetcher
 *
 * @typedef {object} IaMirrorPlanEntry
 * @property {string} sourceId
 * @property {string} identifier
 * @property {MirrorAction} action
 * @property {string | null} duplicateReason
 * @property {string} detailsUrl
 * @property {string[]} downloadUrls
 * @property {IaMetadata} metadata
 * @property {string[] | null} iaUploadArgv
 *
 * @typedef {object} IaMirrorSpec
 * @property {string} batchId
 * @property {string} title
 * @property {string} [date]
 * @property {string} [ownerAccount]
 * @property {boolean} [dryRun]
 * @property {IaMirrorItemSpec[]} items
 * @property {import('./common.mjs').BatchSource[]} sources
 * @property {import('./common.mjs').PersonalDataDecl} [personalData]
 * @property {{ uploadPlanRepoPath: string, sourceLedgerPatchRepoPath: string }} output
 * @property {string} [preparedBy]
 */

/**
 * Normalize a source URL for duplicate matching across IA metadata.
 * @param {string | undefined} raw
 * @returns {string}
 */
function normalizeUrl(raw) {
  if (!raw) return '';
  return raw.trim().replace(/^http:\/\//i, 'https://').replace(/\/+$/, '').toLowerCase();
}

/**
 * Build a standardized `civgraph-*` Internet Archive identifier (lowercase ASCII, digits, hyphens, <= 80 chars).
 * @param {{ identifier?: string | undefined, sourceId: string, date?: string | undefined }} item
 * @returns {string}
 */
export function buildIaIdentifier(item) {
  const raw = item.identifier
    ? item.identifier
    : `civgraph-${item.sourceId}${item.date ? `-${item.date.slice(0, 4)}` : ''}`;
  const slug = slugifyId(raw, 'civgraph-source');
  const prefixed = slug.startsWith('civgraph-') ? slug : `civgraph-${slug}`;
  return prefixed.slice(0, 80).replace(/-+$/, '');
}

/**
 * Build standardized Internet Archive upload metadata for one item.
 * @param {IaMirrorItemSpec} item
 * @returns {IaMetadata}
 */
export function buildIaMetadata(item) {
  const identifier = buildIaIdentifier(item);
  /** @type {IaMetadata} */
  const meta = {
    identifier,
    title: item.title,
    mediatype: item.mediatype || 'texts',
    licenseurl: item.licenseurl,
    source: item.source,
    creator: item.creator,
    date: item.date,
    subject: Array.from(new Set(['civgraph', 'ireland', ...(item.subject ?? [])])),
    description: item.description,
  };
  if (item.collection) meta.collection = item.collection;
  return meta;
}

/**
 * Build the exact `archive.org/advancedsearch.php` query URL for the owner's IA account.
 * @param {string} [ownerAccount]
 * @param {number} [rows]
 * @returns {string}
 */
export function buildOwnerAccountSearchUrl(ownerAccount = DEFAULT_OWNER_IA_ACCOUNT, rows = 1000) {
  const params = new URLSearchParams();
  params.set('q', `uploader:${ownerAccount}`);
  params.append('fl[]', 'identifier');
  params.append('fl[]', 'title');
  params.append('fl[]', 'source');
  params.append('fl[]', 'originalurl');
  params.set('rows', String(rows));
  params.set('page', '1');
  params.set('output', 'json');
  return `${IA_ADVANCED_SEARCH_ENDPOINT}?${params.toString()}`;
}

/**
 * Query the owner's `ScottMoore0` IA account BEFORE any upload to guarantee ZERO duplicate uploads.
 * Accepts an injected `fetcher` for offline deterministic unit testing.
 * @param {readonly IaMetadata[]} plannedMetadata
 * @param {{ ownerAccount?: string | undefined, fetcher?: IaFetcher | undefined }} [options]
 * @returns {Promise<{ queryUrl: string, existingCount: number, duplicatesByIdentifier: Map<string, { existingIdentifier: string, reason: string }> }>}
 */
export async function checkOwnerAccountDuplicates(plannedMetadata, options = {}) {
  const ownerAccount = options.ownerAccount ?? DEFAULT_OWNER_IA_ACCOUNT;
  const queryUrl = buildOwnerAccountSearchUrl(ownerAccount);
  const fetcher = options.fetcher ?? /** @type {IaFetcher} */ (globalThis.fetch);
  if (typeof fetcher !== 'function') {
    throw new Error('No fetch implementation available for Internet Archive duplicate check');
  }

  const response = await fetcher(queryUrl);
  if (!response.ok) {
    throw new Error(`Internet Archive account check failed with status ${response.status ?? 'unknown'}`);
  }
  const payload = /** @type {{ response?: { docs?: IaSearchDoc[] } }} */ (await response.json());
  const docs = payload?.response?.docs ?? [];

  /** @type {Map<string, IaSearchDoc>} */
  const byId = new Map();
  /** @type {Map<string, IaSearchDoc>} */
  const bySourceUrl = new Map();

  for (const doc of docs) {
    if (doc.identifier) byId.set(doc.identifier.toLowerCase(), doc);
    const srcNorm = normalizeUrl(doc.source);
    if (srcNorm) bySourceUrl.set(srcNorm, doc);
    const origNorm = normalizeUrl(doc.originalurl);
    if (origNorm) bySourceUrl.set(origNorm, doc);
  }

  /** @type {Map<string, { existingIdentifier: string, reason: string }>} */
  const duplicatesByIdentifier = new Map();
  for (const meta of plannedMetadata) {
    const idHit = byId.get(meta.identifier.toLowerCase());
    if (idHit) {
      duplicatesByIdentifier.set(meta.identifier, {
        existingIdentifier: idHit.identifier,
        reason: `Identifier "${idHit.identifier}" already exists under ${ownerAccount}`,
      });
      continue;
    }
    const urlHit = bySourceUrl.get(normalizeUrl(meta.source));
    if (urlHit) {
      duplicatesByIdentifier.set(meta.identifier, {
        existingIdentifier: urlHit.identifier,
        reason: `Source URL already mirrored as "${urlHit.identifier}" under ${ownerAccount}`,
      });
    }
  }

  return {
    queryUrl,
    existingCount: docs.length,
    duplicatesByIdentifier,
  };
}

/**
 * Construct the exact `ia upload` argv array for one non-duplicate item.
 * @param {IaMetadata} meta
 * @param {readonly string[]} localFiles
 * @returns {string[]}
 */
export function buildIaUploadArgv(meta, localFiles) {
  /** @type {string[]} */
  const argv = ['ia', 'upload', meta.identifier, ...localFiles];
  argv.push(`--metadata=mediatype:${meta.mediatype}`);
  argv.push(`--metadata=title:${meta.title}`);
  argv.push(`--metadata=creator:${meta.creator}`);
  argv.push(`--metadata=date:${meta.date}`);
  argv.push(`--metadata=source:${meta.source}`);
  argv.push(`--metadata=licenseurl:${meta.licenseurl}`);
  argv.push(`--metadata=description:${meta.description}`);
  if (meta.collection) argv.push(`--metadata=collection:${meta.collection}`);
  for (const subj of meta.subject) {
    argv.push(`--metadata=subject:${subj}`);
  }
  argv.push('--checksum', '--retries=3');
  return argv;
}

/**
 * Run Factory 6 end-to-end:
 *   - Builds `civgraph-*` identifiers and IA metadata
 *   - Checks `ScottMoore0` IA account for duplicates (blocking any duplicate upload)
 *   - Dry-run by default; emits `ia upload` command plan + `source-ledger.json` /
 *     `sources.json` link-out update payload + `batch.json` manifest.
 * @param {IaMirrorSpec} spec
 * @param {{ batchDir?: string, checkpointPath?: string, resume?: boolean, fetcher?: IaFetcher }} [options]
 */
export async function runIaMirrorFactory(spec, options = {}) {
  const dryRun = spec.dryRun !== false; // dry-run by default
  const ownerAccount = spec.ownerAccount ?? DEFAULT_OWNER_IA_ACCOUNT;

  /** @type {{ completedSourceIds?: string[] } | null} */
  const prior = options.resume ? loadCheckpoint(options.checkpointPath) : null;
  const completedSet = new Set(prior?.completedSourceIds ?? []);

  const metas = spec.items.map((item) => buildIaMetadata(item));
  const dupCheck = await checkOwnerAccountDuplicates(metas, {
    ownerAccount,
    fetcher: options.fetcher,
  });

  /** @type {IaMirrorPlanEntry[]} */
  const planEntries = [];
  /** @type {Array<{ id: string, mirror: { provider: 'internet-archive', account: string, identifier: string, detailsUrl: string, downloadUrls: string[], status: 'already-mirrored' | 'planned-dry-run' | 'queued-upload' }, sourceUrl: string, licenceUrl: string }>} */
  const sourceLedgerUpdates = [];
  let duplicateCount = 0;
  let plannedUploadCount = 0;

  for (let i = 0; i < spec.items.length; i += 1) {
    const item = /** @type {IaMirrorItemSpec} */ (spec.items[i]);
    const meta = /** @type {IaMetadata} */ (metas[i]);
    const dup = dupCheck.duplicatesByIdentifier.get(meta.identifier);
    const effectiveId = dup ? dup.existingIdentifier : meta.identifier;
    const detailsUrl = `https://archive.org/details/${effectiveId}`;
    const downloadUrls = item.localFiles.map((f) => `https://archive.org/download/${effectiveId}/${encodeURIComponent(path.basename(f))}`);

    /** @type {MirrorAction} */
    let action = 'plan-upload';
    /** @type {string | null} */
    let duplicateReason = null;
    /** @type {string[] | null} */
    let iaUploadArgv = null;

    if (dup) {
      action = 'skip-duplicate';
      duplicateReason = dup.reason;
      duplicateCount += 1;
    } else {
      plannedUploadCount += 1;
      iaUploadArgv = buildIaUploadArgv(meta, item.localFiles);
    }

    planEntries.push({
      sourceId: item.sourceId,
      identifier: effectiveId,
      action,
      duplicateReason,
      detailsUrl,
      downloadUrls,
      metadata: meta,
      iaUploadArgv,
    });

    sourceLedgerUpdates.push({
      id: item.sourceId,
      mirror: {
        provider: 'internet-archive',
        account: ownerAccount,
        identifier: effectiveId,
        detailsUrl,
        downloadUrls,
        status: dup ? 'already-mirrored' : (dryRun ? 'planned-dry-run' : 'queued-upload'),
      },
      sourceUrl: item.source,
      licenceUrl: item.licenseurl,
    });

    completedSet.add(item.sourceId);
  }

  saveCheckpoint(options.checkpointPath, {
    factory: 'ia-mirror',
    batchId: spec.batchId,
    ownerAccount,
    completedSourceIds: [...completedSet],
    updatedAt: new Date().toISOString(),
  });

  const uploadPlanPayload = {
    schemaVersion: 1,
    batchId: spec.batchId,
    dryRun,
    ownerAccount,
    accountQueryUrl: dupCheck.queryUrl,
    existingOwnerItemsChecked: dupCheck.existingCount,
    summary: {
      totalItems: planEntries.length,
      plannedUploads: plannedUploadCount,
      skippedDuplicates: duplicateCount,
    },
    entries: planEntries,
  };

  const sourceLedgerPatchPayload = {
    schemaVersion: 1,
    batchId: spec.batchId,
    dryRun,
    updates: sourceLedgerUpdates,
  };

  /** @type {import('./common.mjs').StagedFileSpec[]} */
  const stagedFiles = [
    {
      batchRelPath: `staged/${spec.output.uploadPlanRepoPath}`,
      repoRelPath: spec.output.uploadPlanRepoPath,
      content: `${JSON.stringify(uploadPlanPayload, null, 2)}\n`,
    },
    {
      batchRelPath: `staged/${spec.output.sourceLedgerPatchRepoPath}`,
      repoRelPath: spec.output.sourceLedgerPatchRepoPath,
      content: `${JSON.stringify(sourceLedgerPatchPayload, null, 2)}\n`,
    },
  ];

  const manifest = buildBatchManifest({
    id: spec.batchId,
    title: spec.title,
    date: isoDate(spec.date),
    summary: `Internet Archive mirror plan (${dryRun ? 'dry-run' : 'ready'}): ${plannedUploadCount} upload(s) planned, ${duplicateCount} duplicate(s) blocked against ${ownerAccount}.`,
    preparedBy: spec.preparedBy ?? 'factory:ia-mirror',
    kinds: ['sources'],
    sources: spec.sources,
    personalData: spec.personalData ?? { contains: false, handling: 'none' },
    stagedFiles,
    operationId: 'stage-ia-mirror-plan',
    operationNote: `IA mirror upload plan and source-ledger link-out patch (owner account ${ownerAccount})`,
    notes: [
      `Checked ${dupCheck.existingCount} existing item(s) under ${ownerAccount} before planning uploads.`,
      dryRun ? 'Dry-run mode active: no uploads were executed.' : 'Upload commands generated for explicit owner-approved execution.',
    ],
  });

  const schemaErrors = validateManifestSchema(manifest);
  const written = options.batchDir
    ? writeBatchDirectory(options.batchDir, manifest, stagedFiles)
    : null;

  return {
    ok: schemaErrors.length === 0,
    dryRun,
    ownerAccount,
    queryUrl: dupCheck.queryUrl,
    existingOwnerItemsChecked: dupCheck.existingCount,
    plannedUploadCount,
    duplicateCount,
    entries: planEntries,
    uploadPlanPayload,
    sourceLedgerPatchPayload,
    manifest,
    schemaErrors,
    written,
  };
}
