/**
 * What the reader is told when a map or an election did not load: each reason as a whole sentence,
 * so a language with another word order can translate it (data/i18n/strings/patterns.txt).
 */

/** @typedef {'mapData' | 'results' | 'map' | 'resultsOrMap'} MissingPart  what did not arrive */

/** Whether the browser says it has no network connection. */
const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/**
 * "2022 Assembly election could not be loaded: its results did not arrive."
 * @param {string} name     the map's or the election's title
 * @param {MissingPart} part  what did not arrive, said when the browser is online
 * @returns {string}
 */
export function loadFailureText(name, part) {
  if (offline()) return `${name} could not be loaded: you appear to be offline.`;
  switch (part) {
    case 'mapData': return `${name} could not be loaded: its map data did not arrive.`;
    case 'results': return `${name} could not be loaded: its results did not arrive.`;
    case 'map': return `${name} could not be loaded: its map did not arrive.`;
    default: return `${name} could not be loaded: its results or map did not arrive.`;
  }
}

/**
 * What the catalogue pane says when its list of maps did not arrive, after its retries
 * (catalogue/fetch-retry.mjs); a "Try again" button follows it.
 * @returns {string}
 */
export function catalogueLoadFailureText() {
  if (offline()) return 'The catalogue could not be loaded: you appear to be offline.';
  return 'The catalogue could not be loaded. Check the connection and try again.';
}
