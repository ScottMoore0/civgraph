/**
 * Text formatting shared by the record pages and every app: numbers, dates, lists, slugs.
 * Pure functions (numbers and dates read the interface language's locale, siteLocale); used by
 * packages/api/src/pages/browse-page.js, packages/ui/src/templates/records/, the map app and the served pages
 * (through /pkg/core/src/format.js). The one place a locale is named (docs/ARCHITECTURE-RULES.md R10).
 */

/**
 * The slug rule of Browse (site/browse/, which imports this through /pkg/) and scripts/build/build-browse-indexes.mjs.
 * @param {unknown} value
 * @returns {string}
 */
export function slugify(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'entry';
}

/**
 * Text folded for search, on both sides (the stored search columns and the query): accents
 * dropped ("Micheal" finds "Micheál"), lower case, and the curly apostrophes and the backtick read
 * as the straight one, so "O'Neill" finds "O’Neill" and the other way round (phone keyboards type
 * ’). "Bye-election" and "by-election" are one word here, as the site writes both by body
 * (bye-election.mjs). Words, spaces and other punctuation are kept as they are.
 * @param {unknown} value
 * @returns {string}
 */
export function foldSearchText(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[‘’`]/g, "'")
    .toLowerCase()
    .replace(/\bbye(?=[- ]election)/g, 'by');
}

/**
 * The commonest short words, left out of the search index and of a search's words: every title
 * has them, so they find nothing a reader wants and would make the index much larger.
 */
export const SEARCH_STOP_WORDS = Object.freeze(new Set(['a', 'an', 'and', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to']));

/**
 * The words of a text as the Browse search index holds them (browse_search_terms, built by
 * packages/loader/src/ingest-browse-lists.mjs) and as /_api/find looks them up: folded
 * (foldSearchText: no accents, lower case), split on anything not a letter or digit, without the
 * stop words and single letters, each once, at most 40 characters. A word with an apostrophe is
 * held whole as well ("O'Neill" gives "neill" and "oneill"), so either spelling finds it.
 * @param {unknown} value
 * @returns {string[]}
 */
export function searchTerms(value) {
  const folded = foldSearchText(value);
  /** @type {Set<string>} */
  const out = new Set();
  for (const raw of folded.split(/\s+/)) {
    const joined = raw.replace(/[^a-z0-9]+/g, '');
    const parts = raw.split(/[^a-z0-9]+/).filter(Boolean);
    for (const word of parts.length > 1 ? [...parts, joined] : parts) {
      if (word.length < 2 && !/^\d$/.test(word)) continue;
      if (SEARCH_STOP_WORDS.has(word)) continue;
      out.add(word.slice(0, 40));
    }
  }
  return [...out];
}

/**
 * A place's name as a key that does not depend on word order or punctuation: "West Belfast" and
 * "Belfast West", "Fermanagh & South Tyrone" and "Fermanagh and South Tyrone" are one key. The
 * register of interests names constituencies one way and the election results the other, so a
 * member was left unlinked to their person record (Browse review C8).
 * @param {unknown} value
 * @returns {string}
 */
export function placeNameKey(value) {
  return foldSearchText(value)
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .sort()
    .join(' ');
}

/**
 * A person record's slug, which the Browse build gives each person (scripts/build/
 * build-browse-indexes.mjs): a URL a reader can recognise that still resolves uniquely. The name
 * alone is not enough, because the registry keeps distinct people who share a name apart, so the
 * readable part carries the name and the registry id keeps it unique: "naomi-long-51102". A
 * candidacy no registry id was found for has the id "name:<slug>", one per name by construction,
 * so its name alone is unique and no suffix is added.
 * @param {unknown} personId
 * @param {unknown} name
 * @returns {string}
 */
export function personSlug(personId, name) {
  const id = String(personId || '');
  const readable = slugify(name);
  if (id.startsWith('name:')) return readable || slugify(id);
  return readable ? `${readable}-${slugify(id)}` : slugify(id);
}

/**
 * What a link to a person's page names: the person's own slug where the row carries it (a
 * candidacy's personSlug, read from person_cards), which the page answers directly; else, given
 * a name, the slug the name and id make (personSlug: right unless the candidacy spells the
 * name differently from the record, when the page still finds the person by the id and answers
 * a 301); else the id (always a 301 to the slug). The in-app Browse links give no name: its API
 * finds a record by slug or id, not by a misspelt slug. '' for a row with no person.
 * @param {{ personSlug?: unknown, personId?: unknown, name?: unknown }} person
 * @returns {string}
 */
export function personRecordKey({ personSlug: slug, personId, name } = {}) {
  if (slug) return String(slug);
  if (personId === null || personId === undefined || personId === '') return '';
  return name ? personSlug(personId, name) : String(personId);
}

/**
 * The address of a person's page, /browse/persons/<slug> (personRecordKey), or null for a row
 * with no person.
 * @param {{ personSlug?: unknown, personId?: unknown, name?: unknown }} person
 * @returns {string | null}
 */
export function personRecordPath(person) {
  const key = personRecordKey(person);
  return key ? `/browse/persons/${encodeURIComponent(key)}` : null;
}

/**
 * The source language's locale: what the site is written in, and what the formatter writes unless
 * another interface language is on. It is the source locale of the languages registry
 * (data/registries/languages.json; tests/unit/i18n-languages.test.mjs keeps the two equal), and
 * the one locale named in code (R10, check C10).
 */
const SOURCE_LOCALE = 'en-GB';

/**
 * The locale numbers and dates are written in: the interface language's, when the language
 * runtime (site/assets/i18n/i18n.js, preview only) is on and has loaded (`civgraphI18n.locale`,
 * from the languages registry), else the source's. English pages, the server and every page
 * without the runtime write en-GB. A language whose locale differs (Irish, ga-IE) gets its own
 * dates; the runtime remembers their English, so switching back restores it. A browser without
 * the language's locale data (many builds have no Irish) writes the source's, as before, and the
 * runtime translates the months from the language file.
 * @returns {string}
 */
export function siteLocale() {
  const i18n = /** @type {{ civgraphI18n?: { locale?: unknown } }} */ (globalThis).civgraphI18n;
  const locale = i18n ? i18n.locale : undefined;
  return typeof locale === 'string' && locale && hasLocaleData(locale) ? locale : SOURCE_LOCALE;
}

/** @type {Map<string, boolean>} whether this engine has Intl data for a locale, asked once */
const localeData = new Map();

/**
 * Whether Intl formats numbers and dates in `locale` itself rather than falling back to another.
 * @param {string} locale
 * @returns {boolean}
 */
function hasLocaleData(locale) {
  let known = localeData.get(locale);
  if (known === undefined) {
    try {
      known = Intl.NumberFormat.supportedLocalesOf([locale]).length > 0 && Intl.DateTimeFormat.supportedLocalesOf([locale]).length > 0;
    } catch {
      known = false; // not a well-formed tag
    }
    localeData.set(locale, known);
  }
  return known;
}

/** @type {Map<string, Intl.NumberFormat>} one formatter per locale and set of options, made once */
const numberFormats = new Map();

/**
 * A number as the site writes it: siteNumber(1234) "1,234", siteNumber(0.5, { style:
 * 'percent' }) "50%". The same as `value.toLocaleString(siteLocale(), options)` for a number.
 * @param {number | bigint} value
 * @param {Intl.NumberFormatOptions} [options]
 * @returns {string}
 */
export function siteNumber(value, options) {
  const locale = siteLocale();
  const key = `${locale} ${options ? JSON.stringify(options) : ''}`;
  let format = numberFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, options);
    numberFormats.set(key, format);
  }
  return format.format(value);
}

/**
 * A date as the site writes it with Intl: the same as `date.toLocaleDateString(siteLocale(),
 * options)` when options name the parts to show. For "01 Apr 1969" from a date string,
 * use formatDisplayDate (./date-format.mjs).
 * @param {Date | number} date
 * @param {Intl.DateTimeFormatOptions} [options]
 * @returns {string}
 */
export function siteDate(date, options) {
  // As toLocaleDateString: an invalid date reads "Invalid Date" (Intl would throw).
  if (Number.isNaN(Number(date))) return 'Invalid Date';
  const format = new Intl.DateTimeFormat(siteLocale(), options);
  // Every short month has three letters (owner, 28 Nov 2026): British English Intl writes
  // September "Sept", where the site's dates elsewhere (date-format.mjs) say "Sep".
  if (options?.month !== 'short') return format.format(date);
  return format.formatToParts(date).map((part) => (part.type === 'month' && part.value === 'Sept' ? 'Sep' : part.value)).join('');
}

/** "1,234" (the site's grouping), or '' for null, '' and anything not a finite number. */
export const numberText = (/** @type {string | number | null | undefined} */ value) => {
  const number = Number(value);
  return value !== null && value !== '' && Number.isFinite(number) ? siteNumber(number) : '';
};

/** A file's size, "115 MB", "4.2 MB" below ten or "0.1 MB" for anything smaller, or '' when it has none. */
export const megabytesText = (/** @type {string | number | null | undefined} */ bytes) => {
  const mb = Number(bytes) / 1e6;
  if (!Number.isFinite(mb) || mb <= 0) return '';
  return `${siteNumber(mb >= 10 ? Math.round(mb) : Math.max(0.1, Math.round(mb * 10) / 10))} MB`;
};

/** The English month names, January to December: the formatter's own table. */
export const MONTH_NAMES = Object.freeze(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']);
const MONTHS = MONTH_NAMES;

/**
 * "29 November 2024"; a year or year-month is shown as far as it goes.
 * @param {string | number | null | undefined} value  an ISO date, year-month or year
 * @returns {string}
 */
export function dateText(value) {
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/.exec(String(value || ''));
  if (!match) return String(value || '');
  const [, year, month, day] = match;
  if (!month) return /** @type {string} the year group always matches */ (year);
  const monthName = MONTHS[Number(month) - 1] || month;
  return day ? `${Number(day)} ${monthName} ${year}` : `${monthName} ${year}`;
}

/**
 * A date as shown, with "c." before it where its source gives it as approximate only (a reference
 * work's `approx`, data/elections/persons/reference-dates.json): "c. 1962". Where the sources
 * leave a span of years, `to` is its last year: "c. 1970–73" (the century kept when it differs:
 * "c. 1898–1902"). The patterns "c. {year}" and "c. {year}–{year2}" are keyed in
 * data/i18n/strings/patterns.txt.
 * @param {string} text  the date as already formatted
 * @param {unknown} [approx]
 * @param {unknown} [to]  the span's last year (a reference work's approx year)
 * @returns {string}
 */
export function circaText(text, approx, to) {
  if (!approx || !text) return String(text || '');
  const end = String(to ?? '');
  if (/^\d{4}$/.test(text) && /^\d{4}$/.test(end) && end > text) {
    return `c. ${text}–${end.slice(0, 2) === text.slice(0, 2) ? end.slice(2) : end}`;
  }
  return `c. ${text}`;
}

/**
 * "a, b, c and 2 more", de-duplicated.
 * @param {readonly (string | null | undefined)[] | null | undefined} values
 * @param {number} [max]
 * @returns {string}
 */
export function listText(values, max = 4) {
  const items = [...new Set((values || []).filter(Boolean))];
  if (!items.length) return '';
  const shown = items.slice(0, max);
  const more = items.length - shown.length;
  return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(', ');
}

/**
 * A count with its noun, singular for one: "1 constituency", "43 constituencies". The digits are
 * written plainly, as stored texts (election subtitles) are; the interface translates the phrase
 * by its "{n} ..." pattern.
 * @param {number} n
 * @param {string} one   the singular noun
 * @param {string} [many]  the plural noun (default: one + "s")
 * @returns {string}
 */
export function countNoun(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * "1983-2016", "1983", or "".
 * @param {string | number | null | undefined} first
 * @param {string | number | null | undefined} last
 * @returns {string}
 */
export function yearSpan(first, last) {
  if (!first && !last) return '';
  if (!first || !last || first === last) return String(first || last);
  return `${first}–${last}`;
}

/** "71.1%" for a share already in percent. */
export const percentText = (/** @type {string | number | null | undefined} */ value, digits = 1) => {
  const number = Number(value);
  return value !== null && value !== '' && Number.isFinite(number) ? `${number.toFixed(digits)}%` : '';
};

/**
 * Only http(s) and site-relative URLs reach an href; anything else (javascript:, data:) is dropped.
 * @param {unknown} value
 * @returns {string}
 */
export function safeUrl(value) {
  const url = String(value || '').trim();
  if (/^https?:\/\//i.test(url) || (url.startsWith('/') && !url.startsWith('//'))) return url;
  return '';
}

/**
 * The words a person page shows for a stored gender (person records hold M or F, as the official
 * results code them, or a source's own value such as "non-binary"): "Female", "Male", or the value.
 * @param {unknown} gender
 * @returns {string}
 */
export function genderLabel(gender) {
  const g = String(gender || '');
  if (g === 'F') return 'Female';
  if (g === 'M') return 'Male';
  return g ? g.charAt(0).toUpperCase() + g.slice(1) : '';
}

/**
 * A text cut around the part of it that is a link: before, the part, after. The whole text comes first, and the rest
 * is empty, where it does not hold the part.
 * @param {string} text @param {string | null | undefined} part
 * @returns {[string, string, string]}
 */
export function aroundLink(text, part) {
  const at = part ? text.indexOf(part) : -1;
  return at < 0 || !part ? [text, '', ''] : [text.slice(0, at), part, text.slice(at + part.length)];
}
