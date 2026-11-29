/**
 * The place lookup (/elections/lookup/, owner decision O-B, 29 Nov 2026): a Northern Ireland
 * postcode district or sector, or a Republic townland or electoral division, and every
 * constituency, ward or division it was in, with who won. The server writes the same page before
 * any script runs (packages/api/src/handlers/elections/app-head.js); this view draws it from the
 * API answer and keeps a full postcode out of the address: only its sector is looked up.
 */
import { LOOKUP_TEXT, lookupHtml, lookupQuery } from '../../../pkg/core/src/place-lookup.mjs';
import { placeLookup } from '../lib/api.js';

/** @param {HTMLElement} root @param {import('../lib/route.js').Route} route @param {import('../app.js').ViewContext} ctx */
export async function render(root, route, ctx) {
  const q = route.query.get('q') || '';
  const place = route.query.get('place') || '';
  /** @type {import('../../../pkg/core/src/place-lookup.mjs').LookupAnswer | null} */
  let answer = null;
  // The v1 answer is the core LookupAnswer: the contract promises its fields (contracts/v1.js lookup).
  let unavailable = false;
  if (q || place) {
    try {
      answer = /** @type {import('../../../pkg/core/src/place-lookup.mjs').LookupAnswer} */ (/** @type {unknown} */ (await placeLookup({ q: lookupQuery(q), place })));
    } catch (err) {
      // No lookup files on the bucket (404) or no bucket bound (503): the page says so.
      const status = /** @type {{ status?: number }} */ (err)?.status;
      if (status !== 404 && status !== 503) throw err;
      unavailable = true;
    }
    if (ctx.stale()) return LOOKUP_TEXT.title;
  }
  root.innerHTML = lookupHtml(answer, { unavailable, query: lookupQuery(q) });
  const form = root.querySelector('form.el-lookup-form');
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = /** @type {HTMLInputElement | null} */ (form.querySelector('input[name="q"]'));
    const wanted = lookupQuery(input?.value || '');
    if (!wanted) return;
    if (input) input.value = wanted;
    const href = `/elections/lookup/?${new URLSearchParams({ q: wanted })}`;
    ctx.navigate(href);
  }, { signal: ctx.signal });
  return answer?.place ? `${answer.place.name} – ${LOOKUP_TEXT.title}` : LOOKUP_TEXT.title;
}
