/**
 * Map and feature thumbnails: their manifests, ids, markup and lazy loading, the feature counts, and the
 * hover preview's dismissal on phones.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import { creditLine, derivedFromLines } from '../../../core/src/credits.mjs';
import dataService from '../data-service.js';
import { cdnUrl } from '../cdn-url.js';
import { MAP_COLOURS } from '../views/colours.mjs';
import { bookCategoryIcon } from './lucide-icons.mjs';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller.js').UIControllerFields} UIControllerFields */
/** @typedef {import('../data-service.js').Book} Book */
/** @typedef {import('../ui-controller-types.d.ts').MapRecord} MapRecord */
/** @typedef {import('../ui-controller-types.d.ts').HtmlRoot} HtmlRoot */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('../ui-controller-types.d.ts').FeatureThumbnailManifest} FeatureThumbnailManifest */

export class ThumbnailMethods {
    /** @this {UIControllerThis} */
    async ensureThumbnailManifest() {
        if (this._thumbnailIds) return this._thumbnailIds;
        if (!this._thumbnailManifestPromise) {
            // The manifest stays on the origin deliberately: build-shared-shell-assets
            // regenerates it from the local directory on every build, so serving it from
            // R2 would let the list and the deploy drift apart. Only the images are on CDN.
            // Not 'force-cache': that serves a cached copy however old, so a deploy that
            // added thumbnails left returning visitors with blank rows.
            /** @type {UIControllerFields['_thumbnailManifestPromise']} */ this._thumbnailManifestPromise = fetch('assets/thumbnails/manifest.json')
                .then((response) => response.ok ? response.json() : Promise.reject(new Error(`thumbnail manifest: ${response.status}`)))
                .then((ids) => {
                    /** @type {UIControllerFields['_thumbnailIds']} */ this._thumbnailIds = new Set(Array.isArray(ids) ? ids.map(String) : []);
                    return this._thumbnailIds;
                })
                .catch((error) => {
                    // Rows are drawn without pictures this time; a failure is not kept, so the next
                    // draw asks again instead of leaving every row blank until the page is reloaded.
                    console.warn('[UIController] Thumbnail manifest unavailable:', error);
                    /** @type {UIControllerFields['_thumbnailManifestPromise']} */ this._thumbnailManifestPromise = null;
                    return new Set();
                });
        }
        return this._thumbnailManifestPromise;
    }

    /** @this {UIControllerThis} */
    async ensureFeatureCountManifest() {
        if (this._featureCountManifest) return this._featureCountManifest;
        if (!this._featureCountManifestPromise) {
            /** @type {UIControllerFields['_featureCountManifestPromise']} */ this._featureCountManifestPromise = fetch('data/database/map-feature-counts.json', { cache: 'force-cache' })
                .then((response) => response.ok ? response.json() : Promise.reject(new Error(`feature counts: ${response.status}`)))
                .then((manifest) => {
                    /** @type {{ counts: Record<string, number>, [key: string]: unknown }} */
                    const loaded = manifest && typeof manifest === 'object' ? manifest : { counts: {} };
                    /** @type {UIControllerFields['_featureCountManifest']} */ this._featureCountManifest = loaded;
                    if (!loaded.counts || typeof loaded.counts !== 'object') {
                        loaded.counts = {};
                    }
                    return loaded;
                })
                .catch((error) => {
                    // Counts are left out this time; the next draw asks again (a failure is not kept).
                    console.warn('[UIController] Feature-count manifest unavailable:', error);
                    /** @type {UIControllerFields['_featureCountManifestPromise']} */ this._featureCountManifestPromise = null;
                    return { counts: {} };
                });
        }
        return this._featureCountManifestPromise;
    }

    /** @this {UIControllerThis} */
    async ensureFeatureThumbnailManifest() {
        if (this._featureThumbnailManifest) return this._featureThumbnailManifest;
        if (!this._featureThumbnailManifestPromise) {
            /** @type {UIControllerFields['_featureThumbnailManifestPromise']} */ this._featureThumbnailManifestPromise = fetch('data/database/feature-thumbnails/_manifest.json', { cache: 'force-cache' })
                .then((response) => response.ok ? response.json() : { maps: {} })
                .then((manifest) => {
                    /** @type {FeatureThumbnailManifest} */
                    const loaded = manifest && typeof manifest === 'object' ? manifest : { maps: {} };
                    /** @type {UIControllerFields['_featureThumbnailManifest']} */ this._featureThumbnailManifest = loaded;
                    if (!loaded.maps || typeof loaded.maps !== 'object') {
                        loaded.maps = {};
                    }
                    /** @type {Map<string, Set<string>>} */
                    const renderedIdsByMap = new Map();
                    /** @type {UIControllerFields['_featureThumbnailRenderedIdsByMap']} */ this._featureThumbnailRenderedIdsByMap = renderedIdsByMap;
                    Object.entries(loaded.maps).forEach(([mapId, config]) => {
                        const ids = Array.isArray(config?.renderedAssetIds) ? config.renderedAssetIds.map(String) : [];
                        if (ids.length) renderedIdsByMap.set(String(mapId), new Set(ids));
                    });
                    return loaded;
                })
                .catch((error) => {
                    console.warn('[UIController] Feature-thumbnail manifest unavailable:', error);
                    /** @type {FeatureThumbnailManifest} */
                    const empty = { maps: {} };
                    /** @type {UIControllerFields['_featureThumbnailManifest']} */ this._featureThumbnailManifest = empty;
                    /** @type {UIControllerFields['_featureThumbnailRenderedIdsByMap']} */ this._featureThumbnailRenderedIdsByMap = new Map();
                    return empty;
                });
        }
        return this._featureThumbnailManifestPromise;
    }

    /** @param {number[] | null | undefined} bbox @this {UIControllerThis} */
    featureThumbnailBboxKey(bbox) {
        if (!Array.isArray(bbox) || bbox.length !== 4) return '';
        return bbox.map((value) => Number.isFinite(Number(value)) ? Number(value).toFixed(8) : '').join(',');
    }

    /** @param {unknown} value @this {UIControllerThis} */
    featureThumbnailHash(value) {
        let hash = 0x811c9dc5;
        const input = String(value || '');
        for (let index = 0; index < input.length; index += 1) {
            hash ^= input.charCodeAt(index);
            hash = Math.imul(hash, 0x01000193);
        }
        return (hash >>> 0).toString(16).padStart(8, '0');
    }

    /** @param {string} mapId @param {string | number} featureName @param {number[] | null | undefined} bbox @this {UIControllerThis} */
    featureThumbnailIdFor(mapId, featureName, bbox) {
        const safeMapId = String(mapId || 'feature')
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-zA-Z0-9._-]+/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '') || 'feature';
        const hash = this.featureThumbnailHash(String(mapId || '') + '|' + String(featureName || '') + '|' + this.featureThumbnailBboxKey(bbox));
        return 'feature-' + safeMapId + '-' + hash;
    }

    /** @param {{ mapId?: string, bbox?: number[] | null, name?: string | undefined, id?: string | number | null | undefined }} result @param {MapRecord | null | undefined} map @param {string} featureName @this {UIControllerThis} */
    getFeatureThumbnailForResult(result, map, featureName) {
        const mapId = String(result?.mapId || map?.id || '');
        const bbox = Array.isArray(result?.bbox) && result.bbox.length === 4 ? result.bbox : null;
        const manifestMap = this._featureThumbnailManifest?.maps?.[mapId] || null;
        const colour = manifestMap?.colour || map?.style?.fillColor || map?.style?.color || map?.['color'] || MAP_COLOURS.layer;
        const thumbnailId = this.featureThumbnailIdFor(mapId, featureName || result?.name || result?.id || '', bbox);
        const renderedIds = this._featureThumbnailRenderedIdsByMap?.get(mapId);
        if (renderedIds?.has(thumbnailId) && manifestMap?.renderedAssetBasePath) {
            const extensionMap = manifestMap.renderedAssetExtensionsById && typeof manifestMap.renderedAssetExtensionsById === 'object'
                ? manifestMap.renderedAssetExtensionsById
                : null;
            const extension = String(extensionMap?.[thumbnailId] || manifestMap.renderedAssetExtension || 'webp')
                .replace(/^\./, '')
                .replace(/[^a-z0-9]/gi, '') || 'webp';
            return {
                kind: 'rendered',
                thumbnailId,
                bbox,
                colour,
                url: manifestMap.renderedAssetBasePath + encodeURIComponent(thumbnailId) + '.' + extension
            };
        }
        return {
            kind: 'bbox-locator',
            thumbnailId,
            bbox,
            colour
        };
    }

    /** @param {string} id @this {UIControllerThis} */
    hasThumbnailAsset(id) {
        if (!id || !this._thumbnailIds) return false;
        return this._thumbnailIds.has(String(id));
    }

    /** @param {string | MapRecord | null | undefined} mapOrId @this {UIControllerThis} */
    getThumbnailId(mapOrId) {
        if (!mapOrId) return '';
        if (typeof mapOrId === 'string') return mapOrId;
        const own = mapOrId.cloneOf || mapOrId.id || '';
        if (!own || !this._thumbnailIds || this.hasThumbnailAsset(own)) return own;
        return this.getStandInThumbnailId(mapOrId) || own;
    }

    // A map with nothing to draw -- a placeholder for a series not yet digitised, like the
    // County Electoral Divisions of each year 1921-69 -- showed an empty box. It shows the
    // nearest-dated map of its own series instead (county-ed-1969-04-01 -> the 1957 one),
    // else a map of its category; the row's "To Be Added" badge still says what it is.
    /** @param {MapRecord | null | undefined} map @this {UIControllerThis} */
    getStandInThumbnailId(map) {
        // Asked for only for a map in the catalogue.
        const id = String(/** @type {MapRecord} */ (map).id || '');
        /** @param {unknown} value */
        const stemOf = (value) => String(value).replace(/[-_]?\d{4}(?:-\d{2}(?:-\d{2})?)?$/, '');
        /** @param {unknown} value */
        const yearOf = (value) => Number((String(value).match(/(\d{4})(?:-\d{2}(?:-\d{2})?)?$/) || [])[1]) || null;
        if (!this._thumbnailStandIns) {
            /** @type {Map<string, string[]>} map ids by series stem */
            const byStem = new Map();
            /** @type {Map<string, string>} a map id by category */
            const byCategory = new Map();
            (dataService.maps?.maps || []).forEach((candidate) => {
                const cid = candidate.cloneOf || candidate.id;
                if (!cid || candidate.hidden || !this.hasThumbnailAsset(cid)) return;
                const stem = stemOf(candidate.id);
                if (!byStem.has(stem)) byStem.set(stem, []);
                /** @type {string[]} */ (byStem.get(stem)).push(cid);
                const category = candidate.category || '';
                if (category && !byCategory.has(category)) byCategory.set(category, cid);
            });
            /** @type {{ byStem: Map<string, string[]>, byCategory: Map<string, string> } | undefined} */
            this._thumbnailStandIns = { byStem, byCategory };
        }
        const { byStem, byCategory } = this._thumbnailStandIns;
        const series = byStem.get(stemOf(id)) || [];
        if (series.length) {
            const year = yearOf(id);
            if (!year) return series[0];
            return series.reduce((best, cid) => (Math.abs((yearOf(cid) || 0) - year) < Math.abs((yearOf(best) || 0) - year) ? cid : best));
        }
        return byCategory.get(/** @type {MapRecord} */ (map).category || '') || '';
    }

    /** @param {string | null | undefined} id @param {string} [sizeSuffix] @this {UIControllerThis} */
    thumbnailPath(id, sizeSuffix = '') {
        const thumbId = String(id || '');
        if (!thumbId) return '';
        const candidate = `${thumbId}${sizeSuffix}`;
        if (this.hasThumbnailAsset(candidate)) {
            return cdnUrl(`assets/thumbnails/${this.escapeHtml(candidate)}.webp`);
        }
        return '';
    }

    /** @param {string | null | undefined} id @param {string} className @param {string} sizes @param {{ defer?: string, alt?: string, loading?: string }} [options] @this {UIControllerThis} */
    renderThumbnailImage(id, className, sizes, options = {}) {
        const thumbId = String(id || '');
        const fullPath = this.thumbnailPath(thumbId);
        if (!fullPath) return '';

        const smallPath = this.thumbnailPath(thumbId, '-60');
        const srcset = smallPath
            ? ` data-thumbnail-srcset="${smallPath} 60w, ${fullPath} 120w"`
            : '';
        const deferAttr = options.defer === 'hover' ? ' data-thumbnail-defer="hover"' : '';
        return `<img class="${this.escapeHtml(className)}" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" data-thumbnail-src="${fullPath}"${srcset} sizes="${this.escapeHtml(sizes)}" alt="" loading="lazy"${deferAttr}>`;
    }

    /** @param {string | null | undefined} id @param {string} className @param {string} sizes @this {UIControllerThis} */
    renderThumbnailZone(id, className, sizes) {
        const imageHtml = this.renderThumbnailImage(id, className, sizes);
        const missingClass = imageHtml ? '' : ' thumb-zone--missing';
        return `<div class="thumb-zone${missingClass}">${imageHtml}</div>`;
    }

    /** @param {MapRecord | null | undefined} map @returns {number | null} @this {UIControllerThis} */
    getMapFeatureCount(map) {
        if (!map || !this._featureCountManifest?.counts) return null;
        const counts = this._featureCountManifest.counts;
        const candidates = [map.id, map.cloneOf, map['aliasOf'], map['sourceMapId']].filter(Boolean).map(String);
        for (const id of candidates) {
            const value = /** @type {number} */ (counts[id]);
            if (Number.isFinite(value)) return value;
        }
        return null;
    }

    /** @param {MapRecord | null | undefined} map @param {number | null} [count] @this {UIControllerThis} */
    getMapFeatureUnitLabel(map, count = null) {
        const unit = String(map?.['featureUnit'] || map?.['featureType'] || map?.['unitName'] || '').trim();
        if (unit) return count === 1 ? unit.replace(/s$/i, '') : unit;
        const haystack = (String(map?.id || '') + ' ' + String(map?.name || '') + ' ' + String(map?.category || '')).toLowerCase();
        /** @type {Array<[RegExp, [string, string]]>} */
        const rules = [
            [/\bwards?\b/, ['Ward', 'Wards']],
            [/\bdea|district electoral area/, ['DEA', 'DEAs']],
            [/small area|\bsa\b/, ['Small Area', 'Small Areas']],
            [/super output area|\bsoa\b/, ['Super Output Area', 'Super Output Areas']],
            [/townland/, ['Townland', 'Townlands']],
            [/constituenc/, ['Constituency', 'Constituencies']],
            [/local government district|\blgd\b/, ['Local Government District', 'Local Government Districts']],
            [/electoral division|\bed\b|\bded\b/, ['Electoral Division', 'Electoral Divisions']],
            [/settlement/, ['Settlement', 'Settlements']],
            [/baron/, ['Barony', 'Baronies']],
            [/parish/, ['Parish', 'Parishes']]
        ];
        for (const [pattern, labels] of rules) {
            if (pattern.test(haystack)) return count === 1 ? labels[0] : labels[1];
        }
        return count === 1 ? 'feature' : 'features';
    }

    /** @param {MapRecord} map @this {UIControllerThis} */
    renderMapProviderSummary(map) {
        // A layer built from other people's maps says what it was derived from (packages/core/src/credits.mjs).
        const providers = creditLine(Array.isArray(map?.provider) ? map.provider : [String(map?.provider || '')], derivedFromLines(map?.sourceCredits));
        const count = this.getMapFeatureCount(map);
        if (!Number.isFinite(count)) return providers;
        // Number.isFinite has passed the count.
        const countText = /** @type {number} */ (count).toLocaleString() + ' ' + this.getMapFeatureUnitLabel(map, count);
        return providers ? providers + ' - ' + countText : countText;
    }

    /** @param {Book} book @param {{ id?: string } | null | undefined} category @param {string} fallbackLabel @this {UIControllerThis} */
    renderBookThumbnail(book, category, fallbackLabel) {
        const thumbId = `book-${book.id}`;
        const imageHtml = this.renderThumbnailImage(thumbId, 'book-card__thumbnail', '60px');
        const categoryClass = book.category ? ` book-card__thumbnail-fallback--${this.escapeHtml(book.category)}` : '';
        return `
            <div class="thumb-zone${imageHtml ? '' : ' thumb-zone--missing'}">
                <span class="book-card__thumb">
                    ${imageHtml}
                    <span class="book-card__thumbnail-fallback${categoryClass}"${imageHtml ? ' hidden' : ''}>
                        <span class="book-card__thumbnail-icon">${bookCategoryIcon(category)}</span>
                        <span class="book-card__thumbnail-label">${this.escapeHtml(fallbackLabel)}</span>
                    </span>
                </span>
            </div>`;
    }

    /** @param {string} id @this {UIControllerThis} */
    renderTocThumbnail(id) {
        const thumbId = String(id || '');
        const smallPath = this.thumbnailPath(thumbId, '-60') || this.thumbnailPath(thumbId);
        const fullPath = this.thumbnailPath(thumbId);
        if (!smallPath) {
            return '<span class="catalogue-flat__toc-thumb catalogue-flat__toc-thumb--fallback"></span>';
        }
        const zoomHtml = fullPath
            ? `<span class="catalogue-flat__toc-thumbzoom" aria-hidden="true"><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" data-thumbnail-src="${fullPath}" data-thumbnail-defer="hover" alt="" loading="lazy"></span>`
            : '';
        return `<span class="catalogue-flat__toc-thumbwrap"><img class="catalogue-flat__toc-thumb" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" data-thumbnail-src="${smallPath}" alt="" loading="lazy">${zoomHtml}</span>`;
    }

    /** @param {ParentNode} [root] @this {UIControllerThis} */
    hydrateLazyThumbnails(root = document) {
        const images = Array.from(/** @type {NodeListOf<HTMLImageElement>} */ (root.querySelectorAll('img[data-thumbnail-src]:not([data-thumbnail-hydrated])')))
            .filter((img) => img.dataset['thumbnailDefer'] !== 'hover');
        if (images.length === 0) return;

        /** @param {HTMLImageElement} img */
        const loadImage = (img) => this.loadLazyThumbnailImage(img);
        if (!('IntersectionObserver' in window)) {
            images.forEach(loadImage);
            return;
        }

        if (!this._thumbnailObserver) {
            /** @type {IntersectionObserver | null} */
            this._thumbnailObserver = new IntersectionObserver((entries) => {
                entries.forEach((entry) => {
                    if (!entry.isIntersecting) return;
                    /** @type {IntersectionObserver} */ (this._thumbnailObserver).unobserve(entry.target);
                    this.loadLazyThumbnailImage(/** @type {HTMLImageElement} */ (entry.target));
                });
            }, { rootMargin: '320px 0px' });
        }
        images.forEach((img) => /** @type {IntersectionObserver} */ (this._thumbnailObserver).observe(img));
    }

    /** @param {HTMLImageElement | null | undefined} img @this {UIControllerThis} */
    loadLazyThumbnailImage(img) {
        if (!img || img.dataset['thumbnailHydrated'] === '1') return;
        const src = img.dataset['thumbnailSrc'];
        if (!src) return;
        const srcset = img.dataset['thumbnailSrcset'];
        if (srcset) img.srcset = srcset;
        img.src = src;
        img.dataset['thumbnailHydrated'] = '1';
    }

    /** @param {MouseEvent} event @this {UIControllerThis} */
    handleFlatThumbnailMouseEnter(event) {
        if (this.isMobile) return;
        const wrap = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('.catalogue-flat__toc-thumbwrap'));
        if (!wrap || wrap.classList.contains('catalogue-flat__toc-thumbwrap--missing')) return;
        const zoom = /** @type {ViewElement | null} */ (wrap.querySelector('.catalogue-flat__toc-thumbzoom'));
        if (!zoom) return;
        this.loadLazyThumbnailImage(/** @type {HTMLImageElement | null} */ (zoom.querySelector('img[data-thumbnail-src]')));
        const rect = wrap.getBoundingClientRect();
        let left = rect.right + 8;
        let top = rect.top + rect.height / 2 - 60;
        if (left + 128 > window.innerWidth) left = rect.left - 128;
        if (top < 4) top = 4;
        if (top + 128 > window.innerHeight) top = window.innerHeight - 128;
        zoom.style.left = left + 'px';
        zoom.style.top = top + 'px';
        zoom.classList.add('catalogue-flat__toc-thumbzoom--visible');
    }

    /** @param {MouseEvent} event @this {UIControllerThis} */
    handleFlatThumbnailMouseLeave(event) {
        const wrap = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('.catalogue-flat__toc-thumbwrap'));
        if (!wrap) return;
        const zoom = wrap.querySelector('.catalogue-flat__toc-thumbzoom');
        if (zoom) zoom.classList.remove('catalogue-flat__toc-thumbzoom--visible');
    }

    /** Mobile browsers can leave synthetic hover previews stuck after a tap. @this {UIControllerThis} */
    ensureMobileThumbnailDismissal() {
        if (this._mobileThumbnailDismissalBound || typeof document === 'undefined') return;
        this._mobileThumbnailDismissalBound = true;
        /** @param {Event | null} [event] */
        const hide = (event = null) => {
            // An element of the page (closest is tested before it is called).
            const target = /** @type {Element | null | undefined} */ (event?.target);
            if (target?.closest?.('.catalogue-flat__toc-thumbwrap, .thumb-zone, .thumbnail-preview')) return;
            /** @type {HtmlRoot} */ (document).querySelectorAll('.catalogue-flat__toc-thumbzoom--visible').forEach((zoom) => {
                zoom.classList.remove('catalogue-flat__toc-thumbzoom--visible');
            });
            const preview = /** @type {ViewElement | null} */ (/** @type {HtmlRoot} */ (document).querySelector('.thumbnail-preview'));
            if (preview) preview.style.display = 'none';
        };
        document.addEventListener('pointerdown', hide, { capture: true, signal: this.lifecycle.signal });
        document.addEventListener('touchstart', hide, { capture: true, signal: this.lifecycle.signal });
        document.addEventListener('scroll', hide, { capture: true, signal: this.lifecycle.signal });
    }
}
