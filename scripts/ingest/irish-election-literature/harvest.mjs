// Harvest the Irish Election Literature post index through the WordPress.com public REST API (the
// site's own /wp-json is not served): posts (id, link, title, date, category and tag ids), categories
// and tags (id, name, slug, count), each written whole to <out>/<kind>.json. Titles, links and
// taxonomy only: never post text or images. The library's default User-Agent, 1.5 s between requests;
// a 403, a 429 or a CAPTCHA page stops the run. A kind already harvested is kept (delete its file to
// fetch it again).
//
//   node scripts/ingest/irish-election-literature/harvest.mjs <out dir>
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const OUT = /** @type {string} */ (process.argv[2]);
if (!OUT) { console.error('usage: harvest.mjs <out dir>'); process.exit(1); }
const BASE = 'https://public-api.wordpress.com/wp/v2/sites/irishelectionliterature.com';
const PAUSE_MS = 1500;
const sleep = (/** @type {number} */ ms) => new Promise((r) => { setTimeout(r, ms); });

/**
 * One page of a listing.
 * @param {string} url
 * @returns {Promise<{ json: unknown[], pages: number }>}
 */
async function page(url) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const r = await fetch(url);
    const body = await r.text();
    const captcha = !body.startsWith('[') && /captcha/i.test(body.slice(0, 2000));
    if (r.status === 403 || r.status === 429 || captcha) {
      console.error(`STOP: ${r.status}${captcha ? ' (CAPTCHA page)' : ''} at ${url}`);
      process.exit(2);
    }
    if (r.ok) return { json: JSON.parse(body), pages: Number(r.headers.get('x-wp-totalpages')) || 1 };
    console.error(`retry after ${r.status}: ${url}`);
    await sleep(5000);
  }
  throw new Error(`failed: ${url}`);
}

/**
 * Every item of one kind, written to <out>/<kind>.json.
 * @param {string} kind @param {string} fields
 */
async function harvest(kind, fields) {
  const file = path.join(OUT, `${kind}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  /** @type {unknown[]} */
  const out = [];
  let n = 1;
  let pages = 1;
  do {
    const got = await page(`${BASE}/${kind}?per_page=100&page=${n}&orderby=id&order=asc&_fields=${fields}`);
    pages = got.pages;
    out.push(...got.json);
    console.error(`${kind} ${n}/${pages}`);
    n += 1;
    await sleep(PAUSE_MS);
  } while (n <= pages);
  writeFileSync(file, JSON.stringify(out));
  return out;
}

await harvest('categories', 'id,name,slug,count,parent');
await harvest('tags', 'id,name,slug,count');
await harvest('posts', 'id,link,title,date,categories,tags');
