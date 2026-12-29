/**
 * The dates two editions of the Northern Ireland Assembly's Register of Members' Interests print,
 * where the file's name or its introduction gives another. A date is as full as the edition prints
 * it: a month alone is YYYY-MM.
 *
 *   register_251107.pdf  sixth edition, "to be printed on 25th November 2009" (its name reads 2007)
 *   register_07.pdf      fifth edition, "July 2007"; the 15 October 2001 of its introduction is the
 *                        day the Assembly amended the Guide to the Rules
 *   register.htm         third edition, Members' Interests "as they stood at 26 November 2001", with
 *                        later amendments dated in the entries; it had no date here
 */
/** @type {Readonly<Record<string, string>>} */
const TITLE_PAGE_DATES = Object.freeze({
  'archive.niassembly.gov.uk/members/expenses/register_251107.pdf': '2009-11-25',
  'archive.niassembly.gov.uk/members/expenses/register_07.pdf': '2007-07',
  'archive.niassembly.gov.uk/members/expenses/register.htm': '2001-11-26'
});

/** @param {string | null | undefined} url @returns {string | null} */
export function titlePageDate(url) {
  return TITLE_PAGE_DATES[String(url || '').replace(/^https?:\/\//i, '').toLowerCase()] || null;
}

/**
 * The date each of the two editions was published under until 28 December 2026. A grouped record's
 * address is made from its member and date, so the old address is kept and leads to the record it became.
 * @type {Readonly<Record<string, string>>}
 */
const FORMER_DATES = Object.freeze({ '2009-11-25': '2007-11-25', '2007-07': '2001-10-15' });

/** @param {string | null | undefined} date @returns {string | null} */
export function formerRegisterDate(date) {
  return FORMER_DATES[String(date || '')] || null;
}

/**
 * Four names the web pages of 2010 and 2011 spell with an accent's code, and the spelling their
 * records were published under until 28 December 2026.
 * @type {Readonly<Record<string, string>>}
 */
const FORMER_NAMES = Object.freeze({
  'Caitríona Ruane': 'Caitr&Iacute;Ona Ruane',
  'Daithí McKay': 'Daith&Iacute; McKay',
  'Pól Callaghan': 'P&Oacute;L Callaghan',
  'Seán Neeson': 'Se&Aacute;N Neeson'
});

/** The only two members read of the edition of 26 November 2001, when it had no date here. */
const FORMERLY_UNDATED = new Set(['Norman J Boyd', 'William Hay']);

/**
 * The member and date an Assembly record was published under before, where either has changed.
 * @param {string} memberName @param {string} date
 * @returns {{ memberName: string, date: string }[]}
 */
export function formerRegisterRecords(memberName, date) {
  const former = [];
  const formerDate = formerRegisterDate(date);
  if (formerDate) former.push({ memberName, date: formerDate });
  if (date === '2001-11-26' && FORMERLY_UNDATED.has(memberName)) former.push({ memberName, date: 'undated' });
  const formerName = FORMER_NAMES[memberName];
  if (formerName && date >= '2010-01-12' && date <= '2011-03-24') former.push({ memberName: formerName, date });
  return former;
}
