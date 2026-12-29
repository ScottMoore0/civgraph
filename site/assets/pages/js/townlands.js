/**
 * The Townlands page: choose a county, find a townland, read its figures in every census from 1841 to
 * 1911. One county's tables are fetched at a time, when it is chosen. The figures and the address are
 * townlands-model.js; this only draws them.
 */
import { SITE } from '../../../pkg/config/src/config.js';
import { parseCsv, withPieces } from '../../../pkg/core/src/csv.mjs';
import { siteNumber } from '../../../pkg/core/src/format.js';
import { html, raw, toHtmlString } from '../../../pkg/core/src/html.js';
import {
  TABLES, bookDifferences, censusLines, change, findTownlands, landLines, readState, sourcePages, stateSearch, townlandKey,
} from './townlands-model.js';

/** The tables are on the data origin, which answers civgraph.net only: a local server passes them through /_r/. */
const DATA = `${location.hostname === 'localhost' ? '/_r' : SITE.dataOrigin}/data/census/derived/townland-tables-8`;
const SHOWN = 60;

/** @typedef {import('./townlands-model.js').Row} Row */
/** @typedef {import('./townlands-model.js').County} County */
/** @typedef {{ people: Row[], houses: Map<string, Row>, land: Map<string, Row>, about: Map<string, Row> }} Tables */

const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const root = byId('townlands');
const countySelect = /** @type {HTMLSelectElement} */ (byId('tl-county'));
const nameInput = /** @type {HTMLInputElement} */ (byId('tl-name'));
const list = byId('tl-list');
const count = byId('tl-count');
const detail = byId('tl-detail');

/** @type {Record<string, County>} */
let counties = {};
/** @type {Map<string, Promise<Tables>>} */
const loaded = new Map();
let state = readState(location.search);
let run = 0;

/** @param {string} url */
async function text(url) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
  return answer.text();
}

/** @param {string} county @returns {Promise<Tables>} */
function tables(county) {
  const known = loaded.get(county);
  if (known) return known;
  const pending = Promise.all(TABLES.map(async (table) => /** @type {Row[]} */ (withPieces(parseCsv(await text(`${DATA}/${county}-${table}.csv`)).rows))))
    .then(([people = [], houses = [], land = [], about = []]) => {
      const keyed = (/** @type {Row[]} */ rows) => new Map(rows.map((row) => [String(row['Id']), row]));
      return { people, houses: keyed(houses), land: keyed(land), about: keyed(about) };
    });
  pending.catch(() => loaded.delete(county));
  loaded.set(county, pending);
  return pending;
}

/** @param {{ value: number | null, unclear: boolean }} figure @param {number} [decimals] */
function figure({ value, unclear }, decimals = 0, fixed = false) {
  if (value === null) return html`<td class="tl-num"><span aria-label="not given">–</span></td>`;
  const shown = siteNumber(value, { maximumFractionDigits: decimals, ...(fixed ? { minimumFractionDigits: decimals } : {}) });
  return unclear ? html`<td class="tl-num tl-unclear">${shown} <span class="tl-tag">unclear</span></td>` : html`<td class="tl-num">${shown}</td>`;
}

/** @param {number | null} value @param {number} decimals @param {boolean} [fixed] every figure with the same decimals ("5.0") */
const plain = (value, decimals, fixed = false) => figure({ value, unclear: false }, decimals, fixed);

/** @param {Row} people @param {number} from @param {number} to */
function changeLine(people, from, to) {
  const pct = change(people, from, to);
  if (pct === null) return '';
  const size = siteNumber(Math.abs(pct), { maximumFractionDigits: 0 });
  const words = Math.abs(pct) < 0.5 ? 'did not change' : pct < 0 ? `fell by ${size}%` : `rose by ${size}%`;
  return html`<li>Between ${from} and ${to} the population ${words}.</li>`;
}

/** @param {Row} people @param {Tables} data @param {County} county */
function detailHtml(people, data, county) {
  const id = String(people['Id']);
  const about = data.about.get(id);
  const lines = censusLines(people, data.houses.get(id), about);
  const land = landLines(data.land.get(id));
  const differ = bookDifferences(about);
  const unclear = lines.some((l) => l.persons.unclear || l.houses.unclear) || land.some((l) => l.acres.unclear || l.pounds.unclear);
  const place = [people['Parish'] ? `parish of ${people['Parish']}` : '', about?.['Barony'] ? `barony of ${about['Barony']}` : ''].filter(Boolean).join(', ');
  return html`
    <h2 id="tl-title" tabindex="-1">${people['Geography']}, County ${county.name}</h2>
    ${place ? html`<p class="tl-place">Civil ${place}. <a href="/maps/#layers=${county.map}">See the townlands of County ${county.name} on the map</a></p>` : ''}
    ${people['Shared_with'] ? html`<p class="tl-place">Shared with: ${people['Shared_with']}</p>` : ''}
    ${lines.length ? html`
      <ul class="tl-change">${[changeLine(people, 1841, 1851), changeLine(people, 1841, 1911)]}</ul>
      <div class="tl-scroll" tabindex="0" role="region" aria-labelledby="tl-people-caption"><table class="tl-table">
        <caption id="tl-people-caption">People and houses</caption>
        <thead><tr><th scope="col">Census</th><th scope="col">People</th><th scope="col">Males</th><th scope="col">Females</th><th scope="col">Houses</th><th scope="col">Inhabited</th><th scope="col">People per inhabited house</th></tr></thead>
        <tbody>${lines.map((l) => html`<tr><th scope="row">${l.year}</th>${figure(l.persons)}${figure(l.males)}${figure(l.females)}${figure(l.houses)}${figure(l.inhabited)}${plain(l.perHouse, 1, true)}</tr>`)}</tbody>
      </table></div>` : html`<p>No census figures were found for this townland.</p>`}
    ${land.length ? html`
      <div class="tl-scroll" tabindex="0" role="region" aria-labelledby="tl-land-caption"><table class="tl-table">
        <caption id="tl-land-caption">Area and valuation</caption>
        <thead><tr><th scope="col">Census book</th><th scope="col">Acres</th><th scope="col">Valuation (£)</th><th scope="col">£ per acre</th></tr></thead>
        <tbody>${land.map((l) => html`<tr><th scope="row">${l.year}</th>${figure(l.acres, 1)}${figure(l.pounds, 2)}${plain(l.perAcre, 2)}</tr>`)}</tbody>
      </table></div>` : ''}
    ${differ.length ? html`
      <div class="tl-scroll" tabindex="0" role="region" aria-label="Census book"><table class="tl-table" data-books-differ>
        <thead><tr><th scope="col">Census</th><th scope="col">Census book</th><th scope="col">People</th></tr></thead>
        <tbody>${differ.map(({ year, book, people: count }) => html`<tr><th scope="row">${year}</th><td class="tl-num">${book}</td>${plain(count, 0)}</tr>`)}</tbody>
      </table></div>` : ''}
    <div class="tl-notes">
      <p>Source: ${raw(sourcePages(about, county, counties).map(({ book, pages }) => toHtmlString(html`Census of Ireland ${book}, ${pages.map(({ page, url }, i) => html`${i ? ', ' : ''}${url ? html`<a href="${url}" rel="noopener">page ${page}</a>` : `page ${page}`}`)}`)).join('; '))}.</p>
      ${unclear ? html`<p>Figures marked “unclear” may be misread, or may cover only part of the townland. We could not confirm them from the printed totals or from another census book.</p>` : ''}
      <p>Towns and villages are often counted on a line of their own, and are then not included here.</p>
    </div>
    <div id="tl-returns"></div>
    <div id="tl-1659"></div>`;
}

/** @param {Row[]} rows */
function listHtml(rows) {
  return html`${rows.slice(0, SHOWN).map((row) => html`<li><a href="${stateSearch({ county: state.county, id: String(row['Id']), q: '' })}" data-id="${row['Id']}">${row['Geography']}</a>${row['Parish'] ? html` <span class="tl-parish">${row['Parish']}</span>` : ''}</li>`)}`;
}

/**
 * Tell the page's other scripts which townland is shown (the 1901 and 1911 returns are drawn beside these tables).
 * @param {{ key: string, county: string, id: string } | null} shown
 */
function show(shown) {
  for (const name of /** @type {const} */ (['key', 'county', 'id'])) {
    if (shown) root.dataset[name] = shown[name];
    else delete root.dataset[name];
  }
  if (shown) root.dispatchEvent(new CustomEvent('townland', { detail: shown }));
}

async function draw({ focus = false } = {}) {
  const mine = ++run;
  countySelect.value = state.county;
  nameInput.disabled = !state.county;
  if (nameInput.value !== state.q && document.activeElement !== nameInput) nameInput.value = state.q;
  const county = counties[state.county];
  if (!county) {
    list.replaceChildren();
    count.textContent = '';
    detail.replaceChildren();
    return;
  }
  root.setAttribute('aria-busy', 'true');
  try {
    const data = await tables(state.county);
    if (mine !== run) return;
    const found = findTownlands(data.people, state.q);
    list.innerHTML = toHtmlString(listHtml(found));
    count.textContent = found.length > SHOWN ? `${siteNumber(found.length)} townlands. The first ${SHOWN} are shown: type a name to find another.` : `${siteNumber(found.length)} ${found.length === 1 ? 'townland' : 'townlands'}`;
    const chosen = state.id ? data.people.find((row) => String(row['Id']) === state.id) : undefined;
    detail.innerHTML = chosen ? toHtmlString(detailHtml(chosen, data, county)) : state.id ? toHtmlString(html`<p>We have no townland with this address.</p>`) : '';
    document.title = chosen ? `${chosen['Geography']}, County ${county.name}: census figures - Civgraph` : 'Townlands: census figures, 1841 to 1911 - Civgraph';
    show(chosen ? { key: townlandKey(state.county, state.id), county: state.county, id: state.id } : null);
    if (chosen && focus) byId('tl-title').focus();
  } catch {
    if (mine === run) detail.innerHTML = toHtmlString(html`<p role="alert">The figures for County ${county.name} could not be loaded. Please try again.</p>`);
  } finally {
    if (mine === run) root.removeAttribute('aria-busy');
  }
}

/** @param {typeof state} next @param {{ replace?: boolean, focus?: boolean }} [how] */
function go(next, { replace = false, focus = false } = {}) {
  state = next;
  history[replace ? 'replaceState' : 'pushState'](null, '', `${location.pathname}${stateSearch(state)}`);
  void draw({ focus });
}

countySelect.addEventListener('change', () => { nameInput.value = ''; go({ county: countySelect.value, id: '', q: '' }); });
nameInput.addEventListener('input', () => go({ county: state.county, id: '', q: nameInput.value.slice(0, 60) }, { replace: true }));
byId('tl-form').addEventListener('submit', (event) => event.preventDefault());
list.addEventListener('click', (event) => {
  const link = /** @type {HTMLElement} */ (event.target).closest('a[data-id]');
  if (!link || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  go({ county: state.county, id: String(link.getAttribute('data-id')), q: state.q }, { focus: true });
});
window.addEventListener('popstate', () => { state = readState(location.search); void draw(); });

counties = /** @type {{ counties: Record<string, County> }} */ (JSON.parse(await text(`${DATA}/index.json`))).counties;
countySelect.append(...Object.entries(counties).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([key, { name }]) => new Option(name, key)));
countySelect.disabled = false;
await draw();
