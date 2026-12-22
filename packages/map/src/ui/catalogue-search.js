/**
 * The catalogue's search box: its index of maps, elections and records, the results and their action strips.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import dataService, { resolveMapDownloadUrl } from '../data-service.js';
import { catalogueNextRequested } from '../catalogue/flag.js';
import { setHidden } from '../state-helpers.mjs';
import { pageType, recordPagePath } from '../../../ui/src/page-types.mjs';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller.js').UIControllerFields} UIControllerFields */
/** @typedef {import('../catalogue/catalogue-types.d.ts').CatalogueSearchRecord} CatalogueSearchRecord */
/** @typedef {import('../ui-controller-types.d.ts').MapRecord} MapRecord */
/** @typedef {import('../ui-controller-types.d.ts').HtmlRoot} HtmlRoot */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('../ui-controller-types.d.ts').ViewButton} ViewButton */
/** @typedef {import('../ui-controller-types.d.ts').FeatureSearchResult} FeatureSearchResult */
/** @typedef {import('../ui-controller-types.d.ts').BrowseItem} BrowseItem */

export class CatalogueSearchMethods {
    /** @param {unknown} value @this {UIControllerThis} */
    normalizeCatalogueSearchText(value) {
        return String(value || '')
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, ' ')
            .trim();
    }

    /** @param {string} kind @returns {Promise<BrowseItem[]>} @this {UIControllerThis} */
    async fetchCatalogueBrowseItems(kind) {
        if (this._catalogueSearchBrowseCache.has(kind)) return /** @type {Promise<BrowseItem[]>} */ (this._catalogueSearchBrowseCache.get(kind));
        const promise = fetch('data/browse/' + kind + '.json', { cache: 'force-cache' })
            .then(response => response.ok ? response.json() : { items: [] })
            .then(payload => Array.isArray(payload?.items) ? payload.items : [])
            .catch(() => []);
        this._catalogueSearchBrowseCache.set(kind, promise);
        return promise;
    }

    /** @param {string} kind @param {BrowseItem | null | undefined} item @this {UIControllerThis} */
    buildCatalogueSearchBrowseUrl(kind, item) {
        if (item?.browseUrl) return item.browseUrl;
        const slug = String(item?.slug || item?.id || item?.key || '').replace(/^(party|person|source):/, '');
        if (!slug) return '';
        // A record type with a page of its own (the page-types registry) links to that page (the
        // address that previews as the record when shared); the others stay in Browse's hash.
        return pageType(kind) ? recordPagePath(kind, slug) : '/browse/#/' + kind + '/' + encodeURIComponent(slug);
    }

    /** @param {Record<string, unknown> & { title?: unknown, name?: unknown, id?: string | undefined, subtitle?: unknown, category?: unknown, provider?: unknown, keywords?: unknown, constituencies?: unknown, parties?: unknown, shortName?: unknown, knownAliases?: unknown, type: string }} input @returns {CatalogueSearchRecord} @this {UIControllerThis} */
    makeCatalogueSearchRecord(input) {
        const title = String(input.title || input.name || input.id || '').trim();
        const subtitle = String(input.subtitle || input.category || '').trim();
        const provider = Array.isArray(input.provider) ? input.provider.join(', ') : String(input.provider || '').trim();
        const attributes = [];
        ['date', 'year', 'category', 'group', 'extent', 'status', 'description'].forEach(key => {
            const value = input[key];
            if (Array.isArray(value)) attributes.push(value.join(' '));
            else if (value !== undefined && value !== null) attributes.push(String(value));
        });
        if (Array.isArray(input.keywords)) attributes.push(input.keywords.join(' '));
        if (Array.isArray(input.constituencies)) attributes.push(input.constituencies.join(' '));
        if (Array.isArray(input.parties)) attributes.push(input.parties.map((/** @type {{ name?: string } | string} */ p) => /** @type {{ name?: string }} */ (p)?.name || p).join(' '));
        // A party is found by any of its names: "Official Unionist" finds the UUP (H8).
        if (input.shortName) attributes.push(String(input.shortName));
        if (Array.isArray(input.knownAliases)) attributes.push(input.knownAliases.join(' '));
        const text = [title, subtitle, provider, attributes.join(' ')].join(' ');
        return {
            ...input,
            title,
            subtitle,
            provider,
            searchText: this.normalizeCatalogueSearchText(text)
        };
    }

    /** @this {UIControllerThis} */
    async ensureCatalogueSearchIndex() {
        if (this._catalogueSearchIndex) return this._catalogueSearchIndex;
        if (!this._catalogueSearchIndexPromise) {
            /** @type {UIControllerFields['_catalogueSearchIndexPromise']} */ this._catalogueSearchIndexPromise = (async () => {
                /** @type {CatalogueSearchRecord[]} */
                const records = [];
                const allMaps = /** @type {MapRecord[]} */ (dataService.getAllMaps()).filter(map => !map.hidden);
                allMaps.forEach(map => {
                    records.push(this.makeCatalogueSearchRecord({
                        type: 'map',
                        id: map.id,
                        mapId: map.id,
                        title: map.name || map.id,
                        subtitle: this.renderMapProviderSummary(map),
                        provider: map.provider,
                        category: map.category,
                        group: map.group,
                        date: map.date || map['dateRange'],
                        keywords: map.keywords,
                        description: map.description,
                        status: map.status,
                        thumbId: map.cloneOf || map.id,
                        url: '/browse/maps/' + encodeURIComponent(map.id),
                        actionLabel: map.status === 'not yet converted' ? 'Open details' : 'Load map'
                    }));
                });

                const browseKinds = [
                    ['elections', 'election', 'Election'],
                    ['parties', 'party', 'Party / label'],
                    ['persons', 'person', 'Person'],
                    ['sources', 'source', 'Source']
                ];
                const browsePayloads = await Promise.all(/** @type {Array<[string, string, string]>} */ (browseKinds).map(async ([kind, type, typeLabel]) => /** @type {[string, string, string, BrowseItem[]]} */ ([kind, type, typeLabel, await this.fetchCatalogueBrowseItems(kind)])));
                browsePayloads.forEach(([kind, type, typeLabel, items]) => {
                    items.forEach(item => {
                        // A party label linked to no election is a ballot-paper description or an
                        // OCR variant ("Ulster Unionist Farmer"), and it crowded the party out of
                        // its own search (UX review 2026-10-31, H8).
                        if (type === 'party' && item.relatedElectionCount !== undefined && !(Number(item.relatedElectionCount) > 0)) return;
                        records.push(this.makeCatalogueSearchRecord({
                            ...item,
                            type,
                            typeLabel,
                            id: item.id || item.key || item.slug,
                            title: item.title || item.name || item.id,
                            subtitle: item.subtitle || item.category || '',
                            provider: item.provider,
                            category: item.category,
                            date: item.date,
                            year: item.year,
                            keywords: item.keywords,
                            description: item.description,
                            body: item.body,
                            electionBody: item.body,
                            electionDate: item.date,
                            thumbId: type === 'election' ? item.thumbnailMapId : null,
                            url: this.buildCatalogueSearchBrowseUrl(kind, item)
                        }));
                    });
                });
                /** @type {UIControllerFields['_catalogueSearchIndex']} */ this._catalogueSearchIndex = records;
                return records;
            })();
        }
        return this._catalogueSearchIndexPromise;
    }

    /** @param {FeatureSearchResult} result @returns {CatalogueSearchRecord} @this {UIControllerThis} */
    featureSearchResultToCatalogueRecord(result) {
        const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(result.mapId));
        const name = String(result.name || result.id || 'Unnamed feature');
        const rawFeatureId = result.id !== undefined && result.id !== null && String(result.id).trim() !== '' ? result.id : name;
        const featureId = String(rawFeatureId);
        const mapName = map?.name || result.mapId || 'Map feature';
        return this.makeCatalogueSearchRecord({
            type: 'feature',
            typeLabel: 'Feature',
            id: featureId,
            featureId,
            mapId: String(result.mapId || ''),
            title: name,
            subtitle: mapName,
            provider: map?.provider,
            category: map?.category,
            group: map?.group,
            bbox: Array.isArray(result.bbox) ? result.bbox : null,
            featureThumbnail: this.getFeatureThumbnailForResult(result, map, name)
        });
    }

    /**
     * @param {string} action
     * @param {string} label
     * @param {string} icon
     * @param {Record<string, unknown>} [dataset]
     * @param {{ disabled?: boolean, className?: string }} [options]
     * @this {UIControllerThis}
     */
    renderCatalogueSearchIconButton(action, label, icon, dataset = {}, options = {}) {
        /** @param {unknown} value */
        const esc = value => this.escapeHtml(value == null ? '' : String(value));
        const attrs = Object.entries(dataset)
            .filter(([, value]) => value !== undefined && value !== null)
            .map(([key, value]) => ` data-${key}="${esc(value)}"`)
            .join('');
        const disabled = options.disabled ? ' disabled' : '';
        const extraClass = options.className ? ' ' + esc(options.className) : '';
        return `<button type="button" class="btn btn--icon btn--xs catalogue-search__icon-btn${extraClass}" data-catalogue-search-action="${esc(action)}"${attrs} title="${esc(label)}" aria-label="${esc(label)}"${disabled}>${icon}</button>`;
    }

    /** @param {CatalogueSearchRecord} record @this {UIControllerThis} */
    renderCatalogueSearchActionStrip(record) {
        /** @param {unknown} value */
        const esc = value => this.escapeHtml(value == null ? '' : String(value));
        const copyIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
        const downloadIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';

        if (record.type === 'map' && record.mapId && record['actionLabel'] !== 'Open details') {
            const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(record.mapId));
            const isLoaded = this.onCheckMapLoaded ? !!this.onCheckMapLoaded(record.mapId) : false;
            const isVisible = this.onCheckMapVisible ? !!this.onCheckMapVisible(record.mapId) : isLoaded;
            const hasDownload = !!(map?.downloads?.fgb || map?.files?.fgb || map?.files?.geojson || this.getSourceDownloads(map || {}).length);
            return '<div class="catalogue-search__action-strip" data-search-kind="map" data-map-id="' + esc(record.mapId) + '">' +
                this.renderCatalogueSearchIconButton('toggle-map-visibility', isVisible ? 'Hide map' : 'Show map', this.getVisibilityButtonIcon(isVisible), { 'map-id': record.mapId }) +
                this.renderCatalogueSearchIconButton('toggle-map-load', isLoaded ? 'Unload map' : 'Load map', this.getLoadButtonIcon(isLoaded), { 'map-id': record.mapId }) +
                this.renderCatalogueSearchIconButton('copy-map-url', 'Copy map URL', copyIcon, { 'map-id': record.mapId }) +
                (hasDownload ? this.renderCatalogueSearchIconButton('download-map', 'Download map', downloadIcon, { 'map-id': record.mapId }) : '') +
            '</div>';
        }

        if (record.type === 'feature' && record.mapId) {
            const featureId = record.featureId || record.id;
            const bbox = Array.isArray(record.bbox) ? record.bbox.join(',') : '';
            // A feature record has its id, or the id of its search result.
            const isLoaded = this.onCheckFeatureLoaded ? !!this.onCheckFeatureLoaded(record.mapId, /** @type {string} */ (featureId)) : false;
            const isVisible = this.onCheckFeatureVisible ? !!this.onCheckFeatureVisible(record.mapId, /** @type {string} */ (featureId)) : isLoaded;
            const dataset = {
                'map-id': record.mapId,
                'feature-id': featureId,
                'feature-name': record.title,
                'feature-bbox': bbox
            };
            return '<div class="catalogue-search__action-strip" data-search-kind="feature" data-map-id="' + esc(record.mapId) + '" data-feature-id="' + esc(featureId) + '" data-feature-name="' + esc(record.title) + '" data-feature-bbox="' + esc(bbox) + '">' +
                this.renderCatalogueSearchIconButton('toggle-feature-visibility', isVisible ? 'Hide feature' : 'Show feature', this.getVisibilityButtonIcon(isVisible), dataset, { disabled: !isLoaded }) +
                this.renderCatalogueSearchIconButton('toggle-feature-load', isLoaded ? 'Unload feature' : 'Load feature', this.getLoadButtonIcon(isLoaded), dataset) +
                this.renderCatalogueSearchIconButton('copy-feature-url', 'Copy feature URL', copyIcon, dataset) +
                this.renderCatalogueSearchIconButton('download-feature', 'Download feature', downloadIcon, dataset) +
            '</div>';
        }

        if (record.type === 'election' && record['electionBody'] && record['electionDate']) {
            return '<button type="button" class="btn btn--sm btn--primary" data-catalogue-search-action="load-election" data-election-body="' + esc(record['electionBody']) + '" data-election-date="' + esc(record['electionDate']) + '">Open election layer</button>';
        }

        return '';
    }

    /** @param {ViewElement} button @this {UIControllerThis} */
    getCatalogueSearchFeaturePayload(button) {
        const bboxNums = (button.dataset['featureBbox'] || '').split(',').map(Number).filter(n => Number.isFinite(n));
        return {
            mapId: /** @type {string} */ (button.dataset['mapId']),
            featureId: /** @type {string} */ (button.dataset['featureId']),
            featureName: button.dataset['featureName'] || button.dataset['featureId'] || '',
            bbox: bboxNums.length === 4 ? bboxNums : null
        };
    }

    /** @param {string} mapId @param {string | number} featureId @param {string | null} featureName @this {UIControllerThis} */
    buildFeatureSearchShareUrl(mapId, featureId, featureName) {
        if (!mapId || !featureId) return null;
        const url = new URL(window.location.href);
        const params = new URLSearchParams(url.hash.replace(/^#/, ''));
        params.set('layers', mapId);
        params.set('featureMap', mapId);
        params.set('featureId', String(featureId));
        if (featureName) params.set('featureName', String(featureName));
        for (const key of ['lng', 'lat', 'zoom', 'z']) params.delete(key);
        url.hash = params.toString();
        return url.toString();
    }

    /** @param {ViewElement} button @param {{ showInfo?: boolean }} [options] @this {UIControllerThis} */
    async loadFeatureFromSearchButton(button, options = {}) {
        const { mapId, featureId, featureName, bbox } = this.getCatalogueSearchFeaturePayload(button);
        if (!mapId || !featureId) return null;
        const result = this.onLoadSingleFeature
            ? await this.onLoadSingleFeature(mapId, featureId, featureName, bbox, { isolate: true, showInfo: options.showInfo !== false })
            : null;
        if (!result && bbox) this.zoomToFeature(bbox, mapId, featureId, featureName);
        return result;
    }

    /**
     * Remove download controls for maps that have no deployed data file.
     *
     * Roughly 95% of catalogue records have no absolute data-file URL, so
     * without this sweep the catalogue renders hundreds of controls that
     * silently do nothing when clicked. Runs after each render; idempotent.
     */
    /** @param {HtmlRoot} [container] @this {UIControllerThis} */
    syncDownloadButtons(container = document) {
        container.querySelectorAll?.('.download-fgb-btn[data-map-id]').forEach(btn => {
            const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(btn.dataset['mapId']));
            const url = resolveMapDownloadUrl(map, (id) => dataService.getMapById(id));
            if (url) {
                setHidden(btn, false);
                btn.dataset['downloadUrl'] = url;
                const label = 'Download data file (FlatGeobuf)';
                btn.title = label;
                btn.setAttribute('aria-label', label);
            } else {
                setHidden(btn, true);
                btn.setAttribute('aria-hidden', 'true');
                btn.tabIndex = -1;
            }
        });
    }

    /** @param {HtmlRoot} [container] @this {UIControllerThis} */
    syncCatalogueSearchActionButtons(container = document) {
        container.querySelectorAll?.('.catalogue-search__action-strip[data-search-kind="map"]').forEach(strip => {
            const mapId = /** @type {string} */ (strip.dataset['mapId']);
            const isLoaded = this.onCheckMapLoaded ? !!this.onCheckMapLoaded(mapId) : false;
            const isVisible = this.onCheckMapVisible ? !!this.onCheckMapVisible(mapId) : isLoaded;
            const loadBtn = /** @type {ViewElement | null} */ (strip.querySelector('[data-catalogue-search-action="toggle-map-load"]'));
            if (loadBtn) {
                loadBtn.innerHTML = this.getLoadButtonIcon(isLoaded);
                loadBtn.title = isLoaded ? 'Unload map' : 'Load map';
                loadBtn.setAttribute('aria-label', loadBtn.title);
            }
            const visibilityBtn = /** @type {ViewElement | null} */ (strip.querySelector('[data-catalogue-search-action="toggle-map-visibility"]'));
            if (visibilityBtn) {
                visibilityBtn.innerHTML = this.getVisibilityButtonIcon(isVisible);
                visibilityBtn.title = isVisible ? 'Hide map' : 'Show map';
                visibilityBtn.setAttribute('aria-label', visibilityBtn.title);
            }
        });
        container.querySelectorAll?.('.catalogue-search__action-strip[data-search-kind="feature"]').forEach(strip => {
            const mapId = /** @type {string} */ (strip.dataset['mapId']);
            const featureId = /** @type {string} */ (strip.dataset['featureId']);
            const isLoaded = this.onCheckFeatureLoaded ? !!this.onCheckFeatureLoaded(mapId, featureId) : false;
            const isVisible = this.onCheckFeatureVisible ? !!this.onCheckFeatureVisible(mapId, featureId) : isLoaded;
            const loadBtn = /** @type {ViewElement | null} */ (strip.querySelector('[data-catalogue-search-action="toggle-feature-load"]'));
            if (loadBtn) {
                loadBtn.innerHTML = this.getLoadButtonIcon(isLoaded);
                loadBtn.title = isLoaded ? 'Unload feature' : 'Load feature';
                loadBtn.setAttribute('aria-label', loadBtn.title);
            }
            const visibilityBtn = /** @type {HTMLButtonElement | null} */ (strip.querySelector('[data-catalogue-search-action="toggle-feature-visibility"]'));
            if (visibilityBtn) {
                visibilityBtn.innerHTML = this.getVisibilityButtonIcon(isVisible);
                visibilityBtn.title = isVisible ? 'Hide feature' : 'Show feature';
                visibilityBtn.setAttribute('aria-label', visibilityBtn.title);
                visibilityBtn.disabled = !isLoaded;
            }
        });
    }
    /** @param {CatalogueSearchRecord} record @param {string[]} terms @param {string} normalizedQuery @param {Map<string, number>} [mapOrder] @this {UIControllerThis} */
    scoreCatalogueSearchRecord(record, terms, normalizedQuery, mapOrder) {
        if (!record?.searchText) return 0;
        const title = this.normalizeCatalogueSearchText(record.title);
        let score = 0;
        let matched = false;
        if (title === normalizedQuery) { score += 1000; matched = true; }
        if (title.startsWith(normalizedQuery)) { score += 650; matched = true; }
        if (record.searchText.includes(normalizedQuery)) { score += 240; matched = true; }
        terms.forEach(term => {
            if (!term) return;
            if (title.split(' ').includes(term)) { score += 170; matched = true; }
            else if (title.includes(term)) { score += 100; matched = true; }
            if (record.searchText.includes(term)) { score += 40; matched = true; }
        });
        // Relevance boosts below must never promote a record that matched nothing.
        // Without this gate every record scores at least typeBoost, so the whole
        // index is returned for any query and the empty state can never render.
        if (!matched) return 0;
        const mapKey = record.mapId || record.id;
        // A map's order key is a string: without one, has() was false.
        if (record.type === 'map' && mapKey !== undefined && mapOrder?.has(mapKey)) {
            score += Math.max(0, 450 - /** @type {number} */ (mapOrder.get(mapKey)));
        }
        /** @type {Record<string, number>} */
        const typeBoost = { map: 90, election: 85, feature: 80, party: 70, person: 60, source: 40 };
        score += typeBoost[record.type] || 0;
        return score;
    }

    /** @param {CatalogueSearchRecord} record @this {UIControllerThis} */
    renderCatalogueSearchResult(record) {
        /** @param {unknown} value */
        const esc = value => this.escapeHtml(value == null ? '' : String(value));
        const typeLabel = record.typeLabel || (/** @type {Record<string, string>} */ ({ map: 'Map', election: 'Election', feature: 'Feature', party: 'Party / label', person: 'Person', source: 'Source' })[record.type] || record.type || 'Result');
        let thumb = '';
        if (record.featureThumbnail?.url) thumb = '<img class="catalogue-search__thumbnail-img" src="' + esc(record.featureThumbnail.url) + '" loading="lazy" decoding="async" alt="">';
        else if (record.featureThumbnail) thumb = '<span class="catalogue-search__feature-thumb" aria-hidden="true">' + this._buildFeatureLocatorSvg(record.featureThumbnail.bbox, record.featureThumbnail.colour) + '</span>';
        else if (record['thumbSvg']) thumb = '<span class="catalogue-search__feature-thumb" aria-hidden="true">' + record['thumbSvg'] + '</span>';
        else if (record['thumbId']) thumb = this.renderThumbnailZone(/** @type {string} */ (record['thumbId']), 'catalogue-search__thumbnail-img', '48px');
        else if (record['colour']) thumb = '<span class="catalogue-search__colour-tab" style="background:' + esc(record['colour']) + '"></span>';
        else thumb = '<span class="catalogue-search__fallback-thumb" aria-hidden="true"></span>';

        const action = this.renderCatalogueSearchActionStrip(record);
        const detail = record.url ? '<a class="btn btn--sm btn--outline" href="' + esc(record.url) + '">Open details</a>' : '';
        const titleHtml = record.type === 'feature' && record.mapId
            ? '<button type="button" class="catalogue-search__title catalogue-search__title-link" data-catalogue-search-action="open-feature-detail" data-map-id="' + esc(record.mapId) + '" data-feature-id="' + esc(record.featureId || record.id) + '" data-feature-name="' + esc(record.title) + '" data-feature-bbox="' + esc(Array.isArray(record.bbox) ? record.bbox.join(',') : '') + '">' + esc(record.title) + '</button>'
            : '<h3 class="catalogue-search__title">' + esc(record.title) + '</h3>';
        const metaParts = [typeLabel, record.subtitle, record.provider].filter(Boolean);
        return '<article class="catalogue-search__result catalogue-search__result--' + esc(record.type || 'item') + '">' +
            '<div class="catalogue-search__thumb">' + thumb + '</div>' +
            '<div class="catalogue-search__body">' +
                '<div class="catalogue-search__type">' + esc(typeLabel) + '</div>' +
                titleHtml +
                '<div class="catalogue-search__meta">' + esc(metaParts.join(' - ')) + '</div>' +
            '</div>' +
            '<div class="catalogue-search__actions">' + action + detail + '</div>' +
        '</article>';
    }

    /** @param {string} query @param {{ mapResultIds?: unknown[], mapResultsProvider?: unknown }} [options] the app's search results (mapResultsProvider, the search itself, is not read here) @this {UIControllerThis} */
    async renderCatalogueSearchResults(query, options = {}) {
        if (catalogueNextRequested()) {
            /** @type {UIControllerFields['_catalogueSearchQuery']} */ this._catalogueSearchQuery = String(query || '').trim();
            const container = document.getElementById('catalogueFlatView');
            if (container && !this._catalogueBookView) await this._renderCatalogueNext(container, { query: this._catalogueSearchQuery });
            return [];
        }
        const normalizedQuery = this.normalizeCatalogueSearchText(query);
        /** @type {UIControllerFields['_catalogueSearchQuery']} */ this._catalogueSearchQuery = String(query || '').trim();
        const token = ++this._catalogueSearchToken;
        const container = document.getElementById('catalogueFlatView');
        if (!container) return [];
        if (!normalizedQuery) {
            this.clearCatalogueSearchResults({ render: true });
            return [];
        }
        this._applyCatalogueBookViewerChrome(false);
        container.classList.remove('catalogue-flat-view--book-viewer');
        container.classList.add('catalogue-flat-view--search');
        container.dataset['rendered'] = 'search';
        container.innerHTML = '<div class="catalogue-search"><div class="catalogue-search__summary">Searching...</div></div>';

        const mapResultIds = Array.isArray(options.mapResultIds) ? options.mapResultIds : [];
        const mapOrder = new Map(mapResultIds.map((id, index) => [String(id), index]));
        const [index, featureResults] = await Promise.all([
            this.ensureCatalogueSearchIndex(),
            normalizedQuery.length >= 2 ? this.searchFeatures(query).catch(() => []) : Promise.resolve([]),
            normalizedQuery.length >= 2 ? this.ensureFeatureThumbnailManifest().catch(() => null) : Promise.resolve(null)
        ]);
        if (token !== this._catalogueSearchToken || this.normalizeCatalogueSearchText(this._catalogueSearchQuery) !== normalizedQuery) return [];
        const terms = normalizedQuery.split(/\s+/).filter(Boolean);
        /** @type {Array<{ record: CatalogueSearchRecord, score: number }>} */
        const scored = [];
        index.forEach(record => {
            const score = this.scoreCatalogueSearchRecord(record, terms, normalizedQuery, mapOrder);
            if (score > 0) scored.push({ record, score });
        });
        featureResults.slice(0, 60).forEach(result => {
            const record = this.featureSearchResultToCatalogueRecord(result);
            // searchFeatures() has already matched these upstream, so a zero title
            // score is not evidence of a non-match; floor at 1 rather than dropping.
            const base = this.scoreCatalogueSearchRecord(record, terms, normalizedQuery, mapOrder);
            scored.push({ record, score: Math.max(base, 1) + 120 });
        });
        const deduped = new Map();
        scored.sort((a, b) => b.score - a.score).forEach(item => {
            const key = item.record.type === 'feature'
                ? `feature:${item.record.mapId || ''}:${item.record.featureId || item.record.id || item.record.title}`
                : item.record.type + ':' + (item.record.mapId || item.record.id || item.record.url || item.record.title);
            if (!deduped.has(key)) deduped.set(key, item.record);
        });
        const results = Array.from(deduped.values()).slice(0, 80);
        const resultHtml = results.length
            ? results.map(record => this.renderCatalogueSearchResult(record)).join('')
            : '<div class="catalogue-search__empty">No matching maps, elections, features, people, parties, or sources found.</div>';
        // T1-03: aria-live sat on this whole section, so every keystroke re-announced the
        // entire 80-result list concatenated without separators. It belongs on the summary
        // alone -- one short sentence -- with aria-atomic so it is read as a unit.
        container.innerHTML = '<section class="catalogue-search">' +
            '<div class="catalogue-search__summary" aria-live="polite" aria-atomic="true"><strong>' + results.length.toLocaleString() + '</strong> result' + (results.length === 1 ? '' : 's') + ' for <span>' + this.escapeHtml(query) + '</span></div>' +
            '<div class="catalogue-search__results">' + resultHtml + '</div>' +
        '</section>';
        this.bindFlatViewDelegates(container);
        this.hydrateLazyThumbnails(container);
        this.syncCatalogueSearchActionButtons(container);
        this.syncDownloadButtons(container);
        return results;
    }

    /** @this {UIControllerThis} */
    clearCatalogueSearchResults({ render = false } = {}) {
        /** @type {UIControllerFields['_catalogueSearchQuery']} */ this._catalogueSearchQuery = '';
        this._catalogueSearchToken += 1;
        const container = document.getElementById('catalogueFlatView');
        if (container) container.classList.remove('catalogue-flat-view--search');
        if (render) this.requestFlatViewRender({ ...(this._lastMapListOptions || {}) }, { defer: this.isMobile });
    }

    /** @param {ViewButton} button @this {UIControllerThis} */
    async handleCatalogueSearchAction(button) {
        const action = button.dataset['catalogueSearchAction'];
        const searchRoot = button.closest('.catalogue-search') || document;
        if ((action === 'load-map' || action === 'toggle-map-load') && button.dataset['mapId']) {
            button.disabled = true;
            try {
                const isLoaded = this.onCheckMapLoaded ? !!this.onCheckMapLoaded(button.dataset['mapId']) : false;
                if (isLoaded) await this.onMapUnload?.(button.dataset['mapId']);
                else await this.onMapLoad?.(button.dataset['mapId']);
            } finally {
                button.disabled = false;
                this.syncCatalogueSearchActionButtons(searchRoot);
            }
            return;
        }
        if (action === 'toggle-map-visibility' && button.dataset['mapId']) {
            const isLoaded = this.onCheckMapLoaded ? !!this.onCheckMapLoaded(button.dataset['mapId']) : false;
            if (isLoaded) this.onHideMap?.(button.dataset['mapId']);
            else await this.onMapLoad?.(button.dataset['mapId']);
            this.syncCatalogueSearchActionButtons(searchRoot);
            return;
        }
        if (action === 'copy-map-url' && button.dataset['mapId']) {
            this.copyMapUrl(button.dataset['mapId'], button);
            return;
        }
        if (action === 'download-map' && button.dataset['mapId']) {
            this.onDownloadFgb?.(button.dataset['mapId']);
            return;
        }
        if (action === 'load-election' && button.dataset['electionBody'] && button.dataset['electionDate']) {
            button.disabled = true;
            try {
                await this.onLoadElection?.(button.dataset['electionBody'], button.dataset['electionDate']);
            } finally {
                button.disabled = false;
            }
            return;
        }
        if ((action === 'zoom-feature' || action === 'toggle-feature-load') && button.dataset['mapId']) {
            const { mapId, featureId } = this.getCatalogueSearchFeaturePayload(button);
            const isLoaded = this.onCheckFeatureLoaded ? !!this.onCheckFeatureLoaded(mapId, featureId) : false;
            button.disabled = true;
            try {
                if (isLoaded) this.onPartialFeatureUnload?.(mapId, featureId);
                else await this.loadFeatureFromSearchButton(button);
            } finally {
                button.disabled = false;
                this.syncCatalogueSearchActionButtons(searchRoot);
            }
            return;
        }
        if (action === 'toggle-feature-visibility' && button.dataset['mapId']) {
            const { mapId, featureId } = this.getCatalogueSearchFeaturePayload(button);
            const isLoaded = this.onCheckFeatureLoaded ? !!this.onCheckFeatureLoaded(mapId, featureId) : false;
            if (!isLoaded) await this.loadFeatureFromSearchButton(button);
            else this.onPartialFeatureToggle?.(mapId, featureId);
            this.syncCatalogueSearchActionButtons(searchRoot);
            return;
        }
        if (action === 'copy-feature-url' && button.dataset['mapId']) {
            const { mapId, featureId, featureName } = this.getCatalogueSearchFeaturePayload(button);
            const shareUrl = this.buildFeatureSearchShareUrl(mapId, featureId, featureName);
            if (shareUrl) {
                navigator.clipboard.writeText(shareUrl).then(() => {
                    const originalTitle = button.getAttribute('title');
                    button.setAttribute('title', 'Copied!');
                    setTimeout(() => button.setAttribute('title', originalTitle || 'Copy feature URL'), 1500);
                    this.announce('Feature URL copied to clipboard');
                }).catch(err => console.error('[UIController] Failed to copy feature URL:', err));
            }
            return;
        }
        if (action === 'download-feature' && button.dataset['mapId']) {
            const result = await this.loadFeatureFromSearchButton(button, { showInfo: false });
            if (result?.feature) {
                const detailId = this.cacheFeatureDetailEntry(/** @type {MapRecord | undefined} */ (dataService.getMapById(button.dataset['mapId'])), result.feature, result.feature.featureName || button.dataset['featureName'], button.dataset['featureId']);
                this.downloadFeature(detailId, 'fgb');
            }
            this.syncCatalogueSearchActionButtons(searchRoot);
            return;
        }
        if (action === 'open-feature-detail' && button.dataset['mapId']) {
            const result = await this.loadFeatureFromSearchButton(button, { showInfo: false });
            if (result?.feature) {
                const detailId = this.cacheFeatureDetailEntry(/** @type {MapRecord | undefined} */ (dataService.getMapById(button.dataset['mapId'])), result.feature, result.feature.featureName || button.dataset['featureName'], button.dataset['featureId']);
                this.showFeatureDetailInCatalogue(detailId, true);
            }
            this.syncCatalogueSearchActionButtons(searchRoot);
        }
    }
}
