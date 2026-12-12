/**
 * URL compatibility: old share links keep working. Renamed layer ids are rewritten to their
 * current ids, and election keys whose polling date or body was corrected are rewritten in
 * the URL parameters before the state is restored.
 *
 * Moved out of packages/map/app/app.js (frontend plan section 5.2, seam A2) without changing
 * behaviour. The DOM and history parts of the URL state (pushURLState, updateURLState,
 * restoreURLState) stay in Test2App.
 *
 * Pure: no DOM, no module state. renameElectionDatesInParams edits the URLSearchParams it is
 * given, as before.
 */
import { RENAMED_ELECTION_DATES } from '../../../core/src/election-date-renames.mjs';
import { LEGACY_LAYER_ID_PREFIXES, legacyLayerId, renameLayerId } from '../../../core/src/layer-renames.mjs';

// LEGACY_LAYER_ID_PREFIXES lives in packages/core/src/layer-renames.mjs (PKG-1: the records loader reads it too).
export { LEGACY_LAYER_ID_PREFIXES };

// RENAMED_ELECTION_DATES lives in packages/core/src/election-date-renames.mjs (the API and the
// Elections app answer the same old keys).
export { RENAMED_ELECTION_DATES };

/**
 * `text` with every `${prefix}${from}` that ends there (no digit, and no "-" and digit, after
 * it) rewritten to `${prefix}${to}`.
 * @param {string} text
 * @param {string} prefix
 * @param {string} from
 * @param {string} to
 */
function renameKeyDate(text, prefix, from, to) {
  const escaped = `${prefix}${from}`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`${escaped}(?!\\d|-\\d)`, 'g'), `${prefix}${to}`);
}

// Elections filed under another body, which changed their keys: old links keep working.
// [old body slug, new body slug, new body name, date]. Bangor's and Lisburn's 1920 rounds moved
// from their urban district slugs to the one body each that holds their later rounds (2026-11).
export const RENAMED_ELECTION_BODIES = [
  // arch-ok R6: a redirect row: a retired body key, the body it became, and its name
  ['bangor-urban-district-council', 'bangor-borough-council', 'Bangor Borough Council', '1920-01-15'],
  // arch-ok R6: a redirect row: a retired body key, the body it became, and its name
  ['lisburn-urban-district-council', 'lisburn-borough-council', 'Lisburn Borough Council', '1920-01-15']
];

/** @param {URLSearchParams} params */
export function renameElectionDatesInParams(params) {
  for (const [name, value] of [...params.entries()]) {
    let next = value;
    for (const [body, from, to, bodyName = body] of RENAMED_ELECTION_DATES) {
      next = renameKeyDate(next, `${body}__`, from, to);
      // The link's own form ("<body name>:<date>") and the election's map layer id
      // ("election-<body>-<date>"), as for renamed bodies below.
      for (const b of new Set([body, bodyName])) next = renameKeyDate(renameKeyDate(next, `${b}:`, from, to), `election-${b}-`, from, to);
      if (name === 'electionDate' && next === from && [body, bodyName].includes(slugifyBody(params.get('electionBody')))) next = to;
    }
    for (const [from, to, toName, date] of /** @type {Array<[string, string, string, string]>} */ (RENAMED_ELECTION_BODIES)) {
      next = next.split(`${from}__${date}`).join(`${to}__${date}`).split(`${from}:${date}`).join(`${to}:${date}`)
        .split(`election-${from}-${date}`).join(`election-${to}-${date}`);
      if (name === 'electionBody' && slugifyBody(next) === from && params.get('electionDate') === date) next = toName;
    }
    if (next !== value) params.set(name, next);
  }
  return params;
}

/**
 * An election body name as its key slug ("Bangor Urban District Council" -> "bangor-urban-district-council").
 * @param {unknown} value
 */
export function slugifyBody(value) {
  return String(value || '').toLowerCase().trim().replace(/[^\w\s-]/g, '').replace(/[\s]+/g, '-').replace(/-+/g, '-');
}

/**
 * The current id of a feature an old link names. A layer's `featureIdRedirects` ({retired id: the
 * id it became}, render/metadata/maps-test.json; each row also in data/database/retired-feature-ids.json)
 * keeps the ids of areas that were joined into another (R13): a link to one of Wicklow Urban's three
 * 1921 ward polygons opens the one DED they became. A chain is followed to its end; a loop, or an id
 * not retired, gives the id back unchanged.
 * @param {Record<string, string> | null | undefined} redirects
 * @param {unknown} id
 * @returns {string}
 */
export function followFeatureIdRedirect(redirects, id) {
  let current = String(id ?? '');
  if (!redirects || typeof redirects !== 'object') return current;
  const seen = new Set([current]);
  while (Object.hasOwn(redirects, current)) {
    const next = String(redirects[current] ?? '');
    if (!next || seen.has(next)) return String(id ?? '');
    seen.add(next);
    current = next;
  }
  return current;
}

/**
 * A layer id with a renamed prefix rewritten to the current one.
 * @param {string} value
 */
function rewritePrefix(value) {
  for (const [from, to] of LEGACY_LAYER_ID_PREFIXES) {
    if (value.startsWith(from)) return `${to}${value.slice(from.length)}`;
  }
  return value;
}

/**
 * The current id for a layer id from a link. Renamed prefixes are rewritten first. Then, when
 * `isKnown` is given (a test against the loaded layer index) and the id is not a layer, the
 * other spelling of its suffix is tried (site-restructure renames.csv: `-vector-test` and
 * `-vector`, `-raster-test` and `-raster`, `-alias-test` and `-alias`), so a link written with
 * either spelling opens the layer before and after the ids are renamed. Without `isKnown` only
 * the prefixes apply, as before.
 *
 * @param {unknown} id
 * @param {((id: string) => boolean) | null} [isKnown]
 */
export function resolveLegacyLayerId(id, isKnown = null) {
  const original = String(id || '');
  if (!original) return original;
  const value = rewritePrefix(original);
  if (typeof isKnown === 'function' && !isKnown(value)) {
    const others = [renameLayerId(value), legacyLayerId(value), rewritePrefix(renameLayerId(original)), rewritePrefix(legacyLayerId(original))];
    for (const other of others) {
      if (other !== value && isKnown(other)) return other;
    }
  }
  return value;
}
