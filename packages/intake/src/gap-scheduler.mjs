// @ts-check
/**
 * Gap-driven extraction wave scheduler.
 *
 * Reads `gaps.json` (read-only), `sources.json` (read-only), and `leads.jsonl` (read-only) and
 * ranks candidate extraction batches by:
 *
 *   `priority = (gapsClosed * readerValue) / effortEstimate`
 *
 * Pure and side-effect-free: never mutates private files or source lists. Strictly excludes
 * non-disclosable / personal sources (Class C/D firewall) from public wave plans.
 */

/** @typedef {'held-source' | 'lead'} CandidateOrigin */

/**
 * One gap record from `gaps.json`.
 * @typedef {object} GapItem
 * @property {string} id
 * @property {string} [domain]
 * @property {string} [kind]
 * @property {number} [count]
 * @property {number} [readerValue]
 * @property {string[]} [sourceIds]
 * @property {string[]} [leadIds]
 * @property {string} [title]
 */

/**
 * A ranked candidate batch in the wave plan.
 * @typedef {object} ScheduledBatch
 * @property {number} rank
 * @property {number} wave
 * @property {string} id
 * @property {CandidateOrigin} origin
 * @property {string} title
 * @property {string} domain
 * @property {string} stage
 * @property {boolean} held
 * @property {number} gapsClosed
 * @property {number} readerValue
 * @property {number} effortEstimate
 * @property {number} priority
 * @property {string} nextAction
 */

/**
 * Complete wave plan returned by `buildWavePlan`.
 * @typedef {object} WavePlan
 * @property {string} generatedAt
 * @property {number} totalCandidates
 * @property {number} excludedCount
 * @property {Array<{ wave: number, totalGapsClosed: number, totalEffort: number, items: ScheduledBatch[] }>} waves
 * @property {ScheduledBatch[]} ranked
 */

/** Default reader value multipliers by domain / gap kind. */
export const READER_VALUE_WEIGHTS = Object.freeze(/** @type {Record<string, number>} */ ({
  election: 3.0,
  elections: 3.0,
  boundary: 2.5,
  'boundaries-maps': 2.5,
  geodata: 2.5,
  census: 2.5,
  'census-statistics': 2.5,
  statistic: 2.5,
  person: 2.0,
  'body-or-office': 2.0,
  parliaments: 2.0,
  gazettes: 1.8,
  settlement: 1.5,
  'admin-unit': 1.5,
  'place-names': 1.5,
  constituency: 2.2,
  default: 1.0,
}));

/** Base effort estimates by machine-readability class. */
export const EFFORT_BY_READABILITY = Object.freeze(/** @type {Record<string, number>} */ ({
  'structured-api': 1.0,
  'tabular-bulk': 2.0,
  'geospatial-vector': 2.5,
  'html-scrape': 3.5,
  'searchable-pdf': 5.0,
  'scanned-image': 8.0,
  'print-only': 10.0,
}));

/**
 * Pure priority formula: `(gapsClosed * readerValue) / effortEstimate`.
 * Clamps `effortEstimate` to at least `0.1` to avoid division by zero.
 * @param {{ gapsClosed: number, readerValue: number, effortEstimate: number }} input
 * @returns {number}
 */
export function computePriority({ gapsClosed, readerValue, effortEstimate }) {
  const gaps = Number.isFinite(gapsClosed) && gapsClosed > 0 ? gapsClosed : 0;
  const value = Number.isFinite(readerValue) && readerValue > 0 ? readerValue : 0;
  const effort = Number.isFinite(effortEstimate) && effortEstimate > 0 ? Math.max(0.1, effortEstimate) : 1;
  return Math.round(((gaps * value) / effort) * 100) / 100;
}

/**
 * Normalize raw `gaps.json` shapes (array, `{ gaps: [...] }`, or `{ byKind: { ... } }`) into `GapItem[]`.
 * @param {unknown} raw
 * @returns {GapItem[]}
 */
export function normalizeGaps(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return /** @type {GapItem[]} */ (raw);
  if (typeof raw !== 'object') return [];
  const obj = /** @type {Record<string, unknown>} */ (raw);
  if (Array.isArray(obj['gaps'])) return /** @type {GapItem[]} */ (obj['gaps']);
  if (obj['byKind'] && typeof obj['byKind'] === 'object') {
    return Object.entries(/** @type {Record<string, unknown>} */ (obj['byKind'])).map(([kind, count]) => ({
      id: `gap:${kind}`,
      kind,
      domain: kind,
      count: typeof count === 'number' ? count : 1,
    }));
  }
  return [];
}

/** @param {Record<string, unknown>} row */
function isExcludedByFirewall(row) {
  const disclosure = row['disclosure'];
  if (disclosure === 'never') return true;
  const rights = row['rights'];
  if (rights && typeof rights === 'object') {
    const cls = /** @type {Record<string, unknown>} */ (rights)['class'];
    if (cls === 'never-public' || cls === 'personal') return true;
  }
  if (rights === 'restricted') return true;
  return false;
}

/**
 * Pick the dominant domain and reader value from a gap-kind histogram or domain string.
 * @param {string | undefined} domain
 * @param {Record<string, number> | undefined} gapKinds
 * @returns {{ domain: string, readerValue: number }}
 */
function inferDomainAndValue(domain, gapKinds) {
  if (gapKinds && Object.keys(gapKinds).length > 0) {
    let totalWeight = 0;
    let totalCount = 0;
    let topKind = 'default';
    let topCount = -1;
    for (const [k, n] of Object.entries(gapKinds)) {
      const count = Number.isFinite(n) && n > 0 ? n : 0;
      const w = READER_VALUE_WEIGHTS[k] ?? READER_VALUE_WEIGHTS['default'] ?? 1;
      totalWeight += count * w;
      totalCount += count;
      if (count > topCount) { topCount = count; topKind = k; }
    }
    if (totalCount > 0) {
      return { domain: topKind, readerValue: Math.round((totalWeight / totalCount) * 100) / 100 };
    }
  }
  const clean = (domain || 'default').toLowerCase();
  return { domain: clean, readerValue: READER_VALUE_WEIGHTS[clean] ?? READER_VALUE_WEIGHTS['default'] ?? 1 };
}

/**
 * Estimate extraction effort for a candidate based on readability, held status, and current stage.
 * @param {{ machineReadability?: string, held?: boolean, stage?: string, effortEstimate?: number }} input
 * @returns {number}
 */
export function estimateEffort({ machineReadability = 'html-scrape', held = false, stage = '1-identified', effortEstimate }) {
  if (typeof effortEstimate === 'number' && Number.isFinite(effortEstimate) && effortEstimate > 0) {
    return Math.round(effortEstimate * 100) / 100;
  }
  let base = EFFORT_BY_READABILITY[machineReadability] ?? 3.5;
  if (held) base *= 0.65;
  if (stage === 'extracted' || stage === 'cleaned') base *= 0.5;
  else if (stage === 'stored') base *= 0.8;
  return Math.max(0.5, Math.round(base * 100) / 100);
}

/**
 * Build a deterministic, ranked wave plan from read-only `gaps`, `sources`, and `leads`.
 * @param {object} input
 * @param {unknown} [input.gaps]
 * @param {readonly Record<string, unknown>[]} [input.sources]
 * @param {readonly Record<string, unknown>[]} [input.leads]
 * @param {number} [input.maxWaves]
 * @param {number} [input.waveSize]
 * @param {string[]} [input.excludeStages]
 * @param {string} [input.generatedAt]
 * @returns {WavePlan}
 */
export function buildWavePlan({
  gaps = [],
  sources = [],
  leads = [],
  maxWaves = 5,
  waveSize = 10,
  excludeStages = ['live', 'rejected'],
  generatedAt = new Date().toISOString().slice(0, 10),
}) {
  const gapItems = normalizeGaps(gaps);
  /** @type {Map<string, GapItem[]>} */
  const gapsBySource = new Map();
  /** @type {Map<string, GapItem[]>} */
  const gapsByLead = new Map();
  for (const g of gapItems) {
    for (const sid of g.sourceIds ?? []) gapsBySource.set(sid, [...(gapsBySource.get(sid) ?? []), g]);
    for (const lid of g.leadIds ?? []) gapsByLead.set(lid, [...(gapsByLead.get(lid) ?? []), g]);
  }

  const excludedSet = new Set(excludeStages);
  /** @type {Array<Omit<ScheduledBatch, 'rank' | 'wave'>>} */
  const candidates = [];
  let excludedCount = 0;

  // 1. Held sources not yet live
  /** @type {Set<string>} */
  const coveredLeadIds = new Set();
  for (const raw of sources) {
    if (isExcludedByFirewall(raw)) { excludedCount += 1; continue; }
    const id = String(raw['id'] ?? '').trim();
    if (!id) continue;
    const stageObj = /** @type {Record<string, unknown>} */ (raw['stage'] && typeof raw['stage'] === 'object' ? raw['stage'] : {});
    const reached = String(stageObj['reached'] ?? 'unknown');
    if (excludedSet.has(reached)) { excludedCount += 1; continue; }
    const aka = /** @type {Record<string, unknown>} */ (raw['aka'] && typeof raw['aka'] === 'object' ? raw['aka'] : {});
    if (Array.isArray(aka['leads'])) for (const lid of aka['leads']) coveredLeadIds.add(String(lid));

    const matchedGaps = gapsBySource.get(id) ?? [];
    const gapsClosed = matchedGaps.length > 0
      ? matchedGaps.reduce((sum, g) => sum + (g.count ?? 1), 0)
      : (stageObj['extracted'] === 'all' ? 1 : 5);
    const explicitReaderVal = matchedGaps.length > 0
      ? Math.max(...matchedGaps.map((g) => g.readerValue ?? (READER_VALUE_WEIGHTS[g.domain ?? g.kind ?? 'default'] ?? 1)))
      : undefined;
    const inferred = inferDomainAndValue(String(raw['category'] ?? 'default'), undefined);
    const readerValue = explicitReaderVal ?? inferred.readerValue;
    const effortEstimate = estimateEffort({
      machineReadability: typeof raw['machineReadability'] === 'string' ? raw['machineReadability'] : 'tabular-bulk',
      held: reached !== 'not-held',
      stage: reached,
    });
    const priority = computePriority({ gapsClosed, readerValue, effortEstimate });
    const nextAction = reached === 'checked'
      ? 'queue for owner-approved publish batch'
      : reached === 'extracted' || reached === 'cleaned'
        ? 'run <0.5% measured sample audit and domain invariants'
        : reached === 'stored' || reached === 'raw'
          ? 'write ingest plugin and extract structured records'
          : 'verify rights and acquire copy';
    candidates.push({
      id,
      origin: 'held-source',
      title: String(raw['name'] ?? id),
      domain: inferred.domain,
      stage: reached,
      held: reached !== 'not-held',
      gapsClosed,
      readerValue,
      effortEstimate,
      priority,
      nextAction,
    });
  }

  // 2. Unpromoted / open discovery leads
  for (const raw of leads) {
    if (isExcludedByFirewall(raw)) { excludedCount += 1; continue; }
    const id = String(raw['id'] ?? '').trim();
    if (!id || coveredLeadIds.has(id)) { excludedCount += 1; continue; }
    const stage = String(raw['stage'] ?? '1-identified');
    if (excludedSet.has(stage) || (Array.isArray(raw['promoted']) && raw['promoted'].length > 0)) {
      excludedCount += 1;
      continue;
    }
    const matchedGaps = gapsByLead.get(id) ?? [];
    const leadGaps = typeof raw['gapCount'] === 'number'
      ? raw['gapCount']
      : (typeof raw['gap_articles'] === 'number' ? raw['gap_articles'] : 0);
    const gapsClosed = matchedGaps.length > 0
      ? Math.max(leadGaps, matchedGaps.reduce((sum, g) => sum + (g.count ?? 1), 0))
      : Math.max(1, leadGaps);
    const gapKinds = (raw['gapKinds'] && typeof raw['gapKinds'] === 'object')
      ? /** @type {Record<string, number>} */ (raw['gapKinds'])
      : ((raw['gap_kinds'] && typeof raw['gap_kinds'] === 'object')
        ? /** @type {Record<string, number>} */ (raw['gap_kinds'])
        : undefined);
    const inferred = inferDomainAndValue(String(raw['kind'] ?? 'default'), gapKinds);
    const explicitReaderVal = matchedGaps.length > 0
      ? Math.max(...matchedGaps.map((g) => g.readerValue ?? inferred.readerValue))
      : undefined;
    const readerValue = explicitReaderVal ?? inferred.readerValue;
    const held = stage === 'held' || (Array.isArray(raw['held']) && raw['held'].length > 0);
    const effortEstimate = estimateEffort({
      ...(typeof raw['machineReadability'] === 'string' ? { machineReadability: raw['machineReadability'] } : {}),
      held,
      stage,
      ...(typeof raw['effortEstimate'] === 'number' ? { effortEstimate: raw['effortEstimate'] } : {}),
    });
    const priority = computePriority({ gapsClosed, readerValue, effortEstimate });
    candidates.push({
      id,
      origin: 'lead',
      title: String(raw['title'] ?? raw['work'] ?? raw['key'] ?? id),
      domain: inferred.domain,
      stage,
      held,
      gapsClosed,
      readerValue,
      effortEstimate,
      priority,
      nextAction: held ? 'promote held lead to extraction batch' : 'verify rights and acquire source',
    });
  }

  candidates.sort((a, b) => (b.priority - a.priority) || (b.gapsClosed - a.gapsClosed) || a.id.localeCompare(b.id));

  const safeWaveSize = Math.max(1, Math.floor(waveSize));
  const safeMaxWaves = Math.max(1, Math.floor(maxWaves));
  const capped = candidates.slice(0, safeWaveSize * safeMaxWaves);
  /** @type {ScheduledBatch[]} */
  const ranked = capped.map((item, idx) => ({
    rank: idx + 1,
    wave: Math.floor(idx / safeWaveSize) + 1,
    ...item,
  }));

  /** @type {WavePlan['waves']} */
  const waves = [];
  for (let w = 1; w <= safeMaxWaves; w += 1) {
    const items = ranked.filter((r) => r.wave === w);
    if (!items.length) break;
    waves.push({
      wave: w,
      totalGapsClosed: items.reduce((s, x) => s + x.gapsClosed, 0),
      totalEffort: Math.round(items.reduce((s, x) => s + x.effortEstimate, 0) * 100) / 100,
      items,
    });
  }

  return {
    generatedAt,
    totalCandidates: candidates.length,
    excludedCount,
    waves,
    ranked,
  };
}

/**
 * Render a wave plan as crisp Markdown.
 * @param {WavePlan} plan
 * @returns {string}
 */
export function formatWavePlanMarkdown(plan) {
  const esc = (/** @type {unknown} */ v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const lines = [
    '# Gap-driven extraction wave plan',
    '',
    `Generated: ${plan.generatedAt} | Ranked candidates: ${plan.totalCandidates} | Excluded: ${plan.excludedCount}`,
    '',
    'Priority formula: `(gapsClosed * readerValue) / effortEstimate`',
    '',
  ];
  if (!plan.waves.length) {
    lines.push('_No eligible candidates found._', '');
    return lines.join('\n');
  }
  for (const w of plan.waves) {
    lines.push(`## Wave ${w.wave} (${w.items.length} batch${w.items.length === 1 ? '' : 'es'}, ${w.totalGapsClosed} gaps, effort ${w.totalEffort})`, '');
    lines.push('| Rank | ID | Origin | Domain | Stage | Gaps | Value | Effort | Priority | Next Action |');
    lines.push('|---:|---|---|---|---|---:|---:|---:|---:|---|');
    for (const item of w.items) {
      lines.push(`| ${item.rank} | \`${esc(item.id)}\` | ${item.origin} | ${esc(item.domain)} | ${esc(item.stage)} | ${item.gapsClosed} | ${item.readerValue} | ${item.effortEstimate} | **${item.priority}** | ${esc(item.nextAction)} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
