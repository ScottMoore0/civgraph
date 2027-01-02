// @ts-check
/**
 * Whether a text names a place on somebody's own computer: a drive letter (before a folder or the
 * word "drive"), an audit of a drive, a user's folder or a synced folder. No public record may
 * (owner, 25 Dec 2026). Web addresses, labels that end in a colon ("Atlas: ...") and a letter before
 * a line break are not places.
 */

/** @typedef {{ what: string, at: number, text: string }} LocalPlace */

/** Not preceded by a letter or digit ("https:/"), nor by the % of a format placeholder ("%s:/"). */
const DRIVE = '(?<![A-Za-z0-9%])[A-Za-z]:';

/** @type {[RegExp, string][]} */
const EVERYWHERE = [
  [new RegExp(`${DRIVE}\\s*drive\\b`, 'gi'), 'a drive'],
  [/(?<![A-Za-z0-9])(?:[A-Z] |[A-Za-z]-)drive\b/g, 'a drive'],
  [/\b(?:drive audit|staging review|(?:local|external|hard|usb) (?:drive|disk))s?\b/gi, 'a drive or its audit'],
  [/(?<![\w./:-])\/(?:[a-z]\/)?Users\/\w/g, 'a user folder'],
  [/\bOneDrive\b|\bMy Drive\b|\bcivgraph-(?:intake|sources|work)\b/g, 'a local folder'],
];
// JSON writes a backslash twice, so a letter, a colon and one backslash there is a line break or the like.
const IN_JSON = new RegExp(`${DRIVE}(?:\\\\\\\\|/(?!/))`, 'g');
const IN_TEXT = new RegExp(`${DRIVE}(?:\\\\|/(?!/))`, 'g');

/**
 * Single-pass superset prefilters: if none of these appear in a text, none of EVERYWHERE or
 * IN_JSON/IN_TEXT can match, avoiding six separate global regex scans over clean files.
 */
const QUICK_JSON = /[A-Za-z]:(?:\\\\|\/(?!\/))|drive|disk|staging review|\/Users\/|OneDrive|My Drive|civgraph-(?:intake|sources|work)/i;
const QUICK_TEXT = /[A-Za-z]:(?:\\|\/(?!\/))|drive|disk|staging review|\/Users\/|OneDrive|My Drive|civgraph-(?:intake|sources|work)/i;

/**
 * Fast prefilter check (safe on latin1-decoded UTF-8 buffers because every pattern is pure ASCII).
 * @param {string} text
 * @param {{ json?: boolean }} [how]
 */
export function mayNameLocalPlace(text, { json = false } = {}) {
  return (json ? QUICK_JSON : QUICK_TEXT).test(text);
}

/** A path that is nobody's own: the folder every Windows computer has. */
const NOT_OURS = [/^.:\\{1,2}Program Files/];

/**
 * The local places a text names.
 * @param {string} text
 * @param {{ json?: boolean }} [how]  json: the text is JSON source, not a value read from it
 * @returns {LocalPlace[]}
 */
export function localPlacesIn(text, { json = false } = {}) {
  if (!mayNameLocalPlace(text, { json })) return [];
  /** @type {LocalPlace[]} */
  const out = [];
  for (const [pattern, what] of [...EVERYWHERE, /** @type {[RegExp, string]} */ ([json ? IN_JSON : IN_TEXT, 'a drive path'])]) {
    for (const m of text.matchAll(pattern)) {
      if (NOT_OURS.some((own) => own.test(text.slice(m.index, m.index + 40)))) continue;
      out.push({ what, at: m.index, text: m[0] });
    }
  }
  return out;
}

/**
 * Whether a record (any value JSON can write) names a local place. Stricter than localPlacesIn: in a
 * catalogue record any backslash is a Windows path, and any /Users/ folder is somebody's.
 * @param {unknown} record
 */
export function namesLocalPlace(record) {
  const text = JSON.stringify(record) ?? '';
  return /\\\\|\/users\/\w/i.test(text) || localPlacesIn(text, { json: true }).length > 0;
}
