// @ts-check
/**
 * What a statistic's reader needs to know, as fields and a small table in place of a sentence (owner, 26 Dec
 * 2026, "Can we not use structured data, templates, tables or quotes/excerpts?"): the year of the boundaries,
 * the areas not on the map, and printed figures beside the ones to compare them with. The entry
 * (data/database/data-entries/*.json) holds `noteFields`, each [field, value], and `noteTable`, whose
 * columns are years or the keys below. Pure: the key of the statistic strip and the Details page draw it.
 */

/**
 * The labels. "Boundaries", "Not on the map" and "As printed" are lines the site already has;
 * the others are map.statistic_note.* of data/i18n/strings/app.txt (R10).
 */
export const STATISTIC_NOTE_TEXT = Object.freeze({
  boundaries: 'Boundaries',
  notOnMap: 'Not on the map',
  asPrinted: 'As printed',
  calculated: 'Calculated by Civgraph',
  combined: 'Combined figure',
  blank: 'Blank',
  noReturn: 'No return',
  ageNotKnown: 'Age not known',
  againstPrinted: 'Against the printed county figures',
  qualification: 'Qualification',
  notCounted: 'Not counted',
  changed: 'Boundaries since changed',
  censusDate: 'Census date',
  figuresFrom: 'Figures from',
  kitchens: 'Kitchens counted',
  ages: 'Ages',
});

/** @typedef {keyof typeof STATISTIC_NOTE_TEXT} NoteWord */
/** @typedef {{ noteFields?: [NoteWord, string][] | undefined, noteTable?: { of: string, columns: string[], rows: string[][] } | undefined }} StatisticNoteFacts */

/** @param {string} word a key of the labels, else itself (a year) */
const words = (word) => (Object.hasOwn(STATISTIC_NOTE_TEXT, word) ? STATISTIC_NOTE_TEXT[/** @type {NoteWord} */ (word)] : word);

/**
 * The fields and the table, or '' for a statistic with neither.
 * @param {StatisticNoteFacts} entry
 * @param {(s: unknown) => string} esc
 */
export function statisticNoteFactsHtml({ noteFields = [], noteTable }, esc) {
  const fields = noteFields.length ? `<dl class="statistic-note">${noteFields.map(([field, value]) => `<div><dt>${esc(words(field))}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>` : '';
  const table = noteTable ? `<table class="statistic-note__table"><caption>${esc(noteTable.of)}</caption><thead><tr><td></td>${noteTable.columns.map((c) => `<th scope="col">${esc(words(c))}</th>`).join('')}</tr></thead>`
    + `<tbody>${noteTable.rows.map(([name, ...cells]) => `<tr><th scope="row">${esc(name)}</th>${cells.map((c) => `<td>${esc(c || '–')}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '';
  return fields + table;
}
