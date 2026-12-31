// @ts-check
/**
 * What Civgraph's working notes leave in the data, and how it is taken out before the data is public:
 * the records loader (packages/loader/src/db.mjs) passes every text through publicText, so the
 * database, the pages and the API made from it, and the records download hold none of it, and
 * check:internal-notes refuses a database that does. Two kinds:
 *
 *   1. fields that are notes for the owner only (INTERNAL_FIELDS), or only a path on a computer or a job's name: the field goes;
 *   2. words inside a public note: the name of a job ("w41-council-parties"), who agreed to a change
 *      ("owner decision of 5 Dec 2026"), a path on a computer, "Civgraph-internal evidence", where a
 *      photograph of the source lies among our own ('Keep note "...", photo 3'). Only those words go; the
 *      facts, dates and sources of the note stay as written.
 *
 * "The owner's photographs" of a printed register says what a figure was read from, so it stays.
 * Pure, no imports. Unit test internal-notes.test.mjs.
 */

/** Fields that are notes for the owner only, never published (owner, 29 Nov 2026). */
export const INTERNAL_FIELDS = Object.freeze(['licenceReview', 'hiddenReason', 'noteInFull']);

const DATE = String.raw`(?:\d{1,2} [A-Z][a-z]+ \d{4}|\d{4}-\d{2}-\d{2})`;
const JOB = String.raw`\b(?:w\d{2}-[a-z][\w-]*|research-[A-Za-z]+\d?(?:-[a-z])?(?: [A-Z]{2}-[A-Z0-9]+)?(?=,))`;
const OWNER = String.raw`\b[Oo]wner(?:['’]s)?[ -](?:decision|decided|ruling|approv|instruction|rule\b|review|permission)|[(;] ?owner, (?:\d|D\d)|\brepository owner\b|\b(?:is for|until|approved by) the owner\b(?!['’]s photo)`;
// Any drive letter (not the end of "https:/"), or a user's folder; a publisher's own paths too (OPW, NIEA).
const PATH = String.raw`(?:(?<![A-Za-z0-9%])[A-Za-z]:(?:\\{1,2}|/(?!/))[A-Za-z]|(?<![\w./:-])/(?:home|Users)/[\w.])`;

/** The place of a photograph among our own: a citation gives the volume, its reference and the page or date (29 Dec 2026). */
const PHOTO = String.raw`\bKeep notes? \\{0,3}"|\b[Pp]hotos? #?\d|\b[Pp]hoto numbers\b|\bphotographs of \d{1,2} [A-Z][a-z]+ \d{4}, frames? \d`;

/** A value that is only a path on a computer: its field, or its place in a list, goes. */
const LOCAL_PATH = new RegExp(`^${PATH}`);

/**
 * Whether a value is only a path on a computer. The map's own lists of a feature's fields leave
 * such a value out (feature-property-rows.mjs): the tiles hold what the publisher's file held.
 * @param {unknown} value
 */
export const isLocalPath = (value) => typeof value === 'string' && LOCAL_PATH.test(value.trim());

/** Anything that is a working note: what publicNote takes out, and what must not be in public data. */
export const INTERNAL_NOTE = new RegExp(`${JOB}|${OWNER}|${PATH}|${PHOTO}|\\bapply\\.py\\b|Civgraph-internal`);

/** A value that is only a job's name ("batch": "w64-papers"): its field goes. */
const JOB_NAME = /^w\d{2}-[a-z][\w-]*$/;
/** @param {unknown} value */
const onlyInternal = (value) => isLocalPath(value) || (typeof value === 'string' && JOB_NAME.test(value));

const ITEM = new RegExp(`${JOB}|\\bowner\\b(?!['’]s (?:PRONI )?photograph)|${PATH}|${PHOTO}|\\bphotographs of ${DATE},$|^frames? \\d`, 'i');

/**
 * What a bracket holds without its internal items: "19 Nov 2026, w19-tidy, the owner's decision 4 of
 * 19 Nov 2026: a division ..." is "19 Nov 2026: a division ...". The items are those before the
 * bracket's first colon, or all of them.
 * @param {string} inside
 */
function bracket(inside) {
  const colon = inside.search(/:(?= )/);
  const head = colon < 0 ? inside : inside.slice(0, colon);
  const rest = colon < 0 ? '' : inside.slice(colon + 1).trim();
  const kept = head.split(/(?<=[,;]) /).filter((item) => !ITEM.test(item)).join(' ').replace(/[,;]$/, '');
  return [kept, rest].filter(Boolean).join(': ');
}

/**
 * A public note without the working notes in it.
 * @param {string} text
 * @returns {string}
 */
export function publicNote(text) {
  if (!INTERNAL_NOTE.test(text)) return text;
  let out = text
    .replace(/ \| CONFLICT: Civgraph-internal evidence[^|]*(?= \||$)/g, '')
    .replace(new RegExp(`; (?:new party|label) added (?:by apply\\.py \\(owner decision ${DATE}\\)|on (?:the )?owner(?:['’]s)? approval(?:,| of) ${DATE}(?: \\([^()]*\\))?)`, 'g'), '')
    .replace(new RegExp(`; copy in ${PATH}[^)]*(?=\\))`, 'g'), '')
    .replace(new RegExp(` \\(${PATH}[^()]*\\)`, 'g'), '')
    .replace(new RegExp(`Civgraph party registry \\(supplied by repository owner,? ${DATE}\\)`, 'g'), 'Civgraph party registry')
    .replace(new RegExp(`\\bsupplied by repository owner,? (?=${DATE})`, 'g'), 'Civgraph, ')
    .replace(/@w\d{2}-[a-z][\w-]*/g, '')
    .replace(new RegExp(` the ${JOB} merge\\b`, 'g'), ' the merge')
    .replace(new RegExp(`; (?:(?:label|party) )?added on (?:the )?owner(?:['’]s)? (?:approval|instruction|decision)(?:,? (?:of )?${DATE})?`, 'g'), '')
    .replace(/; owner ruling that /g, '; ')
    .replace(/; [^;()]* supplied by repository owner$/, '')
    .replace(new RegExp(`, (?:owner approved|by the owner['’]s decision of) ${DATE}`, 'g'), '')
    .replace(new RegExp(`(?:: owner approval|; [^;|]* approved by the owner), ${DATE}`, 'g'), '')
    .replace(/; [^;|]* party added by apply\.py/g, '')
    .replace(new RegExp(` by ${JOB}(?: \\([^()]*\\))?`, 'g'), '')
    .replace(new RegExp(`(?:,|;)? ?(?:(?:filed|added) )?on the owner['’]s (?:decision|approval) of ${DATE}(?: \\("[^()]*"\\))?`, 'g'), '');
  // Brackets, the inner ones first.
  for (let before = ''; before !== out;) {
    before = out;
    out = out.replace(/ ?\(([^()]*)\)/g, (whole, /** @type {string} */ inside) => {
      if (!ITEM.test(inside) || !INTERNAL_NOTE.test(`(${inside})`)) return whole;
      const kept = bracket(inside);
      return kept === inside ? whole : kept ? ` (${kept})` : '';
    });
  }
  // Whole sentences: 'Owner approval of 15 Nov 2026 ("Proved ones").'
  return out
    .replace(new RegExp(`(^|[.;] )(?:The o|O|Added on o|Added on the o)wner(?:['’]s)? (?:approval|decision|instruction)(?: of)? ${DATE}(?: \\([^()]*\\)|, which [^.;]*)?(?:\\.(?: |$)|; (.))`, 'g'), (_, /** @type {string} */ before, /** @type {string | undefined} */ next) => before + (next || '').toUpperCase())
    .trim();
}

/**
 * A value as it may be published: internal fields gone, working notes taken out of its texts. The
 * same value (not a copy) when there is nothing to take out.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function publicValue(value) {
  if (typeof value === 'string') return /** @type {T} */ (publicNote(value));
  if (Array.isArray(value)) {
    const out = value.filter((v) => !onlyInternal(v)).map(publicValue);
    return out.length !== value.length || out.some((v, i) => v !== value[i]) ? /** @type {T} */ (out) : value;
  }
  if (!value || typeof value !== 'object') return value;
  let changed = false;
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [key, inner] of Object.entries(value)) {
    if (INTERNAL_FIELDS.includes(key) || onlyInternal(inner)) { changed = true; continue; }
    out[key] = publicValue(inner);
    if (out[key] !== inner) changed = true;
  }
  return changed ? /** @type {T} */ (out) : value;
}

/** Whether a stored text, JSON or not, may hold a working note: a quick test before any parsing. */
export const MAY_HOLD_NOTE = new RegExp(`${INTERNAL_NOTE.source}|"(?:${INTERNAL_FIELDS.join('|')})"`);

/**
 * A stored text as it may be published: JSON text is read, cleaned and written again as compact JSON.
 * @param {string} text
 */
export function publicText(text) {
  if (!MAY_HOLD_NOTE.test(text)) return text;
  if (!/^[[{]/.test(text)) return publicNote(text);
  // A file's indentation and last line break stay, so that a stored document is its file less the notes.
  const indent = /^[[{]\r?\n([ \t]+)/.exec(text)?.[1];
  try { return JSON.stringify(publicValue(JSON.parse(text)), null, indent) + (text.endsWith('\n') ? '\n' : ''); } catch { return text; }
}
