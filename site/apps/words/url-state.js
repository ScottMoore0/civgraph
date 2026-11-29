/**
 * Words in parliament: the counts' language in the address (pure; tested in
 * tests/unit/words-url-state.test.mjs).
 *
 * The page counts English and Irish speech apart. Its own parameter for that is ?speech=ga.
 * ?lang= is the site's interface language (site/assets/i18n/i18n.js) and means nothing else
 * here. Links written before 29 November 2026 carried the counts' language as ?lang=ga: the
 * page still reads that old form, and the address is then rewritten to ?speech=ga. The old form
 * is read only while the interface-language runtime is off: with it on, ?lang= is the
 * interface's (the runtime writes it), and without it ?lang= has no other meaning on this page.
 */

/** The page's parameter for the counts' language. */
export const SPEECH_PARAM = 'speech';
/** The site's interface-language parameter, which old links of this page used for the counts. */
export const INTERFACE_PARAM = 'lang';

/** @typedef {'en' | 'ga'} SpeechLanguage the counts' language: English or Irish speech */

/**
 * @param {URLSearchParams} params the page's query
 * @param {boolean} interfaceRuntime whether the interface-language runtime is on this page
 * @returns {{ speech: SpeechLanguage, legacy: boolean }} the counts' language, and whether it came from the old ?lang= form
 */
export function readSpeech(params, interfaceRuntime) {
  const v = params.get(SPEECH_PARAM);
  if (v !== null) return { speech: v === 'ga' ? 'ga' : 'en', legacy: false };
  if (!interfaceRuntime && params.get(INTERFACE_PARAM) === 'ga') return { speech: 'ga', legacy: true };
  return { speech: 'en', legacy: false };
}

/**
 * The address parts for the counts' language and the interface language, in that order.
 * @param {string} speech the counts' language
 * @param {URLSearchParams} params the page's current query (the interface's ?lang= is kept from it)
 * @param {boolean} interfaceRuntime whether the interface-language runtime is on this page
 * @returns {string[]} `name=value` parts (English counts are the default and not written)
 */
export function speechParts(speech, params, interfaceRuntime) {
  /** @type {string[]} */
  const parts = [];
  if (speech === 'ga') parts.push(SPEECH_PARAM + '=ga');
  // Without the runtime, a ?lang= left in the address is an old link's: it is dropped.
  const ui = interfaceRuntime ? params.get(INTERFACE_PARAM) : null;
  if (ui) parts.push(INTERFACE_PARAM + '=' + encodeURIComponent(ui));
  return parts;
}
