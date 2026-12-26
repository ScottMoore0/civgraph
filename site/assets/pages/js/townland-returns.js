/**
 * The Townlands page's 1901 and 1911 census returns: the page says which townland it shows (a "townland" event on
 * #townlands, with its county and id), and this draws that townland's totals into #tl-returns. Two tables a county are
 * fetched, once.
 */
import { parseCsv } from '/pkg/core/src/csv.mjs';
import { countyReturns, RETURNS_FOLDER, RETURNS_YEARS, returnsGroups, returnsNotes } from '/pkg/core/src/census-returns.mjs';
import { censusReturnsSourceHtml, censusReturnsTableHtml } from '/pkg/map/src/views/census-returns.mjs';
import { SITE } from '/pkg/config/src/config.js';
import { siteNumber } from '/pkg/core/src/format.js';
import { html, raw, toHtmlString } from '/pkg/core/src/html.js';

/** @typedef {import('/pkg/core/src/census-returns.mjs').CountyReturns} CountyReturns */

const number = (/** @type {number} */ value, decimals = 0) => siteNumber(value, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

/** @type {Map<string, Promise<CountyReturns>>} */
const loaded = new Map();

/** @param {string} county */
function returnsOf(county) {
  const known = loaded.get(county);
  if (known) return known;
  const pending = Promise.all(RETURNS_YEARS.map(async (year) => {
    const answer = await fetch(`${SITE.dataOrigin}/${RETURNS_FOLDER}/${county}-returns-${year}.csv`);
    if (!answer.ok) throw new Error(`${county} ${year}: ${answer.status}`);
    return parseCsv(await answer.text());
  })).then(countyReturns);
  pending.catch(() => loaded.delete(county));
  loaded.set(county, pending);
  return pending;
}

document.getElementById('townlands')?.addEventListener('townland', async (event) => {
  const { county, id } = /** @type {CustomEvent<{ county: string, id: string }>} */ (event).detail;
  // The page draws the box anew for each townland: a late answer fills only its own.
  const box = document.getElementById('tl-returns');
  if (!box) return;
  try {
    const { fields, townlands } = await returnsOf(county);
    const place = townlands.get(id);
    const groups = place ? returnsGroups(place, fields, number) : [];
    if (!place) return;
    box.innerHTML = toHtmlString(html`<h3>Census returns, 1901 and 1911</h3>${raw(censusReturnsTableHtml(groups, place.name))}${returnsNotes(place).map((note) => html`<p>${note}</p>`)}${raw(censusReturnsSourceHtml)}<p><a href="/pages/census-answers?county=${county}">What people in this county wrote</a></p>`);
  } catch {
    box.innerHTML = toHtmlString(html`<p role="alert">The figures from the census returns could not be loaded. Please try again.</p>`);
  }
});
