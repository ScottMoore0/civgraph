// @ts-check
/**
 * Factory 2 — Hybrid Printed Table & Directory Factory.
 *
 * Standardizes the two-stage historical book extraction workflow (Almanacks, Thom's,
 * Census county books, Parliamentary Papers):
 *   - Stage 1 (`planPages`): turns PDF page ranges into resumable per-page work items
 *     with high-DPI crop metadata and checkpoint state.
 *   - Stage 2 (`validatePrintedRows` + `validateCrossFoot`): strict JSON-schema check
 *     plus deterministic arithmetic cross-footing (row totals, column totals, printed
 *     acreage/population totals), automatically routing any mismatch into
 *     `review-queue.json` with exact `{ book, edition, page, column }` pointers.
 *   - Emits a clean `intake.mjs validate`-compatible `batch.json` manifest with SHA-256
 *     checksums and provenance rows carrying `{ book, edition, page, column }`.
 */
import {
  buildBatchManifest,
  isoDate,
  loadCheckpoint,
  saveCheckpoint,
  validateManifestSchema,
  writeBatchDirectory,
} from './common.mjs';

/**
 * @typedef {'pending' | 'extracted' | 'verified' | 'flagged'} PageJobStatus
 *
 * @typedef {object} CropBox
 * @property {number} x
 * @property {number} y
 * @property {number} width
 * @property {number} height
 *
 * @typedef {object} PageRangeSpec
 * @property {number} start
 * @property {number} end
 * @property {string} [section]
 * @property {number} [columns]
 * @property {number} [dpi]
 * @property {CropBox} [cropBox]
 *
 * @typedef {object} PageWorkItem
 * @property {string} itemId
 * @property {string} book
 * @property {string} edition
 * @property {number} page
 * @property {string} section
 * @property {number} columns
 * @property {number} dpi
 * @property {CropBox} cropBox
 * @property {PageJobStatus} status
 *
 * @typedef {object} PrintedRowProvenance
 * @property {string} book
 * @property {string} edition
 * @property {number} page
 * @property {number} column
 *
 * @typedef {object} PrintedRow
 * @property {string} [rowId]
 * @property {Record<string, string | number | null>} values
 * @property {PrintedRowProvenance} provenance
 *
 * @typedef {object} PrintedColumnSchema
 * @property {'string' | 'number' | 'integer'} type
 * @property {boolean} [required]
 * @property {number} [min]
 * @property {number} [max]
 *
 * @typedef {object} RowSumRule
 * @property {string[]} parts
 * @property {string} total
 * @property {number} [tolerance]
 * @property {string} [label]
 *
 * @typedef {object} ColumnTotalRule
 * @property {string} column
 * @property {number} printedTotal
 * @property {number} [tolerance]
 * @property {string} [label]
 * @property {number} [page]
 * @property {number} [columnIndex]
 *
 * @typedef {object} ReviewQueueEntry
 * @property {'schema-error' | 'row-cross-foot' | 'column-cross-foot'} checkType
 * @property {string} book
 * @property {string} edition
 * @property {number} page
 * @property {number} column
 * @property {number | null} rowIndex
 * @property {string | null} rowId
 * @property {string} field
 * @property {string | number | null} expected
 * @property {string | number | null} actual
 * @property {number | null} diff
 * @property {string} reason
 *
 * @typedef {object} PrintedTablesCheckpoint
 * @property {string} bookId
 * @property {string} edition
 * @property {Record<string, PageJobStatus>} pageStatuses
 * @property {string} updatedAt
 *
 * @typedef {object} PrintedTablesSpec
 * @property {string} batchId
 * @property {string} title
 * @property {string} [date]
 * @property {string} bookId
 * @property {string} bookTitle
 * @property {string} edition
 * @property {string} [pdfPath]
 * @property {number} [defaultDpi]
 * @property {PageRangeSpec[]} pageRanges
 * @property {Record<string, PrintedColumnSchema>} rowSchema
 * @property {PrintedRow[]} extractedRows
 * @property {RowSumRule[]} [rowSumRules]
 * @property {ColumnTotalRule[]} [columnTotalRules]
 * @property {Record<string, number>} [figureSources]
 * @property {import('./common.mjs').BatchSource} source
 * @property {import('./common.mjs').PersonalDataDecl} [personalData]
 * @property {{ verifiedRepoPath: string, reviewQueueRepoPath?: string }} output
 * @property {string} [preparedBy]
 */

/** @type {CropBox} */
const DEFAULT_CROP = Object.freeze({ x: 0, y: 0, width: 1, height: 1 });

/**
 * Stage 1: Turn PDF page ranges into resumable per-page work items with high-DPI crop metadata.
 * @param {{ bookId: string, edition: string, pageRanges: PageRangeSpec[], defaultDpi?: number | undefined }} spec
 * @param {PrintedTablesCheckpoint | null} [checkpoint]
 * @returns {{ items: PageWorkItem[], pendingCount: number, resumedCount: number }}
 */
export function planPages(spec, checkpoint = null) {
  const defaultDpi = spec.defaultDpi ?? 300;
  const savedStatuses = checkpoint?.pageStatuses ?? {};
  /** @type {PageWorkItem[]} */
  const items = [];
  let pendingCount = 0;
  let resumedCount = 0;

  for (const range of spec.pageRanges) {
    if (!Number.isInteger(range.start) || !Number.isInteger(range.end) || range.end < range.start) {
      throw new Error(`Invalid page range ${range.start}-${range.end}`);
    }
    for (let page = range.start; page <= range.end; page += 1) {
      const itemId = `${spec.bookId}:${spec.edition}:p${page}`;
      /** @type {PageJobStatus} */
      const status = savedStatuses[itemId] ?? 'pending';
      if (status === 'pending') pendingCount += 1;
      else resumedCount += 1;
      items.push({
        itemId,
        book: spec.bookId,
        edition: spec.edition,
        page,
        section: range.section ?? 'main',
        columns: range.columns ?? 1,
        dpi: range.dpi ?? defaultDpi,
        cropBox: range.cropBox ?? { ...DEFAULT_CROP },
        status,
      });
    }
  }
  return { items, pendingCount, resumedCount };
}

/**
 * Stage 2a: Validate extracted rows against the strict row schema and provenance requirements.
 * @param {readonly PrintedRow[]} rows
 * @param {Record<string, PrintedColumnSchema>} rowSchema
 * @returns {{ validRows: PrintedRow[], issues: ReviewQueueEntry[] }}
 */
export function validatePrintedRows(rows, rowSchema) {
  /** @type {PrintedRow[]} */
  const validRows = [];
  /** @type {ReviewQueueEntry[]} */
  const issues = [];

  rows.forEach((row, index) => {
    /** @type {ReviewQueueEntry[]} */
    const rowIssues = [];
    const prov = row.provenance;
    const rowId = row.rowId ?? `row-${index + 1}`;

    if (!prov || !prov.book || !prov.edition || !Number.isInteger(prov.page) || !Number.isInteger(prov.column)) {
      rowIssues.push({
        checkType: 'schema-error',
        book: prov?.book ?? 'unknown',
        edition: prov?.edition ?? 'unknown',
        page: prov?.page ?? -1,
        column: prov?.column ?? -1,
        rowIndex: index,
        rowId,
        field: 'provenance',
        expected: '{ book, edition, page, column }',
        actual: JSON.stringify(prov ?? null),
        diff: null,
        reason: 'Missing or invalid provenance coordinates',
      });
    }

    for (const [col, def] of Object.entries(rowSchema)) {
      const val = row.values[col];
      if (val === undefined || val === null || val === '') {
        if (def.required) {
          rowIssues.push({
            checkType: 'schema-error',
            book: prov?.book ?? 'unknown',
            edition: prov?.edition ?? 'unknown',
            page: prov?.page ?? -1,
            column: prov?.column ?? -1,
            rowIndex: index,
            rowId,
            field: col,
            expected: `required ${def.type}`,
            actual: null,
            diff: null,
            reason: `Missing required column "${col}"`,
          });
        }
        continue;
      }

      if (def.type === 'number' || def.type === 'integer') {
        const num = typeof val === 'number' ? val : Number(String(val).replace(/,/g, ''));
        if (!Number.isFinite(num) || (def.type === 'integer' && !Number.isInteger(num))) {
          rowIssues.push({
            checkType: 'schema-error',
            book: prov?.book ?? 'unknown',
            edition: prov?.edition ?? 'unknown',
            page: prov?.page ?? -1,
            column: prov?.column ?? -1,
            rowIndex: index,
            rowId,
            field: col,
            expected: def.type,
            actual: String(val),
            diff: null,
            reason: `Value for "${col}" is not a valid ${def.type}`,
          });
          continue;
        }
        if (def.min !== undefined && num < def.min) {
          rowIssues.push({
            checkType: 'schema-error',
            book: prov?.book ?? 'unknown',
            edition: prov?.edition ?? 'unknown',
            page: prov?.page ?? -1,
            column: prov?.column ?? -1,
            rowIndex: index,
            rowId,
            field: col,
            expected: `>= ${def.min}`,
            actual: num,
            diff: def.min - num,
            reason: `Value for "${col}" is below minimum ${def.min}`,
          });
        }
        if (def.max !== undefined && num > def.max) {
          rowIssues.push({
            checkType: 'schema-error',
            book: prov?.book ?? 'unknown',
            edition: prov?.edition ?? 'unknown',
            page: prov?.page ?? -1,
            column: prov?.column ?? -1,
            rowIndex: index,
            rowId,
            field: col,
            expected: `<= ${def.max}`,
            actual: num,
            diff: num - def.max,
            reason: `Value for "${col}" exceeds maximum ${def.max}`,
          });
        }
      }
    }

    if (rowIssues.length > 0) issues.push(...rowIssues);
    else validRows.push(row);
  });

  return { validRows, issues };
}

/**
 * Stage 2b: Deterministic arithmetic cross-footing for printed tables.
 * Checks row totals and column totals against printed figures, routing every mismatch
 * into `reviewQueue` with exact `{ book, edition, page, column }` pointers.
 * @param {readonly PrintedRow[]} rows
 * @param {{ book: string, edition: string, rowSumRules?: readonly RowSumRule[] | undefined, columnTotalRules?: readonly ColumnTotalRule[] | undefined }} rules
 * @returns {{ passedRows: PrintedRow[], failedRows: PrintedRow[], reviewQueue: ReviewQueueEntry[], columnSummaries: Array<{ column: string, computed: number, printed: number, diff: number, ok: boolean }> }}
 */
export function validateCrossFoot(rows, rules) {
  /** @type {ReviewQueueEntry[]} */
  const reviewQueue = [];
  /** @type {Set<number>} */
  const failedIndices = new Set();

  // Row-level cross-footing
  for (let i = 0; i < rows.length; i += 1) {
    const row = /** @type {PrintedRow} */ (rows[i]);
    const rowId = row.rowId ?? `row-${i + 1}`;
    for (const rule of rules.rowSumRules ?? []) {
      const totalVal = Number(row.values[rule.total]);
      const partNums = rule.parts.map((p) => Number(row.values[p]));
      if (!Number.isFinite(totalVal) || partNums.some((n) => !Number.isFinite(n))) continue;
      const sum = partNums.reduce((acc, n) => acc + n, 0);
      const tol = rule.tolerance ?? 0;
      const diff = Math.abs(sum - totalVal);
      if (diff > tol) {
        failedIndices.add(i);
        reviewQueue.push({
          checkType: 'row-cross-foot',
          book: row.provenance.book,
          edition: row.provenance.edition,
          page: row.provenance.page,
          column: row.provenance.column,
          rowIndex: i,
          rowId,
          field: rule.total,
          expected: totalVal,
          actual: sum,
          diff,
          reason: `Row cross-foot mismatch (${rule.label ?? `${rule.parts.join(' + ')} == ${rule.total}`}): sum=${sum} vs printed=${totalVal}`,
        });
      }
    }
  }

  // Column-level printed totals cross-footing (acreage, population, etc.)
  /** @type {Array<{ column: string, computed: number, printed: number, diff: number, ok: boolean }>} */
  const columnSummaries = [];
  for (const colRule of rules.columnTotalRules ?? []) {
    let computed = 0;
    for (const row of rows) {
      const val = Number(row.values[colRule.column]);
      if (Number.isFinite(val)) computed += val;
    }
    const tol = colRule.tolerance ?? 0;
    const diff = Math.abs(computed - colRule.printedTotal);
    const ok = diff <= tol;
    columnSummaries.push({
      column: colRule.column,
      computed,
      printed: colRule.printedTotal,
      diff,
      ok,
    });
    if (!ok) {
      const lastPage = colRule.page ?? rows.at(-1)?.provenance.page ?? 1;
      const colIndex = colRule.columnIndex ?? rows.at(-1)?.provenance.column ?? 1;
      reviewQueue.push({
        checkType: 'column-cross-foot',
        book: rules.book,
        edition: rules.edition,
        page: lastPage,
        column: colIndex,
        rowIndex: null,
        rowId: null,
        field: colRule.column,
        expected: colRule.printedTotal,
        actual: computed,
        diff,
        reason: `Column total mismatch (${colRule.label ?? colRule.column}): sum=${computed} vs printed=${colRule.printedTotal}`,
      });
    }
  }

  /** @type {PrintedRow[]} */
  const passedRows = [];
  /** @type {PrintedRow[]} */
  const failedRows = [];
  rows.forEach((row, idx) => {
    if (failedIndices.has(idx)) failedRows.push(row);
    else passedRows.push(row);
  });

  return { passedRows, failedRows, reviewQueue, columnSummaries };
}

/**
 * Run Factory 2 end-to-end: plan pages, validate schema, run arithmetic cross-footing,
 * isolate mismatches into `review-queue.json`, persist checkpoint, and emit `batch.json`.
 * @param {PrintedTablesSpec} spec
 * @param {{ batchDir?: string, checkpointPath?: string, resume?: boolean }} [options]
 */
export function runPrintedTablesFactory(spec, options = {}) {
  const priorCheckpoint = options.resume
    ? loadCheckpoint(options.checkpointPath)
    : null;
  const plan = planPages(
    {
      bookId: spec.bookId,
      edition: spec.edition,
      pageRanges: spec.pageRanges,
      defaultDpi: spec.defaultDpi,
    },
    /** @type {PrintedTablesCheckpoint | null} */ (priorCheckpoint),
  );

  const schemaCheck = validatePrintedRows(spec.extractedRows, spec.rowSchema);
  const crossFoot = validateCrossFoot(schemaCheck.validRows, {
    book: spec.bookId,
    edition: spec.edition,
    rowSumRules: spec.rowSumRules,
    columnTotalRules: spec.columnTotalRules,
  });

  const reviewQueue = [...schemaCheck.issues, ...crossFoot.reviewQueue];

  // Update per-page checkpoint statuses
  /** @type {Record<string, PageJobStatus>} */
  const pageStatuses = {};
  const flaggedPages = new Set(reviewQueue.map((item) => item.page));
  const seenPages = new Set(spec.extractedRows.map((r) => r.provenance?.page).filter((p) => Number.isInteger(p)));

  for (const item of plan.items) {
    if (flaggedPages.has(item.page)) {
      item.status = 'flagged';
    } else if (seenPages.has(item.page)) {
      item.status = 'verified';
    }
    pageStatuses[item.itemId] = item.status;
  }

  saveCheckpoint(options.checkpointPath, /** @type {PrintedTablesCheckpoint} */ ({
    bookId: spec.bookId,
    edition: spec.edition,
    pageStatuses,
    updatedAt: new Date().toISOString(),
  }));

  const verifiedPayload = {
    schemaVersion: 1,
    book: spec.bookId,
    bookTitle: spec.bookTitle,
    edition: spec.edition,
    source: {
      title: spec.source.title,
      publisher: spec.source.publisher,
      url: spec.source.url,
      licence: spec.source.licence,
    },
    ...(spec.figureSources ? { figureSources: spec.figureSources } : {}),
    rows: crossFoot.passedRows.map((r) => ({
      rowId: r.rowId ?? null,
      ...r.values,
      provenance: {
        book: r.provenance.book,
        edition: r.provenance.edition,
        page: r.provenance.page,
        column: r.provenance.column,
      },
    })),
    crossFootSummary: {
      inputRows: spec.extractedRows.length,
      verifiedRows: crossFoot.passedRows.length,
      flaggedIssues: reviewQueue.length,
      columnSummaries: crossFoot.columnSummaries,
    },
  };

  const reviewQueuePayload = {
    schemaVersion: 1,
    book: spec.bookId,
    edition: spec.edition,
    issueCount: reviewQueue.length,
    issues: reviewQueue,
  };

  const verifiedJson = `${JSON.stringify(verifiedPayload, null, 2)}\n`;
  const reviewQueueJson = `${JSON.stringify(reviewQueuePayload, null, 2)}\n`;

  /** @type {import('./common.mjs').StagedFileSpec[]} */
  const stagedFiles = [
    {
      batchRelPath: `staged/${spec.output.verifiedRepoPath}`,
      repoRelPath: spec.output.verifiedRepoPath,
      content: verifiedJson,
    },
  ];
  if (spec.output.reviewQueueRepoPath) {
    stagedFiles.push({
      batchRelPath: `staged/${spec.output.reviewQueueRepoPath}`,
      repoRelPath: spec.output.reviewQueueRepoPath,
      content: reviewQueueJson,
    });
  }

  const manifest = buildBatchManifest({
    id: spec.batchId,
    title: spec.title,
    date: isoDate(spec.date),
    summary: `Printed-table extract from ${spec.bookTitle} (${spec.edition}): ${crossFoot.passedRows.length} verified row(s), ${reviewQueue.length} item(s) routed to review queue.`,
    preparedBy: spec.preparedBy ?? 'factory:printed-tables',
    kinds: ['sources', 'census'],
    sources: [spec.source],
    personalData: spec.personalData ?? { contains: false, handling: 'none' },
    stagedFiles,
    operationId: 'stage-printed-tables',
    operationNote: `Verified rows from ${spec.bookId} (${spec.edition})`,
    ...(reviewQueue.length
      ? { notes: [`${reviewQueue.length} arithmetic or schema mismatch(es) isolated in review-queue.json and excluded from verified rows.`] }
      : {}),
  });

  const schemaErrors = validateManifestSchema(manifest);

  const written = options.batchDir
    ? writeBatchDirectory(options.batchDir, manifest, [
      ...stagedFiles,
      ...(spec.output.reviewQueueRepoPath ? [] : [{
        batchRelPath: 'review-queue.json',
        repoRelPath: '',
        content: reviewQueueJson,
      }]),
    ].filter((f) => f.batchRelPath))
    : null;

  return {
    ok: schemaErrors.length === 0 && reviewQueue.length === 0,
    hasReviewItems: reviewQueue.length > 0,
    plan,
    verifiedPayload,
    reviewQueue,
    reviewQueuePayload,
    columnSummaries: crossFoot.columnSummaries,
    manifest,
    schemaErrors,
    written,
  };
}
