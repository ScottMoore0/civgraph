// Stage helpers: the references (sources, Wikipedia articles, printed works) on election and contest records.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { wikipediaReferenceUrl } from '@civgraph/core/link-health.mjs';
import { canonicalElectionTitle } from '../../lib/election-names.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { electionBody, fillYear } from '@civgraph/registries/election-bodies.mjs';
import { ROOT } from './context.mjs';
import { cleanText, normalizeArray, electionGeographyLabel, compactObject, isUrl, normalizeName } from './records.mjs';
/** @typedef {import('./types.mjs').Reference} Reference */
/** @typedef {import('./types.mjs').ContestResult} ContestResult */
/** @typedef {import('./types.mjs').ElectionDetail} ElectionDetail */
/** @typedef {import('./types.mjs').ElectionLike} ElectionLike */
/** @typedef {import('./types.mjs').ElectionArticle} ElectionArticle */
/** @typedef {import('./types.mjs').ElectionNameScope} ElectionNameScope */
/** @typedef {import('./types.mjs').ArticleCache} ArticleCache */
/** @typedef {import('./types.mjs').RegistryCache} RegistryCache */
/** @typedef {import('./types.mjs').BrowseElection} BrowseElection */
/** @typedef {import('./types.mjs').BibliographyRule} BibliographyRule */

/**
 * Printed works whose stated coverage includes an election, from the same declaration the
 * provenance builder uses (data/elections/walker-volumes.json) so the two cannot drift apart.
 *
 * These are citations, not links: the volumes are in copyright and are not published by this
 * project. addReference keeps a reference with no url as long as it carries a note, which is
 * exactly the shape a printed source needs.
 */
const BIBLIOGRAPHY_PATH = path.join(ROOT, 'data', 'elections', 'walker-volumes.json');
// Loaded on first use, not at module scope: the build runs before this point in the file,
// so a const here sits in its own temporal dead zone and every election fails to read.
/** @type {BibliographyRule[] | null} */
let bibliographyRulesCache = null;
/**
 * @returns {BibliographyRule[]}
 */
function bibliographyRules() {
  if (bibliographyRulesCache) return bibliographyRulesCache;
  try {
    // walker-volumes.json: the volumes, each with the elections its coverage includes.
    const doc = /** @type {{ volumes?: (BibliographyRule['v'] & { rules?: BibliographyRule['r'][] })[] }} */ (JSON.parse(readFileSync(BIBLIOGRAPHY_PATH, 'utf8')));
    bibliographyRulesCache = (doc.volumes || []).flatMap((v) => (v.rules || []).map((r) => ({ v, r })));
  } catch {
    bibliographyRulesCache = [];
  }
  return bibliographyRulesCache;
}

/**
 * @param {Reference[]} refs
 * @param {unknown} bodySlug
 * @param {unknown} date
 * @param {string} scope
 */
function addBibliographyReferences(refs, bodySlug, date, scope) {
  if (!bodySlug || !date) return;
  const day = String(date).slice(0, 10);
  for (const { v, r } of bibliographyRules()) {
    if (r.body !== bodySlug || day < r.from || day > r.to) continue;
    addReference(refs, {
      label: `${v.title} — ${v.editor}`,
      source: v.publisher,
      role: refs.length ? 'corroboration' : 'result-source',
      scope: scope || '',
      note: `Printed source${v.year ? `, ${v.year}` : ''}. ${r.section}. Not reproduced here; consult the volume.`,
    });
  }
}
// Open-data election datasets (data.gov.ie) attached as source-provenance references
// to election browse records. Keyed by election key. Additive only.
/** @type {Map<string, { title?: string, provider?: string, license?: string, providerUrl?: string, attribution?: string }[]>} */
const ELECTION_SOURCE_ENRICHMENTS = (() => {
  const map = new Map();
  try {
    const data = JSON.parse(readFileSync(path.join(ROOT, 'data/database/election-source-enrichments.json'), 'utf8'));
    for (const e of (data.enrichments || [])) map.set(e.electionKey, e.datasets || []);
  } catch { /* sidecar optional */ }
  return map;
})();
/** @type {Map<string, string[]>} */
const RAW_ELECTION_SOURCE_CACHE = new Map();

// What data/registries/election-bodies.json says of a body: its Wikipedia article. (A function,
// read on first use, as electionAboutFor.)
/**
 * @param {unknown} bodySlug
 */
function registeredElectionBody(bodySlug) {
  if (!/** @type {RegistryCache} */ (registeredElectionBody).registry) /** @type {RegistryCache} */ (registeredElectionBody).registry = loadRegistry('election-bodies');
  // set on the line before
  return electionBody(/** @type {NonNullable<RegistryCache['registry']>} */ (/** @type {RegistryCache} */ (registeredElectionBody).registry), bodySlug);
}

/**
 * @param {{ body?: string } | null | undefined} detail
 * @param {unknown} resultName
 */
export function isNorthernIrelandForumRegionalList(detail, resultName) {
  return normalizeName(detail?.body) === 'northern ireland forum for political dialogue'
    && normalizeName(resultName) === 'northern ireland';
}

/**
 * @param {Reference[]} refs
 * @param {ElectionLike | undefined} election
 * @param {ElectionLike | undefined} detail
 */
function addElectionEnrichmentReferences(refs, election, detail) {
  const key = election?.key || detail?.key || election?.id;
  // an undefined key finds none
  for (const d of (ELECTION_SOURCE_ENRICHMENTS.get(/** @type {string} */ (key)) || [])) {
    addReference(refs, {
      label: `${d.title} - ${d.provider || 'data.gov.ie'} (${d.license})`,
      url: d.providerUrl,
      source: d.provider || 'data.gov.ie',
      role: 'external-dataset-source',
      scope: 'election-open-data',
      note: `Open-data election dataset (${d.license}). ${d.attribution || ''}`.trim()
    });
  }
}

/**
 * @param {ElectionLike} election
 * @param {ElectionDetail} detail
 * @returns {Reference[]}
 */
export function buildElectionReferences(election, detail) {
  /** @type {Reference[]} */
  const refs = [];
  addElectionOverviewReferences(refs, election, detail);
  addElectionCorpusReferences(refs, election, detail);
  addElectionEnrichmentReferences(refs, election, detail);
  addBibliographyReferences(refs, election?.bodySlug || detail?.bodySlug, election?.date || detail?.date, 'whole election');

  const resultSourceUrls = new Set();
  for (const result of normalizeArray(detail?.results)) {
    for (const sourceUrl of rawElectionSourceUrls(result?.sourceFile)) {
      resultSourceUrls.add(sourceUrl);
    }
  }
  if (resultSourceUrls.size === 1) {
    const [url] = [...resultSourceUrls];
    addReference(refs, {
      label: `${sourceNameForUrl(url)} result source`,
      url,
      source: sourceNameForUrl(url),
      role: 'primary-result-source',
      scope: 'election-result',
      note: 'Source URL carried by the underlying election result data.'
    });
  } else if (resultSourceUrls.size > 1) {
    addReference(refs, {
      label: `${resultSourceUrls.size} constituency/result source pages are cited on the result sub-entries`,
      source: dominantSourceName([...resultSourceUrls]),
      role: 'primary-result-source',
      scope: 'constituency-result-set',
      note: 'The parent election uses per-result references to avoid duplicating every constituency/DEA source link here.'
    });
  }

  return dedupeReferences(refs);
}

/**
 * @param {BrowseElection} parent
 * @param {ElectionDetail} detail
 * @param {ContestResult | null} result
 * @param {{ overall?: boolean }} [options]
 * @returns {Reference[]}
 */
export function buildElectionResultReferences(parent, detail, result, options = {}) {
  /** @type {Reference[]} */
  const refs = [];
  if (options.overall) {
    addElectionOverviewReferences(refs, parent, detail);
    addElectionCorpusReferences(refs, parent, detail);
    addBibliographyReferences(refs, parent?.bodySlug, parent?.date, 'whole election');
    return dedupeReferences(refs);
  }

  for (const sourceUrl of rawElectionSourceUrls(result?.sourceFile)) {
    addReference(refs, {
      label: primaryResultReferenceLabel(sourceUrl, parent, result),
      url: sourceUrl,
      source: sourceNameForUrl(sourceUrl),
      role: 'primary-result-source',
      scope: resultScopeForElection(parent, result),
      note: 'Source URL carried by the underlying election result data.'
    });
  }

  const constituencyUrl = wikipediaConstituencyReferenceUrl(parent, result);
  if (constituencyUrl) {
    addReference(refs, {
      label: `Wikipedia constituency/election table: ${cleanText(result?.constituency || result?.featureName || result?.matchName)}`,
      url: constituencyUrl,
      source: 'Wikipedia',
      role: refs.length ? 'corroboration' : 'result-source',
      scope: resultScopeForElection(parent, result),
      note: 'Inferred from the election body and constituency/DEA name; verify if using for citation-critical work.'
    });
  }

  addElectionOverviewReferences(refs, parent, detail, { role: refs.length ? 'corroboration' : 'election-overview' });
  addElectionCorpusReferences(refs, parent, detail, { compact: true });
  addBibliographyReferences(refs, parent?.bodySlug, parent?.date, resultScopeForElection(parent, result));
  return dedupeReferences(refs);
}

/**
 * @param {Reference[]} refs
 * @param {ElectionLike | undefined} election
 * @param {ElectionLike | undefined} detail
 * @param {{ role?: string }} [options]
 */
function addElectionOverviewReferences(refs, election, detail, options = {}) {
  const wikiUrl = wikipediaElectionReferenceUrl(election, detail);
  if (wikiUrl) {
    addReference(refs, {
      // (a date the reader fixes could not read is null, which canonicalElectionTitle reads as no date)
      label: `Wikipedia overview: ${cleanText(detail?.displayTitle || election?.title || canonicalElectionTitle(/** @type {ElectionNameScope | undefined} */ (election)))}`,
      url: wikiUrl,
      source: 'Wikipedia',
      role: options.role || 'election-overview',
      scope: 'election'
    });
    // The election's Wikidata item, where Wikipedia has an article for it (2026-10-13).
    const qid = resolvedElectionArticle(election?.key || detail?.key)?.qid;
    if (qid) addReference(refs, { label: `Wikidata: ${qid}`, url: `https://www.wikidata.org/wiki/${qid}`, source: 'Wikidata', role: options.role || 'election-overview', scope: 'election' });
  }
}

/**
 * @param {Reference[]} refs
 * @param {ElectionLike | undefined} election
 * @param {ElectionLike | undefined} detail
 * @param {{ compact?: boolean }} [options]
 */
function addElectionCorpusReferences(refs, election, detail, options = {}) {
  const bodySlug = election?.bodySlug || detail?.bodySlug;
  const geography = electionGeographyLabel(election || detail || {});
  if (isNorthernIrelandElection(election || detail)) {
    addReference(refs, {
      label: options.compact ? 'ARK Elections / CAIN election archive' : 'ARK Elections / CAIN archive',
      url: 'https://www.ark.ac.uk/elections/',
      source: 'ARK Elections / CAIN',
      role: 'corroboration-source',
      scope: options.compact ? 'source-corpus' : 'election-corpus',
      note: 'Used as a source/corroboration corpus for Northern Ireland election result data where available.'
    });
    if (Number(election?.year || detail?.year || 0) >= 1998) {
      addReference(refs, {
        label: 'Electoral Office for Northern Ireland election results and statistics',
        url: 'https://www.eoni.org.uk/Elections/Election-results-and-statistics',
        source: 'EONI',
        role: 'official-source-corpus',
        scope: options.compact ? 'source-corpus' : 'election-corpus'
      });
    }
  }
  if (bodySlug === 'dail-eireann') {
    addReference(refs, {
      label: 'ElectionsIreland general election result pages',
      url: 'https://electionsireland.org/results/general/index.cfm',
      source: 'ElectionsIreland',
      role: 'primary-source-corpus',
      scope: options.compact ? 'source-corpus' : 'election-corpus'
    });
  } else if (bodySlug === 'ireland-president') {
    addReference(refs, {
      label: 'ElectionsIreland presidential election result pages',
      url: 'https://electionsireland.org/results/president/index.cfm',
      source: 'ElectionsIreland',
      role: 'primary-source-corpus',
      scope: options.compact ? 'source-corpus' : 'election-corpus'
    });
  } else if (bodySlug === 'ireland-european') {
    addReference(refs, {
      label: 'ElectionsIreland European election result pages',
      url: 'https://electionsireland.org/results/europe/index.cfm',
      source: 'ElectionsIreland',
      role: 'primary-source-corpus',
      scope: options.compact ? 'source-corpus' : 'election-corpus'
    });
  } else if (bodySlug === 'ireland-referendum') {
    addReference(refs, {
      label: 'Wikipedia referendum result pages',
      url: wikipediaElectionReferenceUrl(election, detail),
      source: 'Wikipedia',
      role: 'primary-source-corpus',
      scope: options.compact ? 'source-corpus' : 'election-corpus'
    });
  } else if (bodySlug === 'ireland-local' || (bodySlug === 'local-government' && geography === 'Republic of Ireland')) {
    addReference(refs, {
      label: 'Irish local election overview sources',
      url: wikipediaElectionReferenceUrl(election, detail),
      source: 'Wikipedia',
      role: 'corroboration-source',
      scope: options.compact ? 'source-corpus' : 'election-corpus'
    });
  }
}

/**
 * @param {unknown} sourceFile
 * @returns {string[]}
 */
function rawElectionSourceUrls(sourceFile) {
  const rel = cleanText(sourceFile);
  if (!rel) return [];
  if (RAW_ELECTION_SOURCE_CACHE.has(rel)) return /** @type {string[]} */ (RAW_ELECTION_SOURCE_CACHE.get(rel));   // has() was true
  const fullPath = path.isAbsolute(rel) ? rel : path.join(ROOT, rel);
  if (!existsSync(fullPath)) {
    RAW_ELECTION_SOURCE_CACHE.set(rel, []);
    return [];
  }
  try {
    const raw = JSON.parse(readFileSync(fullPath, 'utf8'));
    const urls = [...extractSourceUrls(raw)];
    RAW_ELECTION_SOURCE_CACHE.set(rel, urls);
    return urls;
  } catch {
    RAW_ELECTION_SOURCE_CACHE.set(rel, []);
    return [];
  }
}

/**
 * @param {unknown} value
 * @param {Set<string>} [urls]
 * @returns {Set<string>}
 */
function extractSourceUrls(value, urls = new Set()) {
  if (!value) return urls;
  if (typeof value === 'string') {
    if (isUrl(value)) urls.add(value);
    return urls;
  }
  if (Array.isArray(value)) {
    for (const item of value) extractSourceUrls(item, urls);
    return urls;
  }
  if (typeof value !== 'object') return urls;
  for (const [key, current] of Object.entries(value)) {
    if (/^(source_url|sourceUrl|source|url)$/i.test(key) && typeof current === 'string' && isUrl(current)) {
      urls.add(current);
    } else if (/^(sources|references|reference|sourceUrls)$/i.test(key)) {
      extractSourceUrls(current, urls);
    }
  }
  return urls;
}

// The Wikipedia article for each election, resolved against Wikipedia rather than guessed
// (data/elections/wikipedia-election-articles.json): 783 of the 1,025 guesses below named pages
// that do not exist (audit 2026-10-13). For elections it lacks, a derived title is linked only
// when Wikipedia confirmed the article exists (wikipediaElectionReferenceUrl below).
/**
 * @param {string | undefined} key
 * @returns {ElectionArticle | null | undefined}
 */
export function resolvedElectionArticle(key) {
  if (!/** @type {ArticleCache} */ (resolvedElectionArticle).all) {
    try { /** @type {ArticleCache} */ (resolvedElectionArticle).all = JSON.parse(readFileSync(path.join(ROOT, 'data/elections/wikipedia-election-articles.json'), 'utf8')).elections || {}; } catch { /** @type {ArticleCache} */ (resolvedElectionArticle).all = {}; }
  }
  // set just above
  return key ? /** @type {Record<string, ElectionArticle>} */ (/** @type {ArticleCache} */ (resolvedElectionArticle).all)[key] : null;
}

/**
 * Wikipedia articles whose derived titles were confirmed to exist
 * (data/elections/wikipedia-verified-articles.json, the link review of 24 Nov 2026).
 * @returns {import('@civgraph/core/link-health.mjs').VerifiedArticles}
 */
function verifiedWikipediaArticles() {
  // Cached on the function (main() runs before a module-level const below it would exist).
  const cache = /** @type {{ all?: import('@civgraph/core/link-health.mjs').VerifiedArticles }} */ (verifiedWikipediaArticles);
  if (!cache.all) {
    try { cache.all = JSON.parse(readFileSync(path.join(ROOT, 'data/elections/wikipedia-verified-articles.json'), 'utf8')).articles || {}; } catch { cache.all = {}; }
  }
  return /** @type {import('@civgraph/core/link-health.mjs').VerifiedArticles} */ (cache.all);
}

/**
 * The Wikipedia article for an election: the resolved one, else a title derived from the
 * election's name, linked only when that article was confirmed to exist (a guessed title named
 * a missing page 1,586 times in the link review of 24 Nov 2026). A referendum's own first source,
 * which is not a Wikipedia address, is kept as it is.
 * @param {ElectionLike | undefined} election
 * @param {ElectionLike | undefined} detail
 * @returns {string | null}
 */
function wikipediaElectionReferenceUrl(election, detail) {
  const resolved = resolvedElectionArticle(election?.key || detail?.key);
  if (resolved?.url) return resolved.url;
  return wikipediaReferenceUrl(null, derivedElectionReferenceUrl(election, detail), verifiedWikipediaArticles());
}

/**
 * The Wikipedia address derived from an election's body, year and title: a guess until checked.
 * @param {ElectionLike | undefined} election
 * @param {ElectionLike | undefined} detail
 * @returns {string | null}
 */
function derivedElectionReferenceUrl(election, detail) {
  const bodySlug = election?.bodySlug || detail?.bodySlug;
  const body = cleanText(election?.body || detail?.body || '');
  const date = cleanText(election?.date || detail?.date || '');
  const year = Number(election?.year || detail?.year || date.slice(0, 4));
  // (a date the reader fixes could not read is null, which canonicalElectionTitle reads as no date)
  const title = cleanText(election?.title || detail?.displayTitle || canonicalElectionTitle(/** @type {ElectionNameScope | undefined} */ (election || detail)));
  if (!year && !title) return null;

  const registeredArticle = fillYear(registeredElectionBody(bodySlug)?.wikipediaTitle, date || String(year));
  if (registeredArticle) return wikiUrl(registeredArticle);
  if (bodySlug === 'dail-eireann') return wikiUrl(`${year} Irish general election`);
  if (bodySlug === 'ireland-president') return wikiUrl(`${year} Irish presidential election`);
  if (bodySlug === 'ireland-european') return wikiUrl(`${year} European Parliament election in Ireland`);
  if (bodySlug === 'european-parliament') return wikiUrl(`${year} European Parliament election in Northern Ireland`);
  if (bodySlug === 'northern-ireland-assembly') return wikiUrl(`${year} Northern Ireland Assembly election`);
  if (bodySlug === 'northern-ireland-forum-for-political-dialogue') return wikiUrl('1996 Northern Ireland Forum election');
  if (bodySlug === 'northern-ireland-constitutional-convention') return wikiUrl('1975 Northern Ireland Constitutional Convention election');
  if (bodySlug === 'parliament-of-northern-ireland') {
    if (/by-election/i.test(title)) return wikiUrl('List of Northern Ireland Parliament by-elections');
    return wikiUrl(`${year} Northern Ireland general election`);
  }
  if (bodySlug === 'house-of-commons-of-the-united-kingdom') {
    if (/by-election|recall petition/i.test(title)) return wikiUrl('List of United Kingdom by-elections in Northern Ireland');
    return wikiUrl(`${year} United Kingdom general election in Northern Ireland`);
  }
  if (bodySlug === 'local-government') {
    // A by-election is not in the article on a year's local elections, and most years have none.
    if (/by-election/i.test(title)) return null;
    if (/northern ireland/i.test(body) || /Northern Ireland/i.test(title)) return wikiUrl(`${year} Northern Ireland local elections`);
    return wikiUrl(`${year} Irish local elections`);
  }
  if (bodySlug === 'ireland-local') return wikiUrl(`${year} Irish local elections`);
  if (bodySlug === 'ireland-referendum') {
    const firstSource = firstRawSourceUrl(detail);
    return firstSource || wikiUrl(title.replace(/\s*\([^)]*\)\s*$/, ''));
  }
  return title ? wikiUrl(title) : null;
}

/**
 * The Wikipedia article for a contest's constituency, from its name: linked only when the
 * article was confirmed to exist (wikipedia-verified-articles.json).
 * @param {{ bodySlug?: string } | undefined} election
 * @param {ContestResult | null | undefined} result
 * @returns {string | null}
 */
function wikipediaConstituencyReferenceUrl(election, result) {
  return wikipediaReferenceUrl(null, derivedConstituencyReferenceUrl(election, result), verifiedWikipediaArticles());
}

/**
 * @param {{ bodySlug?: string } | undefined} election
 * @param {ContestResult | null | undefined} result
 */
function derivedConstituencyReferenceUrl(election, result) {
  const name = cleanText(result?.constituency || result?.featureName || result?.matchName);
  if (!name) return null;
  const bodySlug = election?.bodySlug;
  if (bodySlug === 'house-of-commons-of-the-united-kingdom') return wikiUrl(`${name} (UK Parliament constituency)`);
  if (bodySlug === 'northern-ireland-assembly') return wikiUrl(`${name} (Assembly constituency)`);
  if (bodySlug === 'parliament-of-northern-ireland') return wikiUrl(`${name} (Northern Ireland Parliament constituency)`);
  if (bodySlug === 'northern-ireland-constitutional-convention') return wikiUrl(`${name} (Northern Ireland Parliament constituency)`);
  if (bodySlug === 'northern-ireland-forum-for-political-dialogue') {
    return normalizeName(name) === 'northern ireland' ? wikiUrl('1996 Northern Ireland Forum election') : wikiUrl(`${name} (Assembly constituency)`);
  }
  return null;
}

/**
 * @param {{ results?: ContestResult[] } | undefined} detail
 */
function firstRawSourceUrl(detail) {
  for (const result of normalizeArray(detail?.results)) {
    const [url] = rawElectionSourceUrls(result?.sourceFile);
    if (url) return url;
  }
  return null;
}

/**
 * @param {unknown} title
 */
export function wikiUrl(title) {
  const clean = cleanText(title);
  if (!clean) return null;
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(clean.replace(/\s+/g, '_')).replace(/%28/g, '(').replace(/%29/g, ')').replace(/%27/g, "'")}`;
}

/**
 * @param {Reference[]} refs
 * @param {Reference} ref
 */
function addReference(refs, ref) {
  const normalized = compactObject({
    label: cleanText(ref.label || ref.url || ref.source || 'Reference'),
    url: ref.url || null,
    source: cleanText(ref.source || sourceNameForUrl(ref.url)),
    role: cleanText(ref.role || ''),
    scope: cleanText(ref.scope || ''),
    note: cleanText(ref.note || '')
  });
  if (normalized.url === null) delete normalized.url;
  if (!normalized.url && !normalized.note) return;
  refs.push(normalized);
}

/**
 * @param {Reference[]} refs
 */
export function dedupeReferences(refs) {
  const seen = new Set();
  return refs.filter((ref) => {
    const key = `${ref.url || ref.label}|${ref.role || ''}|${ref.scope || ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * @param {string} url
 * @param {{ title?: string, date?: string | null } | undefined} parent
 * @param {ContestResult | null | undefined} result
 */
function primaryResultReferenceLabel(url, parent, result) {
  const source = sourceNameForUrl(url);
  const resultName = cleanText(result?.constituency || result?.featureName || result?.matchName || '');
  if (resultName) return `${source}: ${resultName}, ${parent?.title || parent?.date || 'election result'}`;
  return `${source}: ${parent?.title || parent?.date || 'election result'}`;
}

/**
 * @param {{ body?: string, bodyGroup?: string | null } | undefined} parent
 * @param {ContestResult | null | undefined} result
 */
function resultScopeForElection(parent, result) {
  if (isNorthernIrelandForumRegionalList(parent, result?.constituency)) return 'regional-list-result';
  if (parent?.bodyGroup === 'local-government' || /local/i.test(parent?.body || '')) return 'dea-result';
  if (/referendum/i.test(parent?.body || '')) return 'referendum-constituency-result';
  return 'constituency-result';
}

/**
 * @param {string | null | undefined} url
 */
function firstUrlHost(url) {
  try {
    // a missing url throws here, and reads as no host
    return new URL(/** @type {string} */ (url)).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * @param {string | null | undefined} url
 */
function sourceNameForUrl(url) {
  const host = firstUrlHost(url).toLowerCase();
  if (!host) return '';
  if (host.includes('electionsireland.org')) return 'ElectionsIreland';
  if (host.includes('wikipedia.org')) return 'Wikipedia';
  if (host.includes('ark.ac.uk')) return 'ARK Elections / CAIN';
  if (host.includes('eoni.org.uk')) return 'EONI';
  if (host.includes('web.archive.org')) return 'Internet Archive / Wayback Machine';
  return host;
}

/**
 * @param {string[]} urls
 */
function dominantSourceName(urls) {
  const counts = new Map();
  for (const url of urls) {
    const source = sourceNameForUrl(url) || 'Source';
    counts.set(source, (counts.get(source) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'Source';
}

/**
 * @param {ElectionLike | null | undefined} entry
 */
function isNorthernIrelandElection(entry) {
  const body = `${entry?.body || ''} ${entry?.bodySlug || ''} ${entry?.displayProvider || ''}`;
  const geography = electionGeographyLabel(entry || {});
  return /northern ireland|westminster|house-of-commons|assembly|forum|constitutional|parliament-of-northern-ireland|local-government|european-parliament/i.test(body)
    || geography === 'Northern Ireland';
}
