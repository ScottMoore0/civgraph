/**
 * The sitemaps' <lastmod>: each URL's last-changed date, derived from its content (owner approved,
 * 3 Dec 2026; launch audit finding 17). Pure: build-sitemap.mjs reads and writes the files.
 *
 * THE LEDGER (tracked; build-sitemap.mjs LEDGER_FILE names it)
 *
 * One line per dated URL: its path, a fingerprint of its content and the date that content was
 * first seen. Each sitemap build fingerprints every URL again (record pages from the records build,
 * packages/loader/src/record-fingerprints.mjs; the top-level pages from their source file) and:
 *
 *   fingerprint as in the ledger            the ledger's date (an unchanged page keeps its date)
 *   fingerprint changed, or a new URL       today (the day of the build that first saw it), or the
 *                                           day the source records the change (changedDate)
 *   the group has no ledger lines at all    its first date (firstDate): the first run
 *
 * so unchanged inputs give the same sitemaps on any day, and changing one record moves only its
 * date. Never the build date for everything: a lastmod that moves on every build is ignored.
 */
import { createHash } from 'node:crypto';

/** @typedef {{ fingerprint: string, date: string }} LedgerLine */
/** @typedef {Map<string, LedgerLine>} Ledger  URL path -> its line */
/**
 * A URL to date: its loc, its content's fingerprint, the date to use the first time its group is
 * dated (null: today), and the day its content changed where the source itself records it (the
 * PRONI catalogue's load date), used for a changed fingerprint in place of today.
 * @typedef {{ loc: string, fingerprint: string, firstDate?: string | null, changedDate?: string | null }} Fingerprinted
 */

const HEADER = '# path\tfingerprint\tdate: the sitemaps\' <lastmod> ledger (scripts/build/sitemap-lastmod.mjs); written by build-sitemap.mjs';

/** A W3C date (YYYY-MM-DD) that is a real calendar day. */
export const isCalendarDay = (/** @type {unknown} */ v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

/**
 * @param {string} text
 * @returns {Ledger}
 */
export function parseLedger(text) {
  /** @type {Ledger} */
  const ledger = new Map();
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const [urlPath, fingerprint, date] = line.split('\t');
    if (urlPath && fingerprint && isCalendarDay(date)) ledger.set(urlPath, { fingerprint, date: /** @type {string} */ (date) });
  }
  return ledger;
}

/**
 * The ledger as text, sorted by path, so it diffs line by line.
 * @param {Ledger} ledger
 */
export function formatLedger(ledger) {
  const lines = [...ledger].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([p, l]) => `${p}\t${l.fingerprint}\t${l.date}`);
  return `${HEADER}\n${lines.join('\n')}${lines.length ? '\n' : ''}`;
}

/** A URL's path: what the ledger is keyed by. */
export const urlPath = (/** @type {string} */ loc) => loc.replace(/^https?:\/\/[^/]+/, '') || '/';

/**
 * Date one group of URLs against the ledger. Pure.
 * @param {Fingerprinted[]} entries
 * @param {Ledger} ledger   the ledger as committed
 * @param {string} today    YYYY-MM-DD
 * @returns {{ dated: { loc: string, lastmod: string }[], lines: Ledger }}  the URLs with dates, and the group's new ledger lines
 */
export function dateGroup(entries, ledger, today) {
  const firstRun = !entries.some((entry) => ledger.has(urlPath(entry.loc)));
  /** @type {Ledger} */
  const lines = new Map();
  const dated = entries.map((entry) => {
    const key = urlPath(entry.loc);
    const known = ledger.get(key);
    const changed = isCalendarDay(entry.changedDate) && /** @type {string} */ (entry.changedDate) <= today ? /** @type {string} */ (entry.changedDate) : today;
    const first = firstRun && isCalendarDay(entry.firstDate) && /** @type {string} */ (entry.firstDate) <= today ? /** @type {string} */ (entry.firstDate) : changed;
    const date = known && known.fingerprint === entry.fingerprint ? known.date : known ? changed : first;
    lines.set(key, { fingerprint: entry.fingerprint, date });
    return { loc: entry.loc, lastmod: date };
  });
  return { dated, lines };
}

/**
 * The latest of some dates, or null for none: a sitemap index entry's <lastmod>.
 * @param {Iterable<string | null | undefined>} dates
 */
export function latestDate(dates) {
  let latest = null;
  for (const date of dates) if (isCalendarDay(date) && (latest === null || /** @type {string} */ (date) > latest)) latest = /** @type {string} */ (date);
  return latest;
}

/** The PRONI catalogue's loads into its D1 database, one entry a load (scripts/records/proni/record-load.mjs). */
export const PRONI_LOADS_FILE = 'data/proni/catalogue-loads.json';

/**
 * The day the PRONI catalogue was last loaded, or null when none is recorded. Pure.
 * @param {unknown} doc  the parsed PRONI_LOADS_FILE
 */
export function latestProniLoad(doc) {
  const loads = doc && typeof doc === 'object' && Array.isArray(/** @type {{ loads?: unknown }} */ (doc).loads) ? /** @type {{ loads: unknown[] }} */ (doc).loads : [];
  return latestDate(loads.map((load) => (load && typeof load === 'object' ? /** @type {{ date?: string }} */ (load).date : null)));
}

/**
 * A top-level page's fingerprint: its source file less what is not its content (scripts, styles,
 * cache tokens), with line ends normalised, so a restamped token or a CRLF checkout changes nothing.
 * @param {string} html
 */
export function pageFingerprint(html) {
  const content = String(html)
    .replace(/\r\n?/g, '\n')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<link\b[^>]*>/gi, '')
    .replace(/\?v=[0-9A-Za-z._-]+/g, '');
  return createHash('sha1').update(content).digest('hex').slice(0, 12);
}
