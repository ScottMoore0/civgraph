// @ts-check
/**
 * New work says which source each figure came from (owner, 25 Dec 2026): what an intake batch is
 * refused for. The statement itself is packages/core/src/figure-sources.mjs.
 *
 *   a contest file         `figureSources`, counting the sources the file names
 *   a correction           one `source`; with `additionalSources`, `figureSources` too, or the reader
 *                          cannot tell which of them gave the figure put in place of the old one
 *   a statistic            its own `source` (each statistic is one column of figures)
 *   a file of counts       the page its counts were read from
 *
 * Only what a batch adds or changes: a file or record already in the repository as it stands, from
 * before the rule, is not asked.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { contestStatementErrors, operationFigures, statementErrors } from '@civgraph/core/figure-sources.mjs';
import { batchPath, repoPath } from './batch.mjs';
import { contestFiles } from './contest-files.mjs';

/** @typedef {import('./batch.mjs').Batch} Batch */
/** @typedef {Record<string, unknown>} Json */

const CONTEST_DIR = 'data/elections-source/data/elections/';
const STATISTICS_DIR = 'data/database/data-entries/';
const CORRECTIONS_DIR = 'data/elections/corrections/';
const COUNT_DIRS = /^data\/elections\/(?:dail-wikipedia-counts|roi-local-counts|europe-counts|president-counts)\//;

const titled = (/** @type {unknown} */ s) => Boolean(s && typeof s === 'object' && (/** @type {Json} */ (s)['title'] || /** @type {Json} */ (s)['pageTitle']));

/** What is wrong with a correction. @param {Json} record @param {Json} file the corrections file it goes into, which may name one source for all its records @returns {string[]} */
export function correctionErrors(record, file) {
  const figures = Array.isArray(record['operations']) ? record['operations'].flatMap(operationFigures) : null;
  // A correction of an id, a note or a date changes no figure.
  if (figures?.length === 0) return [];
  if (!titled(record['source'])) {
    const whole = record['volume'] || titled(file['source']) || titled(/** @type {Json | undefined} */ (file['provenance'])?.['source']);
    return whole ? [] : ['names no source for the figure it gives: add "source" with a title'];
  }
  const others = /** @type {unknown[]} */ (record['additionalSources'] ?? []).filter(titled).length;
  if (record['figureSources'] === undefined) return others ? [`names ${others + 1} sources and does not say which gave each figure: add "figureSources", such as { "all": 1, "electorate": 2 }`] : [];
  return statementErrors(record['figureSources'], { citations: 1 + others, held: new Set(figures ?? []) }).map((e) => `figureSources ${e}`);
}

/** What is wrong with a file by the path it goes to; nothing for a path with no figures of its own. @param {string} to @param {Json} doc @param {Json | null} current the repository's file @returns {string[]} */
function fileErrors(to, doc, current) {
  if (to.startsWith(CONTEST_DIR)) return path.posix.basename(to).startsWith('_') ? [] : contestStatementErrors(doc);
  if (COUNT_DIRS.test(to)) return doc['pageTitle'] && doc['pageUrl'] ? [] : ['does not say where its counts were read: give pageTitle and pageUrl'];
  if (to.startsWith(STATISTICS_DIR)) {
    return changed(doc['dataEntries'], current?.['dataEntries']).filter((e) => !titled(e['source'])).map((e) => `statistic ${e['id']} names no source: add "source" with a title and licence`);
  }
  if (to.startsWith(CORRECTIONS_DIR)) return recordErrors(doc['records'], ['sourceFile', 'electionKey', 'constituency', 'field', 'candidate'], doc, current);
  return [];
}

/** The rows that are not in the repository just as they stand. @param {unknown} rows @param {unknown} current @returns {Json[]} */
function changed(rows, current) {
  const before = new Set((Array.isArray(current) ? current : []).map((r) => JSON.stringify(r)));
  return (Array.isArray(rows) ? rows : []).filter((r) => !before.has(JSON.stringify(r)));
}

/** @param {unknown} records @param {string[]} key the fields that name a record @param {Json} file @param {Json | null} current @returns {string[]} */
function recordErrors(records, key, file, current) {
  return changed(records, current?.['records'])
    .flatMap((r) => correctionErrors(r, file).map((e) => `the correction of ${key.map((k) => r[k]).filter(Boolean).join(' / ')} ${e}`));
}

/** @param {string} file @returns {Json | null} */
function read(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

/** What a batch leaves unsaid about its figures. @param {Batch} batch @returns {string[]} */
export function figureSourceErrors(batch) {
  /** @type {string[]} */
  const errors = [];
  /** @param {string} id @param {string} from @param {string} to */
  const file = (id, from, to) => {
    if (!to.endsWith('.json')) return;
    // A file that is missing or does not parse is refused elsewhere.
    const doc = read(from);
    const target = repoPath(batch, to);
    const current = existsSync(target) ? read(target) : null;
    if (!doc || JSON.stringify(doc) === JSON.stringify(current)) return;
    errors.push(...fileErrors(to, doc, current).map((e) => `${id}: ${to} ${e}`));
  };
  for (const op of batch.manifest.operations) {
    if (op.type === 'copy-files') for (const f of op.files) file(op.id, batchPath(batch, f.from), f.to);
    if (op.type === 'election-sources' && existsSync(batchPath(batch, op.fromDir))) for (const f of contestFiles(batch, op).files) file(op.id, f.from, f.to);
    if (op.type === 'corrections') {
      const doc = read(batchPath(batch, op.records));
      const target = repoPath(batch, op.target);
      const current = existsSync(target) ? read(target) : null;
      const records = Array.isArray(doc) ? doc : doc?.['records'];
      errors.push(...recordErrors(records, op.key, { ...current, ...(Array.isArray(doc) ? {} : doc) }, current).map((e) => `${op.id}: ${e}`));
    }
  }
  return errors;
}
