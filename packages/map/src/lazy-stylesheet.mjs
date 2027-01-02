/**
 * The map app's lazy stylesheets: the rules of a view whose code is itself a lazily loaded chunk
 * (the election manager's trends chart, the SVG Transfers view) are kept out of the entry CSS
 * (app.bundle.css, held to its budget by check:test2) and loaded with that code.
 *
 * scripts/build/app-bundle.mjs minifies each sheet (packages/map/app/<name>.css) into
 * app/build/chunks/<name>-<hash>.css, content-hashed like the JS chunks beside it (served
 * immutable), and defines __LAZY_STYLESHEETS__, the served URL of each by name.
 *
 * A sheet's <link> goes straight after app.bundle.css's (and any lazy sheet loaded before it), so
 * its rules keep the place in the
 * cascade they had inside the bundle: after main.css and the bundle, before the classic viewer's
 * sheets. Loading never fails the view: a sheet that does not load leaves it unstyled, not broken.
 */

/** @type {Map<string, Promise<void>>} */
const loading = new Map();

// Sheets whose rules belong BEFORE app.bundle.css (test2.css) in the cascade:
// - election-pane: split out of shared main.css, which precedes app.bundle.css
// - maplibre-gl: base MapLibre rules that test2.css overrides
const BEFORE_BUNDLE = new Set(['election-pane', 'maplibre-gl']);

/**
 * The served URL of a lazy sheet, or '' when the build defined none (outside the bundle).
 * @param {string} name
 * @returns {string}
 */
export function lazyStylesheetUrl(name) {
  const sheets = typeof __LAZY_STYLESHEETS__ === 'undefined' ? undefined : __LAZY_STYLESHEETS__;
  return sheets?.[name] || '';
}

/**
 * Load a lazy sheet once; resolves when it has loaded (or failed to), at once when there is none.
 * @param {string} name a sheet's name, its file under packages/map/app/ without `.css`
 * @returns {Promise<void>}
 */
export function loadLazyStylesheet(name) {
  const href = lazyStylesheetUrl(name);
  if (!href || typeof document === 'undefined') return Promise.resolve();
  const pending = loading.get(href);
  if (pending) return pending;
  /** @type {Promise<void>} */
  const promise = new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset['lazyStylesheet'] = name;
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => resolve(), { once: true });
    const bundleLink = document.querySelector('link[rel="stylesheet"][href*="/app/build/app.bundle.css"]');
    if (BEFORE_BUNDLE.has(name)) {
      link.dataset['lazyStylesheetPos'] = 'before';
      if (bundleLink?.parentNode) bundleLink.parentNode.insertBefore(link, bundleLink);
      else document.head.appendChild(link);
    } else {
      // After the bundle's link, and after any post-bundle lazy sheet already there, in load order.
      const lazy = document.querySelectorAll('link[data-lazy-stylesheet]:not([data-lazy-stylesheet-pos="before"])');
      const anchor = lazy[lazy.length - 1] || bundleLink;
      if (anchor?.parentNode) anchor.parentNode.insertBefore(link, anchor.nextSibling);
      else document.head.appendChild(link);
    }
  });
  loading.set(href, promise);
  return promise;
}
