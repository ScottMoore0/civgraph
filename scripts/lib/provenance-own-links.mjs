/**
 * The link of the source a contest file names (`source`: { title, url }). For years the build showed
 * the source's title and left its address out, since the first such files had none (8 Oct 2026); this
 * says when the address is a link a reader can use (29 Dec 2026). Pure.
 *
 * It is one where it opens the work the title names first. A page of a newspaper archive says its
 * paper, day and page in its address, so those are compared with the title: a title may name several
 * papers, and its address may be that of the second. An archive's front page is no link, and an
 * archive the site links nowhere (CITED_ONLY) is cited in words alone.
 */
/** @typedef {import('./provenance-own-sources.mjs').PrintedSource} PrintedSource */
/** Each archive's paper codes, with the names the site gives the paper (newspaper-archive-papers.json). @typedef {{ ina: Record<string, string[]>, bna: Record<string, string[]> }} ArchivePapers */
/** @typedef {{ title?: string | null | undefined, url: string | null, host: string | null, origin: string }} Row */

/** Cited without a link, as everywhere on the site. */
const CITED_ONLY = new Set(['newspapers.com']);
const ARCHIVES = /** @type {Record<string, 'ina' | 'bna'>} */ ({ 'irishnewsarchive.com': 'ina', 'britishnewspaperarchive.com': 'bna', 'britishnewspaperarchive.co.uk': 'bna' });
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The addresses of an archive's page: the paper's code, the date and the page; the Irish archive's "2.n" is an article, not a page. */
const ADDRESSES = {
  ina: [/[?&]d=(?<code>[A-Z]+)(?<date>\d{8})\.(?:1\.(?<page>\d+)|2\.\d+)$/],
  bna: [/\/viewer\/BL\/(?<code>\d+)\/(?<date>\d{8})\/\d+\/(?<page>\d+)$/i, /[?&]issue=BL(?:\/|%2F)(?<code>\d+)(?:\/|%2F)(?<date>\d{8})&page=(?<page>\d+)/i],
};
/** "Northern Whig, 5 May 1927, p. 8 ..." up to the first semicolon: the paper, the day and the page of the work a title names first. */
const FIRST_WORK = /^(?<paper>[^;]*?), (?:[A-Z][a-z]+day )?(?<day>\d{1,2}) (?<month>[A-Z][a-z]+) (?<year>\d{4})(?:[^;]*?\bpp?\. ?(?<page>\d+))?/;

const plain = (/** @type {string} */ name) => name.replace(/^The /, '').toLowerCase();

/**
 * The address of a contest's own source where it is a link for a reader, else null.
 * @param {PrintedSource | null} source
 * @param {ArchivePapers} papers
 * @returns {string | null}
 */
export function readerLink(source, papers) {
  const url = String(source?.url ?? '');
  if (!/^https?:\/\/[^/]+\.[^/]+/.test(url)) return null;
  const host = new URL(url).host.replace(/^www\./, '');
  if (CITED_ONLY.has(host)) return null;
  const archive = ARCHIVES[host];
  if (!archive) return url;
  const at = ADDRESSES[archive].map((pattern) => pattern.exec(url)?.groups).find(Boolean);
  const work = FIRST_WORK.exec(String(source?.title ?? ''))?.groups;
  if (!at || !work) return null;
  const day = `${work['year']}${String(MONTHS.indexOf(String(work['month'])) + 1).padStart(2, '0')}${String(work['day']).padStart(2, '0')}`;
  const names = (papers[archive][String(at['code'])] ?? []).map(plain);
  const samePage = !work['page'] || !at['page'] || Number(work['page']) === Number(at['page']);
  return at['date'] === day && samePage && names.includes(plain(String(work['paper']))) ? url : null;
}

/**
 * The contest's sources, its own one with its link; unchanged where another of them already links
 * to that address.
 * @template {Row} T
 * @param {T[]} sources
 * @param {PrintedSource | null} printed
 * @param {ArchivePapers} papers
 * @returns {T[]}
 */
export function withOwnLink(sources, printed, papers) {
  const url = readerLink(printed, papers);
  if (!url || sources.some((s) => s.url === url)) return sources;
  return sources.map((s) => (s.origin === 'import' && !s.url && s.title === printed?.title ? { ...s, url, host: new URL(url).host } : s));
}
