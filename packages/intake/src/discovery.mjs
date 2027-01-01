// @ts-check
/**
 * Multi-channel source discovery engine and deduplicated `leads.jsonl` pipeline.
 *
 * Channels (pluggable via `CHANNEL_ADAPTERS` / `registerChannel`):
 *   - `ckan`                 CKAN portals (`data.gov.ie`, `opendatani.gov.uk`)
 *   - `pxstat-nisra`         CSO PxStat & NISRA Data Portal JSON-stat catalogues
 *   - `legislation-gazettes` legislation.gov.uk, irishstatutebook.ie, Belfast/London Gazette feeds
 *   - `digital-archives`     Internet Archive Advanced Search, HathiTrust/EPPI, OpenAlex open-access DOIs
 *   - `parliaments`          Oireachtas API, NI Assembly Open Data, UK Parliament API
 *   - `bibliography`         Recursive back-of-book bibliography/citation extractor (JSON/Markdown/text)
 *
 * Politeness: all live network channels go through `createPoliteFetcher()`, which checks
 * `neverAsked()`, reads and honours `/robots.txt` (`robotsAllow` + `crawl-delay`), waits at least
 * `MIN_DELAY_MS` between requests, sends `crawlHeaders()`, and stops immediately on HTTP 403/429
 * or a bot challenge (`CrawlRefused`). Never retries or works around refusals.
 *
 * Scoring is pure and deterministic:
 *   `score = gapCoverage * rightsOpennessWeight * machineReadabilityWeight`
 */
import { createHash } from 'node:crypto';
import { crawlHeaders } from '@civgraph/config/node';
import { CrawlRefused, isRefusal, looksLikeChallenge } from './crawl-guard.mjs';
import { neverAsked, readRobots, robotsAllow } from './source-watch.mjs';

export const MIN_DELAY_MS = 2000;
const MAX_DELAY_MS = 60_000;
const TIMEOUT_MS = 45_000;

/** @typedef {'site' | 'dataset' | 'table' | 'statute' | 'archive' | 'parliament' | 'book' | 'paper'} LeadKind */
/** @typedef {'1-identified' | '2-triage' | 'held' | 'rejected'} LeadStage */
/** @typedef {'ckan' | 'pxstat-nisra' | 'legislation-gazettes' | 'digital-archives' | 'parliaments' | 'bibliography' | 'inline-citation'} DiscoveryChannel */
/** @typedef {'open-public' | 'crown-expired' | 'credit-required' | 'facts-only' | 'unknown' | 'restricted'} LeadRights */
/** @typedef {'structured-api' | 'geospatial-vector' | 'tabular-bulk' | 'html-scrape' | 'searchable-pdf' | 'scanned-image' | 'print-only'} MachineReadability */

/**
 * Deduplication keys on a lead row, matching `leads.jsonl` conventions.
 * @typedef {object} DedupKeys
 * @property {string} kind
 * @property {string} key
 * @property {string} [domain]
 * @property {string} [url]
 * @property {string} [doi]
 * @property {string} [isbn]
 */

/**
 * One normalized row of `leads.jsonl`. Extra fields from existing lines are preserved on merge.
 * @typedef {object} LeadRecord
 * @property {string} id
 * @property {LeadKind | string} kind
 * @property {string} key
 * @property {DedupKeys} dedupKeys
 * @property {LeadStage | string} stage
 * @property {DiscoveryChannel | string} channel
 * @property {number} score
 * @property {LeadRights | string} rights
 * @property {MachineReadability | string} machineReadability
 * @property {number} gapCount
 * @property {string} [domain]
 * @property {string} [title]
 * @property {string} [publisher]
 * @property {string} [url]
 * @property {string[]} [held]
 * @property {false | string[]} [promoted]
 * @property {string[]} [seenIn]
 * @property {string[]} [altChannels]
 * @property {Record<string, number>} [gapKinds]
 * @property {string[]} [annotation]
 * @property {string} [discoveredAt]
 * @property {number} [gap_articles]
 */

/**
 * @typedef {object} PoliteResponse
 * @property {boolean} ok
 * @property {number} status
 * @property {string} url
 * @property {string} text
 * @property {boolean} [barred]
 * @property {string} [reason]
 */

/**
 * @typedef {object} FetchDeps
 * @property {(url: string, init: { method: string, headers: Record<string, string>, redirect: 'follow', signal: AbortSignal }) => Promise<{ status: number, ok: boolean, text: () => Promise<string> }>} fetch
 * @property {(ms: number) => Promise<void>} sleep
 * @property {number} [minDelayMs]
 * @property {boolean} [respectNeverAsked]
 * @property {(line: string) => void} [log]
 */

/**
 * @typedef {object} ChannelContext
 * @property {boolean} live
 * @property {string} [query]
 * @property {number} [limit]
 * @property {string} [today]
 * @property {string[]} [sources]       Local bibliography text/markdown/json inputs for `bibliography`
 * @property {number} [maxDepth]        Max recursion depth for `bibliography`
 * @property {(url: string, accept?: string) => Promise<PoliteResponse>} politeGet
 * @property {(line: string) => void} [log]
 */

/**
 * @typedef {object} ChannelResult
 * @property {DiscoveryChannel | string} channel
 * @property {boolean} dryRun
 * @property {string[]} plannedUrls
 * @property {LeadRecord[]} leads
 * @property {string[]} notes
 */

/**
 * @typedef {object} ChannelAdapter
 * @property {DiscoveryChannel | string} name
 * @property {string} description
 * @property {(ctx: ChannelContext) => Promise<ChannelResult>} discover
 */

/** Rights openness weights in [0, 1] used by `scoreLead`. */
export const RIGHTS_OPENNESS_WEIGHTS = Object.freeze(/** @type {Record<LeadRights, number>} */ ({
  'open-public': 1.0,
  'crown-expired': 0.95,
  'credit-required': 0.8,
  'facts-only': 0.65,
  unknown: 0.5,
  restricted: 0.15,
}));

/** Machine-readability weights in [0, 1] used by `scoreLead`. */
export const MACHINE_READABILITY_WEIGHTS = Object.freeze(/** @type {Record<MachineReadability, number>} */ ({
  'structured-api': 1.0,
  'geospatial-vector': 0.95,
  'tabular-bulk': 0.9,
  'html-scrape': 0.65,
  'searchable-pdf': 0.55,
  'scanned-image': 0.35,
  'print-only': 0.25,
}));

/**
 * Composite lead score: `gapCoverage * rightsOpennessWeight * machineReadabilityWeight`.
 * Pure and deterministic, rounded to 2 decimal places.
 * @param {{ gapCoverage?: number, gapCount?: number, rights?: string, machineReadability?: string }} input
 * @returns {number}
 */
export function scoreLead({ gapCoverage, gapCount, rights = 'unknown', machineReadability = 'html-scrape' }) {
  const rawCoverage = gapCoverage ?? gapCount ?? 1;
  const coverage = Number.isFinite(rawCoverage) && rawCoverage >= 0 ? rawCoverage : 0;
  const rightsWeight = RIGHTS_OPENNESS_WEIGHTS[/** @type {LeadRights} */ (rights)] ?? RIGHTS_OPENNESS_WEIGHTS.unknown;
  const readabilityWeight = MACHINE_READABILITY_WEIGHTS[/** @type {MachineReadability} */ (machineReadability)] ?? MACHINE_READABILITY_WEIGHTS['html-scrape'];
  return Math.round(coverage * rightsWeight * readabilityWeight * 100) / 100;
}

/** @param {string | undefined} raw */
export function normalizeDomain(raw) {
  if (!raw) return '';
  try {
    const parsed = raw.includes('://') ? new URL(raw) : new URL(`https://${raw}`);
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return raw.trim().toLowerCase().replace(/^www\./, '').replace(/\/.*$/, '');
  }
}

/** @param {string | undefined} raw */
export function normalizeUrl(raw) {
  if (!raw) return '';
  try {
    const u = new URL(raw.trim());
    u.hash = '';
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
    const pathname = u.pathname.replace(/\/+$/, '') || '/';
    return `${u.protocol}//${u.hostname}${pathname}${u.search}`;
  } catch {
    return raw.trim();
  }
}

/** @param {string} raw */
const slugifyKey = (raw) => raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)
  || createHash('sha256').update(raw).digest('hex').slice(0, 12);

/**
 * Infer normalized rights from a licence string or URL.
 * @param {string | null | undefined} licence
 * @returns {LeadRights}
 */
export function inferRights(licence) {
  const s = String(licence ?? '').toLowerCase();
  if (!s) return 'unknown';
  if (/cc0|cc-by|cc by|ogl|open government|open parliament|opl|psi|odbl|public domain|open-public/.test(s)) return 'open-public';
  if (/crown.*expired|copyright.*expired/.test(s)) return 'crown-expired';
  if (/credit|attribution/.test(s)) return 'credit-required';
  if (/restrict|private|confidential|personal|never/.test(s)) return 'restricted';
  if (/copyright|all rights reserved|subscription/.test(s)) return 'facts-only';
  return 'unknown';
}

/**
 * Infer machine readability from format tokens (e.g. CKAN resource formats).
 * @param {readonly string[]} formats
 * @returns {MachineReadability}
 */
export function inferMachineReadability(formats) {
  const joined = formats.map((f) => String(f ?? '').toLowerCase()).join(' ');
  if (/\b(api|json-stat|pxstat|sparql|xml|atom|json)\b/.test(joined)) return 'structured-api';
  if (/\b(geojson|gpkg|geopackage|fgb|flatgeobuf|shp|shapefile|kml|gml|wfs)\b/.test(joined)) return 'geospatial-vector';
  if (/\b(csv|tsv|xlsx|xls|ods|parquet|px)\b/.test(joined)) return 'tabular-bulk';
  if (/\bpdf\b/.test(joined)) return 'searchable-pdf';
  if (/\b(tif|tiff|jpg|jpeg|png|djvu|scan)\b/.test(joined)) return 'scanned-image';
  if (/\bprint\b/.test(joined)) return 'print-only';
  return 'html-scrape';
}

/**
 * Build a normalized `LeadRecord` with deterministic score and deduplication keys.
 * @param {Partial<LeadRecord> & { id: string, kind: LeadKind | string, key: string, channel: DiscoveryChannel | string }} input
 * @returns {LeadRecord}
 */
export function createLead(input) {
  const domain = input.domain ? normalizeDomain(input.domain) : (input.url ? normalizeDomain(input.url) : '');
  const rights = input.rights ?? 'unknown';
  const machineReadability = input.machineReadability ?? 'html-scrape';
  const gapCount = typeof input.gapCount === 'number' && Number.isFinite(input.gapCount) && input.gapCount >= 0
    ? Math.round(input.gapCount)
    : (typeof input.gap_articles === 'number' && Number.isFinite(input.gap_articles) ? Math.round(input.gap_articles) : 1);
  const url = input.url ? normalizeUrl(input.url) : undefined;
  /** @type {DedupKeys} */
  const dedupKeys = {
    kind: String(input.kind),
    key: String(input.key).toLowerCase(),
    ...(domain ? { domain } : {}),
    ...(url ? { url } : {}),
    ...(input.dedupKeys?.doi ? { doi: input.dedupKeys.doi.toLowerCase().trim() } : {}),
    ...(input.dedupKeys?.isbn ? { isbn: input.dedupKeys.isbn.replace(/[^0-9Xx]/g, '').toUpperCase() } : {}),
  };
  const score = typeof input.score === 'number' && Number.isFinite(input.score)
    ? input.score
    : scoreLead({ gapCount, rights, machineReadability });
  /** @type {LeadStage | string} */
  const stage = input.stage ?? ((input.held && input.held.length > 0) ? 'held' : '1-identified');
  return {
    id: input.id,
    kind: input.kind,
    key: input.key,
    dedupKeys,
    stage,
    channel: input.channel,
    score,
    rights,
    machineReadability,
    gapCount,
    ...(domain ? { domain } : {}),
    ...(input.title ? { title: input.title } : {}),
    ...(input.publisher ? { publisher: input.publisher } : {}),
    ...(url ? { url } : {}),
    held: Array.isArray(input.held) ? [...new Set(input.held)] : [],
    promoted: input.promoted ?? false,
    ...(input.seenIn ? { seenIn: [...new Set(input.seenIn)] } : {}),
    ...(input.altChannels ? { altChannels: [...new Set(input.altChannels)] } : {}),
    ...(input.gapKinds ? { gapKinds: input.gapKinds } : {}),
    ...(input.annotation ? { annotation: input.annotation } : {}),
    ...(input.discoveredAt ? { discoveredAt: input.discoveredAt } : {}),
  };
}

/**
 * Canonical deduplication signatures for a lead row.
 * @param {Partial<LeadRecord>} lead
 * @returns {string[]}
 */
export function dedupSignatures(lead) {
  /** @type {Set<string>} */
  const sigs = new Set();
  if (lead.id) sigs.add(`id:${lead.id.toLowerCase()}`);
  const dk = lead.dedupKeys;
  const kind = String(dk?.kind ?? lead.kind ?? '').toLowerCase();
  const key = String(dk?.key ?? lead.key ?? '').toLowerCase();
  if (kind && key) sigs.add(`kk:${kind}:${key}`);
  if (dk?.doi) sigs.add(`doi:${dk.doi.toLowerCase().trim()}`);
  if (dk?.isbn) sigs.add(`isbn:${dk.isbn.replace(/[^0-9Xx]/g, '').toUpperCase()}`);
  const url = dk?.url ?? lead.url;
  if (url) sigs.add(`url:${normalizeUrl(url)}`);
  if (kind === 'site') {
    const dom = normalizeDomain(dk?.domain ?? lead.domain ?? key);
    if (dom) sigs.add(`site:${dom}`);
  }
  return [...sigs];
}

/**
 * Merge incoming leads into existing leads with deterministic deduplication.
 * Preserves existing `id`, `held`, `promoted`, and `stage: 'held'`, and keeps extra legacy fields.
 * @param {readonly Record<string, unknown>[]} existing
 * @param {readonly LeadRecord[]} incoming
 * @returns {{ leads: Record<string, unknown>[], added: number, merged: number, total: number }}
 */
export function mergeLeads(existing, incoming) {
  /** @type {Record<string, unknown>[]} */
  const out = existing.map((row) => ({ ...row }));
  /** @type {Map<string, number>} signature -> index in `out` */
  const index = new Map();
  const indexRow = (/** @type {Record<string, unknown>} */ row, /** @type {number} */ idx) => {
    for (const sig of dedupSignatures(/** @type {Partial<LeadRecord>} */ (row))) {
      if (!index.has(sig)) index.set(sig, idx);
    }
  };
  out.forEach((row, idx) => indexRow(row, idx));

  let added = 0;
  let merged = 0;
  for (const raw of incoming) {
    const lead = createLead(raw);
    const sigs = dedupSignatures(lead);
    const matchIdx = sigs.map((s) => index.get(s)).find((i) => i !== undefined);
    if (matchIdx === undefined) {
      const nextIdx = out.length;
      out.push(/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (lead)));
      indexRow(/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (lead)), nextIdx);
      added += 1;
      continue;
    }
    const prev = /** @type {Record<string, unknown>} */ (out[matchIdx]);
    const prevGap = typeof prev['gapCount'] === 'number'
      ? prev['gapCount']
      : (typeof prev['gap_articles'] === 'number' ? prev['gap_articles'] : 0);
    const nextGap = Math.max(prevGap, lead.gapCount);
    const prevScore = typeof prev['score'] === 'number' ? prev['score'] : 0;
    const prevHeld = Array.isArray(prev['held']) ? /** @type {string[]} */ (prev['held']) : [];
    const mergedHeld = [...new Set([...prevHeld, ...(lead.held ?? [])])];
    const prevSeen = Array.isArray(prev['seenIn']) ? /** @type {string[]} */ (prev['seenIn']) : [];
    const mergedSeen = [...new Set([...prevSeen, ...(lead.seenIn ?? [])])].sort();
    const prevChannel = typeof prev['channel'] === 'string' ? prev['channel'] : lead.channel;
    const prevAlts = Array.isArray(prev['altChannels']) ? /** @type {string[]} */ (prev['altChannels']) : [];
    const altChannels = [...new Set([...prevAlts, ...(prevChannel !== lead.channel ? [lead.channel] : [])])].sort();
    const prevDedup = (prev['dedupKeys'] && typeof prev['dedupKeys'] === 'object') ? /** @type {Record<string, unknown>} */ (prev['dedupKeys']) : {};
    const nextStage = prev['stage'] === 'held' || mergedHeld.length > 0 ? 'held' : (typeof prev['stage'] === 'string' ? prev['stage'] : lead.stage);
    const combined = {
      ...prev,
      dedupKeys: { ...lead.dedupKeys, ...prevDedup },
      stage: nextStage,
      score: Math.max(prevScore, lead.score),
      rights: prev['rights'] && prev['rights'] !== 'unknown' ? prev['rights'] : lead.rights,
      machineReadability: prev['machineReadability'] ?? lead.machineReadability,
      gapCount: nextGap,
      held: mergedHeld,
      ...(mergedSeen.length ? { seenIn: mergedSeen } : {}),
      ...(altChannels.length ? { altChannels } : {}),
      ...(!prev['title'] && lead.title ? { title: lead.title } : {}),
      ...(!prev['publisher'] && lead.publisher ? { publisher: lead.publisher } : {}),
      ...(!prev['url'] && lead.url ? { url: lead.url } : {}),
    };
    out[matchIdx] = combined;
    indexRow(combined, matchIdx);
    merged += 1;
  }

  out.sort((a, b) => (Number(b['score'] ?? 0) - Number(a['score'] ?? 0)) || String(a['id'] ?? '').localeCompare(String(b['id'] ?? '')));
  return { leads: out, added, merged, total: out.length };
}

/**
 * Parse JSONL text into lead records (skipping blank lines).
 * @param {string} text
 * @returns {Record<string, unknown>[]}
 */
export function parseLeadsJsonl(text) {
  return text.split(/\r?\n/).filter((line) => line.trim()).map((line) => JSON.parse(line));
}

/**
 * Serialize lead records as deterministic JSONL.
 * @param {readonly Record<string, unknown>[]} leads
 * @returns {string}
 */
export function serializeLeadsJsonl(leads) {
  return leads.length ? `${leads.map((l) => JSON.stringify(l)).join('\n')}\n` : '';
}

/**
 * Polite single-threaded HTTP fetcher with robots.txt cache, rate limiting, and CrawlRefused guard.
 * @param {FetchDeps} deps
 */
export function createPoliteFetcher(deps) {
  const minDelayMs = Math.max(MIN_DELAY_MS, deps.minDelayMs ?? MIN_DELAY_MS);
  const respectNeverAsked = deps.respectNeverAsked ?? true;
  /** @type {Map<string, { rules: import('./source-watch.mjs').RobotRules, delayMs: number } | null>} */
  const robotsCache = new Map();
  let requests = 0;

  /** @param {string} origin */
  async function loadRobots(origin) {
    if (robotsCache.has(origin)) return robotsCache.get(origin) ?? null;
    if (requests > 0) await deps.sleep(minDelayMs);
    requests += 1;
    try {
      const res = await deps.fetch(`${origin}/robots.txt`, {
        method: 'GET',
        headers: crawlHeaders({ Accept: 'text/plain' }, { url: `${origin}/robots.txt` }),
        redirect: 'follow',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (isRefusal(res.status)) throw new CrawlRefused(`robots.txt HTTP ${res.status}`, res.status, `${origin}/robots.txt`);
      const text = res.ok ? await res.text() : '';
      const parsed = readRobots(text);
      robotsCache.set(origin, parsed);
      return parsed;
    } catch (e) {
      if (e instanceof CrawlRefused) throw e;
      robotsCache.set(origin, null);
      return null;
    }
  }

  /**
   * @param {string} url
   * @param {string} [accept]
   * @returns {Promise<PoliteResponse>}
   */
  async function politeGet(url, accept = 'application/json, application/atom+xml, text/xml;q=0.9, */*;q=0.5') {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') {
      return { ok: false, status: 0, url, text: '', barred: true, reason: `refused non-https URL: ${url}` };
    }
    if (respectNeverAsked && neverAsked(parsed.hostname)) {
      return { ok: false, status: 0, url, text: '', barred: true, reason: `${parsed.hostname} is on NEVER_ASKED` };
    }
    const robots = await loadRobots(parsed.origin);
    if (robots && !robotsAllow(robots.rules, `${parsed.pathname}${parsed.search}`)) {
      return { ok: false, status: 0, url, text: '', barred: true, reason: `${parsed.hostname} robots.txt disallows ${parsed.pathname}` };
    }
    const waitMs = Math.min(MAX_DELAY_MS, Math.max(minDelayMs, robots?.delayMs ?? 0));
    if (requests > 0) await deps.sleep(waitMs);
    requests += 1;
    deps.log?.(`GET ${url}`);
    const res = await deps.fetch(url, {
      method: 'GET',
      headers: crawlHeaders({ Accept: accept }, { url }),
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (isRefusal(res.status)) throw new CrawlRefused(`HTTP ${res.status}`, res.status, url);
    const text = await res.text();
    if (looksLikeChallenge(text)) throw new CrawlRefused('bot challenge or CAPTCHA in answer', res.status, url);
    return { ok: res.ok, status: res.status, url, text };
  }

  return { politeGet, requestCount: () => requests };
}

// ------------------------------------------------------------------ Channel adapters

/**
 * Parse a CKAN `package_search` response body into normalized leads.
 * @param {string} body @param {string} portalHost @param {string} [discoveredAt]
 * @returns {LeadRecord[]}
 */
export function parseCkanLeads(body, portalHost, discoveredAt) {
  const doc = /** @type {{ success?: boolean, result?: { results?: Array<Record<string, unknown>> } }} */ (JSON.parse(body));
  const results = Array.isArray(doc?.result?.results) ? doc.result.results : [];
  return results.flatMap((pkg) => {
    const slug = typeof pkg['name'] === 'string' ? pkg['name'] : '';
    if (!slug) return [];
    const resources = Array.isArray(pkg['resources']) ? /** @type {Array<Record<string, unknown>>} */ (pkg['resources']) : [];
    const formats = resources.map((r) => String(r['format'] ?? ''));
    const licence = String(pkg['license_title'] ?? pkg['license_url'] ?? '');
    const org = /** @type {{ title?: string, name?: string } | null} */ (pkg['organization'] && typeof pkg['organization'] === 'object' ? pkg['organization'] : null);
    const url = `https://${portalHost}/dataset/${slug}`;
    return [createLead({
      id: `ckan:${portalHost}:${slug}`,
      kind: 'dataset',
      key: `${portalHost}/${slug}`,
      channel: 'ckan',
      domain: portalHost,
      title: typeof pkg['title'] === 'string' ? pkg['title'].trim() : slug,
      ...(org?.title || org?.name ? { publisher: String(org.title || org.name).trim() } : {}),
      url,
      rights: inferRights(licence),
      machineReadability: inferMachineReadability(formats),
      gapCount: 1,
      ...(discoveredAt ? { discoveredAt } : {}),
    })];
  });
}

/**
 * Parse a CSO PxStat or NISRA PxStat ReadCollection JSON payload into normalized leads.
 * @param {string} body @param {string} portalKey @param {string} host @param {string} [discoveredAt]
 * @returns {LeadRecord[]}
 */
export function parsePxstatLeads(body, portalKey, host, discoveredAt) {
  const doc = /** @type {{ link?: { item?: Array<Record<string, unknown>> }, result?: { link?: { item?: Array<Record<string, unknown>> } } }} */ (JSON.parse(body));
  const items = doc?.link?.item ?? doc?.result?.link?.item ?? [];
  return items.flatMap((item) => {
    const ext = /** @type {Record<string, unknown>} */ (item['extension'] && typeof item['extension'] === 'object' ? item['extension'] : {});
    const matrix = String(ext['matrix'] ?? item['id'] ?? '').trim();
    if (!matrix) return [];
    const label = String(item['label'] ?? matrix).trim();
    const href = typeof item['href'] === 'string' ? item['href'] : `https://${host}/table/${matrix}`;
    return [createLead({
      id: `pxstat:${portalKey}:${matrix.toLowerCase()}`,
      kind: 'table',
      key: `${portalKey}:${matrix}`,
      channel: 'pxstat-nisra',
      domain: host,
      title: label,
      publisher: portalKey === 'cso' ? 'Central Statistics Office' : 'NISRA',
      url: href,
      rights: 'open-public',
      machineReadability: 'structured-api',
      gapCount: 1,
      ...(discoveredAt ? { discoveredAt } : {}),
    })];
  });
}

/**
 * Parse an Atom/RSS feed (legislation.gov.uk, Belfast/London Gazette) or JSON listing into leads.
 * @param {string} body @param {string} sourceKey @param {string} host @param {string} [discoveredAt]
 * @returns {LeadRecord[]}
 */
export function parseLegislationGazetteLeads(body, sourceKey, host, discoveredAt) {
  const trimmed = body.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = /** @type {Record<string, unknown> | Array<Record<string, unknown>>} */ (JSON.parse(trimmed));
    const entries = Array.isArray(parsed)
      ? parsed
      : (Array.isArray(parsed['entry']) ? /** @type {Array<Record<string, unknown>>} */ (parsed['entry'])
        : Array.isArray(parsed['results']) ? /** @type {Array<Record<string, unknown>>} */ (parsed['results']) : []);
    return entries.flatMap((e) => {
      const title = String(e['title'] ?? '').trim();
      const rawUrl = String(e['id'] ?? e['url'] ?? e['href'] ?? '').trim();
      if (!title && !rawUrl) return [];
      const key = slugifyKey(rawUrl || title);
      return [createLead({
        id: `legislation:${sourceKey}:${key}`,
        kind: 'statute',
        key: `${sourceKey}:${key}`,
        channel: 'legislation-gazettes',
        domain: host,
        title: title || key,
        publisher: host,
        ...(rawUrl.startsWith('http') ? { url: rawUrl } : {}),
        rights: 'open-public',
        machineReadability: 'structured-api',
        gapCount: 1,
        ...(discoveredAt ? { discoveredAt } : {}),
      })];
    });
  }
  /** @type {LeadRecord[]} */
  const leads = [];
  for (const match of body.matchAll(/<entry\b[\s\S]*?<\/entry>|<item\b[\s\S]*?<\/item>/gi)) {
    const block = match[0];
    const title = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(block)?.[1] ?? '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').trim();
    const linkHref = /<link[^>]+href=["']([^"']+)["']/i.exec(block)?.[1]
      ?? /<link[^>]*>([^<]+)<\/link>/i.exec(block)?.[1]
      ?? /<id[^>]*>([^<]+)<\/id>/i.exec(block)?.[1]
      ?? '';
    const cleanUrl = linkHref.trim();
    if (!title && !cleanUrl) continue;
    const key = slugifyKey(cleanUrl || title);
    leads.push(createLead({
      id: `legislation:${sourceKey}:${key}`,
      kind: 'statute',
      key: `${sourceKey}:${key}`,
      channel: 'legislation-gazettes',
      domain: host,
      title: title || key,
      publisher: host,
      ...(cleanUrl.startsWith('http') ? { url: cleanUrl } : {}),
      rights: 'open-public',
      machineReadability: 'structured-api',
      gapCount: 1,
      ...(discoveredAt ? { discoveredAt } : {}),
    }));
  }
  return leads;
}

/**
 * Parse Internet Archive Advanced Search, HathiTrust/EPPI, or OpenAlex works JSON into leads.
 * @param {string} body @param {'ia' | 'hathitrust' | 'openalex'} provider @param {string} [discoveredAt]
 * @returns {LeadRecord[]}
 */
export function parseDigitalArchiveLeads(body, provider, discoveredAt) {
  const doc = /** @type {Record<string, unknown>} */ (JSON.parse(body));
  if (provider === 'ia') {
    const response = /** @type {{ docs?: Array<Record<string, unknown>> } | undefined} */ (doc['response']);
    const docs = Array.isArray(response?.docs) ? response.docs : [];
    return docs.flatMap((item) => {
      const identifier = String(item['identifier'] ?? '').trim();
      if (!identifier) return [];
      const title = String(item['title'] ?? identifier).trim();
      const publisher = Array.isArray(item['publisher']) ? String(item['publisher'][0] ?? '') : String(item['publisher'] ?? '');
      const rights = inferRights(String(item['licenseurl'] ?? item['rights'] ?? 'public domain'));
      return [createLead({
        id: `archive:ia:${identifier.toLowerCase()}`,
        kind: 'archive',
        key: `ia:${identifier}`,
        channel: 'digital-archives',
        domain: 'archive.org',
        title,
        ...(publisher ? { publisher } : {}),
        url: `https://archive.org/details/${identifier}`,
        rights,
        machineReadability: 'searchable-pdf',
        gapCount: 1,
        ...(discoveredAt ? { discoveredAt } : {}),
      })];
    });
  }
  if (provider === 'openalex') {
    const results = Array.isArray(doc['results']) ? /** @type {Array<Record<string, unknown>>} */ (doc['results']) : [];
    return results.flatMap((work) => {
      const rawDoi = String(work['doi'] ?? '').replace(/^https?:\/\/doi\.org\//i, '').trim();
      const oaId = String(work['id'] ?? '').trim();
      const title = String(work['title'] ?? work['display_name'] ?? '').trim();
      if (!rawDoi && !oaId) return [];
      const key = rawDoi ? rawDoi.toLowerCase() : slugifyKey(oaId);
      const oa = /** @type {{ is_oa?: boolean, oa_url?: string } | undefined} */ (work['open_access']);
      const url = oa?.oa_url || (rawDoi ? `https://doi.org/${rawDoi}` : oaId);
      return [createLead({
        id: rawDoi ? `doi:${rawDoi.toLowerCase()}` : `archive:openalex:${key}`,
        kind: 'paper',
        key,
        dedupKeys: { kind: 'paper', key, ...(rawDoi ? { doi: rawDoi.toLowerCase() } : {}) },
        channel: 'digital-archives',
        domain: normalizeDomain(url) || 'openalex.org',
        title: title || key,
        url,
        rights: oa?.is_oa ? 'open-public' : 'facts-only',
        machineReadability: 'searchable-pdf',
        gapCount: 1,
        ...(discoveredAt ? { discoveredAt } : {}),
      })];
    });
  }
  // HathiTrust / EPPI catalogue JSON
  const records = Array.isArray(doc['records']) ? /** @type {Array<Record<string, unknown>>} */ (doc['records'])
    : Array.isArray(doc['items']) ? /** @type {Array<Record<string, unknown>>} */ (doc['items']) : [];
  return records.flatMap((rec) => {
    const id = String(rec['id'] ?? rec['htid'] ?? '').trim();
    const title = String(rec['title'] ?? id).trim();
    const url = String(rec['url'] ?? rec['recordURL'] ?? '').trim();
    if (!id && !url) return [];
    const key = slugifyKey(id || url);
    return [createLead({
      id: `archive:hathitrust:${key}`,
      kind: 'archive',
      key: `hathitrust:${key}`,
      channel: 'digital-archives',
      domain: normalizeDomain(url) || 'babel.hathitrust.org',
      title: title || key,
      ...(url ? { url } : {}),
      rights: inferRights(String(rec['rights'] ?? rec['usRightsString'] ?? 'public domain')),
      machineReadability: 'searchable-pdf',
      gapCount: 1,
      ...(discoveredAt ? { discoveredAt } : {}),
    })];
  });
}

/**
 * Parse parliamentary API JSON (Oireachtas, NI Assembly, UK Parliament) into leads.
 * @param {string} body @param {'oireachtas' | 'ni-assembly' | 'uk-parliament'} source @param {string} host @param {string} [discoveredAt]
 * @returns {LeadRecord[]}
 */
export function parseParliamentLeads(body, source, host, discoveredAt) {
  const doc = /** @type {Record<string, unknown>} */ (JSON.parse(body));
  const rawItems = Array.isArray(doc['results']) ? /** @type {Array<Record<string, unknown>>} */ (doc['results'])
    : Array.isArray(doc['items']) ? /** @type {Array<Record<string, unknown>>} */ (doc['items'])
      : Array.isArray(doc['value']) ? /** @type {Array<Record<string, unknown>>} */ (doc['value']) : [];
  return rawItems.flatMap((item) => {
    const nested = /** @type {Record<string, unknown>} */ (
      (item['bill'] && typeof item['bill'] === 'object' ? item['bill']
        : item['debateRecord'] && typeof item['debateRecord'] === 'object' ? item['debateRecord']
          : item['value'] && typeof item['value'] === 'object' ? item['value'] : item)
    );
    const idRaw = String(nested['uri'] ?? nested['id'] ?? nested['billNo'] ?? nested['slug'] ?? '').trim();
    const title = String(nested['shortTitleEn'] ?? nested['title'] ?? nested['name'] ?? idRaw).trim();
    if (!idRaw && !title) return [];
    const key = slugifyKey(idRaw || title);
    const url = typeof nested['uri'] === 'string' && nested['uri'].startsWith('http')
      ? nested['uri']
      : (typeof nested['url'] === 'string' ? nested['url'] : `https://${host}/${key}`);
    return [createLead({
      id: `parliament:${source}:${key}`,
      kind: 'parliament',
      key: `${source}:${key}`,
      channel: 'parliaments',
      domain: host,
      title: title || key,
      publisher: host,
      url,
      rights: 'open-public',
      machineReadability: 'structured-api',
      gapCount: 1,
      ...(discoveredAt ? { discoveredAt } : {}),
    })];
  });
}

const DOI_RE = /\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/g;
const ISBN_RE = /\bISBN(?:-1[03])?:?\s*([0-9][0-9\- ]{8,16}[0-9Xx])\b/gi;
const URL_RE = /\bhttps:\/\/[^\s<>)"'\]]+/g;
const BOOK_LINE_RE = /^[-*•\d.)\s]*([A-Z][^(\n]{2,80}?)\s*\((\d{4}[a-z]?)\)\.\s+([^.\n]{4,180})\.(?:\s+([^.\n]{2,100}))?/;

/**
 * Recursive back-of-book bibliography & citation extractor from local JSON, Markdown, or plain text.
 * Extracts DOIs, ISBNs, URLs, structured book citations, and recurses through nested `citations` /
 * `bibliography` arrays in JSON records up to `maxDepth`.
 * @param {string} content
 * @param {{ seenIn?: string, maxDepth?: number, discoveredAt?: string }} [opts]
 * @returns {LeadRecord[]}
 */
export function extractBibliographyLeads(content, { seenIn = 'bibliography', maxDepth = 3, discoveredAt } = {}) {
  /** @type {LeadRecord[]} */
  const rawLeads = [];

  /** @param {unknown} node @param {number} depth @param {string} origin */
  function walkJson(node, depth, origin) {
    if (depth > maxDepth || node === null || node === undefined) return;
    if (Array.isArray(node)) {
      for (const item of node) walkJson(item, depth, origin);
      return;
    }
    if (typeof node === 'string') {
      extractFromText(node, origin);
      return;
    }
    if (typeof node !== 'object') return;
    const obj = /** @type {Record<string, unknown>} */ (node);
    const title = typeof obj['title'] === 'string' ? obj['title'].trim() : '';
    const doi = typeof obj['doi'] === 'string' ? obj['doi'].replace(/^https?:\/\/doi\.org\//i, '').trim().toLowerCase() : '';
    const isbn = typeof obj['isbn'] === 'string' ? obj['isbn'].replace(/[^0-9Xx]/g, '').toUpperCase() : '';
    const url = typeof obj['url'] === 'string' ? normalizeUrl(obj['url']) : '';
    const publisher = typeof obj['publisher'] === 'string' ? obj['publisher'].trim() : '';
    const author = typeof obj['author'] === 'string' ? obj['author'].trim() : '';
    if (title || doi || isbn || url) {
      const kind = doi ? 'paper' : isbn ? 'book' : (url && !title ? 'site' : 'book');
      const key = doi || isbn || (url ? normalizeDomain(url) : slugifyKey(`${author}-${title}`));
      const id = doi ? `doi:${doi}` : isbn ? `isbn:${isbn}` : (kind === 'site' ? `site:${key}` : `book:${key}`);
      rawLeads.push(createLead({
        id,
        kind,
        key,
        dedupKeys: { kind, key, ...(doi ? { doi } : {}), ...(isbn ? { isbn } : {}), ...(url ? { url } : {}) },
        channel: 'bibliography',
        title: title || key,
        ...(publisher ? { publisher } : {}),
        ...(url ? { url } : {}),
        rights: inferRights(typeof obj['licence'] === 'string' ? obj['licence'] : typeof obj['rights'] === 'string' ? obj['rights'] : ''),
        machineReadability: url ? 'html-scrape' : 'print-only',
        gapCount: typeof obj['gapCount'] === 'number' ? obj['gapCount'] : 1,
        seenIn: [origin],
        ...(discoveredAt ? { discoveredAt } : {}),
      }));
    }
    const nextOrigin = title || origin;
    for (const field of ['citations', 'bibliography', 'references', 'sources', 'works']) {
      if (obj[field]) walkJson(obj[field], depth + 1, nextOrigin);
    }
  }

  /** @param {string} text @param {string} origin */
  function extractFromText(text, origin) {
    for (const match of text.matchAll(DOI_RE)) {
      const doi = /** @type {string} */ (match[1]).replace(/[.,;:]+$/, '').toLowerCase();
      rawLeads.push(createLead({
        id: `doi:${doi}`,
        kind: 'paper',
        key: doi,
        dedupKeys: { kind: 'paper', key: doi, doi },
        channel: 'bibliography',
        url: `https://doi.org/${doi}`,
        rights: 'unknown',
        machineReadability: 'searchable-pdf',
        gapCount: 1,
        seenIn: [origin],
        ...(discoveredAt ? { discoveredAt } : {}),
      }));
    }
    for (const match of text.matchAll(ISBN_RE)) {
      const isbn = /** @type {string} */ (match[1]).replace(/[^0-9Xx]/g, '').toUpperCase();
      if (isbn.length !== 10 && isbn.length !== 13) continue;
      rawLeads.push(createLead({
        id: `isbn:${isbn}`,
        kind: 'book',
        key: isbn,
        dedupKeys: { kind: 'book', key: isbn, isbn },
        channel: 'bibliography',
        rights: 'facts-only',
        machineReadability: 'print-only',
        gapCount: 1,
        seenIn: [origin],
        ...(discoveredAt ? { discoveredAt } : {}),
      }));
    }
    for (const match of text.matchAll(URL_RE)) {
      const clean = normalizeUrl(match[0].replace(/[.,;:]+$/, ''));
      const dom = normalizeDomain(clean);
      if (!dom || dom === 'doi.org') continue;
      rawLeads.push(createLead({
        id: `site:${dom}`,
        kind: 'site',
        key: dom,
        dedupKeys: { kind: 'site', key: dom, domain: dom, url: clean },
        channel: 'bibliography',
        domain: dom,
        url: clean,
        rights: 'unknown',
        machineReadability: 'html-scrape',
        gapCount: 1,
        seenIn: [origin],
        ...(discoveredAt ? { discoveredAt } : {}),
      }));
    }
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || DOI_RE.test(trimmed) || ISBN_RE.test(trimmed)) {
        DOI_RE.lastIndex = 0;
        ISBN_RE.lastIndex = 0;
        continue;
      }
      const m = BOOK_LINE_RE.exec(trimmed);
      if (!m) continue;
      const author = /** @type {string} */ (m[1]).trim();
      const year = /** @type {string} */ (m[2]).trim();
      const title = /** @type {string} */ (m[3]).trim();
      const publisher = (m[4] ?? '').trim();
      const key = slugifyKey(`${author}-${year}-${title}`);
      rawLeads.push(createLead({
        id: `book:${key}`,
        kind: 'book',
        key,
        channel: 'bibliography',
        title: `${title} (${author}, ${year})`,
        ...(publisher ? { publisher } : {}),
        rights: Number(year.slice(0, 4)) <= 1925 ? 'crown-expired' : 'facts-only',
        machineReadability: 'print-only',
        gapCount: 1,
        seenIn: [origin],
        ...(discoveredAt ? { discoveredAt } : {}),
      }));
    }
  }

  const trimmed = content.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      walkJson(JSON.parse(trimmed), 0, seenIn);
    } catch {
      extractFromText(content, seenIn);
    }
  } else {
    extractFromText(content, seenIn);
  }
  return /** @type {LeadRecord[]} */ (/** @type {unknown} */ (mergeLeads([], rawLeads).leads));
}

/** Built-in channel adapters. @type {Map<string, ChannelAdapter>} */
export const CHANNEL_ADAPTERS = new Map();

/** Register or replace a pluggable discovery channel adapter. @param {ChannelAdapter} adapter */
export function registerChannel(adapter) {
  CHANNEL_ADAPTERS.set(adapter.name, adapter);
}

registerChannel({
  name: 'ckan',
  description: 'CKAN open-data portals (data.gov.ie, opendatani.gov.uk)',
  async discover(ctx) {
    const q = encodeURIComponent(ctx.query || 'election OR census OR boundary OR parish OR townland');
    const rows = Math.min(200, Math.max(1, ctx.limit ?? 50));
    const portals = [
      { host: 'opendatani.gov.uk', url: `https://admin.opendatani.gov.uk/api/3/action/package_search?q=${q}&rows=${rows}&sort=metadata_modified+desc` },
      { host: 'data.gov.ie', url: `https://data.gov.ie/api/3/action/package_search?q=${q}&rows=${rows}&sort=metadata_modified+desc` },
    ];
    const plannedUrls = portals.map((p) => p.url);
    if (!ctx.live) return { channel: 'ckan', dryRun: true, plannedUrls, leads: [], notes: ['dry-run: pass --live to query CKAN portals politely'] };
    /** @type {LeadRecord[]} */
    const leads = [];
    /** @type {string[]} */
    const notes = [];
    for (const p of portals) {
      const res = await ctx.politeGet(p.url, 'application/json');
      if (res.barred) { notes.push(`${p.host}: skipped (${res.reason})`); continue; }
      if (!res.ok) { notes.push(`${p.host}: HTTP ${res.status}`); continue; }
      leads.push(...parseCkanLeads(res.text, p.host, ctx.today));
    }
    return { channel: 'ckan', dryRun: false, plannedUrls, leads, notes };
  },
});

registerChannel({
  name: 'pxstat-nisra',
  description: 'CSO PxStat & NISRA Data Portal JSON-stat catalogues',
  async discover(ctx) {
    const since = ctx.today ? new Date(Date.parse(`${ctx.today}T00:00:00Z`) - 90 * 86_400_000).toISOString().slice(0, 10) : '2026-01-01';
    const endpoints = [
      { key: 'cso', host: 'ws.cso.ie', url: `https://ws.cso.ie/public/api.restful/PxStat.Data.Cube_API.ReadCollection/${since}/en` },
      { key: 'nisra', host: 'ws-data.nisra.gov.uk', url: `https://ws-data.nisra.gov.uk/public/api.restful/PxStat.Data.Cube_API.ReadCollection/${since}/en` },
    ];
    const plannedUrls = endpoints.map((e) => e.url);
    if (!ctx.live) return { channel: 'pxstat-nisra', dryRun: true, plannedUrls, leads: [], notes: ['dry-run: pass --live to query CSO/NISRA PxStat catalogues'] };
    /** @type {LeadRecord[]} */
    const leads = [];
    /** @type {string[]} */
    const notes = [];
    for (const ep of endpoints) {
      const res = await ctx.politeGet(ep.url, 'application/json');
      if (res.barred) { notes.push(`${ep.host}: skipped (${res.reason})`); continue; }
      if (!res.ok) { notes.push(`${ep.host}: HTTP ${res.status}`); continue; }
      leads.push(...parsePxstatLeads(res.text, ep.key, ep.host, ctx.today));
    }
    return { channel: 'pxstat-nisra', dryRun: false, plannedUrls, leads, notes };
  },
});

registerChannel({
  name: 'legislation-gazettes',
  description: 'legislation.gov.uk, irishstatutebook.ie, Belfast & London Gazette Atom/API feeds',
  async discover(ctx) {
    const q = encodeURIComponent(ctx.query || 'elections OR constituency OR boundary');
    const feeds = [
      { key: 'uk-leg', host: 'www.legislation.gov.uk', url: `https://www.legislation.gov.uk/all/data.feed?title=${q}` },
      { key: 'belfast-gazette', host: 'www.thegazette.co.uk', url: `https://www.thegazette.co.uk/all-notices/Belfast/notice/data.feed?text=${q}` },
      { key: 'london-gazette', host: 'www.thegazette.co.uk', url: `https://www.thegazette.co.uk/all-notices/London/notice/data.feed?text=${q}` },
      { key: 'ie-statutebook', host: 'www.irishstatutebook.ie', url: `https://www.irishstatutebook.ie/eli/acts.html` },
    ];
    const plannedUrls = feeds.map((f) => f.url);
    if (!ctx.live) return { channel: 'legislation-gazettes', dryRun: true, plannedUrls, leads: [], notes: ['dry-run: pass --live to query legislation and gazette feeds'] };
    /** @type {LeadRecord[]} */
    const leads = [];
    /** @type {string[]} */
    const notes = [];
    for (const f of feeds) {
      const res = await ctx.politeGet(f.url, 'application/atom+xml, application/json, text/xml');
      if (res.barred) { notes.push(`${f.key}: skipped (${res.reason})`); continue; }
      if (!res.ok) { notes.push(`${f.key}: HTTP ${res.status}`); continue; }
      leads.push(...parseLegislationGazetteLeads(res.text, f.key, f.host, ctx.today));
    }
    return { channel: 'legislation-gazettes', dryRun: false, plannedUrls, leads, notes };
  },
});

registerChannel({
  name: 'digital-archives',
  description: 'Internet Archive Advanced Search, HathiTrust/EPPI, and OpenAlex open-access DOIs',
  async discover(ctx) {
    const q = encodeURIComponent(ctx.query || 'Ireland election OR census OR parliamentary');
    const rows = Math.min(100, Math.max(1, ctx.limit ?? 25));
    const endpoints = [
      { provider: /** @type {const} */ ('ia'), url: `https://archive.org/advancedsearch.php?q=${q}&fl[]=identifier&fl[]=title&fl[]=publisher&fl[]=licenseurl&rows=${rows}&output=json` },
      { provider: /** @type {const} */ ('openalex'), url: `https://api.openalex.org/works?search=${q}&filter=is_oa:true&per-page=${rows}` },
      { provider: /** @type {const} */ ('hathitrust'), url: `https://catalog.hathitrust.org/api/volumes/brief/json/oclc:1` },
    ];
    const plannedUrls = endpoints.map((e) => e.url);
    if (!ctx.live) return { channel: 'digital-archives', dryRun: true, plannedUrls, leads: [], notes: ['dry-run: pass --live to query Internet Archive, OpenAlex, and HathiTrust'] };
    /** @type {LeadRecord[]} */
    const leads = [];
    /** @type {string[]} */
    const notes = [];
    for (const ep of endpoints) {
      const res = await ctx.politeGet(ep.url, 'application/json');
      if (res.barred) { notes.push(`${ep.provider}: skipped (${res.reason})`); continue; }
      if (!res.ok) { notes.push(`${ep.provider}: HTTP ${res.status}`); continue; }
      leads.push(...parseDigitalArchiveLeads(res.text, ep.provider, ctx.today));
    }
    return { channel: 'digital-archives', dryRun: false, plannedUrls, leads, notes };
  },
});

registerChannel({
  name: 'parliaments',
  description: 'Oireachtas API, NI Assembly Open Data, and UK Parliament API',
  async discover(ctx) {
    const limit = Math.min(100, Math.max(1, ctx.limit ?? 25));
    const endpoints = [
      { source: /** @type {const} */ ('oireachtas'), host: 'api.oireachtas.ie', url: `https://api.oireachtas.ie/v1/legislation?limit=${limit}` },
      { source: /** @type {const} */ ('ni-assembly'), host: 'data.niassembly.gov.uk', url: `https://data.niassembly.gov.uk/members.asmx/GetAllCurrentMembers_JSON` },
      { source: /** @type {const} */ ('uk-parliament'), host: 'members-api.parliament.uk', url: `https://members-api.parliament.uk/api/Location/Constituency/Search?skip=0&take=${limit}` },
    ];
    const plannedUrls = endpoints.map((e) => e.url);
    if (!ctx.live) return { channel: 'parliaments', dryRun: true, plannedUrls, leads: [], notes: ['dry-run: pass --live to query parliamentary open-data APIs'] };
    /** @type {LeadRecord[]} */
    const leads = [];
    /** @type {string[]} */
    const notes = [];
    for (const ep of endpoints) {
      const res = await ctx.politeGet(ep.url, 'application/json');
      if (res.barred) { notes.push(`${ep.source}: skipped (${res.reason})`); continue; }
      if (!res.ok) { notes.push(`${ep.source}: HTTP ${res.status}`); continue; }
      leads.push(...parseParliamentLeads(res.text, ep.source, ep.host, ctx.today));
    }
    return { channel: 'parliaments', dryRun: false, plannedUrls, leads, notes };
  },
});

registerChannel({
  name: 'bibliography',
  description: 'Recursive back-of-book bibliography and citation extractor (local JSON/Markdown/text)',
  async discover(ctx) {
    const inputs = ctx.sources ?? [];
    if (!inputs.length) {
      return { channel: 'bibliography', dryRun: !ctx.live, plannedUrls: [], leads: [], notes: ['no local bibliography sources provided (--bib <file>)'] };
    }
    /** @type {LeadRecord[]} */
    const leads = [];
    for (const src of inputs) {
      leads.push(...extractBibliographyLeads(src, {
        ...(ctx.maxDepth !== undefined ? { maxDepth: ctx.maxDepth } : {}),
        ...(ctx.today !== undefined ? { discoveredAt: ctx.today } : {}),
      }));
    }
    return {
      channel: 'bibliography',
      dryRun: false,
      plannedUrls: [],
      leads: /** @type {LeadRecord[]} */ (/** @type {unknown} */ (mergeLeads([], leads).leads)),
      notes: [`extracted ${leads.length} lead(s) from ${inputs.length} local bibliography input(s)`],
    };
  },
});

/**
 * Run one or more discovery channels and return deduplicated leads.
 * @param {string[]} channels
 * @param {ChannelContext} ctx
 * @returns {Promise<{ results: ChannelResult[], leads: LeadRecord[] }>}
 */
export async function discoverChannels(channels, ctx) {
  /** @type {ChannelResult[]} */
  const results = [];
  /** @type {LeadRecord[]} */
  const collected = [];
  for (const name of channels) {
    const adapter = CHANNEL_ADAPTERS.get(name);
    if (!adapter) throw new Error(`unknown discovery channel "${name}" (available: ${[...CHANNEL_ADAPTERS.keys()].join(', ')})`);
    const result = await adapter.discover(ctx);
    results.push(result);
    collected.push(...result.leads);
  }
  const merged = mergeLeads([], collected);
  return { results, leads: /** @type {LeadRecord[]} */ (/** @type {unknown} */ (merged.leads)) };
}

export { CrawlRefused };
