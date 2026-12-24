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
 *   - (--check) texts that are not what the records give now: run the build.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describeElections } from '@civgraph/core/election-text/describe.mjs';
import { REPO_ROOT, loadRegistry } from '@civgraph/registries/index.mjs';
import { CONTEXTS_FILE, contextOf, DESCRIPTIONS_FILE, HOLDS_FILE, RESULTS_TEXTS_FILE } from '../lib/election-about.mjs';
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
  problems.push(...contextProblems(read(CONTEXTS_FILE), contextKeys(described, facts.otherPolls)));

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
