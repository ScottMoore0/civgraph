// @ts-check
/**
 * A contest checked against the official results, as a table (owner, 24 Dec 2026, "I approve the
 * patterns and tables", for the 32 Irish council contests of 1974 that Civgraph filled from
 * IrelandElection.com: D:\civgraph-intake\wave61-2026-12-22\for-the-owner\1c Patterns and sample table.html).
 *
 * The record (data/elections/corrections/source-checked-fixes.json, its `officialResults`) holds only
 * what the official book and the candidates' source say: the party totals that differ from Civgraph's,
 * the corrections made to the source and where the candidates came from. The official valid poll and
 * seats are the record's own `set` operations, and the book its official source
 * (scripts/build/election-manifest/corrections.mjs puts them together as the contest's officialCheck).
 * Civgraph's figures are added up here from the candidates the page shows, never typed: a row
 * differs when the two figures differ. The words are keyed in data/i18n/strings/elections.txt (R10).
 * Pure: tests/unit/official-check.test.mjs.
 */

/** The table's fixed words (keys elections.official_check.* of data/i18n/strings/elections.txt). */
export const OFFICIAL_CHECK_TEXT = Object.freeze({
  // The label the contest's correction note already had (scripts/build/election-manifest/classify.mjs), now over the table.
  heading: 'Corrected',
  onCivgraph: 'On Civgraph',
  official: 'Official results',
  candidates: 'Candidates',
  notListed: 'Not listed',
  validPoll: 'Valid poll',
  partyTotals: 'Party totals',
  otherParties: 'Other parties',
  others: 'Others',
  allMatch: 'All match',
  members: 'Members elected',
  corrected: 'Corrected on Civgraph',
  source: 'IrelandElection.com',
  missing: 'Missing',
  added: 'Added',
  partyOf: '{name}’s party',
  nameParty: '{name} ({party})',
  candidatesFrom: 'Candidates:',
  officialFrom: 'Official results:',
  fromSource: 'IrelandElection.com',
  fromCorrected: 'IrelandElection.com, corrected from newspapers of the time',
  fromSamePapers: 'IrelandElection.com. Newspapers print the same votes.',
  fromPartly: 'IrelandElection.com ({listed} of the {count}) and newspapers of the time',
  book: '{publisher}, {year}, {pages}',
  // Draft (data/owner-wording.json official-check-differs): the mark on a row whose two figures differ, so the shading is not the only sign.
  differs: 'Differs',
});

/**
 * @typedef {{ candidate: string, party?: string, sourceVotes?: number, sourceParty?: string, sourceMissing?: boolean }} CheckCorrection
 * @typedef {{
 *   candidatesFrom: 'source' | 'corrected' | 'same-in-papers' | 'partly',
 *   listed?: number,
 *   partiesDiffer?: Array<{ party: string, votes: number }>,
 *   corrected?: CheckCorrection[],
 *   validPoll: number,
 *   seats: number,
 *   book: { publisher: string, year: string, pages: string },
 * }} OfficialCheck
 * @typedef {{ name: string, party: string, shownParty?: string, firstPrefs: number | null, elected: boolean }} CheckCandidate
 * @typedef {{ label: string, civgraph: string, official: string, differs: boolean, together?: boolean }} CheckRow
 * @typedef {{ label: string, source: string, civgraph: string }} CorrectionRow
 * @typedef {{ rows: CheckRow[], corrections: CorrectionRow[], candidatesFrom: string, officialFrom: string }} CheckTable
 * @typedef {typeof OFFICIAL_CHECK_TEXT} CheckWords
 */

const INDEPENDENT = 'Independent';

/** @param {string} words @param {Record<string, string | number>} facts */
const fill = (words, facts) => words.replace(/\{(\w+)\}/g, (all, key) => (key in facts ? String(facts[key]) : all));

/**
 * The contest's check as rows, with Civgraph's figures added up from its candidates.
 * @param {OfficialCheck} check
 * @param {CheckCandidate[]} candidates
 * @param {{ words?: CheckWords, formatNumber: (n: number) => string }} options
 * @returns {CheckTable}
 */
export function officialCheckTable(check, candidates, { words = OFFICIAL_CHECK_TEXT, formatNumber }) {
  /** @type {Map<string, string>} */
  const shown = new Map();
  /** @type {Map<string, number>} */
  const byParty = new Map();
  for (const c of candidates) {
    if (!shown.has(c.party)) shown.set(c.party, c.shownParty || c.party);
    byParty.set(c.party, (byParty.get(c.party) || 0) + (c.firstPrefs || 0));
  }
  /** @param {string} party */
  const partyLabel = (party) => (party === INDEPENDENT ? words.others : shown.get(party) || party);
  const sum = candidates.reduce((n, c) => n + (c.firstPrefs || 0), 0);
  const elected = candidates.filter((c) => c.elected).length;
  /** @type {CheckRow[]} */
  const rows = [
    { label: words.candidates, civgraph: formatNumber(candidates.length), official: words.notListed, differs: false },
    { label: words.validPoll, civgraph: formatNumber(sum), official: formatNumber(check.validPoll), differs: sum !== check.validPoll },
  ];
  const differ = check.partiesDiffer || [];
  for (const { party, votes } of differ) {
    const ours = byParty.get(party) || 0;
    rows.push({ label: partyLabel(party), civgraph: formatNumber(ours), official: formatNumber(votes), differs: ours !== votes });
  }
  const rest = [...byParty.keys()].filter((p) => !differ.some((d) => d.party === p));
  if (rest.length) {
    const label = !differ.length ? words.partyTotals : rest.length === 1 ? partyLabel(/** @type {string} */ (rest[0])) : words.otherParties;
    rows.push({ label, civgraph: words.allMatch, official: words.allMatch, differs: false, together: true });
  }
  rows.push({ label: words.members, civgraph: formatNumber(elected), official: formatNumber(check.seats), differs: elected !== check.seats });

  /** @type {CorrectionRow[]} */
  const corrections = [];
  for (const fix of check.corrected || []) {
    // The candidate by name, and by party where two share the name (Kilkenny's two Thomas Hogans).
    const same = candidates.filter((c) => c.name === fix.candidate && (fix.party === undefined || c.party === fix.party));
    const ours = same.length === 1 ? same[0] : undefined;
    if (!ours) continue;
    if (fix.sourceVotes !== undefined) corrections.push({ label: fix.candidate, source: formatNumber(fix.sourceVotes), civgraph: ours.firstPrefs === null ? '' : formatNumber(ours.firstPrefs) });
    if (fix.sourceParty !== undefined) corrections.push({ label: fill(words.partyOf, { name: fix.candidate }), source: shown.get(fix.sourceParty) || fix.sourceParty, civgraph: partyName(ours) });
    if (fix.sourceMissing) corrections.push({ label: fill(words.nameParty, { name: fix.candidate, party: partyName(ours) }), source: words.missing, civgraph: words.added });
  }
  const candidatesFrom = check.candidatesFrom === 'corrected' ? words.fromCorrected
    : check.candidatesFrom === 'same-in-papers' ? words.fromSamePapers
      : check.candidatesFrom === 'partly' ? fill(words.fromPartly, { listed: formatNumber(check.listed || 0), count: formatNumber(candidates.length) })
        : words.fromSource;
  return { rows, corrections, candidatesFrom, officialFrom: fill(words.book, check.book) };
}

/** @param {CheckCandidate} c */
const partyName = (c) => c.shownParty || c.party;

/**
 * The table as HTML: the comparison, then what Civgraph corrected, then where each side comes from.
 * A row whose figures differ is shaded and marked in words, so colour is not the only sign.
 * @param {CheckTable} table
 * @param {(s: unknown) => string} esc
 * @param {CheckWords} [words]
 */
export function officialCheckHtml(table, esc, words = OFFICIAL_CHECK_TEXT) {
  const head = (/** @type {string} */ a, /** @type {string} */ b) => `<thead><tr><td></td><th scope="col" class="num">${esc(a)}</th><th scope="col" class="num">${esc(b)}</th></tr></thead>`;
  const rows = table.rows.map((r) => `<tr${r.differs ? ' class="official-check__differs"' : ''}><th scope="row">${esc(r.label)}${r.differs ? ` <span class="official-check__mark">${esc(words.differs)}</span>` : ''}</th>${r.together
    ? `<td class="num" colspan="2">${esc(r.civgraph)}</td>`
    : `<td class="num">${esc(r.civgraph)}</td><td class="num">${esc(r.official)}</td>`}</tr>`).join('');
  const fixes = table.corrections.length
    ? `<table class="cg-table cg-table--compact official-check__table"><caption>${esc(words.corrected)}</caption>${head(words.source, words.onCivgraph)}<tbody>${table.corrections
      .map((r) => `<tr><th scope="row">${esc(r.label)}</th><td class="num">${esc(r.source)}</td><td class="num">${esc(r.civgraph)}</td></tr>`).join('')}</tbody></table>`
    : '';
  return `<div class="official-check"><table class="cg-table cg-table--compact official-check__table">${head(words.onCivgraph, words.official)}<tbody>${rows}</tbody></table>${fixes}`
    + `<p class="official-check__sources"><span class="official-check__from">${esc(words.candidatesFrom)}</span> ${esc(table.candidatesFrom)}<br><span class="official-check__from">${esc(words.officialFrom)}</span> ${esc(table.officialFrom)}</p></div>`;
}
