/**
 * GET /_api/speeches/speech?body=<chamber>&id=<speech id>: one speech in its context, the debate
 * section it belongs to (every speech of that section, in order, with its text, at most
 * LIMITS.sectionRows), with the publisher's page for the debate and its attribution statement.
 */
import { binding } from '@civgraph/config';
import { fromD1 } from '@civgraph/storage/d1.js';
import { reportError } from '../_error.js';
import { SPEECHES } from '../../queries/speeches.js';
import { creditFor, LIMITS, personUrl, SPEECH_DATABASES, speechBody, speechId, speechPath } from './_query.js';
import { JSON_HEADERS } from './search.js';
import { edgeCached } from './_edge.js';

/** @typedef {import('@civgraph/types').ApiV1.SpeechesSpeechSpeechAnswer} SpeechAnswer */
/**
 * @typedef {import('./search.js').SpeechRow & { rid: number, section?: number | null, role: string | null, text: string }} SpeechTextRow
 */

/**
 * A speech of the section, as the answer gives it.
 * @param {SpeechTextRow} r
 * @returns {SpeechAnswer['section'][number]}
 */
export function sectionRow(r) {
  return {
    id: r.id, speaker: r.speakerName || '', speakerKey: r.speakerKey || '', personId: r.personId || null, personUrl: personUrl(r.personId),
    party: r.party || '', constituency: r.constituency || '', role: r.role || '', lang: r.lang === 'ga' ? 'ga' : 'en',
    words: Number(r.words || 0), text: r.text || '', url: speechPath(r.id) || '',
  };
}

/** @param {import('../../types.js').ApiContext} context */
export const onRequestGet = (context) => edgeCached(context, 'speech', () => answer(context));

/** The answer from D1. @param {import('../../types.js').ApiContext} context */
export async function answer(context) {
  const url = new URL(context.request.url);
  const json = (/** @type {unknown} */ body, status = 200) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
  const body = speechBody(url.searchParams.get('body'));
  if (!body) return json({ error: `give body: one of ${Object.keys(SPEECH_DATABASES).join(', ')}` }, 400);
  const id = speechId(url.searchParams.get('id'));
  if (!id || !id.startsWith(`${body}/`)) return json({ error: 'give id: a speech id of this chamber (seanad/2020-01-21/spk_4)' }, 400);
  const bound = binding(context.env, SPEECH_DATABASES[body]);
  if (!bound) return json({ error: `the ${body} speeches are not loaded` }, 503);
  try {
    const db = fromD1(bound);
    const speech = /** @type {SpeechTextRow | null} */ (await db.first(SPEECHES.speech, [id]));
    if (!speech) return json({ error: 'speech not found', id }, 404);
    const rows = /** @type {SpeechTextRow[]} */ (/** @type {unknown} */ (await db.all(SPEECHES.section, [speech.date, speech.section ?? null, LIMITS.sectionRows])));
    return json({
      id, body, date: speech.date, title: speech.title || '', sourceUrl: speech.sourceUrl || '',
      speech: sectionRow(speech), section: rows.map(sectionRow), truncated: rows.length >= LIMITS.sectionRows, ...creditFor(body),
    });
  } catch (error) {
    return json({ error: 'Speech lookup failed', ...reportError(context.env, 'speeches-speech', error) }, 500);
  }
}
