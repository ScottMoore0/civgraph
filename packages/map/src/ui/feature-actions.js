/**
 * A feature's page and its actions: its name and cache entry, share link, downloads (GeoJSON, CSV, FGB), zoom
 * from a table row, and its area and perimeter.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import { siteNumber } from '../../../core/src/format.js';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('geojson').Geometry} Geometry */
/** @typedef {import('../ui-controller-types.d.ts').MapRecord} MapRecord */
/** @typedef {import('../ui-controller-types.d.ts').DetailFeature} DetailFeature */
/** @typedef {import('../ui-controller-types.d.ts').FeatureDetailEntry} FeatureDetailEntry */
/** @typedef {import('../ui-controller-types.d.ts').EntityDetail} EntityDetail */

export class FeatureActionMethods {
    /**
     * Resolve the primary feature name for table/detail interactions.
     */
    /**
     * @param {{ properties?: Record<string, unknown> | null } | null | undefined} feature
     * @param {MapRecord | null | undefined} mapConfig
     * @returns {{ key: string | null, value: string }}
     * @this {UIControllerThis}
     */
    resolveFeaturePrimaryName(feature, mapConfig) {
        const props = feature?.properties || {};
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
        const seen = new Set();
        for (const key of preferredKeys) {
            if (!key || seen.has(key)) continue;
            seen.add(key);
            const val = props[key];
            if (typeof val === 'string' && val.trim()) {
                return { key, value: val.trim() };
            }
        }
        const fallback = Object.entries(props).find(([k, v]) =>
            typeof v === 'string' &&
            v.trim() &&
            /(name|title|label|dea|ward|district|constituency|county)/i.test(k)
        );
        // find() kept a string value.
        if (fallback) return { key: fallback[0], value: /** @type {string} */ (fallback[1]).trim() };
        return { key: null, value: 'Unnamed Feature' };
    }

    /** @param {string | undefined} mapId @param {string | number | undefined} featureId @param {string} primaryName @this {UIControllerThis} */
    createFeatureDetailId(mapId, featureId, primaryName) {
        return `${mapId || 'feature'}:${featureId ?? primaryName}`;
    }

    /** @param {string} kind @param {string} key @this {UIControllerThis} */
    createElectionEntityDetailId(kind, key) {
        return `election:${kind}:${key}`;
    }

    /** @param {Partial<EntityDetail> | null | undefined} entity @this {UIControllerThis} */
    cacheElectionEntityDetailEntry(entity) {
        if (!entity?.kind || !entity?.key) return null;
        const detailId = this.createElectionEntityDetailId(entity.kind, entity.key);
        // The test above held both kind and key.
        this._electionEntityDetailCache.set(detailId, /** @type {EntityDetail} */ (entity));
        return detailId;
    }

    /**
     * @param {MapRecord | null | undefined} mapConfig
     * @param {DetailFeature | null | undefined} feature
     * @param {string | null} [primaryNameOverride]
     * @param {string | number | null} [featureIdOverride]
     * @param {{ electoralHistory?: FeatureDetailEntry['electoralHistory'] } | null} [extra]
     * @this {UIControllerThis}
     */
    cacheFeatureDetailEntry(mapConfig, feature, primaryNameOverride = null, featureIdOverride = null, extra = null) {
        const primary = primaryNameOverride
            ? { value: primaryNameOverride }
            : this.resolveFeaturePrimaryName(feature, mapConfig);
        const featureId = featureIdOverride ?? feature?.id;
        const detailId = this.createFeatureDetailId(mapConfig?.id, featureId, primary.value);
        if (!this._featureDetailCache) this._featureDetailCache = new Map();
        this._featureDetailCache.set(detailId, {
            feature: {
                mapId: mapConfig?.id,
                id: featureId ?? primary.value,
                properties: feature?.properties || {},
                geometry: feature?.geometry || null,
                // Kept for the page's area and perimeter, which use the same rules as the popup.
                wholeAreaM2: feature?.wholeAreaM2,
                wholePerimeterM: feature?.wholePerimeterM,
                geometryIsClipped: feature?.geometryIsClipped
            },
            mapConfig,
            primaryName: primary.value,
            electoralHistory: extra?.electoralHistory || null
        });
        return detailId;
    }

    /** @param {unknown} value @this {UIControllerThis} */
    slugifyForFilename(value) {
        return String(value || 'feature')
            .normalize('NFKD')
            .replace(/[^\w\s-]/g, '')
            .trim()
            .replace(/[\s_-]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .toLowerCase() || 'feature';
    }

    /** @param {string} detailId @this {UIControllerThis} */
    buildFeatureFileBase(detailId) {
        const entry = this._featureDetailCache?.get(detailId);
        if (!entry) return 'feature';
        const mapSlug = this.slugifyForFilename(entry.mapConfig?.slug || entry.mapConfig?.id || entry.mapConfig?.name || 'map');
        const featureSlug = this.slugifyForFilename(entry.primaryName || entry.feature?.id || 'feature');
        return `${mapSlug}--${featureSlug}`;
    }

    /** @param {string} detailId @this {UIControllerThis} */
    buildFeatureGeoJSON(detailId) {
        const entry = this._featureDetailCache?.get(detailId);
        if (!entry) return null;
        return {
            type: 'FeatureCollection',
            features: [{
                type: 'Feature',
                id: entry.feature?.id ?? undefined,
                properties: entry.feature?.properties || {},
                geometry: entry.feature?.geometry || null
            }]
        };
    }

    /** @param {string} detailId @this {UIControllerThis} */
    buildFeatureShareUrl(detailId) {
        const entry = this._featureDetailCache?.get(detailId);
        if (!entry?.mapConfig?.id) return null;

        const url = new URL(window.location.href);
        const params = new URLSearchParams(url.hash.replace(/^#/, ''));
        const layers = new Set((params.get('layers') || '').split(',').filter(Boolean));
        layers.add(entry.mapConfig.id);
        params.set('layers', Array.from(layers).join(','));
        params.set('featureMap', entry.mapConfig.id);
        params.set('featureId', String(entry.feature?.id ?? ''));
        params.set('featureName', entry.primaryName || 'Feature');
        // No viewport: the link frames the feature on whatever screen opens it, rather than
        // showing the view the sender had panned to (QA 2026-11-11, H2).
        for (const key of ['lng', 'lat', 'zoom', 'z']) params.delete(key);
        url.hash = params.toString();
        return url.toString();
    }

    /** @param {string} detailId @param {HTMLElement | null | undefined} buttonEl @this {UIControllerThis} */
    copyFeatureUrl(detailId, buttonEl) {
        const shareUrl = this.buildFeatureShareUrl(detailId);
        if (!shareUrl) return;

        navigator.clipboard.writeText(shareUrl).then(() => {
            const originalTitle = buttonEl?.getAttribute('title');
            if (buttonEl) {
                buttonEl.setAttribute('title', 'Copied!');
                setTimeout(() => {
                    buttonEl.setAttribute('title', originalTitle || 'Copy shareable URL');
                }, 1500);
            }
            this.announce('Feature URL copied to clipboard');
        }).catch(err => {
            console.error('[UIController] Failed to copy feature URL:', err);
        });
    }

    /** @param {Blob} blob @param {string} filename @this {UIControllerThis} */
    triggerBlobDownload(blob, filename) {
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    }

    /** @param {string} detailId @this {UIControllerThis} */
    featureToCsv(detailId) {
        const entry = this._featureDetailCache?.get(detailId);
        if (!entry) return null;
        const props = entry.feature?.properties || {};
        const headers = [...Object.keys(props), 'geometry_type'];
        const values = headers.map((header) => {
            if (header === 'geometry_type') return entry.feature?.geometry?.type || '';
            const value = props[header];
            if (value === null || value === undefined) return '';
            if (typeof value === 'object') return JSON.stringify(value);
            return String(value);
        });
        /** @param {unknown} value */
        const escapeCsv = (value) => {
            const text = String(value ?? '');
            if (/[",\n]/.test(text)) {
                return `"${text.replace(/"/g, '""')}"`;
            }
            return text;
        };
        return `${headers.map(escapeCsv).join(',')}\n${values.map(escapeCsv).join(',')}\n`;
    }

    /** @param {string} detailId @param {string} format @this {UIControllerThis} */
    downloadFeature(detailId, format) {
        const entry = this._featureDetailCache?.get(detailId);
        if (!entry) return;

        const base = this.buildFeatureFileBase(detailId);
        const featureGeoJSON = this.buildFeatureGeoJSON(detailId);
        if (!featureGeoJSON) return;

        if (format === 'geojson') {
            this.triggerBlobDownload(
                new Blob([JSON.stringify(featureGeoJSON, null, 2)], { type: 'application/geo+json' }),
                `${base}.geojson`
            );
            return;
        }

        if (format === 'json') {
            const payload = {
                mapId: entry.mapConfig?.id || null,
                mapName: entry.mapConfig?.name || null,
                feature: featureGeoJSON.features[0]
            };
            this.triggerBlobDownload(
                new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
                `${base}.json`
            );
            return;
        }

        if (format === 'csv') {
            const csv = this.featureToCsv(detailId);
            if (!csv) return;
            this.triggerBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${base}.csv`);
            return;
        }

        if (format === 'fgb') {
            try {
                const bytes = flatgeobuf.serialize(featureGeoJSON);
                // flatgeobuf's bytes are an ArrayBuffer's (it allocates them), so a Blob takes them.
        this.triggerBlobDownload(new Blob([/** @type {Uint8Array<ArrayBuffer>} */ (bytes)], { type: 'application/octet-stream' }), `${base}.fgb`);
                return;
            } catch (err) {
                console.error('[UIController] Failed to serialize feature FGB:', err);
                this.announce('Failed to export feature as FGB');
            }
        }
    }

    /** @param {ParentNode | null | undefined} container @param {string} detailId @this {UIControllerThis} */
    syncFeatureDetailActionButtons(container, detailId) {
        const entry = this._featureDetailCache?.get(detailId);
        if (!container || !entry?.mapConfig?.id) return;
        const mapId = entry.mapConfig.id;
        const featureIndex = entry.feature?.id;
        const isLoaded = this.onCheckFeatureLoaded ? !!this.onCheckFeatureLoaded(mapId, featureIndex) : false;
        const isVisible = this.onCheckFeatureVisible ? !!this.onCheckFeatureVisible(mapId, featureIndex) : false;

        // The page's buttons say what they do in words (UX review 2026-10-31, M8): an X in a
        // page header reads as "close this page", and it removed the feature from the map.
        /** @param {Element | null} button */
        /** @param {Element | null} button */
        const labelled = (button) => button?.classList.contains('catalogue-detail__action');
        const loadBtn = /** @type {HTMLButtonElement | null} */ (container.querySelector('.feature-load-btn'));
        if (loadBtn) {
            const text = isLoaded ? 'Remove from map' : 'Add to map';
            loadBtn.innerHTML = this.getLoadButtonIcon(isLoaded) + (labelled(loadBtn) ? `<span class="catalogue-detail__action-label">${text}</span>` : '');
            loadBtn.title = isLoaded ? 'Remove this feature from the map' : 'Add this feature to the map';
            if (labelled(loadBtn)) loadBtn.removeAttribute('aria-label');
            else loadBtn.setAttribute('aria-label', isLoaded ? 'Unload feature' : 'Load feature');
        }

        const visibilityBtn = /** @type {HTMLButtonElement | null} */ (container.querySelector('.feature-visibility-btn'));
        if (visibilityBtn) {
            const text = isVisible ? 'Hide' : 'Show';
            visibilityBtn.innerHTML = this.getVisibilityButtonIcon(isVisible) + (labelled(visibilityBtn) ? `<span class="catalogue-detail__action-label">${text}</span>` : '');
            visibilityBtn.title = isVisible ? 'Hide feature' : 'Show feature';
            if (labelled(visibilityBtn)) visibilityBtn.removeAttribute('aria-label');
            else visibilityBtn.setAttribute('aria-label', isVisible ? 'Hide feature' : 'Show feature');
            visibilityBtn.disabled = !isLoaded;
        }
    }

    /** @param {Geometry | null | undefined} geometry @returns {number[] | null} @this {UIControllerThis} */
    getFeatureBBox(geometry) {
        const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
        /** @param {unknown} coords */
        const visit = (coords) => {
            if (!Array.isArray(coords)) return;
            if (coords.length >= 2 && typeof coords[0] === 'number' && typeof coords[1] === 'number') {
                const [x, y] = coords;
                if (Number.isFinite(x) && Number.isFinite(y)) {
                    bounds.minX = Math.min(bounds.minX, x);
                    bounds.minY = Math.min(bounds.minY, y);
                    bounds.maxX = Math.max(bounds.maxX, x);
                    bounds.maxY = Math.max(bounds.maxY, y);
                }
                return;
            }
            coords.forEach(visit);
        };
        // A geometry collection has no coordinates of its own: nothing to visit.
        visit(/** @type {{ coordinates?: unknown } | null | undefined} */ (geometry)?.coordinates);
        if (![bounds.minX, bounds.minY, bounds.maxX, bounds.maxY].every(Number.isFinite)) return null;
        return [bounds.minX, bounds.minY, bounds.maxX, bounds.maxY];
    }

    /**
     * @param {MapRecord | null | undefined} mapConfig
     * @param {{ id?: string | number | undefined } | null | undefined} feature
     * @param {string | number} featureIndex
     * @param {string | null | undefined} featureName
     * @param {number[] | null | undefined} bbox
     * @this {UIControllerThis}
     */
    focusFeatureFromTable(mapConfig, feature, featureIndex, featureName, bbox) {
        if (!mapConfig) return;
        if (mapConfig.id && this.onLoadSingleFeature) {
            this.onLoadSingleFeature(mapConfig.id, featureIndex, featureName || null, bbox || null);
        } else if (mapConfig.id && this.onMapLoad) {
            const loadedIds = this.getMapIdsFromURL();
            if (!loadedIds.includes(mapConfig.id)) this.onMapLoad(mapConfig.id);
        }

        if (bbox && bbox.length === 4 && this.onZoomToBbox) {
            this.onZoomToBbox([
                [bbox[1], bbox[0]],
                [bbox[3], bbox[2]]
            ], { smooth: true });
        }

        if (mapConfig.id && this.onHighlightFeature) {
            setTimeout(() => {
                this.onHighlightFeature(mapConfig.id, feature?.id ?? featureIndex, {
                    bbox,
                    featureName: featureName || null,
                    labelProperty: mapConfig.labelProperty || null,
                    labelPropertyFallbacks: mapConfig.labelPropertyFallbacks || []
                });
            }, 500);
        }
    }

    /** @param {Geometry | null | undefined} geometry @this {UIControllerThis} */
    calculateGeodesicMetrics(geometry) {
        /** @type {{ area: number | null, perimeter: number | null }} */
        const result = { area: null, perimeter: null };

        // A geometry collection has no coordinates, and measures nothing.
        if (!geometry || !(/** @type {{ coordinates?: unknown }} */ (geometry)).coordinates) return result;

        const R = 6371; // Earth radius in km

        try {
            if (geometry.type === 'Polygon') {
                const coords = /** @type {import("geojson").Position[]} */ (geometry.coordinates[0]);
                result.area = this.calculatePolygonArea(coords, R);
                result.perimeter = this.calculatePolygonPerimeter(coords, R);
            } else if (geometry.type === 'MultiPolygon') {
                let totalArea = 0;
                let totalPerimeter = 0;

                geometry.coordinates.forEach(polygon => {
                    const coords = /** @type {import("geojson").Position[]} */ (polygon[0]);
                    totalArea += this.calculatePolygonArea(coords, R);
                    totalPerimeter += this.calculatePolygonPerimeter(coords, R);
                });

                result.area = totalArea;
                result.perimeter = totalPerimeter;
            }
        } catch (e) {
            console.warn('[UIController] Error calculating geodesic metrics:', e);
        }

        return result;
    }

    /** @param {number[][]} coords @param {number} R @this {UIControllerThis} */
    calculatePolygonArea(coords, R) {
        // Spherical excess formula (Shoelace for spherical coordinates)
        let total = 0;

        for (let i = 0; i < coords.length - 1; i++) {
            const lon1 = /** @type {number} */ (/** @type {number[]} */ (coords[i])[0]) * Math.PI / 180;
            const lat1 = /** @type {number} */ (/** @type {number[]} */ (coords[i])[1]) * Math.PI / 180;
            const lon2 = /** @type {number} */ (/** @type {number[]} */ (coords[i + 1])[0]) * Math.PI / 180;
            const lat2 = /** @type {number} */ (/** @type {number[]} */ (coords[i + 1])[1]) * Math.PI / 180;

            total += (lon2 - lon1) * (2 + Math.sin(lat1) + Math.sin(lat2));
        }

        return Math.abs(total * R * R / 2);
    }

    /** @param {number[][]} coords @param {number} R @this {UIControllerThis} */
    calculatePolygonPerimeter(coords, R) {
        // Haversine formula for each segment
        let total = 0;

        for (let i = 0; i < coords.length - 1; i++) {
            const [lon1, lat1] = /** @type {[number, number]} */ (/** @type {number[]} */ (coords[i]));
            const [lon2, lat2] = /** @type {[number, number]} */ (/** @type {number[]} */ (coords[i + 1]));

            const dLat = (lat2 - lat1) * Math.PI / 180;
            const dLon = (lon2 - lon1) * Math.PI / 180;
            const lat1Rad = lat1 * Math.PI / 180;
            const lat2Rad = lat2 * Math.PI / 180;

            const a = Math.sin(dLat / 2) ** 2 +
                Math.cos(lat1Rad) * Math.cos(lat2Rad) * Math.sin(dLon / 2) ** 2;
            const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

            total += R * c;
        }

        return total;
    }

    /** @param {unknown} num @param {number | null} [precision] @this {UIControllerThis} */
    formatNumber(num, precision = null) {
        if (typeof num !== 'number' || isNaN(num)) return String(num);

        // Handle small numbers
        if (Math.abs(num) < 0.0001 && num !== 0) {
            return '< 0.0001';
        }

        // Use explicit precision if provided
        if (precision !== null) {
            return num.toLocaleString(undefined, {
                minimumFractionDigits: precision,
                maximumFractionDigits: precision
            });
        }

        // Use locale-aware formatting with appropriate precision
        if (Math.abs(num) >= 0.01) {
            return num.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            });
        } else {
            return num.toLocaleString(undefined, {
                minimumFractionDigits: 4,
                maximumFractionDigits: 4
            });
        }
    }

    /** @param {unknown} value @this {UIControllerThis} */
    formatDisplayValue(value) {
        if (typeof value === 'number' && Number.isFinite(value)) {
            if (Math.abs(value) >= 1000) {
                return siteNumber(value);
            }
            return String(value);
        }
        if (value === null || value === undefined) return '';
        return String(value);
    }
}
