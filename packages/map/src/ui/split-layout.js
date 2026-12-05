/**
 * The split between the catalogue pane and the map: its toggles, the drag handle, the layouts and the saved
 * preference.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import { readStored } from '../storage-keys.mjs';
import { catalogueNextRequested } from '../catalogue/flag.js';
import { installSplit } from '../catalogue/split.js';
import { SPLIT_ALLOWED } from '../ui-state-machines.mjs';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller.js').UIControllerFields} UIControllerFields */
/** @typedef {import('../ui-controller-types.d.ts').HtmlRoot} HtmlRoot */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */

export class SplitLayoutMethods {
    /** @this {UIControllerThis} */
    setupSplitToggle() {
        const buttons = /** @type {HtmlRoot} */ (document).querySelectorAll('.split-toggle__btn');
        buttons.forEach(btn => {
            btn.addEventListener('click', () => {
                const action = /** @type {HTMLElement} */ (btn).dataset['action'];
                if (action) this.setSplitState(action);
            });
        });
        this.updateSplitState();

        // Setup split-pane dragging
        this.setupSplitDrag();

        // Setup mobile toggle button
        this.setupMobileToggle();
    }

    /** @this {UIControllerThis} */
    setupMobileToggle() {
        const toggleBtn = document.getElementById('mobileToggle');
        if (!toggleBtn) return;

        toggleBtn.addEventListener('click', () => {
            // Toggle between map-full and info-full
            if (this.currentStateId === 'info-full') {
                this.setSplitState('map-full');
            } else {
                this.setSplitState('info-full');
            }
            // Invalidate Leaflet map size after transition
            setTimeout(() => {
                if (window.mapController?.map) {
                    window.mapController.map.invalidateSize();
                }
            }, 350);
        });
    }

    /** @this {UIControllerThis} */
    setupSplitDrag() {
        const splitDrag = document.getElementById('splitDrag');
        const appMain = /** @type {HtmlRoot} */ (document).querySelector('.app-main');

        if (!splitDrag || !appMain) return;

        let isDragging = false;


        /** @param {MouseEvent | TouchEvent} e */
        const getPosition = (e) => {
            const clientX = /** @type {TouchEvent} */ (e).touches ? /** @type {Touch} */ (/** @type {TouchEvent} */ (e).touches[0]).clientX : /** @type {MouseEvent} */ (e).clientX;
            const rect = appMain.getBoundingClientRect();
            let percent = ((clientX - rect.left) / rect.width) * 100;

            // 5px protection buffer on edges
            const minPercent = (5 / rect.width) * 100;
            const maxPercent = 100 - minPercent;

            return Math.max(minPercent, Math.min(maxPercent, percent));
        };

        // The split position is set on the SHELL rather than on .app-main.
        //
        // .app-main is the two-column grid, so setting it there looks right and is where
        // this used to write. But the election results pane sits BESIDE .app-main, not
        // inside it, and a custom property does not reach a sibling -- so the pane could
        // never align to the map column and spanned the full width instead. Writing to the
        // shell lets both resolve it; .app-main inherits the value unchanged.
        /** @type {HTMLElement} */
        const splitHost = document.body.classList.contains('app-shell')
            ? document.body
            : (/** @type {ViewElement | null} */ (appMain.closest('.app-shell')) || document.body);

        /** @param {MouseEvent | TouchEvent} e */
        const startDrag = (e) => {
            isDragging = true;

            document.body.classList.add('split-dragging');
            e.preventDefault();
        };

        /** @param {MouseEvent | TouchEvent} e */
        const doDrag = (e) => {
            if (!isDragging) return;

            const position = getPosition(e);
            splitHost.style.setProperty('--split-position', `${position}%`);

            // Update state based on position
            if (position < 10) {
                /** @type {UIControllerFields['currentStateId']} */ this.currentStateId = 'map-full';
            } else if (position < 30) {
                /** @type {UIControllerFields['currentStateId']} */ this.currentStateId = 'map-75';
            } else if (position < 60) {
                /** @type {UIControllerFields['currentStateId']} */ this.currentStateId = 'balanced';
            } else if (position < 85) {
                /** @type {UIControllerFields['currentStateId']} */ this.currentStateId = 'info-75';
            } else {
                /** @type {UIControllerFields['currentStateId']} */ this.currentStateId = 'info-full';
            }
        };

        const endDrag = () => {
            if (!isDragging) return;

            isDragging = false;
            document.body.classList.remove('split-dragging');

            // Save preference
            this.savePreference();

            // Invalidate map size
            if (this.onSplitChange) {
                this.onSplitChange(this.currentStateId);
            }

            // Notify Leaflet to resize
            setTimeout(() => {
                if (window.mapController?.map) {
                    window.mapController.map.invalidateSize();
                }
            }, 50);
        };

        // Mouse events
        splitDrag.addEventListener('mousedown', startDrag);
        document.addEventListener('mousemove', doDrag, { signal: this.lifecycle.signal });
        document.addEventListener('mouseup', endDrag, { signal: this.lifecycle.signal });

        // Touch events for mobile
        splitDrag.addEventListener('touchstart', startDrag, { passive: false });
        document.addEventListener('touchmove', doDrag, { passive: true, signal: this.lifecycle.signal });
        document.addEventListener('touchend', endDrag, { signal: this.lifecycle.signal });

        // Double-click to reset to balanced
        splitDrag.addEventListener('dblclick', () => {
            this.setSplitState('balanced');
            splitHost.style.setProperty('--split-position', '50%');
        });

        // With the rebuilt catalogue (test site only), the pane takes the width its content
        // needs rather than half the screen: see packages/map/src/catalogue/split.js.
        if (catalogueNextRequested()) this._catalogueSplit = installSplit(this, { host: splitHost, splitDrag });
    }

    /** @param {string} stateId @this {UIControllerThis} */
    setSplitState(stateId) {
        const allowedStates = this.getAllowedStates();
        if (!allowedStates.find(s => s.id === stateId)) {
            stateId = allowedStates[0]?.id || 'balanced';
        }
        /** @type {UIControllerFields['currentStateId']} */ this.currentStateId = stateId;
        this.updateSplitState();
        // Said here, on a change of view, and not in updateSplitState: that also runs on every
        // resize and redraw, so the live region sat on "View changed to Split 50/50" and was
        // re-announced over the news a reader was waiting for ("… loaded", an error).
        const state = this.splitStates.find(s => s.id === stateId);
        if (state) this.announce(`View changed to ${state.label}`);
        this.savePreference();
        if (this.onSplitChange) this.onSplitChange(stateId);
        if (stateId === 'info-full') {
            this.ensureMobileCatalogueReady();
        }

        // Ensure Leaflet map resizes when it becomes visible
        if (stateId !== 'info-full') {
            setTimeout(() => {
                if (window.mapController?.map) {
                    window.mapController.map.invalidateSize();
                }
            }, 350);
        }
    }

    /** @param {number} [direction] @this {UIControllerThis} */
    cycleSplitState(direction = 1) {
        const allowedStates = this.getAllowedStates();
        const currentIndex = allowedStates.findIndex(s => s.id === this.currentStateId);
        const nextIndex = (currentIndex + direction + allowedStates.length) % allowedStates.length;
        this.setSplitState(/** @type {(typeof allowedStates)[number]} */ (allowedStates[nextIndex]).id);
    }

    /** @returns {Array<{ id: string, label: string, mobileLabel?: string }>} @this {UIControllerThis} */
    getAllowedStates() {
        // map-full first on a phone, so it is the default there (packages/map/src/ui-state-machines.mjs).
        // Each allowed id is one of the split states.
        if (this.isMobile) return /** @type {Array<{ id: string, label: string, mobileLabel?: string }>} */ (SPLIT_ALLOWED.mobile.map(id => this.splitStates.find(s => s.id === id)));
        return this.splitStates;
    }

    /** @this {UIControllerThis} */
    updateSplitState() {
        const shell = /** @type {HtmlRoot} */ (document).querySelector('.app-shell');
        if (!shell) return;
        const allowedStates = this.getAllowedStates();
        if (!allowedStates.find(s => s.id === this.currentStateId)) {
            /** @type {UIControllerFields['currentStateId']} */ this.currentStateId = allowedStates[0]?.id || 'balanced';
        }
        /** @type {HTMLElement} */ (shell).dataset['splitState'] = this.currentStateId;
        const buttons = /** @type {NodeListOf<ViewElement>} */ (/** @type {HtmlRoot} */ (document).querySelectorAll('.split-toggle__btn'));
        buttons.forEach(btn => {
            const isActive = btn.dataset['action'] === this.currentStateId;
            btn.classList.toggle('split-toggle__btn--active', isActive);
            const stateId = btn.dataset['action'];
            const isAllowed = allowedStates.some(s => s.id === stateId);
            btn.style.display = isAllowed ? '' : 'none';
        });
    }

    /** @this {UIControllerThis} */
    savePreference() {
        try {
            const pref = {
                desktop: this.isMobile ? null : this.currentStateId,
                mobile: this.isMobile ? this.currentStateId : null,
                last: this.currentStateId
            };
            const existing = JSON.parse(readStored(this.storageKey) || '{}');
            Object.assign(existing, pref);
            localStorage.setItem(this.storageKey, JSON.stringify(existing));
        } catch (err) { /* ignore */ }
    }

    /** @this {UIControllerThis} */
    loadPreference() {
        try {
            const pref = JSON.parse(localStorage.getItem(this.storageKey) || '{}');
            const key = this.isMobile ? 'mobile' : 'desktop';
            // On desktop, only use the explicit desktop preference (don't fall back to pref.last
            // which might be a mobile-only state like info-full or map-full)
            const saved = this.isMobile ? (pref[key] || pref.last) : pref[key];
            if (saved && this.getAllowedStates().some(s => s.id === saved)) {
                /** @type {UIControllerFields['currentStateId']} */ this.currentStateId = saved;
            }
        } catch (err) { /* use default */ }
    }
}
