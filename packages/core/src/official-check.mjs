// @ts-check
/**
 * A contest checked against the official results, as a table (owner, 24 Dec 2026, "I approve the
 * patterns and tables", for the 32 Irish council contests of 1974 that Civgraph filled from
 * IrelandElection.com: "1c Patterns and sample table").
 *
 * The record (data/elections/corrections/source-checked-fixes.json, its `officialResults`) holds only
 * what the official book and the candidates' source say: the party totals that differ from Civgraph's,
 * the corrections made to the source and where the candidates came from. The official valid poll and
 * seats are the record's own `set` operations, and the book its official source
 * (scripts/build/election-manifest/corrections.mjs puts them together as the contest's officialCheck).
 * Civgraph's figures are added up here from the candidates the page shows, never typed: a row
 * differs when the two figures differ. The words are keyed in data/i18n/strings/elections.txt (R10).
 * Pure: official-check.test.mjs.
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
  // The mark on a row whose two figures differ, so the shading is not the only sign.
  differs: 'Differs',
  // The older notes' tables (NoteCheck); approved by the owner, 26 Dec 2026, "I approve item 5 (wordings)".
  notCompared: 'Not compared',
  electorate: 'Electorate',
  electorateFrom: 'Electorate:',
  seats: 'Seats',
  seatsFrom: 'Seats:',
  membersFrom: 'Members elected:',
  quota: 'Quota',
  spoiled: 'Spoiled ballots',
  totalPoll: 'Total poll',
  name: 'Name',
  namesFrom: 'Names:',
  votesFrom: 'First preferences:',
  candidateFrom: '{name}:',
  says: '{source} ({value})',
  readPartly: '{source} ({read} of the {count}, without {names})',
  // What a source gives beside the figures shown (also-given.mjs).
  alsoGiven: 'Also given',
  sourceColumn: 'Source',
  countOf: 'Count {n}: {name}',
  countTransfer: 'Count {n}: {name}, transfer',
  wholeCouncil: '{figure} (whole council)',
  nonTransferable: 'Non-transferable',
  calculated: 'Calculated by Civgraph',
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
 * @typedef {'candidates' | 'validPoll' | 'elected' | 'seats' | 'electorate' | 'quota' | 'spoiled' | 'totalPoll'} NoteFigure
 * One thing Civgraph corrected: `to` is what it shows now, and the source's value is beside it.
 * @typedef {{ figure: NoteFigure, source: number, to: number }
 *   | { candidate: string, sourceVotes: number, to: number }
 *   | { candidate: string, sourceParty: string, to: string, printed?: string }
 *   | { sourceName: string, sourceIs?: string, to: string, is?: string }
 *   | { sourceElected: string[], to: string[] }} NoteCorrection
 * A cited source: the official book or a title; `says` is the figure or name it has where it differs
 * or adds something, `names` the candidates it is the source of, `read` how many candidates' figures
 * could be read in it, all but those `without`.
 * @typedef {{ title?: string, book?: OfficialCheck['book'], says?: string | number, names?: string[], read?: number, without?: string[] }} CitedSource
 * @typedef {{ of: 'electorate' | 'seats' | 'elected' | 'names' | 'votes' | 'validPoll' | { candidate: string }, sources: CitedSource[] }} SourceLine
 * `papers`: the candidates are a newspaper's, named on the line "First preferences:".
 * @typedef {{
 *   form: 'note',
 *   candidatesFrom: 'source' | 'official' | 'papers',
 *   official: Partial<Record<NoteFigure, number>>,
 *   book?: OfficialCheck['book'],
 *   corrected?: NoteCorrection[],
 *   from?: SourceLine[],
 * }} NoteCheck
 * The contest's own figures, as its page shows them.
 * @typedef {Partial<Record<NoteFigure, number | null>>} ContestFigures
 * @typedef {{ name: string, party: string, shownParty?: string, firstPrefs: number | null, elected: boolean }} CheckCandidate
 * @typedef {{ label: string, civgraph: string, official: string, differs: boolean, together?: boolean }} CheckRow
 * @typedef {{ label: string, source: string, civgraph: string }} CorrectionRow
 * @typedef {{ rows: CheckRow[], corrections: CorrectionRow[], candidatesFrom: string, officialFrom: string, more?: Array<{ label: string, text: string }> }} CheckTable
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

/** The rows an older note's table can have after the first three, in their order. */
const NOTE_ROWS = /** @type {const} */ (['electorate', 'seats', 'quota', 'spoiled', 'totalPoll']);
const NOTE_LINES = /** @type {const} */ ({ electorate: 'electorateFrom', seats: 'seatsFrom', elected: 'membersFrom', names: 'namesFrom', votes: 'votesFrom' });

/**
 * An older note's table: the contest's figures beside the official ones, what was corrected and the sources.
 *
 * The older notes on Irish council contests (owner, 26 Dec 2026, "I approve": 498 notes become the same
 * table, no prose left) are a NoteCheck: what the note said, read as fields into
 * data/elections/corrections/note-tables.json. An official figure nobody has compared reads "Not compared".
 * @param {NoteCheck} check
 * @param {CheckCandidate[]} candidates
 * @param {{ words?: CheckWords, figures: ContestFigures, formatNumber: (n: number) => string }} options
 * @returns {CheckTable}
 */
export function noteCheckTable(check, candidates, { words = OFFICIAL_CHECK_TEXT, figures, formatNumber }) {
  /** @type {ContestFigures} */
  const ours = {
    ...figures,
    candidates: candidates.length,
    validPoll: candidates.reduce((n, c) => n + (c.firstPrefs || 0), 0),
    elected: candidates.filter((c) => c.elected).length,
  };
  const labels = { candidates: words.candidates, validPoll: words.validPoll, elected: words.members, electorate: words.electorate, seats: words.seats, quota: words.quota, spoiled: words.spoiled, totalPoll: words.totalPoll };
  const shown = (/** @type {number | null | undefined} */ n) => (n === null || n === undefined ? '' : formatNumber(n));
  const { official } = check;
  /** @type {CheckRow[]} */
  const rows = [...(/** @type {const} */ (['candidates', 'validPoll', 'elected'])), ...NOTE_ROWS.filter((figure) => official[figure] !== undefined)].map((figure) => ({
    label: labels[figure],
    civgraph: shown(ours[figure]),
    official: official[figure] === undefined ? words.notCompared : shown(official[figure]),
    differs: official[figure] !== undefined && typeof ours[figure] === 'number' && ours[figure] !== official[figure],
  }));
  const named = (/** @type {string} */ name) => { const same = candidates.filter((c) => c.name === name); return same.length === 1 ? same[0] : undefined; };
  const is = (/** @type {string} */ name, /** @type {string | undefined} */ who) => (who ? fill(words.says, { source: name, value: who }) : name);
  /** @type {CorrectionRow[]} */
  const corrections = (check.corrected || []).map((fix) => {
    if ('figure' in fix) return { label: labels[fix.figure], source: formatNumber(fix.source), civgraph: shown(ours[fix.figure]) || words.missing };
    if ('sourceVotes' in fix) return { label: fix.candidate, source: formatNumber(fix.sourceVotes), civgraph: shown(named(fix.candidate)?.firstPrefs ?? fix.to) };
    if ('sourceParty' in fix) {
      const own = named(fix.candidate);
      const label = candidates.find((c) => c.party === fix.sourceParty)?.shownParty || fix.sourceParty;
      return { label: fill(words.partyOf, { name: fix.candidate }), source: label, civgraph: own ? partyName(own) : fix.to };
    }
    if ('sourceName' in fix) return { label: words.name, source: is(fix.sourceName, fix.sourceIs), civgraph: is(fix.to, fix.is) };
    return { label: words.members, source: fix.sourceElected.join(', '), civgraph: fix.to.join(', ') };
  });
  const cite = (/** @type {CitedSource} */ source) => {
    const title = source.book ? fill(words.book, source.book) : String(source.title);
    if (source.read !== undefined) return fill(words.readPartly, { source: title, read: formatNumber(source.read), count: formatNumber(source.read + (source.without || []).length), names: (source.without || []).join(', ') });
    const value = source.names ? source.names.join(', ') : typeof source.says === 'number' ? formatNumber(source.says) : source.says;
    return value ? fill(words.says, { source: title, value }) : title;
  };
  return {
    rows,
    corrections,
    candidatesFrom: check.candidatesFrom === 'source' ? words.fromSource : '',
    officialFrom: check.book ? fill(words.book, check.book) : '',
    more: (check.from || []).map(({ of, sources }) => ({ label: of === 'validPoll' ? `${words.validPoll}:` : typeof of === 'string' ? words[NOTE_LINES[of]] : fill(words.candidateFrom, { name: of.candidate }), text: sources.map(cite).join('; ') })),
  };
}

/**
 * The table of either form of check.
 * @param {OfficialCheck | NoteCheck} check
 * @param {CheckCandidate[]} candidates
 * @param {{ words?: CheckWords, figures: ContestFigures, formatNumber: (n: number) => string }} options
 * @returns {CheckTable}
 */
export function contestCheckTable(check, candidates, options) {
  return 'form' in check ? noteCheckTable(check, candidates, options) : officialCheckTable(check, candidates, options);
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
  const lines = [{ label: words.candidatesFrom, text: table.candidatesFrom }, { label: words.officialFrom, text: table.officialFrom }, ...(table.more || [])]
    .filter((line) => line.text)
    .map((line) => `<span class="official-check__from">${esc(line.label)}</span> ${esc(line.text)}`).join('<br>');
  return `<div class="official-check"><table class="cg-table cg-table--compact official-check__table">${head(words.onCivgraph, words.official)}<tbody>${rows}</tbody></table>${fixes}`
    + `<p class="official-check__sources">${lines}</p></div>`;
}
