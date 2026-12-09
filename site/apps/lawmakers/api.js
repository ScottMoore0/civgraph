/**
 * The Lawmakers app's one door to its data (architecture rule R4). Every answer's type is generated
 * from the v1 contracts (packages/api/src/v1/contracts/v1.js -> packages/types/generated/api-v1.d.ts).
 *
 *   speeches   /_api/speeches/{meta,search,speech}   the speech search (one database per chamber)
 *   divisions  /_api/votes?view=list                 a chamber's divisions, newest first
 *   terms      /_api/votes?view=terms                the chamber's terms from the legislature terms registry
 *   members    /_api/persons?body=&elected=yes       the People list, narrowed to the chamber
 *   elections  /_api/elections?body=                 a body's elections (its terms are between general elections)
 *   word counts  the static shards on data.civgraph.net (config.js WORDS.data) and words-parties.json
 *
 * @typedef {import('../../../packages/types/index.js').ApiV1.SpeechesSearchResultsAnswer} SearchAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.SpeechesSpeechSpeechAnswer} SpeechAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.SpeechesMetaMetaAnswer} MetaAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.VotesListAnswer} DivisionsAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.VotesTermsAnswer} TermsAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.PersonsListAnswer} MembersAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsIndexOfBodyAnswer} ElectionsAnswer
 */
import { API, PAGE, WORDS } from './config.js';

/**
 * GET a JSON answer; an HTTP error rejects with the answer's `error` text, and its status.
 * @param {string} url
 * @param {AbortSignal} [signal]
 * @returns {Promise<unknown>}
 */
async function getJson(url, signal) {
  const response = await fetch(url, signal ? { signal } : {});
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = body && typeof body === 'object' && 'error' in body ? String(body.error) : `HTTP ${response.status}`;
    throw Object.assign(new Error(message), { status: response.status });
  }
  return body;
}

/**
 * The search API's address for a page of results. The API's filter for the speeches' language is
 * `lang` (v1 contract, unchanged): the page's own address calls it ?speech= (route.js), because
 * there ?lang= is the interface language; the API has no interface language, so it keeps its name.
 * @param {string} body @param {import('./route.js').SearchState} s @param {number} offset
 */
export function searchUrl(body, s, offset) {
  const p = new URLSearchParams();
  if (s.q) p.set('q', s.q);
  if (s.speaker) p.set('speaker', s.speaker);
  if (s.party) p.set('party', s.party);
  if (s.speech) p.set('lang', s.speech);
  if (s.from) p.set('from', s.from);
  if (s.to) p.set('to', s.to);
  if (s.sort !== 'newest') p.set('sort', s.sort);
  const q = p.toString();
  return `${API.speechSearch}?body=${encodeURIComponent(body)}${q ? `&${q}` : ''}&limit=${PAGE.speeches}&offset=${offset}`;
}

/** @param {string} body @param {import('./route.js').SearchState} s @param {number} offset @param {AbortSignal} [signal] */
export const searchSpeeches = async (body, s, offset, signal) => /** @type {SearchAnswer} */ (await getJson(searchUrl(body, s, offset), signal));

/** @param {string} body @param {string} id @param {AbortSignal} [signal] */
export const speech = async (body, id, signal) => /** @type {SpeechAnswer} */ (
  await getJson(`${API.speech}?body=${encodeURIComponent(body)}&id=${encodeURIComponent(id)}`, signal));

/** @param {string} body @param {AbortSignal} [signal] */
export const speechMeta = async (body, signal) => /** @type {MetaAnswer} */ (await getJson(`${API.speechMeta}?body=${encodeURIComponent(body)}`, signal));

/** @param {string} body @param {string} year @param {number} offset @param {AbortSignal} [signal] */
export const divisions = async (body, year, offset, signal) => /** @type {DivisionsAnswer} */ (await getJson(
  `${API.votes}?view=list&body=${encodeURIComponent(body)}${year ? `&year=${year}` : ''}&limit=${PAGE.divisions}&offset=${offset}`, signal));

/** @param {string} bodyName the People list's body @param {number} offset @param {AbortSignal} [signal] */
export const members = async (bodyName, offset, signal) => /** @type {MembersAnswer} */ (await getJson(
  `${API.persons}?body=${encodeURIComponent(bodyName)}&elected=yes&sort=lastYear&limit=${PAGE.members}&offset=${offset}`, signal));

/**
 * The chamber's terms from the registry, or null where it holds none for the chamber (a 404).
 * @param {string} body @param {AbortSignal} [signal]
 * @returns {Promise<TermsAnswer | null>}
 */
export async function terms(body, signal) {
  try {
    return /** @type {TermsAnswer} */ (await getJson(`${API.votes}?view=terms&body=${encodeURIComponent(body)}`, signal));
  } catch (error) {
    if (/** @type {{ status?: number }} */ (error).status === 404) return null;
    throw error;
  }
}

/** @param {string} bodySlug @param {AbortSignal} [signal] */
export const elections = async (bodySlug, signal) => /** @type {ElectionsAnswer} */ (await getJson(`${API.elections}?body=${encodeURIComponent(bodySlug)}`, signal));

/* ============================== word counts ============================== */

/** Each shard read, by its URL, kept for the page's life (a failed read is forgotten, to be tried again). @type {Map<string, Promise<ReturnType<JSON['parse']>>>} */
const wordsFiles = new Map();

/**
 * A word-count shard (gzip JSON or JSON). R2 serves the .gz files either as stored bytes
 * (decompressed here) or with Content-Encoding: gzip (already decompressed by the browser); both
 * are handled.
 * @param {string} url
 * @param {{ missingOk?: boolean }} [opts] missingOk: a 404 answers null
 * @returns {Promise<ReturnType<JSON['parse']>>} the parsed file; the caller says which shard it is
 */
export function wordsFile(url, opts) {
  const held = wordsFiles.get(url);
  if (held) return held;
  const p = fetch(url).then(async (r) => {
    if (r.status === 404 && opts?.missingOk) return null;
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${url.slice(url.lastIndexOf(WORDS.data) + WORDS.data.length)}`);
    const buf = await r.arrayBuffer();
    const b = new Uint8Array(buf);
    if (b.length > 1 && b[0] === 0x1f && b[1] === 0x8b) {
      if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot read compressed files.');
      return JSON.parse(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
    }
    return JSON.parse(new TextDecoder().decode(b));
  });
  wordsFiles.set(url, p);
  p.catch(() => wordsFiles.delete(url));
  return p;
}

/**
 * The counts' party labels folded to Civgraph's party records (label -> [slug, name]); {} if the
 * file cannot be read, so the labels show as they are.
 * @returns {Promise<Record<string, [string, string]>>}
 */
export const wordsParties = () => fetch(WORDS.parties).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
