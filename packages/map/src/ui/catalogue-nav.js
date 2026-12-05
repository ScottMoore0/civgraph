/**
 * The catalogue pane's navigation: the phone's menu, the Back/Forward history of pages, the tabs, and the
 * Home and Back to top controls.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import dataService from '../data-service.js';
import { catalogueNextRequested } from '../catalogue/flag.js';
import { CATALOGUE_HISTORY_ENTRY } from '../ui-state-machines.mjs';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller.js').UIControllerFields} UIControllerFields */
/** @typedef {import('../ui-controller-types.d.ts').CatalogueHistoryEntry} CatalogueHistoryEntry */
/** @typedef {import('../data-service.js').Book} Book */
/** @typedef {import('../ui-controller-types.d.ts').HtmlRoot} HtmlRoot */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */

export class CatalogueNavMethods {
    // ============================================
    // Mobile Navbar Dropdown
    // ============================================

    /** @this {UIControllerThis} */
    setupMobileMenu() {
        const btn = document.getElementById('mobileMenuBtn');
        const menu = document.getElementById('mobileMenu');
        if (!btn || !menu) return;

        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const isOpen = !menu.classList.contains('hidden');
            if (isOpen) {
                menu.classList.add('hidden');
                btn.setAttribute('aria-expanded', 'false');
            } else {
                menu.classList.remove('hidden');
                btn.setAttribute('aria-expanded', 'true');
            }
        });

        // Close when clicking outside
        // arch-ok R8: moved verbatim from ui-controller.js (R8a), where an unrelated removeEventListener of the same event hid it from C7; giving it this.lifecycle's signal is a follow-up (a behaviour change, out of scope for a verbatim move)
        document.addEventListener('click', (e) => {
            if (!menu.classList.contains('hidden') && !menu.contains(/** @type {Node | null} */ (e.target)) && !btn.contains(/** @type {Node | null} */ (e.target))) {
                menu.classList.add('hidden');
                btn.setAttribute('aria-expanded', 'false');
            }
        });

        // Wire mobile Support Us button to the existing support button
        const mobileSupportBtn = document.getElementById('mobileSupportBtn');
        const supportBtn = document.getElementById('supportBtn');
        if (mobileSupportBtn && supportBtn) {
            mobileSupportBtn.addEventListener('click', (e) => {
                e.preventDefault();
                supportBtn.click();
            });
        }
    }

    // ============================================
    // Catalogue Navigation & Detail View
    // ============================================

    /** @this {UIControllerThis} */
    setupCatalogueNav() {
        const backBtn = document.getElementById('catalogueBack');
        const forwardBtn = document.getElementById('catalogueForward');
        const historyBtn = document.getElementById('catalogueHistory');
        const homeBtn = document.getElementById('catalogueHome');

        if (backBtn) backBtn.addEventListener('click', () => this.catalogueGoBack());
        if (forwardBtn) forwardBtn.addEventListener('click', () => this.catalogueGoForward());
        if (historyBtn) historyBtn.addEventListener('click', () => this.showCatalogueHistory());
        if (homeBtn) {
            homeBtn.addEventListener('click', () => {
                if (this.isOnMainCataloguePage()) {
                    this.scrollCatalogueToTop();
                } else {
                    this.showCatalogueListView(true);
                }
            });
        }

        if (this.catalogueHistory.length === 0) {
            this._pushCatalogueHistoryEntry({ type: 'list' });
        }
        this.updateCatalogueNavButtons();

        // Event delegation for map name links in the catalogue
        const listView = document.getElementById('catalogueListView');
        if (listView) {
            listView.addEventListener('click', (e) => {
                // Handle class member name links
                // A click in the list lands on an element of it.
                const classMemberLink = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('.class-member__name-link'));
                if (classMemberLink) {
                    e.preventDefault();
                    const mapId = classMemberLink.dataset['detailMapId'];
                    if (mapId) this.showCatalogueDetailView(mapId);
                    return;
                }
                // Handle standalone map card name links
                const mapCardLink = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('.map-card__name-link'));
                if (mapCardLink) {
                    e.preventDefault();
                    const mapId = mapCardLink.dataset['detailMapId'];
                    if (mapId) this.showCatalogueDetailView(mapId);
                    return;
                }
            });
        }
    }

    /** @param {CatalogueHistoryEntry} entry @this {UIControllerThis} */
    _pushCatalogueHistoryEntry(entry) {
        CATALOGUE_HISTORY_ENTRY.check(entry.type);
        /** @type {UIControllerFields['catalogueHistory']} */ this.catalogueHistory = this.catalogueHistory.slice(0, this.catalogueHistoryIndex + 1);
        this.catalogueHistory.push(entry);
        /** @type {UIControllerFields['catalogueHistoryIndex']} */ this.catalogueHistoryIndex = this.catalogueHistory.length - 1;
    }

    /** @this {UIControllerThis} */
    _getActivePaneTabId() {
        const activeTab = /** @type {HtmlRoot} */ (document).querySelector('.pane-tab.pane-tab--active');
        return /** @type {ViewElement | null} */ (activeTab)?.dataset?.['tab'] || 'catalogue';
    }

    /** @param {string} tabId @this {UIControllerThis} */
    _pushCatalogueTabHistoryIfNeeded(tabId) {
        if (!tabId || tabId === 'catalogue') return;
        const current = this.catalogueHistory[this.catalogueHistoryIndex];
        if (current?.type === 'tab' && current.tabId === tabId) return;
        this._pushCatalogueHistoryEntry({ type: 'tab', tabId });
    }

    /** @param {boolean} [addToHistory] @this {UIControllerThis} */
    showCatalogueListView(addToHistory = false) {
        this._rememberDetailViewState();
        /** @type {UIControllerFields['_currentDetailViewKey']} */ this._currentDetailViewKey = null;
        // Leaving a Details page: the list opens at its map's row, not at the top (Phelim Birch, 27 Nov 2026).
        const returnMapId = this.catalogueView === 'detail' ? this._returnMapId : null;
        /** @type {UIControllerFields['_returnMapId']} */ this._returnMapId = null;
        /** @type {UIControllerFields['catalogueView']} */ this.catalogueView = 'list';
        /** @type {UIControllerFields['_catalogueBookView']} */ this._catalogueBookView = null;

        const nav = document.getElementById('catalogueNav');
        const listView = document.getElementById('catalogueListView');
        const detailView = document.getElementById('catalogueDetailView');

        if (!nav || !listView || !detailView) return;

        if (addToHistory) {
            const current = this.catalogueHistory[this.catalogueHistoryIndex];
            if (!current || current.type !== 'list') {
                this._pushCatalogueHistoryEntry({ type: 'list' });
            }
        }

        // Show list, hide detail
        listView.classList.remove('hidden');
        detailView.classList.add('hidden');
        const rendered = this.requestFlatViewRender(this._lastMapListOptions || {}, { defer: this.isMobile });
        if (returnMapId) {
            rendered.then(() => {
                if (this.catalogueView === 'list' && catalogueNextRequested()) this._catalogueNext?.returnToMap?.(returnMapId);
            });
        }
        this.updateCatalogueNavButtons();
    }

    /** @this {UIControllerThis} */
    catalogueGoBack() {
        // Special case: when viewing the Tables tab, "back" returns to the
        // Catalogue tab regardless of the catalogue history stack.
        const tablesContent = /** @type {HtmlRoot} */ (document).querySelector('.pane__content[data-tab-content="tables"]');
        if (tablesContent && !tablesContent.classList.contains('pane-tab-content--hidden')) {
            this.showTab('catalogue');
            this.updateCatalogueNavButtons();
            return;
        }
        if (this.catalogueHistoryIndex > 0) {
            this.catalogueHistoryIndex--;
            const entry = /** @type {import("../ui-controller-types.js").CatalogueHistoryEntry} */ (this.catalogueHistory[this.catalogueHistoryIndex]);
            this._applyCatalogueHistoryEntry(entry);
        }
        this.updateCatalogueNavButtons();
    }

    /** @this {UIControllerThis} */
    catalogueGoForward() {
        if (this.catalogueHistoryIndex < this.catalogueHistory.length - 1) {
            this.catalogueHistoryIndex++;
            const entry = /** @type {import("../ui-controller-types.js").CatalogueHistoryEntry} */ (this.catalogueHistory[this.catalogueHistoryIndex]);
            this._applyCatalogueHistoryEntry(entry);
        }
        this.updateCatalogueNavButtons();
    }

    /**
     * Apply one history entry. Extracted from catalogueGoBack/GoForward, which held two
     * byte-identical copies of this dispatch -- so a new entry type had to be added in
     * both, and the History list below would have made it a third.
     */
    /** @param {CatalogueHistoryEntry} entry @this {UIControllerThis} */
    _applyCatalogueHistoryEntry(entry) {
        if (!entry) return;
        if (entry.type === 'tab') {
            this.showTab(entry.tabId || 'catalogue');
        } else if (entry.type === 'list') {
            this.showCatalogueListView(false);
        } else if (entry.type === 'book-viewer') {
            // An entry of each type carries its own id.
            this.openCatalogueBookViewer(/** @type {string} */ (entry.bookId), entry.format || 'pdf', false);
        } else if (entry.type === 'detail') {
            this.showCatalogueDetailView(/** @type {string} */ (entry.mapId), false);
        } else if (entry.type === 'feature-detail') {
            this.showFeatureDetailInCatalogue(/** @type {string} */ (entry.detailId), false);
        } else if (entry.type === 'election-entity-detail') {
            this.showElectionEntityDetailInCatalogue(/** @type {string} */ (entry.detailId), false);
        }
    }

    /** A human label for a history entry. Falls back to the id rather than to nothing. */
    /** @param {CatalogueHistoryEntry} entry @this {UIControllerThis} */
    _catalogueHistoryLabel(entry) {
        if (!entry) return '';
        switch (entry.type) {
            case 'list': return 'Catalogue';
            case 'tab': return entry.tabId ? entry.tabId.charAt(0).toUpperCase() + entry.tabId.slice(1) : 'Catalogue';
            case 'book-viewer': return `Book: ${entry.bookId || ''}`;
            case 'detail': {
                const map = dataService.getMapById?.(entry.mapId);
                return map?.name || entry.mapId || 'Map';
            }
            case 'feature-detail': return `Feature: ${entry.detailId || ''}`;
            case 'election-entity-detail': return `Election: ${entry.detailId || ''}`;
            default: return entry.type || 'Entry';
        }
    }

    /**
     * The History list.
     *
     * #catalogueHistory is a VISIBLE button in index.html titled "History", and until
     * 2026-08-23 its entire body was a console.log -- so it had never done anything a
     * user could see. The entries already existed and back/forward already worked; only
     * the list was missing.
     *
     * A dismissible popup anchored to the button, not a modal: this is a navigation
     * shortcut rather than a task, so it must not trap focus or demand dismissal before
     * anything else can happen. Escape and outside-click close it, and focus returns to
     * the button rather than falling to <body>.
     * @this {UIControllerThis}
     */
    showCatalogueHistory() {
        const button = document.getElementById('catalogueHistory');
        if (!button) return;

        const existing = document.getElementById('catalogueHistoryPopup');
        if (existing) { existing.remove(); button.setAttribute('aria-expanded', 'false'); return; }

        // The map app keeps the reader's real steps (layers added, elections opened, places in
        // the catalogue) as browser history entries; when it offers them, list those. The
        // catalogue's own list held one "Catalogue" entry in the rebuilt catalogue, so the
        // popup said nothing useful (UX review 2026-10-30, #17).
        const nav = this.getNavigationHistory?.();
        // The app's steps (each with its label) or the catalogue's own entries.
        /** @type {Array<Partial<CatalogueHistoryEntry> & { label?: string }>} */
        const entries = nav ? nav.entries : (this.catalogueHistory || []);
        const currentIndex = nav ? nav.index : this.catalogueHistoryIndex;
        /** @param {Partial<CatalogueHistoryEntry> & { label?: string }} entry */
        const labelOf = (entry) => (nav ? entry.label : this._catalogueHistoryLabel(/** @type {CatalogueHistoryEntry} */ (entry)));
        const popup = document.createElement('div');
        popup.id = 'catalogueHistoryPopup';
        popup.className = 'catalogue-history-popup';
        popup.setAttribute('role', 'dialog');
        popup.setAttribute('aria-label', 'Catalogue history');

        if (!entries.length) {
            popup.innerHTML = '<p class="catalogue-history-popup__empty">Nothing visited yet.</p>';
        } else {
            // Most recent first: the reason to open a history list is almost always to
            // step back one or two places, not to return to the beginning.
            const items = entries.map((entry, index) => {
                const current = index === currentIndex;
                return `<li><button type="button" class="catalogue-history-popup__item${current ? ' catalogue-history-popup__item--current' : ''}"`
                    + ` data-history-index="${index}"${current ? ' aria-current="true"' : ''}>`
                    + `${this.escapeHtml(labelOf(entry))}</button></li>`;
            }).reverse().join('');
            popup.innerHTML = `<ul class="catalogue-history-popup__list">${items}</ul>`;
        }

        button.setAttribute('aria-expanded', 'true');
        (button.parentElement || document.body).appendChild(popup);

        const close = () => {
            popup.remove();
            button.setAttribute('aria-expanded', 'false');
            document.removeEventListener('keydown', onKey, true);
            document.removeEventListener('pointerdown', onOutside, true);
            button.focus();
        };
        /** @param {KeyboardEvent} event */
        const onKey = (event) => { if (event.key === 'Escape') { event.preventDefault(); close(); } };
        /** @param {Event} event */
        const onOutside = (event) => {
            if (!popup.contains(/** @type {Node | null} */ (event.target)) && event.target !== button) close();
        };
        document.addEventListener('keydown', onKey, true);
        document.addEventListener('pointerdown', onOutside, true);

        popup.addEventListener('click', (event) => {
            const item = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest?.('[data-history-index]'));
            if (!item) return;
            const index = Number(item.dataset['historyIndex']);
            if (!Number.isInteger(index) || index < 0 || index >= entries.length) return;
            if (nav) {
                close();
                if (index !== currentIndex) this.goToNavigationEntry?.(index);
                return;
            }
            /** @type {UIControllerFields['catalogueHistoryIndex']} */ this.catalogueHistoryIndex = index;
            // Without the app's steps, the entries are the catalogue's own.
            this._applyCatalogueHistoryEntry(/** @type {CatalogueHistoryEntry} */ (entries[index]));
            this.updateCatalogueNavButtons();
            close();
        });

        /** @type {ViewElement | null} */ (popup.querySelector('.catalogue-history-popup__item'))?.focus();
    }

    /** @this {UIControllerThis} */
    updateCatalogueNavButtons() {
        const backBtn = document.getElementById('catalogueBack');
        const forwardBtn = document.getElementById('catalogueForward');

        // When the Tables tab is active, the back button always returns to the
        // Catalogue tab — force-enable it regardless of catalogue history depth.
        const tablesContent = /** @type {HtmlRoot} */ (document).querySelector('.pane__content[data-tab-content="tables"]');
        const onTables = tablesContent && !tablesContent.classList.contains('pane-tab-content--hidden');

        if (backBtn) {
            /** @type {HTMLButtonElement} */ (backBtn).disabled = onTables ? false : this.catalogueHistoryIndex <= 0;
        }
        if (forwardBtn) {
            /** @type {HTMLButtonElement} */ (forwardBtn).disabled = this.catalogueHistoryIndex >= this.catalogueHistory.length - 1;
        }
        this.updateCatalogueHomeButton();
    }

    /** @this {UIControllerThis} */
    setupTabSwitching() {
        const tabs = /** @type {HtmlRoot} */ (document).querySelectorAll('.pane-tab');


        tabs.forEach(tab => {
            tab.addEventListener('click', () => {
                const tabId = /** @type {HTMLElement} */ (tab).dataset['tab'];
                this.showTab(/** @type {string} */ (tabId));
            });
        });

        // Delegated handler for in-content tab links (e.g. the Tables top-link
        // in the catalogue TOC, which is re-rendered dynamically).
        // arch-ok R8: moved verbatim from ui-controller.js (R8a), where an unrelated removeEventListener of the same event hid it from C7; giving it this.lifecycle's signal is a follow-up (a behaviour change, out of scope for a verbatim move)
        document.addEventListener('click', (e) => {
            const trigger = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('[data-tab-target]'));
            if (!trigger) return;
            e.preventDefault();
            this.showTab(/** @type {string} */ (trigger.dataset['tabTarget']));
        });
    }

    /** @param {string} tabId @this {UIControllerThis} */
    showTab(tabId) {
        const tabs = /** @type {HtmlRoot} */ (document).querySelectorAll('.pane-tab');
        const tabContents = /** @type {HtmlRoot} */ (document).querySelectorAll('.pane-tab-content');

        // Update active tab
        tabs.forEach(t => {
            const isActive = /** @type {HTMLElement} */ (t).dataset['tab'] === tabId;
            t.classList.toggle('pane-tab--active', isActive);
            t.setAttribute('aria-selected', isActive ? 'true' : 'false');
        });

        // Show/hide content areas using the correct CSS class
        tabContents.forEach(content => {
            const contentTab = /** @type {HTMLElement} */ (content).dataset['tabContent'];
            const isActive = contentTab === tabId;
            content.classList.toggle('pane-tab-content--hidden', !isActive);
        });

        // Move the catalogue sticky shell (search + nav buttons) into the active
        // tab when switching to Tables, so it stays visible there. Move it back
        // to the catalogue tab for any other tab.
        this.moveCatalogueShellForTab(tabId);

        // Refresh nav button enabled state — back button is force-enabled on Tables.
        this.updateCatalogueNavButtons();
        this.updateCatalogueHomeButton();

        // Initialize Explore tab on first view
        if (tabId === 'explore') {
            this.initializeExplore();
        }

        // Initialize Tables tab on first view
        if (tabId === 'tables') {
            this.initializeTables();
        }

        if (tabId === 'catalogue') {
            this.ensureMobileCatalogueReady();
        }
    }

    /** @param {string} tabId @this {UIControllerThis} */
    moveCatalogueShellForTab(tabId) {
        const shell = /** @type {HtmlRoot} */ (document).querySelector('.catalogue-sticky-shell');
        if (!shell) return;
        if (tabId === 'tables') {
            const tablesContent = /** @type {HtmlRoot} */ (document).querySelector('.pane__content[data-tab-content="tables"]');
            if (tablesContent && shell.parentElement !== tablesContent) {
                tablesContent.insertBefore(shell, tablesContent.firstChild);
            }
        } else {
            const catalogueContent = /** @type {HtmlRoot} */ (document).querySelector('.pane__content[data-tab-content="catalogue"]');
            if (catalogueContent && shell.parentElement !== catalogueContent) {
                // Restore to its original position at the top of the catalogue tab.
                catalogueContent.insertBefore(shell, catalogueContent.firstChild);
            }
        }
    }

    /** @this {UIControllerThis} */
    setupCatalogueReturnTop() {
        const pane = /** @type {ViewElement | null} */ (/** @type {HtmlRoot} */ (document).querySelector('.pane__content[data-tab-content="catalogue"]'));
        if (!pane) return;
        /** @type {UIControllerFields['_cataloguePane']} */ this._cataloguePane = pane;
        pane.addEventListener('scroll', () => this.updateCatalogueHomeButton(), { passive: true });
        // arch-ok R8: moved verbatim from ui-controller.js (R8a), where an unrelated removeEventListener of the same event hid it from C7; giving it this.lifecycle's signal is a follow-up (a behaviour change, out of scope for a verbatim move)
        window.addEventListener('resize', () => this.updateCatalogueHomeButton());
        this.updateCatalogueHomeButton();
    }

    /** @this {UIControllerThis} */
    isOnMainCataloguePage() {
        const listView = document.getElementById('catalogueListView');
        const detailView = document.getElementById('catalogueDetailView');
        return !!listView
            && !!detailView
            && !listView.classList.contains('hidden')
            && detailView.classList.contains('hidden')
            && !this._catalogueBookView;
    }

    /** @this {UIControllerThis} */
    scrollCatalogueToTop() {
        const pane = this._cataloguePane || /** @type {HtmlRoot} */ (document).querySelector('.pane__content[data-tab-content="catalogue"]');
        if (!pane) return;
        pane.scrollTo({ top: 0, behavior: 'smooth' });
    }

    /** @this {UIControllerThis} */
    updateCatalogueHomeButton() {
        const homeBtn = document.getElementById('catalogueHome');
        if (!homeBtn) return;
        const onMain = this.isOnMainCataloguePage();
        homeBtn.classList.toggle('catalogue-home--top', onMain);
        homeBtn.title = onMain ? 'Return to top' : 'Back to main catalogue';
        homeBtn.setAttribute('aria-label', onMain ? 'Return to top' : 'Back to main catalogue');
        homeBtn.innerHTML = onMain
            ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="7 17 12 12 17 17"></polyline><polyline points="7 11 12 6 17 11"></polyline></svg>`
            : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></svg>`;
    }
}
