/**
 * The STV transfers view, its layout maths: where every row, bar, label and band goes for a given
 * box, worked out from the box's real width AND height (the container's, measured by the
 * browser half), so nothing is scaled after the fact and no text drops below 11px.
 *
 *   layoutTransfersBars(model, box)   the stage view: one row a candidate (and the
 *                                     non-transferable pile), bars against the quota line
 *   transfersFrame(model, layout, i)  each row's place, bar length and labels at the end of stage i
 *   layoutTransfersFlow(model, box)   the flow view: a column a stage, every transfer a band
 *
 * Two shapes of row: wide (name, bar, figure on one line) from COMPACT_BELOW px up; compact (the
 * name and figure on a line above a full-width bar) below it, for phones. Names that do not fit
 * are cut with an ellipsis; the full name is in each row's title (drawn by stv-transfers-svg.mjs).
 * Rows are as tall as the box allows between a floor and a ceiling; a box too short for the floor
 * gets a taller drawing and its container scrolls, so the last candidate is always reachable.
 *
 * Pure: no DOM. Text is measured by `measure` when the browser passes one, else estimated.
 */
import { formatTransferVotes, transferRowOrder, transferStandingAt, transferStatusText, TRANSFERS_TEXT, fillTransfersText } from './stv-transfers-model.mjs';

/** @typedef {import('./stv-transfers-model.mjs').TransfersModel} TransfersModel */
/** @typedef {import('./stv-transfers-model.mjs').TransferCandidate} TransferCandidate */
/** @typedef {import('./stv-transfers-model.mjs').TransferStanding} TransferStanding */
/** @typedef {(text: string, size: number, bold?: boolean) => number} TransfersMeasure */
/** @typedef {{ width: number, height: number, measure?: TransfersMeasure | undefined }} TransfersBox */

/** Below this width the rows take their compact (phone) shape. */
export const COMPACT_BELOW = 480;
/** The smallest text drawn, px. */
export const MIN_FONT = 11;
const MAX_FONT = 14;
const WIDE_ROW = Object.freeze({ min: 22, max: 34 });
const COMPACT_ROW = Object.freeze({ min: 34, max: 46 });
/** The id of the non-transferable row. */
export const NT_ROW_ID = '__non-transferable';

/** An estimate of a text's width, px: the trend chart's rule (a character is about half its size). @type {TransfersMeasure} */
export function estimateTransfersText(text, size, bold = false) {
  return String(text).length * size * (bold ? 0.6 : 0.55);
}

/**
 * The text cut to fit `max` px, with an ellipsis when cut.
 * @param {string} text @param {number} max @param {number} size @param {TransfersMeasure} measure @param {boolean} [bold]
 */
export function fitTransfersText(text, max, size, measure, bold = false) {
  const full = String(text || '');
  if (max <= 0) return '';
  if (measure(full, size, bold) <= max) return full;
  let lo = 0;
  let hi = full.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(`${full.slice(0, mid).trimEnd()}…`, size, bold) <= max) lo = mid; else hi = mid - 1;
  }
  return lo > 0 ? `${full.slice(0, lo).trimEnd()}…` : '';
}

/** @param {number} v @param {number} lo @param {number} hi */
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** A candidate's short status at a stage: what fits beside a figure. @param {TransfersModel} model @param {TransferCandidate} c @param {number} i */
export function shortTransferStatus(model, c, i) {
  if (model.kind === 'dhondt') {
    const held = c.seats[i] ?? 0;
    return held === 1 ? TRANSFERS_TEXT.seatWon : held ? fillTransfersText(TRANSFERS_TEXT.seatsWon, { n: held }) : '';
  }
  const s = transferStatusText(model, c, i);
  return s === TRANSFERS_TEXT.electedNoQuota ? TRANSFERS_TEXT.elected : s;
}

/**
 * @typedef {{
 *   width: number, height: number, compact: boolean,
 *   font: number, smallFont: number,
 *   top: number, rowHeight: number, barHeight: number, barOffset: number, textBaseline: number,
 *   nameX: number, nameWidth: number, plotX: number, plotWidth: number, valueWidth: number,
 *   scale: number, ntRow: boolean, rows: number,
 *   names: Record<string, string>,
 *   thresholdLabelY: number
 * }} TransfersBarsLayout
 */

/**
 * The stage view's layout for a box.
 * @param {TransfersModel} model
 * @param {TransfersBox} box
 * @returns {TransfersBarsLayout}
 */
export function layoutTransfersBars(model, box) {
  const measure = box.measure || estimateTransfersText;
  const width = Math.max(240, Math.floor(box.width || 0));
  const compact = width < COMPACT_BELOW;
  const ntRow = model.kind === 'stv' && model.nonTransferable.some((v) => v > 0.005);
  const rows = model.candidates.length + (ntRow ? 1 : 0);
  const range = compact ? COMPACT_ROW : WIDE_ROW;
  const topGuess = 26;
  const avail = Math.max(0, (box.height || 0) - topGuess - 6);
  const rowHeight = Math.round(clamp(rows ? avail / rows : range.max, range.min, range.max) * 10) / 10;
  const font = Math.round(clamp(compact ? (rowHeight - 12) / 1.5 : rowHeight * 0.48, MIN_FONT, MAX_FONT) * 2) / 2;
  const smallFont = Math.max(MIN_FONT, font - 1);
  const top = Math.ceil(font + 14);
  // The widest figure-and-status text any stage writes, so a bar never runs into its label.
  let valueText = 0;
  model.candidates.forEach((c) => {
    model.stages.forEach((_, i) => {
      const status = shortTransferStatus(model, c, i);
      const w = measure(formatTransferVotes(c.totals[i]), font, true) + (status ? measure(status, smallFont) + 6 : 0);
      if (w > valueText) valueText = w;
    });
  });
  if (ntRow) model.nonTransferable.forEach((v) => { valueText = Math.max(valueText, measure(formatTransferVotes(v), font, true)); });
  const valueWidth = Math.ceil(valueText) + 8;
  const ntName = TRANSFERS_TEXT.nonTransferable;
  const longestName = Math.max(...model.candidates.map((c) => measure(c.name, font, false)), ntRow ? measure(ntName, font) : 0, 0);
  /** @type {number} */ let nameWidth;
  /** @type {number} */ let plotX;
  /** @type {number} */ let plotWidth;
  const pad = 8;
  if (compact) {
    nameWidth = Math.max(40, width - pad * 2 - valueWidth - 6);
    plotX = pad;
    plotWidth = width - pad * 2;
  } else {
    // The names take what they need, up to a third of the width; the bars keep at least 40%.
    nameWidth = Math.min(Math.ceil(longestName) + 4, Math.floor(width * 0.34));
    plotX = pad + nameWidth + 10;
    plotWidth = width - plotX - valueWidth - pad;
    if (plotWidth < width * 0.4) {
      nameWidth = Math.max(60, nameWidth - (width * 0.4 - plotWidth));
      plotX = pad + nameWidth + 10;
      plotWidth = width - plotX - valueWidth - pad;
    }
  }
  const barHeight = compact ? Math.max(8, Math.round(rowHeight - font * 1.35 - 8)) : Math.max(8, Math.round(rowHeight * 0.62));
  const barOffset = compact ? Math.round(font * 1.35 + 3) : Math.round((rowHeight - barHeight) / 2);
  const textBaseline = compact ? Math.round(font * 1.05) : Math.round(barOffset + barHeight / 2 + font * 0.36);
  const maxValue = Math.max(model.maxTotal, model.quota ? model.quota * 1.04 : 0, ...(ntRow ? model.nonTransferable : [0]), 1);
  const scale = Math.max(0, plotWidth) / maxValue;
  /** @type {Record<string, string>} */
  const names = {};
  for (const c of model.candidates) names[c.id] = fitTransfersText(c.name, nameWidth, font, measure);
  if (ntRow) names[NT_ROW_ID] = fitTransfersText(ntName, nameWidth, font, measure);
  const height = Math.ceil(top + rows * rowHeight + 6);
  return {
    width, height, compact, font, smallFont, top, rowHeight, barHeight, barOffset, textBaseline,
    nameX: pad, nameWidth, plotX, plotWidth: Math.max(0, plotWidth), valueWidth, scale, ntRow, rows, names,
    thresholdLabelY: Math.round(font + 2),
  };
}

/**
 * @typedef {{
 *   id: string, y: number, length: number, valueX: number,
 *   value: string, status: string, standing: TransferStanding | 'nt', colour: string,
 *   donor: boolean, gain: boolean, title: string
 * }} TransfersRowFrame
 * @typedef {{ index: number, rows: TransfersRowFrame[], thresholdX: number | null, threshold: number | null }} TransfersFrame
 */

/**
 * Every row at the end of stage `index`: its place, its bar's length, its figure and status.
 * @param {TransfersModel} model
 * @param {TransfersBarsLayout} layout
 * @param {number} index
 * @param {{ ntColour?: string }} [options]
 * @returns {TransfersFrame}
 */
export function transfersFrame(model, layout, index, options = {}) {
  const i = clamp(Math.round(index), 0, Math.max(0, model.stages.length - 1));
  const stage = model.stages[i];
  const donors = new Set([...(stage?.surpluses || []), ...(stage?.exclusions || []), ...(stage?.unknown || [])].map((x) => x.id));
  const gains = new Set((stage?.gains || []).map((x) => x.id));
  if (model.kind === 'dhondt' && stage) stage.elected.forEach((id) => gains.add(id));
  const order = transferRowOrder(model, i);
  /** @type {TransfersRowFrame[]} */
  const rows = order.map((id, rank) => {
    const c = /** @type {TransferCandidate} */ (model.candidates.find((x) => x.id === id));
    const total = c.totals[i] ?? 0;
    const status = shortTransferStatus(model, c, i);
    const full = transferStatusText(model, c, i);
    const length = Math.max(0, total * layout.scale);
    return {
      id,
      y: layout.top + rank * layout.rowHeight,
      length,
      valueX: layout.compact ? layout.width - layout.nameX : layout.plotX + length + 6,
      value: formatTransferVotes(total),
      status,
      standing: transferStandingAt(c, i),
      colour: c.colour,
      donor: donors.has(id),
      gain: gains.has(id),
      title: `${c.name}${c.party && c.party !== c.name ? ` (${c.party})` : ''}: ${formatTransferVotes(total)}${full ? `, ${full}` : ''}`,
    };
  });
  if (layout.ntRow) {
    const total = model.nonTransferable[i] ?? 0;
    const length = Math.max(0, total * layout.scale);
    rows.push({
      id: NT_ROW_ID, y: layout.top + order.length * layout.rowHeight, length,
      valueX: layout.compact ? layout.width - layout.nameX : layout.plotX + length + 6,
      value: formatTransferVotes(total), status: '', standing: 'nt', colour: options.ntColour || '',
      donor: false, gain: (stage?.nonTransferable || 0) > 0.005 && i > 0,
      title: `${TRANSFERS_TEXT.nonTransferable}: ${formatTransferVotes(total)}`,
    });
  }
  const threshold = stage?.threshold ?? null;
  return { index: i, rows, threshold, thresholdX: threshold !== null ? layout.plotX + threshold * layout.scale : null };
}

/**
 * @typedef {{ x: number, y: number, h: number, id: string, stage: number, colour: string, title: string, kind: 'candidate' | 'nt' | 'parcel' }} FlowNode
 * @typedef {{ d: string, colour: string, kind: 'carry' | 'transfer', title: string }} FlowLink
 * @typedef {{ text: string, x: number, y: number, title: string }} FlowLabel
 * @typedef {{
 *   width: number, height: number, font: number, top: number, nodeWidth: number,
 *   columns: Array<{ x: number, label: string, title: string }>,
 *   nodes: FlowNode[], links: FlowLink[], labels: FlowLabel[]
 * }} TransfersFlowLayout
 */

/** A band between two vertical spans, as one closed path. */
function band(/** @type {number} */ x0, /** @type {number} */ a0, /** @type {number} */ a1, /** @type {number} */ x1, /** @type {number} */ b0, /** @type {number} */ b1) {
  const xm = (x0 + x1) / 2;
  const f = (/** @type {number} */ v) => Math.round(v * 10) / 10;
  return `M${f(x0)},${f(a0)}C${f(xm)},${f(a0)} ${f(xm)},${f(b0)} ${f(x1)},${f(b0)}L${f(x1)},${f(b1)}C${f(xm)},${f(b1)} ${f(xm)},${f(a1)} ${f(x0)},${f(a1)}Z`;
}

/**
 * The flow view: one column a stage, each candidate's votes a node in it, a band from each
 * candidate to themself for the votes they keep, and a band for every transfer. A stage that
 * passes on several candidates' votes at once gathers them in a parcel between the columns
 * first. The columns are at least MIN_COLUMN_GAP apart; a count with more stages than the width
 * holds is drawn wider than the box and scrolls sideways.
 * @param {TransfersModel} model
 * @param {TransfersBox} box
 * @param {{ ntColour?: string, pooledColour?: string, stageLabel?: (index: number) => string, stageTitle?: (index: number) => string }} [options]
 * @returns {TransfersFlowLayout}
 */
export function layoutTransfersFlow(model, box, options = {}) {
  const measure = box.measure || estimateTransfersText;
  const S = model.stages.length;
  const font = MIN_FONT + (box.width >= COMPACT_BELOW ? 1 : 0);
  const nodeWidth = 6;
  const top = font + 12;
  const order = transferRowOrder(model, S - 1);
  const hasNt = model.nonTransferable.some((v) => v > 0.005);
  const longest = Math.max(...model.candidates.map((c) => measure(c.name, font)), 0);
  const left = Math.min(Math.ceil(longest) + 12, Math.max(70, Math.floor((box.width || 320) * 0.3)));
  const right = 10;
  const MIN_COLUMN_GAP = 30;
  const width = Math.max(Math.floor(box.width || 0), left + right + nodeWidth + Math.max(1, S - 1) * MIN_COLUMN_GAP);
  const gap = S > 1 ? (width - left - right - nodeWidth) / (S - 1) : 0;
  const colX = (/** @type {number} */ i) => left + i * gap;
  const columnSums = model.stages.map((_, i) => model.candidates.reduce((s, c) => s + (c.totals[i] ?? 0), 0) + (model.nonTransferable[i] ?? 0));
  const maxSum = Math.max(1, ...columnSums);
  const maxNodes = Math.max(1, ...model.stages.map((_, i) => model.candidates.filter((c) => (c.totals[i] ?? 0) > 0.005).length + ((model.nonTransferable[i] ?? 0) > 0.005 ? 1 : 0)));
  const nodeGap = 3;
  const height = Math.max(Math.floor(box.height || 0), 260, top + maxNodes * 4 + 8);
  const usable = Math.max(40, height - top - 8 - nodeGap * (maxNodes - 1));
  const scale = usable / maxSum;
  const byId = new Map(model.candidates.map((c) => [c.id, c]));
  const ntColour = options.ntColour || '';
  const pooledColour = options.pooledColour || ntColour;

  /** Node spans per column: id -> { y0, y1 } (NT_ROW_ID for the pile). */
  /** @type {Array<Map<string, { y0: number, y1: number }>>} */
  const spans = [];
  /** @type {FlowNode[]} */
  const nodes = [];
  for (let i = 0; i < S; i += 1) {
    /** @type {Map<string, { y0: number, y1: number }>} */
    const col = new Map();
    let y = top;
    for (const id of order) {
      const c = /** @type {TransferCandidate} */ (byId.get(id));
      const v = c.totals[i] ?? 0;
      if (v <= 0.005) continue;
      const h = Math.max(0.5, v * scale);
      col.set(id, { y0: y, y1: y + h });
      nodes.push({ x: colX(i), y, h, id, stage: i, colour: c.colour, title: `${c.name}: ${formatTransferVotes(v)}`, kind: 'candidate' });
      y += h + nodeGap;
    }
    const nt = model.nonTransferable[i] ?? 0;
    if (hasNt && nt > 0.005) {
      const h = Math.max(0.5, nt * scale);
      col.set(NT_ROW_ID, { y0: y, y1: y + h });
      nodes.push({ x: colX(i), y, h, id: NT_ROW_ID, stage: i, colour: ntColour, title: `${TRANSFERS_TEXT.nonTransferable}: ${formatTransferVotes(nt)}`, kind: 'nt' });
    }
    spans.push(col);
  }

  /** @type {FlowLink[]} */
  const links = [];
  for (let i = 1; i < S; i += 1) {
    const stage = /** @type {import('./stv-transfers-model.mjs').TransferStage} */ (model.stages[i]);
    const from = /** @type {Map<string, { y0: number, y1: number }>} */ (spans[i - 1]);
    const to = /** @type {Map<string, { y0: number, y1: number }>} */ (spans[i]);
    const x0 = colX(i - 1) + nodeWidth;
    const x1 = colX(i);
    /** Where the next band leaves each source node and enters each target node. */
    /** @type {Map<string, number>} */ const outAt = new Map();
    /** @type {Map<string, number>} */ const inAt = new Map();
    const donors = [...stage.surpluses, ...stage.exclusions, ...stage.unknown];
    const donorIds = new Set(donors.map((d) => d.id));
    // The votes each candidate keeps: a band to themself.
    for (const id of [...order, NT_ROW_ID]) {
      const a = from.get(id);
      const b = to.get(id);
      if (!a || !b) continue;
      const before = id === NT_ROW_ID ? (model.nonTransferable[i - 1] ?? 0) : (byId.get(id)?.totals[i - 1] ?? 0);
      const after = id === NT_ROW_ID ? (model.nonTransferable[i] ?? 0) : (byId.get(id)?.totals[i] ?? 0);
      const kept = Math.min(before, after) * scale;
      const colour = id === NT_ROW_ID ? ntColour : (byId.get(id)?.colour || '');
      if (kept > 0.05) links.push({ d: band(x0, a.y0, a.y0 + kept, x1, b.y0, b.y0 + kept), colour, kind: 'carry', title: '' });
      outAt.set(id, a.y0 + kept);
      inAt.set(id, b.y0 + kept);
    }
    for (const d of donors) if (!outAt.has(d.id) && from.get(d.id)) outAt.set(d.id, /** @type {{ y0: number }} */ (from.get(d.id)).y0);
    for (const g of stage.gains) if (!inAt.has(g.id) && to.get(g.id)) inAt.set(g.id, /** @type {{ y0: number }} */ (to.get(g.id)).y0);
    if (!inAt.has(NT_ROW_ID) && to.get(NT_ROW_ID)) inAt.set(NT_ROW_ID, /** @type {{ y0: number }} */ (to.get(NT_ROW_ID)).y0);
    if (!donors.length) continue;
    /** The recipients, in row order, then the pile. */
    const targets = [...stage.gains.filter((g) => !donorIds.has(g.id) && to.get(g.id)).sort((p, q) => order.indexOf(p.id) - order.indexOf(q.id))];
    if (stage.nonTransferable > 0.005 && to.get(NT_ROW_ID)) targets.push({ id: NT_ROW_ID, amount: stage.nonTransferable });
    const out = donors.reduce((s, d) => s + d.amount, 0) * scale;
    const stageName = options.stageTitle ? options.stageTitle(i) : '';
    /** The point the bands to the recipients leave from, and the x they leave at. */
    let srcX = x0;
    let srcY = 0;
    /** @type {string} */
    let srcColour;
    if (donors.length === 1) {
      const d = /** @type {{ id: string, amount: number }} */ (donors[0]);
      srcY = outAt.get(d.id) ?? top;
      srcColour = byId.get(d.id)?.colour || pooledColour;
    } else {
      // A parcel between the columns, level with the donors' votes, the donors' bands into it.
      const pw = Math.max(3, Math.min(8, (x1 - x0) / 6));
      const px = (x0 + x1) / 2 - pw / 2;
      const mids = donors.map((d) => (outAt.get(d.id) ?? top) + (d.amount * scale) / 2);
      const centre = mids.reduce((s, v) => s + v, 0) / mids.length;
      const py = clamp(centre - out / 2, top, Math.max(top, height - 8 - out));
      let at = py;
      for (const d of donors) {
        const y = outAt.get(d.id) ?? top;
        const h = d.amount * scale;
        links.push({ d: band(x0, y, y + h, px, at, at + h), colour: byId.get(d.id)?.colour || pooledColour, kind: 'transfer', title: `${byId.get(d.id)?.name || ''}: ${formatTransferVotes(d.amount)}${stageName ? ` (${stageName})` : ''}` });
        at += h;
      }
      nodes.push({ x: px, y: py, h: Math.max(0.5, out), id: `parcel-${i}`, stage: i, colour: pooledColour, title: `${stageName}: ${formatTransferVotes(stage.distributed)}`, kind: 'parcel' });
      srcX = px + pw;
      srcY = py;
      srcColour = pooledColour;
    }
    let at = srcY;
    for (const t of targets) {
      const h = t.amount * scale;
      const y = inAt.get(t.id) ?? top;
      const name = t.id === NT_ROW_ID ? TRANSFERS_TEXT.nonTransferable : (byId.get(t.id)?.name || '');
      links.push({ d: band(srcX, at, at + h, x1, y, y + h), colour: t.id === NT_ROW_ID ? ntColour : srcColour, kind: 'transfer', title: `${name}: +${formatTransferVotes(t.amount)}${stageName ? ` (${stageName})` : ''}` });
      inAt.set(t.id, y + h);
      at += h;
    }
  }

  /** @type {FlowLabel[]} */
  const labels = [];
  let lastY = -Infinity;
  const firstCol = spans[0] || new Map();
  for (const id of order) {
    const s = firstCol.get(id);
    const c = byId.get(id);
    if (!s || !c) continue;
    const y = Math.max((s.y0 + s.y1) / 2 + font * 0.35, lastY + font + 1);
    if (y > height - 2) break;
    labels.push({ text: fitTransfersText(c.name, left - 10, font, measure), x: left - 6, y, title: `${c.name}: ${formatTransferVotes(c.totals[0])}` });
    lastY = y;
  }
  const columns = model.stages.map((s, i) => ({
    x: colX(i) + nodeWidth / 2,
    label: options.stageLabel ? options.stageLabel(i) : String(s.number),
    title: options.stageTitle ? options.stageTitle(i) : String(s.number),
  }));
  return { width, height, font, top, nodeWidth, columns, nodes, links, labels };
}
