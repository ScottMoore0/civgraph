/**
 * The Explore tab: its hierarchy, entity info, history and search.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import dataService from '../data-service.js';
import { MAP_COLOURS } from '../views/colours.mjs';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller.js').UIControllerFields} UIControllerFields */
/** @typedef {import('../ui-controller-types.d.ts').MapRecord} MapRecord */
/** @typedef {import('../ui-controller-types.d.ts').HtmlRoot} HtmlRoot */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('../ui-controller-types.d.ts').ExploreHistoryEntry} ExploreHistoryEntry */

export class ExploreTabMethods {
    // ============================================
    // PHASE 7: Explore Tab (Knowledge Graph)
    // ============================================

    /** @this {UIControllerThis} */
    initializeExplore() {
        if (this.exploreInitialized) return;
        /** @type {UIControllerFields['exploreHistory']} */ this.exploreHistory = [];
        /** @type {UIControllerFields['exploreHistoryIndex']} */ this.exploreHistoryIndex = -1;
        this.setupExploreListeners();
        this.renderExploreHierarchy();
        this.exploreInitialized = true;
    }

    /** @this {UIControllerThis} */
    setupExploreListeners() {
        const backBtn = document.getElementById('exploreBack');
        const forwardBtn = document.getElementById('exploreForward');
        const historyBtn = document.getElementById('exploreHistory');
        const homeBtn = document.getElementById('exploreHome');
        const searchInput = /** @type {HTMLInputElement | null} */ (document.getElementById('exploreSearch'));

        if (backBtn) backBtn.addEventListener('click', () => this.exploreGoBack());
        if (forwardBtn) forwardBtn.addEventListener('click', () => this.exploreGoForward());
        if (homeBtn) homeBtn.addEventListener('click', () => this.showExploreHome());

        // History dropdown toggle
        if (historyBtn) {
            historyBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleExploreHistoryDropdown();
            });
        }

        if (searchInput) {
            /** @type {ReturnType<typeof setTimeout> | undefined} */
            let debounce;
            searchInput.addEventListener('input', () => {
                clearTimeout(debounce);
                debounce = setTimeout(() => this.handleExploreSearch(searchInput.value), 200);
            });
        }

        // Close dropdown when clicking outside
        // arch-ok R8: moved verbatim from ui-controller.js (R8a), where an unrelated removeEventListener of the same event hid it from C7; giving it this.lifecycle's signal is a follow-up (a behaviour change, out of scope for a verbatim move)
        document.addEventListener('click', () => {
            this.closeExploreHistoryDropdown();
        });
    }

    /** @this {UIControllerThis} */
    toggleExploreHistoryDropdown() {
        const existing = /** @type {HtmlRoot} */ (document).querySelector('.explore-history-dropdown');
        if (existing) {
            existing.remove();
            return;
        }

        if (this.exploreHistory.length === 0) {
            return; // Nothing to show
        }

        const historyBtn = document.getElementById('exploreHistory');
        if (!historyBtn) return;

        const dropdown = document.createElement('div');
        dropdown.className = 'explore-history-dropdown';
        dropdown.innerHTML = this.exploreHistory.map((entry, idx) => `
            <button class="explore-history-item ${idx === this.exploreHistoryIndex ? 'explore-history-item--current' : ''}" 
                    data-idx="${idx}">
                ${this.getEntityLabel(entry.type, entry.id)}
            </button>
        `).join('');

        // Position near button
        const btnRect = historyBtn.getBoundingClientRect();
        dropdown.style.position = 'absolute';
        dropdown.style.top = (btnRect.bottom + 4) + 'px';
        dropdown.style.left = btnRect.left + 'px';

        document.body.appendChild(dropdown);

        // Add click listeners
        /** @type {NodeListOf<ViewElement>} */ (dropdown.querySelectorAll('.explore-history-item')).forEach(item => {
            item.addEventListener('click', (e) => {
                e.stopPropagation();
                const idx = parseInt(/** @type {string} */ (item.dataset['idx']), 10);
                /** @type {UIControllerFields['exploreHistoryIndex']} */ this.exploreHistoryIndex = idx;
                const { type, id } = /** @type {import("../ui-controller-types.js").ExploreHistoryEntry} */ (this.exploreHistory[idx]);
                this.showEntityInfoWithoutHistory(type, id);
                this.updateExploreNavButtons();
                this.closeExploreHistoryDropdown();
            });
        });
    }

    /** @this {UIControllerThis} */
    closeExploreHistoryDropdown() {
        const existing = /** @type {HtmlRoot} */ (document).querySelector('.explore-history-dropdown');
        if (existing) existing.remove();
    }

    /** @param {string} type @param {string} id @this {UIControllerThis} */
    getEntityLabel(type, id) {
        const data = dataService.getData();
        if (!data) return id;

        if (type === 'category') {
            const cat = (data.categories || []).find(c => c.id === id);
            return cat ? `[cat] ${cat.name}` : id;
        } else if (type === 'class') {
            const cls = (data.classes || []).find(c => c.id === id);
            return cls ? `[class] ${cls.name}` : id;
        } else if (type === 'map') {
            const map = (data.maps || []).find(m => m.id === id);
            return map ? `[map] ${map.name}` : id;
        } else if (type === 'book') {
            const book = (data.books || []).find(b => b.id === id);
            return book ? `[book] ${book.title || book['name']}` : id;
        }
        return id;
    }

    /** @this {UIControllerThis} */
    renderExploreHierarchy() {
        const container = document.getElementById('exploreContent');
        if (!container) return;

        const data = dataService.getData();
        if (!data) {
            container.innerHTML = '<p class="text-muted">Loading...</p>';
            return;
        }

        const { categories, classes, maps, books } = data;

        let html = '<div class="explore-hierarchy">';

        // Categories section
        html += '<div class="explore-section"><h3 class="explore-section__title">Categories</h3>';
        (categories || []).forEach(cat => {
            const mapCount = (maps || []).filter(m => m.category === cat.id).length;
            html += `<div class="explore-item explore-item--category" data-type="category" data-id="${cat.id}">
                <span class="explore-item__icon">${cat.icon || '[cat]'}</span>
                <span class="explore-item__name">${this.escapeHtml(cat.name)}</span>
                <span class="explore-item__count">${mapCount}</span>
            </div>`;
        });
        html += '</div>';

        // Classes section
        html += '<div class="explore-section"><h3 class="explore-section__title">Classes</h3>';
        (classes || []).slice(0, 10).forEach(cls => {
            html += `<div class="explore-item explore-item--class" data-type="class" data-id="${cls.id}">
                <span class="explore-item__icon">[class]</span>
                <span class="explore-item__name">${this.escapeHtml(cls.name)}</span>
                <span class="explore-item__count">${(cls.maps || []).length}</span>
            </div>`;
        });
        if ((classes || []).length > 10) {
            html += `<div class="explore-item explore-item--more">...and ${classes.length - 10} more classes</div>`;
        }
        html += '</div>';

        // Recent maps
        html += '<div class="explore-section"><h3 class="explore-section__title">Featured Maps</h3>';
        (maps || []).filter(m => m.featured).slice(0, 8).forEach(map => {
            html += `<div class="explore-item explore-item--map" data-type="map" data-id="${map.id}">
                <span class="explore-item__color" style="background: ${map.style?.['color'] || MAP_COLOURS.swatch}"></span>
                <span class="explore-item__name">${this.escapeHtml(map.name)}</span>
            </div>`;
        });
        html += '</div>';

        // Books section
        if ((books || []).length > 0) {
            html += '<div class="explore-section"><h3 class="explore-section__title">Books</h3>';
            books.slice(0, 5).forEach(book => {
                html += `<div class="explore-item explore-item--book" data-type="book" data-id="${book.id}">
                    <span class="explore-item__icon">[book]</span>
                    <span class="explore-item__name">${this.escapeHtml(book.title || book['name'])}</span>
                </div>`;
            });
            html += '</div>';
        }

        html += '</div>';
        container.innerHTML = html;

        // Add click listeners
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.explore-item[data-type]')).forEach(item => {
            item.addEventListener('click', () => {
                const type = /** @type {string} */ (item.dataset['type']);
                const id = /** @type {string} */ (item.dataset['id']);
                this.showEntityInfo(type, id);
            });
        });
    }

    /** @param {string} type @param {string} id @this {UIControllerThis} */
    showEntityInfo(type, id) {
        const container = document.getElementById('exploreContent');
        if (!container) return;

        // Push to history
        /** @type {UIControllerFields['exploreHistory']} */ this.exploreHistory = this.exploreHistory.slice(0, this.exploreHistoryIndex + 1);
        this.exploreHistory.push({ type, id });
        /** @type {UIControllerFields['exploreHistoryIndex']} */ this.exploreHistoryIndex = this.exploreHistory.length - 1;
        this.updateExploreNavButtons();

        let html = '<div class="explore-detail">';

        // Back button header
        html += `<div class="explore-detail__header">
            <button class="explore-detail__back" onclick="uiController.showExploreHome()">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M19 12H5M12 19l-7-7 7-7"/>
                </svg>
                Back to Explore
            </button>
        </div>`;

        if (type === 'category') {
            const categories = dataService.getMapCategories();
            const cat = categories.find(c => c.id === id);
            if (cat) {
                const maps = dataService.getMapsByCategory(id);
                html += `<div class="explore-detail__hero explore-detail__hero--category">
                    <span class="explore-detail__icon">${cat.icon || '[cat]'}</span>
                    <h2 class="explore-detail__title">${this.escapeHtml(cat.name)}</h2>
                    <p class="explore-detail__subtitle">${maps.length} ${maps.length === 1 ? 'map' : 'maps'} in this category</p>
                </div>`;

                if (cat.description) {
                    html += `<div class="explore-detail__card">
                        <p class="explore-detail__desc">${this.escapeHtml(cat.description)}</p>
                    </div>`;
                }

                html += `<div class="explore-detail__section">
                    <h3 class="explore-detail__section-title">Maps</h3>
                    <div class="explore-detail__grid">`;
                maps.forEach(map => {
                    html += `<div class="explore-detail__item" data-type="map" data-id="${map.id}">
                        <span class="explore-detail__color" style="background: ${map.style?.['color'] || MAP_COLOURS.swatch}"></span>
                        <span class="explore-detail__item-name">${this.escapeHtml(map.name)}</span>
                        ${map.date ? `<span class="explore-detail__item-date">${this.formatMapDate(map.date, map)}</span>` : ''}
                    </div>`;
                });
                html += '</div></div>';
            }
        } else if (type === 'class') {
            const classes = dataService.getClasses();
            const cls = classes.find(c => c.id === id);
            if (cls) {
                // filter(Boolean) keeps the maps found.
                const clsMaps = /** @type {MapRecord[]} */ ((cls.maps || []).map(mid => /** @type {MapRecord | undefined} */ (dataService.getMapById(mid))).filter(Boolean));
                html += `<div class="explore-detail__hero explore-detail__hero--class">
                    <span class="explore-detail__icon">[class]</span>
                    <h2 class="explore-detail__title">${this.escapeHtml(cls.name)}</h2>
                    <p class="explore-detail__subtitle">${clsMaps.length} ${clsMaps.length === 1 ? 'map' : 'maps'} in this class</p>
                </div>`;

                if (cls.scope) {
                    html += `<div class="explore-detail__card">
                        <div class="explore-detail__meta-row">
                            <span class="explore-detail__label">Scope</span>
                            <span class="explore-detail__value">${this.escapeHtml(cls.scope)}</span>
                        </div>
                    </div>`;
                }

                html += `<div class="explore-detail__section">
                    <h3 class="explore-detail__section-title">Maps in Class</h3>
                    <div class="explore-detail__grid">`;
                clsMaps.forEach(map => {
                    html += `<div class="explore-detail__item" data-type="map" data-id="${map.id}">
                        <span class="explore-detail__color" style="background: ${map.style?.color || MAP_COLOURS.swatch}"></span>
                        <span class="explore-detail__item-name">${this.escapeHtml(map.name)}</span>
                        ${map.date ? `<span class="explore-detail__item-date">${this.formatMapDate(map.date, map)}</span>` : ''}
                    </div>`;
                });
                html += '</div></div>';
            }
        } else if (type === 'map') {
            const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(id));
            if (map) {
                html += `<div class="explore-detail__hero explore-detail__hero--map">
                    <span class="explore-detail__color-large" style="background: ${map.style?.color || MAP_COLOURS.swatch}"></span>
                    <h2 class="explore-detail__title">${this.escapeHtml(map.name)}</h2>
                    ${map.date ? `<p class="explore-detail__subtitle">${this.formatMapDate(map.date, map)}</p>` : ''}
                </div>`;

                // Action button
                const mapLoaded = this.getMapIdsFromURL().includes(map.id);
                html += `<div class="explore-detail__actions">
                    <button class="btn btn--primary btn--lg" data-explore-map-toggle="${map.id}">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            ${mapLoaded ? '<path d="M18 6L6 18M6 6l12 12"/>' : '<polygon points="5 3 19 12 5 21 5 3"/>'}
                        </svg>
                        ${mapLoaded ? 'Unload Map' : 'Load Map'}
                    </button>
                </div>`;

                // Metadata card
                html += '<div class="explore-detail__card">';
                if (map.provider && map.provider.length > 0) {
                    html += `<div class="explore-detail__meta-row">
                        <span class="explore-detail__label">Provider</span>
                        <span class="explore-detail__value">${this.escapeHtml(map.provider.join(', '))}</span>
                    </div>`;
                }
                if (map.category) {
                    html += `<div class="explore-detail__meta-row">
                        <span class="explore-detail__label">Category</span>
                        <span class="explore-detail__value explore-detail__link" data-type="category" data-id="${map.category}">${this.escapeHtml(map.category)}</span>
                    </div>`;
                }
                if (map.labelProperty) {
                    html += `<div class="explore-detail__meta-row">
                        <span class="explore-detail__label">Label Field</span>
                        <span class="explore-detail__value"><code>${this.escapeHtml(map.labelProperty)}</code></span>
                    </div>`;
                }
                html += '</div>';

                // Keywords
                if (map.keywords && map.keywords.length > 0) {
                    html += `<div class="explore-detail__section">
                        <h3 class="explore-detail__section-title">Keywords</h3>
                        <div class="explore-detail__tags">
                            ${map.keywords.map(k => `<span class="explore-detail__tag">${this.escapeHtml(k)}</span>`).join('')}
                        </div>
                    </div>`;
                }

                // Variants
                if (map.variants && map.variants.length > 0) {
                    html += `<div class="explore-detail__section">
                        <h3 class="explore-detail__section-title">Variants (${map.variants.length})</h3>
                        <div class="explore-detail__grid">`;
                    map.variants.forEach(v => {
                        html += `<div class="explore-detail__item" data-type="map" data-id="${v.id}">
                            <span class="explore-detail__item-name">${this.escapeHtml(v.label || v.id)}</span>
                        </div>`;
                    });
                    html += '</div></div>';
                }
            }
        } else if (type === 'book') {
            const book = dataService.getBookById(id);
            if (book) {
                html += `<div class="explore-detail__hero explore-detail__hero--book">
                    <span class="explore-detail__icon">[book]</span>
                    <h2 class="explore-detail__title">${this.escapeHtml(book.title || book['name'])}</h2>
                    ${book['year'] ? `<p class="explore-detail__subtitle">${book['year']}</p>` : ''}
                </div>`;

                html += '<div class="explore-detail__card">';
                if (book.authors && book.authors.length > 0) {
                    html += `<div class="explore-detail__meta-row">
                        <span class="explore-detail__label">Authors</span>
                        <span class="explore-detail__value">${this.escapeHtml(book.authors.join(', '))}</span>
                    </div>`;
                }
                if (book['publisher']) {
                    html += `<div class="explore-detail__meta-row">
                        <span class="explore-detail__label">Publisher</span>
                        <span class="explore-detail__value">${this.escapeHtml(book['publisher'])}</span>
                    </div>`;
                }
                html += '</div>';

                if (book['description']) {
                    html += `<div class="explore-detail__section">
                        <p class="explore-detail__desc">${this.escapeHtml(book['description'])}</p>
                    </div>`;
                }
            }
        }

        html += '</div>';
        container.innerHTML = html;

        // Add link listeners for all clickable items
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.explore-detail__item[data-type], .explore-detail__link[data-type]')).forEach(link => {
            link.addEventListener('click', () => {
                this.showEntityInfo(/** @type {string} */ (link.dataset['type']), /** @type {string} */ (link.dataset['id']));
            });
        });
        const exploreMapToggle = container.querySelector('[data-explore-map-toggle]');
        if (exploreMapToggle) {
            exploreMapToggle.addEventListener('click', async () => {
                // The toggle was found by this attribute.
                const mapId = /** @type {string} */ (exploreMapToggle.getAttribute('data-explore-map-toggle'));
                const loadedIds = this.getMapIdsFromURL();
                if (loadedIds.includes(mapId)) {
                    if (this.onMapUnload) this.onMapUnload(mapId);
                    this.showEntityInfoWithoutHistory('map', mapId);
                    return;
                }
                if (this.onMapLoad) await this.onMapLoad(mapId);
                this.showEntityInfoWithoutHistory('map', mapId);
            });
        }
    }

    /** @this {UIControllerThis} */
    exploreGoBack() {
        if (this.exploreHistoryIndex > 0) {
            this.exploreHistoryIndex--;
            const { type, id } = /** @type {import("../ui-controller-types.js").ExploreHistoryEntry} */ (this.exploreHistory[this.exploreHistoryIndex]);
            // Don't push to history when navigating back
            const container = document.getElementById('exploreContent');
            if (container) this.showEntityInfoWithoutHistory(type, id);
            this.updateExploreNavButtons();
        } else {
            this.showExploreHome();
        }
    }

    /** @this {UIControllerThis} */
    exploreGoForward() {
        if (this.exploreHistoryIndex < this.exploreHistory.length - 1) {
            this.exploreHistoryIndex++;
            const { type, id } = /** @type {import("../ui-controller-types.js").ExploreHistoryEntry} */ (this.exploreHistory[this.exploreHistoryIndex]);
            this.showEntityInfoWithoutHistory(type, id);
            this.updateExploreNavButtons();
        }
    }

    /** @param {string} type @param {string} id @this {UIControllerThis} */
    showEntityInfoWithoutHistory(type, id) {
        // Same as showEntityInfo but doesn't modify history
        const container = document.getElementById('exploreContent');
        if (!container) return;
        // Simplified - just show the entity
        this.showEntityInfo(type, id);
        // Pop the duplicate entry we just added
        this.exploreHistory.pop();
        this.exploreHistoryIndex--;
    }

    /** @this {UIControllerThis} */
    showExploreHome() {
        this.renderExploreHierarchy();
        /** @type {UIControllerFields['exploreHistory']} */ this.exploreHistory = [];
        /** @type {UIControllerFields['exploreHistoryIndex']} */ this.exploreHistoryIndex = -1;
        this.updateExploreNavButtons();
    }

    /** @this {UIControllerThis} */
    updateExploreNavButtons() {
        const backBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('exploreBack'));
        const forwardBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('exploreForward'));
        if (backBtn) backBtn.disabled = this.exploreHistoryIndex <= 0;
        if (forwardBtn) forwardBtn.disabled = this.exploreHistoryIndex >= this.exploreHistory.length - 1;
    }

    /** @param {string} query @this {UIControllerThis} */
    handleExploreSearch(query) {
        const container = document.getElementById('exploreContent');
        if (!container) return;

        if (!query || query.trim().length < 2) {
            this.renderExploreHierarchy();
            return;
        }

        const q = query.toLowerCase().trim();
        const data = dataService.getData();
        if (!data) return;

        /** @type {Array<{ type: string, item: { id: string }, name: unknown, icon?: string, color?: unknown }>} */
        const results = [];

        // Search categories
        (data.categories || []).forEach(cat => {
            if (cat.name.toLowerCase().includes(q) || cat.id.includes(q)) {
                results.push({ type: 'category', item: cat, name: cat.name, icon: cat.icon || '[cat]' });
            }
        });

        // Search classes
        (data.classes || []).forEach(cls => {
            if (cls.name.toLowerCase().includes(q) || cls.id.includes(q)) {
                results.push({ type: 'class', item: cls, name: cls.name, icon: '[class]' });
            }
        });

        // Search maps
        (data.maps || []).forEach(map => {
            const searchText = [map.name, map.id, ...(map.keywords || [])].join(' ').toLowerCase();
            if (searchText.includes(q)) {
                results.push({ type: 'map', item: map, name: map.name, color: map.style?.['color'] });
            }
        });

        // Search books
        (data.books || []).forEach(book => {
            const searchText = [book.title || book['name'], book.id, ...(book.keywords || [])].join(' ').toLowerCase();
            if (searchText.includes(q)) {
                results.push({ type: 'book', item: book, name: book.title || book['name'], icon: '[book]' });
            }
        });

        // Render results
        let html = `<div class="explore-search-results"><h3>Search results for "${this.escapeHtml(query)}" (${results.length})</h3>`;
        if (results.length === 0) {
            html += '<p class="text-muted">No results found.</p>';
        } else {
            results.slice(0, 50).forEach(r => {
                html += `<div class="explore-item explore-item--${r.type}" data-type="${r.type}" data-id="${r.item.id}">
                    ${r.color ? `<span class="explore-item__color" style="background: ${r.color}"></span>` : `<span class="explore-item__icon">${r.icon || ''}</span>`}
                    <span class="explore-item__name">${this.escapeHtml(r.name)}</span>
                    <span class="explore-item__type">${r.type}</span>
                </div>`;
            });
        }
        html += '</div>';
        container.innerHTML = html;

        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.explore-item[data-type]')).forEach(item => {
            item.addEventListener('click', () => {
                this.showEntityInfo(/** @type {string} */ (item.dataset['type']), /** @type {string} */ (item.dataset['id']));
            });
        });
    }
}
