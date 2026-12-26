/**
 * The pane's party and candidate pages (seam E6): a party's or a candidate's results across
 * the election.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { buildEntityIndex, partyColour as electionPartyColour } from '../../../core/src/election-domain.mjs';
import { contestKey, normalizeName } from './result-match.mjs';
import { escapeHtml, formatElectionDate, formatNumber, formatPercent, shortElectionBody } from './pane-format.mjs';
import { sumNumbers } from './results-model.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').ElectionEntry} ElectionEntry */
/** @typedef {import('../../app/election-manager.js').EntityPageEntity} EntityPageEntity */

export class EntityPanelMethods {
  /**
   * @param {string} kind
   * @param {string | null | undefined} key
   * @param {{ updateURL?: boolean }} [options]
   * @this {ElectionManager}
   */
  renderEntityPanel(kind, key, options = {}) {
    /** @type {{ candidates?: Array<{ id?: unknown, key?: unknown, personId?: unknown, name?: unknown }>, parties?: Array<{ id?: unknown, name?: unknown }> }} */
    const index = this.activeBundle?.entityIndex || buildEntityIndex(this.currentResults());
    const entity = kind === 'candidate'
      // Matched on any of the entry's keys: `id` (the source person id, or name|party),
      // `key` (the name|party form every candidate button links with), or personId, which
      // bundles built before the index switched to `id` still carry.
      ? (index.candidates || []).find((item) => [item.id, item.key, item.personId]
        .some((value) => value !== undefined && value !== null && String(value) === String(key)))
      : (index.parties || []).find((item) => normalizeName(item.name) === normalizeName(key))
        // A results table's button carries the party's record, not its label (partyRecordKey).
        || (index.parties || []).find((item) => this.partyRecordKey(item.name) === key);
    if (!entity) return;
    const pane = this.ensurePanel();
    const content = document.getElementById('electionPaneContent');
    const title = document.getElementById('electionPaneTitle');
    const back = document.getElementById('electionPaneBack');
    if (!pane || !content || !title) return;
    // An entity was found for the key.
    this.setEntityPage({ kind, key: /** @type {string} */ (key) }, this.activePanelView || 'party');
    /** The manager's field, as its constructor types it. @type {string | null} */
    this.activeSelectedResultKey = null;
    // Names and ids are strings.
    title.textContent = /** @type {string} */ (entity.name || entity.id || 'Election entity');
    back?.classList.remove('hidden');
    this.disposeTableControls(content);
    content.innerHTML = this.mainPaneContract.renderEntityPanel(kind, entity);
    // Replaces renderPanel's handler rather than adding a second (review E4).
    if (back) back.onclick = () => {
      const returnView = this.activeEntityReturnView || 'party';
      this.setEntityPage(null);
      this.renderPanel(null, returnView);
      this.app.updateURLState();
    };
    /** @type {NodeListOf<HTMLElement>} */ (content.querySelectorAll('[data-election-result-key]')).forEach((button) => {
      button.addEventListener('click', () => {
        const result = this.findResultByKey(button.dataset['electionResultKey']);
        if (result) {
          this.renderPanel(result, 'party');
          this.app.updateURLState();
        }
      });
    });
    if (options.updateURL !== false) this.app.updateURLState();
  }

  /**
   * @param {EntityPageEntity} entity
   * @this {ElectionManager}
   */
  renderPartyEntity(entity) {
    const widePercentLabel = this.getElectionWidePercentLabel();
    return `
      <section class="election-entity-page">
        <div class="election-entity-page__hero">
          <span class="election-party-dot election-party-dot--hero" style="background:${escapeHtml(entity.colour || electionPartyColour(entity.name))}"></span>
          <div>
            <div class="election-entity-page__eyebrow">Party Information</div>
            <h3 class="election-entity-page__title">${escapeHtml(entity.name || '')}</h3>
            <p class="election-entity-page__subtitle">${escapeHtml(shortElectionBody(/** @type {ElectionEntry} */ (this.activeBundle).body || /** @type {ElectionEntry} */ (this.activeBundle).displayTitle || ''))} - ${escapeHtml(formatElectionDate(/** @type {ElectionEntry} */ (this.activeBundle).date || ''))}</p>
          </div>
        </div>
        <div class="election-entity-metrics">
          <div class="election-entity-metric"><span class="election-entity-metric__label">Candidates stood</span><strong>${formatNumber(entity['stood'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">Candidates elected</span><strong>${formatNumber(entity['elected'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">1st prefs</span><strong>${formatNumber(entity['firstPrefs'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">${escapeHtml(widePercentLabel)}</span><strong>${formatPercent(entity['shareOfTotal'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">Final-round votes</span><strong>${formatNumber(entity['finalVotes'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">Constituencies</span><strong>${formatNumber(entity.constituencies?.length || 0)}</strong></div>
        </div>
        <div class="election-party-wrapper">
          <table class="election-party-table election-entity-table">
            <thead><tr><th>Candidate</th><th>Constituency</th><th class="election-num">1st prefs</th><th class="election-num">1st prefs %</th><th class="election-num">Final votes</th><th>Status</th></tr></thead>
            <tbody>${(entity.candidates || []).map((candidate) => `<tr><td><span class="election-cell-wrap">${escapeHtml(candidate.name || '')}</span></td><td><span class="election-cell-wrap">${escapeHtml(candidate.constituency || '')}</span></td><td class="election-num">${formatNumber(candidate['firstPref'])}</td><td class="election-num">${formatPercent(candidate['firstPrefPct'])}</td><td class="election-num">${formatNumber(candidate['finalVotes'])}</td><td><span class="election-cell-wrap">${escapeHtml(candidate.status || '')}</span></td></tr>`).join('')}</tbody>
          </table>
        </div>
      </section>
    `;
  }

  /**
   * @param {EntityPageEntity} entity
   * @this {ElectionManager}
   */
  renderCandidateEntity(entity) {
    const widePercentLabel = this.getElectionWidePercentLabel();
    return `
      <section class="election-entity-page">
        <div class="election-entity-page__hero">
          <span class="election-party-dot election-party-dot--hero" style="background:${escapeHtml(entity.colour || electionPartyColour(entity.party))}"></span>
          <div>
            <div class="election-entity-page__eyebrow">Candidate Information</div>
            <h3 class="election-entity-page__title">${escapeHtml(entity.name || '')}</h3>
            <p class="election-entity-page__subtitle">${escapeHtml(entity.party || '')}</p>
          </div>
        </div>
        <div class="election-entity-metrics">
          <div class="election-entity-metric"><span class="election-entity-metric__label">1st prefs</span><strong>${formatNumber(entity['firstPrefs'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">${escapeHtml(widePercentLabel)}</span><strong>${formatPercent(entity['shareOfTotal'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">Final-round votes</span><strong>${formatNumber(entity['finalVotes'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">Constituency count</span><strong>${formatNumber(entity.constituencies?.length || 0)}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">Election wins</span><strong>${formatNumber(entity['electedCount'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">Total valid poll</span><strong>${formatNumber(this.activeBundle?.mainLikeTotals?.validPoll || sumNumbers(this.currentResults(), 'validPoll'))}</strong></div>
        </div>
        <div class="election-party-wrapper election-party-wrapper--pane-sticky">
          <table class="election-party-table election-party-table--grouped election-results-table--fixed">
            <thead>
              <tr>
                <th rowspan="2" data-leaf-col-idx="0">Constituency / DEA</th>
                <th colspan="2">1st preferences</th>
                <th colspan="2">Final count</th>
              </tr>
              <tr>
                ${this.renderMainParityLeafTh('No.', 1, 'First preference votes')}
                ${this.renderMainParityLeafTh('%', 2, 'First preference vote share')}
                ${this.renderMainParityLeafTh('No.', 3, 'Final count votes')}
                ${this.renderMainParityLeafTh('Status', 4, 'Final count status')}
              </tr>
            </thead>
            <tbody>
              ${(entity.appearances || []).map((row) => `
                <tr><td><button type="button" class="election-entity-link election-cell-wrap" data-election-result-key="${escapeHtml(contestKey({ constituency: row.constituency || '' }))}">${escapeHtml(row.constituency)}</button></td><td class="election-num">${formatNumber(row['firstPref'])}</td><td class="election-num">${formatPercent(row['firstPrefPct'])}</td><td class="election-num">${formatNumber(row['finalVotes'])}</td><td>${escapeHtml(row.status || '')}</td></tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }
}
