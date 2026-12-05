/**
 * Map cards and their action strip: the downloads dropdown, the load and visibility buttons' markup, dates,
 * the share link and the variants panel.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import { formatDisplayDate } from '../../../core/src/date-format.mjs';
import { MAP_COLOURS } from '../views/colours.mjs';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../catalogue/catalogue-types.d.ts').SourceDownload} SourceDownload */
/** @typedef {import('../ui-controller-types.d.ts').MapRecord} MapRecord */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('../ui-controller-types.d.ts').ViewButton} ViewButton */
/** @typedef {import('../ui-controller-types.d.ts').HtmlElementRoot} HtmlElementRoot */
/** @typedef {import('../ui-controller-types.d.ts').MapListOptions} MapListOptions */
/** @typedef {import('../ui-controller-types.d.ts').DownloadDropdown} DownloadDropdown */
/** @typedef {import('../ui-controller-types.d.ts').MapVariantView} MapVariantView */

export class MapCardMethods {
    // ============================================
    // PHASE 6: Helper Methods
    // ============================================

    /**
     * Returns the list of source-format downloads for a map, drawing from
     * either the legacy `osniDownloads` field or the newer `sourceDownloads`
     * field. Both have the same shape: [{ label, file }].
     */
    /** @param {Partial<MapRecord>} map @returns {SourceDownload[]} @this {UIControllerThis} */
    getSourceDownloads(map) {
        if (Array.isArray(map.sourceDownloads) && map.sourceDownloads.length) return map.sourceDownloads;
        if (Array.isArray(map['osniDownloads']) && map['osniDownloads'].length) return map['osniDownloads'];
        return [];
    }

    /**
     * Open a download dropdown and pin it inside the viewport.
     *
     * The dropdown is normally `position: absolute` inside the button group,
     * anchored `top:100% right:0`. Near the right/bottom edge — or when the
     * button sits low in the scrollable catalogue pane — that put the menu
     * partly off-screen or clipped by an ancestor's overflow. We portal it to
     * <body> and switch it to `position: fixed` with clamped coordinates
     * computed from the button's rect. Portalling is what escapes both the
     * pane's overflow clipping AND the `.map-card:hover { transform }` rule,
     * which would otherwise make the card the containing block for a fixed
     * child and throw off the viewport maths.
     */
    /** @param {DownloadDropdown} dropdown @param {HTMLElement} anchorEl @this {UIControllerThis} */
    openDownloadDropdown(dropdown, anchorEl) {
        if (!dropdown) return;
        this.closeDownloadDropdown(dropdown, { keepOpen: true }); // clear any stale handlers/portal state first

        // Remember where it lived so we can put it back — the toggle handler
        // re-queries the dropdown from its original container on the next click.
        if (!dropdown._ddHome) {
            dropdown._ddHome = { parent: dropdown.parentNode, next: dropdown.nextSibling };
        }
        document.body.appendChild(dropdown);
        dropdown.style.zIndex = '10000';
        dropdown.classList.remove('hidden');
        this.positionDropdownInViewport(dropdown, anchorEl);

        // Close on outside click, scroll, or resize so a fixed-position menu
        // can't drift away from its button. Cleaned up in closeDownloadDropdown.
        /** @param {Event} [e] */
        const close = (e) => {
            if (e && e.type === 'click' && (dropdown.contains(/** @type {Node | null} */ (e.target)) || anchorEl?.contains?.(/** @type {Node | null} */ (e.target)))) return;
            this.closeDownloadDropdown(dropdown);
        };
        dropdown._ddCloseHandler = close;
        // Defer so the opening click doesn't immediately trigger the outside-click close.
        setTimeout(() => {
            document.addEventListener('click', close, true);
            window.addEventListener('scroll', close, true);
            window.addEventListener('resize', close, true);
        }, 0);
    }

    /** @param {DownloadDropdown} dropdown @param {{ keepOpen?: boolean }} [options] @this {UIControllerThis} */
    closeDownloadDropdown(dropdown, { keepOpen = false } = {}) {
        if (!dropdown) return;
        if (dropdown._ddCloseHandler) {
            document.removeEventListener('click', dropdown._ddCloseHandler, true);
            window.removeEventListener('scroll', dropdown._ddCloseHandler, true);
            window.removeEventListener('resize', dropdown._ddCloseHandler, true);
            dropdown._ddCloseHandler = null;
        }
        if (keepOpen) return;
        dropdown.classList.add('hidden');
        // Restore the CSS-driven absolute positioning.
        dropdown.style.position = '';
        dropdown.style.top = '';
        dropdown.style.left = '';
        dropdown.style.right = '';
        dropdown.style.bottom = '';
        dropdown.style.margin = '';
        dropdown.style.maxHeight = '';
        dropdown.style.overflowY = '';
        dropdown.style.zIndex = '';
        // Return it to its original spot in the card so the next toggle finds it.
        const home = dropdown._ddHome;
        dropdown._ddHome = null;
        if (home?.parent?.isConnected) {
            home.parent.insertBefore(dropdown, home.next && home.next.parentNode === home.parent ? home.next : null);
        } else if (dropdown.parentNode === document.body) {
            dropdown.remove();
        }
    }

    /**
     * Toggle a download dropdown, positioning it within the viewport when it
     * opens. Returns the resulting open state.
     */
    /** @param {DownloadDropdown} dropdown @param {HTMLElement} anchorEl @this {UIControllerThis} */
    toggleDownloadDropdown(dropdown, anchorEl) {
        if (!dropdown) return false;
        if (dropdown.classList.contains('hidden')) {
            this.openDownloadDropdown(dropdown, anchorEl);
            return true;
        }
        this.closeDownloadDropdown(dropdown);
        return false;
    }

    /** @param {HtmlElementRoot} dropdown @param {HTMLElement} anchorEl @this {UIControllerThis} */
    positionDropdownInViewport(dropdown, anchorEl) {
        const anchor = anchorEl?.getBoundingClientRect?.();
        if (!anchor) return;
        const margin = 8;   // keep this far from every viewport edge
        const gap = 4;      // space between button and menu
        const vw = window.innerWidth;
        const vh = window.innerHeight;

        // Switch to fixed positioning so ancestor overflow can't clip it, then
        // measure at natural size.
        dropdown.style.position = 'fixed';
        dropdown.style.margin = '0';
        dropdown.style.top = '0px';
        dropdown.style.left = '0px';
        dropdown.style.right = 'auto';
        dropdown.style.bottom = 'auto';
        dropdown.style.maxHeight = '';
        dropdown.style.overflowY = '';

        let { width, height } = dropdown.getBoundingClientRect();

        // If taller than the available height, cap it and let it scroll.
        const maxH = vh - margin * 2;
        if (height > maxH) {
            dropdown.style.maxHeight = `${maxH}px`;
            dropdown.style.overflowY = 'auto';
            height = maxH;
        }

        // Vertical: below the button, flipping above if it would overflow the bottom.
        let top = anchor.bottom + gap;
        if (top + height + margin > vh && anchor.top - gap - height >= margin) {
            top = anchor.top - gap - height;
        }
        top = Math.min(Math.max(top, margin), Math.max(margin, vh - height - margin));

        // Horizontal: right-align to the button, then clamp within the viewport.
        let left = anchor.right - width;
        if (left + width + margin > vw) left = vw - width - margin;
        if (left < margin) left = margin;

        dropdown.style.top = `${Math.round(top)}px`;
        dropdown.style.left = `${Math.round(left)}px`;
    }

    /**
     * Returns a heading label for the source-format downloads dropdown
     * section. Uses the map's primary provider where possible.
     */
    /** @param {MapRecord} map @this {UIControllerThis} */
    getSourceDownloadsHeading(map) {
        const provider = Array.isArray(map.provider) ? map.provider[0] : map.provider;
        /** @type {Record<string, string>} */
        const pretty = {
            'OSNI': 'OSNI Open Data',
            'OSI': 'Tailte Éireann (OSI)',
            'OSi': 'Tailte Éireann (OSI)',
            'Tailte Éireann': 'Tailte Éireann',
            'Tailte Eireann': 'Tailte Éireann',
            'NISRA': 'NISRA',
            'CSO': 'CSO',
            'DAERA': 'DAERA',
            'NIEA': 'NIEA',
            'Translink': 'Translink',
            'Department for Communities': 'Department for Communities',
            'Eurostat': 'Eurostat',
            'Northern Ireland Office': 'Northern Ireland Office',
            'Electoral Commission': 'Electoral Commission',
            'Parlconst.org': 'parlconst.org',
        };
        if (provider && typeof provider === 'string') {
            return `${pretty[provider] || provider} downloads`;
        }
        return 'Source data downloads';
    }

    /**
     * Generate overflow menu items for source-format downloads.
     * Reads from sourceDownloads (preferred) or legacy osniDownloads.
     * @param {object} map - Map entry from maps.json
     * @returns {string} HTML for download menu items (empty if none)
     * @this {UIControllerThis}
     */
    renderOsniOverflowItems(map) {
        const downloads = this.getSourceDownloads(map);
        if (downloads.length === 0) return '';
        const downloadSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
        return downloads.map(dl =>
            `<a href="${dl.file}" class="overflow-menu__item overflow-menu__item--osni" download>${downloadSvg} ${this.escapeHtml(dl.label)}</a>`
        ).join('');
    }

    /** @param {boolean} isVisible @this {UIControllerThis} */
    getVisibilityButtonIcon(isVisible) {
        return `
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                ${isVisible
                ? '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'
                : '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><line x1="1" y1="1" x2="23" y2="23"/>'
            }
            </svg>
        `;
    }

    /** @param {MapRecord} map @param {{ isLoaded?: boolean, isVisible?: boolean | undefined, buttonSize?: string, wrapperClass?: string }} [options] @this {UIControllerThis} */
    renderMapActionStrip(map, options = {}) {
        const isLoaded = !!options.isLoaded;
        const isVisible = options.isVisible !== undefined ? !!options.isVisible : isLoaded;
        const size = options.buttonSize || 'sm';
        const wrapperClass = options.wrapperClass || 'map-card__actions';
        const sourceDownloads = this.getSourceDownloads(map);
        const hasDownload = !!(map.downloads?.fgb || map.files?.fgb || map.files?.geojson || sourceDownloads.length);
        const hasVariants = !!(map.variants && map.variants.length > 0);

        return `
            <div class="${wrapperClass}">
                <button class="btn btn--icon btn--${size} visibility-btn" data-map-id="${map.id}" title="${isVisible ? 'Hide' : 'Show'}">
                    ${this.getVisibilityButtonIcon(isVisible)}
                </button>
                <button class="btn btn--icon btn--${size} load-btn" data-map-id="${map.id}" title="${isLoaded ? 'Unload' : 'Load'}">
                    ${this.getLoadButtonIcon(isLoaded)}
                </button>
                <button class="btn btn--icon btn--${size} copy-url-btn" data-map-id="${map.id}" title="Copy shareable URL">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
                        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
                    </svg>
                </button>
                ${hasDownload ? `
                    <div class="download-btn-group">
                        <button class="btn btn--icon btn--${size} download-btn" data-map-id="${map.id}" title="Download">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                                <polyline points="7 10 12 15 17 10"/>
                                <line x1="12" y1="15" x2="12" y2="3"/>
                            </svg>
                        </button>
                        <div class="download-dropdown hidden">
                            ${(map.downloads?.fgb || map.files?.fgb) ? `<a href="${map.downloads?.fgb || map.files?.fgb}" class="download-dropdown__item" download>FlatGeobuf (.fgb)</a>` : ''}
                            ${map.files?.geojson ? `<a href="${map.files.geojson}" class="download-dropdown__item" download>GeoJSON</a>` : ''}
                            ${sourceDownloads.length > 0 ? `
                                <div class="download-dropdown__divider"></div>
                                <div class="download-dropdown__heading">${this.escapeHtml(this.getSourceDownloadsHeading(map))}</div>
                                ${sourceDownloads.map(dl => `<a href="${dl.file}" class="download-dropdown__item download-dropdown__item--osni" download>${this.escapeHtml(dl.label)}</a>`).join('')}
                            ` : ''}
                        </div>
                    </div>
                ` : '<div class="download-btn-group--placeholder"></div>'}
                ${hasVariants ? `
                    <button class="btn btn--icon btn--${size} variants-btn" data-map-id="${map.id}" title="${/** @type {MapVariantView[]} */ (map.variants).length} variants">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M6 9l6 6 6-6"/>
                        </svg>
                    </button>
                ` : '<div class="btn--placeholder"></div>'}
            </div>
        `;
    }

    /** @param {HtmlElementRoot} container @param {MapRecord} map @param {{ activeClassTarget?: HTMLElement | null, variantsHost?: HtmlElementRoot }} [options] @this {UIControllerThis} */
    bindMapActionStrip(container, map, options = {}) {
        if (!container || !map) return;
        const activeClassTarget = options.activeClassTarget || null;

        const syncState = () => {
            const loadedNow = this.onCheckMapLoaded ? !!this.onCheckMapLoaded(map.id) : false;
            const visibleNow = this.onCheckMapVisible ? !!this.onCheckMapVisible(map.id) : loadedNow;
            if (activeClassTarget) {
                activeClassTarget.classList.toggle('map-card--active', loadedNow);
            }
            const loadBtn = /** @type {ViewElement | null} */ (container.querySelector('.load-btn'));
            if (loadBtn) {
                loadBtn.innerHTML = this.getLoadButtonIcon(loadedNow);
                loadBtn.title = loadedNow ? 'Unload' : 'Load';
            }
            const visibilityBtn = /** @type {ViewElement | null} */ (container.querySelector('.visibility-btn'));
            if (visibilityBtn) {
                visibilityBtn.innerHTML = this.getVisibilityButtonIcon(visibleNow);
                visibilityBtn.title = visibleNow ? 'Hide' : 'Show';
            }
        };

        container.querySelector('.visibility-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            const currentlyLoaded = this.onCheckMapLoaded ? !!this.onCheckMapLoaded(map.id) : false;
            if (currentlyLoaded && this.onHideMap) {
                this.onHideMap(map.id);
            } else if (this.onMapToggle) {
                this.onMapToggle(map.id);
            }
            syncState();
        });

        container.querySelector('.load-btn')?.addEventListener('click', async (e) => {
            e.stopPropagation();
            // The listener is the strip's load button's.
            const btn = /** @type {ViewButton | null} */ (e.currentTarget);
            if (btn?.dataset?.['busy'] === '1') return;
            if (btn) {
                btn.dataset['busy'] = '1';
                btn.disabled = true;
            }
            const currentlyLoaded = this.onCheckMapLoaded ? !!this.onCheckMapLoaded(map.id) : false;
            try {
                if (currentlyLoaded && this.onMapUnload) {
                    await this.onMapUnload(map.id);
                } else if (!currentlyLoaded && this.onMapLoad) {
                    await this.onMapLoad(map.id);
                }
            } finally {
                syncState();
                if (btn) {
                    btn.disabled = false;
                    btn.dataset['busy'] = '0';
                }
            }
        });

        container.querySelector('.copy-url-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.copyMapUrl(map.id, /** @type {HTMLElement | null} */ (e.currentTarget));
        });

        // Capture the dropdown reference once: while open it is portalled to
        // <body>, so re-querying it from `container` on the next click would
        // miss it. The node itself persists across the move.
        const downloadDropdown = container.querySelector('.download-dropdown');
        container.querySelector('.download-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (downloadDropdown) {
                this.toggleDownloadDropdown(downloadDropdown, /** @type {HTMLElement} */ (e.currentTarget));
            }
        });

        container.querySelector('.variants-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            const host = options.variantsHost || activeClassTarget || container;
            this.toggleVariantsPanel(map, host);
        });

        syncState();
    }

    /** @param {unknown} dateStr @returns {number | null} @this {UIControllerThis} */
    parseDateToTimestamp(dateStr) {
        if (!dateStr) return null;
        if (typeof dateStr === 'number') return new Date(dateStr, 0, 1).getTime();
        const str = String(dateStr);
        if (/^\d{4}$/.test(str)) return new Date(parseInt(str), 0, 1).getTime();
        if (/^\d{4}-\d{2}$/.test(str)) {
            const [y, m] = /** @type {[number, number]} */ (str.split('-').map(Number));
            return new Date(y, m - 1, 1).getTime();
        }
        if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
            const [y, m, d] = /** @type {[number, number, number]} */ (str.split('-').map(Number));
            return new Date(y, m - 1, d).getTime();
        }
        return null;
    }

    /** @param {unknown} dateStr @param {{ id?: string, name?: string, dateEffective?: string } | null} [map] @this {UIControllerThis} */
    formatMapDate(dateStr, map = null) {
        if (!dateStr) return '';
        const str = String(dateStr);
        if (/^\d{4}$/.test(str)) return str;
        // 1 January standing for a year ("1977-01-01" for the 1977 DEDs) reads as the year,
        // unless the map says the day ("1 Jan 1919" in its name, or in force from that day).
        if (map && /^\d{4}-01-01$/.test(str) && map.dateEffective !== str
            && !/\b1 Jan(uary)?\b|-01-01\b/i.test(`${map.id || ''} ${map.name || ''}`)) return str.slice(0, 4);
        if (/^\d{4}-\d{2}(-\d{2})?$/.test(str)) {
            return `<span class="date-mono">${formatDisplayDate(str)}</span>`;
        }
        return str;
    }

    /** @param {unknown} dateStr @this {UIControllerThis} */
    getYear(dateStr) {
        if (!dateStr) return null;
        const str = String(dateStr);
        const match = str.match(/^(\d{4})/);
        return match ? match[1] : null;
    }

    // ============================================
    // Map Cards and Feature Info
    // ============================================

    /** @param {MapRecord} map @param {MapListOptions} [options] @this {UIControllerThis} */
    createMapCard(map, options = {}) {
        const card = document.createElement('div');
        const isLoaded = this.isMapLoadedState(map.id, options);
        const isVisible = options.visibleIds?.includes(map.id);
        card.className = `map-card${isLoaded ? ' map-card--active' : ''}`;
        card.dataset['mapId'] = map.id;

        const color = map.style?.color || MAP_COLOURS.layer;
        const providers = (map.provider || []).join(', ');
        const dateStr = this.formatMapDate(map.date, map);
        // Note field if present
        const noteHtml = map.note ? `<div class="map-card__note">${this.escapeHtml(map.note)}</div>` : '';

        card.innerHTML = `
            ${this.renderThumbnailZone(this.getThumbnailId(map), 'map-card__thumbnail', '40px')}
            <div class="map-card__color" style="background-color: ${color}"></div>
            <div class="map-card__info">
                <a href="#" class="map-card__name map-card__name-link" data-detail-map-id="${map.id}">${this.escapeHtml(map.name)}</a>
                <div class="map-card__meta">${this.escapeHtml(providers)}${dateStr ? ` · <em>${dateStr}</em>` : ''}</div>
                ${noteHtml}
            </div>
            ${this.renderMapActionStrip(map, {
                isLoaded,
                isVisible,
                buttonSize: 'sm',
                wrapperClass: 'map-card__actions'
            })}
        `;

        this.bindMapActionStrip(card, map, { activeClassTarget: card, variantsHost: card });

        // Row click toggles map
        card.addEventListener('click', () => {
            if (this.onMapToggle) this.onMapToggle(map.id);
        });

        return card;
    }

    /** @param {string} mapId @param {HTMLElement | null | undefined} buttonEl @this {UIControllerThis} */
    copyMapUrl(mapId, buttonEl) {
        const url = new URL(window.location.href);
        const params = new URLSearchParams(url.hash.replace(/^#/, ''));
        const layerIds = (params.get('layers') || '')
            .split(',')
            .map((id) => id.trim())
            .filter(Boolean);

        if (!layerIds.includes(mapId)) layerIds.push(mapId);

        params.set('layers', layerIds.join(','));
        url.hash = params.toString();

        navigator.clipboard.writeText(url.toString()).then(() => {
            // Show feedback
            const originalTitle = buttonEl?.getAttribute('title');
            if (buttonEl) {
                buttonEl.setAttribute('title', 'Copied!');
                setTimeout(() => {
                    buttonEl.setAttribute('title', originalTitle || 'Copy shareable URL');
                }, 1500);
            }
            this.announce('URL copied to clipboard');
        }).catch(err => {
            console.error('[UIController] Failed to copy URL:', err);
        });
    }

    /** @param {MapRecord} map @param {HtmlElementRoot} cardEl @this {UIControllerThis} */
    toggleVariantsPanel(map, cardEl) {
        const existingPanel = cardEl.querySelector('.variants-panel');
        if (existingPanel) {
            existingPanel.remove();
            cardEl.querySelector('.variants-btn')?.classList.remove('variants-btn--active');
            return;
        }

        if (!map.variants || map.variants.length === 0) return;

        const panel = document.createElement('div');
        panel.className = 'variants-panel';
        panel.innerHTML = `
            ${map.variants.map(v => `
                <div class="variants-panel__item" data-variant-id="${v.id}">
                    <div class="variant-info">
                        <span class="variant-label">${this.escapeHtml(v.label || v.id)}</span>
                        ${v.description ? `<span class="variant-desc">${this.escapeHtml(v.description)}</span>` : ''}
                    </div>
                    <div class="variant-actions">
                        <button class="btn--variant-load" data-variant-id="${v.id}" title="Load ${v.label || v.id}">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                                <polyline points="17 8 12 3 7 8"/>
                                <line x1="12" y1="3" x2="12" y2="15"/>
                            </svg>
                            Load
                        </button>
                    </div>
                </div>
            `).join('')
            }
        `;

        /** @type {NodeListOf<ViewButton>} */ (panel.querySelectorAll('.btn--variant-load')).forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const variantId = /** @type {string} */ (btn.dataset['variantId']);
                if (this.onMapLoad) this.onMapLoad(variantId);
                btn.textContent = 'Loading...';
                btn.disabled = true;
            });
        });

        cardEl.appendChild(panel);
        cardEl.querySelector('.variants-btn')?.classList.add('variants-btn--active');
    }
}
