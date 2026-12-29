/**
 * The statistics drawn on boundary maps (census, deprivation ...), kept in part files:
 *
 *   data/database/data-entries/<part>.json   {"dataEntries": [...]}, edited by hand or by an ingest script
 *   data/database/data-entries.json          the parts joined (scripts/build/data-entries.mjs): generated, tracked,
 *                                            and what the map, Browse and the catalogue builder read
 *
 * joinParts is the join; partErrors and joinedErrors are the rules a schema
 * (packages/registries/schemas/database/data-entries.schema.json) cannot state. Pure but for readParts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * A statistic, the fields these rules read. The whole shape is the schema's.
 * @typedef {{
 *   id: string, slug: string, name: string, geography: string, topic: string, topicLabel: string, theme: string,
 *   parts?: { geography: string }[], areaType: string, unit: string, year?: number, period?: string, breaks?: number[], domain: number[],
 *   estimate?: boolean, legendNote?: string, hidden?: boolean, mode?: string, grouping?: string, denominator?: { column?: string }, [field: string]: unknown
 * }} DataEntry
 */
/** @typedef {{ part: string, dataEntries: DataEntry[] }} Part */

export const PARTS_DIR = 'data/database/data-entries';
export const JOINED_FILE = 'data/database/data-entries.json';

/**
 * The parts in the order they are joined: the first statistics, each jurisdiction's census part (the
 * jurisdictions registry's order), the statistics beyond the census; a part not named here follows, by name.
 * @param {string} root
 */
const partOrder = (root) => ['existing', .../** @type {import('@civgraph/types').JurisdictionsRegistry} */ (JSON.parse(readFileSync(path.join(root, 'data/registries/jurisdictions.json'), 'utf8'))).jurisdictions.map((j) => j.id), 'beyond'];

/**
 * The part files, repository-relative, in the order they are joined.
 * @param {string} root
 * @returns {string[]}
 */
export function partFiles(root) {
  const order = partOrder(root);
  const rank = (/** @type {string} */ part) => (order.includes(part) ? order.indexOf(part) : order.length);
  return readdirSync(path.join(root, PARTS_DIR)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5))
    .sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1))
    .map((part) => `${PARTS_DIR}/${part}.json`);
}

/**
 * @param {string} root
 * @returns {Part[]}
 */
export function readParts(root) {
  return partFiles(root).map((file) => ({ part: path.basename(file, '.json'), dataEntries: JSON.parse(readFileSync(path.join(root, file), 'utf8')).dataEntries }));
}

/**
 * The text of data/database/data-entries.json: every part's entries, in order.
 * @param {Part[]} parts
 * @returns {string}
 */
export function joinParts(parts) {
  return `${JSON.stringify({ dataEntries: parts.flatMap((p) => p.dataEntries) })}\n`;
}

/**
 * The rules one entry must meet beyond its schema.
 * @param {DataEntry} entry
 * @returns {string[]}
 */
export function entryErrors(entry) {
  const errors = [];
  if (entry.slug !== entry.id) errors.push(`${entry.id}: slug ${entry.slug} is not the id`);
  if ((entry.year === undefined) === (entry.period === undefined)) errors.push(`${entry.id}: give a year or a period, one of them`);
  if (entry.estimate && !entry.legendNote) errors.push(`${entry.id}: an estimate needs a legendNote saying how it was made`);
  if (entry.mode && !(entry.grouping && entry.denominator?.column)) errors.push(`${entry.id}: a "${entry.mode}" map needs its grouping and the column of its total`);
  if (entry.grouping && !entry.mode) errors.push(`${entry.id}: a grouping is for a "most-common" map`);
  if (entry.breaks?.some((limit, i, all) => i > 0 && limit <= Number(all[i - 1]))) errors.push(`${entry.id}: breaks must rise`);
  return errors;
}

/**
 * A statistic's boundary maps must be maps the site has; one on a grouped map (a map drawn as
 * several layers) must list them in `parts`, or nothing would be drawn.
 * @param {DataEntry[]} entries
 * @param {{ id: string, isGroup?: boolean, variants?: ({ id?: string } | null)[] }[]} maps  data/database/maps.json
 * @returns {string[]}
 */
export function geographyErrors(entries, maps) {
  const known = new Set(maps.flatMap((map) => [map.id, ...(map.variants || []).map((variant) => variant?.id)]));
  const grouped = new Set(maps.filter((map) => map.isGroup).map((map) => map.id));
  return entries.flatMap((entry) => {
    const drawn = entry.parts?.map((part) => part.geography) || [];
    const errors = [entry.geography, ...drawn].filter((id) => !known.has(id)).map((id) => `${entry.id}: ${id} is not a map in maps.json`);
    if (grouped.has(entry.geography) && !drawn.length) errors.push(`${entry.id}: ${entry.geography} is a grouped map: list its maps in parts`);
    for (const id of drawn) if (grouped.has(id)) errors.push(`${entry.id}: part ${id} is a grouped map: list its own maps`);
    if (new Set(drawn).size !== drawn.length) errors.push(`${entry.id}: a boundary map is in parts twice`);
    return errors;
  });
}

/**
 * The rules the parts must meet together: an id used once; a topic with one label, theme and unit;
 * one areaType for a boundary map, or for the set of maps a statistic of several parts draws; and one set of breaks for a topic at an area type, so that its
 * years can be compared.
 * @param {DataEntry[]} entries
 * @returns {string[]}
 */
export function joinedErrors(entries) {
  /** @type {string[]} */
  const errors = [];
  /** @type {Map<string, { id: string, value: string }>} */
  const first = new Map();
  /** @param {string} key @param {unknown} value @param {DataEntry} entry @param {string} what */
  const same = (key, value, entry, what) => {
    const text = JSON.stringify(value ?? null);
    const seen = first.get(key);
    if (!seen) first.set(key, { id: entry.id, value: text });
    else if (seen.value !== text) errors.push(`${entry.id}: ${what} is ${text}, but ${seen.id} says ${seen.value}`);
  };
  const ids = new Set();
  for (const entry of entries) {
    if (ids.has(entry.id)) errors.push(`${entry.id}: listed twice`);
    ids.add(entry.id);
    same(`label ${entry.topic}`, entry.topicLabel, entry, `topicLabel of topic ${entry.topic}`);
    same(`theme ${entry.topic}`, entry.theme, entry, `theme of topic ${entry.topic}`);
    same(`unit ${entry.topic}`, entry.unit, entry, `unit of topic ${entry.topic}`);
    const drawn = [...new Set([entry.geography, ...(entry.parts || []).map((p) => p.geography)])].sort().join(' + ');
    same(`area ${drawn}`, entry.areaType, entry, `areaType of ${drawn}`);
    same(`breaks ${entry.topic} ${entry.areaType}`, entry.breaks, entry, `breaks of ${entry.topic} by ${entry.areaType}`);
  }
  return errors;
}
