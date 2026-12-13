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
import { retiredRoundTarget } from '../../../core/src/election-slug-aliases.js';
import { electionLayerId, mapElectionSlug } from '../election/layer-id.mjs';
import { IRELAND_LOCAL_GROUP_BODY, NI_LOCAL_GROUP_BODY, isIrelandLocalYear } from '../ni-local-groups.mjs';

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
 * The year of a pre-1973 council round an address names (its electionBody and electionDate, its
 * election= "<body>:<year>", or its layer id), as the round's slug ("ni-local-1971"), or null.
 * @param {URLSearchParams} params
 */
function roundSlugInParams(params) {
  const bodies = new Map([IRELAND_LOCAL_GROUP_BODY, NI_LOCAL_GROUP_BODY].flatMap((body) => [[body, body], [slugifyBody(body), body], [mapElectionSlug(body), body]]));
  /** @param {string} body @param {string} year */
  const slugOf = (body, year) => (/^\d{4}$/.test(year) && bodies.has(body) ? `${isIrelandLocalYear(year) ? 'ireland-local' : 'ni-local'}-${year}` : null);
  const byFields = slugOf(params.get('electionBody') || '', params.get('electionDate') || '');
  if (byFields) return byFields;
  const [body = '', year = ''] = (params.get('election') || '').split(':');
  const byElection = slugOf(body, year);
  if (byElection) return byElection;
  for (const id of (params.get('layers') || '').split(',')) {
    const match = /^election-(.+)-(\d{4})$/.exec(id.trim());
    const byLayer = match ? slugOf(String(match[1]), String(match[2])) : null;
    if (byLayer) return byLayer;
  }
  return null;
}

/**
 * A retired council round (owner, 13 Dec 2026): the Browse list of its by-elections where it had
 * several (the address the map sends the reader to), else null.
 * @param {URLSearchParams} params
 */
export function retiredRoundListInParams(params) {
  const target = retiredRoundTarget(roundSlugInParams(params));
  return target && 'list' in target ? `/browse/${target.list}` : null;
}

/**
 * A retired council round of one by-election: the address names that by-election instead (its
 * body and date, its election= and its layer id), and the year's level, show and area go.
 * Edits and returns the params.
 * @param {URLSearchParams} params
 */
export function renameRetiredRoundsInParams(params) {
  const round = roundSlugInParams(params);
  const target = retiredRoundTarget(round);
  if (!round || !target || !('key' in target)) return params;
  const year = round.slice(-4);
  const oldBody = isIrelandLocalYear(year) ? IRELAND_LOCAL_GROUP_BODY : NI_LOCAL_GROUP_BODY;
  const oldLayer = electionLayerId({ body: oldBody, date: year });
  if (params.has('electionBody') || params.has('electionDate')) {
    params.set('electionBody', target.body);
    params.set('electionDate', target.date);
  }
  if (params.has('election')) params.set('election', `${slugifyBody(target.body)}:${target.date}`);
  if (params.has('layers')) {
    params.set('layers', (params.get('layers') || '').split(',').map((id) => (id.trim() === oldLayer ? electionLayerId(target) : id)).join(','));
  }
  for (const name of ['electionLevel', 'electionShow', 'electionMembers', 'electionArea']) params.delete(name);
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
