/**
 * The word counts' address (Lawmakers, /lawmakers/words and /lawmakers/<chamber>/words): pure, and
 * tested in words-url-state.test.mjs (rule R8: one parse and serialise pair per view).
 *
 * The query is the one Words in parliament used at /apps/words/ until 9 Dec 2026, unchanged:
 * site/_redirects sends an old link here with its query (Pages keeps it), so it opens the same
 * chart. On a chamber's page the chamber is the default for the chambers shown (?b=) and for the
 * party lines and comparison (?pb=, ?cb=), so its own address needs neither.
 *
 * The view counts English and Irish speech apart. Its own parameter for that is ?speech=ga.
 * ?lang= is the site's interface language (site/assets/i18n/i18n.js) and means nothing else
 * here. Links written before 29 November 2026 carried the counts' language as ?lang=ga: the
 * page still reads that old form, and the address is then rewritten to ?speech=ga. The old form
 * is read only while the interface-language runtime is off: with it on, ?lang= is the
 * interface's (the runtime writes it), and without it ?lang= has no other meaning on this page.
 */
import { WORDS, WORDS_CHAMBERS } from './config.js';

/** The page's parameter for the counts' language. */
export const SPEECH_PARAM = 'speech';
/** The site's interface-language parameter, which old links of this page used for the counts. */
export const INTERFACE_PARAM = 'lang';

/** @typedef {'en' | 'ga'} SpeechLanguage the counts' language: English or Irish speech */

/**
 * @param {URLSearchParams} params the page's query
 * @param {boolean} interfaceRuntime whether the interface-language runtime is on this page
 * @returns {{ speech: SpeechLanguage, legacy: boolean }} the counts' language, and whether it came from the old ?lang= form
 */
export function readSpeech(params, interfaceRuntime) {
  const v = params.get(SPEECH_PARAM);
  if (v !== null) return { speech: v === 'ga' ? 'ga' : 'en', legacy: false };
  if (!interfaceRuntime && params.get(INTERFACE_PARAM) === 'ga') return { speech: 'ga', legacy: true };
  return { speech: 'en', legacy: false };
}

/**
 * The address parts for the counts' language and the interface language, in that order.
 * @param {string} speech the counts' language
 * @param {URLSearchParams} params the page's current query (the interface's ?lang= is kept from it)
 * @param {boolean} interfaceRuntime whether the interface-language runtime is on this page
 * @returns {string[]} `name=value` parts (English counts are the default and not written)
 */
export function speechParts(speech, params, interfaceRuntime) {
  /** @type {string[]} */
  const parts = [];
  if (speech === 'ga') parts.push(SPEECH_PARAM + '=ga');
  // Without the runtime, a ?lang= left in the address is an old link's: it is dropped.
  const ui = interfaceRuntime ? params.get(INTERFACE_PARAM) : null;
  if (ui) parts.push(INTERFACE_PARAM + '=' + encodeURIComponent(ui));
  return parts;
}

const CODES = WORDS_CHAMBERS.map((b) => b.code);
/** @param {string | null} c */
const isChamber = (c) => c !== null && CODES.includes(c);

/**
 * The view's state, as the address carries it.
 * @typedef {{ q: string[], b: string[], split: string, pb: string, lang: string, sm: number,
 *   from: number | null, to: number | null, t: number, sort: string, sb: string, cb: string }} WordsState
 */

/**
 * Words as the counts tokenised them: letters and digits, inner apostrophes kept, lower case.
 * @param {string} raw @returns {string[]}
 */
export function tokens(raw) {
  const s = String(raw || '').normalize('NFC').replace(/[‘’ʼ]/g, "'").toLowerCase();
  return s.match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) || [];
}

/**
 * The searched terms, each once, with its number of words.
 * @param {string} raw comma-separated terms @returns {Array<{ term: string, n: number }>}
 */
export function parseQuery(raw) {
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {Array<{ term: string, n: number }>} */
  const out = [];
  for (const part of String(raw || '').split(',')) {
    const t = tokens(part);
    if (!t.length) continue;
    const term = t.join(' ');
    if (seen.has(term)) continue;
    seen.add(term);
    out.push({ term, n: t.length });
  }
  return out;
}

/**
 * The state with nothing in the address: every chamber, or on a chamber's page that chamber.
 * @param {string | null} home the page's chamber code, or null for every chamber
 * @returns {WordsState}
 */
export function wordsDefaults(home) {
  const own = home !== null && isChamber(home) ? home : null;
  return { q: [], b: own ? [own] : [...CODES], split: 'none', pb: own || 'dail', lang: 'en', sm: 0, from: null, to: null, t: 0, sort: 'uses', sb: '', cb: own || 'dail' };
}

/**
 * Read the address.
 * @param {string} search location.search
 * @param {string | null} home the page's chamber code, or null
 * @param {boolean} interfaceRuntime whether the interface-language runtime is on (readSpeech)
 * @returns {WordsState}
 */
export function readWordsState(search, home, interfaceRuntime) {
  const p = new URLSearchParams(search);
  const s = wordsDefaults(home);
  const q = p.get('q'); if (q) s.q = parseQuery(q).map((x) => x.term);
  const bs = p.get('b'); if (bs) { const b = bs.split(',').filter(isChamber); if (b.length) s.b = b; }
  const split = p.get('split'); if (split === 'none' || split === 'body' || split === 'party') s.split = split;
  const pb = p.get('pb'); if (isChamber(pb)) s.pb = /** @type {string} */ (pb);
  const cb = p.get('cb'); s.cb = isChamber(cb) ? /** @type {string} */ (cb) : s.pb;
  s.lang = readSpeech(p, interfaceRuntime).speech;
  const sm = Number(p.get('sm')); if ([1, 2, 3, 5].includes(sm)) s.sm = sm;
  const f = Number(p.get('from')); if (f >= 1800 && f <= 2100) s.from = f;
  const t = Number(p.get('to')); if (t >= 1800 && t <= 2100) s.to = t;
  const ti = Number(p.get('t')); if (ti > 0 && ti < WORDS.maxTerms) s.t = ti;
  if (p.get('sort') === 'rate') s.sort = 'rate';
  const sb = p.get('sb'); if (isChamber(sb)) s.sb = /** @type {string} */ (sb);
  return s;
}

/** @param {string} v */
const enc = (v) => encodeURIComponent(v).replace(/%2C/g, ',').replace(/%20/g, '+');

/**
 * The query string of a state ('' or '?…'), defaults left out.
 * @param {WordsState} s
 * @param {string | null} home the page's chamber code, or null
 * @param {string} search the current query (its ?data= and, with the runtime on, its ?lang= are kept)
 * @param {boolean} interfaceRuntime
 */
export function wordsQuery(s, home, search, interfaceRuntime) {
  const d = wordsDefaults(home);
  /** @type {string[]} */
  const parts = [];
  const now = new URLSearchParams(search);
  const keep = now.get('data');
  if (s.q.length) parts.push('q=' + enc(s.q.join(',')));
  if (s.b.join(',') !== d.b.join(',')) parts.push('b=' + s.b.join(','));
  if (s.split !== 'none') parts.push('split=' + s.split);
  if (s.split === 'party' && s.pb !== d.pb) parts.push('pb=' + s.pb);
  if (s.cb !== d.cb) parts.push('cb=' + s.cb);
  parts.push(...speechParts(s.lang, now, interfaceRuntime));
  if (s.sm) parts.push('sm=' + s.sm);
  if (s.from) parts.push('from=' + s.from);
  if (s.to) parts.push('to=' + s.to);
  if (s.t) parts.push('t=' + s.t);
  if (s.sort !== 'uses') parts.push('sort=' + s.sort);
  if (s.sb) parts.push('sb=' + s.sb);
  if (keep) parts.push('data=' + encodeURIComponent(keep));
  return parts.length ? '?' + parts.join('&') : '';
}

/**
 * Where the shards are read from: data.civgraph.net, or the copy ?data=<origin> names.
 * @param {string} search location.search @param {string} dataOrigin SITE.dataOrigin
 */
export function wordsDataRoot(search, dataOrigin) {
  const m = /[?&]data=([^&#]+)/.exec(search);
  return (m ? decodeURIComponent(/** @type {string} */ (m[1])).replace(/\/?$/, '/') : dataOrigin + '/') + WORDS.data;
}
