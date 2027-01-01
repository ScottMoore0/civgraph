/** Small helpers shared by the rebuilt catalogue's views. */
import catalogueKinds from '../../../registries/src/browser/catalogue-kinds.mjs';
import providerRegistry from '../../../registries/src/browser/providers.mjs';
import { jurisdictions } from '../../../registries/src/browser/jurisdiction-names.mjs';
import { providerIndex, rowSpan } from './row-model.mjs';
import { formatDisplayDate } from '../../../core/src/date-format.mjs';
import { creditMakers } from '../../../core/src/credits.mjs';
import { siteNumber } from '../../../core/src/format.js';
import { MAP_COLOURS } from '../views/colours.mjs';

/** A row named "Other" or "Other ..." (Planning & Property's "Other"). */
const OTHER_ROW = /^other(?![a-z])/i;

/**
 * Rows named "Other ..." moved to the end, in their order; the rest keep theirs (Phelim Birch's
 * review #18: "Other" stays at the bottom of its shelf, whatever subject it sits in).
 * @template {{ id: string, name?: string }} R
 * @param {R[]} rows
 * @returns {R[]}
 */
export function otherRowsLast(rows) {
  const isOther = (/** @type {R} */ s) => OTHER_ROW.test(String(s.name ?? '').trim());
  return [...rows.filter((s) => !isOther(s)), ...rows.filter(isOther)];
}

/**
 * A flat shelf's rows in order: the shelf's `first` rows at the top (Water: the coast, Phelim
 * Birch's review #70), its `last` rows at the end (Transport: collisions and road defects after
 * every route and network), each in the order the shelf lists them, and the rest as their
 * subjects give them. A row named "Other ..." comes after all of them (otherRowsLast).
 * @template {{ id: string, name?: string }} R
 * @param {R[]} rows
 * @param {{ first?: string[], last?: string[] }} sh
 * @returns {R[]}
 */
export function orderShelfRows(rows, { first = [], last = [] }) {
  const pick = (/** @type {string[]} */ ids) => /** @type {R[]} */ (ids.map((id) => rows.find((s) => s.id === id)).filter(Boolean));
  return otherRowsLast([...pick(first), ...rows.filter((s) => !first.includes(s.id) && !last.includes(s.id)), ...pick(last.filter((id) => !first.includes(id)))]);
}

/** @type {Record<string, string>} */
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** @param {unknown} s */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

/**
 * @param {number | string} n
 * @param {string} one
 * @param {string} [many]
 */
export const plural = (n, one, many = `${one}s`) => `${siteNumber(Number(n))} ${n === 1 ? one : many}`;

/** "1993-04-01" -> "1 Apr 1993"; a year alone stays a year (packages/core/src/date-format.mjs). */
/** @param {string | number | Date | null | undefined} d */
export const longDate = (d) => formatDisplayDate(d);
/** @param {string | number | Date | null | undefined} d */
export const shortDate = (d) => formatDisplayDate(d);

/**
 * A map's date. One stored as 1 January when only the year is known ("1977-01-01" for the
 * 1977 DEDs) reads as the year; a map named "1 Jan 1919", or in force from that day, keeps
 * its day (UX review 2026-10-31, L4). A snapshot of a live dataset reads as its date alone,
 * "20 Apr 2026" (Phelim Birch, 29 Dec 2026, superseding "as at" of 1 Dec 2026). A map of
 * a span of years (a plan, a survey) reads "2022–2028" (Phelim Birch, 1-12 Dec 2026).
 * @param {{ date?: string | null, dateAsAt?: unknown, dateEffective?: string | null, dateEnd?: string | null, id?: string, name?: string, title?: string, kind?: string, years?: number[] } | null | undefined} r
 */
export const mapDate = (r) => {
  // A statistic over a period, such as a change between two censuses: "2016–2022".
  if (r?.kind === 'statistic' && r.years && r.years.length > 1) return span(r.years);
  const raw = String(r?.date ?? '').trim();
  if (r?.dateEnd && raw) return `${formatDisplayDate(raw)}–${formatDisplayDate(r.dateEnd)}`;
  // A live dataset (planning applications) is dated by the snapshot Civgraph holds, shown as the
  // plain date "20 Apr 2026" (Phelim Birch, 29 Dec 2026; maps.json dateKind "as-at").
  if (r && /^\d{4}-01-01$/.test(raw) && r.dateEffective !== raw
    && !/\b1 Jan(uary)?\b|-01-01\b/i.test(`${r.id || ''} ${r.name || ''} ${r.title || ''}`)) return raw.slice(0, 4);
  return formatDisplayDate(r?.date);
};

/** @param {unknown} d */
export const yearOf = (d) => {
  const m = /(1[5-9]\d\d|20\d\d)/.exec(String(d || ''));
  return m ? Number(m[1]) : null;
};

/** A span of years (row-model.mjs rowSpan). */
export const span = rowSpan;

/**
 * WCAG 2.x relative luminance of a #rrggbb hex string (0 = black, 1 = white).
 * @param {string} hex
 * @returns {number | null}
 */
export function relativeLuminance(hex) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const raw = /** @type {string} */ (m[1]);
  const full = raw.length === 3 ? raw.split('').map((ch) => ch + ch).join('') : raw;
  const [r, g, b] = [0, 2, 4]
    .map((i) => parseInt(full.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * /** @type {number} */ (r) + 0.7152 * /** @type {number} */ (g) + 0.0722 * /** @type {number} */ (b);
}

/**
 * WCAG 2.x contrast ratio between two relative luminances.
 * @param {number} l1
 * @param {number} l2
 * @returns {number}
 */
export function contrastRatio(l1, l2) {
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

const DARK_INK_LUM = relativeLuminance(MAP_COLOURS.catalogueInkDark) ?? 0.0156;
const LIGHT_INK_LUM = relativeLuminance(MAP_COLOURS.catalogueInkLight) ?? 1;

/**
 * Text colour that meets WCAG 1.4.3 contrast on a fill of the given colour,
 * picking whichever of catalogueInkDark or catalogueInkLight yields the higher contrast ratio.
 * @param {unknown} hex
 */
export function inkOn(hex) {
  const lum = relativeLuminance(String(hex || ''));
  if (lum === null) return MAP_COLOURS.catalogueInkLight;
  const darkRatio = contrastRatio(lum, DARK_INK_LUM);
  const lightRatio = contrastRatio(lum, LIGHT_INK_LUM);
  return darkRatio >= lightRatio ? MAP_COLOURS.catalogueInkDark : MAP_COLOURS.catalogueInkLight;
}

/**
 * For mid-luminance fills where neither dark nor light catalogue ink alone reaches 4.5:1,
 * indicate which direction to slightly nudge the selected-chip surface so contrast is >= 4.5:1.
 * @param {unknown} hex
 * @returns {'light' | 'dark' | ''}
 */
export function chipContrastBoost(hex) {
  const lum = relativeLuminance(String(hex || ''));
  if (lum === null) return '';
  const darkRatio = contrastRatio(lum, DARK_INK_LUM);
  const lightRatio = contrastRatio(lum, LIGHT_INK_LUM);
  if (Math.max(darkRatio, lightRatio) >= 4.5) return '';
  return darkRatio >= lightRatio ? 'light' : 'dark';
}

/**
 * Short names for providers, as a row's credit line shows them; the full name stays in the
 * row's tooltip and the map's details.
 * @type {Record<string, string>}
 */
/** The catalogue's providers, from the providers registry (data/registries/providers.json): a
 * provider string's entry, and each entry's full and short names. */
export const PROVIDERS = providerIndex(/** @type {import('./row-model.mjs').ProviderEntry[]} */ (providerRegistry.providers));
/** A provider's short name ("TÉ", "Birch"), as a row's credit line shows it: the registry's, else the name itself.
 * @param {string | null | undefined} name */
export const shortProvider = (name) => {
  const id = PROVIDERS.idOf.get(String(name || '').trim());
  return (id && PROVIDERS.byId.get(id)?.short) || name;
};
/** The people among the providers (the registry's `person` entries), by every name the registry
 * knows them by: whom a collapsed row's credit line keeps when its maps were derived from their
 * maps (credits.mjs compactRowCreditLine). @type {string[]} */
export const PEOPLE = (() => {
  const ids = new Set(/** @type {{ people?: string[] }} */ (providerRegistry).people || []);
  return /** @type {import('./row-model.mjs').ProviderEntry[]} */ (providerRegistry.providers).filter((e) => ids.has(e[0])).flatMap((e) => e[3]);
})();

/** The providers as a map's credit finds them in its derived-from lines (credits.mjs mapCreditNames). */
export const CREDIT_MAKERS = creditMakers(/** @type {import('./row-model.mjs').ProviderEntry[]} */ (providerRegistry.providers).map((e) => e[3]));

/** Short names for the jurisdictions, as the filters and rows show them (data/registries/jurisdictions.json). @type {Record<string, string>} */
export const SCOPE_SHORT = Object.fromEntries(jurisdictions.map((j) => [j.name, j.filter]));
/** The same for elections. An election held before partition (3 May 1921) covered the island because the
 * island was one jurisdiction: Phelim Birch's "pre-partition" says that, where "all-island" would not.
 * @type {Record<string, string>} */
export const ESCOPE_SHORT = Object.fromEntries(jurisdictions.map((j) => [j.name, j.electionFilter]));
/**
 * The Where buttons of a filter group, one a jurisdiction, each with its small map.
 * @template {string} G
 * @param {G} group @param {'filter' | 'electionFilter'} label @param {(group: G, name: string, label: string, icon: string) => string} chip
 */
export const whereChips = (group, label, chip) => jurisdictions.map((j) => chip(group, j.name, j[label], j.icon)).join('');
// What a series draws: areas with edges, places and routes (points and lines), or figures
// mapped onto areas: the kinds the filters offer, with their labels (the catalogue-kinds registry,
// data/registries/catalogue-kinds.json).
export const KINDS = catalogueKinds.filters.map(([kind, label]) => [kind, label]);
