/**
 * The catalogue's C1 cards and C2 sections: their grids (chronological and explicit) and their events.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import dataService from '../data-service.js';
import { MAP_COLOURS } from '../views/colours.mjs';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller-types.d.ts').MapRecord} MapRecord */
/** @typedef {import('../ui-controller-types.d.ts').HtmlRoot} HtmlRoot */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('../ui-controller-types.d.ts').HtmlElementRoot} HtmlElementRoot */
/** @typedef {import('../ui-controller-types.d.ts').LegacyClass} LegacyClass */
/** @typedef {import('../ui-controller-types.d.ts').C1Record} C1Record */
/** @typedef {import('../ui-controller-types.d.ts').C1StackedSection} C1StackedSection */
/** @typedef {import('../ui-controller-types.d.ts').C1ExplicitGridSection} C1ExplicitGridSection */
/** @typedef {import('../ui-controller-types.d.ts').ClassMapEntry} ClassMapEntry */
/** @typedef {import('../ui-controller-types.d.ts').CardOptions} CardOptions */
/** @typedef {import('../ui-controller-types.d.ts').ChronologicalGridItem} ChronologicalGridItem */

export class C1CardMethods {
    // ============================================
    // PHASE 5: createC1Card
    // ============================================

    /** @param {C1Record} c1 @param {CardOptions} [options] @this {UIControllerThis} */
    createC1Card(c1, options = {}) {
        const card = document.createElement('div');
        card.className = 'c1-card map-card';
        card.dataset['c1Id'] = c1.id;

        const c2Ids = this.getC1ClassIds(c1);
        const classes = dataService.getAllClasses() || [];
        // filter(Boolean) keeps the classes found.
        const c2Classes = /** @type {LegacyClass[]} */ (c2Ids.map(id => classes.find(c => c.id === id)).filter(Boolean));

        /** @type {ClassMapEntry[]} */
        const allMaps = [];
        c2Classes.forEach(cls => {
            (cls.maps || []).forEach(mapId => {
                const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(mapId));
                if (map) allMaps.push({ map, classId: cls.id, className: cls.name });
            });
        });

        allMaps.sort((a, b) => (this.parseDateToTimestamp(a.map.date) || 0) - (this.parseDateToTimestamp(b.map.date) || 0));
        const nonPlaceholderMaps = allMaps.filter(m => !m.map.placeholder);

        // Timeline slider removed - now using the main timeline slider in map pane
        let timelineHtml = '';


        let contentHtml = '';
        if (c1.layout === 'single-column') {
            contentHtml = c2Classes.map(cls => this.renderC2Section(cls, allMaps, { ...options, fullWidth: true })).join('');
        } else if (c1.layout === 'two-column' && c1.rows) {
            contentHtml = '<div class="c1-card__grid">';
            c1.rows.forEach(row => {
                const leftCls = classes.find(c => c.id === row.left);
                const rightCls = classes.find(c => c.id === row.right);
                contentHtml += `<div class="c1-card__row">`;
                if (leftCls) contentHtml += `<div class="c1-card__column">${this.renderC2Section(leftCls, allMaps, options)}</div>`;
                if (rightCls) contentHtml += `<div class="c1-card__column">${this.renderC2Section(rightCls, allMaps, options)}</div>`;
                contentHtml += `</div>`;
            });
            contentHtml += '</div>';
        } else if (c1.layout === 'mixed' && c1.sections) {
            c1.sections.forEach(section => {
                if (section.width === 'full' && section.classId) {
                    const cls = classes.find(c => c.id === section.classId);
                    if (cls) contentHtml += this.renderC2Section(cls, allMaps, { ...options, fullWidth: true });
                } else if (section.type === 'three-column') {
                    const leftCls = classes.find(c => c.id === section.left);
                    const centerCls = classes.find(c => c.id === section.center);
                    const rightCls = classes.find(c => c.id === section.right);
                    contentHtml += `<div class="c1-card__row c1-card__row--three-column">`;
                    if (leftCls) contentHtml += `<div class="c1-card__column">${this.renderC2Section(leftCls, allMaps, options)}</div>`;
                    if (centerCls) contentHtml += `<div class="c1-card__column">${this.renderC2Section(centerCls, allMaps, options)}</div>`;
                    if (rightCls) contentHtml += `<div class="c1-card__column">${this.renderC2Section(rightCls, allMaps, options)}</div>`;
                    contentHtml += `</div>`;
                } else if (section.type === 'two-column') {
                    const leftCls = classes.find(c => c.id === section.left);
                    const rightCls = section.right ? classes.find(c => c.id === section.right) : null;
                    contentHtml += `<div class="c1-card__row">`;
                    if (leftCls) contentHtml += `<div class="c1-card__column">${this.renderC2Section(leftCls, allMaps, options)}</div>`;
                    if (rightCls) contentHtml += `<div class="c1-card__column">${this.renderC2Section(rightCls, allMaps, options)}</div>`;
                    contentHtml += `</div>`;
                } else if (section.type === 'stacked-columns') {
                    // Use CSS Grid renderer for chronological alignment
                    contentHtml += this.renderChronologicalGrid(section, classes, allMaps, options);
                } else if (section.type === 'explicit-grid') {
                    // Use explicit grid layout with defined row positions
                    contentHtml += this.renderExplicitGrid(section, options);
                }
            });
        }
        const c1PlaceholderCount = allMaps.filter(m => m.map.placeholder || m.map.incomplete).length;
        const c1PlaceholderToggle = c1PlaceholderCount > 0
            ? `<button type="button" class="class-card__placeholder-toggle" data-showing="false" title="Show maps marked to-be-added or incomplete">
                   <span class="class-card__placeholder-toggle-label">Show ${c1PlaceholderCount} to be added</span>
               </button>`
            : '';

        card.innerHTML = `
            <div class="c1-card__header"><h3 class="c1-card__title">${this.escapeHtml(c1.name)}</h3>${c1PlaceholderToggle}</div>
            ${timelineHtml}
            <div class="c1-card__content">${contentHtml}</div>`;

        this.addC1CardEventListeners(card, nonPlaceholderMaps);

        // Apply chronological alignment to stacked columns after a microtask
        // to ensure DOM is ready
        setTimeout(() => this.alignChronologicalColumns(card), 0);

        return card;
    }

    /** @param {Pick<LegacyClass, 'id' | 'name'>} cls @param {ClassMapEntry[]} allMaps @param {CardOptions} options @this {UIControllerThis} */
    renderC2Section(cls, allMaps, options) {
        const classMaps = allMaps.filter(m => m.classId === cls.id);
        const sorted = [...classMaps].sort((a, b) => (this.parseDateToTimestamp(b.map.date) || 0) - (this.parseDateToTimestamp(a.map.date) || 0));

        // Classes that use full date as derived name (DEDs and County EDs)
        const fullDateClasses = ['ni-deds', 'ni-county-eds', 'ni-admin-areas', 'ni-admin-counties'];
        const fullDateClassNames = new Set(['District Electoral Divisions', 'County Electoral Divisions', 'Administrative Areas']);
        // Classes that use year as name but show date as subtitle (Wards and DEAs)
        const yearWithSubtitleClasses = ['ni-wards', 'ni-deas'];
        // Classes that use the actual map name (NI constituencies with suffixes like Assembly, Forum, etc).
        // The LiDAR/3D cards group distinct maps (locations), not year-variants, so list them by name.
        const fullNameClasses = ['ni-assembly', 'flat-flat-lidar-pointclouds', 'flat-flat-ni-lidar-dem'];
        const normalizedClassName = String(cls?.name || '').replace(/\s*\([^)]*\)/g, '').trim();

        // When all maps in this section share the same year, showing the year
        // for each entry is useless — fall back to using map names instead.
        const allYears = sorted.map(({ map }) => this.getYear(map.date)).filter(Boolean);
        const allSameYear = allYears.length > 1 && allYears.every(y => y === allYears[0]);

        const membersHtml = sorted.map(({ map }) => {
            const isLoaded = this.isMapLoadedState(map.id, options);
            const isPlaceholder = map.placeholder;
            const isIncomplete = map.incomplete;
            const hasVariants = map.variants && map.variants.length > 0;

            let displayName;
            let dateSubtitle = '';

            if (map.id === 'cso-urban-areas-2022') {
                displayName = '2022';
            } else if (fullDateClasses.includes(cls.id) || fullDateClassNames.has(normalizedClassName)) {
                // Show full date as the derived name
                displayName = this.formatMapDate(map.date, map) || map.name;
            } else if (yearWithSubtitleClasses.includes(cls.id)) {
                // Show year as name with date subtitle
                displayName = this.getYear(map.date) || map.name;
                const fullDate = this.formatMapDate(map.date, map);
                if (fullDate && fullDate !== displayName) {
                    dateSubtitle = `<span class="class-member__date">${fullDate}</span>`;
                }
            } else if (fullNameClasses.includes(cls.id) || allSameYear) {
                // Use the actual map name (e.g., "2023 Assembly", "1995 Forum",
                // or when all maps share the same year like Garda Regions/Divisions/etc.)
                displayName = map.name;
            } else {
                // Default: show year
                displayName = this.getYear(map.date) || map.name;
            }

            // Expand button for maps with variants (isGroup)
            const variantsExpandedByDefault = hasVariants && this.shouldExpandVariantsByDefault(map);
            const expandBtn = hasVariants ? `<button class="btn btn--icon btn--xs variants-toggle ${variantsExpandedByDefault ? 'active' : ''}" data-map-id="${map.id}" title="${variantsExpandedByDefault ? 'Hide variants' : 'Show variants'}">&#9660;</button>` : '';

            // Variants dropdown HTML (for isGroup maps)
            const variantsHtml = hasVariants ? this.renderVariantsDropdown(map, isLoaded) : '';

            const heightStyle = (!options.ignoreMemberHeight && map.style?.['height']) ? `height: ${map.style['height']};` : '';
            return `
                <div class="class-member ${isLoaded ? 'class-member--loaded' : ''} ${isPlaceholder ? 'class-member--placeholder' : ''} ${isIncomplete ? 'class-member--incomplete' : ''} ${hasVariants ? 'class-member--has-variants' : ''}" data-map-id="${map.id}" data-date="${map.date || ''}" style="--map-color: ${map.style?.color || MAP_COLOURS.swatch};${heightStyle}">
                ${this.renderThumbnailZone(this.getThumbnailId(map), 'class-member__thumbnail', '28px')}
                <div class="class-member__info">${!isPlaceholder ? `<a href="#" class="class-member__name class-member__name-link" data-detail-map-id="${map.id}">${displayName}</a>` : `<span class="class-member__name">${displayName}</span>`}${dateSubtitle}
                ${map.changeNote ? `<span class="class-member__change-note">${this.escapeHtml(map.changeNote)}</span>` : ''}
                ${!isPlaceholder ? `<span class="class-member__provider">${this.escapeHtml(this.renderMapProviderSummary(map))}</span>` : ''}
                ${isPlaceholder ? '<span class="class-member__placeholder-badge">To Be Added</span>' : isIncomplete ? '<span class="class-member__incomplete-badge">Incomplete</span>' : ''}
            </div>
                ${!isPlaceholder ? `<div class="class-member__actions">${expandBtn}\n                        <button class="btn btn--icon btn--xs visibility-btn" data-map-id="${map.id}" title="${isLoaded ? 'Hide' : 'Show'}">\n                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>\n                        </button>\n                        <button class="btn btn--icon btn--xs load-btn" data-map-id="${map.id}" title="${isLoaded ? 'Unload' : 'Load'}">${this.getLoadButtonIcon(isLoaded)}</button>\n                        <button class="btn btn--icon btn--xs copy-url-btn" data-map-id="${map.id}" title="Copy shareable URL">\n                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>\n                        </button>\n                        <button class="btn btn--icon btn--xs download-fgb-btn" data-map-id="${map.id}" title="Download FGB">\n                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>\n                        </button>\n                        <div class="overflow-menu">\n                            <button class="overflow-menu__trigger" title="More actions"></button>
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
            </div>${variantsHtml} `;
        }).join('');

        const fullWidthClass = options.fullWidth ? ' c1-card__section--full' : '';
        return `<div class="c1-card__section${fullWidthClass}" data-class-id="${cls.id}">
            <div class="c1-card__section-header">${this.escapeHtml(cls.name)}</div>
            <div class="c1-card__section-members">${membersHtml}</div>
        </div>`;
    }

    /**
     * Render stacked columns as a CSS Grid for proper chronological alignment.
     * 
     * Position-Based Implementation:
     * - Rows are determined by item POSITION (index), not year values
     * - First item in each column ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ row 2 (row 1 is column headers)
     * - Second item in each column ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ row 3, etc.
     * - This aligns items across columns by their position in the list
     */
    /** @param {C1StackedSection} section @param {LegacyClass[]} classes @param {ClassMapEntry[]} allMaps @param {CardOptions} options @this {UIControllerThis} */
    renderChronologicalGrid(section, classes, allMaps, options) {
        // =================================================================
        // STEP 1: Build column data with separate headers and entries
        // =================================================================
        /** @type {Array<{ items: ChronologicalGridItem[], header: string, isStacked: boolean, colIndex: number }>} */
        const columnsData = [];

        section.columns.forEach((col, colIndex) => {
            const classIds = col.stack || (col.classId ? [col.classId] : []);
            const isStacked = classIds.length > 1;
            /** @type {ChronologicalGridItem[]} */
            const items = [];

            classIds.forEach(classId => {
                const cls = classes.find(c => c.id === classId);
                if (!cls) return;

                const classMaps = allMaps.filter(m => m.classId === cls.id);
                const sorted = [...classMaps].sort((a, b) =>
                    (this.parseDateToTimestamp(b.map.date) || 0) - (this.parseDateToTimestamp(a.map.date) || 0)
                );

                sorted.forEach(({ map }, idx) => {
                    const year = parseInt(String(this.getYear(map.date)));
                    if (!year) return;

                    // For stacked columns: add header before first entry of each class
                    if (idx === 0 && isStacked) {
                        items.push({
                            type: 'header',
                            year: year,
                            name: cls.name,
                            classId: cls.id
                        });
                    }

                    items.push({
                        type: 'entry',
                        year: year,
                        map: map,
                        className: cls.name,
                        classId: cls.id,
                        isLoaded: this.isMapLoadedState(map.id, options),
                        isPlaceholder: map.placeholder,
                        isIncomplete: map.incomplete
                    });
                });
            });

            // Column header text
            const firstClassId = classIds[0];
            const firstClass = classes.find(c => c.id === firstClassId);
            const headerText = isStacked ? '' : (firstClass?.name || '');

            columnsData.push({
                items,
                header: headerText,
                isStacked,
                colIndex
            });
        });

        if (columnsData.every(c => c.items.length === 0)) return '';

        // =================================================================
        // STEP 2: Determine total rows needed (max items across all columns)
        // =================================================================
        const maxItems = Math.max(...columnsData.map(c => c.items.length));
        const numRows = maxItems;
        const numCols = columnsData.length;

        // =================================================================
        // STEP 3: Assign grid positions using POSITION-BASED indexing
        // Each item's row = its index in the column + 2 (row 1 is headers)
        // =================================================================
        columnsData.forEach(col => {
            col.items.forEach((item, i) => {
                // Row based on position, not year
                item.gridRowStart = i + 2; // +2 because row 1 is column headers

                if (item.type === 'header') {
                    // Header takes just one row
                    item.gridRowEnd = item.gridRowStart + 1;
                } else {
                    // Entry spans to the next item's row
                    const nextItem = col.items[i + 1];
                    if (nextItem) {
                        item.gridRowEnd = (i + 1) + 2; // Next item's position + 2
                    } else {
                        item.gridRowEnd = numRows + 2;
                    }
                }
            });
        });

        // =================================================================
        // STEP 4: Build the CSS Grid HTML
        // =================================================================
        let html = `<div class="c1-chronological-grid" style="--num-columns: ${numCols}; --num-rows: ${numRows};">`;

        // Column headers (row 1)
        columnsData.forEach((col, colIdx) => {
            html += `<div class="c1-grid-header" style="grid-column: ${colIdx + 1}; grid-row: 1;">${this.escapeHtml(col.header)}</div>`;
        });

        // Render all items (headers and entries)
        columnsData.forEach((col, colIdx) => {
            const gridCol = colIdx + 1;

            col.items.forEach(item => {
                if (item.type === 'header') {
                    // Section header
                    html += `<div class="c1-grid-section-header" style="grid-column: ${gridCol}; grid-row: ${item.gridRowStart};">`;
                    html += this.escapeHtml(item.name);
                    html += '</div>';
                } else {
                    // Entry
                    const loadedClass = item.isLoaded ? ' c1-grid-entry--loaded' : '';
                    const placeholderClass = item.isPlaceholder ? ' c1-grid-entry--placeholder' : '';
                    const incompleteClass = item.isIncomplete ? ' c1-grid-entry--incomplete' : '';
                    const displayYear = this.getYear(item.map.date) || item.map.name;
                    const color = item.map.style?.color || MAP_COLOURS.swatch;

                    html += `<div class="c1-grid-cell${placeholderClass}${incompleteClass}" style="grid-column: ${gridCol}; grid-row: ${item.gridRowStart} / ${item.gridRowEnd}; --map-color: ${color};">`;
                    html += `<div class="c1-grid-entry${loadedClass}${placeholderClass}${incompleteClass}" data-map-id="${item.map.id}" data-date="${item.map.date || ''}">`;
                    html += this.renderThumbnailZone(this.getThumbnailId(item.map), 'c1-entry__thumbnail', '22px');
                    html += '<div class="c1-entry-content">';
                    html += `<span class="c1-entry-year">${displayYear}</span>`;
                    if (!item.isPlaceholder && item.map.provider) {
                        html += `<span class="c1-entry-provider">${this.escapeHtml(item.map.provider.join(', '))}</span>`;
                    }
                    html += '</div>';

                    if (item.isPlaceholder) {
                        html += '<span class="c1-placeholder-badge">To Be Added</span>';
                    } else if (item.isIncomplete) {
                        html += '<span class="c1-incomplete-badge">Incomplete</span>';
                    }

                    if (!item.isPlaceholder) {
                        html += `<button class="btn btn--icon btn--xs visibility-btn" data-map-id="${item.map.id}" title="${item.isLoaded ? 'Hide' : 'Show'}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                        </button>`;
                        html += `<button class="c1-load-btn load-btn" data-map-id="${item.map.id}" title="${item.isLoaded ? 'Unload' : 'Load'}">${this.getLoadButtonIcon(item.isLoaded)}</button>`;
                        html += `<button class="btn btn--icon btn--xs copy-url-btn" data-map-id="${item.map.id}" title="Copy shareable URL">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                        </button>`;
                        html += `<button class="btn btn--icon btn--xs download-fgb-btn" data-map-id="${item.map.id}" title="Download FGB">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                        </button>`;
                        html += `<div class="overflow-menu">
                            <button class="overflow-menu__trigger" title="More actions"></button>
                            <div class="overflow-menu__dropdown">
                                <button class="overflow-menu__item visibility-btn" data-map-id="${item.map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                    Toggle visibility
                                </button>
                                <button class="overflow-menu__item copy-url-btn" data-map-id="${item.map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                                    Copy URL
                                </button>
                                <button class="overflow-menu__item download-fgb-btn" data-map-id="${item.map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                                    Download FGB
                                </button>
                                ${this.renderOsniOverflowItems(item.map)}
                            </div>
                        </div>`;
                    }

                    html += '</div></div>';
                }
            });
        });

        // Fill empty cells for columns with fewer items
        for (let rowIdx = 0; rowIdx < numRows; rowIdx++) {
            const gridRow = rowIdx + 2;

            columnsData.forEach((col, colIdx) => {
                const gridCol = colIdx + 1;

                // Check if any item covers this row
                // STEP 3 gave every item its rows.
                const covered = col.items.some(item =>
                    /** @type {number} */ (item.gridRowStart) <= gridRow && gridRow < /** @type {number} */ (item.gridRowEnd)
                );

                if (!covered) {
                    html += `<div class="c1-grid-cell c1-grid-cell--empty" style="grid-column: ${gridCol}; grid-row: ${gridRow};"></div>`;
                }
            });
        }

        html += '</div>'; // .c1-chronological-grid

        return html;
    }

    /**
     * Render an explicit grid layout with defined row positions.
     * This is used for the Constituencies section where cell spans are
     * explicitly defined in the data rather than calculated.
     */
    /** @param {C1ExplicitGridSection} section @param {CardOptions} options @this {UIControllerThis} */
    renderExplicitGrid(section, options) {
        const totalRows = section.totalRows || 33;
        const numCols = section.columns.length;

        let html = `<div class="c1-explicit-grid" style="--num-columns: ${numCols}; --num-rows: ${totalRows};">`;

        // Render column headers (row 1)
        section.columns.forEach((col, colIdx) => {
            html += `<div class="c1-grid-header" style="grid-column: ${colIdx + 1}; grid-row: 1;">${this.escapeHtml(col.header || '')}</div>`;
        });

        // Render all items
        section.columns.forEach((col, colIdx) => {
            const gridCol = colIdx + 1;

            col.items.forEach(item => {
                const rows = item.rows || [];
                if (rows.length === 0) return;

                const gridRowStart = Math.min(...rows);
                const gridRowEnd = Math.max(...rows) + 1;

                if (item.type === 'header') {
                    // Section header (e.g., "Assembly", "Forum")
                    html += `<div class="c1-grid-section-header" style="grid-column: ${gridCol}; grid-row: ${gridRowStart} / ${gridRowEnd};">`;
                    html += this.escapeHtml(item.label);
                    html += '</div>';
                } else if (item.type === 'annotation') {
                    // Annotation text (e.g., "1986 - Assembly dissolved")
                    html += `<div class="c1-grid-annotation" style="grid-column: ${gridCol}; grid-row: ${gridRowStart} / ${gridRowEnd};">`;
                    html += `<em>${this.escapeHtml(item.label)}</em>`;
                    html += '</div>';
                } else if (item.mapId) {
                    // Map entry
                    const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(item.mapId));
                    if (!map) {
                        // Map not found - render placeholder
                        html += `<div class="c1-grid-cell c1-grid-cell--empty" style="grid-column: ${gridCol}; grid-row: ${gridRowStart} / ${gridRowEnd};"></div>`;
                        return;
                    }

                    const isLoaded = this.isMapLoadedState(map.id, options);
                    const isPlaceholder = map.placeholder;
                    const isIncomplete = map.incomplete;
                    const loadedClass = isLoaded ? ' c1-grid-entry--loaded' : '';
                    const placeholderClass = isPlaceholder ? ' c1-grid-entry--placeholder' : '';
                    const incompleteClass = isIncomplete ? ' c1-grid-entry--incomplete' : '';
                    const displayYear = this.getYear(map.date) || map.name;
                    const color = map.style?.color || MAP_COLOURS.swatch;

                    html += `<div class="c1-grid-cell${placeholderClass}${incompleteClass}" style="grid-column: ${gridCol}; grid-row: ${gridRowStart} / ${gridRowEnd}; --map-color: ${color};">`;
                    html += `<div class="c1-grid-entry${loadedClass}${placeholderClass}${incompleteClass}" data-map-id="${map.id}" data-date="${map.date || ''}">`;
                    html += this.renderThumbnailZone(this.getThumbnailId(map), 'c1-entry__thumbnail', '22px');
                    html += '<div class="c1-entry-content">';
                    html += `<span class="c1-entry-year">${displayYear}</span>`;
                    if (!isPlaceholder && map.provider) {
                        html += `<span class="c1-entry-provider">${this.escapeHtml(map.provider.join(', '))}</span>`;
                    }
                    html += '</div>';

                    if (isPlaceholder) {
                        html += '<span class="c1-placeholder-badge">To Be Added</span>';
                    } else if (isIncomplete) {
                        html += '<span class="c1-incomplete-badge">Incomplete</span>';
                    }

                    if (!isPlaceholder) {
                        html += `<button class="btn btn--icon btn--xs visibility-btn" data-map-id="${map.id}" title="${isLoaded ? 'Hide' : 'Show'}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                        </button>`;
                        html += `<button class="c1-load-btn load-btn" data-map-id="${map.id}" title="${isLoaded ? 'Unload' : 'Load'}">${this.getLoadButtonIcon(isLoaded)}</button>`;
                        html += `<button class="btn btn--icon btn--xs copy-url-btn" data-map-id="${map.id}" title="Copy shareable URL">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                        </button>`;
                        html += `<button class="btn btn--icon btn--xs download-fgb-btn" data-map-id="${map.id}" title="Download FGB">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                        </button>`;
                        html += `<div class="overflow-menu">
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
                        </div>`;
                    }

                    html += '</div></div>';
                }
            });
        });

        // Fill empty cells
        for (let rowIdx = 2; rowIdx <= totalRows + 1; rowIdx++) {
            section.columns.forEach((col, colIdx) => {
                const gridCol = colIdx + 1;

                // Check if any item covers this row
                const covered = col.items.some(item => {
                    const rows = item.rows || [];
                    const start = Math.min(...rows);
                    const end = Math.max(...rows) + 1;
                    return start <= rowIdx && rowIdx < end;
                });

                if (!covered) {
                    html += `<div class="c1-grid-cell c1-grid-cell--empty" style="grid-column: ${gridCol}; grid-row: ${rowIdx};"></div>`;
                }
            });
        }

        html += '</div>'; // .c1-explicit-grid

        return html;
    }

    /**
     * Align map entries chronologically across stacked columns.
     * This is now a no-op since grid-based rendering handles alignment.
     * Kept for backward compatibility.
     */
    /** @param {HtmlElementRoot} _card @this {UIControllerThis} */
    alignChronologicalColumns(_card) {
        // No longer needed - grid-based rendering handles alignment
    }

    /** @param {HtmlElementRoot} card @param {ClassMapEntry[]} nonPlaceholderMaps @this {UIControllerThis} */
    addC1CardEventListeners(card, nonPlaceholderMaps) {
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

            // Handle variants toggle button
            if (btn.classList.contains('variants-toggle')) {
                e.stopPropagation();
                this.toggleVariants(mapId, card);
                return;
            }

            if (btn.classList.contains('load-btn')) {
                e.stopPropagation();
                // Support old .class-member, new .c1-grid-entry, and variant items
                const memberEl = btn.closest('.class-member, .c1-grid-entry, .variant-item');
                const isLoaded = memberEl?.classList.contains('class-member--loaded') ||
                    memberEl?.classList.contains('c1-grid-entry--loaded') ||
                    memberEl?.classList.contains('variant-item--loaded');
                this.handleLoadToggle(mapId, Boolean(isLoaded));
            } else if (btn.classList.contains('visibility-btn')) {
                e.stopPropagation();
                btn.closest('.overflow-menu')?.classList.remove('overflow-menu--open');
                if (this.onMapToggle) this.onMapToggle(mapId);
            } else if (btn.classList.contains('copy-url-btn')) {
                e.stopPropagation();
                btn.closest('.overflow-menu')?.classList.remove('overflow-menu--open');
                this.copyMapUrl(mapId, btn);
            } else if (btn.classList.contains('download-fgb-btn')) {
                e.stopPropagation();
                btn.closest('.overflow-menu')?.classList.remove('overflow-menu--open');
                if (this.onDownloadFgb) this.onDownloadFgb(mapId);
            }
        });

        // Grid entry clicks — single delegated listener on the card replaces
        // one listener per .c1-grid-entry. Card-level delegation also catches
        // entries added later (e.g. when a chunked grid expands).
        card.addEventListener('click', (e) => {
            const entryEl = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('.c1-grid-entry'));
            if (!entryEl || !card.contains(entryEl)) return;
            if (/** @type {Element} */ (e.target).closest('button')) return;
            const mapId = entryEl.dataset['mapId'];
            if (!mapId || entryEl.classList.contains('c1-grid-entry--placeholder')) return;
            const isLoaded = entryEl.classList.contains('c1-grid-entry--loaded');
            if (isLoaded && this.onMapToggle) this.onMapToggle(mapId);
            else this.handleLoadToggle(mapId, false);
        });

        const slider = /** @type {HTMLInputElement | null} */ (card.querySelector('.timeline-slider'));
        const timelineContainer = /** @type {ViewElement | null} */ (card.querySelector('.class-card__timeline'));
        if (slider && timelineContainer) {
            const labels = card.querySelectorAll('.timeline-labels span');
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

                // Sort maps: wards before deas (for LGEA C1 card)
                mapsToLoad.sort((a, b) => {
                    const aIsWard = a.classId === 'ni-wards' ? 0 : 1;
                    const bIsWard = b.classId === 'ni-wards' ? 0 : 1;
                    return aIsWard - bIsWard;
                });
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

        // Track section header sticky behavior for explicit grids
        this.initSectionHeaderScrollTracking(card);
    }

    /** @param {C1Record} c1 @this {UIControllerThis} */
    getC1ClassIds(c1) {
        /** @type {string[]} */
        const ids = [];
        if (c1.c2s) ids.push(...c1.c2s);
        if (c1.rows) c1.rows.forEach(r => { if (r.left) ids.push(r.left); if (r.right) ids.push(r.right); });
        if (c1.sections) c1.sections.forEach(s => {
            if (s.classId) ids.push(s.classId);
            if (s.left) ids.push(s.left);
            if (s.center) ids.push(s.center);
            if (s.right) ids.push(s.right);
            // Handle stacked-columns with columns array
            if (s.columns) s.columns.forEach(col => {
                if (col.classId) ids.push(col.classId);
                if (col.stack) ids.push(...col.stack);
            });
        });
        return [...new Set(ids)];
    }
}
