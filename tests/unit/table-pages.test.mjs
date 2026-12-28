// The pages that give one work's facts as tables (owner, 23 Dec 2026): the town councils since 1700 and the
// figures of the Boundary Commission of 1925. data/tables/*.json and the pages build-table-pages.mjs writes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { builtPages, pageWords } from '../../scripts/build/build-table-pages.mjs';
import { totals, townCouncilsHtml } from '../../scripts/lib/table-pages-html.mjs';

/** @template T @param {string} name @returns {T} */
const data = (name) => JSON.parse(readFileSync(`data/tables/${name}.json`, 'utf8'));
/** @type {import('../../scripts/lib/table-pages-html.mjs').TownCouncils} */
const councils = data('town-councils');
/** @type {import('../../scripts/lib/table-pages-html.mjs').BoundaryCommission} */
const boundary = data('boundary-commission-1925');

test('table pages: every page is as built, and links nothing the site does not serve', () => {
  for (const [file, now, fresh] of builtPages()) assert.ok(now === fresh, `${file}: run npm run build:table-pages`);
});

test('town councils: the counts the book prints', () => {
  assert.equal(councils.towns.length, 201);
  assert.equal(new Set(councils.towns.map((t) => `${t.town}|${t.county}`)).size, 201);
  const periods = councils.towns.flatMap((t) => t.periods);
  const count = (/** @type {string} */ kind, /** @type {string} */ earlier) => periods.filter((p) => p.kind === kind && p.earlier === earlier).length;
  assert.equal(count('Town council', 'Urban district council'), 49);
  assert.equal(count('Town council', 'Town commissioners'), 26);
  assert.equal(periods.filter((p) => p.kind === 'City council').length, 5, 'five cities in 2010');
  const boroughs = councils.towns.filter((t) => t.periods.some((p) => p.kind === 'Borough' || p.earlier === 'Borough'));
  assert.equal(boroughs.length, 117, 'the borough corporations of 1800');
});

test('town councils: a town of several councils spans its rows, and what another table gives is a row of its own', () => {
  const words = pageWords('pages.town_councils.');
  const html = townCouncilsHtml({ source: { citation: 'A book' }, alsoGiven: [{ town: 'Kells', source: 'Table 7', to: '1800' }], towns: [{ town: 'Kells <x>', county: 'Meath', page: '405', periods: [{ from: 'Middle Ages', to: '1840', kind: 'Borough' }, { from: '1840', to: '2010', orLater: true }] }] }, words);
  assert.match(html, /<th scope="row" rowspan="2">Kells &lt;x&gt;<\/th>/);
  assert.match(html, /<td>1840<\/td><td>2010 or later<\/td><td>Not given</);
  assert.match(html, /<th scope="row">Kells<\/th><td>Table 7<\/td><td><\/td><td>1800<\/td><td><\/td>/);
  for (const o of councils.alsoGiven) assert.ok(councils.towns.some((t) => t.town === o.town), o.town);
});

test('boundary commission: the divisions add up to the totals printed on page 146', () => {
  const of = (/** @type {string} */ to) => totals(boundary.divisions.filter((d) => d.to === to));
  assert.deepEqual(of('Irish Free State'), { acres: 183290, catholics: 27843, others: 3476, people: 31319 });
  assert.deepEqual(of('Northern Ireland'), { acres: 49242, catholics: 2764, others: 4830, people: 7594 });
});

test('boundary commission: twelve passages, each of one to three sentences and cited to its page', () => {
  assert.equal(boundary.reasons.length, 12);
  for (const r of boundary.reasons) {
    assert.match(r.page, /^\d+$/, r.area);
    assert.ok(r.quote.endsWith('.') && r.quote.split(/\. /).length <= 3 && !/[“”]/.test(r.quote), r.area);
  }
  for (const way of ['free', 'part_free', 'north', 'part_north', 'none']) assert.ok(boundary.reasons.some((r) => r.decision === way), way);
});

test('boundary commission: people are Catholics and others together, and each townland is listed once', () => {
  for (const p of boundary.places) assert.equal(p.total, p.catholics + p.others, p.place);
  const names = boundary.divisions.flatMap((d) => [...(d.named || []), ...(d.workedOut || []), ...(d.divided || []), ...(d.notSettled || [])].map((n) => `${d.county}|${d.division}|${n}`));
  assert.equal(new Set(names).size, names.length);
  assert.equal(boundary.divisions.filter((d) => d.whole).length, 16);
  assert.deepEqual(boundary.divisions.filter((d) => d.notSettled).map((d) => d.division), ['Gardenhill']);
});

test('table pages: names and values hold no sentence, and only a passage of the report does', () => {
  const values = (/** @type {unknown} */ v) => /** @type {string[]} */ (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(values) : []);
  for (const v of values([councils.towns, councils.alsoGiven, boundary.divisions, boundary.places, boundary.alsoGiven, boundary.areas, boundary.catholicShare, boundary.reasons.map((r) => r.area)])) assert.doesNotMatch(v, /[.!?]$|(?<!\bCo)[.!?] [A-Z][a-z]+ [a-z]/, v);
  for (const [file, html] of builtPages()) assert.match(html, /<title>([^<]+) - Civgraph<\/title>[\s\S]*<h1>\1<\/h1>/, file);
});
