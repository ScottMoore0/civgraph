/**
 * The Lawmakers app's addresses (architecture rule R8: one pure, tested parse and serialise pair).
 * Unit test: lawmakers-app.test.mjs.
 *
 *   /lawmakers/                                     the legislatures
 *   /lawmakers/<chamber>/                           a chamber's page (?year= narrows its divisions)
 *   /lawmakers/<chamber>/speeches?q=&speaker=&party=&speech=&from=&to=&sort=   its speech search
 *   /lawmakers/<chamber>/speeches/<date>/spk_<n>[letter][-ga]                a speech in its debate
 *   /lawmakers/words?q=&b=&split=…                  the word counts for every chamber
 *   /lawmakers/<chamber>/words?q=…                  a chamber's word counts (its query: words-url-state.js)
 *
 * The word counts were Words in parliament at /apps/words/ until 9 Dec 2026; site/_redirects sends
 * those addresses to /lawmakers/words with their query, which reads the same there.
 *
 * The app is served at /lawmakers/ (a site/_redirects rewrite to /apps/lawmakers/) and answers at
 * /apps/lawmakers/ too, so both prefixes route.
 *
 * The speeches' language is ?speech=en or ?speech=ga. ?lang= is the site's interface language
 * (the i18n runtime) and means nothing else here, as in the Words app (its url-state.js). Links
 * written before 29 November 2026 carried the speeches' language as ?lang=: the app still reads
 * that old form while the interface-language runtime is off, and rewrites the address to
 * ?speech= (legacySearch). With the runtime on, ?lang= is the interface's.
 */
import { BASES, legislature } from './config.js';

/** The word counts' part of an address: /lawmakers/words, /lawmakers/<chamber>/words. */
const WORDS_SEGMENT = 'words';

/** The speech search's parameter for the speeches' language. */
export const SPEECH_PARAM = 'speech';
/** The site's interface-language parameter, which old links of the search used for the speeches. */
export const INTERFACE_PARAM = 'lang';

/**
 * The speech search's state, as its address carries it. Defaults are left out of the address.
 * @typedef {{ q: string, speaker: string, party: string, speech: '' | 'en' | 'ga', from: string, to: string,
 *   sort: 'newest' | 'oldest' | 'relevance' }} SearchState
 */
/**
 * @typedef {{ view: 'home' } | { view: 'chamber', chamber: string, year: string }
 *   | { view: 'search', chamber: string, search: SearchState }
 *   | { view: 'speech', chamber: string, id: string } | { view: 'words', chamber: string | null }
 *   | { view: 'missing', path: string }} Route
 */

/** @returns {SearchState} */
export const emptySearch = () => ({ q: '', speaker: '', party: '', speech: '', from: '', to: '', sort: 'newest' });

/** @param {string | null} v */
const yearText = (v) => (/^\d{4}$/.test(String(v ?? '')) ? String(v) : '');

/** @param {string} v @returns {'' | 'en' | 'ga'} */
const speechLanguage = (v) => (v === 'en' || v === 'ga' ? v : '');

/**
 * A search state from a query string.
 * @param {string} search location.search
 * @param {boolean} [interfaceRuntime] whether the interface-language runtime is on the page: without
 *   it, an old link's ?lang= (no ?speech=) is read as the speeches' language
 * @returns {SearchState}
 */
export function parseSearch(search, interfaceRuntime = false) {
  const p = new URLSearchParams(search);
  const g = (/** @type {string} */ k) => (p.get(k) || '').trim();
  const speech = p.has(SPEECH_PARAM) || interfaceRuntime ? g(SPEECH_PARAM) : g(INTERFACE_PARAM);
  const sort = g('sort');
  return {
    q: g('q').slice(0, 300), speaker: g('speaker').slice(0, 200), party: g('party').slice(0, 120),
    speech: speechLanguage(speech), from: yearText(g('from')), to: yearText(g('to')),
    sort: sort === 'oldest' || sort === 'relevance' ? sort : 'newest',
  };
}

/**
 * Whether an address is an old link of the search, written with ?lang= for the speeches' language
 * (no ?speech=, and the interface-language runtime off): the app then rewrites it to
 * searchQuery(parseSearch(search)), which drops the old ?lang=.
 * @param {string} search location.search
 * @param {boolean} [interfaceRuntime]
 */
export function legacySearch(search, interfaceRuntime = false) {
  const p = new URLSearchParams(search);
  return !interfaceRuntime && !p.has(SPEECH_PARAM) && p.has(INTERFACE_PARAM);
}

/** The query string of a search ('' or '?…'), defaults left out. @param {SearchState} s */
export function searchQuery(s) {
  const p = new URLSearchParams();
  if (s.q) p.set('q', s.q);
  if (s.speaker) p.set('speaker', s.speaker);
  if (s.party) p.set('party', s.party);
  if (s.speech) p.set(SPEECH_PARAM, s.speech);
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
 * @param {boolean} [interfaceRuntime] whether the interface-language runtime is on (parseSearch)
 * @returns {Route}
 */
export function parseRoute(pathname, search = '', interfaceRuntime = false) {
  let rest = String(pathname || '/');
  for (const base of BASES) {
    if (rest === base || rest.startsWith(`${base}/`)) { rest = rest.slice(base.length); break; }
  }
  const parts = rest.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } })
    .filter((p) => p !== 'index.html');
  if (!parts.length) return { view: 'home' };
  const chamber = /** @type {string} */ (parts[0]);
  if (chamber === WORDS_SEGMENT && parts.length === 1) return { view: 'words', chamber: null };
  if (!legislature(chamber)) return { view: 'missing', path: pathname };
  if (parts.length === 1) return { view: 'chamber', chamber, year: yearText(new URLSearchParams(search).get('year')) };
  // A chamber the word counts do not hold (Stormont) has no words page.
  if (parts[1] === WORDS_SEGMENT && parts.length === 2) return legislature(chamber)?.words ? { view: 'words', chamber } : { view: 'missing', path: pathname };
  if (parts[1] === 'speeches' && parts.length === 2) return { view: 'search', chamber, search: parseSearch(search, interfaceRuntime) };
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

/** A chamber's word counts, with terms to count. @param {string} chamber @param {string} [q] */
export const wordsPath = (chamber, q = '') => `/lawmakers/${chamber}/${WORDS_SEGMENT}${q ? `?q=${encodeURIComponent(q)}` : ''}`;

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
