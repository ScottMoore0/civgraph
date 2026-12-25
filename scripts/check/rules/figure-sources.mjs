#!/usr/bin/env node
// @ts-check
/**
 * Every new contest says which source each of its figures came from (owner, 25 Dec 2026).
 *
 * The built provenance carries each contest's statement as `figures`
 * (packages/core/src/figure-sources.mjs); `all` in it means every figure has its source. The
 * contests from before the rule that lack it are counted, body by body, in
 * config/figure-sources-baseline.json. A count may only fall, so a new contest that does not say
 * fails here, and so does one that stops saying. A statement that breaks the rules fails the
 * provenance build itself.
 *
 *   node scripts/check/rules/figure-sources.mjs                    check (npm run check:figure-sources)
 *   node scripts/check/rules/figure-sources.mjs --write-baseline   lower the counts to today's
 *
 * It reads what the provenance build last wrote (npm run check:provenance says whether that is current).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_ROOT } from '@civgraph/config/node';
import { readProvenance } from '@civgraph/loader/election-provenance.mjs';

export const BASELINE = 'config/figure-sources-baseline.json';
/** Contests, by body, that do not say where every figure came from. @typedef {Record<string, number>} Counts */

/** @param {Record<string, unknown>[]} contests @returns {Counts} */
export function withoutEveryFigure(contests) {
  /** @type {Counts} */
  const counts = {};
  for (const c of contests) {
    const figures = c['figures'];
    if (figures && typeof figures === 'object' && 'all' in figures) continue;
    const body = String(c['body']);
    counts[body] = (counts[body] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** The bodies where more contests lack a statement than the baseline allows. @param {Counts} baseline @param {Counts} now */
export const grown = (baseline, now) => Object.entries(now).filter(([body, n]) => n > (baseline[body] ?? 0)).map(([body, n]) => ({ body, now: n, was: baseline[body] ?? 0 }));

/** The baseline lowered to today's counts, never raised. @param {Counts} baseline @param {Counts} now @returns {Counts} */
export const lowered = (baseline, now) => Object.fromEntries(Object.entries(baseline).map(([body, n]) => /** @type {[string, number]} */ ([body, Math.min(n, now[body] ?? 0)])).filter(([, n]) => n > 0));

function main() {
  const provenance = readProvenance();
  if (!provenance) {
    console.error('figure sources: the election provenance has not been built. Run: node scripts/build/build-election-provenance.mjs');
    return 1;
  }
  const now = withoutEveryFigure(provenance.contests);
  const total = Object.values(now).reduce((a, b) => a + b, 0);
  const file = path.join(REPO_ROOT, BASELINE);
  /** @type {{ '//'?: string, without: Counts }} */
  const held = JSON.parse(readFileSync(file, 'utf8'));
  const more = grown(held.without, now);
  for (const { body, now: n, was } of more) console.error(`FAIL: ${body}: ${n} contest(s) do not say which source every figure came from, and ${was} may (${BASELINE}). Add "figureSources" to the new contest file, such as { "all": 1, "electorate": 2 } (docs/intake.md, "Say which source each figure came from").`);
  if (more.length) return 1;
  const next = lowered(held.without, now);
  const less = JSON.stringify(next) !== JSON.stringify(held.without);
  if (less && process.argv.includes('--write-baseline')) writeFileSync(file, `${JSON.stringify({ ...held, without: next }, null, 2)}\n`);
  const note = !less ? '' : process.argv.includes('--write-baseline') ? '; baseline lowered' : '; the baseline can be lowered: --write-baseline';
  console.log(`figure sources OK: ${provenance.contests.length - total} of ${provenance.contests.length} contests say which source every figure came from${note}`);
  return 0;
}

if (process.argv[1] && existsSync(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
