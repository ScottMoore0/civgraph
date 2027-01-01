/**
 * The active layers panel and its drag reordering.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import dataService from '../data-service.js';
import { MAP_COLOURS } from '../views/colours.mjs';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../data-service.js').CatalogueMap} CatalogueMap */
/** @typedef {import('../ui-controller-types.d.ts').MapRecord} MapRecord */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('../ui-controller-types.d.ts').HtmlElementRoot} HtmlElementRoot */

export class ActiveLayerMethods {
    /**
     * @param {MapRecord[]} loadedMaps
     * @param {Map<string, boolean> | null | undefined} visibilityMap
     * @param {Map<string, { isPartial?: boolean, featureNames?: unknown[], featureItems: Array<{ index: string | number, name?: unknown, visible?: boolean }> }> | null | undefined} partialLayerInfo
     * @this {UIControllerThis}
     */
    updateActiveLayers(loadedMaps, visibilityMap, partialLayerInfo) {
        const container = /** @type {HtmlElementRoot | null} */ (document.getElementById('activeLayersList'));
        if (!container) return;

        // Preserve which opacity panels are open, so a re-render (e.g. from a
        // visibility toggle) doesn't collapse a panel the user has expanded.
        const openOpacityPanels = new Set(
            [...container.querySelectorAll('.active-layer-item__opacity-panel')]
                .filter((panel) => panel.style.display && panel.style.display !== 'none')
                .map((panel) => panel.dataset['mapId'])
        );

        if (!loadedMaps || loadedMaps.length === 0) {
            container.innerHTML = '<p class="text-muted text-sm">No layers loaded</p>';
            /** @type {string | null} */
            this._activeLayersHtml = null;
            return;
        }

        const clearAllRow = loadedMaps.length > 0
            ? `<div class="active-layers__clear-row"><button type="button" class="active-layers__clear-btn" data-clear-all-layers>Clear all (${loadedMaps.length})</button></div>`
            : '';

        const html = clearAllRow + loadedMaps.map(map => {
            const isVisible = visibilityMap?.get(map.id) ?? true;
            const partial = partialLayerInfo?.get(map.id);
            // The colour the layer is drawn in now: its load-order colour, or the reader's own.
            const color = mapController?.getLayerColour?.(map.id) || map.style?.color || MAP_COLOURS.layer;
            const authors = map.authors?.join(', ') || '';
            // The legend's name for the layer (its catalogue row and edition, "Counties, 1922"), so
            // the panel and the legend agree (Phelim Birch's notes, 19 Nov 2026).
            const layerTitle = this._catalogueNext?.mapLabel?.(map.id) || dataService.getMapDisplayTitle?.(/** @type {CatalogueMap} */ (map)) || map.name;
            // No year under the title: the catalogue's name carries the date, and the record's own
            // could contradict it ("2012" under Local Government Districts, 2015: Phelim Birch, 27 Nov 2026).
            const featureRows = partial?.featureItems?.length
                ? (partial.featureItems || []).map((item) => `
                    <div class="active-layer-item__feature" data-map-id="${map.id}" data-feature-index="${item.index}">
                        <span class="active-layer-item__feature-name" title="${this.escapeHtml(item.name || `Feature ${item.index}`)}">${this.escapeHtml(item.name || `Feature ${item.index}`)}</span>
                        <div class="active-layer-item__feature-actions">
                            <button class="active-layer-item__feature-btn partial-visibility-btn" data-map-id="${map.id}" data-feature-index="${item.index}" title="${item.visible ? 'Hide feature' : 'Show feature'}">${item.visible ? 'Hide' : 'Show'}</button>
                            <button class="active-layer-item__feature-btn partial-unload-btn" data-map-id="${map.id}" data-feature-index="${item.index}" title="Unload feature">Unload</button>
                        </div>
                    </div>
                `).join('')
                : '';

            const isRaster = !!(map.files?.['image'] && !map.files?.fgb);
            const layerState = mapController?.getLayerState?.(map.id) || mapController?.layerStates?.get(map.id);
            const curStrokeOp = Math.round((layerState?._strokeOpacity ?? 1) * 100);
            const curFillOp = Math.round((layerState?._fillOpacity ?? (map.style?.fillOpacity ?? 0)) * 100);
            const curRasterOp = Math.round((layerState?._rasterOpacity ?? (map.opacity ?? 0.8)) * 100);

            const opacityRows = isRaster ? `
                <div class="active-layer-item__opacity">
                    <label class="active-layer-item__opacity-label">Opacity</label>
                    <input type="range" class="active-layer-item__slider raster-opacity-slider" data-map-id="${map.id}" aria-label="Opacity, ${this.escapeHtml(layerTitle)}" min="0" max="100" value="${curRasterOp}">
                    <div class="active-layer-item__opacity-val"><input type="number" class="active-layer-item__opacity-input raster-opacity-input" data-map-id="${map.id}" aria-label="Opacity percentage, ${this.escapeHtml(layerTitle)}" min="0" max="100" value="${curRasterOp}"><span>%</span></div>
                </div>` : `
                <div class="active-layer-item__opacity">
                    <label class="active-layer-item__opacity-label">Stroke</label>
                    <input type="range" class="active-layer-item__slider stroke-opacity-slider" data-map-id="${map.id}" aria-label="Stroke opacity, ${this.escapeHtml(layerTitle)}" min="0" max="100" value="${curStrokeOp}">
                    <div class="active-layer-item__opacity-val"><input type="number" class="active-layer-item__opacity-input stroke-opacity-input" data-map-id="${map.id}" aria-label="Stroke opacity percentage, ${this.escapeHtml(layerTitle)}" min="0" max="100" value="${curStrokeOp}"><span>%</span></div>
                </div>
                <div class="active-layer-item__opacity">
                    <label class="active-layer-item__opacity-label">Fill</label>
                    <input type="range" class="active-layer-item__slider fill-opacity-slider" data-map-id="${map.id}" aria-label="Fill opacity, ${this.escapeHtml(layerTitle)}" min="0" max="100" value="${curFillOp}">
                    <div class="active-layer-item__opacity-val"><input type="number" class="active-layer-item__opacity-input fill-opacity-input" data-map-id="${map.id}" aria-label="Fill opacity percentage, ${this.escapeHtml(layerTitle)}" min="0" max="100" value="${curFillOp}"><span>%</span></div>
                </div>`;
            // A boundary or point layer's colour can be changed here (Phelim Birch's notes, 19 Nov 2026);
            // the choice is kept with the layer's preferences until it is reset.
            const colourRow = !isRaster && /^#[0-9a-f]{6}$/i.test(color) && mapController?.setLayerColour ? `
                <div class="active-layer-item__opacity active-layer-item__colour">
                    <label class="active-layer-item__opacity-label" for="layerColour-${map.id}">Colour</label>
                    <input type="color" id="layerColour-${map.id}" class="active-layer-item__colour-input layer-colour-input" data-map-id="${map.id}" value="${color.toLowerCase()}" aria-label="Colour, ${this.escapeHtml(layerTitle)}">
                    <button type="button" class="active-layer-item__feature-btn layer-colour-reset" data-map-id="${map.id}" aria-label="Reset the colour of ${this.escapeHtml(layerTitle)}">Reset</button>
                </div>` : '';
            const opacityControls = `<div class="active-layer-item__opacity-panel" data-map-id="${map.id}" style="display:none;">${colourRow}${opacityRows}</div>`;

            return `
                <div class="active-layer-item ${isVisible ? '' : 'active-layer-item--hidden'}${partial?.isPartial ? ' active-layer-item--partial' : ''}" data-map-id="${map.id}" style="--layer-colour: ${color}" tabindex="0" title="Drag to reorder, or press the up or down arrow key" aria-label="${this.escapeHtml(layerTitle)}. Drag, or press the up or down arrow key, to reorder.">
                    <div class="active-layer-item__info">
                        <span class="active-layer-item__name">${this.escapeHtml(layerTitle)}</span>${isVisible ? '' : '<span class="active-layer-item__hidden-badge">Hidden</span>'}
                        ${authors || partial?.featureItems?.length ? `<span class="active-layer-item__meta">${authors}${partial?.featureItems?.length ? `<span class="active-layer-item__partial-badge">${partial.featureNames?.length || partial.featureItems.length || 1} feature${(partial.featureNames?.length || partial.featureItems.length || 1) > 1 ? 's' : ''}</span>` : ''}</span>` : ''}
                        ${partial?.featureItems?.length ? `<div class="active-layer-item__feature-list">${featureRows}</div>` : ''}
                    </div>
                    <div class="active-layer-item__actions">
                        <button class="active-layer-item__btn opacity-toggle-btn" data-map-id="${map.id}" title="${isRaster ? 'Transparency' : 'Colour and transparency'}" aria-label="${isRaster ? 'Transparency' : 'Colour and transparency'}, ${this.escapeHtml(layerTitle)}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10" opacity="0.3"/><circle cx="12" cy="12" r="6"/></svg>
                        </button>
                        <button class="active-layer-item__btn visibility-btn${isVisible ? '' : ' visibility-btn--off'}" data-map-id="${map.id}" aria-pressed="${isVisible ? 'false' : 'true'}" title="${isVisible ? 'Hide' : 'Show'}" aria-label="${isVisible ? 'Hide' : 'Show'} ${this.escapeHtml(layerTitle)}">
                            ${isVisible
                                ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>'
                                : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/><line x1="3" y1="21" x2="21" y2="3"/></svg>'}
                        </button>
                        ${partial?.isPartial ? `<button class="active-layer-item__btn expand-btn" data-map-id="${map.id}" title="Load full map"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg></button>` : ''}
                        <button class="active-layer-item__btn remove-btn" data-map-id="${map.id}" title="Remove">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                        </button>
                    </div>
                    ${opacityControls}
                </div>`;
        }).join('');

        // The list is asked for again after every camera move and every idle map. Redrawing it
        // when nothing in it changed replaced every node under the reader's pointer, replayed the
        // hover styles and made the panel shake (2026-10-18): leave it as it is.
        if (html === this._activeLayersHtml && container.querySelector('.active-layer-item')) return;
        this._activeLayersHtml = html;
        container.innerHTML = html;

        container.querySelector('[data-clear-all-layers]')?.addEventListener('click', () => {
            const ids = loadedMaps.map((m) => m.id);
            if (this.onClearAllLayers) void this.onClearAllLayers(ids);
        });

        // Add event listeners
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.visibility-btn')).forEach(btn => {
            btn.addEventListener('click', () => {
                const mapId = /** @type {string} */ (btn.dataset['mapId']);
                if (this.onMapToggle) this.onMapToggle(mapId);
            });
        });

        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.expand-btn')).forEach(btn => {
            btn.addEventListener('click', () => {
                const mapId = /** @type {string} */ (btn.dataset['mapId']);
                if (this.onExpandToFullMap) this.onExpandToFullMap(mapId);
            });
        });

        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.remove-btn')).forEach(btn => {
            btn.addEventListener('click', () => {
                const mapId = /** @type {string} */ (btn.dataset['mapId']);
                if (this.onMapUnload) this.onMapUnload(mapId);
            });
        });

        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.partial-visibility-btn')).forEach(btn => {
            btn.addEventListener('click', () => {
                const mapId = /** @type {string} */ (btn.dataset['mapId']);
                const rawFeatureIndex = btn.dataset['featureIndex'];
                const numericFeatureIndex = Number(rawFeatureIndex);
                const featureIndex = Number.isFinite(numericFeatureIndex) && rawFeatureIndex !== '' ? numericFeatureIndex : rawFeatureIndex;
                if (this.onPartialFeatureToggle && featureIndex !== undefined && featureIndex !== null && featureIndex !== '') {
                    this.onPartialFeatureToggle(mapId, featureIndex);
                }
            });
        });

        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.partial-unload-btn')).forEach(btn => {
            btn.addEventListener('click', () => {
                const mapId = /** @type {string} */ (btn.dataset['mapId']);
                const rawFeatureIndex = btn.dataset['featureIndex'];
                const numericFeatureIndex = Number(rawFeatureIndex);
                const featureIndex = Number.isFinite(numericFeatureIndex) && rawFeatureIndex !== '' ? numericFeatureIndex : rawFeatureIndex;
                if (this.onPartialFeatureUnload && featureIndex !== undefined && featureIndex !== null && featureIndex !== '') {
                    this.onPartialFeatureUnload(mapId, featureIndex);
                }
            });
        });

        // Opacity panel toggle
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.opacity-toggle-btn')).forEach(btn => {
            btn.addEventListener('click', () => {
                const mapId = btn.dataset['mapId'];
                const panel = /** @type {ViewElement | null} */ (container.querySelector(`.active-layer-item__opacity-panel[data-map-id="${mapId}"]`));
                if (panel) {
                    const showing = panel.style.display !== 'none';
                    panel.style.display = showing ? 'none' : 'block';
                    btn.classList.toggle('active', !showing);
                }
            });
        });

        // A colour chosen (the picker closed: 'change', so the panel is not redrawn under an open picker).
        /** @type {NodeListOf<HTMLInputElement>} */ (container.querySelectorAll('.layer-colour-input')).forEach((input) => {
            input.addEventListener('change', () => {
                const mapId = input.dataset['mapId'];
                if (mapId && /^#[0-9a-f]{6}$/i.test(input.value)) mapController?.setLayerColour?.(mapId, input.value);
            });
        });
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.layer-colour-reset')).forEach((btn) => {
            btn.addEventListener('click', () => {
                const mapId = btn.dataset['mapId'];
                if (mapId) mapController?.resetLayerColour?.(mapId);
            });
        });

        // Re-open any opacity panels that were expanded before this re-render.
        openOpacityPanels.forEach((mapId) => {
            const panel = /** @type {ViewElement | null} */ (container.querySelector(`.active-layer-item__opacity-panel[data-map-id="${mapId}"]`));
            const btn = /** @type {ViewElement | null} */ (container.querySelector(`.opacity-toggle-btn[data-map-id="${mapId}"]`));
            if (panel) panel.style.display = 'block';
            if (btn) btn.classList.add('active');
        });

        // Opacity sliders and inputs
        /** @param {string} mapId @param {string} type @param {string} rawValue */
        const syncOpacity = (mapId, type, rawValue) => {
            const value = Math.max(0, Math.min(100, parseInt(rawValue) || 0));
            const frac = value / 100;
            const state = mapController?.getLayerState?.(mapId) || mapController?.layerStates?.get(mapId);
            if (!state) return;

            if (type === 'raster') {
                state._rasterOpacity = frac;
                state.group?.eachLayer(layer => {
                    if (layer.setOpacity) layer.setOpacity(frac);
                });
            } else if (type === 'stroke') {
                state._strokeOpacity = frac;
                state.geoJsonLayers?.forEach(l => l.setStyle({ opacity: frac }));
            } else if (type === 'fill') {
                state._fillOpacity = frac;
                state.geoJsonLayers?.forEach(l => l.setStyle({ fillOpacity: frac }));
            }

            // Sync slider <-> input
            const item = /** @type {ViewElement | null} */ (container.querySelector(`.active-layer-item[data-map-id="${mapId}"]`));
            if (item) {
                const slider = /** @type {HTMLInputElement | null} */ (item.querySelector(`.${type}-opacity-slider`));
                const input = /** @type {HTMLInputElement | null} */ (item.querySelector(`.${type}-opacity-input`));
                if (slider) slider.value = String(value);
                if (input) input.value = String(value);
            }
        };

        ['raster', 'stroke', 'fill'].forEach(type => {
            /** @type {NodeListOf<ViewElement & HTMLInputElement>} */ (container.querySelectorAll(`.${type}-opacity-slider`)).forEach(slider => {
                slider.addEventListener('input', () => syncOpacity(/** @type {string} */ (slider.dataset['mapId']), type, slider.value));
            });
            /** @type {NodeListOf<ViewElement & HTMLInputElement>} */ (container.querySelectorAll(`.${type}-opacity-input`)).forEach(input => {
                input.addEventListener('change', () => syncOpacity(/** @type {string} */ (input.dataset['mapId']), type, input.value));
            });
        });

        this._attachActiveLayerDragReorder(container);
    }

    /**
     * Pointer-based drag-to-reorder for the Active Layers list. The whole row is the handle (there
     * is no grip, which saved width): a drag starts only once the pointer has moved a few pixels
     * (a mouse) or after a short hold (touch, so a swipe still scrolls the list), and never from
     * the row's buttons, sliders or feature links, which keep their clicks. Rows are rearranged in
     * the DOM live, and on pointerup the new order is passed to onReorderLayers (top-to-bottom).
     */
    /** @param {HtmlElementRoot} container @this {UIControllerThis} */
    _attachActiveLayerDragReorder(container) {
        const grips = container.querySelectorAll('.active-layer-item');
        if (!grips.length) return;
        const INTERACTIVE = 'button, input, select, textarea, a, label, .active-layer-item__opacity-panel, .active-layer-item__feature-list';

        const FLIP_DURATION = 180;

        // T3-07 / WCAG 2.1.1: a keyboard alternative to drag-to-reorder.
        //
        // Reordering was reachable ONLY by dragging a 16px handle, so layer draw order --
        // which decides what is visible on top of what -- was unavailable to anyone not
        // using a mouse, and to anyone whose pointer accuracy is limited.
        //
        // Arrow keys on the focused row move it one step. Focus is deliberately restored to
        // the same row after the re-render, so a user can press Down three times without
        // hunting for it again; without that the list rebuilds and focus falls to <body>.
        grips.forEach(grip => {
            grip.addEventListener('keydown', (event) => {
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                if (event.target !== grip) return;   // a button or slider inside the row
                const row = grip;
                if (!row) return;
                const rows = [...container.querySelectorAll('.active-layer-item')];
                const index = rows.indexOf(row);
                const target = event.key === 'ArrowUp' ? index - 1 : index + 1;
                if (target < 0 || target >= rows.length) return;   // already at the end
                event.preventDefault();

                if (event.key === 'ArrowUp') container.insertBefore(row, /** @type {import("../ui-controller-types.js").ViewElement} */ (rows[target]));
                else container.insertBefore(/** @type {import("../ui-controller-types.js").ViewElement} */ (rows[target]), row);

                const newOrder = [...container.querySelectorAll('.active-layer-item')].map(r => /** @type {string} */ (r.dataset['mapId']));
                if (typeof this.onReorderLayers === 'function') this.onReorderLayers(newOrder);

                const name = row.querySelector('.active-layer-item__name')?.textContent?.trim() || 'Layer';
                this.announce?.(`${name} moved to position ${newOrder.indexOf(/** @type {string} */ (row.dataset['mapId'])) + 1} of ${newOrder.length}`);

                // The list re-renders asynchronously; re-find this layer's handle by id.
                const mapId = grip.dataset['mapId'];
                requestAnimationFrame(() => {
                    const again = container.querySelector(`.active-layer-item[data-map-id="${mapId}"]`);
                    (again || grip).focus();
                });
            });
        });

        grips.forEach(grip => {
            grip.addEventListener('pointerdown', (down) => {
                if (down.button !== undefined && down.button !== 0) return;
                if (/** @type {Element} */ (down.target).closest(INTERACTIVE)) return;
                const row = grip;
                // Wait to see a drag: a few pixels of movement with a mouse or pen, or a 300 ms
                // hold on touch (moving sooner is a scroll, and is left to the list).
                const touch = down.pointerType === 'touch';
                let held = false;
                const timer = touch ? setTimeout(() => { held = true; }, 300) : null;
                const stopWaiting = () => {
                    // clearTimeout ignores a null timer (no hold to wait for).
                    clearTimeout(/** @type {ReturnType<typeof setTimeout> | undefined} */ (/** @type {unknown} */ (timer)));
                    window.removeEventListener('pointermove', onWait, true);
                    window.removeEventListener('pointerup', stopWaiting, true);
                    window.removeEventListener('pointercancel', stopWaiting, true);
                };
                /** @param {PointerEvent} ev */
                const onWait = (ev) => {
                    if (ev.pointerId !== down.pointerId) return;
                    const moved = Math.hypot(ev.clientX - down.clientX, ev.clientY - down.clientY);
                    if (touch && !held) { if (moved > 8) stopWaiting(); return; }
                    if (moved < 5) return;
                    stopWaiting();
                    ev.preventDefault();
                    startDrag(row, down);
                };
                window.addEventListener('pointermove', onWait, true);
                window.addEventListener('pointerup', stopWaiting, true);
                window.addEventListener('pointercancel', stopWaiting, true);
            });
        });

        /** @param {ViewElement} row @param {PointerEvent} e */
        const startDrag = (row, e) => {
            {

                const startOrder = [...container.querySelectorAll('.active-layer-item')].map(r => r.dataset['mapId']);
                const startPointerId = e.pointerId;
                const rowRect = row.getBoundingClientRect();
                const pointerStartX = e.clientX;
                const pointerStartY = e.clientY;

                // The original row stays in the DOM as a faded placeholder so
                // layout reserves its slot; a cloned node floats with the
                // cursor so it reads as a dragged card.
                row.classList.add('active-layer-item--dragging');
                const clone = /** @type {HTMLElement} */ (row.cloneNode(true));
                clone.classList.remove('active-layer-item--dragging');
                clone.classList.add('active-layer-item--clone');
                Object.assign(clone.style, {
                    position: 'fixed',
                    left: rowRect.left + 'px',
                    top: rowRect.top + 'px',
                    width: rowRect.width + 'px',
                    margin: '0',
                    pointerEvents: 'none',
                    zIndex: '9999',
                    transition: 'none',
                    willChange: 'transform'
                });
                document.body.appendChild(clone);

                // FLIP the siblings: measure before mutation, apply an inverse
                // translate immediately so they look unchanged, then transition
                // the translate to zero so they glide to their new slot.
                /** @param {() => void} mutate */
                const flipReorder = (mutate) => {
                    const tracked = [...container.querySelectorAll('.active-layer-item')];
                    const before = new Map(tracked.map(el => [el, el.getBoundingClientRect()]));
                    mutate();
                    for (const el of tracked) {
                        if (el === row) continue;
                        const a = el.getBoundingClientRect();
                        // Every tracked row was measured before.
                        const b = /** @type {DOMRect} */ (before.get(el));
                        const dx = b.left - a.left;
                        const dy = b.top - a.top;
                        if (!dx && !dy) continue;
                        el.style.transition = 'none';
                        el.style.transform = `translate(${dx}px, ${dy}px)`;
                        // Force reflow so the next frame treats the translated
                        // position as the starting point of the animation.
                        void el.offsetHeight;
                        el.style.transition = `transform ${FLIP_DURATION}ms ease`;
                        el.style.transform = '';
                    }
                };

                /** @param {PointerEvent} ev */
                const onMove = (ev) => {
                    if (ev.pointerId !== startPointerId) return;
                    const dx = ev.clientX - pointerStartX;
                    const dy = ev.clientY - pointerStartY;
                    clone.style.transform = `translate(${dx}px, ${dy}px)`;

                    const others = [...container.querySelectorAll('.active-layer-item:not(.active-layer-item--dragging)')];
                    let insertBefore = null;
                    for (const sib of others) {
                        const rect = sib.getBoundingClientRect();
                        if (ev.clientY < rect.top + rect.height / 2) {
                            insertBefore = sib;
                            break;
                        }
                    }

                    const wantsReorder = insertBefore
                        ? row.nextSibling !== insertBefore
                        : container.lastElementChild !== row;
                    if (wantsReorder) {
                        flipReorder(() => {
                            if (insertBefore) container.insertBefore(row, insertBefore);
                            else container.appendChild(row);
                        });
                    }
                };

                const cleanupListeners = () => {
                    window.removeEventListener('pointermove', onMove, true);
                    window.removeEventListener('pointerup', onUp, true);
                    window.removeEventListener('pointercancel', onCancel, true);
                };

                // Smoothly settle the clone into the placeholder's final slot
                // (wherever the DOM landed) before removing it.
                const settle = () => {
                    const finalRowRect = row.getBoundingClientRect();
                    const cloneRect = clone.getBoundingClientRect();
                    const dx = finalRowRect.left - cloneRect.left;
                    const dy = finalRowRect.top - cloneRect.top;
                    const cur = clone.style.transform.match(/translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*\)/);
                    const curX = cur ? parseFloat(/** @type {string} */ (cur[1])) : 0;
                    const curY = cur ? parseFloat(/** @type {string} */ (cur[2])) : 0;
                    clone.style.transition = `transform ${FLIP_DURATION}ms ease`;
                    clone.style.transform = `translate(${curX + dx}px, ${curY + dy}px)`;
                    const done = () => {
                        clone.removeEventListener('transitionend', done);
                        if (clone.parentNode) clone.parentNode.removeChild(clone);
                        row.classList.remove('active-layer-item--dragging');
                    };
                    clone.addEventListener('transitionend', done);
                    // Fallback if transitionend doesn't fire (e.g. zero-distance).
                    setTimeout(done, FLIP_DURATION + 80);
                };

                /** @param {PointerEvent} ev */
                const onUp = (ev) => {
                    if (ev.pointerId !== startPointerId) return;
                    cleanupListeners();
                    settle();
                    // The click that ends a drag is not a click on the row (the layer's name opens its page).
                    /** @param {MouseEvent} click */
                    const swallow = (click) => { click.stopPropagation(); click.preventDefault(); };
                    window.addEventListener('click', swallow, { capture: true, once: true });
                    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 80);
                    const newOrder = [...container.querySelectorAll('.active-layer-item')].map(r => /** @type {string} */ (r.dataset['mapId']));
                    const changed = newOrder.length !== startOrder.length
                        || newOrder.some((id, i) => id !== startOrder[i]);
                    if (changed && typeof this.onReorderLayers === 'function') {
                        this.onReorderLayers(newOrder);
                    }
                };

                /** @param {PointerEvent} ev */
                const onCancel = (ev) => {
                    if (ev.pointerId !== startPointerId) return;
                    cleanupListeners();
                    settle();
                };

                window.addEventListener('pointermove', onMove, true);
                window.addEventListener('pointerup', onUp, true);
                window.addEventListener('pointercancel', onCancel, true);
            }
        };
    }
}
