#!/usr/bin/env node
/**
 * Every page, visited (npm run check:pages; owner, 26 Dec 2026: "Visit every page on a test copy").
 * Each address of the site's sitemaps is answered by the site's own page Functions over the local
 * records build (packages/loader/src/local-api.mjs: no server, no browser, nothing live), and its HTML
 * is read for faults a reader would meet (scripts/check/pages/inspect.mjs); then every address of
 * ours that any page links to is answered as well, so a dead link is found wherever it is.
 *
 *   node scripts/check/pages.mjs                     every address
 *   node scripts/check/pages.mjs --types a,b         just these sitemaps (browse-persons, ...)
 *   node scripts/check/pages.mjs --every 20          one address in 20 of each
 *   node scripts/check/pages.mjs --jobs 4            workers
 *
 * The report, with every fault and its address, is tmp/pages-report.json. What the pages' scripts do
 * is not seen here: the browser tests do that.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { SITE } from '@civgraph/config/config.js';
import { answerRecordApi, recordPageRoute } from '@civgraph/loader/local-api.mjs';
import { RECORDS_DB, REPO_ROOT } from '@civgraph/loader/paths.mjs';
import { inspectPage } from './pages/inspect.mjs';

const SITEMAPS = path.join(REPO_ROOT, 'site/sitemaps');
const REPORT = path.join(REPO_ROOT, 'tmp/pages-report.json');
const BATCH = 100;

/** @typedef {{ address: string, rule: string, detail: string }} PageFault */
/** @typedef {{ visited: number, faults: PageFault[], links: Array<[string, string]> }} BatchAnswer */

/**
 * One page. A redirect of ours is followed once: a sitemap address should not be one, a link may be.
 * @param {string} address @param {boolean} listed  an address of the sitemaps, or only one linked to
 * @returns {Promise<{ faults: PageFault[], links: string[] }>}
 */
async function visit(address, listed) {
  const fault = (/** @type {string} */ rule, /** @type {string} */ detail) => ({ faults: [{ address, rule, detail }], links: [] });
  const answer = await answerRecordApi(address);
  if (!answer) return fault('no-answer', 'no page Function answers it');
  if (answer.status >= 300 && answer.status < 400) {
    const to = new URL(answer.headers.get('location') || '', SITE.origin);
    if (listed) return fault('sitemap-redirect', `goes on to ${to.pathname}`);
    const next = to.origin === SITE.origin || to.hostname === '127.0.0.1' ? await answerRecordApi(to.pathname + to.search) : null;
    return next?.status === 200 ? { faults: [], links: [] } : fault('status', `${answer.status} to ${to.pathname}, which answers ${next?.status}`);
  }
  if (answer.status !== 200) return fault('status', String(answer.status));
  if (!listed) return { faults: [], links: [] };
  const html = await answer.text();
  const { faults, links } = inspectPage(html);
  // A contest's and an election's canonical address is the Elections app's page (packages/api/src/pages/browse-page.js).
  const canonical = /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1];
  if (canonical !== undefined && !new URL(canonical, SITE.origin).pathname.startsWith('/elections/') && new URL(canonical, SITE.origin).pathname.replace(/\/$/, '') !== new URL(address, SITE.origin).pathname.replace(/\/$/, '')) faults.push({ rule: 'canonical', detail: canonical });
  return { faults: faults.map((f) => ({ address, ...f })), links };
}

function work() {
  const port = /** @type {import('node:worker_threads').MessagePort} */ (parentPort);
  port.on('message', async (/** @type {{ addresses: string[], listed: boolean } | null} */ batch) => {
    if (!batch) process.exit(0);
    /** @type {BatchAnswer} */
    const answer = { visited: 0, faults: [], links: [] };
    const seen = new Set();
    for (const address of batch.addresses) {
      try {
        const page = await visit(address, batch.listed);
        answer.faults.push(...page.faults);
        for (const link of page.links) if (!seen.has(link)) { seen.add(link); answer.links.push([link, address]); }
      } catch (error) { answer.faults.push({ address, rule: 'error', detail: String(/** @type {Error} */ (error)?.stack || error).slice(0, 400) }); }
      answer.visited += 1;
    }
    port.postMessage(answer);
  });
  port.postMessage(null);
}

/** @param {string[]} addresses @param {boolean} listed @param {number} jobs @param {(answer: BatchAnswer) => void} onAnswer */
function visitAll(addresses, listed, jobs, onAnswer) {
  let at = 0;
  return Promise.all(Array.from({ length: jobs }, () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url));
    worker.on('message', (/** @type {BatchAnswer | null} */ answer) => {
      if (answer) onAnswer(answer);
      const batch = addresses.slice(at, at + BATCH);
      at += BATCH;
      worker.postMessage(batch.length ? { addresses: batch, listed } : null);
    });
    worker.on('error', reject);
    worker.on('exit', resolve);
  })));
}

async function main() {
  const args = process.argv.slice(2);
  const value = (/** @type {string} */ name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] || '' : ''; };
  if (!existsSync(RECORDS_DB)) { console.error(`FAIL: no records build at ${RECORDS_DB} (npm run records:build)`); process.exit(1); }
  const types = value('--types').split(',').filter(Boolean);
  const every = Number(value('--every')) || 1;
  const jobs = Number(value('--jobs')) || Math.max(2, Math.min(6, Math.floor(os.cpus().length / 4)));
  /** @type {string[]} */
  const addresses = [];
  for (const file of readdirSync(SITEMAPS).filter((f) => f.endsWith('.xml') && (!types.length || types.includes(f.slice(0, -4))))) {
    const listed = [...readFileSync(path.join(SITEMAPS, file), 'utf8').matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => new URL(String(m[1]).replace(/&amp;/g, '&')).pathname);
    addresses.push(...listed.filter((address, i) => i % every === 0 && recordPageRoute(address)));
  }
  const started = Date.now();
  let visited = 0;
  /** @type {PageFault[]} */
  const faults = [];
  /** @type {Map<string, string>} */
  const linked = new Map();
  await visitAll(addresses, true, jobs, (answer) => {
    visited += answer.visited;
    faults.push(...answer.faults);
    for (const [link, from] of answer.links) if (!linked.has(link)) linked.set(link, from);
  });
  // Every address of ours that a page links to and no sitemap lists.
  const known = new Set(addresses);
  /** @type {Map<string, string>} */
  const others = new Map();
  /** @type {Array<[string, string]>} */
  const elsewhere = [];
  for (const [link, from] of linked) {
    const url = new URL(link, SITE.origin);
    if (url.origin !== SITE.origin) continue;
    if (recordPageRoute(url.pathname)) { if (!known.has(url.pathname) && !others.has(url.pathname)) others.set(url.pathname, from); } else elsewhere.push([link, from]);
  }
  await visitAll([...others.keys()], false, jobs, (answer) => {
    for (const f of answer.faults) faults.push({ address: others.get(f.address) || '', rule: `dead-link`, detail: `${f.address}: ${f.detail}` });
  });
  mkdirSync(path.dirname(REPORT), { recursive: true });
  writeFileSync(REPORT, `${JSON.stringify({ visited, linked: linked.size, followed: others.size, faults, elsewhere }, null, 1)}\n`);
  /** @type {Map<string, PageFault[]>} */
  const kinds = new Map();
  for (const f of faults) { const kind = `${f.rule} /${f.address.split('/').slice(1, 3).join('/')}/`; kinds.set(kind, [...(kinds.get(kind) || []), f]); }
  console.log(`${visited} pages visited and ${others.size} more followed from their links, ${((Date.now() - started) / 1000).toFixed(0)}s, ${jobs} workers: ${faults.length} faults (${path.relative(REPO_ROOT, REPORT)})`);
  for (const [kind, list] of [...kinds].sort((a, b) => b[1].length - a[1].length)) {
    const f = /** @type {PageFault} */ (list[0]);
    console.error(`FAIL ${kind} ${list.length}: ${f.address}: ${f.detail}`);
  }
  if (faults.length) process.exit(1);
}

if (isMainThread) await main(); else work();
