/**
 * What each name field of a place map holds. A feature index lists every text value of a feature
 * in `aliases`, so that search finds a townland by its county; a place page must not call that
 * county another name for the townland. The field a value came from decides, never its text: a
 * townland may be called Antrim, and a barony Armagh.
 */
import { titleCaseCaps } from './place-name-case.mjs';

/** @typedef {'name' | 'county' | 'barony' | 'province' | 'code'} FieldRole */

/**
 * The maps Browse takes its places from (packages/loader/src/ingest-browse-entities.mjs), by map
 * id, and every field their indexes read. place-fields.test.mjs fails when such a map
 * or one of its fields is missing here.
 * @type {Readonly<Record<string, Readonly<Record<string, FieldRole>>>>}
 */
export const PLACE_FIELDS = {
  'osni-open-data-50k-boundaries-townlands': { TOWNLAND: 'name', CO_NAME: 'county', BAR_NAME: 'barony' },
  'civil-parishes-all-island': { NAME_EN: 'name', NAME_TAG: 'name', NAME_GA: 'name', ALT_NAME: 'name', ALT_NAME_G: 'name', CO_NAMES: 'county' },
  'baronies-all-island': { NAME_EN: 'name', NAME_TAG: 'name', NAME_GA: 'name', ALT_NAME: 'name', ALT_NAME_G: 'name', CO_NAME: 'county' },
  'tailte-centres-of-population': { English_Na: 'name', County: 'county' },
  'tailte-settlements-generalised-20m': { SETTL_NAME: 'name', SETTLEMENT: 'code' },
  'tailte-geographical-names': { NAMN1: 'name' },
};

/**
 * The townland map gives the county of 32 townlands as BELFAST, which is a city and no county. The
 * barony of the same record says which county instead, where it lies wholly in one. Eleven say
 * LOWER CASTLEREAGH; the other 21 say only BELFAST, whose townlands lie on both sides of the
 * Lagan, in Antrim and in Down, so those show no county.
 */
const NOT_A_COUNTY = 'BELFAST';
/** @type {Readonly<Record<string, string>>} */
const COUNTY_OF_BARONY = { 'UPPER BELFAST': 'Antrim', 'LOWER BELFAST': 'Antrim', 'UPPER CASTLEREAGH': 'Down', 'LOWER CASTLEREAGH': 'Down' };

/** A web address in a name field is the name's source, not a name ("Placenamesni.org"). */
const WEB_ADDRESS = /^(https?:\/\/|www\.)|^[\w-]+\.(org|com|net|ie)$/i;

/**
 * An index item's `aliases`: the values of the name fields in order, blanks dropped. When a field
 * was blank, `nameFields` gives the position (in the index's own `nameFields`) of each value kept.
 * @param {readonly string[]} fields
 * @param {(field: string) => string} read
 * @returns {{ aliases: string[], nameFields?: number[] }}
 */
export function indexNames(fields, read) {
  const kept = fields.map((field, position) => ({ position, value: read(field) })).filter((entry) => entry.value);
  return {
    aliases: kept.map((entry) => entry.value),
    ...(kept.length < fields.length ? { nameFields: kept.map((entry) => entry.position) } : {}),
  };
}

/**
 * A place's own names, and what it lies in (in title case where the data has capitals). An index
 * that does not say its fields, or a map not listed above, gives every value as a name.
 * @param {string} mapId
 * @param {{ nameFields?: readonly string[] }} index
 * @param {{ aliases?: unknown, nameFields?: readonly number[] }} item
 * @returns {{ names: string[], within: { barony?: string, county?: string, province?: string } }}
 */
export function placeFacts(mapId, index, item) {
  const roles = PLACE_FIELDS[mapId] || {};
  /** @type {string[]} */
  const names = [];
  /** @type {{ barony?: string, county?: string, province?: string }} */
  const within = {};
  (Array.isArray(item.aliases) ? item.aliases : []).forEach((raw, i) => {
    const value = String(raw ?? '').trim();
    const field = index.nameFields?.[item.nameFields ? /** @type {number} */ (item.nameFields[i]) : i];
    const role = (field && roles[field]) || 'name';
    if (!value || role === 'code') return;
    if (role !== 'name') within[role] = titleCaseCaps(value);
    else if (!WEB_ADDRESS.test(value)) names.push(value);
  });
  if (within.county?.toUpperCase() === NOT_A_COUNTY) {
    const county = COUNTY_OF_BARONY[(within.barony || '').toUpperCase()];
    if (county) within.county = county; else delete within.county;
  }
  return { names, within };
}
