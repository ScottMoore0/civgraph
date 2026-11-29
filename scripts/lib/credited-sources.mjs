/**
 * The results compilations Civgraph uses with credit to their compiler (owner, 29 Nov 2026: ARK
 * Northern Ireland Elections and ElectionsIreland.org), and the credit a contest's citation of
 * one carries. The list is the public source ledger's entries with rights 'used-with-credit'
 * (data/database/source-ledger.json), so the Licence page, the Elections widget and the contest
 * pages name the same compiler in the same words.
 *
 * A citation of such a host that came without a publisher (the address recorded at import, a
 * Wikipedia citation that gave only the site's address as its publisher) is given the compiler's
 * name as its publisher, the compilation's name as its title where it had none, and the kind
 * "results-compilation" where it had none. A citation that names its own publisher keeps it.
 * Pure: unit test credited-sources.test.mjs.
 */

/**
 * One credited compilation.
 * @typedef {{ id: string, name: string, publisher: string, hosts: string[] }} Credit
 */
/**
 * A citation, the fields read and set.
 * @typedef {{ title?: string | null | undefined, publisher?: string | null | undefined, url?: string | null, host?: string | null, kind?: string | null }} CitationIn
 */

/** @param {unknown} h */
const normHost = (h) => String(h || '').toLowerCase().replace(/^www\./, '');

/**
 * The credited compilations of a parsed ledger.
 * @param {{ sources?: Array<{ id: string, name: string, publisher: string, rights: string, match?: { hosts?: string[] } }> }} ledger
 * @returns {Credit[]}
 */
export function creditsFromLedger(ledger) {
  return (ledger.sources ?? []).filter((s) => s.rights === 'used-with-credit' && (s.match?.hosts ?? []).length)
    .map((s) => ({ id: s.id, name: s.name, publisher: s.publisher, hosts: (s.match?.hosts ?? []).map(normHost) }));
}

/**
 * The credited compilation a citation is of, or null.
 * @param {CitationIn} src
 * @param {Credit[]} credits
 * @returns {Credit | null}
 */
export function creditOf(src, credits) {
  let host = normHost(src.host);
  if (!host && src.url) { try { host = normHost(new URL(String(src.url)).hostname); } catch { host = ''; } }
  if (!host) return null;
  return credits.find((c) => c.hosts.some((h) => host === h || host.endsWith(`.${h}`))) ?? null;
}

/**
 * A citation with its compiler credited (a new object; the input is not changed).
 * @template {CitationIn} T
 * @param {T} src
 * @param {Credit[]} credits
 * @returns {T}
 */
export function withCredit(src, credits) {
  const credit = creditOf(src, credits);
  if (!credit) return src;
  const publisher = String(src.publisher ?? '').trim();
  // A publisher that is only the site's address is no credit.
  const bare = !publisher || /^(https?:\/\/)?(www\.)?[a-z0-9.-]+\.[a-z]{2,}\/?$/i.test(publisher);
  return {
    ...src,
    title: src.title || credit.name,
    publisher: bare ? credit.publisher : publisher,
    kind: src.kind || 'results-compilation',
  };
}
