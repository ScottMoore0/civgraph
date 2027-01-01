// @ts-check
/**
 * Factory 1 — Config-Driven Open-Data Statistics Factory.
 *
 * Takes a declarative JSON recipe (CSV or JSON-stat 2.0 cube, target geography layer,
 * join-key crosswalk, column mappings, unit/category/label/licence/source citation),
 * joins onto the target geography key list, verifies exact join rate (`>= 95%` default
 * or explicit documented blanks), checks component-sum / percentage-sum / non-negative
 * invariants, and emits:
 *   - standardized Civgraph CSV
 *   - `data-entries.json` patch (with full `source` citation passing `figure-sources.mjs`)
 *   - `intake.mjs validate`-compatible `batch.json` manifest with SHA-256 checksums.
 */
import { readFileSync } from 'node:fs';
import {
  buildBatchManifest,
  compactObject,
  formatCsv,
  isoDate,
  loadCheckpoint,
  normalizeTextKey,
  parseCsv,
  saveCheckpoint,
  slugifyId,
  validateManifestSchema,
  writeBatchDirectory,
} from './common.mjs';

/**
 * @typedef {'number' | 'integer' | 'percent' | 'string'} ColumnTransform
 * @typedef {string | { from: string, transform?: ColumnTransform, decimals?: number }} ColumnMappingSpec
 *
 * @typedef {object} StatsInvariant
 * @property {'component-sum' | 'percent-sum' | 'non-negative'} type
 * @property {string[]} [parts]
 * @property {string} [total]
 * @property {string[]} [columns]
 * @property {number} [target]
 * @property {number} [tolerance]
 * @property {string} [label]
 *
 * @typedef {object} JsonStatDimension
 * @property {{ index?: string[] | Record<string, number>, label?: Record<string, string> }} category
 *
 * @typedef {object} JsonStatCube
 * @property {string[]} id
 * @property {number[]} size
 * @property {Record<string, JsonStatDimension>} dimension
 * @property {(number | null)[] | Record<string, number | null>} value
 *
 * @typedef {object} OpenDataStatsRecipe
 * @property {string} batchId
 * @property {string} title
 * @property {string} [date]
 * @property {string} [cubeId]
 * @property {'csv' | 'json-stat'} [inputFormat]
 * @property {string} [inputPath]
 * @property {string} [inputText]
 * @property {JsonStatCube} [jsonStat]
 * @property {string} [jsonStatKeyDimension]
 * @property {string} [jsonStatMeasureDimension]
 * @property {Record<string, string>} [jsonStatFilter]
 * @property {string} geographyLayerId
 * @property {string[]} geographyKeys
 * @property {string} sourceKeyColumn
 * @property {string} [csvKeyColumn]
 * @property {Record<string, string>} [crosswalk]
 * @property {Record<string, ColumnMappingSpec>} columnMappings
 * @property {string} valueColumn
 * @property {string} valueLabel
 * @property {string[]} [tableColumns]
 * @property {string} unit
 * @property {string} category
 * @property {string} [theme]
 * @property {string} [topic]
 * @property {string} [topicLabel]
 * @property {string} [areaType]
 * @property {string} [jurisdiction]
 * @property {string} [provider]
 * @property {number} [year]
 * @property {string} [ramp]
 * @property {[number, number]} [domain]
 * @property {number[]} [breaks]
 * @property {string[]} [keywords]
 * @property {string} [description]
 * @property {number} [minJoinRate]
 * @property {Record<string, string>} [documentedBlanks]
 * @property {StatsInvariant[]} [invariants]
 * @property {import('./common.mjs').BatchSource & { licenceShort?: string, licenceUrl?: string }} source
 * @property {import('./common.mjs').PersonalDataDecl} [personalData]
 * @property {{ csvRepoPath: string, dataEntriesRepoPath: string, entryId: string, entryName?: string, slug?: string }} output
 * @property {string} [preparedBy]
 *
 * @typedef {object} InvariantViolation
 * @property {string} key
 * @property {string} invariant
 * @property {number} expected
 * @property {number} actual
 * @property {number} diff
 *
 * @typedef {object} OpenDataStatsResult
 * @property {boolean} ok
 * @property {string[]} errors
 * @property {string[]} warnings
 * @property {{ totalGeographyKeys: number, matchedKeys: number, documentedBlankKeys: string[], undocumentedMissingKeys: string[], unmatchedInputKeys: string[], rawJoinRate: number, effectiveJoinRate: number, minJoinRate: number }} joinReport
 * @property {InvariantViolation[]} invariantViolations
 * @property {Record<string, string | number | null>[]} rows
 * @property {string} csvText
 * @property {{ dataEntries: Record<string, unknown>[] }} dataEntriesPatch
 * @property {Record<string, unknown>} manifest
 * @property {string[]} schemaErrors
 * @property {{ batchDir: string, manifestPath: string, writtenFiles: string[] } | null} written
 */

/**
 * Resolve ordered category codes for one JSON-stat 2.0 dimension.
 * @param {JsonStatDimension} dim
 * @returns {string[]}
 */
function dimensionCodes(dim) {
  const idx = dim.category?.index;
  if (Array.isArray(idx)) return idx;
  if (idx && typeof idx === 'object') {
    return Object.entries(idx)
      .sort((a, b) => a[1] - b[1])
      .map(([code]) => code);
  }
  return Object.keys(dim.category?.label ?? {});
}

/**
 * Decode a JSON-stat 2.0 cube into flat row objects pivoted by a measure dimension
 * (or one row per geography key if no measure dimension is given).
 * @param {JsonStatCube} cube
 * @param {{ keyDimension: string, measureDimension?: string | undefined, filter?: Record<string, string> | undefined }} options
 * @returns {Record<string, string>[]}
 */
export function decodeJsonStat(cube, options) {
  const dims = cube.id;
  const sizes = cube.size;
  const keyDimIdx = dims.indexOf(options.keyDimension);
  if (keyDimIdx === -1) {
    throw new Error(`JSON-stat cube is missing key dimension "${options.keyDimension}"`);
  }
  const measureDimIdx = options.measureDimension ? dims.indexOf(options.measureDimension) : -1;
  if (options.measureDimension && measureDimIdx === -1) {
    throw new Error(`JSON-stat cube is missing measure dimension "${options.measureDimension}"`);
  }

  const codesPerDim = dims.map((dimId) => {
    const dim = cube.dimension[dimId];
    if (!dim) throw new Error(`JSON-stat cube is missing dimension definition "${dimId}"`);
    return dimensionCodes(dim);
  });

  const strides = new Array(dims.length).fill(1);
  for (let i = dims.length - 2; i >= 0; i -= 1) {
    strides[i] = (strides[i + 1] ?? 1) * (sizes[i + 1] ?? 1);
  }

  const totalCells = sizes.reduce((acc, s) => acc * s, 1);
  /** @type {Map<string, Record<string, string>>} */
  const byKey = new Map();

  for (let flatIdx = 0; flatIdx < totalCells; flatIdx += 1) {
    let rem = flatIdx;
    /** @type {string[]} */
    const coords = [];
    for (let d = 0; d < dims.length; d += 1) {
      const stride = strides[d] ?? 1;
      const pos = Math.floor(rem / stride);
      rem %= stride;
      const code = codesPerDim[d]?.[pos];
      if (code === undefined) throw new Error(`JSON-stat index out of bounds at dim ${dims[d]}`);
      coords.push(code);
    }

    let excluded = false;
    if (options.filter) {
      for (const [fDim, expectedCode] of Object.entries(options.filter)) {
        const dIdx = dims.indexOf(fDim);
        if (dIdx !== -1 && coords[dIdx] !== expectedCode) {
          excluded = true;
          break;
        }
      }
    }
    if (excluded) continue;

    const rawVal = Array.isArray(cube.value)
      ? cube.value[flatIdx]
      : cube.value[String(flatIdx)];
    const keyCode = coords[keyDimIdx] ?? '';
    const keyDimObj = cube.dimension[options.keyDimension];
    const keyLabel = keyDimObj?.category?.label?.[keyCode] ?? keyCode;

    let row = byKey.get(keyCode);
    if (!row) {
      row = { [options.keyDimension]: keyCode, [`${options.keyDimension}_label`]: keyLabel };
      byKey.set(keyCode, row);
    }

    if (measureDimIdx !== -1) {
      const mCode = coords[measureDimIdx] ?? 'value';
      row[mCode] = rawVal === null || rawVal === undefined ? '' : String(rawVal);
    } else {
      row['value'] = rawVal === null || rawVal === undefined ? '' : String(rawVal);
    }
  }

  return [...byKey.values()];
}

/**
 * Coerce a mapped cell value according to its declared transform.
 * @param {string | undefined} raw
 * @param {ColumnTransform | undefined} transform
 * @param {number | undefined} decimals
 * @returns {string | number | null}
 */
function coerceValue(raw, transform, decimals) {
  const trimmed = String(raw ?? '').trim();
  if (trimmed === '' || trimmed === '..' || trimmed === '-' || trimmed.toLowerCase() === 'n/a') {
    return null;
  }
  if (!transform || transform === 'string') return trimmed;
  const numeric = Number(trimmed.replace(/,/g, '').replace(/%$/, ''));
  if (!Number.isFinite(numeric)) return null;
  if (transform === 'integer') return Math.round(numeric);
  if (decimals !== undefined) {
    const factor = 10 ** decimals;
    return Math.round(numeric * factor) / factor;
  }
  return numeric;
}

/**
 * Evaluate declared numerical invariants against all joined rows.
 * @param {readonly Record<string, string | number | null>[]} rows
 * @param {string} keyCol
 * @param {readonly StatsInvariant[]} invariants
 * @returns {InvariantViolation[]}
 */
export function checkStatisticalInvariants(rows, keyCol, invariants) {
  /** @type {InvariantViolation[]} */
  const violations = [];
  for (const row of rows) {
    const rowKey = String(row[keyCol] ?? '');
    for (const inv of invariants) {
      if (inv.type === 'component-sum' && inv.parts && inv.total) {
        const totalVal = row[inv.total];
        if (typeof totalVal !== 'number') continue;
        const partValues = inv.parts.map((p) => row[p]);
        if (partValues.some((v) => typeof v !== 'number')) continue;
        let sum = 0;
        for (const v of partValues) sum += /** @type {number} */ (v);
        const tol = inv.tolerance ?? 1e-6;
        const diff = Math.abs(sum - totalVal);
        if (diff > tol) {
          violations.push({
            key: rowKey,
            invariant: inv.label ?? `${inv.parts.join(' + ')} == ${inv.total}`,
            expected: totalVal,
            actual: sum,
            diff,
          });
        }
      } else if (inv.type === 'percent-sum' && inv.parts) {
        const partValues = inv.parts.map((p) => row[p]);
        if (partValues.some((v) => typeof v !== 'number')) continue;
        let sum = 0;
        for (const v of partValues) sum += /** @type {number} */ (v);
        const target = inv.target ?? 100;
        const tol = inv.tolerance ?? 1.0;
        const diff = Math.abs(sum - target);
        if (diff > tol) {
          violations.push({
            key: rowKey,
            invariant: inv.label ?? `${inv.parts.join(' + ')} ~= ${target}%`,
            expected: target,
            actual: sum,
            diff,
          });
        }
      } else if (inv.type === 'non-negative' && inv.columns) {
        for (const col of inv.columns) {
          const val = row[col];
          if (typeof val === 'number' && val < 0) {
            violations.push({
              key: rowKey,
              invariant: inv.label ?? `${col} >= 0`,
              expected: 0,
              actual: val,
              diff: Math.abs(val),
            });
          }
        }
      }
    }
  }
  return violations;
}

/**
 * Run Factory 1 (Config-Driven Open-Data Statistics Factory).
 * @param {OpenDataStatsRecipe} recipe
 * @param {{ batchDir?: string, checkpointPath?: string, resume?: boolean }} [options]
 * @returns {OpenDataStatsResult}
 */
export function runOpenDataStatsFactory(recipe, options = {}) {
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const warnings = [];
  const csvKeyColumn = recipe.csvKeyColumn ?? 'civ_fid';
  const minJoinRate = recipe.minJoinRate ?? 0.95;

  // Load raw records from CSV or JSON-stat
  /** @type {Record<string, string>[]} */
  let rawRows = [];
  const format = recipe.inputFormat ?? (recipe.jsonStat ? 'json-stat' : 'csv');
  if (format === 'json-stat') {
    const cube = recipe.jsonStat
      ?? (recipe.inputPath ? /** @type {JsonStatCube} */ (JSON.parse(readFileSync(recipe.inputPath, 'utf8'))) : null);
    if (!cube) throw new Error('Open-data stats recipe needs jsonStat or inputPath for json-stat format');
    rawRows = decodeJsonStat(cube, {
      keyDimension: recipe.jsonStatKeyDimension ?? recipe.sourceKeyColumn,
      measureDimension: recipe.jsonStatMeasureDimension,
      filter: recipe.jsonStatFilter,
    });
  } else {
    const text = recipe.inputText
      ?? (recipe.inputPath ? readFileSync(recipe.inputPath, 'utf8') : null);
    if (text === null) throw new Error('Open-data stats recipe needs inputText or inputPath for csv format');
    rawRows = parseCsv(text).rows;
  }

  // Optional checkpoint resume (re-uses previously normalized rows by key when resuming)
  /** @type {{ completedKeys?: Record<string, Record<string, string | number | null>> } | null} */
  const priorCheckpoint = options.resume ? loadCheckpoint(options.checkpointPath) : null;
  const resumedByKey = priorCheckpoint?.completedKeys ?? {};

  // Build normalized crosswalk lookup
  /** @type {Map<string, string>} */
  const crosswalkNorm = new Map();
  for (const [fromKey, toKey] of Object.entries(recipe.crosswalk ?? {})) {
    crosswalkNorm.set(fromKey, toKey);
    crosswalkNorm.set(normalizeTextKey(fromKey), toKey);
  }

  /** @type {Map<string, string>} */
  const canonicalGeoByNorm = new Map();
  const geoKeySet = new Set(recipe.geographyKeys);
  for (const gk of recipe.geographyKeys) {
    canonicalGeoByNorm.set(gk, gk);
    canonicalGeoByNorm.set(normalizeTextKey(gk), gk);
  }

  /** @type {Map<string, Record<string, string | number | null>>} */
  const joinedByKey = new Map();
  /** @type {string[]} */
  const unmatchedInputKeys = [];

  for (const rawRow of rawRows) {
    const rawKey = String(rawRow[recipe.sourceKeyColumn] ?? '').trim();
    if (!rawKey) continue;
    const mappedKey = crosswalkNorm.get(rawKey)
      ?? crosswalkNorm.get(normalizeTextKey(rawKey))
      ?? rawKey;
    const canonicalKey = canonicalGeoByNorm.get(mappedKey)
      ?? canonicalGeoByNorm.get(normalizeTextKey(mappedKey));

    if (!canonicalKey || !geoKeySet.has(canonicalKey)) {
      unmatchedInputKeys.push(rawKey);
      continue;
    }

    if (resumedByKey[canonicalKey]) {
      joinedByKey.set(canonicalKey, resumedByKey[canonicalKey]);
      continue;
    }

    /** @type {Record<string, string | number | null>} */
    const outRow = { [csvKeyColumn]: canonicalKey };
    for (const [outCol, spec] of Object.entries(recipe.columnMappings)) {
      if (typeof spec === 'string') {
        outRow[outCol] = coerceValue(rawRow[spec], 'string', undefined);
      } else {
        outRow[outCol] = coerceValue(rawRow[spec.from], spec.transform, spec.decimals);
      }
    }
    joinedByKey.set(canonicalKey, outRow);
  }

  const documentedBlanks = recipe.documentedBlanks ?? {};
  /** @type {string[]} */
  const documentedBlankKeys = [];
  /** @type {string[]} */
  const undocumentedMissingKeys = [];
  for (const gk of recipe.geographyKeys) {
    if (joinedByKey.has(gk)) continue;
    if (documentedBlanks[gk]) documentedBlankKeys.push(gk);
    else undocumentedMissingKeys.push(gk);
  }

  const totalGeo = recipe.geographyKeys.length;
  const matchedCount = joinedByKey.size;
  const rawJoinRate = totalGeo > 0 ? matchedCount / totalGeo : 0;
  const effectiveDenominator = Math.max(0, totalGeo - documentedBlankKeys.length);
  const effectiveJoinRate = effectiveDenominator > 0 ? matchedCount / effectiveDenominator : 1;

  if (effectiveJoinRate < minJoinRate && undocumentedMissingKeys.length > 0) {
    errors.push(
      `join rate ${(effectiveJoinRate * 100).toFixed(2)}% is below threshold ${(minJoinRate * 100).toFixed(2)}% (${undocumentedMissingKeys.length} undocumented missing key(s))`,
    );
  }
  if (unmatchedInputKeys.length > 0) {
    warnings.push(`${unmatchedInputKeys.length} input row key(s) did not match target geography ${recipe.geographyLayerId}`);
  }

  // Output rows in deterministic target geography order
  /** @type {Record<string, string | number | null>[]} */
  const orderedRows = [];
  for (const gk of recipe.geographyKeys) {
    const row = joinedByKey.get(gk);
    if (row) orderedRows.push(row);
  }

  const invariantViolations = checkStatisticalInvariants(orderedRows, csvKeyColumn, recipe.invariants ?? []);
  if (invariantViolations.length > 0) {
    errors.push(`${invariantViolations.length} statistical invariant violation(s) detected`);
  }

  // Save checkpoint for resumability
  saveCheckpoint(options.checkpointPath, {
    factory: 'open-data-stats',
    batchId: recipe.batchId,
    updatedAt: new Date().toISOString(),
    completedKeys: Object.fromEntries(joinedByKey.entries()),
  });

  const headers = [csvKeyColumn, ...Object.keys(recipe.columnMappings)];
  const csvText = formatCsv(headers, orderedRows);

  const licenceObj = compactObject({
    name: recipe.source.licence ?? 'Open Data Licence',
    short: recipe.source.licenceShort ?? recipe.source.licence,
    url: recipe.source.licenceUrl,
  });

  const dataEntry = compactObject({
    id: recipe.output.entryId,
    type: 'data-entry',
    name: recipe.output.entryName ?? recipe.title,
    slug: recipe.output.slug ?? slugifyId(recipe.output.entryId),
    category: recipe.category,
    description: recipe.description ?? '',
    geography: recipe.geographyLayerId,
    csv: recipe.output.csvRepoPath,
    joinKey: csvKeyColumn,
    csvKeyColumn,
    valueColumn: recipe.valueColumn,
    valueLabel: recipe.valueLabel,
    logarithmic: false,
    tableColumns: recipe.tableColumns ?? Object.keys(recipe.columnMappings),
    keywords: recipe.keywords ?? ['statistics', 'open-data'],
    source: compactObject({
      title: recipe.source.title,
      url: recipe.source.url,
      licence: licenceObj,
    }),
    areaType: recipe.areaType,
    jurisdiction: recipe.jurisdiction,
    provider: recipe.provider ?? recipe.source.publisher,
    table: recipe.cubeId,
    year: recipe.year,
    topic: recipe.topic,
    topicLabel: recipe.topicLabel ?? recipe.valueLabel,
    theme: recipe.theme,
    unit: recipe.unit,
    ramp: recipe.ramp ?? 'viridis',
    domain: recipe.domain,
    breaks: recipe.breaks,
  });

  const dataEntriesPatch = { dataEntries: [dataEntry] };
  const dataEntriesJson = `${JSON.stringify(dataEntriesPatch, null, 2)}\n`;

  /** @type {import('./common.mjs').StagedFileSpec[]} */
  const stagedFiles = [
    {
      batchRelPath: `staged/${recipe.output.csvRepoPath}`,
      repoRelPath: recipe.output.csvRepoPath,
      content: csvText,
    },
    {
      batchRelPath: `staged/${recipe.output.dataEntriesRepoPath}`,
      repoRelPath: recipe.output.dataEntriesRepoPath,
      content: dataEntriesJson,
    },
  ];

  const manifest = buildBatchManifest({
    id: recipe.batchId,
    title: recipe.title,
    date: isoDate(recipe.date),
    summary: `Open-data statistics extract for ${recipe.geographyLayerId} (${matchedCount}/${totalGeo} keys joined, ${(effectiveJoinRate * 100).toFixed(1)}% effective join rate).`,
    preparedBy: recipe.preparedBy ?? 'factory:open-data-stats',
    kinds: ['census', 'sources'],
    sources: [recipe.source],
    personalData: recipe.personalData ?? { contains: false, handling: 'none' },
    stagedFiles,
    operationId: 'stage-open-data-stats',
    operationNote: `Staged CSV and data-entries patch from cube ${recipe.cubeId ?? recipe.batchId}`,
    ...(documentedBlankKeys.length
      ? { notes: [`Documented blanks (${documentedBlankKeys.length}): ${documentedBlankKeys.map((k) => `${k} (${documentedBlanks[k]})`).join('; ')}`] }
      : {}),
  });

  const schemaErrors = validateManifestSchema(manifest);
  if (schemaErrors.length > 0) errors.push(...schemaErrors);

  const written = options.batchDir
    ? writeBatchDirectory(options.batchDir, manifest, stagedFiles)
    : null;

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    joinReport: {
      totalGeographyKeys: totalGeo,
      matchedKeys: matchedCount,
      documentedBlankKeys,
      undocumentedMissingKeys,
      unmatchedInputKeys,
      rawJoinRate,
      effectiveJoinRate,
      minJoinRate,
    },
    invariantViolations,
    rows: orderedRows,
    csvText,
    dataEntriesPatch,
    manifest,
    schemaErrors,
    written,
  };
}
