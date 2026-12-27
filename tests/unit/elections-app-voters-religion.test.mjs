// "Religion of borough voters, 1832–84" (/elections/voters-religion/): Hoppen's printed figures.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { HOPPEN_QUOTES, VOTERS_RELIGION_TEXT, boroughRows, boroughUrl, denominationRows, shareDigits } from '../../site/apps/elections/lib/voters-religion.js';
import { votersReligionHtml } from '../../site/apps/elections/views/voters-religion.js';

const data = JSON.parse(readFileSync(new URL('../../site/apps/elections/voters/boroughs-religion.json', import.meta.url), 'utf8'));

test('his Table 7 is held whole, with the two Sligo figures of p. 290', () => {
  assert.equal(data.boroughs.filter((/** @type {any} */ r) => r.page === '37').length, 18);
  const sligo = data.boroughs.filter((/** @type {any} */ r) => r.borough === 'Sligo').map((/** @type {any} */ r) => [r.year, r.protestant, r.page]);
  assert.deepEqual(sligo, [[1852, 48.8, '290'], [1859, 52.6, '37'], [1868, 50.2, '290']]);
  assert.deepEqual(data.boroughs.filter((/** @type {any} */ r) => r.approx).map((/** @type {any} */ r) => `${r.borough} ${r.year}`), ['Dublin 1842', 'Kinsale 1847', 'Limerick 1869', 'Cork 1884']);
  for (const r of data.boroughs) {
    assert.ok(r.protestant > 0 && r.protestant < 100);
    assert.ok(r.population === undefined || (r.year >= 1859 && r.population < r.protestant), `${r.borough} ${r.year}: he gives the people from the census of 1861 on`);
  }
});

test('rows are by year and name, an approximate share has no decimal place, a borough links to its contests', () => {
  const rows = boroughRows(data);
  assert.deepEqual(rows.slice(0, 3).map((r) => r.borough), ['Clonmel', 'Kilkenny', 'Athlone']);
  assert.equal(shareDigits(/** @type {any} */ (rows.find((r) => r.borough === 'Dublin'))), 0);
  assert.equal(boroughUrl('kilkenny-city'), '/elections/area/kilkenny-city/?body=house-of-commons-of-the-united-kingdom');
});

test('the denominations of Londonderry add up to all its electors', () => {
  const derry = denominationRows(data).filter((r) => r.borough === 'Londonderry');
  assert.equal(derry.length, 3);
  assert.equal(derry.reduce((sum, r) => sum + r.share, 0).toFixed(1), '100.0');
});

test('the page shows every row, every note and the source', () => {
  const html = votersReligionHtml(data);
  assert.equal((html.match(/<th scope="row">/g) || []).length, data.boroughs.length + 4);
  assert.match(html, /about 53%/);
  assert.match(html, /35\.4%/);
  assert.match(html, /K\. Theodore Hoppen, Elections, Politics, and Society in Ireland 1832–1885 \(Oxford: Clarendon Press, 1984\)/);
  assert.doesNotMatch(html, /\{\w+\}|undefined|NaN/);
  // Owner, 24 Dec 2026 (the structured-labels table, 50-52, 55): the table's heading, his sources as a field, Sligo's second figure in its cell.
  assert.ok(html.includes(`<caption>${VOTERS_RELIGION_TEXT.known}</caption>`));
  assert.match(html, /<dt>Hoppen’s sources<\/dt><dd>voters’ lists, newspapers, letters and party reports<\/dd>/);
  assert.match(html, /<td class="num">52\.6% \(52\.8% in his text\)<\/td>/);
  assert.ok(html.includes(VOTERS_RELIGION_TEXT.noteElectors));
  // What his population column is, and the registers, in his own words with the page (owner, 26 Dec 2026).
  for (const quote of Object.values(HOPPEN_QUOTES)) assert.ok(html.includes(quote), quote);
  assert.doesNotMatch(html, /These are the only boroughs|For Sligo in 1859/);
});
