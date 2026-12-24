// @ts-check
/**
 * The searchable page of the holdings master list (scripts/lib/holdings.mjs): one HTML file that
 * opens from disk. The list is inside it, its Content-Security-Policy forbids every request, and it
 * is as private as the list: it is written beside it and never committed or uploaded.
 */

/** @typedef {import('../lib/holdings.mjs').Master} Master */

/** Runs in the page. It reads the list from #data and builds everything with textContent. */
function pageScript() {
  /** @type {import('../lib/holdings.mjs').Master} */
  const master = JSON.parse(document.getElementById('data')?.textContent || '{}');
  /** @type {Record<string, import('../lib/second-copies.mjs').SecondCopy>} */
  const copies = JSON.parse(document.getElementById('copies')?.textContent || '{}');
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
  const size = (/** @type {number | null} */ b) => {
    if (b === null) return 'size unknown';
    if (b >= 1e9) return `${(b / 1e9).toFixed(1)} GB`;
    return b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.ceil(b / 1e3)} kB`;
  };
  /** @typedef {import('../lib/holdings.mjs').Source} Source */
  const second = (/** @type {Source} */ s) => copies[s.id]?.status ?? 'unknown';
  const held = (/** @type {Source} */ s) => second(s) !== 'not-held';
  /** @type {Record<string, [string, (s: Source) => boolean]>} */
  const VIEWS = {
    all: ['All', () => true],
    single: ['Only one copy', (s) => second(s) === 'no'],
    lost: ['Only one copy, and cannot be downloaded again', (s) => second(s) === 'no' && s.replaceable === 'no'],
    raw: ['Held but not extracted', (s) => held(s) && s.stage.extracted === 'none'],
    waiting: ['Extracted but not live', (s) => ['part', 'all'].includes(s.stage.extracted) && s.stage.live === 'none'],
    part: ['Partly extracted or partly live', (s) => s.stage.extracted === 'part' || s.stage.live === 'part'],
  };
  const stores = (/** @type {Source} */ s) => [...new Set(s.locations.map((l) => l.store))];
  /** @type {[string, string, (s: Source) => string[]][]} */
  const FACETS = [
    ['stage', 'Stage reached', (s) => [s.stage.reached]],
    ['rights', 'Rights', (s) => [s.rights.class]],
    ['store', 'Location', (s) => (stores(s).length ? stores(s) : ['nowhere'])],
  ];
  let view = location.hash.slice(1) in VIEWS ? location.hash.slice(1) : 'all';

  for (const [id, label, of] of FACETS) {
    /** @type {Map<string, number>} */
    const counts = new Map();
    for (const s of master.sources) for (const v of of(s)) counts.set(v, (counts.get(v) ?? 0) + 1);
    const box = el('section');
    box.append(el('h2', label));
    const list = el('ul');
    for (const [value, n] of [...counts].sort((a, b) => b[1] - a[1])) {
      const item = el('li');
      const button = el('button', `${value} ${number(n)}`);
      button.addEventListener('click', () => { field(id).value = field(id).value === value ? '' : value; render(); });
      item.append(button);
      list.append(item);
      const option = /** @type {HTMLOptionElement} */ (el('option', value));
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

  /** @param {HTMLElement} into @param {string} label @param {string | string[]} value */
  const line = (into, label, value) => {
    const values = Array.isArray(value) ? value : [value];
    if (!values.length || !values[0]) return;
    into.append(el('dt', label));
    for (const v of values) into.append(el('dd', v));
  };
  /** @param {Source} s */
  const row = (s) => {
    const box = el('details');
    const head = el('summary');
    head.append(el('strong', s.name), el('span', [s.rights.class, s.stage.reached, stores(s).join(' + ') || 'not held', second(s) === 'no' ? 'ONE COPY' : ''].filter(Boolean).join(' · '), 'tags'));
    const list = el('dl');
    line(list, 'Id', s.id);
    line(list, 'Publisher', s.publisher);
    line(list, 'Address', s.url || '');
    line(list, 'Rights', s.rights.terms);
    line(list, 'Owner decisions', s.rights.decisions.map((d) => `${d.date}: ${d.text}`));
    line(list, 'Copies', s.locations.map((l) => `${l.path} (${l.store}, ${l.role}; ${l.files === null ? 'files not counted' : `${number(l.files)} files`}, ${size(l.bytes)}${l.measured ? `, measured ${l.measured}` : ''}${l.verified ? `, checksums matched ${l.verified}` : ''})${l.note ? ` ${l.note}` : ''}`));
    line(list, 'On the site', { hosted: 'hosted by Civgraph', linked: 'linked to only', private: 'not public', unknown: 'unknown' }[s.hosting] || s.hosting);
    line(list, 'Second copy', second(s));
    line(list, 'Copies last matched', copies[s.id]?.lastMatched ?? (['yes', 'part'].includes(second(s)) ? 'not recorded' : ''));
    line(list, 'With one copy only', copies[s.id]?.single ?? []);
    line(list, 'Can be downloaded again', s.replaceable);
    line(list, 'Held', s.completeness.held);
    line(list, 'Exists', s.completeness.exists);
    line(list, 'Gaps', s.completeness.gaps);
    line(list, 'Progress', `${s.stage.amounts} (extracted: ${s.stage.extracted}; live: ${s.stage.live})`);
    line(list, 'Scripts', s.stage.scripts);
    line(list, 'Feeds', s.stage.feeds);
    line(list, 'Last checked', `${s.upkeep.lastChecked}: ${s.upkeep.how}`);
    line(list, 'Next step', s.upkeep.nextStep);
    line(list, 'Notes', s.notes || '');
    line(list, 'Public ledger', s.public ? 'listed' : (s.coveredBy ? `under ${s.coveredBy}` : 'not listed'));
    box.append(head, list);
    return box;
  };
  function render() {
    const words = field('q').value.toLowerCase().split(/\s+/).filter(Boolean);
    const keep = (VIEWS[view] ?? ['', () => true])[1];
    const rows = master.sources.filter((s) => {
      if (!keep(s)) return false;
      if (FACETS.some(([id, , of]) => field(id).value && !of(s).includes(field(id).value))) return false;
      const text = JSON.stringify(s).toLowerCase();
      return words.every((w) => text.includes(w));
    });
    $('shown').textContent = `${number(rows.length)} of ${number(master.sources.length)} sources`;
    $('rows').replaceChildren(...rows.map(row));
    for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(/** @type {HTMLElement} */ (b).dataset['view'] === view));
  }
  for (const id of ['q', 'stage', 'rights', 'store']) field(id).addEventListener('input', render);
  for (const f of master.folders) $('folders').append(el('li', `${f.path} (${f.class}): ${f.note}`));
  render();
}

const CSS = `:root{color-scheme:light dark}body{font:15px/1.45 system-ui,sans-serif;max-width:70rem;margin:1.5rem auto;padding:0 1rem}
h1{font-size:1.4rem;margin:0}h2{font-size:1rem;margin:.6rem 0 .3rem}ul{list-style:none;margin:0;padding:0}
#counts{display:grid;grid-template-columns:repeat(auto-fit,minmax(15rem,1fr));gap:0 1.5rem}#counts ul{display:flex;flex-wrap:wrap;gap:.3rem}
button,input,select{font:inherit;padding:.25rem .6rem}button[aria-pressed=true]{font-weight:700;outline:2px solid}
#views,#filters{display:flex;flex-wrap:wrap;gap:.4rem;margin:.8rem 0}#q{flex:1 1 16rem}
details{border-top:1px solid GrayText;padding:.4rem 0}summary{cursor:pointer}.tags{margin-left:.6rem;opacity:.75}
dl{display:grid;grid-template-columns:10rem 1fr;gap:.2rem .8rem;margin:.5rem 0}dt{grid-column:1;font-weight:600}dd{grid-column:2;margin:0;overflow-wrap:anywhere}
@media(max-width:40rem){dl{display:block}}`;

/**
 * @param {Master} master
 * @param {Map<string, import('../lib/second-copies.mjs').SecondCopy>} copies each source's second copy, worked out
 * @returns {string} the whole page
 */
export function renderPage(master, copies) {
  // `<` escaped so no text in the list can close the script element.
  const json = (/** @type {unknown} */ value) => JSON.stringify(value).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Civgraph holdings (private)</title><style>${CSS}</style></head><body>
<h1>Civgraph holdings</h1><p>Private: never commit, upload or share this page. As of ${master.asOf}.</p>
<div id="counts"></div><div id="views"></div>
<div id="filters"><input id="q" type="search" placeholder="Search everything" aria-label="Search">
<select id="stage" aria-label="Stage"><option value="">Any stage</option></select>
<select id="rights" aria-label="Rights"><option value="">Any rights</option></select>
<select id="store" aria-label="Location"><option value="">Any location</option></select></div>
<p id="shown" aria-live="polite"></p><div id="rows"></div>
<details><summary><strong>Folders that are not sources</strong></summary><ul id="folders"></ul></details>
<script type="application/json" id="data">${json(master)}</script>
<script type="application/json" id="copies">${json(Object.fromEntries(copies))}</script>
<script>(${pageScript.toString()})();</script></body></html>
`;
}
