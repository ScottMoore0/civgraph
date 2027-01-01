// @ts-check
/**
 * Pure, composable domain invariant validators for all 4 Civgraph domains:
 *
 *   1. Elections        valid poll = sum(first preferences); STV stage vote conservation
 *                       (with non-transferables); elected count = seats; `figureSources` completeness
 *   2. Statistics       component columns sum to printed totals (within tolerance);
 *                       geography join rate >= 95% (or explicit documented blanks);
 *                       unit/denominator consistency
 *   3. Boundaries       0 invalid geometries; 0 unintended overlaps; acreage/area tolerance
 *                       vs official totals; explicit tracing disclosure
 *   4. People & Offices chronological plausibility (born < standing, died >= election, office
 *                       tenure within lifespan, >105 yrs flag); no raw residential addresses
 *                       unless explicitly permitted
 */
import { contestStatementErrors } from '@civgraph/core/figure-sources.mjs';

/** @typedef {'elections' | 'statistics' | 'boundaries' | 'people'} InvariantDomain */
/** @typedef {'error' | 'warning'} FindingSeverity */
/** @typedef {{ rule: string, severity: FindingSeverity, message: string, path?: string }} InvariantFinding */
/** @typedef {{ ok: boolean, domain: InvariantDomain, errors: InvariantFinding[], warnings: InvariantFinding[] }} InvariantReport */

/** @param {InvariantDomain} domain @param {InvariantFinding[]} findings @returns {InvariantReport} */
function reportOf(domain, findings) {
  const errors = findings.filter((f) => f.severity === 'error');
  const warnings = findings.filter((f) => f.severity === 'warning');
  return { ok: errors.length === 0, domain, errors, warnings };
}

// ------------------------------------------------------------------ 1. Elections

/**
 * @typedef {object} ElectionStageInput
 * @property {number} stage
 * @property {Record<string, number>} candidateTotals
 * @property {number} [nonTransferable]
 */

/**
 * @typedef {object} ElectionCandidateInput
 * @property {string} name
 * @property {number | null} [firstPrefs]
 * @property {boolean} [elected]
 * @property {boolean} [unopposed]
 */

/**
 * @typedef {object} ElectionContestInput
 * @property {number | null} [seats]
 * @property {number | null} [validPoll]
 * @property {boolean} [uncontested]
 * @property {number} [seatsUnfilled]
 * @property {ElectionCandidateInput[]} candidates
 * @property {ElectionStageInput[]} [stages]
 * @property {Record<string, unknown>} [source]
 * @property {Array<Record<string, unknown>>} [sources]
 * @property {string} [source_url]
 * @property {Record<string, number>} [figureSources]
 */

/**
 * Validate election contest invariants:
 *   - valid poll = sum of first preferences (within `voteTolerance`, default 0.5)
 *   - STV stage vote conservation (candidate totals + non-transferable = valid poll within `stageTolerance`, default 1.0)
 *   - elected count = seats (unless documented shortfall via `seatsUnfilled`)
 *   - `figureSources` completeness (via `@civgraph/core/figure-sources.mjs`)
 * @param {ElectionContestInput} contest
 * @param {{ voteTolerance?: number, stageTolerance?: number, requireFigureSources?: boolean }} [options]
 * @returns {InvariantReport}
 */
export function validateElectionInvariants(contest, { voteTolerance = 0.5, stageTolerance = 1.0, requireFigureSources = true } = {}) {
  /** @type {InvariantFinding[]} */
  const findings = [];
  const candidates = Array.isArray(contest.candidates) ? contest.candidates : [];
  const unopposed = Boolean(contest.uncontested) || (candidates.length > 0 && candidates.every((c) => c.unopposed));

  // 1. Elected count = seats
  if (typeof contest.seats === 'number' && contest.seats > 0) {
    const electedCount = candidates.filter((c) => c.elected).length;
    const expected = contest.seats - (contest.seatsUnfilled ?? 0);
    if (electedCount !== expected) {
      findings.push({
        rule: 'election.elected-count',
        severity: 'error',
        message: `${electedCount} candidate(s) marked elected for ${expected} fillable seat(s) (total seats ${contest.seats})`,
      });
    }
  }

  // 2. Valid poll = sum of first preferences
  if (!unopposed && typeof contest.validPoll === 'number' && Number.isFinite(contest.validPoll)) {
    const polled = candidates.filter((c) => !c.unopposed);
    const allHaveVotes = polled.length > 0 && polled.every((c) => typeof c.firstPrefs === 'number' && Number.isFinite(c.firstPrefs));
    if (allHaveVotes) {
      const sum = polled.reduce((acc, c) => acc + (c.firstPrefs ?? 0), 0);
      if (Math.abs(sum - contest.validPoll) > voteTolerance) {
        findings.push({
          rule: 'election.valid-poll-sum',
          severity: 'error',
          message: `first preferences sum to ${sum}, but validPoll is ${contest.validPoll} (diff ${Math.round((sum - contest.validPoll) * 100) / 100})`,
        });
      }
    }
  }

  // 3. STV stage vote conservation
  const stages = Array.isArray(contest.stages) ? [...contest.stages].sort((a, b) => a.stage - b.stage) : [];
  let prevTotal = /** @type {number | null} */ (null);
  for (const st of stages) {
    const held = Object.values(st.candidateTotals ?? {}).reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0);
    const hasNt = typeof st.nonTransferable === 'number' && Number.isFinite(st.nonTransferable);
    const nt = hasNt ? /** @type {number} */ (st.nonTransferable) : 0;
    if (typeof contest.validPoll === 'number' && Number.isFinite(contest.validPoll)) {
      if (hasNt && Math.abs(held + nt - contest.validPoll) > stageTolerance) {
        findings.push({
          rule: 'election.stv-stage-conservation',
          severity: 'error',
          path: `stages[${st.stage}]`,
          message: `stage ${st.stage}: candidate total ${held} + nonTransferable ${nt} = ${held + nt}, expected validPoll ${contest.validPoll}`,
        });
      } else if (!hasNt && held > contest.validPoll + stageTolerance) {
        findings.push({
          rule: 'election.stv-stage-conservation',
          severity: 'error',
          path: `stages[${st.stage}]`,
          message: `stage ${st.stage}: candidate total ${held} exceeds validPoll ${contest.validPoll}`,
        });
      }
    }
    if (!hasNt && prevTotal !== null && held > prevTotal + stageTolerance) {
      findings.push({
        rule: 'election.stv-stage-conservation',
        severity: 'error',
        path: `stages[${st.stage}]`,
        message: `stage ${st.stage}: candidate total ${held} rose above prior stage total ${prevTotal}`,
      });
    }
    prevTotal = held;
  }

  // 4. figureSources completeness
  if (requireFigureSources) {
    const doc = {
      ...(contest.source ? { source: contest.source } : {}),
      ...(contest.sources ? { sources: contest.sources } : {}),
      ...(contest.source_url ? { source_url: contest.source_url } : {}),
      ...(contest.figureSources !== undefined ? { figureSources: contest.figureSources } : {}),
      ...(typeof contest.validPoll === 'number' ? { validPoll: contest.validPoll } : {}),
      ...(typeof contest.seats === 'number' ? { seats: contest.seats } : {}),
      candidates: candidates.map((c) => ({
        name: c.name,
        ...(typeof c.firstPrefs === 'number' ? { first_pref: c.firstPrefs } : {}),
        ...(c.elected !== undefined ? { status: c.elected ? 'elected' : 'not-elected' } : {}),
      })),
    };
    for (const err of contestStatementErrors(doc)) {
      findings.push({ rule: 'election.figure-sources', severity: 'error', message: err });
    }
  }

  return reportOf('elections', findings);
}

// ------------------------------------------------------------------ 2. Statistics

/**
 * @typedef {object} StatColumnSpec
 * @property {string} name
 * @property {string} [unit]
 * @property {string} [denominator]
 * @property {boolean} [isRate]
 * @property {boolean} [allowOver100]
 */

/**
 * @typedef {object} StatSumRule
 * @property {string} totalColumn
 * @property {string[]} componentColumns
 * @property {number} [tolerance]
 */

/**
 * @typedef {object} StatisticsTableInput
 * @property {StatColumnSpec[]} columns
 * @property {Array<Record<string, unknown>>} rows
 * @property {StatSumRule[]} [sumRules]
 * @property {{ totalRows: number, matchedRows: number, documentedBlanks?: number, minJoinRate?: number }} [geographyJoin]
 */

/**
 * Validate statistical table invariants:
 *   - component columns sum to printed totals (within tolerance)
 *   - geography join rate >= 95% (counting explicit documented blanks)
 *   - unit & denominator consistency across columns and sum rules
 * @param {StatisticsTableInput} table
 * @returns {InvariantReport}
 */
export function validateStatisticsInvariants(table) {
  /** @type {InvariantFinding[]} */
  const findings = [];
  const columns = Array.isArray(table.columns) ? table.columns : [];
  const rows = Array.isArray(table.rows) ? table.rows : [];
  const colByName = new Map(columns.map((c) => [c.name, c]));

  // 1. Unit & denominator consistency
  for (const col of columns) {
    if (!col.unit || !col.unit.trim()) {
      findings.push({
        rule: 'statistics.unit-declared',
        severity: 'error',
        path: col.name,
        message: `column "${col.name}" has no declared unit`,
      });
    }
    const isPercent = Boolean(col.isRate) || /^(%|percent|percentage|rate|per[-_\s]?\d+)/i.test(col.unit ?? '');
    if (isPercent && (!col.denominator || !col.denominator.trim())) {
      findings.push({
        rule: 'statistics.denominator-required',
        severity: 'error',
        path: col.name,
        message: `rate/percentage column "${col.name}" (${col.unit}) must declare its denominator`,
      });
    }
    if (/^(%|percent|percentage)$/i.test(col.unit ?? '') && !col.allowOver100) {
      for (let i = 0; i < rows.length; i += 1) {
        const val = rows[i]?.[col.name];
        if (typeof val === 'number' && Number.isFinite(val) && (val < 0 || val > 100)) {
          findings.push({
            rule: 'statistics.percentage-range',
            severity: 'error',
            path: `rows[${i}].${col.name}`,
            message: `percentage value ${val} in "${col.name}" is outside [0, 100]`,
          });
        }
      }
    }
  }

  // 2. Component columns sum to printed totals (and share the same unit)
  for (const rule of table.sumRules ?? []) {
    const tol = rule.tolerance ?? 0;
    const totalCol = colByName.get(rule.totalColumn);
    for (const compName of rule.componentColumns) {
      const compCol = colByName.get(compName);
      if (totalCol?.unit && compCol?.unit && totalCol.unit !== compCol.unit) {
        findings.push({
          rule: 'statistics.unit-consistency',
          severity: 'error',
          path: `${rule.totalColumn}<-${compName}`,
          message: `component "${compName}" unit (${compCol.unit}) differs from total "${rule.totalColumn}" unit (${totalCol.unit})`,
        });
      }
    }
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (!row) continue;
      const printed = row[rule.totalColumn];
      if (typeof printed !== 'number' || !Number.isFinite(printed)) continue;
      const parts = rule.componentColumns.map((k) => row[k]);
      if (parts.some((v) => typeof v !== 'number' || !Number.isFinite(v))) continue;
      const sum = /** @type {number[]} */ (parts).reduce((a, b) => a + b, 0);
      if (Math.abs(sum - printed) > tol) {
        findings.push({
          rule: 'statistics.component-sum',
          severity: 'error',
          path: `rows[${i}].${rule.totalColumn}`,
          message: `row ${i}: components [${rule.componentColumns.join('+')}] sum to ${sum}, printed ${rule.totalColumn} is ${printed} (tolerance ${tol})`,
        });
      }
    }
  }

  // 3. Geography join rate >= 95% (or explicit documented blanks)
  if (table.geographyJoin) {
    const { totalRows, matchedRows, documentedBlanks = 0, minJoinRate = 0.95 } = table.geographyJoin;
    if (totalRows > 0) {
      const effectiveMatched = Math.min(totalRows, matchedRows + documentedBlanks);
      const rate = effectiveMatched / totalRows;
      if (rate < minJoinRate) {
        findings.push({
          rule: 'statistics.geography-join-rate',
          severity: 'error',
          message: `geography join rate ${(rate * 100).toFixed(2)}% (${matchedRows} matched + ${documentedBlanks} documented blanks / ${totalRows}) is below ${(minJoinRate * 100).toFixed(1)}%`,
        });
      }
    }
  }

  return reportOf('statistics', findings);
}

// ------------------------------------------------------------------ 3. Boundaries

/** @typedef {[number, number]} Position */
/** @typedef {Position[]} LinearRing */
/** @typedef {{ type: 'Polygon', coordinates: LinearRing[] } | { type: 'MultiPolygon', coordinates: LinearRing[][] }} PolyGeometry */
/** @typedef {{ id?: string | number, properties?: Record<string, unknown>, geometry: PolyGeometry | null }} BoundaryFeature */

/**
 * @typedef {object} BoundaryLayerInput
 * @property {BoundaryFeature[]} [features]
 * @property {number} [invalidGeometryCount]
 * @property {Array<{ a: string, b: string, area?: number }>} [overlaps]
 * @property {Array<{ a: string, b: string, reason: string }>} [allowedOverlaps]
 * @property {number} [computedTotalArea]
 * @property {number} [officialTotalArea]
 * @property {number} [areaTolerancePct]    Default 1.0 (1% tolerance)
 * @property {boolean} [traced]
 * @property {boolean} [approximateSegments]
 * @property {string} [tracingDisclosure]
 */

/** Signed area (shoelace) of a 2D ring. @param {LinearRing} ring */
function ringSignedArea(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const p1 = /** @type {Position} */ (ring[i]);
    const p2 = /** @type {Position} */ (ring[i + 1]);
    sum += (p1[0] * p2[1]) - (p2[0] * p1[1]);
  }
  return sum / 2;
}

/** @param {Position} a @param {Position} b @param {Position} c */
const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** Strict interior intersection test between segments (a,b) and (c,d). @param {Position} a @param {Position} b @param {Position} c @param {Position} d */
function segmentsIntersectProperly(a, b, c, d) {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0));
}

/** Check if a ring self-intersects. @param {LinearRing} ring */
function ringSelfIntersects(ring) {
  const n = ring.length - 1;
  for (let i = 0; i < n; i += 1) {
    const a = /** @type {Position} */ (ring[i]);
    const b = /** @type {Position} */ (ring[i + 1]);
    for (let j = i + 2; j < n; j += 1) {
      if (i === 0 && j === n - 1) continue;
      const c = /** @type {Position} */ (ring[j]);
      const d = /** @type {Position} */ (ring[j + 1]);
      if (segmentsIntersectProperly(a, b, c, d)) return true;
    }
  }
  return false;
}

/** Validate one linear ring; returns error message or null. @param {LinearRing} ring */
function checkRing(ring) {
  if (!Array.isArray(ring) || ring.length < 4) return 'polygon ring has fewer than 4 positions';
  for (const pos of ring) {
    if (!Array.isArray(pos) || pos.length < 2 || !Number.isFinite(pos[0]) || !Number.isFinite(pos[1])) {
      return 'polygon ring contains non-finite coordinate';
    }
  }
  const first = /** @type {Position} */ (ring[0]);
  const last = /** @type {Position} */ (ring[ring.length - 1]);
  if (first[0] !== last[0] || first[1] !== last[1]) return 'polygon ring is not closed';
  if (Math.abs(ringSignedArea(ring)) === 0) return 'polygon ring has zero area';
  if (ringSelfIntersects(ring)) return 'polygon ring self-intersects';
  return null;
}

/** Bounding box of a polygon's outer rings. @param {PolyGeometry} geom */
function bboxOf(geom) {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  for (const poly of polys) {
    for (const ring of poly) {
      for (const [x, y] of ring) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { minX, minY, maxX, maxY };
}

/** Point-in-ring ray casting test. @param {Position} pt @param {LinearRing} ring */
function pointInRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const pi = /** @type {Position} */ (ring[i]);
    const pj = /** @type {Position} */ (ring[j]);
    const crosses = ((pi[1] > pt[1]) !== (pj[1] > pt[1]))
      && (pt[0] < ((pj[0] - pi[0]) * (pt[1] - pi[1])) / (pj[1] - pi[1]) + pi[0]);
    if (crosses) inside = !inside;
  }
  return inside;
}

/** Centroid of an outer ring (average of unique vertices). @param {LinearRing} ring @returns {Position} */
function ringCentroid(ring) {
  const n = Math.max(1, ring.length - 1);
  let sx = 0; let sy = 0;
  for (let i = 0; i < n; i += 1) {
    const p = /** @type {Position} */ (ring[i]);
    sx += p[0]; sy += p[1];
  }
  return [sx / n, sy / n];
}

/** Whether two simple outer rings overlap in interior area (not merely touching along a shared edge). @param {LinearRing} r1 @param {LinearRing} r2 */
function ringsOverlapInterior(r1, r2) {
  for (let i = 0; i < r1.length - 1; i += 1) {
    const a = /** @type {Position} */ (r1[i]);
    const b = /** @type {Position} */ (r1[i + 1]);
    for (let j = 0; j < r2.length - 1; j += 1) {
      if (segmentsIntersectProperly(a, b, /** @type {Position} */ (r2[j]), /** @type {Position} */ (r2[j + 1]))) return true;
    }
  }
  return pointInRing(ringCentroid(r1), r2) || pointInRing(ringCentroid(r2), r1);
}

/**
 * Validate boundary layer invariants:
 *   - 0 invalid geometries
 *   - 0 unintended overlaps
 *   - acreage / area tolerance vs official totals
 *   - explicit tracing disclosure when traced or carrying approximate segments
 * @param {BoundaryLayerInput} layer
 * @returns {InvariantReport}
 */
export function validateBoundaryInvariants(layer) {
  /** @type {InvariantFinding[]} */
  const findings = [];
  const features = Array.isArray(layer.features) ? layer.features : [];

  // 1. Geometry validity
  if (typeof layer.invalidGeometryCount === 'number' && layer.invalidGeometryCount > 0) {
    findings.push({
      rule: 'boundaries.invalid-geometry',
      severity: 'error',
      message: `layer reports ${layer.invalidGeometryCount} invalid geometry/geometries`,
    });
  }
  /** @type {Array<{ id: string, outer: LinearRing, bbox: ReturnType<typeof bboxOf> }>} */
  const validOuters = [];
  for (let i = 0; i < features.length; i += 1) {
    const feat = features[i];
    const fid = String(feat?.id ?? feat?.properties?.['id'] ?? feat?.properties?.['name'] ?? `feature[${i}]`);
    const geom = feat?.geometry;
    if (!geom || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon')) {
      findings.push({ rule: 'boundaries.invalid-geometry', severity: 'error', path: fid, message: `${fid}: missing or unsupported polygon geometry` });
      continue;
    }
    const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
    if (!polys.length) {
      findings.push({ rule: 'boundaries.invalid-geometry', severity: 'error', path: fid, message: `${fid}: empty polygon coordinates` });
      continue;
    }
    let featValid = true;
    for (const poly of polys) {
      for (const ring of poly) {
        const err = checkRing(ring);
        if (err) {
          featValid = false;
          findings.push({ rule: 'boundaries.invalid-geometry', severity: 'error', path: fid, message: `${fid}: ${err}` });
        }
      }
    }
    if (featValid && polys[0]?.[0]) {
      validOuters.push({ id: fid, outer: polys[0][0], bbox: bboxOf(geom) });
    }
  }

  // 2. Unintended overlaps
  const allowedKeys = new Set((layer.allowedOverlaps ?? []).filter((o) => o.reason?.trim()).flatMap((o) => [`${o.a}|${o.b}`, `${o.b}|${o.a}`]));
  for (const ov of layer.overlaps ?? []) {
    if (!allowedKeys.has(`${ov.a}|${ov.b}`)) {
      findings.push({
        rule: 'boundaries.unintended-overlap',
        severity: 'error',
        path: `${ov.a}<>${ov.b}`,
        message: `unintended polygon overlap between "${ov.a}" and "${ov.b}"${ov.area !== undefined ? ` (area ${ov.area})` : ''}`,
      });
    }
  }
  if (!layer.overlaps && validOuters.length >= 2) {
    for (let i = 0; i < validOuters.length; i += 1) {
      const a = /** @type {typeof validOuters[number]} */ (validOuters[i]);
      for (let j = i + 1; j < validOuters.length; j += 1) {
        const b = /** @type {typeof validOuters[number]} */ (validOuters[j]);
        if (allowedKeys.has(`${a.id}|${b.id}`)) continue;
        if (a.bbox.maxX <= b.bbox.minX || b.bbox.maxX <= a.bbox.minX || a.bbox.maxY <= b.bbox.minY || b.bbox.maxY <= a.bbox.minY) continue;
        if (ringsOverlapInterior(a.outer, b.outer)) {
          findings.push({
            rule: 'boundaries.unintended-overlap',
            severity: 'error',
            path: `${a.id}<>${b.id}`,
            message: `unintended polygon overlap between "${a.id}" and "${b.id}"`,
          });
        }
      }
    }
  }

  // 3. Acreage / area tolerance vs official total
  if (typeof layer.computedTotalArea === 'number' && typeof layer.officialTotalArea === 'number' && layer.officialTotalArea > 0) {
    const tolPct = layer.areaTolerancePct ?? 1.0;
    const diffPct = (Math.abs(layer.computedTotalArea - layer.officialTotalArea) / layer.officialTotalArea) * 100;
    if (diffPct > tolPct) {
      findings.push({
        rule: 'boundaries.area-tolerance',
        severity: 'error',
        message: `computed total area ${layer.computedTotalArea} differs from official total ${layer.officialTotalArea} by ${diffPct.toFixed(2)}% (limit ${tolPct}%)`,
      });
    }
  }

  // 4. Explicit tracing disclosure
  if ((layer.traced || layer.approximateSegments) && (!layer.tracingDisclosure || !layer.tracingDisclosure.trim())) {
    findings.push({
      rule: 'boundaries.tracing-disclosure',
      severity: 'error',
      message: 'traced or approximate boundary layer requires an explicit non-empty tracingDisclosure note',
    });
  }

  return reportOf('boundaries', findings);
}

// ------------------------------------------------------------------ 4. People & Offices

/**
 * @typedef {object} PersonOfficeInput
 * @property {string} office
 * @property {string} [start]
 * @property {string} [end]
 */

/**
 * @typedef {object} PersonRecordInput
 * @property {string} id
 * @property {string} name
 * @property {string | null} [born]
 * @property {string | null} [died]
 * @property {Array<{ date: string, contest?: string }>} [candidacies]
 * @property {PersonOfficeInput[]} [offices]
 * @property {string | null} [address]
 * @property {string | null} [residence]
 * @property {string | null} [notes]
 * @property {string | null} [bio]
 * @property {boolean} [allowResidentialAddress]
 */

/** True when ISO date `date` strictly follows `limit` at `limit`'s precision (YYYY, YYYY-MM, or YYYY-MM-DD). @param {string | null | undefined} date @param {string | null | undefined} limit */
function isStrictlyAfter(date, limit) {
  const d = String(date ?? '').trim();
  const l = String(limit ?? '').trim();
  if (!d || !/^\d{4}(-\d{2}){0,2}$/.test(l)) return false;
  return d.slice(0, l.length) > l;
}

/** True when ISO date `date` strictly precedes `limit` at `limit`'s precision. @param {string | null | undefined} date @param {string | null | undefined} limit */
function isStrictlyBefore(date, limit) {
  const d = String(date ?? '').trim();
  const l = String(limit ?? '').trim();
  if (!d || !/^\d{4}(-\d{2}){0,2}$/.test(l)) return false;
  return d.slice(0, l.length) < l;
}

/** Extract 4-digit year from ISO date string, or null. @param {string | null | undefined} d */
function yearOf(d) {
  const m = /^(\d{4})/.exec(String(d ?? '').trim());
  return m ? Number(m[1]) : null;
}

const RESIDENTIAL_ADDRESS_RE = /\b\d{1,4}[A-Za-z]?\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,3}\s+(?:Street|St\.|Road|Rd\.|Avenue|Ave\.|Terrace|Lane|Drive|Dr\.|Park|Gardens|Crescent|Square|Place|Close|Way|Grove|Villas|Row)\b/;
const POSTCODE_RE = /\b(?:BT\d{1,2}\s?\d[A-Z]{2}|[ACDEFHKNPRTVWXY]\d{2}\s?[0-9ACDEFHKNPRTVWXY]{4})\b/;

/**
 * Validate people & offices invariants:
 *   - chronological plausibility: born < standing (and age >= minStandingAge, default 18),
 *     died >= election, office tenure within lifespan, >105 yrs lifespan/activity flag
 *   - no raw residential addresses unless `allowResidentialAddress: true`
 * @param {PersonRecordInput} person
 * @param {{ minStandingAge?: number, maxLifespanYears?: number }} [options]
 * @returns {InvariantReport}
 */
export function validatePersonInvariants(person, { minStandingAge = 18, maxLifespanYears = 105 } = {}) {
  /** @type {InvariantFinding[]} */
  const findings = [];
  const bornYear = yearOf(person.born);
  const diedYear = yearOf(person.died);

  if (person.born && person.died && isStrictlyAfter(person.born, person.died)) {
    findings.push({
      rule: 'people.born-after-died',
      severity: 'error',
      message: `${person.name}: born (${person.born}) is after died (${person.died})`,
    });
  }

  if (bornYear !== null && diedYear !== null && diedYear - bornYear > maxLifespanYears) {
    findings.push({
      rule: 'people.lifespan-over-105',
      severity: 'warning',
      message: `${person.name}: recorded lifespan ${diedYear - bornYear} years (${person.born}–${person.died}) exceeds ${maxLifespanYears} years; check for merged person or typo`,
    });
  }

  for (const cand of person.candidacies ?? []) {
    const label = cand.contest ? `${cand.contest} (${cand.date})` : cand.date;
    if (person.born && isStrictlyBefore(cand.date, person.born)) {
      findings.push({
        rule: 'people.standing-before-birth',
        severity: 'error',
        path: cand.date,
        message: `${person.name}: candidacy ${label} precedes birth (${person.born})`,
      });
    } else if (bornYear !== null) {
      const cy = yearOf(cand.date);
      if (cy !== null && cy - bornYear < minStandingAge) {
        findings.push({
          rule: 'people.standing-underage',
          severity: 'error',
          path: cand.date,
          message: `${person.name}: candidacy ${label} at age ~${cy - bornYear} (< ${minStandingAge})`,
        });
      }
      if (cy !== null && cy - bornYear > maxLifespanYears) {
        findings.push({
          rule: 'people.age-over-105',
          severity: 'warning',
          path: cand.date,
          message: `${person.name}: candidacy ${label} at age ~${cy - bornYear} (> ${maxLifespanYears})`,
        });
      }
    }
    if (person.died && isStrictlyAfter(cand.date, person.died)) {
      findings.push({
        rule: 'people.standing-after-death',
        severity: 'error',
        path: cand.date,
        message: `${person.name}: candidacy ${label} is after death (${person.died})`,
      });
    }
  }

  for (const office of person.offices ?? []) {
    if (office.start && office.end && isStrictlyAfter(office.start, office.end)) {
      findings.push({
        rule: 'people.office-order',
        severity: 'error',
        path: office.office,
        message: `${person.name}: office "${office.office}" starts (${office.start}) after it ends (${office.end})`,
      });
    }
    if (office.start && person.born && isStrictlyBefore(office.start, person.born)) {
      findings.push({
        rule: 'people.office-before-birth',
        severity: 'error',
        path: office.office,
        message: `${person.name}: office "${office.office}" starts (${office.start}) before birth (${person.born})`,
      });
    }
    if (office.start && person.died && isStrictlyAfter(office.start, person.died)) {
      findings.push({
        rule: 'people.office-after-death',
        severity: 'error',
        path: office.office,
        message: `${person.name}: office "${office.office}" starts (${office.start}) after death (${person.died})`,
      });
    }
    if (office.end && person.died && isStrictlyAfter(office.end, person.died)) {
      findings.push({
        rule: 'people.office-ends-after-death',
        severity: 'warning',
        path: office.office,
        message: `${person.name}: office "${office.office}" ends (${office.end}) after death (${person.died})`,
      });
    }
    if (bornYear !== null && office.start) {
      const sy = yearOf(office.start);
      if (sy !== null && sy - bornYear > maxLifespanYears) {
        findings.push({
          rule: 'people.age-over-105',
          severity: 'warning',
          path: office.office,
          message: `${person.name}: office "${office.office}" starts at age ~${sy - bornYear} (> ${maxLifespanYears})`,
        });
      }
    }
  }

  if (!person.allowResidentialAddress) {
    if (person.address && person.address.trim()) {
      findings.push({
        rule: 'people.residential-address',
        severity: 'error',
        path: 'address',
        message: `${person.name}: raw residential address field must not be published unless explicitly permitted`,
      });
    }
    if (person.residence && RESIDENTIAL_ADDRESS_RE.test(person.residence)) {
      findings.push({
        rule: 'people.residential-address',
        severity: 'error',
        path: 'residence',
        message: `${person.name}: residence contains a raw street address; strip house number/street unless explicitly permitted`,
      });
    }
    for (const [field, value] of /** @type {const} */ ([['notes', person.notes], ['bio', person.bio]])) {
      if (typeof value === 'string' && (RESIDENTIAL_ADDRESS_RE.test(value) || POSTCODE_RE.test(value))) {
        findings.push({
          rule: 'people.residential-address',
          severity: 'error',
          path: field,
          message: `${person.name}: ${field} appears to contain a raw residential street address or postcode`,
        });
      }
    }
  }

  return reportOf('people', findings);
}

/**
 * Composable dispatcher across all 4 domain invariant validators.
 * @param {InvariantDomain} domain
 * @param {unknown} payload
 * @returns {InvariantReport}
 */
export function validateDomainInvariants(domain, payload) {
  switch (domain) {
    case 'elections': return validateElectionInvariants(/** @type {ElectionContestInput} */ (payload));
    case 'statistics': return validateStatisticsInvariants(/** @type {StatisticsTableInput} */ (payload));
    case 'boundaries': return validateBoundaryInvariants(/** @type {BoundaryLayerInput} */ (payload));
    case 'people': return validatePersonInvariants(/** @type {PersonRecordInput} */ (payload));
    default: throw new Error(`unknown invariant domain: ${String(domain)}`);
  }
}
