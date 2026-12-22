/**
 * The catalogue's filter box, as pure derivations (owner, 28 Nov 2026): the order of the Provider
 * list (most credited first by default, or by name, either way round), the line under the tabs that
 * says how many series and maps the filters leave, and the counts it reads. The views (view-maps.js)
 * render these; the controller (index.js) keeps the state.
 */
import { plural } from './util.js';

/** What the Provider list is ordered by: how many rows credit each provider, or its name. @typedef {'count' | 'name'} ProviderSortKey */
/** Which way round. @typedef {'desc' | 'asc'} SortDirection */
/** @typedef {{ by: ProviderSortKey, dir: SortDirection }} ProviderOrder */
/** A step the order's controls take: order by count, order by name, or turn the order round. @typedef {'by-count' | 'by-name' | 'flip'} ProviderOrderStep */
/** One provider of the list, as the controller offers it. @typedef {{ id: string, full: string, short: string, listed: string, jurisdiction: string, count: number, chosen: boolean }} ProviderChoice */

/** The list opens most credited first. @type {ProviderOrder} */
export const DEFAULT_PROVIDER_ORDER = Object.freeze({ by: 'count', dir: 'desc' });

/** The way each key reads first: the most credited first, names from A. @type {Record<ProviderSortKey, SortDirection>} */
const NATURAL = { count: 'desc', name: 'asc' };

/**
 * A stored order, checked: anything else is the default.
 * @param {unknown} value
 * @returns {ProviderOrder}
 */
export function providerOrderOf(value) {
  const v = /** @type {Partial<ProviderOrder> | null} */ (value && typeof value === 'object' ? value : null);
  const by = v?.by === 'name' || v?.by === 'count' ? v.by : DEFAULT_PROVIDER_ORDER.by;
  const dir = v?.dir === 'asc' || v?.dir === 'desc' ? v.dir : NATURAL[by];
  return { by, dir };
}

/**
 * The order after one of its controls: a new key starts its natural way round (count from the
 * most, names from A); the same key again, or the arrow, turns it round.
 * @param {ProviderOrder} order
 * @param {ProviderOrderStep} step
 * @returns {ProviderOrder}
 */
export function nextProviderOrder(order, step) {
  if (step === 'flip') return { by: order.by, dir: order.dir === 'desc' ? 'asc' : 'desc' };
  const by = step === 'by-name' ? 'name' : 'count';
  return by === order.by ? order : { by, dir: NATURAL[by] };
}

/** @param {ProviderChoice} a @param {ProviderChoice} b */
const byName = (a, b) => a.listed.localeCompare(b.listed, undefined, { sensitivity: 'base' }) || a.full.localeCompare(b.full, undefined, { sensitivity: 'base' });

/**
 * The Provider list in the chosen order. By count, providers credited equally keep their names'
 * order (A first, whichever way the counts run).
 * @template {ProviderChoice} T
 * @param {T[]} choices
 * @param {ProviderOrder} order
 * @returns {T[]}
 */
export function sortProviders(choices, order) {
  const sign = order.dir === 'asc' ? 1 : -1;
  return [...choices].sort(order.by === 'count' ? (a, b) => sign * (a.count - b.count) || byName(a, b) : (a, b) => sign * byName(a, b));
}

/**
 * How many series and maps a section's shelves hold: every map a row can add, its council maps
 * included, as the section's tab counts them; with `keep`, only the maps it keeps (those in the
 * chosen years), so the filtered line counts the maps the filters leave, not every edition of a
 * row with one of them.
 * @param {Array<{ count: number, subjects: Array<{ series: Array<{ members: Array<{ id: string }>, local?: Array<{ id: string }> }> }> }>} shelves
 * @param {(id: string) => boolean} [keep]
 * @returns {{ series: number, maps: number }}
 */
export function shelfTotals(shelves, keep) {
  let series = 0;
  let maps = 0;
  for (const x of shelves) {
    series += x.count;
    for (const y of x.subjects) {
      for (const s of y.series) {
        const all = [...s.members, ...(s.local || [])];
        maps += keep ? all.filter((m) => keep(m.id)).length : all.length;
      }
    }
  }
  return { series, maps };
}

/**
 * The years part of the filtered line: "between 1900 and 1950", "from 1900 on", "up to 1950", or
 * '' when no year is chosen.
 * @param {number | null} from
 * @param {number | null} to
 * @returns {string}
 */
export function yearsPhrase(from, to) {
  if (from !== null && to !== null) return from === to ? `in ${from}` : `between ${from} and ${to}`;
  if (from !== null) return `from ${from} on`;
  if (to !== null) return `up to ${to}`;
  return '';
}

/**
 * The line beside the section's count while filters are set: "12 series, 40 maps currently
 * filtered between 1900 and 1950" (the owner's wording); with Where or Provider set it names them,
 * "to NI, from OSNI", so a line with no years still says what it is filtered by.
 * @param {{ series: number, maps: number } | { series: number, topics: number }} shown  topics: the Statistics section's
 * @param {{ scope?: string, providers?: string[], from: number | null, to: number | null }} by  scope: Where's short name; providers: the chosen providers' short names
 * @returns {string}
 */
export function filteredLine(shown, { scope = '', providers = [], from, to }) {
  const parts = [
    scope ? `to ${scope}` : '',
    providers.length === 1 ? `from ${providers[0]}` : providers.length === 2 ? `from ${providers[0]} or ${providers[1]}` : providers.length ? `from ${providers.length} providers` : '',
    yearsPhrase(from, to),
  ].filter(Boolean);
  return `${plural(shown.series, 'series', 'series')}, ${'topics' in shown ? plural(shown.topics, 'topic') : plural(shown.maps, 'map')} currently filtered${parts.length ? ` ${parts.join(', ')}` : ''}.`;
}
