/**
 * Publisher names that are system accounts, not publishers (owner, 29 Nov 2026: dropped from
 * display). The portals the sources come from (ArcGIS Online, data.gov.ie, Open Data NI) give the
 * login of the account that uploaded an item where a publisher's name should be, and the build's
 * own staging steps gave a few records a placeholder. A provider name is a system account when it
 * is NOT a registered publisher (the providers registry, data/registries/providers.json, and the
 * attribution registry, data/database/providers.json: the callers check that first) and it is:
 *
 *   1. a login: one word (no space, no "/") with an underscore, a digit, or a dot that is not a
 *      web address ("Megan.Ryan_DAERANI", "ScottMoore0", "mm.tcleary"; not "Dublinked.ie");
 *   2. an administrator account: one word ending "Admin" or "Administrator" ("SpatialNIAdmin",
 *      "GSIAdministrator");
 *   3. words run together: one word of two or more capitalised words with no space between them
 *      ("TailteEireannMapGenie", "EuropeanEnvironmentAgency", "RiversAgency"); one capitalised
 *      word with an initialism ("AccessNI", "ElectionsNI") is a name and stays;
 *   4. a staging placeholder: the words "staging" or "standalone" ("Local source staging",
 *      "EONI standalone").
 *
 * Where such a name, run together, is a registered publisher's name or alias with its spaces
 * taken out ("OpenDataNI" for Open Data NI), it is that publisher, not an account: the caller
 * resolves it (runTogetherKey). The record's other publishers stay; a record whose only publisher
 * was an account shows none.
 *
 * Pure, no imports: the Browse build (scripts/build/build-browse-indexes.mjs), the publishers'
 * entity ingest (packages/loader) and the server-rendered pages use it.
 */

/** A web address: dotted labels ending in a top-level domain. */
const WEB_ADDRESS = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:ie|uk|org|com|net|eu|gov|info|io)$/i;
const LOGIN = /[_\d]|\./;
const ADMIN = /Admin(?:istrator)?$/;
const RUN_TOGETHER = /^(?:[A-Z][a-z]+){2,}[A-Za-z]*$/;
const PLACEHOLDER = /\b(?:staging|standalone)\b/i;

/**
 * Whether a provider name is a system account (rules 1–4 above). The caller has already checked
 * that the name is not a registered publisher.
 * @param {unknown} name
 * @returns {boolean}
 */
export function isSystemAccount(name) {
  const s = typeof name === 'string' ? name.trim() : '';
  if (!s) return false;
  if (PLACEHOLDER.test(s)) return true;
  if (/[\s/]/.test(s)) return false;
  if (LOGIN.test(s) && !WEB_ADDRESS.test(s)) return true;
  return ADMIN.test(s) || RUN_TOGETHER.test(s);
}

/**
 * The key a run-together account name and a registered name share: letters and digits only,
 * lower case, accents folded ("OpenDataNI" and "Open Data NI" are "opendatani").
 * @param {unknown} name
 */
export function runTogetherKey(name) {
  return String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]/g, '').toLowerCase();
}

/**
 * @typedef {{ known: Set<string>, byKey: Map<string, string> }} PublisherIndex
 *   known: every registered name and alias; byKey: run-together key -> the registered name it
 *   stands for (the entry's own name)
 */

/**
 * The index displayPublishers reads, from the registered publishers: each a name and its other
 * spellings (the providers registry's name, full name and aliases; the attribution registry's
 * name and aliases).
 * @param {Iterable<{ name: string, spellings?: readonly (string | null | undefined)[] }>} entries
 * @returns {PublisherIndex}
 */
export function publisherIndex(entries) {
  /** @type {PublisherIndex} */
  const index = { known: new Set(), byKey: new Map() };
  for (const e of entries) {
    for (const n of [e.name, ...(e.spellings || [])]) {
      if (typeof n !== 'string' || !n) continue;
      index.known.add(n);
      const key = runTogetherKey(n);
      if (key && !index.byKey.has(key)) index.byKey.set(key, e.name);
    }
  }
  return index;
}

/**
 * A record's publisher names for display: a registered name kept; a system account resolved to
 * the registered publisher it spells run together, else dropped; any other name kept. Duplicates
 * (after resolving) go.
 * @param {unknown} names  the record's provider field (a name or a list)
 * @param {PublisherIndex} index  publisherIndex of the two registries
 * @returns {string[]}
 */
export function displayPublishers(names, index) {
  const list = (Array.isArray(names) ? names : [names]).filter((n) => typeof n === 'string' && n.trim() !== '');
  /** @type {string[]} */
  const out = [];
  for (const raw of /** @type {string[]} */ (list)) {
    const name = raw.trim();
    const shown = index.known.has(name) || !isSystemAccount(name) ? name : index.byKey.get(runTogetherKey(name)) || null;
    if (shown && !out.includes(shown)) out.push(shown);
  }
  return out;
}

/** @param {string} s */
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A text with the given names taken out: a " / "-separated part that is one of them goes, a
 * leading "<name>: " or "<name>. " goes, and any other sentence that names one goes whole (the
 * pipeline's sentences about an item's account: "… owned by SpatialNIAdmin.").
 * @param {string} text
 * @param {readonly string[]} names
 * @returns {string}
 */
export function withoutNames(text, names) {
  if (!text || !names.length) return text;
  const named = new RegExp(`(?:^|[^A-Za-z0-9_.])(?:${names.map(escapeRe).join('|')})(?![A-Za-z0-9_])`);
  if (!named.test(text)) return text;
  const lead = new RegExp(`^(?:${names.map(escapeRe).join('|')})[:.]\\s+`);
  const parts = text.split(' / ').map((p) => p.trim()).filter((p) => !names.includes(p)).map((part) => {
    const rest = part.replace(lead, '');
    const sentences = rest.split(/(?<=[.;!?])\s+/);
    return sentences.filter((s) => !named.test(s)).join(' ');
  }).filter((p) => p.trim() !== '');
  return parts.join(' / ');
}

/**
 * @typedef {{ provider?: unknown, subtitle?: unknown, description?: unknown, shortCitation?: unknown,
 *   fullCitation?: unknown, keywords?: unknown, [key: string]: unknown }} PublishedRecord
 */

/**
 * A source's or map's record with its system-account publishers taken out of what Browse shows:
 * its provider list (displayPublishers), and the account names in its subtitle, description,
 * citations and keywords (withoutNames). Returns a new object; the input is not changed. A record
 * with no account publisher comes back as it is (the same object).
 * @template {PublishedRecord} T
 * @param {T} record
 * @param {PublisherIndex} index
 * @returns {T}
 */
export function recordWithoutAccounts(record, index) {
  if (!record || typeof record !== 'object') return record;
  const raw = (Array.isArray(record.provider) ? record.provider : [record.provider]).filter((n) => typeof n === 'string' && n.trim() !== '');
  const shown = displayPublishers(raw, index);
  const dropped = /** @type {string[]} */ (raw).map((n) => n.trim()).filter((n) => !shown.includes(n) && !index.known.has(n) && isSystemAccount(n));
  const trimmedOnly = !dropped.length && shown.length === raw.length && shown.every((n, i) => n === raw[i]);
  if (trimmedOnly) return record;
  /** @type {Record<string, unknown>} */
  const out = { ...record, provider: Array.isArray(record.provider) || shown.length !== 1 ? shown : shown[0] };
  if (!dropped.length) return /** @type {T} */ (out);
  for (const key of ['subtitle', 'description', 'shortCitation', 'fullCitation']) {
    if (typeof out[key] === 'string') out[key] = withoutNames(/** @type {string} */ (out[key]), dropped);
  }
  if (Array.isArray(out['keywords'])) out['keywords'] = out['keywords'].filter((k) => !(typeof k === 'string' && dropped.includes(k.trim())));
  return /** @type {T} */ (out);
}
