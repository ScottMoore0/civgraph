// The heads of government and the Presidents of Ireland, complete from the start, and the other
// facts of the stage-6 papers (stream w64-papers; owner approval of 23 Dec 2026): each office's
// terms follow one another, each rests on two sources, and nothing a page addressed has gone.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve('.');
const TENURES = path.join(ROOT, 'data', 'offices', 'tenures');
/** @typedef {{ id: string, personId: string, officeId: string, start: string | null, end: string | null, citations: { kind: string, title: string, url?: string | null }[] }} Tenure */
/** @type {Tenure[]} */
const all = readdirSync(TENURES).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(readFileSync(path.join(TENURES, f), 'utf8')).tenures);
const heads = /** @type {Tenure[]} */ (JSON.parse(readFileSync(path.join(TENURES, 'heads-of-government.json'), 'utf8')).tenures);
const of = (/** @type {string} */ office) => all.filter((t) => t.officeId === office).sort((a, b) => String(a.start).localeCompare(String(b.start)));

test('the Taoisigh from 29 December 1937 with no gap, and the Presidents of the Executive Council before them', () => {
  const council = of('ie-president-executive-council');
  assert.deepEqual(council.map((t) => [t.start, t.end]), [['1922-12-06', '1932-03-09'], ['1932-03-09', '1937-12-29']]);
  const taoisigh = of('taoiseach');
  assert.equal(taoisigh[0]?.start, '1937-12-29');
  assert.equal(taoisigh.length, 25);
  taoisigh.slice(1).forEach((t, i) => assert.equal(t.start, taoisigh[i]?.end, t.id));
  assert.equal(taoisigh.at(-1)?.end, null);
});

test('ten Presidents of Ireland and six Prime Ministers of Northern Ireland, in order', () => {
  const presidents = of('president-of-ireland');
  assert.equal(presidents.length, 10);
  presidents.slice(1).forEach((t, i) => assert.ok(String(t.start) > String(presidents[i]?.end), t.id));
  assert.deepEqual(of('ni-prime-minister').map((t) => [t.start, t.end]), [['1921-06-07', '1940-11-24'], ['1940-11-25', '1943-05-01'], ['1943-05-01', '1963-03-25'],
    ['1963-03-25', '1969-05-01'], ['1969-05-01', '1971-03-23'], ['1971-03-23', '1972-03-30']]);
});

test('every term rests on two sources, and the terms held before keep their ids', () => {
  for (const t of heads) assert.ok(new Set(t.citations.map((c) => c.title)).size >= 2, t.id);
  const ids = new Set(all.map((t) => t.id));
  assert.equal(ids.size, all.length);
  for (const id of ['taoiseach:100197:1966', 'taoiseach:100143:1973', 'taoiseach:100197:1977', 'taoiseach:100435:1979-12', 'taoiseach:109291:1981-06', 'taoiseach:100435:1982-03-09',
    'taoiseach:109291:1982-12', 'president-of-ireland:110017:1990-12-03', 'president-of-ireland:103487:1997-11-11', 'ni-prime-minister:104220:to-1969-05',
    'ni-prime-minister:103868:1969-05-01', 'ni-prime-minister:54656:1971-03', 'ie-provisional-government-1922-chairman:102255:1922-01-16']) assert.ok(ids.has(id), id);
});

test('an article is cited once on a tenure and once on a party event', () => {
  const events = JSON.parse(readFileSync(path.join(ROOT, 'data/elections/parties/party-events.json'), 'utf8')).events;
  for (const x of [...all, ...events]) {
    const mine = x.citations.filter((/** @type {{ fact?: string }} */ c) => /@w64-papers/.test(String(c.fact || ''))).map((/** @type {{ url?: string }} */ c) => c.url);
    assert.equal(new Set(mine).size, mine.length, x.id);
  }
});
