#!/usr/bin/env node
// @ts-check
/**
 * The private disagreement log (scripts/lib/disagreements.mjs): list it, add an entry, settle one.
 * Nothing is written without --yes, and an entry is settled only where the rule settles it
 * (packages/intake/src/disagreement-rule.mjs).
 *
 *   npm run disagreements                               counts, and what waits for the owner
 *   npm run disagreements -- list [--state open] [--find text] [--differ]
 *   npm run disagreements -- show <id>
 *   npm run disagreements -- add <file.json>            one entry or a list of them; id, state and date may be left out
 *   npm run disagreements -- settle <id> [--choice v] [--reason "..."] --independent "why the sources that agree do not depend on each other"
 *   npm run disagreements -- settle <id> [--choice v] [--reason "..."] --owner "his words" --date 2026-12-23
 *   npm run disagreements -- move <id> owner|open       hand it to the owner, or open it again
 *   ... --yes                                           write it
 *
 * --owner takes only words he has said about this entry. A reader's note is a draft: no command
 * here approves one, and the site reads nothing from the log.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { DISAGREEMENT_STATE, checkDisagreementMove, gapsOf, knownToDiffer, settledBy } from '@civgraph/intake/disagreement-rule.mjs';
import { readLog, updateLog } from '../lib/disagreements.mjs';
import { readMaster } from '../lib/holdings.mjs';

/** @typedef {import('../lib/disagreements.mjs').Disagreement} Disagreement */
/** @param {string} why @returns {never} */
const stop = (why) => { console.error(`FAIL: ${why}`); process.exit(2); };
const text = /** @type {const} */ ({ type: 'string' });
const flag = /** @type {const} */ ({ type: 'boolean', default: false });
const { values: opt, positionals } = parseArgs({ allowPositionals: true, options: { state: text, find: text, differ: flag, choice: text, reason: text, independent: text, owner: text, date: text, yes: flag } });
const [command = 'counts', target = '', to = ''] = positionals;
if (!readMaster()) { console.log('disagreements: no holdings list on this machine, so no log'); process.exit(0); }
const today = new Date().toLocaleDateString('sv');
const entries = readLog()?.entries ?? [];
const line = (/** @type {Disagreement} */ d) => `${d.state.padEnd(7)} ${d.id}: ${d.field}, ${d.choice ?? 'no figure chosen'}`;
const slug = (/** @type {string} */ s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Write, or say what would be written. A change that cannot be made throws: leaving the program inside it would leave the log locked. @param {string} reason @param {(entries: Disagreement[]) => string} change */
function apply(reason, change) {
  try {
    if (!opt.yes) { console.log(`${change(structuredClone(entries))}\nnothing written (--yes)`); return; }
    const { result, copied } = updateLog(reason, (log) => change(log.entries));
    console.log(`${result}\nwritten${copied ? ', and its second copy' : '; NO second copy written'}`);
  } catch (e) { stop(e instanceof Error ? e.message : String(e)); }
}
/** @param {Disagreement[]} all @returns {Disagreement} */
const find = (all) => {
  const d = all.find((e) => e.id === target);
  if (!d) throw new Error(`no entry ${target}`);
  return d;
};
/** @param {Disagreement} d @param {string} state */
function move(d, state) {
  const may = checkDisagreementMove(d, state);
  if (!may.ok) throw new Error(`${d.id}: ${may.reason}`);
  d.state = /** @type {Disagreement['state']} */ (state);
  return line(d);
}

if (command === 'counts') {
  for (const state of DISAGREEMENT_STATE.states) console.log(`${entries.filter((d) => d.state === state).length} ${state}`);
  console.log(`${entries.filter(knownToDiffer).length} of ${entries.length} give two figures; the rest only name the sources`);
  for (const d of entries.filter((e) => e.state === 'owner')) console.log(line(d));
} else if (command === 'list') {
  if (opt.state && !DISAGREEMENT_STATE.states.some((s) => s === opt.state)) stop(`--state is one of ${DISAGREEMENT_STATE.states.join(', ')}`);
  const wanted = (opt.find ?? '').toLowerCase();
  for (const d of entries.filter((e) => (!opt.state || e.state === opt.state) && (!opt.differ || knownToDiffer(e)) && JSON.stringify(e).toLowerCase().includes(wanted))) console.log(line(d));
} else if (command === 'show') {
  const d = entries.find((e) => e.id === target) ?? stop(`no entry ${target}`);
  const rule = settledBy(d);
  console.log(JSON.stringify(d, null, 1));
  console.log(rule.ok ? `the rule settles it (${rule.by})` : `to settle it: ${rule.needs.join('; ')}`);
  console.log(`not said: ${gapsOf(d).join('; ') || 'nothing'}`);
} else if (command === 'add') {
  if (!target) stop('add which file?');
  const given = [JSON.parse(readFileSync(target, 'utf8'))].flat().map((/** @type {any} */ d) => ({ id: slug(`${d.subject?.key}-${d.field}`), copies: [], reason: null, state: 'open', date: today, entered: 'by-hand', ...d }));
  apply('add', (all) => { all.push(...given); return given.map(line).join('\n'); });
} else if (command === 'settle') {
  if (opt.owner !== undefined && !(opt.owner.trim() && opt.date)) stop('--owner needs his words, and --date the day he said them');
  apply('settle', (all) => {
    const d = find(all);
    if (opt.choice !== undefined) d.choice = typeof d.choice === 'number' || /^\d+$/.test(opt.choice) ? Number(opt.choice) : opt.choice;
    if (opt.reason !== undefined) d.reason = opt.reason;
    if (opt.independent !== undefined) d.independent = opt.independent;
    d.decided = opt.owner !== undefined && opt.date ? { by: 'owner', date: opt.date, words: opt.owner } : { by: 'sources', date: today };
    return move(d, 'settled');
  });
} else if (command === 'move') {
  if (to !== 'owner' && to !== 'open') stop('move it to owner or open; settle has its own command');
  apply('move', (all) => { const d = find(all); if (to === 'open') delete d.decided; return move(d, to); });
} else stop(`unknown command ${command}`);
