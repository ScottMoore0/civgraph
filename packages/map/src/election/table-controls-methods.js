/**
 * The results tables' controls (seam E5): sorting and filtering by column, the column menus,
 * and the sticky columns' widths.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { chronologicalColumnKind, columnMenuHtml, columnValueLabel, columnValueMatches, compareColumnValues } from '../table-column-menu.mjs';
import { menuViewport, placeColumnMenu } from '../column-menu-placement.mjs';
import { bindHeaderMenuTrigger, headerMenuContents, paintHeaderMenuState } from '../table-header-menu.mjs';
import { escapeHtml } from './pane-format.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */

export class TableControlsMethods {
  /**
   * @param {ParentNode | null | undefined} container
   * @this {ElectionManager}
   */
  setupResultsTableControls(container) {
    const tables = [...(/** @type {NodeListOf<HTMLTableElement> | undefined} */ (container?.querySelectorAll?.('.election-party-table, .election-count-table')) || [])];
    tables.forEach((table) => this.setupSingleResultsTableControls(table));
    this.syncResultsTableStickyWidths(container);
    requestAnimationFrame(() => this.syncResultsTableStickyWidths(container));
  }

  /**
   * Pin each frozen column where the columns before it actually end.
   *
   * Results tables size every column to its values, so the CSS offsets, which assumed
   * fixed column widths, no longer line up. Frozen columns are among the first four, so
   * only header cells and the first four cells of each row are examined. Sticky
   * positioning is switched off while they are measured, so a pane scrolled sideways
   * does not shift the measurement, and offsets rather than client rects are used, so a
   * scaled pane does not either.
   * @param {ParentNode | null | undefined} container
   * @this {ElectionManager}
   */
  syncResultsTableStickyWidths(container) {
    const tables = [...(/** @type {NodeListOf<HTMLTableElement> | undefined} */ (container?.querySelectorAll?.('.election-party-table, .election-count-table')) || [])];
    for (const table of tables) {
      const sticky = [.../** @type {NodeListOf<HTMLElement>} */ (table.querySelectorAll('thead th, tbody td:nth-child(-n+4)'))].filter((cell) => {
        const style = getComputedStyle(cell);
        return style.position === 'sticky' && style.left !== 'auto';
      });
      if (!sticky.length) continue;
      sticky.forEach((cell) => { cell.style.position = 'static'; });
      const offsets = sticky.map((cell) => {
        let left = 0;
        for (let node = /** @type {HTMLElement | null} */ (cell); node && node !== table; node = /** @type {HTMLElement | null} */ (node.offsetParent)) left += node.offsetLeft;
        return Math.max(0, Math.round(left));
      });
      sticky.forEach((cell, index) => {
        cell.style.position = '';
        cell.style.left = `${offsets[index]}px`;
      });
    }
  }

  /**
   * Release the sort-and-filter controls of every table under root, before it is drawn over
   * (setupSingleResultsTableControls listens for this; review E2).
   * @param {Element | null | undefined} root
   * @this {ElectionManager}
   */
  disposeTableControls(root) {
    root?.querySelectorAll('table').forEach((table) => table.dispatchEvent(new CustomEvent('test2:dispose-table-controls')));
  }

  /**
   * @param {HTMLTableElement} table
   * @this {ElectionManager}
   */
  setupSingleResultsTableControls(table) {
    if (!table || table.dataset['tableControlsReady'] === '1') return;
    const tbody = table.querySelector('tbody');
    const leafHeaders = [.../** @type {NodeListOf<HTMLElement>} */ (table.querySelectorAll('thead th[data-leaf-col-idx]'))];
    const headers = leafHeaders.length ? leafHeaders : [.../** @type {NodeListOf<HTMLElement>} */ (table.querySelectorAll('thead th'))];
    if (!tbody || headers.length === 0) return;
    table.dataset['tableControlsReady'] = '1';

    /** @type {{ col: number | null, dir: string }} */
    const sortState = { col: null, dir: 'default' };
    /** @type {Map<number, Set<string>>} */
    const filterState = new Map();
    const originalRows = [...tbody.querySelectorAll('tr')].map((row, idx) => ({ row, idx }));
    const sortableRows = originalRows.filter(({ row }) => (
      !row.classList.contains('election-table-summary-row') && !row.classList.contains('election-table-note-row')
    ));
    const fixedRows = originalRows.filter(({ row }) => !sortableRows.some((item) => item.row === row));
    // Every listener this table's controls put on the document and window, released together
    // when the table is drawn over (disposeTableControls) or found gone (review E2: two
    // document listeners leaked per render and an open menu was left orphaned).
    const controls = new AbortController();
    const dispose = () => {
      closeMenu();
      controls.abort();
    };
    /** @type {HTMLElement | null} */
    let activeMenu = null;
    /** @type {HTMLElement | null} */
    let activeMenuBtn = null;
    /** @type {(() => void) | null} */
    let activeMenuPositioner = null;

    /** @param {unknown} text */
    const parseMaybeNumber = (text) => {
      const cleaned = String(text || '')
        .replace(/,/g, '')
        .replace(/%/g, '')
        .replace(/[+\u2212]/g, (match) => (match === '\u2212' ? '-' : '+'))
        .trim();
      if (!cleaned || cleaned === '-' || cleaned === '�' || cleaned.toLowerCase() === 'n/a') return null;
      const value = Number(cleaned);
      return Number.isFinite(value) ? value : null;
    };
    /** @param {unknown} text */
    const parseMaybeOrdinal = (text) => {
      const cleaned = String(text || '').trim().toLowerCase();
      if (!cleaned) return null;
      const rank = cleaned.match(/^(\d+)(st|nd|rd|th)?$/);
      if (rank) return Number(rank[1]);
      const count = cleaned.match(/count\s+(\d+)/);
      if (count) return Number(count[1]);
      return null;
    };
    // A cell may carry its change beneath its value (valueWithChange); sorting and filtering
    // read the value alone.
    /**
     * @param {HTMLTableRowElement} row
     * @param {number} colIdx
     */
    const getCellText = (row, colIdx) => {
      const cell = row.children[colIdx];
      if (!cell) return '';
      return (cell.querySelector('.election-cell-value') || cell).textContent.trim();
    };
    /**
     * @param {HTMLElement | null | undefined} th
     * @param {number} fallbackIdx
     */
    const headerColumnIndex = (th, fallbackIdx) => {
      const mapped = Number(th?.dataset?.['leafColIdx']);
      return Number.isFinite(mapped) ? mapped : fallbackIdx;
    };
    /**
     * @param {number} colIdx
     * @param {HTMLElement | null | undefined} th
     */
    const inferColumnKind = (colIdx, th) => {
      const sample = sortableRows.slice(0, 40).map(({ row }) => getCellText(row, colIdx)).filter(Boolean);
      const numHits = sample.filter((value) => parseMaybeNumber(value) !== null).length;
      const ordHits = sample.filter((value) => parseMaybeOrdinal(value) !== null).length;
      const headerText = (th?.textContent || '').trim().toLowerCase();
      if (headerText.includes('rank')) return 'ordinal';
      const chronological = chronologicalColumnKind(sample, headerText);
      if (chronological) return chronological;
      if (sample.length > 0 && numHits / sample.length >= 0.8) return 'numeric';
      if (sample.length > 0 && ordHits / sample.length >= 0.8) return 'ordinal';
      return 'text';
    };

    /**
     * @param {{ row: HTMLTableRowElement, idx: number }} a
     * @param {{ row: HTMLTableRowElement, idx: number }} b
     * @param {number} colIdx
     * @param {string} direction
     * @param {string} kind
     */
    const compareRows = (a, b, colIdx, direction, kind) => {
      if (direction === 'default') return a.idx - b.idx;
      const av = getCellText(a.row, colIdx);
      const bv = getCellText(b.row, colIdx);
      let comparison = 0;
      if (kind === 'date' || kind === 'year') {
        comparison = compareColumnValues(kind, av, bv);
      } else if (kind === 'numeric') {
        const an = parseMaybeNumber(av);
        const bn = parseMaybeNumber(bv);
        if (an !== null && bn !== null) comparison = an - bn;
        else if (an !== null) comparison = 1;
        else if (bn !== null) comparison = -1;
        else comparison = av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
      } else if (kind === 'ordinal') {
        const ao = parseMaybeOrdinal(av);
        const bo = parseMaybeOrdinal(bv);
        if (ao !== null && bo !== null) comparison = ao - bo;
        else comparison = av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
      } else {
        comparison = av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
      }
      return direction === 'asc' ? comparison : -comparison;
    };

    const closeMenu = () => {
      if (activeMenu) activeMenu.remove();
      if (activeMenuBtn) activeMenuBtn.classList.remove('election-th-btn--open');
      if (activeMenuPositioner) {
        window.removeEventListener('resize', activeMenuPositioner);
        window.removeEventListener('scroll', activeMenuPositioner, true);
        window.visualViewport?.removeEventListener('resize', activeMenuPositioner);
      }
      activeMenu = null;
      activeMenuBtn = null;
      activeMenuPositioner = null;
    };

    /**
     * The menu under (or over) its header cell, inside the visible viewport: measured with its
     * values listed, in viewport coordinates (position: fixed), and clamped (review E2). A
     * header no longer on the page (the table was drawn again) closes the menu instead.
     * @param {HTMLElement | null} menu
     * @param {HTMLElement | null} anchorBtn
     */
    const positionElectionFilterMenu = (menu, anchorBtn) => {
      if (!menu || !anchorBtn) return;
      if (!anchorBtn.isConnected) { closeMenu(); return; }
      const margin = 8;
      const viewport = menuViewport(window, document.documentElement);
      const headerRect = document.querySelector('.app-header')?.getBoundingClientRect?.();
      // A finite bottom means there is a header.
      const topBoundary = Number.isFinite(headerRect?.bottom) ? Math.ceil(/** @type {DOMRect} */ (headerRect).bottom) + margin : margin;
      const viewportMaxWidth = Math.max(160, viewport.width - (margin * 2));
      menu.style.width = `${Math.min(248, viewportMaxWidth)}px`;
      menu.style.maxWidth = `${viewportMaxWidth}px`;
      menu.style.maxHeight = '';
      menu.style.overflow = 'hidden';
      const valuesHost = /** @type {HTMLElement | null} */ (menu.querySelector('[data-role="values"]'));
      if (valuesHost) valuesHost.style.maxHeight = '';
      const measured = menu.getBoundingClientRect();
      const place = placeColumnMenu(anchorBtn.getBoundingClientRect(), { width: measured.width, height: measured.height }, viewport, { margin, topBoundary });
      menu.style.maxHeight = `${place.maxHeight}px`;
      if (valuesHost) {
        const children = [...menu.children];
        const nonValuesHeight = children
          .filter((child) => child !== valuesHost)
          .reduce((sum, child) => sum + child.getBoundingClientRect().height, 0);
        const gapHeight = Math.max(0, children.length - 1) * 6;
        valuesHost.style.maxHeight = `${Math.max(48, place.maxHeight - nonValuesHeight - gapHeight - 2)}px`;
      }
      const final = menu.getBoundingClientRect();
      const placed = placeColumnMenu(anchorBtn.getBoundingClientRect(), { width: final.width, height: final.height }, viewport, { margin, topBoundary });
      menu.style.left = `${placed.left}px`;
      menu.style.top = `${placed.top}px`;
    };

    /** @param {number} colIdx @param {string} kind */
    const getUniqueValues = (colIdx, kind) => {
      const values = new Map();
      sortableRows.forEach(({ row }) => {
        const raw = getCellText(row, colIdx);
        if (!values.has(raw)) values.set(raw, raw);
      });
      return [...values.values()].sort((a, b) => compareColumnValues(kind, a, b));
    };

    const applyState = () => {
      let visibleRows = sortableRows.filter(({ row }) => {
        for (const [colIdx, selected] of filterState.entries()) {
          if (!(selected instanceof Set) || selected.size === 0) continue;
          const value = getCellText(row, colIdx);
          if (!selected.has(value)) return false;
        }
        return true;
      });
      const colIdx = sortState.col ?? headerColumnIndex(headers[0], 0);
      const sortHeader = headers.find((th, idx) => headerColumnIndex(th, idx) === colIdx) || headers[0];
      const kind = inferColumnKind(colIdx, sortHeader);
      visibleRows = [...visibleRows].sort((a, b) => compareRows(a, b, colIdx, sortState.dir, kind));
      tbody.innerHTML = '';
      visibleRows.forEach(({ row }) => tbody.appendChild(row));
      fixedRows.forEach(({ row }) => tbody.appendChild(row));
      requestAnimationFrame(() => this.syncResultsTableStickyWidths(table.closest('#electionResultsPane') || table.parentElement));

      headers.forEach((header, idx) => {
        if (!header.querySelector('[data-table-filter-sort-indicator]')) return;
        const column = headerColumnIndex(header, idx);
        const filtered = filterState.has(column) && (filterState.get(column)?.size ?? 0) > 0;
        const sorted = sortState.col === column && sortState.dir !== 'default';
        // Only a column that has been changed shows anything (table-header-menu.mjs).
        paintHeaderMenuState(header, { sortDir: sorted ? sortState.dir : null, filtered });
      });
    };

    /**
     * @param {number} idx
     * @param {HTMLElement} anchorBtn
     */
    const openMenuForColumn = (idx, anchorBtn) => {
      closeMenu();
      const th = headers[idx];
      const colIdx = headerColumnIndex(th, idx);
      const kind = inferColumnKind(colIdx, th);
      const options = getUniqueValues(colIdx, kind);
      const current = filterState.get(colIdx);
      const selected = new Set(current instanceof Set ? current : options);
      const menu = document.createElement('div');
      menu.className = 'election-filter-menu';
      menu.innerHTML = columnMenuHtml(kind);
      document.body.appendChild(menu);
      activeMenu = menu;
      activeMenuBtn = anchorBtn;
      anchorBtn.classList.add('election-th-btn--open');

      // The menu's markup above holds each of these.
      const valuesHost = /** @type {HTMLElement} */ (menu.querySelector('[data-role="values"]'));
      const renderValues = (needle = '') => {
        const query = needle.trim().toLowerCase();
        valuesHost.innerHTML = '';
        options
          .filter((raw) => columnValueMatches(kind, String(raw), query))
          .forEach((raw) => {
            const item = document.createElement('label');
            item.className = 'election-filter-menu__value';
            item.innerHTML = `<input type="checkbox" value="${escapeHtml(raw)}" ${selected.has(raw) ? 'checked' : ''}><span>${escapeHtml(columnValueLabel(kind, raw) || '(Blank)')}</span>`;
            const checkbox = /** @type {HTMLInputElement} */ (item.querySelector('input'));
            checkbox.addEventListener('change', () => {
              if (checkbox.checked) selected.add(raw);
              else selected.delete(raw);
            });
            valuesHost.appendChild(item);
          });
      };
      renderValues();
      positionElectionFilterMenu(menu, anchorBtn);
      activeMenuPositioner = () => positionElectionFilterMenu(menu, anchorBtn);
      window.addEventListener('resize', activeMenuPositioner, { signal: controls.signal });
      window.addEventListener('scroll', activeMenuPositioner, { capture: true, signal: controls.signal });
      window.visualViewport?.addEventListener('resize', activeMenuPositioner, { signal: controls.signal });

      const search = /** @type {HTMLInputElement | null} */ (menu.querySelector('.election-filter-menu__search'));
      search?.addEventListener('input', () => {
        renderValues(search.value || '');
        positionElectionFilterMenu(menu, anchorBtn);
      });

      menu.addEventListener('click', (event) => {
        const button = /** @type {HTMLElement | null} */ (/** @type {Element} */ (event.target).closest('button[data-action]'));
        if (!button) return;
        const action = button.dataset['action'];
        if (action === 'sort-asc') {
          sortState.col = colIdx;
          sortState.dir = 'asc';
          applyState();
          closeMenu();
        } else if (action === 'sort-desc') {
          sortState.col = colIdx;
          sortState.dir = 'desc';
          applyState();
          closeMenu();
        } else if (action === 'reset-sort') {
          sortState.col = null;
          sortState.dir = 'default';
          applyState();
          closeMenu();
        } else if (action === 'select-all') {
          options.forEach((value) => selected.add(value));
          renderValues(search?.value || '');
          positionElectionFilterMenu(menu, anchorBtn);
        } else if (action === 'deselect-all') {
          selected.clear();
          renderValues(search?.value || '');
          positionElectionFilterMenu(menu, anchorBtn);
        } else if (action === 'clear-filter') {
          filterState.delete(colIdx);
          applyState();
          closeMenu();
        } else if (action === 'apply') {
          if (selected.size === 0 || selected.size === options.length) filterState.delete(colIdx);
          else filterState.set(colIdx, new Set(selected));
          applyState();
          closeMenu();
        }
      });
    };

    /** @param {MouseEvent} event */
    const handleDocumentClick = (event) => {
      // The table was drawn over (a new render): its controls go, open menu and all.
      if (!table.isConnected) { dispose(); return; }
      if (!activeMenu) return;
      if (activeMenu.contains(/** @type {Node | null} */ (event.target))) return;
      if (activeMenuBtn && activeMenuBtn.contains(/** @type {Node | null} */ (event.target))) return;
      closeMenu();
    };
    /** @param {KeyboardEvent} event */
    const handleDocumentKeydown = (event) => {
      if (!table.isConnected) { dispose(); return; }
      if (event.key === 'Escape') closeMenu();
    };
    document.addEventListener('click', handleDocumentClick, { signal: controls.signal });
    document.addEventListener('keydown', handleDocumentKeydown, { signal: controls.signal });

    headers.forEach((header, idx) => {
      const label = header.innerHTML;
      header.innerHTML = '';
      const compact = ['election-col-compact', 'election-col-int', 'election-col-delta', 'election-col-delta-small', 'election-col-delta-votes',
        'election-col-pct', 'election-col-pct-main', 'election-col-pct-small', 'election-col-pct-delta-main', 'election-col-pct-delta-small',
        'election-col-count', 'election-col-status-count', 'election-col-votes'].some((name) => header.classList.contains(name));
      const wrap = headerMenuContents(label, { compact });
      if (header.classList.contains('election-colour-col')) {
        // The colour column sorts nothing: its label only.
        wrap.querySelector('[data-table-filter-sort-indicator]')?.remove();
      } else {
        // The header cell itself opens the sort and filter menu (table-header-menu.mjs). It used
        // to hold a separate button, which put a fixed-width control in every header and made
        // the narrow numeric columns wider than their numbers.
        bindHeaderMenuTrigger(header, () => {
          if (activeMenu && activeMenuBtn === header) closeMenu();
          else openMenuForColumn(idx, header);
        });
      }
      header.appendChild(wrap);
    });

    table.addEventListener('test2:dispose-table-controls', dispose, { once: true, signal: controls.signal });

    applyState();
  }
}
