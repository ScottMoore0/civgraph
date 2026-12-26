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
  const kinds = councils.towns.flatMap((t) => t.periods.map((p) => p.kind || ''));
  const count = (/** @type {RegExp} */ re) => kinds.filter((k) => re.test(k)).length;
  assert.equal(count(/once an urban district council/), 49);
  assert.equal(count(/once town commissioners/), 26);
  assert.equal(count(/city council/i), 5, 'five cities in 2010');
  const boroughs = councils.towns.filter((t) => t.periods.some((p) => /^Borough(,|$)/.test(p.kind || '')));
  assert.equal(boroughs.length, 117, 'the borough corporations of 1800');
});

test('town councils: a town of several councils spans its rows, and a note is one of the page\'s words', () => {
  const words = pageWords('pages.town_councils.');
  const html = townCouncilsHtml({ source: {}, towns: [{ town: 'Kells <x>', county: 'Meath', page: '405', note: 'note_duleek', periods: [{ years: 'Middle Ages to 1840', kind: 'Borough' }, { years: '1840 to 2010 or later' }] }] }, words);
  assert.match(html, /<th scope="row" rowspan="2">Kells &lt;x&gt;<br>/);
  assert.match(html, /1840 to 2010 or later<\/td><td>Not given</);
  assert.match(html, /<dt>Or later<\/dt><dd>Still a council in 2010, when the book ends<\/dd>/);
  for (const t of councils.towns) if (t.note) assert.ok(words(t.note));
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
