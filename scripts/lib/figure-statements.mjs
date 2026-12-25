// @ts-check
/**
 * Each contest's figure statement (packages/core/src/figure-sources.mjs), worked out from the files
 * its record is made of: the contest file, its count file, the overlays of reviewed figures and the
 * source-checked fixes. figure-claims.mjs says what each proves; this reads them and lays them in
 * the election manifest's order. Used by scripts/build/build-election-provenance.mjs.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { contestStatementErrors, figuresHeld, statementErrors, statementOf } from '@civgraph/core/figure-sources.mjs';
import { citationAt, countClaims, fileClaims, fixClaims, hopClaims, overlayClaims } from './figure-claims.mjs';
import { samePartyRule } from './same-party.mjs';

/** @typedef {import('./figure-claims.mjs').Json} Json */
/** @typedef {import('./figure-claims.mjs').Claim} Claim */
/** @typedef {import('@civgraph/core/figure-sources.mjs').FigureSources} FigureSources */

const ELECTIONS = path.join('data', 'elections');
/** The folder of count files each body has (scripts/build/election-manifest/dail.mjs). @type {Record<string, string>} */
const COUNT_FILES = { 'dail-eireann': 'dail-wikipedia-counts', 'ireland-president': 'president-counts', 'ireland-local': 'roi-local-counts', 'ireland-european': 'europe-counts' };
const CONTESTS = 'data/elections-source/data/elections/';

/**
 * @param {string} [root]
 * @returns {{ errors: string[], statement: (file: string, doc: unknown, sources: import('./figure-claims.mjs').Named[]) => FigureSources | null, why: Record<string, number> }}
 *   errors: statements in contest files and corrections that break the rules; why: contests by the kind of proof their own file gives, and corrections by theirs
 */
export function figureStatements(root = REPO_ROOT) {
  /** @param {string} file @returns {any} */
  const read = (file) => { const full = path.join(root, file); return existsSync(full) ? JSON.parse(readFileSync(full, 'utf8')) : null; };
  const volumes = /** @type {Json[]} */ (read(path.join(ELECTIONS, 'walker-volumes.json'))?.volumes ?? []);
  const volume = (/** @type {string} */ id) => volumes.find((v) => v['id'] === id) ?? null;
  const reviewedVotes = new Set(/** @type {Json[]} */ (read(path.join(ELECTIONS, 'hop', 'hop-vote-review.json')) ?? []).map((v) => String(v['candidate'])));
  const context = { walker1801: volume('walker-1801-1922'), reviewedVotes };
  const overlays = overlayClaims((name) => read(path.join(ELECTIONS, 'corrections', name)), volume);
  const hop = new Map(/** @type {Json[]} */ (read(path.join(ELECTIONS, 'hop', 'hop-contest-citations.json'))?.records ?? []).map((r) => [r['file'], hopClaims(r)]));
  const fixes = new Map(/** @type {any[]} */ (read(path.join(ELECTIONS, 'corrections', 'source-checked-fixes.json'))?.records ?? []).map((r) => [String(r.sourceFile).replace(/\\/g, '/').replace(CONTESTS, ''), r]));
  const officialDail = new Set(Object.keys(read(path.join(ELECTIONS, 'dail-official-results.json'))?.elections ?? {}));
  /** @type {Record<string, number>} */
  const why = {};
  /** @type {string[]} */
  const errors = [];
  const sameParty = samePartyRule();
  const tally = (/** @type {string} */ reason) => { why[reason] = (why[reason] ?? 0) + 1; };

  return {
    why,
    errors,
    statement(file, doc, sources) {
      const [body = '', date = '', name = ''] = file.split('/');
      const record = fixes.get(file);
      if (/** @type {Json} */ (doc ?? {})['figureSources']) errors.push(...contestStatementErrors(doc).map((e) => `${file} ${e}`));
      if (record?.figureSources) errors.push(...statementErrors(record.figureSources, { citations: [record.source, ...(record.additionalSources ?? [])].filter((s) => s?.title).length, held: [] }).map((e) => `the correction of ${file}: figureSources ${e}`));
      const own = fileClaims(/** @type {Json} */ (doc ?? {}), context);
      tally(`file: ${own.why}`);
      const fix = record ? fixClaims(record, doc, sameParty) : null;
      if (fix) tally(`correction: ${fix.why}`);
      const counts = COUNT_FILES[body] ? read(path.join(ELECTIONS, COUNT_FILES[body], date, name)) : null;
      const laid = counts ? countClaims(counts) : [];
      const held = figuresHeld(doc);
      // An overlay that only fills does nothing where the file holds the figure.
      const overlay = (overlays.get(file) ?? []).filter((c) => !(c.fill && c.figures.every((f) => held.has(/** @type {import('@civgraph/core/figure-sources.mjs').Figure} */ (f)))));
      /** @type {Claim[]} */
      const claims = [
        ...own.claims,
        ...(hop.get(file) ?? []),
        // The Dáil results of 2002 on are laid over from official files the record does not cite.
        ...(body === 'dail-eireann' && officialDail.has(date) ? [{ figures: ['electorate', 'totalPoll', 'validPoll', 'spoiled', 'quota', 'seats'], from: null }] : []),
        ...(fix && laid.length ? fix.file : []),
        ...laid,
        ...overlay,
        ...(fix && !laid.length ? fix.file : []),
        ...(fix?.rows ?? []),
      ];
      return statementOf(claims.map(({ figures, from, fill }) => ({ figures, citation: citationAt(sources, from), ...(fill ? { fill } : {}) })), held);
    },
  };
}
