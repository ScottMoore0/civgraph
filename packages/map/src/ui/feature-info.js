/**
 * Feature info: the timeline-transition card, the feature details page and its census and metrics.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import dataService from '../data-service.js';
import { siteNumber } from '../../../core/src/format.js';
import { MAP_COLOURS } from '../views/colours.mjs';
import { labelFieldsForDetails } from '../renderer/labels.js';
import { bindCensusReturns, censusReturnsSlot } from './census-returns.js';
import { bindReturns1659, returns1659Slot } from './returns-1659.js';
import { panelPropertyRows, ulsterScotsField } from './feature-property-rows.mjs';
import { renderFeatureCrossLinksHtml } from './feature-cross-links.mjs';
import { isSearchPreviewEnabled } from '../../../ui/assets/search-preview-flag.js';
import { mountFeatureBottomSheet } from './bottom-sheet.js';
import { isLocalPath } from '../../../core/src/internal-notes.mjs';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller.js').UIControllerFields} UIControllerFields */
/** @typedef {import('geojson').Geometry} Geometry */
/** @typedef {import('../ui-controller-types.d.ts').MapRecord} MapRecord */
/** @typedef {import('../ui-controller-types.d.ts').DetailFeature} DetailFeature */
/** @typedef {import('../ui-controller-types.d.ts').FeatureDetailEntry} FeatureDetailEntry */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('../ui-controller-types.d.ts').HtmlElementRoot} HtmlElementRoot */
/** @typedef {import('../ui-controller-types.d.ts').InfoFeature} InfoFeature */
/** @typedef {import('../ui-controller-types.d.ts').FeatureStatisticView} FeatureStatisticView */
/** @typedef {import('../ui-controller-types.d.ts').EntityRow} EntityRow */

export class FeatureInfoMethods {
    /** @param {InfoFeature} feature @this {UIControllerThis} */
    isTimelineTransitionFeature(feature) {
        return Boolean(feature?.isTimelineTransitionFeature || feature?.mapId === '__timeline_transition__' || feature?.sourceLayer === 'timeline-transition');
    }

    /** @param {Record<string, unknown> | null | undefined} props @param {string[]} [excludeKeys] @this {UIControllerThis} */
    renderTimelineTransitionPropertyRows(props, excludeKeys = []) {
        const excluded = new Set(excludeKeys);
        const rows = Object.entries(props || {})
            .filter(([key, value]) => !excluded.has(key) && value !== null && value !== undefined && value !== '' && typeof value !== 'object')
            .map(([key, value]) => `
                <div class="feature-info__property">
                    <span class="feature-info__key">${this.escapeHtml(key)}</span>
                    <span class="feature-info__value">${this.escapeHtml(this.formatDisplayValue(value))}</span>
                </div>
            `)
            .join('');
        return rows || '<div class="feature-info__property"><span class="feature-info__value">No additional properties</span></div>';
    }

    /** @param {InfoFeature} feature @this {UIControllerThis} */
    renderTimelineTransitionFeatureInfo(feature) {
        const props = feature?.properties || {};
        const layerName = feature.layerName || props['transitionLayerName'] || `${props['fromMapName'] || 'Earlier layer'} to ${props['toMapName'] || 'Later layer'}`;
        const fromName = props['fromFeatureName'] || 'Earlier feature';
        const toName = props['toFeatureName'] || 'Later feature';
        const transitionType = props['transitionType'] || feature.transitionType || 'transfer';
        const transitionLabel = transitionType === 'split'
            ? 'Split / non-primary successor'
            : transitionType === 'unchanged'
                ? 'Retained overlap'
                : 'Transferred / non-primary overlap';
        const areaM2 = Number(props['area_m2'] ?? props['areaM2'] ?? props['area']);
        let metrics = '';
        if (Number.isFinite(areaM2) && areaM2 > 0) {
            const areaKm2 = areaM2 / 1000000;
            const areaSqMi = areaKm2 * 0.386102;
            metrics += `<div class="feature-info__metric feature-info__metric--top">
                <span class="feature-info__metric-label">Part area</span>
                <span class="feature-info__metric-value"><span class="metric-km">${this.formatNumber(areaKm2, 4)} km<sup>2</sup></span><br><span class="metric-mi">(${this.formatNumber(areaSqMi, 4)} sq mi)</span></span>
            </div>`;
        }
        const geometryMetrics = feature.geometry ? this.calculateGeodesicMetrics(feature.geometry) : null;
        if (geometryMetrics?.perimeter) {
            const perimKm = Number(geometryMetrics.perimeter);
            const perimMi = perimKm * 0.621371;
            metrics += `<div class="feature-info__metric feature-info__metric--top">
                <span class="feature-info__metric-label">Part perimeter</span>
                <span class="feature-info__metric-value"><span class="metric-km">${this.formatNumber(perimKm, 3)} km</span><br><span class="metric-mi">(${this.formatNumber(perimMi, 3)} mi)</span></span>
            </div>`;
        }
        /** @type {string[]} */
        const fromExcluded = [];
        /** @type {string[]} */
        const toExcluded = [];
        const transitionExcluded = [
            'fromProperties', 'toProperties', 'geometry', 'transitionId', 'name', 'transitionName',
            'fromFeatureName', 'toFeatureName', 'fromMapName', 'toMapName', 'transitionLayerName'
        ];
        return `
            <div class="feature-info__header-row">
                <span class="feature-info__color" style="background: ${this.escapeHtml(feature.color || MAP_COLOURS.featureSwatch)}"></span>
                <h4 class="feature-info__layer-name">${this.escapeHtml(layerName)}</h4>
            </div>
            <div class="feature-info__primary-name">${this.escapeHtml(feature.featureName || feature.name || `${fromName} to ${toName}`)}</div>
            ${metrics ? `<div class="feature-info__metrics">${metrics}</div>` : ''}
            <details class="feature-info__details" open>
                <summary class="feature-info__summary">Transition part</summary>
                <div class="feature-info__properties">
                    <div class="feature-info__property"><span class="feature-info__key">Type</span><span class="feature-info__value">${this.escapeHtml(transitionLabel)}</span></div>
                    ${this.renderTimelineTransitionPropertyRows(props, transitionExcluded)}
                </div>
            </details>
            <details class="feature-info__details" open>
                <summary class="feature-info__summary">Earlier feature: ${this.escapeHtml(fromName)}</summary>
                <div class="feature-info__properties">${this.renderTimelineTransitionPropertyRows(/** @type {Record<string, unknown>} */ (props['fromProperties'] || {}), fromExcluded)}</div>
            </details>
            <details class="feature-info__details" open>
                <summary class="feature-info__summary">Later feature: ${this.escapeHtml(toName)}</summary>
                <div class="feature-info__properties">${this.renderTimelineTransitionPropertyRows(/** @type {Record<string, unknown>} */ (props['toProperties'] || {}), toExcluded)}</div>
            </details>
        `;
    }
    /** @param {InfoFeature[]} features @param {MapRecord[]} mapConfigs @this {UIControllerThis} */
    showFeatureInfo(features, mapConfigs) {
        const panel = document.getElementById('featureInfo');
        const content = document.getElementById('featureInfoContent');
        if (!panel || !content) return;

        content.innerHTML = '';

        features.forEach((feature, featureIndex) => {
            const mapConfig = mapConfigs.find(m => m.id === feature.mapId)
                || /** @type {MapRecord | undefined} */ (dataService.getMapById(/** @type {string} */ (feature.mapId)))
                || window.mapController?.layerStates?.get(/** @type {string} */ (feature.mapId))?.config;
            const props = feature.properties || {};
            const geometry = feature.geometry;

            const div = document.createElement('div');
            div.className = 'feature-info__section';

            if (this.isTimelineTransitionFeature(feature)) {
                div.innerHTML = this.renderTimelineTransitionFeatureInfo(feature);
                content.appendChild(div);
                return;
            }

            let html = `
            <div class="feature-info__header-row">
                    <span class="feature-info__color" style="background: ${mapConfig?.style?.color || MAP_COLOURS.swatch}"></span>
                    <h4 class="feature-info__layer-name">${this.escapeHtml(this.catalogueMapName(mapConfig) || 'Unknown Layer')}</h4>
                </div>
            `;

            // Resolve primary name using map label config first, then common fallback keys.
            /** @type {string[]} */
            const preferredKeys = [];
            if (mapConfig?.labelProperty) preferredKeys.push(mapConfig.labelProperty);
            if (Array.isArray(mapConfig?.labelPropertyFallbacks)) {
                preferredKeys.push(...mapConfig.labelPropertyFallbacks);
            }
            preferredKeys.push(
                'Name', 'name', 'NAME',
                'FinalR_DEA', 'DEA', 'DEANAME', 'WARDNAME', 'LGDNAME',
                'CONSTITUENCY', 'COUNTY', 'PARISH', 'BARONY'
            );
            const seenNameKeys = new Set();
            // A census statistic names its area itself ("Aldergrove_1", "Abbey (Antrim and
            // Newtownabbey LGD)"), where the tiles may carry only a code.
            let primaryName = String(feature.statistic?.areaName || '').trim();
            for (const key of primaryName ? [] : preferredKeys) {
                if (!key || seenNameKeys.has(key)) continue;
                seenNameKeys.add(key);
                const val = props[key];
                if (typeof val === 'string' && val.trim()) {
                    primaryName = val.trim();
                    break;
                }
            }
            if (!primaryName) {
                const fallback = Object.entries(props).find(([k, v]) =>
                    typeof v === 'string' &&
                    v.trim() &&
                    /(name|title|label|dea|ward|district|constituency|county)/i.test(k)
                );
                // find() kept a string value.
                if (fallback) primaryName = /** @type {string} */ (fallback[1]).trim();
            }
            if (!primaryName) primaryName = 'Unnamed Feature';

            const detailId = this.cacheFeatureDetailEntry(mapConfig, feature, primaryName, feature.id || primaryName);

            // Interface in Irish (language preview, assets/i18n/i18n.js): the feature's own Irish
            // name leads when its data has one, and the English name follows it.
            const irishField = window.civgraphI18n?.placeNameField?.(mapConfig) || null;
            const irishName = irishField && typeof props[irishField] === 'string' ? /** @type {string} */ (props[irishField]).trim() : '';
            const showIrish = Boolean(irishName && irishName !== primaryName);
            const shownName = showIrish ? irishName : primaryName;
            const nameLang = showIrish ? ' lang="ga"' : '';
            if (mapConfig?.id) {
                html += `<button type="button" class="feature-info__primary-name feature-info__primary-name-link" data-feature-detail-id="${this.escapeHtml(detailId)}"${nameLang}>${this.escapeHtml(shownName)}</button>`;
            } else {
                html += `<div class="feature-info__primary-name"${nameLang}>${this.escapeHtml(shownName)}</div>`;
            }
            if (showIrish) {
                html += `<div class="feature-info__name-en"><span>English name</span>: <span lang="en" translate="no">${this.escapeHtml(primaryName)}</span></div>`;
            }

            if (feature.statistic) html += this._censusStatisticHtml(feature.statistic);

            html += this._featureMetricsHtml(feature, props, geometry);

            if (isSearchPreviewEnabled()) {
                html += renderFeatureCrossLinksHtml(primaryName, this.featureElectionKind(mapConfig), (v) => this.escapeHtml(v));
            }

            // A Wikipedia-style locator map of the current view with this feature in red
            // (packages/map/app/map-image-export.js); offered where the app can draw one.
            if (mapConfig?.id && typeof this.onExportMapImage === 'function') {
                html += `<div class="feature-info__export"><button type="button" class="btn btn--sm btn--outline feature-info__export-btn" data-map-id="${this.escapeHtml(mapConfig.id)}" data-feature-index="${featureIndex}" data-feature-name="${this.escapeHtml(primaryName === 'Unnamed Feature' ? '' : primaryName)}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg><span data-export-label>Download locator map (SVG)</span></button></div>`;
            }

            html += censusReturnsSlot(mapConfig?.id, props) + returns1659Slot(mapConfig?.id, props);

            // Render all properties in a collapsible table: the fields the map's labels come from
            // first, in English, Irish and Ulster-Scots where it has them (feature-property-rows.mjs).
            const labelFields = labelFieldsForDetails(/** @type {import('../renderer/labels.js').RendererLayer} */ (/** @type {unknown} */ (mapConfig || {})));
            const filteredProps = panelPropertyRows(props, {
                english: [labelFields.english, ...(Array.isArray(mapConfig?.labelPropertyFallbacks) ? mapConfig.labelPropertyFallbacks : [])],
                irish: labelFields.irish || irishField || '',
                ulsterScots: ulsterScotsField(/** @type {{ popupProperties?: unknown, categoricalProperties?: unknown } | undefined} */ (/** @type {unknown} */ (mapConfig)), props)
            });

            if (filteredProps.length > 0) {
                html += `
            <details class="feature-info__details">
                        <summary class="feature-info__summary">All Properties (${filteredProps.length})</summary>
                        <div class="feature-info__properties">
                `;

                filteredProps.forEach(({ key, value, label }) => {
                    // Whole numbers as whole numbers: a count or a code read as "19.00".
                    const displayValue = typeof value === 'number'
                        ? (Number.isInteger(value)
                            // Separators only from 10,000: a year or a code stays "1969", not "1,969".
                            ? (Math.abs(value) >= 10000 ? siteNumber(value) : String(value))
                            : this.formatNumber(value))
                        : this.escapeHtml(String(value));
                    const lang = label ? ` data-label-field="${label}"` : '';
                    html += `<div class="feature-info__property${label ? ' feature-info__property--label' : ''}"${lang}>
                        <span class="feature-info__key">${this.escapeHtml(key)}</span>
                        <span class="feature-info__value">${displayValue}</span>
                    </div>`;
                });

                html += '</div></details>';
            }

            div.innerHTML = html;
            bindCensusReturns(div, mapConfig?.id, props);
            bindReturns1659(div, mapConfig?.id, props);
            content.appendChild(div);
        });

        // Setup close button
        const closeBtn = document.getElementById('featureInfoClose');
        if (closeBtn) {
            closeBtn.onclick = () => this.hideFeatureInfo();
        }

        // Setup metric precision toggle
        this._bindFeatureMetricToggles(content);

        /** @type {NodeListOf<ViewElement>} */ (content.querySelectorAll('.feature-info__export-btn')).forEach((btn) => {
            btn.addEventListener('click', () => {
                const feature = /** @type {Partial<InfoFeature>} */ (features[Number(btn.dataset['featureIndex'])] || {});
                this.onExportMapImage?.(/** @type {string} */ (btn.dataset['mapId']), 'svg', {
                    trigger: btn,
                    selection: { properties: feature.properties || {}, name: btn.dataset['featureName'] || '' }
                });
            });
        });

        /** @type {NodeListOf<ViewElement>} */ (content.querySelectorAll('.feature-info__primary-name-link')).forEach((btn) => {
            btn.addEventListener('click', () => {
                const detailId = btn.dataset['featureDetailId'];
                if (detailId) this.showFeatureDetailInCatalogue(detailId);
            });
        });

        const sheetHost = /** @type {UIControllerThis & { _featureBottomSheet?: ReturnType<typeof mountFeatureBottomSheet> }} */ (this);
        if (!sheetHost._featureBottomSheet) {
            sheetHost._featureBottomSheet = mountFeatureBottomSheet({
                panel,
                signal: this.lifecycle.signal,
                onDismiss: () => this.hideFeatureInfo()
            });
        } else {
            sheetHost._featureBottomSheet.reset();
        }
        panel.classList.remove('hidden');
    }

    /**
     * A census statistic's figures for one area: the mapped value, the count and the total it
     * is a share of, the table's other columns, and the source with its licence.
     */
    /** @param {FeatureStatisticView} statistic @this {UIControllerThis} */
    _censusStatisticHtml(statistic) {
        /** @param {unknown} value */
        const esc = (value) => this.escapeHtml(String(value ?? ''));
        const rows = [];
        if (statistic.missing) {
            rows.push(`<div class="feature-info__metric"><span class="feature-info__metric-label">${esc(statistic.valueLabel)}</span><span class="feature-info__metric-value">No figure</span></div>`);
        } else {
            rows.push(`<div class="feature-info__metric feature-info__statistic-value"><span class="feature-info__metric-label">${esc(statistic.valueLabel)}</span><span class="feature-info__metric-value" data-census-value>${esc(statistic.valueText)}</span></div>`);
            if (statistic.numeratorText && statistic.denominatorText) {
                rows.push(`<div class="feature-info__metric"><span class="feature-info__metric-label">Count</span><span class="feature-info__metric-value" data-census-denominator>${esc(statistic.summary)}</span></div>`);
            } else if (statistic.denominatorText || statistic.denominatorLabel) {
                rows.push(`<div class="feature-info__metric"><span class="feature-info__metric-label">Share of</span><span class="feature-info__metric-value" data-census-denominator>${esc(statistic.denominatorText ? `${statistic.denominatorText} ${statistic.denominatorLabel || ''}` : statistic.denominatorLabel)}</span></div>`);
            }
        }
        // A "Most common" map: how near the second is, then every category, the largest first.
        if (statistic.near) rows.push(`<div class="feature-info__metric"><span class="feature-info__metric-label">${esc(statistic.near.label)}</span><span class="feature-info__metric-value">${esc(statistic.near.text)}</span></div>`);
        for (const item of statistic.breakdown || []) {
            const swatch = item.colour ? `<i class="feature-info__swatch" style="background:${esc(item.colour)}" aria-hidden="true"></i>` : '';
            rows.push(`<div class="feature-info__metric" data-census-category><span class="feature-info__metric-label">${swatch}${esc(item.label)}</span><span class="feature-info__metric-value">${esc(item.count)}${item.share ? ` (${esc(item.share)})` : ''}</span></div>`);
        }
        for (const item of statistic.breakdown ? [] : statistic.other || []) {
            rows.push(`<div class="feature-info__metric"><span class="feature-info__metric-label">${esc(item.label)}</span><span class="feature-info__metric-value">${esc(item.text)}</span></div>`);
        }
        const why = statistic.missing && statistic.noFigureNote ? `<p class="feature-info__statistic-source" data-census-no-figure>${esc(statistic.noFigureNote)}</p>` : '';
        const sourceText = statistic.sourceTitle ? esc(statistic.sourceTitle) : '';
        const source = statistic.sourceUrl && sourceText
            ? `<a href="${esc(statistic.sourceUrl)}" target="_blank" rel="noopener">${sourceText}</a>`
            : sourceText;
        const licence = statistic.licence
            ? (statistic.licence.url ? `<a href="${esc(statistic.licence.url)}" target="_blank" rel="noopener">${esc(statistic.licence.short || statistic.licence.name)}</a>` : esc(statistic.licence.short || statistic.licence.name))
            : '';
        const drawerBtn = isSearchPreviewEnabled() && (statistic.sourceTitle || statistic.sourceUrl)
            ? ` <button type="button" class="cg-source-trigger" data-source-drawer data-source-title="${esc(statistic.sourceTitle || '')}" data-source-url="${esc(statistic.sourceUrl || '')}" data-source-licence="${esc(statistic.licence ? (statistic.licence.short || statistic.licence.name || '') : '')}" data-source-licence-url="${esc(statistic.licence?.url || '')}">Details</button>`
            : '';
        const cite = source || licence
            ? (source && licence
                ? `<p class="feature-info__statistic-source" data-i18n-phrase>Source: ${source}, ${licence}${drawerBtn}</p>`
                : `<p class="feature-info__statistic-source" data-i18n-phrase>Source: ${source || licence}${drawerBtn}</p>`)
            : '';
        return `<div class="feature-info__metrics feature-info__statistic" data-census-statistic="${esc(statistic.entryId)}">${rows.join('')}</div>${why}${cite}`;
    }

    /**
     * Area, perimeter and elevation for a feature, with both units. Shared by the map popup and
     * the feature's page in the catalogue (UX review 2026-10-31, M7), which showed only the raw
     * SHAPE_AREA and SHAPE_LENGTH. The area and perimeter are buttons (M9): a click shows more
     * decimal places, and a keyboard could not reach them as divs.
     */
    /** @param {InfoFeature | DetailFeature | FeatureDetailEntry['feature']} feature @param {Record<string, unknown>} props @param {Geometry | null | undefined} geometry @this {UIControllerThis} */
    _featureMetricsHtml(feature, props, geometry) {
        let html = '';
        // Calculate area and perimeter if available. Prefer a stored
        // full-feature area attribute (e.g. Shape_Area) — it is duplicated
        // onto every tile fragment, so it is correct even when the polygon
        // is split across tiles, unlike area derived from clipped geometry.
        // The source's figures: numbers, or numbers written as text.
        let area = /** @type {number | string | undefined} */ (props['Area'] || props['area'] || props['AREA'] || props['Shape_Area'] || props['SHAPE_AREA'] || props['Shape__Area'] || props['SHAPE__AREA']);
        let perimeter = /** @type {number | string | undefined} */ (props['Perimeter'] || props['perimeter'] || props['PERIMETER']);

        // Derived metrics are LABELLED when the geometry they came from is a fragment.
        //
        // Geometry reaches here from queryRenderedFeatures, which clips to the tile a
        // feature was drawn in. A polygon wholly inside one tile measures correctly; one
        // crossing a boundary measures only the piece that was found. That is how the
        // same feature reported 446.84 km² one way and 71.15 km² the other, with
        // nothing to say which was which -- Lisburn's district is about 440.
        //
        // Suppressing the figure entirely was the first attempt and it was worse: BOTH
        // paths here use rendered features, so it removed the correct 446.84 as well.
        // A stored attribute such as Shape_Area is duplicated onto every fragment and
        // is always whole, so where one exists it is used and the label stays plain.
        // Where none exists the measurement is still shown, as "Part area" and
        // "Part perimeter" -- the same words renderTimelineTransitionFeatureInfo uses
        // for the same reason a few hundred lines above.
        let metricsArePartial = false;
        // Whole-feature figures measured from the source at build time (feature index),
        // attached by the map adapter. In km, the same units the clipped path produces.
        if (!area && Number(feature.wholeAreaM2) > 0) area = Number(feature.wholeAreaM2) / 1e6;
        if (!perimeter && Number(feature.wholePerimeterM) > 0) perimeter = Number(feature.wholePerimeterM) / 1000;
        if (geometry && (!area || !perimeter)) {
            const metrics = this.calculateGeodesicMetrics(geometry);
            if (!area && metrics.area) {
                area = metrics.area;
                if (feature.geometryIsClipped) metricsArePartial = true;
            }
            if (!perimeter && metrics.perimeter) {
                perimeter = metrics.perimeter;
                if (feature.geometryIsClipped) metricsArePartial = true;
            }
        }
        const areaLabel = metricsArePartial ? 'Part area' : 'Area';
        const perimeterLabel = metricsArePartial ? 'Part perimeter' : 'Perimeter';

        // Get elevation data
        // The elevation model's figures, where the source has them.
        const minElevM = /** @type {number | null | undefined} */ (props['minElev_m']);
        const maxElevM = /** @type {number | null | undefined} */ (props['maxElev_m']);
        const minElevFt = /** @type {number | null | undefined} */ (props['minElev_ft']);
        const maxElevFt = /** @type {number | null | undefined} */ (props['maxElev_ft']);
        let meanElevM = /** @type {number | null | undefined} */ (props['meanElev_m']);
        let meanElevFt = /** @type {number | null | undefined} */ (props['meanElev_ft']);
        if ((meanElevM === undefined || meanElevM === null || isNaN(meanElevM)) &&
            minElevM !== undefined && minElevM !== null && !isNaN(minElevM) &&
            maxElevM !== undefined && maxElevM !== null && !isNaN(maxElevM)) {
            meanElevM = (Number(minElevM) + Number(maxElevM)) / 2;
        }
        if ((meanElevFt === undefined || meanElevFt === null || isNaN(meanElevFt)) &&
            meanElevM !== undefined && meanElevM !== null && !isNaN(meanElevM)) {
            meanElevFt = Math.round(Number(meanElevM) * 3.28084);
        }

        // Format spatial metrics with dual units and toggle precision
        if (area || perimeter || (minElevM !== undefined && maxElevM !== undefined)) {
            html += '<div class="feature-info__metrics">';
            if (area) {
                let areaKm2 = typeof area === 'number' ? area : parseFloat(area);
                if (Number.isFinite(areaKm2) && areaKm2 > 100000) {
                    areaKm2 = areaKm2 / 1000000;
                }
                if (!isNaN(areaKm2)) {
                    const areaSqMi = areaKm2 * 0.386102;
                    html += `<button type="button" class="feature-info__metric feature-info__metric--clickable feature-info__metric--top" title="Show more decimal places" data-area-km="${areaKm2}" data-area-mi="${areaSqMi}" data-precision="2">
                        <span class="feature-info__metric-label">${areaLabel}</span>
                        <span class="feature-info__metric-value feature-info__metric-value--underline">
                            <span class="metric-km">${this.formatNumber(areaKm2, 2)} km<sup>2</sup></span><br>
                            <span class="metric-mi">(${this.formatNumber(areaSqMi, 2)} sq mi)</span>
                        </span>
                    </button>`;
                }
            }
            if (perimeter) {
                let perimKm = typeof perimeter === 'number' ? perimeter : parseFloat(perimeter);
                if (Number.isFinite(perimKm) && perimKm > 100000) {
                    perimKm = perimKm / 1000;
                }
                if (!isNaN(perimKm)) {
                    const perimMi = perimKm * 0.621371;
                    html += `<button type="button" class="feature-info__metric feature-info__metric--clickable feature-info__metric--top" title="Show more decimal places" data-perim-km="${perimKm}" data-perim-mi="${perimMi}" data-precision="2">
                        <span class="feature-info__metric-label">${perimeterLabel}</span>
                        <span class="feature-info__metric-value feature-info__metric-value--underline">
                            <span class="metric-km">${this.formatNumber(perimKm, 2)} km</span><br>
                            <span class="metric-mi">(${this.formatNumber(perimMi, 2)} mi)</span>
                        </span>
                    </button>`;
                }
            }
            // Elevation on one line -- range, then mean -- where all three are known. Three
            // separate cards took a third of a phone screen to say three numbers.
            /** @param {unknown} v */
            const hasElev = (v) => v !== undefined && v !== null && !isNaN(/** @type {number} */ (v));
            if (hasElev(minElevM) && hasElev(maxElevM)) {
                // A minimum a little below sea level inland (West Tyrone's -0.7 m) is the elevation
                // model's noise, not a hollow: it reads as about 0 (UX review 2026-10-31, L8).
                const nearZero = Number(minElevM) < 0 && Number(minElevM) > -5;
                const minText = nearZero ? '≈0' : this.formatNumber(Number(minElevM), 1);
                const minFt = nearZero ? '≈0' : (minElevFt || Math.round(Number(minElevM) * 3.28084));
                const maxFt = maxElevFt || Math.round(Number(maxElevM) * 3.28084);
                html += `<div class="feature-info__metric feature-info__metric--elevation">
                    <span class="feature-info__metric-label">Elevation</span>
                    <span class="feature-info__metric-value">
                        <span class="metric-km"${nearZero ? ` title="${this.formatNumber(Number(minElevM), 1)} m in the elevation model"` : ''}>${minText}–${this.formatNumber(Number(maxElevM), 1)} m</span><br>
                        <span class="metric-mi">(${minFt}–${maxFt} ft)${hasElev(meanElevM) ? ` · mean ${this.formatNumber(Number(meanElevM), 1)} m` : ''}</span>
                    </span>
                </div>`;
            } else if (minElevM !== undefined && minElevM !== null && !isNaN(minElevM)) {
                html += `<div class="feature-info__metric">
                    <span class="feature-info__metric-label">Min Elevation</span>
                    <span class="feature-info__metric-value">
                        <span class="metric-km">${this.formatNumber(minElevM, 1)} m</span><br>
                        <span class="metric-mi">(${minElevFt || Math.round(minElevM * 3.28084)} ft)</span>
                    </span>
                </div>`;
            }
            const elevationCombined = hasElev(minElevM) && hasElev(maxElevM);
            if (!elevationCombined && meanElevM !== undefined && meanElevM !== null && !isNaN(meanElevM)) {
                html += `<div class="feature-info__metric">
                    <span class="feature-info__metric-label">Mean Elevation</span>
                    <span class="feature-info__metric-value">
                        <span class="metric-km">${this.formatNumber(meanElevM, 1)} m</span><br>
                        <span class="metric-mi">(${meanElevFt || Math.round(meanElevM * 3.28084)} ft)</span>
                    </span>
                </div>`;
            }
            if (!elevationCombined && maxElevM !== undefined && maxElevM !== null && !isNaN(maxElevM)) {
                html += `<div class="feature-info__metric">
                    <span class="feature-info__metric-label">Max Elevation</span>
                    <span class="feature-info__metric-value">
                        <span class="metric-km">${this.formatNumber(maxElevM, 1)} m</span><br>
                        <span class="metric-mi">(${maxElevFt || Math.round(maxElevM * 3.28084)} ft)</span>
                    </span>
                </div>`;
            }
            html += '</div>';
        }
        return html;
    }

    /** The area and perimeter buttons' precision toggle, wherever they are rendered. */
    /** @param {HtmlElementRoot} container @this {UIControllerThis} */
    _bindFeatureMetricToggles(container) {
        container?.querySelectorAll('.feature-info__metric--clickable').forEach((metric) => {
            metric.addEventListener('click', () => {
                const currentPrecision = parseInt(/** @type {string} */ (metric.dataset['precision'])) || 2;
                const newPrecision = currentPrecision === 2 ? 10 : 2;
                metric.dataset['precision'] = String(newPrecision);
                const kmSpan = metric.querySelector('.metric-km');
                const miSpan = metric.querySelector('.metric-mi');
                if (metric.dataset['areaKm']) {
                    const areaKm = parseFloat(metric.dataset['areaKm']);
                    const areaMi = parseFloat(/** @type {string} */ (metric.dataset['areaMi']));
                    if (kmSpan) kmSpan.textContent = `${this.formatNumber(areaKm, newPrecision)} km2`;
                    if (miSpan) miSpan.textContent = `(${this.formatNumber(areaMi, newPrecision)} sq mi)`;
                }
                if (metric.dataset['perimKm']) {
                    const perimKm = parseFloat(metric.dataset['perimKm']);
                    const perimMi = parseFloat(/** @type {string} */ (metric.dataset['perimMi']));
                    if (kmSpan) kmSpan.textContent = `${this.formatNumber(perimKm, newPrecision)} km`;
                    if (miSpan) miSpan.textContent = `(${this.formatNumber(perimMi, newPrecision)} mi)`;
                }
            });
        });
    }

    /**
     * A feature's name for display: source capitals ("WEST TYRONE") in title case (UX review
     * 2026-10-31, M7); a name already in mixed case is left as it is.
     */
    /** @param {string} name @this {UIControllerThis} */
    featureDisplayName(name) {
        const text = String(name || '').trim();
        if (!text || /[a-z]/.test(text) || !/[A-Z]{2}/.test(text)) return text;
        const small = new Set(['and', 'of', 'the', 'on', 'upon', 'in', 'with', 'by']);
        return text.toLowerCase().replace(/[a-zÀ-ɏ']+/g, (word, offset) => {
            if (offset > 0 && small.has(word)) return word;
            return word.charAt(0).toUpperCase() + word.slice(1);
        });
    }

    /** Which election history a map's features have, judged from the map's name: a Westminster
     * or Assembly constituency, a District Electoral Area or a council. Null for any other map. */
    /** @param {MapRecord | null | undefined} mapConfig @this {UIControllerThis} */
    featureElectionKind(mapConfig) {
        const name = `${mapConfig?.name || ''} ${mapConfig?.category || ''} ${mapConfig?.id || ''}`;
        if (/district electoral area|\bdeas?\b/i.test(name)) return 'dea';
        if (/local government district|\blgds?\b|council/i.test(name)) return 'lgd';
        if (/constituenc/i.test(name)) return 'constituency';
        return null;
    }

    /** @param {string} detailId @param {boolean} [addToHistory] @param {{ restoreState?: boolean, focus?: boolean }} [options] @this {UIControllerThis} */
    showFeatureDetailInCatalogue(detailId, addToHistory = true, options = {}) {
        const entry = this._featureDetailCache?.get(detailId);
        if (!entry) return;
        const { feature, mapConfig, primaryName } = entry;
        // Back to the catalogue returns to the feature's map's row (showCatalogueListView).
        /** @type {UIControllerFields['_returnMapId']} */ this._returnMapId = mapConfig?.id || null;
        const activeTabId = this._getActivePaneTabId();

        if (addToHistory) {
            const current = this.catalogueHistory[this.catalogueHistoryIndex];
            if (current?.type === 'feature-detail' && current.detailId === detailId) {
                this.updateCatalogueNavButtons();
                this.updateCatalogueHomeButton();
                return;
            }
            this._pushCatalogueTabHistoryIfNeeded(activeTabId);
            this._pushCatalogueHistoryEntry({ type: 'feature-detail', detailId });
        }

        if (activeTabId !== 'catalogue') {
            this.showTab('catalogue');
        }
        if (this._currentDetailViewKey !== `feature:${detailId}`) this._rememberDetailViewState();
        const detailView = this._revealCatalogueDetailView();
        if (!detailView) return;
        const viewState = this._detailViewStateFor(`feature:${detailId}`, Boolean(options.restoreState));

        /** @param {unknown} value */
        const esc = (value) => this.escapeHtml(value);
        const props = feature?.properties || {};
        const displayName = this.featureDisplayName(primaryName || 'Feature');
        const electoralHistory = entry?.electoralHistory || null;
        const historyKind = electoralHistory?.kind === 'dea' || electoralHistory?.kind === 'lgd' ? electoralHistory.kind : null;
        const historyColumns = historyKind ? this._areaHistoryColumns(historyKind) : null;
        const historyRows = historyKind ? (electoralHistory?.historyRows || []) : null;
        const historyTableId = historyKind ? `catalogue-feature-${historyKind}-history-table` : null;

        // The popup's area, perimeter and elevation, first (M7): the attribute list below gave
        // SHAPE_AREA 2,115,199,905.278 with no unit instead.
        const metricsHtml = this._featureMetricsHtml(feature, props, feature?.geometry || null);

        // Attributes a reader can use first; the renderer's ids and GIS bookkeeping (civ_fid,
        // OBJECTID, Shape_*) behind "All attributes", with the units the bookkeeping is in.
        /** @param {string} key @param {unknown} value */
        const internalKey = (key, value) =>
            /^(civ_fid|area_id|fid|objectid(_\d+)?|ogc_fid|shape_{1,2}(area|length|leng)|globalid|st_area\(shape\)|st_length\(shape\)|(min|max|mean)elev_(m|ft))$/i.test(key)
            || (key === 'id' && (typeof value === 'number' || /^\d+$/.test(String(value))));
        /** @param {string} key */
        const unitOf = (key) => (/^shape_{1,2}area$|^st_area/i.test(key) ? ' (m²)' : /^shape_{1,2}(length|leng)$|^st_length/i.test(key) ? ' (m)' : '');
        const present = Object.entries(props).filter(([, value]) => value !== null && value !== undefined && value !== '' && !isLocalPath(value));
        /** @param {[string, unknown]} entry */
        const metaRow = ([key, value]) => `
            <div class="catalogue-detail__meta-row">
                <span class="catalogue-detail__meta-label">${esc(key)}${esc(unitOf(key))}</span>
                <span class="catalogue-detail__meta-value">${esc(typeof value === 'string' ? value : this.formatDisplayValue(value))}</span>
            </div>`;
        const plain = present.filter(([key, value]) => !internalKey(key, value));
        const internal = present.filter(([key, value]) => internalKey(key, value));

        const electionKind = this.featureElectionKind(mapConfig);
        const featureBbox = this.getFeatureBBox(feature?.geometry);
        /** @param {string} cls @param {string} label @param {string} icon @param {string} [extra] */
        const actionButton = (cls, label, icon, extra = '') => `<button type="button" class="btn btn--sm catalogue-detail__action ${cls}" ${extra}>${icon}<span class="catalogue-detail__action-label">${esc(label)}</span></button>`;
        const linkIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
        const downloadIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
        const zoomIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
        const historyIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 3v18h18"/><rect x="7" y="12" width="3" height="6"/><rect x="12" y="8" width="3" height="10"/><rect x="17" y="4" width="3" height="14"/></svg>';

        detailView.setAttribute('aria-busy', 'false');
        detailView.innerHTML = `
            <div class="catalogue-detail__card">
                <div class="catalogue-detail__color" style="background-color: ${esc((mapConfig?.id && this._catalogueNext?.detailNames?.(mapConfig.id)?.colour) || mapConfig?.style?.color || MAP_COLOURS.swatch)}"></div>
                <h2 class="catalogue-detail__name" id="catalogueDetailHeading" tabindex="-1">${esc(displayName)}</h2>
                <div class="catalogue-detail__date">${esc(this.catalogueMapName(mapConfig))}</div>
            </div>
            <div class="catalogue-detail__feature-actions">
                ${actionButton('feature-load-btn', 'Add to map', this.getLoadButtonIcon(false))}
                ${actionButton('feature-visibility-btn', 'Show', this.getVisibilityButtonIcon(false))}
                ${featureBbox ? actionButton('feature-zoom-btn', 'Zoom to', zoomIcon) : ''}
                ${actionButton('feature-copy-url-btn', 'Copy link', linkIcon)}
                <div class="download-btn-group">
                    ${actionButton('feature-download-fgb-btn', 'Download', downloadIcon, 'title="Download as FlatGeobuf"')}
                    <button type="button" class="btn btn--icon btn--sm download-btn--dropdown feature-download-menu-btn" title="More download formats" aria-label="More download formats">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
                    </button>
                    <div class="download-dropdown hidden feature-download-dropdown">
                        <button type="button" class="download-dropdown__item feature-download-alt-btn" data-format="geojson">GeoJSON</button>
                        <button type="button" class="download-dropdown__item feature-download-alt-btn" data-format="json">JSON</button>
                        <button type="button" class="download-dropdown__item feature-download-alt-btn" data-format="csv">CSV</button>
                    </div>
                </div>
                ${electionKind && !historyKind ? actionButton('feature-election-history-btn', 'Election history', historyIcon, `data-election-entity-detail-kind="${esc(electionKind)}" data-election-entity-detail-key="${esc(displayName)}" data-entity-label="${esc(displayName)}"`) : ''}
            </div>
            ${isSearchPreviewEnabled() ? renderFeatureCrossLinksHtml(displayName, electionKind, esc) : ''}
            ${metricsHtml}
            ${historyColumns && historyRows
                ? `<section class="catalogue-detail__section" aria-labelledby="${historyTableId}-h">
                <h3 class="catalogue-detail__section-title" id="${historyTableId}-h">Election history (${historyRows.length})</h3>
                <div data-entity-table-host="${historyTableId}"></div>
            </section>`
                : ''}
            ${censusReturnsSlot(mapConfig?.id, props)}
            ${returns1659Slot(mapConfig?.id, props)}
            <section class="catalogue-detail__section" aria-labelledby="catalogueFeatureAttrsH">
                <h3 class="catalogue-detail__section-title" id="catalogueFeatureAttrsH">Attributes</h3>
                <div class="catalogue-detail__meta">${plain.map(metaRow).join('') || '<div class="catalogue-detail__meta-row"><span class="catalogue-detail__meta-value">No attributes</span></div>'}</div>
                ${internal.length ? `<details class="catalogue-detail__technical">
                    <summary>All attributes (${present.length})</summary>
                    <div class="catalogue-detail__meta">${present.map(metaRow).join('')}</div>
                </details>` : ''}
            </section>
        `;

        bindCensusReturns(detailView, mapConfig?.id, props);
        bindReturns1659(detailView, mapConfig?.id, props);
        detailView.querySelector('.feature-load-btn')?.addEventListener('click', async () => {
            const mapId = mapConfig?.id;
            const featureIndex = feature?.id;
            if (!mapId || featureIndex === undefined || featureIndex === null) return;
            const isLoaded = this.onCheckFeatureLoaded ? !!this.onCheckFeatureLoaded(mapId, featureIndex) : false;
            if (isLoaded) {
                this.onPartialFeatureUnload?.(mapId, featureIndex);
            } else if (this.onFeatureLoad) {
                await this.onFeatureLoad(mapId, featureIndex, primaryName, featureBbox);
            }
            this.syncFeatureDetailActionButtons(detailView, detailId);
        });

        detailView.querySelector('.feature-visibility-btn')?.addEventListener('click', () => {
            const mapId = mapConfig?.id;
            const featureIndex = feature?.id;
            if (!mapId || featureIndex === undefined || featureIndex === null) return;
            if (this.onPartialFeatureToggle) {
                this.onPartialFeatureToggle(mapId, featureIndex);
            }
            this.syncFeatureDetailActionButtons(detailView, detailId);
        });

        detailView.querySelector('.feature-zoom-btn')?.addEventListener('click', () => {
            if (!featureBbox || !this.onZoomToBbox) return;
            this.onZoomToBbox([[featureBbox[1], featureBbox[0]], [featureBbox[3], featureBbox[2]]]);
            // On a phone the catalogue covers the map: show the map it zoomed.
            this.onShowOnMap?.(displayName);
        });

        detailView.querySelector('.feature-copy-url-btn')?.addEventListener('click', (event) => {
            this.copyFeatureUrl(detailId, /** @type {HTMLElement | null} */ (event.currentTarget));
        });

        detailView.querySelector('.feature-download-fgb-btn')?.addEventListener('click', () => {
            this.downloadFeature(detailId, 'fgb');
        });

        const dropdown = /** @type {ViewElement | null} */ (detailView.querySelector('.feature-download-dropdown'));
        detailView.querySelector('.feature-download-menu-btn')?.addEventListener('click', (event) => {
            event.stopPropagation();
            if (dropdown) this.toggleDownloadDropdown(dropdown, /** @type {HTMLElement} */ (event.currentTarget));
        });

        /** @type {NodeListOf<ViewElement>} */ (detailView.querySelectorAll('.feature-download-alt-btn')).forEach((btn) => {
            btn.addEventListener('click', (event) => {
                event.stopPropagation();
                this.downloadFeature(detailId, /** @type {string} */ (btn.dataset['format']));
                if (dropdown) this.closeDownloadDropdown(dropdown);
            });
        });
        this._bindFeatureMetricToggles(detailView);
        if (historyColumns && historyRows) {
            // The history's columns and rows are made with its table id (historyKind).
            const tableId = /** @type {string} */ (historyTableId);
            const host = /** @type {ViewElement | null} */ (detailView.querySelector(`[data-entity-table-host="${tableId}"]`));
            if (!viewState.tables[tableId]) viewState.tables[tableId] = {};
            if (host) {
                this._mountEntityTable(host, {
                    tableId,
                    columns: historyColumns,
                    rows: historyRows,
                    caption: `${displayName}: elections`,
                    rowClassNameFn: (/** @type {EntityRow} */ row) => (row.isByElection ? 'catalogue-detail__entity-row--by-election' : ''),
                    persist: viewState.tables[tableId]
                });
            }
        }
        this._bindEntityDetailClicks(detailView);
        this.syncFeatureDetailActionButtons(detailView, detailId);
        this._settleDetailView(detailView, viewState, options);
    }

    /** @this {UIControllerThis} */
    hideFeatureInfo() {
        const panel = document.getElementById('featureInfo');
        if (panel) panel.classList.add('hidden');
    }
}
