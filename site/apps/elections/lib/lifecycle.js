/**
 * A view's lifetime (the Elections app's view contract, 11 Nov 2026 arch audit P1). Pure (no DOM
 * beyond AbortController and EventTarget, both in Node): unit test elections-app-lifecycle.test.mjs.
 *
 * app.js opens a scope for each view it renders and disposes the previous one first. A view
 * renders into the shared root with `render(root, route, ctx)`, where ctx carries:
 *
 *   signal      aborted when the view is left. Every listener the view adds passes
 *               `{ signal: ctx.signal }` (an ESLint rule holds the views to it), so leaving the
 *               view removes them, whatever element they are on;
 *   stale()     signal.aborted: an await that resumes after the view was left draws nothing;
 *   onDispose   a cleanup to run when the view is left (a MapLibre map's remove(), an off-screen
 *               holder), or at once when it already has been;
 *   navigate    the app router (no page load).
 *
 * dispose() aborts the signal, then runs the cleanups newest first, once. A cleanup that throws
 * is reported and the rest still run.
 */

/**
 * @typedef {object} ViewScope
 * @property {AbortSignal} signal
 * @property {() => boolean} stale
 * @property {(cleanup: () => void) => void} onDispose
 * @property {() => void} dispose
 */

/**
 * @param {(error: unknown) => void} [report]  where a failing cleanup is reported (console.error)
 * @returns {ViewScope}
 */
export function createViewScope(report = (error) => console.error(error)) {
  const controller = new AbortController();
  /** @type {Array<() => void>} */
  const cleanups = [];
  const run = (/** @type {() => void} */ cleanup) => {
    try { cleanup(); } catch (error) { report(error); }
  };
  return {
    signal: controller.signal,
    stale: () => controller.signal.aborted,
    onDispose(cleanup) {
      if (controller.signal.aborted) run(cleanup);
      else cleanups.push(cleanup);
    },
    dispose() {
      if (controller.signal.aborted) return;
      controller.abort();
      while (cleanups.length) run(/** @type {() => void} */ (cleanups.pop()));
    },
  };
}

/**
 * The latest of a series of runs (a pivot query, a redraw): each start() supersedes the ones
 * before it, so an answer that arrives after a newer run started is dropped, not drawn.
 *
 *   const runs = latestRun();
 *   const token = runs.start();
 *   const data = await slowQuery();
 *   if (!runs.isLatest(token)) return;   // a newer run started meanwhile
 */
export function latestRun() {
  let latest = 0;
  return {
    start: () => ++latest,
    isLatest: (/** @type {number} */ token) => token === latest,
  };
}

/**
 * One at a time: each task given to the returned function starts when the one before it has
 * settled (resolved or rejected), so two tasks never interleave their awaits. lib/duck.js runs
 * "bind these bodies, then query" as one task, so no other view can rebind between the two.
 * @returns {<T>(task: () => Promise<T>) => Promise<T>}
 */
export function serial() {
  /** @type {Promise<unknown>} */
  let tail = Promise.resolve();
  return (task) => {
    const result = tail.then(task, task);
    tail = result.catch(() => {});
    return result;
  };
}

/**
 * The words of the panel a view that failed shows (keys of data/i18n/strings/elections.txt, R10).
 * `updated`: a module of the open page met a newer copy of another after a deploy (Elections
 * benchmark of 29 Nov 2026, fix 3: "does not provide an export named UNDER_REVIEW_TEXT").
 */
export const FAILURE_TEXT = Object.freeze({
  heading: 'Something went wrong',
  updated: 'The site has been updated since this page was opened. Reload the page to use the new version.',
  reload: 'Reload the page',
});

/**
 * True for the errors a page gets when its modules no longer match each other or the server: a
 * missing export, or a module that failed to load (Chrome, Firefox and Safari word them so).
 * @param {unknown} err
 */
export function isStaleModuleError(err) {
  const message = String(/** @type {{ message?: unknown } | null} */ (err)?.message ?? err ?? '');
  return /does not provide an export named|doesn't provide an export named|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|is not a valid JavaScript MIME type/i.test(message);
}

/**
 * The failed view's panel as HTML: the heading, what went wrong (after a deploy, that the site
 * was updated) and a button that reloads the page (app.js wires it: [data-reload]).
 * @param {unknown} err
 * @param {(s: unknown) => string} esc
 */
export function failureHtml(err, esc) {
  const detail = isStaleModuleError(err) ? FAILURE_TEXT.updated : String(/** @type {{ message?: unknown } | null} */ (err)?.message ?? err ?? '');
  return `<h1>${esc(FAILURE_TEXT.heading)}</h1><p class="cg-notice cg-notice--danger">${esc(detail)}</p>`
    + `<p><button type="button" class="cg-button" data-reload>${esc(FAILURE_TEXT.reload)}</button></p>`;
}
