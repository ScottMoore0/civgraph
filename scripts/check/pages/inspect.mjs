/**
 * What is wrong with a page, from its HTML alone (scripts/check/pages.mjs). Pure. Each fault names a
 * rule and quotes what a reader would see; the links are handed back for the runner to follow.
 */
import { textOf } from '../screen/read-html.mjs';

/** @typedef {{ rule: string, detail: string }} Fault */

const HEADING = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g;
/** What counts as something under a heading besides words: a picture, a control, or a box a script fills. */
const MEDIA = /<(?:img|svg|canvas|iframe|video|audio|input|select|textarea|button|object)\b|\bdata-(?:island|lazy|src|fill|mount)\b|aria-live=|aria-busy=/;
/** Code's words, which no reader should see. */
const CODE_WORDS = /(?<!\b(?:is|are|was|were|be|left) )\bundefined\b|\bNaN\b|\[object \w+\]|Invalid Date|\bInfinity\b|&(?:amp|lt|gt|quot|#39);|\$\{|\{\{|(?<![\w/])\{[a-z][\w.]*\}/;
/** UTF-8 read as Windows-1252 ("Ã©", "â€™"), and the replacement character. */
const MOJIBAKE = /Ã[\u0080-\u00bf]|â€|Â[\u00a0-\u00bf]|\ufffd/;

/** @param {string} text @param {RegExpExecArray} m */
const around = (text, m) => text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40);

/** The page's own part: its body without scripts, styles, templates and the citation blocks (BibTeX has braces of its own). @param {string} html */
export const bodyOf = (html) => (/<body\b[^>]*>([\s\S]*)<\/body>/.exec(html)?.[1] ?? html)
  .replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|template|noscript|pre)\b[\s\S]*?<\/\1>/g, '');

/**
 * Headings with nothing under them: neither words nor media before the next heading of the same or
 * a higher level, or before the element that holds the heading ends.
 * @param {string} body @returns {string[]}
 */
export function emptyHeadings(body) {
  const heads = [...body.matchAll(HEADING)].map((m) => ({ level: Number(m[1]), text: textOf(/** @type {string} */ (m[2])), at: m.index, end: m.index + m[0].length }));
  return heads.filter((h, i) => {
    const next = heads.slice(i + 1).find((n) => n.level <= h.level);
    const under = body.slice(h.end, next ? next.at : body.length);
    return h.level > 1 && !textOf(under) && !MEDIA.test(under);
  }).map((h) => h.text || '(no words)');
}

/** @param {string} html @returns {{ faults: Fault[], links: string[] }} */
export function inspectPage(html) {
  /** @type {Fault[]} */
  const faults = [];
  const fault = (/** @type {string} */ rule, /** @type {string} */ detail) => faults.push({ rule, detail: detail.replace(/\s+/g, ' ').slice(0, 200) });
  const body = bodyOf(html);
  const main = /<main\b[^>]*>([\s\S]*)<\/main>/.exec(body)?.[1] ?? body;
  const text = textOf(main);

  const title = textOf(/<title>([\s\S]*?)<\/title>/.exec(html)?.[1] || '');
  if (!title) fault('title', 'no title');
  const h1 = [...main.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => textOf(/** @type {string} */ (m[1])));
  if (h1.length !== 1 || !h1[0]) fault('h1', `${h1.length} main headings: ${h1.join(' | ')}`);
  for (const [rule, pattern, words] of /** @type {Array<[string, RegExp, string]>} */ ([['code-words', CODE_WORDS, text], ['code-words', CODE_WORDS, title], ['mojibake', MOJIBAKE, text]])) {
    const m = pattern.exec(words);
    if (m) fault(rule, around(words, m));
  }
  for (const heading of emptyHeadings(main)) fault('empty-heading', heading);
  for (const m of main.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/g)) {
    const inner = /** @type {string} */ (m[1]);
    if (/<thead/.test(inner) && !/<td\b/.test(inner)) fault('empty-table', textOf(inner));
  }
  for (const m of main.matchAll(/<(section|ul|ol|dl)\b([^>]*)>\s*<\/\1>/g)) if (!/hidden|data-|aria-live|\bid=/.test(String(m[2])) && !/\shidden>$/.test(main.slice(0, m.index))) fault('empty-element', m[0]);
  for (const m of body.matchAll(/<img\b([^>]*)>/g)) if (!/\bsrc="[^"]+"/.test(String(m[1])) || !/\balt=/.test(String(m[1]))) fault('image', m[0]);

  /** @type {Set<string>} */
  const ids = new Set();
  for (const m of body.matchAll(/\sid="([^"]*)"/g)) { const id = textOf(String(m[1])); if (ids.has(id)) fault('duplicate-id', id); ids.add(id); }
  /** @type {string[]} */
  const links = [];
  for (const m of body.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)) {
    const attrs = String(m[1]);
    const href = /\bhref="([^"]*)"/.exec(attrs)?.[1];
    if (href === undefined) continue;
    const to = textOf(href);
    if (!textOf(String(m[2])) && !/aria-label="[^"]+"|title="[^"]+"/.test(attrs) && !/<(?:img|svg)\b/.test(String(m[2])) && !/visually-hidden/.test(String(m[2]))) fault('link-words', `a link to ${to} has no words`);
    if (!to || /undefined|null$|\[object|NaN/.test(to)) fault('link', `"${textOf(String(m[2]))}" goes to "${to}"`);
    else if (to.startsWith('#')) { if (to.length > 1 && !ids.has(decodeURIComponent(to.slice(1)))) fault('link-in-page', `${to}: no such place on the page`); }
    else links.push(to);
  }
  return { faults, links };
}
