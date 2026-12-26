// @ts-check
/**
 * Has a source changed since we last looked? One small question for each source on the holdings
 * list that has a `watch` (scripts/build/holdings-watch.mjs runs it), and nothing downloaded:
 *
 *   http      HEAD of one file: its Last-Modified, else its ETag, else its size
 *   ckan      one row of a CKAN portal's package_search, newest first (or one package_show):
 *             the latest date it gives
 *   pxstat    a PxStat portal's list of the tables released since the last look: the latest date
 *             in its first MAX_BYTES
 *   arcgis    an ArcGIS layer, service or item as JSON: when its data or details last changed
 *   version   a small JSON answer about a product: its `version`
 *   json      the same of any key, named by the watch's `key`: its latest date, else its first value
 *   feed      an RSS or Atom feed: the date of its newest entry
 *   links     a release page: how many files it links to, and a short checksum of their addresses,
 *             so a file added, renamed or taken away shows and a change of wording does not. With a
 *             `key`, the links that contain it instead, for a page that leads to pages
 *   page      a page that prints its date: the latest date just after the words in `key`
 *   text      a small file with no date of its own: a short checksum of its text
 *   by-hand   never asked by a program
 *
 * Politeness (owner's rules): one request at a time with a pause between, robots.txt read first for
 * every host and a barred source marked by-hand, no name, email or label of ours sent
 * (crawlHeaders()), no cookies, an answer cut off at MAX_BYTES. A refusal, a sign-in or a bot check
 * ends the run for that host and marks the source by-hand: it is never retried or worked around.
 *
 * The network is injected (`deps.fetch`, `deps.sleep`), so all of this is tested without one.
 */
import { createHash } from 'node:crypto';
import { crawlHeaders } from '@civgraph/config/node';
import { isRefusal, looksLikeChallenge } from './crawl-guard.mjs';

export const MIN_PAUSE_MS = 3000;
const MAX_PAUSE_MS = 60_000;
const TIMEOUT_MS = 45_000;
/** Far more than any of these answers; a list or a file by mistake stops here. */
export const MAX_BYTES = 2_000_000;
const MAX_HOPS = 4;
/** The kinds whose answer is read as text, not JSON. */
const TEXT = Object.freeze(['pxstat', 'feed', 'links', 'page', 'text']);
/** Hosts no program of ours asks: they refused, bar it, or the owner said so. Subdomains count. */
export const NEVER_ASKED = Object.freeze([
  'data.gov.ie', 'townlands.ie', 'logainm.ie', 'britishnewspaperarchive.co.uk', 'irishnewsarchive.com',
  'irelandvotes.com', 'irelandelection.com',
]);
const PERIOD_DAYS = Object.freeze({ week: 6, month: 28, quarter: 85, year: 360 });

/** @typedef {{ date: string, value: string, held?: string, changed?: string }} Seen */
/** @typedef {{ how: 'ckan' | 'arcgis' | 'http' | 'pxstat' | 'version' | 'json' | 'feed' | 'links' | 'page' | 'text' | 'by-hand', url?: string, key?: string, every: 'week' | 'month' | 'quarter' | 'year', note?: string, seen?: Seen }} Watch */
/** @typedef {{ status: number, headers: { get: (name: string) => string | null }, body: ReadableStream<Uint8Array> | null }} Answer */
/**
 * @typedef {object} WatchDeps
 * @property {(url: string, init: { method: string, headers: Record<string, string>, redirect: 'manual', signal: AbortSignal }) => Promise<Answer>} fetch
 * @property {(ms: number) => Promise<void>} sleep
 * @property {string} today      YYYY-MM-DD
 * @property {(line: string) => void} [log]
 */
/**
 * What one look found. `answer`: a version. `barred`: robots.txt or the list above says no.
 * `refused`: the host refused, wants a sign-in or checks for bots. `skipped`: its host was stopped
 * earlier in the run. `failed`: no answer worth having (it is asked again next time).
 * @typedef {{ kind: 'answer', value: string } | { kind: 'barred' | 'refused' | 'skipped' | 'failed', why: string }} Look
 */

/** Whether a host is, or is under, one of the hosts never asked. @param {string} host */
export const neverAsked = (host) => NEVER_ASKED.some((h) => host === h || host.endsWith(`.${h}`));

/** @typedef {{ allow: boolean, path: string }[]} RobotRules */

/** The names a site bars Claude by. The weekly look is run by Claude, so they bind it, though no name is sent. */
const CLAUDE = /claude|anthropic/i;

/**
 * The rules of a robots.txt for some programs (by default the `*` groups, for one that gives no
 * name), and its crawl delay.
 * @param {string} text
 * @param {(agent: string) => boolean} [isUs]
 * @returns {{ rules: RobotRules, delayMs: number }}
 */
export function readRobots(text, isUs = (agent) => agent === '*') {
  /** @type {RobotRules} */
  const rules = [];
  let delayMs = 0;
  let ours = false;
  let naming = false;
  for (const raw of text.split(/\r?\n/)) {
    const [, field = '', value = ''] = /^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i.exec(raw.replace(/#.*/, '')) ?? [];
    const name = field.toLowerCase();
    if (name === 'user-agent') {
      ours = (naming && ours) || isUs(value);
      naming = true;
      continue;
    }
    if (name) naming = false;
    if (!ours) continue;
    if ((name === 'disallow' || name === 'allow') && value) rules.push({ allow: name === 'allow', path: value });
    if (name === 'crawl-delay' && Number(value) > 0) delayMs = Number(value) * 1000;
  }
  return { rules, delayMs };
}

/** Whether the rules let a path be read: the longest rule that fits wins, and Allow a tie. @param {RobotRules} rules @param {string} at path and query */
export function robotsAllow(rules, at) {
  let best = { length: -1, allow: true };
  for (const { allow, path } of rules) {
    const end = path.endsWith('$');
    const body = (end ? path.slice(0, -1) : path).split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    if (!new RegExp(`^${body}${end ? '$' : ''}`).test(at)) continue;
    if (path.length > best.length || (path.length === best.length && allow)) best = { length: path.length, allow };
  }
  return best.allow;
}

/** The day `days` before a day. @param {string} day @param {number} days */
const before = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

/**
 * What to ask. A PxStat address ends where the date goes: the tables since the last answer (from
 * the day before it, so the answer is never empty when nothing is new), or of the last 60 days.
 * @param {Watch} watch @param {string} today
 * @returns {{ method: 'HEAD' | 'GET', url: string }}
 */
export function question(watch, today) {
  const url = watch.url ?? '';
  if (watch.how !== 'pxstat') return { method: watch.how === 'http' ? 'HEAD' : 'GET', url };
  const last = /^\d{4}-\d{2}-\d{2}/.exec(watch.seen?.value ?? '')?.[0];
  return { method: 'GET', url: `${url.replace(/\/+$/, '')}/${before(last ?? today, last ? 1 : 60)}/en` };
}

/** A time in milliseconds or a date in words, as YYYY-MM-DDTHH:MM:SSZ; '' when it is neither. @param {unknown} v */
const stamp = (v) => {
  // NISRA's portal writes an hour before ten with one figure: "2026-12-16T9:30:00Z".
  const full = typeof v === 'string' ? v.replace(/^(\d{4}-\d{2}-\d{2}T)(\d):/, '$10$2:') : v;
  // CKAN gives its times in UTC without saying so.
  const text = typeof full === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(full) ? `${full}Z` : full;
  const t = typeof text === 'number' ? text : typeof text === 'string' && text ? Date.parse(text) : NaN;
  return Number.isFinite(t) && t > 0 ? new Date(t).toISOString().replace(/\.\d+Z$/, 'Z') : '';
};

/** Every value of a key, however deep. @param {unknown} v @param {string} key @returns {unknown[]} */
function valuesOf(v, key) {
  if (!v || typeof v !== 'object') return [];
  return Object.entries(v).flatMap(([k, x]) => (k === key ? [x] : valuesOf(x, key)));
}
/** @param {string} text */
const shortSum = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12);
const FILE = /\.(?:pdf|docx?|xlsx?|xlsm|ods|csv|zip|7z|json|geojson|gpkg|kmz|px|txt)$|\/getmedia\//i;
/** What a page links to, once each, without what follows a `?` (often a new number at every visit): its files, or the links that contain `key`. @param {string} html @param {string} key */
const pageLinks = (html, key) => [...new Set([...html.matchAll(/\bhref\s*=\s*["']([^"'?#]+)/gi)].map((m) => String(m[1])))].filter((to) => (key ? to.includes(key) : FILE.test(to))).sort();
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/**
 * The latest date a page prints within 40 characters of some words: 5 December 2026, 05/12/2026 (the
 * day first, as here) or 2026-12-05.
 * @param {string} html @param {string} words
 */
function dateAfter(html, words) {
  if (!words) return '';
  const text = html.replace(/<script[\s\S]*?<\/script>|<[^>]*>|&nbsp;/gi, ' ').replace(/\s+/g, ' ');
  const days = text.split(new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')).slice(1).flatMap((after) => {
    const near = after.slice(0, 60);
    const [, d, m = '', y] = /^.{0,40}?\b(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3,9})\.?,? (\d{4})\b/i.exec(near) ?? /^.{0,40}?\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(near) ?? [];
    const month = /^\d/.test(m) ? Number(m) : MONTHS.indexOf(m.slice(0, 3).toLowerCase()) + 1;
    if (d && y && month >= 1 && month <= 12) return [`${y}-${String(month).padStart(2, '0')}-${d.padStart(2, '0')}`];
    return /^.{0,40}?\b(\d{4}-\d{2}-\d{2})/.exec(near)?.slice(1) ?? [];
  });
  return days.sort().pop() ?? '';
}
/** @param {unknown[]} values */
const newest = (values) => values.map(stamp).filter(Boolean).sort().pop() ?? '';

/**
 * The version an answer gives, or '' when it gives none.
 * @param {Pick<Watch, 'how' | 'key'>} watch @param {{ get: (name: string) => string | null }} headers @param {unknown} body of a GET: parsed, or as text for the kinds in TEXT (pxstat's list may be cut short)
 */
export function versionOf({ how, key = '' }, headers, body) {
  if (how === 'http') {
    const size = headers.get('content-length');
    const tag = headers.get('etag')?.replace(/^W\//, '').replace(/"/g, '');
    return stamp(headers.get('last-modified')) || (tag ? `etag ${tag}` : '') || (size && size !== '0' ? `${size} bytes` : '');
  }
  if (how === 'ckan') return newest(valuesOf(body, 'metadata_modified'));
  if (how === 'pxstat') return newest([...String(body).matchAll(/"updated"\s*:\s*"([^"]+)"/g)].map((m) => m[1]));
  if (how === 'arcgis') return newest([...valuesOf(body, 'dataLastEditDate'), ...valuesOf(body, 'lastEditDate'), ...valuesOf(body, 'modified')]);
  if (how === 'version' || how === 'json') {
    const values = valuesOf(body, how === 'version' ? 'version' : key).filter((v) => typeof v === 'string' || typeof v === 'number');
    // A count or a version number is not a date, though it could be read as one.
    const dates = values.filter((v) => (typeof v === 'number' ? v > 1e11 : /\d{4}-\d{2}-\d{2}|\b[A-Z][a-z]{2} \d{4}\b/.test(v)));
    return (how === 'json' && newest(dates)) || String(values[0] ?? '');
  }
  const text = String(body);
  if (how === 'feed') return newest([...text.matchAll(/<(?:pubDate|published|updated|dc:date|lastBuildDate)>\s*([^<]+?)\s*</gi)].map((m) => m[1]));
  if (how === 'links') { const files = pageLinks(text, key); return files.length ? `${files.length} ${key ? 'links' : 'files'}, ${shortSum(files.join('\n'))}` : ''; }
  if (how === 'page') return dateAfter(text, key);
  if (how === 'text') return text.trim() ? `sum ${shortSum(text.trim())}` : '';
  return '';
}

/**
 * A body as text. Past MAX_BYTES the rest is never read: `part` says whether what came is of use
 * (a list of tables, whose dates each stand alone) or an error.
 * @param {Answer} answer @param {boolean} part
 */
async function smallText(answer, part) {
  if (!answer.body) return '';
  const reader = answer.body.getReader();
  /** @type {Uint8Array[]} */
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    parts.push(value);
    if (size <= MAX_BYTES) continue;
    await reader.cancel();
    if (part) break;
    throw new Error(`its answer is over ${MAX_BYTES / 1e6} MB: not a small question`);
  }
  return new TextDecoder().decode(Buffer.concat(parts).subarray(0, MAX_BYTES));
}

/** Where a request ends up: the answer, or why there is none. @typedef {{ answer: Answer, text: string } | { stop: Exclude<Look, { kind: 'answer' }> }} Fetched */

/**
 * One run over many sources: it keeps each host's robots.txt, and stops a host at its first refusal.
 * @param {WatchDeps} deps
 */
export function watcher(deps) {
  /** @type {Map<string, { rules: RobotRules, claude: RobotRules, delayMs: number } | null>} null: robots.txt could not be read */
  const robots = new Map();
  /** @type {Map<string, string>} host to why it was stopped */
  const stopped = new Map();
  let asked = 0;
  let pauseMs = MIN_PAUSE_MS;

  /** @param {string} method @param {URL} url */
  const send = async (method, url) => {
    if (asked) await deps.sleep(pauseMs);
    asked += 1;
    deps.log?.(`${method} ${url.href}`);
    return deps.fetch(url.href, { method, headers: crawlHeaders({ Accept: '*/*' }, { url }), redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
  };
  /** @param {string} host @param {string} why @returns {{ stop: Exclude<Look, { kind: 'answer' }> }} */
  const refuse = (host, why) => { stopped.set(host, why); return { stop: { kind: 'refused', why: `${host}: ${why}` } }; };

  /** One request, its redirects followed by hand: each host's rules are read first. @param {string} method @param {string} address @param {{ forRobots?: boolean, part?: boolean }} [options] @returns {Promise<Fetched>} */
  async function ask(method, address, { forRobots = false, part = false } = {}) {
    let url = new URL(address);
    for (let hop = 0; hop < MAX_HOPS; hop += 1) {
      const { host } = url;
      if (url.protocol !== 'https:') return { stop: { kind: 'failed', why: `not an https address: ${url.href}` } };
      if (neverAsked(url.hostname)) return { stop: { kind: 'barred', why: `${host} is never asked by a program` } };
      const why = stopped.get(host);
      if (why) return { stop: { kind: 'skipped', why: `${host} was stopped earlier in this run: ${why}` } };
      if (!forRobots) {
        const rules = await robotsOf(url.origin);
        if (stopped.has(host)) return { stop: { kind: 'refused', why: `${host}: ${stopped.get(host)}` } };
        if (!rules) return { stop: { kind: 'failed', why: `${host}: robots.txt could not be read, so nothing was asked` } };
        const at = `${url.pathname}${url.search}`;
        if (!robotsAllow(rules.rules, at) || !robotsAllow(rules.claude, at)) return { stop: { kind: 'barred', why: `${host}: robots.txt does not allow it` } };
        pauseMs = Math.min(MAX_PAUSE_MS, Math.max(MIN_PAUSE_MS, rules.delayMs));
      }
      const answer = await send(method, url);
      if (isRefusal(answer.status) || answer.status === 401 || answer.status === 407) return refuse(host, `HTTP ${answer.status}`);
      const to = answer.status >= 300 && answer.status < 400 ? answer.headers.get('location') : null;
      if (to) {
        await answer.body?.cancel();
        url = new URL(to, url);
        if (/\b(log-?in|sign-?in|sso|captcha|challenge)\b/i.test(url.pathname)) return refuse(host, 'it wants a sign-in');
        continue;
      }
      const text = await smallText(answer, part);
      if (answer.headers.get('cf-mitigated') || (!forRobots && looksLikeChallenge(text))) return refuse(host, 'a bot check');
      return { answer, text };
    }
    return { stop: { kind: 'failed', why: `${address}: more than ${MAX_HOPS - 1} redirects` } };
  }

  /** @param {string} origin */
  async function robotsOf(origin) {
    const known = robots.get(origin);
    if (known !== undefined) return known;
    /** @type {{ rules: RobotRules, claude: RobotRules, delayMs: number } | null} */
    let rules = null;
    try {
      const got = await ask('GET', `${origin}/robots.txt`, { forRobots: true });
      if ('answer' in got && got.answer.status < 500) {
        const text = got.answer.status === 200 ? got.text : '';
        rules = { ...readRobots(text), claude: readRobots(text, (agent) => CLAUDE.test(agent)).rules };
      }
    } catch { /* could not be read */ }
    robots.set(origin, rules);
    return rules;
  }

  /** @param {Watch} watch @returns {Promise<Look>} */
  async function look(watch) {
    if (watch.how === 'by-hand' || !watch.url) return { kind: 'barred', why: 'looked at by hand' };
    const { method, url } = question(watch, deps.today);
    try {
      const pxstat = watch.how === 'pxstat';
      const got = await ask(method, url, { part: pxstat });
      if ('stop' in got) return got.stop;
      if (got.answer.status !== 200) return { kind: 'failed', why: `HTTP ${got.answer.status}` };
      /** @type {unknown} */
      let body = got.text;
      if (method === 'GET' && !TEXT.includes(watch.how)) { try { body = JSON.parse(got.text); } catch { return { kind: 'failed', why: 'its answer is not JSON' }; } }
      if (pxstat && !/^\s*\{/.test(got.text)) return { kind: 'failed', why: 'its answer is not JSON' };
      const value = versionOf(watch, got.answer.headers, body);
      // A list cut short, or an empty one, may show nothing as late as the last look did.
      if (pxstat && watch.seen && value <= watch.seen.value) return { kind: 'answer', value: watch.seen.value };
      return value ? { kind: 'answer', value } : { kind: 'failed', why: 'its answer gives no date, size or version' };
    } catch (error) {
      const e = /** @type {Error & { cause?: { code?: string } }} */ (error);
      return { kind: 'failed', why: e.cause?.code ?? e.message };
    }
  }
  return { look, asked: () => asked };
}

/**
 * The row's `watch` after a look. An answer is kept with its day; `changed` is the first day an
 * answer differed from the one before, kept until what we hold (`held`) is brought up to it. A
 * barred or refusing source is looked at by hand from then on. Other failures change nothing.
 * @param {Watch} watch @param {Look} look @param {string} today
 * @returns {Watch}
 */
export function afterLook(watch, look, today) {
  if (look.kind === 'barred' || look.kind === 'refused') return watch.how === 'by-hand' ? watch : { ...watch, how: 'by-hand', note: `${today}: ${look.why}${watch.note ? `. ${watch.note}` : ''}` };
  if (look.kind !== 'answer') return watch;
  const was = watch.seen;
  const changed = was && was.value !== look.value ? today : was?.changed;
  const seen = { date: today, value: look.value, ...(was?.held ? { held: was.held } : {}), ...(changed && !(was?.held && !isLater(look.value, was.held)) ? { changed } : {}) };
  return { ...watch, seen };
}

/** Whether one version is later than another: dates by their order (a day held covers that day), anything else by being different. @param {string} value @param {string} held */
function isLater(value, held) {
  const day = /^\d{4}-\d{2}-\d{2}/;
  return day.test(value) && day.test(held) ? value.slice(0, held.length) > held : value !== held;
}

/** Whether there is a version newer than the one we hold, as far as the looks can say. @param {Watch | undefined} watch */
export const newVersion = (watch) => Boolean(watch?.seen && (watch.seen.held ? isLater(watch.seen.value, watch.seen.held) : watch.seen.changed));

/** Whether it is time to look again. @param {Watch | undefined} watch @param {string} today */
export function isDue(watch, today) {
  if (!watch || watch.how === 'by-hand') return false;
  return !watch.seen || watch.seen.date <= before(today, PERIOD_DAYS[watch.every]);
}
