/**
 * PRONI Search's one API client (architecture rule R4): the /_api/proni addresses the app asks for,
 * moved from app.js on 16 Dec 2026 (w56-refactor, T3b), spelled as they were. The app keeps its own
 * handling of each answer; the answers' types are the v1 contracts' (ApiV1.Proni* in app.js).
 * tests/unit/browse-api-client.test.mjs holds every address.
 */

/** A page of a search. @param {URLSearchParams | string} query */
export const searchUrl = (query) => `/_api/proni/search?${query}`;
/** How many records a search finds. @param {URLSearchParams | string} query */
export const countUrl = (query) => `/_api/proni/count?${query}`;
/** How many records a letter has, level by level. @param {string} letter */
export const letterCountUrl = (letter) => `/_api/proni/count?letter=${encodeURIComponent(letter)}&breakdown=1`;
/** A search's results as a file. @param {URLSearchParams | string} query */
export const exportUrl = (query) => `/_api/proni/export?${query}`;
/** Every top-level record. */
export const ROOTS_URL = '/_api/proni/node';
/** One record, with its ancestors and children. @param {string} ref */
export const nodeUrl = (ref) => `/_api/proni/node?ref=${encodeURIComponent(ref)}`;
