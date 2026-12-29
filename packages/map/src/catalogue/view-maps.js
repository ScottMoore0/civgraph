/**
 * The Maps section: filters, then every series as one row whose editions are chips that add their
 * map in one click. A row opens in place for its editions as a dated list, each with its own tools,
 * and the facts, versions and parts of the one chosen; maps still to be added show on request, row
 * by row. Rendering only: the controller
 * (index.js) owns state and behaviour, and is passed in as `c`.
 */
import { askedLabel, isCard, panelOf, topicChipsHtml, topicsLeft } from './statistics.js';
import { icon, SHELF_ICON_IN, FLAT_SECTIONS, STATISTICS_ICONS, shelfLook } from './icons.js';
import { esc, plural, span, inkOn, longDate, mapDate, PEOPLE, SCOPE_SHORT, shortProvider, yearOf, orderShelfRows, otherRowsLast, whereChips } from './util.js';
import { unitWord } from './index.js';
import { sliderHtml } from './slider.js';
import { scopeIcon } from './scope-icons.js';
import { filteredLine, shelfTotals, sortProviders } from './filter-model.mjs';
import { PeopleSearch } from './search.js';
import { MAP_COLOURS } from '../views/colours.mjs';
import { rowCreditLine, shortRowCredit } from '../../../core/src/credits.mjs';
import { aboutFor, alternateDatesText, rowActionKind, rowCount, comparable, rowEditions, stripItems, neighbours, statisticName, topicCount } from './row-model.mjs';
import { placeGroupLine, placeKindName, placeThumbKind, safePinColour } from './place-model.mjs';
import { siteNumber } from '../../../core/src/format.js';
import { IMAGE_LICENCES } from '../../../core/src/licence-rights.mjs';
import { quotations } from '../../../ui/src/templates/components/index.js';
import { referenceFieldsHtml } from '../../../core/src/reference-fields.mjs';
import { rowFactsHtml } from '../../../core/src/row-facts.mjs';
import { setHidden } from '../state-helpers.mjs';

/** @typedef {import('./index.js').CatalogueNext} CatalogueNext */
/** @typedef {import('./index.js').VisibleShelf} VisibleShelf */
/** @typedef {import('./index.js').PlaceGroup} PlaceGroup */
/** @typedef {import('./catalogue-types.d.ts').CatalogueRow} CatalogueRow */
/** @typedef {import('./catalogue-types.d.ts').CatalogueRowMember} CatalogueRowMember */
/** @typedef {import('./catalogue-types.d.ts').CatalogueMapRec} CatalogueMapRec */
/** @typedef {import('./catalogue-types.d.ts').CatalogueShelf} CatalogueShelf */
/** @typedef {import('./catalogue-types.d.ts').CatalogueSubject} CatalogueSubject */
/** @typedef {import('./catalogue-types.d.ts').CatalogueAbout} CatalogueAbout */
/** @typedef {import('./catalogue-types.d.ts').CatalogueSearchRecord} CatalogueSearchRecord */
/** @typedef {import('./search.js').PersonRow} PersonRow */
/** @typedef {import('./catalogue-types.d.ts').CataloguePeopleDoc} CataloguePeopleDoc */
/** @typedef {import('./index.js').LngLat} LngLat */
/** @typedef {import('./filter-model.mjs').ProviderChoice} ProviderChoice */
/** @typedef {import('./filter-model.mjs').ProviderOrder} ProviderOrder */
/** The editions a search matched or a point is in (a row's hit). @typedef {{ members?: string[] } | null | undefined} RowHit */
const FALLBACK = MAP_COLOURS.catalogueFallback;
/** Every chip, dot and Add button in a row takes the row's (category's) colour: a map's own colour
 * no longer says anything, as maps take their colours on the map by load order, which the
 * loaded-layers panel shows (Phelim Birch, owner-approved 20 Nov 2026).
 * @param {CatalogueRow} s */
const rowColour = (s) => s.color || FALLBACK;

/**
 * The filter box (owner, 28 Nov 2026): Where (All, NI, ROI or All-island, each with its small map),
 * Provider (a button with its list beside it) and Years (the slider and the two year boxes beside
 * the label). Hidden until the filter button beside the tabs opens it (CatalogueNext.tabsHtml); it
 * then stays at the top of the pane, under the tabs. The section's count and the key to the chip
 * dots sit above the list (resultsHtml). "What's here?" and "On the map" are built but not shown.
 * @param {CatalogueNext} c
 */
export function toolbarHtml(c) {
  const f = c.filters;
  /** @param {'scope'} group @param {string} value @param {string} label @param {string} pic */
  const chip = (group, value, label, pic) => `<button type="button" class="cn-fchip cn-fchip--scope" data-cn-filter="${group}" data-value="${esc(value)}" aria-pressed="${String(f[group] === value)}">${scopeIcon(pic)}${esc(label)}</button>`;
  const { i, j } = c.yearRange('maps');
  return `<div class="cn-toolbar" id="cn-filterbox" data-cn-toolbar="maps" role="region" aria-label="Filters"${c.filtersOpen ? '' : ' hidden'}>
    <div class="cn-filters">
      <div class="cn-frow">
        <span class="cn-fgroup" role="group" aria-label="Where">${chip('scope', '', 'All', 'all')}${whereChips('scope', 'filter', chip)}</span>
      </div>
      ${providerFilterHtml(c.providerChoices(), c.providerOrder, c.providerListOpen)}
      ${sliderHtml('maps', c.mapBins, i, j, c.yearState('maps'))}
      <label class="cn-check" data-cn-undated-wrap${c.yearRange('maps').narrowed ? '' : ' hidden'}><input type="checkbox" id="cn-undated" data-cn-undated${c.filters.undated ? ' checked' : ''}> Include undated maps</label>
      ${withoutMapsHtml(c)}
    </div>
  </div>`;
}

/**
 * The switch that shows the section's categories with no maps, off by default (owner, 23 Dec 2026):
 * rows whose maps are all still to be added, with how many there are. A section with none has none
 * to show, so the switch is hidden there.
 * @param {CatalogueNext} c
 */
function withoutMapsHtml(c) {
  const n = c.withoutMapsCount();
  return `<label class="cn-check cn-check--empty" data-cn-without-maps-wrap${n ? '' : ' hidden'}><input type="checkbox" id="cn-without-maps" data-cn-without-maps${c.showWithoutMaps ? ' checked' : ''}> Show categories with no maps <span class="cn-count" data-cn-without-maps-count>${siteNumber(n)}</span></label>`;
}

/** The switch brought up to date in place. @param {ParentNode} bar @param {CatalogueNext} c */
export function updateWithoutMaps(bar, c) {
  const wrap = /** @type {HTMLElement | null} */ (bar.querySelector('[data-cn-without-maps-wrap]'));
  if (!wrap) return;
  const n = c.withoutMapsCount();
  setHidden(wrap, !n);
  const input = /** @type {HTMLInputElement | null} */ (wrap.querySelector('[data-cn-without-maps]'));
  if (input) input.checked = c.showWithoutMaps;
  const count = wrap.querySelector('[data-cn-without-maps-count]');
  if (count) count.textContent = siteNumber(n);
}

/** What the Provider button says: "All", or the chosen providers' short names.
 * @param {ProviderChoice[]} choices */
function providerSummary(choices) {
  const chosen = choices.filter((p) => p.chosen);
  if (!chosen.length) return 'All';
  return chosen.length <= 2 ? chosen.map((p) => p.short).join(', ') : `${chosen.length} chosen`;
}

/** The chip a provider of one jurisdiction carries, NI or ROI as the Where buttons name them, and its title. @type {Record<string, [string, string]>} */
const JURISDICTION_CHIP = {
  NI: [/** @type {string} */ (SCOPE_SHORT['Northern Ireland']), 'Northern Ireland'],
  IE: [/** @type {string} */ (SCOPE_SHORT['Republic of Ireland']), 'Republic of Ireland'],
};

/** One provider of the list: its box, its name (with its short name when that differs, and its
 * jurisdiction's chip), and how many rows credit it.
 * @param {ProviderChoice} p */
function providerItemHtml(p) {
  const juris = JURISDICTION_CHIP[p.jurisdiction];
  const chip = juris ? ` <span class="cn-prov__juris" title="${esc(juris[1])}">${esc(juris[0])}</span>` : '';
  const abbr = p.short !== p.listed && p.short !== p.full ? ` <span class="cn-muted">(${esc(p.short)})</span>` : '';
  return `<li><label class="cn-prov__item${p.count || p.chosen ? '' : ' cn-prov__item--none'}" title="${esc(p.full)}"><input type="checkbox" data-cn-provider="${esc(p.id)}"${p.chosen ? ' checked' : ''}><span class="cn-prov__name">${esc(p.listed)}${abbr}${chip}</span><span class="cn-count" data-cn-provider-count="${esc(p.id)}">${p.count}</span></label></li>`;
}

/** The list's order controls: by count or by name, and which way round.
 * @param {ProviderOrder} order */
function providerOrderHtml(order) {
  /** @param {ProviderOrder['by']} by @param {string} label @param {string} title */
  const key = (by, label, title) => `<button type="button" class="cn-seg" data-cn-act="provider-order" data-step="by-${by}" aria-pressed="${String(order.by === by)}" title="${title}">${label}</button>`;
  const words = order.by === 'count' ? (order.dir === 'desc' ? 'most maps first' : 'fewest maps first') : (order.dir === 'asc' ? 'A to Z' : 'Z to A');
  return `<div class="cn-prov__order" role="group" aria-label="Order of the providers">${key('count', 'Count', 'Order by how many series each provider has')}${key('name', 'A–Z', 'Order by name')}<button type="button" class="cn-seg cn-seg--dir" data-cn-act="provider-order" data-step="flip" data-dir="${order.dir}" aria-label="Reverse the order (now ${words})" title="Reverse the order (now ${words})">${icon('arrow-down', 'cn-icon cn-prov__dir')}</button></div>`;
}

/**
 * The Provider filter (Phelim Birch's notes, 19 Nov 2026; the owner's layout, 28 Nov 2026): a button
 * with the section's providers listed beside it, most credited first by default, each a checkbox
 * with how many rows credit it under the other filters, and a chip for a body of NI or ROI. Several
 * may be chosen; a row shows when it credits any of them. Combines with Where and Years.
 * @param {ProviderChoice[]} choices @param {ProviderOrder} order @param {boolean} open
 */
export function providerFilterHtml(choices, order, open) {
  if (!choices.length) return '';
  const chosen = choices.filter((p) => p.chosen).length;
  return `<div class="cn-frow cn-frow--prov"><div class="cn-fgroup cn-prov" data-cn-providers><span class="cn-label" id="cn-prov-label">Provider</span>
    <button type="button" class="cn-fchip cn-prov__summary" data-cn-act="providers" aria-expanded="${String(open)}" aria-controls="cn-prov-panel" aria-describedby="cn-prov-label"><span data-cn-provider-summary>${esc(providerSummary(choices))}</span>${icon('chevron-down', 'cn-icon cn-prov__chev')}</button>
    <div class="cn-prov__panel" id="cn-prov-panel" role="group" aria-labelledby="cn-prov-label"${open ? '' : ' hidden'}>
      ${providerOrderHtml(order)}
      <ul class="cn-prov__list" role="list" data-cn-provider-list>${sortProviders(choices, order).map(providerItemHtml).join('')}</ul>
      <button type="button" class="cn-link" data-cn-act="clear-providers"${chosen ? '' : ' hidden'}>Clear providers</button>
    </div></div></div>`;
}

/**
 * The Provider filter brought up to date in place (counts, ticks, summary), so an open list keeps
 * its place and focus while a box is ticked; its order changes only when asked (reorderProviders).
 * @param {ParentNode} bar @param {ProviderChoice[]} choices
 */
export function updateProviderFilter(bar, choices) {
  const box = bar.querySelector('[data-cn-providers]');
  if (!box) return;
  const summary = box.querySelector('[data-cn-provider-summary]');
  if (summary) summary.textContent = providerSummary(choices);
  for (const p of choices) {
    const count = box.querySelector(`[data-cn-provider-count="${CSS.escape(p.id)}"]`);
    if (count) count.textContent = String(p.count);
    const input = /** @type {HTMLInputElement | null} */ (box.querySelector(`[data-cn-provider="${CSS.escape(p.id)}"]`));
    if (input && input.checked !== p.chosen) input.checked = p.chosen;
    input?.closest('.cn-prov__item')?.classList.toggle('cn-prov__item--none', !p.count && !p.chosen);
  }
  const clear = /** @type {HTMLElement | null} */ (box.querySelector('[data-cn-act="clear-providers"]'));
  if (clear) setHidden(clear, !choices.some((p) => p.chosen));
}

/**
 * The Provider list redrawn in a new order, with its order controls; focus stays on the control used.
 * @param {ParentNode} bar @param {ProviderChoice[]} choices @param {ProviderOrder} order @param {string} [step] the control used
 */
export function reorderProviders(bar, choices, order, step) {
  const list = bar.querySelector('[data-cn-provider-list]');
  if (list) list.innerHTML = sortProviders(choices, order).map(providerItemHtml).join('');
  const controls = bar.querySelector('.cn-prov__order');
  if (!controls) return;
  controls.outerHTML = providerOrderHtml(order);
  if (step) /** @type {HTMLElement | null} */ (bar.querySelector(`.cn-prov__order [data-step="${step}"]`))?.focus();
}

/**
 * The line above the list: the section's series and maps, and, while filters are set, how many
 * they leave ("12 series, 40 maps currently filtered between 1900 and 1950"; owner, 28 Nov 2026).
 * @param {CatalogueNext} c @param {{ series: number, maps: number }} shown
 */
function countLine(c, shown) {
  const filtered = c.activeFilterCount('maps');
  if (c.query) {
    if (!shown.series) return '';
    const series = plural(shown.series, 'series', 'series');
    // A category with no maps is found whether or not the list shows them, and the line says so.
    const bare = c.visibleShelves().flatMap((x) => x.subjects.flatMap((y) => y.series)).filter((s) => c.withoutMaps(s)).length;
    const none = bare ? ` ${plural(bare, 'category', 'categories')} found with no maps yet.` : '';
    return `${filtered ? `${series} match “${esc(c.query)}” with these filters.` : `${series} match “${esc(c.query)}”.`}${none}`;
  }
  // Phelim Birch's lines: "(no.) series with (no.) total maps" for the map sections (owner approval,
  // 18 Dec 2026), and "(no.) series with (no.) total topics and (no.) total tables" for Statistics
  // (21 Dec 2026), whose tables are the source tables its statistics are made from.
  const statistics = c.section === 'statistics';
  const everything = filtered ? c.visibleShelves({ ignoreFilters: true }) : c.visibleShelves();
  const all = shelfTotals(everything);
  const topics = everything.flatMap((x) => x.subjects.flatMap((y) => y.series)).reduce((n, s) => n + topicCount(s), 0);
  const tables = c.data.subjects.reduce((n, sub) => n + (sub.tables || 0), 0);
  const base = `${siteNumber(all.series)} series with ${statistics ? `${siteNumber(topics)} total topics and ${siteNumber(tables)} total tables` : `${siteNumber(all.maps)} total maps`}`;
  if (!filtered) return base;
  const f = c.filters;
  const { from, to } = c.yearRange('maps');
  const scope = f.scope === 'Ireland' ? 'all-island maps' : SCOPE_SHORT[f.scope] || '';
  const providers = c.providerChoices().filter((p) => p.chosen).map((p) => p.short);
  // The maps in the chosen years only (a row with one edition in them shows all its editions).
  const left = from !== null || to !== null ? shelfTotals(c.visibleShelves(), (id) => c.editionInYears(id)) : shown;
  const topicsShown = c.visibleShelves().flatMap((x) => x.subjects.flatMap((y) => y.series)).reduce((n, s) => n + (isCard(s) ? topicsLeft(c, s) : rowEditions(s).filter((m) => c.editionInYears(m.id)).length), 0);
  return `${base}<br><span class="cn-summary__filtered" data-cn-filtered>${esc(filteredLine(statistics ? { series: left.series, topics: topicsShown } : left, { scope, providers, from, to }))}</span>`;
}

/** @param {CatalogueNext} c */
export function resultsHtml(c) {
  if (c.here) return hereHtml(c);
  const shelves = c.visibleShelves();
  // Maps counted as the section's tab counts them (tabCounts): every map a row can add, its council
  // maps included, so the line under the tabs and the tab itself give the same figure (QA
  // 2026-11-11, M3: "324 maps" here beside "Boundaries 343" on the tab), named for its section.
  const shown = shelfTotals(shelves);
  const total = shown.series;
  const summary = countLine(c, shown);
  let none = 'No maps match these filters.';
  if (c.query) none = c.activeFilterCount('maps') ? `No maps match “${esc(c.query)}” with these filters.` : `No maps match “${esc(c.query)}”.`;
  const empty = !total ? `<p class="cn-empty" role="status">${none}
    ${c.activeFilterCount('maps') ? ' <button type="button" class="cn-link" data-cn-act="clear-filters">Clear the filters</button>' : ''}${c.otherTabHint()}</p>` : '';
  // "Westminster 2019" on the Maps tab: the election comes first, as a way across to it.
  const elections = c.query && c.electionsFirst ? c.tabCounts()['elections'] : 0;
  const toElections = elections
    ? `<p class="cn-summary cn-summary--elections"><button type="button" class="cn-btn" data-cn-tab="elections">${icon('vote')}<span>${plural(elections, 'election')} match “${esc(c.query)}”</span></button></p>`
    : '';
  // The key to the chip dots sits beside the count (owner, 28 Nov 2026).
  const head = summary ? `<div class="cn-summary-row"><p class="cn-summary cn-summary--count" role="status">${summary}</p>${total && c.section !== 'statistics' ? keyHtml() : ''}</div>` : '';
  return `${toElections}<div data-cn-extras>${c.query ? extrasHtml(c) : ''}</div>
    ${head}
    ${c.query ? '' : sectionNotesHtml(c.section)}
    ${empty}
    ${shelves.map((x) => shelfHtml(c, x, shelves.length === 1)).join('')}`;
}

/**
 * Phelim Birch's three lines under each section's count, verbatim (Google Doc, Page descriptions >
 * Maps; owner approval, 18 Dec 2026): where the sources and licences are, and his two "Click here"
 * links, to the Submission and Report a mistake pages. The words differ by section as his do.
 * @param {string} section
 */
export function sectionNotesHtml(section) {
  const what = section === 'statistics' ? 'a table' : section === 'elections' ? 'election data' : 'a map';
  const noNeed = section === 'historic' ? ''
    : section === 'boundaries' || section === 'places' ? ' (you do not need to submit a corrected map)'
      : ' (you do not need to submit corrected data)';
  return `<div class="cn-notes">
    <p>Sources and licences for all of our maps can be found at their details pages <span class="cn-notes__icon" role="img" aria-label="Details">${icon('info')}</span></p>
    <p>Want to submit ${what}? <a href="/pages/submit">Click here</a></p>
    <p>Spotted a mistake? <a href="/pages/report">Click here</a> to report it${noNeed}</p>
  </div>`;
}

/** What the chip dots mean, beside the section's count (owner, 28 Nov 2026). */
function keyHtml() {
  return `<p class="cn-key"><span class="cn-key__item"><span class="cn-chip__dot cn-chip__dot--part" aria-hidden="true"></span>Incomplete</span><span class="cn-key__item"><span class="cn-chip__dot cn-chip__dot--todo" aria-hidden="true"></span>To be added</span></p>`;
}

// A shelf can go by another name inside one section: under Boundaries, "People & Places" holds
// the census and statistical areas. The Contents drawer uses the same name (shelfName), so its
// entry and the heading it scrolls to agree.
/** @type {Record<string, Record<string, string>>} */
const SHELF_NAME_IN = { boundaries: { 'people-and-places': 'Census & Statistical Areas' } };
/** @param {string} section @param {{ id: string, name: string }} sh */
export const shelfName = (section, sh) => SHELF_NAME_IN[section]?.[sh.id] || sh.name;
/** @param {CatalogueNext} c @param {VisibleShelf} shelf @param {boolean} [alone] */
function shelfHtml(c, { sh, subjects, count }, alone = false) {
  const [look, col] = shelfLook(sh.id) || ['map', FALLBACK];
  const ic = SHELF_ICON_IN[c.section]?.[sh.id] || look;
  if (FLAT_SECTIONS.has(c.section)) {
    return `<section class="cn-shelf cn-shelf--bare" id="cn-shelf-${esc(sh.id)}" data-cn-section="${esc(sh.id)}">${flatHtml(c, subjects, sh)}</section>`;
  }
  // A category of the Statistics section (Census, Other), with its icon (17 Dec 2026):
  // its series are listed under it, as Boundaries lists Counties (Phelim Birch, 21 Dec 2026).
  if (sh.category) {
    return `<section class="cn-shelf cn-shelf--bare" id="cn-shelf-${esc(sh.id)}" data-cn-section="${esc(sh.id)}" aria-labelledby="cn-shelf-h-${esc(sh.id)}"><h3 class="cn-category" id="cn-shelf-h-${esc(sh.id)}" tabindex="-1"><span class="cn-category__icon">${icon(ic)}</span><span>${esc(sh.name)}</span></h3>${flatHtml(c, subjects, sh)}</section>`;
  }
  // Shelves start closed (Phelim Birch's review, 2026-10-11); a search, or a section with one
  // shelf, opens them.
  const open = c.opened.has(sh.id) || Boolean(c.query) || alone;
  return `<section class="cn-shelf" id="cn-shelf-${esc(sh.id)}" data-cn-section="${esc(sh.id)}" style="--shelf:${col}" aria-labelledby="cn-shelf-h-${esc(sh.id)}">
    <h3 class="cn-shelf__head" id="cn-shelf-h-${esc(sh.id)}"><button type="button" class="cn-shelf__toggle" data-cn-shelf="${esc(sh.id)}" aria-expanded="${open}">
      <span class="cn-shelf__icon">${icon(ic)}</span><span class="cn-shelf__name">${esc(shelfName(c.section, sh))}</span><span class="cn-count">${plural(count, 'series', 'series')}</span>${icon('chevron-down', 'cn-icon cn-shelf__chev')}</button></h3>
    <div class="cn-shelf__body"${open ? '' : ' hidden'}>
      ${sh.flat ? flatHtml(c, subjects, sh) : subjects.map((x) => subjectHtml(c, x, subjects.length > 1)).join('')}
    </div>
  </section>`;
}

/** A small section lists its series straight, without the subheadings a large one needs. */
/** @param {CatalogueNext} c @param {VisibleShelf['subjects']} subjects @param {Partial<CatalogueShelf>} [sh] */
export function flatHtml(c, subjects, sh = {}) {
  // A shelf may bring some rows to the top or send some to the end, whichever subject they sit in.
  const rows = subjects.flatMap((x) => x.series);
  const ordered = c.query ? rows : orderShelfRows(rows, sh);
  return `<div class="cn-subject cn-subject--flat">
    <ul class="cn-list" role="list">${ordered.map((s) => seriesRowHtml(c, s)).join('')}</ul>
  </div>`;
}

/** @param {CatalogueNext} c @param {VisibleShelf['subjects'][number]} subject @param {boolean} [heading] */
function subjectHtml(c, { sub, series }, heading = true) {
  // A shelf showing one subject (Elections & Representation under Places & routes: only
  // "Current") needs no heading for it.
  return `<div class="cn-subject" id="cn-subject-${esc(sub.id)}" data-cn-subject="${esc(sub.id)}">
    ${heading ? `<h4 class="cn-subject__head">${esc(sub.name)} <span class="cn-count">${series.length}</span></h4>` : ''}
    <ul class="cn-list" role="list">${(c.query ? series : otherRowsLast(series)).map((s) => seriesRowHtml(c, s)).join('')}</ul>
  </div>`;
}

/**
 * A row's picture: a series of statistics has its subject's icon (Phelim Birch, Dec 2026; owner, 23
 * Dec 2026), any other row its small map.
 * @param {CatalogueNext} c @param {CatalogueRow} s
 */
function rowPictureHtml(c, s) {
  const own = STATISTICS_ICONS[s.id];
  if (own) return `<span class="cn-thumb-none cn-thumb-none--subject" aria-hidden="true">${icon(own)}</span>`;
  return s.thumb ? c.thumb(s.thumb) : `<span class="cn-thumb-none" aria-hidden="true">${icon('map')}</span>`;
}

/**
 * One series. `hit` (optional) marks editions that matched a search or cover a point.
 * @param {CatalogueNext} c
 * @param {CatalogueRow} s
 * @param {RowHit} [hit]
 */
export function seriesRowHtml(c, s, hit = c.hitFor(s)) {
  const editions = rowEditions(s);
  const todo = s.todo || [];
  const local = s.local || [];
  const drawable = s.members.length > 0;
  // One map (its other versions, such as Townlands' 1844 Valuation, wait in the opened row):
  // the row acts on that map; a row of several acts on itself (row-model.mjs).
  /** @type {import('./row-model.mjs').RowActionKind} */
  const actsOn = rowActionKind(s);
  const single = actsOn === 'map';
  const open = drawable && c.expanded.has(s.id);
  // A row with no scope finds no short name.
  const meta = [(s.scopes || [String(s.scope || '')]).map((x) => SCOPE_SHORT[x] || x).join(', '), span(s.years, s.present)].filter(Boolean).map((t) => `<span>${esc(t)}</span>`);
  // Dated editions of one map count "32 Counties · 6 editions" from the latest complete edition.
  const counted = isCard(s) ? null : rowCount(s, (id) => c.rec(id));
  const tally = [
    counted ? [counted.features ? `${siteNumber(counted.features)} ${unitWord(counted.unit, counted.features)}` : '', plural(counted.editions, 'edition')].filter(Boolean).join(' · ') : '',
    isCard(s) ? plural(s.topics.length, 'topic') : !counted && editions.length > 1 ? plural(editions.length, s.arrangement === 'editions' ? 'edition' : 'map') : '',
    local.length ? plural(local.length, 'council map') : '',
  ].filter(Boolean);
  if (c.withoutMaps(s)) meta.push('<span class="cn-badge cn-badge--todo">To be added</span>');
  else if (s.status?.incomplete) meta.push('<span class="cn-badge cn-badge--warn">Incomplete</span>');
  // Collapsed, the row names its makers and the people its maps were derived from, in a line or
  // two; opened, it gives the full credit, derived-from lines and all, as its citation does
  // (credits.mjs compactRowCreditLine; owner's report, 28 Nov 2026). A row with a curator's short
  // credit shows that while collapsed (credits.mjs shortRowCredit; owner, 21 Dec 2026). A row of one
  // map has its map's credit either way, names alone (credits.mjs mapCreditNames; owner, 26 Dec 2026).
  const first = /** @type {import("./catalogue-types.js").CatalogueRowMember} */ (s.members[0]);
  const fullWho = single ? c.mapSummary(first.id, { date: false, short: true }) : rowCreditLine(s, { name: shortProvider });
  const who = open || single ? fullWho : shortRowCredit(s, { name: shortProvider, people: PEOPLE });
  const second = [who, ...tally].filter(Boolean);
  // A shortened or long line, clamped to two lines while the row is closed, keeps its full text
  // for hovering; a row of one map has its summary on the title already.
  const full = [fullWho, ...tally].filter(Boolean).join(' · ');
  const hover = !open && !single && (who !== fullWho || full.length > 80) ? ` title="${esc(full)}"` : '';
  // The line wraps word by word (Phelim Birch, 20 Nov 2026); a no-break space keeps each dot on
  // the line of the fact before it.
  const credit = second.length ? `<span class="cn-row__credit"${hover}>${second.map((t, k) => `<span class="cn-row__item">${esc(t)}${k < second.length - 1 ? '<span class="cn-row__dot" aria-hidden="true">&nbsp;·</span>' : ''}</span>`).join(' ')}</span>` : '';
  // A series of statistics says which statistic a search found in it.
  const asked = isCard(s) ? askedLabel(c, s) : '';
  const text = `<span class="cn-row__text"><span class="cn-row__name">${esc(s.name)}</span><span class="cn-row__facts"><span class="cn-row__meta">${meta.join('<span class="cn-row__dot" aria-hidden="true">·</span>')}</span>${credit}</span>${asked ? `<span class="cn-row__asked">${esc(asked)}</span>` : ''}</span>`;
  // A series with nothing to draw yet is a heading and its list of maps to come: nothing to open.
  const tip = single ? c.mapSummary(/** @type {import("./catalogue-types.js").CatalogueRowMember} */ (s.members[0]).id) : '';
  const title = drawable
    ? `<button type="button" class="cn-row__title" data-cn-expand="${esc(s.id)}" aria-expanded="${open}" aria-controls="cn-panel-${esc(s.id)}"${tip ? ` title="${esc(tip)}"` : ''}>${text}${icon('chevron-down', 'cn-icon cn-row__chev')}</button>`
    : `<div class="cn-row__title cn-row__title--static">${text}</div>`;
  const localHits = localHitsOf(c, s, hit);
  // A row of several maps lists them as one strip of chips, each with its Zoom and Download, whether
  // the row is open or closed; the opened row adds the chosen map's details under it (panelHtml).
  // Phelim Birch chose this of the two formats (25 Nov 2026), in place of the dated list the opened
  // row had from 20 Nov. The maps to be added and a search's council maps are on it too.
  const chips = !single || todo.length || localHits.length;
  const ends = actsOn === 'row' ? rowActionsHtml(c, s) : single ? mapActionsHtml(c, s, /** @type {import("./catalogue-types.js").CatalogueRowMember} */ (s.members[0])) : '';
  return `<li class="cn-row${open ? ' cn-row--open' : ''}${drawable ? '' : ' cn-row--todo'}" id="cn-row-${esc(s.id)}" data-cn-series="${esc(s.id)}" style="--c:${s.color || FALLBACK}">
    <span class="cn-row__stripe" aria-hidden="true"></span>
    <span class="cn-row__thumb">${rowPictureHtml(c, s)}</span>
    ${title}
    ${ends ? `<span class="cn-row__end" role="group" aria-label="${esc(s.name)}: actions">${ends}</span>` : ''}
    ${chips ? `<div class="cn-chips" role="group" aria-label="${esc(s.name)}: ${isCard(s) ? 'topics' : s.arrangement === 'editions' ? 'editions' : 'maps'}">${chipsHtml(c, s, single ? [] : editions, hit)}</div>` : ''}
    ${open ? `<div class="cn-panel" id="cn-panel-${esc(s.id)}" data-cn-panel="${esc(s.id)}">${panelHtml(c, s)}</div>` : ''}
  </li>`;
}

/**
 * A row of several maps acts on itself: a link to the row, its citation, and Compare (two of its
 * editions, chosen from a menu) when it has two to compare.
 * @param {CatalogueNext} c @param {CatalogueRow} s
 */
function rowActionsHtml(c, s) {
  // Two statistics are compared from the one shown (its More menu).
  const pair = !isCard(s) && comparable(s, (id) => c.rec(id)).length >= 2;
  return `<button type="button" class="cn-iconbtn" data-cn-act="row-link" data-series="${esc(s.id)}" aria-label="Copy a link to ${esc(s.name)}" title="Copy link">${icon('link')}</button>
      <button type="button" class="cn-iconbtn" data-cn-act="row-cite" data-series="${esc(s.id)}" aria-label="Cite ${esc(s.name)}" title="Cite">${icon('quote')}</button>
      ${pair ? `<button type="button" class="cn-iconbtn" data-cn-act="row-compare" data-series="${esc(s.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="Compare two editions of ${esc(s.name)}" title="Compare two editions">${icon('columns')}</button>` : ''}`;
}

/**
 * A row of one map acts on that map: Add, then Zoom, Download and Details.
 * @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueRowMember} m
 */
function mapActionsHtml(c, s, m) {
  if (c.rec(m.id).status === 'placeholder') return '';
  return `${addButtonHtml(s, m)}${mapToolsHtml(c, m.id, s.name)}`;
}

/**
 * A map's own tools, each where it applies: Zoom (it has an extent), Download (it has files) and
 * Details (it has a page). Every map, version and part in a row has them beside its chip, except
 * that a part has no Details: parts have no pages of their own (Phelim Birch's review,
 * owner-approved 20 Nov 2026; data-service.js detailPageId opens the map's page for one).
 * @param {CatalogueNext} c @param {string} id @param {string} label @param {{ small?: boolean, details?: boolean, zoom?: boolean }} [options]
 */
export function mapToolsHtml(c, id, label, { small = false, details = true, zoom = true } = {}) {
  const cls = `cn-iconbtn${small ? ' cn-iconbtn--sm' : ''}`;
  // A statistic always has both; its record may not be fetched yet (data-service.js ensureStatistics).
  const statistic = c.rec(id).kind === 'statistic';
  return `${zoom && c.boundsOf(id) ? `<button type="button" class="${cls}" data-cn-act="zoom" data-map="${esc(id)}" aria-label="Zoom to ${esc(label)}" title="Zoom to">${icon('maximize')}</button>` : ''}${statistic || c.downloadsFor(id).length ? `<button type="button" class="${cls}" data-cn-act="downloads" data-map="${esc(id)}" aria-haspopup="menu" aria-expanded="false" aria-label="Download ${esc(label)}" title="Download">${icon('download')}</button>` : ''}${details && (statistic || c.full(id)) ? `<button type="button" class="${cls}" data-cn-act="details" data-map="${esc(id)}" aria-label="Details of ${esc(label)}" title="Details">${icon('info')}</button>` : ''}`;
}

/** @param {CatalogueRow} s @param {CatalogueRowMember} m @param {string} [name] */
function addButtonHtml(s, m, name = s.members.length > 1 ? `${s.name}, ${m.label}` : s.name) {
  const col = rowColour(s);
  return `<button type="button" class="cn-add" data-cn-toggle="${esc(m.id)}" data-series="${esc(s.id)}" aria-pressed="false" aria-label="${esc(name)}: on the map" style="--c:${col};--on:${inkOn(col)}">${icon('plus', 'cn-icon cn-when-off')}${icon('check', 'cn-icon cn-when-on')}<span class="cn-when-off">Add</span><span class="cn-when-on">On map</span></button>`;
}

/** A series' council maps that a search or "What's here?" found: they show on the row; the rest
 * wait in the opened row.
 * @param {CatalogueNext} c @param {CatalogueRow} s @param {RowHit} hit */
function localHitsOf(c, s, hit) {
  const hits = new Set(hit?.members || []);
  return (c.query || c.here) ? (s.local || []).filter((m) => hits.has(m.id)) : [];
}

/**
 * The row's strip in its order (row-model.mjs stripItems): the editions, those in the chosen years
 * first, the maps still to be added when asked for, a search's matches first.
 * @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueRowMember[]} editions @param {RowHit} hit
 */
function stripOf(c, s, editions, hit) {
  return stripItems(editions, s.todo || [], {
    inYears: c.yearRange('maps').narrowed ? (id) => c.editionInYears(id) : null,
    hits: new Set(hit?.members || []),
    showTodo: c.showTodo.has(s.id),
    dateOf: s.arrangement === 'editions' ? (id) => c.rec(id).date : null,
  });
}

/**
 * The editions as chips, each with its own Zoom and Download to its right, as a map's parts have in
 * its details (Phelim Birch, 25 Nov 2026); Details are opened from the row. The maps still to be
 * added join them, in date order, when asked for. With years chosen, the maps in those years come
 * first (Counties before 1930: 1927, 1922, 1915).
 * @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueRowMember[]} editions @param {RowHit} hit */
function chipsHtml(c, s, editions, hit) {
  const hits = new Set(hit?.members || []);
  const todo = s.todo || [];
  const showTodo = c.showTodo.has(s.id);
  // The chips a search matched come first. Every chip is drawn; the controller then keeps the
  // row to one line by measuring it (fitChips), hiding the chips that would wrap behind
  // "+N more", which turns into "Hide" once the full set is showing.
  const items = isCard(s) ? [] : stripOf(c, s, editions, hit);
  const expandedChips = c.moreChips.has(s.id);
  const dimByPeriod = Boolean(c.searchPeriod && hits.size);
  /** @param {CatalogueRowMember} m */
  const chip = (m) => {
    const html = chipHtml(c, s, m, { hit: hits.has(m.id) && (c.query || c.here), out: !c.editionInYears(m.id) || (dimByPeriod && !hits.has(m.id)) });
    return c.rec(m.id).status === 'placeholder' ? html : itemHtml(c, html, m.id, `${s.name}, ${m.label}`, { part: true });
  };
  return (isCard(s) ? topicChipsHtml(c, s) : '') + items.map(({ m, todo: isTodo }) => (isTodo ? todoChipHtml(c, m) : chip(m))).join('')
    + localHitsOf(c, s, hit).map(chip).join('')
    // With the maps to be added showing, every chip shows: nothing to fold away.
    + (showTodo ? ''
      : expandedChips
        ? `<button type="button" class="cn-chip cn-chip--more" data-cn-fewer="${esc(s.id)}" aria-expanded="true" aria-label="Hide the extra maps of ${esc(s.name)}">Hide</button>`
        : `<button type="button" class="cn-chip cn-chip--more" data-cn-more="${esc(s.id)}" aria-expanded="false" hidden>+0 more</button>`)
    // "Show N to be added" always sits to the right of "+N more" (Phelim Birch, 25 Nov 2026).
    + (todo.length ? `<button type="button" class="cn-chip cn-chip--todo-toggle" data-cn-todo="${esc(s.id)}" aria-pressed="${showTodo}">${icon(showTodo ? 'x' : 'plus')}${showTodo ? 'Hide' : 'Show'} ${todo.length} to be added</button>` : '');
}

/** @param {CatalogueNext} c @param {CatalogueRowMember} m */
function todoChipHtml(c, m) {
  const tip = c.mapSummary(m.id);
  return `<span class="cn-chip cn-chip--todo" title="${esc(tip ? `${tip}: to be added` : 'To be added')}, not yet on the map"><span class="cn-chip__dot" aria-hidden="true"></span><span class="cn-chip__label">${esc(m.label)}</span></span>`;
}

/**
 * @param {CatalogueNext} c
 * @param {CatalogueRow} s
 * @param {CatalogueRowMember} m
 * @param {{ hit?: unknown, out?: boolean, label?: string, versions?: boolean }} [options]  hit: whatever marks the
 *   chip a match, tested for truth; versions: false drops the "+N" that says the map has other
 *   versions, inside the opened row, where they are listed (Phelim Birch's review, 20 Nov 2026)
 */
export function chipHtml(c, s, m, { hit = false, out = false, label = m.label, versions: countVersions = true } = {}) {
  const r = c.rec(m.id);
  const col = rowColour(s);
  const versions = countVersions ? s.members.filter((x) => x.of === m.id).length : 0;
  // A map's note is on its Details page, not in the hover text (Phelim Birch, 27 Nov 2026).
  const tip = [c.mapSummary(m.id), r.status === 'incomplete' ? 'incomplete' : ''].filter(Boolean).join(' · ');
  if (r.status === 'placeholder') {
    return `<span class="cn-chip cn-chip--todo" title="${esc(tip)}: to be added, not yet on the map"><span class="cn-chip__dot" aria-hidden="true"></span><span class="cn-chip__label">${esc(label)}</span></span>`;
  }
  return `<button type="button" class="cn-chip${hit ? ' cn-chip--hit' : ''}${out ? ' cn-chip--out' : ''}${r.status === 'incomplete' ? ' cn-chip--part' : ''}" data-cn-toggle="${esc(m.id)}" data-series="${esc(s.id)}" aria-pressed="false" aria-label="${esc(`${s.name}, ${label}`)}" title="${esc(tip)}" style="--c:${col};--on:${inkOn(col)}"><span class="cn-chip__dot" aria-hidden="true"></span>${icon('check', 'cn-icon cn-chip__check')}<span class="cn-chip__label">${esc(label)}</span>${versions ? `<span class="cn-chip__more" aria-hidden="true">+${versions}</span>` : ''}</button>`;
}

/**
 * What a row or an election is (data/catalogue/descriptions.json): its paragraphs, a quotation and a
 * short table where it has them (data/catalogue/row-facts.json), then its links,
 * then who wrote it ("Description: Phelim Birch"). The source lists under a row's heading are shown
 * where `sources` is asked for: on a map's Details page, not in the opened row. A grouped entry's
 * elections are shown one after another, each under its label.
 * @param {CatalogueAbout | undefined} about
 * @param {{ heading?: string, sources?: boolean }} [options]
 * @returns {string}
 */
export function aboutHtml(about, { heading = '', sources = false } = {}) {
  if (about?.members?.length) {
    const { members, ...own } = about;
    return `<div>${aboutHtml(own, { heading, sources })}${members.map((m) => aboutHtml(m, { heading: m.label, sources })).join('')}</div>`;
  }
  const title = heading ? `<span class="cn-label">${esc(heading)}</span>` : '';
  const why = about?.context;
  const context = why?.text?.length || why?.quotations?.length ? `<span class="cn-label">Context</span>${(why.text || []).map((p) => `<p>${esc(p)}</p>`).join('')}${why.by ? `<p class="cn-about__by">Context: ${esc(why.by)}</p>` : ''}${quotations(why.quotations)}` : '';
  const facts = about ? rowFactsHtml(about, esc) : '';
  if (!about?.text?.length && !(about && facts)) return context && `<div class="cn-about">${title}${context}</div>`;
  const links = (about.links || []).map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`);
  const by = about.by || about.credit ? `<p class="cn-about__by">${esc(about.by ? `Description: ${about.by}` : about.credit)}</p>` : '';
  return `<div class="cn-about">${title}${(about.text || []).map((p) => `<p>${wordsHtml(p, about.refs)}</p>`).join('')}${facts}${links.length ? `<p class="cn-about__links">${links.join('<span aria-hidden="true"> · </span>')}</p>` : ''}${sources ? sourcesHtml(about.sources) : ''}${by}${context}</div>`;
}

/**
 * A description's words as written: plain text, or text with its links (each opening in a new tab).
 * Words that name another row of the catalogue (`refs`) link to that row (Phelim Birch, 19-27 Nov
 * 2026): data-cn-goto opens it in the pane, and from a Details page (map-details.js).
 * @param {import('./catalogue-types.d.ts').CatalogueWords} words
 * @param {import('./catalogue-types.d.ts').CatalogueRef[]} [refs]
 */
export function wordsHtml(words, refs = []) {
  const plainHtml = (/** @type {string} */ text) => {
    const ref = refs.find((r) => text.includes(r.text));
    if (!ref) return esc(text);
    const at = text.indexOf(ref.text);
    const link = `<a href="#cat=series/${esc([ref.row, ref.map].filter(Boolean).join('/'))}" data-cn-goto="${esc(ref.row)}"${ref.map ? ` data-map="${esc(ref.map)}"` : ''}>${esc(ref.text)}</a>`;
    return `${esc(text.slice(0, at))}${link}${esc(text.slice(at + ref.text.length))}`;
  };
  if (typeof words === 'string') return plainHtml(words);
  return words.map((s) => (s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.text)}</a>` : plainHtml(s.text))).join('');
}

/**
 * Numbered source lists (Phelim Birch's "Sources:" and "Sources (Ungeneralised):"), each source
 * with the number he gave it. A source that is another Civgraph map opens that map's Details page
 * (data-detail-map, wired by map-details.js).
 * @param {import('./catalogue-types.d.ts').CatalogueSourceGroup[] | undefined} groups
 */
export function sourcesHtml(groups) {
  if (!groups?.length) return '';
  return groups.map((g) => `<div class="cn-about__sources"><span class="cn-about__sources-title">${esc(g.label ? `Sources (${g.label})` : 'Sources')}</span>${sourceListHtml(g)}</div>`).join('');
}

/** One numbered list. @param {import('./catalogue-types.d.ts').CatalogueSourceGroup} g */
function sourceListHtml(g) {
  return `<ol class="cn-about__list">${g.items.map((it) => {
    const words = it.map && typeof it.text === 'string'
      ? `<a href="#detail=${encodeURIComponent(it.map)}" data-detail-map="${esc(it.map)}">${esc(it.text)}</a>`
      : wordsHtml(it.text);
    return `<li value="${esc(it.n)}"><span class="cn-about__num">[${esc(it.n)}]</span> ${words}</li>`;
  }).join('')}</ol>`;
}

/** A note's words with the Creative Commons licence they name linked to its text, as those licences ask. @param {string} html escaped */
const licenceLinked = (html) => html.replace(/\bCC BY(-SA)? 4\.0\b/g, (name, sa) => `<a href="${IMAGE_LICENCES[sa ? 'CC-BY-SA' : 'CC-BY-4.0'].url}" target="_blank" rel="noopener">${name}</a>`);

/**
 * Our own references, each with its note and the day it was read, numbered on from the sources before them.
 * @param {import('./catalogue-types.d.ts').CatalogueReference[]} refs @param {number} [before] the last number before them
 */
function referencesHtml(refs, before = 0) {
  return refs.map((ref, i) => {
    const label = esc(ref.label || ref.url);
    const link = ref.url ? `<a href="${esc(ref.url)}" target="_blank" rel="noopener">${label}</a>` : label;
    const note = ref.note ? ` <span class="catalogue-detail__ref-note">${licenceLinked(esc(ref.note))}</span>` : '';
    const accessed = ref.accessed ? ` <span class="catalogue-detail__ref-accessed">Accessed ${esc(ref.accessed)}</span>` : '';
    return `<div class="catalogue-detail__ref"><span class="catalogue-detail__ref-num">[${before + i + 1}]</span> ${link}${note}${referenceFieldsHtml(ref.fields, esc)}${accessed}</div>`;
  }).join('');
}

/**
 * A map's one list of sources on its Details page (owner, 26 Dec 2026): Phelim Birch's in their order,
 * word for word, then ours that do not repeat one of them, numbered on; a map with none of theirs has
 * ours alone, less the files in its Download menu. Last, what it was derived from, word for word
 * (credits.mjs derivedFromSources): its credit is names alone. '' when it has none.
 * @param {import('./catalogue-types.d.ts').CatalogueMapAbout | undefined} about
 * @param {import('./catalogue-types.d.ts').CatalogueReference[]} references the map's own references
 * @param {import('./catalogue-types.d.ts').CatalogueReference[]} [derived] its derived-from lines
 */
export function mapSourcesHtml(about, references, derived = []) {
  const theirs = about?.sources || [];
  const title = (/** @type {string} */ text) => `<h3 class="catalogue-detail__section-title">${esc(text)}</h3>`;
  // None of theirs: ours, less any publisher's files, which are in the Download menu (`ours`).
  const own = [...(about?.ours || references), ...derived];
  if (!theirs.length) return own.length ? `${title('Sources')}<div class="catalogue-detail__references">${referencesHtml(own)}</div>` : '';
  const further = [...(about?.further || []), ...derived];
  const last = Math.max(...theirs.flatMap((g) => g.items.map((it) => Number.parseInt(it.n, 10) || 0)));
  return `${title('Sources')}${theirs.map((g) => `<div class="cn-about__sources">${g.label ? `<span class="cn-about__sources-title">${esc(g.label)}</span>` : ''}${sourceListHtml(g)}</div>`).join('')}`
    + (further.length ? `<div class="catalogue-detail__references" data-our-sources>${referencesHtml(further, last)}</div>` : '');
}

/** One change made to another's map, in words. @param {import('./catalogue-types.d.ts').CatalogueMapChange} c */
function changeText(c) {
  if ('wardNames' in c) return `Ward names: ${c.wardNames.join(' ↔ ')}`;
  if ('redrawn' in c) return `Redrawn: ${c.redrawn.join(', ')}`;
  return `${c.area ? `${c.area}: ` : ''}${c.from.join(', ')} → ${c.to}`;
}

/**
 * The rows a map's details list adds to the facts on its Details page (Phelim Birch's lists; owner,
 * 23 Dec 2026): its extent, how many features, its ID (their document's, where it gives one), its
 * licence and further information; and two facts of our own record: how many of its features have no
 * location, and what was changed in another's map, beside its licence.
 * @param {import('./catalogue-types.d.ts').CatalogueMapDetails} details @param {string} id
 * @param {Pick<import('./catalogue-types.d.ts').CatalogueMapAbout, 'unlocated' | 'changesMade'>} [facts]
 */
export function detailRowsHtml(details, id, { unlocated, changesMade = [] } = {}) {
  const link = (/** @type {string} */ url, /** @type {string} */ text) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>`;
  /** @type {Array<[string, string, string?]>} */
  const rows = [
    ['Geographical extent', esc(details.extent)],
    ['Feature count', details.count ? `${siteNumber(details.count.n)} ${esc(details.count.unit)}` : ''],
    [`${esc(unlocated?.unit)} without a location`, unlocated ? `${siteNumber(unlocated.n)} of ${siteNumber(unlocated.of)}` : ''],
    ['ID', esc(id), 'mono'],
    ['Further information', (details.further || []).map((u) => link(u, u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))).join(', ')],
    ['Licence', (details.licence || []).map((l) => `${l.url ? link(l.url, l.name) : esc(l.name)}${l.credit?.length ? ` (${esc(l.credit.join(', '))})` : ''}`).join(', ')],
    ['Changes made', esc(changesMade.map(changeText).join('; '))],
  ];
  return rows.filter(([, value]) => value).map(([label, value, look]) => `
                <div class="catalogue-detail__meta-row" data-detail>
                    <span class="catalogue-detail__meta-label">${label}</span>
                    <span class="catalogue-detail__meta-value${look ? ` catalogue-detail__meta-value--${look}` : ''}">${value}</span>
                </div>`).join('');
}

/**
 * A map's own description on its Details page (descriptions.json `maps`): its paragraphs and who
 * wrote it, under the map's name in its row. '' when it has none. Its sources are a section of the
 * page (mapSourcesHtml).
 * @param {CatalogueAbout | undefined} about
 * @param {{ heading?: string }} [options]
 */
export function mapAboutHtml(about, { heading = '' } = {}) {
  if (!about?.text?.length) return '';
  const by = about.by || about.credit ? `<p class="cn-about__by">${esc(about.by ? `Description: ${about.by}` : about.credit)}</p>` : '';
  return `<div class="cn-about cn-about--map" data-map-about>${heading ? `<span class="cn-label">${esc(heading)}</span>` : ''}${(about.text || []).map((p) => `<p>${wordsHtml(p, about.refs)}</p>`).join('')}${by}</div>`;
}

/**
 * The opened row: what it is; for a row of several maps, the map chosen from its strip ("Details
 * for", pickerHtml) with its facts, versions and parts; for a row of one map, that map's facts,
 * versions and parts. The map's timeline is the slider under the map
 * (Phelim Birch's notes, 19 Nov 2026: no second timeline in the row).
 * @param {CatalogueNext} c
 * @param {CatalogueRow} s
 */
export function panelHtml(c, s) {
  if (isCard(s)) return seriesPanelHtml(c, s);
  const sel = c.selectedMember(s);
  if (rowEditions(s).length > 1) return `${aboutHtml(s.about)}${pickerHtml(c, s, sel)}`;
  // A single map with no facts, versions, parts or council maps draws no empty block (its grid gap
  // left a band of empty space under the description: Phelim Birch, 19 Nov 2026).
  const edition = editionHtml(c, s, sel).trim();
  return `${aboutHtml(s.about)}${edition ? `<div class="cn-ed">${edition}</div>` : ''}`;
}

/**
 * What the chosen map of a row holds: its own description, its facts, its versions, its parts and
 * council maps.
 * @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueRowMember} sel
 */
function editionHtml(c, s, sel) {
  const r = c.rec(sel.id);
  return `${mapDescriptionHtml(c, sel.id)}
      ${factsHtml(c, sel, r)}
      ${r.status === 'placeholder' ? '<p class="cn-muted">Listed so you know it is coming: it cannot be drawn yet.</p>' : ''}
      ${versionsHtml(c, s, sel)}
      ${partsHtml(c, s, sel, r)}
      ${localHtml(c, s, sel)}`;
}

/**
 * A map's own description where it has one (index.js mapDescription: as its Details page shows
 * it), under the row's: not only on its Details page (Phelim Birch, 20 Nov 2026). The text is the
 * record's, unchanged; a map with none shows nothing. The descriptions of Phelim Birch's document come
 * after the first load (CatalogueNext.fillDescriptions), into the place kept for them here.
 * @param {CatalogueNext} c @param {string} id
 */
function mapDescriptionHtml(c, id) {
  if (c.describedHere(id)) return `<div class="cn-mapdesc" data-cn-description-of="${esc(id)}">${mapAboutHtml(c.mapAbout?.maps[id])}</div>`;
  const text = c.mapDescription?.(id) || '';
  return text ? `<div class="cn-mapdesc">${text.split(/\n\s*\n/).map((p) => `<p>${esc(p)}</p>`).join('')}</div>` : '';
}

/**
 * An opened row of several maps: "Details for" and a menu of its maps by their names on the strip,
 * between buttons to the maps either side of the chosen one on the strip; the chosen map's Zoom,
 * Download and Details; and a button that opens or closes its description, facts, versions and
 * parts beneath (closed when the reader closed it: CatalogueNext.select). Phelim Birch, 25 Nov 2026.
 * @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueRowMember} sel
 */
function pickerHtml(c, s, sel) {
  const list = stripOf(c, s, rowEditions(s), c.rowHit?.(s)).filter((x) => !x.todo).map((x) => x.m);
  const chosen = sel.of || sel.id;
  const label = (list.find((m) => m.id === chosen) || sel).label;
  const tools = c.rec(chosen).status === 'placeholder' ? '<span class="cn-badge cn-badge--todo">To be added</span>' : mapToolsHtml(c, chosen, `${s.name}, ${label}`, { small: true });
  return `${pickerBarHtml(c, s, { list, chosen, noun: 'map', name: label, tools })}
    ${c.closedMaps?.has(s.id) ? '' : `<div class="cn-ed">${editionHtml(c, s, sel)}</div>`}`;
}

/**
 * The bar of an opened row: "Details for", its menu between the buttons to the lines either side of
 * the chosen one, the chosen map's tools, and the button that opens or closes what is beneath. A
 * row's maps and a series' topics both use it.
 * @param {CatalogueNext} c @param {CatalogueRow} s
 * @param {{ list: { id: string, label: string }[], chosen: string, noun: 'map' | 'topic', name: string, tools: string }} bar  name: the chosen map's, for the closing button
 */
function pickerBarHtml(c, s, { list, chosen, noun, name, tools }) {
  const { prev, next } = neighbours(list, chosen);
  /** @param {{ id: string, label: string } | null} m @param {'prev' | 'next'} dir */
  const step = (m, dir) => {
    const word = `${dir === 'prev' ? 'Previous' : 'Next'} ${noun}`;
    const glyph = icon(dir === 'prev' ? 'chevron-left' : 'chevron-right');
    return m
      ? `<button type="button" class="cn-iconbtn cn-iconbtn--sm" data-cn-step="${dir}" data-cn-select="${esc(s.id)}|${esc(m.id)}" aria-label="${word}: ${esc(m.label)}" title="${word}: ${esc(m.label)}">${glyph}</button>`
      : `<button type="button" class="cn-iconbtn cn-iconbtn--sm" data-cn-step="${dir}" disabled aria-label="${word}" title="${word}">${glyph}</button>`;
  };
  const options = list.map((m) => `<option value="${esc(m.id)}"${m.id === chosen ? ' selected' : ''}>${esc(m.label)}</option>`).join('');
  // A long name shrinks to the space beside its buttons and ends in an ellipsis (styles.js); its
  // title gives it whole, and a screen reader reads the chosen option whole (Phelim Birch, 29 Nov 2026).
  return `<div class="cn-picker">
      <label class="cn-label cn-picker__for" for="cn-pick-${esc(s.id)}">Details for</label>
      <span class="cn-picker__nav">${step(prev, 'prev')}<select class="cn-picker__select" id="cn-pick-${esc(s.id)}" data-cn-pick-edition="${esc(s.id)}" title="${esc(list.find((m) => m.id === chosen)?.label || name)}">${options}</select>${step(next, 'next')}</span>
      <span class="cn-picker__acts">${tools}<button type="button" class="cn-iconbtn cn-iconbtn--sm cn-picker__more" data-cn-select="${esc(s.id)}|${esc(chosen)}" aria-expanded="${!c.closedMaps?.has(s.id)}" aria-label="${esc(name)}: facts, versions and parts" title="Facts, versions and parts">${icon('chevron-down')}</button></span>
    </div>`;
}

/**
 * An opened series of statistics, as Counties opens: what the topic is, "Details for" and the menu of
 * the topics, then the menus of its measure, place, year and area, its Add button, and the chosen
 * statistic's description and facts.
 * @param {CatalogueNext} c @param {CatalogueRow} s
 */
function seriesPanelHtml(c, s) {
  const { id, topic, list, menus } = panelOf(c, s);
  const m = /** @type {CatalogueRowMember} the statistic chosen is one of the row's */ (s.members.find((x) => x.id === id));
  const name = statisticName(s, m);
  const more = `<button type="button" class="cn-iconbtn cn-iconbtn--sm" data-cn-act="statistic-more" data-map="${esc(id)}" aria-haspopup="menu" aria-expanded="false" aria-label="More for ${esc(name)}" title="More">${icon('ellipsis')}</button>`;
  return `<div class="cn-statistic" data-statistic="${esc(id)}">${aboutHtml(aboutFor(s, m, topic.about))}${pickerBarHtml(c, s, { list, chosen: id, noun: 'topic', name, tools: mapToolsHtml(c, id, name, { small: true }) + more })}
    <div class="cn-statistic__choices">${menus}${addButtonHtml(s, m, name)}</div>
    ${c.closedMaps?.has(s.id) ? '' : `<div class="cn-ed">${mapDescriptionHtml(c, id)}${factsHtml(c, m, c.rec(id))}</div>`}</div>`;
}

/** A map's note as the last of its facts, '' for none. @param {string | null | undefined} note */
export const noteHtml = (note) => (note ? `<dt>Note</dt><dd>${esc(note)}</dd>` : '');

/**
 * A map's facts. The maps' notes come after the first load (CatalogueNext.fillNotes): facts drawn
 * before them name their map, and the note is added there when it comes.
 * @param {CatalogueNext} c @param {CatalogueRowMember} sel @param {CatalogueMapRec} r
 */
function factsHtml(c, sel, r) {
  // Each fact the record has, as [label, text].
  const rows = /** @type {Array<[string, string]>} */ ([
    // Days, months and years only, "as at" where the date is a snapshot's (Phelim Birch, 1 Dec 2026).
    // A described map's date is in its description, where it matters (Phelim Birch, 24 Dec 2026).
    r.date && !c.describedHere(sel.id) && ['Date', mapDate(r)],
    r.alternateDates?.length && ['Alternate dates', alternateDatesText(r.alternateDates)],
    r.status && r.status !== 'ready' && ['Status', r.status === 'placeholder' ? 'To be added: listed, not yet drawn' : 'Incomplete'],
  ].filter(Boolean)).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`);
  if (r.orders?.length) {
    // Orders that took effect on the same terms are listed together, once.
    /** @type {Map<string, { purposes: Array<[string, string]>, made: string[] }>} */
    const groups = new Map();
    for (const o of r.orders) {
      const k = JSON.stringify(o.purposes || []);
      if (!groups.has(k)) groups.set(k, { purposes: o.purposes || [], made: [] });
      /** @type {{ made: string[] }} */ (groups.get(k)).made.push(`<b>${esc(o.divisions)}</b>, made ${esc(longDate(o.made))}`);
    }
    rows.splice(1, 0, `<dt>${r.orders.length > 1 ? 'Orders' : 'Order'}</dt><dd><ul class="cn-orders">${[...groups.values()].map((g) => `<li>${g.made.join('; ')}<ul>${g.purposes.map(([what, when]) => `<li>${esc(what)}: ${esc(when)}</li>`).join('')}</ul></li>`).join('')}</ul>${r.ordersSource ? `<span class="cn-orders__src">${esc(r.ordersSource)}</span>` : ''}</dd>`);
  }
  const note = c.noteOf ? c.noteOf(sel.id) : r.note;
  if (note) rows.push(noteHtml(note));
  return rows.length ? `<dl class="cn-facts"${note === null ? ` data-cn-note-of="${esc(sel.id)}"` : ''}>${rows.join('')}</dl>` : '';
}

/** @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueRowMember} sel */
function versionsHtml(c, s, sel) {
  const base = sel.of || sel.id;
  const all = s.members.filter((m) => m.id === base || m.of === base);
  if (all.length < 2) return '';
  return `<div class="cn-sub"><span class="cn-label">Versions</span><ul class="cn-vlist">${all.map((m) => {
    const label = m.of ? m.label : (m.version || `${m.label} (main)`);
    return `<li class="cn-vlist__item">${c.rec(m.id).status === 'placeholder'
      ? `<span class="cn-vlist__name">${esc(label)}</span><span class="cn-badge cn-badge--todo">To be added</span>`
      : itemHtml(c, chipHtml(c, s, m, { label, versions: false }), m.id, `${s.name}, ${label}`)}</li>`;
  }).join('')}</ul></div>`;
}

/**
 * A series' council maps (one council's copy of a national map), beside the county maps.
 * @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueRowMember} sel
 */
function localHtml(c, s, sel) {
  const base = sel ? sel.of || sel.id : null;
  const local = (s.local || []).filter((m) => !m.of || m.of === base);
  if (!local.length) return '';
  return `<div class="cn-sub"><span class="cn-label">Council maps · ${local.length}</span>
    <div class="cn-chips">${local.map((m) => localItemHtml(c, s, m)).join('')}</div></div>`;
}

/** @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueRowMember} sel @param {CatalogueMapRec} r */
function partsHtml(c, s, sel, r) {
  return partsGroupHtml(c, s, sel, r) + countiesHtml(c, s, sel, r);
}

/**
 * The same map split by county (`counties`, from another map's county parts): one button each.
 * @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueRowMember} sel @param {CatalogueMapRec} r
 */
function countiesHtml(c, s, sel, r) {
  if (!r.counties?.length) return '';
  const key = `${sel.id}:counties`;
  const shown = c.moreParts.has(key) ? r.counties : r.counties.slice(0, 12);
  const col = rowColour(s);
  return `<div class="cn-sub"><span class="cn-label">By county · ${r.counties.length}</span>
    <div class="cn-chips">${shown.map((p) => itemHtml(c, `<button type="button" class="cn-chip" data-cn-toggle="${esc(p.id)}" aria-pressed="false" aria-label="${esc(`${s.name}: County ${p.label}`)}" title="${esc(`County ${p.label}`)}" style="--c:${col};--on:${inkOn(col)}"><span class="cn-chip__dot" aria-hidden="true"></span>${icon('check', 'cn-icon cn-chip__check')}<span class="cn-chip__label">${esc(p.label)}</span></button>`, p.id, `County ${p.label}`, { part: true })).join('')}
    ${r.counties.length > shown.length ? `<button type="button" class="cn-chip cn-chip--more" data-cn-more-parts="${esc(key)}">+${r.counties.length - shown.length} more</button>` : ''}</div></div>`;
}

/** A council map: its chip and tools. @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueRowMember} m */
function localItemHtml(c, s, m) {
  const label = `${s.name}, ${m.label}`;
  return itemHtml(c, chipHtml(c, s, m, { versions: false }), m.id, label);
}

/**
 * One version, part, county map or council map: its chip, then its own Zoom, Download and Details,
 * each where it applies (a part or county map has no Details: mapToolsHtml).
 * @param {CatalogueNext} c @param {string} chip @param {string} id @param {string} label @param {{ part?: boolean }} [options]
 */
function itemHtml(c, chip, id, label, { part = false } = {}) {
  const tools = mapToolsHtml(c, id, label, { small: true, details: !part });
  return tools ? `<span class="cn-item">${chip}${tools}</span>` : chip;
}

/** @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueRowMember} sel @param {CatalogueMapRec} r */
function partsGroupHtml(c, s, sel, r) {
  if (!r.parts?.length) return '';
  const all = c.moreParts.has(sel.id);
  const shown = all ? r.parts : r.parts.slice(0, 12);
  const col = rowColour(s);
  return `<div class="cn-sub"><span class="cn-label">Parts · ${r.parts.length}</span>
    <div class="cn-chips">${shown.map((p) => itemHtml(c, `<button type="button" class="cn-chip" data-cn-toggle="${esc(p.id)}" aria-pressed="false" aria-label="${esc(`${r.name || sel.label}: ${p.label}`)}" title="${esc(p.label)}" style="--c:${col};--on:${inkOn(col)}"><span class="cn-chip__dot" aria-hidden="true"></span>${icon('check', 'cn-icon cn-chip__check')}<span class="cn-chip__label">${esc(p.label)}</span></button>`, p.id, p.label, { part: true })).join('')}
    ${r.parts.length > shown.length ? `<button type="button" class="cn-chip cn-chip--more" data-cn-more-parts="${esc(sel.id)}">+${r.parts.length - shown.length} more</button>` : ''}</div>
    ${r.parts.length > 1 ? `<div><button type="button" class="cn-link" data-cn-act="add-parts" data-map="${esc(sel.id)}">Add all ${r.parts.length} parts</button></div>` : ''}</div>`;
}

/* ---------------------------------------------------------------- search: places and people */

/**
 * What a search finds besides maps: places (Maps only), people, and parties.
 * @param {CatalogueNext} c
 * @param {{ places?: boolean }} [options]
 */
export function extrasHtml(c, { places = true } = {}) {
  const x = c.extras;
  const addresses = places ? addressesHtml(c) : '';
  if (!x) return addresses;
  if (x.loading) return `${addresses}<p class="cn-summary" role="status">${places ? 'Looking for places and people…' : 'Looking for people…'}</p>`;
  return `${addresses}${places && x.places?.length ? placesHtml(c, x.places) : ''}${x.persons?.length ? personsHtml(c, x.persons) : ''}${x.people?.length ? peopleHtml(c, x.people) : ''}`;
}

// Who to credit for each source of address results (their terms ask for it). Each is one sentence
// with links in it, translated whole (data-i18n-phrase, data/i18n/strings/phrases.txt).
/** @type {Record<string, string>} */
const ADDRESS_CREDIT = {
  photon: '<p class="cn-address-credit" data-i18n-phrase>Addresses © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>, found by <a href="https://photon.komoot.io" target="_blank" rel="noopener">Photon</a></p>',
  nominatim: '<p class="cn-address-credit" data-i18n-phrase>Addresses © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>, found by <a href="https://nominatim.org" target="_blank" rel="noopener">Nominatim</a></p>',
  'postcodes.io': '<p class="cn-address-credit" data-i18n-phrase>Postcode from <a href="https://postcodes.io" target="_blank" rel="noopener">postcodes.io</a> (ONS, Royal Mail and OS data © Crown copyright and database right)</p>',
};

/** Addresses and postcodes for the query (index.js loadAddresses), with their credit; or, while
 * suggestions are paused, the note that Enter searches.
 * @param {CatalogueNext} c */
function addressesHtml(c) {
  const a = c.addresses;
  if (!a) return '';
  const note = a.paused && !a.searched
    ? '<p class="cn-address-note" role="status">Address suggestions paused — press Enter to search addresses.</p>'
    : '';
  if (a.loading) return `${note}<p class="cn-summary cn-address-loading" role="status">Looking for addresses…</p>`;
  if (!a.results?.length) {
    if (a.searched) return `<p class="cn-address-note" role="status">${a.failed ? 'The address search did not answer. Try again in a moment.' : `No address in Ireland matches “${esc(a.query)}”.`}</p>`;
    return note;
  }
  return `${note}<section class="cn-block cn-block--addresses" aria-labelledby="cn-addresses-h">
    <h3 class="cn-block__head" id="cn-addresses-h">${icon('map-pin')}<span>Addresses</span><span class="cn-count">${a.results.length}</span></h3>
    <ul class="cn-addresses">${a.results.map((r, i) => `<li><button type="button" class="cn-address" data-cn-address="${i}">${icon('map-pin')}<span class="cn-address__main"><span class="cn-address__name">${esc(r.name)}</span>${r.detail ? `<span class="cn-muted">${esc(r.detail)}</span>` : ''}</span></button></li>`).join('')}</ul>
    ${ADDRESS_CREDIT[/** @type {string} */ (a.source)] || ADDRESS_CREDIT['photon']}
  </section>`;
}

/** Everyone who stood, by name: their main party and constituency, years, contests and wins, a
 * link to their page, and the elections they stood in, here in the Elections tab.
 * @param {CatalogueNext} c @param {Array<{ row: PersonRow }>} results */
function personsHtml(c, results) {
  const limit = c.limits['persons'] ? results.length : 6;
  // People were found, so the people index is loaded.
  const { parties, constituencies } = /** @type {CataloguePeopleDoc} */ (c.peopleDoc);
  return `<section class="cn-block" aria-labelledby="cn-persons-h">
    <h3 class="cn-block__head" id="cn-persons-h">${icon('user')}<span>People</span><span class="cn-count">${results.length >= 200 ? '200+' : results.length}</span></h3>
    <ul class="cn-people">${results.slice(0, limit).map(({ row }) => {
      const years = row[4] === row[5] ? String(row[4]) : `${row[4]}–${row[5]}`;
      const meta = [parties[row[2]], constituencies[row[3]], years, `${plural(row[6], 'contest')}, ${row[7]} won`].filter(Boolean);
      return `<li class="cn-person cn-person--row">${icon('user')}<span class="cn-person__main"><a class="cn-person__name" href="${esc(PeopleSearch.url(row))}" data-cn-open-page="candidate:${esc(PeopleSearch.slug(row))}">${esc(row[1])}</a><span class="cn-muted">${esc(meta.join(' · '))}</span></span>
        <button type="button" class="cn-btn cn-btn--small" data-cn-person="${esc(row[0])}" aria-label="Elections ${esc(row[1])} stood in">${icon('vote')}<span>Elections</span></button></li>`;
    }).join('')}</ul>
    ${results.length > limit ? `<button type="button" class="cn-link" data-cn-act="show-all" data-what="persons">${results.length >= 200 ? 'Show the first 200' : `Show all ${results.length}`}</button>` : ''}
  </section>`;
}

/** A place's picture in its thumbnail box: its shape, or a pin in its map's colour for a point,
 * whose drawn dot read as a very small area (owner, 28 Nov 2026); a map icon when its box is not known.
 * @param {CatalogueNext} c @param {CatalogueSearchRecord} record */
function placeThumb(c, record) {
  const t = record.featureThumbnail;
  const kind = placeThumbKind(record);
  if (kind === 'pin') {
    const colour = safePinColour(t?.colour);
    return `<span class="cn-place__thumb cn-place__thumb--pin"${colour ? ` style="--pin:${esc(colour)}"` : ''}>${icon('map-pin')}</span>`;
  }
  /** @param {string} inner */
  const box = (inner) => `<span class="cn-place__thumb">${inner}</span>`;
  if (kind === 'unknown') return box(icon('map'));
  if (t?.url) return box(`<img src="${esc(t.url)}" alt="" loading="lazy" decoding="async">`);
  if (t?.bbox && c.ui._buildFeatureLocatorSvg) return box(c.ui._buildFeatureLocatorSvg(t.bbox, t.colour));
  return box(icon('map'));
}

/** What kind of geography a place's map is: "2012 Ward", "1993 District Electoral Area". The year
 * is the one the map is known by (its name: Wards 2012), else its date's.
 * @param {CatalogueNext} c @param {CatalogueSearchRecord} record */
function placeKind(c, record) {
  // A place's record is a feature of a map, so it names its map.
  const r = c.rec(/** @type {string} */ (record.mapId)) || {};
  const name = r.name || record.subtitle || '';
  const year = yearOf(name) || yearOf(r.date);
  // The map's own unit, else its series', else what its name calls the areas, less any date.
  const s = c.seriesById?.get(/** @type {string} */ (c.seriesOfMap?.get(/** @type {string} */ (record.mapId))));
  const what = r.unit || s?.unit
    || name.replace(/\s*\([^)]*\)/g, '').replace(/\b\d{1,2} [A-Z][a-z]{2} \d{4}\b|\b\d{4}\b/g, '').replace(/\s{2,}/g, ' ').trim();
  return [year, what ? unitWord(what, 1) : ''].filter(Boolean).join(' ') || name;
}

/**
 * A place the search found, with its kind from the catalogue row its map belongs to and its map's
 * date, for grouping by name and kind (place-model.mjs groupPlaces).
 * @param {CatalogueNext} c @param {CatalogueSearchRecord} record
 * @returns {import('./place-model.mjs').PlaceEntry}
 */
export function placeEntry(c, record) {
  const mapId = String(record.mapId || '');
  const r = c.rec(mapId);
  const s = c.seriesById?.get(/** @type {string} */ (c.seriesOfMap?.get(mapId)));
  const kind = placeKindName({ seriesUnit: s?.unit, seriesName: s?.name, mapUnit: r.unit, mapName: r.name || record.subtitle });
  const date = r.date ? String(r.date) : String(yearOf(r.name || record.subtitle) || '');
  return { record, kind, date };
}

/** @param {CatalogueNext} c @param {PlaceGroup[]} groups */
function placesHtml(c, groups) {
  const all = Boolean(c.limits['places']);
  const limit = all ? groups.length : 5;
  const toggle = groups.length > 5
    ? `<button type="button" class="cn-link cn-block__toggle" data-cn-act="toggle-all" data-what="places" aria-expanded="${all}">${all ? 'Hide' : `Show all ${groups.length}`}</button>`
    : '';
  return `<section class="cn-block cn-block--places" aria-labelledby="cn-places-h">
    <h3 class="cn-block__head cn-block__head--sticky" id="cn-places-h">${icon('map-pin')}<span>Places</span><span class="cn-count">${groups.length}</span>${toggle}</h3>
    <ul class="cn-places">${groups.slice(0, limit).map((g) => {
      // A row is a place of one name and kind ("LISBURN", Local Government District · 3 editions),
      // its editions by year inside (place-model.mjs groupPlaces).
      return `<li class="cn-place" data-cn-place-kind="${esc(g.kind)}"><details${groups.length === 1 ? ' open' : ''}>
      <summary>${placeThumb(c, /** @type {CatalogueSearchRecord} */ (g.thumb))}<span class="cn-place__name">${esc(g.name)}</span><span class="cn-place__kind">${esc(placeGroupLine(g, yearOf))}</span>${icon('chevron-down', 'cn-icon cn-place__chev')}</summary>
      <ul class="cn-place__list">${g.items.map(({ record }) => `<li class="cn-place__item">
        ${placeThumb(c, record)}
        <button type="button" class="cn-link cn-place__map" data-catalogue-search-action="open-feature-detail" data-map-id="${esc(record.mapId)}" data-feature-id="${esc(record.featureId || record.id)}" data-feature-name="${esc(record.title)}" data-feature-bbox="${esc((record.bbox || []).join(','))}">${esc(record.subtitle || record.mapId)}</button>
        <span class="cn-place__kind">${esc(placeKind(c, record))}</span>
        ${c.ui.renderCatalogueSearchActionStrip ? c.ui.renderCatalogueSearchActionStrip(record) : ''}
      </li>`).join('')}</ul></details></li>`;
    }).join('')}</ul>
  </section>`;
}

/** @param {CatalogueNext} c @param {CatalogueSearchRecord[]} records */
function peopleHtml(c, records) {
  const limit = c.limits['people'] ? records.length : 5;
  /** @type {Record<string, string>} */
  const ic = { person: 'user', party: 'flag', source: 'file-text' };
  const kinds = [['person', 'People'], ['party', 'Parties'], ['source', 'Sources']].filter(([t]) => records.some((r) => r.type === t)).map(([, l]) => l);
  const heading = kinds.length > 1 ? `${kinds.slice(0, -1).join(', ')} and ${/** @type {string} */ (kinds[kinds.length - 1]).toLowerCase()}` : kinds[0] || 'People';
  return `<section class="cn-block" aria-labelledby="cn-people-h">
    <h3 class="cn-block__head" id="cn-people-h">${icon(records[0]?.type === 'party' ? 'flag' : 'user')}<span>${esc(heading)}</span><span class="cn-count">${records.length}</span></h3>
    <ul class="cn-people">${records.slice(0, limit).map((r) => {
      // A party or person opens its page in the pane; a source still goes to Browse.
      const page = (r.type === 'party' || r.type === 'person') && r.slug ? ` data-cn-open-page="${r.type === 'party' ? 'party' : 'candidate'}:${esc(r.slug)}"` : '';
      return `<li class="cn-person">${icon(ic[r.type] || 'file-text')}<a class="cn-person__name" href="${esc(r.url)}"${page}>${esc(r.title)}</a><span class="cn-muted">${esc([r.typeLabel, r.subtitle].filter(Boolean).join(' · '))}</span></li>`;
    }).join('')}</ul>
    ${records.length > limit ? `<button type="button" class="cn-link" data-cn-act="show-all" data-what="people">Show all ${records.length}</button>` : ''}
  </section>`;
}

/* ---------------------------------------------------------------- what's here */

/** @param {CatalogueNext} c */
function hereHtml(c) {
  // Drawn only while a point is chosen.
  const { lng, lat } = /** @type {LngLat} */ (c.here);
  const hit = c.hereResult();
  /** @type {Map<string, Array<{ s: CatalogueRow, members: string[] }>>} */
  const shelves = new Map();
  for (const { s, members } of hit.series) {
    const on = c.categoryOf(s)?.id || s.shelf;
    if (!shelves.has(on)) shelves.set(on, []);
    /** @type {Array<{ s: CatalogueRow, members: string[] }>} */ (shelves.get(on)).push({ s, members });
  }
  const places = hit.places.slice(0, c.limits['here'] ? 400 : 30);
  return `<div class="cn-here__head"><h3>What's here</h3><button type="button" class="cn-btn" data-cn-act="close-here">${icon('x')}<span>Back to all maps</span></button></div>
    <p class="cn-summary">At ${lat.toFixed(4)}, ${lng.toFixed(4)}. A map is listed when its extent covers the point; most boundary maps cover all of their jurisdiction.</p>
    ${c.placesReady ? (places.length ? `<section class="cn-block"><h3 class="cn-block__head">${icon('map-pin')}<span>Places at this point</span><span class="cn-count">${hit.places.length}</span></h3>
      <div class="cn-chips">${places.map((p) => `<button type="button" class="cn-chip" data-cn-goto="${esc(p.seriesId || '')}" data-map="${esc(p.map)}"${p.seriesId ? '' : ' disabled'} title="${esc(p.mapName || '')}"><span class="cn-chip__label">${esc(p.name)}</span></button>`).join('')}</div>
      ${hit.places.length > places.length ? `<button type="button" class="cn-link" data-cn-act="show-all" data-what="here">Show all ${hit.places.length}</button>` : ''}</section>` : '')
      : '<p class="cn-summary" role="status">Looking up the places at this point…</p>'}
    ${hit.series.length ? [...shelves.entries()].map(([shelfId, rows]) => {
      const sh = c.shelfById.get(shelfId) || c.categoryOf(/** @type {{ s: CatalogueRow }} */ (rows[0]).s);
      const [ic, col] = shelfLook(shelfId) || ['map', FALLBACK];
      return `<section class="cn-shelf" style="--shelf:${col}"><h3 class="cn-shelf__head"><span class="cn-shelf__toggle" style="cursor:default"><span class="cn-shelf__icon">${icon(ic)}</span><span class="cn-shelf__name">${esc(sh?.name || shelfId)}</span><span class="cn-count">${rows.length}</span></span></h3>
        <ul class="cn-list" role="list">${rows.map(({ s, members }) => seriesRowHtml(c, s, { members })).join('')}</ul></section>`;
    }).join('') : '<p class="cn-empty">No map in the catalogue covers this point with these filters.</p>'}`;
}
