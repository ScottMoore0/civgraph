#!/usr/bin/env node
// @ts-check
/**
 * The last step after a finished publish: the sources it put on the site go to `live` in the
 * private holdings list. Only the publish can say so, so it needs the commit that was pushed, and
 * it moves only sources that are `checked` and may be shown (packages/intake/src/source-stages.mjs).
 * It names the others with the reason and leaves them. It says what it would do; --yes writes it.
 *
 *   npm run holdings:live -- --commit <commit> --batch <batch-dir> [--batch <batch-dir>]... [--yes]
 *   npm run holdings:live -- --commit <commit> --ids <id>,<id> [--yes]
 *
 * --batch takes the sources from a batch.json whose status is published and which records the
 * owner's approval of the publish; --ids is for what went in without a batch.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { DEFAULT_REPO } from '@civgraph/intake/batch.mjs';
import { git } from '@civgraph/intake/review.mjs';
import { readMaster } from '../lib/holdings.mjs';
import { updateMaster } from '../lib/holdings-write.mjs';
import { batchRows, goLive, publishedCommit, rehearse } from '../lib/holdings-move.mjs';

function main() {
  const { values } = parseArgs({
    options: { commit: { type: 'string' }, batch: { type: 'string', multiple: true, default: [] }, ids: { type: 'string', default: '' }, yes: { type: 'boolean', default: false } },
  });
  const commit = publishedCommit(values.commit ?? '', (args) => git(DEFAULT_REPO, args));
  const given = values.ids.split(',').map((s) => s.trim()).filter(Boolean);
  if (!given.length && !values.batch.length) throw new Error('give --batch or --ids');
  const held = readMaster();
  if (!held) { console.log('holdings-live: no holdings list on this machine; nothing to move'); return; }
  const batches = values.batch.map((dir) => batchRows(held.master, JSON.parse(readFileSync(path.join(dir, 'batch.json'), 'utf8'))));
  const ids = [...new Set([...given, ...batches.flatMap((b) => b.ids)])];
  const change = (/** @type {import('../lib/holdings.mjs').Master} */ master) => goLive(master, ids, { commit, date: new Date().toLocaleDateString('sv') }, existsSync);
  const { moved, left } = values.yes ? updateMaster('live', change).result : rehearse(held.master, change);
  for (const id of moved) console.log(`live: ${id}`);
  for (const why of left) console.log(`left: ${why}`);
  for (const id of batches.flatMap((b) => b.unknown)) console.log(`left: ${id}: no row of the list goes by this name`);
  console.log(`${moved.length} live by commit ${commit}, ${left.length} left as they were${values.yes ? '' : '; nothing was written, --yes writes it'}`);
}

try { main(); } catch (err) { console.error(`FAIL: ${/** @type {Error} */ (err).message}`); process.exitCode = 1; }
