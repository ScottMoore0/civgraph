#!/usr/bin/env node
// @ts-check
/**
 * Where on the site each source of the private holdings list is used (scripts/lib/source-use.mjs),
 * and the month's five unused sources to look at. It reads the last records build and the data files
 * of the main checkout, which is what was last published, and writes only beside the list:
 *
 *   used.json     every source's answer, for the private page (docs/data-pipeline.md has its shape)
 *   unused.json   the suggested uses, written by hand; this adds the month's five to `shown`
 *
 *   npm run holdings:used                          the summary, what disagrees and the month's five
 *   npm run holdings:used -- --ids a,b             the same, with those sources' answers
 *   npm run holdings:used -- --site <folder>       another checkout's files and records build
 *   npm run holdings:used -- --dry-run             write nothing
 *
 * CIVGRAPH_RECORDS_DB names a records build elsewhere. No network. Exits 1 when a rule names a count
 * nothing makes, or the list has a rule that cannot be read.
 */
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT, recordPaths } from '@civgraph/config/node';
import { openSqlite } from '@civgraph/storage/node';
import { mainCheckout } from '../dev/worktree/lib.mjs';
import { readMaster, soundPart } from '../lib/holdings.mjs';
import { inWords, sourceUse, unusedPicks } from '../lib/source-use.mjs';
import { readSite } from '../lib/source-use-site.mjs';

/** @typedef {import('../lib/source-use.mjs').Unused} Unused */

const argv = process.argv.slice(2);
const valueOf = (/** @type {string} */ flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] ?? '' : ''; };
const unknown = argv.filter((a, i) => (a.startsWith('--') ? !['--ids', '--site', '--dry-run'].includes(a) : !['--ids', '--site'].includes(argv[i - 1] ?? '')));
if (unknown.length) { console.error(`FAIL: unknown argument ${unknown.join(' ')}`); process.exit(2); }

const held = readMaster();
if (!held) { console.log('holdings-used: no master list on this machine; nothing to work out'); process.exit(0); }
const { sound, broken } = soundPart(held.master);
for (const b of broken) console.warn(`FLAG: ${b.id} is a broken row (npm run holdings:check); left out`);

const root = path.resolve(valueOf('--site') || mainCheckout());
const inside = path.relative(REPO_ROOT, recordPaths().RECORDS_DB); // the same place in the other checkout, unless CIVGRAPH_RECORDS_DB is elsewhere
const db = path.isAbsolute(inside) || inside.startsWith('..') ? recordPaths().RECORDS_DB : path.join(root, inside);
if (!existsSync(db)) { console.error(`FAIL: no records build at ${db}`); process.exit(2); }
const store = openSqlite(db, { readOnly: true });
const site = await readSite(root, store);
const uses = sound.sources.map((s) => sourceUse(s, site));

const today = new Date().toLocaleDateString('sv');
const month = today.slice(0, 7);
const unusedFile = path.join(held.dir, 'unused.json');
const unused = /** @type {Unused} */ (existsSync(unusedFile) ? JSON.parse(readFileSync(unusedFile, 'utf8')) : { suggestions: [], shown: {} });
const gone = unused.suggestions.filter((s) => !sound.sources.some((x) => x.id === s.id)).map((s) => s.id);
if (gone.length) console.warn(`FLAG: unused.json suggests uses for sources the list does not have: ${gone.join(', ')}`);
const picks = unusedPicks({ sources: sound.sources, uses, unused, month });

/** @type {Record<string, number>} */
const totals = {};
for (const u of uses) totals[u.state] = (totals[u.state] ?? 0) + 1;
const nameOf = new Map(sound.sources.map((s) => [s.id, s.name]));
console.log(`${uses.length} sources: ${Object.entries(totals).map(([k, n]) => `${n} ${k}`).join(', ')} (records build of ${statSync(db).mtime.toISOString().slice(0, 10)})`);
for (const id of valueOf('--ids').split(',').filter(Boolean)) {
  const use = uses.find((u) => u.id === id);
  console.log(use ? `  ${id}: ${use.state}: ${inWords(use)}${use.examples.length ? ` (${use.examples.join('; ')})` : ''}` : `  ${id}: not in the list`);
}
for (const u of uses) if (u.differs) console.log(`  differs: ${u.id}: ${u.differs} (${inWords(u)})`);
console.log(`Unused sources to look at in ${month}:`);
for (const p of picks) console.log(`  ${nameOf.get(p.id)} [${p.size}]: ${p.use}. First: ${p.needs}`);

/** Put a file in place whole. @param {string} name @param {unknown} value */
const write = (name, value) => {
  const file = path.join(/** @type {{ dir: string }} */ (held).dir, name);
  writeFileSync(`${file}.next`, `${JSON.stringify(value, null, 1)}\n`);
  renameSync(`${file}.next`, file);
};
if (!argv.includes('--dry-run')) {
  write('used.json', { schemaVersion: 1, asOf: today, recordsBuild: statSync(db).mtime.toISOString(), totals, sources: uses.map((u) => ({ ...u, words: inWords(u) })), unused: { month, picks } });
  if (!unused.shown[month] && picks.length) write('unused.json', { ...unused, shown: { ...unused.shown, [month]: picks.map((p) => p.id) } });
}
