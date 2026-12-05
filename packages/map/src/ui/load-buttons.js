/**
 * The load buttons of maps in the catalogue: their state, busy and stalled looks, focus, and the pending
 * observer.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import dataService from '../data-service.js';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller-types.d.ts').HtmlRoot} HtmlRoot */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */

export class LoadButtonMethods {
    /** @param {string | undefined} mapId @param {{ loadedIds?: string[] }} [options] @this {UIControllerThis} */
    isMapLoadedState(mapId, options = {}) {
        if (!mapId) return false;

        if (typeof this.onCheckMapLoaded === 'function') {
            try {
                return !!this.onCheckMapLoaded(mapId);
            } catch (err) {
                // Fall through to loadedIds fallback below.
            }
        }

        return !!options.loadedIds?.includes(mapId);
    }

    /** @param {boolean} isLoaded @param {boolean} [isBusy] @this {UIControllerThis} */
    getLoadButtonIcon(isLoaded, isBusy = false) {
        // A spinner while the layer is loading or unloading. Some layers take several
        // seconds -- a 214 MB PMTiles archive fetched over range requests is not instant --
        // and until now the button sat on '+' throughout, so the only feedback that a click
        // had registered was the map eventually changing. That reads as a dead control, and
        // invites a second click on a load that is already running.
        if (isBusy) {
            return '<svg class="load-btn__spinner" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9" stroke-linecap="round"/></svg>';
        }
        if (isLoaded) {
            return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
        }
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
    }

    // Which layers have a load or unload in flight. Keyed by map id rather than held on the
    // button, because a load re-renders the catalogue -- syncCatalogueMapState() runs part
    // way through -- and the button element the user clicked is often replaced before the
    // work finishes. Anything that repaints a load button consults this, so the spinner
    // survives a re-render instead of flicking back to '+' halfway through.
    /** @param {string} mapId @this {UIControllerThis} */
    isLoadTogglePending(mapId) {
        return Boolean(mapId) && Boolean(this._pendingLoadToggles?.has(mapId));
    }

    // true when the in-flight operation is an unload. Stored per map id because the
    // direction is fixed for the operation while `isLoaded` changes underneath it.
    /** @param {string} mapId @this {UIControllerThis} */
    isPendingUnload(mapId) {
        return Boolean(this._pendingLoadToggles?.get(mapId));
    }

    /** @param {string} mapId @this {UIControllerThis} */
    loadButtonSelector(mapId) {
        const id = CSS.escape(mapId);
        return `.load-btn[data-map-id="${id}"], .c1-load-btn[data-map-id="${id}"]`;
    }

    /** @param {HTMLElement & { disabled?: boolean }} btn a load button @param {boolean} isLoaded @param {boolean} isBusy @this {UIControllerThis} */
    applyLoadButtonVisual(btn, isLoaded, isBusy) {
        // Skip if already correct. The observer below reacts to DOM changes, and rewriting
        // innerHTML unconditionally would retrigger it in a loop.
        const hasSpinner = Boolean(btn.querySelector('.load-btn__spinner'));
        if (hasSpinner !== isBusy) btn.innerHTML = this.getLoadButtonIcon(isLoaded, isBusy);
        btn.classList.toggle('load-btn--busy', isBusy);
        btn.disabled = isBusy;
        if (isBusy) btn.setAttribute('aria-busy', 'true');
        else btn.removeAttribute('aria-busy');
        // While busy the tooltip describes the operation in flight, which is fixed for the
        // duration. It must not be derived from whether the layer is loaded right now: that
        // flips to true part way through a load, which had the button reading
        // "Unloading..." while it was still loading.
        if (isBusy) {
            btn.title = this._pendingLoadToggles?.get(btn.dataset['mapId']) ? 'Unloading...' : 'Loading...';
        } else {
            btn.title = isLoaded ? 'Unload' : 'Load';
        }
    }

    // Paint every button for this map id immediately, so the spinner appears on click
    // rather than after the first await yields.
    /** @param {string} mapId @param {boolean} isBusy @param {boolean} isLoaded @this {UIControllerThis} */
    setLoadButtonBusy(mapId, isBusy, isLoaded) {
        if (!this._pendingLoadToggles) this._pendingLoadToggles = new Map();
        if (isBusy) this._pendingLoadToggles.set(mapId, Boolean(isLoaded));
        else this._pendingLoadToggles.delete(mapId);

        /** @type {HtmlRoot} */ (document).querySelectorAll(this.loadButtonSelector(mapId)).forEach((btn) => {
            this.applyLoadButtonVisual(btn, isLoaded, isBusy);
        });
        this.syncPendingLoadObserver();
    }

    /**
     * Keep the spinner on through a re-render.
     *
     * A load rebuilds catalogue markup while it runs, and a dozen separate render sites
     * emit these buttons from getLoadButtonIcon(isLoaded) with no knowledge of pending
     * state. Any of them replaces the spinner with a '+' or 'X' mid-flight -- which is
     * exactly what happened: the button flipped to 'X' about 50ms after the click and
     * stayed there while the layer was still loading.
     *
     * Rather than thread busy state through every render site -- and require the next one
     * ever added to remember -- this watches for replaced buttons and re-applies. It is
     * attached only while something is pending and disconnected as soon as the set empties,
     * so it costs nothing in the normal case.
     * @this {UIControllerThis}
     */
    syncPendingLoadObserver() {
        const pending = this._pendingLoadToggles;
        if (!pending || pending.size === 0) {
            this._pendingLoadObserver?.disconnect();
            this._pendingLoadObserver = null;
            return;
        }
        if (this._pendingLoadObserver) return;
        this._pendingLoadObserver = new MutationObserver(() => {
            // The observer runs only while toggles are pending.
            for (const mapId of /** @type {Map<string, boolean>} */ (this._pendingLoadToggles).keys()) {
                const isLoaded = this.isMapLoadedState(mapId, this._lastMapListOptions);
                /** @type {HtmlRoot} */ (document).querySelectorAll(this.loadButtonSelector(mapId)).forEach((btn) => {
                    this.applyLoadButtonVisual(btn, isLoaded, true);
                });
                // T1-01: the replacement node is what needs focus, so restore here too --
                // this observer fires precisely when the old button was swapped out.
                this.restoreLoadButtonFocus(mapId);
            }
        });
        this._pendingLoadObserver.observe(document.body, { childList: true, subtree: true });
    }

    /**
     * Run a load or unload with the button showing a spinner until it settles.
     *
     * Guards against a second click while one is in flight: the button is disabled, but a
     * keyboard activation or a duplicate handler can still arrive, and loading the same
     * layer twice concurrently is not harmless.
     *
     * The finally block is what matters most -- if a load throws, the spinner must not be
     * left turning forever. The final state is read back from isMapLoadedState rather than
     * assumed, so a failed load correctly falls back to '+' instead of showing an X for a
     * layer that never arrived.
     */
    /** @param {string} mapId @param {boolean} isLoaded @this {UIControllerThis} */
    async handleLoadToggle(mapId, isLoaded) {
        if (!mapId || this.isLoadTogglePending(mapId)) return;
        const handler = isLoaded ? this.onMapUnload : this.onMapLoad;
        if (!handler) return;

        // T1-01: a load rebuilds the catalogue markup, so the focused button node is
        // discarded and focus falls to <body> -- dropping a keyboard user at the top of a
        // ~198-stop tab order. Record whether this map's button held focus so it can be
        // restored to the replacement node.
        const hadFocus = Boolean(document.activeElement
            && document.activeElement.matches?.(this.loadButtonSelector(mapId)));
        this._loadFocusMapId = hadFocus ? mapId : null;

        // T1-02: the live regions were byte-identical before, during and after a
        // 16-second load, so a screen-reader user got silence. Reuse the same announcer
        // the copy-URL button already uses.
        const label = this.layerLabelForAnnounce(mapId);
        this.announce(isLoaded ? `Removing ${label}` : `Loading ${label}`);

        this.setLoadButtonBusy(mapId, true, isLoaded);
        try {
            await handler(mapId);
        } catch (error) {
            console.error(`[catalogue] ${isLoaded ? 'unload' : 'load'} failed for ${mapId}`, error);
        } finally {
            // onCheckMapLoaded asks the map controller directly and is the more reliable
            // answer where it is wired; isMapLoadedState reads catalogue-side state.
            const settled = this.onCheckMapLoaded
                ? Boolean(this.onCheckMapLoaded(mapId))
                : this.isMapLoadedState(mapId, this._lastMapListOptions);
            this.setLoadButtonBusy(mapId, false, settled);
            this.applyLoadedStateToRows(mapId, settled);

            // T1-02: announce the outcome, read back from settled rather than assumed --
            // so a load that never arrived says so instead of claiming success. This also
            // gives the user-visible half of T0-05 without depending on map.on('error'),
            // which the PMTiles protocol never fires.
            //
            // T0-05 completed: `settled` above is style membership, which is true the
            // moment the layer is added regardless of whether any tile arrives. On its
            // own it cannot tell "drawn" from "still waiting", so a twenty-second stall
            // announced "loaded" over a blank map -- a false success, which is worse than
            // silence. onCheckMapSettled reports how waitUntilSettled() actually ended,
            // giving the third state: gave up.
            const outcome = !isLoaded && this.onCheckMapSettled
                ? String(this.onCheckMapSettled(mapId) || 'unknown')
                : 'unknown';
            const gaveUp = settled && outcome === 'timeout';
            this.applyStalledStateToRows(mapId, gaveUp);
            if (isLoaded) {
                this.announce(settled ? `${label} could not be removed` : `${label} removed`);
            } else if (!settled) {
                this.announce(`${label} failed to load`);
            } else if (gaveUp) {
                this.announce(`${label} is taking too long. Its tiles have not arrived; it may appear blank. Use the layer's load button to try again.`);
            } else {
                this.announce(`${label} loaded`);
            }

            // T1-01: restore focus to the replacement button, if this map's button had it.
            this.restoreLoadButtonFocus(mapId);
            this._loadFocusMapId = null;
        }
    }

    /** Short human label for a map id, for announcements. Falls back to the id. */
    /** @param {string} mapId @this {UIControllerThis} */
    layerLabelForAnnounce(mapId) {
        const map = dataService.getMapById?.(mapId);
        const name = map?.name || map?.['title'] || '';
        return String(name || mapId).replace(/\s+/g, ' ').trim();
    }

    /**
     * Put focus back on a load button after a re-render replaced it.
     *
     * preventScroll matters: without it the catalogue pane jumps to the row. Only ever
     * called when the button held focus beforehand, so a mouse-driven load does not
     * steal focus.
     */
    /** @param {string} mapId @this {UIControllerThis} */
    restoreLoadButtonFocus(mapId) {
        if (!mapId || this._loadFocusMapId !== mapId) return;
        const btn = /** @type {HtmlRoot} */ (document).querySelector(this.loadButtonSelector(mapId));
        if (btn && btn.isConnected) btn.focus({ preventScroll: true });
    }

    // syncCatalogueMapState() normally repaints these, but it is only called by the app's
    // own load/unload callbacks. Toggling the row classes here too keeps the row highlight
    // in step for the paths that do not go through it.
    /**
     * T0-05's visible half. The announcement above reaches a screen-reader user; a
     * sighted user staring at an empty map gets nothing from it, so mark the row too.
     *
     * Separate from applyLoadedStateToRows because the two are orthogonal: a stalled
     * layer IS loaded (it is in the style) and must keep its loaded affordances --
     * unload, reorder, opacity. This adds "and nothing has drawn yet" on top.
     */
    /** @param {string} mapId @param {boolean} isStalled @this {UIControllerThis} */
    applyStalledStateToRows(mapId, isStalled) {
        if (!mapId) return;
        /** @type {HtmlRoot} */ (document).querySelectorAll(`[data-map-id="${CSS.escape(mapId)}"]`).forEach((el) => {
            el.classList.toggle('map-row--stalled', Boolean(isStalled));
            if (isStalled) el.setAttribute('data-load-stalled', 'true');
            else el.removeAttribute('data-load-stalled');
        });
    }

    /** @param {string} mapId @param {boolean} isLoaded @this {UIControllerThis} */
    applyLoadedStateToRows(mapId, isLoaded) {
        if (!mapId) return;
        const selector = `[data-map-id="${CSS.escape(mapId)}"]`;
        /** @type {NodeListOf<ViewElement>} */ (/** @type {HtmlRoot} */ (document).querySelectorAll(selector)).forEach((el) => {
            if (el.classList.contains('class-member')) el.classList.toggle('class-member--loaded', isLoaded);
            if (el.classList.contains('c1-grid-entry')) el.classList.toggle('c1-grid-entry--loaded', isLoaded);
            if (el.classList.contains('variant-item')) el.classList.toggle('variant-item--loaded', isLoaded);
        });
    }

    /** @param {string} _mapId @param {number} _progress @this {UIControllerThis} */
    showLoadProgress(_mapId, _progress) {
        // Could show loading indicator - simplified for now
    }
}
