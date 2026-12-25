#!/usr/bin/env node
// @ts-check
/**
 * Joins a lead (a source that might be worth having) to the rows of the private holdings list it
 * became: the lead's `promoted` and the rows' `aka.leads` (scripts/lib/leads.mjs). It says what it
 * would do; --yes writes both files, the old ones kept beside them.
 *
 *   npm run holdings:lead -- <lead id> <source id> [<source id>]... [--yes]   a lead has been obtained
 *   npm run holdings:lead -- --from <file> [--yes]                            many: a line each, the lead id, a tab, source ids with commas
 *   npm run holdings:lead -- --held                                          the leads that may have been obtained and do not say so, to judge
 *
 * The leads file is the list's `leadsFile`. Running it again changes nothing, so a run that stopped
 * between the two files is mended by running it once more.
 */
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { readMaster } from '../lib/holdings.mjs';
import { updateMaster } from '../lib/holdings-write.mjs';
import { rehearse } from '../lib/holdings-move.mjs';
import { nameLeads, parseJoins, promoteLeads, toJudge, writeLeads } from '../lib/leads.mjs';

function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { held: { type: 'boolean', default: false }, from: { type: 'string' }, yes: { type: 'boolean', default: false } } });
  const [lead, ...sources] = positionals;
  if (values.held || values.from ? lead : !lead || !sources.length) throw new Error('give a lead id and the source ids it became, or --from, or --held alone');
  const list = readMaster();
  if (!list) { console.log('holdings-lead: no holdings list on this machine; nothing to join'); return; }
  const file = list.master.leadsFile;
  if (!file || !existsSync(file)) throw new Error(file ? `no leads file at ${file}` : 'the holdings list names no leadsFile');
  const text = readFileSync(file, 'utf8');
  if (values.held) {
    const found = toJudge(text, list.master);
    for (const j of found) console.log(`${j.lead}\t${j.sources.join(',')}`);
    console.log(`${found.length} lead(s) to judge: a web address in common is not proof that the source was obtained`);
    return;
  }
  const joins = lead ? [{ lead, sources }] : parseJoins(readFileSync(/** @type {string} */ (values.from), 'utf8'));
  const { changed } = promoteLeads(text, joins); // refuses an unknown lead before anything is written
  const change = (/** @type {import('../lib/holdings.mjs').Master} */ master) => nameLeads(master, joins);
  const named = values.yes ? updateMaster('leads', change).result : rehearse(list.master, change);
  if (values.yes) writeLeads(file, joins, new Date().toLocaleDateString('sv'));
  console.log(`${joins.length} lead(s): ${changed} changed in the leads file, ${named} name(s) added to the list${values.yes ? '' : '; nothing was written, --yes writes it'}`);
}

try { main(); } catch (err) { console.error(`FAIL: ${/** @type {Error} */ (err).message}`); process.exitCode = 1; }
