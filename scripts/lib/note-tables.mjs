// @ts-check
/**
 * The older notes on Irish council contests, read as fields (owner, 26 Dec 2026: "I approve" replacing
 * the 498 notes "Civgraph held no candidates for this contest; the IrelandElection.com page lists all 12
 * candidates ..." with a small table; no prose left).
 *
 * The notes are the `reason` of records in data/elections/corrections/source-checked-fixes.json. They
 * stay there word for word, because the disagreement log and the figure statements read their sentences
 * (scripts/lib/correction-disagreements.mjs, scripts/lib/figure-claims.mjs) and other work edits that
 * file. What readers get is data/elections/corrections/note-tables.json, which holds only fields:
 * scripts/build/build-note-tables.mjs writes it from the notes, and note-tables.test.mjs
 * refuses it when a note has changed since.
 *
 * A note is read by strict patterns from its first word to its last. A sentence no pattern fits is
 * read by hand: `byHand` in the same file holds its fields and the sentence's fingerprint, so an edited
 * sentence has to be read again. Every figure read is compared with the contest's own (`noteProblems`).
 * Pure.
 */
import { createHash } from 'node:crypto';

/** @typedef {import('../build/election-manifest/types.mjs').SourceCheckedFix} Fix */
/** @typedef {import('@civgraph/core/official-check.mjs').NoteCorrection} NoteCorrection */
/** @typedef {import('@civgraph/core/official-check.mjs').NoteFigure} NoteFigure */
/** @typedef {import('@civgraph/core/official-check.mjs').SourceLine} SourceLine */
/** @typedef {import('@civgraph/core/official-check.mjs').CitedSource} CitedSource */
/** @typedef {Partial<Record<NoteFigure, number>>} Figures */
/**
 * One note as fields. `listed` is what it says its first source lists, `checkedOn` and `pages` the
 * check against the official book (`book`, where the record itself does not cite it), `official` the figures it quotes from an official source, `from` the
 * sources of particular rows, `bookWrong` the figures the official book itself has wrong, which the table
 * shows as differing.
 * @typedef {{
 *   sourceFile: string,
 *   note: string,
 *   candidatesFrom: 'source' | 'official' | 'papers',
 *   listed?: Figures,
 *   checkedOn?: string,
 *   pages?: string,
 *   book?: NonNullable<CitedSource['book']>,
 *   official?: Figures,
 *   corrected?: NoteCorrection[],
 *   from?: SourceLine[],
 *   bookWrong?: NoteFigure[]
 * }} NoteTable
 * @typedef {{ sourceFile: string, sentence: string } & Omit<Partial<NoteTable>, 'sourceFile' | 'note'>} ByHand
 */

/** The notes this file is about begin so. */
export const OLDER_NOTE = /^Civgraph held no candidates for this contest[;.] /;
export const CONTESTS = 'data/elections-source/data/elections/';

/** @param {string} text */
export const fingerprint = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12);
/** @param {string | undefined} text */
const number = (text) => Number(String(text).replace(/,/g, ''));
/** "7 December 2026" as 2026-12-07. @param {string} text */
const isoDate = (text) => new Date(`${text} UTC`).toISOString().slice(0, 10);

/** The official results book a record cites, as its table shows it. @param {{ publisher?: string, title?: string }} source @returns {CitedSource | null} */
export function bookOf(source) {
  const title = String(source.title || '');
  if (!/^Department of/.test(String(source.publisher)) || !/^Local Elections/.test(title)) return null;
  const pages = /, (pp?\. \d+(?:-\d+)?)(?: \(|$)/.exec(title)?.[1];
  // The year the book is of, or came out where it says so ("(February 1975)").
  const year = /\(\w+ (\d{4})\)/.exec(title)?.[1] || /^Local Elections,? (\d{4})/.exec(title)?.[1];
  return pages && year ? { book: { publisher: String(source.publisher), year, pages } } : null;
}

const N = '([\\d,]+)';
/** The figures a check against the book may correct, by the words the notes use. @type {Record<string, NoteFigure>} */
const FIGURE_WORDS = { electorate: 'electorate', quota: 'quota', 'valid poll': 'validPoll', 'spoilt votes': 'spoiled' };

/** @param {Fix} record */
function reader(record) {
  /** @type {NoteTable} */
  const table = { sourceFile: record.sourceFile.replace(CONTESTS, ''), note: fingerprint(String(record.reason)), candidatesFrom: 'source' };
  const sources = [record.source ?? {}, ...(record.additionalSources ?? [])];
  /** @param {RegExp} title @returns {CitedSource} */
  const cited = (title) => {
    const found = sources.filter((s) => title.test(String(s.title)));
    if (found.length !== 1) throw new Error(`${table.sourceFile}: ${found.length} cited sources are ${title}`);
    return { title: String(found[0]?.title).replace(/:.*$| \(.*$/, '').replace(/, oral answers$/, '') };
  };
  const book = () => {
    const found = sources.map(bookOf).filter((b) => b !== null);
    if (found.length !== 1) throw new Error(`${table.sourceFile}: ${found.length} official books are cited`);
    return /** @type {CitedSource} */ (found[0]);
  };
  const dail = () => cited(/^Dáil Éireann, 14 May 1974/);
  /** @param {NoteCorrection} fix */
  const correct = (fix) => { (table.corrected ??= []).push(fix); };
  /** @param {SourceLine['of']} of @param {CitedSource[]} from */
  const from = (of, from) => { (table.from ??= []).push({ of, sources: from }); };
  /** @param {number} to @param {number | null} was @param {CitedSource[]} by */
  const electorate = (to, was, by) => {
    if (was !== null) correct({ figure: 'electorate', source: was, to });
    table.official = { ...table.official, electorate: to };
    from('electorate', by);
  };

  /** One clause of "which gives ...". @param {string} clause */
  const clause = (clause) => {
    /** @type {RegExpExecArray | null} */
    let m;
    if ((m = new RegExp(`^(?:the )?(electorate|quota|valid poll|spoilt votes) (?:as )?${N} \\(not ${N}\\)$`).exec(clause))) {
      const figure = /** @type {NoteFigure} */ (FIGURE_WORDS[String(m[1])]);
      table.official = { ...table.official, [figure]: number(m[2]) };
      return correct({ figure, source: number(m[3]), to: number(m[2]) });
    }
    if ((m = new RegExp(`^a total poll \\(valid and spoilt votes\\) of ${N} \\(not ${N}\\)$`).exec(clause))) return correct({ figure: 'totalPoll', source: number(m[2]), to: number(m[1]) });
    if ((m = new RegExp(`^(.+)'s first preferences (?:as )?${N} \\(not ${N}\\)$`).exec(clause))) return correct({ candidate: String(m[1]), sourceVotes: number(m[3]), to: number(m[2]) });
    if ((m = /^(.+)'s label as ((?:[A-Z][a-z]*\.)+), (.+) \(not (.+)\)$/.exec(clause))) return correct({ candidate: String(m[1]), sourceParty: String(m[4]), to: String(m[3]), printed: String(m[2]) });
    if ((m = /^(.+) as (.+) \(not (.+)\)$/.exec(clause))) return correct({ candidate: String(m[1]), sourceParty: String(m[3]), to: String(m[2]) });
    // Who was elected, not who the source had: one row, however many clauses say it.
    if ((m = /^(.+?) (not )?elected$/.exec(clause))) {
      const row = table.corrected?.find((c) => 'sourceElected' in c) ?? (correct({ sourceElected: [], to: [] }), table.corrected?.at(-1));
      const names = /** @type {string[]} */ (m[2] ? /** @type {{ sourceElected: string[] }} */ (row).sourceElected : row?.to);
      return void names.push(String(m[1]));
    }
    throw new Error(`${table.sourceFile}: no pattern reads "${clause}"`);
  };

  /** @type {Array<[RegExp, (m: string[]) => void]>} */
  const patterns = [
    [/^Civgraph held no candidates for this contest[;.] /, () => {}],
    [new RegExp(`^the IrelandElection\\.com page lists all ${N} candidates with first preferences summing to the valid poll of ${N}, and ${N} elected for ${N} seats\\.`), ([, a, b, c, d]) => {
      table.listed = { candidates: number(a), validPoll: number(b), elected: number(c), seats: number(d) };
    }],
    // The electorates of 1974.
    [new RegExp(`^The electorate was ${N}, not ${N}: the Department of Local Government's results book \\(1975\\) and the Minister's answer in Dáil Éireann of 14 May 1974 agree\\.`), ([, a, b]) => electorate(number(a), number(b), [book(), dail()])],
    [new RegExp(`^The electorate was ${N}, not ${N}: the Department of Local Government's results book \\(1975\\) and The Irish Press of 20 June 1974 agree; the Minister's answer of 14 May 1974 gives ${N}\\.`), ([, a, b, c]) => electorate(number(a), number(b), [book(), cited(/^The Irish Press, 20 June 1974/), { title: 'Dáil Éireann, 14 May 1974', says: number(c) }])],
    [new RegExp(`^The electorate is ${N}, from the Department of Local Government's results book of 1975, made from the returning officers' returns\\. Civgraph had ${N}(, as the Sligo Champion prints)?; the Minister's answer in Dáil Éireann of 14 May 1974 gives ${N}\\.`), ([, a, b, champion, c]) => electorate(number(a), number(b), [book(), ...(champion ? [{ ...cited(/^Sligo Champion, /), says: number(b) }] : []), { title: 'Dáil Éireann, 14 May 1974', says: number(c) }])],
    [new RegExp(`^Civgraph had no electorate for this contest\\. The list of electoral areas in the answer gives ${N} electors and ${N} members(?: \\(printed as ([^)]+)\\))?\\.`), ([, a, b, printed]) => {
      const answer = { ...dail(), ...(printed ? { says: printed } : {}) };
      electorate(number(a), null, [answer]);
      table.official = { ...table.official, seats: number(b) };
      from('seats', [answer]);
    }],
    // The results book alone (w68, 26 Dec 2026).
    [new RegExp(`^The electorate was ${N}, not ${N}: the Department of Local Government's results book \\(1975\\) prints it\\.`), ([, a, b]) => electorate(number(a), number(b), [book()])],
    [new RegExp(`^The quota of ${N} is from the Department of Local Government's results book \\(1975\\)\\.`), ([, a]) => { table.official = { ...table.official, quota: number(a) }; table.pages = String(book().book?.pages); }],
    // The areas filled from newspapers alone.
    [new RegExp(`^The (.+?) prints? the first count; the ${N} candidates' first preferences add up to the valid poll of ${N}\\.`), ([, papers = '', a, b]) => {
      table.candidatesFrom = 'papers';
      table.listed = { candidates: number(a), validPoll: number(b) };
      // A paper's first list of the count: the Irish Press can have the start of one on one day and the rest the next.
      from('votes', papers.split(/, the | and the /).map((paper) => {
        const found = sources.find((s) => String(s.title).startsWith(`${paper}, `) && /\((?:the count|the first count)\)$/.test(String(s.title)));
        if (!found) throw new Error(`${table.sourceFile}: no citation is ${paper}'s count`);
        return { title: String(found.title).replace(/ \([^()]*\)$/, '') };
      }));
    }],
    // The check against the Department's results book.
    [/^Checked on (\d+ \w+ \d{4}) against the Department's results book \((pp?\. \d+(?:-\d+)?)\), which gives (.+?)\.(?= Names as | The book prints |$)/, ([, on = '', pages, clauses = '']) => {
      Object.assign(table, { checkedOn: isoDate(on), pages });
      for (const one of clauses.split('; ')) clause(one);
    }],
    [/^Names as the Department's Local Elections 2024 results book prints them \((pp?\. \d+(?:-\d+)?)\): (.+)\.$/, ([, pages, clauses = '']) => {
      table.pages ??= String(pages);
      if (table.pages !== pages) throw new Error(`${table.sourceFile}: two page numbers, ${table.pages} and ${pages}`);
      // "X is Y" or "X is Y (publisher, title)", the title perhaps with brackets of its own.
      for (const one of clauses.split('; ')) {
        const by = sources.find((s) => one.endsWith(` (${s.publisher}, ${s.title})`));
        const names = by ? one.slice(0, -` (${by.publisher}, ${by.title})`.length) : one;
        const m = /^([^()]+?) is ([^()]+)$/.exec(names);
        if (!m) throw new Error(`${table.sourceFile}: no pattern reads "${one}"`);
        correct({ sourceName: String(m[1]), to: String(m[2]) });
        if (by) from('names', [{ title: `${by.publisher}, ${by.title}` }]);
      }
    }],
    // The areas filled from a newspaper's first count.
    [new RegExp(`^([A-Z][A-Za-z ]+), (\\d+ \\w+ \\d{4}), (p\\. \\d+) prints its first count: (?:all|${N} of the) ${N} first preferences (?:\\(([^)]+) could not be read in the OCR\\) )?agree with IrelandElection\\.com's \\(https://irelandelection\\.com/[^)]+\\), whose ${N} candidates' first preferences add up to the valid poll of ${N} with ${N} elected for ${N} seats\\. Full names and the elected are IrelandElection\\.com's\\.`), ([, paper, on, page, read, printed, unread, a, b, c, d]) => {
      if (unread && number(read) + unread.split(', ').length !== number(printed)) throw new Error(`${table.sourceFile}: ${read} read and ${unread} unread are not ${printed}`);
      table.listed = { candidates: number(a), validPoll: number(b), elected: number(c), seats: number(d) };
      from('votes', [{ title: `${paper}, ${on}, ${page}`, ...(unread ? { read: number(read), without: unread.split(', ') } : {}) }]);
    }],
    [new RegExp(`^IrelandElection\\.com's quota of ${N} is left out: the valid poll and six seats give ${N}\\.`), ([, a, b]) => correct({ figure: 'quota', source: number(a), to: number(b) })],
    // The areas filled from the Department's results book.
    [new RegExp(`^The Department's results book \\((pp?\\. \\d+(?:-\\d+)?)\\) lists all ${N} candidates with first preferences adding up to the valid poll of ${N}, and the ${N} elected; (?:the names are as the book gives them|the form of each name and the person ids are IrelandElection\\.com's(?:, except (.+?), named as in the book)?)\\.`), (m) => {
      const [whole = '', pages, a, b, c, except] = m;
      Object.assign(table, { candidatesFrom: 'official', pages });
      table.official = { candidates: number(a), validPoll: number(b), elected: number(c) };
      const own = book();
      if (own.book?.pages !== pages) throw new Error(`${table.sourceFile}: the note says ${pages}, the citation ${own.book?.pages}`);
      from('names', whole.includes('the names are as the book') ? [own] : [{ title: 'IrelandElection.com' }, ...(except ? [{ ...own, names: except.split(', ') }] : [])]);
    }],
  ];
  return { table, patterns };
}

/**
 * One note as fields.
 * @param {Fix} record
 * @param {ByHand | undefined} [hand] the fields of the sentence the patterns do not read
 * @returns {{ table: NoteTable, left: string }} `left`: what neither the patterns nor `hand` read; empty when all is read
 */
export function readNote(record, hand) {
  const { table, patterns } = reader(record);
  let text = String(record.reason).trim();
  for (;;) {
    const at = patterns.findIndex(([re]) => re.test(text));
    if (at < 0) break;
    const [re, read] = /** @type {[RegExp, (m: string[]) => void]} */ (patterns[at]);
    const m = /** @type {RegExpExecArray} */ (re.exec(text));
    read([...m]);
    text = text.slice(m[0].length).trim();
  }
  // An entry with no sentence adds what the official book gives for a note the patterns read whole.
  if (!hand || (text ? hand.sentence !== fingerprint(text) : hand.sentence !== '')) return { table, left: text };
  const { sourceFile: _file, sentence: _sentence, official, corrected, from, ...rest } = hand;
  Object.assign(table, rest);
  if (official) table.official = { ...table.official, ...official };
  if (corrected) table.corrected = [...(table.corrected ?? []), ...corrected];
  if (from) table.from = [...(table.from ?? []), ...from];
  return { table, left: '' };
}

/** @typedef {{ candidates: Array<{ name: string, party: string, votes: number | null, elected: boolean }>, figures: Figures }} Contest */

/**
 * A record's own contest: its candidates and figures once its operations are applied.
 * @param {Fix} record
 * @returns {Contest}
 */
export function contestOf(record) {
  /** @type {Array<Record<string, unknown>>} */
  let rows = [];
  /** @type {Record<string, unknown>} */
  const set = {};
  for (const op of record.operations ?? []) {
    if (op.op === 'replaceCandidates') rows = (op.candidates ?? []).map((c) => ({ ...c }));
    else if (op.op === 'candidate') for (const row of rows.filter((r) => r['name'] === op.name)) Object.assign(row, op.set);
    else if (op.op === 'set') set[String(op.path).replace('meta.', '')] = op.value;
  }
  const candidates = rows.map((r) => ({ name: String(r['candidateName'] ?? r['name']), party: String(r['party']), votes: typeof r['first_pref'] === 'number' ? r['first_pref'] : null, elected: r['status'] === 'Elected' }));
  /** @type {Figures} */
  const figures = { candidates: candidates.length, elected: candidates.filter((c) => c.elected).length };
  for (const [figure, field] of /** @type {Array<[NoteFigure, string]>} */ ([['validPoll', 'valid_poll'], ['seats', 'seats'], ['electorate', 'electorate'], ['quota', 'quota'], ['spoiled', 'spoiled'], ['totalPoll', 'total_poll']])) {
    if (typeof set[field] === 'number') figures[figure] = set[field];
  }
  return { candidates, figures };
}

/**
 * The figures of the Department's count-by-count record of a contest (data/elections/roi-local-counts), and its book.
 * @param {{ source?: string, pageTitle?: string, pages?: string, meta?: Record<string, unknown>, candidates?: Array<{ name?: string, status?: string, counts?: unknown[] }> } | null} doc
 * @returns {{ official: Figures, book: NonNullable<CitedSource['book']> } | null}
 */
export function officialCount(doc) {
  if (!doc) return null;
  const year = /(\d{4})/.exec(String(doc.pageTitle))?.[1];
  const [validPoll, electorate] = [doc.meta?.['valid_poll'], doc.meta?.['electorate']];
  if (!year || !doc.pages || !doc.source || !doc.candidates || typeof validPoll !== 'number') return null;
  return {
    official: { candidates: doc.candidates.length, validPoll, elected: doc.candidates.filter((c) => /^elected/i.test(String(c.status))).length, ...(typeof electorate === 'number' ? { electorate } : {}) },
    book: { publisher: doc.source, year, pages: doc.pages },
  };
}

/**
 * A note's table as the contest carries it (its `officialCheck`): the official figures are the count
 * record's where there is one, and the note's own; the book is the one either was read in.
 * @param {NoteTable} table
 * @param {Fix} record
 * @param {ReturnType<typeof officialCount>} count
 * @returns {import('@civgraph/core/official-check.mjs').NoteCheck}
 */
export function noteCheckOf(table, record, count) {
  const cited = table.pages ? [record.source ?? {}, ...(record.additionalSources ?? [])].map(bookOf).find((b) => b !== null) : null;
  const book = count?.book ?? table.book ?? cited?.book;
  return {
    form: 'note',
    candidatesFrom: table.candidatesFrom,
    official: { ...count?.official, ...table.official },
    ...(book ? { book } : {}),
    ...(table.corrected ? { corrected: table.corrected } : {}),
    ...(table.from ? { from: table.from } : {}),
  };
}

/**
 * Where a note's figures are not the contest's own, or the official count's: each a sentence, none when all agree.
 * @param {NoteTable} table
 * @param {Contest} contest
 * @param {ReturnType<typeof officialCount>} count
 * @returns {string[]}
 */
export function noteProblems(table, contest, count) {
  /** @type {string[]} */
  const out = [];
  const { figures, candidates } = contest;
  /** @param {string} what @param {unknown} note @param {unknown} own */
  const same = (what, note, own) => { if (JSON.stringify(note) !== JSON.stringify(own)) out.push(`${table.sourceFile}: ${what}: the note has ${JSON.stringify(note)}, the contest ${JSON.stringify(own)}`); };
  const total = candidates.reduce((n, c) => n + (c.votes ?? 0), 0);
  // Where the two differ, the table says so: its valid poll is the votes added up, beside the official one or over the paper that prints another.
  const printed = table.official?.validPoll ?? (table.from ?? []).find((line) => line.of === 'validPoll')?.sources[0]?.says;
  if (printed === undefined || printed === total || printed !== figures.validPoll) same('valid poll and the votes added up', figures.validPoll, total);
  const corrected = table.corrected ?? [];
  // What the source listed is what the contest shows, but for what the note says was corrected.
  for (const [figure, listed] of /** @type {Array<[NoteFigure, number]>} */ (Object.entries(table.listed ?? {}))) {
    const fix = corrected.find((c) => 'figure' in c && c.figure === figure);
    same(figure, listed, fix && 'source' in fix ? fix.source : figures[figure]);
  }
  for (const [figure, official] of /** @type {Array<[NoteFigure, number]>} */ (Object.entries(table.official ?? {}))) {
    if (table.bookWrong?.includes(figure)) { if (official === figures[figure]) out.push(`${table.sourceFile}: the book's ${figure} no longer differs`); } else same(`official ${figure}`, official, figures[figure]);
    if (count && figure in count.official) same(`the count record's ${figure}`, official, count.official[figure]);
  }
  for (const fix of corrected) {
    if ('figure' in fix) { if (figures[fix.figure] !== undefined || fix.figure !== 'quota') same(fix.figure, fix.to, figures[fix.figure]); continue; }
    if ('sourceElected' in fix) {
      same('elected', fix.to, candidates.filter((c) => /** @type {string[]} */ (fix.to).includes(c.name) && c.elected).map((c) => c.name));
      same('not elected', [], candidates.filter((c) => fix.sourceElected.includes(c.name) && c.elected).map((c) => c.name));
      continue;
    }
    if ('sourceName' in fix) { same('name', 1, candidates.filter((c) => c.name === fix.to).length); continue; }
    const own = candidates.filter((c) => c.name === fix.candidate);
    same(`candidates named ${fix.candidate}`, 1, own.length);
    if ('sourceVotes' in fix) same(`first preferences of ${fix.candidate}`, fix.to, own[0]?.votes);
    if ('sourceParty' in fix) same(`party of ${fix.candidate}`, fix.to, own[0]?.party);
  }
  if (count) {
    if (table.pages) same('pages', table.pages, count.book.pages);
    for (const figure of /** @type {NoteFigure[]} */ (['candidates', 'validPoll', 'elected'])) same(`the count record's ${figure}`, count.official[figure], figures[figure]);
    if (figures.electorate !== undefined && count.official.electorate !== undefined) same("the count record's electorate", count.official.electorate, figures.electorate);
  }
  return out;
}

/**
 * Every older note as fields, with what could not be read and what does not agree.
 * @param {{ records: Fix[], byHand: ByHand[], countOf: (file: string) => Parameters<typeof officialCount>[0] }} input
 */
export function noteTables({ records, byHand, countOf }) {
  const hand = new Map(byHand.map((h) => [h.sourceFile, h]));
  /** @type {NoteTable[]} */
  const tables = [];
  /** @type {string[]} */
  const problems = [];
  const older = records.filter((r) => OLDER_NOTE.test(r.reason ?? ''));
  for (const record of older) {
    try {
      const file = record.sourceFile.replace(CONTESTS, '');
      const { table, left } = readNote(record, hand.get(file));
      if (left) { problems.push(`${file}: not read (sentence ${fingerprint(left)}): ${left}`); continue; }
      withFinalNames(table);
      problems.push(...noteProblems(table, contestOf(record), officialCount(countOf(file))));
      tables.push(table);
      hand.delete(file);
    } catch (error) {
      problems.push(/** @type {Error} */ (error).message);
    }
  }
  for (const file of hand.keys()) problems.push(`${file}: read by hand, but the note is gone or has changed`);
  return { count: older.length, tables, problems };
}

/** A candidate whose name the note also corrects is called by the corrected name in every row; who was elected comes last. @param {NoteTable} table */
function withFinalNames(table) {
  table.corrected?.sort((a, b) => Number('sourceElected' in a) - Number('sourceElected' in b));
  for (const name of table.corrected ?? []) {
    if (!('sourceName' in name)) continue;
    for (const fix of table.corrected ?? []) if ('candidate' in fix && fix.candidate === name.sourceName) fix.candidate = String(name.to);
  }
}
