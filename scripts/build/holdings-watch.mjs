#!/usr/bin/env node
// @ts-check
/**
 * Asks each open-data source of the private holdings list one small question, "have you changed?",
 * and writes the answer on its row (`watch.seen`). It downloads nothing
 * (packages/intake/src/source-watch.mjs says what is asked and how politely).
 *
 *   npm run holdings:watch                    ask the sources whose week, month, quarter or year is up
 *   npm run holdings:watch -- --list          what it would ask, and what it knows; no request
 *   npm run holdings:watch -- --ids a,b       ask these now, due or not
 *   npm run holdings:watch -- --all           ask every source with a watch now
 *
 * A row is looked at when it has a `watch`; one marked by-hand is only listed, and one that needs no
 * watch (a book, a past census) has its id under the list's `settled`. Each answer is
 * written as it comes, so a run that is stopped loses nothing.
 */
import { readMaster, watchDecisions } from '../lib/holdings.mjs';
import { updateMaster } from '../lib/holdings-write.mjs';
import { afterLook, isDue, newVersion, watcher } from '@civgraph/intake/source-watch.mjs';

const argv = process.argv.slice(2);
const has = (/** @type {string} */ flag) => argv.includes(flag);
const at = argv.indexOf('--ids');
const ids = at >= 0 ? (argv[at + 1] ?? '').split(',').map((s) => s.trim()).filter(Boolean) : [];
const unknown = argv.filter((a, i) => !['--list', '--ids', '--all'].includes(a) && argv[i - 1] !== '--ids');
if (unknown.length || (at >= 0 && !ids.length)) {
  console.error(unknown.length ? `FAIL: unknown argument ${unknown.join(' ')}` : 'FAIL: --ids was given with no ids');
  process.exit(2);
}
const held = readMaster();
if (!held) { console.log('holdings-watch: no master list on this machine; nothing to ask'); process.exit(0); }
const today = new Date().toLocaleDateString('sv');
const { sources } = held.master;
const lost = ids.filter((id) => !sources.some((s) => s.id === id && s.watch));
if (lost.length) { console.error(`FAIL: not in the list, or without a watch: ${lost.join(', ')}`); process.exit(2); }
const chosen = sources.filter((s) => s.watch && s.watch.how !== 'by-hand' && (ids.length ? ids.includes(s.id) : has('--all') || isDue(s.watch, today)));

/** @param {import('../lib/holdings.mjs').Watch | undefined} w */
const state = (w) => (w?.seen ? `${w.seen.value} (seen ${w.seen.date}${w.seen.held ? `; held ${w.seen.held}` : ''})${newVersion(w) ? '  NEW VERSION' : ''}` : 'never asked');
/** How many sources are asked, looked at by hand, need no watch, or have had no decision. */
function sayDecisions() {
  const { asked, byHand, settled, undecided } = watchDecisions(/** @type {NonNullable<typeof held>} */ (held).master);
  console.log(`${sources.length} sources: ${asked.length} asked by this program, ${byHand.length} by hand, ${settled.length} settled (need no watch), ${undecided.length} not decided${undecided.length ? `: ${undecided.slice(0, 20).map((s) => s.id).join(', ')}${undecided.length > 20 ? ', ...' : ''}` : ''}.`);
}
if (has('--list')) {
  for (const s of sources) if (s.watch) console.log(`${s.watch.how === 'by-hand' ? 'by hand' : chosen.includes(s) ? 'ask    ' : 'not due'}  ${s.id}  ${s.watch.how === 'by-hand' ? s.watch.note ?? '' : `${s.watch.how} ${s.watch.url}  ${state(s.watch)}`}`);
  sayDecisions();
  console.log(`${chosen.length} would be asked. No request was made.`);
  process.exit(0);
}

const run = watcher({
  fetch: (url, init) => fetch(url, init),
  sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  today,
  log: (line) => console.log(`  ${line}`),
});
const count = { answer: 0, barred: 0, refused: 0, skipped: 0, failed: 0 };
/** @type {string[]} */
const fresh = [];
for (const s of chosen) {
  const look = await run.look(/** @type {import('../lib/holdings.mjs').Watch} */ (s.watch));
  count[look.kind] += 1;
  const { result } = updateMaster('holdings-watch', (master) => {
    const row = master.sources.find((x) => x.id === s.id);
    if (row?.watch) row.watch = afterLook(row.watch, look, today);
    return row?.watch;
  }, { today });
  if (look.kind === 'answer' && newVersion(result)) fresh.push(`${s.id}: ${state(result)}`);
  console.log(`${s.id}: ${look.kind === 'answer' ? state(result) : `${look.kind}: ${look.why}`}`);
}
console.log(`holdings-watch: ${run.asked()} requests; ${count.answer} answered, ${count.barred + count.refused} now by hand, ${count.failed + count.skipped} without an answer. Nothing was downloaded.`);
sayDecisions();
if (fresh.length) console.log(`New versions:\n  ${fresh.join('\n  ')}`);
