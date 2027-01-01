// @ts-check
/**
 * Factory 5 — Conservative Entity Resolution & Biographical Enrichment Workbench.
 *
 * Scores candidate person matches across deterministic external IDs and biographical
 * signals (`oireachtasId`, `assemblyId`, `wikidataId`, `dibId`, normalized name,
 * birth/death year overlap, party, constituency/county, active-year span), strictly
 * enforcing 3 confidence bands:
 *   - `auto-link` ONLY on verified deterministic external IDs (NEVER name-only!)
 *   - `review-queue` for high/medium biographical overlap (side-by-side comparison rows)
 *   - `reject-conflation` whenever lifespan/era/gender/distinct-office/conflicting-ID
 *     checks conflict (hard anti-conflation guard).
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
 * @typedef {'auto-link' | 'review-queue' | 'reject-conflation' | 'no-match'} MatchBand
 *
 * @typedef {object} PersonCandidate
 * @property {string} id
 * @property {string} name
 * @property {string | null} [oireachtasId]
 * @property {string | null} [assemblyId]
 * @property {string | null} [wikidataId]
 * @property {string | null} [dibId]
 * @property {number | null} [birthYear]
 * @property {number | null} [deathYear]
 * @property {string | null} [gender]
 * @property {string | null} [party]
 * @property {string | null} [constituency]
 * @property {string | null} [county]
 * @property {[number, number] | null} [activeSpan]
 * @property {string[]} [offices]
 * @property {string[]} [exclusiveOfficeKeys]
 * @property {string[]} [distinctFrom]
 *
 * @typedef {object} PairEvaluation
 * @property {string} incomingId
 * @property {string} existingId
 * @property {MatchBand} band
 * @property {number} score
 * @property {string[]} matchedDeterministicIds
 * @property {string[]} matchedSignals
 * @property {string[]} conflictReasons
 * @property {{ incoming: PersonCandidate, existing: PersonCandidate }} sideBySide
 *
 * @typedef {object} EntityResolutionSpec
 * @property {string} batchId
 * @property {string} title
 * @property {string} [date]
 * @property {PersonCandidate[]} incoming
 * @property {PersonCandidate[]} existing
 * @property {number} [reviewThreshold]
 * @property {import('./common.mjs').BatchSource[]} sources
 * @property {import('./common.mjs').PersonalDataDecl} [personalData]
 * @property {{ autoLinksRepoPath: string, reviewQueueRepoPath: string, rejectionsRepoPath?: string }} output
 * @property {string} [preparedBy]
 */

/** @type {readonly (keyof Pick<PersonCandidate, 'oireachtasId' | 'assemblyId' | 'wikidataId' | 'dibId'>)[]} */
const DETERMINISTIC_ID_FIELDS = Object.freeze(['oireachtasId', 'assemblyId', 'wikidataId', 'dibId']);

/**
 * Extract generational suffix (`sr`, `jr`, `ii`, `iii`) if present in a name.
 * @param {string} name
 * @returns {'sr' | 'jr' | 'ii' | 'iii' | null}
 */
function generationalSuffix(name) {
  const m = name.toLowerCase().match(/\b(sr|senior|jr|junior|ii|iii)\.?\s*$/i);
  if (!m || !m[1]) return null;
  const tok = m[1].toLowerCase();
  if (tok === 'senior') return 'sr';
  if (tok === 'junior') return 'jr';
  return /** @type {'sr' | 'jr' | 'ii' | 'iii'} */ (tok);
}

/** @param {string} name */
function stripSuffix(name) {
  return normalizeTextKey(name.replace(/\b(?:sr|senior|jr|junior|ii|iii)\.?\s*$/i, ''));
}

/** @param {string} name */
function nameTokens(name) {
  return stripSuffix(name).split(' ').filter(Boolean);
}

/**
 * Normalize gender token for hard conflict detection.
 * @param {string | null | undefined} g
 * @returns {string | null}
 */
function normGender(g) {
  const v = normalizeTextKey(g);
  if (!v || v === 'unknown' || v === 'unspecified') return null;
  if (v === 'm' || v === 'male') return 'male';
  if (v === 'f' || v === 'female') return 'female';
  return v;
}

/**
 * Score one candidate pair across deterministic IDs, hard anti-conflation guards,
 * and biographical signals.
 * @param {PersonCandidate} incoming
 * @param {PersonCandidate} existing
 * @param {{ reviewThreshold?: number | undefined }} [options]
 * @returns {PairEvaluation}
 */
export function scoreCandidateMatch(incoming, existing, options = {}) {
  const reviewThreshold = options.reviewThreshold ?? 40;
  /** @type {string[]} */
  const matchedDeterministicIds = [];
  /** @type {string[]} */
  const matchedSignals = [];
  /** @type {string[]} */
  const conflictReasons = [];

  // 1. Check deterministic external IDs (both matches and conflicts!)
  for (const field of DETERMINISTIC_ID_FIELDS) {
    const a = incoming[field]?.trim();
    const b = existing[field]?.trim();
    if (a && b) {
      if (a.toLowerCase() === b.toLowerCase()) {
        matchedDeterministicIds.push(`${field}:${a}`);
      } else {
        conflictReasons.push(`conflicting ${field}: "${a}" vs "${b}"`);
      }
    }
  }

  // 2. Hard anti-conflation guards
  if ((incoming.distinctFrom ?? []).includes(existing.id) || (existing.distinctFrom ?? []).includes(incoming.id)) {
    conflictReasons.push('explicitly marked distinct persons');
  }

  const gA = normGender(incoming.gender);
  const gB = normGender(existing.gender);
  if (gA && gB && gA !== gB) {
    conflictReasons.push(`gender conflict: ${gA} vs ${gB}`);
  }

  const sufA = generationalSuffix(incoming.name);
  const sufB = generationalSuffix(existing.name);
  if (sufA && sufB && sufA !== sufB) {
    conflictReasons.push(`generational suffix conflict: ${sufA} vs ${sufB}`);
  }

  if (typeof incoming.birthYear === 'number' && typeof existing.birthYear === 'number') {
    const birthDiff = Math.abs(incoming.birthYear - existing.birthYear);
    if (birthDiff > 2) {
      conflictReasons.push(`birth year conflict: ${incoming.birthYear} vs ${existing.birthYear}`);
    }
  }
  if (typeof incoming.deathYear === 'number' && typeof existing.deathYear === 'number') {
    const deathDiff = Math.abs(incoming.deathYear - existing.deathYear);
    if (deathDiff > 2) {
      conflictReasons.push(`death year conflict: ${incoming.deathYear} vs ${existing.deathYear}`);
    }
  }
  if (typeof incoming.deathYear === 'number' && typeof existing.birthYear === 'number' && incoming.deathYear < existing.birthYear) {
    conflictReasons.push(`non-overlapping lifespans: incoming died ${incoming.deathYear} before existing born ${existing.birthYear}`);
  }
  if (typeof existing.deathYear === 'number' && typeof incoming.birthYear === 'number' && existing.deathYear < incoming.birthYear) {
    conflictReasons.push(`non-overlapping lifespans: existing died ${existing.deathYear} before incoming born ${incoming.birthYear}`);
  }

  // Activity outside known lifespan (era/lifespan impossibility)
  const checkSpanVsLife = (
    /** @type {[number, number] | null | undefined} */ span,
    /** @type {number | null | undefined} */ birth,
    /** @type {number | null | undefined} */ death,
    /** @type {string} */ label,
  ) => {
    if (!span) return;
    const [start, end] = span;
    if (typeof birth === 'number' && start < birth + 14) {
      conflictReasons.push(`${label} active in ${start} is impossible for birth year ${birth}`);
    }
    if (typeof death === 'number' && end > death) {
      conflictReasons.push(`${label} active in ${end} is after death year ${death}`);
    }
  };
  checkSpanVsLife(incoming.activeSpan, existing.birthYear, existing.deathYear, 'incoming');
  checkSpanVsLife(existing.activeSpan, incoming.birthYear, incoming.deathYear, 'existing');

  // Extreme era separation (> 85 years between active spans)
  if (incoming.activeSpan && existing.activeSpan) {
    const gap = Math.max(
      incoming.activeSpan[0] - existing.activeSpan[1],
      existing.activeSpan[0] - incoming.activeSpan[1],
    );
    if (gap > 85) {
      conflictReasons.push(`era separation of ${gap} years between active spans`);
    }
  }

  // Distinct exclusive office guard (e.g. two distinct concurrent officeholders for incompatible exclusive office slots)
  if (incoming.exclusiveOfficeKeys?.length && existing.exclusiveOfficeKeys?.length) {
    const inMap = new Map(incoming.exclusiveOfficeKeys.map((k) => {
      const idx = k.lastIndexOf(':');
      return idx > 0 ? [k.slice(0, idx), k.slice(idx + 1)] : [k, ''];
    }));
    for (const ek of existing.exclusiveOfficeKeys) {
      const idx = ek.lastIndexOf(':');
      const slot = idx > 0 ? ek.slice(0, idx) : ek;
      const holderTag = idx > 0 ? ek.slice(idx + 1) : '';
      const inTag = inMap.get(slot);
      if (inTag !== undefined && inTag !== holderTag) {
        conflictReasons.push(`distinct-office conflict on ${slot}: "${inTag}" vs "${holderTag}"`);
      }
    }
  }

  // 3. Biographical scoring
  let score = 0;
  const tokA = nameTokens(incoming.name);
  const tokB = nameTokens(existing.name);
  const normA = tokA.join(' ');
  const normB = tokB.join(' ');
  if (normA && normA === normB) {
    score += 35;
    matchedSignals.push('exact-normalized-name');
  } else if (tokA.length >= 2 && tokB.length >= 2 && tokA.at(-1) === tokB.at(-1)) {
    const firstA = tokA[0] ?? '';
    const firstB = tokB[0] ?? '';
    if (firstA && firstB && (firstA === firstB || firstA[0] === firstB[0])) {
      score += 20;
      matchedSignals.push('surname-and-initial');
    }
  }

  if (typeof incoming.birthYear === 'number' && typeof existing.birthYear === 'number' && Math.abs(incoming.birthYear - existing.birthYear) <= 2) {
    score += 25;
    matchedSignals.push('birth-year');
  }
  if (typeof incoming.deathYear === 'number' && typeof existing.deathYear === 'number' && Math.abs(incoming.deathYear - existing.deathYear) <= 2) {
    score += 20;
    matchedSignals.push('death-year');
  }
  if (incoming.party && existing.party && normalizeTextKey(incoming.party) === normalizeTextKey(existing.party)) {
    score += 15;
    matchedSignals.push('party');
  }
  if (incoming.constituency && existing.constituency && normalizeTextKey(incoming.constituency) === normalizeTextKey(existing.constituency)) {
    score += 20;
    matchedSignals.push('constituency');
  } else if (incoming.county && existing.county && normalizeTextKey(incoming.county) === normalizeTextKey(existing.county)) {
    score += 10;
    matchedSignals.push('county');
  }
  if (incoming.activeSpan && existing.activeSpan) {
    const overlapStart = Math.max(incoming.activeSpan[0], existing.activeSpan[0]);
    const overlapEnd = Math.min(incoming.activeSpan[1], existing.activeSpan[1]);
    if (overlapStart <= overlapEnd) {
      score += 15;
      matchedSignals.push('active-span-overlap');
    }
  }

  // 4. Band classification — strict 3-band policy + no-match
  /** @type {MatchBand} */
  let band = 'no-match';
  if (conflictReasons.length > 0 && (matchedDeterministicIds.length > 0 || matchedSignals.length > 0)) {
    band = 'reject-conflation';
  } else if (matchedDeterministicIds.length > 0 && conflictReasons.length === 0) {
    band = 'auto-link';
    score = Math.max(score, 100);
  } else if (conflictReasons.length === 0 && score >= reviewThreshold) {
    band = 'review-queue';
  }

  return {
    incomingId: incoming.id,
    existingId: existing.id,
    band,
    score,
    matchedDeterministicIds,
    matchedSignals,
    conflictReasons,
    sideBySide: { incoming, existing },
  };
}

/**
 * Run Factory 5 end-to-end across incoming & existing person sets.
 * @param {EntityResolutionSpec} spec
 * @param {{ batchDir?: string, checkpointPath?: string, resume?: boolean }} [options]
 */
export function runEntityResolutionFactory(spec, options = {}) {
  /** @type {{ processedIncomingIds?: string[] } | null} */
  const prior = options.resume ? loadCheckpoint(options.checkpointPath) : null;
  const processedSet = new Set(prior?.processedIncomingIds ?? []);

  /** @type {PairEvaluation[]} */
  const autoLinks = [];
  /** @type {PairEvaluation[]} */
  const reviewQueue = [];
  /** @type {PairEvaluation[]} */
  const rejectedConflations = [];
  /** @type {PersonCandidate[]} */
  const unmatched = [];
  let resumedCount = 0;

  for (const candidate of spec.incoming) {
    if (processedSet.has(candidate.id)) {
      resumedCount += 1;
      continue;
    }
    const evals = spec.existing.map((ex) => scoreCandidateMatch(candidate, ex, { reviewThreshold: spec.reviewThreshold }));
    const autoHits = evals.filter((e) => e.band === 'auto-link');
    const rejections = evals.filter((e) => e.band === 'reject-conflation');
    const reviews = evals.filter((e) => e.band === 'review-queue').sort((a, b) => b.score - a.score);

    rejectedConflations.push(...rejections);

    if (autoHits.length === 1) {
      autoLinks.push(/** @type {PairEvaluation} */ (autoHits[0]));
    } else if (autoHits.length > 1) {
      // Multiple distinct existing records share a deterministic ID — never auto-link ambiguously; send to review!
      for (const h of autoHits) {
        reviewQueue.push({
          ...h,
          band: 'review-queue',
          conflictReasons: ['ambiguous deterministic ID matched multiple existing records'],
        });
      }
    } else if (reviews.length > 0) {
      reviewQueue.push(...reviews);
    } else if (rejections.length === 0) {
      unmatched.push(candidate);
    }

    processedSet.add(candidate.id);
  }

  saveCheckpoint(options.checkpointPath, {
    factory: 'entity-resolution',
    batchId: spec.batchId,
    processedIncomingIds: [...processedSet],
    updatedAt: new Date().toISOString(),
  });

  const autoLinksJson = `${JSON.stringify({
    schemaVersion: 1,
    batchId: spec.batchId,
    policy: 'auto-link strictly requires a verified deterministic external ID with zero conflicts',
    count: autoLinks.length,
    links: autoLinks.map((a) => ({
      incomingId: a.incomingId,
      existingId: a.existingId,
      matchedDeterministicIds: a.matchedDeterministicIds,
      matchedSignals: a.matchedSignals,
      score: a.score,
    })),
  }, null, 2)}\n`;

  const reviewQueueJson = `${JSON.stringify({
    schemaVersion: 1,
    batchId: spec.batchId,
    count: reviewQueue.length,
    comparisons: reviewQueue.map((r) => ({
      incomingId: r.incomingId,
      existingId: r.existingId,
      band: r.band,
      score: r.score,
      matchedSignals: r.matchedSignals,
      conflictReasons: r.conflictReasons,
      incoming: {
        id: r.sideBySide.incoming.id,
        name: r.sideBySide.incoming.name,
        birthYear: r.sideBySide.incoming.birthYear ?? null,
        deathYear: r.sideBySide.incoming.deathYear ?? null,
        party: r.sideBySide.incoming.party ?? null,
        constituency: r.sideBySide.incoming.constituency ?? null,
        county: r.sideBySide.incoming.county ?? null,
        activeSpan: r.sideBySide.incoming.activeSpan ?? null,
      },
      existing: {
        id: r.sideBySide.existing.id,
        name: r.sideBySide.existing.name,
        birthYear: r.sideBySide.existing.birthYear ?? null,
        deathYear: r.sideBySide.existing.deathYear ?? null,
        party: r.sideBySide.existing.party ?? null,
        constituency: r.sideBySide.existing.constituency ?? null,
        county: r.sideBySide.existing.county ?? null,
        activeSpan: r.sideBySide.existing.activeSpan ?? null,
      },
    })),
  }, null, 2)}\n`;

  const rejectionsJson = `${JSON.stringify({
    schemaVersion: 1,
    batchId: spec.batchId,
    count: rejectedConflations.length,
    rejections: rejectedConflations.map((r) => ({
      incomingId: r.incomingId,
      existingId: r.existingId,
      band: r.band,
      conflictReasons: r.conflictReasons,
      matchedSignals: r.matchedSignals,
    })),
  }, null, 2)}\n`;

  /** @type {import('./common.mjs').StagedFileSpec[]} */
  const stagedFiles = [
    {
      batchRelPath: `staged/${spec.output.autoLinksRepoPath}`,
      repoRelPath: spec.output.autoLinksRepoPath,
      content: autoLinksJson,
    },
    {
      batchRelPath: `staged/${spec.output.reviewQueueRepoPath}`,
      repoRelPath: spec.output.reviewQueueRepoPath,
      content: reviewQueueJson,
    },
  ];
  if (spec.output.rejectionsRepoPath) {
    stagedFiles.push({
      batchRelPath: `staged/${spec.output.rejectionsRepoPath}`,
      repoRelPath: spec.output.rejectionsRepoPath,
      content: rejectionsJson,
    });
  }

  const manifest = buildBatchManifest({
    id: spec.batchId,
    title: spec.title,
    date: isoDate(spec.date),
    summary: `Conservative entity resolution: ${autoLinks.length} auto-link(s), ${reviewQueue.length} review-queue comparison(s), ${rejectedConflations.length} anti-conflation rejection(s).`,
    preparedBy: spec.preparedBy ?? 'factory:entity-resolution',
    kinds: ['persons', 'sources'],
    sources: spec.sources,
    personalData: spec.personalData ?? {
      contains: true,
      handling: 'names-only',
      note: 'Public biographical entity resolution records; names and public offices only, no personal addresses.',
    },
    stagedFiles,
    operationId: 'stage-entity-resolution',
    operationNote: 'Conservative entity resolution outputs (auto-links and human review queue)',
  });

  const schemaErrors = validateManifestSchema(manifest);
  const written = options.batchDir
    ? writeBatchDirectory(options.batchDir, manifest, stagedFiles)
    : null;

  return {
    ok: schemaErrors.length === 0,
    resumedCount,
    autoLinks,
    reviewQueue,
    rejectedConflations,
    unmatched,
    manifest,
    schemaErrors,
    written,
  };
}
