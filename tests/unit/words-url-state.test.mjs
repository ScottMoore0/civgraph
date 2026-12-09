// The word counts' address (site/apps/lawmakers/words-url-state.js; Words in parliament's url-state.js
// until 9 Dec 2026): the counts' language is its own ?speech=, with ?lang= left to the interface
// language and old ?lang=ga links still read; and the whole state, read and written.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseQuery, readSpeech, readWordsState, speechParts, tokens, wordsDataRoot, wordsDefaults, wordsQuery } from '../../site/apps/lawmakers/words-url-state.js';

const q = (/** @type {string} */ s) => new URLSearchParams(s);

test('?speech= is the counts\' language; anything but ga is English', () => {
  assert.deepEqual(readSpeech(q('speech=ga'), false), { speech: 'ga', legacy: false });
  assert.deepEqual(readSpeech(q('speech=ga'), true), { speech: 'ga', legacy: false });
  assert.deepEqual(readSpeech(q('speech=fr'), false), { speech: 'en', legacy: false });
  assert.deepEqual(readSpeech(q('q=housing'), false), { speech: 'en', legacy: false });
});

test('an old ?lang=ga link is read as Irish counts while the interface runtime is off', () => {
  assert.deepEqual(readSpeech(q('q=gaeilge&lang=ga'), false), { speech: 'ga', legacy: true });
  assert.deepEqual(readSpeech(q('lang=sco'), false), { speech: 'en', legacy: false });
});

test('with the interface runtime on, ?lang= is only the interface language', () => {
  assert.deepEqual(readSpeech(q('q=gaeilge&lang=ga'), true), { speech: 'en', legacy: false });
  // ?speech= wins over an old ?lang= either way.
  assert.deepEqual(readSpeech(q('speech=en&lang=ga'), false), { speech: 'en', legacy: false });
});

test('the address writes ?speech=ga, keeps the interface ?lang= and drops an old one', () => {
  assert.deepEqual(speechParts('en', q(''), false), []);
  assert.deepEqual(speechParts('ga', q(''), false), ['speech=ga']);
  // An old link's ?lang=ga, read as the counts' language, is rewritten.
  assert.deepEqual(speechParts('ga', q('lang=ga'), false), ['speech=ga']);
  // The interface runtime's ?lang= stays, whatever the counts' language.
  assert.deepEqual(speechParts('en', q('lang=ga'), true), ['lang=ga']);
  assert.deepEqual(speechParts('ga', q('lang=sco'), true), ['speech=ga', 'lang=sco']);
});

test('the round trip: what the page writes, it reads back the same', () => {
  for (const runtime of [false, true]) {
    for (const speech of /** @type {const} */ (['en', 'ga'])) {
      const written = q(speechParts(speech, q(runtime ? 'lang=ga' : ''), runtime).join('&'));
      assert.equal(readSpeech(written, runtime).speech, speech, `${speech}, runtime ${runtime}`);
    }
  }
});

test('the view reads and writes its address only through words-url-state.js', () => {
  const app = readFileSync('site/apps/lawmakers/words.js', 'utf8');
  assert.match(app, /from '\.\/words-url-state\.js'/);
  assert.doesNotMatch(app, /new URLSearchParams|get\('lang'\)|'lang=' \+/);
  assert.doesNotMatch(readFileSync('site/apps/lawmakers/words-view.js', 'utf8'), /name="lang"/);
});

test('terms are tokenised as the counts were, each once', () => {
  assert.deepEqual(tokens('Home Rule, O’Brien'), ['home', 'rule', "o'brien"]);
  assert.deepEqual(parseQuery('Partition, home  rule,partition, , ÉIRE'), [{ term: 'partition', n: 1 }, { term: 'home rule', n: 2 }, { term: 'éire', n: 1 }]);
});

test('every chamber: the state an address gives, and the address a state gives, defaults left out', () => {
  const d = wordsDefaults(null);
  assert.deepEqual(d.b, ['dail', 'seanad', 'commons', 'nia', 'lords']);
  assert.deepEqual(readWordsState('', null, false), d);
  assert.equal(wordsQuery(d, null, '', false), '');
  const s = readWordsState('?q=partition,home+rule&b=dail,nia&split=party&pb=nia&sm=2&from=1990&to=2020&t=1&sort=rate&sb=nia', null, false);
  assert.deepEqual(s.q, ['partition', 'home rule']);
  assert.deepEqual(s.b, ['dail', 'nia']);
  assert.equal(s.cb, 'nia', 'the comparison follows the party chamber when the address names none');
  assert.equal(wordsQuery(s, null, '', false), '?q=partition,home+rule&b=dail,nia&split=party&pb=nia&cb=nia&sm=2&from=1990&to=2020&t=1&sort=rate&sb=nia');
  assert.deepEqual(readWordsState(wordsQuery(s, null, '', false), null, false), s, 'round trip');
  // Nonsense is dropped, not kept.
  assert.deepEqual(readWordsState('?b=stormont&split=x&pb=zz&sm=4&from=1700&t=9&sort=y&sb=zz', null, false), d);
  // ?data= stays in the address; the shards are then read from there.
  assert.equal(wordsQuery(d, null, '?data=http%3A%2F%2Flocalhost%3A8080', false), '?data=http%3A%2F%2Flocalhost%3A8080');
  assert.equal(wordsDataRoot('?data=http%3A%2F%2Flocalhost%3A8080', 'https://data.example'), 'http://localhost:8080/data/parliament/words/');
  assert.equal(wordsDataRoot('', 'https://data.example'), 'https://data.example/data/parliament/words/');
});

test('a chamber\'s page: the chamber is the default, so its own address needs no ?b=, ?pb= or ?cb=', () => {
  const d = wordsDefaults('nia');
  assert.deepEqual([d.b, d.pb, d.cb], [['nia'], 'nia', 'nia']);
  const s = readWordsState('?q=housing&split=party', 'nia', false);
  assert.deepEqual([s.b, s.pb, s.cb], [['nia'], 'nia', 'nia']);
  assert.equal(wordsQuery(s, 'nia', '', false), '?q=housing&split=party');
  // Other chambers added to compare are written, and read back.
  const more = { ...s, b: ['dail', 'nia'] };
  assert.equal(wordsQuery(more, 'nia', '', false), '?q=housing&b=dail,nia&split=party');
  assert.deepEqual(readWordsState(wordsQuery(more, 'nia', '', false), 'nia', false), more);
  // An unknown chamber code is no chamber: the defaults are every chamber's.
  assert.deepEqual(wordsDefaults('stormont'), wordsDefaults(null));
});

test('an old ?lang=ga link is read as Irish counts and written back as ?speech=ga', () => {
  const s = readWordsState('?q=gaeilge&lang=ga', null, false);
  assert.equal(s.lang, 'ga');
  assert.equal(wordsQuery(s, null, '?q=gaeilge&lang=ga', false), '?q=gaeilge&speech=ga');
  // With the interface runtime on, ?lang= is the interface's and stays.
  const ui = readWordsState('?q=gaeilge&lang=ga', null, true);
  assert.equal(ui.lang, 'en');
  assert.equal(wordsQuery(ui, null, '?q=gaeilge&lang=ga', true), '?q=gaeilge&lang=ga');
});
