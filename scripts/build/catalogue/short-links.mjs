/**
 * The short addresses of the catalogue's rows and maps, by their IDs in Phelim Birch's document:
 * /maps/provinces-current opens that map as its long address does (owner, 26 Dec 2026). They are a
 * block of static rules in site/_redirects, written by build-catalogue.mjs from each `shortId`; the
 * long addresses, and every map's own id, keep working.
 */
import { parseRedirects } from '../../lib/pages-redirects.mjs';

const START = '# <short-links>';
const END = '# </short-links>';
const HEAD = [
  START,
  '# Written by scripts/build/catalogue/build-catalogue.mjs (short-links.mjs): the ID of each row and',
  '# map in Phelim Birch\'s document is its short address (owner, 26 Dec 2026). 302, as the sections\'',
  '# short addresses are. The block stays above every splat rule: Pages counts a rule after one as dynamic.',
];

/**
 * @typedef {{ id: string, shortId?: string | undefined, members: { id: string }[], local?: { id: string }[] | undefined }} LinkedRow
 */

/**
 * Each short address and where it leads.
 * @param {readonly LinkedRow[]} series @param {Readonly<Record<string, { shortId?: string | undefined }>>} maps
 * @returns {[string, string][]}
 */
export function shortLinks(series, maps) {
  return series.flatMap((s) => /** @type {[string, string][]} */ ([
    ...(s.shortId ? [[s.shortId, `/maps/#cat=series/${s.id}`]] : []),
    ...[...s.members, ...(s.local || [])].flatMap((m) => (maps[m.id]?.shortId ? [[maps[m.id]?.shortId, `/maps/#layers=${m.id}&cat=series/${s.id}/${m.id}`]] : [])),
  ]));
}

/**
 * site/_redirects with its short-links block written anew.
 * @param {string} text @param {readonly [string, string][]} links @returns {string}
 */
export function withShortLinks(text, links) {
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const at = text.indexOf(START);
  const end = text.indexOf(END);
  if (at < 0 || end < at) throw new Error(`site/_redirects has no ${START} block`);
  const before = text.slice(0, at);
  const after = text.slice(end + END.length);
  if (/^[^#\s]*\*/m.test(before)) throw new Error('the short-links block of site/_redirects must stay above every splat rule');
  const taken = new Set(parseRedirects(`${before}\n${after}`).map((r) => r.from));
  const width = Math.max(0, ...links.map(([id]) => id.length)) + '/maps/'.length + 1;
  const rules = links.flatMap(([id, to]) => [`/maps/${id}`, `/maps/${id}/`].map((from) => {
    if (taken.has(from)) throw new Error(`the short address ${from} is already a rule of site/_redirects`);
    return `${from.padEnd(width)}  ${to}  302`;
  }));
  return before + [...HEAD, ...rules, END].join(nl) + after;
}
