/**
 * What exists: every map the site can load, from the three places the site defines them.
 *
 *   data/database/maps.json          the maps database (most maps; hidden ones are parts of others)
 *   render/metadata/maps-test.json   layers defined only for the map renderer (3D terrain, LiDAR,
 *                                    point clouds), and their children (variantOf)
 *   data/database/data-entries.json  census statistics drawn on a boundary map, each dated by its
 *                                    census day (data/registries/census-dates.json)
 *
 * Shared by migrate-, build- and check-catalogue.mjs so they agree on what must be placed.
 * A record's `partOf` names the map it is a part of (a county's sheet, a river basin's tile);
 * parts are reached through their parent and are not placed in the arrangement themselves.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { censusDateOf } from '@civgraph/registries/census-dates.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';

/**
 * A catalogue record: a maps.json entry, a renderer layer or a data entry, with where it came from.
 * @typedef {{ id: string, origin: string, partOf?: string, name?: string, label?: string, hidden?: boolean, [field: string]: unknown }} CatalogueRecord
 * @typedef {{ id: string, label: string | undefined }} PartLink
 */

const read = (/** @type {string} */ root, /** @type {string} */ p) => JSON.parse(readFileSync(path.join(root, p), 'utf8'));

/** @returns {{ records: Map<string, CatalogueRecord>, parts: Map<string, PartLink[]> }} */
export function loadRecords(root = process.cwd()) {
  const maps = read(root, 'data/database/maps.json').maps;
  const layers = read(root, 'render/metadata/maps-test.json').layers || [];
  const censusDates = loadRegistry('census-dates', { root });
  const dataEntries = Object.values(read(root, 'data/database/data-entries.json').dataEntries || {});

  /** @type {Map<string, CatalogueRecord>} */
  const records = new Map();
  for (const m of maps) records.set(m.id, { ...m, origin: 'maps' });
  for (const l of layers) {
    const id = l.sourceMapId || l.id;
    if (records.has(id)) continue;
    records.set(id, { ...l, id, origin: 'layer', partOf: l.variantOf || undefined });
  }
  for (const e of dataEntries) if (!records.has(e.id)) records.set(e.id, { ...e, date: censusDateOf(censusDates, e) || String(e.year || e.period), origin: 'data' });

  // Parts named by their parent (maps.json `variants`) are parts whatever their own record says.
  for (const m of maps) {
    for (const v of m.variants || []) {
      const id = typeof v === 'string' ? v : v.id;
      if (!id || id === m.id) continue;
      const rec = records.get(id);
      if (rec) rec.partOf = rec.partOf || m.id;
      else records.set(id, { ...(typeof v === 'string' ? {} : v), id, name: v.label || v.name || id, origin: 'part', partOf: m.id });
    }
  }
  // Children of each map, in the order their parent lists them, then the renderer's children.
  /** @type {Map<string, PartLink[]>} */
  const parts = new Map();
  for (const m of maps) {
    /** @type {{ id: string, label?: string, name?: string }[]} */
    const list = (m.variants || []).map((/** @type {string | { id: string }} */ v) => (typeof v === 'string' ? { id: v } : v)).filter((/** @type {{ id: string }} */ v) => v.id && v.id !== m.id);
    if (list.length) parts.set(m.id, list.map((v) => ({ id: v.id, label: v.label || v.name || records.get(v.id)?.name || v.id })));
  }
  for (const r of records.values()) {
    if (r.origin !== 'layer' || !r.partOf) continue;
    if (!parts.has(r.partOf)) parts.set(r.partOf, []);
    // set just above when it was missing
    if (!/** @type {PartLink[]} */ (parts.get(r.partOf)).some((p) => p.id === r.id)) /** @type {PartLink[]} */ (parts.get(r.partOf)).push({ id: r.id, label: r.name });
  }
  return { records, parts };
}

/** Maps that must be placed in the arrangement: not parts, not hidden. */
export function placeable(/** @type {Map<string, CatalogueRecord>} */ records) {
  return [...records.values()].filter((r) => !r.partOf && !r.hidden);
}

/**
 * Whether a map that copies another map's areas (its record's `parentId`, `cloneOf` or `aliasOf`)
 * shows another subject on them: its category differs from that map's (a referendum counted by
 * Westminster constituency, `cloneOf: "pc-2008"`, category "referendums" against "parliamentary").
 * A copy in the same category is the same map (Provinces 2019 is the 1955 map). Unknown either
 * way counts as the same map.
 * @param {Record<string, unknown> | undefined} own  the copying map's record
 * @param {Record<string, unknown> | undefined} of  the record of the map it copies
 * @returns {boolean}
 */
export function otherSubject(own, of) {
  return Boolean(own?.['category'] && of?.['category'] && own['category'] !== of['category']);
}
