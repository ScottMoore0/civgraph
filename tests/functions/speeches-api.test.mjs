// The Lawmakers speech search (28 Nov 2026, local only until the owner approves its D1 databases):
// the request logic (_query.js) and the three endpoints over a fixture in the build's schema,
// through the real handlers. What matters most is held here: a filter is a facet token the build
// and the API compute alike, every answer carries the publisher's attribution statement, and with
// no binding every endpoint answers 503 (so landing the code publishes nothing).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1, context } from '../records/d1-shim.mjs';
import * as search from '@civgraph/api/handlers/speeches/search.js';
import * as speech from '@civgraph/api/handlers/speeches/speech.js';
import * as meta from '@civgraph/api/handlers/speeches/meta.js';
import { buildMatch, CREDITS, facetHash, parseSnippet, personUrl, readParams, speechId, speechPath } from '@civgraph/api/handlers/speeches/_query.js';
import { speechesDb } from './speeches-fixture.mjs';

const env = () => ({ SPEECHES_SEANAD_DB: d1(speechesDb(), { readOnly: false }) });
const get = async (/** @type {(c: any) => Promise<Response>} */ handler, /** @type {string} */ url, e = env()) => handler(context(url, e));

test('facetHash matches the build script\'s facet_hash (the vectors build-speeches-db.py asserts)', () => {
  assert.equal(facetHash('p101847'), '173nbrm');
  assert.equal(facetHash('Fianna Fáil'), 'frt12h');
});

test('readParams: newest by default, clamped limits, unknown values dropped', () => {
  const p = readParams(new URLSearchParams('body=seanad&q=housing&lang=fr&from=19x&to=2020&sort=bogus&limit=999&offset=-4'));
  assert.equal(p.body, 'seanad');
  assert.equal(p.lang, '');
  assert.equal(p.from, null);
  assert.equal(p.to, 2020);
  assert.equal(p.sort, 'newest');
  assert.equal(p.limit, 50);
  assert.equal(p.offset, 0);
  assert.equal(readParams(new URLSearchParams('body=nia')).body, null, 'no NI Assembly speech database (rights)');
});

test('buildMatch: words, phrases, OR, exclusions, prefixes and facet filters', () => {
  const base = { speaker: '', party: '', lang: /** @type {''} */ ('') };
  assert.equal(buildMatch({ ...base, q: 'housing crisis' }), '(text:"housing" AND text:"crisis")');
  assert.equal(buildMatch({ ...base, q: '"home rule" OR partition' }), '(text:"home rule" OR text:"partition")');
  assert.equal(buildMatch({ ...base, q: 'neutrality -nato' }), '(text:"neutrality") NOT text:"nato"');
  assert.equal(buildMatch({ ...base, q: 'hous*' }), '(text:"hous"*)');
  assert.equal(buildMatch({ ...base, q: 'OR housing OR' }), '(text:"housing")');
  assert.equal(buildMatch({ ...base, q: 'a(b) "c' }), '(text:"a b" AND text:"c")');
  assert.equal(buildMatch({ ...base, q: '' }), null);
  assert.equal(buildMatch({ ...base, q: '-nato' }), null, 'an exclusion alone cannot stand');
  assert.equal(buildMatch({ q: '', speaker: 'p101847', party: 'Fianna Fáil', lang: 'ga' }), 'facets:k173nbrm AND facets:pfrt12h AND facets:lga');
});

test('speech ids, addresses, snippets and person links', () => {
  assert.equal(speechId('seanad/2020-01-21/spk_4'), 'seanad/2020-01-21/spk_4');
  assert.equal(speechId('seanad/2020-01-21/spk_4#ga'), 'seanad/2020-01-21/spk_4#ga');
  assert.equal(speechId('nia/2010-01-21/spk_4'), null);
  assert.equal(speechId("seanad/2020-01-21/spk_4' OR 1"), null);
  assert.equal(speechPath('seanad/2020-01-21/spk_4#ga'), '/lawmakers/seanad/speeches/2020-01-21/spk_4-ga');
  // an id the build gave a speech the source left without one (build-speeches-db.py fill_missing_ids)
  assert.equal(speechId('dail/1919-04-10/spk_22a'), 'dail/1919-04-10/spk_22a');
  assert.equal(speechId('dail/1919-04-10/spk_22ab'), null);
  assert.equal(speechId('dail/1919-04-10/None'), null);
  assert.equal(speechPath('dail/1919-04-10/spk_27d'), '/lawmakers/dail/speeches/1919-04-10/spk_27d');
  assert.deepEqual(parseSnippet('a \u0002b\u0003 c \u0002dé\u0003'), { text: 'a b c dé', marks: [[2, 3], [6, 8]] });
  assert.equal(personUrl('p101847'), '/browse/#/persons/101847');
  assert.equal(personUrl('oireachtas:x'), null);
});

test('search: matches with snippets, the credit, newest first by default', async () => {
  const res = await get(search.onRequestGet, '/_api/speeches/search?body=seanad&q=neutrality');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.credit, CREDITS.oireachtas.credit);
  assert.equal(body.licenceUrl, CREDITS.oireachtas.licenceUrl);
  assert.ok(body.results.length > 0);
  assert.equal(body.total, body.results.length);
  const dates = body.results.map((r) => r.date);
  assert.deepEqual(dates, [...dates].sort().reverse());
  for (const r of body.results) {
    assert.match(r.snippet.slice(r.marks[0][0], r.marks[0][1]), /neutrality/i);
    assert.match(r.url, /^\/lawmakers\/seanad\/speeches\/\d{4}-\d{2}-\d{2}\/spk_\d+$/);
    assert.match(r.sourceUrl, /^https:\/\/www\.oireachtas\.ie\//);
  }
});

test('search: filters by speaker, party, language and years; relevance and oldest orders', async () => {
  const q = async (/** @type {string} */ s) => (await get(search.onRequestGet, `/_api/speeches/search?body=seanad&${s}`)).json();
  const higgins = await q('speaker=p108630');
  assert.ok(higgins.total > 0 && higgins.results.every((r) => r.speakerKey === 'p108630'));
  const ff = await q(`party=${encodeURIComponent('Fianna Fáil')}&q=house`);
  assert.ok(ff.results.every((r) => r.party === 'Fianna Fáil'));
  const ga = await q('lang=ga');
  assert.ok(ga.total > 0 && ga.results.every((r) => r.lang === 'ga'));
  const y = await q('q=housing&from=2019&to=2019');
  assert.ok(y.total > 0 && y.results.every((r) => r.date.startsWith('2019')));
  const swapped = await q('q=housing&from=2019&to=1985');
  assert.ok(swapped.results.every((r) => r.date < '2020'), 'a reversed range is read the right way round');
  const old = await q('q=housing&sort=oldest');
  assert.equal(old.results[0].date, '1985-03-01');
  const rel = await q('q=housing&sort=relevance');
  assert.equal(rel.total, old.total);
  assert.equal(rel.results.length, old.results.length);
  const none = await q('q=');
  assert.deepEqual([none.total, none.results.length], [0, 0]);
});

test('search: paging answers one row more than the limit and no count after the first page', async () => {
  const first = await (await get(search.onRequestGet, '/_api/speeches/search?body=seanad&q=house&limit=2')).json();
  assert.equal(first.results.length, 3);
  const next = await (await get(search.onRequestGet, '/_api/speeches/search?body=seanad&q=house&limit=2&offset=2')).json();
  assert.equal(next.total, null);
  assert.notEqual(next.results[0].id, first.results[0].id);
});

test('search: no chamber is a 400, a chamber with no database a 503', async () => {
  assert.equal((await get(search.onRequestGet, '/_api/speeches/search?q=x')).status, 400);
  assert.equal((await get(search.onRequestGet, '/_api/speeches/search?body=dail&q=x')).status, 503);
  assert.equal((await get(search.onRequestGet, '/_api/speeches/search?body=seanad&q=x', {})).status, 503);
});

test('speech: the speech in its debate section, in order, with the credit', async () => {
  const res = await get(speech.onRequestGet, `/_api/speeches/speech?body=seanad&id=${encodeURIComponent('seanad/2019-05-02/spk_5')}`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.speech.id, 'seanad/2019-05-02/spk_5');
  assert.equal(body.title, 'Neutrality: Motion');
  assert.deepEqual(body.section.map((s) => s.id), ['seanad/2019-05-02/spk_4', 'seanad/2019-05-02/spk_5', 'seanad/2019-05-02/spk_6']);
  assert.equal(body.truncated, false);
  assert.equal(body.credit, CREDITS.oireachtas.credit);
  assert.equal((await get(speech.onRequestGet, '/_api/speeches/speech?body=seanad&id=seanad/2019-05-02/spk_99')).status, 404);
  assert.equal((await get(speech.onRequestGet, '/_api/speeches/speech?body=seanad&id=dail/2019-05-02/spk_1')).status, 400);
});

test('meta: figures, speakers with person links, parties, years; without a body, which chambers are loaded', async () => {
  const body = await (await get(meta.onRequestGet, '/_api/speeches/meta?body=seanad')).json();
  assert.equal(body.speeches, 18);
  assert.equal(body.speakers.length, 3);
  assert.equal(body.speakers.find((s) => s.key === 'p101847').personUrl, '/browse/#/persons/101847');
  assert.equal(body.speakers.find((s) => s.name === 'Frances Black').personUrl, null);
  assert.deepEqual(body.years.map((y) => y.year), [1985, 2019, 2026]);
  const bodies = await (await get(meta.onRequestGet, '/_api/speeches/meta')).json();
  assert.deepEqual(bodies.bodies.find((b) => b.body === 'seanad'), { body: 'seanad', loaded: true });
  assert.deepEqual(bodies.bodies.find((b) => b.body === 'dail'), { body: 'dail', loaded: false });
});
