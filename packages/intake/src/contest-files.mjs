// @ts-check
/** The contest files an `election-sources` operation carries, and where each goes. */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { batchPath } from './batch.mjs';

/** Every .json file under a folder, in name order. @param {string} dir @returns {string[]} */
function listJson(dir) {
  return readdirSync(dir).sort().flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return listJson(full);
    return name.endsWith('.json') ? [full] : [];
  });
}

/**
 * @param {import('./batch.mjs').Batch} batch
 * @param {{ fromDir: string, toDir?: string, excludeRounds?: string }} op
 * @returns {{ files: { from: string, rel: string, to: string }[], excluded: number }} excluded: files of the rounds `excludeRounds` holds back
 */
export function contestFiles(batch, op) {
  const from = batchPath(batch, op.fromDir);
  const held = op.excludeRounds && batchPath(batch, op.excludeRounds);
  const rounds = held && existsSync(held) ? /** @type {{ rounds?: { slug: string, folder: string }[] }} */ (JSON.parse(readFileSync(held, 'utf8'))).rounds ?? [] : [];
  const back = new Set(rounds.map((r) => `${r.slug}/${r.folder}`));
  const all = listJson(from).map((file) => {
    const rel = path.relative(from, file).split(path.sep).join('/');
    return { from: file, rel, to: `${op.toDir || 'data/elections-source/data/elections'}/${rel}` };
  });
  const files = all.filter(({ rel }) => { const parts = rel.split('/'); return parts.length < 3 || !back.has(`${parts.at(-3)}/${parts.at(-2)}`); });
  return { files, excluded: all.length - files.length };
}
