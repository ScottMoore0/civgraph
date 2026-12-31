#!/usr/bin/env node
/**
 * npm run audit:live -- the live checks of docs/launch-readiness.md, in one polite pass over
 * civgraph.net and data.civgraph.net (Civgraph's own services).
 *
 * Sections: hosts (www and http redirect to the apex), pages (every <loc> of the pages sitemap
 * answers 200, with its headers and page facts), records (the first, middle and last <loc> of each
 * record sitemap), listing (each surface of the checklist's section 3 is listed or unlisted as
 * intended), errors (unknown pages and records answer 404), api, and links (every civgraph.net or
 * data.civgraph.net href/src on those pages, resource hints left out).
 *
 * One request at a time with a pause between (--delay, default 400 ms); about five minutes. Never a
 * load test; it does not touch the D1-backed searches beyond one query each.
 *
 *   node scripts/check/live-site.mjs [--delay 400] [--links 600] [--json tmp/live-site.json]
 *
 * Exit 1 when a check fails. The pure parts are tested in live-site.test.mjs.
 */
import { writeFileSync } from 'node:fs';
import { SITE } from '@civgraph/config/config.js';

/** The headers every page and Function answer should carry (site/_headers, the /* block). */
export const SECURITY_HEADERS = ['strict-transport-security', 'x-content-type-options', 'x-frame-options', 'referrer-policy', 'content-security-policy', 'permissions-policy'];

/**
 * The surfaces of the checklist's section 3, with their intended state. `indexed` false means a
 * noindex meta tag or X-Robots-Tag; `status` is the answer expected.
 * @type {ReadonlyArray<{ path: string, indexed: boolean, status: number, why: string }>}
 */
export const LISTING = Object.freeze([
  { path: '/elections/', indexed: true, status: 200, why: 'Elections app: public since 6 Dec 2026' },
  { path: '/apps/elections/', indexed: false, status: 200, why: 'Elections app at its own address' },
  { path: '/qub', indexed: true, status: 200, why: 'QUB Library Search: listed and indexed (owner, 28 Nov 2026)' },
  { path: '/libraries', indexed: false, status: 404, why: 'Irish University Libraries Search: unlisted, database not bound' },
  { path: '/apps/library-search/', indexed: false, status: 404, why: 'its static shell, absent with the database (owner, 27 Dec 2026)' },
  { path: '/api/v1/libraries/export', indexed: false, status: 404, why: 'its CSV, absent with the database (owner, 27 Dec 2026)' },
  { path: '/lawmakers/', indexed: true, status: 200, why: 'Lawmakers: public (owner, 28 Nov 2026)' },
  { path: '/lawmakers/dail/speeches?q=housing', indexed: false, status: 200, why: 'a speech search result page' },
  { path: '/lawmakers/words', indexed: true, status: 200, why: 'the word counts: public (Words in parliament until 9 Dec 2026)' },
  { path: '/apps/words/?q=partition', indexed: true, status: 200, why: 'the old Words in parliament address: a 301 to /lawmakers/words, followed (owner, 9 Dec 2026)' },
  { path: '/pages/privacy', indexed: false, status: 200, why: 'draft until the owner approves it' },
  { path: '/pages/downloads', indexed: false, status: 200, why: 'draft until the owner approves it' },
  { path: '/pages/accessibility', indexed: false, status: 200, why: 'draft until the owner approves it' }
]);

/** Unknown addresses that must answer 404. */
export const ERRORS = Object.freeze(['/no-such-page-launch-check', '/pages/no-such-page', '/browse/persons/no-such-person-launch-check',
  '/browse/elections/no-such-election-launch-check', '/qub/123']);

/**
 * The facts of a page this audit checks.
 * @param {string} html
 * @param {Record<string, string>} headers lower-case names
 */
export function pageFacts(html, headers) {
  /** @param {RegExp} re */
  const one = (re) => (html.match(re) || [])[1] ?? null;
  const robots = [one(/<meta\s+name="robots"\s+content="([^"]*)"/i), headers['x-robots-tag'] ?? null].filter(Boolean).join(', ');
  return {
    title: one(/<title>([^<]*)<\/title>/i),
    lang: one(/<html[^>]*\blang="([^"]*)"/i),
    noindex: /\bnoindex\b/i.test(robots),
    main: /<main\b|role="main"/i.test(html),
    h1: (html.match(/<h1\b/gi) || []).length,
    imgNoAlt: [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]).filter((tag) => !/\balt\s*=/i.test(tag)).length,
    missingHeaders: SECURITY_HEADERS.filter((name) => !headers[name])
  };
}

/**
 * The same-site links and assets of a page: href and src values on `hosts`, without fragments, and
 * without resource hints (preconnect, dns-prefetch), which name an origin, not a document.
 * @param {string} html
 * @param {string} base the page's address
 * @param {string[]} hosts
 * @returns {string[]}
 */
export function linksOf(html, base, hosts) {
  const body = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (s) => s.slice(0, s.indexOf('>') + 1))
    .replace(/<link\b[^>]*\brel="(?:preconnect|dns-prefetch)"[^>]*>/gi, '');
  /** @type {Set<string>} */
  const out = new Set();
  for (const m of body.matchAll(/\b(?:href|src)\s*=\s*"([^"]+)"/gi)) {
    const value = (m[1] ?? '').replace(/&amp;/g, '&');
    if (/^(?:mailto:|tel:|javascript:|data:|#)/i.test(value)) continue;
    /** @type {URL} */
    let url;
    try { url = new URL(value, base); } catch { continue; }
    if (!hosts.includes(url.hostname)) continue;
    url.hash = '';
    out.add(url.href);
  }
  return [...out];
}

/** @param {string} xml @returns {string[]} the <loc> values of a sitemap */
export const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => (m[1] ?? '').trim());

/** @template T @param {T[]} list @returns {T[]} the first, middle and last */
export function sample(list) {
  return [...new Set([list[0], list[Math.floor(list.length / 2)], list[list.length - 1]])].filter((x) => x !== undefined);
}

/**
 * @typedef {{ url: string, status: number, location: string | null, headers: Record<string, string>, text: string, chain: string[], error?: string }} Answer
 */

/** @param {string[]} argv */
function options(argv) {
  /** @param {string} name @param {string} fallback */
  const opt = (name, fallback) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] ? String(argv[i + 1]) : fallback; };
  return { delay: Number(opt('--delay', '400')), links: Number(opt('--links', '600')), json: opt('--json', '') };
}

async function main() {
  const opts = options(process.argv.slice(2));
  const origin = new URL(SITE.origin);
  const hosts = [origin.hostname, new URL(SITE.dataOrigin).hostname];
  /** @type {Array<{ section: string, ok: boolean, what: string }>} */
  const results = [];
  /** @type {Record<string, unknown>[]} */
  const log = [];
  /** @param {string} section @param {boolean} ok @param {string} what */
  const record = (section, ok, what) => { results.push({ section, ok, what }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${section}: ${what}`); };

  /** @param {string} url @param {{ body?: boolean, follow?: boolean }} [o] @returns {Promise<Answer>} */
  async function fetchOne(url, { body = true, follow = true } = {}) {
    /** @type {string[]} */
    const chain = [];
    let current = url;
    let retried = false;
    for (let hop = 0; hop < 6; hop++) {
      await new Promise((resolve) => setTimeout(resolve, opts.delay));
      try {
        const res = await fetch(current, { redirect: 'manual' });
        /** @type {Record<string, string>} */
        const headers = {};
        res.headers.forEach((value, name) => { headers[name] = value; });
        const location = res.headers.get('location');
        chain.push(`${res.status} ${current}`);
        // Each body is read to the end (not cancelled), so the connection is reused cleanly.
        const read = await res.text();
        if (follow && res.status >= 300 && res.status < 400 && location) { current = new URL(location, current).href; continue; }
        const text = body ? read : '';
        const answer = { url, status: res.status, location, headers, text, chain };
        log.push({ url, status: res.status, chain, headers });
        return answer;
      } catch (e) {
        const error = e instanceof Error ? String(/** @type {{ cause?: { code?: string } }} */ (e).cause?.code || e.message) : String(e);
        // A network error is retried once, after a longer pause, before it counts.
        if (!retried) { retried = true; hop--; await new Promise((resolve) => setTimeout(resolve, 5000)); continue; }
        log.push({ url, status: 0, chain, error });
        return { url, status: 0, location: null, headers: {}, text: '', chain, error };
      }
    }
    return { url, status: -1, location: null, headers: {}, text: '', chain, error: 'too many redirects' };
  }

  /** @type {Map<string, string>} link -> the page it was found on */
  const links = new Map();
  /** @param {Answer} a */
  const collect = (a) => { for (const l of linksOf(a.text, a.chain.at(-1)?.split(' ')[1] ?? a.url, hosts)) if (!links.has(l)) links.set(l, a.url); };

  // hosts
  const www = `${origin.protocol}//www.${origin.host}/maps/?launch-check=1`;
  const wwwAnswer = await fetchOne(www, { body: false, follow: false });
  record('hosts', wwwAnswer.status === 301 && wwwAnswer.location === `${origin.origin}/maps/?launch-check=1`, `${www} -> ${wwwAnswer.status} ${wwwAnswer.location ?? wwwAnswer.error ?? ''}`);
  const http = `http://${origin.host}/maps/`;
  const httpAnswer = await fetchOne(http, { body: false, follow: false });
  record('hosts', [301, 308].includes(httpAnswer.status) && (httpAnswer.location ?? '').startsWith(`${origin.origin}/maps/`), `${http} -> ${httpAnswer.status} ${httpAnswer.location ?? ''}`);

  // pages
  const index = await fetchOne(`${origin.origin}/sitemap.xml`);
  record('pages', index.status === 200 && /xml/.test(index.headers['content-type'] ?? ''), `sitemap index ${index.status}`);
  const children = locs(index.text);
  for (const child of children) {
    const map = await fetchOne(child);
    const urls = locs(map.text);
    record('pages', map.status === 200 && urls.length > 0, `${child.split('/').pop()}: ${map.status}, ${urls.length} addresses`);
    const pagesSitemap = /\/pages\.xml$/.test(child);
    for (const url of pagesSitemap ? urls : sample(urls)) {
      const a = await fetchOne(url);
      const facts = pageFacts(a.text, a.headers);
      const section = pagesSitemap ? 'pages' : 'records';
      record(section, a.status === 200 && !facts.noindex, `${url} ${a.status}${facts.noindex ? ' noindex in the sitemap' : ''}`);
      record('headers', facts.missingHeaders.length === 0, `${url}${facts.missingHeaders.length ? ` lacks ${facts.missingHeaders.join(', ')}` : ''}`);
      if (pagesSitemap) {
        // The <h1> count is reported, not judged: client-rendered pages write their heading after load.
        record('a11y', Boolean(facts.lang) && facts.main && facts.imgNoAlt === 0,
          `${url}: lang ${facts.lang ?? 'none'}, main ${facts.main}, h1 ${facts.h1}, img without alt ${facts.imgNoAlt}, ${Math.round(a.text.length / 1024)} KB HTML`);
      }
      collect(a);
    }
  }

  // listing
  for (const item of LISTING) {
    const a = await fetchOne(origin.origin + item.path);
    const facts = pageFacts(a.text, a.headers);
    record('listing', a.status === item.status && (item.status !== 200 || facts.noindex === !item.indexed),
      `${item.path}: ${a.status}, ${facts.noindex ? 'noindex' : 'indexable'} (${item.why})`);
  }

  // errors
  for (const path of ERRORS) {
    const a = await fetchOne(origin.origin + path);
    record('errors', a.status === 404, `${path}: ${a.status}`);
  }

  // api
  for (const path of ['/api/', '/api/v1/']) {
    const a = await fetchOne(origin.origin + path);
    record('api', a.status === 200 && /json/.test(a.headers['content-type'] ?? ''), `${path}: ${a.status} ${a.headers['content-type'] ?? ''}`);
  }
  const unknown = await fetchOne(`${origin.origin}/api/v1/no-such-route`);
  record('api', unknown.status === 404, `/api/v1/no-such-route: ${unknown.status}`);
  const sw = await fetchOne(`${origin.origin}/sw.js`, { body: false });
  record('api', /no-cache|max-age=0/.test(sw.headers['cache-control'] ?? ''), `/sw.js cache-control: ${sw.headers['cache-control'] ?? 'none'}`);

  // links
  let checked = 0;
  for (const [link, from] of links) {
    if (checked++ >= opts.links) break;
    const a = await fetchOne(link, { body: false });
    if (a.status !== 200) record('links', false, `${link} ${a.status}${a.error ? ` ${a.error}` : ''} (on ${from})`);
  }
  record('links', true, `${Math.min(links.size, opts.links)} of ${links.size} links checked`);

  if (opts.json) writeFileSync(opts.json, JSON.stringify({ results, log }, null, 1));
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
  process.exitCode = failed.length ? 1 : 0;
}

if (process.argv[1] && /live-site\.mjs$/.test(process.argv[1])) await main();
