/**
 * The entity pages' data tables: markup, rows, filters, sorting, mounting and cell formats.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import { columnMenuHtml, columnValueLabel, columnValueMatches, compareColumnValues } from '../table-column-menu.mjs';
import { bindHeaderMenuTrigger, headerMenuContents, paintHeaderMenuState } from '../table-header-menu.mjs';
import { BODY_GROUP_ORDER, hasNumber } from '../entity-detail-data.mjs';
import { siteNumber } from '../../../core/src/format.js';
import { createTableFlow, takeProxyAnchor } from '../../../ui/src/columns.mjs';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('../ui-controller-types.d.ts').HtmlElementRoot} HtmlElementRoot */
/** @typedef {import('../ui-controller-types.d.ts').EntityRow} EntityRow */
/** @typedef {import('../ui-controller-types.d.ts').EntityColumn} EntityColumn */
/** @typedef {import('../ui-controller-types.d.ts').EntityColumns} EntityColumns */
/** @typedef {import('../ui-controller-types.d.ts').EntityTableSpec} EntityTableSpec */
/** @typedef {import('../ui-controller-types.d.ts').EntityTablePersist} EntityTablePersist */
/** @typedef {import('../table-column-menu.mjs').TableColumnKind} ColumnKind how a table column sorts: inferColumnKind's answer, an entity table column's `kind` (defined once, in table-column-menu.mjs) */

export class EntityTableMethods {
    /**
     * A cell's classes for its column: a number column's alignment, a date column's monospaced
     * figures (owner, 28 Nov 2026), and the column's own class.
     * @param {EntityColumn} column
     * @this {UIControllerThis}
     */
    _entityCellClass(column) {
        return [column.align === 'num' ? 'catalogue-detail__entity-num' : '', column.kind === 'date' ? 'catalogue-detail__entity-date' : '', column.cellClass || '']
            .filter(Boolean).join(' ');
    }

    /**
     * A table's markup, its rows still to come. options.cards: on a phone (600px or less) each row
     * is drawn as a card (main.css, catalogue-detail__entity-table--cards), still one table. The
     * table is drawn as the election pane draws its results tables (test2.css), each header cell
     * the trigger of its column's sort-and-filter menu (_initEntityDataTable).
     * @param {string} tableId @param {EntityColumns} columns @param {{ caption?: string | undefined, cards?: boolean | undefined }} [options]
     * @this {UIControllerThis}
     */
    _buildEntityTableMarkup(tableId, columns, options = {}) {
        const isHistoryTable = String(tableId || '').includes('history-table');
        const headerMarkup = `
                        <tr>
                            ${columns.map((column, idx) => `
                                <th scope="col" class="${this._entityCellClass(column)}" data-leaf-col-idx="${idx}" data-col="${this.escapeHtml(column.key)}"${column.fullLabel ? ` data-accessible-name="${this.escapeHtml(column.fullLabel)}"` : ''}${column.hint ? ` title="${this.escapeHtml(column.hint)}" aria-description="${this.escapeHtml(column.hint)}"` : ''}>${this.escapeHtml(column.label)}</th>
                            `).join('')}
                        </tr>
                    `;
        return `
            <div class="catalogue-detail__table-wrap${isHistoryTable ? ' catalogue-detail__table-wrap--history' : ''}">
                <table class="catalogue-detail__entity-table${options.cards ? ' catalogue-detail__entity-table--cards' : ''}" data-entity-table-id="${this.escapeHtml(tableId)}">
                    ${options.caption ? `<caption class="visually-hidden">${this.escapeHtml(options.caption)}</caption>` : ''}
                    <thead>
                        ${headerMarkup}
                    </thead>
                    <tbody></tbody>
                </table>
            </div>
        `;
    }

    /** @param {EntityColumn[]} columns @param {EntityRow[]} rows @param {((row: EntityRow) => string) | null} [rowClassNameFn] @this {UIControllerThis} */
    _renderEntityTableRows(columns, rows, rowClassNameFn = null) {
        if (!rows.length) {
            return `<tr><td colspan="${columns.length}">Nothing to show</td></tr>`;
        }

        return rows.map((row) => {
            const rowClassName = typeof rowClassNameFn === 'function' ? rowClassNameFn(row) : '';
            return `
                <tr class="${this.escapeHtml(rowClassName || '')}">
                    ${columns.map((column) => `
                        <td class="${this._entityCellClass(column)}" data-col="${this.escapeHtml(column.key)}" data-label="${this.escapeHtml(column.label)}"${column.cellStyle ? ` style="${this.escapeHtml(column.cellStyle(row))}"` : ''}>
                            ${column.render ? column.render(row) : this.escapeHtml(this.formatDisplayValue(column.getValue ? column.getValue(row) : row[column.key]))}
                        </td>
                    `).join('')}
                </tr>
            `;
        }).join('');
    }

    /** @param {EntityRow} row @param {EntityColumn} column @this {UIControllerThis} */
    _getEntityTableFilterValue(row, column) {
        const raw = column.filterValue ? column.filterValue(row) : (column.getValue ? column.getValue(row) : row[column.key]);
        if (raw === null || raw === undefined || raw === '') return '';
        return String(raw);
    }

    /** @param {EntityRow} a @param {EntityRow} b @param {EntityColumn} column @param {string} dir @this {UIControllerThis} */
    _compareEntityTableValues(a, b, column, dir) {
        const kind = column.kind || 'text';
        const av = column.getValue ? column.getValue(a) : a[column.key];
        const bv = column.getValue ? column.getValue(b) : b[column.key];
        const asc = dir === 'asc' ? 1 : -1;

        if (kind === 'year') {
            // A year or a span of years, by its first year; a row without one sorts last.
            const aText = av === null || av === undefined ? '' : String(av);
            const bText = bv === null || bv === undefined ? '' : String(bv);
            if (!aText || !bText) return aText ? -1 : (bText ? 1 : 0);
            return compareColumnValues(kind, aText, bText) * asc;
        }
        if (kind === 'numeric' || kind === 'ordinal' || kind === 'date') {
            // Date.parse reads any value as its text.
            const aNum = kind === 'date' ? Date.parse(/** @type {string} */ (av)) : Number(av);
            const bNum = kind === 'date' ? Date.parse(/** @type {string} */ (bv)) : Number(bv);
            const aFinite = Number.isFinite(aNum);
            const bFinite = Number.isFinite(bNum);
            if (aFinite && bFinite) return (aNum - bNum) * asc;
            if (aFinite) return -1;
            if (bFinite) return 1;
        }

        const aText = av === null || av === undefined ? '' : String(av);
        const bText = bv === null || bv === undefined ? '' : String(bv);
        return aText.localeCompare(bText, undefined, { numeric: true, sensitivity: 'base' }) * asc;
    }

    /**
     * @param {HtmlElementRoot} container @param {string} tableId @param {EntityColumn[]} columns @param {EntityRow[]} rows
     * @param {{ rowClassNameFn?: ((row: EntityRow) => string) | null | undefined, groupOf?: ((row: EntityRow) => string | null | undefined) | undefined, pageSize?: number | undefined, persist?: EntityTablePersist, flow?: boolean | undefined, signal?: AbortSignal | undefined }} [options]
     * @this {UIControllerThis}
     */
    _initEntityDataTable(container, tableId, columns, rows, options = {}) {
        const table = /** @type {HTMLTableElement | null} */ (container.querySelector(`table[data-entity-table-id="${tableId}"]`));
        if (!table) return;
        // options.flow: a long, narrow table flows into side-by-side blocks on a wide pane
        // (packages/ui/src/columns.mjs), and again after each sort or filter.
        const wrap = /** @type {HTMLElement | null} */ (table.closest('.catalogue-detail__table-wrap'));
        const flow = options.flow && wrap
            ? createTableFlow(wrap, { table, ...(options.signal ? { signal: options.signal } : {}) })
            : null;

        const headers = [...table.querySelectorAll('thead th[data-leaf-col-idx]')];
        // The table's markup (_buildEntityTableMarkup) has its body.
        const tbody = /** @type {HTMLTableSectionElement} */ (table.querySelector('tbody'));
        // Sort, filters, body chip and depth live in options.persist when the page keeps them
        // (M10), so they survive a re-render and Back; otherwise in a throwaway object.
        const persist = options.persist || {};
        if (!(persist.filters instanceof Map)) persist.filters = new Map();
        if (!persist.sort) persist.sort = { key: null, dir: 'default' };
        const pageSize = Number(options.pageSize) || 0;
        /**
         * @type {{ filters: Map<string, Set<string>>, sort: { key: string | null, dir: string }, activeMenu: HTMLElement | null,
         *   activeMenuBtn: HTMLElement | null, documentClickHandler: ((event: MouseEvent) => void) | null, filteredRows: EntityRow[] }}
         */
        const state = {
            filters: persist.filters,
            sort: persist.sort,
            activeMenu: null,
            activeMenuBtn: null,
            documentClickHandler: null,
            filteredRows: [...rows]
        };

        const closeMenu = () => {
            if (state.activeMenu) state.activeMenu.remove();
            if (state.activeMenuBtn) state.activeMenuBtn.classList.remove('election-th-btn--open');
            if (state.documentClickHandler) {
                document.removeEventListener('click', state.documentClickHandler);
                state.documentClickHandler = null;
            }
            menuAbort?.abort();
            menuAbort = null;
            state.activeMenu = null;
            state.activeMenuBtn = null;
        };
        /** The open menu's listeners: Escape closes it; a scroll or resize moves it with its header, as in the election pane. @type {AbortController | null} */
        let menuAbort = null;

        const renderRows = () => {
            // A long table shows its first rows and a button for the rest, rather than building
            // every row of a 2,000-candidate party at once.
            const shown = pageSize && !persist.showAll ? state.filteredRows.slice(0, pageSize) : state.filteredRows;
            tbody.innerHTML = this._renderEntityTableRows(columns, shown, options.rowClassNameFn);
            const more = container.querySelector(`[data-entity-table-more="${tableId}"]`);
            if (more) more.remove();
            if (shown.length < state.filteredRows.length) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'cn-link catalogue-detail__show-all';
                button.dataset['entityTableMore'] = tableId;
                button.textContent = `Show all ${siteNumber(state.filteredRows.length)}`;
                button.addEventListener('click', () => {
                    persist.showAll = true;
                    renderRows();
                    /** @type {HTMLElement | null | undefined} */ (tbody.rows[shown.length]?.querySelector('a, button'))?.focus();
                });
                // After the blocks when the table is flowed into several.
                (wrap?.closest('.cg-columns') || wrap)?.after(button);
            }
            headers.forEach((th, idx) => {
                const column = columns[idx];
                if (!column) return;
                const filtered = state.filters.has(column.key) && (state.filters.get(column.key)?.size ?? 0) > 0;
                const sorted = state.sort.key === column.key && state.sort.dir !== 'default';
                paintHeaderMenuState(/** @type {HTMLElement} */ (th), { sortDir: sorted ? state.sort.dir : null, filtered });
            });
            flow?.update();
        };

        const applyState = () => {
            let visible = rows.filter((row) => {
                if (persist.group && typeof options.groupOf === 'function' && options.groupOf(row) !== persist.group) return false;
                for (const [key, selected] of state.filters.entries()) {
                    if (!(selected instanceof Set) || selected.size === 0) continue;
                    const column = columns.find((entry) => entry.key === key);
                    if (!column) continue;
                    if (!selected.has(this._getEntityTableFilterValue(row, column))) return false;
                }
                return true;
            });

            if (state.sort.key && state.sort.dir !== 'default') {
                const column = columns.find((entry) => entry.key === state.sort.key);
                if (column) {
                    visible = [...visible].sort((a, b) => {
                        const cmp = this._compareEntityTableValues(a, b, column, state.sort.dir);
                        return cmp !== 0 ? cmp : rows.indexOf(a) - rows.indexOf(b);
                    });
                }
            }

            state.filteredRows = visible;
            renderRows();
        };

        /** @param {EntityColumn} column @param {HTMLElement} anchorBtn */
        const openMenuForColumn = (column, anchorBtn) => {
            closeMenu();
            /** @type {ColumnKind} */
            const kind = column.kind || 'text';
            const optionsList = [...new Set(rows.map((row) => this._getEntityTableFilterValue(row, column)))]
                .sort((a, b) => compareColumnValues(kind, a, b));
            const current = state.filters.get(column.key);
            const selected = new Set(current instanceof Set ? current : optionsList);
            const menu = document.createElement('div');
            menu.className = 'election-filter-menu';
            menu.innerHTML = columnMenuHtml(kind);
            document.body.appendChild(menu);
            state.activeMenu = menu;
            state.activeMenuBtn = anchorBtn;
            anchorBtn.classList.add('election-th-btn--open');

            // The menu is fixed to the viewport, by the header that opened it, and follows it when
            // the pane scrolls or the window resizes. The site header stands above it, so the menu
            // never goes under the header; where it fits on neither side of its header cell, it is
            // kept in view between the site header and the window's foot (its first rows had
            // opened under the header on a phone).
            const place = () => {
                const rect = anchorBtn.getBoundingClientRect();
                const menuWidth = 248;
                const margin = 8;
                const siteHeader = document.querySelector('header.app-header');
                const topBound = Math.max(margin, (siteHeader ? siteHeader.getBoundingClientRect().bottom : 0) + margin);
                menu.style.left = `${Math.max(margin, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - margin))}px`;
                const menuHeight = menu.offsetHeight || 320;
                const belowTop = rect.bottom + 4;
                const aboveTop = rect.top - menuHeight - 4;
                const fitsBelow = belowTop + menuHeight <= window.innerHeight - margin;
                const fitsAbove = aboveTop >= topBound;
                const top = fitsBelow ? belowTop
                    : fitsAbove ? aboveTop
                        : Math.max(topBound, Math.min(belowTop, window.innerHeight - margin - menuHeight));
                menu.style.top = `${top}px`;
            };
            place();

            // The menu's own markup, just written.
            const valuesHost = /** @type {HTMLElement} */ (menu.querySelector('[data-role="values"]'));
            const renderValues = (needle = '') => {
                const q = needle.trim().toLowerCase();
                valuesHost.innerHTML = '';
                optionsList
                    .filter((value) => columnValueMatches(kind, value, q))
                    .forEach((value) => {
                        const item = document.createElement('label');
                        item.className = 'election-filter-menu__value';
                        item.innerHTML = `<input type="checkbox" ${selected.has(value) ? 'checked' : ''}><span>${this.escapeHtml(columnValueLabel(kind, value) || '(Blank)')}</span>`;
                        const cb = /** @type {HTMLInputElement} */ (item.querySelector('input'));
                        cb.addEventListener('change', () => {
                            if (cb.checked) selected.add(value);
                            else selected.delete(value);
                        });
                        valuesHost.appendChild(item);
                    });
            };
            renderValues();
            // Again at the menu's full height, now its values are in.
            place();

            const search = /** @type {HTMLInputElement | null} */ (menu.querySelector('.election-filter-menu__search'));
            search?.addEventListener('input', () => renderValues(search.value || ''));
            menu.addEventListener('click', (event) => {
                const btn = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('button[data-action]'));
                if (!btn) return;
                const action = btn.dataset['action'];
                if (action === 'sort-asc') {
                    state.sort.key = column.key;
                    state.sort.dir = 'asc';
                    applyState();
                    closeMenu();
                } else if (action === 'sort-desc') {
                    state.sort.key = column.key;
                    state.sort.dir = 'desc';
                    applyState();
                    closeMenu();
                } else if (action === 'reset-sort') {
                    state.sort.key = null;
                    state.sort.dir = 'default';
                    applyState();
                    closeMenu();
                } else if (action === 'select-all') {
                    optionsList.forEach((value) => selected.add(value));
                    renderValues(search?.value || '');
                } else if (action === 'deselect-all') {
                    selected.clear();
                    renderValues(search?.value || '');
                } else if (action === 'clear-filter') {
                    state.filters.delete(column.key);
                    applyState();
                    closeMenu();
                } else if (action === 'apply') {
                    if (selected.size === 0 || selected.size === optionsList.length) state.filters.delete(column.key);
                    else state.filters.set(column.key, new Set(selected));
                    applyState();
                    closeMenu();
                }
            });

            state.documentClickHandler = (event) => {
                if (!state.activeMenu) return;
                if (state.activeMenu.contains(/** @type {Node | null} */ (event.target))) return;
                if (state.activeMenuBtn && state.activeMenuBtn.contains(/** @type {Node | null} */ (event.target))) return;
                closeMenu();
            };
            document.addEventListener('click', state.documentClickHandler);
            menuAbort = new AbortController();
            const menuSignal = menuAbort.signal;
            document.addEventListener('keydown', (event) => {
                if (event.key !== 'Escape') return;
                const anchor = state.activeMenuBtn;
                closeMenu();
                anchor?.focus();
            }, { signal: menuSignal });
            window.addEventListener('scroll', (event) => {
                if (!menu.contains(/** @type {Node | null} */ (event.target))) place();
            }, { capture: true, signal: menuSignal });
            window.addEventListener('resize', place, { signal: menuSignal });
        };

        // The whole header cell opens its column's menu, as in the election pane (owner, 28 Nov
        // 2026); a click on its copy in another block of a flowed table opens the menu there.
        /** @type {ViewElement[]} */ (headers).forEach((th, idx) => {
            const column = columns[idx];
            if (!column) return;
            const label = th.textContent?.trim() || column.label;
            th.replaceChildren(headerMenuContents(this.escapeHtml(label)));
            bindHeaderMenuTrigger(th, () => {
                const anchor = takeProxyAnchor(th) || th;
                if (state.activeMenu && state.activeMenuBtn === anchor) closeMenu();
                else openMenuForColumn(column, anchor);
            }, { name: column.fullLabel || label, ...(options.signal ? { signal: options.signal } : {}) });
        });

        applyState();
    }

    /**
     * A detail page's table with its controls: chips that keep one body's elections (Dáil,
     * Westminster, ...) when a history spans several, and, where the rows have them, a switch
     * for the changes since the previous election (M2: the party table was 21 columns, most of
     * them empty, 1,373px wide in a 485px pane). A column that is empty on every row is left
     * out (H1), as is a change column until the switch is on.
     *
     * spec: { tableId, columns, rows, caption, rowClassNameFn, groupBy, pageSize, persist }.
     * persist keeps the reader's sort, filters, chip and switch for Back (M10).
     */
    /** @param {HtmlElementRoot} host @param {EntityTableSpec} spec @this {UIControllerThis} */
    _mountEntityTable(host, spec) {
        const persist = spec.persist || {};
        /** @param {unknown} value */
        const esc = (value) => this.escapeHtml(value);
        /** @param {EntityColumn} column @param {EntityRow} row */
        const valueOf = (column, row) => (column.getValue ? column.getValue(row) : row[column.key]);
        /** @param {unknown} value */
        const filled = (value) => value !== null && value !== undefined && value !== '' && !(typeof value === 'number' && Number.isNaN(value));
        /** @type {Map<string, number>} */
        const groupCounts = new Map();
        if (typeof spec.groupBy === 'function') {
            for (const row of spec.rows) {
                const group = spec.groupBy(row);
                if (group) groupCounts.set(group, (groupCounts.get(group) || 0) + 1);
            }
        }
        const known = [...BODY_GROUP_ORDER, 'General elections', 'Bye-elections'];
        /** @param {string} group */
        const order = (group) => {
            const at = known.indexOf(group);
            return at < 0 ? known.length : at;
        };
        const groups = [...groupCounts.keys()].sort((a, b) => order(a) - order(b) || a.localeCompare(b));
        if (persist.group && !groupCounts.has(persist.group)) persist.group = '';
        const hasChanges = spec.columns.some((column) => column.delta && spec.rows.some((row) => filled(valueOf(column, row))));
        /** This drawing of the table: a chip or the switch draws it afresh and ends the last one's flow. @type {AbortController | null} */
        let drawing = null;
        const render = () => {
            drawing?.abort();
            drawing = new AbortController();
            const pageSignal = this._detailViewAbort?.signal;
            const current = drawing;
            pageSignal?.addEventListener('abort', () => current.abort(), { once: true, signal: current.signal });
            const columns = spec.columns
                .filter((column) => !column.delta || persist.showChanges)
                .filter((column) => !column.optional || spec.rows.some((row) => filled(valueOf(column, row))));
            const chips = groups.length > 1
                ? `<div class="catalogue-detail__table-chips" role="group" aria-label="Show only">
                    ${['', ...groups].map((group) => `<button type="button" class="catalogue-detail__chip" data-table-group="${esc(group)}" aria-pressed="${String((persist.group || '') === group)}">${esc(group || 'All')} <span class="catalogue-detail__chip-count">${siteNumber(group ? /** @type {number} */ (groupCounts.get(group)) : spec.rows.length)}</span></button>`).join('')}
                </div>`
                : '';
            const toggle = hasChanges
                ? `<label class="catalogue-detail__changes-toggle"><input type="checkbox" data-table-changes${persist.showChanges ? ' checked' : ''}> Show changes since the previous election</label>`
                : '';
            host.innerHTML = `${chips || toggle ? `<div class="catalogue-detail__table-controls">${chips}${toggle}</div>` : ''}${this._buildEntityTableMarkup(spec.tableId, columns, { caption: spec.caption, cards: spec.cards })}`;
            this._initEntityDataTable(host, spec.tableId, columns, spec.rows, {
                rowClassNameFn: spec.rowClassNameFn,
                groupOf: spec.groupBy,
                pageSize: spec.pageSize,
                persist,
                flow: spec.flow,
                signal: drawing.signal
            });
            /** @type {NodeListOf<ViewElement>} */ (host.querySelectorAll('[data-table-group]')).forEach((button) => {
                button.addEventListener('click', () => {
                    persist.group = button.dataset['tableGroup'] || '';
                    persist.showAll = false;
                    render();
                    host.querySelector(`[data-table-group="${CSS.escape(persist.group)}"]`)?.focus();
                });
            });
            host.querySelector('[data-table-changes]')?.addEventListener('change', (event) => {
                // The switch is a checkbox.
                persist.showChanges = /** @type {HTMLInputElement} */ (event.target).checked;
                render();
                host.querySelector('[data-table-changes]')?.focus();
            });
        };
        render();
    }

    /** @param {unknown} value @param {number} [precision] @param {string} [suffix] @this {UIControllerThis} */
    _formatEntityDelta(value, precision = 0, suffix = '') {
        if (value === null || value === undefined || value === '' || Number.isNaN(Number(value))) {
            return '<span class="catalogue-detail__delta catalogue-detail__delta--neutral">—</span>';
        }
        const numeric = Number(value);
        if (numeric === 0) {
            // No change, said as such: a dash would read as "not known".
            return '<span class="catalogue-detail__delta catalogue-detail__delta--neutral">0</span>';
        }
        const cls = numeric > 0 ? 'catalogue-detail__delta--positive' : 'catalogue-detail__delta--negative';
        const magnitude = Math.abs(numeric).toLocaleString(undefined, {
            minimumFractionDigits: precision,
            maximumFractionDigits: precision
        });
        const sign = numeric > 0 ? '+' : '-';
        return `<span class="catalogue-detail__delta ${cls}">${sign}${magnitude}${suffix}</span>`;
    }

    /** @param {unknown} value @this {UIControllerThis} */
    _formatEntityRankDelta(value) {
        if (value === null || value === undefined || Number.isNaN(Number(value)) || Number(value) === 0) {
            return '<span class="catalogue-detail__rank-delta catalogue-detail__rank-delta--neutral">-</span>';
        }
        const numeric = Number(value);
        const direction = numeric > 0 ? 'up' : 'down';
        const triangle = numeric > 0 ? '&#9650;' : '&#9660;';
        return `<span class="catalogue-detail__rank-delta catalogue-detail__rank-delta--${direction}">${triangle} ${Math.abs(numeric)}</span>`;
    }

    /** @param {Array<{ constituency?: string, mapLayerYear?: string | number, level?: string, body?: string, date?: string, elected?: boolean }>} [entries] @this {UIControllerThis} */
    _renderConstituencyEntryList(entries = []) {
        if (!Array.isArray(entries) || entries.length === 0) return '-';
        return entries.map((entry) => {
            const showYear = entry.constituency && entry.constituency !== 'Northern Ireland' && entry.mapLayerYear;
            const label = `${entry.constituency || '-'}${showYear ? ` (${entry.mapLayerYear})` : ''}`;
            const link = `
                <a href="#"
                    class="catalogue-detail__entity-link catalogue-detail__entity-link--text catalogue-detail__entity-link--constituency"
                    data-election-constituency-feature="1"
                    data-election-constituency-level="${this.escapeHtml(entry.level || 'dea')}"
                    data-election-constituency-body="${this.escapeHtml(entry.body || '')}"
                    data-election-constituency-date="${this.escapeHtml(entry.date || '')}"
                    data-election-constituency-name="${this.escapeHtml(entry.constituency || '')}">
                    ${this.escapeHtml(label)}
                </a>`;
            return entry.elected ? `<strong>${link}</strong>` : link;
        }).join(', ');
    }

    /**
     * Formatters for the detail pages. A figure the record does not carry renders as a dash,
     * never as 0 or 0.00% (UX review 2026-10-31, H1): the pages once said every party had won
     * "0.00%" of seats because a missing total was coerced to zero.
     * @this {UIControllerThis}
     */
    _entityFormatters() {
        const dash = '—';
        /** @param {unknown} value */
        const fmt = (value) => (hasNumber(value) ? this.formatNumber(Math.round(Number(value)), 0) : dash);
        /** @param {unknown} value @param {number} [digits] */
        const pct = (value, digits = 1) => (hasNumber(value) ? `${Number(value).toFixed(digits)}%` : dash);
        /** @param {unknown} n */
        const ord = (n) => {
            if (!hasNumber(n) || Number(n) <= 0) return dash;
            const num = Number(n);
            if (num % 10 === 1 && num % 100 !== 11) return `${num}st`;
            if (num % 10 === 2 && num % 100 !== 12) return `${num}nd`;
            if (num % 10 === 3 && num % 100 !== 13) return `${num}rd`;
            return `${num}th`;
        };
        return { dash, fmt, pct, ord };
    }
}
