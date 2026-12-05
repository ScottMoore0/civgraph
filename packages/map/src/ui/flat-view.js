/**
 * The flat catalogue view around its render: scheduling, the phone's deferred list, delegated clicks, the
 * contents box and its targets, the view toggle, the placeholder toggles and the section header tracking.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import { writeStored } from '../storage-keys.mjs';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller.js').UIControllerFields} UIControllerFields */
/** @typedef {import('../ui-controller-types.d.ts').HtmlRoot} HtmlRoot */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('../ui-controller-types.d.ts').ViewButton} ViewButton */
/** @typedef {import('../ui-controller-types.d.ts').HtmlElementRoot} HtmlElementRoot */
/** @typedef {import('../ui-controller-types.d.ts').MapListOptions} MapListOptions */

export class FlatViewMethods {
    /** @param {() => void} callback @param {number} [timeout] @returns {number} @this {UIControllerThis} */
    scheduleIdleWork(callback, timeout = 120) {
        if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
            return window.requestIdleCallback(callback, { timeout });
        }
        // A browser without requestIdleCallback (Safari before 2024): the lib types every window as having it.
        return /** @type {Window} */ (window).setTimeout(callback, 0);
    }

    /** @param {number} index @param {number} [batchSize] @this {UIControllerThis} */
    async yieldForCatalogueRender(index, batchSize = 8) {
        if (!this.isMobile && index % (batchSize * 2) !== batchSize * 2 - 1) return;
        if (index % batchSize !== batchSize - 1) return;
        await new Promise((/** @type {(value?: unknown) => void} */ resolve) => this.scheduleIdleWork(resolve, 80));
    }

    /** @param {MapListOptions} [options] @param {{ defer?: boolean }} [when] @this {UIControllerThis} */
    requestFlatViewRender(options = {}, { defer = false } = {}) {
        if (this.shouldDeferMobileCatalogueRender()) {
            this.renderDeferredMobileCatalogueShell();
            return Promise.resolve(false);
        }
        /** @type {UIControllerFields['_pendingFlatRenderOptions']} */ this._pendingFlatRenderOptions = options || {};
        const renderPromise = new Promise((resolve) => {
            this._flatRenderResolvers.push(resolve);
        });
        /** @param {unknown} value */
        const resolveRender = (value) => {
            const resolvers = this._flatRenderResolvers.splice(0);
            resolvers.forEach(resolve => resolve(value));
        };
        const run = () => {
            /** @type {UIControllerFields['_flatRenderScheduled']} */ this._flatRenderScheduled = false;
            const latestOptions = this._pendingFlatRenderOptions || {};
            this.renderFlatView(latestOptions).then(() => {
                this.restoreExpandedVariants();
                resolveRender(true);
            }).catch(error => {
                resolveRender(false);
                console.error('[UIController] Failed to render flat catalogue view', error);
            });
        };
        if (!defer) {
            run();
            return renderPromise;
        }
        if (this._flatRenderScheduled) return renderPromise;
        /** @type {UIControllerFields['_flatRenderScheduled']} */ this._flatRenderScheduled = true;
        this.scheduleIdleWork(run, 350);
        return renderPromise;
    }

    /** @this {UIControllerThis} */
    shouldDeferMobileCatalogueRender() {
        if (!this.isMobile) return false;
        if (this.currentStateId === 'info-full') return false;
        if (this.catalogueView !== 'list') return false;
        if (this._catalogueBookView) return false;
        return true;
    }

    /** @this {UIControllerThis} */
    renderDeferredMobileCatalogueShell() {
        const flatView = document.getElementById('catalogueFlatView');
        if (!flatView) return;
        this.mobileCatalogue.to('deferred');
        /** @type {UIControllerFields['_flatRenderToken']} */ this._flatRenderToken = Symbol('mobile-catalogue-deferred');
        flatView.innerHTML = '';
        flatView.dataset['rendered'] = 'deferred';
        flatView.dataset['mobileDeferred'] = 'true';
    }

    /** @this {UIControllerThis} */
    ensureMobileCatalogueReady() {
        if (!this.isMobile) return;
        if (this.currentStateId !== 'info-full') return;
        const flatView = document.getElementById('catalogueFlatView');
        if (!flatView) return;
        if (flatView.dataset['rendered'] === 'true') return;
        this.mobileCatalogue.to('released');
        delete flatView.dataset['mobileDeferred'];
        this.requestFlatViewRender(this._lastMapListOptions || {}, { defer: true });
    }

    /** @param {MapListOptions} [options] @this {UIControllerThis} */
    shouldUseBoundedMobileCatalogue(options = {}) {
        if (!this.isMobile) return false;
        if (this._mobileCatalogueExpanded) return false;
        if (options.fullCatalogue) return false;
        if (this._catalogueBookView) return false;
        return true;
    }

    /** @this {UIControllerThis} */
    renderMobileCatalogueExpandControl() {
        if (!this.isMobile || this._mobileCatalogueExpanded) return '';
        return `<div class="catalogue-flat__mobile-more"><button type="button" class="btn btn--sm btn--outline" data-mobile-catalogue-full="1">Show more</button></div>`;
    }

    /** @param {HtmlElementRoot} container @this {UIControllerThis} */
    bindFlatViewDelegates(container) {
        if (!container || container.dataset['flatDelegatesBound'] === 'true') return;
        container.dataset['flatDelegatesBound'] = 'true';
        container.addEventListener('click', (event) => this.handleFlatViewDelegatedClick(event), { signal: this.lifecycle.signal });
        container.addEventListener('mouseenter', (event) => this.handleFlatThumbnailMouseEnter(event), { capture: true, signal: this.lifecycle.signal });
        container.addEventListener('mouseleave', (event) => this.handleFlatThumbnailMouseLeave(event), { capture: true, signal: this.lifecycle.signal });
    }

    /** @param {MouseEvent} event @this {UIControllerThis} */
    async handleFlatViewDelegatedClick(event) {
        // A click in the pane lands on an element of its markup.
        const target = /** @type {ViewElement} */ (event.target);
        const searchAction = target.closest?.('[data-catalogue-search-action]');
        if (searchAction) {
            event.preventDefault();
            // Every [data-catalogue-search-action] of the pane is a button.
            await this.handleCatalogueSearchAction(/** @type {ViewButton} */ (searchAction));
            return;
        }

        const mobileExpand = target.closest?.('[data-mobile-catalogue-full]');
        if (mobileExpand) {
            event.preventDefault();
            /** @type {UIControllerFields['_mobileCatalogueExpanded']} */ this._mobileCatalogueExpanded = true;
            this.requestFlatViewRender({ ...(this._lastMapListOptions || {}), fullCatalogue: true }, { defer: true });
            return;
        }

        const bookView = target.closest?.('[data-book-view]');
        if (bookView) {
            event.preventDefault();
            this.openCatalogueBookViewer(/** @type {string} */ (bookView.dataset['bookView']), bookView.dataset['bookFormat'] || 'pdf');
            return;
        }

        const tabLink = target.closest?.('.catalogue-flat__toc-toplink--tab[data-tab-target]');
        if (tabLink) {
            event.preventDefault();
            this.showTab(/** @type {string} */ (tabLink.dataset['tabTarget']));
            // T3-09 (#116): Tables switches PANE rather than scrolling to a flat-section
            // anchor, so it never touched the hash -- leaving whatever the previous
            // toplink set. Measured: click Books then Tables and the URL still reads
            // #flat-section-books while the Tables pane is showing, so copying the link
            // sends someone to the wrong place. Drop the stale anchor.
            if (location.hash.startsWith('#flat-section-')) {
                history.replaceState(null, '', location.pathname + location.search);
            }
            this._markActiveToplink(tabLink);
            this.updateCatalogueNavButtons();
            return;
        }

        const tocLink = target.closest?.('.catalogue-flat__toc-link, .catalogue-flat__toc-toplink, .catalogue-flat__toc-subheading-link, .catalogue-flat__toc-decade-btn, .catalogue-flat__toc-map-btn');
        if (tocLink) {
            await this.handleFlatTocClick(event, tocLink);
            return;
        }

        const byElectionToggle = target.closest?.('.flat-election-by-toggle');
        if (byElectionToggle) {
            event.preventDefault();
            const cardId = byElectionToggle.dataset['electionCardId'] || byElectionToggle.closest('.c1-card, .class-card, .map-card')?.dataset?.['c1Id'];
            if (!cardId) return;
            if (this._showByElectionCards.has(cardId)) this._showByElectionCards.delete(cardId);
            else this._showByElectionCards.add(cardId);
            await this.requestFlatViewRender({ ...(this._lastMapListOptions || {}) }, { defer: this.isMobile });
            const anchor = document.getElementById(`flat-card-${cardId}`);
            if (anchor) this.scrollCatalogueTargetIntoView(anchor, { focus: false });
            return;
        }

        const placeholderToggle = target.closest?.('.class-card__placeholder-toggle');
        if (placeholderToggle) {
            event.preventDefault();
            const card = placeholderToggle.closest('.c1-card, .class-card, .map-card');
            if (!card) return;
            const showing = placeholderToggle.dataset['showing'] === 'true';
            const key = this._getCardPlaceholderKey(card);
            if (!showing && key) this._showPlaceholdersCards.add(key);
            else if (key) this._showPlaceholdersCards.delete(key);
            this._applyPlaceholderToggle(card, !showing);
            return;
        }

        const electionTarget = target.closest?.('.flat-election-link, .election-load-btn, .flat-election-entry');
        if (electionTarget) {
            await this.handleFlatElectionClick(event, electionTarget);
        }
    }

    /** @this {UIControllerThis} */
    getCataloguePaneScroller() {
        return /** @type {HtmlRoot} */ (document).querySelector('.pane__content[data-tab-content="catalogue"]')
            || document.getElementById('catalogueListView')
            || /** @type {HtmlRoot} */ (document).querySelector('.pane--info');
    }

    /** @param {number} [count] @this {UIControllerThis} */
    async waitForCatalogueFrame(count = 1) {
        for (let i = 0; i < count; i += 1) {
            await new Promise(resolve => requestAnimationFrame(resolve));
        }
    }

    /** @param {string} targetId @param {string | null} [sectionKey] @this {UIControllerThis} */
    async ensureCatalogueTargetRendered(targetId, sectionKey = null) {
        const findTarget = () => document.getElementById(targetId);
        let targetEl = findTarget();
        const targetMissing = !targetEl;
        const targetDeferred = targetEl?.dataset?.['catalogueDeferredTarget'] === '1';
        if (!targetMissing && !targetDeferred) return targetEl;

        if (this.singleSectionFlatCatalogue) {
            const requestedSectionKey = sectionKey || this._flatTargetToSection?.get?.(targetId) || null;
            if (!requestedSectionKey) return targetEl || null;
            /** @type {UIControllerFields['_flatActiveSectionKey']} */ this._flatActiveSectionKey = requestedSectionKey;
            await this.requestFlatViewRender({
                ...(this._lastMapListOptions || {}),
                flatSectionKey: requestedSectionKey
            }, { defer: this.isMobile });
            for (let attempt = 0; attempt < 12; attempt += 1) {
                await this.waitForCatalogueFrame(1);
                targetEl = findTarget();
                if (targetEl && targetEl.dataset?.['catalogueDeferredTarget'] !== '1') return targetEl;
            }
            return findTarget();
        }

        const shouldHydrate = this.isMobile || targetDeferred || targetMissing;
        if (!shouldHydrate) return targetEl || null;

        /** @type {UIControllerFields['_mobileCatalogueExpanded']} */ this._mobileCatalogueExpanded = true;
        await this.requestFlatViewRender({ ...(this._lastMapListOptions || {}), fullCatalogue: true }, { defer: this.isMobile });
        await this.waitForCatalogueFrame(2);
        return findTarget();
    }

    /** @param {HTMLElement | null} targetEl @param {{ focus?: boolean }} [options] @this {UIControllerThis} */
    scrollCatalogueTargetIntoView(targetEl, { focus = true } = {}) {
        const pane = this.getCataloguePaneScroller();
        if (!targetEl || !pane) return false;
        const paneRect = pane.getBoundingClientRect();
        const targetRect = targetEl.getBoundingClientRect();
        const stickyHeight = this._catalogueStickyHeight(pane);
        const offset = Math.max(12, stickyHeight + 10);
        const nextTop = pane.scrollTop + targetRect.top - paneRect.top - offset;
        const reduceMotion = typeof window !== 'undefined'
            && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
        pane.scrollTo({
            top: Math.max(0, nextTop),
            behavior: (this.isMobile || reduceMotion) ? 'auto' : 'smooth'
        });
        if (focus) {
            targetEl.setAttribute('tabindex', '-1');
            targetEl.focus?.({ preventScroll: true });
        }
        return true;
    }

    /** @param {HTMLElement | null} targetEl @this {UIControllerThis} */
    isCatalogueTargetVisible(targetEl) {
        const pane = this.getCataloguePaneScroller();
        if (!targetEl || !pane) return false;
        const paneRect = pane.getBoundingClientRect();
        const targetRect = targetEl.getBoundingClientRect();
        const stickyHeight = this._catalogueStickyHeight(pane);
        return targetRect.top >= paneRect.top + stickyHeight
            && targetRect.top <= paneRect.bottom - 12;
    }

    /**
     * Mark which of the four catalogue toplinks is current.
     *
     * T3-09 (#49): none of Elections / Maps / Books / Tables carried ANY state, so
     * nothing told a user -- or a screen reader -- which section they were looking at.
     * The only aria-selected in the pane belonged to the hidden legacy tab bar, which is
     * why the finding read as "leaves aria-selected on Tables".
     *
     * `aria-current` rather than `aria-selected`: three of the four are links to
     * anchors, not tabs in a tablist, and aria-selected on a link is invalid.
     */
    /**
     * The section bar is position: sticky under the title-and-search shell, which is sticky
     * too and whose height depends on how the title wraps. The shell's measured height is
     * published as a custom property on the scroller so the bar's `top` can follow it.
     */
    /** Height of everything pinned to the top of the catalogue scroller: the shell plus the section bar. */
    /** @param {HtmlElementRoot} pane @this {UIControllerThis} */
    _catalogueStickyHeight(pane) {
        const shell = pane?.querySelector?.('.catalogue-sticky-shell');
        const sections = pane?.querySelector?.('.catalogue-flat__sections');
        const shellHeight = shell?.getBoundingClientRect?.().height || 0;
        const sectionsHeight = sections && getComputedStyle(sections).position === 'sticky'
            ? (sections.getBoundingClientRect().height || 0) + 8
            : 0;
        return shellHeight + sectionsHeight;
    }

    /** @this {UIControllerThis} */
    _syncCatalogueShellHeight() {
        const pane = this.getCataloguePaneScroller?.();
        const shell = pane?.querySelector?.('.catalogue-sticky-shell');
        if (!pane || !shell) return;
        const apply = () => {
            const height = Math.round(shell.getBoundingClientRect().height);
            if (height > 0) pane.style.setProperty('--catalogue-sticky-shell-height', `${height}px`);
        };
        apply();
        if (!this._catalogueShellResizeObserver && typeof ResizeObserver === 'function') {
            this._catalogueShellResizeObserver = new ResizeObserver(apply);
            this._catalogueShellResizeObserver.observe(shell);
        }
    }

    /** @param {HTMLElement} activeEl @this {UIControllerThis} */
    _markActiveToplink(activeEl) {
        this._activeSectionTab = activeEl?.dataset?.['catalogueTarget'] || activeEl?.dataset?.['tabTarget'] || this._activeSectionTab;
        const links = /** @type {HtmlRoot} */ (document).querySelectorAll('.catalogue-flat__toc-toplink');
        links.forEach((el) => {
            if (el === activeEl) el.setAttribute('aria-current', 'true');
            else el.removeAttribute('aria-current');
        });
    }

    /** @param {MouseEvent} event @param {ViewElement} link @this {UIControllerThis} */
    async handleFlatTocClick(event, link) {
        event.preventDefault();
        if (link.classList.contains('catalogue-flat__toc-toplink')) this._markActiveToplink(link);
        const targetId = link.dataset['catalogueTarget'] || (link.getAttribute('href') || '').replace(/^#/, '');
        if (!targetId) return;
        const sectionKey = link.dataset['catalogueSection'] || this._flatTargetToSection?.get?.(targetId) || null;
        let targetEl = await this.ensureCatalogueTargetRendered(targetId, sectionKey);
        if (!targetEl) return;
        const href = link.getAttribute('href') || '';
        if (href.startsWith('#') && window.location.hash !== href) {
            history.pushState(null, '', href);
        }
        for (let attempt = 0; attempt < 4; attempt += 1) {
            this.scrollCatalogueTargetIntoView(targetEl, { focus: attempt === 0 });
            await this.waitForCatalogueFrame(attempt === 0 ? 2 : 1);
            targetEl = document.getElementById(targetId);
            if (this.isCatalogueTargetVisible(targetEl)) break;
        }
        this._keepCatalogueTargetInView(targetId);
    }

    /**
     * On a phone the section is drawn in steps (requestFlatViewRender with defer), and a later
     * step redraws the list with the cards ABOVE the target in it: the scroll the click made was
     * left thousands of pixels short, with the decade asked for nowhere on screen (measured
     * 11 Nov 2026: the 1990s card 4,224px below the pane after the 1990s button, every time a
     * phone-sized pane was busy; app.spec "mobile catalogue renders TOC first"). The browser's
     * scroll anchoring cannot hold it, because the redraw replaces the nodes it anchors to. So
     * for a short while after the click, a redraw that moves the target out of view scrolls
     * back to it, until the reader scrolls, taps or types themselves.
     */
    /** @param {string} targetId @param {{ forMs?: number }} [options] @this {UIControllerThis} */
    _keepCatalogueTargetInView(targetId, { forMs = 3000 } = {}) {
        this._catalogueTargetKeeper?.();
        const pane = this.getCataloguePaneScroller();
        const view = document.getElementById('catalogueFlatView');
        if (!pane || !view || typeof ResizeObserver !== 'function') return;
        const observer = new ResizeObserver(() => {
            const targetEl = document.getElementById(targetId);
            if (targetEl && !this.isCatalogueTargetVisible(targetEl)) this.scrollCatalogueTargetIntoView(targetEl, { focus: false });
        });
        const READER = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
        const stop = () => {
            observer.disconnect();
            clearTimeout(timer);
            READER.forEach((type) => pane.removeEventListener(type, stop, true));
            if (this._catalogueTargetKeeper === stop) this._catalogueTargetKeeper = null;
        };
        const timer = setTimeout(stop, forMs);
        READER.forEach((type) => pane.addEventListener(type, stop, { capture: true, passive: true }));
        observer.observe(view);
        this._catalogueTargetKeeper = stop;
    }

    /** @param {MouseEvent} event @param {ViewElement} source @this {UIControllerThis} */
    async handleFlatElectionClick(event, source) {
        const host = source.closest('.flat-election-entry') || source;
        if (host?.dataset?.['electionPlaceholder'] === '1') {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        if (source.classList.contains('flat-election-entry') &&
            /** @type {Element} */ (event.target).closest('.flat-election-link, .election-load-btn')) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        const container = /** @type {HtmlRoot} */ (document.getElementById('catalogueFlatView') || document);
        const body = source.dataset['electionBody'] || source.closest('.flat-election-entry')?.dataset['electionBody'];
        const date = source.dataset['electionDate'] || source.closest('.flat-election-entry')?.dataset['electionDate'];
        if (!body || !date) return;
        const matchingRows = [...container.querySelectorAll('.flat-election-entry')]
            .filter(row => row.dataset['electionBody'] === body && row.dataset['electionDate'] === date);
        // Each .election-load-btn is a button.
        const matchingButtons = [.../** @type {NodeListOf<ViewButton>} */ (container.querySelectorAll('.election-load-btn'))]
            .filter(button => button.dataset['electionBody'] === body && button.dataset['electionDate'] === date);
        if (matchingRows.some(row => row.classList.contains('flat-election-entry--loading'))) return;
        const isLoadBtn = source.classList.contains('election-load-btn');
        if (isLoadBtn && this.onCheckElectionLoaded?.(body, date)) {
            this.onUnloadElection?.();
            return;
        }
        const scroller = this.getCataloguePaneScroller();
        const previousScrollTop = scroller?.scrollTop ?? null;
        matchingRows.forEach(row => {
            row.classList.add('flat-election-entry--loading');
            row.setAttribute('aria-busy', 'true');
        });
        matchingButtons.forEach(button => {
            button.disabled = true;
            button.setAttribute('aria-busy', 'true');
            button.dataset['previousTitle'] = button.getAttribute('title') || '';
            button.setAttribute('title', 'Loading');
        });
        try {
            await this.onLoadElection?.(body, date);
        } finally {
            if (scroller && previousScrollTop !== null) {
                requestAnimationFrame(() => {
                    scroller.scrollTop = previousScrollTop;
                });
            }
            matchingRows.forEach(row => {
                row.classList.remove('flat-election-entry--loading');
                row.removeAttribute('aria-busy');
            });
            matchingButtons.forEach(button => {
                button.disabled = false;
                button.removeAttribute('aria-busy');
                if (button.dataset['previousTitle'] !== undefined) {
                    button.setAttribute('title', button.dataset['previousTitle']);
                    delete button.dataset['previousTitle'];
                }
            });
        }
    }

    /** @param {MapListOptions} [options] @this {UIControllerThis} */
    syncMapCatalogueState(options = {}) {
        /** @type {UIControllerFields['_lastMapListOptions']} */ this._lastMapListOptions = { ...(this._lastMapListOptions || {}), ...(options || {}) };
        if (this._catalogueNext) {
            this._catalogueNext.syncState();
            return;
        }
        /** @type {HtmlRoot} */
        const root = document.getElementById('catalogueFlatView') || document;
        const visibleIds = new Set(options.visibleIds || this._lastMapListOptions.visibleIds || []);

        /** @param {string} mapId @param {boolean} loaded */
        const isVisible = (mapId, loaded) => {
            if (typeof this.onCheckMapVisible === 'function') {
                try { return !!this.onCheckMapVisible(mapId); } catch (err) {}
            }
            return loaded && visibleIds.has(mapId);
        };

        /** @type {NodeListOf<ViewElement>} */ (root.querySelectorAll('[data-map-id]')).forEach((el) => {
            const mapId = el.dataset['mapId'];
            if (!mapId) return;
            const loaded = this.isMapLoadedState(mapId, this._lastMapListOptions);

            el.classList.toggle('class-member--loaded', loaded && el.classList.contains('class-member'));
            el.classList.toggle('c1-grid-entry--loaded', loaded && el.classList.contains('c1-grid-entry'));
            el.classList.toggle('variant-item--loaded', loaded && el.classList.contains('variant-item'));
            el.classList.toggle('map-card--active', loaded && el.classList.contains('map-card'));
            if (el.classList.contains('catalogue-detail')) {
                el.classList.toggle('catalogue-detail--loaded', loaded);
            }
        });

        // The load and visibility toggles are buttons.
        /** @type {NodeListOf<ViewButton>} */ (root.querySelectorAll('.load-btn[data-map-id], .c1-load-btn[data-map-id]')).forEach((btn) => {
            const mapId = /** @type {string} */ (btn.dataset['mapId']);
            const loaded = this.isMapLoadedState(mapId, this._lastMapListOptions);
            // This runs part way through a load -- onMapLoad calls syncCatalogueMapState()
            // before it returns -- so without the pending check it would repaint the
            // spinner back to '+' or 'X' while the work was still going on.
            const busy = this.isLoadTogglePending(mapId);
            btn.innerHTML = this.getLoadButtonIcon(loaded, busy);
            btn.classList.toggle('load-btn--busy', busy);
            btn.disabled = busy;
            if (busy) btn.setAttribute('aria-busy', 'true');
            else btn.removeAttribute('aria-busy');
            btn.title = busy ? (loaded ? 'Unloading...' : 'Loading...') : (loaded ? 'Unload' : 'Load');
        });

        /** @type {NodeListOf<ViewButton>} */ (root.querySelectorAll('.visibility-btn[data-map-id]')).forEach((btn) => {
            const mapId = /** @type {string} */ (btn.dataset['mapId']);
            const loaded = this.isMapLoadedState(mapId, this._lastMapListOptions);
            const visible = isVisible(mapId, loaded);
            btn.innerHTML = this.getVisibilityButtonIcon(visible);
            btn.title = visible ? 'Hide' : 'Show';
            btn.disabled = !loaded;
        });
    }

    // ============================================
    // Flat Catalogue View
    // ============================================

    /** @this {UIControllerThis} */
    setupCatalogueViewToggle() {
        const toggleContainer = document.getElementById('catalogueViewToggle');
        if (!toggleContainer) return;

        /** @type {NodeListOf<ViewElement>} */ (toggleContainer.querySelectorAll('.catalogue-view-toggle__btn')).forEach(btn => {
            btn.addEventListener('click', () => {
                const view = btn.dataset['view'];
                this.setCatalogueViewMode(view);
            });
        });

        // Grouped view remains in code but is hidden/inaccessible in UI.
        toggleContainer.classList.add('hidden');
        this.setCatalogueViewMode('flat');
    }

    /** @param {string | undefined} _mode the mode asked for: the catalogue is always flat @this {UIControllerThis} */
    setCatalogueViewMode(_mode) {
        const flatView = document.getElementById('catalogueFlatView');
        const toggleContainer = document.getElementById('catalogueViewToggle');
        const categoryPillsContainer = /** @type {HtmlRoot} */ (document).querySelector('.category-pills-container');
        const providerPillsContainer = /** @type {HtmlRoot} */ (document).querySelector('.provider-pills-container');
        if (!flatView || !toggleContainer) return;

        const forcedMode = 'flat';
        const isFlat = true;

        // Update toggle buttons
        /** @type {NodeListOf<ViewElement>} */ (toggleContainer.querySelectorAll('.catalogue-view-toggle__btn')).forEach(btn => {
            btn.classList.toggle('catalogue-view-toggle__btn--active', btn.dataset['view'] === forcedMode);
        });

        // Flat-only catalogue view.
        if (isFlat) {
            flatView.classList.remove('hidden');
            if (!flatView.dataset['rendered']) {
                if (this.shouldDeferMobileCatalogueRender()) {
                    this.renderDeferredMobileCatalogueShell();
                } else {
                    this.requestFlatViewRender(this._lastMapListOptions || {}, { defer: this.isMobile });
                }
            }
        }

        // Flat mode: hide top category/provider filters as requested.
        if (categoryPillsContainer) {
            categoryPillsContainer.classList.toggle('hidden', isFlat);
        }
        if (providerPillsContainer) {
            providerPillsContainer.classList.toggle('hidden', isFlat);
        }

        writeStored('catalogue-view', forcedMode);
        this._catalogueViewMode = forcedMode;
        this.updateCatalogueHomeButton();
    }

    /** Derive a stable key for a card's "Show to be added" toggle state. */
    /** @param {HtmlElementRoot} cardEl @this {UIControllerThis} */
    _getCardPlaceholderKey(cardEl) {
        if (!cardEl) return null;
        const ds = cardEl.dataset || {};
        if (ds['c1Id']) return `c1:${ds['c1Id']}`;
        if (ds['classId']) return `class:${ds['classId']}`;
        if (ds['groupId']) return `group:${ds['groupId']}`;
        return null;
    }

    /** Apply the toggle's visual state to a card and its button. */
    /** @param {HtmlElementRoot} cardEl @param {boolean} showing @this {UIControllerThis} */
    _applyPlaceholderToggle(cardEl, showing) {
        if (!cardEl) return;
        cardEl.classList.toggle('class-card--show-placeholders', !!showing);
        const toggle = cardEl.querySelector('.class-card__placeholder-toggle');
        if (!toggle) return;
        toggle.dataset['showing'] = showing ? 'true' : 'false';
        const label = toggle.querySelector('.class-card__placeholder-toggle-label');
        if (label) {
            const count = /** @type {string} */ (label.textContent).match(/\d+/)?.[0] || '';
            label.textContent = showing ? `Hide ${count} to be added` : `Show ${count} to be added`;
        }
    }

    /** Reapply persisted "Show to be added" state to every card in root. */
    /** @param {HtmlElementRoot} rootEl @this {UIControllerThis} */
    _restorePlaceholderToggles(rootEl) {
        if (!rootEl || !this._showPlaceholdersCards?.size) return;
        /** @type {NodeListOf<ViewElement>} */ (rootEl.querySelectorAll('.c1-card, .map-card--class, .conjoined-class-group')).forEach((card) => {
            const key = this._getCardPlaceholderKey(card);
            if (key && this._showPlaceholdersCards.has(key)) {
                this._applyPlaceholderToggle(card, true);
            }
        });
    }

    /** Mark flat view as stale so it re-renders on next toggle @this {UIControllerThis} */
    invalidateFlatView({ render = true } = {}) {
        const flatView = document.getElementById('catalogueFlatView');
        if (flatView) {
            delete flatView.dataset['rendered'];
            // If currently showing flat view, re-render immediately
            if (render && this._catalogueViewMode === 'flat') {
                this.requestFlatViewRender(this._lastMapListOptions || {}, { defer: this.isMobile });
            }
        }
    }

    /**
     * Initialize scroll tracking for section headers in explicit grids.
     * Section headers stick below column headers but should scroll away
     * when their section's content has scrolled past.
     */
    /** @param {HtmlElementRoot} card @this {UIControllerThis} */
    initSectionHeaderScrollTracking(card) {
        const grids = card.querySelectorAll('.c1-explicit-grid');
        if (grids.length === 0) return;

        grids.forEach(grid => {
            // Find the scrollable container - must be the pane content, not the card
            // Priority: .pane-tab-content > .pane__content > .sidebar__content
            const scrollContainer = grid.closest('.pane-tab-content') ||
                grid.closest('.pane__content') ||
                /** @type {HtmlRoot} */ (document).querySelector('.pane-tab-content') ||
                /** @type {HtmlRoot} */ (document).querySelector('.pane__content') ||
                grid.closest('.sidebar__content');
            if (!scrollContainer) return;

            const sectionHeaders = grid.querySelectorAll('.c1-grid-section-header');
            if (sectionHeaders.length === 0) return;

            // Build section info: for each header, find the last row of its section
            // Group headers by column first to correctly calculate section boundaries
            /** @type {Map<number, Element[]>} */
            const headersByColumn = new Map();
            sectionHeaders.forEach(header => {
                const style = header.getAttribute('style') || '';
                const colMatch = style.match(/grid-column:\s*(\d+)/);
                const col = colMatch ? parseInt(/** @type {string} */ (colMatch[1])) : 1;
                if (!headersByColumn.has(col)) {
                    headersByColumn.set(col, []);
                }
                /** @type {Element[]} */ (headersByColumn.get(col)).push(header);
            });

            // Sort headers within each column by row number
            headersByColumn.forEach((headers) => {
                headers.sort((a, b) => {
                    const aStyle = a.getAttribute('style') || '';
                    const bStyle = b.getAttribute('style') || '';
                    const aRow = parseInt(aStyle.match(/grid-row:\s*(\d+)/)?.[1] || '0');
                    const bRow = parseInt(bStyle.match(/grid-row:\s*(\d+)/)?.[1] || '0');
                    return aRow - bRow;
                });
            });

            /** @type {Array<{ header: Element, startRow: number, endRow: number, col: number, lastItem?: Element | null }>} */
            const sectionInfo = [];
            sectionHeaders.forEach(header => {
                const style = header.getAttribute('style') || '';
                const rowMatch = style.match(/grid-row:\s*(\d+)/);
                const startRow = rowMatch ? parseInt(/** @type {string} */ (rowMatch[1])) : 1;
                const colMatch = style.match(/grid-column:\s*(\d+)/);
                const col = colMatch ? parseInt(/** @type {string} */ (colMatch[1])) : 1;

                // Find the next section header in THE SAME COLUMN
                const headersInCol = headersByColumn.get(col) || [];
                const headerIdx = headersInCol.indexOf(header);

                let endRow;
                if (headerIdx >= 0 && headerIdx < headersInCol.length - 1) {
                    // Next header in same column determines end
                    const nextHeader = /** @type {Element} */ (headersInCol[headerIdx + 1]);
                    const nextStyle = nextHeader.getAttribute('style') || '';
                    const nextMatch = nextStyle.match(/grid-row:\s*(\d+)/);
                    endRow = nextMatch ? parseInt(/** @type {string} */ (nextMatch[1])) : startRow;
                } else {
                    // Last section in column - find max row from all items in this column
                    const cells = grid.querySelectorAll('.c1-grid-cell, .c1-grid-annotation');
                    let maxRow = startRow;
                    cells.forEach(cell => {
                        const cellStyle = cell.getAttribute('style') || '';
                        const cellColMatch = cellStyle.match(/grid-column:\s*(\d+)/);
                        const cellCol = cellColMatch ? parseInt(/** @type {string} */ (cellColMatch[1])) : 1;
                        if (cellCol === col) {
                            const cellRowMatch = cellStyle.match(/grid-row:\s*(\d+)(?:\s*\/\s*(\d+))?/);
                            if (cellRowMatch) {
                                const rowEnd = cellRowMatch[2] ? parseInt(cellRowMatch[2]) : parseInt(/** @type {string} */ (cellRowMatch[1])) + 1;
                                maxRow = Math.max(maxRow, rowEnd);
                            }
                        }
                    });
                    endRow = maxRow;
                }

                sectionInfo.push({ header, startRow, endRow, col });
            });

            // Dynamic sticky threshold: headers stick at CSS 'top: 96px' relative to their
            // scrolling container's content area. The container's top + paddingTop only
            // changes on resize, so cache and refresh on resize instead of every scroll frame.
            let stickyThresholdCache = 0;
            const refreshStickyThreshold = () => {
                const containerRect = scrollContainer.getBoundingClientRect();
                const containerStyle = getComputedStyle(scrollContainer);
                const paddingTop = parseFloat(containerStyle.paddingTop) || 0;
                stickyThresholdCache = containerRect.top + paddingTop + 96;
            };
            refreshStickyThreshold();
            // arch-ok R8: moved verbatim from ui-controller.js (R8a), where an unrelated removeEventListener of the same event hid it from C7; giving it this.lifecycle's signal is a follow-up (a behaviour change, out of scope for a verbatim move)
            window.addEventListener('resize', refreshStickyThreshold, { passive: true });
            const getStickyThreshold = () => stickyThresholdCache;

            // Precompute each section's bottommost item once. The grid is static after
            // render, so lastItem can be cached — turns the scroll handler from
            // O(sections × items) into O(sections).
            const allItemsOnce = Array.from(grid.querySelectorAll('.c1-grid-cell, .c1-grid-annotation'))
                .map(item => {
                    const s = item.getAttribute('style') || '';
                    const colM = s.match(/grid-column:\s*(\d+)/);
                    const rowM = s.match(/grid-row:\s*(\d+)(?:\s*\/\s*(\d+))?/);
                    const col = colM ? parseInt(/** @type {string} */ (colM[1])) : 0;
                    const rowStart = rowM ? parseInt(/** @type {string} */ (rowM[1])) : 0;
                    const rowEnd = rowM && rowM[2] ? parseInt(rowM[2]) : rowStart + 1;
                    return { item, col, rowStart, rowEnd };
                });
            sectionInfo.forEach(sec => {
                let lastItem = null;
                let lastItemRowEnd = 0;
                for (const it of allItemsOnce) {
                    if (it.col !== sec.col) continue;
                    if (it.rowStart >= sec.startRow && it.rowStart < sec.endRow && it.rowEnd > lastItemRowEnd) {
                        lastItemRowEnd = it.rowEnd;
                        lastItem = it.item;
                    }
                }
                sec.lastItem = lastItem;
            });

            const updateStickyState = () => {
                // For each section header, find the bottom of the LAST item in that section
                // The header should stick until that last item scrolls above the sticky threshold

                sectionInfo.forEach(({ header, lastItem }) => {
                    // Calculate if the section has scrolled past
                    let shouldScrollAway = false;

                    if (lastItem) {
                        // Get the last item's bottom position relative to the viewport
                        const itemRect = lastItem.getBoundingClientRect();
                        // Get the header's height to account for it
                        const headerRect = header.getBoundingClientRect();
                        const headerHeight = headerRect.height;

                        // V8.61 Refined Guard: Distinguish between "not yet rendered" and "scrolled away"
                        // Zero dimensions can occur in two cases:
                        // 1. Initial load before layout is complete (should NOT mark as scrolled-past)
                        // 2. Deep scroll where element is far above viewport (SHOULD mark as scrolled-past)
                        if (itemRect.bottom === 0 && itemRect.top === 0) {
                            // If we're at the very top of the container, it's likely initial load
                            if (scrollContainer.scrollTop === 0) {
                                return; // Don't modify class if layout not yet stable
                            }
                            // Otherwise, we've scrolled significantly - zeros mean item is far above
                            // and should be treated as scrolled past
                            shouldScrollAway = true;
                        } else {
                            // Normal case: compare positions
                            // The header should scroll away when the last item's bottom 
                            // is above the point where the header would stick (sticky threshold + header height)
                            // This ensures the header stays until its section content is truly gone
                            const scrollAwayPoint = getStickyThreshold() + headerHeight;
                            shouldScrollAway = itemRect.bottom < scrollAwayPoint;
                        }
                    }

                    header.classList.toggle('c1-grid-section-header--scrolled-past', shouldScrollAway);
                });

                // V8.65: Second pass - hide earlier headers when overlapping at sticky position
                // If multiple headers in the same column are at nearly the same top position,
                // they are overlapping at the sticky spot. Hide all but the last (lowest row) one.
                // IMPORTANT: Only check for collisions when headers are actually stuck at the 
                // sticky threshold (96px), not when they're in their natural grid positions.
                headersByColumn.forEach((headersInCol) => {
                    // First, clear collision-hidden from all headers in this column
                    headersInCol.forEach(h => h.classList.remove('c1-grid-section-header--collision-hidden'));

                    // Get positions of all visible (not scrolled-past) headers in this column
                    const visibleHeaders = headersInCol.filter(h =>
                        !h.classList.contains('c1-grid-section-header--scrolled-past')
                    );

                    if (visibleHeaders.length < 2) return; // No overlap possible

                    // Get positions with row info for sorting
                    const headerPositions = visibleHeaders.map(h => {
                        const info = sectionInfo.find(s => s.header === h);
                        return {
                            header: h,
                            top: h.getBoundingClientRect().top,
                            startRow: info?.startRow || 0,
                            text: /** @type {string} */ (h.textContent).trim().substring(0, 25)
                        };
                    });

                    // Only check for collisions if at least one header is stuck at the sticky position
                    // A header is "stuck" if its top is within 15px of the sticky threshold (96px)
                    const stickyThreshold = getStickyThreshold();
                    const hasStuckHeader = headerPositions.some(h =>
                        Math.abs(h.top - stickyThreshold) < 15
                    );
                    if (!hasStuckHeader) return; // No header is stuck, no collision possible

                    // Sort by row order (earlier rows first)
                    headerPositions.sort((a, b) => a.startRow - b.startRow);

                    // Find headers that are at nearly the same position as a later header
                    for (let i = 0; i < headerPositions.length - 1; i++) {
                        for (let j = i + 1; j < headerPositions.length; j++) {
                            const diff = Math.abs(/** @type {(typeof headerPositions)[number]} */ (headerPositions[i]).top - /** @type {(typeof headerPositions)[number]} */ (headerPositions[j]).top);
                            // If within 10px of each other, they're overlapping
                            if (diff < 10) {
                                // Hide the earlier one (lower row number) using collision-hidden class
                                /** @type {(typeof headerPositions)[number]} */ (headerPositions[i]).header.classList.add('c1-grid-section-header--collision-hidden');
                                break; // This header is now hidden, check next
                            }
                        }
                    }
                });
            };


            // Debounced scroll handler
            let ticking = false;
            scrollContainer.addEventListener('scroll', () => {
                if (!ticking) {
                    requestAnimationFrame(() => {
                        updateStickyState();
                        ticking = false;
                    });
                    ticking = true;
                }
            });

            // Initial state
            updateStickyState();
        });
    }
}
