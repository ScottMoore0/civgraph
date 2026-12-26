#!/usr/bin/env node
/**
 * The results texts of the Northern Ireland elections (owner, 20 December 2026), written by rule
 * from the records and credited "Generated from Civgraph's records".
 *
 *   node scripts/build/build-election-texts.mjs [--check]
 *
 * Reads the records build (the election manifest and its bundles), the registries
 * (election-text: the sentences; offices; election-context), and the hold list
 * (data/catalogue/election-text-holds.json). Writes data/catalogue/election-results-texts.json,
 * which Browse and the catalogue show, and prints every text that was added, changed or removed,
 * with its words before and after: read them before committing.
 *
 * It also prints, and --check fails on:
 *   - a party that won seats and has no name in the sentences (that election's text is left out);
 *   - a hold that is out of date: the records no longer have the figures it was made for. Read the
 *     election's new text, then delete the hold;
 *   - an approved wording of a party total whose figure the records no longer give;
 *   - a Context text with no author, or one not in the file's list, or for no election with a page
 *     (the elections described here, and the nine European elections, which get no results text);
 *   - a Context quotation without its source, licence or place, or for no election with a page (those
 *     here, and the Republic's: Dáil general elections, presidential and European elections, and
 *     referendums), or a third quotation from one book in a section;
 *   - a Context quotation of a Westminster election after partition that is about the United Kingdom, unless
 *     it says how or when the election was called;
 *   - (--check) texts that are not what the records give now: run the build.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { validate } from '@civgraph/api/v1/json-schema.js';
import { describeElections } from '@civgraph/core/election-text/describe.mjs';
import { ELECTION_MANIFEST } from '@civgraph/loader/paths.mjs';
import { REPO_ROOT, loadRegistry } from '@civgraph/registries/index.mjs';
import { CONTEXTS_FILE, contextOf, DESCRIPTIONS_FILE, HOLDS_FILE, QUOTATIONS_FILE, RESULTS_TEXTS_FILE } from '../lib/election-about.mjs';
import { readElectionFacts } from './election-text/facts.mjs';

/** @typedef {{ election: string, since: string, reason: string, sources: string[], recordsHave: Record<string, number> }} Hold */
/** @typedef {{ election: string, party: string, since: string, reason: string, sources: string[] }} WithheldTotal */
/**
 * A party total stated in words the owner approved, kept while the records give the figure it was approved for.
 * @typedef {{ election: string, party: string, sentence: string, recordsHave: number, approved: string, sources: string[] }} Wording
 */
/** @typedef {{ elections: Hold[], partyTotals: WithheldTotal[], wordings?: Wording[] }} Holds */
/** @typedef {ReturnType<typeof describeElections>[number]} Described */

/**
 * The texts to show, and what is wrong with them. Pure.
 * @param {Described[]} described
 * @param {Holds} holds
 * @param {Record<string, unknown>} written  the elections a person has described
 * @returns {{ texts: Record<string, string>, problems: string[], held: string[], personal: string[] }}
 */
export function textsToShow(described, holds, written) {
  const byKey = new Map(described.map((d) => [d.key, d]));
  /** @type {string[]} */
  const problems = [];
  for (const hold of holds.elections) {
    const now = byKey.get(hold.election);
    if (!now) { problems.push(`${HOLDS_FILE}: ${hold.election} is not an election the program describes`); continue; }
    const moved = Object.entries(hold.recordsHave).filter(([party, n]) => (now.bySeats[party] || 0) !== n).map(([party, n]) => `${party} ${n}, now ${now.bySeats[party] || 0}`);
    if (moved.length) problems.push(`${now.title}: the hold of ${hold.since} is out of date (${moved.join('; ')}). Read its new text, then delete the hold in ${HOLDS_FILE}:\n    ${now.text}`);
  }
  for (const wording of holds.wordings || []) {
    const now = byKey.get(wording.election)?.bySeats[wording.party] || 0;
    if (now !== wording.recordsHave) problems.push(`${HOLDS_FILE}: the wording of ${wording.party} in ${wording.election} was approved for ${wording.recordsHave} seats; the records now have ${now}. Ask whether it still stands, then change or delete it`);
  }
  for (const total of holds.partyTotals) if (!byKey.get(total.election)?.bySeats[total.party]) problems.push(`${HOLDS_FILE}: ${total.party} has no seats in ${total.election}`);
  const held = new Set(holds.elections.map((h) => h.election));
  /** @type {Record<string, string>} */
  const texts = {};
  for (const d of described) {
    if (d.unnamedParty) problems.push(`${d.title}: no name for the party "${d.unnamedParty}", so it shows no text. Add it under parties in data/registries/election-text.json`);
    else if (!held.has(d.key) && !written[d.key]) texts[d.key] = d.text;
  }
  return { texts, problems, held: described.filter((d) => held.has(d.key)).map((d) => d.title), personal: described.filter((d) => written[d.key]).map((d) => d.title) };
}

/**
 * The elections that may have a Context text: those the program describes, and the European
 * elections, which have a page but no results text (owner, 23 December 2026). Pure.
 * @param {Pick<Described, 'key'>[]} described
 * @param {{ key: string }[]} otherPolls  the facts' (packages/core/src/election-text/facts.mjs)
 * @returns {Set<string>}
 */
export function contextKeys(described, otherPolls) {
  return new Set([...described, ...otherPolls].map((e) => e.key));
}

/**
 * The Context file's faults. Pure.
 * @param {import('../lib/election-about.mjs').Contexts} contexts
 * @param {ReadonlySet<string>} keys  the elections with a page
 * @returns {string[]}
 */
export function contextProblems(contexts, keys) {
  return Object.entries(contexts.elections).flatMap(([key, entry]) => {
    const context = contextOf(entry);
    return [
      ...(keys.has(key) ? [] : [`${CONTEXTS_FILE}: ${key} is not a Northern Ireland election with a page`]),
      ...(context && !contexts.authors.includes(context.by) ? [`${CONTEXTS_FILE}: ${key} is by "${context.by}"; only ${contexts.authors.join(' and ')} write these`] : [])
    ];
  });
}

/** The Republic's elections whose pages may have quotations (owner, 26 December 2026), by their body. */
export const QUOTED_BODIES = Object.freeze(['dail-eireann', 'ireland-president', 'ireland-european', 'ireland-referendum']);

/**
 * The elections that may have quotations: those that may have a Context text, and the Republic's. Pure.
 * @param {ReadonlySet<string>} pages  contextKeys
 * @param {{ key: string, bodySlug: string, kind: string }[]} entries  the election manifest's
 * @returns {Set<string>}
 */
export function quotationKeys(pages, entries) {
  return new Set([...pages, ...entries.filter((e) => QUOTED_BODIES.includes(e.bodySlug) && e.kind !== 'by-election').map((e) => e.key)]);
}

/** The most quotations a section has, and the most words one has: enough to explain, short enough to quote. */
export const QUOTATIONS_MOST = 3;
export const QUOTATION_WORDS_MOST = 65;
/** The most a section quotes from one book in copyright (owner, 26 December 2026). */
export const QUOTATIONS_OF_A_BOOK_MOST = 2;
/** The records of debates: a speech needs its speaker's party and its day. */
const DEBATES = new Set(['uk-commons', 'ni-commons', 'dail']);
export const QUOTATIONS_SCHEMA = 'data/schemas/election-context-quotations.schema.json';

/**
 * The quotations file's faults. Pure.
 * @param {import('../lib/election-about.mjs').Quotations} file
 * @param {ReadonlySet<string>} keys  the elections with a page
 * @param {Parameters<typeof validate>[0]} schema  QUOTATIONS_SCHEMA
 * @returns {string[]}
 */
export function quotationProblems(file, keys, schema) {
  const shape = validate(schema, file, { limit: Infinity });
  if (shape.length) return shape.map((error) => `${QUOTATIONS_FILE}: ${typeof error === 'string' ? error : JSON.stringify(error)}`);
  /** @type {string[]} */
  const problems = [];
  const say = (/** @type {string} */ words) => problems.push(`${QUOTATIONS_FILE}: ${words}`);
  for (const key of [...Object.keys(file.elections), ...Object.keys(file.none)]) if (!keys.has(key)) say(`${key} is not an election with a page that may have quotations`);
  for (const key of Object.keys(file.none)) if (file.elections[key]) say(`${key} has quotations and is also listed as having none`);
  for (const [key, list] of Object.entries(file.elections)) {
    if (list.length > QUOTATIONS_MOST) say(`${key} has ${list.length} quotations; at most ${QUOTATIONS_MOST}`);
    if (new Set(list.map((q) => q.text)).size !== list.length) say(`${key} has the same quotation twice`);
    for (const book of new Set(list.filter((q) => q.source === 'book').map((q) => q.work))) if (list.filter((q) => q.work === book).length > QUOTATIONS_OF_A_BOOK_MOST) say(`${key} quotes ${book} more than ${QUOTATIONS_OF_A_BOOK_MOST} times`);
    const unfair = oneSided(key, list);
    if (unfair) say(`${key} ${unfair}`);
    for (const fault of placeFaults(key, list)) say(`${key}, ${fault}`);
    list.forEach((q, i) => {
      const at = `${key}, quotation ${i + 1}`;
      const words = wordsOf(q.text);
      if (words > QUOTATION_WORDS_MOST) say(`${at} has ${words} words; at most ${QUOTATION_WORDS_MOST}`);
      if (/\s{2}|^\s|\s$|<[a-z/]|\[\d+\]|\.\.\./i.test(q.text)) say(`${at} has stray spaces, markup, a footnote number or "..." for "…"`);
      if (!file.licences[q.licence]) say(`${at}: no licence "${q.licence}" in licences`);
      if (q.source === 'wikipedia' && !(q.licence === 'CC-BY-SA-4.0' && q.revision && q.url?.endsWith(`&oldid=${q.revision}`))) say(`${at}: a Wikipedia passage needs its revision, the address of that revision and CC-BY-SA-4.0`);
      if (!DEBATES.has(q.source) && q.side !== 'neutral') say(`${at}: only a speech takes a side; ${q.source} is neutral`);
      if (DEBATES.has(q.source) && !(q.role && q.date && q.date.length === 10)) say(`${at}: a speech needs its day and the speaker's party or office`);
      if ((q.source === 'official-report' || q.source === 'book') && !(q.page && q.date)) say(`${at}: a book needs its page and year`);
      if (q.source === 'book' && !q.publisher) say(`${at}: a book needs its publisher`);
      if (q.source !== 'book' && !q.url) say(`${at}: only a book may be without an address`);
    });
  }
  return problems;
}

const WESTMINSTER = 'house-of-commons-of-the-united-kingdom__';
/** The first year whose Westminster elections came after partition (the Parliament of Northern Ireland opened in June 1921). */
const AFTER_PARTITION = '1922';
/**
 * Three quotations about the United Kingdom that were there when the rule came and stay: a Member for a Northern
 * Ireland seat, and two laws of the whole Kingdom that held in Northern Ireland too. Election's day and author.
 */
const UK_KEPT = new Set(['1931-10-27 Sir William Allen', '1970-06-18 Wikipedia contributors', '2001-06-07 Wikipedia contributors']);

/**
 * The quotations of a Westminster election after partition that are not about Northern Ireland or Ireland (owner,
 * 26 December 2026: "I agree"): each says what it covers, and words about the United Kingdom only say how or when
 * the election was called. Pure.
 * @param {string} key @param {{ covers?: string, called?: boolean, by: string }[]} list
 * @returns {string[]}
 */
export function placeFaults(key, list) {
  const day = key.startsWith(WESTMINSTER) ? key.slice(WESTMINSTER.length) : '';
  if (day < AFTER_PARTITION) return [];
  return list.flatMap((q, i) => {
    if (!q.covers) return [`quotation ${i + 1} does not say what it covers (ni, ireland or uk)`];
    if (q.covers !== 'uk' || q.called || UK_KEPT.has(`${day} ${q.by}`)) return [];
    return [`quotation ${i + 1} is about the United Kingdom, not Northern Ireland; only words on how the election was called may be ("called": true)`];
  });
}

/** How much more room one side may have than the next: twice; one and a half times where the question is Yes or No. */
const SIDE_ROOM = 2;
const REFERENDUM_ROOM = 1.5;
/** @param {string} text */
const wordsOf = (text) => text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

/**
 * Why a section is one-sided, or '' when it is not (owner, 26 December 2026: "Ensure that context
 * sections are not one-sided"). A section that quotes one side of its election's question quotes a
 * second with comparable room; a referendum's quotes both Yes and No; one on neutral sources alone
 * takes no side. Pure.
 * @param {string} key @param {{ side?: string, text: string }[]} list
 * @returns {string}
 */
export function oneSided(key, list) {
  /** @type {Map<string, number>} */
  const room = new Map();
  for (const q of list) if (q.side && q.side !== 'neutral') room.set(q.side, (room.get(q.side) || 0) + wordsOf(q.text));
  if (!room.size) return '';
  const referendum = /-referendum__/.test(key);
  if (referendum && !(room.has('yes') && room.has('no') && room.size === 2)) return `is one-sided: a referendum's section quotes both yes and no, or neutral sources only (it has ${[...room.keys()].join(', ')})`;
  if (room.size < 2) return `is one-sided: it quotes ${[...room.keys()][0]} and no other side`;
  const [[most, words], [next, fewer]] = /** @type {[[string, number], [string, number]]} */ ([...room].sort((a, b) => b[1] - a[1]));
  const times = referendum ? REFERENDUM_ROOM : SIDE_ROOM;
  return words > times * fewer ? `is one-sided: ${most} has ${words} words and ${next} ${fewer}; at most ${times} times as many` : '';
}

/**
 * What changed between two sets of texts, as lines to read. Pure.
 * @param {Record<string, string>} before
 * @param {Record<string, string>} after
 * @returns {string[]}
 */
export function changedTexts(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((key) => {
    const [was, is] = [before[key], after[key]];
    if (was === is) return [];
    if (!was) return [`added    ${key}\n    ${is}`];
    if (!is) return [`removed  ${key}\n    ${was}`];
    return [`changed  ${key}\n  - ${was}\n  + ${is}`];
  });
}

/** @param {string[]} args */
function main(args) {
  const read = (/** @type {string} */ rel) => JSON.parse(readFileSync(path.join(REPO_ROOT, rel), 'utf8'));
  const words = loadRegistry('election-text');
  /** @type {Holds} */
  const holds = read(HOLDS_FILE);
  /** @type {string[]} */
  const notes = [];
  const facts = readElectionFacts(REPO_ROOT);
  const described = describeElections(facts, words, { withheld: holds.partyTotals, wordings: holds.wordings || [], notes });
  const { texts, problems, held, personal } = textsToShow(described, holds, read(DESCRIPTIONS_FILE).elections || {});
  const pages = contextKeys(described, facts.otherPolls);
  const quotable = quotationKeys(pages, JSON.parse(readFileSync(ELECTION_MANIFEST, 'utf8')).elections);
  problems.push(...contextProblems(read(CONTEXTS_FILE), pages), ...quotationProblems(read(QUOTATIONS_FILE), quotable, read(QUOTATIONS_SCHEMA)));

  const file = path.join(REPO_ROOT, RESULTS_TEXTS_FILE);
  const before = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { elections: {} };
  const changes = changedTexts(before.elections, texts);
  const check = args.includes('--check');
  if (!check) {
    writeFileSync(file, `${JSON.stringify({
      schemaVersion: 1,
      about: 'GENERATED by scripts/build/build-election-texts.mjs from the records: do not edit. The results text of each Northern Ireland election, by election key. The sentences are in data/registries/election-text.json; texts switched off are in data/catalogue/election-text-holds.json.',
      credit: words.credit, elections: texts
    }, null, 1)}\n`);
  }
  for (const line of changes) console.log(line);
  for (const note of new Set(notes)) console.log(`note: ${note}`);
  for (const title of held) console.log(`held: ${title} shows no text (${HOLDS_FILE})`);
  for (const t of holds.partyTotals) console.log(`held: ${t.election} does not state the total of ${t.party}`);
  for (const t of holds.wordings || []) console.log(`worded: ${t.election} states the total of ${t.party} as the owner approved (${t.approved})`);
  for (const title of personal) console.log(`written by a person: ${title} keeps its own description`);
  for (const p of problems) console.log(`PROBLEM: ${p}`);
  console.log(`election texts: ${Object.keys(texts).length} of ${described.length} elections; ${changes.length} changed${check ? '' : `, written to ${RESULTS_TEXTS_FILE}`}; ${problems.length} problem(s)`);
  if (!check) return 0;
  if (changes.length) console.log('FAIL: the texts are not what the records give: run npm run build:election-texts, read the changes and commit them.');
  return changes.length || problems.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
