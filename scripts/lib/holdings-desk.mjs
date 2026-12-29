// @ts-check
/**
 * What the private holdings page shows first: short lists the owner can act on, worked out from the
 * holdings list and the files beside it (owner, 23 and 25 Dec 2026). Pure: it is given what was read
 * and answers plain words; scripts/build/holdings-page.mjs only draws them. Each source's own thread
 * is source-thread.mjs.
 *
 *   waiting         marked as waiting for the owner, or a next step that names him; oldest first
 *   stuck           held up by something else, or not moved for STUCK_DAYS with a next step written
 *   risk            one copy of what cannot all be had again, or copies not matched lately
 *   disagreements   the open ones, counted, and those that give two figures
 *   versions        something newer than we hold, and what has to be looked at by hand
 *   unused          the month's sources to put to use
 *
 * A file that is not there is `missing`: a sentence for its list, never an error.
 */
import { daysBetween } from '@civgraph/core/poll-average.mjs';
import { countNoun, dateText, numberText } from '@civgraph/core/format.js';
import { knownToDiffer, sameFigure } from '@civgraph/intake/disagreement-rule.mjs';
import { newVersion } from '@civgraph/intake/source-watch.mjs';
import { watchDecisions } from './holdings.mjs';
import { STORE_WORDS } from './source-thread.mjs';

/** @typedef {import('./holdings.mjs').Source} Source */
/** @typedef {import('./second-copies.mjs').SecondCopy} SecondCopy */
/** @typedef {import('@civgraph/intake/disagreement-rule.mjs').Disagreement} Disagreement */
/** @typedef {import('./source-use.mjs').SourceUse & { words: string }} UsedRow */
/** used.json, as scripts/build/holdings-used.mjs writes it. @typedef {{ asOf: string, sources: UsedRow[], unused: { month: string, picks: { id: string, use: string, size: string, needs: string }[] } }} UsedFile */
/** One line of a list. `id` is the source it opens, where it is about one. @typedef {{ id?: string, name: string, text: string, when: string }} Item */
/** Lines under one heading, or a row of short counts; `folded` starts closed. @typedef {{ title: string, note?: string, items: Item[], counts?: string[], folded?: boolean }} Group */
/** @typedef {{ key: string, title: string, count: number | null, aside: string, intro: string, groups: Group[], missing?: string }} List */
/**
 * One open disagreement, in words. `sources`: whether two sources differ, or one differs from what
 * Civgraph held. `silent`: sources it names without saying what they give. `ids`: the rows it names.
 * @typedef {{ subject: string, field: string, sources: boolean, figures: { value: string, by: string }[], silent: string, uses: string, why: string, ids: string[] }} Difference
 */
/** @typedef {{ lists: List[], differences: Difference[] }} Desk */

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** The disagreements in the log, less any entry that cannot be drawn; null where it is not a log. @param {unknown} value @returns {Disagreement[] | null} */
export function logEntries(value) {
  if (!isObject(value) || !Array.isArray(value['entries'])) return null;
  return value['entries'].filter((e) => isObject(e) && isObject(e['subject']) && typeof e['subject']['key'] === 'string' && typeof e['field'] === 'string' && typeof e['state'] === 'string' && Array.isArray(e['values']) && e['values'].every(isObject));
}

/** used.json, or null where it is not one. @param {unknown} value @returns {UsedFile | null} */
export function usedFile(value) {
  const unused = isObject(value) && Array.isArray(value['sources']) ? value['unused'] : null;
  return isObject(unused) && typeof unused['month'] === 'string' && Array.isArray(unused['picks']) ? /** @type {UsedFile} */ (value) : null;
}

/** A source that has a next step and has not moved for this many days is stuck. */
export const STUCK_DAYS = 30;

/** How long ago, in words. @param {string} date @param {string} today */
export function ago(date, today) {
  const days = daysBetween(date, today);
  if (days < 0) return 'a date still to come';
  return days === 0 ? 'today' : `${countNoun(days, 'day')} ago`;
}

/** The next step a row gives, or '' where it gives none or says the source is closed ("Finished: …", "Not to be used: …"). @param {Source} s */
export function nextStepOf(s) {
  const own = s.upkeep.nextStep.trim();
  const step = /^as the public ledger says\.?$/i.test(own) ? s.public?.nextStep?.trim() ?? own : own;
  return /^((none|nothing)\.?$|(finished|not to be used):)/i.test(step) ? '' : step;
}

/** Whether a next step asks something of the owner. "(owner, 15 Dec 2026)" is what he has said already. @param {string} step */
export const namesOwner = (step) => /\bowner\b/i.test(step.replace(/\([^()]*\bowner\b[^()]*\d{4}[^()]*\)/gi, ''));

/** @template T @param {T[]} rows @param {(row: T) => string} dateOf oldest first; one with no date goes last */
const oldestFirst = (rows, dateOf) => [...rows].sort((a, b) => (dateOf(a) || '9999').localeCompare(dateOf(b) || '9999'));
const isDate = (/** @type {string} */ v) => /^\d{4}-\d{2}-\d{2}$/.test(v);

/** @param {Source} s @param {string} text @param {string} today */
const lookedAt = (s, text, today) => ({
  id: s.id, name: s.name, text,
  when: isDate(s.upkeep.lastChecked) ? `Last looked at ${dateText(s.upkeep.lastChecked)}, ${ago(s.upkeep.lastChecked, today)}` : 'Never dated',
});
const lastChecked = (/** @type {Source} */ s) => (isDate(s.upkeep.lastChecked) ? s.upkeep.lastChecked : '');
/** Whether the row's next step puts it in the first list. @param {Source} s */
const asksOwner = (s) => !s.blockedBy && namesOwner(nextStepOf(s));

/**
 * What waits for the owner.
 * @param {Source[]} sources @param {Disagreement[] | null} log @param {(d: Disagreement) => string} subjectOf @param {string} today
 * @returns {List}
 */
export function waitingList(sources, log, subjectOf, today) {
  const marked = [
    ...sources.flatMap((s) => (s.blockedBy?.who === 'owner' ? [{ date: s.blockedBy.since, item: { id: s.id, name: s.name, text: s.blockedBy.why } }] : [])),
    ...(log ?? []).flatMap((d) => (d.state === 'owner' ? [{ date: d.date, item: { name: `${subjectOf(d)}: ${d.field}`, text: d.reason?.trim() || 'Two sources disagree, and the choice is yours.' } }] : [])),
  ];
  const named = oldestFirst(sources.filter(asksOwner), lastChecked);
  return {
    key: 'yours', title: 'Waiting for you', count: marked.length + named.length,
    aside: `${numberText(marked.length)} marked, ${numberText(named.length)} by next step`,
    intro: 'Oldest first.',
    groups: [
      { title: 'Marked as waiting for you', ...(marked.length ? {} : { note: 'Nothing is marked as waiting for you.' }), items: oldestFirst(marked, (m) => m.date).map(({ date, item }) => ({ ...item, when: `Since ${dateText(date)}, ${ago(date, today)}` })) },
      { title: 'The next step mentions you', note: !named.length ? 'None do.' : 'Found by the word "owner" in the next step. Nobody recorded when each question was first asked, so the date is when the source was last looked at. Some may be answered already.', items: named.map((s) => lookedAt(s, nextStepOf(s), today)) },
    ],
    ...(log ? {} : { missing: 'Disagreements that need you are not included, because the disagreements file is not on this computer or cannot be read.' }),
  };
}

const HELD_UP_BY = Object.freeze({ owner: 'You', rights: 'Rights', work: 'Work still to do', outside: 'Someone outside Civgraph' });

/** What is held up, or has stopped. @param {Source[]} sources @param {string} today @returns {List} */
export function stuckList(sources, today) {
  const blocked = sources.flatMap((s) => (s.blockedBy && s.blockedBy.who !== 'owner' ? [{ s, by: s.blockedBy }] : []));
  const going = sources.filter((s) => !s.blockedBy && nextStepOf(s) && !asksOwner(s));
  const movedOn = (/** @type {Source} */ s) => s.history?.at(-1)?.date ?? '';
  const old = going.filter((s) => movedOn(s) && daysBetween(movedOn(s), today) >= STUCK_DAYS);
  const undated = going.filter((s) => !movedOn(s));
  return {
    key: 'stuck', title: 'Stuck', count: blocked.length + old.length,
    aside: `${numberText(undated.length)} more with no date`,
    intro: `Held up by something other than you, or not moved for ${STUCK_DAYS} days with a next step written.`,
    groups: [
      { title: 'Held up', ...(blocked.length ? {} : { note: 'Nothing is marked as held up.' }), items: oldestFirst(blocked, (b) => b.by.since).map(({ s, by }) => ({ id: s.id, name: s.name, text: `${HELD_UP_BY[by.who]}: ${by.why}`, when: `Since ${dateText(by.since)}, ${ago(by.since, today)}` })) },
      { title: `Not moved for ${STUCK_DAYS} days`, ...(old.length ? {} : { note: 'None of the sources with a dated move.' }), items: oldestFirst(old, movedOn).map((s) => ({ id: s.id, name: s.name, text: nextStepOf(s), when: `Last moved ${dateText(movedOn(s))}, ${ago(movedOn(s), today)}` })) },
      { title: 'No date for the last move', note: 'These have a next step, but nobody recorded when they last moved, so we cannot say how long they have waited.', folded: true, items: oldestFirst(undated, lastChecked).map((s) => lookedAt(s, nextStepOf(s), today)) },
    ],
  };
}

/** @type {Readonly<Record<string, string>>} */
const AGAIN = Object.freeze({ no: 'Cannot be downloaded again', part: 'Only some of it can be downloaded again' });

/**
 * What could be lost, and what is not proved to be safe.
 * @param {Source[]} sources @param {ReadonlyMap<string, SecondCopy>} copies @param {number} days @param {string} today
 * @param {string[]} [away] drives with a copy on them that could not be read just now
 * @returns {List}
 */
export function riskList(sources, copies, days, today, away = []) {
  const single = sources.filter((s) => copies.get(s.id)?.single.length);
  const item = (/** @type {Source} */ s) => {
    const places = (copies.get(s.id)?.single ?? []).map((p) => (/^[a-z]:/i.test(p) ? p : `${p} (${STORE_WORDS[s.locations.find((l) => l.path === p)?.store ?? ''] ?? 'elsewhere'})`));
    return { id: s.id, name: s.name, text: `Only one copy of: ${places.slice(0, 2).join(', ')}${places.length > 2 ? ` and ${places.length - 2} more` : ''}`, when: AGAIN[s.replaceable] ?? 'Not known if it can be downloaded again' };
  };
  const lost = [...single.filter((s) => s.replaceable === 'no'), ...single.filter((s) => s.replaceable === 'part')].map(item);
  const unsure = single.filter((s) => s.replaceable === 'unknown').map(item);
  const copied = sources.flatMap((s) => { const c = copies.get(s.id); return c && (c.status === 'yes' || c.status === 'part') ? [{ s, last: c.lastMatched }] : []; });
  const late = oldestFirst(copied.filter((c) => c.last && daysBetween(c.last, today) >= days), (c) => c.last ?? '');
  const never = copied.filter((c) => !c.last);
  return {
    key: 'risk', title: 'At risk', count: lost.length + late.length + never.length,
    aside: `${numberText(lost.length)} with one copy, ${numberText(late.length + never.length)} unchecked`,
    intro: 'What we could lose, or have not proved is safe.',
    groups: [
      { title: 'One copy, and it cannot all be downloaded again', ...(lost.length ? {} : { note: 'None that we know of.' }), items: lost },
      { title: `Copies not checked for ${days} days`, ...(late.length ? {} : { note: `No copy was last checked more than ${days} days ago.` }), items: late.map(({ s, last }) => ({ id: s.id, name: s.name, text: 'The copies need comparing again.', when: `Last matched ${dateText(last)}, ${ago(last ?? today, today)}` })) },
      { title: 'Copies never recorded as checked', note: never.length ? 'There is a second copy, but no record that it matches the first.' : 'None.', items: never.map(({ s }) => ({ id: s.id, name: s.name, text: '', when: '' })) },
      { title: 'One copy, and nobody has recorded if it can be downloaded again', folded: true, items: unsure },
    ],
    ...(away.length ? { missing: `Not connected just now: ${away.join(', ')}. Copies there could not be counted, so this list may be longer than it should be.` } : {}),
  };
}

/** Codes in the names of some council areas of 1973 to 1997. @type {Readonly<Record<string, string>>} */
const AREA_CODES = Object.freeze({ nam: 'Newry and Mourne', nod: 'North Down' });
const words = (/** @type {string} */ slug) => slug.replace(/([a-z])-s(?=-|$)/g, "$1's").split('-').filter(Boolean).map((w, i) => (i > 0 && ['and', 'of', 'the', 'in'].includes(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');

/**
 * What a disagreement is about, in words: its own name, or its key read out ("Kerry South, Dáil,
 * 28 February 1973").
 * @param {Disagreement} d @param {Readonly<Record<string, string>>} bodies short names by body
 */
export function subjectWords(d, bodies) {
  if (d.subject.name) return d.subject.name;
  const [body = '', date = '', area = ''] = d.subject.key.split('/');
  if (d.subject.kind !== 'contest' || !area) return words(d.subject.key.replace(/\//g, '-'));
  const code = /^lg\d\d-([a-z]{3})-(.+)$/.exec(area);
  const council = code && AREA_CODES[code[1] ?? ''];
  return `${council ? `${words(code[2] ?? '')}, ${council}` : words(area)}, ${bodies[body] ?? words(body)}, ${dateText(date)}`;
}

/** A figure as shown: 1175741 as 1,175,741; words as they are. @param {string | number | null} v */
const figure = (v) => (/^\d{4,}$/.test(String(v ?? '')) ? numberText(v) : String(v ?? ''));

/** Whether two named sources are known to give different figures. @param {Disagreement} d */
const sourcesDiffer = (d) => {
  const given = d.values.filter((v) => v.value !== null && (v.source || v.cited));
  return given.some((v) => !sameFigure(v.value, given[0]?.value ?? null, d.within));
};

/** @param {Disagreement} d @param {Map<string, string>} names @param {Readonly<Record<string, string>>} bodies @returns {Difference} */
function difference(d, names, bodies) {
  const figures = d.values.filter((v) => v.value !== null).map((v) => ({
    value: v.reads && v.reads !== String(v.value) ? `${figure(v.value)} (printed "${v.reads}")` : figure(v.value),
    by: `${(v.source && names.get(v.source)) || v.cited || 'Source not recorded'}${v.page ? `, ${v.page}` : ''}`,
  }));
  if (d.heldBefore !== undefined) figures.push({ value: figure(d.heldBefore), by: 'What Civgraph had before' });
  const nameOf = (/** @type {import('@civgraph/intake/disagreement-rule.mjs').Reading} */ v) => (v.source && names.get(v.source)) || v.cited || '';
  const spoken = new Set(d.values.filter((v) => v.value !== null).map(nameOf));
  const silent = [...new Set(d.values.filter((v) => v.value === null).map(nameOf))].filter((by) => by && !spoken.has(by));
  return {
    subject: subjectWords(d, bodies), field: d.field.charAt(0).toUpperCase() + d.field.slice(1), sources: sourcesDiffer(d), figures,
    silent: silent.length ? `Also named, but what they give was not noted: ${silent.join('; ')}.` : '',
    uses: d.choice === null ? 'No figure has been chosen.' : `Chosen so far: ${figure(d.choice)}.`,
    why: d.reason?.trim() ?? '', ids: [...new Set(d.values.flatMap((v) => (v.source ? [v.source] : [])))],
  };
}

/** How many of each, most first. @param {string[]} values @returns {[string, number][]} */
function tally(values) {
  /** @type {Map<string, number>} */
  const n = new Map();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** What a disagreement can be about: one, and several. @type {Readonly<Record<string, [string, string]>>} */
const ABOUT = Object.freeze({ contest: ['election contest', 'election contests'], map: ['map', 'maps'], person: ['person', 'people'], statistic: ['statistic', 'statistics'] });
/** A field that is one phrase, not a list of figures. */
const UNCHANGED = 'checked, nothing changed';
/** The kind of figure a field names: "party of Mary Shields" is party. @param {string} f */
const fieldKind = (f) => f.replace(/ of (?!the ).+$/, '');

/**
 * The open ones: counted by what they are about and by the figure, and those with two figures, the
 * ones where two sources differ before those where a source differs from what Civgraph had.
 * @param {Disagreement[] | null} log @param {Map<string, string>} names source names by id
 * @param {Readonly<Record<string, string>>} bodies
 * @returns {{ list: List, differences: Difference[] }}
 */
export function disagreementList(log, names, bodies) {
  const base = { key: 'disagreements', title: 'Open disagreements', intro: 'Questions about a figure that nobody has settled yet.' };
  if (!log) return { list: { ...base, count: null, aside: 'No file', groups: [], missing: 'The disagreements file is not on this computer or cannot be read, so there is nothing to show here.' }, differences: [] };
  const open = log.filter((d) => d.state !== 'settled');
  const differing = open.filter(knownToDiffer);
  const differences = [...differing.filter(sourcesDiffer), ...differing.filter((d) => !sourcesDiffer(d))].map((d) => difference(d, names, bodies));
  const between = differing.filter(sourcesDiffer).length;
  const about = tally(open.map((d) => d.subject.kind)).map(([kind, n]) => { const [one, many] = ABOUT[kind] ?? [kind, kind]; return `${numberText(n)} ${n === 1 ? one : many}`; });
  const fields = tally(open.flatMap((d) => [...new Set((d.field === UNCHANGED ? [d.field] : d.field.split(/,\s*/).filter(Boolean).map(fieldKind)))])).map(([field, n]) => `${field} ${numberText(n)}`);
  const kinds = [
    `${numberText(between)} where two sources give different figures`,
    `${numberText(differing.length - between)} where a source differs from what Civgraph had`,
    `${numberText(open.length - differing.length)} where another source is named but no different figure was noted`,
  ];
  return {
    list: {
      ...base, count: open.length, aside: `${numberText(differing.length)} with two figures`,
      groups: !open.length ? [] : [
        { title: 'Kinds', items: [], counts: kinds },
        { title: 'What they are about', items: [], counts: about },
        { title: 'Which figures', note: 'One disagreement can cover several, so these add up to more than the total.', folded: true, items: [], counts: fields },
      ],
      ...(open.length ? {} : { missing: 'There are no open disagreements.' }),
    },
    differences,
  };
}

/** A version or date as a watch gives it. @param {string} v */
const versionWords = (v) => (/^\d{4}-\d{2}(-\d{2}(T.*)?)?$/.test(v) ? dateText(v) : v);

/** @param {Source[]} sources @param {import('./holdings.mjs').Settled[]} [settled] @returns {List} */
export function versionList(sources, settled = []) {
  const watched = sources.filter((s) => s.watch);
  const fresh = watched.filter((s) => newVersion(s.watch));
  const byHand = watched.filter((s) => s.watch?.how === 'by-hand' && !newVersion(s.watch));
  const rest = watchDecisions({ sources, settled });
  const never = watched.filter((s) => s.watch?.how !== 'by-hand' && !s.watch?.seen);
  return {
    key: 'versions', title: 'New versions', count: fresh.length, aside: `${numberText(byHand.length)} to look at by hand`,
    intro: `We watch ${countNoun(watched.length, 'source')} for changes. ${numberText(rest.settled.length)} need no watching (a book, a past census, a page we only cite), and ${numberText(rest.undecided.length)} are not decided.`,
    groups: [
      {
        title: 'Newer than what we have', ...(fresh.length ? {} : { note: 'Nothing newer has been seen.' }),
        items: fresh.map((s) => {
          const seen = /** @type {import('@civgraph/intake/source-watch.mjs').Seen} */ (s.watch?.seen);
          return { id: s.id, name: s.name, text: `Now: ${versionWords(seen.value)}. Ours: ${seen.held ? versionWords(seen.held) : 'not recorded'}.`, when: `Seen ${dateText(seen.date)}` };
        }),
      },
      { title: 'To look at by hand', note: 'These sites do not let a program ask, or have no simple way to.', folded: true, items: byHand.map((s) => ({ id: s.id, name: s.name, text: s.watch?.note ?? '', when: { week: 'Every week', month: 'Every month', quarter: 'Every three months', year: 'Every year' }[s.watch?.every ?? 'month'] })) },
      { title: 'Not looked at yet', folded: true, items: never.map((s) => ({ id: s.id, name: s.name, text: s.watch?.note ?? '', when: '' })) },
    ],
    ...(watched.length ? {} : { missing: 'No source is being watched for changes yet.' }),
  };
}

const JOB = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({ S: 'Small job', M: 'Medium job', L: 'Large job' }));

/** @param {UsedFile | null} used @param {Map<string, string>} names @param {string} today @returns {List} */
export function unusedList(used, names, today) {
  const base = { key: 'unused', title: 'Sources to use this month', intro: 'We hold these and the site does not use them yet.' };
  if (!used) return { ...base, count: null, aside: 'No file', groups: [], missing: 'Where our sources are used has not been worked out on this computer, or the file cannot be read, so there is nothing to suggest.' };
  const { month, picks } = used.unused;
  return {
    ...base, count: picks.length, aside: dateText(month),
    groups: [{ title: `For ${dateText(month)}`, ...(picks.length ? {} : { note: 'None were suggested.' }), items: picks.map((p) => ({ id: p.id, name: names.get(p.id) ?? p.id, text: p.use, when: `${JOB[p.size] ?? 'Size not known'}. First: ${p.needs}` })) }],
    ...(month === today.slice(0, 7) ? {} : { missing: `These are from ${dateText(month)}. This month's have not been worked out yet.` }),
  };
}

/**
 * Everything at the top of the page.
 * @param {{ sources: Source[], copies: ReadonlyMap<string, SecondCopy>, log: Disagreement[] | null, used: UsedFile | null, today: string, copyDays: number, away?: string[], bodies?: Readonly<Record<string, string>>, settled?: import('./holdings.mjs').Settled[] }} from
 *   `log` and `used` are null where the file is not there or cannot be read
 * @returns {Desk}
 */
export function deskOf({ sources, copies, log, used, today, copyDays, away = [], bodies = {}, settled = [] }) {
  const names = new Map(sources.map((s) => [s.id, s.name]));
  const { list, differences } = disagreementList(log, names, bodies);
  return {
    lists: [waitingList(sources, log, (d) => subjectWords(d, bodies), today), stuckList(sources, today), riskList(sources, copies, copyDays, today, away), list, versionList(sources, settled), unusedList(used, names, today)],
    differences,
  };
}
