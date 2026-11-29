/**
 * The header cell of a sortable table as its column's sort-and-filter trigger: the election
 * pane's results tables and the left pane's person, party and area tables (owner, 28 Nov 2026:
 * "clickable header cells to see the sort/filter interface, rather than having sort/filter
 * buttons"). The whole cell opens the menu; it is focusable and opens on Enter or Space, like a
 * button; an arrow (or a dot for a filter) beside its label shows the column's state, which is
 * also read after its name and given as aria-sort. What it shows comes from headerMenuState
 * (table-column-menu.mjs); the menu itself from columnMenuHtml.
 */
import { headerMenuState } from './table-column-menu.mjs';

/**
 * The cell's contents: its label (markup the table wrote) and the empty state indicator.
 * @param {string} labelHtml
 * @param {{ compact?: boolean }} [options] a narrow numeric column's compact layout
 * @returns {HTMLDivElement}
 */
export function headerMenuContents(labelHtml, options = {}) {
  const wrap = document.createElement('div');
  wrap.className = `election-th-controls${options.compact ? ' election-th-controls--compact' : ''}`;
  const label = document.createElement('span');
  label.className = 'election-th-label';
  label.innerHTML = labelHtml;
  wrap.appendChild(label);
  const indicator = document.createElement('span');
  indicator.className = 'election-th-indicator';
  indicator.setAttribute('data-table-filter-sort-indicator', '1');
  indicator.setAttribute('aria-hidden', 'true');
  wrap.appendChild(indicator);
  return wrap;
}

/**
 * Make a header cell the trigger: `toggle` runs on a click on the cell (not on a link or
 * control inside it) and on Enter or Space. `name` is its accessible name before any state.
 * @param {HTMLElement} header
 * @param {() => void} toggle
 * @param {{ name?: string, signal?: AbortSignal }} [options]
 */
export function bindHeaderMenuTrigger(header, toggle, options = {}) {
  header.classList.add('election-th--menu');
  header.setAttribute('tabindex', '0');
  header.setAttribute('aria-haspopup', 'dialog');
  header.setAttribute('title', 'Sort and filter');
  // A flowed table's copies of this header pass their clicks here (packages/ui/src/columns.mjs).
  header.setAttribute('data-table-menu-trigger', '1');
  if (options.name && !header.dataset['accessibleName']) header.dataset['accessibleName'] = options.name;
  const listen = options.signal ? { signal: options.signal } : undefined;
  header.addEventListener('click', (event) => {
    // A link or control inside a heading keeps its own behaviour.
    if (/** @type {Element} */ (event.target).closest('a, button, input, select, label')) return;
    event.preventDefault();
    event.stopPropagation();
    toggle();
  }, listen);
  header.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    toggle();
  }, listen);
}

/**
 * Show a column's state on its header: the indicator, the highlight, the accessible name with
 * the state ("Votes, sorted descending. Sort and filter") and aria-sort.
 * @param {HTMLElement} header
 * @param {{ sortDir?: string | null, filtered?: boolean }} state
 */
export function paintHeaderMenuState(header, state) {
  const shown = headerMenuState(state.sortDir, Boolean(state.filtered));
  const indicator = header.querySelector('[data-table-filter-sort-indicator]');
  if (indicator) indicator.textContent = shown.glyph;
  header.classList.toggle('election-th-btn--active', shown.active);
  // The first pass keeps the header's own accessible name (a grouped header's leaf names its
  // group: "Seats +/-"), so four "+/-" columns are not announced alike (ux-t3-fixes T3-08).
  if (!header.dataset['accessibleName']) {
    header.dataset['accessibleName'] = header.getAttribute('aria-label')
      || header.querySelector('.election-th-label')?.textContent?.trim()
      || 'column';
  }
  header.setAttribute('aria-label', `${header.dataset['accessibleName']}${shown.state ? `, ${shown.state}` : ''}. Sort and filter`);
  if (shown.ariaSort) header.setAttribute('aria-sort', shown.ariaSort);
  else header.removeAttribute('aria-sort');
  // Every sortable header is a column header.
  if (header.tagName === 'TH' && !header.hasAttribute('scope')) header.setAttribute('scope', 'col');
}
