#!/usr/bin/env node
// @ts-check
/**
 * Automated Class C/D Non-Disclosable Firewall & Leak Guard (`npm run check:private-disclosure`).
 *
 * Verifies ZERO leakage of Class C (`disclosure: "never"`, `rights.class: "never-public"`) or
 * Class D (`rights.class: "personal"`) sources, private-words SHA-256 tokens, or private holdings
 * dumps into tracked `site/`, `data/`, and `docs/` files.
 *
 * Runs cleanly both locally (where `.claude/holdings/sources.json` and
 * `.claude/holdings/private-words.json` are loaded dynamically) and in CI (where `.claude/holdings/`
 * is absent: built-in structural guards still run and pass cleanly, with a clear note).
 *
 *   node scripts/check/rules/private-disclosure.mjs [--roots site,data,docs]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_ROOT } from '@civgraph/config/node';
import { buildLeakGuards, compileLeakScanner } from '@civgraph/intake/disclosure-firewall.mjs';
import { masterDir, readMaster } from '../../lib/holdings.mjs';
import { notRun, readPrivateWords } from '../../lib/private-words.mjs';

export const DEFAULT_ROOTS = ['site', 'data', 'docs'];
const TEXT_EXT = /\.(?:json|jsonl|ndjson|geojson|csv|tsv|txt|md|html|htm|xml|svg|js|mjs|cjs|css|yml|yaml)$/i;
const LEDGER_FILES = new Set(['data/database/source-ledger.json', 'docs/source-ledger.md']);
const HASH_SCOPED_RE = /^(?:site\/(?:index\.html|pages\/|apps\/|browse\/)|docs\/[^/]+\.md$|data\/database\/(?:maps|data-entries|source-ledger)\.json$)/;

/**
 * Tracked text files under the given roots.
 * @param {readonly string[]} roots
 * @param {string} [cwd]
 * @returns {string[]}
 */
export function trackedTextFiles(roots = DEFAULT_ROOTS, cwd = REPO_ROOT) {
  const existingRoots = roots.filter((r) => existsSync(path.join(cwd, r)));
  if (!existingRoots.length) return [];
  return execFileSync('git', ['ls-files', '-z', '--', ...existingRoots], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  })
    .split('\0')
    .filter((f) => Boolean(f) && TEXT_EXT.test(f) && existsSync(path.join(cwd, f)));
}

/**
 * Run the disclosure leak scan across tracked files in `roots`.
 * @param {{ roots?: readonly string[], cwd?: string, holdingsMaster?: Parameters<typeof buildLeakGuards>[0] extends infer O ? O extends { holdingsMaster?: infer H } ? H : never : never, privateWordsLists?: Record<string, import('@civgraph/intake/disclosure-firewall.mjs').HashedWord[]> | null }} [opts]
 */
export function runDisclosureCheck(opts = {}) {
  const cwd = opts.cwd ?? REPO_ROOT;
  const roots = opts.roots ?? DEFAULT_ROOTS;
  const held = opts.holdingsMaster !== undefined ? { master: opts.holdingsMaster } : readMaster();
  const pw = opts.privateWordsLists !== undefined
    ? { lists: opts.privateWordsLists, expected: false, file: null }
    : readPrivateWords({ holdings: masterDir() });
  if (pw.expected && !pw.lists) {
    throw new Error(`the private words are missing: ${pw.file} (restore it beside the holdings master list)`);
  }

  // Global regex pass across all tracked site/, data/, docs/ files: structural leak guards +
  // Class C/D non-disclosable source ids. Hashed private-words checks run on curated prose/UI/
  // catalogue files (neverCopied) and on the public source ledger (ledgerIds + ledgerText + neverCopied).
  const neverCopiedLists = pw.lists && pw.lists['neverCopied'] ? { neverCopied: pw.lists['neverCopied'] } : null;
  const ledgerLists = pw.lists
    ? {
      ...(pw.lists['ledgerIds'] ? { ledgerIds: pw.lists['ledgerIds'] } : {}),
      ...(pw.lists['ledgerText'] ? { ledgerText: pw.lists['ledgerText'] } : {}),
      ...(pw.lists['neverCopied'] ? { neverCopied: pw.lists['neverCopied'] } : {}),
    }
    : null;

  const fastGuards = buildLeakGuards({
    holdingsMaster: held?.master ?? null,
    privateWordsLists: null,
  });
  const proseGuards = buildLeakGuards({
    holdingsMaster: held?.master ?? null,
    privateWordsLists: neverCopiedLists,
  });
  const ledgerGuards = buildLeakGuards({
    holdingsMaster: held?.master ?? null,
    privateWordsLists: ledgerLists,
  });
  const fastScanner = compileLeakScanner(fastGuards);
  const proseScanner = compileLeakScanner(proseGuards);
  const ledgerScanner = compileLeakScanner(ledgerGuards);
  const files = trackedTextFiles(roots, cwd);
  /** @type {import('@civgraph/intake/disclosure-firewall.mjs').LeakFinding[]} */
  const findings = [];
  for (const file of files) {
    const text = readFileSync(path.join(cwd, file), 'utf8');
    const scanner = LEDGER_FILES.has(file)
      ? ledgerScanner
      : (HASH_SCOPED_RE.test(file) ? proseScanner : fastScanner);
    findings.push(...scanner.scanText(file, text));
  }
  return {
    ok: findings.length === 0,
    scanned: files.length,
    guards: {
      ...fastGuards,
      hashedWords: ledgerGuards.hashedWords,
      hasPrivateWords: ledgerGuards.hasPrivateWords,
    },
    findings,
    skippedPrivateWords: !ledgerGuards.hasPrivateWords ? notRun(pw) : false,
  };
}

function main() {
  const rootsIdx = process.argv.indexOf('--roots');
  const roots = rootsIdx >= 0
    ? (process.argv[rootsIdx + 1] ?? '').split(',').map((s) => s.trim()).filter(Boolean)
    : DEFAULT_ROOTS;

  const result = runDisclosureCheck({ roots });
  if (result.skippedPrivateWords) console.warn(result.skippedPrivateWords);
  if (!result.guards.hasPrivateHoldings) {
    console.log('note: no local holdings master list on this machine; Class C/D id guard skipped (structural guards ran)');
  }
  if (!result.ok) {
    for (const f of result.findings.slice(0, 40)) {
      console.error(`FAIL: ${f.file}:${f.line} [${f.rule}] ${f.detail}`);
    }
    if (result.findings.length > 40) console.error(`... and ${result.findings.length - 40} more`);
    console.error(`private-disclosure FAIL: ${result.findings.length} disclosure leak finding(s) across ${result.scanned} tracked files`);
    process.exit(1);
  }
  console.log(
    `private-disclosure OK: ${result.scanned} tracked files under ${roots.join(', ')} clean`
    + ` (${result.guards.patterns.length} structural guards, ${result.guards.neverDiscloseIds.length} Class C/D ids, ${result.guards.hashedWords.length} hashed private words)`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (err) {
    console.error(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
