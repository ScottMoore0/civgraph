// @ts-check
/**
 * Which citation each figure of a contest came from (owner, 25 Dec 2026). Pure.
 *
 * A contest lists its citations; a statement says which one gave each figure, as compactly as it can
 * be said. Citations are counted from 1, in the order the contest lists them:
 *
 *   { "all": 1, "electorate": 2 }        every figure from the first, but the electorate from the second
 *   { "all": 1, "party@Ann Moore": 2 }   the same, but one candidate's party from the second
 *   { "electorate": 3 }                  only the electorate's source is known
 *
 * `all` is there only when every figure the contest holds has a known source. A figure left out of a
 * statement without `all` has no recorded source; nothing guesses one. The number of seats is mostly
 * known from the law, not from a contest's citations, so `all` does not cover it: `seats` is said
 * where a citation gave it, and never missed.
 *
 * A contest file says it in `figureSources`, counting its own citations (ownCitations below). The
 * provenance builder works the same statement out for older contests, where their records prove it,
 * and publishes it as `figures` on the contest's provenance record, counting that record's `sources`.
 */

/** The figures a statement can name, with what each is called in a message. */
export const FIGURES = Object.freeze({
  candidates: 'who stood',
  party: "the candidates' parties",
  votes: 'the votes',
  counts: 'the later counts',
  elected: 'who was elected, or the outcome',
  electorate: 'the electorate',
  totalPoll: 'the total poll',
  validPoll: 'the valid poll',
  spoiled: 'the spoilt votes',
  quota: 'the quota',
  seats: 'the seats',
});
/** The figures that belong to a candidate, and so can be said of one: "party@Ann Moore". */
const OF_A_CANDIDATE = new Set(['candidates', 'party', 'votes', 'counts', 'elected']);

/** @typedef {keyof typeof FIGURES} Figure */
/** A statement: figure (or `all`, or figure@candidate) to citation, counted from 1. @typedef {Record<string, number>} FigureSources */
/** One citation as a contest file names it. @typedef {{ title?: string, publisher?: string, url?: string }} OwnCitation */
/** The figures a statement must cover. @template {string} T @param {Iterable<T>} held */
const needed = (held) => [...held].filter((f) => f !== 'seats');
/** @typedef {Record<string, unknown>} Bag */

const bag = (/** @type {unknown} */ v) => (v && typeof v === 'object' && !Array.isArray(v) ? /** @type {Bag} */ (v) : {});
const bags = (/** @type {unknown} */ v) => (Array.isArray(v) ? v.map(bag) : []);
const given = (/** @type {unknown} */ v) => v !== null && v !== undefined && String(v).trim() !== '';
const any = (/** @type {Bag[]} */ rows, /** @type {string[]} */ keys) => rows.some((row) => keys.some((k) => given(row[k])));

/** The fields each poll figure is held in: a contest file's countInfo, its meta, or the file itself. @type {Partial<Record<Figure, string[]>>} */
const POLL_FIELDS = {
  electorate: ['Total_Electorate', 'electorate', 'total_electorate'],
  totalPoll: ['Total_Poll', 'total_poll', 'totalPoll'],
  validPoll: ['Valid_Poll', 'valid_poll', 'validPoll'],
  spoiled: ['Spoiled', 'spoiled', 'spoilt'],
  quota: ['Quota', 'quota'],
  seats: ['Number_Of_Seats', 'seats'],
};
const VOTES = ['Candidate_First_Pref_Votes', 'Total_Votes', 'first_pref'];

/** The poll figure a field holds, or null. @param {string} field @returns {Figure | null} */
export function pollFigure(field) {
  for (const [figure, fields] of Object.entries(POLL_FIELDS)) if (fields.includes(field)) return /** @type {Figure} */ (figure);
  return null;
}

/** The figures a candidate's fields hold. @param {string[]} fields @returns {Figure[]} */
export function candidateFigures(fields) {
  const has = (/** @type {string[]} */ names) => names.some((n) => fields.includes(n));
  /** @type {Figure[]} */
  const out = [];
  if (has(['Firstname', 'Surname', 'candidateName', 'name'])) out.push('candidates');
  if (has(['Party_Name', 'party', 'Party_As_Printed'])) out.push('party');
  if (has(VOTES)) out.push('votes');
  if (has(['counts', 'final_count', 'Transfers', 'Occurred_On_Count'])) out.push('counts');
  if (has(['Status', 'status'])) out.push('elected');
  return out;
}

const candidateRows = (/** @type {Bag} */ doc) => [...bags(bag(doc['Constituency'])['countGroup']), ...bags(doc['candidates'])];
const nameOf = (/** @type {Bag} */ row) => String(row['candidateName'] || row['name'] || `${row['Firstname'] ?? ''} ${row['Surname'] ?? ''}`).trim();

/** The name a row gives in full, or ''. @param {Bag} row */
const fullName = (row) => (given(row['candidateName']) || given(row['name']) || (given(row['Firstname']) && given(row['Surname'])) ? nameOf(row) : '');

/**
 * The figures one operation of a source-checked fix sets (scripts/build/election-manifest/corrections.mjs
 * lists the operations): a figure, or one candidate's as "party@Ann Moore".
 * @param {Bag} op
 * @returns {string[]}
 */
export function operationFigures(op) {
  switch (op['op']) {
    case 'set': {
      const figure = pollFigure(String(op['path']).split('.').pop() ?? '');
      return figure ? [figure] : [];
    }
    case 'candidate': return candidateFigures(Object.keys(bag(op['set']))).map((f) => `${f}@${fullName(bag(op['set'])) || op['name']}`);
    case 'candidateCount': return [`counts@${op['name']}`];
    case 'candidateById': {
      const name = fullName(bag(op['set']));
      return candidateFigures(Object.keys(bag(op['set']))).map((f) => (name ? `${f}@${name}` : f));
    }
    case 'addCandidate': case 'addCandidateRows': {
      const row = given(op['row']) ? bag(op['row']) : bags(op['rows'])[0] ?? {};
      return candidateFigures(Object.keys(row).filter((k) => given(row[k]))).map((f) => `${f}@${fullName(row)}`);
    }
    case 'candidateStages': return [`counts@${op['name']}`];
    case 'replaceCandidates': return [...figuresHeld({ candidates: op['candidates'] })];
    case 'replaceCountRows': return ['votes', 'counts'];
    default: return [];
  }
}

/** The candidates a contest file names. @param {unknown} doc @returns {Set<string>} */
export const candidateNames = (doc) => new Set(candidateRows(bag(doc)).map(nameOf).filter(Boolean));

/** The figures a contest file holds. @param {unknown} contest @returns {Set<Figure>} */
export function figuresHeld(contest) {
  const doc = bag(contest);
  const rows = candidateRows(doc);
  const polls = [bag(bag(doc['Constituency'])['countInfo']), bag(doc['meta']), doc];
  /** @type {Set<Figure>} */
  const held = new Set();
  for (const [figure, fields] of Object.entries(POLL_FIELDS)) if (any(polls, fields)) held.add(/** @type {Figure} */ (figure));
  if (rows.some((row) => nameOf(row))) held.add('candidates');
  if (any(rows, ['Party_Name', 'party'])) held.add('party');
  if (any(rows, VOTES) || given(doc['yes'])) held.add('votes');
  if (any(rows, ['Status', 'status']) || given(doc['outcome'])) held.add('elected');
  if (rows.some((row) => Number(row['Count_Number']) > 1 || (Array.isArray(row['counts']) && row['counts'].length > 1))) held.add('counts');
  return held;
}

/** The citations a contest file names itself, in the order a statement counts them: `source`, then `sources`, then `source_url`. @param {unknown} contest @returns {OwnCitation[]} */
export function ownCitations(contest) {
  const doc = bag(contest);
  const named = /** @type {OwnCitation[]} */ ([bag(doc['source']), ...bags(doc['sources'])].filter((s) => given(s['title'])));
  const own = named.filter((s, i) => named.findIndex((o) => o.title === s.title && (o.url ?? '') === (s.url ?? '')) === i);
  const url = doc['source_url'];
  return typeof url === 'string' && url && !own.some((s) => s.url === url) ? [...own, { url }] : own;
}

/**
 * What is wrong with a statement.
 * @param {unknown} statement
 * @param {{ citations: number, held: Iterable<string>, names?: Set<string> }} contest how many citations it counts, the figures (or figure@candidate) it must cover, and the candidates it may name
 * @returns {string[]}
 */
export function statementErrors(statement, { citations, held, names }) {
  if (!statement || typeof statement !== 'object' || Array.isArray(statement)) return ['is not an object of figure to citation, such as { "all": 1, "electorate": 2 }'];
  /** @type {string[]} */
  const errors = [];
  const said = Object.entries(statement);
  for (const [key, n] of said) {
    const at = key.indexOf('@');
    const figure = at < 0 ? key : key.slice(0, at);
    if (key !== 'all' && !Object.hasOwn(FIGURES, figure)) errors.push(`names "${key}", which is not a figure (${Object.keys(FIGURES).join(', ')}, or all)`);
    else if (at >= 0 && !OF_A_CANDIDATE.has(figure)) errors.push(`gives "${key}", but ${/** @type {Record<string, string>} */ (FIGURES)[figure]} belongs to the contest, not to a candidate`);
    else if (at >= 0 && names && !names.has(key.slice(at + 1))) errors.push(`gives "${key}", but no candidate here has that name`);
    if (!Number.isInteger(n) || n < 1 || n > citations) errors.push(`says ${key} is from citation ${JSON.stringify(n)}, but there ${citations === 1 ? 'is 1 citation' : `are ${citations} citations`}, counted from 1`);
  }
  if (!said.some(([key]) => key === 'all')) {
    const missing = needed(held).filter((figure) => !said.some(([key]) => key === figure || key === figure.split('@')[0]));
    const words = /** @type {Record<string, string>} */ (FIGURES);
    if (missing.length) errors.push(`does not say where ${missing.map((f) => { const [figure = f, name] = f.split('@'); return `${words[figure]}${name ? ` (${name})` : ''}`; }).join(', ')} came from`);
  }
  return errors;
}

/**
 * What is wrong with a contest file that must say where its figures came from.
 * @param {unknown} contest
 * @returns {string[]}
 */
export function contestStatementErrors(contest) {
  const citations = ownCitations(contest);
  if (!citations.length) return ['names no source: give `source` a title (and `sources` for any others)'];
  const statement = bag(contest)['figureSources'];
  if (statement === undefined) {
    return [`does not say which source each figure came from: add "figureSources": { "all": 1 }${citations.length > 1 ? `, with the figures taken from the other ${citations.length - 1} named, such as "electorate": 2` : ''}`];
  }
  return statementErrors(statement, { citations: citations.length, held: figuresHeld(contest), names: candidateNames(contest) }).map((e) => `figureSources ${e}`);
}

/**
 * One layer's word on where figures came from. `citation` null: the layer changed the figures and
 * does not say from what, so whatever was known of them no longer holds. `fill`: it counts only for
 * a figure nothing before it gave.
 * @typedef {{ figures: string[], citation: number | null, fill?: boolean }} FigureClaim
 */

/**
 * The statement a contest's claims come to, in the order the layers are laid (a later one wins), or
 * null where they prove nothing.
 * @param {FigureClaim[]} claims
 * @param {Iterable<Figure>} held the figures the contest holds
 * @returns {FigureSources | null}
 */
export function statementOf(claims, held) {
  /** @type {number | null} */
  let base = null;
  /** @type {Map<string, number | null>} */
  const known = new Map();
  for (const { figures, citation, fill } of claims) {
    for (const key of figures) {
      if (key === 'all') { base = citation; known.clear(); continue; }
      const [figure = key] = key.split('@');
      if (fill && known.has(key)) continue;
      if (key === figure) for (const k of [...known.keys()]) if (k.startsWith(`${figure}@`)) known.delete(k);
      // One candidate's figure of unknown source leaves the figure as a whole unproved.
      if (citation === null) known.delete(key);
      known.set(citation === null ? figure : key, citation);
    }
  }
  const whole = [...known.keys()].filter((k) => !k.includes('@'));
  const wanted = needed(new Set([.../** @type {Figure[]} */ (whole), ...held]));
  const from = (/** @type {string} */ figure) => (known.has(figure) ? known.get(figure) ?? null : figure === 'seats' ? null : base);
  const proved = wanted.filter((f) => from(f) !== null);
  /** @type {FigureSources} */
  const out = {};
  const complete = proved.length === wanted.length && (wanted.length > 0 || base !== null);
  if (complete) {
    const uses = new Map();
    for (const f of proved) uses.set(from(f), (uses.get(from(f)) ?? 0) + 1);
    out['all'] = base ?? [...uses].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0];
  }
  for (const f of proved) if (from(f) !== out['all']) out[f] = /** @type {number} */ (from(f));
  const seats = from('seats');
  if (seats !== null) out['seats'] = seats;
  for (const [key, n] of known) {
    if (key.includes('@') && n !== null && n !== from(/** @type {string} */ (key.split('@')[0]))) out[key] = n;
  }
  return Object.keys(out).length ? out : null;
}
