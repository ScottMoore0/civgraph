// @ts-check
/**
 * Shared pure utilities for the Civgraph intake extraction factories.
 *
 * Every factory produces a `scripts/intake/batch.schema.json`-compliant `batch.json`
 * manifest with SHA-256 checksums, source provenance, personal-data declarations,
 * and resumable JSON checkpoint support.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { SCHEMA_PATH } from '../batch.mjs';
import { validateAgainstSchema } from '../schema.mjs';

/**
 * @typedef {'OGL' | 'CC-BY' | 'CC-BY-SA' | 'public-domain' | 'facts-with-citation' | 'linked-only' | 'owner-permission'} SourceRights
 * @typedef {'none' | 'names-only' | 'addresses-to-census-unit' | 'private-not-published'} PersonalDataHandling
 * @typedef {'maps' | 'elections' | 'persons' | 'parties' | 'sources' | 'catalogue' | 'census' | 'votes' | 'interests' | 'contribution' | 'research-only'} BatchKind
 *
 * @typedef {object} BatchSource
 * @property {string} id
 * @property {string} title
 * @property {string} [publisher]
 * @property {string} [url]
 * @property {string} [licence]
 * @property {SourceRights} [rights]
 * @property {string} [citation]
 * @property {string} [accessed]
 * @property {string} [note]
 *
 * @typedef {object} PersonalDataDecl
 * @property {boolean} contains
 * @property {PersonalDataHandling} [handling]
 * @property {string} [note]
 *
 * @typedef {object} StagedFileSpec
 * @property {string} batchRelPath  relative path inside the batch folder (forward slashes)
 * @property {string} repoRelPath   relative target path in the repository (forward slashes)
 * @property {string} content       UTF-8 file content to stage
 *
 * @typedef {object} CopyFileEntry
 * @property {string} from
 * @property {string} to
 * @property {string} sha256
 *
 * @typedef {object} BuildManifestInput
 * @property {string} id
 * @property {string} title
 * @property {string} [date]
 * @property {string} [summary]
 * @property {string} [preparedBy]
 * @property {BatchKind[]} [kinds]
 * @property {BatchSource[]} sources
 * @property {PersonalDataDecl} personalData
 * @property {StagedFileSpec[]} stagedFiles
 * @property {string} [operationId]
 * @property {string} [operationNote]
 * @property {'replace' | 'refuse'} [onConflict]
 * @property {string[]} [notes]
 * @property {string} [baseCommit]
 */

/** @param {string | Buffer} input @returns {string} */
export function sha256Hex(input) {
  return createHash('sha256').update(input).digest('hex');
}

/**
 * Convert arbitrary text into a schema-valid batch or operation id (`^[a-z0-9][a-z0-9-]*$`).
 * @param {string} raw
 * @param {string} [fallback]
 * @returns {string}
 */
export function slugifyId(raw, fallback = 'item') {
  const cleaned = String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

/**
 * Normalise a place or person name deterministically (diacritic-folded, lower-case, collapsed spaces).
 * @param {string | null | undefined} value
 * @returns {string}
 */
export function normalizeTextKey(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’'`]/g, "'")
    .replace(/\bSt\.?\s+/gi, 'Saint ')
    .replace(/&/g, ' and ')
    .replace(/[^a-zA-Z0-9\s']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Format an ISO YYYY-MM-DD date string.
 * @param {Date | string} [value]
 * @returns {string}
 */
export function isoDate(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = value instanceof Date ? value : new Date();
  return d.toISOString().slice(0, 10);
}

/**
 * Parse an English prose date (e.g. "5 January 1923" or "1923-01-05") to ISO YYYY-MM-DD without a month-name array.
 * @param {string | null | undefined} raw
 * @returns {string | null}
 */
export function parseDateToIso(raw) {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/(\d+)(?:st|nd|rd|th)\b/gi, '$1').replace(/,/g, '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = Date.parse(`${trimmed} UTC`);
  if (Number.isNaN(parsed)) return null;
  const dt = new Date(parsed);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString().slice(0, 10);
}

/**
 * Escape one CSV cell per RFC 4180.
 * @param {unknown} value
 * @returns {string}
 */
export function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

/**
 * Serialise headers and row objects into an RFC 4180 CSV string with trailing LF.
 * @param {readonly string[]} headers
 * @param {readonly Record<string, unknown>[]} rows
 * @returns {string}
 */
export function formatCsv(headers, rows) {
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => csvEscape(row[h])).join(','));
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Parse an RFC 4180 CSV string into `{ headers, rows }`.
 * @param {string} text
 * @returns {{ headers: string[], rows: Record<string, string>[] }}
 */
export function parseCsv(text) {
  const clean = text.replace(/^\uFEFF/, '');
  /** @type {string[][]} */
  const matrix = [];
  /** @type {string[]} */
  let currentRow = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(field);
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i += 1;
      currentRow.push(field);
      matrix.push(currentRow);
      currentRow = [];
      field = '';
    } else if (ch === '\n') {
      currentRow.push(field);
      matrix.push(currentRow);
      currentRow = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || currentRow.length > 0) {
    currentRow.push(field);
    matrix.push(currentRow);
  }
  const nonEmpty = matrix.filter((r) => r.some((cell) => cell.trim() !== ''));
  if (!nonEmpty.length) return { headers: [], rows: [] };
  const headers = (nonEmpty[0] ?? []).map((h) => h.trim());
  /** @type {Record<string, string>[]} */
  const rows = [];
  for (let r = 1; r < nonEmpty.length; r += 1) {
    const cells = nonEmpty[r] ?? [];
    /** @type {Record<string, string>} */
    const obj = {};
    for (let c = 0; c < headers.length; c += 1) {
      const h = headers[c];
      if (h !== undefined) obj[h] = cells[c] ?? '';
    }
    rows.push(obj);
  }
  return { headers, rows };
}

/**
 * Strip undefined properties from a plain object (keeps `exactOptionalPropertyTypes` and JSON clean).
 * @template {Record<string, unknown>} T
 * @param {T} obj
 * @returns {T}
 */
export function compactObject(obj) {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return /** @type {T} */ (out);
}

/**
 * Build an `intake.mjs validate`-compatible `batch.json` manifest with SHA-256 checksums.
 * @param {BuildManifestInput} input
 * @returns {Record<string, unknown>}
 */
export function buildBatchManifest(input) {
  if (!input.stagedFiles.length) {
    throw new Error('buildBatchManifest requires at least one staged file');
  }
  /** @type {CopyFileEntry[]} */
  const files = input.stagedFiles.map((f) => ({
    from: f.batchRelPath.replace(/\\/g, '/'),
    to: f.repoRelPath.replace(/\\/g, '/'),
    sha256: sha256Hex(f.content),
  }));

  const cleanedSources = input.sources.map((s) => compactObject({
    id: slugifyId(s.id, 'source'),
    title: s.title,
    publisher: s.publisher,
    url: s.url,
    licence: s.licence,
    rights: s.rights,
    citation: s.citation,
    accessed: s.accessed,
    note: s.note,
  }));

  const personalData = compactObject({
    contains: Boolean(input.personalData.contains),
    handling: input.personalData.handling ?? (input.personalData.contains ? 'names-only' : 'none'),
    note: input.personalData.note,
  });

  const op = compactObject({
    id: slugifyId(input.operationId ?? 'stage-extracted', 'stage-extracted'),
    type: 'copy-files',
    note: input.operationNote,
    sources: cleanedSources.map((s) => /** @type {string} */ (s['id'])),
    onConflict: input.onConflict ?? 'replace',
    files,
  });

  const manifest = compactObject({
    schemaVersion: 1,
    id: slugifyId(input.id, 'factory-batch'),
    title: input.title,
    date: isoDate(input.date),
    status: 'draft',
    summary: input.summary,
    preparedBy: input.preparedBy ?? 'extraction-factory',
    kinds: input.kinds && input.kinds.length ? input.kinds : undefined,
    repo: input.baseCommit ? { baseCommit: input.baseCommit } : undefined,
    sources: cleanedSources,
    personalData,
    operations: [op],
    notes: input.notes && input.notes.length ? input.notes : undefined,
  });

  return manifest;
}

/**
 * Validate a generated batch manifest against `scripts/intake/batch.schema.json`.
 * @param {unknown} manifest
 * @returns {string[]}
 */
export function validateManifestSchema(manifest) {
  const schema = /** @type {import('../schema.mjs').Schema} */ (JSON.parse(readFileSync(SCHEMA_PATH, 'utf8')));
  return validateAgainstSchema(manifest, schema);
}

/**
 * Write staged files and `batch.json` into a batch directory.
 * @param {string} batchDir
 * @param {Record<string, unknown>} manifest
 * @param {readonly StagedFileSpec[]} stagedFiles
 * @returns {{ batchDir: string, manifestPath: string, writtenFiles: string[] }}
 */
export function writeBatchDirectory(batchDir, manifest, stagedFiles) {
  const absDir = path.resolve(batchDir);
  mkdirSync(absDir, { recursive: true });
  /** @type {string[]} */
  const writtenFiles = [];
  for (const file of stagedFiles) {
    const dest = path.resolve(absDir, file.batchRelPath);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, file.content, 'utf8');
    writtenFiles.push(dest);
  }
  const manifestPath = path.join(absDir, 'batch.json');
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { batchDir: absDir, manifestPath, writtenFiles };
}

/**
 * Load a resumable JSON checkpoint if present, otherwise return null.
 * @template T
 * @param {string | undefined} checkpointPath
 * @returns {T | null}
 */
export function loadCheckpoint(checkpointPath) {
  if (!checkpointPath || !existsSync(checkpointPath)) return null;
  try {
    return /** @type {T} */ (JSON.parse(readFileSync(checkpointPath, 'utf8')));
  } catch {
    return null;
  }
}

/**
 * Atomically persist a JSON checkpoint file.
 * @param {string | undefined} checkpointPath
 * @param {unknown} state
 * @returns {void}
 */
export function saveCheckpoint(checkpointPath, state) {
  if (!checkpointPath) return;
  const abs = path.resolve(checkpointPath);
  mkdirSync(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  renameSync(tmp, abs);
}
