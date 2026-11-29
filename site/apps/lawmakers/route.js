/**
 * The Lawmakers app's addresses (architecture rule R8: one pure, tested parse and serialise pair).
 * Unit test: lawmakers-app.test.mjs.
 *
 *   /lawmakers/                                     the legislatures
 *   /lawmakers/<chamber>/                           a chamber's page (?year= narrows its divisions)
 *   /lawmakers/<chamber>/speeches?q=&speaker=&party=&lang=&from=&to=&sort=   its speech search
 *   /lawmakers/<chamber>/speeches/<date>/spk_<n>[letter][-ga]                a speech in its debate
 *
 * The app is served at /lawmakers/ (a site/_redirects rewrite to /apps/lawmakers/) and answers at
 * /apps/lawmakers/ too, so both prefixes route.
 */
import { BASES, legislature } from './config.js';

/**
 * The speech search's state, as its address carries it. Defaults are left out of the address.
 * @typedef {{ q: string, speaker: string, party: string, lang: '' | 'en' | 'ga', from: string, to: string,
 *   sort: 'newest' | 'oldest' | 'relevance' }} SearchState
 */
/**
 * @typedef {{ view: 'home' } | { view: 'chamber', chamber: string, year: string }
 *   | { view: 'search', chamber: string, search: SearchState }
 *   | { view: 'speech', chamber: string, id: string } | { view: 'missing', path: string }} Route
 */

/** @returns {SearchState} */
export const emptySearch = () => ({ q: '', speaker: '', party: '', lang: '', from: '', to: '', sort: 'newest' });

/** @param {string | null} v */
const yearText = (v) => (/^\d{4}$/.test(String(v ?? '')) ? String(v) : '');

/** A search state from a query string. @param {string} search location.search @returns {SearchState} */
export function parseSearch(search) {
  const p = new URLSearchParams(search);
  const g = (/** @type {string} */ k) => (p.get(k) || '').trim();
  const lang = g('lang');
  const sort = g('sort');
  return {
    q: g('q').slice(0, 300), speaker: g('speaker').slice(0, 200), party: g('party').slice(0, 120),
    lang: lang === 'en' || lang === 'ga' ? lang : '', from: yearText(g('from')), to: yearText(g('to')),
    sort: sort === 'oldest' || sort === 'relevance' ? sort : 'newest',
  };
}

/** The query string of a search ('' or '?…'), defaults left out. @param {SearchState} s */
export function searchQuery(s) {
  const p = new URLSearchParams();
  if (s.q) p.set('q', s.q);
  if (s.speaker) p.set('speaker', s.speaker);
  if (s.party) p.set('party', s.party);
  if (s.lang) p.set('lang', s.lang);
  if (s.from) p.set('from', s.from);
  if (s.to) p.set('to', s.to);
  if (s.sort !== 'newest') p.set('sort', s.sort);
  const q = p.toString();
  return q ? `?${q}` : '';
}

/** Does the search ask for anything (words or a speaker or party)? @param {SearchState} s */
export const searchAsks = (s) => Boolean(s.q.trim() || s.speaker || s.party);

/**
 * Read an address.
 * @param {string} pathname
 * @param {string} [search]
 * @returns {Route}
 */
export function parseRoute(pathname, search = '') {
  let rest = String(pathname || '/');
  for (const base of BASES) {
    if (rest === base || rest.startsWith(`${base}/`)) { rest = rest.slice(base.length); break; }
  }
  const parts = rest.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } })
    .filter((p) => p !== 'index.html');
  if (!parts.length) return { view: 'home' };
  const chamber = /** @type {string} */ (parts[0]);
  if (!legislature(chamber)) return { view: 'missing', path: pathname };
  if (parts.length === 1) return { view: 'chamber', chamber, year: yearText(new URLSearchParams(search).get('year')) };
  if (parts[1] === 'speeches' && parts.length === 2) return { view: 'search', chamber, search: parseSearch(search) };
  if (parts[1] === 'speeches' && parts.length === 4) {
    const id = speechIdOf(chamber, /** @type {string} */ (parts[2]), /** @type {string} */ (parts[3]));
    if (id) return { view: 'speech', chamber, id };
  }
  return { view: 'missing', path: pathname };
}

/**
 * The speech id the search API knows (seanad/2020-01-21/spk_4, or …#ga) from an address's parts.
 * @param {string} chamber @param {string} date @param {string} spk
 */
export function speechIdOf(chamber, date, spk) {
  const m = /^(spk_\d{1,6}[a-z]?)(-ga)?$/.exec(spk); // spk_22a: an id the build gave (_query.js speechId)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !m) return null;
  return `${chamber}/${date}/${m[1]}${m[2] ? '#ga' : ''}`;
}

/**
 * What a page tells search engines: a speech search's results are one page per query, so they are not indexed or followed
 * (site/_headers says the same for the address, and site/robots.txt keeps crawlers off searches with a query); every
 * other page may be. '' means no robots tag.
 * @param {Route} route
 */
export const robotsFor = (route) => (route.view === 'search' ? 'noindex, nofollow' : '');

/** A chamber's page. @param {string} chamber @param {string} [year] its divisions' year */
export const chamberPath = (chamber, year = '') => `/lawmakers/${chamber}/${year ? `?year=${year}` : ''}`;

/** A chamber's speech search. @param {string} chamber @param {SearchState} s */
export const searchPath = (chamber, s) => `/lawmakers/${chamber}/speeches${searchQuery(s)}`;

/** Whether a link's href is one of the app's own addresses (followed without a page load). @param {string} href @param {string} origin */
export function isAppHref(href, origin) {
  try {
    const u = new URL(href, origin);
    return u.origin === origin && BASES.some((b) => u.pathname === b || u.pathname.startsWith(`${b}/`));
  } catch {
    return false;
  }
}
