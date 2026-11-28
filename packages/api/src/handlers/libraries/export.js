/**
 * GET /_api/libraries/export: the matches of a libraries search as CSV (the parameters of
 * /_api/libraries/search), one row per library record of each matching work, streamed a page of
 * works at a time and capped at LIMITS.exportRows rows, as QUB's export is. Each row carries its
 * link to the library's own record, and the file ends with each library's credit.
 */
import { binding } from '@civgraph/config';
import { fromD1 } from '@civgraph/storage/d1.js';
import { LIBRARIES } from '../../queries/libraries.js';
import { csvRow } from '../qub/_query.js';
import { buildFilters, buildLibraryMatch, LIMITS, readParams, recordPath } from './_query.js';

export const HEADER = ['Work', 'Held by', 'Library', 'MMS ID', 'Title', 'Author', 'Imprint', 'Year', 'Format', 'Language', 'Shelf mark',
  'Subjects', 'Topics', 'Scope reason', 'Library catalogue record', 'Civgraph page'];

/** Works per page of the export (each brings its holders: a few rows). */
const WORKS_PER_PAGE = 500;

/**
 * One CSV row from an export row.
 * @param {Record<string, unknown>} r
 * @param {string} origin
 */
export function exportCells(r, origin) {
  const source = String(r['source']);
  const id = String(r['mms_id']);
  return [r['work_key'], r['sources'], source, id, r['title'], r['author'], r['imprint'], r['year'],
    r['format'], r['language'], r['shelf'], r['subjects'], String(r['tags'] || '').split('').join(' '), r['scope_reason'],
    r['holding_url'], `${origin}${recordPath(source, id)}`];
}

/** @param {import('../../types.js').ApiContext} context */
export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const p = readParams(url.searchParams);
  const bound = binding(context.env, 'LIBRARY_DB');
  if (!bound) return new Response('LIBRARY_DB binding not configured', { status: 503 });
  const db = fromD1(bound);
  const match = buildLibraryMatch(p);
  const { where, binds } = buildFilters(p);
  const sql = LIBRARIES.exportPage(where);
  const encoder = new TextEncoder();
  let sent = 0;
  let works = 0;
  let done = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('﻿' + csvRow(HEADER)));
    },
    async pull(controller) {
      if (done) return;
      const rows = sent < LIMITS.exportRows ? await db.all(sql, [match, ...binds, WORKS_PER_PAGE, works]) : [];
      const room = rows.slice(0, LIMITS.exportRows - sent);
      if (room.length) controller.enqueue(encoder.encode(room.map((r) => csvRow(exportCells(r, url.origin))).join('')));
      sent += room.length;
      works += WORKS_PER_PAGE;
      // a page of fewer works than asked for is the last
      if (new Set(rows.map((r) => r['work_key'])).size < WORKS_PER_PAGE || sent >= LIMITS.exportRows) {
        const credits = /** @type {Array<{ credit?: unknown }>} */ (/** @type {unknown} */ (await db.all(LIBRARIES.sources, [])));
        const note = sent >= LIMITS.exportRows ? `Capped at ${LIMITS.exportRows} rows.` : '';
        controller.enqueue(encoder.encode(csvRow([]) + (note ? csvRow([note]) : '') + credits.map((c) => csvRow([String(c.credit ?? '')])).join('')));
        done = true;
        controller.close();
      }
    },
  });
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="irish-university-libraries-${stamp}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
