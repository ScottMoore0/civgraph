// The build report: unmatched constituencies, residuals and closure.
import { PRE1973_COUNCIL_BODY_SLUGS } from './context.mjs';
import { normalizeName } from './records.mjs';
/** @typedef {import('./types.mjs').ElectionBundle} ElectionBundle */

/** @param {ElectionBundle} bundle */
export function buildUnmatchedDetails(bundle) {
  return (bundle.unmatchedConstituencies || []).map((constituency) => ({
    constituency,
    ...classifyUnmatchedConstituency(bundle, constituency)
  }));
}

/** @param {Array<{ code?: string }>} details */
export function summarizeResiduals(details) {
  /** @type {Record<string, number>} */
  const counts = {};
  for (const detail of details || []) {
    counts[detail.code || 'unclassified-needs-review'] = (counts[detail.code || 'unclassified-needs-review'] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}

/**
 * @template {{ parityStatus?: string }} D
 * @param {D[]} details
 */
export function summarizeClosure(details) {
  /** @type {Record<string, number>} */
  const byStatus = {};
  /** @type {D[]} */
  const feasibleNow = [];
  for (const detail of details || []) {
    const status = detail.parityStatus || 'unclassified-needs-review';
    byStatus[status] = (byStatus[status] || 0) + 1;
    if (!/^blocked-on-/.test(status)) feasibleNow.push(detail);
  }
  return {
    byStatus: Object.fromEntries(Object.entries(byStatus).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
    feasibleUnmatchedRemaining: feasibleNow.length,
    feasibleExamples: feasibleNow.slice(0, 20)
  };
}

/**
 * @param {ElectionBundle} bundle
 * @param {unknown} constituency
 */
function classifyUnmatchedConstituency(bundle, constituency) {
  const name = normalizeName(constituency);
  const sourceMapId = bundle.sourceMapId || null;
  const body = bundle.body || '';

  if (!sourceMapId) {
    return {
      code: 'main-geography-unsourced',
      parityStatus: 'blocked-on-data',
      reason: 'The main-site geography rules do not identify a sourced boundary file for this election date/body, so /test2 cannot produce faithful MapLibre geometry yet.'
    };
  }

  if (/\buniversity\b|\buniveristy\b|\btrinity college\b/.test(name)) {
    return {
      code: 'university-seat-no-polygon',
      parityStatus: 'blocked-on-data',
      reason: 'The selected main-site geography source does not contain a polygon for this university seat.'
    };
  }

  if (body === 'Northern Ireland Forum for Political Dialogue' && name === 'northern ireland') {
    return {
      code: 'regional-list-seat-no-layer',
      parityStatus: 'blocked-on-implementation',
      reason: 'The main-site geography uses Westminster constituencies for the territorial Forum seats; the separate NI-wide top-up/list result needs a synthetic or secondary region layer.'
    };
  }

  if (body === 'Parliament of Northern Ireland') {
    return {
      code: 'stormont-seat-not-in-source',
      parityStatus: 'blocked-on-data',
      reason: 'This historical Stormont result name is absent from the selected Stormont boundary source; it is not safe to alias it to a different constituency.'
    };
  }

  if (body === 'House of Commons of the United Kingdom' && sourceMapId === 'pc-1920') {
    return {
      code: 'westminster-seat-not-in-source',
      parityStatus: 'blocked-on-data',
      reason: 'This result name is absent from the selected Westminster boundary source; it is not safe to alias it to a different constituency.'
    };
  }

  if (body === 'Referendum (Ireland)' && (sourceMapId?.startsWith('dail-') || sourceMapId === 'roi-counties-2011')) {
    return {
      code: 'referendum-boundary-split-merge',
      parityStatus: 'blocked-on-aggregation',
      reason: 'The result row is reported on a constituency scheme that is split from, merged into, or otherwise different from the selected referendum display boundary layer. This needs aggregation/splitting logic or a more exact boundary source, not a one-to-one alias.'
    };
  }

  if (body === 'D\u00e1il \u00c9ireann' && sourceMapId === 'dail-2023' && /wexford3/.test(name)) {
    return {
      code: 'source-result-name-error',
      parityStatus: 'blocked-on-data-cleanup',
      reason: 'The result constituency name appears to contain a source-data typo and should be cleaned upstream before map matching.'
    };
  }

  if (bundle.bodyGroup === 'local-government' && sourceMapId?.startsWith('deas-')) {
    return {
      code: 'historic-dea-not-in-source',
      parityStatus: 'blocked-on-data',
      reason: 'This local-government DEA result name is absent from the selected DEA boundary source; it is not safe to alias it without a documented one-to-one boundary equivalence.'
    };
  }

  if (PRE1973_COUNCIL_BODY_SLUGS.has(bundle.bodySlug)) {
    return {
      code: 'pre1973-ward-not-in-source',
      parityStatus: 'blocked-on-data',
      reason: 'This pre-1973 council ward has no District Electoral Division of the same name in the selected layer (Strabane\'s North-West Ward of 1902); it is not safe to alias it to a different ward.'
    };
  }

  if (sourceMapId === 'pc-1918-ireland') {
    return {
      code: 'historic-seat-not-in-source',
      parityStatus: 'blocked-on-data',
      reason: 'This 1918 result name is absent from the selected all-Ireland Westminster boundary source.'
    };
  }

  return {
    code: 'unclassified-needs-review',
    parityStatus: 'needs-review',
    reason: 'No safe deterministic mapping has been identified yet.'
  };
}
