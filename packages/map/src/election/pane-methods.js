/**
 * The results pane (seam E6): drawing it for the view chosen, its title, the map display
 * controls, the turnout and area-results panels, its size and collapsed peek, and its removal.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { normalizeName, resultKeys } from './result-match.mjs';
import { fetchCitations } from './transport.mjs';
import { sourceListCount, sourceListHtml } from './source-list.mjs';
import { contestAsideSummary, contestSourceCount } from './contest-aside.mjs';
import { LOCAL_MODE, normalizePanelView as modelNormalizePanelView, OVERLAY_MODE, PANE_SIZE, paneSizeAfter, selectedResultKey, storedPaneSize } from './panel-model.mjs';
import { withMethods } from './manager-this.mjs';
import { escapeHtml, formatElectionDate, formatFixedPercent, formatNumber, formatPercent, shortElectionBody } from './pane-format.mjs';
import { MODE_HINTS, MODE_LABELS } from './palette.mjs';
import { numberOrZero } from './results-model.mjs';
import { setHidden } from '../state-helpers.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').ElectionEntry} ElectionEntry */
/** @typedef {import('../../app/election-manager.js').BundleResult} BundleResult */
/** @typedef {import('../../app/election-manager.js').ElectionFeature} ElectionFeature */

/** Where the results pane's size is kept for the session (setPaneSize). */
const PANE_SIZE_STORAGE_KEY = 'civgraph:test2:electionPaneSize';

export class PaneMethods {
  /**
   * Every source under the figures (review C4/E3): a contest's citations, or the election's
   * distinct sources, from the same answer the Elections app reads. Filled when it arrives; a
   * render that replaced the slot meanwhile keeps its own.
   * @param {Element} content
   * @param {BundleResult | null} selectedResult
   * @this {ElectionManager}
   */
  fillSourceList(content, selectedResult) {
    const slot = content.querySelector('[data-election-sources]');
    const bundle = this.activeBundle;
    const key = bundle?.key;
    if (!slot || !key) return;
    let seq = null;
    if (selectedResult) {
      const rows = bundle.results || [];
      const keys = new Set(resultKeys(selectedResult));
      const at = rows.indexOf(selectedResult) >= 0 ? rows.indexOf(selectedResult) : rows.findIndex((row) => resultKeys(row).some((rowKey) => keys.has(rowKey)));
      if (at < 0) return;
      seq = at;
    }
    fetchCitations(key, seq).then((list) => {
      if (!slot.isConnected || this.activeBundle?.key !== key) return;
      const citations = /** @type {import('./source-list.mjs').PaneCitation[] | null} */ (list);
      const scope = selectedResult ? 'contest' : 'election';
      // Inside a contest's closed sources line (contest-aside.mjs) the list is open, and the line counts it.
      const aside = /** @type {HTMLDetailsElement | null} */ (slot.closest('[data-election-aside]'));
      slot.innerHTML = sourceListHtml(citations, { scope, open: Boolean(aside) });
      if (!aside) return;
      const count = contestSourceCount(sourceListCount(citations, { scope }), aside.dataset['sourceNote'] === '1');
      const noteLabels = (aside.dataset['noteLabels'] || '').split('|').filter(Boolean);
      const summary = aside.querySelector('[data-election-aside-summary]');
      if (summary) summary.textContent = contestAsideSummary({ sources: count, noteLabels });
      setHidden(aside, !count && !noteLabels.length);
    });
  }

  /**
   * @param {BundleResult | null} [selectedResult]
   * @param {string | null} [view]
   * @this {ElectionManager}
   */
  renderPanel(selectedResult = null, view = null) {
    if (this.niLocal?.active) {
      this.niLocal.renderPanel({ push: false });
      return;
    }
    const pane = this.ensurePanel();
    const content = document.getElementById('electionPaneContent');
    const title = document.getElementById('electionPaneTitle');
    const back = document.getElementById('electionPaneBack');
    if (!pane || !content || !title || !this.activeEntry || !this.activeBundle) return;
    const nextView = this.normalizePanelView(view || this.activePanelView || 'party', selectedResult);
    this.activePanelView = nextView;
    const previousSelectedKey = this.activeSelectedResultKey;
    this.activeSelectedResultKey = selectedResultKey(selectedResult);
    // Choosing a constituency (or going back to the whole election) is a step the reader can
    // take back with the browser's Back button: a new history entry, not a rewrite of this one.
    const selectionChanged = previousSelectedKey !== this.activeSelectedResultKey;
    this.setEntityPage(null);
    if (selectedResult) {
      this.hydrateSelectedResult(selectedResult)
        .catch((error) => console.warn('[test2 elections] Could not load constituency count detail', error));
    }
    this.renderPanelTitle(title, selectedResult);
    back?.classList.toggle('hidden', !selectedResult);
    const headerRight = pane.querySelector('.election-pane__header-right');
    if (headerRight) {
      headerRight.innerHTML = this.mainPaneContract.renderHeaderRight(selectedResult, nextView);
    }
    this.disposeTableControls(content);
    content.innerHTML = this.mainPaneContract.renderPanelContent(selectedResult, nextView);
    // A grouped entry: its members' tabs above the results of the one shown.
    if (this.activeGroup) {
      content.insertAdjacentHTML('afterbegin', withMethods(this).groupTabsHtml());
      withMethods(this).bindGroupTabs(content);
    }
    pane.classList.add('election-results-pane--open');
    document.body.classList.add('test2-election-open');
    // The Back button outlives each render: one handler, replaced, not one more per render (review E4).
    if (back) back.onclick = () => this.renderPanel(null, 'party');
    this.fillSourceList(content, selectedResult);
    pane.querySelector('#electionCloseBtn, #test2ElectionClose')?.addEventListener('click', () => this.unloadElection({ label: 'Closed the election' }));
    pane.querySelector('#test2ElectionMode')?.addEventListener('change', (event) => {
      const select = /** @type {HTMLSelectElement} */ (event.target);
      this.activeMode = select.value;
      // What the chosen mode is based on: its hover and its screen-reader description.
      select.title = MODE_HINTS[select.value] || '';
      const hint = pane.querySelector('#test2ElectionModeHint');
      if (hint) hint.textContent = MODE_HINTS[select.value] || '';
      this.applyActiveStyle();
    });
    pane.querySelector('#test2ElectionGeography')?.addEventListener('change', (event) => {
      this.switchGeographyMode(/** @type {HTMLSelectElement} */ (event.target).value);
    });
    pane.querySelector('#test2ElectionOverlay')?.addEventListener('change', async (event) => {
      this.overlayMode = OVERLAY_MODE.check(/** @type {HTMLSelectElement} */ (event.target).value === 'bars' ? 'bars' : 'circles');
      await this.renderElectionOverlay();
      this.app.updateURLState();
    });
    /** @type {NodeListOf<HTMLElement>} */ (pane.querySelectorAll('[data-election-local-mode]')).forEach((button) => {
      button.addEventListener('click', async () => {
        this.activeLocalMode = LOCAL_MODE.check(button.dataset['electionLocalMode'] === 'district' ? 'district' : 'dea');
        await this.syncLocalGovernmentBackingLayers();
        this.applyActiveStyle();
        this.renderPanel(null, this.activeLocalMode === 'district' ? 'party' : this.activePanelView);
        this.renderElectionOverlay().catch((error) => console.warn('[test2 elections] Overlay refresh failed', error));
        this.app.updateURLState();
      });
    });
    pane.querySelector('[data-election-paper-values]')?.addEventListener('change', (event) => {
      this.paperValues.set(/** @type {HTMLInputElement} */ (event.target).checked);
      this.renderPanel(selectedResult, 'counts');
    });
    pane.querySelector('#test2ElectionCountDetail')?.addEventListener('click', () => {
      this.countDetailedView = !this.countDetailedView;
      this.renderPanel(selectedResult, 'counts');
      this.app.updateURLState();
    });
    /** @type {NodeListOf<HTMLElement>} */ (pane.querySelectorAll('[data-election-view]')).forEach((button) => {
      button.addEventListener('click', () => {
        this.renderPanel(selectedResult, button.dataset['electionView'] || 'party');
        this.app.updateURLState();
      });
    });
    /** @type {NodeListOf<HTMLElement>} */ (pane.querySelectorAll('[data-election-result-key]')).forEach((button) => {
      button.addEventListener('click', () => {
        const result = this.findResultByKey(button.dataset['electionResultKey']);
        if (result) {
          this.renderPanel(result, 'party');
          this.app.updateURLState();
        }
      });
    });
    /** @type {NodeListOf<HTMLElement>} */ (pane.querySelectorAll('[data-election-entity]')).forEach((button) => {
      button.addEventListener('click', async () => {
        const entityKind = String(button.dataset['electionEntity'] || '').toLowerCase();
        const entityKey = button.dataset['electionEntityKey'];
        // The button's own text names the page while it loads (a key may be a bare person id).
        // The page says itself when it cannot be found or loaded, so nothing is logged here.
        const handled = await this.app.openElectionEntityDetailInCatalogue?.(
          entityKind,
          entityKey,
          { label: button.textContent.replace(/\s+/g, ' ').trim() || undefined }
        );
        if (handled) return;
        this.renderEntityPanel(entityKind, entityKey);
        this.app.updateURLState();
      });
    });
    pane.querySelector('[data-election-selected-area]')?.addEventListener('click', async (event) => {
      const button = /** @type {HTMLElement} */ (event.currentTarget);
      await this.app.openElectionEntityDetailInCatalogue?.(
        button.dataset['electionSelectedAreaKind'],
        button.dataset['electionSelectedAreaKey']
      );
    });
    /** @type {NodeListOf<HTMLElement>} */ (pane.querySelectorAll('[data-election-animation]')).forEach((button) => {
      button.addEventListener('click', () => {
        const result = this.findResultByKey(button.dataset['electionAnimation']);
        if (result) this.runAnimation(result);
      });
    });
    if (selectedResult && nextView === 'animation' && this.resultHasAnimation(selectedResult)) {
      window.requestAnimationFrame(() => this.runAnimation(selectedResult));
    }
    if (nextView !== 'trends' && this.trendChart) {
      this.trendChart.destroy();
      /** The manager's field, as its constructor types it. @type {import('../election-trend-chart.mjs').TrendChartController | null} */
      this.trendChart = null;
    }
    if (nextView === 'trends') {
      const scopeToggle = /** @type {HTMLInputElement | null} */ (pane.querySelector('#test2ElectionTrendsScope'));
      const renderTrends = () => {
        this.hydrateTrendsPanel(selectedResult, Boolean(scopeToggle?.checked))
          .catch((error) => {
            const chart = pane.querySelector('#test2ElectionTrendsChart');
            if (chart) chart.innerHTML = '<p class="election-no-data">Trend data could not be loaded.</p>';
            console.warn('[test2 elections] Trend render failed', error);
          });
      };
      scopeToggle?.addEventListener('change', renderTrends);
      window.requestAnimationFrame(renderTrends);
    }
    this.renderLegend();
    this.setupResultsTableControls(pane);
    this.app.syncElectionPaneResizerAria?.();
    if (selectionChanged) {
      const name = this.activeBundle?.displayTitle || this.activeEntry?.displayTitle || 'Election';
      this.app.pushURLState?.(selectedResult?.constituency ? `${name}: ${selectedResult.constituency}` : name);
    }
  }

  /**
   * The view the pane can show for this selection (packages/map/src/election/panel-model.mjs).
   * @param {string} view
   * @param {BundleResult | null} [selectedResult]
   * @this {ElectionManager}
   */
  normalizePanelView(view, selectedResult = null) {
    return modelNormalizePanelView(view, {
      selected: Boolean(selectedResult),
      // Tested for only when there is a selection.
      singleSeatFptp: Boolean(selectedResult) && this.isSingleSeatFptpResult(/** @type {BundleResult} */ (selectedResult)),
      councilAggregate: this.isCouncilAggregateResult(selectedResult),
      districtMode: !selectedResult && this.isLocalGovernmentElection() && this.activeLocalMode === 'district'
    });
  }

  /**
   * @param {HTMLElement | null} title
   * @param {BundleResult | null} [selectedResult]
   * @this {ElectionManager}
   */
  renderPanelTitle(title, selectedResult = null) {
    if (!title) return;
    if (!selectedResult?.constituency) {
      title.textContent = this.activeGroup ? String(this.activeGroup.entry.displayTitle || '') : this.mainPaneContract.renderTitle(selectedResult);
      return;
    }
    const kind = this.selectedResultEntityKind();
    title.innerHTML = `
      <button type="button"
        class="election-pane__title-link"
        data-election-selected-area="1"
        data-election-selected-area-kind="${escapeHtml(kind)}"
        data-election-selected-area-key="${escapeHtml(selectedResult.constituency)}">
        ${escapeHtml(selectedResult.constituency)}
      </button>
    `;
  }

  /** @this {ElectionManager} */
  selectedResultEntityKind() {
    if (!this.isLocalGovernmentElection()) return 'constituency';
    return this.activeLocalMode === 'district' ? 'lgd' : 'dea';
  }

  /** @this {ElectionManager} */
  renderMapDisplayControls() {
    const geographyMode = this.activeGeographyMode();
    const modes = geographyMode?.stylingModes || this.activeEntry?.stylingModes || [];
    const geographyOptions = this.geographyModes();
    const geographyControl = geographyOptions.length > 1 ? `
      <label class="test2-election-panel__mode">
        <span>Geography</span>
        <select id="test2ElectionGeography">
          ${geographyOptions.map((mode) => `<option value="${escapeHtml(mode.id)}" ${mode.id === (geographyMode?.id || this.defaultGeographyModeId()) ? 'selected' : ''}>${escapeHtml(mode.label || mode.id)}</option>`).join('')}
        </select>
      </label>
    ` : '';
    const overlayControl = this.shouldRenderElectionOverlays() ? `
      <label class="test2-election-panel__mode">
        <span>Overlay</span>
        <select id="test2ElectionOverlay">
          <option value="circles" ${this.overlayMode === 'circles' ? 'selected' : ''}>Seat circles</option>
          <option value="bars" ${this.overlayMode === 'bars' ? 'selected' : ''}>Vote bars</option>
        </select>
      </label>
    ` : '';
    if (!modes.length && !overlayControl && !geographyControl) return '';
    return `
      <details class="test2-election-map-display">
        <summary>Map display</summary>
        <div class="test2-election-map-display__controls">
          ${geographyControl}
          ${modes.length ? `<label class="test2-election-panel__mode"><span>Style</span><select id="test2ElectionMode" title="${escapeHtml(MODE_HINTS[this.activeMode] || '')}" aria-describedby="test2ElectionModeHint">${modes.map((mode) => `<option value="${escapeHtml(mode)}" ${mode === this.activeMode ? 'selected' : ''}${MODE_HINTS[mode] ? ` title="${escapeHtml(MODE_HINTS[mode])}"` : ''}>${escapeHtml(MODE_LABELS[mode] || mode)}</option>`).join('')}</select><span id="test2ElectionModeHint" class="visually-hidden">${escapeHtml(MODE_HINTS[this.activeMode] || '')}</span></label>` : ''}
          ${overlayControl}
        </div>
      </details>
    `;
  }

  /** @this {ElectionManager} */
  renderTurnoutGeographyPanel() {
    const mode = this.activeGeographyMode();
    const results = [...this.currentResults()]
      .sort((a, b) => (Number(b.turnoutPct) || 0) - (Number(a.turnoutPct) || 0));
    const overall = Number(mode?.['overallTurnoutPct']);
    const source = mode?.['sourceUrl']
      ? ` <a href="${escapeHtml(mode['sourceUrl'])}" target="_blank" rel="noopener">Source (ARK)</a>.`
      : '';
    const rows = results.map((result) => `
      <tr>
        <td>${escapeHtml(result.constituency || result.featureName || '')}</td>
        <td class="election-num">${Number.isFinite(Number(result.turnoutPct)) ? formatPercent(Number(result.turnoutPct)) : '-'}</td>
      </tr>`).join('');
    return `
      <section class="test2-election-panel test2-election-turnout" aria-label="Turnout by constituency">
        <p class="test2-election-turnout__note">${escapeHtml(mode?.['note'] || '')}${source}</p>
        <div class="test2-election-panel__summary">
          <dl class="test2-election-panel__stats">
            ${Number.isFinite(overall) ? `<div><dt>Overall turnout</dt><dd>${formatPercent(overall)}</dd></div>` : ''}
            <div><dt>Constituencies</dt><dd>${formatNumber(results.length)}</dd></div>
          </dl>
          <div id="test2ElectionLegend" class="test2-election-panel__legend"></div>
        </div>
        <table class="election-count-table election-results-table--fixed">
          <thead><tr><th>Constituency</th><th class="election-num">Turnout</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        ${this.renderMapDisplayControls()}
      </section>
    `;
  }

  /** @this {ElectionManager} */
  renderAreaResultsGeographyPanel() {
    const mode = this.activeGeographyMode();
    const results = [...this.currentResults()]
      .sort((a, b) => String(a.constituency || '').localeCompare(String(b.constituency || '')));
    const areaLabel = mode?.label || 'Area';
    const sources = (mode?.references || [])
      .filter((ref) => ref?.url)
      .map((ref) => `<a href="${escapeHtml(ref.url)}" target="_blank" rel="noopener">${escapeHtml(ref.label || ref.url)}</a>${ref.note ? ` (${escapeHtml(ref.note)})` : ''}`)
      .join('; ');
    const rows = results.map((result) => {
      const key = normalizeName(result.matchName || result.constituency || '');
      const leader = (result.candidates || []).find((candidate) => candidate.name === result.leadingName);
      const colour = leader?.colour || result.leadingColour || '';
      return `
      <tr>
        <td><button type="button" class="test2-election-link" data-election-result-key="${escapeHtml(key)}">${escapeHtml(result.constituency || '')}</button>${result.matched ? '' : ' <span class="test2-election-turnout__note">(not on the map)</span>'}</td>
        <td${this.partyCellAttrs(colour)}>${escapeHtml(result.leadingName || '')}</td>
        <td class="election-num">${Number.isFinite(Number(result.leadingPct)) ? formatPercent(Number(result.leadingPct)) : '-'}</td>
        <td class="election-num">${Number.isFinite(Number(result.turnoutPct)) ? formatPercent(Number(result.turnoutPct)) : '-'}</td>
      </tr>`;
    }).join('');
    return `
      <section class="test2-election-panel test2-election-turnout" aria-label="Results by ${escapeHtml(areaLabel.toLowerCase())}">
        <p class="test2-election-turnout__note">${escapeHtml(mode?.['note'] || '')}${sources ? ` Source: ${sources}.` : ''}</p>
        <div class="test2-election-panel__summary">
          <dl class="test2-election-panel__stats">
            <div><dt>Areas</dt><dd>${formatNumber(results.length)}</dd></div>
            ${mode?.['numCounts'] ? `<div><dt>Counts</dt><dd>${formatNumber(mode['numCounts'])}</dd></div>` : ''}
          </dl>
          <div id="test2ElectionLegend" class="test2-election-panel__legend"></div>
        </div>
        <table class="election-count-table election-results-table--fixed">
          <thead><tr><th>${escapeHtml(areaLabel)}</th><th>Led on first preferences</th><th class="election-num">Share</th><th class="election-num">Turnout</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        ${this.renderMapDisplayControls()}
      </section>
    `;
  }

  /**
   * @param {BundleResult | null | undefined} result
   * @this {ElectionManager}
   */
  renderTurnoutConstituencyDetail(result) {
    const pct = Number(result?.turnoutPct);
    const mode = this.activeGeographyMode();
    return `
      <section class="test2-election-panel test2-election-turnout" aria-label="Constituency turnout">
        <dl class="test2-election-panel__stats">
          <div><dt>${escapeHtml(result?.constituency || result?.featureName || 'Constituency')}</dt><dd>${Number.isFinite(pct) ? `${formatPercent(pct)} turnout` : 'Turnout not available'}</dd></div>
        </dl>
        <p class="test2-election-turnout__note">${escapeHtml(mode?.['note'] || '')}</p>
      </section>
    `;
  }

  /** @this {ElectionManager} */
  formatPaneElectionTitle() {
    const body = shortElectionBody(this.activeBundle?.body || this.activeEntry?.body || '');
    const date = formatElectionDate(this.activeBundle?.date || this.activeEntry?.date || '');
    return [body, date].filter(Boolean).join(' - ') || (this.activeBundle?.displayTitle || this.activeBundle?.body || '');
  }

  /**
   * @param {ElectionFeature | null | undefined} feature
   * @this {ElectionManager}
   */
  showFeatureResults(feature) {
    if (this.niLocal?.active) return this.niLocal.showFeature(feature);
    if (!this.activeBundle || !feature) return false;
    if (feature.electionResult) {
      this.renderPanel(feature.electionResult);
      return true;
    }
    if (this.isFeatureFromActiveElection(feature)) {
      this.renderPanel(null, this.activePanelView || 'party');
      return true;
    }
    return false;
  }

  /** @this {ElectionManager} */
  ensurePanel() {
    const pane = document.getElementById('electionResultsPane');
    if (!pane) return null;
    if (!pane.querySelector('#electionPaneTitle') || !pane.querySelector('#electionPaneContent') || !pane.querySelector('#electionPaneHeaderRight') || !pane.querySelector('#electionPaneCollapse') || !pane.querySelector('#electionPaneMaximise') || !pane.querySelector('#electionPanePeek')) {
      pane.innerHTML = `
        <div class="test2-election-pane-resizer" data-election-pane-resize role="separator" aria-label="Resize election results pane" aria-orientation="horizontal" tabindex="0" title="Drag to resize election results"></div>
        <div class="election-pane__header">
          <button type="button" id="electionPaneBack" class="election-pane__back hidden" aria-label="Back to overall election results">&lt;</button>
          <h3 id="electionPaneTitle" class="election-pane__title">Election results</h3>
          <div class="election-pane__header-right" id="electionPaneHeaderRight"></div>
          <div id="electionPanePeek" class="election-pane__peek" title="Show the election results"></div>
          <button type="button" id="electionPaneMaximise" class="election-pane__collapse election-pane__maximise" aria-controls="electionPaneContent" aria-pressed="false"><svg class="election-pane__icon-grow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/></svg><svg class="election-pane__icon-shrink" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 10 7-7"/><path d="M20 10h-6V4"/><path d="m3 21 7-7"/><path d="M4 14h6v6"/></svg></button>
          <button type="button" id="electionPaneCollapse" class="election-pane__collapse" aria-controls="electionPaneContent"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
        </div>
        <div id="electionPaneContent" class="election-pane__content"></div>
      `;
      // The markup above holds them.
      /** @type {Element} */ (pane.querySelector('#electionPaneCollapse')).addEventListener('click', () => this.setPaneSize(paneSizeAfter(this.paneSize(), 'minimise')));
      /** @type {Element} */ (pane.querySelector('#electionPaneMaximise')).addEventListener('click', () => this.setPaneSize(paneSizeAfter(this.paneSize(), 'maximise')));
      // Not a button, so a drag that starts on it still moves the pane (setupElectionPaneResize).
      /** @type {Element} */ (pane.querySelector('#electionPanePeek')).addEventListener('click', () => {
        if (this.paneSize() === 'minimised') this.setPaneSize('normal');
      });
      this.setPaneSize(this.readPaneSize(), { refit: false, persist: false });
    }
    return pane;
  }

  /**
   * The results pane's size (panel-model.mjs PANE_SIZE): its own height, folded to its header bar,
   * or the whole map column. @returns {import('./panel-model.mjs').PaneSize}
   * @this {ElectionManager}
   */
  paneSize() {
    return this.paneSizeState || 'normal';
  }

  /**
   * Fold the results down to their header so the election map takes the column, give them the
   * whole column (the map hidden, the timeline kept), or put them back at their own height.
   * Remembered for the rest of the browser tab's session (sessionStorage).
   * @param {import('./panel-model.mjs').PaneSize} size
   * @param {{ refit?: boolean, persist?: boolean }} [options]
   * @this {ElectionManager}
   */
  setPaneSize(size, { refit = true, persist = true } = {}) {
    const next = PANE_SIZE.check(size);
    const previous = this.paneSize();
    this.paneSizeState = next;
    document.body.classList.toggle('test2-election-collapsed', next === 'minimised');
    document.body.classList.toggle('test2-election-maximised', next === 'maximised');
    if (next === 'minimised') this.renderPanePeek();
    const collapse = document.getElementById('electionPaneCollapse');
    if (collapse) {
      const label = next === 'minimised' ? 'Show the election results' : 'Hide the election results to see more of the map';
      collapse.setAttribute('aria-expanded', String(next !== 'minimised'));
      collapse.setAttribute('aria-label', label);
      collapse.title = label;
    }
    const maximise = document.getElementById('electionPaneMaximise');
    if (maximise) {
      const label = next === 'maximised' ? 'Restore the map and the results to their sizes' : 'Maximise the election results';
      maximise.setAttribute('aria-pressed', String(next === 'maximised'));
      maximise.setAttribute('aria-label', label);
      maximise.title = label;
    }
    if (persist) {
      try { sessionStorage.setItem(PANE_SIZE_STORAGE_KEY, next); } catch { /* private mode */ }
    }
    this.app.syncElectionPaneResizerAria?.();
    // The map comes back from hiding at its own size, so it is measured again before any fit.
    if (refit && next !== 'maximised' && previous !== next && this.activeEntry?.sourceMapId) this.app.refitAfterElectionPane?.(this.electionFitLayerIds());
    else requestAnimationFrame(() => this.app.mapController?.invalidateSize?.());
  }

  /**
   * Fold the results to their header, or open them again (setPaneSize). @param {boolean} collapsed @param {{ refit?: boolean }} [options]
   * @this {ElectionManager}
   */
  setPaneCollapsed(collapsed, { refit = true } = {}) {
    this.setPaneSize(collapsed ? 'minimised' : 'normal', { refit });
  }

  /** The folded bar's one line: seats by party, largest first. An election with no seats
   * in its summary (a referendum) shows vote shares instead.
   * @this {ElectionManager}
   */
  renderPanePeek() {
    if (this.niLocal?.active) {
      this.niLocal.renderPeek();
      return;
    }
    const peek = document.getElementById('electionPanePeek');
    if (!peek) return;
    const rows = (this.activeBundle?.mainLikePartySummary?.length
      ? this.activeBundle.mainLikePartySummary
      : this.activeBundle?.partySummary) || [];
    const withSeats = rows
      .filter((row) => numberOrZero(row.seats) > 0)
      .sort((a, b) => numberOrZero(b.seats) - numberOrZero(a.seats) || numberOrZero(b.votes) - numberOrZero(a.votes));
    const shown = withSeats.length
      ? withSeats
      : [...rows].sort((a, b) => numberOrZero(b.votes) - numberOrZero(a.votes));
    const items = shown.slice(0, 8).map((row) => {
      const value = withSeats.length ? formatNumber(row.seats) : formatFixedPercent(Number(row.share) || 0);
      const colour = escapeHtml(this.mainPanePartyColour(row.party, row.colour));
      return `<span class="election-pane__peek-item" style="--peek-colour:${colour}"><i></i>${this.partyLabel(row.party)} <b>${value}</b></span>`;
    });
    peek.innerHTML = items.join('') || `<span>${escapeHtml(this.activeEntry?.displayTitle || 'Election results')}</span>`;
  }

  /**
   * The size this session left the pane at (setPaneSize). @returns {import('./panel-model.mjs').PaneSize}
   * @this {ElectionManager}
   */
  readPaneSize() {
    try { return storedPaneSize(sessionStorage.getItem(PANE_SIZE_STORAGE_KEY)); } catch { return 'normal'; }
  }

  /**
   * @param {ElectionEntry} entry
   * @this {ElectionManager}
   */
  renderLoadingPanel(entry) {
    const pane = this.ensurePanel();
    const title = document.getElementById('electionPaneTitle');
    const content = document.getElementById('electionPaneContent');
    const back = document.getElementById('electionPaneBack');
    if (!pane || !title || !content) return;
    title.textContent = entry?.displayTitle || entry?.body || 'Election results';
    back?.classList.add('hidden');
    const headerRight = pane.querySelector('.election-pane__header-right');
    if (headerRight) {
      headerRight.innerHTML = '<span class="test2-election-loading-badge" aria-live="polite">Loading election</span>';
    }
    content.innerHTML = `
      <div class="election-loading test2-election-loading" role="status" aria-live="polite">
        <strong>Loading election results</strong>
        <span>Preparing the map layer, result bundle, labels, and seat circles.</span>
      </div>
    `;
    pane.classList.add('election-results-pane--open');
    document.body.classList.add('test2-election-open');
  }

  /** @this {ElectionManager} */
  removePanel() {
    const pane = document.getElementById('electionResultsPane');
    pane?.classList.remove('election-results-pane--open');
    if (pane) pane.innerHTML = '';
    document.body.classList.remove('test2-election-open', 'test2-election-collapsed', 'test2-election-maximised');
    // The party strip keys the election, so it goes with it (legend.js updatePartyStrip).
    this.app.updatePartyStrip?.(null);
    this.hideHoverCard();
  }
}
