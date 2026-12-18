#!/usr/bin/env node
/**
 * npm run build:licence-page -- write the per-source licence list on the Licence page from the
 * public source ledger.
 *
 * site/pages/about.html carries a region
 *
 *   <!-- licence:sources -->
 *   ...generated...
 *   <!-- /licence:sources -->
 *
 * which this fills from data/database/source-ledger.json, and a second region,
 *
 *   <!-- licence:standing --> ... <!-- /licence:standing -->
 *
 * the standing licences by publisher (data/database/provider-licences.json; owner decision D1),
 * which a map with no licence of its own takes. The ledger region: one block per rights value (the
 * ledger's OPEN_RIGHTS enum), in the order of RIGHTS below, each naming the licence, what it
 * lets a reader do, how to credit it, and the ledger's sources under it. The ledger lists only
 * sources whose content Civgraph may make public, so everything it names may be listed here.
 *
 * Every rights value the ledger may use must have wording in RIGHTS: a new value fails the build
 * rather than appearing on the page unexplained (the licence-page unit test holds this).
 *
 *   node scripts/build/build-licence-page.mjs           rewrite the region
 *   node scripts/build/build-licence-page.mjs --check   fail if the page is out of date
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const LEDGER = path.join(ROOT, 'data', 'database', 'source-ledger.json');
// The Licence section of the About page since 18 Dec 2026 (owner approval): /pages/licence redirects there.
export const PAGE = path.join(ROOT, 'site', 'pages', 'about.html');
export const REGION = /(<!-- licence:sources -->)[\s\S]*?(<!-- \/licence:sources -->)/;
/** The standing licences by publisher (data/database/provider-licences.json; owner decision D1, 29 Nov 2026). */
export const STANDING = path.join(ROOT, 'data', 'database', 'provider-licences.json');
export const STANDING_REGION = /(<!-- licence:standing -->)[\s\S]*?(<!-- \/licence:standing -->)/;

/**
 * Wording for each rights value, in page order. `credit` is the attribution line a reuser
 * gives; {publisher} is the source's publisher.
 * @type {Record<string, { title: string, url?: string, may: string, credit: string }>}
 */
export const RIGHTS = {
  'OGL-3.0': {
    title: 'Open Government Licence v3.0',
    url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
    may: 'Copy, publish, adapt and use commercially, as long as you credit the source.',
    credit: 'Contains public sector information licensed under the Open Government Licence v3.0. Source: {publisher}.',
  },
  'OPL-3.0': {
    title: 'Open Parliament Licence v3.0',
    url: 'https://www.parliament.uk/site-information/copyright-parliament/open-parliament-licence/',
    may: 'Copy, publish, adapt and use commercially, as long as you credit the source.',
    credit: 'Contains Parliamentary information licensed under the Open Parliament Licence v3.0. Source: {publisher}.',
  },
  'PSI-open': {
    title: 'Irish public sector information, open re-use terms',
    may: 'Re-use under the publisher\'s own terms, made under the Irish re-use of public sector information rules. Most are Creative Commons Attribution 4.0; the Houses of the Oireachtas use their own PSI licence. Check the publisher\'s terms before you reuse.',
    credit: 'Source: {publisher}, re-used under its public sector information terms.',
  },
  'CC-BY-4.0': {
    title: 'Creative Commons Attribution 4.0 (CC BY 4.0)',
    url: 'https://creativecommons.org/licenses/by/4.0/',
    may: 'Copy, publish, adapt and use commercially, as long as you credit the source and say if you changed it.',
    credit: 'Source: {publisher}, licensed under CC BY 4.0.',
  },
  'CC-BY-SA': {
    title: 'Creative Commons Attribution-ShareAlike (CC BY-SA)',
    url: 'https://creativecommons.org/licenses/by-sa/4.0/',
    may: 'Copy, publish, adapt and use commercially, as long as you credit the source and release what you make from it under the same licence.',
    credit: 'Source: {publisher}, licensed under CC BY-SA.',
  },
  ODbL: {
    title: 'Open Database Licence (ODbL)',
    url: 'https://opendatacommons.org/licenses/odbl/1-0/',
    may: 'Copy, publish, adapt and use commercially, as long as you credit the source and release any adapted database under the ODbL.',
    credit: 'Source: {publisher}, licensed under the ODbL.',
  },
  CC0: {
    title: 'CC0 (no rights reserved)',
    url: 'https://creativecommons.org/publicdomain/zero/1.0/',
    may: 'Anything, with no conditions. A credit is still appreciated.',
    credit: 'Source: {publisher} (CC0).',
  },
  'public-domain': {
    title: 'Public domain',
    may: 'Anything, with no conditions.',
    credit: 'Source: {publisher} (public domain).',
  },
  'crown-copyright-expired': {
    title: 'Crown copyright, expired',
    may: 'Anything: the copyright has run out. Civgraph claims no copyright in its scans of these works.',
    credit: 'Source: {publisher}.',
  },
  'copyright-expired': {
    title: 'State copyright, expired',
    may: 'Anything: the copyright has run out. Civgraph claims no copyright in its scans of these works.',
    credit: 'Source: {publisher}.',
  },
  'open-other': {
    title: 'Other open licence (named by the publisher)',
    may: 'Free reuse under the publisher\'s own open licence, which usually asks for a credit in a set form. Follow the link to its terms.',
    credit: 'As the publisher\'s licence requires. Source: {publisher}.',
  },
  'used-with-credit': {
    title: 'Used with credit to the compiler',
    may: 'Not an open licence. Civgraph uses these results with credit to their compiler; each contest that uses them names them among its sources. Ask the compiler before you reuse their compilation.',
    credit: 'Source: {publisher}.',
  },
  // An archive Civgraph links to and takes no facts from (owner, 5 Dec 2026): its items are not
  // Civgraph's to license, and a link to one is not a citation.
  'linked-only': {
    title: 'Linked to, not a source of facts',
    may: 'Not a licence. Civgraph links to the items these archives hold and keeps no copy; it takes no results, names or dates from them. The items stay under the archive\'s and their makers\' own terms: ask the archive before you reuse them.',
    credit: 'Link to the item on {publisher}.',
  },
  'own-work': {
    title: 'Civgraph\'s own work and contributed work',
    may: 'CC BY 4.0, unless the map or record names another licence: see "Civgraph\'s own work" and "Where a record says otherwise" above.',
    credit: 'Civgraph (civgraph.net) and its named contributors.',
  },
};

/** @param {unknown} s */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The generated region's inner HTML.
 * @param {{ asOf?: string, sources: Array<{ id: string, name: string, publisher: string, url?: string, rights: string }> }} ledger
 */
export function renderSources(ledger) {
  const unknown = [...new Set(ledger.sources.map((s) => s.rights))].filter((r) => !RIGHTS[r]);
  if (unknown.length) throw new Error(`source ledger rights with no wording in RIGHTS: ${unknown.join(', ')}`);
  const lines = [
    `<p class="manifest-status">Generated from the public source ledger (<code>data/database/source-ledger.json</code>), as of ${esc(ledger.asOf || '')}: ${ledger.sources.length} sources.</p>`,
  ];
  for (const [rights, w] of Object.entries(RIGHTS)) {
    const group = ledger.sources.filter((s) => s.rights === rights)
      .sort((a, b) => a.name.localeCompare(b.name, 'en'));
    // h4: the list sits under "Material from other sources" (h3) in the About page's Licence section.
    if (!group.length) continue;
    const title = w.url ? `<a href="${esc(w.url)}" rel="noopener noreferrer" target="_blank">${esc(w.title)}</a>` : esc(w.title);
    lines.push(`<h4 id="rights-${esc(rights.toLowerCase())}">${title}</h4>`);
    lines.push(`<p>${esc(w.may)} Credit: <em>${esc(w.credit.replace('{publisher}', 'the publisher named below'))}</em></p>`);
    lines.push('<ul class="sources-list">');
    for (const s of group) {
      const name = s.url ? `<a href="${esc(s.url)}" rel="noopener noreferrer" target="_blank">${esc(s.name)}</a>` : esc(s.name);
      lines.push(`<li><strong>${name}</strong><span>${esc(s.publisher)}</span></li>`);
    }
    lines.push('</ul>');
  }
  return lines.join('\n');
}

/** The usual name of a licence folded, so "OGL-3.0" and "Open Government Licence v3.0" agree. @param {string} name */
function licenceKind(name) {
  const f = name.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[\s-]+/g, ' ').trim();
  if (/^(ogl|open government licence)( v?3(\.0)?)?$/.test(f)) return 'ogl';
  if (/^(cc by sa|creative commons attribution sharealike)( 4(\.0)?)?$/.test(f)) return 'cc by sa';
  if (/^(cc by|creative commons attribution)( 4(\.0)?)?$/.test(f)) return 'cc by';
  return f;
}

/**
 * The standing licences region's inner HTML: one row per table entry, with the publishers it
 * covers, its licence, what it applies to and the publisher's own licence statement it was checked
 * against. Each row's id is "standing-<entry id>", where a Browse map page's licence link points.
 * @param {import('../lib/provider-licences.mjs').StandingTable} table
 */
export function renderStanding(table) {
  const rows = (table.providers || []).map((entry) => {
    const terms = entry.licenceUrl || Object.entries(RIGHTS).find(([key, w]) => [key, w.title].some((n) => licenceKind(n) === licenceKind(entry.licence)))?.[1].url;
    const licence = terms ? `<a href="${esc(terms)}" rel="noopener noreferrer" target="_blank">${esc(entry.licence)}</a>` : esc(entry.licence);
    const cites = (entry.citations || []).map((c) => (c.url ? `<a href="${esc(c.url)}" rel="noopener noreferrer" target="_blank">${esc(c.label)}</a>` : esc(c.label))).join('; ');
    return `<tr id="standing-${esc(entry.id)}"><th scope="row">${esc(entry.names.join(', '))}</th><td>${licence}</td><td>${esc(entry.appliesTo || '')}</td><td>${cites}${entry.checked ? ` (checked ${esc(entry.checked)})` : ''}</td></tr>`;
  });
  return [
    '<h4 id="standing-licences">Standing licences by publisher</h4>',
    `<p>A map that records no licence of its own is under its publisher's standing licence below, where the map comes from that publisher's open data; a later edition of a map is under the licence of the map it was made from. A map made by publishers under different licences is under each of them, and its page names each licence with the publisher it covers. A map made from another's map, such as one assembled from Paddy Matthews' district electoral divisions, is under its maker's licence and names its source's licence beside the source. A map with a publisher not listed here, or not from that publisher's open data, names none until it is reviewed. As of ${esc(table.asOf || '')}.</p>`,
    '<div class="table-scroll" tabindex="0" role="region" aria-labelledby="standing-licences"><table>',
    '<thead><tr><th scope="col">Publisher</th><th scope="col">Licence</th><th scope="col">Applies to</th><th scope="col">The publisher\'s licence statement</th></tr></thead>',
    `<tbody>${rows.join('')}</tbody>`,
    '</table></div>',
  ].join('\n');
}

/**
 * The page with its regions replaced.
 * @param {string} page
 * @param {Parameters<typeof renderSources>[0]} ledger
 * @param {Parameters<typeof renderStanding>[0] | null} [standing]  the standing licences, for the
 *   <!-- licence:standing --> region (left as it is without them)
 */
export function stamp(page, ledger, standing = null) {
  if (!REGION.test(page)) throw new Error('site/pages/about.html has no <!-- licence:sources --> ... <!-- /licence:sources --> region');
  const eol = page.includes('\r\n') ? '\r\n' : '\n';
  let out = page.replace(REGION, (/** @type {string} */ _, /** @type {string} */ open, /** @type {string} */ close) => `${open}\n${renderSources(ledger)}\n${close}`.replace(/\n/g, eol));
  if (standing) {
    if (!STANDING_REGION.test(out)) throw new Error('site/pages/about.html has no <!-- licence:standing --> ... <!-- /licence:standing --> region');
    out = out.replace(STANDING_REGION, (/** @type {string} */ _, /** @type {string} */ open, /** @type {string} */ close) => `${open}\n${renderStanding(standing)}\n${close}`.replace(/\n/g, eol));
  }
  return out;
}

function main() {
  const check = process.argv.includes('--check');
  if (!existsSync(PAGE)) { console.error('FAIL: site/pages/about.html does not exist'); process.exit(1); }
  const ledger = JSON.parse(readFileSync(LEDGER, 'utf8'));
  const standing = JSON.parse(readFileSync(STANDING, 'utf8'));
  const before = readFileSync(PAGE, 'utf8');
  let after;
  try { after = stamp(before, ledger, standing); } catch (error) { console.error(`FAIL: ${/** @type {Error} */ (error).message}`); process.exit(1); }
  if (check) {
    if (after !== before) {
      console.error('FAIL: site/pages/about.html does not match the source ledger; run npm run build:licence-page');
      process.exit(1);
    }
    console.log('PASS: the Licence page lists the source ledger as it stands.');
    return;
  }
  if (after !== before) writeFileSync(PAGE, after);
  console.log(after !== before ? 'Wrote site/pages/about.html' : 'site/pages/about.html already current.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
