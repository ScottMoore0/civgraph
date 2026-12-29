/**
 * How the Assembly's registers of interests are divided into members.
 *
 * Every edition heads a member's entries with the surname in capitals, the given names and the
 * constituency in brackets: "McCAUSLAND, Nelson (North Belfast)", "NÍ CHUILÍN Carál (North
 * Belfast)", "MORROW OF CLOGHER VALLEY, Lord (Fermanagh and South Tyrone)". Until 28 December 2026
 * a heading that was not recognised was passed over and its entries were filed under the member
 * before it. Now an edition that has a heading the reader does not take, or a member with one
 * category twice (the sign of a heading missed between them), stops the build.
 */

/** @typedef {{ surname: string, given: string, constituency: string, heading: string }} HeadingParts */

const CONSTITUENCY = /\(\s*((?:North|South|East|West|Mid|Upper|Lagan|Foyle|Newry|Strangford|Fermanagh)\b[^()]{0,45}?)\s*\)$/u;
/** A word printed in capitals: "ADAMS", "McCREA", "O'DOWD", "CHUILÍN". */
const CAPITALS = /(?:^|[\s'-])(?:M(?:a|A)?c)?\p{Lu}{2,}(?![\p{Ll}])/u;

/** @param {unknown} text */
const tidy = (text) => String(text ?? '').replace(/[‘’`]/gu, "'").replace(/\s+/gu, ' ').trim();

/**
 * A member's heading in its parts, or null where the text is not one.
 * @param {string} text
 * @param {{ inHeadingTag?: boolean }} [options]  inHeadingTag: the page marks the text as a heading, so a
 *   surname not in capitals is one too ("Robinson, Iris (Strangford)", 12 January 2010)
 * @returns {HeadingParts | null}
 */
export function memberHeadingParts(text, { inHeadingTag = false } = {}) {
  const heading = tidy(text).replace(/\s*\b(?:MLA|MP)\b\.?/gu, '').trim();
  if (heading.length > 130) return null;
  const place = CONSTITUENCY.exec(heading);
  if (!place) return null;
  const name = heading.slice(0, place.index).trim().replace(/,$/u, '').trim()
    // The name a member goes by, in brackets after the first: "KANE, Andrew (Gardiner)".
    .replace(/, [^,()]+ \((\p{L}+)\)$/u, ', $1');
  if (!name || /[\d.;:"()]/u.test(name.replace(/\b(?:Dr|Rev|Hon|Mr|Mrs|Ms|Jnr|St)\./gu, ''))) return null;
  const comma = name.indexOf(',');
  let surname = '';
  let given = '';
  if (comma > 0) {
    surname = name.slice(0, comma).trim();
    given = name.slice(comma + 1).trim();
  } else {
    // No comma: the surname is the run of words in capitals the heading opens with.
    const words = name.split(' ');
    let n = 0;
    while (n < words.length && (CAPITALS.test(/** @type {string} */ (words[n])) || /^(?:Ó|Ní|O|OF|DE)$/u.test(/** @type {string} */ (words[n])))) n += 1;
    surname = words.slice(0, n).join(' ');
    given = words.slice(n).join(' ');
  }
  if (!surname || !given || !(CAPITALS.test(surname) || (inHeadingTag && comma > 0))) return null;
  return { surname, given, constituency: /** @type {string} */ (place[1]).trim(), heading };
}

/**
 * Whether a text looks like a member's heading, read more loosely than memberHeadingParts: words in
 * capitals and a constituency in brackets, or a line that is only "SURNAME, Given".
 * @param {string} text
 */
export function resemblesHeading(text) {
  const value = tidy(text);
  if (value.length > 130) return false;
  const words = value.replace(/\(.*$/u, '').trim();
  if (CONSTITUENCY.test(value) && CAPITALS.test(words) && words.split(' ').length <= 9) return true;
  if (CONSTITUENCY.test(value) && /^\p{Lu}[\p{L}'-]+, \p{Lu}[\p{Ll}-]+$/u.test(words)) return true;
  return /^(?:M(?:a|A)?c)?\p{Lu}[\p{Lu}' -]{2,40}, \p{Lu}[\p{Ll}-]+(?: \p{Lu}\p{Ll}+){0,2}$/u.test(value);
}

/**
 * A heading broken over two lines ("... (Fermanagh and South" / "Tyrone)"), as one; else null.
 * @param {string} line @param {string | undefined} next
 */
export function joinedHeading(line, next) {
  if (!next || next.length > 60) return null;
  const open = /\([^)]*$/u.test(line) && /^[^()]*\)$/u.test(next);
  const alone = !line.includes('(') && /^\([^()]+\)$/u.test(next);
  if (!open && !alone) return null;
  const joined = `${line} ${next}`;
  return memberHeadingParts(joined) ? joined : null;
}

/**
 * Follows one edition through its headings and notes each place where one was not taken.
 * @param {string} edition  the edition's address
 * @param {string[]} problems  where the notes go; the build stops if there is any
 */
export function headingGuard(edition, problems) {
  let member = '';
  /** @type {Set<string>} */
  let categories = new Set();
  /** @type {string[]} */
  const members = [];
  /** @param {string} why */
  const note = (why) => { problems.push(`${edition}: ${why}`); };
  return {
    /** @param {string} heading */
    member(heading) {
      member = heading;
      categories = new Set();
      members.push(heading);
    },
    /** @param {string} category */
    category(category) {
      if (categories.has(category)) note(`"${category}" stands twice under "${member}"`);
      categories.add(category);
    },
    /** @param {string} text */
    text(text) {
      if (NUMBERED_CATEGORY.test(tidy(text))) note(`"${text}" is a category's heading and was not read, under "${member}"`);
      if (resemblesHeading(text)) note(`"${text}" looks like a member's heading and was not read, after "${member}"`);
    },
    members: () => members,
  };
}

/** A category's heading with its number, as every edition from 2007 prints it, alone or with an entry run on to it. */
const NUMBERED_CATEGORY = /^\d{1,2}[.)]\s*(?:Directorships|Employment and Earnings|Remunerated employment, office.*|Donations and other support|Elected\/Public Office|Electoral Support and Political Donations|Gifts, benefits and hospitality.*|Visits|Overseas visits|Overseas benefits and gifts|Shareholdings|Land and Property|Miscellaneous(?: Interests)?|Unremunerated interests|Family members who benefit from .*)(?![\p{L}])/iu;

const BLOCK = /^(?:h[1-6]|p|li|blockquote|td)$/u;

/**
 * A page's text in the blocks a reader sees, in order: one for each stretch between two block tags,
 * under the innermost block it stands in. A block inside another (a heading in a quotation) is its
 * own, so the first heading of each quotation is no longer lost. Text in no block has the tag ''.
 * @param {string} html
 * @returns {{ tag: string, html: string }[]}
 */
export function pageBlocks(html) {
  const cleaned = String(html || '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  /** @type {{ tag: string, html: string }[]} */
  const blocks = [];
  /** @type {string[]} */
  const open = [];
  let from = 0;
  const take = (/** @type {number} */ to) => {
    // Two line breaks together part a heading from its entry (O'Hagan, 2001).
    if (to > from) for (const part of cleaned.slice(from, to).split(/<br\s*\/?>\s*<br\s*\/?>/i)) blocks.push({ tag: open.at(-1) || '', html: part });
  };
  for (const match of cleaned.matchAll(/<(\/?)([a-z][a-z0-9]*)\b[^>]*>/gi)) {
    const name = /** @type {string} */ (match[2]).toLowerCase();
    if (!BLOCK.test(name)) continue;
    take(match.index);
    from = match.index + match[0].length;
    if (match[1]) {
      const at = open.lastIndexOf(name);
      if (at >= 0) open.length = at;
    } else {
      // A paragraph ends where the next block begins, closed or not.
      if (open.at(-1) === 'p') open.pop();
      open.push(name);
    }
  }
  take(cleaned.length);
  return blocks;
}
