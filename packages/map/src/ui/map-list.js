/**
 * The grouped map list: its render, the filter count, class cards and conjoined groups, collapsing, and the
 * variants dropdown.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import { readStored, writeStored } from '../storage-keys.mjs';
import dataService from '../data-service.js';
import { siteNumber } from '../../../core/src/format.js';
import { MAP_COLOURS } from '../views/colours.mjs';
import { lucideIcon, bookCategoryIcon } from './lucide-icons.mjs';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller.js').UIControllerFields} UIControllerFields */
/** @typedef {import('../data-service.js').Book} Book */
/** @typedef {import('../ui-controller-types.d.ts').MapRecord} MapRecord */
/** @typedef {import('../ui-controller-types.d.ts').HtmlRoot} HtmlRoot */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('../ui-controller-types.d.ts').HtmlElementRoot} HtmlElementRoot */
/** @typedef {import('../ui-controller-types.d.ts').MapListOptions} MapListOptions */
/** @typedef {import('../ui-controller-types.d.ts').LegacyClass} LegacyClass */
/** @typedef {import('../ui-controller-types.d.ts').C1Record} C1Record */
/** @typedef {import('../ui-controller-types.d.ts').ClassMapEntry} ClassMapEntry */
/** @typedef {import('../ui-controller-types.d.ts').CardOptions} CardOptions */

export class MapListMethods {
    // ============================================
    // PHASE 2: Enhanced renderMapList
    // ============================================

    /** @param {MapRecord[]} maps @param {MapListOptions} [options] @this {UIControllerThis} */
    renderMapList(maps, options = {}) {
        /** @type {UIControllerFields['_lastMapListOptions']} */ this._lastMapListOptions = options || {};
        const container = document.getElementById('mapList');
        // Flat-only runtime: always re-render flat catalogue and update stats.
        this.invalidateFlatView({ render: false });
        if (this._catalogueViewMode === 'flat') {
            this.requestFlatViewRender(this._lastMapListOptions, { defer: this.isMobile });
        }
        // shownMaps, when supplied, counts the same PUBLIC set as totalMaps. Counting
        // `maps.length` against a public total produced "1,012 of 893 maps".
        this.updateFilterStats(options.shownMaps ?? maps.length, options.totalMaps || maps.length);

        // Grouped view has been removed from runtime. Keep legacy code inert.
        if (!container) return;

        // Preserve slider positions before clearing
        const savedSliderValues = new Map();
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.map-card--class')).forEach(card => {
            const classId = card.dataset['classId'];
            const slider = /** @type {HTMLInputElement | null} */ (card.querySelector('.timeline-slider'));
            if (classId && slider) savedSliderValues.set(classId, slider.value);
        });
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.c1-card')).forEach(card => {
            const c1Id = card.dataset['c1Id'];
            const slider = /** @type {HTMLInputElement | null} */ (card.querySelector('.timeline-slider'));
            if (c1Id && slider) savedSliderValues.set(`c1:${c1Id}`, slider.value);
        });
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.conjoined-class-group')).forEach(card => {
            const groupId = card.dataset['groupId'];
            const slider = /** @type {HTMLInputElement | null} */ (card.querySelector('.timeline-slider'));
            if (groupId && slider) savedSliderValues.set(`group:${groupId}`, slider.value);
        });

        // Preserve expanded category toggle states
        const savedExpandedCategories = new Set();
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.category-more-maps--expanded')).forEach(el => {
            if (el.dataset['categoryId']) savedExpandedCategories.add(el.dataset['categoryId']);
        });

        container.innerHTML = '';
        /** @type {UIControllerFields['focusedCardIndex']} */ this.focusedCardIndex = -1;
        /** @type {UIControllerFields['_savedSliderValues']} */ this._savedSliderValues = savedSliderValues;
        this.invalidateFlatView({ render: false });

        if (maps.length === 0) {
            container.innerHTML = '<p class="text-muted text-sm">No maps found</p>';
            this.updateFilterStats(0, options.totalMaps || 0);
            return;
        }

        // Use all classes (including hidden) for internal lookups
        const allClasses = dataService.getAllClasses() || [];
        // Use visible classes only for rendering standalone class cards
        const visibleClasses = dataService.getClasses() || [];
        // maps.json's c1s (packages/types holds them as unknown) are C1 cards.
        const c1s = /** @type {C1Record[]} */ (dataService.getC1s() || []);
        /** @type {Map<string, LegacyClass>} */
        const mapIdToClass = new Map();
        /** @type {Map<string, LegacyClass[]>} */
        const classesByCategory = new Map();

        // Build mapIdToClass from ALL classes (needed for C1 rendering)
        allClasses.forEach(cls => {
            (cls.maps || []).forEach(mapId => mapIdToClass.set(mapId, cls));
        });

        // Build classesByCategory from VISIBLE classes only (for standalone class cards)
        visibleClasses.forEach(cls => {
            const cat = cls.category || 'other';
            if (!classesByCategory.has(cat)) classesByCategory.set(cat, []);
            /** @type {LegacyClass[]} */ (classesByCategory.get(cat)).push(cls);
        });

        // Group maps by category
        const categories = dataService.getMapCategories() || [];
        /** @type {Map<string, MapRecord[]>} */
        const mapsByCategory = new Map();
        maps.forEach(map => {
            const cat = map.category || 'other';
            if (!mapsByCategory.has(cat)) mapsByCategory.set(cat, []);
            /** @type {MapRecord[]} */ (mapsByCategory.get(cat)).push(map);
        });

        /** @type {Set<string>} */
        const renderedClasses = new Set();

        // Group categories by their `group` property
        const groupOrder = ['Communities', 'History', 'Elections and Government', 'Public Services', 'Physical Geography', 'Built Environment'];
        /** @type {Map<string, Array<{ id: string, group?: string }>>} */
        const categoriesByGroup = new Map();
        groupOrder.forEach(g => categoriesByGroup.set(g, []));

        categories.forEach(category => {
            const groupName = category.group || 'Built Environment';
            if (!categoriesByGroup.has(groupName)) categoriesByGroup.set(groupName, []);
            /** @type {Array<{ id: string, group?: string }>} */ (categoriesByGroup.get(groupName)).push(category);
        });

        // Render each group
        groupOrder.forEach(groupName => {
            const groupCategories = categoriesByGroup.get(groupName) || [];
            if (groupCategories.length === 0) return;

            // Check if this group has any content from the FILTERED maps
            // Only check mapsByCategory, not c1s, because c1s are not filtered
            const hasContent = groupCategories.some(category => {
                const categoryMaps = mapsByCategory.get(category.id);
                return categoryMaps && categoryMaps.length > 0;
            });
            if (!hasContent) return;

            // Group heading
            const groupHeading = document.createElement('div');
            groupHeading.className = 'map-list__group-heading';
            groupHeading.innerHTML = `<span>${this.escapeHtml(groupName)}</span>`;
            container.appendChild(groupHeading);

            // Render each category within this group
            groupCategories.forEach(category => {
                const categoryMaps = mapsByCategory.get(category.id);

                // Skip category if no filtered maps in this category
                if (!categoryMaps || categoryMaps.length === 0) return;

                // Category section wrapper for grid layout (no subheading)
                const categorySection = document.createElement('div');
                categorySection.className = 'category-section';
                categorySection.dataset['categoryId'] = category.id;
                container.appendChild(categorySection);

                // Get C1s for this category (rendered if category has filtered maps)
                const categoryC1s = c1s.filter(c1 => c1.category === category.id);
                const categoryClasses = classesByCategory.get(category.id) || [];

                // Build set of C2 IDs in C1s
                /** @type {Set<string>} */
                const c2sInC1s = new Set();
                categoryC1s.forEach(c1 => {
                    this.getC1ClassIds(c1).forEach(id => c2sInC1s.add(id));
                });

                // Render C1s first
                categoryC1s.forEach(c1 => {
                    const c1Card = this.createC1Card(c1, options);
                    categorySection.appendChild(c1Card);
                    // Restore slider
                    const savedKey = `c1:${c1.id}`;
                    if (this._savedSliderValues.has(savedKey)) {
                        const slider = /** @type {HTMLInputElement | null} */ (c1Card.querySelector('.timeline-slider'));
                        const labels = c1Card.querySelectorAll('.timeline-labels span');
                        if (slider) {
                            slider.value = this._savedSliderValues.get(savedKey);
                            labels.forEach((l, i) => l.classList.toggle('active', i === parseInt(slider.value)));
                        }
                    }
                    this.getC1ClassIds(c1).forEach(id => renderedClasses.add(id));
                });

                // Build conjoined targets map
                /** @type {Map<string, LegacyClass[]>} */
                const conjoinedTargets = new Map();
                categoryClasses.forEach(cls => {
                    if (c2sInC1s.has(cls.id)) return;
                    if (cls.conjoinedTo) {
                        if (!conjoinedTargets.has(cls.conjoinedTo)) conjoinedTargets.set(cls.conjoinedTo, []);
                        /** @type {LegacyClass[]} */ (conjoinedTargets.get(cls.conjoinedTo)).push(cls);
                    }
                });

                // Render class cards
                categoryClasses.forEach(cls => {
                    if (renderedClasses.has(cls.id)) return;
                    if (c2sInC1s.has(cls.id)) return;
                    if (cls.conjoinedTo) return;

                    const conjoinedSources = conjoinedTargets.get(cls.id) || [];
                    if (conjoinedSources.length > 0) {
                        const groupCard = this.createConjoinedClassGroup(conjoinedSources, cls, options);
                        categorySection.appendChild(groupCard);
                        const groupId = groupCard.dataset['groupId'];
                        const savedKey = `group:${groupId}`;
                        if (this._savedSliderValues.has(savedKey)) {
                            const slider = /** @type {HTMLInputElement | null} */ (groupCard.querySelector('.timeline-slider'));
                            const labels = groupCard.querySelectorAll('.timeline-labels span');
                            if (slider) {
                                slider.value = this._savedSliderValues.get(savedKey);
                                labels.forEach((l, i) => l.classList.toggle('active', i === parseInt(slider.value)));
                            }
                        }
                        renderedClasses.add(cls.id);
                        conjoinedSources.forEach(src => renderedClasses.add(src.id));
                    } else {
                        const classCard = this.createClassCard(cls, options);
                        categorySection.appendChild(classCard);
                        if (this._savedSliderValues.has(cls.id)) {
                            const slider = /** @type {HTMLInputElement | null} */ (classCard.querySelector('.timeline-slider'));
                            const labels = classCard.querySelectorAll('.timeline-labels span');
                            if (slider) {
                                slider.value = this._savedSliderValues.get(cls.id);
                                labels.forEach((l, i) => l.classList.toggle('active', i === parseInt(slider.value)));
                            }
                        }
                        renderedClasses.add(cls.id);
                    }
                });

                // Render featured maps not in classes
                if (categoryMaps) {
                    categoryMaps.filter(m => m.featured && !m.hidden && !mapIdToClass.has(m.id)).forEach(map => {
                        const card = this.createMapCard(map, options);
                        categorySection.appendChild(card);
                    });
                }

                // For Regional Divides, show all maps directly (no hide/show toggle)
                if (category.id === 'regional-divides') {
                    if (categoryMaps) {
                        categoryMaps.filter(m => !m.featured && !m.hidden && !mapIdToClass.has(m.id)).forEach(map => {
                            const card = this.createMapCard(map, options);
                            categorySection.appendChild(card);
                        });
                    }
                    return; // Skip the "Show More" toggle for Regional Divides
                }

                // Render non-featured maps with "Show More" toggle (unless showAllMaps is true)
                if (categoryMaps) {
                    const nonFeaturedMaps = categoryMaps.filter(m => !m.featured && !m.hidden && !mapIdToClass.has(m.id));
                    if (nonFeaturedMaps.length > 0) {
                        // If showAllMaps toggle is true, render all maps directly without hiding
                        if (this.showAllMaps) {
                            nonFeaturedMaps.forEach(map => {
                                const card = this.createMapCard(map, options);
                                categorySection.appendChild(card);
                            });
                        } else {
                            // Original behavior: hide behind "Show X more maps" button
                            const moreContainer = document.createElement('div');
                            moreContainer.className = 'category-more-maps category-more-maps--collapsed';
                            moreContainer.dataset['categoryId'] = category.id;

                            nonFeaturedMaps.forEach(map => {
                                const card = this.createMapCard(map, options);
                                moreContainer.appendChild(card);
                            });

                            // Restore expanded state if previously expanded
                            const wasExpanded = savedExpandedCategories.has(category.id);
                            if (wasExpanded) {
                                moreContainer.classList.remove('category-more-maps--collapsed');
                                moreContainer.classList.add('category-more-maps--expanded');
                            }

                            categorySection.appendChild(moreContainer);

                            // Add toggle button
                            const toggleBtn = document.createElement('button');
                            toggleBtn.className = 'category-more-toggle' + (wasExpanded ? ' category-more-toggle--expanded' : '');
                            toggleBtn.innerHTML = `
                                <span class="category-more-toggle__text">${wasExpanded ? 'Show fewer maps' : `Show ${nonFeaturedMaps.length} more maps`}</span>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <path d="M6 9l6 6 6-6"/>
                                </svg>
                            `;
                            toggleBtn.addEventListener('click', () => {
                                const isExpanded = moreContainer.classList.toggle('category-more-maps--expanded');
                                moreContainer.classList.toggle('category-more-maps--collapsed', !isExpanded);
                                toggleBtn.classList.toggle('category-more-toggle--expanded', isExpanded);
                                // The button's own markup, just written.
                            /** @type {Element} */ (toggleBtn.querySelector('.category-more-toggle__text')).textContent =
                                    isExpanded ? 'Show fewer maps' : `Show ${nonFeaturedMaps.length} more maps`;
                            });
                            categorySection.appendChild(toggleBtn);
                        }
                    }
                }
            });
        });

        // ============================================
        // Render Books Section (from books.json)
        // ============================================
        if (this.booksData && this.booksData.books && this.booksData.books.length > 0) {
            const bookCategories = this.booksData.categories || [];
            const bookCategoryById = new Map(bookCategories.map(cat => [cat.id, cat]));
            const shouldShowBooks = !this.searchQuery || this.booksData.books.some(book =>
                this._bookMatchesSearch(book, bookCategoryById.get(book.category || 'other'), this.searchQuery)
            );

            if (shouldShowBooks && (this.currentCategory === undefined || this.currentCategory === 'all' || !this.currentCategory)) {
                // Create books group header
                const booksGroupHeader = document.createElement('div');
                booksGroupHeader.className = 'category-group-header';
                booksGroupHeader.innerHTML = `<h3 class="category-group-title">${lucideIcon('book-open')}<span>Books &amp; Documents</span></h3>`;
                container.appendChild(booksGroupHeader);

                // Group books by category
                /** @type {Map<string, Book[]>} */
                const booksByCategory = new Map();
                this.booksData.books.forEach(book => {
                    const cat = book.category || 'other';
                    if (!booksByCategory.has(cat)) booksByCategory.set(cat, []);
                    /** @type {Book[]} */ (booksByCategory.get(cat)).push(book);
                });

                bookCategories.forEach(cat => {
                    const catBooks = booksByCategory.get(cat.id);
                    if (!catBooks || catBooks.length === 0) return;

                    // Filter by search if active
                    let filteredBooks = catBooks;
                    if (this.searchQuery) {
                        filteredBooks = catBooks.filter(book => this._bookMatchesSearch(book, cat, this.searchQuery));
                        if (filteredBooks.length === 0) return;
                    }

                    // Create category section
                    const catSection = document.createElement('div');
                    catSection.className = 'category-section';
                    catSection.innerHTML = `
                        <div class="category-section__header">
                            <span class="category-section__icon">${bookCategoryIcon(cat)}</span>
                            <h3 class="category-section__title">${this.escapeHtml(cat.name)}</h3>
                        </div>
                    `;

                    // Render book cards
                    filteredBooks.forEach(book => {
                        const card = document.createElement('div');
                        card.className = 'map-card book-card';
                        card.innerHTML = this._buildBookCardHtml(book);
                        catSection.appendChild(card);
                    });

                    container.appendChild(catSection);
                });
            }
        }

        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('[data-book-view]')).forEach((btn) => {
            btn.addEventListener('click', () => {
                this.openCatalogueBookViewer(/** @type {string} */ (btn.dataset['bookView']), btn.dataset['bookFormat'] || 'pdf');
            });
        });

        // shownMaps, when supplied, counts the same PUBLIC set as totalMaps. Counting
        // `maps.length` against a public total produced "1,012 of 893 maps".
        this.updateFilterStats(options.shownMaps ?? maps.length, options.totalMaps || maps.length);
    }

    /** @param {number} shown @param {number} total @this {UIControllerThis} */
    updateFilterStats(shown, total) {
        const text = shown === total
            ? `${siteNumber(total)} maps`
            : `${siteNumber(shown)} of ${siteNumber(total)} maps`;
        // Cache so renderFlatView (which runs async after this call) can re-apply
        // the value once it has finished building the TOC and the
        // #catalogueTocStats element exists in the DOM.
        this._lastFilterStatsText = text;
        const statsEl = document.getElementById('filterStats');
        if (statsEl) statsEl.textContent = text;
        // Also reflect into the TOC top-row stats slot (always visible at the top
        // of the catalogue alongside the section toplinks).
        const tocStatsEl = document.getElementById('catalogueTocStats');
        if (tocStatsEl) tocStatsEl.textContent = text;
    }

    // ============================================
    // PHASE 3: createClassCard
    // ============================================

    /** @param {LegacyClass} cls @param {CardOptions} [options] @this {UIControllerThis} */
    createClassCard(cls, options = {}) {
        const card = document.createElement('div');
        card.className = 'map-card map-card--class';
        card.dataset['classId'] = cls.id;

        // filter(Boolean) keeps the maps found.
        const memberMaps = /** @type {MapRecord[]} */ ((cls.maps || []).map(id => /** @type {MapRecord | undefined} */ (dataService.getMapById(id))).filter(Boolean));
        memberMaps.sort((a, b) => (this.parseDateToTimestamp(b.date) || 0) - (this.parseDateToTimestamp(a.date) || 0));

        const nonPlaceholderMaps = memberMaps.filter(m => !m.placeholder);
        const yearBasedClasses = ['ni-wards', 'ni-deas', 'ni-lgds', 'ni-pcs', 'ni-assembly', 'ni-settlements', 'roi-settlements', 'ni-deds', 'ni-county-eds', 'eu-parliament'];
        const useYearDisplay = yearBasedClasses.includes(cls.id);

        // Timeline slider removed - now using the main timeline slider in map pane
        let timelineHtml = '';

        // Build members HTML
        const membersHtml = memberMaps.map(map => {
            const isLoaded = this.isMapLoadedState(map.id, options);
            const isPlaceholder = map.placeholder;
            const isIncomplete = map.incomplete;
            const displayName = useYearDisplay ? (this.getYear(map.date) || map.name) : map.name;
            const color = map.style?.color || MAP_COLOURS.layer;

            return `
                <div class="class-member ${isLoaded ? 'class-member--loaded' : ''} ${isPlaceholder ? 'class-member--placeholder' : ''} ${isIncomplete ? 'class-member--incomplete' : ''}" data-map-id="${map.id}" style="--map-color: ${color}">
                    ${this.renderThumbnailZone(this.getThumbnailId(map), 'class-member__thumbnail', '28px')}
                    <div class="class-member__info">
                        ${!isPlaceholder ? `<a href="#" class="class-member__name class-member__name-link" data-detail-map-id="${map.id}">${this.escapeHtml(displayName)}</a>` : `<span class="class-member__name">${this.escapeHtml(displayName)}</span>`}
                        ${map.changeNote ? `<span class="class-member__change-note">${this.escapeHtml(map.changeNote)}</span>` : ''}
                        ${!isPlaceholder ? `<span class="class-member__provider">${this.escapeHtml(this.renderMapProviderSummary(map))}</span>` : ''}
                        ${isPlaceholder ? '<span class="class-member__placeholder-badge">To Be Added</span>' : isIncomplete ? '<span class="class-member__incomplete-badge">Incomplete</span>' : ''}
                    </div>
                    ${!isPlaceholder ? `<div class="class-member__actions">\n                        <button class="btn btn--icon btn--xs visibility-btn" data-map-id="${map.id}" title="${isLoaded ? 'Hide' : 'Show'}">\n                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>\n                        </button>\n                        <button class="btn btn--icon btn--xs load-btn" data-map-id="${map.id}" title="${isLoaded ? 'Unload' : 'Load'}">${this.getLoadButtonIcon(isLoaded)}</button>\n                        <button class="btn btn--icon btn--xs copy-url-btn" data-map-id="${map.id}" title="Copy shareable URL">\n                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>\n                        </button>\n                        <button class="btn btn--icon btn--xs download-fgb-btn" data-map-id="${map.id}" title="Download FGB">\n                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>\n                        </button>\n                        <div class="overflow-menu">\n                            <button class="overflow-menu__trigger" title="More actions"></button>
                            <div class="overflow-menu__dropdown">
                                <button class="overflow-menu__item visibility-btn" data-map-id="${map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                    Toggle visibility
                                </button>
                                <button class="overflow-menu__item copy-url-btn" data-map-id="${map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                                    Copy URL
                                </button>
                                <button class="overflow-menu__item download-fgb-btn" data-map-id="${map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                                    Download FGB
                                </button>
                                ${map.files?.geojson ? `<a href="${map.files.geojson}" class="overflow-menu__item" download>
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                                    Download Original
                                </a>` : ''}
                                ${this.renderOsniOverflowItems(map)}
                            </div>
                        </div>
                    </div>` : ''}
                </div>`;
        }).join('');

        const hasPlaceholders = memberMaps.some(m => m.placeholder || m.incomplete);
        const placeholderCount = memberMaps.filter(m => m.placeholder || m.incomplete).length;
        const placeholderToggleHtml = hasPlaceholders
            ? `<button type="button" class="class-card__placeholder-toggle" data-showing="false" title="Show maps marked to-be-added or incomplete">
                   <span class="class-card__placeholder-toggle-label">Show ${placeholderCount} to be added</span>
               </button>`
            : '';

        card.innerHTML = `
            <div class="class-card__header">
                <div class="class-card__title">${this.escapeHtml(cls.name)}</div>
                ${cls.scope ? `<div class="class-card__scope">${this.escapeHtml(cls.scope)}</div>` : ''}
                ${placeholderToggleHtml}
            </div>
            ${timelineHtml}
            <div class="class-card__members">${membersHtml}</div>`;

        this.addClassCardEventListeners(card, nonPlaceholderMaps);
        return card;
    }

    /** @param {HtmlElementRoot} card @param {MapRecord[]} nonPlaceholderMaps @this {UIControllerThis} */
    addClassCardEventListeners(card, nonPlaceholderMaps) {
        // Button clicks
        card.addEventListener('click', (e) => {
            const btn = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('button'));
            if (!btn) return;

            // Handle overflow menu trigger
            if (btn.classList.contains('overflow-menu__trigger')) {
                e.stopPropagation();
                // A menu's trigger is inside the menu, with its dropdown.
                const menu = /** @type {ViewElement} */ (btn.closest('.overflow-menu'));
                const dropdown = /** @type {ViewElement | null} */ (menu.querySelector('.overflow-menu__dropdown'));
                // Close all other open menus first
                /** @type {HtmlRoot} */ (document).querySelectorAll('.overflow-menu--open').forEach(m => {
                    if (m !== menu) m.classList.remove('overflow-menu--open');
                });
                // Toggle this menu
                const wasOpen = menu.classList.contains('overflow-menu--open');
                menu.classList.toggle('overflow-menu--open');

                // If opening, position the dropdown using fixed coordinates
                if (!wasOpen && dropdown) {
                    const rect = btn.getBoundingClientRect();
                    dropdown.style.top = `${rect.bottom + 2}px`;
                    dropdown.style.right = `${window.innerWidth - rect.right}px`;
                    // Force repaint to ensure dropdown appears immediately
                    dropdown.offsetHeight;
                }
                return;
            }

            const mapId = btn.dataset['mapId'];
            if (!mapId) return;
            if (btn.classList.contains('load-btn')) {
                e.stopPropagation();
                const memberEl = btn.closest('.class-member');
                const isLoaded = memberEl?.classList.contains('class-member--loaded');
                this.handleLoadToggle(mapId, Boolean(isLoaded));
            } else if (btn.classList.contains('visibility-btn')) {
                e.stopPropagation();
                // Close the menu after action
                btn.closest('.overflow-menu')?.classList.remove('overflow-menu--open');
                if (this.onMapToggle) this.onMapToggle(mapId);
            } else if (btn.classList.contains('copy-url-btn')) {
                e.stopPropagation();
                // Close the menu after action
                btn.closest('.overflow-menu')?.classList.remove('overflow-menu--open');
                this.copyMapUrl(mapId, btn);
            } else if (btn.classList.contains('download-fgb-btn')) {
                e.stopPropagation();
                btn.closest('.overflow-menu')?.classList.remove('overflow-menu--open');
                if (this.onDownloadFgb) this.onDownloadFgb(mapId);
            }
        });

        // Row clicks
        card.querySelectorAll('.class-member').forEach(memberEl => {
            memberEl.addEventListener('click', (e) => {
                if (/** @type {Element} */ (e.target).closest('button')) return;
                const mapId = memberEl.dataset['mapId'];
                if (!mapId || memberEl.classList.contains('class-member--placeholder')) return;
                const isLoaded = memberEl.classList.contains('class-member--loaded');
                if (isLoaded && this.onMapToggle) this.onMapToggle(mapId);
                else this.handleLoadToggle(mapId, false);
            });
        });

        // Timeline slider
        const slider = /** @type {HTMLInputElement | null} */ (card.querySelector('.timeline-slider'));
        const timelineContainer = /** @type {ViewElement | null} */ (card.querySelector('.class-card__timeline'));
        if (slider && timelineContainer) {
            const labels = card.querySelectorAll('.timeline-labels span');
            const sortedMaps = [...nonPlaceholderMaps].sort((a, b) =>
                (this.parseDateToTimestamp(a.date) || 0) - (this.parseDateToTimestamp(b.date) || 0));
            /** @type {string | number | null | undefined} */
            let lastLoadedDate = null;

            // Get percentage positions from data attribute
            /** @type {number[]} */
            const percentages = JSON.parse(timelineContainer.dataset['percentages'] || '[]');

            // Find nearest percentage position
            /** @param {number} value */
            const findNearestIndex = (value) => {
                let nearestIdx = 0;
                let minDiff = Infinity;
                percentages.forEach((pct, i) => {
                    const diff = Math.abs(pct - value);
                    if (diff < minDiff) {
                        minDiff = diff;
                        nearestIdx = i;
                    }
                });
                return nearestIdx;
            };

            // During drag: highlight nearest label
            slider.addEventListener('input', () => {
                const nearestIdx = findNearestIndex(parseFloat(slider.value));
                labels.forEach((l, i) => l.classList.toggle('active', i === nearestIdx));
            });

            // On release: snap to exact percentage position and load maps
            slider.addEventListener('change', () => {
                const nearestIdx = findNearestIndex(parseFloat(slider.value));
                // Snap slider to exact label position
                slider.value = String(percentages[nearestIdx]);
                labels.forEach((l, i) => l.classList.toggle('active', i === nearestIdx));

                const selectedMap = sortedMaps[nearestIdx];
                if (!selectedMap) return;

                const selectedDate = selectedMap.date;
                if (selectedDate === lastLoadedDate) return;

                const mapsToLoad = sortedMaps.filter(m => m.date === selectedDate);
                const mapsToHide = sortedMaps.filter(m => m.date !== selectedDate);
                mapsToHide.forEach(m => { if (this.onHideMap) this.onHideMap(m.id); });
                mapsToLoad.forEach(m => { if (this.onMapLoad) this.onMapLoad(m.id); });
                lastLoadedDate = selectedDate;
            });

            // Timeline label clicks — delegated to the labels container, one listener
            // for any number of labels (replaces one-per-label attachment).
            if (labels.length && /** @type {import("../ui-controller-types.js").ViewElement} */ (labels[0]).parentNode) {
                const labelsContainer = /** @type {import("../ui-controller-types.js").ViewElement} */ (labels[0]).parentNode;
                labelsContainer.addEventListener('click', (e) => {
                    const label = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('span[data-pct]'));
                    if (!label || !labelsContainer.contains(label)) return;
                    const pct = parseFloat(/** @type {string} */ (label.dataset['pct']));
                    if (!Number.isFinite(pct)) return;
                    slider.value = String(pct);
                    slider.dispatchEvent(new Event('change'));
                });
            }
        }
    }

    // ============================================
    // PHASE 4: createConjoinedClassGroup
    // ============================================

    /** @param {LegacyClass[]} sourceClasses @param {LegacyClass} targetClass @param {CardOptions} [options] @this {UIControllerThis} */
    createConjoinedClassGroup(sourceClasses, targetClass, options = {}) {
        const group = document.createElement('div');
        group.className = 'conjoined-class-group map-card map-card--class';
        group.dataset['groupId'] = `${sourceClasses.map(s => s.id).join('-')}-${targetClass.id}`;

        /** @type {ClassMapEntry[]} */
        const allMaps = [];
        sourceClasses.forEach(cls => {
            (cls.maps || []).forEach(mapId => {
                const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(mapId));
                if (map) allMaps.push({ map, classId: cls.id, className: cls.name });
            });
        });
        (targetClass.maps || []).forEach(mapId => {
            const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(mapId));
            if (map) allMaps.push({ map, classId: targetClass.id, className: targetClass.name });
        });

        allMaps.sort((a, b) => (this.parseDateToTimestamp(a.map.date) || 0) - (this.parseDateToTimestamp(b.map.date) || 0));
        const nonPlaceholderMaps = allMaps.filter(m => !m.map.placeholder);

        // Timeline slider removed - now using the main timeline slider in map pane
        let timelineHtml = '';


        let membersHtml = '';
        [targetClass, ...sourceClasses].forEach((cls, idx) => {
            const classMaps = allMaps.filter(m => m.classId === cls.id);
            membersHtml += `<div class="conjoined-section"><div class="conjoined-section__header">${this.escapeHtml(cls.name)}</div>`;
            classMaps.forEach(({ map }) => {
                const isLoaded = this.isMapLoadedState(map.id, options);
                const isPlaceholder = map.placeholder;
                const isIncomplete = map.incomplete;
                const displayName = this.getYear(map.date) || map.name;
                membersHtml += `
                    <div class="class-member ${isLoaded ? 'class-member--loaded' : ''} ${isPlaceholder ? 'class-member--placeholder' : ''} ${isIncomplete ? 'class-member--incomplete' : ''}" data-map-id="${map.id}" style="--map-color: ${map.style?.color || MAP_COLOURS.swatch}">
                        ${this.renderThumbnailZone(this.getThumbnailId(map), 'class-member__thumbnail', '28px')}
                        <div class="class-member__info"><span class="class-member__name">${this.escapeHtml(displayName)}</span>
                            ${map.changeNote ? `<span class="class-member__change-note">${this.escapeHtml(map.changeNote)}</span>` : ''}
                            ${!isPlaceholder ? `<span class="class-member__provider">${this.escapeHtml(this.renderMapProviderSummary(map))}</span>` : ''}
                            ${isPlaceholder ? '<span class="class-member__placeholder-badge">To Be Added</span>' : isIncomplete ? '<span class="class-member__incomplete-badge">Incomplete</span>' : ''}
                        </div>
                        ${!isPlaceholder ? `<div class="class-member__actions">
                            <button class="btn btn--icon btn--xs load-btn" data-map-id="${map.id}">${this.getLoadButtonIcon(isLoaded)}</button>
                            <div class="overflow-menu">
                                <button class="overflow-menu__trigger" title="More actions"></button>
                                <div class="overflow-menu__dropdown">
                                    <button class="overflow-menu__item visibility-btn" data-map-id="${map.id}">
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                        Toggle visibility
                                    </button>
                                    <button class="overflow-menu__item copy-url-btn" data-map-id="${map.id}">
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                                        Copy URL
                                    </button>
                                    <button class="overflow-menu__item download-fgb-btn" data-map-id="${map.id}">
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                                        Download FGB
                                    </button>
                                    ${this.renderOsniOverflowItems(map)}
                                </div>
                            </div>
                        </div>` : ''}
                    </div>`;
            });
            membersHtml += `</div>`;
            if (idx === 0 && sourceClasses.length > 0) {
                membersHtml += `<div class="conjoined-note"><em>Previously:</em></div>`;
            }
        });

        const conjPlaceholderCount = allMaps.filter(m => m.map.placeholder || m.map.incomplete).length;
        const conjPlaceholderToggle = conjPlaceholderCount > 0
            ? `<button type="button" class="class-card__placeholder-toggle" data-showing="false" title="Show maps marked to-be-added or incomplete">
                   <span class="class-card__placeholder-toggle-label">Show ${conjPlaceholderCount} to be added</span>
               </button>`
            : '';

        group.innerHTML = `
            <div class="class-card__header">
                <div class="class-card__title">${this.escapeHtml(targetClass.name)}</div>
                ${targetClass.scope ? `<div class="class-card__scope">${this.escapeHtml(targetClass.scope)}</div>` : ''}
                ${conjPlaceholderToggle}
            </div>
            ${timelineHtml}
            <div class="class-card__members">${membersHtml}</div>`;

        this.addConjoinedEventListeners(group, nonPlaceholderMaps);
        return group;
    }

    /** @param {HtmlElementRoot} group @param {ClassMapEntry[]} nonPlaceholderMaps @this {UIControllerThis} */
    addConjoinedEventListeners(group, nonPlaceholderMaps) {
        group.addEventListener('click', (e) => {
            const btn = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('button'));
            if (!btn) return;
            const mapId = btn.dataset['mapId'];
            if (!mapId) return;
            if (btn.classList.contains('load-btn')) {
                e.stopPropagation();
                const memberEl = btn.closest('.class-member');
                const isLoaded = memberEl?.classList.contains('class-member--loaded');
                this.handleLoadToggle(mapId, Boolean(isLoaded));
            }
        });

        const slider = /** @type {HTMLInputElement | null} */ (group.querySelector('.timeline-slider'));
        const timelineContainer = /** @type {ViewElement | null} */ (group.querySelector('.class-card__timeline'));
        if (slider && timelineContainer) {
            const labels = group.querySelectorAll('.timeline-labels span');
            /** @type {string | number | null | undefined} */
            let lastLoadedDate = null;

            // Get percentage positions from data attribute
            /** @type {number[]} */
            const percentages = JSON.parse(timelineContainer.dataset['percentages'] || '[]');

            // Find nearest percentage position
            /** @param {number} value */
            const findNearestIndex = (value) => {
                let nearestIdx = 0;
                let minDiff = Infinity;
                percentages.forEach((pct, i) => {
                    const diff = Math.abs(pct - value);
                    if (diff < minDiff) {
                        minDiff = diff;
                        nearestIdx = i;
                    }
                });
                return nearestIdx;
            };

            // During drag: highlight nearest label
            slider.addEventListener('input', () => {
                const nearestIdx = findNearestIndex(parseFloat(slider.value));
                labels.forEach((l, i) => l.classList.toggle('active', i === nearestIdx));
            });

            // On release: snap to exact percentage position and load maps
            slider.addEventListener('change', () => {
                const nearestIdx = findNearestIndex(parseFloat(slider.value));
                // Snap slider to exact label position  
                slider.value = String(percentages[nearestIdx]);
                labels.forEach((l, i) => l.classList.toggle('active', i === nearestIdx));

                const selectedMap = nonPlaceholderMaps[nearestIdx];
                if (!selectedMap) return;

                const selectedDate = selectedMap.map.date;
                if (selectedDate === lastLoadedDate) return;

                const mapsToLoad = nonPlaceholderMaps.filter(m => m.map.date === selectedDate);
                const mapsToHide = nonPlaceholderMaps.filter(m => m.map.date !== selectedDate);
                mapsToHide.forEach(m => { if (this.onHideMap) this.onHideMap(m.map.id); });
                mapsToLoad.forEach(m => { if (this.onMapLoad) this.onMapLoad(m.map.id); });
                lastLoadedDate = selectedDate;
            });

            // Timeline label clicks — delegated to the labels container, one listener
            // for any number of labels (replaces one-per-label attachment).
            if (labels.length && /** @type {import("../ui-controller-types.js").ViewElement} */ (labels[0]).parentNode) {
                const labelsContainer = /** @type {import("../ui-controller-types.js").ViewElement} */ (labels[0]).parentNode;
                labelsContainer.addEventListener('click', (e) => {
                    const label = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('span[data-pct]'));
                    if (!label || !labelsContainer.contains(label)) return;
                    const pct = parseFloat(/** @type {string} */ (label.dataset['pct']));
                    if (!Number.isFinite(pct)) return;
                    slider.value = String(pct);
                    slider.dispatchEvent(new Event('change'));
                });
            }
        }
    }

    // ============================================
    // Advanced Features
    // ============================================

    // Class collapse/expand persistence
    /** @param {string} classId @this {UIControllerThis} */
    isClassCollapsed(classId) {
        try {
            return readStored(`class-collapsed.${classId}`) === 'true';
        } catch { return false; }
    }

    /** @param {string} classId @param {boolean} collapsed @this {UIControllerThis} */
    setClassCollapsed(classId, collapsed) {
        try {
            writeStored(`class-collapsed.${classId}`, collapsed ? 'true' : 'false');
        } catch { /* ignore */ }
    }

    /** @param {string} classId @param {HtmlElementRoot} cardElement @this {UIControllerThis} */
    toggleClassCollapse(classId, cardElement) {
        const membersEl = cardElement.querySelector('.class-card__members');
        const isCollapsed = membersEl?.classList.contains('collapsed');
        if (membersEl) {
            membersEl.classList.toggle('collapsed', !isCollapsed);
            this.setClassCollapsed(classId, !isCollapsed);
        }
    }

    /** @param {string} mapId @param {HtmlElementRoot} parentElement @this {UIControllerThis} */
    toggleVariants(mapId, parentElement) {
        const variantContainer = parentElement.querySelector(`.variants-container[data-parent-id="${mapId}"]`);
        if (variantContainer) {
            const expanding = !variantContainer.classList.contains('variants-container--expanded');
            variantContainer.classList.toggle('variants-container--expanded', expanding);
            const btn = /** @type {ViewElement | null} */ (parentElement.querySelector(`.variants-toggle[data-map-id="${mapId}"]`));
            if (btn) btn.classList.toggle('active', expanding);
            if (expanding) this._expandedVariants.add(mapId);
            else this._expandedVariants.delete(mapId);
        }
    }

    /** @this {UIControllerThis} */
    restoreExpandedVariants() {
        for (const mapId of this._expandedVariants) {
            const container = /** @type {HtmlRoot} */ (document).querySelector(`.variants-container[data-parent-id="${mapId}"]`);
            if (container) {
                container.classList.add('variants-container--expanded');
                const btn = /** @type {ViewElement | null} */ (/** @type {HtmlRoot} */ (document).querySelector(`.variants-toggle[data-map-id="${mapId}"]`));
                if (btn) btn.classList.add('active');
            }
        }
    }

    /** @param {MapRecord} map @param {boolean} _isLoaded @this {UIControllerThis} */
    renderVariantsDropdown(map, _isLoaded) {
        if (!map.variants || map.variants.length === 0) return '';

        const visibleVariants = map.variants.filter(variant => !variant['hidden']);
        if (!visibleVariants.length) return '';
        const expandedByDefault = this.shouldExpandVariantsByDefault(map);
        let html = `<div class="variants-container ${expandedByDefault ? 'variants-container--expanded variants-container--default-expanded' : ''}" data-parent-id="${map.id}">`;
        visibleVariants.forEach(variant => {
            const variantLoaded = this.isMapLoadedState(variant.id, {});
            const description = variant.description || '';
            const hasFgb = !!(variant.files?.fgb || variant.files?.['image']);
            const variantThumb = this.renderThumbnailImage(variant.id, '', '40px');
            const variantPreview = this.renderThumbnailImage(variant.id, '', '120px', { defer: 'hover' });
            html += `<div class="variant-item ${variantLoaded ? 'variant-item--loaded' : ''}" data-map-id="${variant.id}">
                ${variantThumb ? `<div class="variant-item__thumb">${variantThumb}<div class="variant-item__preview">${variantPreview}</div></div>` : '<div class="variant-item__thumb variant-item__thumb--missing"></div>'}
                <div class="variant-item__info">
                    <div class="variant-item__name">${this.escapeHtml(variant.label || variant.id)}</div>
                    ${description ? `<div class="variant-item__description">${this.escapeHtml(description)}</div>` : ''}
                </div>
                <div class="variant-item__actions">
                    ${hasFgb ? `<button class="btn btn--icon btn--xs visibility-btn" data-map-id="${variant.id}" title="${variantLoaded ? 'Hide' : 'Show'}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                    </button>` : ''}
                    ${hasFgb ? `<button class="btn btn--icon btn--xs load-btn" data-map-id="${variant.id}" title="${variantLoaded ? 'Unload' : 'Load'}">${this.getLoadButtonIcon(variantLoaded)}</button>` : ''}
                    <button class="btn btn--icon btn--xs copy-url-btn" data-map-id="${variant.id}" title="Copy shareable URL">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                    </button>
                    <button class="btn btn--icon btn--xs download-fgb-btn" data-map-id="${variant.id}" title="Download FGB">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                    </button>
                    <div class="overflow-menu">
                        <button class="overflow-menu__trigger" title="More actions"></button>
                        <div class="overflow-menu__dropdown">
                            <button class="overflow-menu__item visibility-btn" data-map-id="${variant.id}">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                Toggle visibility
                            </button>
                            <button class="overflow-menu__item copy-url-btn" data-map-id="${variant.id}">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                                Copy URL
                            </button>
                            <button class="overflow-menu__item download-fgb-btn" data-map-id="${variant.id}">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                                Download FGB
                            </button>
                            ${variant.files?.geojson ? `<a href="${variant.files.geojson}" class="overflow-menu__item" download>
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                                Download Original
                            </a>` : ''}
                        </div>
                    </div>
                </div>
            </div>`;
        });
        html += '</div>';
        return html;
    }

    /** @param {MapRecord} _map @this {UIControllerThis} */
    shouldExpandVariantsByDefault(_map) {
        // NOTHING EXPANDS ITS VARIANTS BY DEFAULT. This used to name four layers --
        // eds-1971, eds-1977, eds-1980 and eds-1983 -- and every one of them was an
        // Electoral Divisions card, so collapsing the ED items empties the rule entirely
        // rather than leaving a filtered remnant behind.
        //
        // Kept as a method rather than deleted because both call sites pass a map and the
        // toggle they drive still works: a user opens the variants they want. Add an id
        // here only to override that deliberately.
        return false;
    }
}
