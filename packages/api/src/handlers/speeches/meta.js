/**
 * GET /_api/speeches/meta?body=<chamber>: what a chamber's speech database holds, for the search
 * page's filters: its figures, its speakers (most words first, each with the Browse page of their
 * Civgraph person where there is one), its party labels and its years, with the attribution statement.
 */
import { binding } from '@civgraph/config';
import { fromD1 } from '@civgraph/storage/d1.js';
import { reportError } from '../_error.js';
import { SPEECHES } from '../../queries/speeches.js';
import { creditFor, personUrl, SPEECH_DATABASES, speechBody } from './_query.js';
import { JSON_HEADERS } from './search.js';
import { edgeCached } from './_edge.js';

/** @typedef {{ key: string, name: string, personId: string | null, party: string | null, speeches: number, words: number, first: string, last: string }} SpeakerRow */

/** @param {import('../../types.js').ApiContext} context */
export const onRequestGet = (context) => edgeCached(context, 'meta', () => answer(context));

/** The answer from D1. @param {import('../../types.js').ApiContext} context */
export async function answer(context) {
  const url = new URL(context.request.url);
  const json = (/** @type {unknown} */ body, status = 200) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
  const body = speechBody(url.searchParams.get('body'));
  if (!body) {
    // No chamber: which chambers have a database bound here.
    return json({ bodies: Object.entries(SPEECH_DATABASES).map(([b, name]) => ({ body: b, loaded: Boolean(binding(context.env, name)) })) });
  }
  const bound = binding(context.env, SPEECH_DATABASES[body]);
  if (!bound) return json({ error: `the ${body} speeches are not loaded` }, 503);
  try {
    const db = fromD1(bound);
    const [stats, speakers, parties, years] = await db.batch([
      { sql: SPEECHES.stats, params: [] }, { sql: SPEECHES.speakers, params: [] },
      { sql: SPEECHES.parties, params: [] }, { sql: SPEECHES.years, params: [] },
    ]);
    const s = Object.fromEntries((stats ?? []).map((r) => [String(r['key']), String(r['value'])]));
    return json({
      body,
      first: s['first'] || '', last: s['last'] || '', speeches: Number(s['speeches'] || 0), words: Number(s['words'] || 0), built: s['built'] || '',
      speakers: /** @type {SpeakerRow[]} */ (/** @type {unknown} */ (speakers ?? [])).map((r) => ({
        key: r.key, name: r.name, personId: r.personId || null, personUrl: personUrl(r.personId), party: r.party || '',
        speeches: Number(r.speeches), words: Number(r.words), first: r.first || '', last: r.last || '',
      })),
      parties: (parties ?? []).map((r) => ({ party: String(r['party']), speeches: Number(r['speeches']), words: Number(r['words']),
        first: String(r['first'] || ''), last: String(r['last'] || '') })),
      years: (years ?? []).map((r) => ({ year: Number(r['year']), speeches: Number(r['speeches']), words: Number(r['words']) })),
      ...creditFor(body),
    });
  } catch (error) {
    return json({ error: 'Speech figures failed', ...reportError(context.env, 'speeches-meta', error) }, 500);
  }
}
