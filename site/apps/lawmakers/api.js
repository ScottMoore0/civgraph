/**
 * The Lawmakers app's one door to its data (architecture rule R4). Every answer's type is generated
 * from the v1 contracts (packages/api/src/v1/contracts/v1.js -> packages/types/generated/api-v1.d.ts).
 *
 *   speeches   /_api/speeches/{meta,search,speech}   the speech search (one database per chamber)
 *   divisions  /_api/votes?view=list                 a chamber's divisions, newest first
 *   members    /_api/persons?body=&elected=yes       the People list, narrowed to the chamber
 *   elections  /_api/elections?body=                 a body's elections (its terms are between general elections)
 *
 * @typedef {import('../../../packages/types/index.js').ApiV1.SpeechesSearchResultsAnswer} SearchAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.SpeechesSpeechSpeechAnswer} SpeechAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.SpeechesMetaMetaAnswer} MetaAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.VotesListAnswer} DivisionsAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.PersonsListAnswer} MembersAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsIndexOfBodyAnswer} ElectionsAnswer
 */
import { API, PAGE } from './config.js';
import { searchQuery } from './route.js';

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

/** The search API's address for a page of results. @param {string} body @param {import('./route.js').SearchState} s @param {number} offset */
export function searchUrl(body, s, offset) {
  const q = searchQuery(s);
  return `${API.speechSearch}?body=${encodeURIComponent(body)}${q ? `&${q.slice(1)}` : ''}&limit=${PAGE.speeches}&offset=${offset}`;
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

/** @param {string} bodySlug @param {AbortSignal} [signal] */
export const elections = async (bodySlug, signal) => /** @type {ElectionsAnswer} */ (await getJson(`${API.elections}?body=${encodeURIComponent(bodySlug)}`, signal));
