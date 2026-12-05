/**
 * The catalogue's filters: authors, category pills and provider pills.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import dataService from '../data-service.js';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller.js').UIControllerFields} UIControllerFields */
/** @typedef {import('../ui-controller-types.d.ts').HtmlRoot} HtmlRoot */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */

export class CatalogueFilterMethods {
    // ============================================
    // Authors Filter (Step 7)
    // ============================================

    /** @this {UIControllerThis} */
    setupAuthorsFilter() {
        const toggle = document.getElementById('authorsToggle');
        const list = document.getElementById('authorsList');

        if (!toggle || !list) return;

        // Setup toggle
        toggle.addEventListener('click', () => {
            const isExpanded = toggle.getAttribute('aria-expanded') === 'true';
            toggle.setAttribute('aria-expanded', String(!isExpanded));
            list.classList.toggle('filter-section__list--collapsed', isExpanded);
        });

        // Populate authors
        this.populateAuthorsFilter();
    }

    /** @this {UIControllerThis} */
    populateAuthorsFilter() {
        const list = document.getElementById('authorsList');
        if (!list) return;

        const data = dataService.getData();
        if (!data) return;

        // Extract all unique authors/providers
        const authors = new Map(); // author -> count

        (data.maps || []).forEach(map => {
            (map.provider || []).forEach(provider => {
                const trimmed = provider.trim();
                if (trimmed) {
                    authors.set(trimmed, (authors.get(trimmed) || 0) + 1);
                }
            });
        });

        // Sort by count descending
        const sortedAuthors = Array.from(authors.entries())
            .sort((a, b) => b[1] - a[1]);

        if (sortedAuthors.length === 0) {
            list.innerHTML = '<p class="text-muted text-sm">No authors found</p>';
            return;
        }

        /** @type {UIControllerFields['selectedAuthors']} */ this.selectedAuthors = new Set();

        list.innerHTML = sortedAuthors.map(([author, count]) => `
            < label class="filter-checkbox" >
                <input type="checkbox" value="${this.escapeHtml(author)}" class="author-checkbox">
                    <span class="filter-checkbox__label">${this.escapeHtml(author)}</span>
                    <span class="filter-checkbox__count">(${count})</span>
                </label>
        `).join('');

        // Add change listeners
        list.querySelectorAll('.author-checkbox').forEach(checkbox => {
            checkbox.addEventListener('change', (e) => {
                // The author checkboxes are inputs.
                const input = /** @type {HTMLInputElement} */ (e.target);
                const author = input.value;
                if (input.checked) {
                    this.selectedAuthors.add(author);
                } else {
                    this.selectedAuthors.delete(author);
                }
                this.applyAuthorFilter();
            });
        });
    }

    /** @this {UIControllerThis} */
    applyAuthorFilter() {
        if (this.selectedAuthors.size === 0) {
            // Clear filter - show all
            if (this.onAuthorFilter) {
                this.onAuthorFilter(null);
            }
            return;
        }

        // Filter maps by selected authors
        if (this.onAuthorFilter) {
            this.onAuthorFilter(Array.from(this.selectedAuthors));
        }
    }

    /** @this {UIControllerThis} */
    clearAuthorFilter() {
        /** @type {UIControllerFields['selectedAuthors']} */ this.selectedAuthors = new Set();
        const list = document.getElementById('authorsList');
        if (list) {
            /** @type {NodeListOf<HTMLInputElement>} */ (list.querySelectorAll('.author-checkbox')).forEach(cb => {
                cb.checked = false;
            });
        }
        this.applyAuthorFilter();
    }

    /** @param {string} mapId @param {boolean} isVisible @this {UIControllerThis} */
    updateMapCardState(mapId, isVisible) {
        const card = /** @type {ViewElement | null} */ (/** @type {HtmlRoot} */ (document).querySelector(`.map-card[data-map-id="${mapId}"]`));
        if (!card) return;
        card.classList.toggle('map-card--active', isVisible);
        const btn = /** @type {ViewElement | null} */ (card.querySelector('.toggle-layer-btn'));
        if (btn) {
            btn.title = isVisible ? 'Hide layer' : 'Show layer';
            const svg = btn.querySelector('svg');
            if (svg) {
                svg.innerHTML = isVisible
                    ? '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'
                    : '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><line x1="1" y1="1" x2="23" y2="23"/>';
            }
        }
    }

    /** @param {unknown} _categories the categories (the pills list their own) @param {string} [activeId] @this {UIControllerThis} */
    renderCategoryPills(_categories, activeId = 'all') {
        const container = document.getElementById('categoryPills');
        const toggle = document.getElementById('categoryToggle');

        if (!container) return;
        container.innerHTML = '';

        // Count maps per group
        const data = dataService.getData();
        const groupCounts = new Map();
        const categoriesList = data?.categories || [];

        // Build a map of category ID to group name
        const categoryToGroup = new Map();
        categoriesList.forEach(cat => {
            if (cat.group) {
                categoryToGroup.set(cat.id, cat.group);
            }
        });

        // Count maps in each group
        (data?.maps || []).forEach(m => {
            if (!m.hidden && m.category) {
                const group = categoryToGroup.get(m.category);
                if (group) {
                    groupCounts.set(group, (groupCounts.get(group) || 0) + 1);
                }
            }
        });

        // Define groups with their IDs and display names
        const groups = [
            { id: 'all', name: 'All', icon: '' },
            { id: 'communities', name: 'Communities', icon: '' },
            { id: 'history', name: 'History', icon: '' },
            { id: 'elections-and-government', name: 'Elections and Government', icon: '' },
            { id: 'public-services', name: 'Public Services', icon: '' },
            { id: 'physical-geography', name: 'Physical Geography', icon: '' },
            { id: 'built-environment', name: 'Built Environment', icon: '' }
        ];

        // Get total maps for 'All' button
        const totalMaps = (data?.maps || []).filter(m => !m.hidden).length;

        // Create pills for each group
        groups.forEach(group => {
            const count = group.id === 'all' ? totalMaps : groupCounts.get(group.name) || 0;
            const pill = this.createCategoryPill({ ...group, count }, group.id === activeId);
            container.appendChild(pill);
        });

        // Hide toggle button since we're showing all groups
        if (toggle) {
            toggle.classList.add('hidden');
        }
    }

    /** @param {{ id: string, name: string, icon?: string, count?: number }} category @param {boolean} [isActive] @this {UIControllerThis} */
    createCategoryPill(category, isActive = false) {
        const pill = document.createElement('button');
        pill.className = `category-pill${isActive ? ' category-pill--active' : ''}`;
        pill.dataset['categoryId'] = category.id;

        const countBadge = category.count !== undefined ?
            `<span class="category-pill__count">${category.count}</span>` : '';

        pill.innerHTML = `
            <span class="category-pill__icon">${category.icon || ''}</span>
            <span class="category-pill__name">${this.escapeHtml(category.name)}</span>
            ${countBadge}
        `;

        pill.addEventListener('click', () => {
            if (this.onCategoryChange) this.onCategoryChange(category.id);
            /** @type {NodeListOf<ViewElement>} */ (/** @type {HtmlRoot} */ (document).querySelectorAll('.category-pill')).forEach(p => {
                p.classList.toggle('category-pill--active', p.dataset['categoryId'] === category.id);
            });
        });
        return pill;
    }

    /**
     * Render provider category pills for filtering by data provider
     * @this {UIControllerThis}
     */
    renderProviderPills(activeProviderId = 'all-providers') {
        const container = document.getElementById('providerPills');
        if (!container) return;
        container.innerHTML = '';

        // Define provider categories and their associated providers
        const providerCategories = [
            {
                id: 'all-providers',
                name: 'All',
                icon: '',
                providers: [] // Empty means all
            },
            {
                id: 'northern-ireland',
                name: 'Northern Ireland',
                icon: '',
                providers: ['ABC Council', 'DAERA', 'Department for Communities', 'NIEA', 'NISRA', 'OSNI', 'OSNI Open Data', 'PRONI']
            },
            {
                id: 'ireland',
                name: 'Ireland',
                icon: '',
                providers: ['CSO', 'EPA', 'OSI', 'OSi', 'TÉ']
            },
            {
                id: 'united-kingdom',
                name: 'United Kingdom',
                icon: '',
                providers: ['Electoral Commission', 'Northern Ireland Office']
            },
            {
                id: 'european-union',
                name: 'European Union',
                icon: '',
                providers: ['European Commission', 'Eurostat']
            },
            {
                id: 'organizations',
                name: 'Organisations',
                icon: '',
                providers: ['IHO', 'OpenTopography.org', 'OSM']
            },
            {
                id: 'individuals',
                name: 'Individuals',
                icon: '',
                providers: ['Global Watersheds', 'Paddy Matthews', 'Parlconst.org', 'Scott Moore', 'XrysD']
            }
        ];

        // Count maps per provider category
        const data = dataService.getData();
        const allMaps = (data?.maps || []).filter(m => !m.hidden);

        providerCategories.forEach(category => {
            // Count maps for this provider category
            let count;
            if (category.id === 'all-providers') {
                count = allMaps.length;
            } else {
                count = allMaps.filter(m => {
                    const mapProviders = m.provider || [];
                    return mapProviders.some(p => category.providers.includes(p));
                }).length;
            }

            const pill = this.createProviderPill({ ...category, count }, category.id === activeProviderId);
            container.appendChild(pill);
        });
    }

    /** @param {{ id: string, name: string, icon?: string, count?: number, providers: string[] }} category @param {boolean} [isActive] @this {UIControllerThis} */
    createProviderPill(category, isActive = false) {
        const pill = document.createElement('button');
        pill.className = `category-pill${isActive ? ' category-pill--active' : ''}`;
        pill.dataset['providerId'] = category.id;

        const countBadge = category.count !== undefined ?
            `<span class="category-pill__count">${category.count}</span>` : '';

        pill.innerHTML = `
            <span class="category-pill__icon">${category.icon || ''}</span>
            <span class="category-pill__name">${this.escapeHtml(category.name)}</span>
            ${countBadge}
        `;

        pill.addEventListener('click', () => {
            if (this.onProviderCategoryChange) this.onProviderCategoryChange(category.id, category.providers);
            /** @type {NodeListOf<ViewElement>} */ (/** @type {HtmlRoot} */ (document).querySelectorAll('#providerPills .category-pill')).forEach(p => {
                p.classList.toggle('category-pill--active', p.dataset['providerId'] === category.id);
            });
        });
        return pill;
    }
}
