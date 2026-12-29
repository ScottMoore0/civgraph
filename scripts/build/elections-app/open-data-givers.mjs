// @ts-check
/**
 * Which of a contest's sources give its result (coordinator, 29 Dec 2026): who stood, the votes, the
 * later counts and who won. A paper that gives only the electors, the seats, the turnout, a date or a
 * party label supports that figure and no more, so it cannot put the contest under its own licence.
 * Read by contestReuse (open-data-model.mjs). Pure; election-open-data-givers.test.mjs.
 */

/** @typedef {import('./open-data-model.mjs').Source} Source */
/**
 * What a source gives of the result: all of it; part of it; none of it (another figure only); or not said.
 * @typedef {'all' | 'part' | 'none' | 'unsaid'} Reach
 */
/**
 * The contest's published result, as the reach of a source is read against it.
 * @typedef {object} Result
 * @property {Array<{ name?: string | null, votes?: number | null, elected?: boolean }>} candidates  votes null: no poll for it
 * @property {boolean} [counts]  it holds counts after the first
 * @property {boolean} [electorate]  it holds an electorate
 */

/** The figures of a contest's figures record (packages/core/src/figure-sources.mjs) that are its result. */
const RESULT = new Set(['all', 'candidates', 'votes', 'counts', 'elected']);
/** What a citation's `supplies` names, where that is the result or a part of it ("candidate identity" is which person a name is). @type {Record<string, Reach>} */
const SUPPLIES = {
  'every count': 'all', 'candidates, votes and winners': 'all',
  'votes': 'part', 'first preferences': 'part', 'count stages': 'part', 'who was elected': 'part', 'candidate names': 'part',
  'missing candidates': 'part', "the Ceann Comhairle's automatic return": 'part',
  'figures': 'unsaid', 'the corrected figures': 'unsaid',
};
/** @type {Reach[]} */
const ORDER = ['none', 'unsaid', 'part', 'all'];

const plain = (/** @type {unknown} */ s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Whether a text prints a number, with or without its commas. @param {string} text @param {number} n */
const prints = (text, n) => new RegExp(`(?<![\\d,.])(?:${n}|${n.toLocaleString('en-GB')})(?![\\d]|[,.]\\d)`).test(text);

/**
 * Whether a list of single figures ("All agree: John Martin 578 votes; …") has the whole result: every
 * candidate's votes, or, where there was no poll, every member returned.
 * @param {string} check
 * @param {Result} result
 */
function listsAll(check, { candidates, counts }) {
  const polled = candidates.filter((c) => c.votes !== null && c.votes !== undefined);
  if (polled.length) return !counts && polled.every((c) => prints(check, Number(c.votes)));
  const said = plain(check);
  const winners = candidates.filter((c) => c.elected);
  return winners.length > 0 && /\b(elected|returned)\b/.test(said) && winners.every((c) => said.includes(plain(c.name).split(/[\s,]+/).filter(Boolean).pop() ?? '?'));
}

/**
 * What a checked source gives, from the words its check records.
 * @param {Source} source
 * @param {Result} result
 * @returns {Reach}
 */
function reachOfCheck(source, result) {
  const check = String(source.check || '');
  if (!check) return 'unsaid';
  const polled = result.candidates.some((c) => c.votes !== null && c.votes !== undefined);
  if (source.scope === 'this election' || /^Figures for the whole election/.test(check)) return 'none';
  // Elliott's volume: a contest is marked only when every candidate, vote and count agreed (elliott-verified-contests.json).
  if (/^(?:\d+ figures|unopposed), p\. \d/.test(check)) return 'all';
  // Walker's: at least one figure agreed, the electorate perhaps among them.
  const inWalker = check.match(/^(\d+) figure\(s\) read from the volume/);
  if (inWalker) return Number(inWalker[1]) < result.candidates.length + (result.electorate ? 1 : 0) ? 'unsaid' : result.counts ? 'part' : 'all';
  if (/\bcontains the candidates and their votes/.test(check)) return result.counts ? 'part' : 'all';
  if (/\bevery (?:count|figure|name)\b[^.;]*\b(?:read|transcribed) from\b|^Every figure on the result sheet\b|\bfigures transcribed from this source/i.test(check)) return 'all';
  if (/^All agree:|^Compared with the report\b|^The book records\b/.test(check)) return listsAll(check, result) ? 'all' : /\b(votes|elected|stood|returned)\b/.test(check.replace(/\([^()]*\)/g, '')) ? 'part' : 'none';
  if (!polled) return /\bunopposed\b|\bmembers? returned\b|\bwho was elected\b|\bmembers elected\b|\bwinner\b/i.test(check) ? 'all' : /\bcandidate/i.test(check) ? 'part' : 'none';
  // What a bracket says (the day, the paper, "returned in 1852") is not what was compared.
  const outside = check.replace(/\([^()]*\)/g, '');
  const everyVote = /^Every candidate's (?:figure|first preferences)/.test(check)
    || (/\bcandidate(?:s|s,| names)\b/i.test(check) && /\b(?:votes|first[- ]preferences?)\b/i.test(check) && !/\bparty (?:votes|first|list)/i.test(check));
  if (everyVote) return !result.counts || /\b(?:stage (?:totals|transfers)|counts?\b(?! spreadsheet| details))/i.test(check) ? 'all' : 'part';
  return /\b(?:first[- ]preferences?|votes|elected|returned|candidates?)\b/i.test(outside) ? 'part' : 'none';
}

/**
 * Whether a source was only consulted for a correction that another, checked source settled.
 * @param {Source} source
 * @param {Source[]} sources  the contest's citations
 */
const onlyConsulted = (source, sources) => source.origin === 'correction' && /^also consulted\b/.test(String(source.check || ''))
  && sources.some((s) => s.origin === 'correction' && /^checked against this source, and corrected\b/.test(String(s.check || '')) && String(s.supplies) === String(source.supplies));

/**
 * What a source gives of the contest's result.
 * @param {Source} source
 * @param {Result} result
 * @param {Source[]} [sources]  the contest's citations
 * @returns {Reach}
 */
export function reachOf(source, result, sources = []) {
  if (onlyConsulted(source, sources)) return 'none';
  const taken = source.origin === 'import' || source.origin === 'correction';
  const named = (source.supplies || []).map((s) => SUPPLIES[s] ?? 'none');
  if (taken && named.length) return /** @type {Reach} */ (ORDER.filter((r) => named.includes(r)).pop());
  const checked = source.checked === true || source.checked === 1;
  if (!checked) return 'unsaid';
  const said = reachOfCheck(source, result);
  return taken && said === 'none' ? 'unsaid' : said;
}

/**
 * The sources the record itself names for the result, and whether it names one for the whole of it.
 * @param {Source[]} sources  the contest's citations in their order (the record counts them from 1)
 * @param {Record<string, number> | null | undefined} figures  the contest's figures record
 * @param {Result} result
 * @returns {{ named: Source[], whole: boolean }}
 */
export function recordedGivers(sources, figures, result) {
  /** @type {Source[]} */
  const named = [];
  for (const [figure, n] of Object.entries(figures || {})) {
    const source = sources[Number(n) - 1];
    if (source && RESULT.has(String(figure.split('@')[0])) && !named.includes(source)) named.push(source);
  }
  const has = (/** @type {string} */ f) => Boolean(figures && f in figures);
  const polled = result.candidates.some((c) => c.votes !== null && c.votes !== undefined);
  return { named, whole: has('all') || (has('candidates') && has('elected') && (!polled || has('votes')) && (!result.counts || has('counts'))) };
}

/** The columns each other recorded figure fills, for the values left out of a file (the seats are the law's). @type {Record<string, string[]>} */
const COLUMNS = { electorate: ['electorate', 'turnout_pct'], validPoll: ['valid_poll'], quota: ['quota'] };

/**
 * The columns whose figure the record says came from a source `excluded` names.
 * @param {Source[]} sources  the contest's citations in their order
 * @param {Record<string, number> | null | undefined} figures
 * @param {(source: Source) => boolean} excluded
 * @returns {string[]}
 */
export function columnsFrom(sources, figures, excluded) {
  return Object.entries(figures || {}).flatMap(([figure, n]) => {
    const source = sources[Number(n) - 1];
    return source && COLUMNS[figure] && excluded(source) ? COLUMNS[figure] : [];
  });
}

/**
 * Whether a checked source prints this electorate itself ("All agree: electorate 4,474 …"): the figure is then
 * that source's too, wherever ours was first read.
 * @param {Source} source
 * @param {number | null | undefined} electorate
 */
export const printsElectorate = (source, electorate) => Boolean(electorate) && (source.checked === true || source.checked === 1)
  && [...String(source.check || '').matchAll(/\belectorate:? ([\d,]+)/g)].some((m) => Number(String(m[1]).replace(/,/g, '')) === electorate);
