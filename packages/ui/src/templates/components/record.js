/**
 * The record-page anatomy (Browse phase 2): numbered references, the infobox, statements, a
 * timeline strip, what links here, previous and next, the record header, a folded section, the
 * two-column layout, and the breadcrumb's JSON-LD.
 *
 * Each renders the facts it is given and composes no sentences. Its own words (headings, "Show
 * all", "in all") are interface text, keyed in the Browse strings for translation. Each returns
 * html`` (escaped by default), or '' when it has nothing to show, and matches a stylesheet in
 * assets/ui/components/ (record.css holds the header, section and layout parts).
 */
import { attrs, html, join, raw } from '../../../../core/src/html.js';
import { numberText, safeUrl } from '../../../../core/src/format.js';
import { citationLine, link, present } from './parts.js';

/**
 * @typedef {import('../../../../core/src/html.js').Interpolation} Interpolation
 * @typedef {import('../../../../core/src/html.js').SafeHtml} SafeHtml
 * @typedef {import('./parts.js').Citation} Citation
 * @typedef {readonly (number | null | undefined)[] | null | undefined} RefNumbers
 *   reference numbers from createRefs().cite(); null and repeats are left out
 * @typedef {{ cite: (citation: Citation | null | undefined) => number | null, items: () => Citation[] }} Refs
 * @typedef {'preferred' | 'normal' | 'deprecated'} StatementRank
 * @typedef {'won' | 'lost' | 'held' | 'event'} TimelineState
 *   won and held draw a filled dot, lost a hollow one, event a small square
 * @typedef {{ href?: string | null | undefined, label: Interpolation }} NavLink
 */

/**
 * Civgraph's own index cited as a source: the compiled-records line, or a Browse page or file.
 * @param {Citation} citation
 */
const ownIndex = (citation) => /compiled in civgraph/i.test(`${citation.label || ''} ${citation.url || ''}`)
  || /^\/(data\/)?browse\//.test(String(citation.url || ''));

/**
 * A note that quotes a book, as one key for all the book's pages: "Potter, First Citizens (2007), p. 259" with the note
 * “the list is …” (p. 250). '' for a note with no quotation, which may be about the page itself ("Consecrated: 1809").
 * @param {Citation} citation
 */
const bookQuotation = ({ label, note }) => (/“/.test(note || '') ? `${String(label || '').replace(/, pp?\. .*$/, '')}\u0000${note}` : '');

/**
 * A page's numbered reference list. cite() numbers a citation from 1, once: the same URL, or
 * with no URL the same label and note, gets the number it had. A quotation from a book is on the first
 * reference to it only, not on every page of the book the record cites. A citation with neither label nor
 * URL, or one that is Civgraph's own index, gets null (nothing to number).
 * @returns {Refs}
 */
export function createRefs() {
  /** @type {Citation[]} */
  const list = [];
  /** @type {Map<string, number>} */
  const numbers = new Map();
  /** @type {Map<string, string>} a book's quotation: the key of the reference that shows it */
  const quoted = new Map();
  return {
    cite(citation) {
      if (!citation || (!citation.label && !citation.url) || ownIndex(citation)) return null;
      const keyOf = (/** @type {string} */ note) => (citation.url ? `u ${citation.url}` : `l ${citation.label}\u0000${note}`);
      const quotation = bookQuotation(citation);
      const shown = quoted.get(quotation);
      const repeats = shown !== undefined && shown !== keyOf(citation.note || '');
      const key = keyOf(repeats ? '' : citation.note || '');
      const known = numbers.get(key);
      if (known) return known;
      const { note, ...rest } = citation;
      list.push(repeats || note === undefined ? rest : { ...rest, note });
      numbers.set(key, list.length);
      if (quotation && !repeats) quoted.set(quotation, key);
      return list.length;
    },
    items: () => list.slice(),
  };
}

/**
 * The reference marks after a value: [1][3], each a link to its entry in refList().
 * @param {RefNumbers} numbers
 * @param {{ max?: number }} [options]  max: in a narrow column, the first `max` marks and "{n} more", a link to the
 *   references (a party leader is cited to 25 articles); the page's statements keep them all
 */
export function refMarks(numbers, { max = Infinity } = {}) {
  const all = [...new Set((numbers || []).filter((n) => Number.isInteger(n) && Number(n) > 0))];
  if (!all.length) return '';
  const shown = all.length > max + 1 ? all.slice(0, max) : all;
  const rest = all.length - shown.length;
  return html`<sup class="cg-ref">${shown.map((n) => html`<a href="#ref-${n}">[${n}]</a>`)}${rest ? html` <a href="#references">${rest} more</a>` : ''}</sup>`;
}

/**
 * The numbered references, each item id="ref-N" (N its number from cite()).
 * @param {Refs | readonly Citation[] | null | undefined} refs
 * @param {{ title?: Interpolation, then?: { from: number, title: Interpolation } }} [options]
 *   then: a second heading before reference number `from` (a map's "Further sources"), the numbers running on
 */
export function refList(refs, { title = 'References', then } = {}) {
  const items = refs ? ('items' in refs && typeof refs.items === 'function' ? refs.items() : /** @type {readonly Citation[]} */ (refs)) : [];
  if (!items.length) return '';
  const list = (/** @type {readonly Citation[]} */ part, /** @type {number} */ start) => html`<ol class="cg-citations"${attrs({ start: start > 1 ? String(start) : null })}>${part.map((item, i) => html`<li id="ref-${start + i}">${citationLine(item)}</li>`)}</ol>`;
  const at = then && then.from > 1 && then.from <= items.length ? then.from : 0;
  return html`<section class="cg-reflist" aria-labelledby="references"><h2 id="references">${title}</h2>${at && then ? html`${list(items.slice(0, at - 1), 1)}<h3>${then.title}</h3>${list(items.slice(at - 1), at)}` : list(items, 1)}</section>`;
}

/**
 * The record's key facts beside the main column. Rows with an empty value are left out (the
 * facts() rule); a row's refs are marked after its value.
 * @param {{ title?: Interpolation, label?: string, rows: readonly { label: Interpolation, value: Interpolation, refs?: RefNumbers, key?: boolean }[] | null | undefined, media?: Interpolation }} options
 *   label: the aside's accessible name (default the title when it is text, else "Summary");
 *   key: a row that stays at the top of a narrow screen's page with the media (ORDER_WHEN_NARROW)
 */
export function infobox({ title, label, rows, media }) {
  const shown = (rows || []).filter((row) => present(row.value));
  if (!shown.length) return '';
  const name = label || (typeof title === 'string' && title) || 'Summary';
  return html`<aside class="cg-infobox"${attrs({ 'aria-label': name })}>${present(title) ? html`<p class="cg-infobox__title">${title}</p>` : ''}${present(media) ? html`<div class="cg-infobox__media">${media}</div>` : ''}<dl>${shown.map((row) => html`<dt${attrs({ 'data-key': !!row.key })}>${row.label}</dt><dd${attrs({ 'data-key': !!row.key })}>${row.value}${refMarks(row.refs)}</dd>`)}</dl></aside>`;
}

/**
 * @typedef {object} StatementValue
 * @property {Interpolation} value
 * @property {readonly { label: Interpolation, value: Interpolation }[]} [qualifiers]
 * @property {RefNumbers} [refs]
 * @property {StatementRank} [rank]  normal when absent
 * @typedef {{ property: Interpolation, id?: string, values: readonly StatementValue[] }} StatementGroup
 */

/** @type {Readonly<Record<StatementRank, string>>} the words a rank is read out as */
const RANK_WORDS = Object.freeze({ preferred: 'preferred', normal: '', deprecated: 'deprecated' });

/** @param {StatementValue} item */
function statementValue(item) {
  const rank = item.rank && RANK_WORDS[item.rank] ? item.rank : null;
  const qualifiers = (item.qualifiers || []).filter((q) => present(q.value));
  return html`<li${attrs({ class: rank ? `cg-statement__value cg-statement__value--${rank}` : 'cg-statement__value' })}>${rank ? html`<span class="visually-hidden">${RANK_WORDS[rank]} </span>` : ''}<span class="cg-statement__text">${item.value}</span>${refMarks(item.refs)}${qualifiers.length ? html`<dl class="cg-statement__qualifiers">${qualifiers.map((q) => html`<div><dt>${q.label}</dt><dd>${q.value}</dd></div>`)}</dl>` : ''}</li>`;
}

/** @param {StatementGroup & { values: StatementValue[] }} group */
const statementGroup = (group) => html`<div class="cg-statement"${attrs({ id: group.id || null })}><h3 class="cg-statement__property">${group.property}</h3><ul>${group.values.map(statementValue)}</ul></div>`;

/**
 * Statements, grouped by property: each value with its qualifiers, reference marks and rank.
 * Groups past `limit` fold into "Show all N statements" (N counts every value shown).
 * @param {{ groups: readonly StatementGroup[] | null | undefined, limit?: number, title?: Interpolation }} options
 */
export function statements({ groups, limit = 8, title = 'Statements' }) {
  const shown = (groups || [])
    .map((g) => ({ ...g, values: (g.values || []).filter((v) => present(v.value)) }))
    .filter((g) => g.values.length);
  if (!shown.length) return '';
  const total = shown.reduce((n, g) => n + g.values.length, 0);
  const head = shown.slice(0, Math.max(0, limit));
  const rest = shown.slice(head.length);
  return html`<section class="cg-statements" aria-labelledby="statements"><h2 id="statements">${title}</h2>${head.map(statementGroup)}${rest.length ? html`<details class="cg-statements__more"><summary>Show all ${numberText(total)} statements</summary>${rest.map(statementGroup)}</details>` : ''}</section>`;
}

/**
 * @typedef {{ year: number | string, label: Interpolation, href?: string | null | undefined, state?: TimelineState }} TimelinePoint
 */

/**
 * A horizontal strip of dated points: an ordered list, by year, between first- and last-year
 * ticks. A point with an href is a link named "year: label". The strip scrolls inside itself
 * when it is wider than the page, so the page never scrolls sideways.
 * @param {{ label: string, points: readonly TimelinePoint[] | null | undefined }} options
 */
export function timeline({ label, points }) {
  const shown = (points || []).filter((p) => present(p.year) && Number.isFinite(Number(p.year)))
    .map((p, i) => ({ p, i }))
    .sort((a, b) => Number(a.p.year) - Number(b.p.year) || a.i - b.i)
    .map(({ p }) => p);
  const first = shown[0];
  const last = shown[shown.length - 1];
  if (!first || !last) return '';
  const states = new Set(['won', 'lost', 'held', 'event']);
  return html`<figure class="cg-timeline"${attrs({ 'aria-label': label })}><div class="cg-timeline__scroll" role="region" tabindex="0"${attrs({ 'aria-label': label })}><ol class="cg-timeline__points">${shown.map((p) => {
    const state = p.state && states.has(p.state) ? p.state : 'event';
    const body = html`<span class="cg-timeline__dot" aria-hidden="true"></span><span class="cg-timeline__year">${p.year}</span><span class="visually-hidden">: </span><span class="cg-timeline__label">${p.label}</span>`;
    const href = safeUrl(p.href);
    return html`<li class="cg-timeline__point cg-timeline__point--${state}">${href ? html`<a${attrs({ href })}>${body}</a>` : body}</li>`;
  })}</ol></div><p class="cg-timeline__axis" aria-hidden="true"><span>${first.year}</span>${shown.length > 1 ? html`<span>${last.year}</span>` : ''}</p></figure>`;
}

/**
 * @typedef {{ href: string, label: Interpolation, detail?: Interpolation }} BacklinkItem
 * @typedef {{ label: Interpolation, total?: number | null, items: readonly BacklinkItem[] }} BacklinkGroup
 *   total: how many records link here in all, which may exceed the items listed
 */

/** @param {BacklinkItem} item */
const backlinkItem = (item) => html`<li>${link(item.href, item.label)}${present(item.detail) ? html` <span class="cg-muted">${item.detail}</span>` : ''}</li>`;

/**
 * The records that link to this one, grouped by kind: the first `limit` of each group, the rest
 * under "Show all", and "N in all" when the group's total is more than it lists.
 * @param {{ groups: readonly BacklinkGroup[] | null | undefined, limit?: number, title?: Interpolation }} options
 */
export function backlinks({ groups, limit = 20, title = 'What links here' }) {
  const shown = (groups || []).filter((g) => g.items?.length);
  if (!shown.length) return '';
  return html`<section class="cg-backlinks" aria-labelledby="what-links-here"><h2 id="what-links-here">${title}</h2>${shown.map((g) => {
    const total = Math.max(Number(g.total) || 0, g.items.length);
    const head = g.items.slice(0, Math.max(0, limit));
    const rest = g.items.slice(head.length);
    return html`<div class="cg-backlinks__group"><h3>${g.label} <span class="cg-count">${numberText(total)}</span></h3><ul>${head.map(backlinkItem)}</ul>${rest.length ? html`<details class="cg-backlinks__more"><summary>Show all</summary><ul>${rest.map(backlinkItem)}</ul></details>` : ''}${total > g.items.length ? html`<p class="cg-backlinks__total">${numberText(total)} in all</p>` : ''}</div>`;
  })}</section>`;
}

/**
 * Links to the previous and next record of a series (rel="prev" and rel="next").
 * @param {{ label: string, previous?: NavLink | null, next?: NavLink | null }} options
 */
export function prevNext({ label, previous, next }) {
  /** @param {NavLink | null | undefined} to @param {'prev' | 'next'} rel @param {string} word */
  const one = (to, rel, word) => {
    const href = safeUrl(to?.href);
    return to && href ? html`<a${attrs({ class: `cg-prev-next__link cg-prev-next__link--${rel}`, href, rel })}><span class="cg-prev-next__dir">${word}</span> <span class="cg-prev-next__label">${to.label}</span></a>` : '';
  };
  const links = [one(previous, 'prev', 'Previous'), one(next, 'next', 'Next')];
  if (!links.some(Boolean)) return '';
  return html`<nav class="cg-prev-next"${attrs({ 'aria-label': label })}>${links}</nav>`;
}

/**
 * A list of values run on with a separator; a long one shows its first `shown`, the rest under
 * "Show all N" (one over is shown, not folded).
 * @param {readonly Interpolation[]} items
 * @param {{ shown?: number, separator?: Interpolation }} [options]
 */
export function foldedList(items, { shown = 3, separator = html`<br>` } = {}) {
  const all = items.filter((item) => present(item));
  if (all.length <= shown + 1) return join(all, separator);
  return html`${join(all.slice(0, shown), separator)}<details class="cg-fold"><summary>Show all ${numberText(all.length)}</summary><p>${join(all.slice(shown), separator)}</p></details>`;
}

/** The other names a header shows before it folds the rest (a party's spellings run to dozens). */
const ALIASES_SHOWN = 6;

/**
 * The record's heading block: one line of kicker (its type, shown after the title), h1, note and
 * actions; then the names it is also known as (a long list folds after ALIASES_SHOWN) and its
 * identifiers (label: value, linked when there is an href).
 * @param {{ kicker?: Interpolation, title: Interpolation, note?: Interpolation, titleHtml?: SafeHtml | null, aliases?: readonly (string | null | undefined)[] | null, ids?: readonly { label: Interpolation, value: Interpolation, href?: string | null | undefined }[] | null, actions?: readonly { href: string, label: Interpolation, primary?: boolean }[] | null, badges?: Interpolation }} options
 *   note: a few words beside the title (a list's count); titleHtml: markup the code wrote for the title (a SafeHtml), shown instead of title;
 *   badges: the pills under the identifiers, as badges() renders them
 */
export function recordHeader({ kicker, title, note, titleHtml, aliases, ids, actions, badges }) {
  const names = (aliases || []).filter((a) => present(a));
  const idRows = (ids || []).filter((row) => present(row.value));
  const buttons = (actions || []).filter((a) => safeUrl(a.href));
  const actionLine = buttons.length ? html`<p class="cg-record-header__actions">${buttons.map((a) => html`<a${attrs({ class: a.primary ? 'cg-button cg-button--primary' : 'cg-button', href: safeUrl(a.href) })}>${a.label}</a>`)}</p>` : '';
  return html`<header class="cg-record-header"><div class="cg-record-header__line">${present(kicker) ? html`<p class="cg-kicker">${kicker}</p>` : ''}<h1>${titleHtml || title}</h1>${present(note) ? html`<p class="cg-record-header__note">${note}</p>` : ''}${actionLine}</div>${names.length ? html`<div class="cg-aliases"><span class="cg-aliases__label">Also known as</span> ${foldedList(names, { shown: ALIASES_SHOWN, separator: ' · ' })}</div>` : ''}${idRows.length ? html`<p class="cg-ids"><span class="cg-ids__label">Identifiers</span> ${join(idRows.map((row) => html`<span class="cg-ids__item">${row.label}: ${row.href ? link(row.href, row.value) : row.value}</span>`), ' · ')}</p>` : ''}${badges}</header>`;
}

/**
 * A folded section of the main column: <details> whose <summary> holds the section's <h2> and
 * count. '' when the body is empty. `key` marks the page's key section, which stays open on a
 * phone (FOLD_ON_PHONES); without one, the first section of the main column is the key.
 * @param {{ id: string, title: Interpolation, count?: number | string | null, open?: boolean, key?: boolean, body: Interpolation, note?: Interpolation }} options
 */
export function recordSection({ id, title, count, open = true, key = false, body, note }) {
  const inner = html`${body}`.toString();
  if (!inner.trim()) return '';
  const counted = typeof count === 'number' ? numberText(count) : count;
  return html`<details class="cg-record-section"${attrs({ id, open, 'data-key': key })}><summary><h2>${title}${present(counted) ? html` <span class="cg-count">${counted}</span>` : ''}</h2></summary><div class="cg-record-section__body">${present(note) ? html`<p class="cg-record-section__note">${note}</p>` : ''}${html`${body}`}</div></details>`;
}

/**
 * The phone width below which a record page's long sections start folded: the width at which
 * tables become cards (table.css).
 */
export const FOLD_WIDTH = '37.5rem';

/**
 * Folds a record page's long sections on a phone (owner, 29 Nov 2026), placed after the page's
 * content so it runs before the page is first drawn. On a screen no wider than FOLD_WIDTH, each
 * open section taller than half the screen is closed, except the key section (data-key, else the
 * first of the main column) and the one the address's #fragment points into. The sections are
 * <details>: a reader opens and closes them without JavaScript; without it (or on a wider screen)
 * they stay as the server wrote them. It runs once, adds no listener and keeps no state.
 */
export const FOLD_ON_PHONES = `<script>(function(){try{var w=window,d=document;if(!w.matchMedia||!w.matchMedia('(max-width: ${FOLD_WIDTH})').matches)return;var r=d.querySelector('.cg-record');if(!r)return;var key=r.querySelector('details.cg-record-section[data-key]')||r.querySelector('.cg-record__main details.cg-record-section');var t=null;try{t=w.location.hash?d.getElementById(decodeURIComponent(w.location.hash.slice(1))):null;}catch(e){}var s=r.querySelectorAll('details.cg-record-section[open]'),limit=w.innerHeight/2;for(var i=0;i<s.length;i++){var x=s[i];if(x===key||(t&&x.contains(t)))continue;if(x.offsetHeight>limit)x.open=false;}}catch(e){}})();</script>`;

/** The width from which the infobox is a column beside the sections (record.css). */
export const COLUMNS_WIDTH = '60rem';

/**
 * Puts a person's or a party's elections near the top of the page where it has one column
 * (phones: owner, 15 Dec 2026; tablets and phones held sideways: 16 Dec 2026): on a screen
 * narrower than COLUMNS_WIDTH the infobox keeps its media and its key rows, then comes
 * the leading section (recordLayout's narrowLead), then the infobox's other rows, then the other
 * sections. The elements themselves move, so what is read and tabbed to is in the order seen and
 * each fact is on the page once. Where the leading section is taller than the screen, a link
 * above it goes to the facts below it, whichever way the screen is held. It runs as soon as the grid is parsed, before
 * FOLD_ON_PHONES, which then leaves the leading section open; a screen that is turned or resized
 * across the width gets the order of its new width. On paper, and without JavaScript, the page is as
 * the server wrote it: the whole infobox first.
 */
export const ORDER_WHEN_NARROW = `<script>(function(){try{
var w=window,d=document,main=d.querySelector('.cg-record__main[data-narrow-lead]'),lead=d.getElementById(main.getAttribute('data-narrow-lead'));
var box=d.querySelector('.cg-record__grid>.cg-infobox'),more=d.getElementById('more-facts'),jump=d.querySelector('.cg-record__more');
var list=box.querySelector('dl'),rows=Array.from(list.children),rest=rows.filter(function(e){return !e.hasAttribute('data-key');});
var home=lead.nextSibling,bare=rest.length===rows.length,wide=w.matchMedia('(min-width: ${COLUMNS_WIDTH}), print');
function link(){jump.hidden=more.hidden||lead.offsetHeight<=w.innerHeight;}
function order(){
var narrow=!wide.matches,focused=d.activeElement;
if(narrow){more.firstChild.append.apply(more.firstChild,rest);main.prepend(lead);}
else{list.append.apply(list,rows);main.insertBefore(lead,home);}
list.hidden=narrow&&bare;
box.hidden=narrow&&bare&&!box.querySelector('.cg-infobox__media');
more.hidden=!narrow||!rest.length;
link();
if(focused&&focused!==d.activeElement)focused.focus({preventScroll:true});
}
if(!wide.matches)order();
wide.addEventListener('change',order);
w.matchMedia('(orientation: portrait)').addEventListener('change',link);
}catch(e){}})();</script>`;

/**
 * The page: header, then the grid (the infobox and the main column), then what comes after
 * (statements, what links here, references). The infobox comes first in the markup, so it is
 * read and tabbed to first and sits above the main column on a narrow screen; from 960 px it is
 * the right-hand column, sticky.
 * @param {{ header: Interpolation, main: Interpolation, infobox?: Interpolation, after?: Interpolation, narrowLead?: string | null }} options
 *   narrowLead: the id of the main column's section that follows the infobox's key rows where
 *   the page has one column (ORDER_WHEN_NARROW); without one, or without an infobox, every
 *   screen has one order
 */
export function recordLayout({ header, main, infobox: aside, after, narrowLead }) {
  const side = present(aside) && String(html`${aside}`).trim() !== '';
  const lead = side && narrowLead ? narrowLead : null;
  // The narrow page's empty places: the link to the facts, and the box its other facts move to.
  const jump = lead ? html`<p class="cg-record__more" hidden><a href="#more-facts">More facts</a></p>` : '';
  const more = lead ? html`<aside class="cg-infobox" id="more-facts" aria-label="More facts" hidden><dl></dl></aside>` : '';
  return html`<article class="cg-record">${header}<div${attrs({ class: side ? 'cg-record__grid' : 'cg-record__grid cg-record__grid--single' })}>${side ? aside : ''}${jump}<div class="cg-record__main"${attrs({ 'data-narrow-lead': lead })}>${more}${main}</div></div>${lead ? raw(ORDER_WHEN_NARROW) : ''}${after}</article>`;
}

/**
 * A schema.org BreadcrumbList for the breadcrumb items (the sectionNav ones): each href made
 * absolute against origin; an item with no href (the page itself) has no `item`.
 * @param {readonly { href?: string | null | undefined, label: string }[] | null | undefined} items
 * @param {string} origin  the site origin, from @civgraph/config
 * @returns {{ '@context': string, '@type': 'BreadcrumbList', itemListElement: { '@type': 'ListItem', position: number, name: string, item?: string }[] }}
 */
export function breadcrumbJsonLd(items, origin) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: (items || []).map((it, i) => ({
      '@type': /** @type {const} */ ('ListItem'),
      position: i + 1,
      name: it.label,
      ...(it.href ? { item: new URL(it.href, origin).href } : {}),
    })),
  };
}
