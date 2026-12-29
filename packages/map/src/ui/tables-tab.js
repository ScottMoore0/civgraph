/**
 * The Tables tab: its features, columns, filter and table.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import dataService from '../data-service.js';
import { isLocalPath } from '../../../core/src/internal-notes.mjs';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller.js').UIControllerFields} UIControllerFields */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('../ui-controller-types.d.ts').HtmlElementRoot} HtmlElementRoot */
/** @typedef {import('../ui-controller-types.d.ts').TableRow} TableRow */
/** @typedef {import('../ui-controller-types.d.ts').BuildManifest} BuildManifest */

export class TablesTabMethods {
    // ============================================
    // Tables Tab (Step 6)
    // ============================================

    /** @this {UIControllerThis} */
    initializeTables() {
        if (this.tablesInitialized) return;
        this.setupTablesTab();
        this.loadTablesData();
        this.tablesInitialized = true;
    }

    /** @this {UIControllerThis} */
    setupTablesTab() {
        const dataTypeSelect = document.getElementById('tablesDataType');
        const searchInput = document.getElementById('tablesSearch');

        if (!dataTypeSelect) return;

        // State for tables
        /** @type {UIControllerFields['tablesState']} */ this.tablesState = {
            dataType: 'maps',
            searchQuery: '',
            sortKey: null,
            sortDir: 'asc',
            currentPage: 1,
            pageSize: 50,
            allData: [],
            filteredData: [],
            columns: [],
            // New: Dynamic column management for All Features
            allColumns: [],              // All discovered columns sorted by coverage
            columnCoverage: new Map(),   // column -> Set of mapIds that have this column
            visibleColumnCount: 3,       // Start with base columns (name, map, category)
            manifestData: null           // Cache the manifest for column recalculation
        };

        dataTypeSelect.addEventListener('change', (e) => {
            // The data type control is a select.
            this.tablesState.dataType = /** @type {HTMLSelectElement} */ (e.target).value;
            this.tablesState.currentPage = 1;
            this.loadTablesData();
        });

        if (searchInput) {
            /** @type {ReturnType<typeof setTimeout> | undefined} */
            let debounce;
            searchInput.addEventListener('input', (e) => {
                clearTimeout(debounce);
                debounce = setTimeout(() => {
                    // The search control is an input.
                    this.tablesState.searchQuery = /** @type {HTMLInputElement} */ (e.target).value.trim().toLowerCase();
                    this.tablesState.currentPage = 1;
                    this.filterAndRenderTable();
                }, 200);
            });
        }
    }

    /** @this {UIControllerThis} */
    loadTablesData() {
        const container = document.getElementById('tablesContainer');
        if (!container) return;

        const data = dataService.getData();
        if (!data) {
            container.innerHTML = '<p class="text-muted">Loading data...</p>';
            return;
        }

        switch (this.tablesState.dataType) {
            case 'maps':
                this.tablesState.allData = (data.maps || []).map(m => ({
                    id: m.id,
                    name: m.name,
                    category: m.category || '',
                    provider: (m.provider || []).join(', '),
                    date: m.date || '',
                    featured: m.featured ? 'Yes' : 'No'
                }));
                this.tablesState.columns = ['name', 'category', 'provider', 'date', 'featured'];
                break;

            case 'books':
                this.tablesState.allData = (data.books || []).map(b => ({
                    id: b.id,
                    title: b.title || b['name'],
                    authors: (b.authors || []).join(', '),
                    year: b['year'] || '',
                    publisher: b['publisher'] || ''
                }));
                this.tablesState.columns = ['title', 'authors', 'year', 'publisher'];
                break;

            case 'allFeatures':
                // This would need async loading from multiple FGB files
                container.innerHTML = '<p class="text-muted">Loading all features... This may take a moment.</p>';
                this.loadAllFeatures();
                return;

            case 'features':
                // Only loaded features
                if (this.onGetLoadedFeatures) {
                    this.tablesState.allData = this.onGetLoadedFeatures() || [];
                    this.tablesState.columns = this.calculateDynamicColumns(this.tablesState.allData);
                } else {
                    this.tablesState.allData = [];
                    this.tablesState.columns = [];
                }
                break;
        }

        this.filterAndRenderTable();
    }

    /** @this {UIControllerThis} */
    async loadAllFeatures() {
        const container = document.getElementById('tablesContainer');
        if (!container) return;

        // Clear existing data immediately to avoid stale data being shown
        this.tablesState.allData = [];
        this.tablesState.filteredData = [];
        this.tablesState.columns = [];
        this.tablesState.allColumns = [];
        this.tablesState.columnCoverage = new Map();
        this.tablesState.visibleColumnCount = 3; // Reset to base columns
        container.innerHTML = '<p class="text-muted">Loading all features... This may take a moment.</p>';

        try {
            // Load the build manifest which contains all individual features
            const response = await fetch('./data/build-manifest.json');
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            /** @type {BuildManifest} */
            const manifest = await response.json();
            this.tablesState.manifestData = manifest; // Cache for column recalculation

            const data = dataService.getData();
            /** @type {TableRow[]} */
            const allFeatures = [];
            /** @type {Map<string, Set<string>>} */
            const columnCoverage = new Map(); // column -> Set<mapId>
            const totalMapCount = Object.keys(manifest.files || {}).length;

            // Extract all individual features from each map and track property coverage
            for (const [mapId, mapData] of Object.entries(manifest.files || {})) {
                if (!mapData.features) continue;

                // Get map metadata for display name and category
                const mapInfo = (data?.maps || []).find(m => m.id === mapId);
                const mapName = mapInfo?.name || mapId;
                const category = mapInfo?.category || '';

                // Track which properties this map has (for coverage reporting)
                /** @type {Set<string>} */
                const mapProperties = new Set();

                for (const feature of mapData.features) {
                    // Build feature object with base columns
                    /** @type {TableRow} */
                    const featureObj = {
                        name: feature.name || `Feature ${feature.index + 1}`,
                        map: mapName,
                        mapId: mapId,
                        category: category,
                        index: feature.index
                    };

                    // Handle properties - can be array (old format) or object (new format with values)
                    const props = feature.properties;
                    if (props && typeof props === 'object' && !Array.isArray(props)) {
                        // New format: object with key-value pairs
                        for (const [propName, propValue] of Object.entries(props)) {
                            if (isLocalPath(propValue)) continue; // a folder on a publisher's computer
                            mapProperties.add(propName);
                            // Add property value to feature object for display
                            featureObj[propName] = propValue;
                        }
                    } else if (Array.isArray(props)) {
                        // Old format: array of property names (no values available)
                        for (const propName of props) {
                            mapProperties.add(propName);
                        }
                    }

                    allFeatures.push(featureObj);
                }

                // Update columnCoverage for all properties found in this map
                for (const prop of mapProperties) {
                    if (!columnCoverage.has(prop)) {
                        columnCoverage.set(prop, new Set());
                    }
                    /** @type {Set<string>} */ (columnCoverage.get(prop)).add(mapId);
                }
            }

            this.tablesState.allData = allFeatures;
            this.tablesState.columnCoverage = columnCoverage;
            this.tablesState.totalMapCount = totalMapCount;

            // Now calculate sorted columns since we have actual property values
            this.calculateSortedColumns();

            this.filterAndRenderTable();
        } catch (e) {
            console.error('[UIController] Failed to load build manifest:', e);
            container.innerHTML = '<p class="text-muted">Failed to load features. The build manifest may not be available.</p>';
        }
    }

    /**
     * Calculate columns sorted by coverage (universal first, then descending by map count)
     * Called on initial load and when filter changes
     */
    /** @param {Set<unknown> | null} [filteredMapIds] @this {UIControllerThis} */
    calculateSortedColumns(filteredMapIds = null) {
        const baseColumns = ['name', 'map', 'category'];
        const columnCoverage = this.tablesState.columnCoverage;

        // Determine which maps to consider
        /** @type {Set<unknown>} */
        let relevantMapIds;
        if (filteredMapIds && filteredMapIds.size > 0) {
            relevantMapIds = filteredMapIds;
        } else {
            // Use all maps
            relevantMapIds = new Set();
            for (const mapSet of columnCoverage.values()) {
                for (const mapId of mapSet) {
                    relevantMapIds.add(mapId);
                }
            }
        }

        const totalMaps = relevantMapIds.size;
        if (totalMaps === 0) {
            this.tablesState.columns = baseColumns;
            this.tablesState.allColumns = baseColumns;
            return;
        }

        // Calculate coverage for each column relative to the relevant maps
        /** @type {Array<{ column: string, mapCount: number, isUniversal: boolean }>} */
        const columnStats = [];
        for (const [col, mapSet] of columnCoverage.entries()) {
            // Count how many of the relevant maps have this column
            let relevantCount = 0;
            for (const mapId of mapSet) {
                if (relevantMapIds.has(mapId)) {
                    relevantCount++;
                }
            }
            if (relevantCount > 0) {
                columnStats.push({
                    column: col,
                    mapCount: relevantCount,
                    isUniversal: relevantCount === totalMaps
                });
            }
        }

        // Sort: universal columns first (alphabetically), then by mapCount descending, then alphabetically
        columnStats.sort((a, b) => {
            if (a.isUniversal !== b.isUniversal) {
                return a.isUniversal ? -1 : 1; // Universal first
            }
            if (a.mapCount !== b.mapCount) {
                return b.mapCount - a.mapCount; // Higher coverage first
            }
            return a.column.localeCompare(b.column); // Alphabetical tiebreaker
        });

        // Build final column list
        const sortedColumns = columnStats.map(s => s.column);
        this.tablesState.allColumns = [...baseColumns, ...sortedColumns];

        // Count universal columns and high-coverage columns (>50% of maps)
        const universalCount = columnStats.filter(s => s.isUniversal).length;
        const highCoverageCount = columnStats.filter(s => s.mapCount >= totalMaps * 0.5).length;

        // Initial visible columns: base + universal + up to 7 more high-coverage columns
        // Show at least 10 total columns by default (or all if fewer exist)
        const minDynamicColumns = 7; // Show at least 7 dynamic columns beyond base
        const targetVisible = baseColumns.length + Math.max(universalCount + highCoverageCount, minDynamicColumns);
        this.tablesState.visibleColumnCount = Math.min(targetVisible, this.tablesState.allColumns.length);

        // Update columns to show
        this.tablesState.columns = this.tablesState.allColumns.slice(0, this.tablesState.visibleColumnCount);

    }

    /** @param {TableRow[]} features @this {UIControllerThis} */
    calculateDynamicColumns(features) {
        if (!features || features.length === 0) return ['name', 'mapName'];

        /** @type {Set<string>} */
        const allKeys = new Set();
        features.slice(0, 100).forEach(f => {
            Object.keys(f).forEach(k => allKeys.add(k));
        });

        // Prioritize common columns
        const priority = ['name', 'Name', 'NAME', 'mapName', 'area', 'perimeter', 'date'];
        const columns = priority.filter(k => allKeys.has(k));

        // Add remaining columns
        allKeys.forEach(k => {
            if (!columns.includes(k) && !['geometry', 'id'].includes(k)) {
                columns.push(k);
            }
        });

        return columns.slice(0, 10); // Limit columns
    }

    /** @this {UIControllerThis} */
    filterAndRenderTable() {
        const container = document.getElementById('tablesContainer');
        if (!container) return;

        const query = this.tablesState.searchQuery;

        // Filter
        this.tablesState.filteredData = this.tablesState.allData.filter(row => {
            if (!query) return true;
            return Object.values(row).some(v =>
                String(v).toLowerCase().includes(query)
            );
        });

        // Recalculate columns based on filtered data (for All Features only)
        if (this.tablesState.dataType === 'allFeatures' && this.tablesState.columnCoverage.size > 0) {
            // Get unique mapIds from filtered data
            const filteredMapIds = new Set(this.tablesState.filteredData.map(row => row['mapId']));
            this.calculateSortedColumns(filteredMapIds);
        }

        // Sort
        if (this.tablesState.sortKey) {
            const key = this.tablesState.sortKey;
            const dir = this.tablesState.sortDir === 'asc' ? 1 : -1;
            this.tablesState.filteredData.sort((a, b) => {
                const aVal = a[key] ?? '';
                const bVal = b[key] ?? '';
                if (typeof aVal === 'number' && typeof bVal === 'number') {
                    return (aVal - bVal) * dir;
                }
                return String(aVal).localeCompare(String(bVal)) * dir;
            });
        }

        this.renderTable(container);
    }

    /** @param {HtmlElementRoot} container @this {UIControllerThis} */
    renderTable(container) {
        const { filteredData, columns, currentPage, pageSize, allColumns, visibleColumnCount } = this.tablesState;
        const totalPages = Math.ceil(filteredData.length / pageSize);
        const start = (currentPage - 1) * pageSize;
        const pageData = filteredData.slice(start, start + pageSize);

        // Check if there are more columns to show
        const hasMoreColumns = allColumns && allColumns.length > visibleColumnCount;
        const remainingColumns = hasMoreColumns ? allColumns.length - visibleColumnCount : 0;

        let html = `
            <div class="tables-stats">
                Showing ${this.formatDisplayValue(start + 1)}-${this.formatDisplayValue(Math.min(start + pageSize, filteredData.length))} of ${this.formatDisplayValue(filteredData.length)} features
                ${allColumns && allColumns.length > 3 ? ` &middot; ${this.formatDisplayValue(columns.length)} of ${this.formatDisplayValue(allColumns.length)} columns` : ''}
            </div>
            <div class="tables-wrapper tables-wrapper--scrollable">
                <table class="data-table data-table--scrollable">
                    <thead>
                        <tr>
                            ${columns.map(col => `
                                <th class="data-table__header" data-sort-key="${col}">
                                    <span class="data-table__text">${this.escapeHtml(col)}${this.tablesState.sortKey === col ?
                (this.tablesState.sortDir === 'asc' ? ' ▲' : ' ▼') : ''}</span>
                                </th>
                            `).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        ${pageData.map(row => `
                            <tr>
                                ${columns.map(col => `
                                    <td class="data-table__cell"><span class="data-table__text">${this.escapeHtml(this.formatDisplayValue(row[col]))}</span></td>
                                `).join('')}
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;

        // Load More Columns button
        if (hasMoreColumns) {
            html += `
                <div class="tables-column-controls">
                    <button class="btn btn--sm btn--secondary tables-load-more-columns">
                        Load ${Math.min(20, remainingColumns)} More Columns (${remainingColumns} remaining)
                    </button>
                </div>
            `;
        }

        // Pagination
        if (totalPages > 1) {
            html += `
                <div class="tables-pagination">
                    <button class="btn btn--sm tables-pagination__btn" data-page="prev" ${currentPage === 1 ? 'disabled' : ''}>&larr; Prev</button>
                    <span class="tables-pagination__info">Page ${currentPage} of ${totalPages}</span>
                    <button class="btn btn--sm tables-pagination__btn" data-page="next" ${currentPage === totalPages ? 'disabled' : ''}>Next &rarr;</button>
                </div>
            `;
        }

        container.innerHTML = html;

        // Apply Excel-like sort/filter controls to feature attribute tables.
        const dataTable = container.querySelector('.data-table');
        if (dataTable && this.onSetupElectionTableControls) {
            this.onSetupElectionTableControls(dataTable);
        }

        // Load More Columns listener
        const loadMoreBtn = container.querySelector('.tables-load-more-columns');
        if (loadMoreBtn) {
            loadMoreBtn.addEventListener('click', () => {
                // Add 20 more columns
                this.tablesState.visibleColumnCount = Math.min(
                    this.tablesState.visibleColumnCount + 20,
                    this.tablesState.allColumns.length
                );
                this.tablesState.columns = this.tablesState.allColumns.slice(0, this.tablesState.visibleColumnCount);
                this.renderTable(container);
            });
        }

        // Pagination listeners
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.tables-pagination__btn')).forEach(btn => {
            btn.addEventListener('click', () => {
                const action = btn.dataset['page'];
                if (action === 'prev' && this.tablesState.currentPage > 1) {
                    this.tablesState.currentPage--;
                } else if (action === 'next' && this.tablesState.currentPage < totalPages) {
                    this.tablesState.currentPage++;
                }
                this.renderTable(container);
            });
        });
    }
}
