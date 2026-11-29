/**
 * The STV transfers view, its SVG and text: string renderers for the stage view and the flow
 * view, the screen-reader table of every stage, and the standalone image the view exports.
 *
 *   renderTransfersBarsSvg(model, layout, frame)   the stage view at the end of one stage
 *   renderTransfersFlowSvg(model, flowLayout)      every transfer of the count as bands
 *   transfersTableHtml(model)                      each candidate's total at every stage, as a table
 *   transfersExportSvg(svg, parts)                 a drawing made standalone: its own colours
 *                                                  (the transfers palette), a heading, no page CSS
 *
 * On the page the drawing's colours come from the map app's stylesheet (test2.css, the
 * .stv-transfers rules, on the design tokens); party colours and the non-transferable fill are
 * data (the parties and colours registries) and are written as fills. Every transform is an
 * attribute, so the exported file needs no CSS to place anything; the browser half animates the
 * same transforms (packages/map/src/stv-transfers.mjs).
 *
 * Pure: no DOM.
 */
import { escapeHtml } from '../../../core/src/html.js';
import { TRANSFERS_COLOURS } from './colours.mjs';
import { strokeIconSvg, TRANSFERS_ICON_PATHS } from './icons.mjs';
import { NT_ROW_ID } from './stv-transfers-layout.mjs';
import { fillTransfersText, formatTransferVotes, transferStageHeading, transferStageNotes, transferStagePosition, transferStatusText, transfersModelNotes, TRANSFERS_TEXT } from './stv-transfers-model.mjs';

/** @typedef {import('./stv-transfers-model.mjs').TransfersModel} TransfersModel */
/** @typedef {import('./stv-transfers-layout.mjs').TransfersBarsLayout} TransfersBarsLayout */
/** @typedef {import('./stv-transfers-layout.mjs').TransfersFrame} TransfersFrame */
/** @typedef {import('./stv-transfers-layout.mjs').TransfersRowFrame} TransfersRowFrame */
/** @typedef {import('./stv-transfers-layout.mjs').TransfersFlowLayout} TransfersFlowLayout */

/** @param {number} v */
const n1 = (v) => String(Math.round(v * 10) / 10);
/** @param {number} v */
const n4 = (v) => String(Math.round(v * 10000) / 10000);

/**
 * A bar's transform: from the plot's left edge, as long as `length` (a full-plot-width rect scaled).
 * @param {TransfersBarsLayout} layout @param {number} length
 */
export function transfersBarTransform(layout, length) {
  const s = layout.plotWidth > 0 ? length / layout.plotWidth : 0;
  return `translate(${n1(layout.plotX)},0) scale(${n4(s)},1)`;
}

/** @param {TransfersRowFrame} row */
const rowClass = (row) => `stv-transfers__row stv-transfers__row--${row.standing}${row.donor ? ' is-donor' : ''}${row.gain ? ' is-gain' : ''}`;

/**
 * One row's markup: its title, name, track, bar and figure.
 * @param {TransfersBarsLayout} layout @param {TransfersRowFrame} row
 */
function rowSvg(layout, row) {
  const name = layout.names[row.id] ?? '';
  const nameY = layout.textBaseline;
  const barY = layout.barOffset;
  const value = `${escapeHtml(row.value)}${row.status ? `<tspan class="stv-transfers__status" dx="6">${escapeHtml(row.status)}</tspan>` : ''}`;
  const valueAnchor = layout.compact ? ' text-anchor="end"' : '';
  const valueY = layout.compact ? nameY : layout.textBaseline;
  const fill = row.colour ? ` fill="${escapeHtml(row.colour)}"` : '';
  return `<g class="${rowClass(row)}" data-row="${escapeHtml(row.id)}" transform="translate(0,${n1(row.y)})">`
    + `<title>${escapeHtml(row.title)}</title>`
    + `<text class="stv-transfers__name" x="${n1(layout.nameX)}" y="${nameY}">${escapeHtml(name)}</text>`
    + `<rect class="stv-transfers__track" x="${n1(layout.plotX)}" y="${barY}" width="${n1(layout.plotWidth)}" height="${layout.barHeight}"/>`
    + `<rect class="stv-transfers__bar" x="0" y="${barY}" width="${n1(layout.plotWidth)}" height="${layout.barHeight}"${fill} transform="${transfersBarTransform(layout, row.length)}"/>`
    + `<text class="stv-transfers__value"${valueAnchor} x="0" y="${valueY}" transform="translate(${n1(row.valueX)},0)">${value}</text>`
    + '</g>';
}

/**
 * The quota line (STV) or the highest average that took the seat (D'Hondt), with its label.
 * @param {TransfersModel} model @param {TransfersBarsLayout} layout @param {TransfersFrame} frame
 */
function thresholdSvg(model, layout, frame) {
  if (frame.thresholdX === null || frame.threshold === null) return '';
  const label = model.kind === 'dhondt' ? TRANSFERS_TEXT.quotient : TRANSFERS_TEXT.quota;
  const text = label.replace('{n}', formatTransferVotes(frame.threshold));
  const x = frame.thresholdX;
  // The label sits over the line, kept inside the drawing.
  const anchor = x > layout.width * 0.7 ? 'end' : x < layout.width * 0.3 ? 'start' : 'middle';
  const y1 = layout.top - 4;
  const y2 = layout.top + layout.rows * layout.rowHeight;
  // Compact rows write their figures on the line above each bar: the line crosses the bars only.
  const line = layout.compact
    ? `<path d="${Array.from({ length: layout.rows }, (_, k) => `M0,${n1(layout.top + k * layout.rowHeight + layout.barOffset - 2)}V${n1(layout.top + k * layout.rowHeight + layout.barOffset + layout.barHeight + 2)}`).join('')}"/>`
    : `<line x1="0" x2="0" y1="${y1}" y2="${n1(y2)}"/>`;
  return `<g class="stv-transfers__threshold" transform="translate(${n1(x)},0)">`
    + line
    + `<text x="0" y="${layout.thresholdLabelY}" text-anchor="${anchor}">${escapeHtml(text)}</text></g>`;
}

/**
 * The stage view at the end of a stage. The rows sit in their frame's order; the browser half
 * moves them between frames.
 * @param {TransfersModel} model
 * @param {TransfersBarsLayout} layout
 * @param {TransfersFrame} frame
 * @param {{ id?: string, label?: string }} [options]
 */
export function renderTransfersBarsSvg(model, layout, frame, options = {}) {
  const heading = transferStageHeading(model, frame.index);
  const label = options.label || heading.full;
  const ntFill = TRANSFERS_COLOURS['nonTransferable'] || '';
  const rows = frame.rows.map((row) => rowSvg(layout, row.id === NT_ROW_ID && !row.colour ? { ...row, colour: ntFill } : row)).join('');
  return `<svg class="stv-transfers__svg stv-transfers__svg--${layout.compact ? 'compact' : 'wide'}" xmlns="http://www.w3.org/2000/svg"`
    + `${options.id ? ` id="${escapeHtml(options.id)}"` : ''} viewBox="0 0 ${layout.width} ${layout.height}" width="${layout.width}" height="${layout.height}"`
    + ` role="img" aria-label="${escapeHtml(label)}" style="font-size:${layout.font}px" data-stage="${frame.index}">`
    // The line under the rows, so no figure is struck through; it shows through the tracks.
    + thresholdSvg(model, layout, frame)
    + `<g class="stv-transfers__rows">${rows}</g>`
    + '<g class="stv-transfers__packets"></g>'
    + '</svg>';
}

/**
 * The flow view.
 * @param {TransfersModel} model
 * @param {TransfersFlowLayout} flow
 * @param {{ label?: string }} [options]
 */
export function renderTransfersFlowSvg(model, flow, options = {}) {
  const label = options.label || model.constituency;
  const links = flow.links.map((l) => `<path class="stv-flow__link stv-flow__link--${l.kind}" d="${l.d}"${l.colour ? ` fill="${escapeHtml(l.colour)}"` : ''}>${l.title ? `<title>${escapeHtml(l.title)}</title>` : ''}</path>`).join('');
  const nodes = flow.nodes.map((n) => {
    const w = n.kind === 'parcel' ? Math.max(3, Math.min(8, flow.nodeWidth)) : flow.nodeWidth;
    return `<rect class="stv-flow__node stv-flow__node--${n.kind}" x="${n1(n.x)}" y="${n1(n.y)}" width="${w}" height="${n1(Math.max(0.5, n.h))}"${n.colour ? ` fill="${escapeHtml(n.colour)}"` : ''}><title>${escapeHtml(n.title)}</title></rect>`;
  }).join('');
  const columns = flow.columns.map((c) => `<text class="stv-flow__column" x="${n1(c.x)}" y="${flow.font + 2}" text-anchor="middle"><title>${escapeHtml(c.title)}</title>${escapeHtml(c.label)}</text>`).join('');
  const labels = flow.labels.map((l) => `<text class="stv-flow__label" x="${n1(l.x)}" y="${n1(l.y)}" text-anchor="end"><title>${escapeHtml(l.title)}</title>${escapeHtml(l.text)}</text>`).join('');
  return `<svg class="stv-transfers__svg stv-flow" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${flow.width} ${flow.height}" width="${flow.width}" height="${flow.height}"`
    + ` role="img" aria-label="${escapeHtml(label)}" style="font-size:${flow.font}px">`
    + `<g class="stv-flow__links">${links}</g><g class="stv-flow__nodes">${nodes}</g><g class="stv-flow__columns">${columns}</g><g class="stv-flow__labels">${labels}</g></svg>`;
}

/**
 * Every candidate's total at every stage, with what each stage did, as a table (for screen
 * readers, and the same figures as the drawing).
 * @param {TransfersModel} model
 * @param {{ caption?: string, className?: string }} [options]
 */
export function transfersTableHtml(model, options = {}) {
  if (!model.stages.length) return '';
  const heads = model.stages.map((_, i) => `<th scope="col">${escapeHtml(transferStageHeading(model, i).full)}</th>`).join('');
  const last = model.stages.length - 1;
  const body = model.candidates.map((c) => `<tr><th scope="row">${escapeHtml(c.name)}${c.party && c.party !== c.name ? ` (${escapeHtml(c.party)})` : ''}</th>`
    + model.stages.map((_, i) => {
      const prev = i > 0 ? (c.totals[i - 1] ?? 0) : null;
      const d = prev === null ? 0 : (c.totals[i] ?? 0) - prev;
      const change = Math.abs(d) > 0.005 ? ` (${d > 0 ? '+' : '−'}${formatTransferVotes(Math.abs(d))})` : '';
      return `<td>${escapeHtml(formatTransferVotes(c.totals[i]))}${escapeHtml(change)}</td>`;
    }).join('')
    + `<td>${escapeHtml(model.kind === 'dhondt' ? String(c.seats[last] ?? 0) : transferStatusText(model, c, last))}</td></tr>`).join('');
  const nt = model.kind === 'stv' && model.nonTransferable.some((v) => v > 0.005)
    ? `<tr><th scope="row">${escapeHtml(TRANSFERS_TEXT.nonTransferable)}</th>${model.nonTransferable.map((v) => `<td>${escapeHtml(formatTransferVotes(v))}</td>`).join('')}<td></td></tr>`
    : '';
  const notes = transfersModelNotes(model).map((n) => `<p>${escapeHtml(n)}</p>`).join('');
  const statusHead = model.kind === 'dhondt' ? TRANSFERS_TEXT.seatsWon.replace('{n} ', '') : TRANSFERS_TEXT.elected;
  return `<div class="${escapeHtml(options.className || 'visually-hidden')}"><table><caption>${escapeHtml(options.caption || model.constituency)}</caption>`
    + `<thead><tr><td></td>${heads}<th scope="col">${escapeHtml(statusHead)}</th></tr></thead><tbody>${body}${nt}</tbody></table>${notes}</div>`;
}

/**
 * The stylesheet of an exported drawing: the transfers palette's colours on the classes the
 * renderers write, so the file looks as it does on the page in the light theme.
 */
export function transfersExportStyle() {
  const c = TRANSFERS_COLOURS;
  return `svg{font-family:'DejaVu Sans',Arial,sans-serif;background:${c['exportBackground']}}`
    + `text{fill:${c['exportText']}}`
    + `.stv-transfers__status,.stv-flow__column,.stv-export__note{fill:${c['exportMuted']};font-weight:400}`
    + `.stv-transfers__track{fill:${c['exportGrid']}}`
    + `.stv-transfers__value{font-weight:700;paint-order:stroke;stroke:${c['exportBackground']};stroke-width:3px;stroke-linejoin:round}`
    + `.stv-transfers__row--excluded .stv-transfers__bar,.stv-transfers__row--excluded .stv-transfers__name{opacity:.45}`
    + `.stv-transfers__row--elected .stv-transfers__name{font-weight:700}`
    + `.stv-transfers__threshold line,.stv-transfers__threshold path{fill:none;stroke:${c['exportQuota']};stroke-width:1.5;stroke-dasharray:4 3}`
    + `.stv-transfers__threshold text{fill:${c['exportQuota']};font-weight:700}`
    + `.stv-flow__link--carry{opacity:.28}.stv-flow__link--transfer{opacity:.6}`
    + '.stv-export__title{font-weight:700}';
}

/**
 * A drawing as a standalone SVG file: its own stylesheet, a white ground, and the contest and
 * stage written above it.
 * @param {string} svg the drawing (renderTransfersBarsSvg or renderTransfersFlowSvg)
 * @param {{ width: number, height: number, font: number, title: string, subtitle?: string, notes?: string[] }} parts
 * @returns {{ svg: string, width: number, height: number }}
 */
export function transfersExportSvg(svg, parts) {
  const head = 44;
  const notes = parts.notes || [];
  const foot = notes.length ? notes.length * 16 + 8 : 0;
  const width = Math.ceil(parts.width + 24);
  const height = Math.ceil(parts.height + head + foot + 12);
  const inner = svg.replace(/^<svg\b[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  const bg = TRANSFERS_COLOURS['exportBackground'] || '';
  return {
    width,
    height,
    svg: `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
      + `<style>${transfersExportStyle()}</style><rect width="100%" height="100%" fill="${escapeHtml(bg)}"/>`
      + `<text class="stv-export__title" x="12" y="20" font-size="15">${escapeHtml(parts.title)}</text>`
      + (parts.subtitle ? `<text class="stv-export__note" x="12" y="38" font-size="12">${escapeHtml(parts.subtitle)}</text>` : '')
      + `<g transform="translate(12,${head})" font-size="${parts.font}">${inner}</g>`
      + notes.map((n, i) => `<text class="stv-export__note" x="12" y="${head + parts.height + 18 + i * 16}" font-size="11">${escapeHtml(n)}</text>`).join('')
      + '</svg>',
  };
}

/**
 * The view's markup around the drawing: the toolbar (Restart, Previous, Play, Next, the stage
 * slider, Stages or Flow, the downloads), the stage heading, its notes, the drawing's box (with
 * `stageHtml` in it, and stage `index`'s heading filled, when given: the gallery draws it so),
 * the count's notes and the table of every stage for screen readers. The browser half
 * (packages/map/src/stv-transfers.mjs) mounts this, then fills and wires it.
 * @param {TransfersModel} model
 * @param {{ name: string, index?: number, stageHtml?: string }} options
 */
export function transfersShellHtml(model, { name, index = 0, stageHtml = '' }) {
  if (model.kind === 'none') return `<p class="stv-transfers__empty">${escapeHtml(TRANSFERS_TEXT.noCount)}</p>`;
  const last = Math.max(0, model.stages.length - 1);
  const hasFlow = model.kind === 'stv' && model.stages.length > 1;
  const icon = (/** @type {keyof typeof TRANSFERS_ICON_PATHS} */ key) => strokeIconSvg(TRANSFERS_ICON_PATHS[key], 'stv-transfers__icon');
  const button = (/** @type {string} */ act, /** @type {string} */ label, /** @type {string} */ inner, extra = '') => `<button type="button" class="stv-transfers__button" data-act="${act}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}"${extra}>${inner}</button>`;
  const unitWord = (model.unit === 'seat' ? TRANSFERS_TEXT.seatN : model.unit === 'count' ? TRANSFERS_TEXT.countN : TRANSFERS_TEXT.stageN).replace(' {n}', '');
  const caption = model.unit === 'seat' ? TRANSFERS_TEXT.tableCaptionSeat : model.unit === 'count' ? TRANSFERS_TEXT.tableCaptionCount : TRANSFERS_TEXT.tableCaption;
  const heading = stageHtml ? transferStageHeading(model, index) : { number: '', action: '' };
  const i = Math.max(0, Math.min(last, index));
  return `<div class="stv-transfers__toolbar" role="toolbar" aria-label="${escapeHtml(TRANSFERS_TEXT.controls)}">`
    + `<div class="stv-transfers__transport">${button('restart', TRANSFERS_TEXT.restart, icon('restart'))}${button('previous', TRANSFERS_TEXT.previous, icon('previous'))}`
    + `${button('play', TRANSFERS_TEXT.play, icon('play'), ' aria-pressed="false"')}${button('next', TRANSFERS_TEXT.next, icon('next'))}</div>`
    + `<label class="stv-transfers__scrub"><span class="visually-hidden">${escapeHtml(unitWord)}</span>`
    + `<input class="stv-transfers__slider" type="range" min="0" max="${last}" step="1" value="${i}"${stageHtml ? ` aria-valuetext="${escapeHtml(transferStagePosition(model, i))}"` : ''}${last ? '' : ' disabled'}></label>`
    + `<span class="stv-transfers__position" aria-hidden="true">${stageHtml ? `${model.stages[i]?.number ?? i + 1} / ${model.stages[last]?.number ?? last + 1}` : ''}</span>`
    + (hasFlow ? `<div class="stv-transfers__views" role="group" aria-label="${escapeHtml(TRANSFERS_TEXT.view)}">`
      + `<button type="button" class="stv-transfers__view" data-view="stages" aria-pressed="true">${escapeHtml(TRANSFERS_TEXT.viewStages)}</button>`
      + `<button type="button" class="stv-transfers__view" data-view="flow" aria-pressed="false">${escapeHtml(TRANSFERS_TEXT.viewFlow)}</button></div>` : '')
    + `<div class="stv-transfers__exports">${button('svg', TRANSFERS_TEXT.downloadSvg, `${icon('download')}<span>SVG</span>`)}${button('png', TRANSFERS_TEXT.downloadPng, `${icon('download')}<span>PNG</span>`)}</div>`
    + '</div>'
    + `<div class="stv-transfers__heading" aria-live="polite" aria-atomic="true"><strong class="stv-transfers__number">${escapeHtml(heading.number)}</strong> <span class="stv-transfers__action">${escapeHtml(heading.action)}</span></div>`
    + `<p class="stv-transfers__notes">${stageHtml ? escapeHtml(transferStageNotes(model, i).join(' · ')) : ''}</p>`
    + `<div class="stv-transfers__stage" tabindex="0" role="group" aria-label="${escapeHtml(fillTransfersText(TRANSFERS_TEXT.region, { name }))}">${stageHtml}</div>`
    + `<div class="stv-transfers__foot">${transfersModelNotes(model).map((n) => `<p>${escapeHtml(n)}</p>`).join('')}<p class="visually-hidden">${escapeHtml(TRANSFERS_TEXT.keys)}</p></div>`
    + transfersTableHtml(model, { caption: fillTransfersText(caption, { name }) });
}
