/**
 * The component gallery: /design-system/.
 *
 * REFACTOR-PLAN.md item 6. Every design token and every shell and UI component, in isolation,
 * with sample data and its markup, rendered at request time by the same template functions the
 * record pages use (packages/ui/src/templates/shell.js, packages/ui/src/templates/components/index.js) and
 * styled by the same stylesheets (assets/ui/). It cannot go stale: there is no copy to rebuild.
 * The theme toggle in the header shows everything in light and dark.
 *
 * The token table is filled in the browser by assets/ui/gallery/gallery.js, which reads
 * assets/ui/tokens.css itself, so a token added there shows here with no edit to this file.
 *
 * Not for search engines: noindex in the page and in X-Robots-Tag, and no sitemap lists it.
 * design-system.test.mjs requires a specimen for every component stylesheet and
 * every template function, and every cg-* class used here to exist in a stylesheet.
 */
import { html, raw, toHtmlString } from '@civgraph/core/html.js';
import { page, sectionNav } from '../templates/shell.js';
import {
  backlinks, badges, breadcrumbJsonLd, citations, createRefs, dataTable, facts, infobox, link, notice, partyChip, portrait, prevNext, quotations,
  recordHeader, recordLayout, recordSection, refList, refMarks, statements, timeline,
} from '../templates/components/index.js';
import colours from '@civgraph/registries/browser/colours.mjs';
import { siteNumber } from '@civgraph/core/format.js';
import { recordHtml, refWidget } from '../templates/proni/record-view.js';
// The map app's own renderers and their sample data: its pure drawing code (unit map-views), which ui
// may import (config/boundaries.json); never the map app itself.
import { partyStripHtml } from '@civgraph/map/views/party-strip-view.mjs';
import { constituencyCardHtml } from '@civgraph/map/views/election-hover-card.mjs';
import { createElectionRenderer, renderElectionSummaryFromViewModel } from '@civgraph/map/views/election-renderer.mjs';
import { VIEWER_COLOURS } from '@civgraph/map/views/colours.mjs';
import { buildTrendChartModel, layoutTrendChart, renderTrendChartSvg, trendLegendHtml } from '@civgraph/map/views/election-trend-chart.mjs';
import { timelineChangesPanelHtml, timelineTicksHtml } from '@civgraph/map/views/timeline-view.mjs';
import { statisticKeyHtml, statisticStripHtml } from '@civgraph/map/views/statistic-strip.mjs';
import { compareControlsHtml } from '@civgraph/map/views/compare-controls.mjs';
import { buildTransfersModel } from '@civgraph/map/views/stv-transfers-model.mjs';
import { layoutTransfersBars, layoutTransfersFlow, transfersFrame } from '@civgraph/map/views/stv-transfers-layout.mjs';
import { renderTransfersBarsSvg, renderTransfersFlowSvg, transfersShellHtml } from '@civgraph/map/views/stv-transfers-svg.mjs';
import {
  COMPARE_SAMPLE, HOVER_CARD_SAMPLE, PARTY_STRIP_SAMPLE, RESULTS_SAMPLE, STATISTIC_STRIP_SAMPLE, TIMELINE_CHANGES_SAMPLE, TIMELINE_ITEMS_SAMPLE, TRANSFERS_SAMPLE,
  TREND_POINTS_SAMPLE, timelineSampleYear,
} from '@civgraph/map/views/specimens.mjs';

// The specimens' sample party colours: the colours registry's gallery.specimens (data/registries/colours.json).
const SAMPLE = colours.gallery.specimens;

// The portrait specimen's picture: a grey silhouette, so the gallery loads nothing from the bucket.
const PORTRAIT_SAMPLE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 4"><circle cx="1.5" cy="1.4" r="0.7" fill-opacity="0.3"/><ellipse cx="1.5" cy="3.6" rx="1.3" ry="1.1" fill-opacity="0.3"/></svg>')}`;

export const GALLERY_PATH = '/design-system/';
export const ROBOTS = 'noindex, nofollow';

const code = (/** @type {string} */ markup) => html`<details class="cg-gallery__markup"><summary>Markup</summary><pre><code>${markup}</code></pre></details>`;

/**
 * One specimen per component. `stylesheet` is its file under assets/ui/components/ (null for
 * the shell's own parts); `templates` names the template functions it shows.
 */
export const SPECIMENS = [
  {
    id: 'section-nav', title: 'Section navigation (breadcrumb)', stylesheet: 'section-nav.css', templates: ['sectionNav'],
    render: () => sectionNav({ items: [{ href: '/browse/', label: 'Browse' }, { href: '/browse/persons/', label: 'People' }, { label: 'A person' }] }),
  },
  {
    id: 'button', title: 'Buttons', stylesheet: 'button.css', templates: [],
    render: () => raw('<p class="cg-gallery__row"><button class="cg-button" type="button">Default</button> <button class="cg-button cg-button--primary" type="button">Primary</button> <button class="cg-button cg-button--link" type="button">Link button</button> <button aria-label="Close" class="cg-button cg-button--icon" type="button">&times;</button> <button class="cg-button" type="button" disabled>Disabled</button></p>'),
  },
  {
    id: 'badge', title: 'Badges and counts', stylesheet: 'badge.css', templates: ['badges'],
    render: () => html`${badges(['Elected', { label: 'Unopposed', tone: 'success' }, { label: 'Disputed', tone: 'warning' }, { label: 'Withdrawn', tone: 'danger' }])}<p>Contests <span class="cg-count">1,141</span></p>`,
  },
  {
    id: 'party-chip', title: 'Party chip', stylesheet: 'party-chip.css', templates: ['partyChip'],
    render: () => html`<p class="cg-gallery__row">${partyChip('Alliance Party', SAMPLE.alliance)} ${partyChip('Social Democratic and Labour Party', SAMPLE.sdlp)} ${partyChip('Independent', null)}</p>`,
  },
  {
    id: 'facts', title: 'Record facts', stylesheet: 'facts.css', templates: ['facts', 'link'],
    render: () => facts([
      { label: 'Born', value: '1921' },
      { label: 'Party', value: partyChip('Ulster Unionist Party', SAMPLE.uup) },
      { label: 'Source', value: link('https://example.org/source', 'Sample source') },
      { label: 'Left out because empty', value: '' },
    ]),
  },
  {
    id: 'table', title: 'Data table', stylesheet: 'table.css', templates: ['dataTable'],
    render: () => html`${dataTable({
      caption: 'Sample count, first preferences',
      label: 'Sample results',
      columns: [{ label: 'Candidate', rowHeader: true }, { label: 'Party' }, { label: 'Votes', num: true }, { label: 'Change', num: true }],
      rows: [
        { cells: [html`Candidate A <span class="cg-elected-mark" title="Elected">✓</span>`, partyChip('Party one', SAMPLE.partyOne), '4,120', html`<span class="cg-delta--positive">+3.2</span>`], className: 'cg-elected' },
        ['Candidate B', partyChip('Party two', SAMPLE.partyTwo), '3,987', html`<span class="cg-delta--negative">−1.4</span>`],
        ['Candidate C', partyChip('Independent', null), '402', '–'],
      ],
    })}${dataTable({
      caption: 'Compact, first column sticky',
      className: 'cg-table--compact cg-table--sticky-first',
      columns: [{ label: 'Year', rowHeader: true }, { label: 'Seats', num: true }, { label: 'Contests', num: true }],
      rows: [['1923', '12', '40'], ['1926', '12', '38']],
    })}`,
  },
  {
    id: 'table-cards', title: 'Data table as cards on a phone', stylesheet: 'table.css', templates: ['dataTable'],
    render: () => html`${dataTable({
      caption: 'Cards below 600 px (cards: true): each row a card, each cell labelled by its column',
      cards: true,
      columns: [{ label: 'Date', rowHeader: true }, { label: 'Election' }, { label: 'Party' }, { label: 'Votes', num: true }],
      rows: [['1 May 1999', link('#table-cards', 'Sample council election'), partyChip('Party one', SAMPLE.partyOne), '1,204'], ['3 May 2003', link('#table-cards', 'Sample assembly election'), partyChip('Party two', SAMPLE.partyTwo), '987']],
    })}`,
  },
  {
    id: 'notice', title: 'Notices', stylesheet: 'notice.css', templates: ['notice'],
    render: () => html`${notice({ title: 'Coverage', body: 'An informational note about what this record holds.' })}${notice({ title: 'Partial', body: 'Some counts are missing.', tone: 'warning' })}${notice({ title: 'Checked', body: 'Cross-checked against two sources.', tone: 'success' })}${notice({ title: 'Unavailable', body: 'The database did not answer.', tone: 'danger' })}`,
  },
  {
    id: 'citations', title: 'Citations', stylesheet: 'citations.css', templates: ['citations'],
    render: () => html`<div class="cg-citation-block">${citations([
      { label: 'A printed source, p. 12', note: 'table 3' },
      { label: 'An online register', url: 'https://example.org/register', licence: 'OGL v3.0' },
    ])}</div>`,
  },
  {
    id: 'quotations', title: 'Quotations with their sources', stylesheet: 'citations.css', templates: ['quotations'],
    render: () => quotations([
      { source: 'uk-commons', text: 'A sentence as it was said … and the end of it.', by: 'A member', role: 'their party', work: 'House of Commons debates', date: '1922-11-27', column: '354', url: 'https://example.org/debates', licence: { name: 'Open Parliament Licence v3.0', url: 'https://example.org/licence' } },
      { source: 'book', text: 'A sentence as a book has it.', by: 'An author', work: 'A book', editor: 'An editor (ed.)', publisher: 'A publisher', date: '1978', page: '26', licence: { name: 'In copyright, quoted briefly' } },
      { source: 'wikipedia', text: 'A sentence as an article gives it.', by: 'Wikipedia contributors', work: 'An article', revision: 1, url: 'https://example.org/article', licence: { name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/' } },
    ]),
  },
  {
    // A sample photograph drawn inline (no request to the bucket), credited as a portrait is.
    id: 'portrait', title: 'Portrait with credit line', stylesheet: 'portrait.css', templates: ['portrait'],
    render: () => portrait({
      src: PORTRAIT_SAMPLE, width: 330, height: 440, alt: 'Photo of a sample person', author: 'A photographer',
      licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0', source: 'https://commons.wikimedia.org/wiki/Main_Page',
    }),
  },
  {
    id: 'card', title: 'Cards and record header', stylesheet: 'card.css', templates: [],
    render: () => raw('<header class="cg-record-header"><h3>Record title</h3><p class="cg-lede">A one-line summary of the record.</p></header><ul class="cg-card-grid"><li class="cg-card"><h4 class="cg-card__title"><a href="#card">A map card</a></h4><p class="cg-card__meta">1923 · boundaries</p></li><li class="cg-card"><h4 class="cg-card__title"><a href="#card">Another card</a></h4><p class="cg-card__meta">1973 · elections</p></li></ul>'),
  },
  {
    id: 'tabs', title: 'Tabs', stylesheet: 'tabs.css', templates: [],
    render: () => raw('<ul class="cg-tabs__list"><li><a class="cg-tabs__tab" aria-current="true" href="#tabs">Results</a></li><li><a class="cg-tabs__tab" href="#tabs">Counts</a></li><li><a class="cg-tabs__tab" href="#tabs">Sources</a></li></ul>'),
  },
  {
    id: 'tabs-bar', title: 'Tabs, bar variant (an app\'s own views)', stylesheet: 'tabs.css', templates: [],
    render: () => raw('<nav class="cg-tabs__bar" aria-label="Sample app"><a href="#tabs-bar" aria-current="page">Elections</a><a href="#tabs-bar">Pivot tables</a><a href="#tabs-bar">Maps</a><a href="#tabs-bar">Compare</a></nav>'),
  },
  {
    id: 'toggle', title: 'Toggle switch', stylesheet: 'toggle.css', templates: [],
    render: () => raw('<label class="cg-toggle"><input type="checkbox" checked> Printed labels</label> <label class="cg-toggle"><input type="checkbox"> Hatching</label>'),
  },
  {
    id: 'segmented', title: 'Segmented control', stylesheet: 'segmented.css', templates: [],
    render: () => raw('<div class="cg-segmented" role="radiogroup" aria-label="View"><label><input type="radio" name="cg-gallery-view" checked> Map</label><label><input type="radio" name="cg-gallery-view"> Table</label><label><input type="radio" name="cg-gallery-view"> Chart</label></div>'),
  },
  {
    id: 'search', title: 'Search box', stylesheet: 'search.css', templates: [],
    render: () => raw('<form class="cg-search" role="search" action="#search"><label class="visually-hidden" for="cg-gallery-q">Search</label><input id="cg-gallery-q" type="search" placeholder="Search people" value="Moore"><button class="cg-button cg-button--primary" type="submit">Search</button></form>'),
  },
  {
    id: 'popover', title: 'Popover menu', stylesheet: 'popover.css', templates: [],
    render: () => raw('<button class="cg-button" type="button" popovertarget="cg-gallery-menu">Download</button><div class="cg-popover" id="cg-gallery-menu" popover><ul class="cg-menu"><li><a href="#popover">GeoJSON</a></li><li><a href="#popover" aria-current="true">FlatGeobuf</a></li><li><button type="button">Copy link</button></li></ul></div>'),
  },
  {
    id: 'dialog', title: 'Dialog', stylesheet: 'dialog.css', templates: [],
    render: () => raw('<button class="cg-button" type="button" data-gallery-open="cg-gallery-dialog">Open dialog</button><dialog class="cg-dialog" id="cg-gallery-dialog"><div class="cg-dialog__header"><h3>Dialog title</h3><form method="dialog"><button aria-label="Close" class="cg-button cg-button--icon">&times;</button></form></div><p>Dialog body.</p></dialog>'),
  },
  {
    id: 'command-palette', title: 'Global Search Command Palette', stylesheet: 'command-palette.css', templates: [],
    render: () => raw('<div class="cg-cmdk cg-cmdk--specimen"><div class="cg-cmdk__panel"><div class="cg-cmdk__header"><span class="cg-cmdk__icon" aria-hidden="true">&#128269;</span><input class="cg-cmdk__input" type="search" value="Belfast" aria-label="Sample command palette search" readonly><button class="cg-cmdk__close" type="button" aria-label="Close sample search">Esc</button></div><div class="cg-cmdk__list" role="listbox" aria-label="Sample results"><div class="cg-cmdk__group" role="group" aria-labelledby="cg-cmdk-sample-h"><div class="cg-cmdk__group-heading" id="cg-cmdk-sample-h"><span>Places &amp; Areas</span><span class="cg-cmdk__group-count">2</span></div><a class="cg-cmdk__option" href="#command-palette" role="option" aria-selected="true"><span class="cg-cmdk__option-main"><span class="cg-cmdk__option-title">Belfast West</span><span class="cg-cmdk__option-sub">Constituency</span></span><span class="cg-cmdk__option-trail"><span class="cg-cmdk__option-meta">1885–2024</span><span class="cg-cmdk__badge">Constituency</span></span></a></div></div><div class="cg-cmdk__footer"><span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span><span><kbd>Enter</kbd> Open</span><span><kbd>Esc</kbd> Close</span></div></div></div>'),
  },
  {
    id: 'source-drawer', title: 'Citation Source Drawer', stylesheet: 'source-drawer.css', templates: [],
    render: () => raw('<p>Inline trigger: <button class="cg-source-trigger" type="button">Source details</button></p><div class="cg-source-drawer cg-source-drawer--specimen"><aside class="cg-source-drawer__panel" aria-label="Sample source drawer"><div class="cg-source-drawer__header"><div class="cg-source-drawer__heading"><p class="cg-source-drawer__kicker">Official return</p><h4 class="cg-source-drawer__title">Sample Electoral Return</h4></div><button class="cg-source-drawer__close" type="button" aria-label="Close sample drawer">&times;</button></div><div class="cg-source-drawer__body"><div class="cg-source-drawer__badges"><span class="cg-source-drawer__licence">OGL v3.0</span></div><dl class="cg-source-drawer__meta"><div class="cg-source-drawer__meta-row"><dt>Publisher</dt><dd>Sample Office</dd></div><div class="cg-source-drawer__meta-row"><dt>Date</dt><dd>1973</dd></div></dl><ul class="cg-source-drawer__links"><li><a class="cg-source-drawer__link" data-role="publisher" href="#source-drawer"><span>Open external source</span><span class="cg-source-drawer__link-url">example.org/return</span></a></li></ul></div><div class="cg-source-drawer__footer"><a class="cg-source-drawer__cta" href="#source-drawer">View all records citing this source</a></div></aside></div>'),
  },
  {
    id: 'toast', title: 'Toast notification with Undo', stylesheet: 'toast.css', templates: [],
    render: () => raw('<div class="cg-toast cg-toast--specimen" role="status"><p class="cg-toast__body">Cleared 3 active map layers.</p><div class="cg-toast__actions"><button class="cg-toast__action" type="button">Undo</button><button class="cg-toast__dismiss" type="button" aria-label="Dismiss notification">&times;</button></div></div>'),
  },
  {
    id: 'empty-state', title: 'Empty / zero-result state', stylesheet: 'empty-state.css', templates: [],
    render: () => raw('<div class="cg-empty-state"><span class="cg-empty-state__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.3-4.3"></path></svg></span><h4 class="cg-empty-state__title">No matching records</h4><p class="cg-empty-state__reason">No records match the active filters. Try removing a filter or widening the date range.</p><div class="cg-empty-state__actions"><button class="cg-button cg-button--primary" type="button">Reset filters</button></div></div>'),
  },
  {
    id: 'breadcrumbs', title: 'Breadcrumbs path control', stylesheet: 'breadcrumbs.css', templates: [],
    render: () => raw('<nav aria-label="Sample breadcrumb"><ol class="cg-breadcrumbs"><li><a href="#breadcrumbs">Home</a></li><li><a href="#breadcrumbs">Browse</a></li><li><a href="#breadcrumbs">Constituencies</a></li><li><span aria-current="page">Belfast West</span></li></ol></nav>'),
  },
  {
    id: 'token-bar', title: 'Active filter token bar', stylesheet: 'token-bar.css', templates: [],
    render: () => raw('<div class="cg-token-bar" role="region" aria-label="Active filters"><span class="cg-token"><span class="cg-token__label">Where:</span><span class="cg-token__value">Northern Ireland</span><button class="cg-token__remove" type="button" aria-label="Remove Where filter">&times;</button></span><span class="cg-token"><span class="cg-token__label">From:</span><span class="cg-token__value">1921</span><button class="cg-token__remove" type="button" aria-label="Remove From filter">&times;</button></span><button class="cg-token-bar__clear" type="button">Clear all</button></div>'),
  },
  {
    id: 'progress', title: 'Progress indicator', stylesheet: 'progress.css', templates: [],
    render: () => raw('<div class="cg-progress"><div class="cg-progress__row"><label class="cg-progress__label" for="cg-gallery-prog-1">Downloading FlatGeobuf layer…</label><span class="cg-progress__meta"><span class="cg-progress__value">64%</span><button class="cg-progress__cancel" type="button">Cancel</button></span></div><progress id="cg-gallery-prog-1" class="cg-progress__bar" value="64" max="100">64%</progress></div><div class="cg-progress" style="margin-top:0.75rem"><div class="cg-progress__row"><label class="cg-progress__label" for="cg-gallery-prog-2">Searching PRONI catalogue…</label></div><progress id="cg-gallery-prog-2" class="cg-progress__bar">Loading</progress></div>'),
  },
  {
    id: 'kbd', title: 'Keyboard shortcuts & keycaps', stylesheet: 'kbd.css', templates: [],
    render: () => raw('<p>Press <kbd class="cg-kbd">Ctrl</kbd> + <kbd class="cg-kbd">K</kbd> to search, or <kbd class="cg-kbd">?</kbd> to list shortcuts.</p><div class="cg-shortcuts-dialog cg-shortcuts-dialog--specimen"><div class="cg-shortcuts-dialog__header"><h4 class="cg-shortcuts-dialog__title">Keyboard shortcuts</h4><button class="cg-shortcuts-dialog__close" type="button" aria-label="Close keyboard shortcuts">&times;</button></div><div class="cg-shortcuts-dialog__body"><section class="cg-shortcuts-dialog__group"><h5 class="cg-shortcuts-dialog__heading">Everywhere on Civgraph</h5><dl class="cg-shortcuts-list"><div class="cg-shortcuts-list__row"><dt>Open global search</dt><dd><span class="cg-kbd-seq"><kbd class="cg-kbd">Ctrl</kbd><kbd class="cg-kbd">K</kbd></span></dd></div><div class="cg-shortcuts-list__row"><dt>Show keyboard shortcuts</dt><dd><span class="cg-kbd-seq"><kbd class="cg-kbd">?</kbd></span></dd></div></dl></section></div><div class="cg-shortcuts-dialog__footer">Shortcuts ignore text inputs and never override browser or OS keys.</div></div>'),
  },
  {
    id: 'a11y-polish', title: 'Accessibility focus & skip-link polish', stylesheet: 'a11y-polish.css', templates: [],
    render: () => raw('<div class="cg-a11y-focus-demo"><span>Inline prose link:</span> <a href="#a11y-polish">Underlined and focus-ringed (WCAG 1.4.1 / 2.4.7)</a></div>'),
  },
  {
    id: 'pager', title: 'Pager', stylesheet: 'pager.css', templates: [],
    render: () => raw('<nav class="cg-pager" aria-label="Pages"><p class="cg-pager__status">Showing 51–100 of 31,240</p><p class="cg-pager__links"><a href="#pager" rel="prev">Previous</a> <a href="#pager" rel="next">Next</a></p></nav>'),
  },
  {
    id: 'skeleton', title: 'Loading skeleton', stylesheet: 'skeleton.css', templates: [],
    render: () => raw('<div aria-hidden="true"><span class="cg-skeleton" style="width: 60%"></span><span class="cg-skeleton" style="width: 40%"></span></div>'),
  },
  {
    id: 'legend', title: 'Legend', stylesheet: 'legend.css', templates: [],
    render: () => raw(`<ul class="cg-legend"><li class="cg-legend__item"><span class="cg-legend__swatch" style="background:${SAMPLE.partyOne}"></span>Party one</li><li class="cg-legend__item"><span class="cg-legend__swatch" style="background:${SAMPLE.partyTwo}"></span>Party two</li><li class="cg-legend__item"><span class="cg-legend__swatch" style="background:${SAMPLE.other}"></span>Other</li></ul>`),
  },
  {
    id: 'legend-chips', title: 'Legend of party chips', stylesheet: 'legend.css', templates: ['partyChip'],
    render: () => html`<div class="cg-legend cg-legend--chips">${partyChip('Party one', SAMPLE.partyOne)}${partyChip('Party two', SAMPLE.partyTwo)}${partyChip('Independent', null)}</div>`,
  },
  {
    id: 'legend-map', title: 'Legend of a map key: no figure, a tie, outside a filter', stylesheet: 'legend.css', templates: [],
    render: () => raw(`<ul class="cg-legend" aria-label="Sample key"><li class="cg-legend__title" aria-hidden="true">Sample key</li><li class="cg-legend__item"><span class="cg-legend__swatch" style="--legend-colour:${SAMPLE.partyOne}" aria-hidden="true"></span>Party one</li><li class="cg-legend__item"><span class="cg-legend__swatch cg-legend__swatch--split" style="--legend-colour:${SAMPLE.partyOne};--legend-colour-2:${SAMPLE.partyTwo}" aria-hidden="true"></span>Tie: Party one, Party two</li><li class="cg-legend__item"><span class="cg-legend__swatch cg-legend__swatch--none" aria-hidden="true"></span>No figure (hatched)</li><li class="cg-legend__item"><span class="cg-legend__swatch cg-legend__swatch--empty" aria-hidden="true"></span>Outside the filter (outline only)</li></ul>`),
  },
  {
    id: 'chart', title: 'Chart frame', stylesheet: 'chart.css', templates: [],
    render: () => raw(`<figure class="cg-chart"><p class="cg-chart__takeaway">Party one rose from 18% to 52% across five periods, overtaking Party two.</p><ul class="cg-chart__legend"><li class="cg-chart__legend-item"><svg class="cg-chart__series-dash" viewBox="0 0 20 10" aria-hidden="true"><line x1="0" y1="5" x2="20" y2="5" stroke="${SAMPLE.partyOne}" stroke-width="2"/></svg>Party one</li><li class="cg-chart__legend-item"><svg class="cg-chart__series-dash" viewBox="0 0 20 10" aria-hidden="true"><line x1="0" y1="5" x2="20" y2="5" stroke="${SAMPLE.partyTwo}" stroke-width="2" stroke-dasharray="6 3"/></svg>Party two</li></ul><svg viewBox="0 0 240 80" role="img" aria-label="Sample trend"><line x1="0" y1="70" x2="240" y2="70" stroke="var(--chart-baseline)"/><line x1="0" y1="40" x2="240" y2="40" stroke="var(--chart-grid)"/><polyline fill="none" stroke="${SAMPLE.partyOne}" stroke-width="2" points="0,60 60,52 120,30 180,36 240,18"/><polyline fill="none" stroke="${SAMPLE.partyTwo}" stroke-width="2" stroke-dasharray="6 3" points="0,34 60,38 120,44 180,42 240,48"/></svg><figcaption>Share of the vote, sample data</figcaption><details class="cg-chart__table"><summary>View this chart’s data as a table</summary><table class="cg-table cg-table--compact"><thead><tr><th scope="col">Year</th><th scope="col" class="cg-num">Party one</th><th scope="col" class="cg-num">Party two</th></tr></thead><tbody><tr><th scope="row">2010</th><td class="cg-num">18%</td><td class="cg-num">40%</td></tr><tr><th scope="row">2022</th><td class="cg-num">52%</td><td class="cg-num">26%</td></tr></tbody></table></details></figure>`),
  },
  {
    id: 'outline', title: 'Hierarchical outline / tree', stylesheet: 'outline.css', templates: [],
    render: () => raw('<ul class="cg-outline" role="tree" aria-label="Sample administrative hierarchy"><li class="cg-outline__item" role="treeitem"><details class="cg-outline__node" open><summary class="cg-outline__summary"><span class="cg-outline__label">Ulster</span><span class="cg-outline__meta">9 counties</span></summary><ul class="cg-outline__list" role="group"><li class="cg-outline__item" role="treeitem"><details class="cg-outline__node" open><summary class="cg-outline__summary"><span class="cg-outline__label">County Antrim</span><span class="cg-outline__meta">1,719 townlands</span></summary><ul class="cg-outline__list" role="group"><li class="cg-outline__item" role="treeitem"><a class="cg-outline__leaf" href="#outline" aria-current="true"><span class="cg-outline__label">Belfast</span><span class="cg-outline__meta">LGD</span></a></li><li class="cg-outline__item" role="treeitem"><a class="cg-outline__leaf" href="#outline"><span class="cg-outline__label">Carrickfergus</span><span class="cg-outline__meta">Ward</span></a></li></ul></details></li></ul></details></li></ul>'),
  },
  {
    id: 'share-popover', title: 'Share / Cite popover and download badge', stylesheet: 'share-popover.css', templates: [],
    render: () => raw('<div class="cg-share-wrap"><button class="cg-button" type="button" aria-haspopup="menu" aria-expanded="true">Share / Cite</button><span class="cg-download-badge">CSV · 42 KB</span><div class="cg-popover cg-share-popover cg-share-popover--specimen" role="menu"><ul class="cg-menu"><li role="none"><button type="button" role="menuitem">Copy link</button></li><li role="none"><button type="button" role="menuitem">Copy citation</button></li><li role="none"><button type="button" role="menuitem">Print / Save PDF</button></li></ul><p class="cg-share-popover__status">Link copied</p></div></div>'),
  },
  {
    id: 'glossary', title: 'Plain-language glossary popover', stylesheet: 'glossary.css', templates: [],
    render: () => raw('<p>Elections in Northern Ireland use <button type="button" class="cg-glossary-term" data-glossary-term="stv" aria-haspopup="dialog" aria-expanded="false">STV</button> across multi-seat <button type="button" class="cg-glossary-term" data-glossary-term="dea" aria-haspopup="dialog" aria-expanded="false">DEAs</button>, and map layers stream via <button type="button" class="cg-glossary-term" data-glossary-term="pmtiles" aria-haspopup="dialog" aria-expanded="false">PMTiles</button>.</p><div class="cg-glossary-popover cg-glossary-popover--specimen" role="dialog" aria-label="Sample glossary definition"><div class="cg-glossary-popover__header"><div class="cg-glossary-popover__heading"><span class="cg-glossary-popover__category">Elections</span><h4 class="cg-glossary-popover__title">Droop quota</h4></div><button type="button" class="cg-glossary-popover__close" aria-label="Close definition">&times;</button></div><p class="cg-glossary-popover__body">The minimum votes needed to guarantee a seat under STV: floor(valid votes ÷ (seats + 1)) + 1.</p></div>'),
  },
  {
    id: 'map-ergonomics', title: 'Map ergonomics HUD & accessible toolbar', stylesheet: 'map-ergonomics.css', templates: [],
    render: () => raw('<div class="cg-map-ergo-specimen"><div class="cg-map-hud-pill map-ergo-toolbar" role="toolbar" aria-label="Sample map tools"><button type="button" class="map-ergo-btn" aria-pressed="false" aria-label="Enter full-screen map" title="Full-screen map (F)">F</button><button type="button" class="map-ergo-btn" aria-expanded="false" aria-label="Features in view" title="Features in view">≡</button></div><div class="cg-sheet-grabber"><button type="button" class="cg-sheet-grabber__btn" aria-expanded="false" aria-label="Expand feature sheet"><span class="cg-sheet-grabber__pill" aria-hidden="true"></span></button></div></div>'),
  },
  {
    // A list of more than 20 flows into up to three columns once its box is twice
    // --cg-columns-width wide; a table does the same through packages/ui/src/columns.mjs.
    id: 'columns', title: 'Long list in columns', stylesheet: 'columns.css', templates: [],
    render: () => raw(`<ol class="cg-columns-list" style="--cg-columns-width: 10rem" aria-label="Sample wards">${Array.from({ length: 30 }, (_, i) => `<li>Ward ${i + 1}</li>`).join('')}</ol>`),
  },
  ...recordSpecimens(),
];

/**
 * The record-page components (templates/components/record.js), one specimen a stylesheet, all
 * on one made-up record whose references one createRefs() numbers.
 */
function recordSpecimens() {
  const refs = createRefs();
  const printed = refs.cite({ label: 'A printed source, p. 12', note: 'table 3' });
  const register = refs.cite({ label: 'An online register', url: 'https://example.org/register', licence: 'OGL v3.0' });
  refs.cite({ label: 'Compiled in Civgraph\u2019s election records' }); // its own index: never numbered
  const box = () => infobox({
    title: 'Sample person',
    rows: [
      { label: 'Born', value: '1921', refs: [printed] },
      { label: 'Party', value: partyChip('Party one', SAMPLE.partyOne), refs: [register] },
      { label: 'Constituency', value: link('#infobox', 'Sample constituency') },
      { label: 'Left out because empty', value: '' },
    ],
  });
  return [
    {
      id: 'record', title: 'Record page: header, folded section, layout', stylesheet: 'record.css',
      templates: ['recordHeader', 'foldedList', 'recordSection', 'recordLayout', 'breadcrumbJsonLd'],
      render: () => html`${recordLayout({
        header: recordHeader({
          kicker: 'Person', title: 'Sample person', note: '3 contests', aliases: ['S. Person', 'Sample P. Person', 'S. P. Person', 'P. Person', 'Sam Person', 'S. Persson', 'Sample Persson', 'S. P. Persson'],
          ids: [{ label: 'Wikidata', value: 'Q0', href: 'https://example.org/Q0' }, { label: 'Civgraph', value: 'sample-person' }],
          actions: [{ href: '#record', label: 'Open on map', primary: true }, { href: '#record', label: 'Download JSON' }],
          badges: badges(['3 contests', { label: 'elected 2 times', tone: 'success' }]),
        }),
        infobox: box(),
        main: html`${recordSection({ id: 'sample-candidacies', title: 'Candidacies', count: 3, body: html`<p>The body of a section: a table, a list.</p>` })}${recordSection({ id: 'sample-folded', title: 'Folded section', count: 12, open: false, note: 'A note on the section.', body: html`<p>Shown when opened.</p>` })}`,
      })}<details class="cg-gallery__markup"><summary>Its breadcrumb as JSON-LD (breadcrumbJsonLd)</summary><pre><code>${JSON.stringify(breadcrumbJsonLd([{ href: '/browse/', label: 'Browse' }, { href: '/browse/persons/', label: 'People' }, { label: 'Sample person' }], 'https://example.org'), null, 2)}</code></pre></details>`,
    },
    {
      id: 'infobox', title: 'Infobox', stylesheet: 'infobox.css', templates: ['infobox'],
      render: box,
    },
    {
      id: 'record-statements', title: 'Statements', stylesheet: 'statements.css', templates: ['statements'],
      render: () => statements({
        limit: 2,
        groups: [
          { property: 'Member of', values: [{ value: partyChip('Party one', SAMPLE.partyOne), qualifiers: [{ label: 'From', value: '1998' }, { label: 'To', value: '2016' }], refs: [register], rank: 'preferred' }, { value: partyChip('Party two', SAMPLE.partyTwo), qualifiers: [{ label: 'From', value: '1982' }] }] },
          { property: 'Date of birth', values: [{ value: '1921', refs: [printed] }, { value: '1920', rank: 'deprecated', qualifiers: [{ label: 'Source', value: 'Sample source' }] }] },
          { property: 'Stood in', values: [{ value: link('#statements', 'Sample constituency') }] },
        ],
      }),
    },
    {
      id: 'reflist', title: 'References and reference marks', stylesheet: 'reflist.css', templates: ['createRefs', 'refMarks', 'refList'],
      render: () => html`<p>A sample fact${refMarks([printed, register])}</p>${refList(refs)}`,
    },
    {
      id: 'timeline', title: 'Timeline strip', stylesheet: 'timeline.css', templates: ['timeline'],
      render: () => timeline({
        label: 'Sample career',
        points: [
          { year: 1982, label: 'Lost', state: 'lost', href: '#timeline' },
          { year: 1987, label: 'Won', state: 'won', href: '#timeline' },
          { year: 1992, label: 'Held', state: 'held', href: '#timeline' },
          { year: 1997, label: 'Boundary change', state: 'event' },
          { year: 2001, label: 'Held', state: 'held', href: '#timeline' },
          { year: 2005, label: 'Lost', state: 'lost', href: '#timeline' },
        ],
      }),
    },
    {
      id: 'backlinks', title: 'What links here', stylesheet: 'backlinks.css', templates: ['backlinks'],
      render: () => backlinks({
        limit: 3,
        groups: [
          { label: 'Elections', total: 40, items: Array.from({ length: 5 }, (_, i) => ({ href: '#backlinks', label: `Sample election ${i + 1}`, detail: String(1973 + i * 4) })) },
          { label: 'People', items: [{ href: '#backlinks', label: 'Sample person' }] },
        ],
      }),
    },
    {
      id: 'prev-next', title: 'Previous and next', stylesheet: 'prev-next.css', templates: ['prevNext'],
      render: () => prevNext({ label: 'Sample elections', previous: { href: '#prev-next', label: 'Sample election 1973' }, next: { href: '#prev-next', label: 'Sample election 1977' } }),
    },
  ];
}

/**
 * A PRONI record, made up: the shape /_api/proni/node answers.
 * @type {import('../templates/proni/record-view.js').ProniNodeAnswer}
 */
const SAMPLE_PRONI_RECORD = {
  item: {
    ref: 'D0000/1/2', slug: 'd0000-1-2', fond: 'D0000', hasChildren: true, title: 'Sample estate papers: rentals and correspondence', level: 'Sub-fond', access: 'Open',
    dates: '1850-1890', description: 'A made-up record for the gallery: rentals, leases and letters of a sample estate.',
    digitalRecord: false, extractedDates: { display: '1850-1890', startYear: 1850, endYear: 1890, circa: true, estimated: false, bound: '', undated: false },
  },
  ancestors: [{ ref: 'D0000', slug: 'd0000', title: 'Sample family papers' }, { ref: 'D0000/1', slug: 'd0000-1', title: 'Estate papers' }],
  nav: { parent: 'D0000/1', first: 'D0000/1/1', last: 'D0000/1/4', prev: 'D0000/1/1', next: 'D0000/1/3', total: 4, position: 2 },
  children: [
    { ref: 'D0000/1/2/1', slug: 'd0000-1-2-1', title: 'Rental, 1850', level: 'File', dates: '1850', hasChildren: false },
    { ref: 'D0000/1/2/2', slug: 'd0000-1-2-2', title: 'Letters, 1851-1860', level: 'File', dates: '1851-1860', hasChildren: false },
  ],
  childCount: 2,
};

/**
 * The map app's stylesheets: the site's shared main.css (the map page inlines its first part and
 * loads the rest as /build/main.css: the same rules) and the app's own test2.css (bundled into
 * app.bundle.css on the page, served as itself at /app/src/test2.css).
 */
const MAP_SHEETS = ['assets/css/main.css', 'app/src/test2.css'];

/**
 * The map's lazy stylesheets (packages/map/src/lazy-stylesheet.mjs), which the page loads with the
 * view's code and the gallery as files beside test2.css: the election pane's, the trends chart's
 * and the Transfers view's.
 */
const MAP_ELECTION_SHEETS = ['assets/css/main.css', 'app/src/election-pane.css', 'app/src/test2.css'];
const MAP_TRENDS_SHEETS = [...MAP_ELECTION_SHEETS, 'app/src/election-trends.css'];
const MAP_TRANSFERS_SHEETS = [...MAP_ELECTION_SHEETS, 'app/src/stv-transfers.css'];
/** The statistic strip's (packages/map/app/statistic-strip.css), loaded with the strip's code. */
const MAP_STATISTIC_SHEETS = [...MAP_SHEETS, 'app/src/statistic-strip.css'];
/** The STV count viewer's own stylesheets (packages/map/stv-viewer/), which the map page links. */
const MAP_VIEWER_SHEETS = [...MAP_ELECTION_SHEETS, 'app/election-viewer-package/css/election-viewer.css', 'app/election-viewer-package/css/stages.css'];

/**
 * The frame's stand-ins for what surrounds a map component on its page (`frameStyle`, rules for the
 * frame's #specimen, the element the component sits in): the map, which the legend and the changes
 * list float over by its corners; a phone's screen height, which the election pane is clamped to a
 * share of on a phone (test2.css .test2-election-panel max-height: 42vh, which in a frame would read
 * the frame's own height); and the rules the timeline's track gets inside the map's timeline bar
 * (.pane--map > #timelineSlider .timeline-track and .timeline-range).
 */
const MAP_FRAME = {
  /** @param {number} height px */
  overMap: (height) => `#specimen { position: relative; height: ${height}px; }`,
  phoneScreen: '@media (max-width: 640px) { #specimen { min-height: 812px; } }',
  mapColumn: '#specimen { display: flex; flex-direction: column; }',
  timelineBar: '#specimen .timeline-track { position: relative; display: flex; flex-direction: column; justify-content: center; max-width: 440px; padding-bottom: 17px; } #specimen .timeline-range { width: 100%; max-width: none; }',
};

/** The trend chart as mountTrendChart (packages/map/src/election-trend-chart.mjs) lays it out, before any interaction. */
function mapTrendMarkup() {
  const model = buildTrendChartModel(TREND_POINTS_SAMPLE);
  const svg = renderTrendChartSvg(model, layoutTrendChart(model, { width: 560 }));
  return `<section class="test2-election-trends" aria-label="Sample party shares over time"><div class="test2-election-trends__chart"><div class="trend-chart">`
    + `<div class="test2-election-trends__legend" role="group" aria-label="Parties shown">${trendLegendHtml(model)}</div>`
    + `<div class="trend-chart__stage">${svg}</div></div></div></section>`;
}

/** The timeline's track: the slider and the ticks under it, as controls.js ensureTimelineChrome and renderTimelineTicks build it. */
function mapTimelineTicksMarkup() {
  const last = TIMELINE_ITEMS_SAMPLE.length - 1;
  return `<div class="timeline-track"><input type="range" class="timeline-range" min="0" max="${last}" value="${last}" aria-label="Timeline">`
    + `<div class="timeline-ticks" aria-hidden="true">${timelineTicksHtml(TIMELINE_ITEMS_SAMPLE, timelineSampleYear)}</div></div>`;
}

/** The statistic strip under the map, as statistic-strip.js makeStrip and update write it: one statistic, or two with the compare controls. */
function mapStatisticStripMarkup(/** @type {boolean} */ compared) {
  const items = statisticStripHtml(compared ? STATISTIC_STRIP_SAMPLE.pair : [STATISTIC_STRIP_SAMPLE.one]);
  return `<section id="statisticStrip" class="test2-party-strip test2-statistic-strip" aria-label="Map key and comparison"><div class="test2-statistic-strip__items">${items}</div>`
    + (compared ? `<div class="compare-controls" role="group" aria-label="Compare two maps">${compareControlsHtml(COMPARE_SAMPLE)}</div>` : '')
    + '</section>';
}

/** A statistic's key and notes, as strip-popup.js opens it over the map (here in place, not fixed to the window). */
function mapStatisticKeyMarkup() {
  const { one } = STATISTIC_STRIP_SAMPLE;
  return `<div class="test2-statistic-key" role="dialog" aria-label="${one.title}: key and notes" tabindex="0" style="position:relative">${statisticKeyHtml(one)}</div>`;
}

/** The list of boundary changes between two editions, as changes.js writes it into its panel over the map. */
function mapTimelineChangesMarkup() {
  return `<section class="timeline-changes-panel" aria-label="Boundary changes">${timelineChangesPanelHtml(TIMELINE_CHANGES_SAMPLE)}</section>`;
}

/**
 * The SVG transfers view as the browser half (packages/map/src/stv-transfers.mjs) mounts it, at rest:
 * stage 2 of the sample count in the wide shape, its last stage in the compact (phone) shape, and the
 * flow of the whole count.
 */
function mapTransfersMarkup() {
  const model = buildTransfersModel(TRANSFERS_SAMPLE);
  const name = TRANSFERS_SAMPLE.constituency;
  const wide = layoutTransfersBars(model, { width: 560, height: 260 });
  const compact = layoutTransfersBars(model, { width: 340, height: 300 });
  const last = model.stages.length - 1;
  const flow = layoutTransfersFlow(model, { width: 560, height: 260 });
  return `<section class="stv-transfers" aria-label="Sample transfers">${transfersShellHtml(model, { name, index: 1, stageHtml: renderTransfersBarsSvg(model, wide, transfersFrame(model, wide, 1)) })}</section>`
    + `<section class="stv-transfers" aria-label="Sample transfers, phone">${transfersShellHtml(model, { name, index: last, stageHtml: renderTransfersBarsSvg(model, compact, transfersFrame(model, compact, last)) })}</section>`
    + `<div class="stv-transfers__stage" tabindex="0" role="group" aria-label="Sample transfer flow">${renderTransfersFlowSvg(model, flow)}</div>`;
}

/**
 * The STV count viewer (packages/map/stv-viewer/stages2.js, the classic scripts): the markup the map
 * app puts the count in (election-renderer.mjs renderAnimationNotice), and what its module
 * (assets/ui/gallery/stv-viewer-specimen.js) hands the scripts: the Transfers specimen's count, the
 * selection the app passes animateStages, and the viewer colours (views/colours.mjs), which the app
 * hands them as globalThis.civgraphViewerColours.
 */
/** The Transfers sample's count, with each candidate's name split into Firstname and Surname as the count files give it to the classic viewer. */
const STV_VIEWER_PAYLOAD = {
  Constituency: {
    ...TRANSFERS_SAMPLE.payload.Constituency,
    countGroup: TRANSFERS_SAMPLE.payload.Constituency.countGroup.map((row) => {
      if (row.Candidate_Id === 'nontransferable') return row;
      const [first = '', ...rest] = row.candidateName.split(' ');
      return { ...row, Firstname: first, Surname: rest.join(' ') };
    }),
  },
};
const STV_VIEWER_SAMPLE = {
  payload: STV_VIEWER_PAYLOAD,
  colours: VIEWER_COLOURS,
  selection: { date: 'sample', electedBody: TRANSFERS_SAMPLE.bodySlug, constituency: TRANSFERS_SAMPLE.constituency },
};

function mapStvViewerMarkup() {
  const renderer = createElectionRenderer({ activeBundle: {}, currentResults: () => [], isLocalGovernmentElection: () => false, localBodyCount: () => 0 });
  return renderer.renderAnimationNotice({ hasCountDetail: true, animationPayload: STV_VIEWER_PAYLOAD, constituency: TRANSFERS_SAMPLE.constituency });
}

/**
 * The apps' own components (REFACTOR-PLAN.md G-4), each drawn in a frame of its own that loads the
 * shell's token, base and component sheets and its app's stylesheet, so the app's rules apply as on
 * its pages (dark rules on :root included), while its element rules (the Elections app styles every
 * h2) cannot restyle the gallery.
 * `render` is markup written here by the app's real code where that code is a package module (the
 * PRONI record view), or, for Browse, the markup its templates in site/browse/ write (markup only so
 * far: the gallery, a package, does not import served pages' code); `module` is a served module whose
 * drawSpecimen(id, root, sample) draws the specimen in the browser with the app's own functions (the
 * Elections charts). `frameClass` is the class of the element the specimen sits in, as on its page
 * (the Elections app's main column), `bodyAttributes` those of the app's own <body>, `frameStyle` rules
 * the frame adds for what stands around the component on its page (the map under the map legend); the frame loads
 * the sheets every page loads (tokens, base, site chrome, components) before the app's. gallery.js
 * draws both.
 *
 * The map app's components (legend, results tables, trend chart, timeline: REFACTOR-PLAN.md G-5) are
 * drawn here by its own pure renderers, packages/map/src/views/ (rf10-gallery, 13 Nov 2026), from the
 * sample data beside them (views/specimens.mjs), in the element the app puts them in.
 *
 * Held back: a constituency's count table (renderElectionSummaryFromViewModel with view 'counts').
 * In the gallery's phone-width frame it is wider than its .test2-election-table-wrap, which then
 * scrolls but cannot take focus (axe scrollable-region-focusable; the same holds in the app for a
 * count too wide for the pane, and the fix, a tab stop on the wrap, changes the app: requested in
 * LANDING rf10-gallery).
 *
 * The STV count viewer: the SVG transfers view (map-transfers, w29-transfers-svg) is drawn from
 * views/stv-transfers-*.mjs; the classic scripts of packages/map/stv-viewer/, which it replaces
 * behind a switch, build their drawing with DOM calls from page globals, so their specimen
 * (map-stv-viewer, w41-r7-stv) loads them into its frame by URL and plays the same sample count to
 * its last stage (assets/ui/gallery/stv-viewer-specimen.js). `sample` is the JSON a module is
 * handed when it is not the shared SAMPLE.
 */
export const APP_SPECIMENS = [
  {
    id: 'elections-seats', title: 'Elections: seat charts', app: 'elections', source: 'site/apps/elections/lib/charts.js', functions: ['parliamentArc', 'seatBar'],
    stylesheets: ['apps/elections/elections.css'], frameClass: 'el-main', module: 'apps/elections/gallery-specimens.js',
  },
  {
    id: 'elections-shares', title: 'Elections: vote bars', app: 'elections', source: 'site/apps/elections/lib/charts.js', functions: ['hbars'],
    stylesheets: ['apps/elections/elections.css'], frameClass: 'el-main', module: 'apps/elections/gallery-specimens.js',
  },
  {
    id: 'elections-count', title: 'Elections: an STV count (quota and transfers)', app: 'elections', source: 'site/apps/elections/lib/charts.js', functions: ['quotaBars', 'transferFlow'],
    stylesheets: ['apps/elections/elections.css'], frameClass: 'el-main', module: 'apps/elections/gallery-specimens.js',
  },
  {
    id: 'elections-trend', title: 'Elections: lines over time', app: 'elections', source: 'site/apps/elections/lib/charts.js', functions: ['trendLines'],
    stylesheets: ['apps/elections/elections.css'], frameClass: 'el-main', module: 'apps/elections/gallery-specimens.js',
  },
  {
    id: 'elections-seat-change', title: 'Elections: seat change', app: 'elections', source: 'site/apps/elections/lib/charts.js', functions: ['seatChangeBar'],
    stylesheets: ['apps/elections/elections.css'], frameClass: 'el-main', module: 'apps/elections/gallery-specimens.js',
  },
  {
    id: 'elections-chips', title: 'Elections: party chips', app: 'elections', source: 'site/apps/elections/lib/party.js', functions: ['partyChip'],
    stylesheets: ['apps/elections/elections.css'], frameClass: 'el-main', module: 'apps/elections/gallery-specimens.js',
  },
  {
    id: 'elections-chart-data', title: "Elections: a chart's data as a table, and a method note", app: 'elections', source: 'site/apps/elections/lib/chart-data.js', functions: ['chartData', 'methodNote'],
    stylesheets: ['apps/elections/elections.css'], frameClass: 'el-main', module: 'apps/elections/gallery-specimens.js',
  },
  {
    id: 'proni-record', title: 'PRONI Search: a record page', app: 'proni', source: 'packages/ui/src/templates/proni/record-view.js', functions: ['recordHtml', 'refWidget', 'pager', 'levelsNav'],
    stylesheets: ['apps/proni-search/app.css'], bodyAttributes: { 'data-app': 'proni' },
    render: () => `<div id="viewRecord">${recordHtml(SAMPLE_PRONI_RECORD, { fmt: siteNumber })}</div><p>On a search result card:</p>${refWidget('D0000/1/2', true)}`,
  },
  {
    id: 'qub-results', title: 'QUB Library Search: filters and result cards', app: 'qub', source: 'site/apps/qub-catalogue/views.js', functions: ['tagFilters', 'formatFilters', 'exportBarHtml', 'resultCard'],
    stylesheets: ['assets/ui/search-app.css', 'apps/qub-catalogue/app.css'], bodyAttributes: { 'data-app': 'qub' }, frameClass: 'qs-main', module: 'apps/qub-catalogue/gallery-specimens.js',
  },
  {
    id: 'qub-record', title: 'QUB Library Search: a record page (sections, jump menu, pager)', app: 'qub', source: 'site/apps/qub-catalogue/views.js', functions: ['recordPage', 'recordSections'],
    stylesheets: ['assets/ui/search-app.css', 'apps/qub-catalogue/app.css'], bodyAttributes: { 'data-app': 'qub' }, frameClass: 'qs-main', module: 'apps/qub-catalogue/gallery-specimens.js',
  },
  {
    id: 'libraries-results', title: 'Irish University Libraries Search: filters (Held by) and result cards', app: 'libraries', source: 'site/apps/library-search/views.js', functions: ['libraryFilters', 'exportBarHtml', 'resultCard', 'heldByList'],
    stylesheets: ['assets/ui/search-app.css', 'apps/library-search/app.css'], bodyAttributes: { 'data-app': 'libraries' }, frameClass: 'qs-main', module: 'apps/library-search/gallery-specimens.js',
  },
  {
    id: 'libraries-record', title: 'Irish University Libraries Search: a record page (Held by, sections, pager)', app: 'libraries', source: 'site/apps/library-search/views.js', functions: ['recordPage', 'heldBySection'],
    stylesheets: ['assets/ui/search-app.css', 'apps/library-search/app.css'], bodyAttributes: { 'data-app': 'libraries' }, frameClass: 'qs-main', module: 'apps/library-search/gallery-specimens.js',
  },
  // The id stays browse-portal (its baselines' names); the totals row it also showed left with its
  // renderer (renderPortalStat, Browse phase 0, 28 Nov 2026, 3f0c89ba07) and was dropped (w42b-code).
  {
    id: 'browse-portal', title: 'Browse: list filters', app: 'browse', source: 'site/browse/filter-panel.js', functions: ['filterPanelHtml'],
    stylesheets: ['browse/browse.css'],
    render: () => '<section class="browse-controls" aria-label="Sample filters"><button type="button" class="browse-btn browse-controls__toggle" aria-expanded="true" aria-controls="sampleFilters">Filters (1 set)</button>'
      + '<div id="sampleFilters" class="browse-controls__fields" data-open><label class="browse-filter"><span>Body</span><select><option value="">All</option><option selected>Sample council (12)</option></select></label><label class="browse-filter"><span>Sort by</span><select><option>Newest first</option></select></label></div>'
      + '<p class="browse-controls__status"><span>12 of 40 records</span> <button type="button" class="browse-btn">Clear filters</button></p></section>',
  },
  {
    id: 'browse-table', title: 'Browse: compact record table', app: 'browse', source: 'site/browse/detail.js', functions: ['renderRegisterSourcePanel'],
    stylesheets: ['browse/browse.css'],
    render: () => '<div class="browse-table-wrap" tabindex="0" role="region" aria-label="Sample provenance records"><table class="browse-table browse-table--compact"><caption class="visually-hidden">Sample provenance records</caption>'
      + '<thead><tr><th scope="col">Date</th><th scope="col">Category</th><th scope="col">Source</th><th scope="col">Method</th><th scope="col">Confidence</th></tr></thead>'
      + '<tbody><tr><td>12 May 1920</td><td>Election</td><td><a href="#browse-table">A sample newspaper, p. 4</a></td><td>transcribed</td><td>high</td></tr><tr><td>1921</td><td>Register</td><td>A sample directory</td><td>transcribed</td><td>medium</td></tr></tbody></table></div>',
  },
  {
    id: 'map-party-strip', title: 'Map: the party strip above the timeline', app: 'map', source: 'packages/map/src/views/party-strip-view.mjs', functions: ['partyStripHtml'],
    stylesheets: MAP_SHEETS, frameClass: 'pane--map', frameStyle: MAP_FRAME.mapColumn,
    render: () => `<section id="electionPartyStrip" class="test2-party-strip" aria-label="Election key: parties">${partyStripHtml(PARTY_STRIP_SAMPLE)}</section>`,
  },
  {
    id: 'map-hover-card', title: 'Map: the hover card of a constituency', app: 'map', source: 'packages/map/src/views/election-hover-card.mjs', functions: ['constituencyCardModel', 'constituencyCardHtml', 'seatCardModel', 'seatCardHtml'],
    stylesheets: MAP_SHEETS, frameStyle: MAP_FRAME.overMap(320),
    render: () => `<div class="test2-hover-card" role="tooltip" style="position:relative">${constituencyCardHtml(HOVER_CARD_SAMPLE)}</div>`,
  },
  {
    id: 'map-results', title: 'Map: election results by party', app: 'map', source: 'packages/map/src/views/election-renderer.mjs', functions: ['renderElectionSummaryFromViewModel'],
    stylesheets: MAP_ELECTION_SHEETS, frameClass: 'election-pane__content', frameStyle: MAP_FRAME.phoneScreen,
    render: () => renderElectionSummaryFromViewModel(RESULTS_SAMPLE),
  },
  {
    id: 'map-trends', title: 'Map: party shares over time', app: 'map', source: 'packages/map/src/views/election-trend-chart.mjs', functions: ['buildTrendChartModel', 'layoutTrendChart', 'renderTrendChartSvg', 'trendLegendHtml'],
    stylesheets: MAP_TRENDS_SHEETS, frameClass: 'election-pane__content',
    render: mapTrendMarkup,
  },
  {
    id: 'map-transfers', title: 'Map: an STV count, stage by stage (transfers)', app: 'map', source: 'packages/map/src/views/stv-transfers-svg.mjs', functions: ['transfersShellHtml', 'renderTransfersBarsSvg', 'renderTransfersFlowSvg', 'layoutTransfersBars', 'layoutTransfersFlow'],
    stylesheets: MAP_TRANSFERS_SHEETS, frameClass: 'election-pane__content',
    render: mapTransfersMarkup,
  },
  {
    id: 'map-stv-viewer', title: 'Map: an STV count, animated (the count viewer, at its last stage)', app: 'map', source: 'packages/map/stv-viewer/stages2.js', functions: ['animateStages'],
    stylesheets: MAP_VIEWER_SHEETS, frameClass: 'election-pane__content', module: 'assets/ui/gallery/stv-viewer-specimen.js', sample: STV_VIEWER_SAMPLE,
    render: mapStvViewerMarkup,
  },
  {
    id: 'map-timeline', title: 'Map: the timeline\'s ticks and years', app: 'map', source: 'packages/map/src/views/timeline-view.mjs', functions: ['timelineTicksHtml'],
    stylesheets: MAP_SHEETS, frameStyle: MAP_FRAME.timelineBar,
    render: mapTimelineTicksMarkup,
  },
  {
    id: 'map-statistic-strip', title: 'Map: the statistic strip under the map (place, year and area; colours)', app: 'map', source: 'packages/map/src/views/statistic-strip.mjs', functions: ['statisticStripHtml', 'statisticChoicesHtml'],
    stylesheets: MAP_STATISTIC_SHEETS, frameClass: 'pane--map', frameStyle: MAP_FRAME.mapColumn,
    render: () => mapStatisticStripMarkup(false),
  },
  {
    id: 'map-statistic-compare', title: 'Map: two statistics compared (flip, fade and end)', app: 'map', source: 'packages/map/src/views/compare-controls.mjs', functions: ['compareControlsHtml', 'statisticStripHtml'],
    stylesheets: MAP_STATISTIC_SHEETS, frameClass: 'pane--map', frameStyle: MAP_FRAME.mapColumn,
    render: () => mapStatisticStripMarkup(true),
  },
  {
    id: 'map-statistic-key', title: 'Map: a statistic’s key and notes', app: 'map', source: 'packages/map/src/views/statistic-strip.mjs', functions: ['statisticKeyHtml'],
    stylesheets: MAP_STATISTIC_SHEETS, frameStyle: MAP_FRAME.overMap(320),
    render: mapStatisticKeyMarkup,
  },
  {
    id: 'map-timeline-changes', title: 'Map: boundary changes between editions', app: 'map', source: 'packages/map/src/views/timeline-view.mjs', functions: ['timelineChangesPanelHtml'],
    stylesheets: MAP_SHEETS, frameStyle: MAP_FRAME.overMap(460),
    render: mapTimelineChangesMarkup,
  },
];

/** @param {(typeof APP_SPECIMENS)[number]} s */
function appSpecimenSection(s) {
  const markup = s.render ? s.render() : '';
  const sheets = JSON.stringify(['assets/ui/tokens.css', 'assets/ui/tokens-legacy.css', 'assets/ui/base.css', 'assets/site/site-chrome.css', 'assets/ui/components.css', ...s.stylesheets].map((p) => `/${p}`));
  return html`<section class="cg-gallery__specimen" id="${s.id}" aria-labelledby="${s.id}-h">
<h3 id="${s.id}-h">${s.title}</h3>
<p class="cg-gallery__source"><code>${s.source}</code> · ${s.functions.map((f, i) => html`${i ? ', ' : ''}<code>${f}()</code>`)}${s.app === 'browse' ? ' · markup only so far' : ''}</p>
<div class="cg-gallery__example" data-gallery-island="${s.id}" data-stylesheets="${sheets}"${s.frameClass ? html` data-frame-class="${s.frameClass}"` : ''}${s.bodyAttributes ? html` data-body-attributes="${JSON.stringify(s.bodyAttributes)}"` : ''}${s.frameStyle ? html` data-frame-style="${s.frameStyle}"` : ''}${s.module ? html` data-module="/${s.module}" data-sample="${JSON.stringify(s.sample ?? SAMPLE)}"` : ''}>${markup ? html`<template>${raw(markup)}</template>` : ''}</div>
${markup ? code(markup) : ''}
</section>`;
}

function tokensSection() {
  return html`<section class="cg-gallery__section" id="tokens" aria-labelledby="tokens-h">
<h2 id="tokens-h">Tokens</h2>
<p>From <code>assets/ui/tokens.css</code>, read by this page as it loads, so the table is always the file. The swatch column shows each token in the current theme; switch the theme in the header to see the other.</p>
<div id="cg-gallery-tokens" class="cg-gallery__tokens" data-tokens-src="/assets/ui/tokens.css"><p class="cg-muted">Loading the tokens…</p></div>
<noscript><p>The token table needs JavaScript. The tokens themselves are in <code>assets/ui/tokens.css</code>.</p></noscript>
</section>`;
}

function typographySection() {
  return html`<section class="cg-gallery__section" id="type" aria-labelledby="type-h">
<h2 id="type-h">Type and base</h2>
<p class="cg-kicker">Kicker</p>
<h1 class="cg-gallery__h1">Heading one</h1><h2>Heading two</h2><h3>Heading three</h3><h4>Heading four</h4>
<p class="cg-lede">A lede paragraph introduces a record.</p>
<p>Body text with a <a href="#type">link</a>, <strong>strong</strong>, <em>emphasis</em> and <code>code</code>. <span class="cg-muted">Muted text.</span> Numbers align in <span class="cg-num">12,345</span>.</p>
</section>`;
}

/** @param {(typeof SPECIMENS)[number]} s */
function specimenSection(s) {
  const body = s.render();
  return html`<section class="cg-gallery__specimen" id="${s.id}" aria-labelledby="${s.id}-h">
<h3 id="${s.id}-h">${s.title}</h3>
<p class="cg-gallery__source">${s.stylesheet ? html`<code>assets/ui/components/${s.stylesheet}</code>` : ''}${s.templates.length ? html` · template${s.templates.length > 1 ? 's' : ''} ${s.templates.map((t, i) => html`${i ? ', ' : ''}<code>${t}()</code>`)}` : html` · markup only so far`}</p>
<div class="cg-gallery__example">${body}</div>
${code(toHtmlString(body))}
</section>`;
}

/** @param {{ version?: (path: string) => string | null }} [options] */
export function renderGallery({ version } = {}) {
  const body = html`<div class="cg-gallery">
<header class="cg-record-header">
<p class="cg-kicker">Design system</p>
<h1>Component gallery</h1>
<p class="cg-lede">Every token and component of the site, in isolation, drawn by the same templates and stylesheets as the pages. For people working on the site; not indexed.</p>
</header>
<nav class="cg-gallery__toc" aria-label="On this page"><ul><li><a href="#tokens">Tokens</a></li><li><a href="#type">Type and base</a></li><li><a href="#shell">Shell</a></li>${SPECIMENS.map((s) => html`<li><a href="#${s.id}">${s.title}</a></li>`)}</ul></nav>
${tokensSection()}
${typographySection()}
<section class="cg-gallery__section" id="shell" aria-labelledby="shell-h">
<h2 id="shell-h">Shell</h2>
<p>This page's own header (with the skip link, navigation, Support button and theme toggle), the Support dialog and the footer are <code>header()</code>, <code>supportModal()</code> and <code>footer()</code> from <code>packages/ui/src/templates/shell.js</code>, through <code>page()</code>, as on every page. <button class="cg-button" type="button" data-support-open>Open the Support dialog</button></p>
</section>
<section class="cg-gallery__section" id="components" aria-labelledby="components-h">
<h2 id="components-h">Components</h2>
${SPECIMENS.map(specimenSection)}
</section>
<section class="cg-gallery__section" id="apps" aria-labelledby="apps-h">
<h2 id="apps-h">App components</h2>
<p>The apps' own components, drawn by the apps' code with sample data, each in a frame with its app's stylesheet. The figures, references and names are made up.</p>
${APP_SPECIMENS.map(appSpecimenSection)}
</section>
</div>`;
  return page({
    title: 'Component gallery – Civgraph',
    description: 'The Civgraph design tokens and components, in isolation.',
    section: 'none',
    robots: ROBOTS,
    styles: ['assets/ui/gallery/gallery.css'],
    scripts: ['assets/ui/gallery/gallery.js'],
    body,
    version,
  });
}

export async function onRequestGet() {
  return new Response(toHtmlString(renderGallery()), {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'X-Robots-Tag': ROBOTS,
    },
  });
}
