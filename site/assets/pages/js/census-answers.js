/**
 * What people wrote in the 1901 and 1911 censuses: choose a county and a subject, read every answer beside its class. One table
 * is fetched at a time, when it is chosen, and drawn a hundred answers at a time. The lists and the address are
 * census-answers-model.js; this only draws them.
 */
import { SITE } from '../../../pkg/config/src/config.js';
import { parseCsv } from '../../../pkg/core/src/csv.mjs';
import { siteNumber } from '../../../pkg/core/src/format.js';
import { html, toHtmlString } from '../../../pkg/core/src/html.js';
import { ANSWERS_FOLDER, ANSWERS_TEXT, PAGE_SIZE, answerCounts, answerSearch, answersOf, findAnswers, readAnswerState } from './census-answers-model.js';

/** The tables are on the data origin, which answers civgraph.net only: a local server passes them through /_r/. */
const DATA = `${location.hostname === 'localhost' ? '/_r' : SITE.dataOrigin}/${ANSWERS_FOLDER}`;

/** @typedef {import('./census-answers-model.js').Answer} Answer */
/** @typedef {import('./census-answers-model.js').AnswerIndex} AnswerIndex */

const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const countySelect = /** @type {HTMLSelectElement} */ (byId('ca-county'));
const subjectSelect = /** @type {HTMLSelectElement} */ (byId('ca-subject'));
const findInput = /** @type {HTMLInputElement} */ (byId('ca-find'));
const count = byId('ca-count');
const list = byId('ca-list');
const more = byId('ca-more');

/** @type {AnswerIndex} */
let index = { counties: {}, subjects: {} };
/** @type {Map<string, Promise<Answer[]>>} */
const loaded = new Map();
let state = readAnswerState(location.search);
/** @type {Answer[]} */
let found = [];
let run = 0;

/** @param {string} file */
async function text(file) {
  const answer = await fetch(`${DATA}/${file}`);
  if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
  return answer.text();
}

/** @param {string} county @param {string} subject */
function answers(county, subject) {
  const key = `${county}-${subject}`;
  const known = loaded.get(key);
  if (known) return known;
  const pending = text(`${key}.csv`).then((body) => answersOf(/** @type {Record<string, string>[]} */ (parseCsv(body).rows), index.subjects[subject]?.classes || []));
  pending.catch(() => loaded.delete(key));
  loaded.set(key, pending);
  return pending;
}

/** @param {number | null} people */
const cell = (people) => html`<td class="ca-num">${siteNumber(people || 0)}</td>`;
/** @param {Answer} row */
const rowHtml = ({ answer, census, today, people }) => html`<tr><th scope="row"><span translate="no">${answer}</span><span class="ca-under">${[census, today].filter(Boolean).join(' · ')}</span></th><td class="ca-class">${census}</td><td class="ca-class">${today}</td>${people.map(cell)}</tr>`;

/** A census a row: the people counted and how many different answers they gave. @param {Answer[]} rows */
const countHtml = (rows) => html`<table class="ca-table ca-table--count"><thead><tr><th scope="col">${ANSWERS_TEXT.year}</th><th scope="col" class="ca-num">${ANSWERS_TEXT.people}</th><th scope="col" class="ca-num">${ANSWERS_TEXT.different}</th></tr></thead><tbody>${answerCounts(rows).map(({ year, people, different }) => html`<tr><th scope="row">${year}</th>${cell(people)}${cell(different)}</tr>`)}</tbody></table>`;

/** The next hundred answers. */
function addRows() {
  const body = list.querySelector('tbody');
  if (!body) return;
  const from = body.rows.length;
  body.insertAdjacentHTML('beforeend', toHtmlString(html`${found.slice(from, from + PAGE_SIZE).map(rowHtml)}`));
  more.hidden = body.rows.length >= found.length;
}

async function draw() {
  const mine = ++run;
  countySelect.value = state.county;
  subjectSelect.value = state.subject;
  findInput.disabled = !state.county;
  if (findInput.value !== state.q && document.activeElement !== findInput) findInput.value = state.q;
  more.hidden = true;
  if (!index.counties[state.county]) {
    count.textContent = '';
    list.replaceChildren();
    return;
  }
  list.setAttribute('aria-busy', 'true');
  try {
    const all = await answers(state.county, state.subject);
    if (mine !== run) return;
    found = findAnswers(all, state.q);
    count.innerHTML = found.length ? toHtmlString(countHtml(found)) : ANSWERS_TEXT.none;
    list.innerHTML = found.length ? toHtmlString(html`<table class="ca-table"><caption class="visually-hidden">${index.counties[state.county]}</caption><thead><tr><th scope="col">Answer</th><th scope="col" class="ca-class">Class in the census</th><th scope="col" class="ca-class">Group today</th><th scope="col" class="ca-num">1901</th><th scope="col" class="ca-num">1911</th></tr></thead><tbody></tbody></table>`) : '';
    addRows();
  } catch {
    if (mine !== run) return;
    count.textContent = '';
    list.innerHTML = toHtmlString(html`<p role="alert">${ANSWERS_TEXT.failed}</p>`);
  } finally {
    if (mine === run) list.removeAttribute('aria-busy');
  }
}

/** @param {Partial<typeof state>} change @param {boolean} [replace] */
function go(change, replace = false) {
  state = { ...state, ...change };
  history[replace ? 'replaceState' : 'pushState'](null, '', `${location.pathname}${answerSearch(state)}`);
  void draw();
}

countySelect.addEventListener('change', () => go({ county: countySelect.value }));
subjectSelect.addEventListener('change', () => { findInput.value = ''; go({ subject: subjectSelect.value, q: '' }); });
findInput.addEventListener('input', () => go({ q: findInput.value.slice(0, 60) }, true));
byId('ca-form').addEventListener('submit', (event) => event.preventDefault());
more.addEventListener('click', addRows);
window.addEventListener('popstate', () => { state = readAnswerState(location.search); void draw(); });

try {
  index = /** @type {AnswerIndex} */ (JSON.parse(await text('index.json')));
  countySelect.append(...Object.entries(index.counties).map(([key, name]) => new Option(name, key)));
  countySelect.disabled = false;
  subjectSelect.disabled = false;
  await draw();
} catch {
  list.innerHTML = toHtmlString(html`<p role="alert">${ANSWERS_TEXT.failed}</p>`);
}
