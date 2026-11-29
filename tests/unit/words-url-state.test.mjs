// Words in parliament's counts' language in the address (site/apps/words/url-state.js): its own
// ?speech=, with ?lang= left to the interface language, and old ?lang=ga links still read.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readSpeech, speechParts } from '../../site/apps/words/url-state.js';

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

test('the page reads and writes the counts\' language only through url-state.js', () => {
  const app = readFileSync('site/apps/words/words.js', 'utf8');
  assert.match(app, /import \{ readSpeech, speechParts \} from '\.\/url-state\.js'/);
  assert.doesNotMatch(app, /get\('lang'\)|'lang=' \+/);
  assert.doesNotMatch(readFileSync('site/apps/words/index.html', 'utf8'), /name="lang"/);
});
