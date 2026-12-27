// @ts-check
/**
 * The owner's private page of the holdings master list (scripts/lib/holdings.mjs): one HTML file
 * that opens from disk. First the short lists he can act on (scripts/lib/holdings-desk.mjs), then
 * every source, searchable, with its thread (scripts/lib/source-thread.mjs). What it shows is worked
 * out before it is written: the script in it only draws. The data is inside the page, its
 * Content-Security-Policy forbids every request, and it is as private as the list: it is written
 * beside it and never committed or uploaded.
 */
import { dateText } from '@civgraph/core/format.js';
import { RIGHTS_WORDS, STAGE_WORDS, STORE_WORDS } from '../lib/source-thread.mjs';

/** @typedef {import('../lib/holdings.mjs').Master} Master */
/** @typedef {import('../lib/holdings.mjs').Source} Source */
/** @typedef {import('../lib/second-copies.mjs').SecondCopy} SecondCopy */
/** @typedef {import('../lib/holdings-desk.mjs').Desk} Desk */
/** @typedef {import('../lib/holdings-desk.mjs').Difference} Difference */
/** @typedef {import('../lib/holdings-desk.mjs').Group} Group */
/** @typedef {import('../lib/holdings-desk.mjs').Item} Item */
/** @typedef {import('../lib/source-thread.mjs').Line} Line */
/** What is drawn beside the list itself. `made`: when the page was made and how old the list is, in words; `notes`: what the reader should know first. @typedef {{ desk: Desk, threads: Record<string, Line[]>, made: string, notes: string[] }} Beside */

/** The words the lists of choices use. */
const WORDS = { stage: STAGE_WORDS, rights: RIGHTS_WORDS, store: STORE_WORDS };
/** @typedef {{ master: Pick<Master, 'sources' | 'folders'>, copies: Record<string, SecondCopy>, words: typeof WORDS } & Beside} PageData */

/** Runs in the page. It reads everything from #data and builds it with textContent. */
function pageScript() {
  /** @type {PageData} */
  const { master, copies, words, desk, threads, made, notes } = JSON.parse(document.getElementById('data')?.textContent || '{}');
  const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
  const field = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ ($(id));
  /** @param {string} tag @param {string} [text] @param {string} [cls] */
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const number = (/** @type {number} */ n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
  const say = (/** @type {keyof typeof WORDS} */ kind, /** @type {string} */ value) => words[kind][value] ?? value;
  const split = (/** @type {string} */ id) => field(id).value.toLowerCase().split(/\s+/).filter(Boolean);
  const known = new Set(master.sources.map((s) => s.id));

  /**
   * Draw the first `many` of some rows, and a button for the next ones that keeps the keyboard's place.
   * @template T @param {HTMLElement} into @param {T[]} rows @param {number} many @param {(row: T) => HTMLElement} draw
   */
  const some = (into, rows, many, draw) => {
    const list = el('ul', undefined, 'items');
    const more = el('button');
    let shown = 0;
    const next = (/** @type {boolean} */ focus) => {
      const first = shown;
      for (const row of rows.slice(shown, shown + many)) list.append(draw(row));
      shown = Math.min(shown + many, rows.length);
      const left = rows.length - shown;
      more.textContent = left > many ? `Show ${number(many)} more of ${number(left)}` : `Show the last ${number(left)}`;
      if (!left) more.remove();
      if (focus) { const item = /** @type {HTMLElement} */ (list.children[first]); item.tabIndex = -1; item.focus(); }
    };
    more.addEventListener('click', () => next(true));
    into.replaceChildren(list, more);
    next(false);
  };
  /** @param {Item} item */
  const itemRow = (item) => {
    const li = el('li');
    if (item.id && known.has(item.id)) {
      const link = /** @type {HTMLAnchorElement} */ (el('a', item.name, 'name'));
      link.href = `#source/${item.id}`;
      li.append(link);
    } else li.append(el('strong', item.name, 'name'));
    if (item.text) li.append(el('span', item.text, 'text'));
    if (item.when) li.append(el('span', item.when, 'when'));
    return li;
  };
  /** @param {Group} group */
  const groupBox = (group) => {
    const box = el(group.folded ? 'details' : 'div', undefined, 'group');
    const title = `${group.title}${group.items.length ? ` (${number(group.items.length)})` : ''}`;
    if (group.folded) { const s = el('summary'); s.append(el('h3', title)); box.append(s); } else box.append(el('h3', title));
    if (group.note) box.append(el('p', group.note, 'note'));
    if (group.counts?.length) { const row = el('ul', undefined, 'tally'); row.append(...group.counts.map((c) => el('li', c))); box.append(row); }
    const rows = el('div');
    some(rows, group.items, 8, itemRow);
    if (group.items.length) box.append(rows);
    return box;
  };

  // The disagreements with two figures: searched, and drawn a few at a time.
  let naming = '';
  /** @param {Difference} d */
  const differenceRow = (d) => {
    const li = el('li');
    li.append(el('strong', d.subject, 'name'), el('span', d.field, 'text'));
    const figures = el('dl', undefined, 'figures');
    for (const f of d.figures) figures.append(el('dt', f.value), el('dd', f.by));
    li.append(figures);
    if (d.silent) li.append(el('span', d.silent, 'when'));
    li.append(el('span', d.uses, 'text'));
    if (d.why) { const why = el('details'); why.append(el('summary', 'The reason given'), el('p', d.why)); li.append(why); }
    return li;
  };
  const drawDifferences = () => {
    const terms = split('dq');
    const kind = field('dkind').value;
    const rows = desk.differences.filter((d) => (!naming || d.ids.includes(naming)) && (!kind || (kind === 'sources') === d.sources)
      && terms.every((w) => `${d.subject} ${d.field} ${d.uses} ${d.silent} ${d.why} ${d.figures.map((f) => `${f.value} ${f.value.replace(/,/g, '')} ${f.by}`).join(' ')}`.toLowerCase().includes(w)));
    $('dshown').textContent = `${number(rows.length)} of ${number(desk.differences.length)} with two figures`;
    $('donly').replaceChildren();
    if (naming) {
      const clear = el('button', 'Show every source');
      clear.addEventListener('click', () => { naming = ''; drawDifferences(); field('dq').focus(); });
      $('donly').append(el('span', `Only those that name: ${master.sources.find((s) => s.id === naming)?.name ?? naming} `), clear);
    }
    some($('drows'), rows, 10, differenceRow);
  };
  const differenceBox = () => {
    const box = el('div', undefined, 'group');
    const search = /** @type {HTMLInputElement} */ (el('input'));
    Object.assign(search, { id: 'dq', type: 'search', placeholder: 'Search by place, year, source or figure' });
    search.setAttribute('aria-label', 'Search the disagreements');
    const kind = /** @type {HTMLSelectElement} */ (el('select'));
    kind.id = 'dkind';
    kind.setAttribute('aria-label', 'Kind of disagreement');
    const between = desk.differences.filter((d) => d.sources).length;
    for (const [value, label] of [['', 'Both kinds'], ['sources', `Two sources differ (${number(between)})`], ['ours', `A source differs from what Civgraph had (${number(desk.differences.length - between)})`]]) {
      const option = /** @type {HTMLOptionElement} */ (el('option', label));
      option.value = value ?? '';
      kind.append(option);
    }
    const tools = el('div', undefined, 'filters');
    tools.append(search, kind);
    const shown = el('p', undefined, 'note');
    shown.id = 'dshown';
    shown.setAttribute('aria-live', 'polite');
    const only = el('p', undefined, 'note');
    only.id = 'donly';
    const rows = el('div');
    rows.id = 'drows';
    box.append(el('h3', `Those with two figures (${number(desk.differences.length)})`), tools, shown, only, rows);
    for (const input of [search, kind]) input.addEventListener('input', drawDifferences);
    return box;
  };

  $('made').textContent = made;
  for (const n of notes) $('notes').append(el('p', n, 'warn'));
  for (const list of desk.lists) {
    const tile = /** @type {HTMLAnchorElement} */ (el('a', undefined, 'tile'));
    tile.href = `#list-${list.key}`;
    tile.append(el('span', list.title), el('strong', list.count === null ? '?' : number(list.count)), el('span', list.aside, 'when'));
    $('tiles').append(tile);
    const box = el('section', undefined, 'list');
    box.id = `list-${list.key}`;
    box.append(el('h2', `${list.title}${list.count === null ? '' : ` (${number(list.count)})`}`), el('p', list.intro, 'note'));
    if (list.missing) box.append(el('p', list.missing, 'warn'));
    for (const g of list.groups) if (g.items.length || g.counts?.length || (g.note && !g.folded)) box.append(groupBox(g));
    $('lists').append(box);
    if (list.key === 'disagreements' && desk.differences.length) { box.append(differenceBox()); drawDifferences(); }
  }

  const second = (/** @type {Source} */ s) => copies[s.id]?.status ?? 'unknown';
  const held = (/** @type {Source} */ s) => second(s) !== 'not-held';
  /** @type {Record<string, [string, (s: Source) => boolean]>} */
  const VIEWS = {
    all: ['All', () => true],
    single: ['Only one copy', (s) => second(s) === 'no'],
    lost: ['One copy, and it cannot all be downloaded again', (s) => Boolean(copies[s.id]?.single.length) && ['no', 'part'].includes(s.replaceable)],
    raw: ['Held, nothing taken out', (s) => held(s) && s.stage.extracted === 'none'],
    waiting: ['Taken out, not on the site', (s) => ['part', 'all'].includes(s.stage.extracted) && s.stage.live === 'none'],
    part: ['Partly done', (s) => s.stage.extracted === 'part' || s.stage.live === 'part'],
  };
  const stores = (/** @type {Source} */ s) => [...new Set(s.locations.map((l) => l.store))];
  /** @type {['stage' | 'rights' | 'store', string, (s: Source) => string[]][]} */
  const FACETS = [
    ['stage', 'How far it has got', (s) => [s.stage.reached]],
    ['rights', 'Rights', (s) => [s.rights.class]],
    ['store', 'Where it is', (s) => (stores(s).length ? stores(s) : ['nowhere'])],
  ];
  let view = location.hash.slice(1) in VIEWS ? location.hash.slice(1) : 'all';

  for (const [id, label, of] of FACETS) {
    /** @type {Map<string, number>} */
    const counts = new Map();
    for (const s of master.sources) for (const v of of(s)) counts.set(v, (counts.get(v) ?? 0) + 1);
    const box = el('section');
    box.append(el('h3', label));
    const list = el('ul');
    for (const [value, n] of [...counts].sort((a, b) => b[1] - a[1])) {
      const item = el('li');
      const button = el('button', `${say(id, value)} ${number(n)}`);
      button.dataset['facet'] = id;
      button.dataset['value'] = value;
      button.addEventListener('click', () => { field(id).value = field(id).value === value ? '' : value; render(); });
      item.append(button);
      list.append(item);
      const option = /** @type {HTMLOptionElement} */ (el('option', say(id, value)));
      option.value = value;
      field(id).append(option);
    }
    box.append(list);
    $('counts').append(box);
  }
  for (const [id, [label, keep]] of Object.entries(VIEWS)) {
    const button = el('button', `${label} (${number(master.sources.filter(keep).length)})`);
    button.dataset['view'] = id;
    button.addEventListener('click', () => { view = id; history.replaceState(null, '', `#${id}`); render(); });
    $('views').append(button);
  }

  /** @param {Source} s */
  const row = (s) => {
    const box = el('details');
    box.dataset['source'] = s.id;
    const head = el('summary');
    head.append(el('strong', s.name), el('span', [say('rights', s.rights.class), say('stage', s.stage.reached), stores(s).map((x) => say('store', x)).join(' and '), second(s) === 'no' ? 'One copy only' : ''].filter(Boolean).join(' · '), 'tags'));
    const list = el('dl');
    const mine = desk.differences.filter((d) => d.ids.includes(s.id)).length;
    for (const [label, values] of threads[s.id] ?? []) {
      list.append(el('dt', label));
      for (const v of values) list.append(el('dd', v));
      if (label !== 'Disagreements' || !mine) continue;
      const show = el('button', `Show the open ones with two figures (${number(mine)})`);
      show.addEventListener('click', () => { naming = s.id; field('dq').value = ''; field('dkind').value = ''; drawDifferences(); $('list-disagreements').scrollIntoView(); field('dq').focus({ preventScroll: true }); });
      const dd = el('dd');
      dd.append(show);
      list.append(dd);
    }
    box.append(head, list);
    return box;
  };
  function render() {
    const terms = split('q');
    const keep = (VIEWS[view] ?? ['', () => true])[1];
    const rows = master.sources.filter((s) => {
      if (!keep(s)) return false;
      if (FACETS.some(([id, , of]) => field(id).value && !of(s).includes(field(id).value))) return false;
      const text = JSON.stringify([s, threads[s.id]]).toLowerCase();
      return terms.every((w) => text.includes(w));
    });
    $('shown').textContent = `${number(rows.length)} of ${number(master.sources.length)} sources`;
    $('rows').replaceChildren(...rows.map(row));
    for (const b of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('[data-view]'))) b.setAttribute('aria-pressed', String(b.dataset['view'] === view));
    for (const b of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('[data-facet]'))) b.setAttribute('aria-pressed', String(field(b.dataset['facet'] ?? '').value === b.dataset['value']));
  }
  /** Open the source a link names, whatever is being searched for. */
  function openNamed() {
    const id = /^#source\/(.+)$/.exec(location.hash)?.[1];
    if (!id || !known.has(id)) return;
    const find = () => /** @type {HTMLDetailsElement | null} */ (document.querySelector(`[data-source="${CSS.escape(id)}"]`));
    if (!find()) { view = 'all'; for (const f of ['q', 'stage', 'rights', 'store']) field(f).value = ''; render(); }
    const box = find();
    if (!box) return;
    box.open = true;
    box.scrollIntoView();
    box.querySelector('summary')?.focus({ preventScroll: true });
  }
  for (const id of ['q', 'stage', 'rights', 'store']) field(id).addEventListener('input', render);
  for (const f of master.folders) $('folders').append(el('li', `${f.path} (${f.class}): ${f.note}`));
  render();
  window.addEventListener('hashchange', openNamed);
  // The same link followed twice changes no address, so it is opened here too.
  document.addEventListener('click', (e) => { const a = e.target instanceof Element ? e.target.closest('a') : null; if (a && a.hash === location.hash) openNamed(); });
  openNamed();
}

// Only the system's own colours, so it follows the computer's light or dark setting.
const STYLE = `:root{color-scheme:light dark;--soft:color-mix(in srgb,CanvasText 6%,Canvas);--line:color-mix(in srgb,CanvasText 20%,Canvas);--quiet:color-mix(in srgb,CanvasText 72%,Canvas)}
*{box-sizing:border-box}body{font:16px/1.5 system-ui,sans-serif;max-width:72rem;margin:1.5rem auto 4rem;padding:0 1rem}
h1{font-size:1.6rem;margin:0}h2{font-size:1.3rem;margin:0}h3{font-size:1rem;margin:0}p{margin:.3rem 0}ul{list-style:none;margin:0;padding:0}
.note,.when,.tags{color:var(--quiet)}.note,.when{font-size:.9rem}.warn{border-left:4px solid;padding:.4rem .8rem;background:var(--soft)}
#tiles{display:grid;grid-template-columns:repeat(6,1fr);gap:.6rem;margin:1rem 0}
.tile{display:flex;flex-direction:column;padding:.7rem .8rem;border:1px solid var(--line);border-radius:8px;background:var(--soft);color:inherit;text-decoration:none}
.tile strong{font-size:1.7rem;line-height:1.2;margin-top:auto}.tile:hover{border-color:currentColor}
.list,#all{margin-top:2rem;padding-top:1.2rem;border-top:2px solid var(--line);scroll-margin-top:.5rem}.group{margin-top:1rem}
.items>li{padding:.6rem 0;border-top:1px solid var(--line)}.items{margin:.4rem 0}.name,.text,.when{display:block;overflow-wrap:anywhere}.name{font-weight:600}.text,.items .when{max-width:60rem}
.tally{display:flex;flex-wrap:wrap;gap:.4rem;margin:.4rem 0}.tally li{padding:.15rem .6rem;border-radius:1rem;background:var(--soft);border:1px solid var(--line)}.group summary h3{display:inline}::placeholder{color:var(--quiet);opacity:1}button,input,select{font:inherit;padding:.35rem .7rem;max-width:100%}button{cursor:pointer}
:focus-visible{outline:3px solid Highlight;outline-offset:2px}button[aria-pressed=true]{font-weight:700;outline:2px solid}
#counts{display:grid;grid-template-columns:repeat(auto-fit,minmax(15rem,1fr));gap:1rem 1.5rem;margin-top:.8rem}#counts ul{display:flex;flex-wrap:wrap;gap:.4rem;margin-top:.3rem}
#views,.filters{display:flex;flex-wrap:wrap;gap:.5rem;margin:.8rem 0}input[type=search]{flex:1 1 16rem;min-width:0}
#rows>details,#other{border-top:1px solid var(--line);padding:.5rem 0}summary{cursor:pointer}.tags{display:block;font-size:.9rem;margin-left:1.1rem}
dl{display:grid;grid-template-columns:12rem minmax(0,1fr);gap:.2rem 1rem;margin:.6rem 0}dt{grid-column:1;font-weight:600}dd{grid-column:2;margin:0;overflow-wrap:anywhere}#rows dd+dd{margin-top:.25rem}
.figures{grid-template-columns:minmax(6rem,max-content) minmax(0,1fr);margin:.3rem 0}.figures dt{max-width:16rem;overflow-wrap:anywhere}
@media(max-width:60rem){#tiles{grid-template-columns:repeat(3,1fr)}}
@media(max-width:40rem){#tiles{grid-template-columns:repeat(2,1fr)}#rows dl{display:block}#rows dt{margin-top:.5rem}.figures dt{max-width:9rem}}`;

/**
 * @param {Master} master
 * @param {Map<string, SecondCopy>} copies each source's second copy, worked out
 * @param {Beside} [beside] the lists and threads, worked out
 * @returns {string} the whole page
 */
export function renderPage(master, copies, beside = { desk: { lists: [], differences: [] }, threads: {}, made: `List as of ${dateText(master.asOf)}.`, notes: [] }) {
  /** @type {PageData} */
  const data = { master: { sources: master.sources, folders: master.folders }, copies: Object.fromEntries(copies), words: WORDS, ...beside };
  // `<` escaped so no text in the data can close the script element. Nothing else in the page comes from it.
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Civgraph sources (private)</title><style>${STYLE}</style></head><body>
<header><h1>Civgraph sources</h1><p class="note">Private. Never share or upload this page. <span id="made"></span></p><div id="notes"></div></header>
<main><nav id="tiles" aria-label="Lists"></nav><div id="lists"></div>
<section id="all"><h2>All sources</h2>
<div id="counts"></div><div id="views"></div>
<div class="filters"><input id="q" type="search" placeholder="Search everything" aria-label="Search the sources">
<select id="stage" aria-label="How far it has got"><option value="">Any stage</option></select>
<select id="rights" aria-label="Rights"><option value="">Any rights</option></select>
<select id="store" aria-label="Where it is"><option value="">Anywhere</option></select></div>
<p id="shown" class="note" aria-live="polite"></p><div id="rows"></div></section>
<details id="other"><summary><strong>Folders that are not sources</strong></summary><ul id="folders"></ul></details>
<p class="note">To bring this page up to date, run: npm run holdings:page</p></main>
<script type="application/json" id="data">${json}</script>
<script>(${pageScript.toString()})();</script></body></html>
`;
}
