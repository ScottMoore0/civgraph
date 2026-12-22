// The Walker page a contest's note cites is the page number printed in the book, not the page of
// the private scan (owner, 20 Dec 2026): the import of 3 Oct 2026 wrote the scan's number, 16 too
// high, into 151 contests of 1832-1885 and 10 by-elections of 1895-1918 (owner, 22 Dec 2026). Each page's printed number was read by eye.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const BODY = path.join(ROOT, 'data/elections-source/data/elections/house-of-commons-of-the-united-kingdom');
/** @type {Array<{ kind: string, year?: number, date?: string, constituency: string, walkerScanPage: number | null, walkerPrintedPage: number | null }>} */
const review = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/elections/wikipedia-box-held-review.json'), 'utf8'));
const fold = (/** @type {unknown} */ s) => String(s).toLowerCase().replace(/\b(county|city|borough)\b/g, '').replace(/[^a-z]/g, '');

test('the review keeps the scan page and the printed page apart, 16 pages between them', () => {
  const paged = review.filter((r) => r.walkerScanPage !== null);
  assert.equal(paged.length, 174);
  for (const r of paged) assert.equal(Number(r.walkerScanPage) - Number(r.walkerPrintedPage), 16, r.constituency);
  assert.ok(review.every((r) => !('walkerPage' in r)), 'no field that says neither');
});

test('every 1832-1918 contest read against Walker cites the printed page of its review', () => {
  let cited = 0;
  for (const date of fs.readdirSync(BODY).filter((d) => d >= '1832-12' && d < '1918-12-14')) {
    for (const file of fs.readdirSync(path.join(BODY, date)).filter((f) => f.endsWith('.json'))) {
      const doc = JSON.parse(fs.readFileSync(path.join(BODY, date, file), 'utf8'));
      const page = /(?:read against|built from) Walker's printed page, p\. (\d+)/.exec(String(doc.checked || ''))?.[1];
      if (!page || (date === '1907-04-17' && file === 'belfast-north.json')) continue; // added on 18 Dec 2026 from the page itself, not by the import
      cited += 1;
      const seat = fold(doc.Constituency.countInfo.Constituency_Name);
      const year = Number(date.slice(0, 4));
      const pages = review.filter((r) => fold(r.constituency) === seat && Math.abs(Number(r.year ?? String(r.date).slice(0, 4)) - year) <= 1).map((r) => r.walkerPrintedPage);
      assert.ok(pages.includes(Number(page)), `${date}/${file} cites p. ${page}; its review has p. ${pages.join(', ') || 'none'}`);
    }
  }
  assert.equal(cited, 161);
});
