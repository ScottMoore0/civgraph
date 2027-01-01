// @ts-check
/**
 * Factory 4 — Deterministic Cartographic Townland-Dissolve + QA Factory.
 *
 * Standardizes the cartographic dissolve + QA workflow proven on NI Petty Sessions
 * and 1849-50 Proposed PLUs:
 *   1. Schedule-to-townland deterministic matcher (normalised county + parish + townland
 *      matching, explicit dual-claim & collision isolation — never silent guessing).
 *   2. Acreage cross-check evaluator (dissolved vs printed area error %, flagging units
 *      over configurable ±2% warn / ±5% fail thresholds).
 *   3. Automated `Submission - Civgraph` Markdown/email generator for Phelim Birch
 *      enforcing all Rule #51 Google Doc gate fields (title, dates, licence, primary
 *      statutory sources, tracing disclosure `"0% AI tracing"` or exact traced segments,
 *      coverage %, known gaps).
 *   4. Valid `intake.mjs validate`-compatible `batch.json` manifest with SHA-256 checksums.
 */
import {
  buildBatchManifest,
  isoDate,
  loadCheckpoint,
  normalizeTextKey,
  saveCheckpoint,
  validateManifestSchema,
  writeBatchDirectory,
} from './common.mjs';

/**
 * @typedef {'pass' | 'warn' | 'fail' | 'missing-printed'} AcreageQaStatus
 *
 * @typedef {object} ScheduleTownlandRow
 * @property {string} unitId
 * @property {string} unitName
 * @property {string} county
 * @property {string} [parish]
 * @property {string} townland
 * @property {string} [sourceRef]
 *
 * @typedef {object} ReferenceTownland
 * @property {string} id
 * @property {string} county
 * @property {string} parish
 * @property {string} townland
 * @property {number} [acres]
 *
 * @typedef {object} MatchedTownlandAssignment
 * @property {string} unitId
 * @property {string} unitName
 * @property {string} townlandId
 * @property {string} county
 * @property {string} parish
 * @property {string} townland
 * @property {'county-parish-townland' | 'county-townland-unique'} matchBasis
 * @property {number | null} acres
 * @property {string | null} sourceRef
 *
 * @typedef {object} DualClaimConflict
 * @property {string} townlandId
 * @property {string} county
 * @property {string} parish
 * @property {string} townland
 * @property {Array<{ unitId: string, unitName: string, sourceRef: string | null }>} claimants
 *
 * @typedef {object} HomonymCollision
 * @property {string} unitId
 * @property {string} unitName
 * @property {string} county
 * @property {string | null} parish
 * @property {string} townland
 * @property {string[]} candidateTownlandIds
 * @property {string} reason
 *
 * @typedef {object} AcreageUnitInput
 * @property {string} unitId
 * @property {string} unitName
 * @property {number} dissolvedAcres
 * @property {number | null} [printedAcres]
 *
 * @typedef {object} AcreageQaRow
 * @property {string} unitId
 * @property {string} unitName
 * @property {number} dissolvedAcres
 * @property {number | null} printedAcres
 * @property {number | null} errorPct
 * @property {number | null} absErrorPct
 * @property {AcreageQaStatus} status
 *
 * @typedef {object} PhelimSubmissionSpec
 * @property {string} title
 * @property {string} dates
 * @property {string} licence
 * @property {string[]} primaryStatutorySources
 * @property {string} tracingDisclosure
 * @property {string[]} [tracedSegments]
 * @property {number} coveragePct
 * @property {string[]} knownGaps
 * @property {string} [notes]
 * @property {{ matchedCount: number, totalScheduleRows: number, dualClaimCount: number, collisionCount: number, unmatchedCount: number, acreagePassCount: number, acreageWarnCount: number, acreageFailCount: number }} [qaSummary]
 *
 * @typedef {object} CartographicDissolveSpec
 * @property {string} batchId
 * @property {string} title
 * @property {string} [date]
 * @property {ScheduleTownlandRow[]} scheduleRows
 * @property {ReferenceTownland[]} referenceTownlands
 * @property {Record<string, string>} [nameAliases]
 * @property {AcreageUnitInput[]} [acreageUnits]
 * @property {number} [warnThresholdPct]
 * @property {number} [failThresholdPct]
 * @property {PhelimSubmissionSpec} submission
 * @property {import('./common.mjs').BatchSource[]} sources
 * @property {import('./common.mjs').PersonalDataDecl} [personalData]
 * @property {{ dissolvePlanRepoPath: string, qaReportRepoPath: string, submissionRepoPath: string }} output
 * @property {string} [preparedBy]
 */

/**
 * Normalise a townland/parish/county name with optional alias substitution.
 * @param {string | undefined} raw
 * @param {Record<string, string> | undefined} aliases
 * @returns {string}
 */
function canonicalPart(raw, aliases) {
  const norm = normalizeTextKey(raw);
  if (!norm) return '';
  if (aliases && aliases[norm]) return normalizeTextKey(aliases[norm]);
  return norm;
}

/**
 * Deterministically match schedule rows to reference townland polygons.
 * Never silently guesses: homonym collisions and multi-unit dual claims are
 * isolated into dedicated arrays and excluded from `matched`.
 * @param {readonly ScheduleTownlandRow[]} scheduleRows
 * @param {readonly ReferenceTownland[]} referenceTownlands
 * @param {{ aliases?: Record<string, string> | undefined }} [options]
 */
export function matchScheduleToTownlands(scheduleRows, referenceTownlands, options = {}) {
  const aliases = options.aliases;
  /** @type {Map<string, ReferenceTownland[]>} */
  const byCpt = new Map();
  /** @type {Map<string, ReferenceTownland[]>} */
  const byCt = new Map();

  for (const ref of referenceTownlands) {
    const c = canonicalPart(ref.county, aliases);
    const p = canonicalPart(ref.parish, aliases);
    const t = canonicalPart(ref.townland, aliases);
    const cptKey = `${c}|${p}|${t}`;
    const ctKey = `${c}|${t}`;
    const cptList = byCpt.get(cptKey) ?? [];
    cptList.push(ref);
    byCpt.set(cptKey, cptList);

    const ctList = byCt.get(ctKey) ?? [];
    ctList.push(ref);
    byCt.set(ctKey, ctList);
  }

  /** @type {MatchedTownlandAssignment[]} */
  const tentative = [];
  /** @type {HomonymCollision[]} */
  const collisions = [];
  /** @type {ScheduleTownlandRow[]} */
  const unmatched = [];

  for (const row of scheduleRows) {
    const c = canonicalPart(row.county, aliases);
    const p = canonicalPart(row.parish, aliases);
    const t = canonicalPart(row.townland, aliases);

    if (p) {
      const exact = byCpt.get(`${c}|${p}|${t}`) ?? [];
      if (exact.length === 1) {
        const hit = /** @type {ReferenceTownland} */ (exact[0]);
        tentative.push({
          unitId: row.unitId,
          unitName: row.unitName,
          townlandId: hit.id,
          county: hit.county,
          parish: hit.parish,
          townland: hit.townland,
          matchBasis: 'county-parish-townland',
          acres: hit.acres ?? null,
          sourceRef: row.sourceRef ?? null,
        });
        continue;
      }
      if (exact.length > 1) {
        collisions.push({
          unitId: row.unitId,
          unitName: row.unitName,
          county: row.county,
          parish: row.parish ?? null,
          townland: row.townland,
          candidateTownlandIds: exact.map((e) => e.id),
          reason: `Ambiguous (county, parish, townland) match: ${exact.length} polygons share normalized key`,
        });
        continue;
      }
    }

    // Fallback: (county, townland) ONLY when uniquely unambiguous within that county AND parish was not given.
    if (!p) {
      const ctHits = byCt.get(`${c}|${t}`) ?? [];
      if (ctHits.length === 1) {
        const hit = /** @type {ReferenceTownland} */ (ctHits[0]);
        tentative.push({
          unitId: row.unitId,
          unitName: row.unitName,
          townlandId: hit.id,
          county: hit.county,
          parish: hit.parish,
          townland: hit.townland,
          matchBasis: 'county-townland-unique',
          acres: hit.acres ?? null,
          sourceRef: row.sourceRef ?? null,
        });
        continue;
      }
      if (ctHits.length > 1) {
        collisions.push({
          unitId: row.unitId,
          unitName: row.unitName,
          county: row.county,
          parish: null,
          townland: row.townland,
          candidateTownlandIds: ctHits.map((e) => e.id),
          reason: `Parish omitted and ${ctHits.length} townlands named "${row.townland}" exist in County ${row.county}; refusing to guess`,
        });
        continue;
      }
    }

    unmatched.push(row);
  }

  // Detect dual claims: same reference townland claimed by >1 distinct target unitId
  /** @type {Map<string, MatchedTownlandAssignment[]>} */
  const claimsByTownland = new Map();
  for (const m of tentative) {
    const list = claimsByTownland.get(m.townlandId) ?? [];
    list.push(m);
    claimsByTownland.set(m.townlandId, list);
  }

  /** @type {MatchedTownlandAssignment[]} */
  const matched = [];
  /** @type {DualClaimConflict[]} */
  const dualClaims = [];

  for (const [townlandId, claims] of claimsByTownland.entries()) {
    const distinctUnits = new Set(claims.map((c) => c.unitId));
    if (distinctUnits.size > 1) {
      const first = /** @type {MatchedTownlandAssignment} */ (claims[0]);
      dualClaims.push({
        townlandId,
        county: first.county,
        parish: first.parish,
        townland: first.townland,
        claimants: claims.map((c) => ({
          unitId: c.unitId,
          unitName: c.unitName,
          sourceRef: c.sourceRef,
        })),
      });
    } else {
      matched.push(/** @type {MatchedTownlandAssignment} */ (claims[0]));
    }
  }

  const coveragePct = scheduleRows.length > 0
    ? Math.round((matched.length / scheduleRows.length) * 10000) / 100
    : 0;

  return {
    matched,
    dualClaims,
    collisions,
    unmatched,
    summary: {
      totalScheduleRows: scheduleRows.length,
      matchedCount: matched.length,
      dualClaimCount: dualClaims.length,
      collisionCount: collisions.length,
      unmatchedCount: unmatched.length,
      coveragePct,
    },
  };
}

/**
 * Evaluate dissolved acreage vs printed acreage for each unit against configurable
 * ±2% (warn) and ±5% (fail) thresholds.
 * @param {readonly AcreageUnitInput[]} units
 * @param {{ warnThresholdPct?: number | undefined, failThresholdPct?: number | undefined }} [options]
 */
export function evaluateAcreageCrossCheck(units, options = {}) {
  const warnPct = options.warnThresholdPct ?? 2;
  const failPct = options.failThresholdPct ?? 5;

  /** @type {AcreageQaRow[]} */
  const rows = [];
  let passCount = 0;
  let warnCount = 0;
  let failCount = 0;
  let missingPrintedCount = 0;

  for (const u of units) {
    if (u.printedAcres === null || u.printedAcres === undefined || u.printedAcres <= 0) {
      missingPrintedCount += 1;
      rows.push({
        unitId: u.unitId,
        unitName: u.unitName,
        dissolvedAcres: u.dissolvedAcres,
        printedAcres: u.printedAcres ?? null,
        errorPct: null,
        absErrorPct: null,
        status: 'missing-printed',
      });
      continue;
    }

    const errorPct = Math.round(((u.dissolvedAcres - u.printedAcres) / u.printedAcres) * 10000) / 100;
    const absErrorPct = Math.abs(errorPct);
    /** @type {AcreageQaStatus} */
    let status = 'pass';
    if (absErrorPct > failPct) {
      status = 'fail';
      failCount += 1;
    } else if (absErrorPct > warnPct) {
      status = 'warn';
      warnCount += 1;
    } else {
      passCount += 1;
    }

    rows.push({
      unitId: u.unitId,
      unitName: u.unitName,
      dissolvedAcres: u.dissolvedAcres,
      printedAcres: u.printedAcres,
      errorPct,
      absErrorPct,
      status,
    });
  }

  return {
    thresholds: { warnThresholdPct: warnPct, failThresholdPct: failPct },
    rows,
    flagged: rows.filter((r) => r.status === 'warn' || r.status === 'fail'),
    summary: {
      totalUnits: units.length,
      passCount,
      warnCount,
      failCount,
      missingPrintedCount,
    },
  };
}

/**
 * Generate the standardized `Submission - Civgraph` Markdown/email document for Phelim Birch,
 * strictly enforcing Rule #51 Google Doc gate fields.
 * @param {PhelimSubmissionSpec} spec
 * @returns {{ ok: boolean, errors: string[], subject: string, markdown: string }}
 */
export function generatePhelimSubmission(spec) {
  /** @type {string[]} */
  const errors = [];
  if (!spec.title?.trim()) errors.push('Rule #51 gate: missing submission title');
  if (!spec.dates?.trim()) errors.push('Rule #51 gate: missing dates');
  if (!spec.licence?.trim()) errors.push('Rule #51 gate: missing licence');
  if (!Array.isArray(spec.primaryStatutorySources) || spec.primaryStatutorySources.length === 0) {
    errors.push('Rule #51 gate: at least one primary statutory source is required');
  }
  const disclosure = spec.tracingDisclosure?.trim() ?? '';
  const isZeroAi = /^0%\s*AI\s*tracing\b/i.test(disclosure);
  const hasTracedSegments = Array.isArray(spec.tracedSegments) && spec.tracedSegments.length > 0;
  if (!disclosure || (!isZeroAi && !hasTracedSegments)) {
    errors.push('Rule #51 gate: tracingDisclosure must state "0% AI tracing" or list exact tracedSegments');
  }
  if (typeof spec.coveragePct !== 'number' || !Number.isFinite(spec.coveragePct) || spec.coveragePct < 0 || spec.coveragePct > 100) {
    errors.push('Rule #51 gate: coveragePct must be a number between 0 and 100');
  }
  if (!Array.isArray(spec.knownGaps)) {
    errors.push('Rule #51 gate: knownGaps array is required (use [] if none)');
  }

  const subject = `Submission - Civgraph: ${spec.title}`;
  const sourcesLines = (spec.primaryStatutorySources ?? []).map((s) => `- ${s}`).join('\n');
  const tracedBlock = hasTracedSegments
    ? `\n\n### Exact Traced Segments\n${(spec.tracedSegments ?? []).map((s) => `- ${s}`).join('\n')}`
    : '';
  const gapsLines = (spec.knownGaps ?? []).length > 0
    ? spec.knownGaps.map((g) => `- ${g}`).join('\n')
    : '- None identified.';

  const qaBlock = spec.qaSummary
    ? [
      '',
      '## Deterministic Dissolve & Acreage QA Summary',
      `- Schedule match: ${spec.qaSummary.matchedCount}/${spec.qaSummary.totalScheduleRows} townlands matched deterministically`,
      `- Dual-claim conflicts isolated: ${spec.qaSummary.dualClaimCount}`,
      `- Homonym collisions isolated: ${spec.qaSummary.collisionCount}`,
      `- Unmatched schedule rows: ${spec.qaSummary.unmatchedCount}`,
      `- Acreage QA: ${spec.qaSummary.acreagePassCount} pass, ${spec.qaSummary.acreageWarnCount} warn, ${spec.qaSummary.acreageFailCount} fail`,
    ].join('\n')
    : '';

  const markdown = [
    `# ${subject}`,
    '',
    `- **Title:** ${spec.title}`,
    `- **Dates:** ${spec.dates}`,
    `- **Licence:** ${spec.licence}`,
    `- **Tracing Disclosure:** ${disclosure}`,
    `- **Coverage:** ${spec.coveragePct.toFixed(2)}%`,
    '',
    '## Primary Statutory Sources',
    sourcesLines || '- (missing)',
    tracedBlock,
    qaBlock,
    '',
    '## Known Gaps',
    gapsLines,
    spec.notes ? `\n## Notes\n${spec.notes}` : '',
    '',
  ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === '')).join('\n');

  return { ok: errors.length === 0, errors, subject, markdown };
}

/**
 * Run Factory 4 end-to-end: match schedules to townlands, compute dissolved acreages,
 * run acreage cross-check QA, generate Phelim Birch submission, and emit `batch.json`.
 * @param {CartographicDissolveSpec} spec
 * @param {{ batchDir?: string, checkpointPath?: string, resume?: boolean }} [options]
 */
export function runCartographicDissolveFactory(spec, options = {}) {
  const prior = options.resume ? loadCheckpoint(options.checkpointPath) : null;
  const matchResult = matchScheduleToTownlands(spec.scheduleRows, spec.referenceTownlands, {
    aliases: spec.nameAliases,
  });

  // Derive unit dissolved acres from matched townlands if acreageUnits not explicitly provided
  /** @type {AcreageUnitInput[]} */
  let unitsForQa = spec.acreageUnits ?? [];
  if (unitsForQa.length === 0) {
    /** @type {Map<string, { unitId: string, unitName: string, dissolvedAcres: number }>} */
    const byUnit = new Map();
    for (const m of matchResult.matched) {
      const existing = byUnit.get(m.unitId) ?? { unitId: m.unitId, unitName: m.unitName, dissolvedAcres: 0 };
      existing.dissolvedAcres += m.acres ?? 0;
      byUnit.set(m.unitId, existing);
    }
    unitsForQa = [...byUnit.values()];
  }

  const acreageQa = evaluateAcreageCrossCheck(unitsForQa, {
    warnThresholdPct: spec.warnThresholdPct,
    failThresholdPct: spec.failThresholdPct,
  });

  const submissionResult = generatePhelimSubmission({
    ...spec.submission,
    coveragePct: spec.submission.coveragePct ?? matchResult.summary.coveragePct,
    qaSummary: {
      matchedCount: matchResult.summary.matchedCount,
      totalScheduleRows: matchResult.summary.totalScheduleRows,
      dualClaimCount: matchResult.summary.dualClaimCount,
      collisionCount: matchResult.summary.collisionCount,
      unmatchedCount: matchResult.summary.unmatchedCount,
      acreagePassCount: acreageQa.summary.passCount,
      acreageWarnCount: acreageQa.summary.warnCount,
      acreageFailCount: acreageQa.summary.failCount,
    },
  });

  saveCheckpoint(options.checkpointPath, {
    factory: 'cartographic-dissolve',
    batchId: spec.batchId,
    resumedFrom: prior ? true : false,
    matchedCount: matchResult.summary.matchedCount,
    updatedAt: new Date().toISOString(),
  });

  const dissolvePlanJson = `${JSON.stringify({
    schemaVersion: 1,
    batchId: spec.batchId,
    title: spec.title,
    summary: matchResult.summary,
    matched: matchResult.matched,
    dualClaims: matchResult.dualClaims,
    collisions: matchResult.collisions,
    unmatched: matchResult.unmatched,
  }, null, 2)}\n`;

  const qaReportJson = `${JSON.stringify({
    schemaVersion: 1,
    batchId: spec.batchId,
    thresholds: acreageQa.thresholds,
    summary: acreageQa.summary,
    rows: acreageQa.rows,
    flagged: acreageQa.flagged,
  }, null, 2)}\n`;

  /** @type {import('./common.mjs').StagedFileSpec[]} */
  const stagedFiles = [
    {
      batchRelPath: `staged/${spec.output.dissolvePlanRepoPath}`,
      repoRelPath: spec.output.dissolvePlanRepoPath,
      content: dissolvePlanJson,
    },
    {
      batchRelPath: `staged/${spec.output.qaReportRepoPath}`,
      repoRelPath: spec.output.qaReportRepoPath,
      content: qaReportJson,
    },
    {
      batchRelPath: `staged/${spec.output.submissionRepoPath}`,
      repoRelPath: spec.output.submissionRepoPath,
      content: submissionResult.markdown,
    },
  ];

  const manifest = buildBatchManifest({
    id: spec.batchId,
    title: spec.title,
    date: isoDate(spec.date),
    summary: `Cartographic townland dissolve & QA: ${matchResult.summary.matchedCount}/${matchResult.summary.totalScheduleRows} matched (${matchResult.summary.dualClaimCount} dual-claim, ${matchResult.summary.collisionCount} collision), ${acreageQa.summary.failCount} acreage fail(s).`,
    preparedBy: spec.preparedBy ?? 'factory:cartographic-dissolve',
    kinds: ['maps', 'sources'],
    sources: spec.sources,
    personalData: spec.personalData ?? { contains: false, handling: 'none' },
    stagedFiles,
    operationId: 'stage-cartographic-dissolve',
    operationNote: 'Deterministic townland dissolve plan, acreage QA report, and Phelim Birch submission document',
  });

  const schemaErrors = validateManifestSchema(manifest);
  const written = options.batchDir
    ? writeBatchDirectory(options.batchDir, manifest, stagedFiles)
    : null;

  return {
    ok: schemaErrors.length === 0
      && submissionResult.ok
      && matchResult.dualClaims.length === 0
      && matchResult.collisions.length === 0
      && acreageQa.summary.failCount === 0,
    matchResult,
    acreageQa,
    submission: submissionResult,
    manifest,
    schemaErrors,
    written,
  };
}
