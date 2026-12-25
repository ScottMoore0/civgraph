// @ts-check
/**
 * The entries of the disagreement log (scripts/lib/disagreements.mjs) that a corrections file
 * already holds, buried in its sentences. Pure: a record in, entries out.
 *
 * It takes only what the record says in so many words: a figure beside "not" the other figure, a
 * label a citation quotes for that candidate, the page in a citation's title. A source the record
 * names without saying what it gives goes in with no value; a page that is not there is left out;
 * nothing is worked out from which figure won. What Civgraph held before is read from the imported
 * file, and is kept apart (heldBefore) because the file does not say whose figure it was.
 *
 * A record that says no figure of either kind gives one entry for the whole correction.
 */
import { sameFigure, settledBy } from '@civgraph/intake/disagreement-rule.mjs';

/** @typedef {import('@civgraph/intake/disagreement-rule.mjs').Disagreement} Disagreement */
/** @typedef {import('@civgraph/intake/disagreement-rule.mjs').Reading} Reading */
/** @typedef {import('@civgraph/intake/disagreement-rule.mjs').Figure} Figure */
/** @typedef {{ title?: string | null, publisher?: string, editor?: string, url?: string | null, note?: string, page?: string | number }} Citation */
/** @typedef {{ op: string, path?: string, value?: unknown, name?: string, set?: Record<string, unknown> }} Operation */
/**
 * @typedef {{ sourceFile: string, batch?: string, alsoBatches?: string[], source?: Citation | null, additionalSources?: Citation[],
 *   reason?: string, internalNote?: string, operations: Operation[] }} FixRecord
 */
/**
 * @typedef {object} LoadContext
 * @property {string} file                          the corrections file, as the pointer names it
 * @property {unknown} imported                     the imported contest file, or null where there is none
 * @property {(c: Citation) => string | null} rowOf  the row of the holdings list a citation is of
 * @property {(a: string, b: string) => boolean} sameParty
 * @property {string} date
 */
/** One figure a record changes. @typedef {{ field: string, choice: Figure, name?: string, party?: boolean, held: Figure }} Change */

/** The figures a correction sets by path, by the last part of the path. @type {Record<string, string>} */
const FIGURES = {
  electorate: 'electorate', Total_Electorate: 'electorate', valid_poll: 'valid poll', Valid_Poll: 'valid poll',
  total_poll: 'total poll', Total_Poll: 'total poll', spoiled: 'rejected papers', Spoiled: 'rejected papers',
  quota: 'quota', Quota: 'quota', seats: 'seats', Number_Of_Seats: 'seats', Constituency_Name: 'name of the area',
};
const NUMBER = '\\d[\\d,]*(?:\\.\\d+)?';
const PAIR = new RegExp(`(?:^|[^.;:]*?)(electorate|valid poll|total poll|quota|first preferences)(?: was| were| as|,)? (${NUMBER})(?: \\(not|,? not) (${NUMBER})`, 'gi');

const slug = (/** @type {string} */ s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const letter = (/** @type {number} */ i) => (i < 26 ? '' : String.fromCharCode(96 + Math.floor(i / 26))) + String.fromCharCode(97 + (i % 26));
const digits = (/** @type {string} */ s) => Number(s.replace(/,/g, ''));
/** @param {unknown} v @returns {Figure} */
const figure = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim()) ? v : null);

/** The page a citation's title gives, as printed there. @param {Citation} c */
export function pageOf(c) {
  if (c.page) return String(c.page);
  return /\b(?:PDF )?(?:pp?\.|pages?) ?\d+(?:(?: ?[-\u2013,] ?| and )\d+)*/i.exec(c.title ?? '')?.[0];
}

/** The contest a file is of: its body, date and area. @param {string} sourceFile */
const contestKey = (sourceFile) => sourceFile.replace(/^.*\/elections\/(?=[^/]+\/)/, '').replace(/\.json$/, '');

/** @param {Citation} c @param {LoadContext} ctx @returns {Omit<Reading, 'ref' | 'value'>} */
function cite(c, ctx) {
  const page = pageOf(c);
  const by = c.publisher && !(c.title ?? '').includes(c.publisher) ? c.publisher : '';
  return {
    source: ctx.rowOf(c), cited: [c.title, by].filter(Boolean).join('; ') || null,
    ...(page ? { page } : {}), ...(c.url ? { url: c.url } : {}), ...(c.note ? { note: c.note } : {}),
  };
}

/** The label a citation gives one candidate: quoted after the name, or between the name and the votes. @param {Citation} c @param {string} name */
export function labelIn(c, name) {
  const at = (c.title ?? '').indexOf(name);
  if (at < 0) return null;
  const after = (c.title ?? '').slice(at + name.length);
  return (/^,?(?: printed)? "([^"]+)"/.exec(after) ?? /^,? ([^,()"]{1,40}), [\d,]+\)/.exec(after))?.[1] ?? null;
}

/** The number a citation's title or note gives for a field, said beside the field's name; not one it gives for a wider area ("State electorate"). @param {Citation} c @param {string} field */
export function figureIn(c, field) {
  const text = `${c.title ?? ''} ${c.note ?? ''}`;
  const words = field === 'electorate' ? '(?:electorate(?: of)?|electors:?)' : field;
  const found = new RegExp(`(?<!\\b(?:State|national|area) )\\b${words} (${NUMBER})`, 'i').exec(text) ?? (field === 'electorate' ? new RegExp(`(${NUMBER}) electors`, 'i').exec(text) : null);
  return found ? digits(/** @type {string} */ (found[1])) : null;
}

/** @param {unknown} doc @param {string} path */
const at = (doc, path) => path.split('.').reduce((/** @type {unknown} */ v, key) => (v && typeof v === 'object' ? /** @type {Record<string, unknown>} */ (v)[key] : undefined), doc);

/** The imported row of a candidate, or null. @param {unknown} imported @param {string} name @returns {Record<string, unknown> | null} */
function importedRow(imported, name) {
  const rows = [at(imported, 'candidates'), at(imported, 'Constituency.countGroup')].flatMap((r) => (Array.isArray(r) ? /** @type {Record<string, unknown>[]} */ (r) : []));
  const wanted = slug(name);
  return rows.find((r) => [r['name'], r['candidateName'], `${r['Firstname'] ?? ''} ${r['Surname'] ?? ''}`].some((n) => typeof n === 'string' && slug(n) === wanted)) ?? null;
}

/** The figures and labels a record changes that a second source could give otherwise. @param {FixRecord} r @param {unknown} imported @returns {Change[]} */
function changesOf(r, imported) {
  /** @type {Map<string, Change>} */
  const changes = new Map();
  for (const o of r.operations) {
    const field = o.op === 'set' ? FIGURES[(o.path ?? '').split('.').pop() ?? ''] : undefined;
    if (field && o.path) changes.set(field, { field, choice: figure(o.value), held: figure(at(imported, o.path)) });
    if (o.op !== 'candidate' || !o.name || !o.set) continue;
    const row = importedRow(imported, o.name);
    const party = figure(o.set['Party_Name'] ?? o.set['party']);
    if (party !== null) changes.set(`party of ${o.name}`, { field: `party of ${o.name}`, choice: party, name: o.name, party: true, held: figure(row?.['Party_Name'] ?? row?.['party']) });
    const votes = figure(o.set['first_pref'] ?? o.set['Candidate_First_Pref_Votes']);
    if (votes !== null) changes.set(`first preferences of ${o.name}`, { field: `first preferences of ${o.name}`, choice: votes, name: o.name, held: figure(row?.['first_pref'] ?? row?.['Candidate_First_Pref_Votes']) });
  }
  return [...changes.values()];
}

/**
 * "X (not Y)", as the reason says it, for one change: the figure must be the one the record sets.
 * `book`: it is in the words that report a check against the results book, whose figure X then is.
 * @param {string} reason @param {Change} change
 */
function pairFor(reason, change) {
  const book = /Checked on [^.]*? against the Department's results book \(([^)]*)\)/.exec(reason);
  for (const m of reason.matchAll(PAIR)) {
    const [whole, said, chosen, other] = /** @type {[string, string, string, string]} */ (/** @type {unknown} */ (m));
    if (change.name ? said.toLowerCase() !== 'first preferences' || !whole.includes(change.name) : said.toLowerCase() !== change.field) continue;
    if (sameFigure(chosen, other) || !sameFigure(chosen, change.choice)) continue;
    // Only up to the end of the sentence the check is in.
    const inBook = book !== null && m.index >= book.index && !/[a-z)]\. [A-Z]/.test(reason.slice(book.index + book[0].length, m.index + whole.length));
    return { chosen: digits(chosen), other: digits(other), book: inBook };
  }
  return null;
}

/** The owner's own words of approval in a record, with their date. @param {FixRecord} r @returns {{ words: string, date: string } | null} */
export function ownerWords(r) {
  const text = `${r.reason ?? ''} ${r.internalNote ?? ''}`;
  const m = /\bowner(?:'s)? (?:approval|decision|yes) (?:of |, )?(\d{1,2}) ([A-Z][a-z]{2})[a-z]* (\d{4}) \("([^"]+)"\)/i.exec(text);
  const n = m ? null : /\bowner's "([^"]+)", (\d{1,2}) ([A-Z][a-z]{2})[a-z]* (\d{4})/i.exec(text);
  const [day, month, year, words] = m ? m.slice(1) : n ? [n[2], n[3], n[4], n[1]] : [];
  const date = new Date(`${day} ${month} ${year} UTC`);
  return words && !Number.isNaN(date.getTime()) ? { words, date: date.toISOString().slice(0, 10) } : null;
}

const NEWSPAPER = /Newspaper Archives?|newspapers\.com/i;
const OFFICIAL_SHEET = /Electoral Office for Northern Ireland|Department of/i;

/** Why two agreeing readings are independent, where the kinds of work alone say so. @param {Disagreement} d @param {(r: Reading) => boolean} agrees */
function independentKinds(d, agrees) {
  const good = d.values.filter(agrees);
  return good.some((v) => NEWSPAPER.test(v.cited ?? '')) && good.some((v) => OFFICIAL_SHEET.test(v.cited ?? '') && !NEWSPAPER.test(v.cited ?? ''))
    ? "A newspaper's own report at the time and the official results: different kinds of source, so neither is taken as copied from the other." : undefined;
}

/** The Department's results book. @param {Citation} s */
const isBook = (s) => /^Department of/.test(s.publisher ?? '');
/** Whether a reason says its first source gave a figure: the first preferences it was filled from, or the valid poll they are said to add up to. @param {string} reason @param {Change} c @param {number} other */
function mainGives(reason, c, other) {
  if (c.name) return /\blists all \d+ candidates with first preferences|\bfirst preferences\b[^.]*? transcribed from/.test(reason);
  const poll = /\bsumming to the valid poll of ([\d,]+)/.exec(reason);
  return c.field === 'valid poll' && poll !== null && sameFigure(digits(/** @type {string} */ (poll[1])), other);
}

/**
 * The entries of one record.
 * @param {FixRecord} r @param {LoadContext} ctx @returns {Disagreement[]}
 */
export function entriesOf(r, ctx) {
  const reason = r.reason ?? '';
  const key = contestKey(r.sourceFile);
  const [main, others] = [r.source ?? null, r.additionalSources ?? []];
  const cited = [...(main ? [main] : []), ...others];
  const one = !r.alsoBatches?.length;
  const said = ownerWords(r);
  /** @param {string} field @param {Figure} choice @param {Omit<Reading, 'ref'>[]} values @param {Figure} held @returns {Disagreement} */
  const entry = (field, choice, values, held) => {
    /** @type {Disagreement} */
    const d = {
      id: `c-${slug(key)}-${slug(field)}`, subject: { kind: 'contest', key }, field,
      values: values.map((v, i) => ({ ref: letter(i), ...v })), ...(held !== null && !sameFigure(held, choice) ? { heldBefore: held } : {}),
      copies: [], choice, reason: reason || null, state: 'open', correction: { file: ctx.file, sourceFile: r.sourceFile }, date: ctx.date, entered: 'corrections',
    };
    const independent = independentKinds(d, (v) => sameFigure(v.value, choice));
    if (independent) d.independent = independent;
    // The owner's words are about the whole record: they decide an entry only where it is one change of one batch.
    if (said && one && changes.length === 1 && choice !== null) d.decided = { by: 'owner', ...said };
    const rule = settledBy(d);
    if (rule.ok) { d.state = 'settled'; d.decided ??= { by: 'sources', date: ctx.date }; }
    return d;
  };
  const changes = changesOf(r, ctx.imported);
  /** @type {Disagreement[]} */
  const entries = [];
  for (const c of changes) {
    const pair = c.party ? null : pairFor(reason, c);
    const reads = cited.map((s) => (c.party && c.name ? labelIn(s, c.name) : c.name ? null : figureIn(s, c.field)));
    const known = reads.some((x) => x !== null) || pair !== null || (c.held !== null && !sameFigure(c.held, c.choice));
    if (!known || c.choice === null) continue;
    const book = pair?.book ? others.filter(isBook) : [];
    const values = cited.map((s, i) => {
      const read = reads[i] ?? null;
      /** @type {Figure} */
      let value = read;
      if (typeof read === 'string' && typeof c.choice === 'string' && ctx.sameParty(read, c.choice)) value = c.choice;
      if (pair?.book && book.length === 1 && s === book[0]) value = pair.chosen;
      // The first source is credited with the other figure only where the sentences say it gave that
      // one, and never when it is the results book itself.
      if (pair?.book && s === main) value = isBook(s) ? pair.chosen : mainGives(reason, c, pair.other) ? pair.other : null;
      // By the file's own definition a record's source shows the right figures; not so for a record that
      // took in a second batch, or one whose figures were checked against another book afterwards.
      const byDefinition = value === null && s === main && one && !pair && !/\bChecked on \d/.test(reason);
      if (byDefinition) value = c.choice;
      const row = cite(s, ctx);
      const note = [row.note, byDefinition ? 'Named as the source of this correction; what it prints is not quoted.' : ''].filter(Boolean).join(' ');
      return { value, ...(typeof read === 'string' && read !== value ? { reads: read } : {}), ...row, ...(note ? { note } : {}) };
    });
    if (pair && !sameFigure(pair.other, c.held) && !values.some((v) => sameFigure(v.value, pair.other))) values.push({ value: pair.other, source: null, cited: null, note: 'The correction gives this as the other figure without saying whose it is.' });
    entries.push(entry(c.field, c.choice, values, c.held));
  }
  if (entries.length) return entries;
  const fields = [...new Set(r.operations.map((o) => (o.op === 'set' ? FIGURES[(o.path ?? '').split('.').pop() ?? ''] ?? 'other details' : { candidate: 'candidates', candidateById: 'candidates', replaceCandidates: 'candidates', addCandidate: 'candidates', addCandidateRows: 'candidates' }[o.op] ?? 'counts')))];
  return [entry(fields.join(', ') || 'checked, nothing changed', null, cited.map((s) => ({ value: null, ...cite(s, ctx) })), null)];
}

/** @typedef {{ row: string, title: string }} Work */
/** The works the reviewed-figure files name by a short id, and their rows in the holdings list. @type {Record<string, Work>} */
const WORKS = {
  'walker-1801-1922': { row: 'walker-1801-1922', title: 'Parliamentary Election Results in Ireland, 1801-1922, ed. B. M. Walker (1978)' },
  'walker-1918-1992': { row: 'walker-1918-1992', title: 'Parliamentary Election Results in Ireland, 1918-92, ed. B. M. Walker (1992)' },
  gallagher: { row: 'gallagher-1922-44', title: 'Michael Gallagher, Irish Elections 1922-44 (1993)' },
  electionsireland: { row: 'electionsireland-org', title: 'ElectionsIreland.org' },
  wikipedia: { row: 'wikipedia', title: 'Wikipedia' },
};
/** @param {string} work @param {Figure} value @param {{ page?: unknown, note?: string }} [more] @returns {Omit<Reading, 'ref'>} */
function fromWork(work, value, { page, note } = {}) {
  const known = WORKS[work];
  return { value, source: known?.row ?? null, cited: known?.title ?? work, ...(page ? { page: `p. ${page}` } : {}), ...(note ? { note } : {}) };
}
/** "Walker gives 79,639": the figure a sentence gives a work, or null. @param {string} text @param {string} who */
function saidBy(text, who) {
  const m = new RegExp(`${who}[^.;0-9]{0,40}? (?:gives|prints?|print) (${NUMBER})`, 'i').exec(text);
  return m ? digits(/** @type {string} */ (m[1])) : null;
}

/**
 * The other files of reviewed figures, each of which holds both figures in fields of its own: what
 * each record says, or null for a record with no disagreement in it.
 * @typedef {{ field: string, choice: Figure, held?: Figure, reason?: string | null, values: Omit<Reading, 'ref'>[], copies?: CopiedFrom[] }} Reviewed
 * @typedef {import('@civgraph/intake/disagreement-rule.mjs').CopiedFrom} CopiedFrom
 */
/** @type {Record<string, (r: any) => Reviewed | null>} */
export const REVIEWED_FILES = {
  'walker-electorate-review.json': (r) => {
    const kept = r.status === 'resolved-kept';
    const values = [fromWork('walker-1918-1992', r.proposedValue, { note: r.confirmedBy })];
    if (r.source?.alsoIn && /both volumes/.test(r.confirmedBy ?? '')) values.push(fromWork('walker-1801-1922', r.proposedValue));
    if (r.resolvedBy) values.push(fromWork('gallagher', r.resolvedBy.value, { page: String(r.resolvedBy.locator).replace(/^p\. ?/, '') }));
    /** @type {CopiedFrom[]} */
    const copies = [];
    const online = saidBy(r.investigation ?? '', 'electionsireland\\.org');
    if (online !== null) {
      values.push(fromWork('electionsireland', online, { note: 'States no basis.' }));
      if (/Wikipedia constituency article repeats that figure and cites electionsireland/.test(r.investigation)) {
        values.push(fromWork('wikipedia', online));
        copies.push({ from: letter(values.length - 1), of: letter(values.length - 2), why: 'The article cites electionsireland.' });
      }
    }
    return { field: r.field, choice: kept ? r.currentValue : r.proposedValue, held: r.currentValue, reason: r.resolution ?? null, values, copies };
  },
  'gallagher-dail-electorates.json': (r) => {
    if (r.status !== 'differs') return null;
    const walker = saidBy(r.reason ?? '', 'Walker');
    return {
      field: 'electorate', choice: r.decision === 'gallagher' ? r.gallagher.electorate : r.site.electorate, held: r.site.electorate, reason: r.reason ?? null,
      values: [fromWork('gallagher', r.gallagher.electorate, { page: r.gallagher.page }), ...(walker === null ? [] : [fromWork('walker-1918-1992', walker)])],
    };
  },
  'walker-1832-1880-figure-corrections.json': (r) => (r.status !== 'applied' ? null : {
    field: r.candidate ? `${r.field} of ${r.candidate}` : r.field, choice: r.proposedValue, held: r.currentValue, reason: r.decision ?? null,
    values: [fromWork('walker-1801-1922', r.proposedValue, { page: r.page })],
  }),
  'walker-1973-electorates.json': (r) => {
    const other = r.status === 'held' ? r.held : r.replaces;
    if (other === null || other === undefined) return null;
    return {
      field: 'electorate', choice: r.status === 'held' ? r.held : r.electorate, reason: r.status === 'held' ? null : r.note ?? null,
      values: [
        fromWork(`B. M. Walker, Irish Historical Studies 18 (1973), Table ${r.table}`, r.electorate, { page: r.page, note: r.note }),
        fromWork(r.heldSource.volume, other, { page: r.heldSource.page, note: `Read through ${r.heldSource.via}.` }),
        ...(r.alsoPrintedIn ?? []).map((/** @type {{ cite: string, reads: string }} */ a) => {
          const clear = /^\d+$/.test(a.reads);
          return { value: clear ? Number(a.reads) : null, ...(clear ? {} : { reads: a.reads }), source: null, cited: a.cite, page: /p\. ?\d+/.exec(a.cite)?.[0] ?? '' };
        }).map((/** @type {Omit<Reading, 'ref'>} */ { page, ...v }) => (page ? { ...v, page } : v)),
      ],
    };
  },
  'dail-electorates-1948-89.json': (r) => {
    if (r.status !== 'replace' && r.status !== 'kept') return null;
    const said = r.note ?? '';
    const both = /^Walker and ElectionsIreland print ([\d,]+)\.$/.exec(said);
    const main = r.volume in WORKS ? fromWork(r.volume, r.electorate, { page: r.page })
      : { ...fromWork(`D\u00e1il \u00c9ireann, Election Results and Transfer of Votes (${r.volume})`, r.electorate, { page: r.page }), source: 'oireachtas-library-result-books' };
    return {
      field: 'electorate', choice: r.status === 'kept' ? r.held : r.electorate, held: r.held, reason: said || null,
      values: [main, ...(both ? [fromWork('walker-1918-1992', digits(/** @type {string} */ (both[1]))), fromWork('electionsireland', digits(/** @type {string} */ (both[1])))] : []),
        ...(/ElectionsIreland's stands/.test(said) ? [fromWork('electionsireland', r.held)] : [])],
    };
  },
  'walker-party-corrections.json': (r) => (r.status === 'agrees' ? null : {
    field: `party of ${r.candidate}`, choice: r.status === 'applied' ? r.proposedValue : r.imported, held: r.imported, reason: r.why ?? null,
    values: [{ ...fromWork('walker-1801-1922', r.proposedValue ?? null, { page: r.page }), ...(r.walkerCode ? { reads: r.walkerCode } : {}) }],
  }),
};

/**
 * The entry of one record of a file of reviewed figures, or null.
 * @param {any} r @param {string} name the file's name @param {string} folder @param {string} date
 * @returns {Disagreement | null}
 */
export function reviewedEntry(r, name, folder, date) {
  const said = REVIEWED_FILES[name]?.(r);
  if (!said) return null;
  const key = contestKey(r.sourceFile);
  return {
    id: `r-${slug(key)}-${slug(said.field)}`, subject: { kind: 'contest', key }, field: said.field,
    values: said.values.map((v, i) => ({ ref: letter(i), ...v })),
    ...(said.held !== null && said.held !== undefined && !sameFigure(said.held, said.choice) ? { heldBefore: said.held } : {}),
    copies: said.copies ?? [], choice: said.choice, reason: said.reason ?? null, state: 'open',
    correction: { file: `${folder}/${name}`, sourceFile: r.sourceFile }, date, entered: 'corrections',
  };
}
