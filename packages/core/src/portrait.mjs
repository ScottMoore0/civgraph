/**
 * A person's portrait as a page shows it: the URL of Civgraph's own copy on data.civgraph.net,
 * its size, the alt text and the parts of the credit line. Pure, so Browse and the map app's
 * person pages show the same thing (the cg-portrait template in packages/ui renders it).
 *
 * The record's `portrait` (scripts/lib/person-portraits.mjs recordPortrait) names the stored
 * file; the files live under PORTRAITS.prefix, one folder per Commons standard width.
 */

/**
 * The portrait on a Browse person record.
 * @typedef {{ file: string, width: number, height: number, listWidth?: number, listHeight?: number,
 *   author?: string, licence: string, licenceUrl?: string, source: string }} RecordPortrait
 */
/**
 * @typedef {{ src: string, width: number, height: number, alt: string, author: string,
 *   licence: string, licenceUrl: string, source: string }} PortraitView
 */

const FILE = /^[0-9a-f]{16}\.(?:jpg|png|webp|gif)$/;
const HTTP = /^https:\/\//;

/**
 * The view of a record's portrait, or null when the record has none or it is malformed.
 * @param {unknown} portrait  the record's `portrait`
 * @param {unknown} name  the person's name, for the alt text
 * @param {{ dataOrigin: string, prefix: string, width: number, list?: boolean }} where
 *   the data origin, PORTRAITS.prefix, and the folder's width (PORTRAITS.widths.page or .list)
 * @returns {PortraitView | null}
 */
export function portraitView(portrait, name, { dataOrigin, prefix, width, list = false }) {
  if (!portrait || typeof portrait !== 'object') return null;
  const p = /** @type {Partial<RecordPortrait>} */ (portrait);
  const file = String(p.file || '');
  const source = String(p.source || '');
  if (!FILE.test(file) || !HTTP.test(source) || !p.licence) return null;
  const w = Number(list ? p.listWidth : p.width);
  const h = Number(list ? p.listHeight : p.height);
  if (!(w > 0 && h > 0)) return null;
  return {
    src: `${dataOrigin}/${prefix}/${width}/${file}`,
    width: w,
    height: h,
    alt: `Photo of ${String(name || '').trim()}`.trim(),
    author: String(p.author || ''),
    licence: String(p.licence),
    licenceUrl: /^https?:\/\//.test(String(p.licenceUrl || '')) ? String(p.licenceUrl) : '',
    source,
  };
}
