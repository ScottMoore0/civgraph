/**
 * The census returns box of a townland or electoral division, in the feature panel and on the feature's page:
 * its figures are fetched, a county at a time, when a reader opens it.
 */
import { siteNumber } from '../../../core/src/format.js';
import { cdnUrl } from '../cdn-url.js';
import { parseCsv } from '../../../core/src/csv.mjs';
import { countiesOf, countyReturns, findPlace, peopleOf, RETURNS_FOLDER, RETURNS_TEXT, RETURNS_YEARS, returnsGroups, returnsNotes, returnsTarget } from '../../../core/src/census-returns.mjs';
import { loadLazyStylesheet } from '../lazy-stylesheet.mjs';
import { censusReturnsBoxHtml, censusReturnsFailedHtml, censusReturnsHtml, censusReturnsNoneHtml, censusReturnsTableHtml } from '../views/census-returns.mjs';

/** @typedef {import('../../../core/src/census-returns.mjs').ReturnsTarget} ReturnsTarget */
/** @typedef {import('../../../core/src/census-returns.mjs').ReturnsIndex} ReturnsIndex */

const number = (/** @type {number} */ value, decimals = 0) => siteNumber(value, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

/** @param {string} file */
async function fetchReturns(file) {
    const response = await fetch(cdnUrl(`${RETURNS_FOLDER}/${file}`));
    if (!response.ok) throw new Error(`${file}: ${response.status}`);
    return response;
}

/** @param {string} name */
async function fetchCounty(name) {
    const tables = await Promise.all(RETURNS_YEARS.map(async (year) => parseCsv(await (await fetchReturns(`${name}-returns-${year}.csv`)).text())));
    return { name, returns: countyReturns(tables) };
}

/** @param {HTMLElement} box @param {ReturnsTarget} target */
async function fillCensusReturns(box, target) {
    const body = /** @type {HTMLElement} */ (box.querySelector('[data-census-returns-body]'));
    if (body.dataset['filled']) return;
    body.dataset['filled'] = 'true';
    const styled = loadLazyStylesheet('census-returns');
    try {
        const index = /** @type {ReturnsIndex} */ (await (await fetchReturns('returns-index.json')).json());
        const found = findPlace(target, index, await Promise.all(countiesOf(target, index).map(fetchCounty)));
        await styled;
        if (!found) {
            body.innerHTML = censusReturnsNoneHtml();
            return;
        }
        const { place, fields, within, key } = found;
        const list = within.map((p) => ({ name: p.name, people: peopleOf(p, fields).map((n) => (n === null ? RETURNS_TEXT.noFigure : number(n))) }));
        body.innerHTML = censusReturnsHtml({ groups: returnsGroups(place, fields, number, target.kind), name: place.name, notes: returnsNotes(place), within: list, page: key && `/pages/townlands?t=${encodeURIComponent(key)}` });
        body.querySelectorAll('[data-census-place]').forEach((row) => row.addEventListener('toggle', () => {
            const inner = within[Number(/** @type {HTMLElement} */ (row).dataset['censusPlace'])];
            if (!inner || row.querySelector('table')) return;
            row.insertAdjacentHTML('beforeend', censusReturnsTableHtml(returnsGroups(inner, fields, number), inner.name));
        }));
    } catch {
        // Closing and opening it tries again.
        delete body.dataset['filled'];
        body.innerHTML = censusReturnsFailedHtml;
    }
}

/** The closed box, or '' for a map the returns are not about. @param {string | undefined} mapId @param {Record<string, unknown>} properties */
export const censusReturnsSlot = (mapId, properties) => (returnsTarget(mapId, properties) ? censusReturnsBoxHtml() : '');

/** Fill the box under `root` when it is opened. @param {ParentNode} root @param {string | undefined} mapId @param {Record<string, unknown>} properties */
export function bindCensusReturns(root, mapId, properties) {
    const box = /** @type {HTMLDetailsElement | null} */ (root.querySelector('[data-census-returns]'));
    const target = returnsTarget(mapId, properties);
    if (box && target) box.addEventListener('toggle', () => { if (box.open) void fillCensusReturns(box, target); });
}
