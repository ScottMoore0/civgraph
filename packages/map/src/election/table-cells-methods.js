/**
 * The cells and headers the results tables share (seam E4): entity buttons, party labels,
 * printed-label cells, colour tabs and the two-row headers.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { escapeHtml, formatFixedPercent, formatNumber, NOT_RECORDED_CELL, valueWithChange } from './pane-format.mjs';
import { NO_LABEL } from '../../../core/src/election-domain.mjs';
import { candidateNameDisplay } from './pane-figures.mjs';
import { partyLabelHtml } from '../../../core/src/party-names.mjs';
import { printedLabelsToggleHtml, printedLabelText } from '../printed-labels.mjs';
import { normalizeName } from './result-match.mjs';
import { numberOrZero } from './results-model.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').ResultRow} ResultRow */
/** @typedef {import('../../app/election-manager.js').ResultCandidate} ResultCandidate */

export class TableCellsMethods {
  // The party tables use a two-row header: group cells (Candidates / Seats / 1st
  // preferences) above leaf cells. Visually that disambiguates, so four columns can all
  // read "+/-" and three can read "No." without confusing a sighted reader.
  //
  // It confuses everyone else. A screen reader announces the leaf cell alone, so a user
  // heard "+/-" four times with no way to tell seats from votes, and the sort menu named
  // the column the same way. `scope="col"` plus an explicit accessible name fixes both
  // without changing a pixel: the VISIBLE text stays "+/-".
  //
  // The name is passed IN FULL, not composed from the group, for two reasons. The group
  // alone is not enough -- "Seats" spans No., +/-, % and +/- again, so two of its four
  // leaves would still have collided. And the same leaf INDEX means different things in
  // different tables here, so it cannot be derived from the index either. Both were
  // tried; both produced wrong names.
  /**
   * @param {string} label
   * @param {number} index
   * @param {string} [accessibleName]
   * @this {ElectionManager}
   */
  renderMainParityLeafTh(label, index, accessibleName = '') {
    const qualified = accessibleName || label;
    return `<th class="election-num" scope="col" data-leaf-col-idx="${index}"`
      + ` aria-label="${escapeHtml(qualified)}" title="${escapeHtml(qualified)}">`
      + `${escapeHtml(label)}</th>`;
  }

  /**
   * @param {string} top
   * @param {string} bottom
   * @this {ElectionManager}
   */
  renderTwoLineHeader(top, bottom) {
    return `<span class="election-th-two-line"><span>${escapeHtml(top)}</span><span>${escapeHtml(bottom)}</span></span>`;
  }

  /**
   * What a candidate button opens: the person's id where the results carry one, so the page is
   * theirs and not a namesake's (UX review 2026-10-31, H5 -- by name alone the Alliance Ian
   * Paisley of Holywood opened the DUP leader's page). Without an id, the name with the party
   * and the election's date, which the page uses to tell people of one name apart.
   * @param {ResultRow} [candidate]
   * @this {ElectionManager}
   */
  candidateEntityKey(candidate = {}) {
    const rawId = candidate['personId'] ?? candidate['sourcePersonId'] ?? (/^\d+$/.test(String(candidate['id'] ?? '')) ? candidate['id'] : null);
    if (rawId !== null && rawId !== undefined && String(rawId).trim() !== '') return String(rawId).trim();
    return [candidate['name'] || candidate['candidate'] || '', candidate['party'] || '', this.activeEntry?.date || ''].join('|');
  }

  /**
   * The key a party's button opens: the record the open election counts the label under (its party
   * summary's partyId), else the label. One label can be two records' ("Protestant Unionist" in
   * 1969 and in 1985), so the wording alone may open the other's page; within an election a label
   * is always one party's.
   * @param {unknown} party  a label, or a party's name
   * @returns {string}
   * @this {ElectionManager}
   */
  partyRecordKey(party) {
    const rows = this.activeBundle?.mainLikePartySummary || this.activeBundle?.partySummary || [];
    const row = rows.find((r) => r.party === party) || rows.find((r) => Array.isArray(r['labels']) && r['labels'].includes(/** @type {string} */ (party)));
    return String(row?.['partyId'] || party || '');
  }

  /**
   * @param {string} kind
   * @param {unknown} key
   * @param {unknown} labelHtml
   * @param {string} [extraClass]
   * @this {ElectionManager}
   */
  renderElectionEntityButton(kind, key, labelHtml, extraClass = '') {
    // A candidate with no label has no party to open: the label is plain text.
    if (kind === 'party' && (!String(key || '').trim() || key === NO_LABEL)) return `<span class="${extraClass}">${labelHtml}</span>`;
    const safeKind = escapeHtml(kind);
    if (kind === 'party') key = this.partyRecordKey(key);
    return `<button type="button" class="election-entity-link ${extraClass}" data-election-entity="${safeKind}" data-election-entity-kind="${safeKind}" data-election-entity-key="${escapeHtml(key || '')}">${labelHtml}</button>`;
  }

  /**
   * A candidate's name in a results table, opening the candidate: the cleaned name where the
   * records build made one, with the name as printed beside it where that differs (decision O5),
   * as Browse and the Elections app show it.
   * @param {{ displayName?: unknown, name?: unknown, nameAsPrinted?: unknown } | { [field: string]: unknown }} candidate
   * @param {string} key  the candidate's entity key (candidateEntityKey)
   * @param {string} [extraClass]
   * @this {ElectionManager}
   */
  candidateNameCell(candidate, key, extraClass = '') {
    const { name, asPrinted } = candidateNameDisplay(candidate);
    const button = this.renderElectionEntityButton('candidate', key, escapeHtml(name), `election-cell-wrap${extraClass ? ` ${extraClass}` : ''}`);
    return asPrinted ? `${button} <span class="election-label-as-printed">(as printed: ${escapeHtml(asPrinted)})</span>` : button;
  }

  /**
   * A party name in a results table: its abbreviation, with the full name on hover.
   * @param {unknown} party
   * @this {ElectionManager}
   */
  partyLabel(party) {
    // Nothing printed and nothing inferred: "No label", in grey, never "Independent".
    if (!String(party || '').trim() || party === NO_LABEL) return `<span class="election-no-label">${escapeHtml(NO_LABEL)}</span>`;
    return partyLabelHtml(party, escapeHtml, this.activeBundle?.date);
  }

  /**
   * Beneath a candidate's party: only the mark for a label inferred by research rather than
   * printed (shown in both views, the evidence on hover). The ballot paper description and the
   * label as printed are in the "As printed" column (printedLabelCell), which the reader turns on
   * with "Show labels as printed" (packages/map/src/printed-labels.mjs); by default a table shows the party or
   * independent label each candidate is read as, and nothing else.
   * @param {ResultRow | null | undefined} candidate
   * @this {ElectionManager}
   */
  ballotDescriptionHtml(candidate) {
    return candidate?.['partyInferred']
      ? `<span class="election-ballot-description" title="${escapeHtml(candidate['partyBasis'] ? `Label inferred: ${candidate['partyBasis']}` : 'Label inferred, not printed for this election')}">inferred</span>`
      : '';
  }

  /**
   * The "As printed" cell: the ballot description, else the label as printed, else blank.
   * @param {ResultRow | null | undefined} candidate
   * @this {ElectionManager}
   */
  printedLabelCell(candidate) {
    return `<td class="election-col-printed"><span class="election-cell-wrap">${escapeHtml(printedLabelText(candidate))}</span></td>`;
  }

  /**
   * The "As printed" header cell (rowspan for the tables with a two-row header).
   * @param {number} [rowspan]
   * @this {ElectionManager}
   */
  printedLabelHeader(rowspan = 1) {
    return `<th${rowspan > 1 ? ` rowspan="${rowspan}"` : ''} class="election-col-printed" title="The ballot paper description, or the label as printed in the cited newspaper or report">As printed</th>`;
  }

  /**
   * "Show labels as printed", above a table that lists candidates.
   * @this {ElectionManager}
   */
  printedLabelsToggle() {
    return printedLabelsToggleHtml(escapeHtml, 'printed-labels-toggle election-printed-toggle');
  }

  /**
   * Attributes for a cell showing a party: the party colour as a narrow tab down its left edge.
   * @param {unknown} colour
   * @param {string} [extraClass]
   * @this {ElectionManager}
   */
  partyCellAttrs(colour, extraClass = '') {
    return ` class="election-party-cell${extraClass ? ` ${extraClass}` : ''}" style="--party-colour:${escapeHtml(colour || 'transparent')}"`;
  }

  /**
   * Style for a table's own colour column, which is drawn as the tab.
   * @param {unknown} colour
   * @this {ElectionManager}
   */
  colourTabStyle(colour) {
    return ` style="--party-colour:${escapeHtml(colour || 'transparent')}"`;
  }

  /** @this {ElectionManager} */
  isWestminsterElection() {
    return normalizeName(this.activeBundle?.body || this.activeEntry?.body || '') === 'house of commons of the united kingdom';
  }

  /**
   * Westminster results show a tick or a cross rather than "Elected" / "Not elected" and a count of 1/1.
   * @param {unknown} elected
   * @this {ElectionManager}
   */
  electedMark(elected) {
    return elected
      ? '<span class="election-elected-mark election-elected-mark--yes" role="img" aria-label="Elected" title="Elected">✓</span>'
      : '<span class="election-elected-mark election-elected-mark--no" role="img" aria-label="Not elected" title="Not elected">✕</span>';
  }

  /**
   * @template {ResultRow} R
   * @param {R[]} [rows]
   * @returns {R[]}
   * @this {ElectionManager}
   */
  orderPartyRowsLikeMain(rows = []) {
    return [...rows].sort((a, b) => {
      const seatDelta = numberOrZero(b['seats']) - numberOrZero(a['seats']);
      if (seatDelta) return seatDelta;
      const voteDelta = numberOrZero(b['votes']) - numberOrZero(a['votes']);
      if (voteDelta) return voteDelta;
      return String(a['party'] || '').localeCompare(String(b['party'] || ''), undefined, { numeric: true, sensitivity: 'base' });
    });
  }

  // Summary lines for renderMainParityPartyTable. Each change follows valueWithChange: a number,
  // null for "no previous result", or false for a line with nothing to compare.
  /**
   * @param {string} label
   * @param {unknown} candidateValue
   * @param {unknown} seatValue
   * @param {string | number | null} seatPct
   * @param {unknown} seatPctDelta
   * @param {unknown} voteValue
   * @param {unknown} voteDelta
   * @param {string | number | null} pctValue
   * @param {unknown} pctDelta
   * @this {ElectionManager}
   */
  renderMainParitySummaryRow(label, candidateValue, seatValue, seatPct, seatPctDelta, voteValue, voteDelta, pctValue, pctDelta) {
    const present = (/** @type {unknown} */ value) => value !== null && value !== undefined;
    return `<tr class="election-table-summary-row"><td class="election-rank-col">-</td><td><strong>${escapeHtml(label)}</strong></td>`
      + `<td class="election-num">${present(candidateValue) ? formatNumber(candidateValue) : '-'}</td>`
      + `<td class="election-num">${present(seatValue) ? formatNumber(seatValue) : '-'}</td>`
      + `<td class="election-num election-cell-strong">${seatPct ? valueWithChange(seatPct, seatPctDelta, 'percent') : '-'}</td>`
      + `<td class="election-num election-cell-strong">${voteValue ? valueWithChange(formatNumber(voteValue), voteDelta) : NOT_RECORDED_CELL}</td>`
      + `<td class="election-num election-cell-strong">${present(pctValue) && pctValue !== '' && Number.isFinite(Number(pctValue)) ? valueWithChange(formatFixedPercent(pctValue), pctDelta, 'percent') : NOT_RECORDED_CELL}</td></tr>`;
  }
}
