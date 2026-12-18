/**
 * The results pane's secondary content, out of the table's way (owner, 18 Dec 2026): a contest's
 * notes (a correction, the counts' story), its source note and every source, closed by default
 * into one short line ("Sources (5) · Notes: Corrected"), and placed beside the table on a wide
 * pane, under it on a narrow one (the stylesheet decides, by the pane's width). Nothing is
 * dropped: the line opens to all of it. Pure: HTML strings and words.
 */
import { escapeHtml } from '../../../core/src/html.js';

/** The views whose table leaves room beside it on a wide pane; the count table and the trend chart take the width. */
export const BESIDE_VIEWS = Object.freeze(['party', 'candidate', 'local-party', 'results']);

/**
 * The disclosure's one line: how many sources (once the list has come; "Sources" until then, and
 * nothing when there are none) and the notes' labels.
 * @param {{ sources: number | null, noteLabels?: readonly string[] }} parts
 * @returns {string}
 */
export function contestAsideSummary({ sources, noteLabels = [] }) {
  const labels = [...new Set(noteLabels.map((label) => String(label || '').trim()).filter(Boolean))];
  const parts = [];
  if (sources === null) parts.push('Sources');
  else if (sources > 0) parts.push(`Sources (${sources})`);
  if (labels.length) parts.push(`Notes: ${labels.join(', ')}`);
  return parts.join(' · ') || 'Sources';
}

/**
 * The labels a contest's notes carry ("Corrected", "Counts"); a note without one is a "Note".
 * @param {readonly { label?: string | null }[] | null | undefined} notes
 * @returns {string[]}
 */
export function contestNoteLabels(notes) {
  if (!notes?.length) return [];
  return [...new Set(notes.map((note) => String(note?.label || '').trim() || 'Note'))];
}

/**
 * How many sources the line counts once the list has come: the list's, or the one the source note
 * cites when the list is empty.
 * @param {number} listed
 * @param {boolean} hasSourceNote
 */
export function contestSourceCount(listed, hasSourceNote) {
  return Math.max(Number(listed) || 0, hasSourceNote ? 1 : 0);
}

/**
 * The pane's layout: the table, and its secondary content beside it on a wide pane (`beside`, for
 * the views in BESIDE_VIEWS) or under it.
 * @param {{ main: string, aside: string, beside?: boolean }} parts
 * @returns {string}
 */
export function paneLayoutHtml({ main, aside, beside = false }) {
  return `<div class="election-contest-layout${beside ? ' election-contest-layout--beside' : ''}">`
    + `<div class="election-contest-layout__main">${main}</div>`
    + (aside ? `<aside class="election-contest-layout__aside">${aside}</aside>` : '')
    + '</div>';
}

/**
 * A contest's secondary content as one closed disclosure: its notes, its source note and the slot
 * the manager fills with every source (pane-methods.js fillSourceList, which also counts them in
 * the line). With no notes and no source note it starts hidden, until a source arrives.
 * @param {{ notesHtml?: string, sourceNoteHtml?: string, noteLabels?: readonly string[], slotHtml: string }} parts
 * @returns {string}
 */
export function contestAsideHtml({ notesHtml = '', sourceNoteHtml = '', noteLabels = [], slotHtml }) {
  const empty = !notesHtml && !sourceNoteHtml;
  return `<details class="election-contest-aside" data-election-aside data-note-labels="${escapeHtml(noteLabels.join('|'))}" data-source-note="${sourceNoteHtml ? '1' : '0'}"${empty ? ' hidden' : ''}>`
    + `<summary class="election-contest-aside__summary" data-election-aside-summary>${escapeHtml(contestAsideSummary({ sources: null, noteLabels }))}</summary>`
    + `<div class="election-contest-aside__body">${notesHtml}${sourceNoteHtml}${slotHtml}</div>`
    + '</details>';
}
