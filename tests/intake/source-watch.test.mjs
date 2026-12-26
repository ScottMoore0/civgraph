// The look for new versions (packages/intake/src/source-watch.mjs) against a made-up server: what is
// asked, what an answer means, and every case where it must stop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_BYTES, MIN_PAUSE_MS, afterLook, isDue, newVersion, neverAsked, question, readRobots, robotsAllow, versionOf, watcher } from '@civgraph/intake/source-watch.mjs';

const TODAY = '2026-12-25';
/** A server: address to [status, headers, body]; what is not listed is a 404. */
function serve(pages) {
  const asked = [];
  const pauses = [];
  const deps = {
    today: TODAY,
    sleep: async (ms) => { pauses.push(ms); },
    fetch: async (url, init) => {
      asked.push({ url, ...init });
      const [status, headers = {}, body = ''] = pages[url] ?? [404];
      return { status, headers: new Headers(headers), body: init.method === 'HEAD' ? null : new Response(body).body };
    },
  };
  return { ...watcher(deps), asked, pauses };
}
const file = (url = 'https://a.example/f.zip') => ({ how: 'http', url, every: 'month' });

test('a file is asked for by HEAD, after robots.txt, with a pause, and with nothing that names us', async () => {
  const s = serve({ 'https://a.example/f.zip': [200, { 'last-modified': 'Tue, 01 Dec 2026 10:00:00 GMT', etag: '"x"' }] });
  assert.deepEqual(await s.look(file()), { kind: 'answer', value: '2026-12-01T10:00:00Z' });
  assert.deepEqual(s.asked.map((a) => `${a.method} ${a.url}`), ['GET https://a.example/robots.txt', 'HEAD https://a.example/f.zip']);
  assert.deepEqual(s.pauses, [MIN_PAUSE_MS]);
  for (const a of s.asked) assert.deepEqual(Object.keys(a.headers), ['Accept']);
  await s.look(file('https://a.example/g.zip'));
  assert.equal(s.asked.filter((a) => a.url.endsWith('robots.txt')).length, 1, 'robots.txt is read once');
});

test('a file without a date gives its ETag, then its size; with none of them there is no answer', () => {
  const of = (h) => versionOf({ how: 'http' }, new Headers(h), undefined);
  assert.equal(of({ etag: 'W/"abc"', 'content-length': '5' }), 'etag abc');
  assert.equal(of({ 'content-length': '5' }), '5 bytes');
  assert.equal(of({ 'content-length': '0' }), '');
});

test('each kind of portal gives its latest date', () => {
  const none = new Headers();
  assert.equal(versionOf({ how: 'ckan' }, none, { success: true, result: { count: 9, results: [{ metadata_modified: '2026-12-02T09:00:00.123456' }] } }), '2026-12-02T09:00:00Z');
  assert.equal(versionOf({ how: 'pxstat' }, none, '{"link":{"item":[{"updated": "2026-12-01T11:00:00Z"},{"updated":"2026-12-22T11:00:00Z"},{"upd'), '2026-12-22T11:00:00Z');
  assert.equal(versionOf({ how: 'pxstat' }, none, '{"updated":"2026-12-16T11:54:30Z"},{"updated":"2026-12-24T9:30:00Z"}'), '2026-12-24T09:30:00Z', 'an hour of one figure, as NISRA writes it');
  assert.equal(versionOf({ how: 'arcgis' }, none, { editingInfo: { lastEditDate: Date.UTC(2026, 11, 3) } }), '2026-12-03T00:00:00Z');
  assert.equal(versionOf({ how: 'arcgis' }, none, { layers: [] }), '');
  assert.equal(versionOf({ how: 'version' }, none, { id: 'p', version: '2026-11' }), '2026-11');
});

test('a feed, a release page, a printed date, a key and a small text each give a version', () => {
  const none = new Headers();
  const of = (watch, body) => versionOf(watch, none, body);
  assert.equal(of({ how: 'json', key: 'updated' }, { data: { attributes: { updated: '2026-12-05T11:21:05Z', created: '2027-01-01' } } }), '2026-12-05T11:21:05Z');
  assert.equal(of({ how: 'json', key: 'total' }, { total: 440, results: [] }), '440');
  assert.equal(of({ how: 'json', key: 'updated' }, {}), '');
  assert.equal(of({ how: 'feed' }, '<rss><pubDate>Tue, 14 Jul 2026 12:55:00 +0000</pubDate><pubDate>Mon, 01 Jun 2026 12:55:00 +0000</pubDate></rss>'), '2026-07-14T12:55:00Z');
  assert.equal(of({ how: 'feed' }, '<feed><updated>2026-12-22T23:59:59Z</updated></feed>'), '2026-12-22T23:59:59Z');
  const page = (links, words = 'x') => `<p>${words}</p>${links.map((l) => `<a class="b" href="${l}">x</a>`).join('')}`;
  const one = of({ how: 'links' }, page(['/a.pdf?v=1', '/b.xlsx', '/about', '/getmedia/12/Sheet', '/a.pdf?v=2']));
  assert.match(one, /^3 files, [0-9a-f]{12}$/);
  assert.equal(of({ how: 'links' }, page(['/getmedia/12/Sheet', '/b.xlsx', '/a.pdf?v=9'], 'new words')), one, 'order, words and what follows a ? do not count');
  assert.notEqual(of({ how: 'links' }, page(['/a.pdf', '/b2.xlsx', '/getmedia/12/Sheet'])), one);
  assert.match(of({ how: 'links', key: '/results/' }, page(['/results/2027', '/a.pdf'])), /^1 links, /);
  assert.equal(of({ how: 'links' }, page(['/about'])), '');
  const dated = (html) => of({ how: 'page', key: 'Last updated' }, html);
  assert.equal(dated('<b>Last updated:</b> <i>5 December 2026</i> Last updated 04/11/2026'), '2026-12-05');
  assert.equal(dated('last updated&nbsp;2026-12-07'), '2026-12-07');
  assert.equal(dated('Last updated by the office, whose rules are long and tedious, on 5 December 2026'), '', 'too far from the words');
  assert.equal(dated('Published 5 December 2026'), '');
  assert.match(of({ how: 'text' }, 'a,b'), /^sum [0-9a-f]{12}$/);
});

test('a robots.txt that bars Claude by name is obeyed, though no name is sent', async () => {
  const s = serve({ 'https://a.example/robots.txt': [200, {}, 'User-agent: *\nAllow: /\n\nUser-agent: ClaudeBot\nDisallow: /'], 'https://a.example/f.zip': [200, { etag: 'x' }] });
  assert.equal((await s.look(file())).kind, 'barred');
  assert.equal(s.asked.length, 1);
});

test('a PxStat portal is asked for the tables since the last answer, and no news keeps that answer', async () => {
  const w = { how: 'pxstat', url: 'https://a.example/ReadCollection', every: 'month' };
  assert.equal(question(w, TODAY).url, 'https://a.example/ReadCollection/2026-10-26/en');
  const seen = { ...w, seen: { date: '2026-11-25', value: '2026-11-20T11:00:00Z' } };
  assert.equal(question(seen, TODAY).url, 'https://a.example/ReadCollection/2026-11-19/en');
  const s = serve({ 'https://a.example/ReadCollection/2026-11-19/en': [200, {}, '{"link":{"item":[]}}'] });
  assert.deepEqual(await s.look(seen), { kind: 'answer', value: '2026-11-20T11:00:00Z' });
  const long = serve({ 'https://a.example/ReadCollection/2026-10-26/en': [200, {}, `{"updated":"2026-12-01T11:00:00Z",${' '.repeat(MAX_BYTES)}"updated":"2026-12-02T11:00:00Z"}`] });
  assert.deepEqual(await long.look(w), { kind: 'answer', value: '2026-12-01T11:00:00Z' }, 'a long list is cut short, not refused');
});

test('robots.txt: the group for everyone, the longest rule, wildcards and the delay', async () => {
  const { rules, delayMs } = readRobots('User-agent: Other\nDisallow: /\n\nUser-agent: Named\nUser-agent: *\nDisallow: /api/ # no\nAllow: /api/open\nDisallow: /*.zip$\nCrawl-delay: 10\nSitemap: https://a.example/s.xml');
  assert.equal(delayMs, 10_000);
  assert.deepEqual(['/', '/api/x', '/api/open/x', '/f.zip', '/f.zip?x'].map((p) => robotsAllow(rules, p)), [true, false, true, false, true]);
  assert.equal(robotsAllow(readRobots('User-agent: *\nDisallow:').rules, '/x'), true);
  const s = serve({ 'https://a.example/robots.txt': [200, {}, 'User-agent: *\nDisallow: /f'], 'https://a.example/f.zip': [200, { etag: 'x' }] });
  const look = await s.look(file());
  assert.equal(look.kind, 'barred');
  assert.equal(s.asked.length, 1, 'the file itself was not asked for');
  assert.equal(afterLook(file(), look, TODAY).how, 'by-hand');
});

test('the hosts that are never asked get no request at all, robots.txt included', async () => {
  const s = serve({});
  for (const url of ['https://data.gov.ie/api', 'https://www.townlands.ie/x', 'https://irelandvotes.com/']) assert.equal((await s.look(file(url))).kind, 'barred');
  assert.equal(s.asked.length, 0);
  assert.equal(neverAsked('notdata.gov.ie.example'), false);
});

test('a refusal, a sign-in or a bot check stops the host for the run and is never tried again', async () => {
  const stops = { refused: [403], limited: [429], signin: [401], login: [302, { location: 'https://a.example/login?next=f' }], check: [200, { 'cf-mitigated': 'challenge' }] };
  for (const [name, page] of Object.entries(stops)) {
    const s = serve({ 'https://a.example/f.zip': page });
    const look = await s.look(file());
    assert.equal(look.kind, 'refused', name);
    const n = s.asked.length;
    assert.equal((await s.look(file('https://a.example/other.zip'))).kind, 'skipped', name);
    assert.equal(s.asked.length, n, name);
    assert.match(afterLook(file(), look, TODAY).note, /^2026-12-25: a\.example: /);
  }
  const page = serve({ 'https://a.example/api': [200, {}, '<title>Just a moment...</title>'] });
  assert.equal((await page.look({ how: 'ckan', url: 'https://a.example/api', every: 'month' })).kind, 'refused');
  const robots = serve({ 'https://a.example/robots.txt': [403] });
  assert.equal((await robots.look(file())).kind, 'refused');
  assert.equal(robots.asked.length, 1);
});

test('a redirect is followed only after the next host\'s robots.txt, and never to a host that is not asked', async () => {
  const to = (location) => ({ 'https://a.example/f.zip': [302, { location }], 'https://b.example/f.zip': [200, { etag: 'b' }] });
  const s = serve(to('https://b.example/f.zip'));
  assert.deepEqual(await s.look(file()), { kind: 'answer', value: 'etag b' });
  assert.deepEqual(s.asked.map((a) => a.url), ['https://a.example/robots.txt', 'https://a.example/f.zip', 'https://b.example/robots.txt', 'https://b.example/f.zip']);
  assert.equal((await serve(to('https://data.gov.ie/f')).look(file())).kind, 'barred');
  assert.equal((await serve(to('http://b.example/f.zip')).look(file())).kind, 'failed');
  assert.equal((await serve(to('https://a.example/f.zip')).look(file())).kind, 'failed', 'a loop ends');
});

test('an answer that is too big, not JSON, an error or silence is a failure, which changes nothing', async () => {
  const url = 'https://a.example/api';
  const w = { how: 'ckan', url, every: 'month' };
  assert.match((await serve({ [url]: [200, {}, 'x'.repeat(MAX_BYTES + 1)] }).look(w)).why, /not a small question/);
  assert.match((await serve({ [url]: [200, {}, 'plain'] }).look(w)).why, /not JSON/);
  assert.match((await serve({ [url]: [200, {}, '{}'] }).look(w)).why, /gives no date/);
  const look = await serve({ [url]: [500] }).look(w);
  assert.deepEqual(look, { kind: 'failed', why: 'HTTP 500' });
  assert.equal(afterLook(w, look, TODAY), w);
  assert.match((await serve({ 'https://a.example/robots.txt': [503] }).look(w)).why, /robots\.txt could not be read/);
});

test('a new version: against what we hold, or else against the answer before', () => {
  const answer = (value) => ({ kind: 'answer', value });
  const first = afterLook(file(), answer('etag a'), '2026-10-01');
  assert.equal(newVersion(first), false, 'a first answer says nothing');
  const second = afterLook(first, answer('etag b'), '2026-11-01');
  const third = afterLook(second, answer('etag b'), TODAY);
  assert.deepEqual([newVersion(second), newVersion(third), third.seen.changed], [true, true, '2026-11-01']);
  const held = (h, v) => newVersion(afterLook({ ...file(), seen: { date: '2026-11-01', value: 'x', held: h } }, answer(v), TODAY));
  assert.deepEqual([held('2026-08-08', '2026-08-08T10:00:00Z'), held('2026-08-08', '2026-07-01T10:00:00Z'), held('2026-08-08', '2026-08-09T01:00:00Z'), held('etag a', 'etag a'), held('etag a', 'etag b')], [false, false, true, false, true]);
  assert.equal(newVersion(undefined), false);
});

test('a source is looked at again when its period is up, and never when it is by hand', () => {
  const seen = (every, date) => ({ how: 'http', url: 'https://a.example', every, seen: { date, value: 'x' } });
  assert.deepEqual([isDue(file(), TODAY), isDue(seen('month', '2026-11-25'), TODAY), isDue(seen('month', '2026-12-01'), TODAY), isDue(seen('quarter', '2026-11-25'), TODAY), isDue(seen('week', '2026-12-19'), TODAY), isDue(seen('week', '2026-12-20'), TODAY)], [true, true, false, false, true, false]);
  assert.equal(isDue({ how: 'by-hand', every: 'month' }, TODAY), false);
  assert.equal(isDue(undefined, TODAY), false);
});
