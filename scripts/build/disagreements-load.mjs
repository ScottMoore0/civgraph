#!/usr/bin/env node
// @ts-check
/**
 * Enters the corrections that name a second source in the private disagreement log
 * (scripts/lib/disagreements.mjs), by program: scripts/lib/correction-disagreements.mjs says what
 * it takes and what it leaves empty. It adds entries the log lacks and never changes one that is
 * there, so what a person has settled or added since stays. Without --yes it only counts.
 *
 *   npm run disagreements:load [-- --yes]
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { gapsOf, knownToDiffer } from '@civgraph/intake/disagreement-rule.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';
import { REVIEWED_FILES, entriesOf, reviewedEntry } from '../lib/correction-disagreements.mjs';
import { readLog, updateLog } from '../lib/disagreements.mjs';
import { readMaster } from '../lib/holdings.mjs';

/** @typedef {import('../lib/correction-disagreements.mjs').FixRecord} FixRecord */
const FOLDER = 'data/elections/corrections';
const FILE = `${FOLDER}/source-checked-fixes.json`;
const held = readMaster();
if (!held) { console.log('disagreements: no holdings list on this machine; nothing loaded'); process.exit(0); }

/** Rows by the rule that recognises their citations: the list's own `match`, else the public ledger's. */
const rules = held.master.sources.flatMap((s) => {
  const hosts = (s.public?.match?.hosts ?? []).map((h) => h.replace(/[.\\+*?^$()[\]{}|]/g, '\\$&'));
  const rule = s.match?.citations ?? hosts.join('|');
  return rule ? [{ id: s.id, rule: new RegExp(rule, 'i') }] : [];
});
/** One row, or none where no rule or more than one recognises the citation. @param {{ title?: string | null, publisher?: string, url?: string | null }} c */
const rowOf = (c) => {
  const found = rules.filter((r) => r.rule.test(`${c.url ?? ''} ${c.title ?? ''} ${c.publisher ?? ''}`));
  return found.length === 1 ? /** @type {{ id: string }} */ (found[0]).id : null;
};
const parties = createPartyResolver(/** @type {Parameters<typeof createPartyResolver>[0]} */ (loadRegistry('parties')));
const words = (/** @type {string} */ s) => s.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
/** One label for another: the same party in the registry, or its words cut short ("Ind. U." for Independent Unionist). @param {string} a @param {string} b */
const sameParty = (a, b) => {
  const [x, y] = [words(a), words(b)];
  return parties.resolve(a).id === parties.resolve(b).id || (x.length === y.length && x.every((w, i) => (y[i] ?? '').startsWith(w)));
};

const readJson = (/** @type {string} */ file) => JSON.parse(readFileSync(path.join(REPO_ROOT, file), 'utf8'));
const records = /** @type {FixRecord[]} */ (readJson(FILE).records).filter((r) => r.additionalSources?.length);
const date = new Date().toLocaleDateString('sv');
const fixes = records.flatMap((r) => {
  const imported = path.join(REPO_ROOT, r.sourceFile);
  return entriesOf(r, { file: FILE, imported: existsSync(imported) ? readJson(r.sourceFile) : null, rowOf, sameParty, date });
});

const reviewed = Object.keys(REVIEWED_FILES).flatMap((name) => /** @type {unknown[]} */ (readJson(`${FOLDER}/${name}`).records)
  .flatMap((r) => reviewedEntry(r, name, FOLDER, date) ?? []));
const entries = [...fixes, ...reviewed];

const count = (/** @type {string[]} */ keys) => Object.entries(keys.reduce((/** @type {Record<string, number>} */ o, k) => { o[k] = (o[k] ?? 0) + 1; return o; }, {})).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join('; ');
console.log(`${records.length} corrections name a second source and ${reviewed.length} reviewed figures have two: ${entries.length} entries (${count(entries.map((d) => d.state))}); two figures known in ${entries.filter(knownToDiffer).length}`);
console.log(`not said: ${count(entries.flatMap(gapsOf))}`);
// An entry is left out where the log has one of the same field of the same contest, by hand or by an earlier run.
const about = (/** @type {typeof entries[number]} */ d) => `${d.subject.key} | ${d.field}`;
const have = new Set((readLog()?.entries ?? []).map(about));
const fresh = entries.filter((d) => !have.has(about(d)));
if (!process.argv.includes('--yes')) console.log(`${fresh.length} would be added (--yes)`);
else {
  const { copied } = updateLog('load-corrections', (log) => { log.entries.push(...fresh); });
  console.log(`${fresh.length} added${copied ? '; second copy written' : '; NO second copy written'}`);
}
