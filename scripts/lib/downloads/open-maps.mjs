// @ts-check
/**
 * Which maps a visitor can open on the site today: the one rule for every file Downloads offers
 * (the page, the combined files, the list of map files). It is the site's own two rules together:
 *   - Browse's: a map has a page when isPublicMap (packages/map/src/public-map.mjs) says so, which
 *     leaves out a hidden map, one still to be added and one nothing draws; and
 *   - the catalogue's: a map or a part in catalogue.source.json `hidden` (a copy, one Phelim Birch
 *     asked to have removed, one not signed off) is kept out of it, although its old page answers.
 * Pure: inputs.mjs reads the files.
 */
import { publicMaps } from '@civgraph/map/public-map.mjs';

/**
 * @typedef {{ id?: unknown, hidden?: unknown, placeholder?: unknown }} Part  an entry of a map's `variants`
 * @typedef {{ map: (id: string) => boolean, parts: (parts: Part[], hasOwnFile: boolean) => Part[] }} OpenMaps
 */

/**
 * @param {import('@civgraph/map/public-map.mjs').CatalogueMap[]} maps  maps.json `maps`
 * @param {ReadonlySet<string>} drawn  the maps the renderer has a layer for (render/metadata sourceMapId)
 * @param {ReadonlySet<string>} keptOut  the ids the catalogue keeps out (catalogue.source.json `hidden`)
 * @returns {OpenMaps}
 */
export function openMaps(maps, drawn, keptOut) {
  const open = new Set(publicMaps(maps, (id) => drawn.has(id)).map((m) => m.id));
  const waiting = new Set(maps.filter((m) => m.placeholder).map((m) => m.id));
  return {
    map: (id) => open.has(id) && !keptOut.has(id),
    // A map with no file but its parts', all kept out as the same map again (the two of the
    // Geological Survey of Northern Ireland, by age and by formation), still draws that file.
    parts(parts, hasOwnFile) {
      const ready = parts.filter((v) => !v.hidden && !v.placeholder && !waiting.has(String(v.id)));
      const listed = ready.filter((v) => !keptOut.has(String(v.id)));
      return listed.length || hasOwnFile ? listed : ready;
    },
  };
}
