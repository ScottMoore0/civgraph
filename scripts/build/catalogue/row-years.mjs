/**
 * The years a catalogue row shows, and the words that mark its present-day map (Phelim Birch's
 * review of Nov-Dec 2026, owner-approved 20 Dec 2026):
 *   - a row gives a span only when every one of its maps is dated ("River Basins & Catchments");
 *   - maps still to be added are not in the span, unless the row has no map yet ("Local Electoral Areas");
 *   - a row whose latest edition is still in force ends "present", not the year it was drawn
 *     ("Counties", 1915-present), and that edition's label adds "(current)";
 *   - a plan covers the years planned for, not the year it was adopted ("2014-2028"), so the curator
 *     may give the span (`range`).
 * Pure: the builder (build-catalogue.mjs) passes the years, its test is catalogue-row-years.test.mjs.
 */

/** A curated span: a first year, then a last year or "present". @typedef {[number, number | 'present']} CuratedRange */

/**
 * @param {{ maps: (number | null)[], more?: number[], todo?: (number | null)[], range?: CuratedRange | undefined, current?: boolean }} row
 *   maps: the year of each of the row's maps (not its versions), null when undated; more: further
 *   years a map is drawn for; todo: the years of the maps still to be added; current: the row has a
 *   map still in force
 * @returns {{ years?: [number, number], present?: true }}
 */
export function rowYears({ maps, more = [], todo = [], range, current = false }) {
  if (range) {
    const [from, to] = range;
    if (to !== 'present') return { years: [from, to] };
    const last = Math.max(from, ...maps.filter((y) => y !== null), ...more);
    return { years: [from, last], present: true };
  }
  if (maps.some((y) => y === null)) return {};
  const dated = maps.length ? [...maps, ...more] : todo;
  const years = /** @type {number[]} */ (dated.filter((y) => y !== null));
  if (!years.length) return {};
  /** @type {[number, number]} */
  const span = [Math.min(...years), Math.max(...years)];
  return current ? { years: span, present: true } : { years: span };
}

/**
 * The years of a row's maps that count towards its span: every map that is no version of another
 * (a series spans the years of its editions, not of their versions: the NI part of the 1885
 * Westminster map, a large-scale or ungeneralised drawing), and a version newer than the map it
 * is a version of, which is a later edition kept beside the old one (the April 2026 bus stops
 * beside January 2018; owner's catalogue fault list, 23 Dec 2026). A version of the same year, or
 * whose parent has no date, is left out.
 * @param {Array<{ id: string, year: number | null }>} maps  the row's maps and their years
 * @param {Record<string, string>} [variantOf]  version id -> the map it is a version of
 * @returns {Array<number | null>}
 */
export function editionYears(maps, variantOf = {}) {
  const yearOf = new Map(maps.map((m) => [m.id, m.year]));
  return maps.filter((m) => {
    const parent = variantOf[m.id];
    if (!parent) return true;
    const own = m.year, of = yearOf.get(parent);
    return Boolean(own && of && own > of);
  }).map((m) => m.year);
}

/**
 * A label of a map still in force: "2019" reads "2019 (current)".
 * @param {string} label
 * @param {boolean} current
 * @returns {string}
 */
export const currentLabel = (label, current) => (current && !/\(current\)/i.test(label) ? `${label} (current)` : label);

/**
 * The fuller name of each row that shares its name with another: the place it covers sets two rows
 * apart ("Administrative Counties (Northern Ireland)"), "pre-partition" the island before May 1921,
 * and the section when they cover the same place ("Geology (Places)"). Rows with a name of their own
 * are left out.
 * @param {{ id: string, name: string, scope: string, section: string, until?: number | undefined }[]} rows
 *   section: the tab the row is under; until: the last year of a row that is over
 * @returns {Map<string, string>}  row id -> its full name
 */
export function fullNames(rows) {
  /** @type {Map<string, typeof rows>} */
  const byName = new Map();
  for (const r of rows) byName.set(r.name, [...(byName.get(r.name) || []), r]);
  /** @type {Map<string, string>} */
  const out = new Map();
  for (const [name, same] of byName) {
    if (same.length < 2) continue;
    for (const r of same) {
      const place = r.scope === 'Ireland' && r.until && r.until <= 1921 ? 'pre-partition' : r.scope;
      const others = same.filter((x) => x !== r);
      /** @type {string[]} */
      const words = [];
      if (place && others.some((x) => x.scope !== r.scope) && !name.includes(place)) words.push(place);
      if (others.some((x) => x.scope === r.scope)) words.push(r.section);
      if (words.length) out.set(r.id, `${name} (${words.join(', ')})`);
    }
  }
  return out;
}
