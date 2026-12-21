/**
 * The two spellings, by body (Phelim Birch, 21 Dec 2026; owner's approval the same day):
 * "bye-election" is the island's usual word, so the site's own words use it; "by-election" is kept
 * for the United Kingdom's and Northern Ireland's own cases. The records' kind stays "by-election",
 * which is an identifier. Pure: no fetch and no document, so Node and the browser both use it.
 */

/** The other bodies that hold them: the Oireachtas, and the Irish House of Commons before the Union. */
const BYE = /^(?:d[aá]il|seanad|irish[ -]house[ -]of[ -]commons)(?![a-z])/i;

/** The word for one body's own contests, by its name or its slug. @param {unknown} body @returns {'bye-election' | 'by-election'} */
export const byeElectionWord = (body) => (BYE.test(String(body ?? '')) ? 'bye-election' : 'by-election');

/** A body's title with that body's spelling: the sources mix the two. @param {string} title @param {unknown} body */
export const spellByeElection = (title, body) => title.replace(/\b([Bb])ye?-election/g, `$1${byeElectionWord(body).slice(1)}`);
