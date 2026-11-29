/**
 * Civgraph's open election data (owner decision O-A, 29 Nov 2026): pure functions that decide
 * which contests and values may go into the CC BY 4.0 downloads, and shape their rows. The terms
 * are data (data/elections/open-data-terms.json); the walk over the records build and the files
 * are scripts/build/elections-app/open-data.mjs. No I/O here; tests/unit/election-open-data.test.mjs.
 *
 * The rule, from the terms file: a contest is in the downloads when at least one of its
 * supporting sources is in a class the terms include. A supporting source is one checked against
 * the figures, or the one the figures were imported or corrected from; a bibliography entry that
 * only says a volume covers the contest, or a footnote of a Wikipedia article, supports nothing.
 * Every row carries the citation of the source it rests on.
 */
import { extractRow, num } from './model.mjs';

/**
 * @typedef {object} TermsRule
 * @property {string} id
 * @property {string} class
 * @property {string} name
 * @property {string} [licence]
 * @property {string[]} [hosts]
 * @property {string[]} [publishers]  regular expressions, case-insensitive
 * @property {string} [credit]
 * @property {string} [statement]
 *
 * @typedef {object} Terms
 * @property {{ id: string, name: string, url: string, credit: string }} licence
 * @property {Record<string, { included: boolean, label: string }>} classes
 * @property {string} defaultClass
 * @property {TermsRule[]} rules
 * @property {Record<string, { column: string, prefix: string, url?: string, confidence?: string[] }>} personIds
 * @property {{ layers: Record<string, string> }} areaCodes
 * @property {Array<{ field: string, sourceField: string, exclude: string, also?: string[] }>} valueRules
 *
 * @typedef {object} Source  a citation of the records build (citations table, or a provenance part's source)
 * @property {string | null} [title]
 * @property {string | null} [publisher]
 * @property {string | null} [url]
 * @property {string | null} [archiveUrl]
 * @property {string | null} [host]
 * @property {string | null} [kind]
 * @property {string | null} [origin]
 * @property {string | null} [scope]
 * @property {boolean | number | null} [checked]
 * @property {string | null} [locator]
 * @property {string | null} [edition]
 */

/**
 * The host a source's figures come from: its url's (a Wayback copy counts as the page it copies),
 * else its host field; lowercase, without "www.". Null when it has neither.
 * @param {Source} source
 * @returns {string | null}
 */
export function sourceHost(source) {
  const url = String(source?.url || '');
  if (url) {
    const wayback = url.match(/^https?:\/\/web\.archive\.org\/web\/[^/]+\/(https?:\/\/.+)$/i);
    if (wayback) return sourceHost({ url: wayback[1] ?? null });
    try {
      return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    } catch { /* not a URL: fall through to the host field */ }
  }
  const host = String(source?.host || '').toLowerCase().replace(/^www\./, '');
  return host || null;
}

/** @param {string} host @param {string} domain */
const onDomain = (host, domain) => host === domain || host.endsWith(`.${domain}`);

/**
 * The terms rule a source falls under, or null (the terms' defaultClass then applies).
 * @param {Terms} terms
 * @param {Source} source
 * @returns {TermsRule | null}
 */
export function ruleFor(terms, source) {
  const host = sourceHost(source);
  const publisher = String(source?.publisher || '').replace(/\s*\(via [^)]*\)\s*$/i, '').trim();
  for (const rule of terms.rules) {
    if (host && (rule.hosts || []).some((d) => onDomain(host, d))) return rule;
    if (!host && publisher && (rule.publishers || []).some((p) => new RegExp(p, 'i').test(publisher))) return rule;
  }
  return null;
}

/**
 * @param {Terms} terms
 * @param {Source} source
 * @returns {{ rule: TermsRule | null, cls: string, included: boolean }}
 */
export function classifySource(terms, source) {
  const rule = ruleFor(terms, source);
  const cls = rule ? rule.class : terms.defaultClass;
  return { rule, cls, included: !!terms.classes[cls]?.included };
}

/**
 * Whether a source supports a contest's figures: checked against them, or the source they were
 * imported or corrected from.
 * @param {Source} source
 */
export function isSupporting(source) {
  if (source?.scope === 'article') return false;
  return source?.checked === true || source?.checked === 1 || source?.origin === 'import' || source?.origin === 'correction';
}

/**
 * Whether a contest may go into the downloads, and on what.
 * @param {Terms} terms
 * @param {Source[]} sources  the contest's citations, in their order
 * @returns {{ included: boolean, cite: Source | null, rules: TermsRule[], reason: string | null }}
 *   cite: the source its row rests on (a checked one first); rules: the terms rules of every
 *   included supporting source (their credits and licence statements); reason: why it is left out
 */
export function contestReuse(terms, sources) {
  const supporting = (sources || []).filter(isSupporting);
  /** @type {Array<{ source: Source, rule: TermsRule | null }>} */
  const usable = [];
  /** @type {Set<string>} */
  const blocked = new Set();
  for (const source of supporting) {
    const { rule, cls, included } = classifySource(terms, source);
    if (included) usable.push({ source, rule });
    else blocked.add(rule ? rule.name : cls);
  }
  if (!usable.length) {
    const reason = supporting.length
      ? `rests only on ${[...blocked].sort().join(', ')} (cross-check only)`
      : 'no source supports its figures';
    return { included: false, cite: null, rules: [], reason };
  }
  const checked = usable.find((u) => u.source.checked === true || u.source.checked === 1);
  const cite = (checked || /** @type {{ source: Source }} */ (usable[0])).source;
  /** @type {Map<string, TermsRule>} */
  const rules = new Map();
  for (const u of usable) if (u.rule) rules.set(u.rule.id, u.rule);
  return { included: true, cite, rules: [...rules.values()], reason: null };
}

/**
 * A citation in one line: title, publisher, edition and locator, then the URL.
 * @param {Source | null} source
 */
export function citationText(source) {
  if (!source) return '';
  const parts = [source.title, source.publisher && source.publisher !== source.title ? source.publisher : null, source.edition, source.locator]
    .map((p) => String(p || '').trim()).filter(Boolean);
  const url = String(source.url || '').trim();
  return [...parts, url].filter(Boolean).join('. ').replace(/\.\./g, '.');
}

/**
 * A Democracy Club ballot id from a contest's citations: the id in a candidates.democracyclub.org.uk
 * election URL, when it names a ballot (an election type, an organisation, a division and a date).
 * @param {Source[]} sources
 * @returns {string | null}
 */
export function democracyClubBallotId(sources) {
  for (const s of sources || []) {
    const m = String(s?.url || '').match(/democracyclub\.org\.uk\/elections\/([a-z0-9-]+(?:\.[a-z0-9-]+){2,}\.\d{4}-\d{2}-\d{2})\/?/i);
    if (m) return /** @type {string} */ (m[1]).toLowerCase();
  }
  return null;
}

/**
 * A candidacy's ids in other systems, as the terms' personIds columns: the ElectionsIreland id
 * (sourcePersonId "ei:<n>"), the official ids (officialPersonIds "<system>:<id>"), and the
 * Wikidata item (an official id's, else the person's link at an allowed confidence).
 * @param {Terms} terms
 * @param {{ sourcePersonId?: string | null, officialPersonIds?: string[] | null }} meta
 * @param {{ qid: string, confidence: string } | null} [wikidataLink]
 * @returns {Record<string, string | null>}
 */
export function personIdColumns(terms, meta, wikidataLink = null) {
  /** @type {Record<string, string | null>} */
  const out = {};
  const ids = [meta?.sourcePersonId, ...(Array.isArray(meta?.officialPersonIds) ? meta.officialPersonIds : [])]
    .filter((v) => typeof v === 'string');
  for (const spec of Object.values(terms.personIds)) {
    const hit = ids.find((v) => /** @type {string} */ (v).startsWith(spec.prefix));
    out[spec.column] = hit ? /** @type {string} */ (hit).slice(spec.prefix.length) : null;
  }
  const wd = terms.personIds['wikidata'];
  if (wd && !out[wd.column] && wikidataLink && (wd.confidence || []).includes(wikidataLink.confidence)) out[wd.column] = wikidataLink.qid;
  return out;
}

/**
 * The value rules a contest breaks: the fields to leave empty because their figure came from a
 * source the downloads exclude (an electorate read from a Wikipedia article).
 * @param {Terms} terms
 * @param {Record<string, unknown> | null} payload  the contest's stored record that names the figure's source
 * @returns {string[]}
 */
export function withheldFields(terms, payload) {
  /** @type {string[]} */
  const out = [];
  for (const r of terms.valueRules || []) {
    const said = payload ? payload[r.sourceField] : null;
    if (typeof said === 'string' && said.toLowerCase().includes(r.exclude.toLowerCase())) out.push(r.field, ...(r.also || []));
  }
  return out;
}

/** The columns of the candidacies files, in order (one row per candidacy). */
export const CANDIDACY_COLUMNS = Object.freeze([
  'election_key', 'election', 'body', 'body_slug', 'kind', 'voting_system', 'date', 'year',
  'contest_seq', 'contest', 'contest_slug', 'area_gss_code', 'democracyclub_ballot_id',
  'candidate', 'person_id', 'electionsireland_id', 'oireachtas_member_code', 'niassembly_person_id',
  'uk_parliament_member_id', 'democracyclub_person_id', 'wikidata_qid',
  'party', 'party_id', 'party_name', 'outcome', 'unopposed', 'votes', 'share', 'final_votes', 'stages',
  'seats', 'electorate', 'turnout_pct', 'quota', 'valid_poll',
  'source_status', 'source', 'source_url', 'credit', 'civgraph_url',
]);

/** The columns of the contests files (one row per contest). */
export const CONTEST_COLUMNS = Object.freeze([
  'election_key', 'election', 'body', 'body_slug', 'kind', 'voting_system', 'date', 'year',
  'contest_seq', 'contest', 'contest_slug', 'area_gss_code', 'democracyclub_ballot_id',
  'seats', 'candidates', 'electorate', 'turnout_pct', 'quota', 'valid_poll', 'unopposed',
  'source_status', 'source', 'source_url', 'credit', 'civgraph_url',
]);

/** The columns of the counts files (one row per candidacy per count). */
export const COUNT_COLUMNS = Object.freeze([
  'election_key', 'contest_seq', 'contest', 'candidate', 'person_id', 'count', 'total', 'transfers', 'status',
]);

/** The columns of the withheld list: what is left out, and why; no figures. */
export const WITHHELD_COLUMNS = Object.freeze(['election_key', 'contest_seq', 'contest', 'date', 'reason']);

/**
 * The credit line of a contest's row: the credits its terms rules ask for.
 * @param {TermsRule[]} rules
 */
export const creditOf = (rules) => rules.map((r) => r.credit).filter(Boolean).join('; ');

/**
 * The rows of one contest: one per candidacy, and its contest row, built on the Elections app's
 * extract row (model.mjs extractRow) so the figures are the app's.
 * @param {object} args
 * @param {Terms} args.terms
 * @param {any} args.el            r_elections row (key, slug, body, body_slug, kind, voting_system, date, year, display_title)
 * @param {any} args.contest       contests row with parsed meta (seq, name, slug, seats_total, electorate, quota, turnout_pct, meta)
 * @param {any[]} args.cands       candidacies rows with parsed meta
 * @param {{ cite: Source | null, rules: TermsRule[] }} args.reuse
 * @param {string | null} args.status        the contest's provenance status (verified, cited, recorded)
 * @param {string[]} args.withheld           fields to leave empty (withheldFields)
 * @param {string | null} args.gss
 * @param {string | null} args.ballotId
 * @param {string} args.origin               the site origin, for civgraph_url
 * @param {Map<string, string>} [args.labelMap]
 * @param {Map<string, { qid: string, confidence: string }>} [args.wikidata]  person id -> link
 * @param {{ unopposed?: boolean, stages?: number }} [args.facts]
 */
export function contestRows({ terms, el, contest, cands, reuse, status, withheld, gss, ballotId, origin, labelMap, wikidata, facts = {} }) {
  const civgraphUrl = el.slug && contest.slug ? `${origin}/elections/${el.slug}/${contest.slug}/` : '';
  const shared = {
    area_gss_code: gss,
    democracyclub_ballot_id: ballotId,
    source_status: status || '',
    source: citationText(reuse.cite),
    source_url: reuse.cite?.url || reuse.cite?.archiveUrl || '',
    credit: creditOf(reuse.rules),
    civgraph_url: civgraphUrl,
  };
  const blank = (/** @type {Record<string, unknown>} */ row) => {
    for (const f of withheld) if (f in row) row[f] = null;
    return row;
  };
  const candidacies = cands.map((c) => {
    /** @type {{ labelMap?: Map<string, string>, unopposed?: boolean, stages?: number }} */
    const opts = {};
    if (labelMap) opts.labelMap = labelMap;
    if (facts.unopposed !== undefined) opts.unopposed = facts.unopposed;
    if (facts.stages !== undefined) opts.stages = facts.stages;
    const base = extractRow(el, contest, c, opts);
    return blank({
      election_key: base.election_key,
      election: base.election,
      body: base.body,
      body_slug: base.body_slug,
      kind: base.kind,
      voting_system: base.voting_system,
      date: base.date,
      year: base.year,
      contest_seq: base.contest_seq,
      contest: base.area,
      contest_slug: base.area_slug,
      candidate: base.candidate,
      person_id: base.person_id,
      ...personIdColumns(terms, c.meta || {}, c.person_id && wikidata ? wikidata.get(String(c.person_id)) || null : null),
      party: base.party,
      party_id: c.party_id || base.party_slug || null,
      party_name: base.party_name,
      outcome: base.outcome,
      unopposed: base.unopposed,
      votes: base.votes,
      share: base.share,
      final_votes: base.final_votes,
      stages: base.stages,
      seats: num(contest.seats_total),
      electorate: base.electorate,
      turnout_pct: base.turnout_pct,
      quota: base.quota,
      valid_poll: base.valid_poll,
      ...shared,
    });
  });
  const first = candidacies[0];
  const row = blank({
    election_key: el.key,
    election: el.display_title || el.key,
    body: el.body || el.body_slug,
    body_slug: el.body_slug,
    kind: el.kind || '',
    voting_system: el.voting_system || '',
    date: el.date,
    year: first ? first['year'] : num(String(el.date).slice(0, 4)),
    contest_seq: contest.seq,
    contest: contest.name,
    contest_slug: contest.slug,
    seats: num(contest.seats_total),
    candidates: cands.length,
    electorate: num(contest.electorate),
    turnout_pct: num(contest.turnout_pct),
    quota: num(contest.quota),
    valid_poll: first ? first['valid_poll'] : num(contest.meta?.validPoll),
    unopposed: !!facts.unopposed,
    ...shared,
  });
  return { candidacies, contest: row };
}

/**
 * The stage-by-stage rows of a contest: each candidacy's counts (meta.counts) with a total.
 * @param {any} el @param {any} contest @param {any[]} cands
 */
export function countRows(el, contest, cands) {
  /** @type {Array<Record<string, unknown>>} */
  const out = [];
  for (const c of cands) {
    for (const k of Array.isArray(c.meta?.counts) ? c.meta.counts : []) {
      const total = num(k?.total);
      if (total === null) continue;
      out.push({
        election_key: el.key, contest_seq: contest.seq, contest: contest.name, candidate: c.name || '', person_id: c.person_id || null,
        count: num(k?.count), total, transfers: num(k?.transfers), status: k?.status || '',
      });
    }
  }
  return out;
}

/**
 * Whether a set of contests' counts are worth a file: some candidacy has more than one stage.
 * @param {Array<Record<string, unknown>>} rows  countRows
 */
export const hasStages = (rows) => rows.some((r) => Number(r['count']) > 1);

/**
 * Values that must never reach a download: anything that looks like an address, a postcode, an
 * Eircode, an email address or a phone number (names are fine; addresses are not, owner rules).
 * Returns the offending cells, as "column: value".
 * @param {ReadonlyArray<string>} columns
 * @param {Array<Record<string, unknown>>} rows
 */
export function privateValues(columns, rows) {
  const SKIP = new Set(['source', 'source_url', 'civgraph_url', 'credit']);
  const looks = [
    /\b(BT\d{1,2}\s?\d[A-Z]{2})\b/i, // NI unit postcode
    /\b[AC-FHKNPRTV-Y]\d{2}\s?[0-9AC-FHKNPRTV-Y]{4}\b/i, // Eircode
    /[\w.+-]+@[\w-]+\.[\w.]+/, // email
    /\b(?:\+?353|\+?44|0)\d[\d\s-]{7,}\b/, // phone
  ];
  /** @type {string[]} */
  const out = [];
  for (const r of rows) {
    for (const c of columns) {
      if (SKIP.has(c)) continue;
      const v = r[c];
      if (typeof v !== 'string' || !v) continue;
      if (looks.some((re) => re.test(v))) out.push(`${c}: ${v}`);
    }
  }
  return out;
}

/**
 * The attribution text of a release: the licence and its credit line, the credits of the sources
 * used with credit, and the licence statements of the open sources used, each once.
 * @param {Terms} terms
 * @param {Iterable<TermsRule>} rules  the rules of every included row's supporting sources
 */
export function attribution(terms, rules) {
  /** @type {Map<string, TermsRule>} */
  const used = new Map();
  for (const r of rules) used.set(r.id, r);
  const ordered = terms.rules.filter((r) => used.has(r.id));
  return {
    licence: terms.licence,
    credits: ordered.filter((r) => r.credit).map((r) => r.credit),
    statements: ordered.filter((r) => r.statement).map((r) => r.statement),
    excluded: terms.rules.filter((r) => !terms.classes[r.class]?.included).map((r) => ({ name: r.name, licence: r.licence || null, why: terms.classes[r.class]?.label || r.class })),
  };
}
