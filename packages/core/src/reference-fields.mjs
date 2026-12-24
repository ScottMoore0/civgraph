// @ts-check
/**
 * A map reference's facts as fields beside it, in place of a note (owner, 24 Dec 2026, the structured-labels
 * table, 45-49: "submitted, pages, scale, law that brought it into force, and what we used it for"). The
 * reference (data/database/maps.json) holds `fields`, each [field, value]; the labels are keyed in
 * data/i18n/strings/app.txt (R10). Labels the table names are approved; the others are drafts, as is every
 * value (data/owner-wording.json, place map-reference:<map>:<label>). Pure.
 */

/** The fields' labels (keys catalogue.reference_field.* of data/i18n/strings/app.txt). */
export const REFERENCE_FIELD_TEXT = Object.freeze({
  submitted: 'Submitted',
  pages: 'Pages',
  scale: 'Scale',
  // Drafts: the table names these fields but not their words.
  sheets: 'Sheets',
  inForce: 'Brought into force by',
  usedFor: 'Used for',
  aiLines: 'Lines drawn with AI tools',
});

/** @typedef {keyof typeof REFERENCE_FIELD_TEXT} ReferenceField */
/** @typedef {[ReferenceField, string][]} ReferenceFields */

/**
 * The fields as one text, for the sign-off register: "Label: value" each, joined by " · ".
 * @param {ReferenceFields | undefined} fields
 */
export const referenceFieldsText = (fields) => (fields || []).map(([field, value]) => `${REFERENCE_FIELD_TEXT[field] || field}: ${value}`).join(' · ');

/**
 * The fields as a list beside the reference, or '' for none.
 * @param {ReferenceFields | undefined} fields
 * @param {(s: unknown) => string} esc
 */
export function referenceFieldsHtml(fields, esc) {
  if (!fields?.length) return '';
  return ` <dl class="catalogue-detail__ref-fields">${fields.map(([field, value]) => `<div><dt>${esc(REFERENCE_FIELD_TEXT[field] || field)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`;
}
