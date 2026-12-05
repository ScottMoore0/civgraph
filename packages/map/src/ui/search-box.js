/**
 * The search box: autocomplete over maps and features, address and postcode lookup, the spatial
 * intersection, and the address suggestions.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import dataService from '../data-service.js';
import featureLoader from '../feature-loader.js';
import { MAP_COLOURS } from '../views/colours.mjs';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller.js').UIControllerFields} UIControllerFields */
/** @typedef {import('../ui-controller-types.d.ts').MapRecord} MapRecord */
/** @typedef {import('../ui-controller-types.d.ts').HtmlRoot} HtmlRoot */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('../ui-controller-types.d.ts').FeatureSearchResult} FeatureSearchResult */
/** @typedef {import('../ui-controller-types.d.ts').NominatimPlace} NominatimPlace */
/** @typedef {import('../ui-controller-types.d.ts').SearchIndexItem} SearchIndexItem */
/** @typedef {import('../ui-controller-types.d.ts').IntersectionItem} IntersectionItem */
/** @typedef {import('../globals.d.ts').FuseResult<SearchIndexItem>} SearchIndexResult */

export class SearchBoxMethods {
    // ============================================
    // Search & Discovery (Step 1)
    // ============================================

    /** @this {UIControllerThis} */
    setupSearch() {
        const searchInput = /** @type {HTMLInputElement | null} */ (document.getElementById('searchInput'));
        const searchClear = document.getElementById('searchClear');
        const autocomplete = document.getElementById('searchAutocomplete');

        if (!searchInput) return;

        // Initialize Fuse.js with weighted search
        this.initializeFuse();

        /** @type {ReturnType<typeof setTimeout> | undefined} */
        let debounceTimer;
        searchInput.addEventListener('input', (e) => {
            const query = /** @type {HTMLInputElement} */ (e.target).value.trim();
            clearTimeout(debounceTimer);

            // Show/hide clear button
            if (searchClear) {
                searchClear.classList.toggle('visible', query.length > 0);
            }

            // A search started from a party, person or map page shows its results: they render in
            // the list view, and the page stayed over them until Home was pressed (UX review
            // 2026-10-31, H7). The list is a step of its own, so Back returns to the page.
            if (query.length > 0 && !document.getElementById('catalogueDetailView')?.classList.contains('hidden')) {
                this.showCatalogueListView(true);
            }

            if (query.length < 1) {
                this.hideAutocomplete();
                if (this.onSearch) this.onSearch('');
                return;
            }

            // T1-03: 60ms meant a nine-character query fired nine searches, and with the
            // live region now on the summary that is nine announcements. 280ms collapses
            // normal typing into one or two, which is the point of the debounce; it is
            // still well inside the threshold where the field feels responsive.
            debounceTimer = setTimeout(() => {
                this.performSearch(query);
            }, 280);
        });

        // Clear button
        if (searchClear) {
            searchClear.addEventListener('click', () => {
                searchInput.value = '';
                searchClear.classList.remove('visible');
                this.hideAutocomplete();
                if (this.onSearch) this.onSearch('');
            });
        }

        // Handle autocomplete selection
        if (autocomplete) {
            autocomplete.addEventListener('click', (e) => {
                const item = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('.search-autocomplete__item'));
                if (!item) return;
                const type = /** @type {string} */ (item.dataset['type']);
                if (type === 'feature') {
                    const bboxNums = (item.dataset['bbox'] || '').split(',').map(Number).filter(n => Number.isFinite(n));
                    const bbox = bboxNums.length === 4 ? bboxNums : null;
                    const mapId = item.dataset['mapId'];
                    const featureId = /** @type {string} */ (item.dataset['featureId']);
                    const featureName = item.dataset['featureName'] || featureId || '';
                    if (mapId) {
                        this.zoomToFeature(bbox, mapId, featureId, featureName);
                    }
                } else if (type === 'address') {
                    const lat = parseFloat(/** @type {string} */ (item.dataset['lat']));
                    const lon = parseFloat(/** @type {string} */ (item.dataset['lon']));
                    const name = item.dataset['name'] || '';
                    if (Number.isFinite(lat) && Number.isFinite(lon)) {
                        this.handleAddressSelection(lat, lon, name);
                    }
                } else {
                    const id = /** @type {string} */ (item.dataset['id']);
                    this.handleSearchSelection(type, id);
                }
                this.hideAutocomplete();
                searchInput.value = '';
                if (searchClear) searchClear.classList.remove('visible');
            });
        }

        // Close autocomplete on outside click
        // arch-ok R8: moved verbatim from ui-controller.js (R8a), where an unrelated removeEventListener of the same event hid it from C7; giving it this.lifecycle's signal is a follow-up (a behaviour change, out of scope for a verbatim move)
        document.addEventListener('click', (e) => {
            if (!/** @type {Element} */ (e.target).closest('.search-input')) {
                this.hideAutocomplete();
            }
        });

        // Keyboard navigation
        searchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                this.hideAutocomplete();
                searchInput.blur();
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                this.navigateAutocomplete(e.key === 'ArrowDown' ? 1 : -1);
            } else if (e.key === 'Enter') {
                e.preventDefault();
                // 1. Arrow-key selected an item — commit it
                const selected = /** @type {HTMLElement | null | undefined} */ (autocomplete?.querySelector('.search-autocomplete__item--selected'));
                if (selected) {
                    selected.click();
                    return;
                }
                // 2. Dropdown already has results — commit the top (most relevant) one
                const firstItem = /** @type {HTMLElement | null | undefined} */ (autocomplete?.querySelector('.search-autocomplete__item'));
                if (firstItem) {
                    firstItem.click();
                    return;
                }
                // 3. No results yet (debounce hasn't fired) — force an immediate search
                //    and then commit the top result
                const query = searchInput.value.trim();
                if (query.length >= 1) {
                    clearTimeout(debounceTimer);
                    Promise.resolve(this.performSearch(query)).then(() => {
                        const first = /** @type {HTMLElement | null | undefined} */ (autocomplete?.querySelector('.search-autocomplete__item'));
                        if (first) first.click();
                    });
                }
            }
        });
    }

    /** @this {UIControllerThis} */
    initializeFuse() {
        const data = dataService.getData();
        if (!data) return;

        /** @type {SearchIndexItem[]} */
        const searchItems = [];

        // Add maps
        (data.maps || []).forEach(map => {
            if (!map.hidden) {
                searchItems.push({
                    type: 'map',
                    id: map.id,
                    name: map.name,
                    keywords: (map.keywords || []).join(' '),
                    provider: (map.provider || []).join(' '),
                    category: map.category || ''
                });
            }
        });

        // Add classes
        (data.classes || []).forEach(cls => {
            searchItems.push({
                type: 'class',
                id: cls.id,
                name: cls.name,
                keywords: '',
                provider: '',
                category: ''
            });
        });

        // Add categories
        (data.categories || []).forEach(cat => {
            searchItems.push({
                type: 'category',
                id: cat.id,
                name: cat.name,
                keywords: '',
                provider: '',
                category: ''
            });
        });

        // Configure Fuse with weighted fields
        /** @type {import('../globals.d.ts').FuseIndex<SearchIndexItem> | null | undefined} */
        this.fuse = new Fuse(searchItems, {
            keys: [
                { name: 'name', weight: 2.0 },
                { name: 'keywords', weight: 1.5 },
                { name: 'provider', weight: 1.0 },
                { name: 'category', weight: 0.5 }
            ],
            threshold: 0.3,
            includeMatches: true,
            minMatchCharLength: 2
        });

        this.searchItems = searchItems;
    }

    /** @param {string} query @returns {Promise<string[] | void>} (the app's search, set by search.js, answers the ids it found) @this {UIControllerThis} */
    async performSearch(query) {
        if (!this.fuse) {
            this.initializeFuse();
            if (!this.fuse) return;
        }

        const shouldLookupAddresses = query.length >= 3;
        const [results, featureResults, addressResults] = await Promise.all([
            Promise.resolve(this.fuse.search(query, { limit: 8 })),
            this.searchFeatures(query).catch(() => []),
            shouldLookupAddresses
                ? this.searchAddressSuggestions(query, 5).catch(() => [])
                : Promise.resolve([])
        ]);
        this.renderCombinedAutocomplete(results, featureResults, addressResults, query);

        // Notify app for filtering
        if (this.onSearch) this.onSearch(query);
    }

    /** @param {SearchIndexResult[]} results @param {FeatureSearchResult[]} featureResults @param {NominatimPlace[]} addressResults @param {string} query @this {UIControllerThis} */
    renderCombinedAutocomplete(results, featureResults, addressResults, query) {
        const autocomplete = document.getElementById('searchAutocomplete');
        if (!autocomplete) return;

        const sections = [];
        if (featureResults.length > 0) {
            const featureHtml = featureResults.slice(0, 50).map(result => {
                // Resolve display name via getMapById so hidden maps and
                // variant-only maps still get a human-readable layer label.
                const mapConfig = /** @type {MapRecord | undefined} */ (dataService.getMapById(result.mapId));
                const mapName = mapConfig?.name || result.mapId;
                const colour = mapConfig?.style?.color || MAP_COLOURS.layer;
                const thumb = this._buildFeatureLocatorSvg(result.bbox, colour);
                return `<div class="search-autocomplete__item search-autocomplete__item--feature"
                         data-type="feature"
                         data-feature-id="${this.escapeHtml(String(result.id))}"
                         data-feature-name="${this.escapeHtml(String(result.name || ''))}"
                         data-map-id="${this.escapeHtml(String(result.mapId || ''))}"
                         data-bbox="${(result.bbox || []).join(',')}">
                    <span class="search-autocomplete__feature-thumb" aria-hidden="true">${thumb}</span>
                    <div class="search-autocomplete__content">
                        <span class="search-autocomplete__name">${this.highlightText(result.name, query)}</span>
                        <span class="search-autocomplete__meta">${this.escapeHtml(mapName)}</span>
                    </div>
                </div>`;
            }).join('');
            sections.push(`<div class="search-autocomplete__section-header">Features</div>${featureHtml}`);
        }

        if (results.length > 0) {
            const mapHtml = results.map(result => {
                const item = result.item;
                const highlightedName = this.highlightMatches(item.name, result.matches);
                return `<div class="search-autocomplete__item" data-type="${item.type}" data-id="${item.id}">
                    <span class="search-autocomplete__icon" aria-hidden="true">${this.getSearchTypeIconSvg(item.type)}</span>
                    <div class="search-autocomplete__content">
                        <span class="search-autocomplete__name">${highlightedName}</span>
                        ${item.category ? `<span class="search-autocomplete__meta">${item.category}</span>` : ''}
                    </div>
                </div>`;
            }).join('');
            sections.push(`<div class="search-autocomplete__section-header">Maps</div>${mapHtml}`);
        }

        if (addressResults.length > 0) {
            const addressHtml = addressResults.map(result => {
                const displayName = this.buildAddressDisplayName(result);
                const placeType = (result.type || '').replace(/_/g, ' ');
                return `<div class="search-autocomplete__item search-autocomplete__item--address"
                         data-type="address"
                         data-lat="${result.lat}"
                         data-lon="${result.lon}"
                         data-name="${this.escapeHtml(displayName)}">
                    <span class="search-autocomplete__icon" aria-hidden="true">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                            <circle cx="12" cy="10" r="3" />
                        </svg>
                    </span>
                    <div class="search-autocomplete__content">
                        <span class="search-autocomplete__name">${this.highlightText(displayName, query)}</span>
                        ${placeType ? `<span class="search-autocomplete__meta">${this.escapeHtml(placeType)}</span>` : ''}
                    </div>
                </div>`;
            }).join('');
            sections.push(`<div class="search-autocomplete__section-header">Places</div>${addressHtml}`);
        }

        if (sections.length === 0) {
            autocomplete.innerHTML = '<div class="search-autocomplete__empty">No maps, features, or places found</div>';
            autocomplete.classList.remove('hidden');
            return;
        }
        autocomplete.innerHTML = sections.join('');
        autocomplete.classList.remove('hidden');
    }

    /** @param {string} query @this {UIControllerThis} */
    isAddressQuery(query) {
        // Check for postcode pattern (UK format)
        const postcodePattern = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;
        // Check for address-like patterns (contains numbers and common suffixes)
        const addressPattern = /\d+\s+(road|street|avenue|lane|drive|place|close|way|court|gardens|park|terrace|crescent)/i;

        return postcodePattern.test(query) || addressPattern.test(query) || query.includes(',');
    }

    /** @param {SearchIndexResult[]} results @param {string} _query @this {UIControllerThis} */
    renderAutocomplete(results, _query) {
        const autocomplete = document.getElementById('searchAutocomplete');
        if (!autocomplete) return;

        if (results.length === 0) {
            autocomplete.innerHTML = '<div class="search-autocomplete__empty">No maps found</div>';
            autocomplete.classList.remove('hidden');
            return;
        }

        const html = results.map(result => {
            const item = result.item;
            const highlightedName = this.highlightMatches(item.name, result.matches);

            return `<div class="search-autocomplete__item" data-type="${item.type}" data-id="${item.id}">
                <span class="search-autocomplete__icon">${this.getSearchTypeIconSvg(item.type)}</span>
                <div class="search-autocomplete__content">
                    <span class="search-autocomplete__name">${highlightedName}</span>
                    ${item.category ? `<span class="search-autocomplete__meta">${item.category}</span>` : ''}
                </div>
            </div>`;
        }).join('');

        autocomplete.innerHTML = html;
        autocomplete.classList.remove('hidden');
        autocomplete.classList.remove('hidden');
    }

    /** @param {string} text @param {SearchIndexResult['matches']} matches @this {UIControllerThis} */
    highlightMatches(text, matches) {
        if (!matches || matches.length === 0) return this.escapeHtml(text);

        const nameMatch = matches.find(m => m.key === 'name');
        if (!nameMatch) return this.escapeHtml(text);

        let result = '';
        let lastIndex = 0;

        nameMatch.indices.forEach(([start, end]) => {
            result += this.escapeHtml(text.slice(lastIndex, start));
            result += `<mark>${this.escapeHtml(text.slice(start, end + 1))}</mark>`;
            lastIndex = end + 1;
        });
        result += this.escapeHtml(text.slice(lastIndex));

        return result;
    }

    /** @this {UIControllerThis} */
    hideAutocomplete() {
        const autocomplete = document.getElementById('searchAutocomplete');
        if (autocomplete) {
            autocomplete.classList.add('hidden');
        }
    }

    /** @param {number} direction @this {UIControllerThis} */
    navigateAutocomplete(direction) {
        const autocomplete = document.getElementById('searchAutocomplete');
        if (!autocomplete || autocomplete.classList.contains('hidden')) return;

        const items = Array.from(autocomplete.querySelectorAll('.search-autocomplete__item'));
        if (items.length === 0) return;

        const currentIndex = items.findIndex(i => i.classList.contains('search-autocomplete__item--selected'));
        let newIndex;

        if (currentIndex === -1) {
            newIndex = direction === 1 ? 0 : items.length - 1;
        } else {
            /** @type {Element} */ (items[currentIndex]).classList.remove('search-autocomplete__item--selected');
            newIndex = (currentIndex + direction + items.length) % items.length;
        }

        /** @type {Element} */ (items[newIndex]).classList.add('search-autocomplete__item--selected');
        /** @type {Element} */ (items[newIndex]).scrollIntoView({ block: 'nearest' });
    }

    /** @param {string} type @param {string} id @this {UIControllerThis} */
    handleSearchSelection(type, id) {
        if (type === 'map') {
            if (this.onMapLoad) this.onMapLoad(id);
        } else if (type === 'class') {
            // Scroll to class card
            const classCard = /** @type {HtmlRoot} */ (document).querySelector(`.map-card--class[data-class-id="${id}"]`);
            if (classCard) {
                classCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
                classCard.classList.add('highlight');
                setTimeout(() => classCard.classList.remove('highlight'), 2000);
            }
        } else if (type === 'category') {
            // Filter by category
            if (this.onCategoryChange) this.onCategoryChange(id);
        }
    }

    // ============================================
    // Address/Postcode Geocoding (Step 2)
    // ============================================

    /** @param {string} query @this {UIControllerThis} */
    async performAddressSearch(query) {
        const autocomplete = document.getElementById('searchAutocomplete');

        // Show loading state in autocomplete
        if (autocomplete) {
            autocomplete.innerHTML = '<div class="search-autocomplete__loading">Searching addresses...</div>';
            autocomplete.classList.remove('hidden');
        }

        try {
            // Use Nominatim API (OpenStreetMap)
            const encoded = encodeURIComponent(query + ', Northern Ireland, UK');
            const response = await fetch(
                `https://nominatim.openstreetmap.org/search?q=${encoded}&format=json&addressdetails=1&limit=5&countrycodes=gb`,
                { headers: { 'Accept': 'application/json' } }
            );

            if (!response.ok) throw new Error('Geocoding failed');

            /** @type {NominatimPlace[]} */
            const results = await response.json();

            if (results.length === 0) {
                if (autocomplete) {
                    autocomplete.innerHTML = '<div class="search-autocomplete__empty">No addresses found</div>';
                }
                return;
            }

            this.renderAddressResults(results);

        } catch (error) {
            console.error('[UIController] Address search error:', error);
            if (autocomplete) {
                autocomplete.innerHTML = '<div class="search-autocomplete__empty">Address search unavailable</div>';
            }
        }
    }

    /** @param {NominatimPlace[]} results @this {UIControllerThis} */
    renderAddressResults(results) {
        const autocomplete = document.getElementById('searchAutocomplete');
        if (!autocomplete) return;

        const html = results.map(result => {
            const displayName = /** @type {string} */ (result.display_name).split(',').slice(0, 3).join(', ');
            const type = result.type || 'place';

            return `<div class="search-autocomplete__item search-autocomplete__item--address" 
                         data-type="address" 
                         data-lat="${result.lat}" 
                         data-lon="${result.lon}"
                         data-name="${this.escapeHtml(displayName)}">
                <span class="search-autocomplete__icon">&#128269;</span>
                <div class="search-autocomplete__content">
                    <span class="search-autocomplete__name">${this.escapeHtml(displayName)}</span>
                    <span class="search-autocomplete__meta">${type}</span>
                </div>
            </div>`;
        }).join('');

        autocomplete.innerHTML = html;
        autocomplete.classList.remove('hidden');

        // Add click handlers for address results
        /** @type {NodeListOf<ViewElement>} */ (autocomplete.querySelectorAll('.search-autocomplete__item--address')).forEach(item => {
            item.addEventListener('click', () => {
                const lat = parseFloat(/** @type {string} */ (item.dataset['lat']));
                const lon = parseFloat(/** @type {string} */ (item.dataset['lon']));
                const name = /** @type {string} */ (item.dataset['name']);
                this.handleAddressSelection(lat, lon, name);
                this.hideAutocomplete();
            });
        });
    }

    /** @param {number} lat @param {number} lon @param {string} name @this {UIControllerThis} */
    handleAddressSelection(lat, lon, name) {
        // Notify map controller to zoom to location
        if (this.onAddressSelect) {
            this.onAddressSelect(lat, lon, name);
        }

        // Also check what layers contain this point
        this.checkSpatialIntersection(lat, lon, name);
    }

    /** @param {number} lat @param {number} lon @param {string} name @this {UIControllerThis} */
    async checkSpatialIntersection(lat, lon, name) {
        const addressResults = document.getElementById('addressResults');
        if (!addressResults) return;

        // Show the address results panel
        addressResults.classList.remove('hidden');
        addressResults.innerHTML = `
            <div class="address-results__header">
                <h4>&#128269; ${this.escapeHtml(name)}</h4>
                <button class="address-results__close" title="Close">&times;</button>
            </div>
            <div class="address-results__content">
                <p class="text-muted text-sm">Checking loaded boundaries...</p>
            </div>
        `;

        // Close button handler
        addressResults.querySelector('.address-results__close')?.addEventListener('click', () => {
            addressResults.classList.add('hidden');
            this.removeAddressMarker();
        });

        // Request intersection check from map controller
        if (this.onCheckIntersection) {
            const intersections = await this.onCheckIntersection(lat, lon);
            this.renderIntersectionResults(intersections, lat, lon);
        }
    }

    /** @param {IntersectionItem[]} intersections @param {number} _lat @param {number} _lon @this {UIControllerThis} */
    renderIntersectionResults(intersections, _lat, _lon) {
        const addressResults = document.getElementById('addressResults');
        const contentEl = addressResults?.querySelector('.address-results__content');
        if (!contentEl) return;

        if (!intersections || intersections.length === 0) {
            contentEl.innerHTML = '<p class="text-muted text-sm">No loaded boundaries contain this location. Load some maps to see which areas include this address.</p>';
            return;
        }

        const html = `
            <p class="text-sm mb-2">This location is within:</p>
            <ul class="address-results__list">
                ${intersections.map(item => `
                    <li class="address-results__item">
                        <span class="address-results__color" style="background: ${item.color || MAP_COLOURS.swatch}"></span>
                        <span class="address-results__name">${this.escapeHtml(item.featureName)}</span>
                        <span class="address-results__layer">${this.escapeHtml(item.mapName)}</span>
                    </li>
                `).join('')}
            </ul>
        `;

        contentEl.innerHTML = html;
    }

    /** @this {UIControllerThis} */
    removeAddressMarker() {
        if (this.onRemoveAddressMarker) {
            this.onRemoveAddressMarker();
        }
    }

    // ============================================
    // Global Entity Search - Spatial Index (Step 10)
    // ============================================

    /** @this {UIControllerThis} */
    async loadSpatialIndex() {
        // Delegate to featureLoader — avoids duplicating the 15 MB fetch
        await featureLoader.ensureInitialized();
        return { features: featureLoader.spatialIndex || [] };
    }

    /** @param {string} query @param {number} [limit] @returns {Promise<NominatimPlace[]>} @this {UIControllerThis} */
    async searchAddressSuggestions(query, limit = 5) {
        if (!query || query.trim().length < 3) return [];

        if (this._searchAddressAbortController) {
            this._searchAddressAbortController.abort();
        }
        /** @type {UIControllerFields['_searchAddressAbortController']} */ this._searchAddressAbortController = new AbortController();

        const encoded = encodeURIComponent(query.trim());
        const url = `https://nominatim.openstreetmap.org/search?q=${encoded}&format=json&addressdetails=1&limit=${limit}&countrycodes=gb,ie`;
        const response = await fetch(url, {
            headers: { 'Accept': 'application/json' },
            signal: this._searchAddressAbortController.signal
        });
        if (!response.ok) throw new Error(`Address lookup failed (${response.status})`);
        const data = await response.json();
        return Array.isArray(data) ? data : [];
    }

    /** @param {NominatimPlace | null | undefined} place @this {UIControllerThis} */
    buildAddressDisplayName(place) {
        if (!place) return '';
        const addr = place.address || {};
        const parts = [];
        if (addr['house_number'] && addr['road']) parts.push(`${addr['house_number']} ${addr['road']}`);
        else if (addr['road']) parts.push(addr['road']);
        else if (addr['name']) parts.push(addr['name']);
        if (addr['suburb']) parts.push(addr['suburb']);
        else if (addr['neighbourhood']) parts.push(addr['neighbourhood']);
        if (addr['city']) parts.push(addr['city']);
        else if (addr['town']) parts.push(addr['town']);
        else if (addr['village']) parts.push(addr['village']);
        if (addr['county']) parts.push(addr['county']);
        if (parts.length > 0) return parts.join(', ');
        return place.display_name || '';
    }

    /** @param {string} type @this {UIControllerThis} */
    getSearchTypeIconSvg(type) {
        if (type === 'map') {
            return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M1 6v16l7-4 8 4 7-4V2l-7 4-8-4-7 4z"></path>
                <path d="M8 2v16"></path>
                <path d="M16 6v16"></path>
            </svg>`;
        }
        if (type === 'class') {
            return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="3" y="3" width="7" height="7"></rect>
                <rect x="14" y="3" width="7" height="7"></rect>
                <rect x="3" y="14" width="7" height="7"></rect>
                <rect x="14" y="14" width="7" height="7"></rect>
            </svg>`;
        }
        return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M3 7h18"></path>
            <path d="M3 12h18"></path>
            <path d="M3 17h18"></path>
        </svg>`;
    }
}
