/**
 * The dates two editions of the Northern Ireland Assembly's Register of Members' Interests print,
 * where the file's name or its introduction gives another. A date is as full as the edition prints
 * it: a month alone is YYYY-MM.
 *
 *   register_251107.pdf  sixth edition, "to be printed on 25th November 2009" (its name reads 2007)
 *   register_07.pdf      fifth edition, "July 2007"; the 15 October 2001 of its introduction is the
 *                        day the Assembly amended the Guide to the Rules
 */
/** @type {Readonly<Record<string, string>>} */
const TITLE_PAGE_DATES = Object.freeze({
  'archive.niassembly.gov.uk/members/expenses/register_251107.pdf': '2009-11-25',
  'archive.niassembly.gov.uk/members/expenses/register_07.pdf': '2007-07'
});

/** @param {string | null | undefined} url @returns {string | null} */
export function titlePageDate(url) {
  return TITLE_PAGE_DATES[String(url || '').replace(/^https?:\/\//i, '').toLowerCase()] || null;
}

/**
 * The date each of the two editions was published under until 28 December 2026. A grouped record's
 * address is made from its date, so the old address is kept and leads to the record it became.
 * @type {Readonly<Record<string, string>>}
 */
const FORMER_DATES = Object.freeze({ '2009-11-25': '2007-11-25', '2007-07': '2001-10-15' });

/** @param {string | null | undefined} date @returns {string | null} */
export function formerRegisterDate(date) {
  return FORMER_DATES[String(date || '')] || null;
}
