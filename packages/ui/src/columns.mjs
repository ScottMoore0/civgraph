/**
 * Side-by-side columns for a long, narrow list or table (owner, 28 Nov 2026).
 *
 * A list that is long (more than `minRows` rows) and narrow (the space it has is at least twice
 * its natural width) flows into two or three blocks side by side, read down each block in turn:
 * rows 1 to 30 in the first, 31 to 60 in the second. A shorter list, or one in a narrow pane,
 * stays one block.
 *
 * Two forms, both styled by assets/components/columns.css (component cg-columns):
 *  - a plain list (ul, ol, or a div of items) needs no script: give it the class cg-columns-list
 *    and CSS columns do the flowing, as one list, so a screen reader reads one list;
 *  - a table needs this module, so that each block has its own header row: createTableFlow()
 *    moves the rows into one table per block, each with a copy of the header and a caption that
 *    says which rows it holds ("rows 31 to 60 of 87"). The first table keeps the real header;
 *    a click on a copy's button (or on a header cell marked data-table-menu-trigger) is passed to the real one (takeProxyAnchor() tells the real
 *    button's handler where the click came from), so sorting and filtering work from any block.
 *    After the rows are rewritten (a sort, a filter) the caller calls update() and the new rows
 *    are flowed again.
 *
 * planColumns() is the pure part (unit test ui-columns.test.mjs).
 */

/**
 * @typedef {{ count: number, naturalWidth: number, availableWidth: number, minRows?: number,
 *   maxColumns?: number, gap?: number, minPerColumn?: number }} ColumnPlanInput
 * @typedef {{ columns: number, perColumn: number, slices: Array<[number, number]> }} ColumnPlan
 */

export const COLUMN_DEFAULTS = Object.freeze({ minRows: 20, maxColumns: 3, gap: 16, minPerColumn: 8 });

/**
 * How many blocks a list of `count` rows gets, and which rows go in each ([start, end) pairs).
 * One block unless the list is longer than minRows and the space is at least twice the list's
 * natural width (plus the gap); never more than maxColumns, nor fewer than minPerColumn rows a
 * block. The blocks are filled in order and only the last may be shorter.
 * @param {ColumnPlanInput} input
 * @returns {ColumnPlan}
 */
export function planColumns(input) {
  const count = Math.max(0, Math.floor(Number(input.count) || 0));
  const natural = Number(input.naturalWidth) || 0;
  const available = Number(input.availableWidth) || 0;
  const minRows = input.minRows ?? COLUMN_DEFAULTS.minRows;
  const maxColumns = Math.max(1, Math.floor(input.maxColumns ?? COLUMN_DEFAULTS.maxColumns));
  const gap = Math.max(0, input.gap ?? COLUMN_DEFAULTS.gap);
  const minPerColumn = Math.max(1, input.minPerColumn ?? COLUMN_DEFAULTS.minPerColumn);
  /** @type {ColumnPlan} */
  const single = { columns: 1, perColumn: count, slices: [[0, count]] };
  if (count <= minRows || natural <= 0 || available <= 0) return single;
  const fit = Math.floor((available + gap) / (natural + gap));
  let columns = Math.min(fit, maxColumns, Math.floor(count / minPerColumn));
  if (columns < 2) return single;
  const perColumn = Math.ceil(count / columns);
  // 21 rows in 3 blocks of 7 is 3; 22 rows of 8 a block is 3 too, never an empty fourth.
  columns = Math.ceil(count / perColumn);
  if (columns < 2) return single;
  /** @type {Array<[number, number]>} */
  const slices = [];
  for (let start = 0; start < count; start += perColumn) slices.push([start, Math.min(count, start + perColumn)]);
  return { columns, perColumn, slices };
}

/** What in a header row is a control a copy passes on: a button, or a header cell that is one. */
const TRIGGERS = 'button, [data-table-menu-trigger]';

/** The copy of a header button that last passed a click to it, keyed by the real button. */
const proxyAnchors = new WeakMap();

/**
 * Where a click on a header button came from: the copy in another block that passed it on, or
 * null for a click on the button itself. Read once, by the button's own click handler, to place
 * its menu by the button the reader pressed.
 * @param {Element} button
 * @returns {HTMLElement | null}
 */
export function takeProxyAnchor(button) {
  const anchor = proxyAnchors.get(button) || null;
  proxyAnchors.delete(button);
  return anchor;
}

/**
 * @typedef {{ table: HTMLTableElement, minRows?: number, maxColumns?: number, gap?: number,
 *   minPerColumn?: number, signal?: AbortSignal, rowsLabel?: (from: number, to: number, total: number) => string }} TableFlowOptions
 * @typedef {{ update: () => number, destroy: () => void }} TableFlow
 */

/**
 * Flow a table's rows into side-by-side blocks when it is long and its space wide (see above).
 * `block` is the element that holds the table and is repeated for each block (its scrolling,
 * bordered wrapper); it must have a parent. Returns { update, destroy }: update() re-plans (after
 * the rows were rewritten, or the space changed) and returns the number of blocks; destroy()
 * puts every row back in the one table. A ResizeObserver re-plans when the space changes, until
 * destroy() or options.signal aborts.
 * @param {HTMLElement} block
 * @param {TableFlowOptions} options
 * @returns {TableFlow}
 */
export function createTableFlow(block, options) {
  const { table } = options;
  const tbody = table.tBodies[0];
  const caption = table.caption;
  const captionText = caption?.textContent || '';
  const rowsLabel = options.rowsLabel || ((from, to, total) => `rows ${from} to ${to} of ${total}`);
  /** Rows this flow moved out of the first table, so it can tell them from rewritten ones. */
  let placed = new WeakSet();
  /** @type {HTMLElement | null} */
  let grid = null;
  /** @type {HTMLElement[]} */
  let parts = [];
  let columns = 1;
  let lastWidth = -1;
  let destroyed = false;

  /** Put the rows back in the first table (unless the first table's rows were rewritten since), drop the copies. */
  const unflow = () => {
    if (!tbody) return;
    const first = tbody.rows[0];
    const current = !first || placed.has(first);
    for (const part of parts) {
      const rows = [...(part.querySelector('tbody')?.rows || [])];
      if (current) for (const row of rows) tbody.appendChild(row);
      part.remove();
    }
    parts = [];
    if (grid) {
      grid.before(block);
      grid.remove();
      grid = null;
    }
    if (caption) caption.textContent = captionText;
    placed = new WeakSet();
    columns = 1;
  };

  const update = () => {
    if (destroyed || !tbody) return 1;
    unflow();
    const holder = block.parentElement;
    if (!holder || !block.isConnected) return 1;
    const rows = [...tbody.rows];
    const minRows = options.minRows ?? COLUMN_DEFAULTS.minRows;
    if (rows.length <= minRows) return 1;
    // The table's natural width: as wide as its content wants, measured with every row in it.
    const before = table.style.width;
    table.style.width = 'max-content';
    const naturalWidth = table.getBoundingClientRect().width;
    table.style.width = before;
    const availableWidth = holder.clientWidth;
    lastWidth = availableWidth;
    const gap = options.gap ?? COLUMN_DEFAULTS.gap;
    const plan = planColumns({
      count: rows.length,
      naturalWidth,
      availableWidth,
      minRows,
      maxColumns: options.maxColumns ?? COLUMN_DEFAULTS.maxColumns,
      gap,
      minPerColumn: options.minPerColumn ?? COLUMN_DEFAULTS.minPerColumn
    });
    if (plan.columns < 2) return 1;

    grid = document.createElement('div');
    grid.className = 'cg-columns';
    grid.style.setProperty('--cg-columns-count', String(plan.columns));
    grid.style.setProperty('--cg-columns-gap', `${gap}px`);
    block.before(grid);
    grid.appendChild(block);
    const total = rows.length;
    const [firstSlice] = plan.slices;
    if (caption && firstSlice) caption.textContent = `${captionText} (${rowsLabel(firstSlice[0] + 1, firstSlice[1], total)})`;
    // A header's controls: its buttons, and a header cell that is itself the trigger
    // (data-table-menu-trigger, the map app's sortable tables).
    const realButtons = [...(table.tHead?.querySelectorAll(TRIGGERS) || [])];
    for (const [start, end] of plan.slices.slice(1)) {
      const part = /** @type {HTMLElement} */ (block.cloneNode(false));
      part.removeAttribute('id');
      const copy = /** @type {HTMLTableElement} */ (table.cloneNode(false));
      copy.removeAttribute('id');
      // Not the real table: a test or a script that looks the table up by its id finds the first.
      for (const name of copy.getAttributeNames()) if (name.startsWith('data-')) copy.removeAttribute(name);
      copy.dataset['cgColumnsPart'] = '1';
      const partCaption = document.createElement('caption');
      partCaption.className = caption?.className || 'visually-hidden';
      partCaption.textContent = `${captionText || 'Table'} (${rowsLabel(start + 1, end, total)})`;
      copy.appendChild(partCaption);
      if (table.tHead) {
        const head = /** @type {HTMLTableSectionElement} */ (table.tHead.cloneNode(true));
        head.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
        head.querySelectorAll(TRIGGERS).forEach((button, index) => {
          const real = /** @type {HTMLElement | undefined} */ (realButtons[index]);
          if (!real) return;
          const pass = (/** @type {Event} */ event) => {
            event.preventDefault();
            event.stopPropagation();
            proxyAnchors.set(real, /** @type {HTMLElement} */ (button));
            real.click();
          };
          button.addEventListener('click', pass);
          // A header cell is not a button: Enter and Space are passed on as a click.
          if (button.tagName !== 'BUTTON') {
            button.addEventListener('keydown', (event) => {
              if (/** @type {KeyboardEvent} */ (event).key === 'Enter' || /** @type {KeyboardEvent} */ (event).key === ' ') pass(event);
            });
          }
        });
        copy.appendChild(head);
      }
      const body = document.createElement('tbody');
      for (const row of rows.slice(start, end)) {
        placed.add(row);
        body.appendChild(row);
      }
      copy.appendChild(body);
      part.appendChild(copy);
      grid.appendChild(part);
      parts.push(part);
    }
    // The first table's own rows are its first slice; marked so a later update knows them.
    for (const row of rows.slice(0, firstSlice ? firstSlice[1] : 0)) placed.add(row);
    columns = plan.columns;
    return columns;
  };

  /** @type {ResizeObserver | null} */
  let observer = null;
  let frame = 0;
  const holderNow = () => (grid ? grid.parentElement : block.parentElement);
  if (typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(() => {
      if (destroyed) return;
      const holder = holderNow();
      if (!holder || !holder.isConnected) {
        destroy();
        return;
      }
      if (holder.clientWidth === lastWidth) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => update());
    });
    const holder = block.parentElement;
    if (holder) observer.observe(holder);
  }

  const destroy = () => {
    if (destroyed) return;
    unflow();
    destroyed = true;
    cancelAnimationFrame(frame);
    observer?.disconnect();
    observer = null;
  };
  options.signal?.addEventListener('abort', destroy, { once: true });
  return { update, destroy };
}
