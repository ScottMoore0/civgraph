/**
 * The Lawmakers app's speech search: the request logic its endpoints share (search, speech, meta),
 * pure, so the functions test speeches-api.test.mjs runs it without a database.
 *
 *   body   the chamber (one database each: SPEECH_DATABASES); the pilot holds the Seanad
 *   q      free text: words (all must occur), "a phrase", -exclude, OR between two words; a word
 *          ending in * matches as a prefix
 *   speaker  a speaker key (a Civgraph person id pNNN, else the official id, else name:<body>:<label>)
 *   party    a party label as the source records it at the date
 *   lang     en | ga
 *   from, to the years (inclusive)
 *   sort     newest (the default) | oldest | relevance (bm25 among the LIMITS.rankWindow most recent matches)
 *
 * The speaker, party and language filters are facet tokens in the full-text index (the build's
 * facets column: scripts/records/speeches/build-speeches-db.py), so a filter is part of the match.
 * facetHash is the JavaScript twin of the build's facet_hash.
 *
 * Rights (docs/source-ledger.md, parliaments; the publishers' licences): Dáil and Seanad debates
 * are reused under the Oireachtas (Open Data) PSI Licence, Commons and Lords Hansard under the
 * Open Parliament Licence v3.0, each with its attribution statement (CREDITS). The NI Assembly's
 * text before September 2012 and Stormont after 1945 are not open and are never indexed.
 */

/** The chambers with a speech database, and the binding that holds each (packages/config BINDINGS). */
export const SPEECH_DATABASES = Object.freeze({
  seanad: 'SPEECHES_SEANAD_DB',
  dail: 'SPEECHES_DAIL_DB',
  commons: 'SPEECHES_COMMONS_DB',
});
/** @typedef {keyof typeof SPEECH_DATABASES} SpeechBody */

/** Each publisher's attribution statement and licence, as its licence asks. */
export const CREDITS = Object.freeze({
  oireachtas: Object.freeze({
    credit: 'Contains Oireachtas information licensed under the Oireachtas (Open Data) PSI Licence. '
      + 'Source: Houses of the Oireachtas, Official Report of debates (data.oireachtas.ie).',
    licence: 'Oireachtas (Open Data) PSI Licence',
    licenceUrl: 'https://www.oireachtas.ie/en/open-data/license/',
  }),
  parliament: Object.freeze({
    credit: 'Contains Parliamentary information licensed under the Open Parliament Licence v3.0. Source: Hansard, UK Parliament.',
    licence: 'Open Parliament Licence v3.0',
    licenceUrl: 'https://www.parliament.uk/site-information/copyright-parliament/open-parliament-licence/',
  }),
});

/** @param {SpeechBody} body */
export const creditFor = (body) => (body === 'commons' ? CREDITS.parliament : CREDITS.oireachtas);

/**
 * page and maxPage: rows per page; countCap: the total is counted up to this; sectionRows: the most
 * speeches a debate section answers; rankWindow: relevance ranks the most recent matches, this many
 * (queries/speeches.js byRelevance); offsets stop at countCap; queryChars and terms cap what one search may ask of the
 * index (the characters read from q, and the words and phrases kept from them, exclusions included).
 */
export const LIMITS = Object.freeze({ page: 20, maxPage: 50, countCap: 10000, sectionRows: 400, queryChars: 300, terms: 12, rankWindow: 20000 });

/** @typedef {'relevance' | 'newest' | 'oldest'} SpeechSort */
/**
 * A search request.
 * @typedef {object} SpeechParams
 * @property {SpeechBody | null} body
 * @property {string} q
 * @property {string} speaker
 * @property {string} party
 * @property {'en' | 'ga' | ''} lang
 * @property {number | null} from
 * @property {number | null} to
 * @property {SpeechSort} sort
 * @property {number} limit
 * @property {number} offset
 */

/** @param {unknown} v @returns {SpeechBody | null} */
export const speechBody = (v) => (Object.hasOwn(SPEECH_DATABASES, String(v)) ? /** @type {SpeechBody} */ (String(v)) : null);

/** @param {string} v */
const year = (v) => {
  const n = parseInt(v, 10);
  return /^\d{4}$/.test(v) && n >= 1800 && n <= 2100 ? n : null;
};

/**
 * Read a search request, clamped to what the endpoint allows.
 * @param {URLSearchParams} params
 * @returns {SpeechParams}
 */
export function readParams(params) {
  const g = (/** @type {string} */ k) => (params.get(k) || '').trim();
  const sortRaw = g('sort');
  const langRaw = g('lang');
  return {
    body: speechBody(g('body')),
    q: g('q').slice(0, LIMITS.queryChars),
    speaker: g('speaker').slice(0, 200),
    party: g('party').slice(0, 120),
    lang: langRaw === 'en' || langRaw === 'ga' ? langRaw : '',
    from: year(g('from')),
    to: year(g('to')),
    sort: sortRaw === 'relevance' || sortRaw === 'oldest' ? sortRaw : 'newest',
    limit: Math.min(Math.max(parseInt(g('limit'), 10) || LIMITS.page, 1), LIMITS.maxPage),
    offset: Math.min(Math.max(parseInt(g('offset'), 10) || 0, 0), LIMITS.countCap),
  };
}

/**
 * FNV-1a (32-bit) of a string's UTF-8 bytes, in base 36: the tail of a facet token. The build's
 * facet_hash computes the same; the test holds both to fixed vectors.
 * @param {string} value
 */
export function facetHash(value) {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(String(value))) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

const cleanTerm = (/** @type {string} */ t) => t.replace(/["*^():{}+\-]/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * The FTS5 MATCH text, or null when the request asks for nothing (no words and no filter).
 * Words go to the text column, the filters to the facets column.
 * @param {Pick<SpeechParams, 'q' | 'speaker' | 'party' | 'lang'>} p
 * @returns {string | null}
 */
export function buildMatch({ q, speaker, party, lang }) {
  /** @type {string[]} */
  const parts = [];
  /** @type {string[]} */
  const negatives = [];
  const re = /(-)?"([^"]+)"|(-)?(\S+)/g;
  let m;
  let kept = 0;
  while ((m = re.exec(q || '')) !== null) {
    const neg = Boolean(m[1] || m[3]);
    const term = cleanTerm(m[2] ?? m[4] ?? '');
    if (!term) continue;
    if (m[4] !== 'OR' && ++kept > LIMITS.terms) break;
    // OR between two words is the FTS operator, kept as it is.
    if (!neg && m[4] === 'OR') { if (parts.length && parts[parts.length - 1] !== 'OR') parts.push('OR'); continue; }
    // a bare word written with a trailing * (of three letters or more) matches as a prefix
    const prefix = !neg && Boolean(m[4]?.endsWith('*')) && term.length >= 3 && !term.includes(' ');
    (neg ? negatives : parts).push(`text:"${term}"${prefix ? '*' : ''}`);
  }
  while (parts[parts.length - 1] === 'OR') parts.pop();
  /** @type {string[]} */
  const filters = [];
  if (speaker) filters.push(`facets:k${facetHash(speaker)}`);
  if (party) filters.push(`facets:p${facetHash(party)}`);
  if (lang) filters.push(`facets:l${lang}`);
  if (!parts.length && !filters.length) return null;
  // With no words, a negative alone cannot stand in FTS5: it needs something to subtract from.
  if (!parts.length && negatives.length) return null;
  /** @type {string[]} */
  const joined = [];
  for (const t of parts) {
    if (t !== 'OR' && joined.length && joined[joined.length - 1] !== 'OR') joined.push('AND');
    joined.push(t);
  }
  const words = joined.length ? `(${joined.join(' ')})` : '';
  const match = [words, ...filters].filter(Boolean).join(' AND ');
  return [match, ...negatives.map((n) => `NOT ${n}`)].join(' ');
}

/**
 * A speech id as the database holds it (seanad/2020-01-21/spk_4, or …#ga for its Irish half), or
 * null when the text is not one. A letter after the number (dail/1919-04-10/spk_22a) is an id the build gave a speech
 * the source left without one (build-speeches-db.py, fill_missing_ids).
 * @param {unknown} id
 */
export function speechId(id) {
  const s = String(id ?? '');
  return /^(seanad|dail|commons)\/\d{4}-\d{2}-\d{2}\/spk_\d{1,6}[a-z]?(#ga)?$/.test(s) ? s : null;
}

/**
 * The snippet FTS5 writes (snippet() with \u0002 and \u0003 around each match) as plain text and
 * the [start, end] offsets of its matches, so the page escapes the text and marks the matches.
 * @param {string | null | undefined} raw
 * @returns {{ text: string, marks: Array<[number, number]> }}
 */
export function parseSnippet(raw) {
  let text = '';
  /** @type {Array<[number, number]>} */
  const marks = [];
  let open = -1;
  for (const ch of String(raw ?? '')) {
    if (ch === '\u0002') { open = text.length; continue; }
    if (ch === '\u0003') { if (open >= 0 && text.length > open) marks.push([open, text.length]); open = -1; continue; }
    text += ch;
  }
  return { text, marks };
}

/** A Browse person page for a Civgraph person id (pNNN), or null. @param {string | null | undefined} personId */
export const personUrl = (personId) => {
  const m = /^p(\d+)$/.exec(String(personId ?? ''));
  return m ? `/browse/#/persons/${m[1]}` : null;
};

/** The speech's address in the Lawmakers app. @param {string} id */
export function speechPath(id) {
  const m = /^([a-z]+)\/(\d{4}-\d{2}-\d{2})\/(spk_\d+[a-z]?)(#ga)?$/.exec(id);
  return m ? `/lawmakers/${m[1]}/speeches/${m[2]}/${m[3]}${m[4] ? '-ga' : ''}` : null;
}
