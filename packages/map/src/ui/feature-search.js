/**
 * Feature search across loaded layers and the townland index: query tokens, results, locator and zoom.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import { searchableName } from '../../../core/src/county-spellings.mjs';
import dataService from '../data-service.js';
import featureLoader from '../feature-loader.js';
import { MAP_COLOURS } from '../views/colours.mjs';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller-types.d.ts').MapRecord} MapRecord */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('../ui-controller-types.d.ts').FeatureSearchResult} FeatureSearchResult */

export class FeatureSearchMethods {
    /**
     * Does a query token look like it's referring to a layer rather than a
     * feature name? Tight rule — only a substring match against fields that
     * actually identify a map (id/slug/category). We deliberately exclude
     * `keywords` and the human-readable `name`, otherwise common words like
     * "grange" that happen to appear in some keyword list would be
     * misclassified.
     */
    /** @param {string} lowerToken @param {MapRecord | null | undefined} map @this {UIControllerThis} */
    _tokenMatchesMap(lowerToken, map) {
        if (!map || !lowerToken) return false;
        if (map.id && map.id.toLowerCase().includes(lowerToken)) return true;
        if (map.slug && String(map.slug).toLowerCase().includes(lowerToken)) return true;
        if (map.category && String(map.category).toLowerCase().includes(lowerToken)) return true;
        return false;
    }

    /**
     * Split the query into feature-tokens and layer-tokens. Single-token
     * queries are always treated as a feature search even if they happen to
     * match a layer id — that's the more common intent.
     */
    /** @param {string} query @param {MapRecord[]} maps @this {UIControllerThis} */
    _classifyQueryTokens(query, maps) {
        const raw = (query || '').trim().toLowerCase().split(/\s+/).filter(t => t.length >= 2);
        if (raw.length === 0) return { featureTokens: [], layerTokens: [] };
        if (raw.length === 1) return { featureTokens: raw, layerTokens: [] };
        /** @type {string[]} */
        const featureTokens = [];
        /** @type {string[]} */
        const layerTokens = [];
        for (const tok of raw) {
            const isLayer = maps.some(m => this._tokenMatchesMap(tok, m));
            (isLayer ? layerTokens : featureTokens).push(tok);
        }
        // Pathological case — every token classifies as a layer. Demote the
        // longest one to a feature token so we still show some matches.
        if (featureTokens.length === 0 && layerTokens.length > 0) {
            const longest = /** @type {string} */ (layerTokens.slice().sort((a, b) => b.length - a.length)[0]);
            const idx = layerTokens.indexOf(longest);
            layerTokens.splice(idx, 1);
            featureTokens.push(longest);
        }
        return { featureTokens, layerTokens };
    }

    /**
     * Build a small inline-SVG locator thumbnail for a search result. Shows
     * a rough Ireland silhouette with the feature's bbox highlighted as a
     * coloured marker, so the user can see at a glance where each result
     * sits geographically.
     *
     * Cheap (no network), self-contained, and works for every feature
     * because we always have its bbox from the index.
     */
    /** @param {number[] | null | undefined} bbox @param {string | undefined} colour @this {UIControllerThis} */
    _buildFeatureLocatorSvg(bbox, colour) {
        const W = 36, H = 44;
        // Rough island bounding box (lon -10.7..-5.3, lat 51.3..55.5) — these
        // are slightly padded so even features on the coast aren't clipped.
        const IRE = { minX: -10.7, maxX: -5.3, minY: 51.3, maxY: 55.5 };
        /** @param {number} lon */
        const lonToPx = (lon) => ((lon - IRE.minX) / (IRE.maxX - IRE.minX)) * W;
        /** @param {number} lat */
        const latToPx = (lat) => ((IRE.maxY - lat) / (IRE.maxY - IRE.minY)) * H;
        // Coarse silhouette of the island (32 vertices, hand-traced from the
        // 1m-coastline FGB, lat-lon → SVG-px). Enough to be recognisable at
        // 36×44.
        const silhouette = '7.5,9 9,5 12,3 16,2 20,2 24,4 27,7 30,11 32,15 32,19 31,22 32,26 31,30 29,33 27,36 24,38 20,39 16,39 13,37 11,35 9,32 7,28 6,24 5,20 5,16 6,13';
        const safeColour = String(colour || MAP_COLOURS.layer).replace(/[^#0-9a-zA-Z(),. ]/g, '');
        if (!Array.isArray(bbox) || bbox.length !== 4) {
            return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><polygon points="${silhouette}" fill="#e5edf3" stroke="#a8b5be" stroke-width="0.8"/></svg>`;
        }
        const [minLon, minLat, maxLon, maxLat] = /** @type {[number, number, number, number]} */ (bbox);
        const cx = (minLon + maxLon) / 2;
        const cy = (minLat + maxLat) / 2;
        const px = lonToPx(cx);
        const py = latToPx(cy);
        // Scale dot radius by feature size, clamped — tiny features still
        // get a visible dot.
        const diagDeg = Math.hypot(maxLon - minLon, maxLat - minLat);
        const radius = Math.max(1.5, Math.min(8, diagDeg * 6));
        return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="search-autocomplete__locator">
            <polygon points="${silhouette}" fill="#e5edf3" stroke="#a8b5be" stroke-width="0.8"/>
            <circle cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="${radius.toFixed(2)}" fill="${safeColour}" fill-opacity="0.65" stroke="${safeColour}" stroke-width="1"/>
        </svg>`;
    }

    /**
     * Load + cache a townland feature-index. Schema:
     *   { mapId, totalFeatures, columns: [...,'name'], features: [[minX,minY,maxX,maxY,diag,chunk,name], ...] }
     * Returns an array of { name, bbox, chunk } objects, or null on failure.
     */
    /** @param {string} mapId @this {UIControllerThis} */
    async _loadTownlandFeatureIndex(mapId) {
        this._townlandIndexCache ||= new Map();
        if (this._townlandIndexCache.has(mapId)) {
            return this._townlandIndexCache.get(mapId);
        }
        try {
            const url = `data/maps/townlands/${mapId}-feature-index.json`;
            const resp = await fetch(url);
            if (!resp.ok) { this._townlandIndexCache.set(mapId, null); return null; }
            /** @type {{ columns?: string[], features?: unknown[][] }} */
            const data = await resp.json();
            const cols = data.columns || ['minX', 'minY', 'maxX', 'maxY', 'diag', 'chunk', 'name'];
            const ix = {
                minX: cols.indexOf('minX'),
                minY: cols.indexOf('minY'),
                maxX: cols.indexOf('maxX'),
                maxY: cols.indexOf('maxY'),
                chunk: cols.indexOf('chunk'),
                name: cols.indexOf('name'),
            };
            if (ix.name < 0) {
                // Old-format index without names; can't search by name.
                this._townlandIndexCache.set(mapId, null);
                return null;
            }
            // A row is [minX, minY, maxX, maxY, diag, chunk, name] in its columns' order.
            const out = (data.features || []).map(r => ({
                name: /** @type {string} */ (r[ix.name]),
                bbox: /** @type {number[]} */ ([r[ix.minX], r[ix.minY], r[ix.maxX], r[ix.maxY]]),
                chunk: r[ix.chunk],
            }));
            this._townlandIndexCache.set(mapId, out);
            return out;
        } catch {
            this._townlandIndexCache.set(mapId, null);
            return null;
        }
    }

    /** @param {string} query @this {UIControllerThis} */
    async searchFeatures(query) {
        if (!query || query.length < 2) return [];

        // Use the raw maps array (includes hidden maps like eds-ulster-1912) so
        // those are findable as layer-qualifiers, plus inline variants so a
        // user can scope by ni-townlands / roi-townlands etc.
        const rawMaps = /** @type {MapRecord[]} */ (dataService.maps?.maps || []);
        /** @type {MapRecord[]} */
        const maps = [];
        for (const m of rawMaps) {
            maps.push(m);
            if (Array.isArray(m.variants)) {
                for (const v of m.variants) {
                    // Variants inherit category from the parent unless overridden; a variant is a map of its own.
                    maps.push(/** @type {MapRecord} */ ({ ...v, category: v['category'] || m.category }));
                }
            }
        }
        const mapById = new Map(maps.map(m => [m.id, m]));
        const { featureTokens, layerTokens } = this._classifyQueryTokens(query, maps);
        if (featureTokens.length === 0) return [];

        // The substring-API/index doesn't handle space-separated feature names
        // well, so probe with the longest feature-token and re-filter locally.
        const probe = /** @type {string} */ (featureTokens.slice().sort((a, b) => b.length - a.length)[0]);
        const candidatePoolSize = layerTokens.length > 0 ? 100 : 60;

        // The index's features, and townland rows (which have no id).
        /** @type {Array<{ id?: string | null | undefined, mapId: string, name?: string | undefined, bbox: number[], [key: string]: unknown }> | null} */
        let candidates = await featureLoader.searchViaAPI(probe, candidatePoolSize);
        if (!candidates) {
            await featureLoader.ensureInitialized();
            if (featureLoader.useChunkedIndex) {
                await featureLoader._ensureFullIndex();
            }
            candidates = [];
            for (const feature of (featureLoader.spatialIndex || [])) {
                if (searchableName(feature.name).includes(probe)) {
                    candidates.push({
                        id: feature.id,
                        name: feature.name,
                        mapId: feature.mapId,
                        bbox: feature.bbox,
                        centroid: feature['centroid'],
                    });
                    if (candidates.length >= candidatePoolSize) break;
                }
            }
        }

        // When the query has a layer-qualifier the API's global top-100 may
        // truncate before reaching matches in that specific layer (e.g. there
        // are many "Grange" townlands but they sort alphabetically after
        // "Grange" features in other maps). Augment the candidate pool by
        // searching the per-map indices for the matching layers directly.
        // Townlands have a distinct on-R2 feature-index format keyed under
        // data/maps/townlands/ and are handled separately.
        if (layerTokens.length > 0) {
            // Score each layer-matching map so canonical/whole-id matches
            // (e.g. "ni-townlands") rank above peripheral ones (e.g. county
            // variants which don't even have a per-map index). Then cap.
            /** @param {string} lt @param {MapRecord} m */
            const _layerMatchScore = (lt, m) => {
                if (!m) return 0;
                const id = (m.id || '').toLowerCase();
                const slug = String(m.slug || '').toLowerCase();
                const cat = String(m.category || '').toLowerCase();
                let s = 0;
                if (id === lt) s += 6;
                else if (id.startsWith(lt + '-') || id.endsWith('-' + lt)) s += 5;
                else if (id.includes(lt)) s += 3;
                if (slug === lt) s += 4;
                else if (slug.includes(lt)) s += 2;
                if (cat === lt) s += 3;
                else if (cat.includes(lt)) s += 1;
                return s;
            };
            const matchingMaps = maps
                .map(m => ({
                    m,
                    s: layerTokens.reduce((acc, lt) => acc + _layerMatchScore(lt, m), 0),
                }))
                .filter(x => x.s > 0)
                .sort((a, b) => b.s - a.s)
                .slice(0, 8)
                .map(x => x.m);
            const seen = new Set(candidates.map(c => `${c.mapId}::${c.id ?? c.name}`));
            // The maps' indexes in one request, not one each (QA 2026-11-11, M9); the loop below
            // then reads them from featureLoader's cache.
            await featureLoader.loadMapIndexes(matchingMaps.map(m => m.id).filter(id => !this._isTownlandMapId(id))).catch(() => null);
            for (const m of matchingMaps) {
                const isTownland = m.id === 'ni-townlands' || m.id === 'roi-townlands'
                    || m.id === 'all-ireland-townlands';
                if (isTownland) {
                    const tl = await this._loadTownlandFeatureIndex(m.id);
                    if (!tl) continue;
                    for (const f of tl) {
                        const name = (f.name || '').toLowerCase();
                        if (!name.includes(probe)) continue;
                        const k = `${m.id}::${f.name}::${f.bbox?.join?.(',') || ''}`;
                        if (seen.has(k)) continue;
                        seen.add(k);
                        candidates.push({
                            id: null,
                            name: f.name,
                            mapId: m.id,
                            bbox: f.bbox,
                            centroid: null,
                        });
                    }
                    continue;
                }
                let perMap;
                try { perMap = await featureLoader.loadMapIndex(m.id); }
                catch { perMap = null; }
                if (!perMap) continue;
                for (const f of perMap) {
                    if (!searchableName(f.name).includes(probe)) continue;
                    const k = `${f.mapId || m.id}::${f.id ?? f.name}`;
                    if (seen.has(k)) continue;
                    seen.add(k);
                    candidates.push({
                        id: f.id,
                        name: f.name,
                        mapId: f.mapId || m.id,
                        bbox: f.bbox,
                        centroid: f['centroid'],
                    });
                }
            }
        }

        if (candidates.length === 0) return [];

        const scored = [];
        for (const c of candidates) {
            const name = (c.name || '').toLowerCase();
            const searched = searchableName(name);

            // All feature-tokens must appear in the name; otherwise drop.
            let allMatch = true;
            let nameScore = 0;
            for (const ft of featureTokens) {
                if (!searched.includes(ft)) { allMatch = false; break; }
                nameScore += 1;
                if (name.startsWith(ft)) nameScore += 1;
                // Whole-word bonus
                if (new RegExp(`\\b${ft.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(searched)) nameScore += 1;
            }
            if (!allMatch) continue;

            // Layer-token boost — heavy weight so layer-qualified matches
            // float to the top.
            const map = mapById.get(c.mapId);
            let layerScore = 0;
            for (const lt of layerTokens) {
                if (this._tokenMatchesMap(lt, map)) layerScore += 1;
            }

            scored.push({ ...c, score: nameScore + layerScore * 10, layerScore });
        }

        scored.sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            return (a.name || '').localeCompare(b.name || '');
        });

        // The /_api/search endpoint and the global _names.json index both
        // omit bbox to keep the index small. For the locator-thumb to work
        // we need bbox per result, so enrich any missing bbox by consulting
        // already-cached per-map indices. Limited to a fixed pool of unique
        // mapIds in the top results to bound network cost.
        await this._enrichResultsWithBbox(scored.slice(0, 50));

        return scored;
    }

    /**
     * Best-effort bbox enrichment for results that came back from the
     * lightweight names index without one. Loads the per-map spatial-index
     * for the ~10 most-common mapIds in the result set and fills in bbox
     * by name lookup. Cached, so subsequent searches over the same map
     * don't re-fetch.
     */
    /** @param {string} mapId @this {UIControllerThis} */
    _isTownlandMapId(mapId) {
        return mapId === 'ni-townlands' || mapId === 'roi-townlands' || mapId === 'all-ireland-townlands';
    }

    /** @param {FeatureSearchResult[]} results @this {UIControllerThis} */
    async _enrichResultsWithBbox(results) {
        const needs = results.filter(r => !Array.isArray(r.bbox) || r.bbox.length !== 4);
        if (needs.length === 0) return;
        // Group by mapId; load each map's index once.
        const mapIds = new Set(needs.map(r => r.mapId).filter(Boolean));
        // Cap to avoid loading dozens of indices at once. Take the most
        // frequent mapIds first.
        /** @type {Map<string, number>} */
        const counts = new Map();
        for (const r of needs) counts.set(r.mapId, (counts.get(r.mapId) || 0) + 1);
        const ranked = [...mapIds].sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0)).slice(0, 30);
        // One /_api/spatial request for all of them (it was one per map, about 30 per search:
        // QA 2026-11-11, M9); the per-map reads below then come from featureLoader's cache.
        await featureLoader.loadMapIndexes(ranked.filter(mid => !this._isTownlandMapId(mid))).catch(() => null);
        const lookups = await Promise.all(ranked.map(async mid => {
            try {
                const isTownland = mid === 'ni-townlands' || mid === 'roi-townlands' || mid === 'all-ireland-townlands';
                const features = isTownland
                    ? await this._loadTownlandFeatureIndex(mid)
                    : await featureLoader.loadMapIndex(mid);
                if (!features) return /** @type {[string, null]} */ ([mid, null]);
                /** @type {Map<string, number[]>} */
                const byName = new Map();
                for (const f of features) {
                    if (f?.name && Array.isArray(f.bbox)) byName.set(String(f.name).toLowerCase(), f.bbox);
                }
                return /** @type {[string, Map<string, number[]>]} */ ([mid, byName]);
            } catch {
                return /** @type {[string, null]} */ ([mid, null]);
            }
        }));
        const tableByMap = new Map(lookups);
        for (const r of needs) {
            const t = tableByMap.get(r.mapId);
            if (!t) continue;
            const bb = t.get(String(r.name || '').toLowerCase());
            if (bb) r.bbox = bb;
        }
    }

    /** @param {FeatureSearchResult[]} results @param {string} query @this {UIControllerThis} */
    renderFeatureSearchResults(results, query) {
        const autocomplete = document.getElementById('searchAutocomplete');
        if (!autocomplete) return;

        if (results.length === 0) {
            autocomplete.innerHTML = '<div class="search-autocomplete__empty">No features found</div>';
            autocomplete.classList.remove('hidden');
            return;
        }

        const html = results.map(result => {
            const data = dataService.getData();
            const mapConfig = data?.maps?.find(m => m.id === result.mapId);
            const mapName = mapConfig?.name || result.mapId;

            return `<div class="search-autocomplete__item search-autocomplete__item--feature"
                         data-type="feature"
                         data-feature-id="${result.id}"
                         data-map-id="${result.mapId}"
                         data-bbox="${result.bbox?.join(',') || ''}"
                         data-centroid="${/** @type {number[] | undefined} */ (result['centroid'])?.join(',') || ''}">
                <span class="search-autocomplete__icon">&#128269;</span>
                <div class="search-autocomplete__content">
                    <span class="search-autocomplete__name">${this.highlightText(result.name, query)}</span>
                    <span class="search-autocomplete__meta">${this.escapeHtml(mapName)}</span>
                </div>
            </div>`;
        }).join('');

        autocomplete.innerHTML = html;
        autocomplete.classList.remove('hidden');

        // Add click handlers
        /** @type {NodeListOf<ViewElement>} */ (autocomplete.querySelectorAll('.search-autocomplete__item--feature')).forEach(item => {
            item.addEventListener('click', () => {
                const bboxStr = item.dataset['bbox'];
                const mapId = /** @type {string} */ (item.dataset['mapId']);
                const featureId = /** @type {string} */ (item.dataset['featureId']);

                if (bboxStr) {
                    const bbox = bboxStr.split(',').map(Number);
                    this.zoomToFeature(bbox, mapId, featureId);
                }

                this.hideAutocomplete();
            });
        });
    }

    /** @param {number[] | null | undefined} bbox @param {string} mapId @param {string | number} featureId @param {string | null} [featureName] @this {UIControllerThis} */
    zoomToFeature(bbox, mapId, featureId, featureName = null) {
        // Load only the selected feature when supported, otherwise fallback to full layer load.
        if (mapId && featureId && this.onLoadSingleFeature) {
            this.onLoadSingleFeature(mapId, featureId, featureName, bbox, { isolate: true });
        } else if (mapId && this.onMapLoad) {
            const loadedIds = this.getMapIdsFromURL();
            if (!loadedIds.includes(mapId)) this.onMapLoad(mapId);
        }

        // Zoom to bbox
        if (bbox && bbox.length === 4 && this.onZoomToBbox) {
            // bbox format: [minLon, minLat, maxLon, maxLat]
            const [minLon, minLat, maxLon, maxLat] = bbox;
            this.onZoomToBbox([
                [minLat, minLon],
                [maxLat, maxLon]
            ]);
        }

        // Highlight the feature after loading
        if (featureId && this.onHighlightFeature) {
            setTimeout(() => {
                this.onHighlightFeature(mapId, featureId);
            }, 500);
        }

        this.announce(`Zooming to ${featureName || featureId}`);
    }

    /** @param {string | undefined} text @param {string} query @this {UIControllerThis} */
    highlightText(text, query) {
        if (!query || !text) return this.escapeHtml(text);

        const lowerText = text.toLowerCase();
        const lowerQuery = query.toLowerCase();
        const index = lowerText.indexOf(lowerQuery);

        if (index === -1) return this.escapeHtml(text);

        const before = text.slice(0, index);
        const match = text.slice(index, index + query.length);
        const after = text.slice(index + query.length);

        return `${this.escapeHtml(before)}<mark>${this.escapeHtml(match)}</mark>${this.escapeHtml(after)}`;
    }

    /** @param {number[][]} bounds [[south, west], [north, east]] @param {string[]} loadedMapIds @this {UIControllerThis} */
    async getFeaturesInViewport(bounds, loadedMapIds) {
        /** @type {import('../feature-loader.js').SpatialFeature[]} */
        const results = [];
        const [southWest, northEast] = /** @type {[number[], number[]]} */ (bounds);

        for (const mapId of loadedMapIds) {
            // Use featureLoader's per-map data (loaded by loadMapIndex in app.js loadMap)
            const mapFeatures = featureLoader.spatialIndexByMap.get(mapId) || [];

            for (const feature of mapFeatures) {
                if (!feature['centroid']) continue;

                const [lon, lat] = /** @type {[number, number]} */ (/** @type {number[]} */ (feature['centroid']));

                if (lat >= /** @type {number} */ (southWest[0]) && lat <= /** @type {number} */ (northEast[0]) &&
                    lon >= /** @type {number} */ (southWest[1]) && lon <= /** @type {number} */ (northEast[1])) {
                    results.push(feature);
                }
            }
        }

        return results;
    }
}
