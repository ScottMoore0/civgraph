/**
 * The Townlands page's returns of about 1659: the page says which townland it shows (a "townland" event on #townlands,
 * with its county and id), and this draws what the returns say of it into #tl-1659, where they have it for certain.
 * A county's file is fetched once.
 */
import { find1659, FOLDER_1659, TEXT_1659 } from '/pkg/core/src/returns-1659.mjs';
import { returns1659Html } from '/pkg/map/src/views/returns-1659.mjs';
import { SITE } from '/pkg/config/src/config.js';
import { html, raw, toHtmlString } from '/pkg/core/src/html.js';

/** @typedef {import('/pkg/core/src/returns-1659.mjs').County1659} County1659 */
/** @typedef {import('/pkg/core/src/returns-1659.mjs').Index1659} Index1659 */

/** The page's own county and id say where to look: no index is needed. @type {Index1659} */
const NO_INDEX = { files: [], counties: {}, baronies: {}, parishes: {}, townlands: { ni: {}, roi: {} } };
/** @type {Map<string, Promise<County1659>>} */
const loaded = new Map();

/** @param {string} county */
function returnsOf(county) {
  const known = loaded.get(county);
  if (known) return known;
  const pending = fetch(`${SITE.dataOrigin}/${FOLDER_1659}/${county}.json`).then((answer) => {
    if (!answer.ok) throw new Error(`${county}: ${answer.status}`);
    return /** @type {Promise<County1659>} */ (answer.json());
  });
  pending.catch(() => loaded.delete(county));
  loaded.set(county, pending);
  return pending;
}

document.getElementById('townlands')?.addEventListener('townland', async (event) => {
  const { county, id } = /** @type {CustomEvent<{ county: string, id: string }>} */ (event).detail;
  // The page draws the box anew for each townland: a late answer fills only its own.
  const box = document.getElementById('tl-1659');
  if (!box) return;
  try {
    const found = find1659({ kind: 'townland', id, name: '', county }, NO_INDEX, [await returnsOf(county)]);
    if (found) box.innerHTML = toHtmlString(html`<h3>${TEXT_1659.title}</h3>${raw(returns1659Html(found, `${SITE.dataOrigin}/${FOLDER_1659}/places.csv`))}`);
  } catch {
    box.innerHTML = toHtmlString(html`<p role="alert">The returns of about 1659 could not be loaded. Please try again.</p>`);
  }
});
