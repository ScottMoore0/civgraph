#!/usr/bin/env node
// @ts-check
/**
 * Moves one source of the private holdings list to another stage and adds the line to its history
 * (scripts/lib/holdings-move.mjs; the stages are in packages/intake/src/source-stages.mjs). It says
 * what it would do; --yes writes it. A move forward needs its proof in the row, which these flags
 * record with the move:
 *
 *   npm run holdings:move -- <id> <stage> --proof "<words>" [--by session|owner|copy-tool] [--date <day>] [--yes]
 *     raw        --from <address> --licence "<as read>" --manifest <file list with checksums>
 *                [--downloaded <day>] [--licence-read <day>] [--note "<words>"]
 *     stored     (worked out: a second copy on another disk, or it can be downloaded again)
 *     extracted  --extracted part|all
 *     checked    --sample <n> --errors <n> --how "<words>"
 *     live       --by publish --commit <commit>   (after a publish: npm run holdings:live)
 *
 * A move back needs only --proof, the reason.
 */
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { DEFAULT_REPO } from '@civgraph/intake/batch.mjs';
import { git } from '@civgraph/intake/review.mjs';
import { readMaster } from '../lib/holdings.mjs';
import { updateMaster } from '../lib/holdings-write.mjs';
import { moveSource, publishedCommit, rehearse } from '../lib/holdings-move.mjs';

const BY = /** @type {const} */ (['session', 'owner', 'copy-tool', 'publish']);
const text = /** @type {const} */ ({ type: 'string' });

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      proof: text, by: { type: 'string', default: 'session' }, date: text, commit: text, yes: { type: 'boolean', default: false },
      from: text, licence: text, manifest: text, downloaded: text, 'licence-read': text, note: text,
      extracted: text, sample: text, errors: text, how: text,
    },
  });
  const [id, to] = positionals;
  if (!id || !to || positionals.length !== 2) throw new Error('give a source id and a stage');
  const by = BY.find((b) => b === values.by);
  if (!by) throw new Error(`--by is one of ${BY.join(', ')}`);
  const date = values.date ?? new Date().toLocaleDateString('sv');
  /** @param {(string | undefined)[]} flags @param {string} which */
  const together = (flags, which) => {
    const given = flags.filter((f) => f !== undefined).length;
    if (given && given !== flags.length) throw new Error(`${which} go together`);
    return given > 0;
  };
  /** @type {import('../lib/holdings-move.mjs').RowProof} */
  const row = {};
  if (together([values.from, values.licence, values.manifest], '--from, --licence and --manifest')) {
    const downloaded = values.downloaded ?? date;
    row.download = {
      date: downloaded, from: values.from ?? '', licence: values.licence ?? '', licenceRead: values['licence-read'] ?? downloaded,
      manifest: values.manifest ?? '', ...(values.note ? { note: values.note } : {}),
    };
  }
  if (together([values.sample, values.errors, values.how], '--sample, --errors and --how')) {
    row.quality = { date, sample: Number(values.sample), errors: Number(values.errors), how: values.how ?? '' };
  }
  if (values.extracted !== undefined) row.extracted = values.extracted;
  let proof = values.proof ?? '';
  if (by === 'publish') {
    const commit = publishedCommit(values.commit ?? '', (args) => git(DEFAULT_REPO, args));
    proof = `${proof ? `${proof}; ` : ''}published in commit ${commit}`;
  }
  const held = readMaster();
  if (!held) { console.log('holdings-move: no holdings list on this machine; nothing to move'); return; }
  const change = (/** @type {import('../lib/holdings.mjs').Master} */ master) => moveSource(master, id, { to, by, proof, date, row }, existsSync);
  const { from } = values.yes ? updateMaster('move', change).result : rehearse(held.master, change);
  console.log(`${id}: ${from} -> ${to} (${by}, ${date}): ${proof}${values.yes ? '' : '\nNothing was written; --yes writes it.'}`);
}

try { main(); } catch (err) { console.error(`FAIL: ${/** @type {Error} */ (err).message}`); process.exitCode = 1; }
