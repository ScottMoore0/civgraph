/**
 * The QUB Library catalogue's formats, grouped for the Independent QUB Library Search's Format
 * filter: one list for the server's filter (packages/api/src/handlers/qub/_query.js, `format=`)
 * and the app's tick boxes and result labels (site/apps/qub-catalogue/), so the two never
 * disagree. Served at /pkg/core/src/qub-formats.mjs (packages/served.json).
 *
 * The values are the `format` column of the catalogue database as built from the November 2026
 * snapshot (scripts/records/qub/build-qub-db.py): the material type, " (online)" for an
 * electronic copy. A value no group names (an image, a kit, a computer file, a sound recording, an
 * empty format) is in Other.
 */

/** @typedef {'book' | 'journal' | 'map' | 'manuscript' | 'video' | 'other'} QubFormatGroup */

/**
 * The groups in the order the filter lists them, each with the formats it holds.
 * @type {ReadonlyArray<{ id: QubFormatGroup, label: string, formats: readonly string[] }>}
 */
export const QUB_FORMAT_GROUPS = Object.freeze([
  { id: 'book', label: 'Book', formats: ['Book', 'Book (online)', 'Part of a book', 'Part of a book (online)'] },
  { id: 'journal', label: 'Journal or series', formats: ['Journal or series', 'Journal or series (online)', 'Updating resource'] },
  { id: 'map', label: 'Map', formats: ['Map', 'Map (online)', 'Manuscript map'] },
  { id: 'manuscript', label: 'Manuscript or collection', formats: ['Manuscript', 'Manuscript (online)', 'Mixed materials', 'Collection', 'Collection (online)'] },
  { id: 'video', label: 'Film or video', formats: ['Film or video', 'Film or video (online)'] },
  { id: 'other', label: 'Other', formats: [] },
]);

/** The group ids, in order. */
export const QUB_FORMAT_IDS = Object.freeze(QUB_FORMAT_GROUPS.map((g) => g.id));

/** Every format a named group holds (Other is the rest). */
export const QUB_NAMED_FORMATS = Object.freeze(QUB_FORMAT_GROUPS.flatMap((g) => g.formats));

/**
 * The group of a record's format.
 * @param {unknown} format
 * @returns {QubFormatGroup}
 */
export function qubFormatGroup(format) {
  const value = String(format ?? '');
  return QUB_FORMAT_GROUPS.find((g) => g.formats.includes(value))?.id ?? 'other';
}

/** Is the copy electronic ("Book (online)")? @param {unknown} format */
export const isOnlineFormat = (format) => /\(online\)\s*$/i.test(String(format ?? ''));
