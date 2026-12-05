/**
 * The count's transfers animation (seam E8): its payload, its notice, fitting it to the pane,
 * and running the vendored viewer's runtime.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { fetchConstituencyDetail, useElectionsApi } from './transport.mjs';
import { normalizeName, resultKeys } from './result-match.mjs';
import { planAnimationFit } from './animation-fit.mjs';
import { transfersEngine } from './transfers-engine.mjs';
import { withMethods } from './manager-this.mjs';
import { siteNumber } from '../../../core/src/format.js';
import { VIEWER_COLOURS } from '../views/colours.mjs';
import { VIEWER_MACHINES } from '../../stv-viewer/state-machines.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').ElectionEntry} ElectionEntry */
/** @typedef {import('../../app/election-manager.js').BundleResult} BundleResult */

/** @type {Promise<void> | null} */
let electionAnimationRuntimePromise = null;

function ensureElectionAnimationRuntime() {
  // The classic viewer scripts write their numbers with the site's shared formatter
  // (packages/core/src/format.js), which they cannot import.
  globalThis.civgraphFormat ??= Object.freeze({ siteNumber });
  // Their colours too: the colours registry's `viewer` palette and the parties registry's `viewer`
  // table (data/registries/), which they cannot import either.
  globalThis.civgraphViewerColours ??= VIEWER_COLOURS;
  // And their state machines (packages/map/stv-viewer/state-machines.mjs).
  globalThis.civgraphViewerMachines ??= VIEWER_MACHINES;
  if (typeof window.$?.preloadElectionData === 'function' && typeof window.animateStages === 'function') {
    return Promise.resolve();
  }
  if (!electionAnimationRuntimePromise) {
    // Each URL carries a hash of the file's bytes, injected at build time as
    // __VIEWER_ASSET_VERSIONS__ (build-test2-app.mjs). These paths are served immutable for a
    // year, so a fixed token pinned the edge to old copies: stages2.js?v=2 was still served
    // hours after a deploy changed it, and the unversioned files for weeks.
    /** @param {string} assetPath */
    const versioned = (assetPath) => `${assetPath}?v=${__VIEWER_ASSET_VERSIONS__[assetPath]}`;
    const scripts = [
      versioned('/app/js/jquery-shim.js'),
      versioned('/app/election-viewer-package/js/stages2.js'),
      versioned('/app/election-viewer-package/js/animation_preview.js'),
      versioned('/app/election-viewer-package/js/animation_preview_manager.js'),
      versioned('/app/election-viewer-package/js/election_viewer.js')
    ];
    electionAnimationRuntimePromise = scripts.reduce(
      (promise, src) => promise.then(() => loadScriptOnce(src)),
      Promise.resolve()
    );
  }
  return electionAnimationRuntimePromise;
}

/**
 * @param {string} src
 * @returns {Promise<void>}
 */
function loadScriptOnce(src) {
  const existing = [.../** @type {NodeListOf<HTMLScriptElement>} */ (document.querySelectorAll('script[data-test2-runtime-src]'))]
    .find((script) => script.dataset['test2RuntimeSrc'] === src);
  if (existing) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.dataset['test2RuntimeSrc'] = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(src));
    document.head.appendChild(script);
  });
}

export class AnimationMethods {
  /**
   * @param {BundleResult | null} [result]
   * @this {ElectionManager}
   */
  resultHasAnimation(result = null) {
    if (!result) return false;
    if (this.isForumResult(result)) return true;
    // On the lite API path the payload is absent until the constituency is opened,
    // so the two signals it would have been consulted for arrive precomputed.
    const animationRows = result.animationPayload?.Constituency?.countGroup || [];
    const rowCount = result.animationPayload ? animationRows.length : (result['animationRowCount'] || 0);
    const multiCount = result.animationPayload
      ? animationRows.some((row) => Number(row['Count_Number']) > 1)
      : Boolean(result['animationHasMultipleCounts']);
    if (result['syntheticCountGroup'] && rowCount) return true;
    if (multiCount) return true;
    if (Array.isArray(result.countNumbers) && result.countNumbers.some((count) => Number(count) > 1)) return true;
    return Boolean(result['hasCountDetail'] && (result.candidates || []).some((candidate) => (candidate.counts || []).some((count) => Number(count.count) > 1)));
  }

  /**
   * @param {BundleResult} result
   * @this {ElectionManager}
   */
  renderAnimationNotice(result) {
    if (this.resultHasAnimation(result) && (result.animationPayload || result['animationRowCount'])) {
      return `
        <div class="test2-election-animation-ready">
          <div id="test2ElectionAnimationStatus" class="election-no-data" aria-live="polite">Loading transfer animation...</div>
          <div id="electionAnimationContainer" class="election-animation-container" style="display:none;">
            <div class="ev-animation-top-row">
              <div class="ev-animation-controls">
                <i id="pause-replay" class="fa fa-pause" title="Pause / Replay"></i>
              </div>
              <div id="stageNumbers"></div>
            </div>
            <div id="quota"></div>
            <div id="animation" class="ev-animation-stage"></div>
            <div id="count_matrix"></div>
            <div id="transfers"></div>
          </div>
        </div>
      `;
    }
    return this.sharedRenderer.renderAnimationNotice(result);
  }

  /**
   * Fetch one constituency's animation payload, for the lite API path.
   *
   * animationPayload is a third of the bundle and is only needed once a constituency
   * is opened, so lite omits it. This mutates the result in place, so opening the
   * same constituency twice costs one request. On the static path the payload is
   * already present and this returns immediately.
   * @param {BundleResult | null | undefined} result
   * @param {ElectionEntry | null} [bundle]
   * @this {ElectionManager}
   */
  async ensureAnimationPayload(result, bundle = /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).activeBundle) {
    if (!result || result.animationPayload) return result?.animationPayload || null;
    if (!useElectionsApi()) return null;
    const key = bundle?.key;
    const rows = bundle?.results || [];
    let seq = rows.indexOf(result);
    if (seq < 0) {
      // currentResults() hands out copies merged with the previous election, so a selection
      // restored from a link is not the bundle's own object and indexOf missed it: the
      // request went unmade and Transfers sat on "Loading" for ever. Match it by key.
      const keys = new Set(resultKeys(result));
      seq = rows.findIndex((row) => resultKeys(row).some((rowKey) => keys.has(rowKey)));
    }
    if (!key || seq < 0) return null;
    if (/** @type {import("./election-manager.js").BundleResult} */ (rows[seq]).animationPayload && rows[seq] !== result) {
      result.animationPayload = /** @type {import("./election-manager.js").BundleResult} */ (rows[seq]).animationPayload;
      if (!Array.isArray(result.countGroup)) result.countGroup = /** @type {import("./election-manager.js").BundleResult} */ (rows[seq]).countGroup || result.animationPayload?.Constituency?.countGroup || [];
      return result.animationPayload;
    }
    // A failed request is reported and answers null (packages/map/src/election/transport.mjs).
    const detail = await fetchConstituencyDetail(key, seq);
    if (detail?.animationPayload) {
      // On the bundle's own row too, so the copy and the original never fetch it twice.
      for (const target of /** @type {Set<import("./election-manager.js").BundleResult>} */ (new Set([result, rows[seq]]))) {
        target.animationPayload = detail.animationPayload;
        if (!Array.isArray(target.countGroup)) {
          target.countGroup = detail.animationPayload?.Constituency?.countGroup || [];
        }
      }
    }
    return result.animationPayload || null;
  }

  /**
   * Fetch count detail for an opened constituency and redraw once it arrives.
   *
   * The lite API bundle leaves countGroup out of every result, and until today the detail
   * was only fetched to play the animation. The tables were drawn from what the bundle
   * had, so on the default path the party table showed nothing but its summary lines, and
   * the count and transfer views had nothing to show at all. The previous election's
   * matching result is fetched too, because every +/- column is computed against it.
   *
   * Each result is requested at most once, so a failed fetch cannot become a redraw loop.
   * @param {BundleResult | null | undefined} selectedResult
   * @this {ElectionManager}
   */
  async hydrateSelectedResult(selectedResult) {
    if (!selectedResult || !useElectionsApi()) return;
    this.countDetailRequested ||= new WeakSet();
    /** @type {Promise<unknown>[]} */
    const pending = [];
    /**
     * @param {BundleResult | null | undefined} result
     * @param {ElectionEntry | null | undefined} bundle
     */
    const request = (result, bundle) => {
      // The set was made above.
      if (!result || Array.isArray(result.countGroup) || /** @type {WeakSet<BundleResult>} */ (this.countDetailRequested).has(result)) return;
      /** @type {WeakSet<BundleResult>} */ (this.countDetailRequested).add(result);
      pending.push(this.ensureAnimationPayload(result, bundle));
    };
    request(selectedResult, this.activeBundle);
    request(this.findPreviousSelectedResult(selectedResult), this.previousBundle);
    if (!pending.length) return;
    await Promise.all(pending);
    const stillSelected = this.activeSelectedResultKey
      === normalizeName(selectedResult.matchName || selectedResult.constituency || '');
    if (stillSelected && !this.activeEntityKind) this.renderPanel(selectedResult, this.activePanelView);
  }

  /**
   * Fit the transfers animation to its pane, in width AND height (map UI review 28 Nov 2026, item 4;
   * the decision is animation-fit.mjs planAnimationFit, tested).
   *
   * stages2.js draws fixed-size rows. It was scaled, as one block, to the pane's width only, never
   * below 0.45 and never to its height, so a phone cut the right-hand columns off, a laptop's pane
   * showed five candidates of thirteen, and the names came out 11px and the figures 9px. Now a fit
   * of 0.6 or more is still a transform of the whole container (from the top-left, its unscaled space
   * taken back with negative margins), which costs nothing and does not restart the count. Below
   * that the engine lays the animation out again at the size it has, its rows, columns and fonts
   * scaled (--ev-k), compact on a phone, never below the readable minimum, and what is still taller
   * than the pane scrolls with it. The container no longer clips.
   *
   * Refitted when the pane changes size (debounced): a transform again, or a new layout that picks
   * the count up at the stage it had reached.
   * @this {ElectionManager}
   */
  fitAnimationToPane() {
    const container = document.getElementById('electionAnimationContainer');
    const stage = document.getElementById('animation');
    const content = document.getElementById('electionPaneContent');
    if (!container || !stage || !content) return;
    // A layout is drawn, measured and drawn again at most a few times: each step is closer.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const plan = planAnimationFit({ available: this.animationRoom(), natural: this.animationNaturalSize(), current: this.animationLayout });
      if (plan.mode === 'css') {
        this.scaleAnimation(plan.scale);
        break;
      }
      if (plan.mode !== 'layout' || !this.layoutAnimation(plan.layout)) break;
    }
    this.animationResizeObserver?.disconnect();
    if (typeof ResizeObserver === 'function') {
      let timer = 0;
      let last = `${content.clientWidth}x${content.clientHeight}`;
      this.animationResizeObserver = new ResizeObserver(() => {
        const size = `${content.clientWidth}x${content.clientHeight}`;
        if (size === last) return;
        last = size;
        // A drag of the splitter or a turn of the phone: once it settles.
        clearTimeout(timer);
        timer = window.setTimeout(() => {
          if (!document.getElementById('animation')) return;
          this.fitAnimationToPane();
        }, 180);
      });
      this.animationResizeObserver.observe(content);
    }
  }

  /**
   * The room the animation has: the pane's content width, and its height below the animation's top.
   * @this {ElectionManager}
   */
  animationRoom() {
    const container = document.getElementById('electionAnimationContainer');
    const content = document.getElementById('electionPaneContent');
    if (!container || !content || !content.clientWidth) return { width: 0, height: 0 };
    const contentRect = content.getBoundingClientRect();
    const style = getComputedStyle(content);
    const box = container.getBoundingClientRect();
    const cs = getComputedStyle(container);
    const chrome = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) + (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
    const width = Math.floor(contentRect.right - (parseFloat(style.paddingRight) || 0) - box.left - chrome - 4);
    const top = box.top - contentRect.top + content.scrollTop;
    const height = Math.floor(content.clientHeight - top - (parseFloat(style.paddingBottom) || 0) - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0) - 4);
    return { width: Math.max(0, width), height: Math.max(0, height) };
  }

  /**
   * The animation's size as drawn, before any transform: the stage row and the bars, not the tables under them.
   * @this {ElectionManager}
   */
  animationNaturalSize() {
    const container = document.getElementById('electionAnimationContainer');
    const stage = document.getElementById('animation');
    if (!container || !stage) return { width: 0, height: 0 };
    this.scaleAnimation(1);
    const topRow = /** @type {HTMLElement | null} */ (container.querySelector('.ev-animation-top-row'));
    const box = /** @type {{ width?: unknown } | null | undefined} */ (window.$?.(stage)?.data?.('boundingBox'));
    // The stage row counts only when it runs past its own box (a row of stage numbers too long to wrap).
    const topRowWidth = topRow && topRow.scrollWidth > topRow.clientWidth + 1 ? topRow.scrollWidth : 0;
    let right = Math.max(Number(box?.width) || 0, stage.offsetWidth || 0, topRowWidth);
    // Text runs past its bar (overflow visible): the drawn right-hand edge of every row, the names,
    // the bars with their figures and the quota's label (placed by a transform, so by its box).
    // Transfer slices in flight are left out: they last a moment.
    const left = stage.getBoundingClientRect().left;
    for (const child of /** @type {NodeListOf<HTMLElement>} */ (stage.querySelectorAll(':scope > .candidateLabel, :scope > .pctLabel, :scope > [id^="candidate"], :scope > .static-text-label, :scope > .static-info-bar, :scope > #quota-header-label'))) {
      const textRight = child.getBoundingClientRect().left - left + Math.max(child.scrollWidth, child.offsetWidth);
      right = Math.max(right, textRight);
    }
    const top = topRow ? topRow.offsetTop : stage.offsetTop;
    const height = stage.offsetTop + stage.offsetHeight - top;
    return { width: Math.ceil(right), height: Math.ceil(height) };
  }

  /**
   * A transform of the drawn animation (1: none).
   * @param {number} scale
   * @this {ElectionManager}
   */
  scaleAnimation(scale) {
    const container = document.getElementById('electionAnimationContainer');
    if (!container) return;
    container.style.transform = '';
    container.style.transformOrigin = '';
    container.style.width = '';
    container.style.maxWidth = '';
    container.style.marginRight = '';
    container.style.marginBottom = '';
    if (!(scale < 0.999)) return;
    const naturalWidth = this.animationNaturalWidthWithChrome(container);
    container.style.width = `${naturalWidth}px`;
    container.style.maxWidth = 'none';
    const naturalHeight = container.offsetHeight;
    container.style.transformOrigin = '0 0';
    container.style.transform = `scale(${scale})`;
    container.style.marginRight = `${-naturalWidth * (1 - scale)}px`;
    container.style.marginBottom = `${-naturalHeight * (1 - scale)}px`;
  }

  /**
   * @param {HTMLElement} container the natural width with the container's own padding and border
   * @this {ElectionManager}
   */
  animationNaturalWidthWithChrome(container) {
    const cs = getComputedStyle(container);
    const chrome = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) + (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
    const stage = document.getElementById('animation');
    const topRow = /** @type {HTMLElement | null} */ (container.querySelector('.ev-animation-top-row'));
    const natural = this.animationNaturalSize();
    return Math.ceil(Math.max(natural.width, stage?.offsetWidth || 0, topRow?.scrollWidth || 0) + chrome);
  }

  /**
   * Draw the animation again at a layout (animation-fit.mjs), at the stage the count had reached.
   * @param {import('./animation-fit.mjs').AnimationLayout} layout
   * @returns {boolean} whether it was drawn
   * @this {ElectionManager}
   */
  layoutAnimation(layout) {
    const result = this.animationResult;
    const container = document.getElementById('electionAnimationContainer');
    if (!result?.animationPayload || !container || typeof window.animateStages !== 'function' || typeof window.$?.preloadElectionData !== 'function') return false;
    const marked = [...document.querySelectorAll('#stageNumbers .stageNumber.active, #stageNumbers .stageNumber.completed')];
    const stageReached = Math.max(1, ...marked.map((el) => Number(el.id.replace('stageNumber-', '')) || 1));
    this.scaleAnimation(1);
    this.resetAnimationStage();
    const width = this.animationRoom().width;
    this.animationLayout = { ...layout, width };
    container.style.setProperty('--ev-k', String(layout.scale));
    container.classList.toggle('ev-fit', layout.fitted);
    container.classList.toggle('ev-compact', layout.compact);
    try {
      window.$.preloadElectionData(result.animationPayload);
      window.animateStages({
        date: this.activeBundle?.date,
        electedBody: this.activeBundle?.body,
        constituency: result.constituency,
        maxWidth: width,
        scale: layout.scale,
        fit: layout.fitted,
        compact: layout.compact
      });
    } catch (error) {
      console.error('[test2 elections] Animation layout failed', error);
      return false;
    } finally {
      window.$?.clearPreloadedData?.();
    }
    if (stageReached > 1) /** @type {HTMLElement | null} */ (document.getElementById(`stageNumber-${stageReached}`))?.click();
    return true;
  }

  /**
   * Clear the size the engine wrote on its stage last time: it measures its own scroll width to
   * size the stage, so an old width would be measured as the new one.
   * @this {ElectionManager}
   */
  resetAnimationStage() {
    const stage = document.getElementById('animation');
    if (!stage) return;
    stage.style.width = '';
    stage.style.height = '';
    stage.style.paddingRight = '';
  }

  /**
   * @param {BundleResult} result
   * @this {ElectionManager}
   */
  async runAnimation(result) {
    // The SVG transfers view, behind its switch (?transfers=svg; renderer/config.js).
    if (transfersEngine() === 'svg') return withMethods(this).runSvgTransfers(result);
    const container = document.getElementById('electionAnimationContainer');
    const status = document.getElementById('test2ElectionAnimationStatus');
    if (!container) return;
    // On the lite path the payload has not been fetched yet; do it now.
    await this.ensureAnimationPayload(result);
    if (!result?.animationPayload) {
      // Say so rather than leave "Loading transfer animation..." up for ever.
      if (status) status.textContent = 'The transfer animation could not be loaded. Reopen the constituency to try again.';
      return;
    }
    try {
      await ensureElectionAnimationRuntime();
    } catch (error) {
      if (status) status.textContent = `The election animation engine could not load: ${/** @type {Error} */ (error).message}`;
      return;
    }
    if (typeof window.$?.preloadElectionData !== 'function' || typeof window.animateStages !== 'function') {
      if (status) status.textContent = 'The election animation engine is not available on this route.';
      return;
    }
    container.style.display = 'block';
    if (status) status.textContent = '';
    this.animationResult = result;
    // The engine's own layout first, at the pane's width (no floor: a phone is narrower than 320px
    // of room); fitAnimationToPane then transforms it or lays it out again.
    this.animationLayout = { scale: 1, compact: false, fitted: false };
    this.resetAnimationStage();
    container.style.removeProperty('--ev-k');
    container.classList.remove('ev-fit', 'ev-compact');
    try {
      window.$.preloadElectionData(result.animationPayload);
      window.animateStages({
        date: this.activeBundle?.date,
        electedBody: this.activeBundle?.body,
        constituency: result.constituency,
        maxWidth: Math.max(160, this.animationRoom().width)
      });
    } catch (error) {
      console.error('[test2 elections] Animation failed', error);
      if (status) status.textContent = `Animation failed: ${/** @type {Error} */ (error).message}`;
      return;
    } finally {
      window.$?.clearPreloadedData?.();
    }
    this.fitAnimationToPane();
  }
}
