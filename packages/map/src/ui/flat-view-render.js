/**
 * The flat catalogue view's render: its sections, cards (c1Cards) and contents box.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import dataService from '../data-service.js';
import { formatElectionDate, shortBodyName } from '../election-utils.js';
import { catalogueNextRequested } from '../catalogue/flag.js';
import { countNoun } from '../../../core/src/format.js';
import { BODY_COLOURS, MAP_COLOURS } from '../views/colours.mjs';
import { lucideIcon, bookCategoryIcon } from './lucide-icons.mjs';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
// A derived kind, not state (architecture rule R7): written on each deferred anchor renderFlatView makes.
/** @typedef {'election-decade' | 'map-card' | 'books'} CatalogueTargetKind what a deferred catalogue anchor stands for (data-catalogue-target-kind) */
/** @typedef {import('../ui-controller.js').UIControllerFields} UIControllerFields */
/** @typedef {import('../data-service.js').Book} Book */
/** @typedef {import('../ui-controller-types.d.ts').MapRecord} MapRecord */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('../ui-controller-types.d.ts').ViewButton} ViewButton */
/** @typedef {import('../ui-controller-types.d.ts').MapListOptions} MapListOptions */
/** @typedef {import('../ui-controller-types.d.ts').ElectionCatalogueCard} ElectionCatalogueCard */
/** @typedef {import('../ui-controller-types.d.ts').FlatCard} FlatCard */
/** @typedef {import('../ui-controller-types.d.ts').FlatTocMerge} FlatTocMerge */
/** @typedef {import('../ui-controller-types.d.ts').FlatTocGroup} FlatTocGroup */

export class FlatViewRenderMethods {
    /** @param {MapListOptions} [options] @returns {Promise<true | void>} @this {UIControllerThis} */
    async renderFlatView(options = {}) {
        if (typeof window !== 'undefined' && window.__civgraphTest2) {
            const t = window.__civgraphTest2.flatRenders || (window.__civgraphTest2.flatRenders = []);
            if (t.length < 50) t.push(String(new Error().stack || '').split(String.fromCharCode(10)).slice(1, 7).join(' | '));
        }
        const container = document.getElementById('catalogueFlatView');
        if (!container) {
            // A render that does nothing and says nothing is how a wrong diagnosis
            // survives. On 2026-08-22 this returning silently was read as evidence that
            // the catalogue rendered nothing at all -- it was written up as a production
            // bug and reported as the highest-priority item on the backlog, and it was
            // not one. The container was simply being asked for before it existed.
            //
            // Warn rather than throw: a missing container is a real condition on pages
            // that legitimately have no catalogue, so failing hard would break them. But
            // it must leave a trace.
            console.warn('[catalogue] renderFlatView: #catalogueFlatView is not in the DOM; nothing rendered.');
            return;
        }
        if (catalogueNextRequested() && !this._catalogueBookView) {
            await this._renderCatalogueNext(container, /** @type {{ query?: string }} */ (options));
            return true;
        }
        if (this.shouldDeferMobileCatalogueRender()) {
            this.renderDeferredMobileCatalogueShell();
            return;
        }
        const renderToken = Symbol('flat-render');
        /** @type {UIControllerFields['_flatRenderToken']} */ this._flatRenderToken = renderToken;
        await Promise.all([this.ensureThumbnailManifest(), this.ensureFeatureCountManifest()]);
        if (this._flatRenderToken !== renderToken) return;
        const activeSearchQuery = String(this._catalogueSearchQuery || /** @type {HTMLInputElement | null} */ (document.getElementById('searchInput'))?.value || '').trim();
        if (activeSearchQuery) {
            await this.renderCatalogueSearchResults(activeSearchQuery);
            return;
        }
        const singleSectionCatalogue = Boolean(this.singleSectionFlatCatalogue);
        const activeSectionKey = singleSectionCatalogue
            ? (options.flatSectionKey ?? this._flatActiveSectionKey ?? null)
            : null;
        if (singleSectionCatalogue) {
            /** @type {UIControllerFields['_flatActiveSectionKey']} */ this._flatActiveSectionKey = activeSectionKey;
        }
        const boundedMobileCatalogue = !singleSectionCatalogue && this.shouldUseBoundedMobileCatalogue(options);

        if (this._catalogueBookView) {
            const book = dataService.getBookById(this._catalogueBookView.bookId);
            if (!book) {
                /** @type {UIControllerFields['_catalogueBookView']} */ this._catalogueBookView = null;
                this._applyCatalogueBookViewerChrome(false);
            } else {
                let markdownText = '';
                if (this._catalogueBookView.format === 'markdown') {
                    try {
                        markdownText = await this._getBookMarkdownText(book);
                    } catch (err) {
                        console.error('[UIController] Failed to load book markdown:', err);
                        markdownText = 'This text could not be loaded.';
                    }
                }

                this._applyCatalogueBookViewerChrome(true);
                container.classList.add('catalogue-flat-view--book-viewer');
                container.innerHTML = this._renderCatalogueBookViewer(book, /** @type {{ bookId: string, format: string }} */ (this._catalogueBookView).format, markdownText);
                container.dataset['rendered'] = 'true';
                this.hydrateLazyThumbnails(container);

                container.querySelector('[data-book-view-close]')?.addEventListener('click', () => {
                    this.showCatalogueListView(true);
                });
                // The viewer's format switches are buttons.
                /** @type {NodeListOf<ViewButton>} */ (container.querySelectorAll('[data-book-view-format]')).forEach((btn) => {
                    btn.addEventListener('click', () => {
                        if (btn.disabled) return;
                        this.openCatalogueBookViewer(book.id, btn.dataset['bookViewFormat'] || 'pdf');
                    });
                });

                this.updateCatalogueHomeButton();
                return;
            }
        }

        this._applyCatalogueBookViewerChrome(false);
        container.classList.remove('catalogue-flat-view--book-viewer');

        const allClasses = dataService.getAllClasses() || [];
        const classById = new Map(allClasses.map(cls => [cls.id, cls]));
        const mapById = new Map((/** @type {MapRecord[]} */ ((dataService.maps?.maps) || [])).map(map => [map.id, map]));

        // Flat mode map C1 cards, in the exact order requested.
        /** @type {FlatCard[]} */
        const c1Cards = [
            // ── Historic Geographies ──
            { id: 'flat-townlands', name: 'Townlands', years: '', extent: 'Ireland', mapIds: ['all-ireland-townlands'] },
            { id: 'flat-civil-parishes', name: 'Civil Parishes', years: '', extent: 'Ireland', classIds: ['ireland-civil-parishes'], thumbMapId: 'civil-parishes-by-province' },
            { id: 'flat-baronies', name: 'Baronies', years: '', extent: 'Ireland', mapIds: ['baronies-all-ireland-ungeneralised', 'baronies-all-ireland'] },
            { id: 'flat-counties', name: 'Counties (Ireland)', years: '1899-1977', extent: 'Ireland', classIds: ['ni-counties'] },
            { id: 'flat-provinces', name: 'Provinces', years: '1899-1955', extent: 'Ireland', classIds: ['ireland-provinces'], mapIds: ['tailte-province-boundaries-generalised-20m'] },
            { id: 'flat-polities', name: 'Polities', years: '', extent: '', mapIds: ['ni-1921', 'roi-1938'] },
            // ── Topography ──
            { id: 'flat-place-names', name: 'Place Names (Northern Ireland)', years: '', extent: 'Northern Ireland', mapIds: ['place-names-gazetteer'] },
            { id: 'flat-street-names', name: 'Street Names (Northern Ireland)', years: '', extent: 'Northern Ireland', mapIds: ['streetnames-gazetteer'] },
            { id: 'flat-tailte-physical', name: 'Physical Features (Republic of Ireland, Tailte Éireann)', years: '', extent: 'Republic of Ireland', thumbMapId: 'tailte-lakes-reservoirs', mapIds: ['tailte-boundaries-seawater-area', 'tailte-boundaries-seawater-line', 'tailte-coast', 'tailte-high-water-mark', 'tailte-hydro-nodes', 'tailte-lakes-reservoirs', 'tailte-mountains', 'tailte-reservoirs', 'tailte-shore', 'tailte-vegetation-areas', 'tailte-water', 'tailte-watercourse-start-end-points', 'tailte-waterfalls', 'tailte-low-water-mark'] },
            { id: 'flat-tailte-transport', name: 'Transport Network (Republic of Ireland, Tailte Éireann)', years: '', extent: 'Republic of Ireland', thumbMapId: 'tailte-roads', mapIds: ['tailte-airfield-area', 'tailte-airports', 'tailte-border-exits-entrances', 'tailte-ferry-crossing', 'tailte-main-harbours', 'tailte-motorway-access-exit-points', 'tailte-other-harbours', 'tailte-rail-network', 'tailte-railway-stations', 'tailte-road-rail-intersections', 'tailte-road-interchanges', 'tailte-road-intersections', 'tailte-roads', 'tailte-runways', 'tailte-ferry-station'] },
            // Was a Tailte grab-bag: Gaeltacht, NUTS 2, NUTS 3 and provinces all sat here purely
            // because Tailte published them together, while the catalogue already had a card for
            // each of those subjects. They now sit with their own kind; rural areas has nowhere
            // to go yet and keeps this card alive on its own.
            { id: 'flat-tailte-regions', name: 'Regions & Boundaries (Republic of Ireland, Tailte Éireann)', years: '', extent: 'Republic of Ireland', mapIds: ['tailte-rural-areas'] },
            { id: 'flat-tailte-settlements', name: 'Settlements & Names (Republic of Ireland, Tailte Éireann)', years: '', extent: 'Republic of Ireland', mapIds: ['tailte-centres-of-population', 'tailte-geographical-names', 'tailte-settlements-generalised-20m'] },
            { id: 'flat-tailte-built', name: 'Heritage & Infrastructure (Republic of Ireland, Tailte Éireann)', years: '', extent: 'Republic of Ireland', mapIds: ['tailte-heritage', 'tailte-power-plant'] },
            { id: 'flat-tailte-hvd', name: 'High Value Datasets (Republic of Ireland, Tailte Éireann)', years: '', extent: 'Republic of Ireland', mapIds: ['tailte-hvd-rail-points', 'tailte-hvd-water-single-stream', 'tailte-hvd-locales', 'tailte-hvd-building-groups', 'tailte-hvd-rail-network-segment', 'tailte-hvd-way-points', 'tailte-hvd-way-gdf2', 'tailte-hvd-sites', 'tailte-hvd-cadastral-parcels-leasehold', 'tailte-hvd-water-points'] },
            { id: 'flat-seas', name: 'Seas (2023) (These islands)', years: '2023', extent: 'These islands', mapIds: ['britain-ireland-seas'] },
            { id: 'flat-islands', name: 'Islands', years: '', extent: '', mapIds: ['ireland-island'] },
            { id: 'flat-rivers', name: 'Rivers (2016) (Northern Ireland)', years: '2016', extent: 'Northern Ireland', mapIds: ['rivers-2016'] },
            // ── Local Government ──
            { id: 'flat-lgds', name: 'Local Government Districts (Northern Ireland) (1973-)', years: '1972-2022', extent: 'Northern Ireland', classIds: ['ni-lgds'],
              // OSNI's own 1993 LGD layers; without a card they formed a second "Local
              // Government Districts" row (the category's name) with the trusts below.
              mapIds: ['osni-open-data-50k-boundaries-local-government-districts-1993', 'osni-open-data-largescale-boundaries-local-government-districts-1993'] },
            // Three local-authority cards, split by jurisdiction and partition. The
            // pre-partition set is all-Ireland: before 1921 there was one system, created
            // by the Local Government (Ireland) Act 1898 and effective from 1899, which is
            // why that card's range opens earlier than its earliest map.
            { id: 'flat-ireland-local-authorities-pre-partition', name: 'Local Authorities (Ireland, pre-partition)', years: '1899-1920', extent: 'Ireland', classIds: ['ireland-local-authorities-pre-partition'] },
            { id: 'flat-roi-local-authorities', name: 'Local Authorities (Republic of Ireland)', years: '1921-2019', extent: 'Republic of Ireland', classIds: ['roi-local-authorities'] },
            // Its own card: without one it fell into the catch-all for the category and was
            // titled "Local Government Districts", a second row of that name holding a
            // Republic of Ireland layer.
            { id: 'flat-roi-municipal-districts', name: 'Municipal Districts (Republic of Ireland)', years: '2019', extent: 'Republic of Ireland', classIds: ['roi-municipal-districts'] },
            { id: 'flat-admin-counties', name: 'Local Authorities (Northern Ireland) (1921)', years: '1921', extent: 'Northern Ireland', classIds: ['ni-admin-counties'] },
            { id: 'flat-admin-areas', name: 'Administrative Areas (Northern Ireland) (1920-1973)', years: '1921-1969', extent: 'Northern Ireland', classIds: ['ni-admin-areas'] },
            { id: 'flat-elb', name: 'Education and Library Boards (Northern Ireland)', years: '1984-1993', extent: 'Northern Ireland', classIds: ['ni-elb'] },
            { id: 'flat-hsct', name: 'Health and Social Care Trusts (Northern Ireland) (2007)', years: '2007', extent: 'Northern Ireland', mapIds: ['hsct-2007', 'ni-health-trust-boundaries'] },
            { id: 'flat-roi-garda-areas', name: 'An Garda Síochána Areas (Republic of Ireland)', years: '2011', extent: 'Republic of Ireland', classIds: ['roi-garda-areas'] },
            { id: 'flat-roi-gaeltacht', name: 'Gaeltacht Areas (Republic of Ireland)', years: '1926-1982', extent: 'Republic of Ireland', classIds: ['roi-gaeltacht'],
              mapIds: ['tailte-gaeltacht-boundaries-ungeneralised', 'tailte-gaeltacht-boundaries-generalised-20m', 'tailte-gaeltacht-language-planning-area-boundaries-ungeneralised', 'tailte-gaeltacht-language-planning-area-boundaries-generalised-20m'] },
            // ── District-level Electoral Units ──
            { id: 'flat-roi-lea', name: 'Local Electoral Areas (Republic of Ireland)', years: '2008', extent: 'Republic of Ireland', classIds: ['roi-lea'] },
            { id: 'flat-deas', name: 'District Electoral Areas (1973-)', years: '1972-2012', extent: 'Northern Ireland', classIds: ['ni-deas'] },
            { id: 'flat-county-eds', name: 'County Electoral Divisions (Northern Ireland)', years: '1921-1969', extent: 'Northern Ireland', classIds: ['ni-county-eds'] },
            { id: 'flat-dublin-electoral-counties', name: 'Dublin Electoral Counties (1985)', years: '1985', extent: 'Ireland', classIds: ['roi-dublin-electoral-counties'] },
            // ── Wards & Electoral Divisions ──
            { id: 'flat-wards', name: 'Wards (Northern Ireland) (1973-)', years: '1972-2022', extent: 'Northern Ireland', classIds: ['ni-wards'] },
            { id: 'flat-deds', name: 'District Electoral Divisions (Northern Ireland) (1920-1973)', years: '1912-1969', extent: 'Northern Ireland', classIds: ['ni-deds'] },
            { id: 'flat-eds-pre-partition', name: 'District Electoral Divisions/Wards (Ireland, pre-partition)', years: '1911-1919', extent: 'Ireland',
              mapIds: ['eds-1911', 'eds-1912', 'eds-1914', 'eds-1915', 'eds-1919-04-01'] },
            { id: 'flat-roi-deds', name: 'Electoral Divisions', years: '1921-2019', extent: 'Republic of Ireland',
              mapIds: [
                  'eds-roi-1921-05-03', 'eds-roi-1931', 'eds-roi-1936',
                  'eds-roi-1941', 'eds-roi-1942', 'eds-roi-1943', 'eds-roi-1944', 'eds-roi-1946',
                  'eds-roi-1950', 'eds-roi-1953', 'eds-roi-1954', 'eds-roi-1955', 'eds-roi-1957', 'eds-roi-1965',
                  'eds-roi-1966', 'eds-roi-1970',
                  'eds-1971', 'eds-1977', 'eds-1980', 'eds-1983', 'eds-roi-1985',
                  'eds-1986', 'eds-1994', 'eds-1997', 'eds-2019'
              ] },
            { id: 'flat-nra', name: 'Neighbourhood Renewal Areas (Northern Ireland)', years: '', extent: 'Northern Ireland', mapIds: ['nra'] },
            { id: 'flat-eoni-polling', name: 'EONI Polling Stations', years: '', extent: 'Northern Ireland',
              mapIds: ['eoni-polling-stations'] },
            // ── Settlements & Built-Up Areas ──
            { id: 'flat-settlements', name: 'Settlements', years: '2005-2015', extent: 'Northern Ireland', classIds: ['ni-settlements'] },
            { id: 'flat-settlements-roi', name: 'Settlements', years: '2011-2015', extent: 'Republic of Ireland', classIds: ['roi-settlements'] },
            { id: 'flat-roi-legal-towns', name: 'Legal Towns and Cities (Republic of Ireland)', years: '2011', extent: 'Republic of Ireland', classIds: ['roi-legal-towns'] },
            { id: 'flat-tailte-builtup', name: 'TÉ Built-Up Areas', years: '', extent: 'Ireland',
              mapIds: ['tailte-built-up-1m', 'tailte-built-up-points-250k'] },
            { id: 'flat-cso-urban', name: 'CSO Urban Areas (2022)', years: '2022', extent: 'Republic of Ireland',
              mapIds: ['cso-urban-areas-2022'] },
            // ── Census Geographies ──
            { id: 'flat-cso-eds', name: 'CSO Electoral Divisions (Republic of Ireland) (2006-)', years: '2006-2022', extent: 'Republic of Ireland', mapIds: ['eds-2006', 'eds-2022'] },
            { id: 'flat-small-census', name: 'Small Census Units (Northern Ireland) (2001-present)', years: '2001-2021', extent: 'Northern Ireland', classIds: ['ni-small-census'] },
            { id: 'flat-roi-small-census', name: 'Small Census Units (Republic of Ireland)', years: '2011-2022', extent: 'Republic of Ireland', classIds: ['roi-small-census'] },
            { id: 'flat-super-census', name: 'Super Census Units (Northern Ireland) (2001-present)', years: '2001-2021', extent: 'Northern Ireland', classIds: ['ni-super-census'], mapIds: ['wards-2001'] },
            { id: 'flat-ttwa', name: 'Travel To Work Areas (Northern Ireland) (2007-present)', years: '2007-2011', extent: 'Northern Ireland', classIds: ['ni-ttwa'] },
            { id: 'flat-census-grid', name: 'Census Grid (2021) (Northern Ireland)', years: '2021', extent: 'Northern Ireland', mapIds: ['census-grid-2021'] },
            { id: 'flat-nuts2', name: 'NUTS 2 Regions (Ireland)', years: '2011', extent: 'Ireland', mapIds: ['nuts-2-all-ireland', 'nuts-2-roi', 'tailte-nuts2-boundaries-ungeneralised'] },
            { id: 'flat-nuts3', name: 'NUTS 3 Regions (2003) (Northern Ireland)', years: '2003', extent: 'Northern Ireland', mapIds: ['nuts-3', 'tailte-nuts3-boundaries-generalised-20m'] },
            // ── Constituencies ──
            { id: 'flat-eu-parliament', name: 'European Parliament Constituencies (1979-)', years: '1979-2024', extent: 'Ireland', classIds: ['eu-parliament'] },
            { id: 'flat-uk-parliament', name: 'UK Parliamentary Constituencies (1885-)', years: '1885-2023', extent: 'Ireland / Northern Ireland', classIds: ['pre-1921-pcs', 'ni-pcs'] },
            { id: 'flat-dail', name: 'Dáil Éireann Constituencies (1923-)', years: '1923-2023', extent: 'Republic of Ireland', classIds: ['roi-dail'] },
            { id: 'flat-ni-parliament', name: 'Parliament of Northern Ireland Constituencies (1920-1973)', years: '1920-1969', extent: 'Northern Ireland', classIds: ['ni-parliament'] },
            { id: 'flat-assembly-areas', name: 'Assembly Areas (1998-)', years: '1995-2023', extent: 'Northern Ireland', classIds: ['ni-assembly'] },
            { id: 'flat-assembly-1982', name: 'Assembly Constituencies (1982)', years: '1982', extent: 'Northern Ireland', classIds: ['ni-assembly-1982'] },
            { id: 'flat-con-conv', name: 'Constitutional Convention Constituencies (1975)', years: '1975', extent: 'Northern Ireland', classIds: ['ni-constitutional-convention'] },
            { id: 'flat-assembly-1973', name: 'Assembly Constituencies (1973)', years: '1970', extent: 'Northern Ireland', classIds: ['ni-assembly-1973'] },
            { id: 'flat-forum', name: 'Forum Constituencies (1996)', years: '1995', extent: 'Northern Ireland', classIds: ['ni-forum'] },
            { id: 'flat-referendum', name: 'Referendum Counting Areas (1975-)', years: '1973-2016', extent: 'Northern Ireland', classIds: ['ni-referendum-areas'] },
            // ── Census 2021 Data (Northern Ireland) ──
            {
                id: 'flat-data-2021-population', name: 'Data - Census 2021: Usual resident population', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-population-lgd',
                    'data-2021-population-dea',
                    'data-2021-population-ward',
                    'data-2021-population-settlement',
                    'data-2021-population-sdz',
                    'data-2021-population-dz'
                ]
            },
            {
                id: 'flat-data-2021-population-density', name: 'Data - Census 2021: Population density', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-population-density-lgd',
                    'data-2021-population-density-dea',
                    'data-2021-population-density-sdz',
                    'data-2021-population-density-dz'
                ]
            },
            {
                id: 'flat-data-2021-households', name: 'Data - Census 2021: Total households', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-households-lgd',
                    'data-2021-households-dea',
                    'data-2021-households-ward',
                    'data-2021-households-settlement',
                    'data-2021-households-sdz',
                    'data-2021-households-dz'
                ]
            },
            {
                id: 'flat-data-2021-household-size', name: 'Data - Census 2021: Average household size', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-household-size-lgd',
                    'data-2021-household-size-dea',
                    'data-2021-household-size-ward',
                    'data-2021-household-size-settlement',
                    'data-2021-household-size-sdz',
                    'data-2021-household-size-dz'
                ]
            },
            {
                id: 'flat-data-2021-female-share', name: 'Data - Census 2021: Female population share', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-female-share-lgd',
                    'data-2021-female-share-ward',
                    'data-2021-female-share-settlement'
                ]
            },
            {
                id: 'flat-data-2021-born-in-ni', name: 'Data - Census 2021: Born in Northern Ireland', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-born-in-ni-lgd',
                    'data-2021-born-in-ni-ward',
                    'data-2021-born-in-ni-settlement'
                ]
            },
            {
                id: 'flat-data-2021-irish-knowledge', name: 'Data - Census 2021: Some ability in Irish', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-irish-knowledge-lgd',
                    'data-2021-irish-knowledge-ward',
                    'data-2021-irish-knowledge-settlement'
                ]
            },
            {
                id: 'flat-data-2021-ulster-scots-knowledge', name: 'Data - Census 2021: Some ability in Ulster-Scots', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-ulster-scots-knowledge-lgd',
                    'data-2021-ulster-scots-knowledge-ward',
                    'data-2021-ulster-scots-knowledge-settlement'
                ]
            },
            {
                id: 'flat-data-2021-religion-catholic', name: 'Data - Census 2021: Religion (% Catholic)', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-religion-catholic-lgd',
                    'data-2021-religion-catholic-ward',
                    'data-2021-religion-catholic-settlement'
                ]
            },
            {
                id: 'flat-data-2021-catholic-background', name: 'Data - Census 2021: Catholic community background', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-catholic-background-lgd',
                    'data-2021-catholic-background-ward',
                    'data-2021-catholic-background-settlement'
                ]
            },
            {
                id: 'flat-data-2021-limiting-condition', name: 'Data - Census 2021: Day-to-day activities limited', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-limiting-condition-lgd',
                    'data-2021-limiting-condition-ward',
                    'data-2021-limiting-condition-settlement'
                ]
            },
            {
                id: 'flat-data-2021-unpaid-care', name: 'Data - Census 2021: Provides unpaid care', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-unpaid-care-lgd',
                    'data-2021-unpaid-care-ward',
                    'data-2021-unpaid-care-settlement'
                ]
            },
            {
                id: 'flat-data-2021-no-car', name: 'Data - Census 2021: Households with no car or van', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-no-car-lgd',
                    'data-2021-no-car-ward',
                    'data-2021-no-car-settlement'
                ]
            },
            {
                id: 'flat-data-2021-owner-occupied', name: 'Data - Census 2021: Owner-occupied households', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-owner-occupied-lgd',
                    'data-2021-owner-occupied-ward',
                    'data-2021-owner-occupied-settlement'
                ]
            },
            {
                id: 'flat-data-2021-social-rented', name: 'Data - Census 2021: Social-rented households', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-social-rented-lgd',
                    'data-2021-social-rented-ward',
                    'data-2021-social-rented-settlement'
                ]
            },
            {
                id: 'flat-data-2021-private-rented', name: 'Data - Census 2021: Private-rented households', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-private-rented-lgd',
                    'data-2021-private-rented-ward',
                    'data-2021-private-rented-settlement'
                ]
            },
            {
                id: 'flat-data-2021-no-quals', name: 'Data - Census 2021: No qualifications', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-no-quals-lgd',
                    'data-2021-no-quals-ward',
                    'data-2021-no-quals-settlement'
                ]
            },
            {
                id: 'flat-data-2021-level-4-plus', name: 'Data - Census 2021: Level 4+ qualifications', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-level-4-plus-lgd',
                    'data-2021-level-4-plus-ward',
                    'data-2021-level-4-plus-settlement'
                ]
            },
            {
                id: 'flat-data-2021-unemployed', name: 'Data - Census 2021: Unemployed', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-unemployed-lgd',
                    'data-2021-unemployed-ward',
                    'data-2021-unemployed-settlement'
                ]
            },
            {
                id: 'flat-data-2021-work-from-home', name: 'Data - Census 2021: Work mainly at or from home', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-work-from-home-lgd',
                    'data-2021-work-from-home-ward',
                    'data-2021-work-from-home-settlement'
                ]
            },
            // ── Heritage & Built Environment ──
            {
                id: 'flat-historic-sites',
                name: 'Historic Sites',
                years: '',
                extent: 'Ireland',
                mapIds: [
                    'historic-bullaun-stones',
                    'historic-crannog',
                    'historic-ringfort-cashel',
                    'historic-ringfort-rath',
                    'historic-ringfort-unclassified',
                    'historic-rock-scribing',
                    'historic-standing-stones',
                    'historic-wedge-tomb'
                ]
            },
            {
                id: 'flat-catholic-parishes',
                name: 'Catholic Parishes',
                years: '2011',
                extent: 'Dublin',
                mapIds: ['catholic-dublin-parishes']
            },
            {
                id: 'flat-catholic-dioceses',
                name: 'Catholic Dioceses',
                years: '',
                extent: 'Ireland',
                mapIds: ['catholic-dioceses']
            },
            { id: 'flat-hed-heritage', name: 'Heritage Sites', years: '', extent: 'Northern Ireland',
              mapIds: [
                  'hed-listed-buildings', 'hed-scheduled-monument-areas', 'hed-sites-and-monuments',
                  'hed-defence-heritage', 'hed-industrial-heritage',
                  'ni-listed-buildings', 'ni-scheduled-monument-areas', 'ni-defence-heritage', 'ni-industrial-heritage'
              ] },
            { id: 'flat-glpr', name: 'NI Government Land & Property Register (snapshots)', years: '2020-2023', extent: 'Northern Ireland',
              mapIds: [
                  'glpr-2020-03', 'glpr-2021-03', 'glpr-2021-08',
                  'glpr-2021-09', 'glpr-2021-12', 'glpr-2022-04', 'glpr-2023-04'
              ] },
            { id: 'flat-peacelines', name: 'Peacelines (Northern Ireland)', years: '', extent: 'Northern Ireland', mapIds: ['peacelines'] },
            { id: 'flat-roi-planning', name: 'ROI National Planning Applications', years: '', extent: 'Republic of Ireland',
              mapIds: ['roi-national-planning-applications'] },
            // ── Environment, Water & Geology ──
            {
                id: 'flat-designated-sites', name: 'Designated & Protected Sites (NIEA)', years: '', extent: 'Northern Ireland',
                mapIds: [
                    'designated-aonb',
                    'designated-assi',
                    'designated-nnr',
                    'designated-ramsar',
                    'designated-sac',
                    'designated-spa',
                    'designated-whs',
                    'designated-lca'
                ]
            },
            {
                id: 'flat-hills-mountains-britain-ireland',
                name: 'Britain and Ireland Hills and Mountains',
                years: '2026',
                extent: 'Britain and Ireland',
                classIds: ['dobih-britain-ireland-hills-and-mountains'],
                thumbMapId: 'dobih-v18-4'
            },
            {
                id: 'flat-hills-mountains-ireland',
                name: 'Ireland Hills and Mountains',
                years: '2026',
                extent: 'Ireland',
                classIds: ['dobih-ireland-hills-and-mountains'],
                thumbMapId: 'dobih-v18-4-arderins'
            },
            {
                id: 'flat-hills-mountains-england-wales',
                name: 'England and Wales Hills and Mountains',
                years: '2026',
                extent: 'England and Wales',
                classIds: ['dobih-england-wales-hills-and-mountains'],
                thumbMapId: 'dobih-v18-4-nuttalls'
            },
            {
                id: 'flat-hills-mountains-scotland',
                name: 'Scotland Hills and Mountains',
                years: '2026',
                extent: 'Scotland',
                classIds: ['dobih-scotland-hills-and-mountains'],
                thumbMapId: 'dobih-v18-4-munros'
            },
            {
                id: 'flat-habitat-networks', name: 'Habitat Networks (Ulster Wildlife)', years: '2020-2021', extent: 'Northern Ireland',
                mapIds: [
                    'habitat-coastal-grouped',
                    'habitat-woodland-grouped',
                    'habitat-grassland-grouped',
                    'habitat-wetland-grouped',
                    'habitat-bog',
                    'habitat-deciduous-woodland',
                    'habitat-ancient-semi-natural-woodland',
                    'habitat-fen',
                    'habitat-heath',
                    'habitat-lake',
                    'habitat-pond',
                    'habitat-river',
                    'habitat-reedbed',
                    'habitat-acid-grassland',
                    'habitat-calcareous-grassland',
                    'habitat-lowland-meadow',
                    'habitat-purple-moor-grass',
                    'habitat-traditional-orchard',
                    'habitat-wood-pasture-parkland',
                    'habitat-coastal-sand-dune',
                    'habitat-coastal-saltmarsh',
                    'habitat-coastal-vegetated-shingle',
                    'habitat-maritime-cliff-slope',
                    'habitat-limestone-pavement'
                ]
            },
            { id: 'flat-niea-extra', name: 'NIEA Catchments, Waste & Water Bodies', years: '2013-2021', extent: 'Northern Ireland',
              mapIds: [
                  'niea-catchment-stakeholder-groups', 'niea-local-management-areas',
                  'niea-river-segments', 'niea-transitional-water-bodies',
                  'niea-landfill-sites-2013', 'niea-landfill-sites-2014', 'niea-landfill-sites-2015',
                  'niea-landfill-sites-2016', 'niea-landfill-sites-2017', 'niea-waste-sites-2021'
              ] },
            { id: 'flat-ni-mineral', name: 'NI Mineral & Mining Licences', years: '', extent: 'Northern Ireland',
              mapIds: ['ni-mineral-prospecting-licences', 'ni-mining-leases'] },
            { id: 'flat-ni-livestock', name: 'NI Livestock Density (DAERA)', years: '', extent: 'Northern Ireland',
              mapIds: [
                  'ni-livestock-bovine', 'ni-livestock-caprine', 'ni-livestock-ovine',
                  'ni-livestock-porcine', 'ni-livestock-poultry'
              ] },
            {
                id: 'flat-water-quality', name: 'Water Quality and Hydrology', years: '', extent: 'Northern Ireland',
                mapIds: [
                    'wq-surface-water-bodies-2015',
                    'wq-wfd-river-water-bodies',
                    'wq-wfd-monitoring-sites',
                    'wq-lake-water-bodies',
                    'wq-groundwater-bodies',
                    'wq-groundwater-dwpa',
                    'wq-surface-dwpa',
                    'wq-agricultural-critical-risk',
                    'wq-network-contribution',
                    'wq-river-quality-1990-2018',
                    'wq-aquatroll-realtime',
                    'wq-ni-water-drinking'
                ]
            },
            {
                id: 'flat-rwq-parameters', name: 'River Water Quality 1990–2018 - by parameter', years: '1990-2018', extent: 'Northern Ireland',
                mapIds: [
                    'wq-rwq-ph',
                    'wq-rwq-dissolved-oxygen',
                    'wq-rwq-biochemical-oxygen-demand',
                    'wq-rwq-ammonia',
                    'wq-rwq-nitrate',
                    'wq-rwq-nitrite',
                    'wq-rwq-dissolved-iron',
                    'wq-rwq-dissolved-copper',
                    'wq-rwq-dissolved-zinc',
                    'wq-rwq-suspended-solids',
                    'wq-rwq-conductivity',
                    'wq-rwq-alkalinity',
                    'wq-rwq-soluble-phosphorus'
                ]
            },
            { id: 'flat-rbd', name: 'River Basin Districts (2016) (Northern Ireland)', years: '2016', extent: 'Northern Ireland', mapIds: ['river-basin-districts'] },
            { id: 'flat-river-basins', name: 'River Basins (2016) (Northern Ireland)', years: '2016', extent: 'Northern Ireland', mapIds: ['river-basins'] },
            { id: 'flat-opw-flood', name: 'OPW Flood Extents', years: '2018-2021', extent: 'Ireland',
              mapIds: [
                  'opw-coastal-flood-extents-2021-current',
                  'opw-nifm-river-flood-extents-current',
                  'opw-fsu-catchments-gauged',
                  'rivers-coastal-flood-2018'
              ] },
            { id: 'flat-gsi', name: 'Geological Survey Ireland - Bedrock & Karst', years: '', extent: 'Republic of Ireland',
              mapIds: [
                  'gsi-bedrock-boreholes-50k', 'gsi-karst-data',
                  'gsi-groundwater-flooding-low', 'gsi-groundwater-flooding-medium'
              ] },
            {
                id: 'flat-gsni-bedrock', name: 'GSNI Bedrock and Surface Geology', years: '', extent: 'Northern Ireland',
                mapIds: [
                    'gsni-bedrock-geology-polygons-250k',
                    'gsni-bedrock-geology-lines-250k',
                    'gsni-superficial-geology-polygons-250k',
                    'gsni-mineral-resources',
                    'gsni-core-cuttings-register'
                ]
            },
            {
                id: 'flat-tellus-geochem', name: 'Tellus Stream Sediments and Soils', years: '2005-2008', extent: 'Northern Ireland',
                mapIds: [
                    'gsni-tellus-stream-sediments-xrf',
                    'gsni-tellus-stream-sediments-xrf-set2',
                    'gsni-tellus-stream-sediments-au-pge',
                    'gsni-tellus-stream-sediments-boron',
                    'gsni-tellus-stream-waters-icp',
                    'gsni-tellus-rural-soil-a-xrf',
                    'gsni-tellus-rural-soil-a-aqua-regia',
                    'gsni-tellus-rural-soil-s-aqua-regia',
                    'gsni-tellus-rural-soil-s-near-total',
                    'gsni-tellus-rural-soil-s-fire-assay'
                ]
            },
            {
                id: 'flat-tellus-airborne', name: 'Tellus Airborne Geophysics', years: '2005-2008', extent: 'Northern Ireland',
                mapIds: [
                    'tellus-mag-tmi',
                    'tellus-mag-rtp',
                    'tellus-mag-rtp-tilt',
                    'tellus-em-3khz',
                    'tellus-em-14khz',
                    'tellus-rad-k',
                    'tellus-rad-u',
                    'tellus-rad-th',
                    'tellus-rad-total',
                    'tellus-rad-ternary'
                ]
            },
            {
                id: 'flat-tellus-raw', name: 'Tellus Airborne - raw flight-line data', years: '2005-2008', extent: 'Northern Ireland',
                mapIds: ['tellus-mag-raw', 'tellus-em-raw', 'tellus-rad-raw']
            },
            { id: 'flat-tellus-flightlines', name: 'Tellus Airborne Survey - Flight Lines', years: '2005-2008', extent: 'Northern Ireland',
              mapIds: ['tellus-flight-tracks'] },
            {
                id: 'flat-noise', name: 'Environmental Noise (END 2017)', years: '2017', extent: 'Northern Ireland',
                mapIds: [
                    'env-noise-agglomeration-lden',
                    'env-noise-major-roads-lden',
                    'env-noise-major-rail-lden'
                ]
            },
            {
                id: 'flat-copernicus-dem',
                name: 'Copernicus 30m DEM (Ireland)',
                years: '',
                extent: 'Ireland',
                mapIds: ['copernicus-dem-30m-ireland']
            },
            {
                id: 'flat-secondary',
                name: 'Secondary maps',
                years: '',
                extent: '',
                mapIds: [
                    'highlands-above-199m',
                    'highlands-without-settlements',
                    'west-bann-sperrins',
                    'east-west-bann',
                    'uninhabited-highlands',
                    'major-river-basins'
                ]
            },
            // ── Roads, Transport & Public Safety ──
            { id: 'flat-railways', name: 'Railways', years: '', extent: 'Northern Ireland', mapIds: ['railways-network'] },
            { id: 'flat-transport-lines', name: 'Transport Lines (Roads and Railways)', years: '', extent: 'Northern Ireland', mapIds: ['transport-lines-road-rail'] },
            // DfI's years run April to March: each file is a financial year (read from the data, 28 Nov 2026).
            { id: 'flat-dfi-pothole', name: 'NI DfI Pothole Enquiries (2014/15-2021/22)', years: '2014/15-2021/22', extent: 'Northern Ireland',
              mapIds: [
                  'dfi-pothole-enquiries-2014', 'dfi-pothole-enquiries-2015',
                  'dfi-pothole-enquiries-2016', 'dfi-pothole-enquiries-2017',
                  'dfi-pothole-enquiries-2018', 'dfi-pothole-enquiries-2019',
                  'dfi-pothole-enquiries-2020', 'dfi-pothole-enquiries-2021',
                  'roads-pothole-enquiries'
              ] },
            { id: 'flat-dfi-surface', name: 'NI DfI Road Surface Defects (2008/09-2021/22)', years: '2008/09-2021/22', extent: 'Northern Ireland',
              mapIds: [
                  'dfi-surface-defects-2008', 'dfi-surface-defects-2010', 'dfi-surface-defects-2011',
                  'dfi-surface-defects-2012', 'dfi-surface-defects-2013', 'dfi-surface-defects-2014',
                  'dfi-surface-defects-2015', 'dfi-surface-defects-2016', 'dfi-surface-defects-2017',
                  'dfi-surface-defects-2018', 'dfi-surface-defects-2019', 'dfi-surface-defects-2020',
                  'dfi-surface-defects-2021'
              ] },
            {
                id: 'flat-transport-defects', name: 'Carriageway and Footway Surface Defects', years: '2021', extent: 'Northern Ireland',
                mapIds: ['transport-carriageway-defects-2021']
            },
            { id: 'flat-dfi-borders-crossings', name: 'NI Border Crossings & Pedestrian Crossings (DfI)', years: '2018', extent: 'Northern Ireland',
              mapIds: [
                  'dfi-border-crossings-2018-lines', 'dfi-border-crossings-2018-points',
                  'dfi-pedestrian-crossings', 'roads-border-crossings-2018', 'roads-pedestrian-crossings'
              ] },
            { id: 'flat-belfast-cycle', name: 'Belfast Cycle Network', years: '', extent: 'Northern Ireland',
              mapIds: ['belfast-cycle-network'] },
            { id: 'flat-translink', name: 'Translink (NI Public Transport)', years: '2024', extent: 'Northern Ireland',
              mapIds: [
                  'translink-bus-stops-2024', 'translink-metro-glider-routes',
                  'translink-rail-stations', 'translink-rail-halts', 'translink-rail-platforms',
                  'translink-rail-bridges', 'translink-rail-culverts', 'translink-rail-signal-posts',
                  'translink-ulsterbus-goldliner-routes'
              ] },
            { id: 'flat-tii', name: 'TII Transport Infrastructure (ROI National Roads)', years: '2011-2016', extent: 'Republic of Ireland',
              mapIds: [
                  'tii-national-road-network', 'tii-collision-rates-2011-2013',
                  'tii-collision-rates-2014-2016', 'tii-luas-stops',
                  'tii-marker-plates', 'tii-traffic-counter-locations',
                  'tii-wim-sensor-locations'
              ] },
            { id: 'flat-psni-collisions', name: 'PSNI Collisions (2013-2018)', years: '2013-2018', extent: 'Northern Ireland',
              mapIds: [
                  'psni-collisions-2013', 'psni-collisions-2014', 'psni-collisions-2015',
                  'psni-collisions-2016', 'psni-collisions-2017', 'psni-collisions-2018'
              ] },
            // ── Surveys & Reference Maps ──
            {
                id: 'flat-osni-coverage', name: 'OSNI Map Sheet Coverage Grids and Benchmarks', years: '', extent: 'Northern Ireland',
                mapIds: [
                    'osni-coverage-grid-10k',
                    'osni-coverage-grid-50k',
                    'osni-benchmarks'
                ]
            },
            {
                id: 'flat-osni-rasters', name: 'OSNI Printed Raster Maps', years: '', extent: 'Northern Ireland',
                mapIds: [
                    'osni-mid-scale-raster',
                    'osni-streetmaps',
                    'osni-eire-thuaidh',
                    'osni-1m-county-boundaries',
                    'osni-1m-infrastructure',
                    'osni-1m-locations',
                    'osni-1m-natural-environment',
                    'osni-1m-parliamentary'
                ]
            },
            {
                id: 'flat-osni-sixinch', name: 'OSNI Historical Six-Inch Maps', years: '1829-1862', extent: 'Northern Ireland',
                mapIds: [
                    'osni-sixinch-edition-1',
                    'osni-sixinch-edition-2'
                ]
            },
            // ── Local Authority Open Data ──
            { id: 'flat-dcc', name: 'Dublin City Council - Open Data', years: '', extent: 'Republic of Ireland',
              mapIds: [
                  'dcc-accessible-parking-spaces', 'dcc-adult-learning-centres',
                  'dcc-allotments-and-community-gardens', 'dcc-beaches',
                  'dcc-bike-parking-stands', 'dcc-bleeperbike',
                  'dcc-coach-parking', 'dcc-community-centres',
                  'dcc-dcc-public-bin-locations', 'dcc-dcc-public-cycle-parking-stands',
                  'dcc-development-plan-dcc-2022-2028', 'dcc-dublin-canvas-public-art',
                  'dcc-dublin-city-council-traffic-poles-with-cctv',
                  'dcc-dublin-city-council-variable-message-signs',
                  'dcc-dublin-city-libraries', 'dcc-dublin-fire-brigade-stations-dublin-region',
                  'dcc-dublin-metropolitan-area-existing-protected-cycle-infrastructure-2025',
                  'dcc-dublin-public-cycle-parking-facilities', 'dcc-dublinbikes-api',
                  'dcc-electoral-divisions', 'dcc-eligible-entities-for-wifi',
                  'dcc-enterprise-centres', 'dcc-fire-stations',
                  'dcc-galleries-exhibition-spaces-open-studios', 'dcc-garda-station',
                  'dcc-heritage-sites-historic-monuments-and-government-buildings',
                  'dcc-journey-times-across-dublin-city-from-dublin-city-council-traffic-departments-trips-system',
                  'dcc-local-authority-offices', 'dcc-moby-bikes',
                  'dcc-museums-and-archives',
                  'dcc-noise-maps-from-traffic-sources-in-dublin-city-council',
                  'dcc-parking-meters-location-tariffs-and-zones-in-dublin-city',
                  'dcc-parks-and-open-spaces', 'dcc-parks-gardens-and-public-spaces',
                  'dcc-pedestrian-and-cycle-counter-api-for-dublin-region',
                  'dcc-places-of-worship', 'dcc-public-artworks-in-dublin-city',
                  'dcc-public-toilets', 'dcc-record-protected-structures',
                  'dcc-skateboard-parks', 'dcc-sport-pitches-and-facilities',
                  'dcc-street-lighting-dublin-city', 'dcc-swimming-pools',
                  'dcc-theatres-arts-centres-performance-spaces',
                  'dcc-traffic-signal-sites-juctions',
                  'dcc-traffic-signals-and-scats-sites-locations',
                  'dcc-universities-and-colleges', 'dcc-wifi4eu-access-points'
              ] },
            { id: 'flat-dlr', name: 'Dún Laoghaire-Rathdown - Open Data', years: '', extent: 'Republic of Ireland',
              mapIds: [
                  'dlr-access-points-to-main-parks', 'dlr-accessible-parking-bays',
                  'dlr-administrative-area', 'dlr-bicycle-counter-locations',
                  'dlr-bicycle-maintenance-stands', 'dlr-bicycle-parking-stands',
                  'dlr-boundary-plan-areas', 'dlr-bridges',
                  'dlr-burial-grounds', 'dlr-cherrywood-adapted-planning-scheme',
                  'dlr-coco-markets', 'dlr-core-bus-corridors',
                  'dlr-council-allotments', 'dlr-council-offices',
                  'dlr-derelict-sites-register', 'dlr-development-plans',
                  'dlr-dlr-arts-venues', 'dlr-dlr-decarbonising-zone',
                  'dlr-dlr-development-plan-2016-2022-zoning-objectives',
                  'dlr-dlr-public-lighting', 'dlr-dlr-residential-land-availability',
                  'dlr-dlr-river-and-bathing-water-sample-points', 'dlr-dlr-roads-schedule',
                  'dlr-dlr-unfinished-housing', 'dlr-ed-boundaries',
                  'dlr-existing-conservation-areas', 'dlr-golf-courses',
                  'dlr-industrial-heritage-survey-sites', 'dlr-institutional-lands',
                  'dlr-land-use-zoning', 'dlr-leisure-centres',
                  'dlr-libraries',
                  'dlr-main-parks', 'dlr-mews-development',
                  'dlr-muga', 'dlr-parking-meters',
                  'dlr-playgrounds', 'dlr-proposed-education-sites',
                  'dlr-protected-structures', 'dlr-public-art',
                  'dlr-public-ev-charging-points', 'dlr-public-toilets',
                  'dlr-record-of-monuments-and-place', 'dlr-right-of-way',
                  'dlr-sculpture-trail', 'dlr-skateboard-parks',
                  'dlr-spacefinder-app-locations', 'dlr-specific-local-objectives-point',
                  'dlr-specific-local-objectives-polygon', 'dlr-speed-signs',
                  'dlr-strategic-land-reserve', 'dlr-tennis-clubs',
                  'dlr-the-metals',
                  'dlr-transport', 'dlr-traveller-accommodation',
                  'dlr-tree-preservation-orders', 'dlr-trees-and-woodlands',
                  'dlr-trim-trails', 'dlr-views-prospects',
                  'dlr-wifi4eu-access-points'
              ] },
            { id: 'flat-sdcc', name: 'South Dublin County Council - Open Data', years: '', extent: 'Republic of Ireland',
              mapIds: ['sdcc-bicycle-parking-stands', 'sdcc-monthly-river-quality-data-sdcc1'] },
            { id: 'flat-fingal', name: 'Fingal - Open Data', years: '', extent: 'Republic of Ireland',
              mapIds: ['fingal-polling-station-data', 'fingal-trees'] },
            // ── LiDAR & 3D ──
            { id: 'flat-lidar-pointclouds', name: 'LiDAR Point Clouds (3D)', years: '2019-2022', extent: 'Northern Ireland',
              mapIds: ['ni-lidar-a26-pointcloud', 'ni-lidar-newry-pointcloud', 'ni-lidar-york-street-pointcloud', 'ni-lidar-sept2022-northcoast-pointcloud', 'ni-lidar-march2022-northcoast-pointcloud'] },
            { id: 'flat-ni-lidar-dem', name: 'NI LiDAR Elevation Models (3D)', years: '2008-2021', extent: 'Ireland',
              mapIds: ['ireland-terrain-3d', 'ni-lidar-1m-3d', 'ni-lidar-armagh-dungannon-coalisland-3d', 'ni-lidar-ballycastle-3d', 'ni-lidar-ballyclare-3d', 'ni-lidar-ballygalley-3d', 'ni-lidar-ballygowan-3d', 'ni-lidar-ballymena-3d', 'ni-lidar-ballynahinch-3d', 'ni-lidar-ballynavally-3d', 'ni-lidar-banbridge-3d', 'ni-lidar-bangor-3d', 'ni-lidar-blackwater-3d', 'ni-lidar-bushmills-3d', 'ni-lidar-camowen-3d', 'ni-lidar-carrickfergus-3d', 'ni-lidar-carryduff-3d', 'ni-lidar-castlederg-3d', 'ni-lidar-castlereagh-3d', 'ni-lidar-clady-3d', 'ni-lidar-cloghmills-3d', 'ni-lidar-coleraine-portstewart-portrush-3d', 'ni-lidar-cookstown-3d', 'ni-lidar-cullybackey-3d', 'ni-lidar-cushendall-3d', 'ni-lidar-downpatrick-3d', 'ni-lidar-dunmurry-3d', 'ni-lidar-east-belfast-3d', 'ni-lidar-foyle-3d', 'ni-lidar-killyleagh-3d', 'ni-lidar-larne-3d', 'ni-lidar-limavady-3d', 'ni-lidar-lisburn-3d', 'ni-lidar-lowerbann-3d', 'ni-lidar-maghera-3d', 'ni-lidar-magherafelt-3d', 'ni-lidar-newcastle-3d', 'ni-lidar-newry-3d', 'ni-lidar-newtownabbey-3d', 'ni-lidar-newtownards-3d', 'ni-lidar-newtownstewart-3d', 'ni-lidar-omagh-3d', 'ni-lidar-portadown-3d', 'ni-lidar-randalstown-3d', 'ni-lidar-stonyford-3d', 'ni-lidar-strabane-3d', 'ni-lidar-tandragee-3d', 'ireland-terrain-3d-grey', 'ni-lidar-1m-3d-grey', 'ni-lidar-armagh-dungannon-coalisland-3d-grey', 'ni-lidar-ballycastle-3d-grey', 'ni-lidar-ballyclare-3d-grey', 'ni-lidar-ballygalley-3d-grey', 'ni-lidar-ballygowan-3d-grey', 'ni-lidar-ballymena-3d-grey', 'ni-lidar-ballynahinch-3d-grey', 'ni-lidar-ballynavally-3d-grey', 'ni-lidar-banbridge-3d-grey', 'ni-lidar-bangor-3d-grey', 'ni-lidar-blackwater-3d-grey', 'ni-lidar-bushmills-3d-grey', 'ni-lidar-camowen-3d-grey', 'ni-lidar-carrickfergus-3d-grey', 'ni-lidar-carryduff-3d-grey', 'ni-lidar-castlederg-3d-grey', 'ni-lidar-castlereagh-3d-grey', 'ni-lidar-clady-3d-grey', 'ni-lidar-cloghmills-3d-grey', 'ni-lidar-coleraine-portstewart-portrush-3d-grey', 'ni-lidar-cookstown-3d-grey', 'ni-lidar-cullybackey-3d-grey', 'ni-lidar-cushendall-3d-grey', 'ni-lidar-downpatrick-3d-grey', 'ni-lidar-dunmurry-3d-grey', 'ni-lidar-east-belfast-3d-grey', 'ni-lidar-foyle-3d-grey', 'ni-lidar-killyleagh-3d-grey', 'ni-lidar-larne-3d-grey', 'ni-lidar-limavady-3d-grey', 'ni-lidar-lisburn-3d-grey', 'ni-lidar-lowerbann-3d-grey', 'ni-lidar-maghera-3d-grey', 'ni-lidar-magherafelt-3d-grey', 'ni-lidar-newcastle-3d-grey', 'ni-lidar-newry-3d-grey', 'ni-lidar-newtownabbey-3d-grey', 'ni-lidar-newtownards-3d-grey', 'ni-lidar-newtownstewart-3d-grey', 'ni-lidar-omagh-3d-grey', 'ni-lidar-portadown-3d-grey', 'ni-lidar-randalstown-3d-grey', 'ni-lidar-stonyford-3d-grey', 'ni-lidar-strabane-3d-grey', 'ni-lidar-tandragee-3d-grey'] }
        ];

        const censusDataCards = c1Cards.filter(card => String(card.id || '').startsWith('flat-data-2021-'));
        if (censusDataCards.length > 0) {
            /** @type {string[]} */
            const mergedMapIds = [];
            const seenCensusMapIds = new Set();
            censusDataCards.forEach(card => {
                (card.mapIds || []).forEach(mapId => {
                    if (!seenCensusMapIds.has(mapId)) {
                        seenCensusMapIds.add(mapId);
                        mergedMapIds.push(mapId);
                    }
                });
            });
            const firstCensusIndex = c1Cards.findIndex(card => String(card.id || '').startsWith('flat-data-2021-'));
            for (let i = c1Cards.length - 1; i >= 0; i -= 1) {
                if (String(c1Cards[i]?.id || '').startsWith('flat-data-2021-')) c1Cards.splice(i, 1);
            }
            c1Cards.splice(Math.max(0, firstCensusIndex), 0, {
                id: 'flat-data-2021-census-data-ni',
                name: 'Census Data',
                years: '2021',
                extent: 'Northern Ireland',
                mapIds: mergedMapIds,
                thumbMapId: mergedMapIds[0] || 'data-2021-population-lgd'
            });
        }

        // NOTHING RENDERABLE SHOULD BE UNREACHABLE. Every card above names its rows
        // explicitly, so a layer added to the catalogue appears nowhere until someone
        // remembers to edit this file too. That is exactly how the Ward/DED composites for
        // 1941-1943 and 1985 stayed invisible while fully converted, tiled and served from
        // the CDN -- and they were not alone: 180 other renderable layers had no row at all,
        // including the OSNI reference sheets, six townland layers, the 1884 and 1918
        // parliamentary constituencies, and 97 bulk-imported Open Data Ireland sets.
        //
        // Listing those 180 by hand would fix today and drift again by next month. Instead
        // anything with data that no card above claims is grouped by its own category and
        // appended. The explicit cards keep full control of ordering and presentation; this
        // only guarantees that a layer cannot be reachable by the renderer and invisible in
        // the catalogue at the same time.
        //
        // Stubs are deliberately excluded. 131 catalogue entries are placeholders for
        // material not yet digitised, with no files, variants or members; they cannot draw
        // anything, so giving them a row would advertise maps that do not exist.
        const claimedMapIds = new Set();
        c1Cards.forEach(card => {
            (card.mapIds || []).forEach(id => claimedMapIds.add(id));
            (card.classIds || []).forEach(classId => {
                ((classById.get(classId) || {}).maps || []).forEach(id => claimedMapIds.add(id));
            });
        });
        const allCatalogueMaps = /** @type {MapRecord[]} */ ((dataService.maps?.maps) || []);
        // A variant is reached through its parent's row and never gets one of its own.
        const variantMapIds = new Set();
        allCatalogueMaps.forEach(map => (map.variants || []).forEach(v => v.id && variantMapIds.add(v.id)));
        const categoryNameById = new Map(((dataService.maps?.categories) || []).map(c => [c.id, c.name]));
        /** @type {Map<string, string[]>} */
        const unclaimedByCategory = new Map();
        allCatalogueMaps.forEach(map => {
            if (map.hidden || claimedMapIds.has(map.id) || variantMapIds.has(map.id)) return;
            const hasData = Object.keys(map.files || {}).length
                || (map.variants || []).length
                || (map.members || []).length
                || map.chunked;
            if (!hasData) return;
            const key = map.category || 'other';
            if (!unclaimedByCategory.has(key)) unclaimedByCategory.set(key, []);
            /** @type {string[]} */ (unclaimedByCategory.get(key)).push(map.id);
        });
        // The card KEEPS its category's name, because the table of contents groups cards by
        // name -- stripBracketParts(card.name) matched against the section member lists --
        // so renaming it to 'More Electoral Divisions' silently moved it out of the Wards &
        // Electoral Divisions section it belongs in. Where that collides with an existing
        // card of the same name, the subtitle distinguishes them instead.
        // A category whose name is exactly an existing card's joins that card instead: the
        // catalogue showed two 'Townlands' rows and two 'Townlands' cards, the second a
        // 'Further layers' card holding the 1844 townlands and the council and OSNI 50k
        // townland layers, which are the same subject and belong on the one card.
        const cardByName = new Map(c1Cards.map(card => [String(card.name || ''), card]));
        [...unclaimedByCategory.entries()].forEach(([categoryId, mapIds]) => {
            const home = cardByName.get(String(categoryNameById.get(categoryId) || categoryId));
            if (!home) return;
            home.mapIds = [...(home.mapIds || []), ...mapIds.filter(id => !(home.mapIds || []).includes(id))];
            unclaimedByCategory.delete(categoryId);
        });
        const existingCardNames = new Set(c1Cards.map(card => String(card.name || '')));
        [...unclaimedByCategory.entries()]
            .sort((a, b) => b[1].length - a[1].length || String(a[0]).localeCompare(String(b[0])))
            .forEach(([categoryId, mapIds]) => {
                const years = mapIds
                    .map(id => this.getYear(mapById.get(id)?.date))
                    .filter(Boolean)
                    .map(Number)
                    .filter(Number.isFinite)
                    .sort((a, b) => a - b);
                const span = years.length
                    ? (years[0] === years[years.length - 1] ? `${years[0]}` : `${years[0]}-${years[years.length - 1]}`)
                    : '';
                const baseName = categoryNameById.get(categoryId) || String(categoryId);
                c1Cards.push({
                    id: `flat-uncarded-${String(categoryId).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
                    name: baseName,
                    years: span,
                    extent: existingCardNames.has(baseName) ? 'Further layers' : '',
                    mapIds
                });
            });

        /** @type {ElectionCatalogueCard[]} */
        let electionCatalogueCards = [];
        try {
            electionCatalogueCards = this.onBuildElectionCatalogueCards ? await this.onBuildElectionCatalogueCards() : [];
        } catch (err) {
            console.error('[UI] Failed to build flat-view election cards:', err);
            electionCatalogueCards = [];
        }

        // One card per decade, from the newest down to the oldest election there is. The
        // list was written out by hand and stopped at the 1880s, so the 1801-1879 Irish
        // Westminster results, once added, had no card to open.
        const electionYears = electionCatalogueCards
            .map(c => parseInt(String(c.date).slice(0, 4), 10))
            .filter(Number.isFinite);
        const newestDecade = Math.floor(Math.max(new Date().getFullYear(), ...electionYears) / 10) * 10;
        const oldestDecade = electionYears.length ? Math.floor(Math.min(...electionYears) / 10) * 10 : 1880;
        /** @type {Array<{ id: string, name: string, from: number, to: number }>} */
        const decadeDefs = [];
        for (let from = newestDecade; from >= oldestDecade; from -= 10) {
            decadeDefs.push({ id: `flat-elections-${from}s`, name: `${from}s`, from, to: from + 9 });
        }

        /** @param {string} body @param {string} date @param {string | null} [bodyGroup] */
        const getElectionAppearance = (body, date, bodyGroup = null) => {
            const year = parseInt(String(date).slice(0, 4), 10) || 0;
            let thumb = 'pc-2008';
            if (bodyGroup === 'local-government') {
                thumb = 'deas-2012';
            } else if (body === 'House of Commons of the United Kingdom') {
                thumb = year >= 2024 ? 'pc-2023' : year >= 2005 ? 'pc-2008' : year >= 1995 ? 'pc-1995' : year >= 1983 ? 'pc-1982' : year >= 1922 ? 'pc-1970' : year >= 1918 ? 'pc-1918' : 'pc-1885-ireland';
            } else if (body === 'Northern Ireland Assembly') {
                thumb = year >= 2007 ? 'pc-2008' : year >= 1998 ? 'pc-1995' : 'pc-1970';
            } else if (body === 'Northern Ireland Constitutional Convention') {
                thumb = 'pc-1970';
            } else if (body === 'Northern Ireland Forum for Political Dialogue') {
                thumb = 'pc-1995';
            } else if (body === 'Parliament of Northern Ireland') {
                thumb = 'pc-1970';
            } else if (body === 'European Parliament') {
                // NI single-constituency from 1979–2019; from 2024 NI is folded
                // into the European Parliament constituencies above the Boundary
                // Commission level — Wakefield rules — so we keep pc-2008 for
                // the NI region rendering.
                thumb = 'pc-2008';
            } else if (body === 'European Parliament (Ireland)') {
                if (year >= 2024) thumb = 'mep-2024';
                else if (year >= 2019) thumb = 'mep-2019';
                else if (year >= 2014) thumb = 'mep-2014';
                else if (year >= 2009) thumb = 'mep-2009';
                else if (year >= 2004) thumb = 'mep-2004';
                else thumb = 'mep-1979';
            } else if (body === 'Dáil Éireann' || body === 'Referendum (Ireland)') {
                if (year >= 2024) thumb = 'dail-2023';
                else if (year >= 2016) thumb = 'dail-2017';
                else if (year >= 2011) thumb = 'dail-2013';
                else if (year >= 2007) thumb = 'dail-2009';
                else if (year >= 2002) thumb = 'dail-2005';
                else if (year >= 1997) thumb = 'dail-1998';
                else if (year >= 1992) thumb = 'dail-1995';
                else if (year >= 1987) thumb = 'dail-1990';
                else if (year >= 1981) thumb = 'dail-1983';
                else if (year >= 1977) thumb = 'dail-1980';
                else if (year >= 1973) thumb = 'dail-1974';
                else if (year >= 1965) thumb = 'dail-1969';
                else if (year >= 1957) thumb = 'dail-1961';
                else if (year >= 1937) thumb = 'dail-1947';
                // No map of the 1923 or 1935 constituencies exists (dail-1923 and dail-1935
                // are placeholders), so those rows had no picture; the counties they were
                // drawn from stand in.
                else if (year >= 1923) thumb = 'counties-ireland-1927';
                else thumb = 'pc-1918-ireland';
            } else if (body === 'President of Ireland') {
                // Presidential elections use whole-state polity — pick a
                // contemporary Dáil constituencies map that covers the ROI.
                if (year >= 2024) thumb = 'dail-2023';
                else if (year >= 2016) thumb = 'dail-2017';
                else if (year >= 2011) thumb = 'dail-2013';
                else if (year >= 2007) thumb = 'dail-2009';
                else if (year >= 2002) thumb = 'dail-2005';
                else if (year >= 1997) thumb = 'dail-1998';
                else if (year >= 1992) thumb = 'dail-1995';
                else if (year >= 1987) thumb = 'dail-1990';
                else if (year >= 1981) thumb = 'dail-1983';
                else thumb = 'dail-1980';
            }

            /** @type {Readonly<Record<string, string>>} */
            const colorMap = BODY_COLOURS;

            return {
                thumb,
                color: colorMap[bodyGroup || body] || MAP_COLOURS.body
            };
        };

        /** @type {FlatCard[]} */
        const decadeElectionCards = decadeDefs.map(def => {
            const entries = electionCatalogueCards
                .filter(c => {
                    const year = parseInt(String(c.date).slice(0, 4), 10);
                    return Number.isFinite(year) && year >= def.from && year <= def.to;
                })
                .sort((a, b) => String(b.date).localeCompare(String(a.date)));

            // Decade buckets aggregate every election that fell in the
            // window — Westminster/Assembly + RoI bodies (Dáil, President,
            // Referendum) + EU. Mark the extent as "Ireland" so users know
            // RoI entries are included.
            const hasRoi = entries.some(e =>
                e.body === 'Dáil Éireann' ||
                e.body === 'President of Ireland' ||
                e.body === 'Referendum (Ireland)');
            return {
                id: def.id,
                name: def.name,
                years: `${def.from}-${def.to}`,
                // Before partition every election here was all-Ireland.
                extent: hasRoi || def.from < 1920 ? 'Ireland' : 'Northern Ireland',
                electionEntries: entries
            };
        });
        /** @param {string | undefined} name */
        const stripBracketParts = (name) => String(name || '').replace(/\s*\([^)]*\)/g, '').trim();
        /** @param {FlatCard} def */
        const collectCardMaps = (def) => {
            /** @type {Array<{ map: MapRecord, classId: string }>} */
            const mapEntries = [];
            const seenMapIds = new Set();
            const excludeIds = new Set(def.id === 'flat-settlements' ? ['settlements-2015-craigavon'] : []);

            (def.classIds || []).forEach(classId => {
                const cls = classById.get(classId);
                if (!cls) return;
                (cls.maps || []).forEach(mapId => {
                    if (seenMapIds.has(mapId)) return;
                    if (excludeIds.has(mapId)) return;
                    const map = mapById.get(mapId) || /** @type {MapRecord | undefined} */ (dataService.getMapById(mapId));
                    if (!map || map.hidden) return;
                    seenMapIds.add(mapId);
                    mapEntries.push({ map, classId: def.id });
                });
            });

            (def.mapIds || []).forEach(mapId => {
                if (seenMapIds.has(mapId)) return;
                if (excludeIds.has(mapId)) return;
                const map = mapById.get(mapId) || /** @type {MapRecord | undefined} */ (dataService.getMapById(mapId));
                if (!map || map.hidden) return;
                seenMapIds.add(mapId);
                mapEntries.push({ map, classId: def.id });
            });

            mapEntries.sort((a, b) => (this.parseDateToTimestamp(b.map.date) || 0) - (this.parseDateToTimestamp(a.map.date) || 0));
            return mapEntries;
        };

        // Build TOC HTML (no title, no column labels), with columns for name/years/extent.
        /** @type {Set<string>} */
        const flatTocTargetIds = new Set();
        /** @type {Map<string, string>} */
        const flatTargetToSection = new Map();
        /** @type {Map<string, string>} */
        const flatSectionTargets = new Map();
        /** @type {Map<string, string>} */
        const flatMapCardSectionKeyById = new Map();
        /** @param {string | undefined} value */
        const sectionSlug = (value) => String(value || 'section')
            .toLowerCase()
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^\w\s-]/g, '')
            .replace(/\s+/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '') || 'section';
        /** @param {string} heading */
        const mapSectionKeyForHeading = (heading) => `maps:${sectionSlug(heading)}`;
        /** @param {string} targetId @param {string | null} [sectionKey] */
        const addFlatTocTarget = (targetId, sectionKey = null) => {
            if (targetId) {
                flatTocTargetIds.add(targetId);
                if (sectionKey) {
                    flatTargetToSection.set(targetId, sectionKey);
                    if (!flatSectionTargets.has(sectionKey)) flatSectionTargets.set(sectionKey, targetId);
                }
            }
            return targetId;
        };
        addFlatTocTarget('flat-section-elections', 'elections');
        addFlatTocTarget('flat-section-maps', 'maps-index');
        addFlatTocTarget('flat-section-books', 'books');

        // Section switcher: a segmented bar above the contents box rather than a row of text
        // links inside it. The links keep their classes and data attributes, so click handling
        // and aria-current marking are unchanged; only the wrapper and the icons are new.
        const SECTION_ICONS = {
            elections: lucideIcon('vote'),
            maps: lucideIcon('map'),
            books: lucideIcon('book-open'),
            tables: lucideIcon('table')
        };
        // The flat view is re-rendered whenever a section is expanded, so the active tab is
        // remembered on the controller rather than read back from the old markup.
        const activeSectionTab = this._activeSectionTab || 'flat-section-elections';
        /** @param {string} key */
        const current = (key) => (activeSectionTab === key ? ' aria-current="true"' : '');
        let tocHtml = `
            <nav class="catalogue-flat__sections" aria-label="Catalogue sections">
                <a href="#flat-section-elections" class="catalogue-flat__toc-toplink catalogue-flat__section-tab" data-catalogue-target="flat-section-elections" data-catalogue-section="elections"${current('flat-section-elections')}>${SECTION_ICONS.elections}<span>Elections</span></a>
                <a href="#flat-section-maps" class="catalogue-flat__toc-toplink catalogue-flat__section-tab" data-catalogue-target="flat-section-maps" data-catalogue-section="maps-index"${current('flat-section-maps')}>${SECTION_ICONS.maps}<span>Maps</span></a>
                <a href="#flat-section-books" class="catalogue-flat__toc-toplink catalogue-flat__section-tab" data-catalogue-target="flat-section-books" data-catalogue-section="books"${current('flat-section-books')}>${SECTION_ICONS.books}<span>Books</span></a>
                <button type="button" class="catalogue-flat__toc-toplink catalogue-flat__toc-toplink--tab catalogue-flat__section-tab" data-tab-target="tables"${current('tables')}>${SECTION_ICONS.tables}<span>Tables</span></button>
            </nav>
            <div class="catalogue-flat__toc">
                <table class="catalogue-flat__toc-table">
                    <tbody>`;

        // Elections heading + horizontal row of decade buttons in place of the
        // previous one-row-per-decade list. Covers both NI and ROI elections.
        const decadeButtonsHtml = decadeElectionCards.map(def => {
            const targetId = addFlatTocTarget(`flat-card-${def.id}`, 'elections');
            return `<a href="#${targetId}" class="catalogue-flat__toc-decade-btn" data-catalogue-target="${targetId}" data-catalogue-section="elections">${this.escapeHtml(def.name)}</a>`;
        }).join('');
        tocHtml += `
                <tr class="catalogue-flat__toc-heading-row">
                    <td colspan="3">
                        <div class="catalogue-flat__toc-heading-line">
                            <span class="catalogue-flat__toc-heading">${SECTION_ICONS.elections}<span>Elections</span></span>
                            <span class="catalogue-flat__toc-stats" id="catalogueTocStats" aria-hidden="true"></span>
                        </div>
                    </td>
                </tr>
                <tr class="catalogue-flat__toc-decade-row">
                    <td colspan="3">
                        <div class="catalogue-flat__toc-decade-buttons">${decadeButtonsHtml}</div>
                    </td>
                </tr>`;
        tocHtml += `
                <tr class="catalogue-flat__toc-heading-row">
                    <td colspan="3"><span class="catalogue-flat__toc-heading">${SECTION_ICONS.maps}<span>Maps</span></span></td>
                </tr>`;
        // Merge multiple cards into one TOC row.
        //   inHeading (optional): when set, the merged row appears at that
        //     position in the parent heading's member list rather than at
        //     top-level. The `canonicalName` is matched against the
        //     heading's `members` array.
        const tocMerges = [
            {
                canonicalName: 'Settlements',
                mergedIds: ['flat-settlements', 'flat-settlements-roi', 'flat-roi-legal-towns'],
                years: '2005-2015',
                extent: 'Ireland',
                inHeading: 'Settlements & Built-Up Areas'
            },
            {
                canonicalName: 'Small Census Units',
                mergedIds: ['flat-small-census', 'flat-roi-small-census'],
                years: '2001-2022',
                extent: 'Ireland',
                inHeading: 'Census Geographies'
            },
            {
                canonicalName: 'NI Devolved Constituencies',
                mergedIds: [
                    'flat-ni-parliament',
                    'flat-assembly-areas',
                    'flat-assembly-1982',
                    'flat-con-conv',
                    'flat-assembly-1973',
                    'flat-forum'
                ],
                years: '1920-2023',
                extent: 'Northern Ireland',
                inHeading: 'Constituencies'
            },
            {
                canonicalName: 'Hills and Mountains',
                mergedIds: [
                    'flat-hills-mountains-britain-ireland',
                    'flat-hills-mountains-ireland',
                    'flat-hills-mountains-england-wales',
                    'flat-hills-mountains-scotland'
                ],
                years: '2026',
                extent: 'Britain and Ireland',
                inHeading: 'Environment, Water & Geology',
                thumbMapId: 'dobih-v18-4'
            }
        ];
        const mergedIdSet = new Set(tocMerges.flatMap(m => m.mergedIds));
        // Top-level merges (no inHeading) get rendered during the main
        // c1Cards iteration; heading-scoped merges defer to the heading loop.
        /** @type {Map<string, FlatTocMerge>} */
        const topLevelMergeByFirstId = new Map();
        /** @type {Map<string, FlatTocMerge>} */
        const headingMergeByName = new Map();
        tocMerges.forEach(m => {
            if (m.inHeading) headingMergeByName.set(`${m.inHeading}::${m.canonicalName}`, m);
            else topLevelMergeByFirstId.set(/** @type {string} */ (m.mergedIds[0]), m);
        });
        /** @type {FlatTocGroup[]} */
        const tocGroups = [
            {
                heading: 'Historic Geographies',
                members: [
                    'Townlands', 'Civil Parishes', 'Baronies',
                    'Counties',
                    'Provinces', 'Polities'
                ]
            },
            {
                heading: 'Topography',
                members: ['Place Names', 'Seas', 'Islands', 'Rivers']
            },
            {
                heading: 'Local Government',
                members: [
                    'Local Government Districts', 'Local Authorities', 'Municipal Districts',
                    'Administrative Counties',
                    'Administrative Areas',
                ]
            },
            {
                heading: 'Administrative Regions',
                members: [
                    'Education and Library Boards',
                    'Health and Social Care Trusts',
                    'An Garda Síochána Areas', 'Gaeltacht Areas'
                ]
            },
            {
                heading: 'District-level Electoral Units',
                members: [
                    'Local Electoral Areas', 'District Electoral Areas',
                    'County Electoral Divisions', 'Dublin Electoral Counties'
                ]
            },
            {
                heading: 'Wards & Electoral Divisions',
                members: [
                    'Wards', 'District Electoral Divisions',
                    'District Electoral Divisions/Wards',
                    'Electoral Divisions', 'Neighbourhood Renewal Areas',
                    'EONI Polling Stations'
                ]
            },
            {
                heading: 'Settlements & Built-Up Areas',
                members: [
                    'Settlements', 'TÉ Built-Up Areas', 'CSO Urban Areas'
                ]
            },
            {
                heading: 'Census Geographies',
                members: [
                    'CSO Electoral Divisions', 'Small Census Units',
                    'Super Census Units', 'Travel To Work Areas',
                    'Census Grid', 'NUTS 2 Regions', 'NUTS 3 Regions'
                ]
            },
            {
                heading: 'Constituencies',
                members: [
                    'European Parliament Constituencies',
                    'UK Parliamentary Constituencies',
                    'Dáil Éireann Constituencies',
                    'NI Devolved Constituencies',
                    'Referendum Counting Areas'
                ]
            },
            {
                heading: 'Census Data',
                members: ['Census Data']
            },
            {
                heading: 'Heritage & Built Environment',
                members: [
                    'Historic Sites', 'Catholic Parishes', 'Catholic Dioceses',
                    'Heritage Sites',
                    'NI Government Land & Property Register',
                    'Peacelines',
                    'ROI National Planning Applications'
                ]
            },
            {
                heading: 'Environment, Water & Geology',
                members: [
                    'Designated & Protected Sites', 'Hills and Mountains', 'Habitat Networks',
                    'NIEA Catchments, Waste & Water Bodies',
                    'NI Mineral & Mining Licences', 'NI Livestock Density',
                    'Water Quality and Hydrology',
                    'River Water Quality 1990–2018 - by parameter',
                    'River Basin Districts', 'River Basins',
                    'OPW Flood Extents',
                    'Geological Survey Ireland - Bedrock & Karst',
                    'GSNI Bedrock and Surface Geology',
                    'Tellus Stream Sediments and Soils',
                    'Tellus Airborne Geophysics',
                    'Tellus Airborne - raw flight-line data',
                    'Tellus Airborne Survey - Flight Lines',
                    'Environmental Noise',
                    'Copernicus 30m DEM',
                    'Secondary maps'
                ]
            },
            {
                heading: 'Roads, Transport & Public Safety',
                members: [
                    'Railways', 'Transport Lines',
                    'NI DfI Pothole Enquiries', 'NI DfI Road Surface Defects',
                    'Carriageway and Footway Surface Defects',
                    'NI Border Crossings & Pedestrian Crossings',
                    'Belfast Cycle Network', 'Translink',
                    'TII Transport Infrastructure', 'PSNI Collisions'
                ]
            },
            {
                heading: 'Surveys & Reference Maps',
                members: [
                    'OSNI Map Sheet Coverage Grids and Benchmarks',
                    'OSNI Printed Raster Maps',
                    'OSNI Historical Six-Inch Maps'
                ]
            },
            {
                heading: 'LiDAR & 3D',
                members: [
                    'LiDAR Point Clouds',
                    'NI LiDAR Elevation Models'
                ]
            },
            {
                heading: 'Local Authority Open Data',
                members: [
                    'Dublin City Council - Open Data',
                    'Dún Laoghaire-Rathdown - Open Data',
                    'South Dublin County Council - Open Data',
                    'Fingal - Open Data'
                ]
            }
        ];
        const tocGroupsActive = tocGroups;

        const mapSectionButtonsHtml = tocGroupsActive.map(group => {
            const sectionKey = mapSectionKeyForHeading(group.heading);
            const targetId = addFlatTocTarget('flat-section-map-' + sectionSlug(group.heading), sectionKey);
            return '<a href="#' + this.escapeHtml(targetId) + '" class="catalogue-flat__toc-map-btn" data-catalogue-target="' + this.escapeHtml(targetId) + '" data-catalogue-section="' + this.escapeHtml(sectionKey) + '">' + this.escapeHtml(group.heading) + '</a>';
        }).join('');
        if (mapSectionButtonsHtml) {
            tocHtml += '\n                <tr class="catalogue-flat__toc-map-buttons-row">\n                    <td colspan="3">\n                        <div class="catalogue-flat__toc-map-buttons">' + mapSectionButtonsHtml + '</div>\n                    </td>\n                </tr>';
        }

        /** @type {Map<string, string>} */
        const groupByMemberName = new Map();
        /** @type {Map<string, string>} */
        const groupByMemberId = new Map();
        /** @type {Map<string, FlatTocGroup>} */
        const groupByHeading = new Map();
        tocGroupsActive.forEach(group => {
            groupByHeading.set(group.heading, group);
            // v2 addresses members by entry id; the hand-authored arrays address them by the
            // card's display name. Both land in the same lookup so one resolution path serves.
            (group.memberIds || []).forEach(id => groupByMemberId.set(id, group.heading));
            (group.members || []).forEach(memberName => groupByMemberName.set(memberName, group.heading));
        });

        const cardsById = new Map(c1Cards.map(card => [card.id, card]));
        /** @type {Map<string, FlatCard[]>} */
        const cardsByStrippedName = new Map();
        c1Cards.forEach(card => {
            const strippedName = stripBracketParts(card.name);
            if (!cardsByStrippedName.has(strippedName)) cardsByStrippedName.set(strippedName, []);
            /** @type {FlatCard[]} */ (cardsByStrippedName.get(strippedName)).push(card);
        });

        /** @type {Set<string>} */
        const renderedHeadings = new Set();
        /** @type {Set<string>} */
        const renderedCards = new Set();

        // A row's picture: the card's chosen map, else its first map that has a thumbnail --
        // not simply the newest, which in a series still being digitised is a placeholder
        // (County Electoral Divisions 1969, Stormont 1969) and showed an empty box.
        /** @param {MapRecord | null | undefined} override @param {Array<{ map: MapRecord }>} maps */
        const pickPreview = (override, maps) => {
            /** @param {MapRecord | null | undefined} m */
            const has = (m) => m && this.hasThumbnailAsset(m.cloneOf || m.id);
            if (has(override)) return override;
            return maps.map(entry => entry.map).find(has) || override || maps[0]?.map || null;
        };

        /** @param {FlatCard} card @param {boolean} [indented] @param {string | null} [sectionKey] */
        const appendTocRow = (card, indented = false, sectionKey = null) => {
            const resolvedSectionKey = sectionKey || `map:${card.id}`;
            flatMapCardSectionKeyById.set(card.id, resolvedSectionKey);
            const targetId = addFlatTocTarget(`flat-card-${card.id}`, resolvedSectionKey);
            const maps = collectCardMaps(card);
            const override = card.thumbMapId ? (mapById.get(card.thumbMapId) || /** @type {MapRecord | undefined} */ (dataService.getMapById(card.thumbMapId))) : null;
            const preview = pickPreview(override, maps);
            const previewThumb = preview ? this.getThumbnailId(preview) : '';
            const previewColor = preview?.style?.color || MAP_COLOURS.swatch;
            const strippedName = stripBracketParts(card.name);
            const tocName = card.id === 'flat-historic-sites' ? 'Historic Sites' : strippedName;
            tocHtml += `
                <tr class="${indented ? 'catalogue-flat__toc-row--indented' : ''}">
                    <td>
                        <a href="#${targetId}" class="catalogue-flat__toc-link" data-catalogue-target="${targetId}" data-catalogue-section="${this.escapeHtml(resolvedSectionKey)}">
                            <span class="catalogue-flat__toc-namecell">
                                <span class="catalogue-flat__toc-color" style="background:${this.escapeHtml(previewColor)}"></span>
                                ${previewThumb ? this.renderTocThumbnail(previewThumb) : '<span class="catalogue-flat__toc-thumb catalogue-flat__toc-thumb--fallback"></span>'}
                                <span class="catalogue-flat__toc-name">${this.escapeHtml(tocName)}</span>
                            </span>
                        </a>
                    </td>
                    <td class="catalogue-flat__toc-when">${this.escapeHtml(card.years || '')}</td>
                    <td>${this.escapeHtml(card.extent || '')}</td>
                </tr>`;
            renderedCards.add(card.id);
        };

        /** @param {FlatTocMerge} merge @param {boolean} indented @param {string | null} [sectionKey] */
        const renderMergeRow = (merge, indented, sectionKey = null) => {
            const resolvedSectionKey = sectionKey || `map:${merge.mergedIds[0]}`;
            merge.mergedIds.forEach(id => flatMapCardSectionKeyById.set(id, resolvedSectionKey));
            const targetId = addFlatTocTarget(`flat-card-${merge.mergedIds[0]}`, resolvedSectionKey);
            const firstCard = c1Cards.find(c => c.id === merge.mergedIds[0]);
            const maps = firstCard ? collectCardMaps(firstCard) : [];
            const overrideId = firstCard?.thumbMapId || merge.thumbMapId;
            const override = overrideId ? (mapById.get(overrideId) || /** @type {MapRecord | undefined} */ (dataService.getMapById(overrideId))) : null;
            const preview = pickPreview(override, maps);
            const previewThumb = preview ? this.getThumbnailId(preview) : '';
            const previewColor = preview?.style?.color || MAP_COLOURS.swatch;
            tocHtml += `
                <tr class="${indented ? 'catalogue-flat__toc-row--indented' : ''}">
                    <td>
                        <a href="#${targetId}" class="catalogue-flat__toc-link" data-catalogue-target="${targetId}" data-catalogue-section="${this.escapeHtml(resolvedSectionKey)}">
                            <span class="catalogue-flat__toc-namecell">
                                <span class="catalogue-flat__toc-color" style="background:${this.escapeHtml(previewColor)}"></span>
                                ${previewThumb ? this.renderTocThumbnail(previewThumb) : '<span class="catalogue-flat__toc-thumb catalogue-flat__toc-thumb--fallback"></span>'}
                                <span class="catalogue-flat__toc-name">${this.escapeHtml(merge.canonicalName)}</span>
                            </span>
                        </a>
                    </td>
                    <td>${this.escapeHtml(merge.years || '')}</td>
                    <td>${this.escapeHtml(merge.extent || '')}</td>
                </tr>`;
            merge.mergedIds.forEach(id => renderedCards.add(id));
        };

        // Heading-scoped merges need their canonical name to belong to the
        // matching heading's `members` list so the heading-loop discovers
        // them in order. We add them virtually so the iteration order is
        // honoured.
        // (The members list above already includes 'Northern Ireland
        // Constituencies' and 'Small Census Units', which match canonical
        // names of heading-scoped merges.)

        c1Cards.forEach(card => {
            if (renderedCards.has(card.id)) return;
            // Skip non-first members of a merge group
            if (mergedIdSet.has(card.id) && !topLevelMergeByFirstId.has(card.id)) {
                // For heading-scoped merges we don't render here; the
                // heading-loop will pick them up. But we still need the
                // heading to appear, so let renderedCards stay clear and
                // fall through to heading detection.
                const m = tocMerges.find(mm => mm.mergedIds.includes(card.id));
                if (m && !m.inHeading) { renderedCards.add(card.id); return; }
                // Heading-scoped: defer.
            }

            // Top-level merge first member: render outside any heading.
            const tlm = topLevelMergeByFirstId.get(card.id);
            if (tlm) { renderMergeRow(tlm, false, `map:${tlm.mergedIds[0]}`); return; }

            // Heading-scoped merge member: drop through so heading is found
            // via either this card's stripped name OR the merge's intended
            // heading.
            let heading;
            const headingScopedMerge = tocMerges.find(m => m.inHeading && m.mergedIds.includes(card.id));
            if (headingScopedMerge) {
                heading = headingScopedMerge.inHeading;
            } else {
                // By id when the arrangement provides one. Name keying is what let a renamed
                // heading silently drop a card, and what stops two cards sharing a name from
                // being shelved apart.
                heading = groupByMemberId.get(card.id);
                if (!heading) heading = groupByMemberName.get(stripBracketParts(card.name));
            }
            if (!heading) {
                appendTocRow(card, false, `map:${card.id}`);
                return;
            }

            if (renderedHeadings.has(heading)) {
                // Heading already emitted; just mark this card as accounted
                // for if it's part of a heading-scoped merge that already
                // rendered. Otherwise it's a stray and was already handled.
                if (headingScopedMerge) renderedCards.add(card.id);
                return;
            }

            const headingSectionKey = mapSectionKeyForHeading(heading);
            const headingTargetId = addFlatTocTarget(`flat-section-map-${sectionSlug(heading)}`, headingSectionKey);
            tocHtml += `
                <tr class="catalogue-flat__toc-subheading-row">
                    <td colspan="3">
                        <a href="#${headingTargetId}" class="catalogue-flat__toc-subheading catalogue-flat__toc-subheading-link" data-catalogue-target="${headingTargetId}" data-catalogue-section="${this.escapeHtml(headingSectionKey)}">${this.escapeHtml(heading)}</a>
                    </td>
                </tr>`;
            renderedHeadings.add(heading);

            const group = groupByHeading.get(heading);
            // A v2 section addresses its rows by entry id. Emitting only `members` left every
            // heading on screen with nothing under it, because v2 groups carry no names.
            if (group?.memberIds) {
                group.memberIds.forEach(memberId => {
                    const memberCard = cardsById.get(memberId);
                    if (memberCard && !renderedCards.has(memberCard.id)) {
                        appendTocRow(memberCard, true, headingSectionKey);
                    }
                });
                return;
            }
            (group?.members || []).forEach(memberName => {
                // Prefer a heading-scoped merge over individual cards.
                const merge = headingMergeByName.get(`${heading}::${memberName}`);
                if (merge && merge.mergedIds.every(id => !renderedCards.has(id))) {
                    renderMergeRow(merge, true, headingSectionKey);
                    return;
                }
                const memberCards = cardsByStrippedName.get(memberName) || [];
                memberCards.forEach(memberCard => {
                    if (!renderedCards.has(memberCard.id)) appendTocRow(memberCard, true, headingSectionKey);
                });
            });
        });
        tocHtml += '</tbody></table></div>';

        /** @type {UIControllerFields['_flatTocTargetIds']} */ this._flatTocTargetIds = flatTocTargetIds;
        /** @type {UIControllerFields['_flatTargetToSection']} */ this._flatTargetToSection = flatTargetToSection;
        /** @type {UIControllerFields['_flatSectionTargets']} */ this._flatSectionTargets = flatSectionTargets;
        container.innerHTML = tocHtml + '<div class="catalogue-flat__cards" id="catalogueFlatCards"></div>';
        this._syncCatalogueShellHeight();
        // Just written above.
        const cardsContainer = /** @type {ViewElement} */ (container.querySelector('#catalogueFlatCards'));
        const renderOptions = options || {};
        let renderedMobileMapCards = 0;
        /** @param {string} sectionKey */
        const shouldRenderFlatSection = (sectionKey) => !singleSectionCatalogue || activeSectionKey === sectionKey;
        const headingBySectionKey = new Map(tocGroupsActive.map(group => [mapSectionKeyForHeading(group.heading), group.heading]));
        /** @param {FlatCard} def */
        const shouldRenderMapCard = (def) => {
            if (!singleSectionCatalogue) return true;
            const sectionKey = flatMapCardSectionKeyById.get(def.id) || `map:${def.id}`;
            return activeSectionKey === sectionKey;
        };

        /** @param {string | null | undefined} value */
        const esc = (value) => this.escapeHtml(value || '');
        if (shouldRenderFlatSection('elections')) {
            const electionsAnchor = document.createElement('div');
            electionsAnchor.id = 'flat-section-elections';
            electionsAnchor.className = 'catalogue-flat__anchor';
            cardsContainer.appendChild(electionsAnchor);
            let electionCardsToRender = decadeElectionCards;
            const shouldLimitElectionCards = boundedMobileCatalogue && !singleSectionCatalogue;
            if (shouldLimitElectionCards) {
                electionCardsToRender = this.includeMobileElectionCatalogue
                    ? decadeElectionCards.slice(0, this._mobileInitialElectionCardLimit)
                    : [];
            }
            for (let defIndex = 0; defIndex < electionCardsToRender.length; defIndex++) {
                if (this._flatRenderToken !== renderToken) return;
                const def = /** @type {import("../ui-controller-types.js").FlatCard} */ (electionCardsToRender[defIndex]);
                const anchor = document.createElement('div');
                anchor.id = `flat-card-${def.id}`;
                anchor.className = 'catalogue-flat__anchor';
                cardsContainer.appendChild(anchor);

                const byElectionEntries = (def.electionEntries || []).filter(entry => entry.isByElection);
                const showByElections = this._showByElectionCards.has(def.id);
                const visibleElectionEntries = (def.electionEntries || []).filter(entry => !entry.isByElection || showByElections);
                const entriesHtml = visibleElectionEntries.map(entry => {
                    const appearance = getElectionAppearance(entry.body, entry.date, entry.bodyGroup || null);
                    const bodyShort = shortBodyName(entry.body);
                    const subtitle = entry.displaySubtitle || (entry.isByElection
                        ? (entry.constituencies || []).join(', ')
                        : ((entry.body === 'European Parliament' && (entry.constituencies || []).filter(c => c !== 'Northern Ireland').length === 0)
                            ? 'Northern Ireland'
                            : countNoun((entry.constituencies || []).filter(c => c !== 'Northern Ireland').length, 'constituency', 'constituencies')));
                    const providerLabel = entry.displayProvider || bodyShort;
                    const placeholderClass = entry.placeholder ? ' class-member--placeholder' : '';
                    const isElectionLoaded = !entry.placeholder && !!this.onCheckElectionLoaded?.(entry.body, entry.date);
                    const loadedClass = isElectionLoaded ? ' class-member--loaded' : '';
                    const titleContent = esc(entry.displayTitle || providerLabel || bodyShort);
                    const formattedDate = entry.date ? esc(formatElectionDate(entry.date)) : '';
                    const nameContent = formattedDate
                        ? `<span class="flat-election-date">${formattedDate}</span><span class="flat-election-separator"> - </span><span class="flat-election-body">${titleContent}</span>`
                        : `<span class="flat-election-body">${titleContent}</span>`;
                    const dateLabel = entry.placeholder
                        ? `<span class="class-member__name">${nameContent}</span>`
                        : `<a href="#" class="class-member__name class-member__name-link flat-election-link" data-election-body="${esc(entry.body)}" data-election-date="${esc(entry.date)}">${nameContent}</a>`;
                    const actionsHtml = entry.placeholder
                        ? ''
                        : `<button class="btn btn--icon btn--xs load-btn election-load-btn" data-election-body="${esc(entry.body)}" data-election-date="${esc(entry.date)}" title="${isElectionLoaded ? 'Unload' : 'Load'}">${this.getLoadButtonIcon(isElectionLoaded)}</button>`;
                    const badgeHtml = entry.placeholder
                        ? '<span class="class-member__placeholder-badge">To Be Added</span>'
                        : '';
                    return `
                        <div class="class-member flat-election-entry ${entry.isByElection ? 'flat-election-entry--by' : ''}${placeholderClass}${loadedClass}"
                             data-election-body="${esc(entry.body)}"
                             data-election-date="${esc(entry.date)}"
                             data-election-placeholder="${entry.placeholder ? '1' : '0'}"
                             style="--map-color:${esc(appearance.color)};">
                            ${this.renderThumbnailZone(appearance.thumb, 'class-member__thumbnail', '28px')}
                            <div class="class-member__info">
                                ${dateLabel}
                                <span class="class-member__desc">${esc(subtitle)}</span>
                                ${badgeHtml}
                            </div>
                            <div class="class-member__actions">
                                ${actionsHtml}
                            </div>
                        </div>`;
                }).join('');

                const elPlaceholderCount = (def.electionEntries || []).filter(e => e.placeholder).length;
                const elPlaceholderToggle = elPlaceholderCount > 0
                    ? `<button type="button" class="class-card__placeholder-toggle" data-showing="false" title="Show maps to be added">
                           <span class="class-card__placeholder-toggle-label">Show ${elPlaceholderCount} to be added</span>
                       </button>`
                    : '';
                const elByElectionToggle = byElectionEntries.length > 0
                    ? `<button type="button" class="class-card__placeholder-toggle flat-election-by-toggle" data-election-card-id="${esc(def.id)}" data-showing="${showByElections ? 'true' : 'false'}" title="${showByElections ? 'Hide bye-elections' : 'Show bye-elections'}">
                           <span class="class-card__placeholder-toggle-label">${showByElections ? `Hide ${byElectionEntries.length} bye-elections` : `Show ${byElectionEntries.length} more`}</span>
                       </button>`
                    : '';

                const card = document.createElement('div');
                card.className = 'c1-card map-card';
                card.dataset['c1Id'] = def.id;
                card.innerHTML = `
                    <div class="c1-card__header">
                        <div class="c1-card__titleblock">
                            <h3 class="c1-card__title">${esc(def.name)}</h3>
                            <div class="c1-card__subtitle">${esc(def.years)} | ${esc(def.extent)}</div>
                        </div>
                        ${elByElectionToggle}
                        ${elPlaceholderToggle}
                    </div>
                    <div class="c1-card__content">
                        <div class="c1-card__section c1-card__section--full">
                            <div class="c1-card__section-members">
                                ${entriesHtml || '<div class="class-member class-member--placeholder"><div class="class-member__info"><span class="class-member__name">No elections in this decade.</span></div></div>'}
                            </div>
                        </div>
                    </div>`;
                cardsContainer.appendChild(card);
                await this.yieldForCatalogueRender(defIndex);
            }
            if (shouldLimitElectionCards && electionCardsToRender.length < decadeElectionCards.length) {
                for (const def of decadeElectionCards.slice(electionCardsToRender.length)) {
                    const anchor = document.createElement('div');
                    anchor.id = `flat-card-${def.id}`;
                    anchor.className = 'catalogue-flat__anchor catalogue-flat__anchor--deferred';
                    anchor.dataset['catalogueDeferredTarget'] = '1';
                    anchor.dataset['catalogueTargetKind'] = 'election-decade';
                    anchor.dataset['catalogueTocTarget'] = flatTocTargetIds.has(anchor.id) ? '1' : '0';
                    cardsContainer.appendChild(anchor);
                }
            }
        }

        if (!singleSectionCatalogue || activeSectionKey === 'maps-index' || String(activeSectionKey || '').startsWith('maps:') || String(activeSectionKey || '').startsWith('map:')) {
            const mapsAnchor = document.createElement('div');
            mapsAnchor.id = 'flat-section-maps';
            mapsAnchor.className = 'catalogue-flat__anchor';
            cardsContainer.appendChild(mapsAnchor);
        }

        let renderedActiveMapSectionHeader = false;
        for (let defIndex = 0; defIndex < c1Cards.length; defIndex++) {
            if (this._flatRenderToken !== renderToken) return;
            const def = /** @type {import("../ui-controller-types.js").FlatCard} */ (c1Cards[defIndex]);
            if (!shouldRenderMapCard(def)) continue;
            const cardSectionKey = flatMapCardSectionKeyById.get(def.id) || `map:${def.id}`;
            if (singleSectionCatalogue && cardSectionKey.startsWith('maps:') && !renderedActiveMapSectionHeader) {
                const sectionTargetId = flatSectionTargets.get(cardSectionKey) || `flat-section-map-${sectionSlug(headingBySectionKey.get(cardSectionKey) || 'maps')}`;
                const sectionAnchor = document.createElement('div');
                sectionAnchor.id = sectionTargetId;
                sectionAnchor.className = 'catalogue-flat__anchor';
                cardsContainer.appendChild(sectionAnchor);
                const sectionHeading = headingBySectionKey.get(cardSectionKey);
                if (sectionHeading) {
                    const sectionHeader = document.createElement('div');
                    sectionHeader.className = 'category-group-header';
                    sectionHeader.innerHTML = `<h3 class="category-group-title">${this.escapeHtml(sectionHeading)}</h3>`;
                    cardsContainer.appendChild(sectionHeader);
                }
                renderedActiveMapSectionHeader = true;
            }
            if (boundedMobileCatalogue && renderedMobileMapCards >= this._mobileInitialMapCardLimit) {
                const anchor = document.createElement('div');
                anchor.id = `flat-card-${def.id}`;
                anchor.className = 'catalogue-flat__anchor catalogue-flat__anchor--deferred';
                anchor.dataset['catalogueDeferredTarget'] = '1';
                anchor.dataset['catalogueTargetKind'] = 'map-card';
                anchor.dataset['catalogueTocTarget'] = flatTocTargetIds.has(anchor.id) ? '1' : '0';
                cardsContainer.appendChild(anchor);
                continue;
            }
            const anchor = document.createElement('div');
            anchor.id = `flat-card-${def.id}`;
            anchor.className = 'catalogue-flat__anchor';
            cardsContainer.appendChild(anchor);

            const mapEntries = collectCardMaps(def);

            const pseudoClass = { id: `flat-${def.id}`, name: def.name };
            const allMaps = mapEntries.map(entry => ({ map: entry.map, classId: pseudoClass.id, className: def.name }));
            const sectionHtml = this.renderC2Section(pseudoClass, allMaps, { ...renderOptions, ignoreMemberHeight: true, fullWidth: true })
                .replace(/<div class="c1-card__section-header">[\s\S]*?<\/div>/, '');

            const flatPlaceholderCount = allMaps.filter(m => m.map.placeholder || m.map.incomplete).length;
            const flatPlaceholderToggle = flatPlaceholderCount > 0
                ? `<button type="button" class="class-card__placeholder-toggle" data-showing="false" title="Show maps marked to-be-added or incomplete">
                       <span class="class-card__placeholder-toggle-label">Show ${flatPlaceholderCount} to be added</span>
                   </button>`
                : '';

            const card = document.createElement('div');
            card.className = 'c1-card map-card';
            card.dataset['c1Id'] = def.id;
            const headerMeta = [def.years, def.extent].filter(Boolean).join(' | ');
            card.innerHTML = `
                <div class="c1-card__header">
                    <div class="c1-card__titleblock">
                        <h3 class="c1-card__title">${this.escapeHtml(stripBracketParts(def.name))}</h3>
                        ${headerMeta ? `<div class="c1-card__subtitle">${this.escapeHtml(headerMeta)}</div>` : ''}
                    </div>
                    ${flatPlaceholderToggle}
                </div>
                <div class="c1-card__content">${sectionHtml}</div>`;
            this.addC1CardEventListeners(card, allMaps.filter(m => !m.map.placeholder));
            cardsContainer.appendChild(card);
            renderedMobileMapCards += 1;
            await this.yieldForCatalogueRender(defIndex);
        }

        const booksAnchor = document.createElement('div');
        booksAnchor.id = 'flat-section-books';
        booksAnchor.className = 'catalogue-flat__anchor';
        const shouldRenderBooksSection = shouldRenderFlatSection('books');
        if (boundedMobileCatalogue) {
            booksAnchor.classList.add('catalogue-flat__anchor--deferred');
            booksAnchor.dataset['catalogueDeferredTarget'] = '1';
            booksAnchor.dataset['catalogueTargetKind'] = 'books';
            booksAnchor.dataset['catalogueTocTarget'] = '1';
            cardsContainer.appendChild(booksAnchor);
            cardsContainer.insertAdjacentHTML('beforeend', this.renderMobileCatalogueExpandControl());
        }

        this.bindFlatViewDelegates(container);
        this.syncDownloadButtons(container);

        // Keep books section below unchanged.
        if (!boundedMobileCatalogue && shouldRenderBooksSection && this.booksData && this.booksData.books && this.booksData.books.length > 0) {
            cardsContainer.appendChild(booksAnchor);
            const booksGroupHeader = document.createElement('div');
            booksGroupHeader.className = 'category-group-header';
            booksGroupHeader.innerHTML = `<h3 class="category-group-title">${lucideIcon('book-open')}<span>Books &amp; Documents</span></h3>`;
            cardsContainer.appendChild(booksGroupHeader);

            const bookCategories = this.booksData.categories || [];
            /** @type {Map<string, Book[]>} */
            const booksByCategory = new Map();
            this.booksData.books.forEach(book => {
                const cat = book.category || 'other';
                if (!booksByCategory.has(cat)) booksByCategory.set(cat, []);
                /** @type {Book[]} */ (booksByCategory.get(cat)).push(book);
            });

            bookCategories.forEach(cat => {
                const catBooks = booksByCategory.get(cat.id);
                if (!catBooks || catBooks.length === 0) return;
                const filteredBooks = !this.searchQuery
                    ? catBooks
                    : catBooks.filter(book => this._bookMatchesSearch(book, cat, this.searchQuery));
                if (filteredBooks.length === 0) return;

                const catSection = document.createElement('div');
                catSection.className = 'category-section';
                catSection.innerHTML = `
                    <div class="category-section__header">
                        <span class="category-section__icon">${bookCategoryIcon(cat)}</span>
                        <h3 class="category-section__title">${this.escapeHtml(cat.name)}</h3>
                    </div>
                `;

                filteredBooks.forEach(book => {
                    const card = document.createElement('div');
                    card.className = 'map-card book-card';
                    card.innerHTML = this._buildBookCardHtml(book);
                    catSection.appendChild(card);
                });

                cardsContainer.appendChild(catSection);
            });
        }

        this.ensureMobileThumbnailDismissal();

        if (this._flatRenderToken !== renderToken) return;
        this.hydrateLazyThumbnails(container);
        this.syncMapCatalogueState(options);
        container.dataset['rendered'] = 'true';
        // Re-apply the cached stats text into the TOC top-row slot now that
        // #catalogueTocStats exists. updateFilterStats may have been called
        // before this render finished and written to a then-missing element.
        if (this._lastFilterStatsText) {
            const tocStatsEl = document.getElementById('catalogueTocStats');
            if (tocStatsEl) tocStatsEl.textContent = this._lastFilterStatsText;
        }
        this._restorePlaceholderToggles(container);
        this.updateCatalogueHomeButton();
    }
}
