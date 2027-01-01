/**
 * The site shell: document head, header, footer, support dialog and section navigation.
 *
 * THE single source of the shell markup (frontend-plan.md section 4). Server-rendered pages
 * call page() at request time; the build step that stamps static pages
 * (scripts/build/build-site-partials.mjs) is to import these same functions instead of reading
 * partials/*.html (step F1). Until then shell.test.mjs requires head(), header(),
 * footer() and supportModal() to produce exactly what the partials produce, so the two
 * sources cannot drift while both exist.
 *
 * No file system, no DOM: this runs in Pages Functions and in Node.
 */
import { attrs, html, raw } from '@civgraph/core/html.js';
import { SITE } from '@civgraph/config';
import colours from '@civgraph/registries/browser/colours.mjs';
import { shareTagList } from './share.js';
import { footerLinks, footerMeta } from './info-pages.js';

/** The site's origin and name, from the configuration (packages/config/src/config.js). */
export const SITE_ORIGIN = SITE.origin;
export const SITE_NAME = SITE.name;

/**
 * The one copy of the theme bootstrap. It runs before first paint, so the saved or system
 * theme is on <html data-theme> (resolved) and <html data-theme-mode> (preference) before any
 * stylesheet applies. One storage key, `theme`.
 */
export const THEME_BOOTSTRAP = "<script>(function(){var m=null,t;try{m=localStorage.getItem('theme');}catch(e){}if(m!=='dark'&&m!=='light'){m='system';t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}else{t=m;}var d=document.documentElement.dataset;d.theme=t;d.themeMode=m;})();</script>";

/**
 * The head of a page that is always light, whatever the saved or system theme: the Independent
 * PRONI Search and the Independent QUB Library Search (owner, 28 Nov 2026), whose looks follow
 * the archives' own light catalogues. It replaces THEME_BOOTSTRAP (head({ theme: 'light' })), so
 * the page reads no saved theme and every token takes its light value; the dark rules stay in the
 * stylesheets for an in-app toggle later.
 */
export const LIGHT_THEME_BOOTSTRAP = "<script>(function(){var d=document.documentElement.dataset;d.theme='light';d.themeMode='light';})();</script>";

const SVG_OPEN = (/** @type {string} */ cls, /** @type {string} */ name, extra = '') => `<svg aria-hidden="true" class="${cls}" data-icon="lucide" data-icon-name="${name}"${extra} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" viewBox="0 0 24 24">`;

/** Main navigation, in order. `key` is what header({ active }) and the partial markers use. */
export const NAV = [
  {
    key: 'home', label: 'Home', href: '/', icon: 'house',
    paths: '\n<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"></path>\n<path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>',
  },
  {
    key: 'maps', label: 'Maps', href: '/maps/', icon: 'map',
    paths: '\n<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z"></path>\n<path d="M15 5.764v15"></path><path d="M9 3.236v15"></path>',
  },
  {
    key: 'browse', label: 'Browse', href: '/browse/', icon: 'search',
    paths: '\n<circle cx="11" cy="11" r="8"></circle>\n<path d="m21 21-4.3-4.3"></path>',
  },
  {
    key: 'apps', label: 'Apps', href: '/apps/', icon: 'layout-grid',
    paths: '\n<rect height="7" rx="1" width="7" x="3" y="3"></rect>\n<rect height="7" rx="1" width="7" x="14" y="3"></rect>\n<rect height="7" rx="1" width="7" x="14" y="14"></rect>\n<rect height="7" rx="1" width="7" x="3" y="14"></rect>',
  },
  {
    key: 'about', label: 'About', href: '/pages/about', icon: 'info',
    paths: '\n<circle cx="12" cy="12" r="10"></circle>\n<path d="M12 16v-4"></path><path d="M12 8h.01"></path>',
  },
];

export const NAV_KEYS = new Set([...NAV.map((n) => n.key), 'none']);

const LOGO = '/assets/pages/img/bd2feea987bf.svg';

/**
 * The design-system layer every page carries, in cascade order, before any page stylesheet:
 * the tokens (one light and one dark palette), the aliases that keep older token names working,
 * and the base rules (fonts, box model, focus ring, skip link, reduced motion). A page
 * stylesheet loaded after them may still override a token for that page; the site chrome
 * (assets/site/site-chrome.css) reads only these tokens.
 */
export const SHELL_STYLES = ['assets/ui/tokens.css', 'assets/ui/tokens-legacy.css', 'assets/ui/base.css', 'assets/site/site-chrome.css'];

/**
 * The shared head lines: theme bootstrap, the design-system stylesheets and the chrome script.
 * @param {object} [options]
 * @param {(path: string) => string|null} [options.version]  content hash for an asset path;
 *   the build passes a real one, Functions pass the build's manifest (or nothing, and the
 *   URLs go out without ?v=).
 */
/** The i18n reveal script of the site head, with the runtime's URL filled in. */
const LANG_PREVIEW = (/** @type {string} */ src) => "<script>(function(){var K='civgraph.langPreview',S='" + src + "',on=false;function load(){var i=window.civgraphI18n;if(i){if(i.show)i.show();return;}if(document.querySelector('script[data-i18n-runtime]'))return;var s=document.createElement('script');s.src=S;s.setAttribute('data-i18n-runtime','');document.head.appendChild(s);}window.civgraphLangReveal=function(){try{localStorage.setItem(K,'1');}catch(e){}load();};try{if(/[?&]lang-preview=0(?:&|$)/.test(location.search)){localStorage.removeItem(K);localStorage.removeItem('civgraph.lang');}on=localStorage.getItem(K)==='1';}catch(e){}if(on)load();})();</script>";

/**
 * The two web fonts base.css declares, asked for with the page rather than when the stylesheet
 * is parsed: arriving after the first paint, they swapped in and reflowed the text, the largest
 * part of the layout shift on Words in parliament and elsewhere (QA 2026-11-11, M16).
 */
export const FONT_PRELOADS = ['/assets/fonts/inter-latin.woff2', '/assets/fonts/plus-jakarta-sans-latin.woff2']
  .map((href) => `<link rel="preload" href="${href}" as="font" type="font/woff2" crossorigin>`);

/**
 * Unified browser chrome metadata: vector SVG favicon, Apple touch icon, and light/dark theme-color
 * tags (colours read from data/registries/colours.json via colours.mjs, R9).
 */
export const CHROME_HEAD_TAGS = [
  '<link rel="icon" type="image/svg+xml" href="/assets/images/favicon.svg">',
  '<link rel="apple-touch-icon" sizes="180x180" href="/assets/images/apple-touch-icon.png">',
  `<meta name="theme-color" content="${colours.chrome.themeColorLight}" media="(prefers-color-scheme: light)">`,
  `<meta name="theme-color" content="${colours.chrome.themeColorDark}" media="(prefers-color-scheme: dark)">`,
];

/**
 * @param {{ version?: ((path: string) => string | null) | undefined, theme?: 'light' | undefined }} [options]
 *   theme 'light' pins the page to the light theme (LIGHT_THEME_BOOTSTRAP); omitted, the page
 *   follows the reader's saved or system theme.
 */
export function head({ version, theme } = {}) {
  const url = (/** @type {string} */ path) => {
    const v = version ? version(path) : null;
    return v ? `/${path}?v=${v}` : `/${path}`;
  };
  if (theme !== undefined && theme !== 'light') throw new Error('head(): theme is "light" or not given');
  return raw([
    theme === 'light' ? LIGHT_THEME_BOOTSTRAP : THEME_BOOTSTRAP,
    ...CHROME_HEAD_TAGS,
    ...FONT_PRELOADS,
    // The language control (fc1efce887): loads nothing unless the reader has revealed it.
    LANG_PREVIEW(url('assets/i18n/i18n.js')),
    ...SHELL_STYLES.map((path) => `<link rel="stylesheet" href="${url(path)}">`),
    `<script defer src="${url('assets/site/site-chrome.js')}"></script>`,
  ].join('\n'));
}

/**
 * @param {(typeof NAV)[number]} item
 * @param {string} active  the NAV key of the page
 */
function navLink(item, active) {
  const on = item.key === active;
  return `<a class="app-header__link${on ? ' app-header__link--active' : ''}" href="${item.href}"${on ? ' aria-current="page"' : ''}>`
    + `${SVG_OPEN('icon', item.icon)}${item.paths}</svg><span>${item.label}</span></a>`;
}

/** The skip link every page starts with; its target is the page's <main id="main-content">. */
export const SKIP_LINK = '<a class="cg-skip-link" href="#main-content">Skip to main content</a>';

const skipLinkTo = (/** @type {{ href: string, label: string }} */ { href, label }) => {
  if (!/^#[A-Za-z][\w-]*$/.test(href)) throw new Error(`header(): a skip link goes to an id on the page, not ${href}`);
  return `<a class="cg-skip-link" href="${href}">${String(label).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)}</a>`;
};

/**
 * The skip links alone, for a page with no site header (the search apps, which have their own
 * header band): "Skip to main content", then any skipAlso links, as header() starts.
 * @param {{ skipAlso?: Array<{href: string, label: string}> }} [options]
 */
export function skipLinks({ skipAlso = [] } = {}) {
  return raw([SKIP_LINK, ...skipAlso.map(skipLinkTo)].join('\n'));
}

/**
 * The site header and its collapsed mobile navigation (behaviour: assets/site/site-chrome.js),
 * preceded by the skip link.
 * @param {{active?: string, layout?: string, skipLink?: boolean, skipAlso?: Array<{href: string, label: string}>}} [options] active is a NAV key
 *   or 'none'; layout is 'page' (default) or 'app' (the map app's full-bleed header); skipLink
 *   false leaves the skip link to the page (the map app has its own pair: content and map);
 *   skipAlso adds skip links after it to other places on the page ({ href: '#id', label }).
 */
export function header({ active = 'none', layout = 'page', skipLink = true, skipAlso = [] } = {}) {
  if (!NAV_KEYS.has(active)) throw new Error(`header(): active must be one of ${[...NAV_KEYS].join(', ')}`);
  if (!/^[a-z-]+$/.test(layout)) throw new Error('header(): layout must be a plain word');
  return raw([
    ...(skipLink ? [String(skipLinks({ skipAlso }))] : []),
    `<header class="app-header" data-site-chrome data-header-layout="${layout}">`,
    '<a class="app-header__brand" href="/">',
    `<img alt="" class="app-header__logo-icon" src="${LOGO}"/>`,
    '<span class="app-header__wordmark">Civgraph</span>',
    '</a>',
    '<button aria-haspopup="dialog" aria-label="Search Civgraph (Ctrl+K)" class="header-search-btn" data-command-palette-open id="headerSearchBtn" title="Search Civgraph (Ctrl+K)" type="button">',
    SVG_OPEN('header-search-btn__icon', 'search'),
    '<circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.3-4.3"></path></svg>',
    '<span class="header-search-btn__label">Search</span>',
    '<kbd class="header-search-btn__kbd" aria-hidden="true">Ctrl K</kbd>',
    '</button>',
    '<button aria-controls="mainNav" aria-expanded="false" aria-label="Open navigation" class="mobile-menu-toggle" type="button">',
    SVG_OPEN('mobile-menu-toggle__menu', 'menu'),
    '<path d="M4 12h16"></path><path d="M4 6h16"></path><path d="M4 18h16"></path>',
    '</svg>',
    SVG_OPEN('mobile-menu-toggle__close', 'x'),
    '<path d="M18 6 6 18"></path><path d="m6 6 12 12"></path>',
    '</svg>',
    '</button>',
    '<nav aria-label="Main navigation" class="app-header__nav" id="mainNav">',
    ...NAV.map((item) => navLink(item, active)),
    '<button aria-controls="supportModal" aria-haspopup="dialog" class="support-btn" data-support-open id="supportBtn" title="Support Civgraph" type="button">',
    '<svg aria-hidden="true" class="support-btn__icon" data-icon="lucide" data-icon-name="heart" fill="currentColor" height="16" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" viewBox="0 0 24 24" width="16">',
    '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>',
    '<span class="support-btn__text">Support Us</span>',
    '</button>',
    '<button aria-label="Theme: System (switch theme)" class="theme-toggle" data-theme-toggle id="themeToggle" title="Theme: System (switch theme)" type="button">',
    SVG_OPEN('theme-toggle__icon--system', 'monitor'),
    '<rect height="14" rx="2" width="20" x="2" y="3"></rect>',
    '<line x1="8" x2="16" y1="21" y2="21"></line>',
    '<line x1="12" x2="12" y1="17" y2="21"></line></svg>',
    SVG_OPEN('theme-toggle__icon--sun', 'sun'),
    '<circle cx="12" cy="12" r="4"></circle>',
    '<path d="M12 2v2"></path><path d="M12 20v2"></path>',
    '<path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path>',
    '<path d="M2 12h2"></path><path d="M20 12h2"></path>',
    '<path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>',
    SVG_OPEN('theme-toggle__icon--moon', 'moon'),
    '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9"></path></svg>',
    '</button>',
    '</nav>',
    '</header>',
  ].join('\n'));
}

// The footer's Submit a map opens Phelim Birch's Submission form (owner approval, 18 Dec 2026); until then it
// was a mailto with a written message.
const SUBMIT_MAP_HREF = '/pages/submit';
// Phelim Birch's form, in place of How to cite (owner, 23 Dec 2026).
const REPORT_HREF = '/pages/report';

export function footer() {
  return raw([
    '<footer class="ftr">',
    '<div class="ftr__inner">',
    '<div class="ftr__top">',
    '<a aria-label="Civgraph home" class="ftr__brand" href="/">',
    `<img alt="" class="ftr__logo" src="${LOGO}"/>`,
    '<span class="ftr__wordmark">Civgraph</span>',
    '</a>',
    '<nav aria-label="Footer navigation" class="ftr__nav">',
    '<a href="/maps/">Maps</a>',
    '<a href="/browse/">Browse</a>',
    '<a href="/pages/about">About</a>',
    '<a href="/pages/api">API</a>',
    // Contact (Phelim Birch's page, owner approval 18 Dec 2026).
    '<a href="/pages/contact">Contact</a>',
    // The information pages the owner has made public (each page's `live` flag, info-pages.js).
    ...footerLinks(),
    `<a href="${REPORT_HREF}">Report a mistake</a>`,
    `<a href="${SUBMIT_MAP_HREF}">Submit a map</a>`,
    '</nav>',
    '</div>',
    '<div class="ftr__rule"></div>',
    '<div class="ftr__bottom">',
    '<p class="ftr__tagline">Joining up the data on Ireland’s history, geography, politics and demographics.</p>',
    `<div class="ftr__meta">${footerMeta()}</div>`,
    '</div>',
    '</div>',
    '</footer>',
  ].join('\n'));
}

/**
 * The Support dialog. Its text is Phelim Birch's Support Us text (Google Doc "Civgraph Descriptions &
 * Sources", Page descriptions > Support Us), verbatim (owner approval, 18 Dec 2026).
 */
export function supportModal() {
  return raw([
    '<div aria-label="Support Civgraph" aria-modal="true" class="support-modal hidden" id="supportModal" role="dialog">',
    '<div class="support-modal__backdrop"></div>',
    '<div class="support-modal__content">',
    '<div class="support-modal__header">',
    '<h2 class="support-modal__title">Support Civgraph</h2>',
    '<button aria-label="Close" class="support-modal__close" type="button">&times;</button>',
    '</div>',
    '<div class="support-modal__options">',
    '<a class="support-modal__option support-modal__option--kofi" href="https://ko-fi.com/scottmoore0" rel="noopener noreferrer" target="_blank">',
    '<svg aria-hidden="true" class="support-modal__logo" fill="none" height="28" viewBox="0 0 24 24" width="28" xmlns="http://www.w3.org/2000/svg">',
    '<path d="M23 2H3.5C2.67 2 2 2.67 2 3.5V17.5C2 18.33 2.67 19 3.5 19H16.5C17.33 19 18 18.33 18 17.5V15H19.5C21.43 15 23 13.43 23 11.5V5.5C23 3.57 21.43 2 19.5 2H23ZM19.5 13H18V4H19.5C20.33 4 21 4.67 21 5.5V11.5C21 12.33 20.33 13 19.5 13Z" fill="currentColor"/>',
    '<path d="M12.5 7C12 6.5 11.3 6.2 10.5 6.2C9.7 6.2 9 6.5 8.5 7C8 6.5 7.3 6.2 6.5 6.2C4.8 6.2 3.5 7.5 3.5 9.2C3.5 12.3 8.5 15 8.5 15C8.5 15 13.5 12.3 13.5 9.2C13.5 7.5 12.2 6.2 10.5 6.2" fill="currentColor"/>',
    '</svg>',
    '<div>',
    '<strong>Tip me via Ko-fi</strong>',
    '<span>One-off tip, from as little as £3</span>',
    '</div>',
    '</a>',
    '<a class="support-modal__option support-modal__option--sub" href="https://scottmoore.xyz/p/support-the-boundaries-website" rel="noopener noreferrer" target="_blank">',
    '<svg aria-hidden="true" class="support-modal__logo" fill="none" height="28" viewBox="0 0 24 24" width="28" xmlns="http://www.w3.org/2000/svg">',
    '<path d="M22 4.01H2V6.01H22V4.01Z" fill="currentColor"/>',
    '<path d="M22 8.01H2V10.01H22V8.01Z" fill="currentColor"/>',
    '<path d="M2 12.01V22.01L12 16.01L22 22.01V12.01H2Z" fill="currentColor"/>',
    '</svg>',
    '<div>',
    '<strong>Become a subscriber via Substack</strong>',
    '<span>£5/month or £45/year</span>',
    '</div>',
    '</a>',
    '</div>',
    '<div class="support-modal__author">',
    '<img alt="Scott Moore" class="support-modal__avatar" decoding="async" height="64" loading="lazy" src="/assets/images/scott-moore.jpg" width="64">',
    '<p class="support-modal__author-label">A message from Scott Moore:</p>',
    '</div>',
    '<div class="support-modal__message">',
    '<p>Support the work of myself and other contributors with a one-off tip, or a subscription of £5 a month, or £45 a year.</p>',
    "<p>I've gone out of pocket to put together Civgraph, through subscriptions to newspaper archives, buying a better computer to enable me to produce maps like the 1984 and 1972 council wards maps in digitised formats, and spending on tools to help me develop the website.</p>",
    '<p>With your support, I can cover the costs I incur month to month, work with volunteers to make a greater range of maps and data available and expand the features on the website.</p>',
    "<p>All support is appreciated, but if you can't help, don't worry - the content of the site will be free forever.</p>",
    '</div>',
    '</div>',
    '</div>',
  ].join('\n'));
}

/**
 * A breadcrumb / section bar.
 * @param {{label?: string, items?: Array<{href?: string, label: string}>, current?: number}} [options]
 *   current is the index of the item that is this page (default: the last).
 */
export function sectionNav({ label = 'Breadcrumb', items = [], current } = {}) {
  if (!items.length) return raw('');
  const here = current ?? items.length - 1;
  return html`<nav class="cg-section-nav"${attrs({ 'aria-label': label })}><ol>${items.map((item, i) => html`<li>${
    i === here || !item.href
      ? html`<span${attrs({ 'aria-current': i === here && 'page' })}>${item.label}</span>`
      : html`<a${attrs({ href: item.href })}>${item.label}</a>`
  }</li>`)}</ol></nav>`;
}

/** The component stylesheets a server-rendered page loads after head()'s SHELL_STYLES. */
export const UI_STYLES = ['assets/ui/components.css'];

/**
 * A whole document.
 * @param {object} p
 * @param {string} p.title              <title>, already including " – Civgraph" if wanted
 * @param {string} [p.description]
 * @param {string} [p.canonical]        absolute URL
 * @param {Record<string, string>} [p.og]  Open Graph properties to override or add ({ 'og:type': 'profile' })
 * @param {string} [p.section]          NAV key for the header
 * @param {string} [p.layout]           header layout
 * @param {import('@civgraph/core/html.js').Interpolation} p.body  html`` for <main>
 * @param {string[]} [p.styles]         extra stylesheet paths (no leading slash)
 * @param {string[]} [p.scripts]        extra deferred module scripts (no leading slash)
 * @param {string} [p.robots]           e.g. 'noindex'
 * @param {object} [p.jsonLd]           structured data, serialised safely into a script
 * @param {(path: string) => string|null} [p.version]
 */
export function page({
  title, description, canonical, og = {}, section = 'none', layout = 'page', body,
  styles = [], scripts = [], robots, jsonLd, version,
}) {
  const url = (/** @type {string} */ path) => {
    const v = version ? version(path) : null;
    return v ? `/${path}?v=${v}` : `/${path}`;
  };
  // A canonical page gets the whole share set (share.js: Open Graph with the share image, and the
  // Twitter card); `og` overrides or adds Open Graph properties ({ 'og:type': 'profile' }).
  /** @type {Array<[string, string, string]>} */
  const shareTags = canonical
    ? shareTagList({ title, description, url: canonical })
      .map(([attr, key, content]) => /** @type {[string, string, string]} */ ([attr, key, key in og ? og[key] : content]))
    : [];
  for (const [key, content] of Object.entries(og)) {
    if (!shareTags.some(([, k]) => k === key)) shareTags.push(['property', key, content]);
  }
  // JSON in a <script> must not be able to close it: escape every "<".
  const ld = jsonLd ? raw(`<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`) : null;
  return html`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
${description ? html`<meta name="description"${attrs({ content: description })}>\n` : ''}${robots ? html`<meta name="robots"${attrs({ content: robots })}>\n` : ''}${canonical ? html`<link rel="canonical"${attrs({ href: canonical })}>\n` : ''}${shareTags.map(([attr, key, content]) => html`<meta${attrs({ [attr]: key, content })}>\n`)}<link rel="preload" href="/assets/fonts/inter-latin.woff2" as="font" type="font/woff2" crossorigin>
${head({ version })}
${[...UI_STYLES, ...styles].map((path) => html`<link rel="stylesheet"${attrs({ href: url(path) })}>\n`)}${scripts.map((path) => html`<script type="module"${attrs({ src: url(path) })}></script>\n`)}${ld}
</head>
<body class="cg-page">
<div id="cg-announcer" class="visually-hidden" aria-live="polite" aria-atomic="true"></div>
${header({ active: section, layout })}
${supportModal()}
<main id="main-content" class="cg-main" tabindex="-1">
${body}
</main>
${footer()}
</body>
</html>
`;
}
