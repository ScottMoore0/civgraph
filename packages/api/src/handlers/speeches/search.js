/**
 * GET /_api/speeches/search: the Lawmakers app's speech search (FTS5 over one chamber's speech
 * database, SPEECHES_<BODY>_DB).
 *
 *   body (required), q, speaker, party, lang, from, to, sort (relevance|newest|oldest), limit, offset
 *
 * Answers one more row than `limit`, so the client knows there is a next page, and on the first
 * page (offset 0) the number of matches, counted up to LIMITS.countCap. Each row carries its
 * snippet as text with the matches' offsets (never HTML), its address in the app, the publisher's
 * page for the debate and, with the answer, the publisher's attribution statement.
 */
import { binding } from '@civgraph/config';
import { fromD1 } from '@civgraph/storage/d1.js';
import { reportError } from '../_error.js';
import { SPEECHES } from '../../queries/speeches.js';
import { buildMatch, creditFor, LIMITS, parseSnippet, personUrl, readParams, SPEECH_DATABASES, speechPath } from './_query.js';
import { edgeCached, SPEECH_HEADERS } from './_edge.js';

/** @typedef {import('@civgraph/types').ApiV1.SpeechesSearchResultsAnswer} SpeechesSearchResultsAnswer */
/**
 * A row of the search (queries/speeches.js ROW_COLS and the snippet).
 * @typedef {{ id: string, date: string, title: string | null, speakerName: string | null, speakerKey: string | null,
 *   personId: string | null, party: string | null, constituency: string | null, lang: string, words: number | null,
 *   sourceUrl: string | null, snippet?: string | null }} SpeechRow
 */

/** The handlers' own headers; edgeCached (_edge.js) sets Cache-Control by the status. */
export const JSON_HEADERS = Object.freeze({ ...SPEECH_HEADERS, 'Cache-Control': 'no-store' });

/**
 * One row of an answer.
 * @param {SpeechRow} r
 * @returns {SpeechesSearchResultsAnswer['results'][number]}
 */
export function mapRow(r) {
  const snip = parseSnippet(r.snippet);
  return {
    id: r.id, date: r.date, title: r.title || '', speaker: r.speakerName || '', speakerKey: r.speakerKey || '',
    personId: r.personId || null, personUrl: personUrl(r.personId), party: r.party || '', constituency: r.constituency || '',
    lang: r.lang === 'ga' ? 'ga' : 'en', words: Number(r.words || 0), snippet: snip.text, marks: snip.marks,
    url: speechPath(r.id) || '', sourceUrl: r.sourceUrl || '',
  };
}

/**
 * The statements one search runs: a page, and on the first page a capped count; null when the
 * request asks for nothing.
 * @param {import('./_query.js').SpeechParams} p
 * @returns {{ page: { sql: string, params: unknown[] }, count: { sql: string, params: unknown[] } | null } | null}
 */
export function searchPlan(p) {
  const match = buildMatch(p);
  if (!match) return null;
  const from = p.from ?? 0;
  const to = p.to ?? 9999;
  return {
    page: p.sort === 'relevance'
      ? { sql: SPEECHES.byRelevance, params: [match, Math.min(from, to), Math.max(from, to), p.limit + 1, p.offset, LIMITS.rankWindow] }
      : { sql: SPEECHES.byDate(p.sort), params: [match, Math.min(from, to), Math.max(from, to), p.limit + 1, p.offset] },
    count: p.offset ? null : { sql: SPEECHES.count, params: [match, Math.min(from, to), Math.max(from, to), LIMITS.countCap + 1] },
  };
}

/** @param {import('../../types.js').ApiContext} context */
export const onRequestGet = (context) => edgeCached(context, 'search', () => answer(context));

/** The search's answer from D1. @param {import('../../types.js').ApiContext} context */
export async function answer(context) {
  const p = readParams(new URL(context.request.url).searchParams);
  const json = (/** @type {unknown} */ body, status = 200) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
  if (!p.body) return json({ error: `give body: one of ${Object.keys(SPEECH_DATABASES).join(', ')}` }, 400);
  const bound = binding(context.env, SPEECH_DATABASES[p.body]);
  if (!bound) return json({ error: `the ${p.body} speeches are not loaded` }, 503);
  const echo = { body: p.body, query: p.q, speaker: p.speaker, party: p.party, lang: p.lang, from: p.from, to: p.to, sort: p.sort,
    offset: p.offset, limit: p.limit, ...creditFor(p.body) };
  const plan = searchPlan(p);
  if (!plan) return json({ ...echo, results: [], count: 0, total: 0, totalCapped: false });
  try {
    // through the storage adapter (packages/storage/); the SQL is named in queries/speeches.js
    const db = fromD1(bound);
    const [rows, countRows] = await db.batch(plan.count ? [plan.page, plan.count] : [plan.page]);
    const results = /** @type {SpeechRow[]} */ (/** @type {unknown} */ (rows ?? [])).map(mapRow);
    const n = countRows ? Number(countRows[0]?.['n'] ?? 0) : null;
    return json({
      ...echo, results, count: results.length,
      total: n === null ? null : Math.min(n, LIMITS.countCap), totalCapped: n !== null && n > LIMITS.countCap,
    });
  } catch (error) {
    // A malformed match (FTS5 syntax) is the reader's query, not a fault: say so.
    const message = String(/** @type {{ message?: unknown }} */ (error)?.message || '');
    if (/fts5|syntax error|no such column/i.test(message)) return json({ ...echo, results: [], error: 'The search words could not be read' }, 400);
    return json({ ...echo, results: [], error: 'Search failed', ...reportError(context.env, 'speeches-search', error) }, 500);
  }
}
