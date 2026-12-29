/**
 * Civgraph's open election data (owner decision O-A, 29 Nov 2026): pure functions that decide
 * which contests and values may go into the downloads, and into which set of files, and shape
 * their rows. The terms are data (data/elections/open-data-terms.json); the walk over the records
 * build and the files are scripts/build/elections-app/open-data.mjs. No I/O here;
 * election-open-data.test.mjs.
 *
 * The rule, from the terms file: a contest is in the CC BY 4.0 files only when a source that gives
 * its result (who stood, the votes, who won) is in a class whose set is "cc-by" and the result was
 * not taken from a share-alike one; one with a share-alike source for its result, or where it can't
 * be told, is in the separate CC BY-SA 4.0 files (owner decision of 1 Dec 2026, option 2; the
 * result's own source, 29 Dec 2026: open-data-givers.mjs); otherwise it is withheld, with the
 * reason. A supporting source is one checked against the figures, or the one the figures were
 * imported or corrected from; a bibliography entry that only says a volume
 * covers the contest, or a footnote of a Wikipedia article, supports nothing. Every row carries
 * the citation of the source it rests on.
 */
import { POSTAL_COLUMNS, REJECTED_REASONS } from '@civgraph/core/ballot-paper-statistics.mjs';
import { extractRow, num } from './model.mjs';
import { columnsFrom, printsElectorate, reachOf, recordedGivers } from './open-data-givers.mjs';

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
 * @property {boolean} [bindsTaken]  figures taken from this source (imported or corrected from it) put the contest in its set, whatever else supports it
 * @property {boolean} [bindsCounts]  a contest whose every count is taken from this source (Source.counts) goes into its set, whatever else supports it
 * @property {string} [citeAs]    a row's citation, with {article} (the Wikipedia article)
 * @property {string} [creditAs]  a row's credit, with {article}
 *
 * @typedef {'cc-by' | 'share-alike'} FileSet  the set of files a contest goes into: CC BY 4.0, or CC BY-SA 4.0
 *
 * @typedef {{ id: string, name: string, url: string, credit: string }} Licence
 *
 * @typedef {object} Terms
 * @property {Licence} licence
 * @property {{ licence: Licence, about?: string }} shareAlike
 * @property {Record<string, { set: FileSet | null, label: string }>} classes
 * @property {string} defaultClass
 * @property {TermsRule[]} rules
 * @property {Record<string, { column: string, prefix: string, url?: string, confidence?: string[] }>} personIds
 * @property {{ layers: Record<string, string> }} areaCodes
 * @property {Array<{ field: string, sourceField: string, exclude: string, class?: string, also?: string[] }>} valueRules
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
 * @property {boolean} [counts]  every count shown is taken from it (its provenance supplies 'every count')
 * @property {string[]} [supplies]  what was taken from it, where that is recorded
 * @property {string | null} [check]  what it was compared for, in words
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
 * A source's terms rule, class, and the set of files its figures may go into (null: none).
 * @param {Terms} terms
 * @param {Source} source
 * @returns {{ rule: TermsRule | null, cls: string, set: FileSet | null }}
 */
export function classifySource(terms, source) {
  const rule = ruleFor(terms, source);
  const cls = rule ? rule.class : terms.defaultClass;
  return { rule, cls, set: terms.classes[cls]?.set ?? null };
}

/**
 * The title of the Wikipedia article a source is, from its URL (/wiki/<Title>, without the
 * section), else its title; null when it has neither.
 * @param {Source | null} source
 * @returns {string | null}
 */
export function wikipediaArticle(source) {
  const url = String(source?.url || '');
  const m = url.match(/^https?:\/\/[a-z-]+\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)/i);
  if (m) {
    let title = /** @type {string} */ (m[1]);
    try { title = decodeURIComponent(title); } catch { /* keep it as written */ }
    return title.replace(/_/g, ' ').trim() || null;
  }
  const title = String(source?.title || '').trim();
  return title || null;
}

/**
 * The works a Wikipedia article names as the source of a contest's table: its citations scoped
 * to this contest (else to the same section), as "title (publisher)", each once.
 * @param {Source[]} sources  the contest's citations
 * @returns {string[]}
 */
export function articleCites(sources) {
  const fromArticle = (sources || []).filter((s) => s?.origin === 'wikipedia-citation');
  const contest = fromArticle.filter((s) => s.scope === 'this contest');
  const picked = contest.length ? contest : fromArticle.filter((s) => s.scope === 'same section');
  /** @type {string[]} */
  const out = [];
  for (const s of picked) {
    const title = String(s.title || '').trim();
    if (!title) continue;
    const publisher = String(s.publisher || '').replace(/\s*\(via [^)]*\)\s*$/i, '').trim();
    const work = publisher && publisher !== title ? `${title} (${publisher})` : title;
    if (!out.includes(work)) out.push(work);
  }
  return out;
}

/**
 * Whether two Wikipedia article titles name one article (case, underscores and spacing aside).
 * @param {string} a @param {string} b
 */
export const sameArticle = (a, b) => {
  const norm = (/** @type {string} */ t) => t.replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  return norm(a) === norm(b);
};

/** @param {string} pattern @param {Record<string, string>} values */
const fillIn = (pattern, values) => pattern.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');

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
 * @typedef {object} Reuse
 * @property {FileSet | null} set  the files the contest goes into; null: withheld
 * @property {Source | null} cite  the source its row rests on (a checked one first)
 * @property {TermsRule[]} rules   the terms rules of every usable supporting source of that set
 * @property {string} citation     the row's source text
 * @property {string} credit       the row's credit
 * @property {string | null} reason  why it is withheld
 */

/**
 * Whether a contest may go into the downloads, into which set of files, and on what. The licence is
 * that of the source of its result. In order:
 *   1. the record names a share-alike source for the result, or the figures were taken from one whose
 *      rule binds them (bindsTaken: the Department's results books; bindsCounts: Wikipedia, where
 *      every count is its table's; owner approval of 7 Dec 2026): the share-alike files, whole;
 *   2. the record names CC BY sources for the whole result, or one CC BY source gives all of it: the
 *      CC BY files;
 *   3. the contest was imported from a CC BY source's own page of it, and Wikipedia is only cited beside
 *      it (the same approval of 7 Dec 2026): the CC BY files;
 *   4. it can't be told, or the result is mixed: the share-alike files when a share-alike source may
 *      have given any of it; else the CC BY files on a CC BY source that may have.
 * A source that gives only another figure (electors, seats, turnout, a date, a party label) decides
 * nothing. A share-alike contest credits its other sources too; a Wikipedia one is cited
 * "Wikipedia, '<article>'" (", citing <work>" where the article names the source of its table) and
 * credited to "Wikipedia contributors". The works are the contest's wikipedia-citation sources, which
 * were harvested from one article (tableArticle): they are named only when that is the article the
 * row cites.
 * @param {Terms} terms
 * @param {Source[]} sources  the contest's citations, in their order
 * @param {{ tableArticle?: string | null, figures?: Record<string, number> | null, result?: import('./open-data-givers.mjs').Result }} [opts]
 *   the article the contest's Wikipedia citations come from; its record of which source gave which figure; its result
 * @returns {Reuse}
 */
export function contestReuse(terms, sources, { tableArticle = null, figures = null, result = { candidates: [] } } = {}) {
  const { named, whole } = recordedGivers(sources || [], figures, result);
  const uses = (/** @type {Source} */ s) => named.includes(s) || (isSupporting(s) && reachOf(s, result, sources) !== 'none');
  // An article's reference is a source of the result only where nothing else is, and its page was read and has it.
  const last = (sources || []).some(uses) ? [] : (sources || []).filter((s) => s.scope === 'article' && isSupporting({ ...s, scope: null }) && reachOf(s, result, sources) !== 'none');
  const supporting = (sources || []).filter((s) => isSupporting(s) || named.includes(s) || last.includes(s));
  /** @typedef {{ source: Source, rule: TermsRule | null, reach: import('./open-data-givers.mjs').Reach }} Use */
  /** @type {Record<FileSet, Use[]>} */
  const usable = { 'cc-by': [], 'share-alike': [] };
  /** @type {Set<string>} */
  const blocked = new Set();
  let othersOnly = supporting.length > 0;
  for (const source of supporting) {
    const { rule, cls, set } = classifySource(terms, source);
    const reach = named.includes(source) ? (whole && named.length === 1 ? 'all' : 'part') : reachOf(source, result, sources);
    if (reach !== 'none') othersOnly = false;
    if (set) usable[set].push({ source, rule, reach });
    else if (reach !== 'none') blocked.add(rule ? rule.name : cls);
  }
  const taken = (/** @type {Use} */ u) => u.source.origin === 'import' || u.source.origin === 'correction';
  const mayGive = (/** @type {FileSet} */ set) => usable[set].filter((u) => u.reach !== 'none');
  const bound = usable['share-alike'].find((u) => named.includes(u.source) || (u.rule?.bindsTaken && taken(u)) || (u.rule?.bindsCounts && u.source.counts === true));
  const recorded = whole && named.every((s) => classifySource(terms, s).set === 'cc-by') ? usable['cc-by'].find((u) => named.includes(u.source)) : undefined;
  const isChecked = (/** @type {Use} */ u) => u.source.checked === true || u.source.checked === 1;
  const gives = recorded || usable['cc-by'].find((u) => u.reach === 'all' && isChecked(u)) || usable['cc-by'].find((u) => u.reach === 'all');
  const imported = mayGive('share-alike').every((u) => u.reach === 'unsaid') ? mayGive('cc-by').find((u) => u.source.origin === 'import') : undefined;
  /** @type {FileSet | null} */
  const set = bound ? 'share-alike' : gives || imported ? 'cc-by' : mayGive('share-alike').length ? 'share-alike' : mayGive('cc-by').length ? 'cc-by' : null;
  if (!set) {
    const reason = blocked.size
      ? `rests only on ${[...blocked].sort().join(', ')} (cross-check only)`
      : othersOnly ? 'its sources give other figures, not its result' : 'no source supports its figures';
    return { set: null, cite: null, rules: [], citation: '', credit: '', reason };
  }
  const list = set === 'share-alike' ? [...usable['share-alike'], ...usable['cc-by']] : usable[set];
  const candidates = mayGive(set);
  const picked = bound || (set === 'cc-by' && gives) || candidates.find((u) => named.includes(u.source)) || candidates.find(isChecked) || /** @type {Use} */ (candidates[0]);
  const cite = picked.source;
  /** @type {Map<string, TermsRule>} */
  const rules = new Map();
  for (const u of list) if (u.rule) rules.set(u.rule.id, u.rule);
  let citation = citationText(cite);
  let credit = creditOf([...rules.values()]);
  const own = picked.rule;
  const article = own?.citeAs ? wikipediaArticle(cite) : null;
  if (own?.citeAs && article) {
    const same = !!tableArticle && sameArticle(tableArticle, article);
    const works = same ? articleCites(sources) : [];
    citation = fillIn(own.citeAs, { article }) + (works.length ? `, citing ${works.join('; ')}` : '');
    if (own.creditAs) credit = [fillIn(own.creditAs, { article }), ...[...rules.values()].filter((r) => r !== own).map((r) => r.credit)].filter(Boolean).join('; ');
  }
  return { set, cite, rules: [...rules.values()], citation, credit, reason: null };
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
 * The value rules a contest breaks: the fields to leave empty in a set of files because their
 * figure came from a source that set excludes (an electorate read from a Wikipedia article stays
 * empty in the CC BY 4.0 files and is kept in the share-alike files).
 * @param {Terms} terms
 * @param {Record<string, unknown> | null} payload  the contest's stored record that names the figure's source
 * @param {FileSet} [set]  the files the row goes into (default the CC BY 4.0 files)
 * @param {{ sources?: Source[], figures?: Record<string, number> | null, electorate?: number | null }} [contest]
 *   its citations and its record of which gave which figure; an electorate that a source of this set
 *   prints too is kept
 * @returns {string[]}
 */
export function withheldFields(terms, payload, set = 'cc-by', { sources = [], figures = null, electorate = null } = {}) {
  /** @type {string[]} */
  const out = [];
  for (const r of terms.valueRules || []) {
    if (r.class && terms.classes[r.class]?.set === set) continue;
    const said = payload ? payload[r.sourceField] : null;
    if (typeof said === 'string' && said.toLowerCase().includes(r.exclude.toLowerCase())) out.push(r.field, ...(r.also || []));
  }
  const setOf = (/** @type {Source} */ s) => classifySource(terms, s).set;
  out.push(...columnsFrom(sources, figures, (s) => set === 'cc-by' && setOf(s) === 'share-alike'));
  const kept = sources.some((s) => setOf(s) === set && printsElectorate(s, electorate)) ? new Set(['electorate', 'turnout_pct']) : new Set();
  return [...new Set(out)].filter((f) => !kept.has(f));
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
  // Added last (23 Dec 2026), so the earlier columns keep their places.
  'party_as_printed',
]);

/** @param {string} id */
const snake = (id) => id.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
/**
 * A contest's rejected ballot papers by reason, and its postal and proxy votes, where held
 * (w63-figures): contests-file columns, each with the ballotPapers field it is read from.
 */
export const BALLOT_PAPER_COLUMNS = Object.freeze([
  ...REJECTED_REASONS.map((r) => /** @type {const} */ ([`rejected_${snake(r)}`, 'rejected', r])),
  /** @type {const} */ (['rejected_total', 'rejected', 'total']),
  ...POSTAL_COLUMNS.map((c) => /** @type {const} */ ([`postal_${snake(c)}`, 'postal', c])),
  /** @type {const} */ (['proxy_votes', 'postal', 'proxies']),
]);

/** The columns of the contests files (one row per contest). New columns go at the end (R13). */
export const CONTEST_COLUMNS = Object.freeze([
  'election_key', 'election', 'body', 'body_slug', 'kind', 'voting_system', 'date', 'year',
  'contest_seq', 'contest', 'contest_slug', 'area_gss_code', 'democracyclub_ballot_id',
  'seats', 'candidates', 'electorate', 'turnout_pct', 'quota', 'valid_poll', 'unopposed',
  'source_status', 'source', 'source_url', 'credit', 'civgraph_url',
  ...BALLOT_PAPER_COLUMNS.map(([column]) => column), 'ballot_papers_source',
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
 * @param {{ cite: Source | null, rules: TermsRule[], citation?: string, credit?: string }} args.reuse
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
    source: reuse.citation ?? citationText(reuse.cite),
    source_url: reuse.cite?.url || reuse.cite?.archiveUrl || '',
    credit: reuse.credit ?? creditOf(reuse.rules),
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
      party_as_printed: c.party_as_printed || c.meta?.partyAsPrinted || null,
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
    ...ballotPaperColumns(contest.meta?.ballotPapers),
  });
  return { candidacies, contest: row };
}

/**
 * The ballot-paper columns of a contest row; every one null where the contest has none.
 * @param {import('@civgraph/core/ballot-paper-statistics.mjs').ContestBallotPapers | null | undefined} papers
 */
export function ballotPaperColumns(papers) {
  const from = /** @type {Record<string, Record<string, unknown> | null> | null} */ (/** @type {unknown} */ (papers ?? null));
  /** @type {Record<string, unknown>} */
  const out = Object.fromEntries(BALLOT_PAPER_COLUMNS.map(([column, table, field]) => [column, from?.[table]?.[field] ?? null]));
  out['ballot_papers_source'] = papers ? citationText({ title: papers.source.title, publisher: papers.source.publisher, url: papers.source.archiveUrl || papers.source.url }) : null;
  return out;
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
 * The attribution text of one set of files: its licence and credit line, the credits of the
 * sources used with credit, and the licence statements of the open sources used, each once; the
 * sources whose figures are in no file (excluded), and those whose figures are in the other set
 * (elsewhere).
 * @param {Terms} terms
 * @param {Iterable<TermsRule>} rules  the rules of every included row's supporting sources
 * @param {FileSet} [set]  default the CC BY 4.0 files
 */
export function attribution(terms, rules, set = 'cc-by') {
  /** @type {Map<string, TermsRule>} */
  const used = new Map();
  for (const r of rules) used.set(r.id, r);
  const ordered = terms.rules.filter((r) => used.has(r.id));
  const setOf = (/** @type {TermsRule} */ r) => terms.classes[r.class]?.set ?? null;
  const describe = (/** @type {TermsRule} */ r) => ({ name: r.name, licence: r.licence || null, why: terms.classes[r.class]?.label || r.class });
  return {
    licence: set === 'share-alike' ? terms.shareAlike.licence : terms.licence,
    credits: ordered.flatMap((r) => (r.credit ? [r.credit] : [])),
    statements: ordered.flatMap((r) => (r.statement ? [r.statement] : [])),
    excluded: terms.rules.filter((r) => setOf(r) === null).map(describe),
    elsewhere: terms.rules.filter((r) => setOf(r) !== null && setOf(r) !== set).map(describe),
  };
}
