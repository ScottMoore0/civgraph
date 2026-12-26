/**
 * What a statistic's Details page says beside its provider and references: the boundary map or
 * maps it is drawn on, its year, its areas, its source table, its licence, its notes and its
 * figures to download. Pure: ui/map-details.js places it.
 */
import { escapeHtml } from '../../../core/src/html.js';
import { statisticNoteFactsHtml } from './statistic-notes.mjs';

/** A link out, or plain text with no address. @param {string} text @param {string | undefined} url */
const link = (text, url) => (url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>` : escapeHtml(text));

/**
 * @param {{ year?: number, period?: string, areaType?: string, table?: string, source?: { title?: string, url?: string } } & import('./statistic-notes.mjs').StatisticNoteFacts} entry
 * @param {object} around
 * @param {{ id: string, name: string }[]} around.boundaries  the boundary maps, each opening its Details
 * @param {{ name: string, url: string } | null} around.licence
 * @param {string[]} around.notes
 * @param {{ name: string, url: string }[]} around.files  its CSV files
 * @param {string} [around.explorer]  the Census Explorer's tables on its subject
 * @returns {string} rows of the Details page's facts
 */
export function statisticFactsHtml(entry, { boundaries, licence, notes, files, explorer = '' }) {
  const source = entry.source || {};
  // The table's title, with its code where the title leaves it out.
  const { title = '' } = source;
  const sourceTable = [title, title.includes(entry.table || '') ? '' : entry.table].filter(Boolean).join(', ');
  /** @type {[string, string][]} */
  const facts = [
    [boundaries.length > 1 ? 'Boundary maps' : 'Boundary map', boundaries.map((map) => `<a href="#detail=${encodeURIComponent(map.id)}" data-statistic-boundary="${escapeHtml(map.id)}">${escapeHtml(map.name)}</a>`).join(', ')],
    [entry.period ? 'Years' : 'Year', escapeHtml(String(entry.year || entry.period || ''))],
    ['Areas', escapeHtml(entry.areaType || '')],
    ['Source table', link(sourceTable, source.url)],
    ['Licence', licence ? link(licence.name, licence.url) : ''],
    ['Notes', notes.map((note) => `<span class="catalogue-detail__note">${escapeHtml(note)}</span>`).join('') + statisticNoteFactsHtml(entry, escapeHtml)],
    ['Census Explorer', explorer ? `<a href="${escapeHtml(explorer)}">Tables on this subject</a>` : ''],
    ['Figures', files.map((file) => `<a href="${escapeHtml(file.url)}" download>${escapeHtml(file.name)}</a>`).join(', ')],
  ];
  return facts.filter(([, html]) => html).map(([label, html]) => `
                <div class="catalogue-detail__meta-row">
                    <span class="catalogue-detail__meta-label">${label}</span>
                    <span class="catalogue-detail__meta-value">${html}</span>
                </div>`).join('');
}

/** @typedef {{ name: string, text: string }} RankedArea */
/** The areas in order, closed until asked for: their figures are fetched then. */
export const statisticRanksBoxHtml = () => '<details class="catalogue-detail__section catalogue-detail__ranks" data-statistic-ranks><summary>Highest and lowest areas</summary><div data-statistic-ranks-body aria-live="polite"><p>Loading the figures…</p></div></details>';

/**
 * The overall figure, then the areas from highest to lowest, or the first and last ten.
 * @param {{ all: RankedArea[], highest: RankedArea[], lowest: RankedArea[], overall: string }} ranks
 */
export function statisticRanksHtml({ all, highest, lowest, overall }) {
  /** @param {string} title @param {RankedArea[]} areas */
  const list = (title, areas) => (areas.length ? `<h4>${title}</h4><ol>${areas.map((area) => `<li><span>${escapeHtml(area.name)}</span> <b>${escapeHtml(area.text)}</b></li>`).join('')}</ol>` : '');
  return (overall ? `<p class="catalogue-detail__overall">All areas together: <b>${escapeHtml(overall)}</b></p>` : '')
    + list('Highest to lowest', all) + list('Highest ten', highest) + list('Lowest ten', [...lowest].reverse());
}
