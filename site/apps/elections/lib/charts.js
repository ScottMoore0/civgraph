/**
 * Hand-written SVG charts of the Elections app, as strings (no DOM, no library): the parliament
 * arc, a seat bar, horizontal bars, quota bars and the transfer flow of one count stage. Every
 * chart has a <title> and a text equivalent beside it in the page (a table). Colours are the
 * party colours of the records; everything else uses currentColor and the chart tokens.
 * unit test elections-app-lib.test.mjs.
 */
import { esc, fmtInt, inkOn } from './format.js';
import { inQuotas } from './stv.js';
import { partyColour } from './party.js';
import { seriesDashPattern, seriesMarkerShape } from './chart-takeaway.js';
import { seatPositions } from '../../../pkg/core/src/election-domain.mjs';
import { electionsAppColours } from '../../../pkg/registries/src/browser/colour-palettes.mjs';

/** Seat spacing of the parliament arc, in SVG units (packages/core seatPositions; the map app draws 13 too). */
const SEAT_SPACING = 13;

/**
 * A parliament arc of parties' seats ([{ party, seats, colour }], in the order to draw them), on
 * the map app's seat layout (packages/core/src/election-domain.mjs seatPositions: a hemicycle
 * past 12 seats, two rows below that), filled left to right.
 * @param {Array<{ party: string, seats: number, colour?: string | undefined }>} parties
 * @param {{ title?: string, majority?: boolean }} [opts]
 */
export function parliamentArc(parties, opts = {}) {
  const seats = parties.flatMap((p) => Array.from({ length: Math.max(0, p.seats | 0) }, () => p));
  const n = seats.length;
  const points = seatPositions(n, SEAT_SPACING);
  const r = SEAT_SPACING * 0.42;
  const pad = r + 2;
  const width = Math.max(0, ...points.map((pt) => pt.x));
  const height = Math.max(0, ...points.map((pt) => pt.y));
  const W = width + 2 * pad;
  const H = height + 2 * pad;
  const cx = pad + width / 2;
  const base = pad + height;
  const title = opts.title || `${n} seats`;
  const circles = points.map((pt, i) => {
    const p = /** @type {(typeof seats)[number]} */ (seats[i]);
    return `<circle cx="${(pad + pt.x).toFixed(1)}" cy="${(pad + pt.y).toFixed(1)}" r="${r.toFixed(2)}" fill="${esc(partyColour(p.colour))}"><title>${esc(p.party)}</title></circle>`;
  }).join('');
  const half = Math.floor(n / 2) + 1;
  // The count and the majority sit in the hemicycle's hollow (an arc has one past 12 seats).
  const big = (W / 18).toFixed(1);
  const small = (W / 36).toFixed(1);
  const label = opts.majority === false || n <= 12 ? '' : `<text x="${cx.toFixed(1)}" y="${(base - W / 14).toFixed(1)}" text-anchor="middle" font-size="${big}" font-weight="700" fill="currentColor">${n}</text><text x="${cx.toFixed(1)}" y="${(base - W / 60).toFixed(1)}" text-anchor="middle" font-size="${small}" fill="currentColor">majority ${half}</text>`;
  return `<svg viewBox="0 0 ${W.toFixed(1)} ${H.toFixed(1)}" role="img" aria-label="${esc(title)}" class="el-arc"><title>${esc(title)}</title>${circles}${label}</svg>`;
}

/**
 * One stacked bar of seats by party, for a small body or a single contest.
 * @param {Array<{ party: string, seats: number, colour?: string | undefined }>} parties
 * @param {{ title?: string }} [opts]
 */
export function seatBar(parties, opts = {}) {
  const total = parties.reduce((s, p) => s + Math.max(0, p.seats), 0);
  if (!total) return '';
  const W = 400;
  let x = 0;
  const parts = parties.filter((p) => p.seats > 0).map((p) => {
    const w = (W * p.seats) / total;
    const fill = partyColour(p.colour);
    const text = w > 26 ? `<text x="${(x + w / 2).toFixed(1)}" y="20" text-anchor="middle" font-size="12" fill="${inkOn(fill)}">${p.seats}</text>` : '';
    const out = `<g><rect x="${x.toFixed(1)}" y="4" width="${w.toFixed(1)}" height="24" fill="${esc(fill)}"><title>${esc(p.party)}: ${p.seats}</title></rect>${text}</g>`;
    x += w;
    return out;
  }).join('');
  const title = opts.title || `${total} seats`;
  return `<svg viewBox="0 0 ${W} 32" role="img" aria-label="${esc(title)}" class="el-seatbar"><title>${esc(title)}</title>${parts}</svg>`;
}

/**
 * Horizontal bars: [{ label, value, colour, note? }], scaled to max (default the largest).
 * @param {Array<{ label: string, value: number | null, colour?: string | undefined, note?: string }>} rows
 * @param {{ max?: number, format?: (v: number) => string, title?: string, marker?: { value: number, label: string } }} [opts]
 */
export function hbars(rows, opts = {}) {
  const fmt = opts.format || ((v) => fmtInt(v));
  const max = opts.max || Math.max(1, ...rows.map((r) => r.value || 0), opts.marker?.value || 0);
  const W = 560;
  const L = 170;
  const B = 22;
  const PAD = opts.marker ? 160 : 70; // room for the value text after the longest bar
  const H = rows.length * B + 8 + (opts.marker ? 14 : 0);
  const top = opts.marker ? 14 : 0;
  const bars = rows.map((r, i) => {
    const y = top + i * B + 4;
    const w = r.value ? ((W - L - PAD) * r.value) / max : 0;
    const label = r.label.length > 26 ? `${r.label.slice(0, 25)}…` : r.label;
    return `<g><text x="${L - 6}" y="${y + 13}" text-anchor="end" font-size="12" fill="currentColor">${esc(label)}<title>${esc(r.label)}</title></text>`
      + `<rect x="${L}" y="${y + 2}" width="${Math.max(0, w).toFixed(1)}" height="${B - 8}" rx="2" fill="${esc(partyColour(r.colour))}"><title>${esc(r.label)}: ${esc(r.value === null ? '—' : fmt(r.value))}</title></rect>`
      + `<text x="${L + Math.max(0, w) + 5}" y="${y + 13}" font-size="12" fill="currentColor">${esc(r.value === null ? (r.note || '—') : fmt(r.value))}</text></g>`;
  }).join('');
  const marker = opts.marker
    ? `<g class="el-marker"><line x1="${L + ((W - L - PAD) * opts.marker.value) / max}" x2="${L + ((W - L - PAD) * opts.marker.value) / max}" y1="10" y2="${H}" stroke="currentColor" stroke-dasharray="3 3"/><text x="${L + ((W - L - PAD) * opts.marker.value) / max}" y="9" text-anchor="middle" font-size="11" fill="currentColor">${esc(opts.marker.label)}</text></g>`
    : '';
  const title = opts.title || 'Bar chart';
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" class="el-hbars"><title>${esc(title)}</title>${bars}${marker}</svg>`;
}

/**
 * Diverging bars of change (seats gained right of the axis, lost left), one row a party:
 * [{ label, value, colour }]. The value is written beside each bar, signed.
 * @param {Array<{ label: string, value: number, colour?: string | undefined }>} rows
 * @param {{ title?: string, format?: (v: number) => string }} [opts]
 */
export function changeBars(rows, opts = {}) {
  if (!rows.length) return '';
  const fmt = opts.format || ((v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtInt(Math.abs(v))}`);
  const W = 560;
  const L = 170;
  const B = 22;
  const span = W - L - 40;
  const axis = L + span / 2;
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  const H = rows.length * B + 8;
  const bars = rows.map((r, i) => {
    const y = i * B + 4;
    const w = ((span / 2 - 30) * Math.abs(r.value)) / max;
    const x = r.value >= 0 ? axis : axis - w;
    const label = r.label.length > 26 ? `${r.label.slice(0, 25)}…` : r.label;
    const tx = r.value >= 0 ? axis + w + 4 : axis - w - 4;
    return `<g><text x="${L - 6}" y="${y + 13}" text-anchor="end" font-size="12" fill="currentColor">${esc(label)}<title>${esc(r.label)}</title></text>`
      + `<rect x="${x.toFixed(1)}" y="${y + 2}" width="${w.toFixed(1)}" height="${B - 8}" rx="2" fill="${esc(partyColour(r.colour))}"><title>${esc(r.label)}: ${esc(fmt(r.value))}</title></rect>`
      + `<text x="${tx.toFixed(1)}" y="${y + 13}" text-anchor="${r.value >= 0 ? 'start' : 'end'}" font-size="12" fill="currentColor">${esc(fmt(r.value))}</text></g>`;
  }).join('');
  const title = opts.title || 'Change';
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" class="el-hbars el-changebars"><title>${esc(title)}</title>`
    + `<line x1="${axis}" x2="${axis}" y1="0" y2="${H}" stroke="currentColor" stroke-opacity="0.5"/>${bars}</svg>`;
}

/**
 * Stacked columns, one a period (an election), each split by series (parties), with the period's
 * label under it: [{ label, parts: [{ key, value, colour }] }]. Heights are on one scale (the
 * largest total), so a column shows the body's size as well as its make-up.
 * @param {Array<{ label: string, parts: Array<{ key: string, value: number, colour?: string | undefined }> }>} columns
 * @param {{ title?: string }} [opts]
 */
export function stackedColumns(columns, opts = {}) {
  if (!columns.length) return '';
  const H = 220;
  const top = 8;
  const bottom = 34;
  const colW = Math.max(10, Math.min(28, Math.floor(640 / columns.length) - 4));
  const gap = 4;
  const W = Math.max(200, columns.length * (colW + gap) + 40);
  const max = Math.max(1, ...columns.map((c) => c.parts.reduce((s, p) => s + Math.max(0, p.value), 0)));
  const scale = (H - top - bottom) / max;
  const every = Math.max(1, Math.ceil(columns.length / 16));
  const cols = columns.map((c, i) => {
    const x = 30 + i * (colW + gap);
    let y = H - bottom;
    const rects = c.parts.filter((p) => p.value > 0).map((p) => {
      const h = p.value * scale;
      y -= h;
      return `<rect x="${x}" y="${y.toFixed(1)}" width="${colW}" height="${h.toFixed(1)}" fill="${esc(partyColour(p.colour))}"><title>${esc(c.label)}: ${esc(p.key)} ${fmtInt(p.value)}</title></rect>`;
    }).join('');
    const label = i % every === 0 ? `<text x="${x + colW / 2}" y="${H - bottom + 14}" text-anchor="middle" font-size="10" fill="currentColor">${esc(c.label)}</text>` : '';
    return `<g>${rects}${label}</g>`;
  }).join('');
  const title = opts.title || 'Stacked columns';
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" class="el-columns"><title>${esc(title)}</title>`
    + `<text x="4" y="${top + 8}" font-size="10" fill="currentColor">${fmtInt(max)}</text><line x1="28" x2="${W}" y1="${H - bottom}" y2="${H - bottom}" stroke="currentColor" stroke-opacity="0.4"/>${cols}</svg>`;
}

/**
 * A line of values over time (turnout): [{ label, value }], value null for a gap, on 0..max.
 * @param {Array<{ label: string, value: number | null }>} points
 * @param {{ title?: string, max?: number, format?: (v: number) => string }} [opts]
 */
export function lineChart(points, opts = {}) {
  const shown = points.filter((p) => p.value !== null);
  if (shown.length < 2) return '';
  const fmt = opts.format || ((v) => fmtInt(v));
  const W = 640;
  const H = 200;
  const L = 40;
  const top = 10;
  const bottom = 30;
  const max = opts.max ?? Math.max(...shown.map((p) => /** @type {number} */ (p.value)));
  const step = (W - L - 10) / Math.max(1, points.length - 1);
  const yOf = (/** @type {number} */ v) => top + (H - top - bottom) * (1 - v / max);
  let d = '';
  let pen = false;
  const dots = points.map((p, i) => {
    if (p.value === null) { pen = false; return ''; }
    const x = L + i * step;
    const y = yOf(p.value);
    d += `${pen ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)} `;
    pen = true;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="currentColor"><title>${esc(p.label)}: ${esc(fmt(p.value))}</title></circle>`;
  }).join('');
  const every = Math.max(1, Math.ceil(points.length / 12));
  const labels = points.map((p, i) => (i % every === 0 ? `<text x="${(L + i * step).toFixed(1)}" y="${H - bottom + 14}" text-anchor="middle" font-size="10" fill="currentColor">${esc(p.label)}</text>` : '')).join('');
  const title = opts.title || 'Line chart';
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" class="el-line"><title>${esc(title)}</title>`
    + `<text x="4" y="${top + 8}" font-size="10" fill="currentColor">${esc(fmt(max))}</text><text x="4" y="${H - bottom}" font-size="10" fill="currentColor">${esc(fmt(0))}</text>`
    + `<line x1="${L}" x2="${W}" y1="${H - bottom}" y2="${H - bottom}" stroke="currentColor" stroke-opacity="0.4"/><path d="${d.trim()}" fill="none" stroke="currentColor" stroke-width="2"/>${dots}${labels}</svg>`;
}

/**
 * The flow of one count stage: the candidate(s) distributed on the left, the candidates who
 * gained and non-transferable on the right, band widths proportional to votes. When several
 * candidates are distributed at once their votes are drawn as one pool (the records do not say
 * whose votes went where).
 * @param {{ stage: number, kind: string, from: Array<{ name: string, colour?: string, amount: number }>, to: Array<{ name: string, colour?: string, amount: number }>, nonTransferable: number, distributed: number }} st
 */
export function transferFlow(st) {
  const W = 560;
  const targets = [...st.to].sort((a, b) => b.amount - a.amount);
  if (st.nonTransferable > 0) targets.push({ name: 'Non-transferable', colour: electionsAppColours.nonTransferable, amount: st.nonTransferable });
  const total = Math.max(st.distributed, targets.reduce((s, t) => s + t.amount, 0), 1);
  const gap = 6;
  const H = Math.max(120, targets.length * 16 + 30);
  const usable = H - 20 - gap * Math.max(0, targets.length - 1);
  const scale = usable / total;
  const fromH = Math.max(4, st.distributed * scale);
  const fromY = 10 + (usable - fromH) / 2;
  const fromColour = st.from.length === 1 ? partyColour(/** @type {(typeof st.from)[number]} */ (st.from[0]).colour) : electionsAppColours.pooledTransfer;
  const fromName = st.from.length === 1 ? /** @type {(typeof st.from)[number]} */ (st.from[0]).name : `${st.from.length} candidates`;
  let y = 10;
  let fy = fromY;
  let labelY = 0; // labels keep 14 units apart even where the bands are thin
  const xL = 150;
  const xR = 390;
  const bands = targets.map((t) => {
    const h = Math.max(1.5, t.amount * scale);
    const fh = (t.amount / Math.max(st.distributed, 1)) * fromH;
    const path = `M${xL},${fy.toFixed(1)} C${(xL + xR) / 2},${fy.toFixed(1)} ${(xL + xR) / 2},${y.toFixed(1)} ${xR},${y.toFixed(1)} L${xR},${(y + h).toFixed(1)} C${(xL + xR) / 2},${(y + h).toFixed(1)} ${(xL + xR) / 2},${(fy + fh).toFixed(1)} ${xL},${(fy + fh).toFixed(1)} Z`;
    const out = `<path d="${path}" fill="${esc(partyColour(t.colour))}" fill-opacity="0.45"><title>${esc(t.name)}: +${esc(fmtInt(t.amount))}</title></path>`
      + `<rect x="${xR}" y="${y.toFixed(1)}" width="10" height="${h.toFixed(1)}" fill="${esc(partyColour(t.colour))}"/>`
      + `<text x="${xR + 16}" y="${(labelY = Math.max(labelY + 14, y + h / 2 + 4)).toFixed(1)}" font-size="12" fill="currentColor">${esc(t.name)} +${esc(fmtInt(t.amount))}</text>`;
    y += h + gap;
    fy += fh;
    return out;
  }).join('');
  const title = `Count ${st.stage}: ${st.kind === 'surplus' ? 'surplus of' : 'votes of'} ${fromName} (${fmtInt(st.distributed)}) transferred`;
  const left = `<rect x="${xL - 10}" y="${fromY.toFixed(1)}" width="10" height="${fromH.toFixed(1)}" fill="${esc(fromColour)}"/>`
    + `<text x="${xL - 16}" y="${(fromY + fromH / 2 - 2).toFixed(1)}" text-anchor="end" font-size="12" fill="currentColor">${esc(fromName)}</text>`
    + `<text x="${xL - 16}" y="${(fromY + fromH / 2 + 12).toFixed(1)}" text-anchor="end" font-size="11" fill="currentColor">${st.kind === 'surplus' ? 'surplus' : 'excluded'} ${esc(fmtInt(st.distributed))}</text>`;
  return `<svg viewBox="0 0 ${W} ${Math.ceil(Math.max(H, labelY + 8))}" role="img" aria-label="${esc(title)}" class="el-flow"><title>${esc(title)}</title>${left}${bands}</svg>`;
}

/**
 * Quota bars: each candidate's votes at their last stage against the quota (1.0).
 * @param {Array<{ name: string, colour?: string, first: number | null, total: number | null, ratio: number | null, elected: boolean }>} rows
 * @param {number} quota
 */
export function quotaBars(rows, quota) {
  const max = Math.max(1.05, ...rows.map((r) => r.ratio || 0));
  return hbars(rows.map((r) => ({ label: r.name, value: r.total, colour: r.colour })), {
    max: max * quota,
    marker: { value: quota, label: `quota ${fmtInt(quota)}` },
    title: 'Votes at the last count against the quota',
    // A fraction of the quota is written in quotas ("1.14 quotas"), never as a percentage (el-stv).
    format: (v) => `${fmtInt(v)} (${inQuotas(v, quota)})`,
  });
}

/**
 * Lines over time (the polls page's average) with dots (the polls): each series a colour, its
 * line's points and its dots as [ISO date, value]. The y axis runs from 0 to the largest value,
 * rounded up to 10; the x axis from the first date to the last.
 * @param {Array<{ label: string, colour?: string | undefined, line: Array<[string, number]>, dots?: Array<[string, number]> }>} series
 * @param {{ title?: string, dateLabel?: (iso: string) => string }} [opts]
 */
export function trendLines(series, opts = {}) {
  const dates = series.flatMap((s) => [...s.line, ...(s.dots || [])].map(([d]) => d)).sort();
  if (!dates.length) return '';
  const t = (/** @type {string} */ d) => Date.parse(`${d}T00:00:00Z`);
  const t0 = t(/** @type {string} */ (dates[0]));
  const t1 = Math.max(t(/** @type {string} */ (dates.at(-1))), t0 + 86400000);
  const top = Math.max(10, Math.ceil(Math.max(...series.flatMap((s) => [...s.line, ...(s.dots || [])].map(([, v]) => v))) / 10) * 10);
  const W = 560;
  const H = 240;
  const L = 34;
  const R = series.length > 1 ? 64 : 8;
  const T = 8;
  const B = 22;
  const x = (/** @type {string} */ d) => L + ((W - L - R) * (t(d) - t0)) / (t1 - t0);
  const y = (/** @type {number} */ v) => T + (H - T - B) * (1 - v / top);
  const grid = Array.from({ length: top / 10 + 1 }, (_, i) => i * 10).map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="currentColor" stroke-opacity="0.15"/><text x="${L - 4}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="currentColor">${v}</text>`).join('');
  const label = opts.dateLabel || ((/** @type {string} */ d) => d);
  const axis = `<text x="${L}" y="${H - 6}" font-size="10" fill="currentColor">${esc(label(/** @type {string} */ (dates[0])))}</text><text x="${W - R}" y="${H - 6}" text-anchor="end" font-size="10" fill="currentColor">${esc(label(/** @type {string} */ (dates.at(-1))))}</text>`;
  const multi = series.length > 1;
  /** @param {number} cx @param {number} cy @param {'circle' | 'square' | 'diamond' | 'triangle'} shape @param {string} colour @param {string} tip */
  const markerSvg = (cx, cy, shape, colour, tip) => {
    const xStr = cx.toFixed(1);
    const yStr = cy.toFixed(1);
    if (shape === 'square') {
      return `<rect x="${(cx - 2.2).toFixed(1)}" y="${(cy - 2.2).toFixed(1)}" width="4.4" height="4.4" fill="${colour}" fill-opacity="0.55"><title>${tip}</title></rect>`;
    }
    if (shape === 'diamond') {
      return `<polygon points="${xStr},${(cy - 2.8).toFixed(1)} ${(cx + 2.8).toFixed(1)},${yStr} ${xStr},${(cy + 2.8).toFixed(1)} ${(cx - 2.8).toFixed(1)},${yStr}" fill="${colour}" fill-opacity="0.55"><title>${tip}</title></polygon>`;
    }
    if (shape === 'triangle') {
      return `<polygon points="${xStr},${(cy - 2.8).toFixed(1)} ${(cx + 2.6).toFixed(1)},${(cy + 2.2).toFixed(1)} ${(cx - 2.6).toFixed(1)},${(cy + 2.2).toFixed(1)}" fill="${colour}" fill-opacity="0.55"><title>${tip}</title></polygon>`;
    }
    return `<circle cx="${xStr}" cy="${yStr}" r="2.2" fill="${colour}" fill-opacity="0.5"><title>${tip}</title></circle>`;
  };
  const marks = series.map((s, idx) => {
    const colour = esc(partyColour(s.colour));
    const dash = multi ? seriesDashPattern(idx) : '';
    const shape = multi ? seriesMarkerShape(idx) : 'circle';
    const dashAttr = dash ? ` stroke-dasharray="${dash}"` : '';
    const dots = (s.dots || []).map(([d, v]) => markerSvg(x(d), y(v), shape, colour, `${esc(s.label)}: ${v}`)).join('');
    const path = s.line.length > 1 ? `<polyline fill="none" stroke="${colour}" stroke-width="2"${dashAttr} points="${s.line.map(([d, v]) => `${x(d).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"><title>${esc(s.label)}</title></polyline>` : '';
    const last = s.line.at(-1);
    const shortLabel = s.label.length > 10 ? `${s.label.slice(0, 9)}…` : s.label;
    const endLabel = multi && last
      ? `<text x="${(x(last[0]) + 4).toFixed(1)}" y="${(y(last[1]) + 3.5).toFixed(1)}" font-size="10" fill="currentColor">${esc(shortLabel)}</text>`
      : '';
    return `<g data-series-index="${idx}" data-marker-shape="${shape}">${dots}${path}${endLabel}</g>`;
  }).join('');
  const title = opts.title || 'Trend';
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" class="el-trend"><title>${esc(title)}</title>${grid}${axis}${marks}</svg>`;
}

/**
 * Seat change by party (election night's seat-change bar): a bar each, right of the axis for a
 * gain and left for a loss, labelled with the change.
 * @param {Array<{ party: string, change: number, colour?: string | undefined }>} rows
 * @param {{ title?: string }} [opts]
 */
export function seatChangeBar(rows, opts = {}) {
  const shown = rows.filter((r) => r.change !== 0);
  if (!shown.length) return '';
  const max = Math.max(1, ...shown.map((r) => Math.abs(r.change)));
  const W = 560;
  const L = 170;
  const B = 22;
  const mid = L + (W - L) / 2;
  const half = (W - L) / 2 - 30;
  const H = shown.length * B + 8;
  const bars = shown.map((r, i) => {
    const y = i * B + 4;
    const w = (half * Math.abs(r.change)) / max;
    const x = r.change > 0 ? mid : mid - w;
    const label = r.party.length > 26 ? `${r.party.slice(0, 25)}…` : r.party;
    const text = `${r.change > 0 ? '+' : '−'}${Math.abs(r.change)}`;
    return `<g><text x="${L - 6}" y="${y + 13}" text-anchor="end" font-size="12" fill="currentColor">${esc(label)}<title>${esc(r.party)}</title></text>`
      + `<rect x="${x.toFixed(1)}" y="${y + 2}" width="${w.toFixed(1)}" height="${B - 8}" rx="2" fill="${esc(partyColour(r.colour))}"><title>${esc(r.party)}: ${esc(text)}</title></rect>`
      + `<text x="${(r.change > 0 ? x + w + 4 : x - 4).toFixed(1)}" y="${y + 13}" text-anchor="${r.change > 0 ? 'start' : 'end'}" font-size="12" fill="currentColor">${esc(text)}</text></g>`;
  }).join('');
  const title = opts.title || 'Seat change';
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" class="el-hbars"><title>${esc(title)}</title><line x1="${mid}" x2="${mid}" y1="0" y2="${H}" stroke="currentColor" stroke-opacity="0.4"/>${bars}</svg>`;
}
