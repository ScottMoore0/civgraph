/**
 * A map's Details page in the catalogue pane, with its attribute table.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import { compositeChildIds } from '../map-relations.mjs';
import { creditLine, derivedFromLines } from '../../../core/src/credits.mjs';
import { referenceFieldsHtml } from '../../../core/src/reference-fields.mjs';
import dataService from '../data-service.js';
import { chronologicalColumnKind, columnMenuHtml, columnValueMatches, compareColumnValues } from '../table-column-menu.mjs';
import { catalogueNextRequested } from '../catalogue/flag.js';
import { ownDescription } from '../catalogue/row-model.mjs';
import { labelFieldsForDetails } from '../renderer/labels.js';
import { ulsterScotsField } from './feature-property-rows.mjs';
import { MAP_COLOURS } from '../views/colours.mjs';
import { cdnUrl } from '../cdn-url.js';
import { licenceFor, overlayParts, parseCsv } from '../census-overlay.mjs';
import { canRank, censusExplorerUrl, statisticRanks } from '../statistic-ranks.mjs';
import { statisticCsvs } from '../public-map.mjs';
import { statisticFactsHtml, statisticRanksBoxHtml, statisticRanksHtml } from '../views/statistic-details.mjs';
import { isSearchPreviewEnabled } from '../../../ui/assets/search-preview-flag.js';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller.js').UIControllerFields} UIControllerFields */
/** @typedef {import('../ui-controller-types.d.ts').MapFeature} MapFeature */
/** @typedef {import('../ui-controller-types.d.ts').MapRecord} MapRecord */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('../ui-controller-types.d.ts').MapVariantView} MapVariantView */
/**
 * A statistic's highest and lowest areas and its overall figure, when the reader opens them.
 * @param {HTMLElement} box @param {import('../census-overlay.mjs').CensusEntry} statistic
 */
async function fillStatisticRanks(box, statistic) {
    const body = /** @type {HTMLElement} */ (box.querySelector('[data-statistic-ranks-body]'));
    if (body.dataset['filled']) return;
    body.dataset['filled'] = 'true';
    try {
        const tables = await Promise.all([...new Set(overlayParts(statistic).map((part) => part.csv))].map(async (csv) => {
            const response = await fetch(cdnUrl(csv));
            if (!response.ok) throw new Error(`${csv}: ${response.status}`);
            return /** @type {const} */ ([csv, parseCsv(await response.text()).rows]);
        }));
        body.innerHTML = statisticRanksHtml(statisticRanks(statistic, new Map(tables)));
    } catch {
        // Closing and opening it tries again.
        delete body.dataset['filled'];
        body.innerHTML = '<p>The figures could not be loaded. Close this and open it again to retry.</p>';
    }
}

/** @typedef {import('../table-column-menu.mjs').TableColumnKind} ColumnKind how a table column sorts: inferColumnKind's answer, an entity table column's `kind` (defined once, in table-column-menu.mjs) */

export class MapDetailsMethods {
    /**
     * A map's name as the catalogue at /maps gives it (catalogue/index.js mapLabel: "Townlands,
     * All-island"), else its own record's ("Ireland", the old layer list's name under Townlands).
     * The classic pane has no rebuilt catalogue, so it keeps the record's name.
     * @param {{ id?: string, name?: string } | null | undefined} map
     * @returns {string}
     * @this {UIControllerThis}
     */
    catalogueMapName(map) {
        return (map?.id && this._catalogueNext?.mapLabel?.(map.id)) || map?.name || '';
    }

    /**
     * Open the Details page of a map in another's source list, which then offers the way back (Phelim
     * Birch, 21 Dec 2026). A map already on that way ends it, so the steps back never go round.
     * @param {string} mapId @param {string} fromId @this {UIControllerThis}
     */
    openSourceMap(mapId, fromId) {
        const to = dataService.detailPageId(mapId);
        const from = new Map(this._detailFrom);
        const way = new Set([fromId]);
        for (let id = from.get(fromId)?.id; id && !way.has(id); id = from.get(id)?.id) way.add(id);
        const scrollTop = this._catalogueScroller()?.scrollTop || 0;
        if (way.has(to)) from.delete(to);
        else from.set(to, { id: fromId, scrollTop });
        this.showCatalogueDetailView(mapId);
        // Opening a page from anywhere else forgets the way to it (showCatalogueDetailView).
        /** @type {UIControllerFields['_detailFrom']} */ this._detailFrom = from;
        this._drawDetailBack(to);
        // The new page from its top, where its name and the way back are.
        this._settleDetailPage(0);
    }

    /** A Details page at a height, its heading focused. @param {number} scrollTop @this {UIControllerThis} */
    _settleDetailPage(scrollTop) {
        const detailView = document.getElementById('catalogueDetailView');
        if (detailView) this._settleDetailView(detailView, { tables: {}, scrollTop }, { restoreState: true });
    }

    /** The button back to the map whose source list this page was reached from. @param {string} mapId @this {UIControllerThis} */
    _drawDetailBack(mapId) {
        const catalogueLink = document.getElementById('catalogueBackLink');
        document.getElementById('detailSourceBack')?.remove();
        const { id: fromId = '', scrollTop = 0 } = this._detailFrom.get(mapId) || {};
        const from = fromId && /** @type {MapRecord | undefined} */ (dataService.getMapById(fromId));
        if (!catalogueLink || !from) return;
        const back = document.createElement('button');
        back.type = 'button';
        back.id = 'detailSourceBack';
        back.className = 'catalogue-detail__back';
        back.textContent = `Back to ${this._catalogueNext?.detailNames?.(fromId)?.title || from.name}`;
        back.addEventListener('click', () => {
            const way = this._detailFrom;
            this.showCatalogueDetailView(fromId);
            /** @type {UIControllerFields['_detailFrom']} */ this._detailFrom = way;
            this._drawDetailBack(fromId);
            this._settleDetailPage(scrollTop);
        });
        catalogueLink.after(' ', back);
    }

    /** @param {string} mapId @param {boolean} [addToHistory] @this {UIControllerThis} */
    showCatalogueDetailView(mapId, addToHistory = true) {
        // A part of a map has no page of its own: its map's page opens (data-service.js detailPageId).
        mapId = dataService.detailPageId(mapId);
        const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(mapId));
        if (!map) {
            console.warn('[UIController] Map not found:', mapId);
            return;
        }

        // Add to history
        if (addToHistory) {
            this._pushCatalogueHistoryEntry({ type: 'detail', mapId });
            /** @type {UIControllerFields['_detailFrom']} */ this._detailFrom = new Map([...this._detailFrom].filter(([id]) => id !== mapId));
        }
        // Back to the catalogue returns to this map's row (showCatalogueListView).
        /** @type {UIControllerFields['_returnMapId']} */ this._returnMapId = map.id;

        this._rememberDetailViewState();
        /** @type {UIControllerFields['_currentDetailViewKey']} */ this._currentDetailViewKey = null;
        /** @type {UIControllerFields['catalogueView']} */ this.catalogueView = 'detail';

        // Get DOM elements
        const nav = document.getElementById('catalogueNav');
        const listView = document.getElementById('catalogueListView');
        const detailView = document.getElementById('catalogueDetailView');

        if (!nav || !listView || !detailView) return;

        // Show nav, hide list, show detail
        listView.classList.add('hidden');
        detailView.classList.remove('hidden');

        // Update nav button states
        this.updateCatalogueNavButtons();

        // Render detail content
        const isLoaded = this.getMapIdsFromURL().includes(map.id);
        const nextCatalogue = catalogueNextRequested();
        // The names the catalogue at /maps gives the map (catalogue/index.js detailNames): its name,
        // the headings its row sits under, its colour and its parts' names, not the old layer list's
        // ("Ireland" under "Townlands": Phelim Birch's review, owner-approved 20 Nov 2026). The
        // classic pane, a map in no row, and a page drawn before the catalogue has loaded (it is
        // drawn again then) keep the map's own record.
        const drawnCatalogue = nextCatalogue && this._catalogueNext?.data ? this._catalogueNext : null;
        // A phone opens no catalogue until it is asked for: loaded here, it draws this page again with
        // the names, credit and description it has everywhere else (catalogue/index.js load).
        if (nextCatalogue && !drawnCatalogue) void this.loadStatisticCards?.();
        const names = nextCatalogue ? this._catalogueNext?.detailNames?.(map.id) || null : null;
        const title = names?.title || map.name;
        const color = names?.colour || map.style?.color || MAP_COLOURS.swatch;
        // The catalogue's date for the map, the same as on its row and in its hover text (Phelim
        // Birch, 26 Nov-12 Dec 2026: the year was missing on many Details pages).
        const formattedDate = names ? (names.date ? `<span class="date-mono">${this.escapeHtml(names.date)}</span>` : '') : this.formatMapDate(map.date, map) || '';

        // The classic pane's category; the catalogue at /maps has no categories (names.trail).
        const categories = nextCatalogue ? [] : dataService.getMapCategories() || [];
        const category = categories.find(c => c.id === map.category);
        const categoryName = category?.name || map.category || 'Unknown';

        // Build badges HTML
        let badgesHtml = '';
        const badges = [];
        if (map.featured && !nextCatalogue) badges.push('<span class="catalogue-detail__badge catalogue-detail__badge--featured">Featured</span>');
        // "Group" is the old layer list's word: the catalogue lists the map's parts.
        if (map.isGroup && !nextCatalogue) badges.push('<span class="catalogue-detail__badge catalogue-detail__badge--group">Group</span>');
        if (map.hidden) badges.push('<span class="catalogue-detail__badge catalogue-detail__badge--hidden">Hidden</span>');
        if (map.files?.fgb) badges.push('<span class="catalogue-detail__badge"><button type="button" class="cg-glossary-term" data-glossary-term="flatgeobuf" aria-haspopup="dialog" aria-expanded="false">FlatGeobuf</button></span>');
        if (/** @type {{ pmtilesUrl?: string }} */ (/** @type {unknown} */ (map)).pmtilesUrl || /** @type {{ pmtiles?: unknown }} */ (/** @type {unknown} */ (map.files || {})).pmtiles) {
            badges.push('<span class="catalogue-detail__badge"><button type="button" class="cg-glossary-term" data-glossary-term="pmtiles" aria-haspopup="dialog" aria-expanded="false">PMTiles</button></span>');
        }
        if (badges.length > 0) {
            badgesHtml = `<div class="catalogue-detail__badges">${badges.join('')}</div>`;
        }

        // Build description HTML
        // The rebuilt catalogue shows the description of the map's row (Phelim Birch's descriptions
        // document); the old per-map descriptions stay hidden until rewritten.
        // A map's own description where the catalogue shows one (a census statistic's says what it
        // measures and over which areas: catalogue/row-model.mjs ownDescription), the same text its
        // row shows when opened.
        // Then the map's own description from Phelim Birch's document (descriptions.json `maps`,
        // owner 10 Dec 2026), credited, under its row's. It, the map's one list of sources and what
        // their details list adds to the facts are not in the first load: the first Details page asks
        // for them (?view=map-about) and shows "Loading..." until they come, or our own references
        // alone if they don't (fillAbout below).
        const ownText = ownDescription(map);
        const catalogue = nextCatalogue && !ownText ? this._catalogueNext : null;
        const awaitingAbout = Boolean(catalogue?.ensureMapAbout && !catalogue.mapAboutLoaded);
        const catalogueAbout = catalogue ? `${catalogue.rowAboutHtml?.(map.id) || ''}${catalogue.mapAboutHtml?.(map.id) || ''}` : '';
        const aboutLoading = awaitingAbout ? '<p class="cn-about__loading" role="status" data-map-about-loading>Loading...</p>' : '';
        const descriptionHtml = ownText
            ? `<div class="catalogue-detail__description">${this.escapeHtml(ownText)}</div>`
            : nextCatalogue
            ? (catalogueAbout || aboutLoading ? `<div class="catalogue-detail__description" data-catalogue-about>${catalogueAbout}${aboutLoading}</div>` : '')
            : (map.description ? `<div class="catalogue-detail__description">${this.escapeHtml(map.description)}</div>` : '');

        // Build references HTML (Wikipedia-style numbered list), the classic pane's. The catalogue at
        // /maps has one list, "Sources" (catalogue/view-maps.js mapSourcesHtml; owner, 23 Dec 2026).
        const showSourceDrawer = isSearchPreviewEnabled();
        const referencesHtml = (map.references || []).map((ref, i) => {
            const num = i + 1;
            const label = ref.label ? this.escapeHtml(ref.label) : ref.url;
            const link = ref.url ? `<a href="${this.escapeHtml(ref.url)}" target="_blank" rel="noopener">${label}</a>` : label;
            const note = ref.note ? ` <span class="catalogue-detail__ref-note">${this.escapeHtml(ref.note)}</span>` : '';
            const accessed = ref.accessed ? ` <span class="catalogue-detail__ref-accessed">Accessed ${this.escapeHtml(ref.accessed)}</span>` : '';
            const drawerBtn = showSourceDrawer
                ? `<button type="button" class="cg-source-trigger" data-source-drawer data-source-title="${this.escapeHtml(ref.label || ref.url || '')}" data-source-url="${this.escapeHtml(ref.url || '')}" data-source-note="${this.escapeHtml(ref.note || '')}">Details</button>`
                : '';
            return `<div class="catalogue-detail__ref"><span class="catalogue-detail__ref-num">[${num}]</span> ${link}${note}${referenceFieldsHtml(/** @type {import('../../../core/src/reference-fields.mjs').ReferenceFields | undefined} */ (ref['fields']), (s) => this.escapeHtml(String(s)))}${accessed}${drawerBtn}</div>`;
        }).join('');

        // The data file the attribute table reads. Not shown: the Details page no longer lists the
        // file's address, its style or its keywords (Phelim Birch's notes, 19 Nov 2026); Download
        // gives the files.
        const filePath = map.files?.fgb || map.files?.geojson || null;
        // The English label field and the Irish one where the labels carry an Irish line.
        const labelFields = labelFieldsForDetails(/** @type {import('../renderer/labels.js').RendererLayer} */ (/** @type {unknown} */ (map)));

        // Build variants HTML
        // In /maps a map's variants are its "Parts", each by the catalogue's name for it, else (a
        // map the catalogue does not list, such as eds-roi-1921-06-28) by the label its map gives
        // it ("Connacht"), as the catalogue names other maps' parts; never the part record's own name.
        let variantsHtml = '';
        if (map.isGroup && map.variants && map.variants.length > 0) {
            variantsHtml = `
                <div class="catalogue-detail__section">
                    <div class="catalogue-detail__section-title">${nextCatalogue ? 'Parts' : 'Variants'} (${map.variants.length})</div>
                    <div class="catalogue-detail__variants cg-columns-list">
                        ${map.variants.map(v => {
                const variant = /** @type {MapRecord | undefined} */ (dataService.getMapById(v.id));
                return variant ? `
                                <div class="catalogue-detail__variant" data-map-id="${variant.id}">
                                    ${this.escapeHtml(names?.partLabel(variant.id) || (nextCatalogue && v.label) || variant.name)}
                                    ${variant.provider ? `<span style="color: var(--color-text-muted); font-size: var(--text-xs);"> &middot; ${variant.provider.join(', ')}</span>` : ''}
                                </div>
                            ` : '';
            }).join('')}
                    </div>
                </div>`;
        }

        // Build members HTML (for groups without explicit variants)
        let membersHtml = '';
        // Legacy `members` groups. Since 2026-08-26 the catalogue stores composites as
        // `variants` only, so this renders nothing for current data -- kept because a
        // cached or older catalogue can still carry the field, and rendering no members
        // for a group map is worse than rendering them from the legacy shape.
        const legacyMembers = (!map.variants || map.variants.length === 0) ? compositeChildIds(map) : [];
        if (map.isGroup && legacyMembers.length > 0) {
            membersHtml = `
                <div class="catalogue-detail__section">
                    <div class="catalogue-detail__section-title">Members (${legacyMembers.length})</div>
                    <div class="catalogue-detail__variants cg-columns-list">
                        ${legacyMembers.map(memberId => {
                const member = /** @type {MapRecord | undefined} */ (dataService.getMapById(memberId));
                return member ? `
                                <div class="catalogue-detail__variant" data-map-id="${member.id}">
                                    ${this.escapeHtml(member.name)}
                                    ${member.provider ? `<span style="color: var(--color-text-muted); font-size: var(--text-xs);"> &middot; ${member.provider.join(', ')}</span>` : ''}
                                </div>
                            ` : `<div class="catalogue-detail__variant">${this.escapeHtml(memberId)}</div>`;
            }).join('')}
                    </div>
                </div>`;
        }

        const statistic = map.isDataEntry ? /** @type {import('../census-overlay.mjs').CensusEntry} */ (/** @type {unknown} */ (map)) : null;
        const statisticHtml = statistic ? statisticFactsHtml(statistic, {
            // The parts of one grouped map share its page, so it is named once.
            boundaries: [...new Set(overlayParts(statistic).map(({ geography }) => dataService.detailPageId(geography) || geography))].map((id) => ({ id, name: this.catalogueMapName(dataService.getMapById(id)) || id })),
            licence: licenceFor(statistic),
            notes: [statistic.legendNote, statistic.noFigureNote].flatMap((note) => note || []),
            explorer: censusExplorerUrl(statistic),
            files: statisticCsvs(statistic).map((file) => ({ name: String(file.split('/').pop()), url: cdnUrl(file) })),
        }) : '';

        /** The map's facts, with what Phelim Birch's details list settles once it has come. */
        const metaHtml = () => {
            const details = catalogue?.mapDetails?.(map.id) || null;
            // One line a language, leaving out those the map lacks (Phelim Birch, 24 Dec 2026).
            const labels = { ...labelFields, ulsterScots: ulsterScotsField(/** @type {{ popupProperties?: unknown, categoricalProperties?: unknown }} */ (/** @type {unknown} */ (map))), ...details?.labels };
            const named = /** @type {Array<[string, string]>} */ ([['English', labels.english], ['Irish', labels.irish], ['Ulster-Scots', labels.ulsterScots]].filter(([, field]) => field));
            const credit = this.escapeHtml(catalogue?.creditOf?.(map.id) || (map.provider ? creditLine(map.provider, derivedFromLines(map.sourceCredits)) : 'Unknown'));
            return `
                <div class="catalogue-detail__meta-row">
                    <span class="catalogue-detail__meta-label">${details ? 'Creator' : 'Provider'}</span>
                    <span class="catalogue-detail__meta-value">${credit}</span>
                </div>
                ${names?.trail.length ? `
                <div class="catalogue-detail__meta-row">
                    <span class="catalogue-detail__meta-label">Section</span>
                    <span class="catalogue-detail__meta-value catalogue-detail__trail">${names.trail.map((t) => this.escapeHtml(t)).join(' › ')}</span>
                </div>` : !nextCatalogue ? `
                <div class="catalogue-detail__meta-row">
                    <span class="catalogue-detail__meta-label">Category</span>
                    <span class="catalogue-detail__meta-value">${this.escapeHtml(categoryName)}</span>
                </div>` : ''}
                ${statisticHtml}
                ${map.slug && !nextCatalogue ? `
                <div class="catalogue-detail__meta-row">
                    <span class="catalogue-detail__meta-label">Slug</span>
                    <span class="catalogue-detail__meta-value catalogue-detail__meta-value--mono">${this.escapeHtml(map.slug)}</span>
                </div>` : ''}
                ${named.map(([language, field]) => `
                <div class="catalogue-detail__meta-row" data-label-property>
                    <span class="catalogue-detail__meta-label">Label property (${language})</span>
                    <span class="catalogue-detail__meta-value catalogue-detail__meta-value--mono">${this.escapeHtml(field)}</span>
                </div>`).join('')}${catalogue?.detailRowsHtml?.(map.id) || ''}`;
        };
        /** The map's one list of sources; the classic pane keeps its References. */
        const sourcesHtml = () => (nextCatalogue
            ? (awaitingAbout && !catalogue?.mapAboutLoaded && !aboutFailed ? '<p class="cn-about__loading" role="status">Loading...</p>' : this._catalogueNext?.mapSourcesHtml?.(map.id, map.references || []) || '')
            : (referencesHtml ? `<div class="catalogue-detail__section-title">References</div>
                <div class="catalogue-detail__references">${referencesHtml}</div>` : ''));
        let aboutFailed = false;

        detailView.innerHTML = `
            <button class="catalogue-detail__back" id="catalogueBackLink">Back to catalogue</button>

            <div class="catalogue-detail__card">
                <div class="catalogue-detail__color" style="background-color: ${color}"></div>
                <h2 class="catalogue-detail__name" id="catalogueDetailHeading" tabindex="-1">${this.escapeHtml(title)}</h2>
                ${formattedDate ? `<div class="catalogue-detail__date">${formattedDate}</div>` : ''}
            </div>

            ${badgesHtml}

            ${descriptionHtml}

            ${drawnCatalogue?.detailActionsHtml ? drawnCatalogue.detailActionsHtml(map.id) : this.renderMapActionStrip(map, {
            isLoaded,
            isVisible: this.onCheckMapVisible ? this.onCheckMapVisible(map.id) : isLoaded,
            buttonSize: 'sm',
            wrapperClass: 'map-card__actions catalogue-detail__actions'
        })}

            <div class="catalogue-detail__meta" data-map-meta>${metaHtml()}</div>

            <div class="catalogue-detail__section" data-map-sources>${sourcesHtml()}</div>

            ${statistic && canRank(statistic) ? statisticRanksBoxHtml() : ''}
            ${variantsHtml}
            ${membersHtml}

            ${statistic ? '' : `<div class="catalogue-detail__attr-table" id="catalogueAttrTable">
                <div class="catalogue-detail__attr-table-header" id="catalogueAttrTableHeader">
                    <span class="catalogue-detail__attr-table-title">Feature attributes</span>
                    <span class="catalogue-detail__attr-table-toggle">&#9660;</span>
                </div>
                <div class="catalogue-detail__attr-table-body" id="catalogueAttrTableBody">
                    <div class="catalogue-detail__attr-loading">Loading attributes...</div>
                </div>
            </div>`}
        `;

        // Add event listeners
        const backLink = document.getElementById('catalogueBackLink');
        if (backLink) {
            backLink.addEventListener('click', () => this.showCatalogueListView());
        }
        this._drawDetailBack(map.id);

        if (drawnCatalogue?.bindDetailActions) drawnCatalogue.bindDetailActions(/** @type {HTMLElement | null} */ (detailView.querySelector('[data-cn-detail-actions]')));
        else this.bindMapActionStrip(detailView, map, { activeClassTarget: detailView, variantsHost: detailView });

        // The variants and members listed are the map's parts, which have no pages of their own
        // (data-service.js detailPageId): they are listed, not linked.

        // A source that is another Civgraph map (catalogue/view-maps.js sourcesHtml) opens its own page, also
        // once the descriptions have come and been drawn in.
        const aboutBox = /** @type {HTMLElement | null} */ (detailView.querySelector('[data-catalogue-about]'));
        const metaBox = /** @type {HTMLElement} */ (detailView.querySelector('[data-map-meta]'));
        const sourcesBox = /** @type {HTMLElement} */ (detailView.querySelector('[data-map-sources]'));
        if (!sourcesBox.innerHTML) sourcesBox.remove();
        // A statistic's boundary maps open their own pages: heard on the box, whose rows are drawn again below.
        metaBox.addEventListener('click', (event) => {
            const a = /** @type {HTMLElement | null} */ (/** @type {Element} */ (event.target).closest?.('[data-statistic-boundary]'));
            if (!a) return;
            event.preventDefault();
            this.showCatalogueDetailView(String(a.dataset['statisticBoundary']));
        });
        const follow = (/** @type {Event} */ event) => {
            // Words that name another row of the catalogue (view-maps.js wordsHtml) open that row in the list.
            const row = /** @type {HTMLElement | null} */ (/** @type {Element} */ (event.target).closest?.('[data-cn-goto]'));
            if (row) {
                event.preventDefault();
                this._returnMapId = null;
                this.showCatalogueListView(true);
                this._catalogueNext?.go?.(['series', row.dataset['cnGoto'], row.dataset['map']].filter(Boolean).join('/'));
                return;
            }
            const a = /** @type {HTMLElement | null} */ (/** @type {Element} */ (event.target).closest?.('[data-detail-map]'));
            if (!a) return;
            event.preventDefault();
            this.openSourceMap(String(a.dataset['detailMap']), map.id);
        };
        aboutBox?.addEventListener('click', follow);
        sourcesBox.addEventListener('click', follow);
        if (catalogue && awaitingAbout) {
            void catalogue.ensureMapAbout().then(() => {
                if (!metaBox.isConnected) return;
                aboutFailed = !catalogue.mapAboutLoaded;
                const html = `${catalogue.rowAboutHtml?.(map.id) || ''}${catalogue.mapAboutHtml?.(map.id) || ''}`;
                if (aboutBox) { if (html) aboutBox.innerHTML = html; else aboutBox.remove(); }
                metaBox.innerHTML = metaHtml();
                sourcesBox.innerHTML = sourcesHtml();
                if (!sourcesBox.innerHTML) sourcesBox.remove();
            });
        }

        const ranks = /** @type {HTMLDetailsElement | null} */ (detailView.querySelector('[data-statistic-ranks]'));
        if (ranks && statistic) ranks.addEventListener('toggle', () => { if (ranks.open) fillStatisticRanks(ranks, statistic); });

        // Attribute table toggle
        const attrTableHeader = document.getElementById('catalogueAttrTableHeader');
        const attrTableBody = document.getElementById('catalogueAttrTableBody');
        if (attrTableHeader && attrTableBody) {
            attrTableHeader.addEventListener('click', () => {
                attrTableBody.classList.toggle('catalogue-detail__attr-table-body--collapsed');
                const toggle = attrTableHeader.querySelector('.catalogue-detail__attr-table-toggle');
                if (toggle) {
                    toggle.innerHTML = attrTableBody.classList.contains('catalogue-detail__attr-table-body--collapsed') ? '&#9654;' : '&#9660;';
                }
            });
        }

        // Load attribute schema asynchronously
        this.loadAttributeSchema(map, filePath);
    }

    /**
     * Load attribute schema from features with lazy loading
     */
    /** @param {MapRecord} map @param {string | null | undefined} filePath @this {UIControllerThis} */
    async loadAttributeSchema(map, filePath) {
        const attrTableBody = document.getElementById('catalogueAttrTableBody');
        if (!attrTableBody) return;

        // If no file path, try to get from first variant or member
        let effectiveFilePath = filePath;
        if (!effectiveFilePath && map.isGroup) {
            if (map.variants && map.variants.length > 0) {
                const firstVariant = /** @type {MapRecord | undefined} */ (dataService.getMapById(/** @type {import("../ui-controller-types.js").MapVariantView} */ (map.variants[0]).id));
                effectiveFilePath = firstVariant?.files?.fgb || firstVariant?.files?.geojson;
            } else if (compositeChildIds(map).length > 0) {
                const firstMember = /** @type {MapRecord | undefined} */ (dataService.getMapById(compositeChildIds(map)[0]));
                effectiveFilePath = firstMember?.files?.fgb || firstMember?.files?.geojson;
            }
        }

        if (!effectiveFilePath) {
            attrTableBody.innerHTML = '<div class="catalogue-detail__attr-error">No attributes to show.</div>';
            return;
        }

        try {
            const ext = effectiveFilePath.split('.').pop()?.toLowerCase();
            /** @type {MapFeature[]} */
            let allFeatures = [];
            /** @type {string[] | null} */
            let attrKeys = null;

            if (ext === 'fgb') {
                let featureIterator;
                try {
                    const response = await fetch(effectiveFilePath);
                    featureIterator = flatgeobuf.deserialize(response.body)[Symbol.asyncIterator]();
                } catch {
                    featureIterator = flatgeobuf.deserialize(effectiveFilePath)[Symbol.asyncIterator]();
                }
                while (true) {
                    const result = await featureIterator.next();
                    if (result.done) break;
                    allFeatures.push(result.value);
                }
            } else {
                const response = await fetch(effectiveFilePath);
                const data = await response.json();
                allFeatures = data.features || [data];
            }

            if (allFeatures.length > 0 && /** @type {(typeof allFeatures)[number]} */ (allFeatures[0]).properties) {
                attrKeys = Object.keys(/** @type {(typeof allFeatures)[number]} */ (allFeatures[0]).properties);
            }

            if (allFeatures.length === 0 || !attrKeys) {
                attrTableBody.innerHTML = '<div class="catalogue-detail__attr-error">No attributes found</div>';
                return;
            }

            const headerCells = attrKeys.map(key =>
                `<th class="catalogue-detail__attr-th">${this.escapeHtml(key)}</th>`
            ).join('');

            attrTableBody.innerHTML = `
                <div class="catalogue-detail__attr-table-scroll" id="attrTableScroll">
                    <table class="catalogue-detail__attr-table-inner">
                        <thead>
                            <tr class="catalogue-detail__attr-tr catalogue-detail__attr-tr--header">${headerCells}</tr>
                        </thead>
                        <tbody id="attrTableTbody"></tbody>
                    </table>
                </div>
                <div class="catalogue-detail__attr-footer" id="attrTableFooter">Loading ${allFeatures.length} features...</div>
            `;

            const renderBatchSize = 100;
            const scrollContainer = document.getElementById('attrTableScroll');
            const tbody = document.getElementById('attrTableTbody');
            const footer = document.getElementById('attrTableFooter');
            const attrTable = attrTableBody.querySelector('.catalogue-detail__attr-table-inner');
            const headers = attrTable ? [...attrTable.querySelectorAll('thead th')] : [];
            if (!scrollContainer || !tbody || !footer || !attrTable || headers.length === 0) return;

            /** @param {unknown} value */
            const formatRawValue = (value) => {
                if (value === null || value === undefined) return '';
                if (typeof value === 'object') {
                    try {
                        return JSON.stringify(value);
                    } catch {
                        return String(value);
                    }
                }
                return String(value);
            };
            /** @param {unknown} value */
            const renderCellValue = (value) => {
                if (value === null) {
                    return { html: '<em>null</em>', title: 'null' };
                }
                const display = typeof value === 'object'
                    ? formatRawValue(value)
                    : this.formatDisplayValue(value);
                const truncated = display.substring(0, 50) + (display.length > 50 ? '...' : '');
                return {
                    html: this.escapeHtml(truncated),
                    title: this.escapeHtml(display)
                };
            };
            /** @param {{ feature: MapFeature, index: number }} row */
            const renderRow = ({ feature, index }) => {
                const primary = this.resolveFeaturePrimaryName(feature, map);
                const detailId = this.cacheFeatureDetailEntry(map, feature, primary.value, feature?.id ?? index);
                const cells = attrKeys.map(key => {
                    const value = feature.properties?.[key];
                    const rendered = renderCellValue(value);
                    if (primary.key && key === primary.key) {
                        return `<td class="catalogue-detail__attr-td" title="${rendered.title}"><button type="button" class="catalogue-detail__attr-link" data-feature-detail-id="${this.escapeHtml(detailId)}">${rendered.html}</button></td>`;
                    }
                    return `<td class="catalogue-detail__attr-td" title="${rendered.title}">${rendered.html}</td>`;
                }).join('');
                const bbox = this.getFeatureBBox(feature?.geometry);
                return `<tr class="catalogue-detail__attr-tr catalogue-detail__attr-tr--interactive"
                    data-feature-index="${index}"
                    data-feature-id="${this.escapeHtml(String(feature?.id ?? index))}"
                    data-feature-name="${this.escapeHtml(primary.value)}"
                    data-feature-bbox="${bbox ? this.escapeHtml(bbox.join(',')) : ''}"
                    data-feature-detail-id="${this.escapeHtml(detailId)}">${cells}</tr>`;
            };
            /** @param {string} text @returns {number | null} */
            const parseMaybeNumber = (text) => {
                const cleaned = String(text || '')
                    .replace(/,/g, '')
                    .replace(/%/g, '')
                    .replace(/[+\u2212]/g, (m) => (m === '\u2212' ? '-' : '+'))
                    .trim();
                if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned.toLowerCase() === 'n/a') return null;
                const n = Number(cleaned);
                return Number.isFinite(n) ? n : null;
            };
            /** @param {string} text @returns {number | null} */
            const parseMaybeOrdinal = (text) => {
                const cleaned = String(text || '').trim().toLowerCase();
                if (!cleaned) return null;
                const rank = cleaned.match(/^(\d+)(st|nd|rd|th)?$/);
                if (rank) return Number(rank[1]);
                const count = cleaned.match(/count\s+(\d+)/);
                if (count) return Number(count[1]);
                return null;
            };
            /** @param {MapFeature} feature @param {string} key */
            /** @param {MapFeature} feature @param {string} key */
            const getFeatureValue = (feature, key) => formatRawValue(feature?.properties?.[key]);
            /** @returns {ColumnKind} */
            /** @param {string} key @returns {ColumnKind} */
            const inferColumnKind = (key) => {
                const sample = allFeatures.slice(0, 100).map((feature) => getFeatureValue(feature, key)).filter(Boolean);
                const numHits = sample.filter((v) => parseMaybeNumber(v) !== null).length;
                const ordHits = sample.filter((v) => parseMaybeOrdinal(v) !== null).length;
                const headerText = String(key || '').trim().toLowerCase();
                if (headerText.includes('rank')) return 'ordinal';
                const chronological = chronologicalColumnKind(sample, headerText);
                if (chronological) return chronological;
                if (sample.length > 0 && numHits / sample.length >= 0.8) return 'numeric';
                if (sample.length > 0 && ordHits / sample.length >= 0.8) return 'ordinal';
                return 'text';
            };
            /** @param {ColumnKind} kind */
            /** @param {MapFeature} a @param {MapFeature} b @param {string} key @param {string} dir @param {ColumnKind} kind */
            const compareFeatures = (a, b, key, dir, kind) => {
                if (dir === 'default') return 0;
                const av = getFeatureValue(a, key);
                const bv = getFeatureValue(b, key);
                let cmp = 0;
                if (kind === 'date' || kind === 'year') {
                    cmp = compareColumnValues(kind, av, bv);
                } else if (kind === 'numeric') {
                    const an = parseMaybeNumber(av);
                    const bn = parseMaybeNumber(bv);
                    if (an !== null && bn !== null) cmp = an - bn;
                    else if (an !== null) cmp = 1;
                    else if (bn !== null) cmp = -1;
                    else cmp = av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
                } else if (kind === 'ordinal') {
                    const ao = parseMaybeOrdinal(av);
                    const bo = parseMaybeOrdinal(bv);
                    if (ao !== null && bo !== null) cmp = ao - bo;
                    else cmp = av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
                } else {
                    cmp = av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
                }
                return dir === 'asc' ? cmp : -cmp;
            };

            /**
             * The table's rows, filters and sort, and the column menu open now.
             * @type {{ allFeatures: Array<{ feature: MapFeature, index: number }>, filteredFeatures: Array<{ feature: MapFeature, index: number }>, renderedCount: number, sort: { key: string | null, dir: string }, filters: Map<string, Set<string>>, activeMenu: HTMLElement | null, activeMenuBtn: HTMLElement | null, documentClickHandler: ((event: MouseEvent) => void) | null }}
             */
            const state = {
                allFeatures: allFeatures.map((feature, index) => ({ feature, index })),
                filteredFeatures: [],
                renderedCount: 0,
                sort: { key: null, dir: 'default' },
                filters: new Map(),
                activeMenu: null,
                activeMenuBtn: null,
                documentClickHandler: null
            };

            const closeMenu = () => {
                if (state.activeMenu) state.activeMenu.remove();
                if (state.activeMenuBtn) state.activeMenuBtn.classList.remove('election-th-btn--open');
                if (state.documentClickHandler) {
                    document.removeEventListener('click', state.documentClickHandler);
                    state.documentClickHandler = null;
                }
                state.activeMenu = null;
                state.activeMenuBtn = null;
            };
            const updateFooter = () => {
                const visibleCount = state.filteredFeatures.length;
                const rendered = Math.min(state.renderedCount, visibleCount);
                if (visibleCount === 0) {
                    footer.textContent = `Showing 0 of ${state.allFeatures.length} features`;
                } else if (visibleCount === state.allFeatures.length) {
                    footer.textContent = rendered < visibleCount
                        ? `Showing ${rendered} of ${visibleCount} features (scroll for more)`
                        : `Showing all ${visibleCount} features`;
                } else {
                    footer.textContent = rendered < visibleCount
                        ? `Showing ${rendered} of ${visibleCount} filtered features from ${state.allFeatures.length} total (scroll for more)`
                        : `Showing all ${visibleCount} filtered features from ${state.allFeatures.length} total`;
                }
            };
            const renderVisibleRows = () => {
                const visible = state.filteredFeatures.slice(0, state.renderedCount);
                if (visible.length === 0) {
                    tbody.innerHTML = `<tr class="catalogue-detail__attr-tr"><td class="catalogue-detail__attr-td" colspan="${attrKeys.length}">No matching features</td></tr>`;
                } else {
                    tbody.innerHTML = visible.map((entry) => renderRow(entry)).join('');
                }
                updateFooter();
            };
            /** @param {string} key @param {ColumnKind} kind @returns {string[]} */
            const getUniqueValues = (key, kind) => {
                const values = new Map();
                state.allFeatures.forEach(({ feature }) => {
                    const raw = getFeatureValue(feature, key);
                    if (!values.has(raw)) values.set(raw, raw);
                });
                return [...values.values()].sort((a, b) => compareColumnValues(kind, a, b));
            };
            const applyState = () => {
                let visible = state.allFeatures.filter(({ feature }) => {
                    for (const [key, selected] of state.filters.entries()) {
                        if (!(selected instanceof Set) || selected.size === 0) continue;
                        if (!selected.has(getFeatureValue(feature, key))) return false;
                    }
                    return true;
                });

                if (state.sort.key && state.sort.dir !== 'default') {
                    const kind = inferColumnKind(state.sort.key);
                    visible = [...visible].sort((a, b) => {
                        const cmp = compareFeatures(a.feature, b.feature, /** @type {string} */ (state.sort.key), state.sort.dir, kind);
                        return cmp !== 0 ? cmp : (a.index - b.index);
                    });
                } else {
                    visible = [...visible].sort((a, b) => a.index - b.index);
                }

                state.filteredFeatures = visible;
                state.renderedCount = Math.min(renderBatchSize, state.filteredFeatures.length);
                renderVisibleRows();

                headers.forEach((th, idx) => {
                    const btn = /** @type {ViewElement | null} */ (th.querySelector('[data-table-filter-sort-btn]'));
                    if (!btn) return;
                    const key = /** @type {string} */ (attrKeys[idx]);
                    const filtered = state.filters.has(key) && (state.filters.get(key)?.size ?? 0) > 0;
                    const sorted = state.sort.key === key && state.sort.dir !== 'default';
                    btn.classList.toggle('election-th-btn--active', filtered || sorted);
                    if (sorted && state.sort.dir === 'asc') btn.innerHTML = '&#8593;';
                    else if (sorted && state.sort.dir === 'desc') btn.innerHTML = '&#8595;';
                    else btn.innerHTML = '&#8645;';
                });
            };
            /** @param {number} idx @param {HTMLElement} anchorBtn */
            const openMenuForColumn = (idx, anchorBtn) => {
                closeMenu();
                const key = /** @type {string} */ (attrKeys[idx]);
                const kind = inferColumnKind(key);
                const options = getUniqueValues(key, kind);
                const current = state.filters.get(key);
                const selected = new Set(current instanceof Set ? current : options);
                const menu = document.createElement('div');
                menu.className = 'election-filter-menu';
                menu.innerHTML = columnMenuHtml(kind);
                document.body.appendChild(menu);
                state.activeMenu = menu;
                state.activeMenuBtn = anchorBtn;
                anchorBtn.classList.add('election-th-btn--open');

                const rect = anchorBtn.getBoundingClientRect();
                const menuWidth = 248;
                const margin = 8;
                const scrollX = window.scrollX || window.pageXOffset || 0;
                const scrollY = window.scrollY || window.pageYOffset || 0;
                const preferredLeft = scrollX + rect.right - menuWidth;
                const maxLeft = scrollX + window.innerWidth - menuWidth - margin;
                menu.style.left = `${Math.max(scrollX + margin, Math.min(preferredLeft, maxLeft))}px`;

                const menuHeight = menu.offsetHeight || 320;
                const belowTop = scrollY + rect.bottom + 4;
                const aboveTop = scrollY + rect.top - menuHeight - 4;
                const viewportBottom = scrollY + window.innerHeight - margin;
                const viewportTop = scrollY + margin;
                const fitsBelow = belowTop + menuHeight <= viewportBottom;
                const fitsAbove = aboveTop >= viewportTop;
                menu.style.top = `${(fitsBelow || !fitsAbove) ? belowTop : aboveTop}px`;

                // Each is in the menu's markup.
                const valuesHost = /** @type {HTMLElement} */ (menu.querySelector('[data-role="values"]'));
                const renderValues = (needle = '') => {
                    const q = needle.trim().toLowerCase();
                    valuesHost.innerHTML = '';
                    options
                        .filter((v) => columnValueMatches(kind, v, q))
                        .forEach((raw) => {
                            const item = document.createElement('label');
                            item.className = 'election-filter-menu__value';
                            item.innerHTML = `<input type="checkbox" ${selected.has(raw) ? 'checked' : ''}><span>${this.escapeHtml(raw || '(Blank)')}</span>`;
                            const cb = /** @type {HTMLInputElement} */ (item.querySelector('input'));
                            cb.addEventListener('change', () => {
                                if (cb.checked) selected.add(raw);
                                else selected.delete(raw);
                            });
                            valuesHost.appendChild(item);
                        });
                };
                renderValues();

                const search = /** @type {HTMLInputElement | null} */ (menu.querySelector('.election-filter-menu__search'));
                search?.addEventListener('input', () => renderValues(search.value || ''));
                menu.addEventListener('click', (event) => {
                    const btn = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('button[data-action]'));
                    if (!btn) return;
                    const action = btn.dataset['action'];
                    if (action === 'sort-asc') {
                        state.sort.key = key;
                        state.sort.dir = 'asc';
                        applyState();
                        closeMenu();
                    } else if (action === 'sort-desc') {
                        state.sort.key = key;
                        state.sort.dir = 'desc';
                        applyState();
                        closeMenu();
                    } else if (action === 'reset-sort') {
                        state.sort.key = null;
                        state.sort.dir = 'default';
                        applyState();
                        closeMenu();
                    } else if (action === 'select-all') {
                        options.forEach((v) => selected.add(v));
                        renderValues(search?.value || '');
                    } else if (action === 'deselect-all') {
                        selected.clear();
                        renderValues(search?.value || '');
                    } else if (action === 'clear-filter') {
                        state.filters.delete(key);
                        applyState();
                        closeMenu();
                    } else if (action === 'apply') {
                        if (selected.size === 0 || selected.size === options.length) state.filters.delete(key);
                        else state.filters.set(key, new Set(selected));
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
            };

            headers.forEach((th, idx) => {
                const label = th.innerHTML;
                th.innerHTML = '';
                const wrap = document.createElement('div');
                wrap.className = 'election-th-controls';
                const labelSpan = document.createElement('span');
                labelSpan.className = 'election-th-label';
                labelSpan.innerHTML = label;
                wrap.appendChild(labelSpan);

                const actions = document.createElement('span');
                actions.className = 'election-th-actions';
                const menuBtn = document.createElement('button');
                menuBtn.type = 'button';
                menuBtn.className = 'election-th-btn';
                menuBtn.setAttribute('data-table-filter-sort-btn', '1');
                const columnName = labelSpan.textContent.trim();
                const menuLabel = columnName ? `Sort or filter by ${columnName}` : 'Sort or filter by this column';
                menuBtn.setAttribute('aria-label', menuLabel);
                menuBtn.setAttribute('title', menuLabel);
                menuBtn.innerHTML = '&#8645;';
                menuBtn.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (state.activeMenu && state.activeMenuBtn === menuBtn) closeMenu();
                    else openMenuForColumn(idx, menuBtn);
                });
                actions.appendChild(menuBtn);
                wrap.appendChild(actions);
                th.appendChild(wrap);
            });

            scrollContainer.addEventListener('scroll', () => {
                const scrollBottom = scrollContainer.scrollTop + scrollContainer.clientHeight;
                const threshold = scrollContainer.scrollHeight - 50;
                if (scrollBottom < threshold) return;
                if (state.renderedCount >= state.filteredFeatures.length) return;
                state.renderedCount = Math.min(state.renderedCount + renderBatchSize, state.filteredFeatures.length);
                renderVisibleRows();
            }, { passive: true });

            tbody.addEventListener('click', (event) => {
                const link = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('.catalogue-detail__attr-link'));
                if (link) {
                    event.preventDefault();
                    event.stopPropagation();
                    const detailId = link.dataset['featureDetailId'];
                    if (detailId) this.showFeatureDetailInCatalogue(detailId);
                    return;
                }

                const row = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('.catalogue-detail__attr-tr--interactive'));
                if (!row) return;
                const featureIndex = Number(row.dataset['featureIndex']);
                const featureName = row.dataset['featureName'] || '';
                const bbox = (row.dataset['featureBbox'] || '').split(',').map(Number).filter(Number.isFinite);
                const featureId = row.dataset['featureId'] || '';
                const feature = state.allFeatures.find((entry) => entry.index === featureIndex)?.feature;
                this.focusFeatureFromTable(
                    map,
                    feature,
                    Number.isFinite(featureIndex) ? featureIndex : featureId,
                    featureName,
                    bbox.length === 4 ? bbox : null
                );
            });

            applyState();

        } catch (err) {
            console.warn('[UIController] Failed to load attribute schema:', err);
            attrTableBody.innerHTML = `<div class="catalogue-detail__attr-error">Failed to load attributes</div>`;
        }
    }
}
