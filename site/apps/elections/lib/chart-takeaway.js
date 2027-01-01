/**
 * Pure plain-language chart takeaways and non-colour series encoding helpers for Elections charts
 * (HIG Wave 3, architecture rule R12).
 *
 * Produces concise 1-sentence plain-language takeaways (`.cg-chart__takeaway`) and secondary
 * non-colour stroke/marker encodings so multi-series charts stay accessible to colourblind and
 * screen-reader users without adding visual bloat.
 */
import { esc, fmtInt, fmtPct } from './format.js';

/** Secondary non-colour line dash patterns for multi-series SVG charts. */
export const SERIES_DASH_PATTERNS = Object.freeze([
  '',
  '6 3',
  '2 3',
  '8 3 2 3',
  '10 4',
  '4 2 2 2',
  '12 3 3 3',
  '3 2',
]);

/** Secondary non-colour marker shapes paired with series dash patterns. */
export const SERIES_MARKER_SHAPES = Object.freeze([
  'circle',
  'square',
  'diamond',
  'triangle',
]);

/**
 * Return the stroke-dasharray string for a series index (0 = solid).
 * @param {number} index
 * @returns {string}
 */
export function seriesDashPattern(index) {
  const safe = Math.max(0, Math.floor(Number(index) || 0));
  return /** @type {string} */ (SERIES_DASH_PATTERNS[safe % SERIES_DASH_PATTERNS.length]);
}

/**
 * Return the marker shape name for a series index.
 * @param {number} index
 * @returns {'circle' | 'square' | 'diamond' | 'triangle'}
 */
export function seriesMarkerShape(index) {
  const safe = Math.max(0, Math.floor(Number(index) || 0));
  return /** @type {'circle' | 'square' | 'diamond' | 'triangle'} */ (
    SERIES_MARKER_SHAPES[safe % SERIES_MARKER_SHAPES.length]
  );
}

/**
 * Plain-language 1-sentence takeaway for a seat distribution chart.
 * @param {Array<{ party: string, seats: number }>} parties
 * @param {number} [totalSeats]
 * @returns {string}
 */
export function seatTakeaway(parties, totalSeats) {
  const ranked = [...parties].filter((p) => p.seats > 0).sort((a, b) => b.seats - a.seats);
  const total = totalSeats || ranked.reduce((s, p) => s + p.seats, 0);
  if (!ranked.length || !total) return '';
  const lead = /** @type {{ party: string, seats: number }} */ (ranked[0]);
  const second = ranked[1];
  const majority = Math.floor(total / 2) + 1;
  if (ranked.length === 1) {
    return `${lead.party} won all ${fmtInt(lead.seats)} of ${fmtInt(total)} seats.`;
  }
  if (second && second.seats === lead.seats) {
    return `${lead.party} and ${second.party} tied as largest parties with ${fmtInt(lead.seats)} seats each out of ${fmtInt(total)}.`;
  }
  const marginText = lead.seats >= majority
    ? `a majority of ${fmtInt(lead.seats)} of ${fmtInt(total)} seats`
    : `the most seats (${fmtInt(lead.seats)} of ${fmtInt(total)})`;
  return second
    ? `${lead.party} won ${marginText}, ahead of ${second.party} (${fmtInt(second.seats)}).`
    : `${lead.party} won ${marginText}.`;
}

/**
 * Plain-language 1-sentence takeaway for a vote-share bar chart.
 * @param {Array<{ label: string, value: number | null }>} rows
 * @returns {string}
 */
export function shareTakeaway(rows) {
  const ranked = [...rows]
    .filter((r) => typeof r.value === 'number' && Number.isFinite(r.value))
    .sort((a, b) => /** @type {number} */ (b.value) - /** @type {number} */ (a.value));
  if (!ranked.length) return '';
  const lead = /** @type {{ label: string, value: number }} */ (ranked[0]);
  const second = ranked[1];
  if (!second) return `${lead.label} received ${fmtPct(lead.value)} of the vote.`;
  const gap = lead.value - /** @type {number} */ (second.value);
  if (Math.abs(gap) < 0.05) {
    return `${lead.label} and ${second.label} finished virtually level at ${fmtPct(lead.value)} of the vote.`;
  }
  return `${lead.label} led with ${fmtPct(lead.value)} of the vote, ${gap.toFixed(1)} points ahead of ${second.label} (${fmtPct(/** @type {number} */ (second.value))}).`;
}

/**
 * Plain-language 1-sentence takeaway for a turnout line chart over time.
 * @param {Array<{ label: string, value: number | null }>} points
 * @returns {string}
 */
export function turnoutTakeaway(points) {
  const valid = points.filter((p) => typeof p.value === 'number' && Number.isFinite(p.value));
  if (valid.length < 2) return '';
  const first = /** @type {{ label: string, value: number }} */ (valid[0]);
  const last = /** @type {{ label: string, value: number }} */ (valid[valid.length - 1]);
  let high = first;
  let low = first;
  for (const pt of valid) {
    const v = /** @type {number} */ (pt.value);
    if (v > high.value) high = /** @type {{ label: string, value: number }} */ (pt);
    if (v < low.value) low = /** @type {{ label: string, value: number }} */ (pt);
  }
  return `Turnout ranged from ${fmtPct(low.value)} (${low.label}) to ${fmtPct(high.value)} (${high.label}), standing at ${fmtPct(last.value)} in ${last.label}.`;
}

/**
 * Plain-language 1-sentence takeaway for a multi-series party trend chart.
 * @param {{
 *   elections: Array<{ year: string }>,
 *   series: Array<{ party: string, latestShare: number, latestIndex: number, values: Array<{ share: number } | null> }>
 * }} model
 * @returns {string}
 */
export function trendTakeaway(model) {
  const { elections, series } = model;
  if (!elections.length || !series.length) return '';
  const lastIdx = elections.length - 1;
  const lastYear = elections[lastIdx]?.year || '';
  const atLatest = series
    .filter((s) => s.values[lastIdx] !== null && s.values[lastIdx] !== undefined)
    .sort((a, b) => (b.values[lastIdx]?.share || 0) - (a.values[lastIdx]?.share || 0));
  const lead = atLatest[0] || series[0];
  if (!lead) return '';
  const second = atLatest[1];
  const leadShare = atLatest[0] ? (atLatest[0].values[lastIdx]?.share ?? lead.latestShare) : lead.latestShare;
  const leadYear = atLatest[0] ? lastYear : (elections[lead.latestIndex]?.year || lastYear);
  const yearPhrase = leadYear ? ` in ${leadYear}` : '';
  if (second) {
    const secondShare = second.values[lastIdx]?.share ?? second.latestShare;
    return `${lead.party} led${yearPhrase} at ${fmtPct(leadShare)}, ahead of ${second.party} at ${fmtPct(secondShare)}.`;
  }
  return `${lead.party} stood at ${fmtPct(leadShare)}${yearPhrase}.`;
}

/**
 * Render a compact 1-sentence plain-language takeaway paragraph for a `.cg-chart` frame.
 * @param {string} sentence
 * @returns {string}
 */
export function chartTakeawayHtml(sentence) {
  const text = String(sentence || '').trim();
  return text ? `<p class="cg-chart__takeaway">${esc(text)}</p>` : '';
}

/**
 * Render a compact toggleable `<details class="cg-chart__table">` backing data table for an SVG chart.
 * @param {{
 *   summary?: string,
 *   caption: string,
 *   columns: Array<{ label: string, num?: boolean }>,
 *   rows: Array<Array<string | number>>
 * }} spec
 * @returns {string}
 */
export function chartTableHtml(spec) {
  if (!spec.rows.length) return '';
  const summary = spec.summary || "View this chart's data as a table";
  const head = spec.columns
    .map((c) => `<th scope="col"${c.num ? ' class="cg-num"' : ''}>${esc(c.label)}</th>`)
    .join('');
  const body = spec.rows
    .map((row) => `<tr>${spec.columns.map((c, i) => (i === 0
      ? `<th scope="row">${esc(String(row[i] ?? '—'))}</th>`
      : `<td${c.num ? ' class="cg-num"' : ''}>${esc(String(row[i] ?? '—'))}</td>`)).join('')}</tr>`)
    .join('');
  return `<details class="cg-chart__table"><summary>${esc(summary)}</summary>`
    + `<div class="cg-table-wrap" tabindex="0"><table class="cg-table cg-table--compact"><caption>${esc(spec.caption)}</caption><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div></details>`;
}
