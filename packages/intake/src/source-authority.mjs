// @ts-check
/**
 * STRICTLY INTERNAL ONLY — NEVER export to public pages, public API responses, or
 * `data/database/source-ledger.json`.
 *
 * Internal 4-tier source authority hierarchy for Civgraph intake governance and editorial
 * tie-breaking. Authority tiers guide ingestion triage and propose default resolutions when
 * sources disagree, while keeping all discrepancies transparent for owner review and
 * mechanically rejecting Tier 4 indicative leads (Wikipedia, unsourced spreadsheets, etc.)
 * from entering public intake batches.
 *
 * Tiers (rank 1 = highest authority):
 *   1. `tier1-official`            Official statutory, returning-officer, statistical, mapping,
 *                                  parliamentary, and gazette authorities
 *   2. `tier2-contemporary-print`  Contemporary newspapers, almanacs, yearbooks, and primary print
 *   3. `tier3-secondary-reference` Peer-reviewed/curated secondary reference compilations & histories
 *   4. `tier4-indicative-lead`     Discovery/indicative leads ONLY (Wikipedia, unsourced sheets,
 *                                  crowd-edited wikis) — NEVER allowed as a sole public source
 */

/** @typedef {'tier1-official' | 'tier2-contemporary-print' | 'tier3-secondary-reference' | 'tier4-indicative-lead'} AuthorityTier */

/**
 * @typedef {object} AuthorityTierMeta
 * @property {AuthorityTier} id
 * @property {number} rank
 * @property {string} label
 * @property {boolean} publicIntakeAllowed
 * @property {string} description
 */

/**
 * @typedef {object} AuthoritySourceInput
 * @property {string} [id]
 * @property {string} [title]
 * @property {string} [category]
 * @property {string} [kind]
 * @property {string} [rights]
 * @property {string} [publisher]
 * @property {string} [url]
 * @property {AuthorityTier} [tier]
 * @property {'primary' | 'corroborating' | 'discovery-lead-only'} [role]
 */

/**
 * @typedef {object} AuthorityClaim
 * @property {string} sourceId
 * @property {string | number | null} value
 * @property {AuthorityTier} [tier]
 * @property {AuthoritySourceInput} [source]
 * @property {string} [url]
 * @property {string} [citation]
 * @property {string} [independentGroup]
 */

/** @typedef {'agreed' | 'tier-tiebreak' | 'same-tier-conflict' | 'indicative-only' | 'empty'} TieBreakStatus */

/**
 * @typedef {object} TieBreakResolution
 * @property {TieBreakStatus} status
 * @property {string | number | null} proposedChoice
 * @property {AuthorityTier | null} winningTier
 * @property {boolean} needsOwnerReview
 * @property {string} rationale
 * @property {Array<{ sourceId: string, tier: AuthorityTier, value: string | number | null, citation?: string }>} discrepancies
 * @property {Array<{ sourceId: string, tier: AuthorityTier, value: string | number | null, citation?: string }>} excludedIndicative
 */

/** Ordered metadata for the 4 internal authority tiers. */
export const AUTHORITY_TIERS = Object.freeze(/** @type {Record<AuthorityTier, AuthorityTierMeta>} */ ({
  'tier1-official': {
    id: 'tier1-official',
    rank: 1,
    label: 'Tier 1 — Official statutory / statistical / mapping authority',
    publicIntakeAllowed: true,
    description: 'Returning officers, Electoral Office NI, Oireachtas, CSO, NISRA, OSNI/Tailte Éireann, Legislation, Official Gazettes, Parliamentary Journals.',
  },
  'tier2-contemporary-print': {
    id: 'tier2-contemporary-print',
    rank: 2,
    label: 'Tier 2 — Contemporary primary print & reporting',
    publicIntakeAllowed: true,
    description: 'Contemporary newspapers, official directories/almanacs (Thom\'s, Ulster Year Book), contemporary election print.',
  },
  'tier3-secondary-reference': {
    id: 'tier3-secondary-reference',
    rank: 3,
    label: 'Tier 3 — Curated secondary reference & scholarly compilations',
    publicIntakeAllowed: true,
    description: 'Peer-reviewed monographs, Dictionary of Irish Biography, Walker, ARK/Whyte, ElectionsIreland.org.',
  },
  'tier4-indicative-lead': {
    id: 'tier4-indicative-lead',
    rank: 4,
    label: 'Tier 4 — Indicative discovery lead only (NEVER public intake)',
    publicIntakeAllowed: false,
    description: 'Wikipedia, unreferenced Wikidata claims, unsourced spreadsheets, blogs, or crowd-edited wikis. Lead discovery only.',
  },
}));

/** Guard flag documenting internal-only policy. */
export const INTERNAL_ONLY = true;

const INDICATIVE_RE = /\b(wikipedia|enwiki|wikimedia|wikisource-unverified|unsourced|indicative|spreadsheet|crowd[- ]?sourced|fandom|blogspot|wordpress\.com|reddit|quora)\b/i;
const OFFICIAL_PUBLISHER_RE = /\b(electoral office|returning officer|central statistics office|cso|nisra|oireachtas|parliament|assembly|h\.?m\.?s\.?o|stationery office|ordnance survey|tailte|osni|land & property|lps|belfast gazette|london gazette|iris oifigi|dublin gazette|legislation\.gov\.uk|irishstatutebook|proni|national archives|logainm)\b/i;
const OFFICIAL_HOST_RE = /(?:^|\.)(?:gov\.uk|gov\.ie|oireachtas\.ie|niassembly\.gov\.uk|parliament\.uk|cso\.ie|nisra\.gov\.uk|eoni\.org\.uk|thegazette\.co\.uk|irishstatutebook\.ie|logainm\.ie|tailte\.ie)$/i;
const CONTEMPORARY_RE = /\b(newspaper|chronicle|telegraph|irish times|irish independent|irish examiner|news letter|freeman'?s journal|thom'?s|year ?book|almanac|directory|bna|irishnewsarchive)\b/i;

/**
 * Classify a source into one of the 4 internal authority tiers.
 * @param {AuthoritySourceInput} source
 * @returns {AuthorityTier}
 */
export function classifySourceAuthority(source) {
  if (source.tier && Object.hasOwn(AUTHORITY_TIERS, source.tier)) return source.tier;

  const combined = [source.id, source.title, source.publisher, source.url, source.kind, source.category].filter(Boolean).join(' ');
  if (INDICATIVE_RE.test(combined) || source.category === 'indicative' || source.kind === 'wiki') {
    return 'tier4-indicative-lead';
  }

  let host = '';
  if (source.url) {
    try { host = new URL(source.url).hostname.toLowerCase(); } catch { host = ''; }
  }
  const cat = (source.category ?? '').toLowerCase();
  const rights = (source.rights ?? '').toLowerCase();

  if (
    OFFICIAL_HOST_RE.test(host)
    || OFFICIAL_PUBLISHER_RE.test(combined)
    || ['parliaments', 'gazettes', 'census-statistics', 'boundaries-maps', 'geodata', 'open-data', 'place-names'].includes(cat)
    || ['ogl-3.0', 'opl-3.0', 'psi-open', 'crown-copyright-expired'].includes(rights)
  ) {
    return 'tier1-official';
  }

  if (cat === 'newspapers' || CONTEMPORARY_RE.test(combined)) {
    return 'tier2-contemporary-print';
  }

  if (['reference', 'books-catalogues', 'elections', 'archives'].includes(cat) || ['used-with-credit', 'facts-only'].includes(rights)) {
    return 'tier3-secondary-reference';
  }

  return 'tier3-secondary-reference';
}

/**
 * Compare two authority tiers (negative means `a` has higher authority than `b`).
 * @param {AuthorityTier} a
 * @param {AuthorityTier} b
 * @returns {number}
 */
export function compareAuthority(a, b) {
  return AUTHORITY_TIERS[a].rank - AUTHORITY_TIERS[b].rank;
}

/** Normalize claim values for equality comparison without hiding original values. @param {string | number | null} v */
function normValue(v) {
  if (v === null) return '';
  const s = String(v).trim();
  return /^-?[\d,]+(\.\d+)?$/.test(s) ? String(Number(s.replace(/,/g, ''))) : s.toLowerCase();
}

/**
 * Propose a tie-break resolution across competing claims while preserving every discrepancy
 * transparently. Higher-authority primary sources win by default over lower-authority sources;
 * Tier 4 indicative leads never override Tier 1–3 sources.
 * @param {readonly AuthorityClaim[]} claims
 * @returns {TieBreakResolution}
 */
export function resolveAuthorityTieBreak(claims) {
  if (!claims.length) {
    return {
      status: 'empty',
      proposedChoice: null,
      winningTier: null,
      needsOwnerReview: true,
      rationale: 'no claims supplied',
      discrepancies: [],
      excludedIndicative: [],
    };
  }

  const annotated = claims.map((c) => {
    const tier = c.tier ?? classifySourceAuthority(c.source ?? { id: c.sourceId, ...(c.url ? { url: c.url } : {}) });
    return {
      sourceId: c.sourceId,
      tier,
      value: c.value,
      ...(c.citation ? { citation: c.citation } : {}),
    };
  });

  const excludedIndicative = annotated.filter((c) => c.tier === 'tier4-indicative-lead');
  const admissible = annotated.filter((c) => c.tier !== 'tier4-indicative-lead' && c.value !== null);

  if (!admissible.length) {
    return {
      status: 'indicative-only',
      proposedChoice: null,
      winningTier: null,
      needsOwnerReview: true,
      rationale: 'only Tier 4 indicative leads (or null values) present; cannot settle a public fact without Tier 1–3 evidence',
      discrepancies: annotated,
      excludedIndicative,
    };
  }

  const sorted = [...admissible].sort((a, b) => compareAuthority(a.tier, b.tier) || a.sourceId.localeCompare(b.sourceId));
  const best = /** @type {typeof sorted[number]} */ (sorted[0]);
  const bestTier = best.tier;
  const topClaims = sorted.filter((c) => c.tier === bestTier);
  const distinctTopValues = new Set(topClaims.map((c) => normValue(c.value)));
  const distinctAllValues = new Set(admissible.map((c) => normValue(c.value)));

  if (distinctTopValues.size > 1) {
    return {
      status: 'same-tier-conflict',
      proposedChoice: null,
      winningTier: bestTier,
      needsOwnerReview: true,
      rationale: `conflict within highest authority tier (${bestTier}): ${topClaims.map((c) => `${c.sourceId}=${String(c.value)}`).join(' vs ')}; requires independent corroboration or owner decision`,
      discrepancies: annotated,
      excludedIndicative,
    };
  }

  const proposedChoice = best.value;
  if (distinctAllValues.size === 1) {
    return {
      status: 'agreed',
      proposedChoice,
      winningTier: bestTier,
      needsOwnerReview: false,
      rationale: `all ${admissible.length} admissible Tier 1–3 claim(s) agree on ${String(proposedChoice)} (highest: ${bestTier})`,
      discrepancies: [],
      excludedIndicative,
    };
  }

  const dissenting = annotated.filter((c) => normValue(c.value) !== normValue(proposedChoice));
  return {
    status: 'tier-tiebreak',
    proposedChoice,
    winningTier: bestTier,
    needsOwnerReview: false,
    rationale: `proposed ${String(proposedChoice)} from ${best.sourceId} (${bestTier}) over ${dissenting.length} lower-tier dissenting claim(s); discrepancies preserved`,
    discrepancies: annotated,
    excludedIndicative,
  };
}

/**
 * Mechanically inspect a batch's sources and report any Tier 4 indicative-only violation.
 * @param {readonly AuthoritySourceInput[]} sources
 * @returns {{ ok: boolean, violations: string[], tiers: Array<{ id: string, tier: AuthorityTier }> }}
 */
export function checkNotIndicativeOnly(sources) {
  /** @type {string[]} */
  const violations = [];
  if (!Array.isArray(sources) || sources.length === 0) {
    return { ok: false, violations: ['intake batch declares no sources; at least one Tier 1–3 source is required'], tiers: [] };
  }
  const classified = sources.map((s, idx) => ({
    id: s.id || s.title || s.url || `source[${idx}]`,
    tier: classifySourceAuthority(s),
    role: s.role ?? 'primary',
  }));
  const admissible = classified.filter((c) => AUTHORITY_TIERS[c.tier].publicIntakeAllowed);
  for (const item of classified) {
    if (!AUTHORITY_TIERS[item.tier].publicIntakeAllowed && item.role !== 'discovery-lead-only') {
      violations.push(`source "${item.id}" is classified as ${item.tier} and cannot enter a public intake batch`);
    }
  }
  if (admissible.length === 0) {
    violations.push('all sources are Tier 4 indicative leads; at least one Tier 1–3 primary/reference source is required for public intake');
  }
  return {
    ok: violations.length === 0,
    violations,
    tiers: classified.map(({ id, tier }) => ({ id, tier })),
  };
}

/**
 * Mechanically reject Tier 4 indicative-only sources from entering public intake batches.
 * Throws an `Error` if any source is an uncorroborated/disallowed Tier 4 lead.
 * @param {readonly AuthoritySourceInput[]} sources
 * @returns {{ ok: true, tiers: Array<{ id: string, tier: AuthorityTier }> }}
 */
export function assertNotIndicativeOnly(sources) {
  const result = checkNotIndicativeOnly(sources);
  if (!result.ok) {
    throw new Error(`Indicative-only intake rejected: ${result.violations.join('; ')}`);
  }
  return { ok: true, tiers: result.tiers };
}
