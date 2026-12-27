#!/usr/bin/env node
// @ts-check
/**
 * The central index of sources: every source credit on the site tied to one row of the private
 * holdings list, and back (scripts/lib/source-index.mjs; owner, 25 Dec 2026). It reads the last
 * records build and the data files of the main checkout, and writes only beside the list:
 *
 *   index.json              each source's credits by kind, with the contests, maps, statistics,
 *                           people, offices and records they are on; what several rows fit; what
 *                           leads nowhere; and where a source we may not say we hold is named
 *   index-unresolved.json   the credits that lead nowhere, each with its reason, written by hand,
 *                           and the most there may be: this only drops the ones since settled
 *
 *   npm run holdings:index                         make it, and say what is covered
 *   npm run holdings:index -- --source <id>        what rests on a source
 *   npm run holdings:index -- --contest <key>      the sources of a contest, or of a whole election
 *   npm run holdings:index -- --map <id>           the sources of a map
 *   npm run holdings:index -- --on <key>           the same for a statistic, person, office or record
 *   npm run holdings:index -- --site <folder>      another checkout's files and records build
 *   npm run holdings:index -- --dry-run            write nothing
 *
 * A lookup reads index.json as last made. No network. Exits 1 when a credit leads nowhere and has
 * no reason, or more of them do than before.
 */
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { mainCheckout } from '../dev/worktree/lib.mjs';
import { readMaster, soundPart } from '../lib/holdings.mjs';
import { againstKnown, buildIndex, disclosures, sourcesOf } from '../lib/source-index.mjs';
import { KNOWN_FILE, creditsOf, readKnown } from '../lib/source-index-site.mjs';
import { INDEX_FILE } from '../lib/source-thread.mjs';
import { recordsBuildOf } from '../lib/source-use-site.mjs';

/** @typedef {import('../lib/source-index.mjs').SourceIndex} SourceIndex */
/** @typedef {SourceIndex & { asOf: string, disclosed: import('../lib/source-index.mjs').Disclosed[] }} IndexFile */

const LOOKUPS = ['--source', '--contest', '--map', '--on'];
const argv = process.argv.slice(2);
const valueOf = (/** @type {string} */ flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] ?? '' : ''; };
const unknown = argv.filter((a, i) => (a.startsWith('--') ? ![...LOOKUPS, '--site', '--dry-run'].includes(a) : ![...LOOKUPS, '--site'].includes(argv[i - 1] ?? '')));
if (unknown.length) { console.error(`FAIL: unknown argument ${unknown.join(' ')}`); process.exit(2); }

const held = readMaster();
if (!held) { console.log('holdings-index: no master list on this machine; nothing to index'); process.exit(0); }
const { dir, master } = held;
const nameOf = new Map(master.sources.map((s) => [s.id, `${s.name}${s.citedOnly ? ' [cited, not held]' : ''}`]));
const SHOWN = 15;
const some = (/** @type {string[]} */ on) => `${on.slice(0, SHOWN).join(', ')}${on.length > SHOWN ? ` and ${on.length - SHOWN} more` : ''}`;

const asked = LOOKUPS.find((f) => argv.includes(f));
if (asked) {
  const file = path.join(dir, INDEX_FILE);
  if (!existsSync(file)) { console.error('FAIL: no index yet: npm run holdings:index'); process.exit(2); }
  const index = /** @type {IndexFile} */ (JSON.parse(readFileSync(file, 'utf8')));
  const key = valueOf(asked);
  console.log(`${key} (index of ${index.asOf})`);
  if (asked === '--source') {
    if (!nameOf.has(key)) { console.error(`FAIL: ${key} is not in the list`); process.exit(2); }
    console.log(`  ${nameOf.get(key)}`);
    for (const [kind, { credits, on }] of Object.entries(index.sources[key] ?? {})) console.log(`  ${kind}: ${credits} credits on ${on.length}: ${some(on)}`);
    if (!index.sources[key]) console.log('  no credit leads to it');
    for (const o of index.overlaps.filter((x) => x.over.includes(key))) console.log(`  also fits ${o.credits} ${o.kind} that lead to ${o.chosen}: ${o.example}`);
  } else {
    const kinds = { '--map': ['maps'], '--contest': ['citations', 'corrections'], '--on': null }[asked];
    const found = sourcesOf(index, key).filter((f) => !kinds || kinds.includes(f.kind));
    for (const f of found) console.log(`  ${f.kind}: ${f.source}: ${nameOf.get(f.source)}${f.on.length > 1 ? ` (${f.on.length})` : ''}`);
    const lost = index.unresolved.filter((u) => (u.id === key || u.id.startsWith(`${key}/`)) && (!kinds || kinds.includes(u.kind)));
    for (const u of lost) console.log(`  ${u.kind}: leads nowhere: ${u.text}${u.why ? ` (${u.why})` : ''}`);
    if (!found.length && !lost.length) console.log('  no credit found: is the key right?');
  }
  process.exit(0);
}

const { sound, broken } = soundPart(master);
for (const b of broken) console.warn(`FLAG: ${b.id} is a broken row (npm run holdings:check); left out`);
const root = path.resolve(valueOf('--site') || mainCheckout());
const db = recordsBuildOf(root);
if (!existsSync(db)) { console.error(`FAIL: no records build at ${db}`); process.exit(2); }
const credits = await creditsOf(root);
const { known, words } = readKnown(dir);
const index = buildIndex(sound.sources, credits, known.known);
const { fresh, over, settled, after } = againstKnown(index, known);
const disclosed = disclosures(sound.sources, credits, words);
const recordsBuild = statSync(db).mtime.toISOString();

console.log(`${credits.length} credits, records build of ${recordsBuild.slice(0, 10)}`);
for (const [kind, c] of Object.entries(index.coverage)) console.log(`  ${kind}: ${c.resolved} of ${c.credits} credits lead to a source; ${c.thingsResolved} of ${c.things} things wholly`);
console.log(`${Object.keys(index.sources).length} of ${sound.sources.length} sources have a credit; ${index.overlaps.length} pairs of rows fit the same credits; ${index.unresolved.length} credits lead nowhere, ${index.unresolved.length - fresh.length} with a reason`);
console.log(`${new Set(disclosed.map((d) => d.source)).size} sources we may not say we hold are named on the site: ${disclosed.filter((d) => d.says !== 'named').map((d) => `${d.source} ${d.says} (${d.credits} ${d.kind})`).join('; ') || 'none as held'}`);
if (settled.length) console.log(`${settled.length} reasons dropped: their credits now lead to a source, or have gone`);
for (const u of fresh.slice(0, 20)) console.warn(`FLAG: leads nowhere: ${u.kind} ${u.id}: ${u.text.slice(0, 160)}`);
if (fresh.length > 20) console.warn(`FLAG: and ${fresh.length - 20} more`);
if (over) console.warn(`FLAG: ${over} more credits lead nowhere than the ${known.most} there were`);
if (fresh.length || over) process.exitCode = 1;

/** Put a file in place whole. @param {string} name @param {unknown} value @param {number} [indent] */
const write = (name, value, indent) => {
  const file = path.join(dir, name);
  writeFileSync(`${file}.next`, `${JSON.stringify(value, null, indent)}\n`);
  renameSync(`${file}.next`, file);
};
if (!argv.includes('--dry-run')) {
  write(INDEX_FILE, { schemaVersion: 1, asOf: new Date().toLocaleDateString('sv'), recordsBuild, ...index, disclosed });
  if (settled.length) write(KNOWN_FILE, { ...after, ...(Object.keys(words).length ? { words } : {}) }, 1);
}
