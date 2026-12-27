/**
 * The box of a place's returns of about 1659, in the feature panel and on the feature's page: its figures are
 * fetched, a county at a time, when a reader opens it.
 */
import { cdnUrl } from '../cdn-url.js';
import { filesOf, find1659, FOLDER_1659, target1659 } from '../../../core/src/returns-1659.mjs';
import { loadLazyStylesheet } from '../lazy-stylesheet.mjs';
import { returns1659BoxHtml, returns1659FailedHtml, returns1659Html } from '../views/returns-1659.mjs';

/** @typedef {import('../../../core/src/returns-1659.mjs').Target1659} Target1659 */
/** @typedef {import('../../../core/src/returns-1659.mjs').Index1659} Index1659 */
/** @typedef {import('../../../core/src/returns-1659.mjs').County1659} County1659 */

const address = (/** @type {string} */ file) => cdnUrl(`${FOLDER_1659}/${file}`);

/** @param {string} file */
async function fetchJson(file) {
    const response = await fetch(address(file));
    if (!response.ok) throw new Error(`${file}: ${response.status}`);
    return response.json();
}

/** @param {HTMLElement} box @param {Target1659} target */
async function fill(box, target) {
    const body = /** @type {HTMLElement} */ (box.querySelector('[data-returns-1659-body]'));
    if (body.dataset['filled']) return;
    body.dataset['filled'] = 'true';
    const styled = loadLazyStylesheet('census-returns');
    try {
        const index = /** @type {Index1659} */ (await fetchJson('index.json'));
        const counties = /** @type {County1659[]} */ (await Promise.all(filesOf(target, index).map((file) => fetchJson(`${index.files[file]}.json`))));
        await styled;
        body.innerHTML = returns1659Html(find1659(target, index, counties), address('places.csv'));
    } catch {
        // Closing and opening it tries again.
        delete body.dataset['filled'];
        body.innerHTML = returns1659FailedHtml;
    }
}

/** The closed box, or '' for a map the returns are not about. @param {string | undefined} mapId @param {Record<string, unknown>} properties */
export const returns1659Slot = (mapId, properties) => (target1659(mapId, properties) ? returns1659BoxHtml() : '');

/** Fill the box under `root` when it is opened. @param {ParentNode} root @param {string | undefined} mapId @param {Record<string, unknown>} properties */
export function bindReturns1659(root, mapId, properties) {
    const box = /** @type {HTMLDetailsElement | null} */ (root.querySelector('[data-returns-1659]'));
    const target = target1659(mapId, properties);
    if (box && target) box.addEventListener('toggle', () => { if (box.open) void fill(box, target); });
}
