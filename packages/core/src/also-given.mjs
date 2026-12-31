// @ts-check
/**
 * What a source gives beside the figures a contest shows, as a table (owner, 28 Dec 2026: "are you sure
 * the wordings can't be done as structured data, templates, patterns, tables etc?").
 *
 * A contest file's `alsoGiven` holds one row for each: a second source's votes or spelling, seats by
 * party where the names have none, the spoilt votes of a council counted in areas, or a count whose
 * printed total is not the last one plus the transfer. A row without a source was worked out by
 * Civgraph. Civgraph's own side is read from the contest shown; only a printed total or
 * transfer that a row is about is held with it (`shown`). The words are OFFICIAL_CHECK_TEXT's. Pure: also-given.test.mjs.
 */
import { NO_PARTY_RECORDED } from './election-domain.mjs';
import { OFFICIAL_CHECK_TEXT } from './official-check.mjs';

/**
 * `of` is the candidate, or for seats the party as the source prints it (`party` as Civgraph holds it); a count's total or transfer without it is of the papers not transferable. `whole`: for the whole council, not the area.
 * `value` is what the source gives, or for a count the total worked out.
 * @typedef {{ figure: 'electorate' | 'validPoll' | 'spoiled', value: number, source?: string, whole?: boolean, count?: string, shown?: number }
 *   | { figure: 'votes', of: string, value: number, source: string }
 *   | { figure: 'seats', of: string, party: string, value: number | null, source: string }
 *   | { figure: 'party' | 'name', of: string, value: string, source: string }
 *   | { figure: 'count' | 'transfer', count: string, of?: string | null, shown: number | null, value: number | null, source?: string }} AlsoGiven
 * @typedef {{ name: string, party: string, shownParty?: string, firstPrefs: number | null, elected: boolean }} ShownCandidate
 * @typedef {{ label: string, civgraph: string, value: string, source: string }} AlsoGivenRow
 */

/** @param {ShownCandidate | undefined} c */
const partyShown = (c) => c?.shownParty || c?.party || NO_PARTY_RECORDED;

/** @param {string} words @param {Record<string, string>} facts */
const fill = (words, facts) => words.replace(/\{(\w+)\}/g, (all, key) => facts[key] ?? all);

/**
 * @param {readonly AlsoGiven[]} given
 * @param {readonly ShownCandidate[]} candidates
 * @param {{ words?: typeof OFFICIAL_CHECK_TEXT, formatNumber: (n: number) => string,
 *   figures: { electorate?: number | null, validPoll?: number | null, spoiled?: number | null } }} options
 * @returns {AlsoGivenRow[]}
 */
export function alsoGivenRows(given, candidates, { words = OFFICIAL_CHECK_TEXT, figures, formatNumber }) {
  const shown = (/** @type {number | null | undefined} */ n) => (n === null || n === undefined ? words.notListed : formatNumber(n));
  /** @param {AlsoGiven} g @returns {[string, string]} the row's label and what Civgraph shows */
  const ours = (g) => {
    switch (g.figure) {
      case 'votes': return [g.of, shown(candidates.find((c) => c.name === g.of)?.firstPrefs)];
      case 'name': return [words.name, g.of];
      case 'party': return [fill(words.partyOf, { name: g.of }), partyShown(candidates.find((c) => c.name === g.of))];
      case 'seats': return [`${words.membersFrom} ${g.of}`, formatNumber(candidates.filter((c) => c.elected && (c.party || NO_PARTY_RECORDED) === g.party).length)];
      case 'count': return [fill(words.countOf, { n: g.count, name: g.of ?? words.nonTransferable }), shown(g.shown)];
      case 'transfer': return [fill(words.countTransfer, { n: g.count, name: g.of ?? words.nonTransferable }), shown(g.shown)];
      default: if (g.count) return [fill(words.countOf, { n: g.count, name: words[g.figure] }), shown(g.shown)];
        return [g.whole ? fill(words.wholeCouncil, { figure: words[g.figure] }) : words[g.figure], shown(g.whole ? null : figures[g.figure])];
    }
  };
  return given.map((g) => {
    const [label, civgraph] = ours(g);
    return { label, civgraph, value: typeof g.value === 'string' ? g.value : shown(g.value), source: ('source' in g && g.source) || words.calculated };
  });
}

/**
 * The rows as a table.
 * @param {readonly AlsoGivenRow[]} rows
 * @param {(s: unknown) => string} esc
 * @param {typeof OFFICIAL_CHECK_TEXT} [words]
 */
export function alsoGivenHtml(rows, esc, words = OFFICIAL_CHECK_TEXT) {
  return `<table class="cg-table cg-table--compact official-check__table"><thead><tr><td></td><th scope="col" class="num">${esc(words.onCivgraph)}</th><th scope="col" class="num">${esc(words.alsoGiven)}</th><th scope="col">${esc(words.sourceColumn)}</th></tr></thead><tbody>${rows
    .map((r) => `<tr><th scope="row">${esc(r.label)}</th><td class="num">${esc(r.civgraph)}</td><td class="num">${esc(r.value)}</td><td>${esc(r.source)}</td></tr>`).join('')}</tbody></table>`;
}
