/**
 * Reusable Citation Source Drawer (lazy-loaded on first citation click).
 *
 * Slides over from the right without navigating the reader away from the current page. Displays
 * bibliographic details, licence badge, external / Internet Archive / file links, and a direct
 * link to view all records citing the source (/browse/sources/<slug>). Enriches inline citation
 * data asynchronously via site-api.js.
 */
import { fetchSourceDetail, searchCataloguedSources } from './site-api.js';
import {
  SOURCE_DRAWER,
  buildSourceDrawerView,
  cleanLinkUrl,
  sourceSlugFromHref,
} from './source-drawer-model.js';

/** @typedef {import('./source-drawer-model.js').SourceTriggerInput} SourceTriggerInput */
/** @typedef {import('./source-drawer-model.js').SourceDrawerView} SourceDrawerView */

const STYLE_HREF = '/assets/ui/components/source-drawer.css';
const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

const drawerRun = SOURCE_DRAWER.start();

/** @type {HTMLElement | null} */
let rootEl = null;
/** @type {HTMLElement | null} */
let bodyEl = null;
/** @type {HTMLElement | null} */
let titleEl = null;
/** @type {HTMLElement | null} */
let kickerEl = null;
/** @type {HTMLElement | null} */
let footerEl = null;
/** @type {HTMLElement | null} */
let closeBtnEl = null;
/** @type {HTMLElement | null} */
let lastFocused = null;
/** @type {AbortController | null} */
let sessionController = null;
/** @type {AbortController | null} */
let fetchController = null;

function ensureStylesheet() {
  if (document.querySelector('link[data-cg-source-drawer-css]')) return;
  const links = document.querySelectorAll('link[rel="stylesheet"]');
  for (const link of links) {
    const href = link.getAttribute('href') || '';
    if (href.includes('components.css') || href.includes('source-drawer.css')) return;
  }
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = STYLE_HREF;
  link.setAttribute('data-cg-source-drawer-css', '');
  document.head.appendChild(link);
}

function ensureDom() {
  if (rootEl && document.body.contains(rootEl)) return;
  ensureStylesheet();

  const overlay = document.createElement('div');
  overlay.className = 'cg-source-drawer';
  overlay.id = 'cgSourceDrawer';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'cgSourceDrawerTitle');
  overlay.hidden = true;

  const backdrop = document.createElement('div');
  backdrop.className = 'cg-source-drawer__backdrop';
  backdrop.setAttribute('data-source-drawer-close', '');

  const sheet = document.createElement('aside');
  sheet.className = 'cg-source-drawer__panel';

  const header = document.createElement('div');
  header.className = 'cg-source-drawer__header';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'cg-source-drawer__heading';

  const kicker = document.createElement('p');
  kicker.className = 'cg-source-drawer__kicker';
  kicker.textContent = 'Source';

  const title = document.createElement('h2');
  title.className = 'cg-source-drawer__title';
  title.id = 'cgSourceDrawerTitle';
  title.textContent = 'Source details';

  titleWrap.append(kicker, title);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'cg-source-drawer__close';
  closeBtn.setAttribute('aria-label', 'Close source details');
  closeBtn.setAttribute('data-source-drawer-close', '');
  closeBtn.textContent = '×';

  header.append(titleWrap, closeBtn);

  const body = document.createElement('div');
  body.className = 'cg-source-drawer__body';

  const footer = document.createElement('div');
  footer.className = 'cg-source-drawer__footer';

  sheet.append(header, body, footer);
  overlay.append(backdrop, sheet);
  document.body.appendChild(overlay);

  rootEl = overlay;
  titleEl = title;
  kickerEl = kicker;
  bodyEl = body;
  footerEl = footer;
  closeBtnEl = closeBtn;
}

/** @returns {HTMLElement[]} */
function backgroundSiblings() {
  /** @type {HTMLElement[]} */
  const out = [];
  for (const el of Array.from(document.body.children)) {
    if (el !== rootEl && el instanceof HTMLElement) out.push(el);
  }
  return out;
}

/** @param {boolean} inert */
function setBackgroundInert(inert) {
  for (const el of backgroundSiblings()) {
    if (inert) {
      el.setAttribute('aria-hidden', 'true');
      if ('inert' in el) el.inert = true;
    } else {
      el.removeAttribute('aria-hidden');
      if ('inert' in el) el.inert = false;
    }
  }
}

/**
 * Render one normalized view into the drawer.
 * @param {SourceDrawerView} view
 * @param {boolean} loading
 */
function renderView(view, loading) {
  if (!titleEl || !kickerEl || !bodyEl || !footerEl) return;

  titleEl.textContent = view.title;
  kickerEl.textContent = view.kind || view.category || 'Source';
  bodyEl.textContent = '';
  footerEl.textContent = '';

  if (view.licence) {
    const badges = document.createElement('div');
    badges.className = 'cg-source-drawer__badges';
    if (view.licence.url) {
      const a = document.createElement('a');
      a.className = 'cg-source-drawer__licence';
      a.href = view.licence.url;
      a.target = '_blank';
      a.rel = 'license noopener noreferrer';
      a.textContent = view.licence.name;
      badges.appendChild(a);
    } else {
      const span = document.createElement('span');
      span.className = 'cg-source-drawer__licence';
      span.textContent = view.licence.name;
      badges.appendChild(span);
    }
    bodyEl.appendChild(badges);
  }

  /** @type {Array<[string, string]>} */
  const metaRows = [];
  if (view.publisher) metaRows.push(['Publisher', view.publisher]);
  if (view.date) metaRows.push(['Date', view.date]);
  if (view.category) metaRows.push(['Category', view.category]);
  if (view.citedByCount) metaRows.push(['Cited by', `${view.citedByCount} records`]);

  if (metaRows.length) {
    const dl = document.createElement('dl');
    dl.className = 'cg-source-drawer__meta';
    for (const [label, value] of metaRows) {
      const row = document.createElement('div');
      row.className = 'cg-source-drawer__meta-row';
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      row.append(dt, dd);
      dl.appendChild(row);
    }
    bodyEl.appendChild(dl);
  }

  if (view.shortCitation) {
    const citeHeading = document.createElement('h3');
    citeHeading.className = 'cg-source-drawer__section-title';
    citeHeading.textContent = 'Citation';
    const quote = document.createElement('blockquote');
    quote.className = 'cg-source-drawer__citation';
    quote.textContent = view.shortCitation;
    bodyEl.append(citeHeading, quote);
  }

  if (view.description) {
    const p = document.createElement('p');
    p.className = 'cg-source-drawer__text';
    p.textContent = view.description;
    bodyEl.appendChild(p);
  }

  if (view.note) {
    const p = document.createElement('p');
    p.className = 'cg-source-drawer__note';
    p.textContent = view.note;
    bodyEl.appendChild(p);
  }

  if (view.links.length) {
    const heading = document.createElement('h3');
    heading.className = 'cg-source-drawer__section-title';
    heading.textContent = 'Source links';
    const list = document.createElement('ul');
    list.className = 'cg-source-drawer__links';
    for (const item of view.links) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.className = 'cg-source-drawer__link';
      a.dataset['role'] = item.role;
      a.href = item.url;
      if (/^https?:/i.test(item.url)) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      }
      const labelSpan = document.createElement('span');
      labelSpan.textContent = item.label;
      const hostSpan = document.createElement('span');
      hostSpan.className = 'cg-source-drawer__link-url';
      hostSpan.textContent = item.url.replace(/^https?:\/\//i, '').slice(0, 64);
      a.append(labelSpan, hostSpan);
      li.appendChild(a);
      list.appendChild(li);
    }
    bodyEl.append(heading, list);
  }

  if (loading) {
    const status = document.createElement('p');
    status.className = 'cg-source-drawer__loading';
    status.setAttribute('role', 'status');
    status.textContent = 'Loading full source record…';
    bodyEl.appendChild(status);
  }

  if (view.browseSourceUrl) {
    const cta = document.createElement('a');
    cta.className = 'cg-source-drawer__cta';
    cta.href = view.browseSourceUrl;
    cta.textContent = view.browseSourceLabel;
    footerEl.appendChild(cta);
  }
}

/** @param {KeyboardEvent} event */
function handleKeydown(event) {
  if (!rootEl || drawerRun.state() !== 'open') return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeSourceDrawer();
    return;
  }
  if (event.key === 'Tab') {
    const items = Array.from(rootEl.querySelectorAll(FOCUSABLE_SELECTOR))
      .filter((el) => el instanceof HTMLElement && el.offsetParent !== null);
    if (!items.length) return;
    const first = /** @type {HTMLElement} */ (items[0]);
    const last = /** @type {HTMLElement} */ (items[items.length - 1]);
    if (event.shiftKey && (document.activeElement === first || !rootEl.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !rootEl.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  }
}

/**
 * Extract citation fields from a trigger button or a footnote link (#ref-N).
 * @param {Element} trigger
 * @returns {SourceTriggerInput}
 */
export function extractSourceTrigger(trigger) {
  const ds = trigger instanceof HTMLElement ? trigger.dataset : {};
  const href = trigger.getAttribute('href') || '';

  // Footnote link (<sup class="cg-ref"><a href="#ref-N">[N]</a></sup>): pull metadata from #ref-N.
  if (href.startsWith('#ref-')) {
    const refItem = document.getElementById(href.slice(1));
    if (refItem) {
      const anchors = Array.from(refItem.querySelectorAll('a[href]'));
      const sourceAnchor = anchors.find((a) => sourceSlugFromHref(a.getAttribute('href')));
      const externalAnchor = anchors.find((a) => /^https?:/i.test(a.getAttribute('href') || ''));
      const licenceEl = refItem.querySelector('.cg-citations__licence');
      const rawText = (refItem.textContent || '').replace(/\s+/g, ' ').trim();
      const licenceText = licenceEl ? (licenceEl.textContent || '').replace(/^\(|\)$/g, '').trim() : '';
      return {
        slug: sourceAnchor ? sourceSlugFromHref(sourceAnchor.getAttribute('href')) : null,
        title: (externalAnchor?.textContent || sourceAnchor?.textContent || rawText).trim(),
        url: cleanLinkUrl(externalAnchor?.getAttribute('href') || ''),
        licence: licenceText || null,
        citation: rawText,
      };
    }
  }

  return {
    slug: ds['sourceSlug'] || sourceSlugFromHref(href) || null,
    title: ds['sourceTitle'] || (trigger.textContent || '').trim() || null,
    publisher: ds['sourcePublisher'] || null,
    date: ds['sourceDate'] || null,
    category: ds['sourceCategory'] || null,
    kind: ds['sourceKind'] || null,
    url: ds['sourceUrl'] || cleanLinkUrl(href) || null,
    archiveUrl: ds['sourceArchiveUrl'] || null,
    licence: ds['sourceLicence'] || null,
    licenceUrl: ds['sourceLicenceUrl'] || null,
    note: ds['sourceNote'] || null,
    citation: ds['sourceCitation'] || null,
  };
}

/** @returns {boolean} */
export function isSourceDrawerOpen() {
  return drawerRun.state() === 'open';
}

/**
 * Open the Citation Source Drawer with inline data, then enrich from /_api/sources if available.
 * @param {SourceTriggerInput} input
 */
export async function openSourceDrawer(input) {
  ensureDom();
  if (!rootEl) return;

  if (drawerRun.state() === 'closed') {
    lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    drawerRun.to('open');
    rootEl.hidden = false;
    setBackgroundInert(true);

    sessionController?.abort();
    sessionController = new AbortController();
    const { signal } = sessionController;
    document.addEventListener('keydown', handleKeydown, { capture: true, signal });
    rootEl.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[data-source-drawer-close]')) {
        event.preventDefault();
        closeSourceDrawer();
      }
    }, { signal });
  }

  fetchController?.abort();
  const controller = new AbortController();
  fetchController = controller;

  const shouldEnrich = Boolean(input.slug || (input.title && input.title.trim().length >= 3));
  renderView(buildSourceDrawerView(input), shouldEnrich);
  closeBtnEl?.focus();

  if (!shouldEnrich) return;

  let record = null;
  if (input.slug) {
    const detail = await fetchSourceDetail(input.slug, controller.signal);
    record = detail?.item || null;
  } else if (input.title) {
    const found = await searchCataloguedSources(input.title.slice(0, 120), 3, controller.signal);
    const match = found?.sources?.[0];
    if (match?.slug && !controller.signal.aborted) {
      const detail = await fetchSourceDetail(match.slug, controller.signal);
      record = detail?.item || match;
    } else if (match) {
      record = match;
    }
  }

  if (controller.signal.aborted || drawerRun.state() !== 'open') return;
  renderView(buildSourceDrawerView(input, record), false);
}

/** Close the Source Drawer and restore focus. */
export function closeSourceDrawer() {
  if (drawerRun.state() !== 'open') return;
  drawerRun.to('closed');
  fetchController?.abort();
  fetchController = null;
  sessionController?.abort();
  sessionController = null;
  if (rootEl) rootEl.hidden = true;
  setBackgroundInert(false);
  if (lastFocused && document.contains(lastFocused)) {
    lastFocused.focus();
  }
  lastFocused = null;
}
