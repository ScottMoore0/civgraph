/**
 * Election entity pages (candidate, party, constituency, DEA, LGD) in the catalogue pane, and the detail
 * view state they share with Back.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import { formatDisplayDate } from '../../../core/src/date-format.mjs';
import { circaText, genderLabel } from '../../../core/src/format.js';
import { lifeDateNotes, lifeNoteHtml } from '../../../core/src/life-dates.mjs';
import { formatElectionDate, renderElectionConstituencyFeatureLink } from '../election-utils.js';
import { ENTITY_PLACEHOLDER } from '../ui-state-machines.mjs';
import { partyFullName, partyLabelHtml } from '../../../core/src/party-names.mjs';
import { hasNumber, shortElectionLabels, yearRange } from '../entity-detail-data.mjs';
import { portraitView } from '../../../core/src/portrait.mjs';
import { MODE_HINTS } from '../views/mode-hints.mjs';
import { portrait } from '../../../ui/src/templates/components/index.js';
import { PORTRAITS, SITE } from '../../../config/src/config.js';
import { icon as catalogueIcon } from '../catalogue/icons.js';
import { MAP_COLOURS } from '../views/colours.mjs';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller.js').UIControllerFields} UIControllerFields */
/** @typedef {import('../ui-controller-types.d.ts').HtmlRoot} HtmlRoot */
/** @typedef {import('../ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('../ui-controller-types.d.ts').HtmlElementRoot} HtmlElementRoot */
/** @typedef {import('../ui-controller-types.d.ts').DetailViewState} DetailViewState */
/** @typedef {import('../ui-controller-types.d.ts').EntityRow} EntityRow */
/** @typedef {import('../ui-controller-types.d.ts').EntityColumn} EntityColumn */
/** @typedef {import('../ui-controller-types.d.ts').EntityTableSpec} EntityTableSpec */
/** @typedef {import('../ui-controller-types.d.ts').EntityTablePersist} EntityTablePersist */
/** @typedef {import('../ui-controller-types.d.ts').EntityDetail} EntityDetail */
/** @typedef {import('../ui-controller-types.d.ts').EntityPlaceholderInfo} EntityPlaceholderInfo */

export class EntityPageMethods {
    /** The detail view, shown in place of the list, with the pane's controls brought up to date. @this {UIControllerThis} */
    _revealCatalogueDetailView() {
        const detailView = document.getElementById('catalogueDetailView');
        const listView = document.getElementById('catalogueListView');
        const nav = document.getElementById('catalogueNav');
        if (!detailView || !listView || !nav) return null;
        nav.classList.remove('hidden');
        listView.classList.add('hidden');
        detailView.classList.remove('hidden');
        /** @type {UIControllerFields['catalogueView']} */ this.catalogueView = 'detail';
        // What the page before started (a flowed table's resize observer) ends with it (R8).
        this._detailViewAbort?.abort();
        /** @type {UIControllerFields['_detailViewAbort']} */ this._detailViewAbort = new AbortController();
        // A page is a region named by its heading (M9), so a screen reader can find and skip it.
        detailView.setAttribute('role', 'region');
        detailView.setAttribute('aria-labelledby', 'catalogueDetailHeading');
        this.updateCatalogueNavButtons();
        this.updateCatalogueHomeButton();
        return detailView;
    }

    /** @this {UIControllerThis} */
    _catalogueScroller() {
        return this._cataloguePane || /** @type {HtmlRoot} */ (document).querySelector('.pane__content[data-tab-content="catalogue"]');
    }

    /**
     * Where the reader was on the page being left: its scroll and each table's sort, filters,
     * body chip and depth, so Back returns to the same place rather than to the top of a
     * 200-row table with the sort undone (UX review 2026-10-31, M10).
     * @this {UIControllerThis}
     */
    _rememberDetailViewState() {
        const key = this._currentDetailViewKey;
        if (!key) return;
        const detailView = document.getElementById('catalogueDetailView');
        if (!detailView || detailView.classList.contains('hidden')) return;
        const state = this._detailViewStates.get(key) || { tables: {} };
        state.scrollTop = this._catalogueScroller()?.scrollTop || 0;
        this._detailViewStates.set(key, state);
        // Only the last few pages are worth remembering.
        // More than 30 entries: the map has a first key.
        if (this._detailViewStates.size > 30) this._detailViewStates.delete(/** @type {string} */ (this._detailViewStates.keys().next().value));
    }

    /** The state object for a page about to render: the remembered one when returning to it,
     * otherwise a fresh one. Tables keep their state in it as the reader changes them. */
    /** @param {string} key @param {boolean} restore @returns {DetailViewState} @this {UIControllerThis} */
    _detailViewStateFor(key, restore) {
        if (!this._detailViewStates) /** @type {UIControllerFields['_detailViewStates']} */ this._detailViewStates = new Map();
        let state = restore ? this._detailViewStates.get(key) : null;
        if (!state) {
            state = { tables: {}, scrollTop: 0 };
            this._detailViewStates.set(key, state);
        }
        /** @type {UIControllerFields['_currentDetailViewKey']} */ this._currentDetailViewKey = key;
        return state;
    }

    /** After a page renders: its scroll (restored, or the top) and focus on its heading (M9). */
    /** @param {HtmlElementRoot} detailView @param {DetailViewState} viewState @param {{ restoreState?: boolean, focus?: boolean }} [options] @this {UIControllerThis} */
    _settleDetailView(detailView, viewState, options = {}) {
        const pane = this._catalogueScroller();
        pane?.scrollTo({ top: options.restoreState ? (viewState.scrollTop || 0) : 0, behavior: 'auto' });
        if (options.focus !== false) {
            const heading = detailView.querySelector('#catalogueDetailHeading');
            heading?.focus({ preventScroll: true });
        }
        this.updateCatalogueNavButtons();
    }

    /**
     * The page shell for a party, person or constituency before (or instead of) its data (UX
     * review 2026-10-31, H6): its name at once with a skeleton while it loads, then -- if the
     * record cannot be had -- a message saying so with Retry and a way to look in Browse, or,
     * for a name more than one person shares, a choice between them.
     *
     * info: { kind, key, label, typeLabel, state: 'loading'|'error'|'missing'|'choice', choices,
     *         browseUrl, retry }
     */
    /** @param {EntityPlaceholderInfo} [info] @param {{ addToHistory?: boolean }} [options] @this {UIControllerThis} */
    showElectionEntityPlaceholder(info = {}, { addToHistory = true } = {}) {
        if (!info.kind || !info.key) return;
        this._rememberDetailViewState();
        const detailId = this.createElectionEntityDetailId(info.kind, info.key);
        const activeTabId = this._getActivePaneTabId();
        if (addToHistory) {
            const current = this.catalogueHistory[this.catalogueHistoryIndex];
            if (!(current?.type === 'election-entity-detail' && current.detailId === detailId)) {
                this._pushCatalogueTabHistoryIfNeeded(activeTabId);
                this._pushCatalogueHistoryEntry({ type: 'election-entity-detail', detailId });
            }
        }
        if (activeTabId !== 'catalogue') this.showTab('catalogue');
        const detailView = this._revealCatalogueDetailView();
        if (!detailView) return;
        /** @type {UIControllerFields['_currentDetailViewKey']} */ this._currentDetailViewKey = detailId;
        const label = info.label || info.key;
        const state = ENTITY_PLACEHOLDER.check(info.state || 'loading');
        /** @param {unknown} value */
        const esc = (value) => this.escapeHtml(value);
        let body = '';
        if (state === 'loading') {
            body = `<div class="catalogue-detail__skeleton" aria-hidden="true">
                <span class="catalogue-detail__skeleton-line catalogue-detail__skeleton-line--wide"></span>
                <span class="catalogue-detail__skeleton-grid"><span></span><span></span><span></span><span></span></span>
                <span class="catalogue-detail__skeleton-line"></span>
                <span class="catalogue-detail__skeleton-line"></span>
                <span class="catalogue-detail__skeleton-line catalogue-detail__skeleton-line--short"></span>
            </div>
            <p class="catalogue-detail__status" role="status">Loading ${esc(label)}…</p>`;
        } else if (state === 'choice') {
            body = `<p class="catalogue-detail__status" role="status">More than one person called ${esc(label)} stood. Which one?</p>
                <ul class="catalogue-detail__choices">${(info.choices || []).map((choice) => `<li>
                    <a href="#" class="catalogue-detail__entity-link catalogue-detail__entity-link--text" data-election-entity-detail-kind="candidate" data-election-entity-detail-key="${esc(choice.key)}">${esc(choice.name)}</a>
                    ${choice.subtitle ? `<span class="catalogue-detail__muted">${esc(choice.subtitle)}</span>` : ''}
                </li>`).join('')}</ul>`;
        } else {
            const message = state === 'missing'
                ? `No record of ${esc(label)} was found.`
                : `${esc(label)} could not be loaded. Check the connection and try again.`;
            body = `<p class="catalogue-detail__status catalogue-detail__status--error" role="alert">${message}</p>
                <div class="catalogue-detail__page-actions">
                    ${typeof info.retry === 'function' ? '<button type="button" class="btn btn--sm catalogue-detail__retry">Retry</button>' : ''}
                    ${info.browseUrl ? `<a class="catalogue-detail__browse-link" href="${esc(info.browseUrl)}">Search for it in Browse</a>` : ''}
                </div>`;
        }
        detailView.setAttribute('aria-busy', state === 'loading' ? 'true' : 'false');
        detailView.innerHTML = `
            <div class="catalogue-detail__card">
                <div class="catalogue-detail__color" style="background-color: #888"></div>
                <h2 class="catalogue-detail__name" id="catalogueDetailHeading" tabindex="-1">${esc(label)}</h2>
                <div class="catalogue-detail__date">${esc(info.typeLabel || '')}</div>
            </div>
            ${body}`;
        // The Retry button is drawn only when info.retry is a function.
        detailView.querySelector('.catalogue-detail__retry')?.addEventListener('click', () => /** @type {() => void} */ (info.retry)());
        this._bindEntityDetailClicks(detailView);
        if (state !== 'loading') {
            /** @type {HTMLElement | null} */ (detailView.querySelector('#catalogueDetailHeading'))?.focus({ preventScroll: true });
        } else {
            this._catalogueScroller()?.scrollTo({ top: 0, behavior: 'auto' });
        }
        this.updateCatalogueNavButtons();
    }

    /** One click handler for every link on a detail page: elections, constituencies, parties and
     * people. Installed once per render, replacing the previous page's. */
    /** @param {HtmlElementRoot & { _entityDetailClickHandler?: (event: MouseEvent) => Promise<void> }} detailView @this {UIControllerThis} */
    _bindEntityDetailClicks(detailView) {
        if (detailView._entityDetailClickHandler) {
            detailView.removeEventListener('click', detailView._entityDetailClickHandler);
        }
        detailView._entityDetailClickHandler = async (event) => {
            const electionLink = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('[data-election-body][data-election-date]'));
            if (electionLink) {
                event.preventDefault();
                this.onElectionEntityElectionOpen?.({
                    key: electionLink.dataset['electionKey'] || '',
                    body: /** @type {string} */ (electionLink.dataset['electionBody']),
                    date: /** @type {string} */ (electionLink.dataset['electionDate']),
                    constituency: electionLink.dataset['electionConstituency'] || null
                });
                return;
            }
            const constituencyLink = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('[data-election-constituency-feature="1"]'));
            if (constituencyLink) {
                event.preventDefault();
                await this.onOpenElectionConstituencyFeature?.({
                    body: /** @type {string} */ (constituencyLink.dataset['electionConstituencyBody']),
                    date: /** @type {string} */ (constituencyLink.dataset['electionConstituencyDate']),
                    constituency: /** @type {string} */ (constituencyLink.dataset['electionConstituencyName']),
                    level: constituencyLink.dataset['electionConstituencyLevel'] || 'dea'
                });
                return;
            }
            const entityLink = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('[data-election-entity-detail-kind][data-election-entity-detail-key]'));
            if (!entityLink) return;
            event.preventDefault();
            if (typeof this.onOpenElectionEntityDetail === 'function') {
                await this.onOpenElectionEntityDetail(
                    /** @type {string} */ (entityLink.dataset['electionEntityDetailKind']),
                    /** @type {string} */ (entityLink.dataset['electionEntityDetailKey']),
                    entityLink.dataset['entityLabel'] || /** @type {string} */ (entityLink.textContent).replace(/\s+/g, ' ').trim()
                );
                return;
            }
            const nextDetailId = this.createElectionEntityDetailId(
                /** @type {string} */ (entityLink.dataset['electionEntityDetailKind']),
                /** @type {string} */ (entityLink.dataset['electionEntityDetailKey'])
            );
            this.showElectionEntityDetailInCatalogue(nextDetailId, true);
        };
        detailView.addEventListener('click', detailView._entityDetailClickHandler);
    }

    /** Link and cell renderers shared by the person, party, constituency and feature pages. @this {UIControllerThis} */
    _entityRenderers() {
        /** @param {unknown} value */
        const esc = (value) => this.escapeHtml(value);
        const { dash } = this._entityFormatters();
        /** @param {EntityRow} row @param {unknown} label @param {boolean} [includeConstituency] */
        const renderElectionLink = (row, label, includeConstituency = false) => `<a href="#"
                class="catalogue-detail__entity-link catalogue-detail__entity-link--text"
                data-election-key="${esc(row.electionKey || '')}"
                data-election-body="${esc(row.electionBodyForOpen || row.body || '')}"
                data-election-date="${esc(row.date || '')}"
                ${includeConstituency && row.constituency ? `data-election-constituency="${esc(row.constituency)}"` : ''}>${esc(label)}</a>`;
        /** @param {string} kind @param {unknown} key @param {unknown} label */
        const renderEntityLink = (kind, key, label) => (key
            ? `<a href="#" class="catalogue-detail__entity-link catalogue-detail__entity-link--text" data-election-entity-detail-kind="${esc(kind)}" data-election-entity-detail-key="${esc(key)}">${esc(label)}</a>`
            : esc(label || dash));
        // A party's name, linked to its page: `opens` where the row names the party's record, else
        // the wording; `date` the election's, for a wording that was one party's until a date.
        /** @param {string | null | undefined} key @param {string | null | undefined} [opens] @param {string} [date] */
        const renderPartyLink = (key, opens, date) => (key
            ? `<a href="#" class="catalogue-detail__entity-link catalogue-detail__entity-link--text" data-election-entity-detail-kind="party" data-election-entity-detail-key="${esc(opens || key)}">${partyLabelHtml(key, esc, date)}</a>`
            : dash);
        /** @param {EntityRow} row */
        const renderLeadingParty = (row) => {
            if (!row?.winnerParty) return dash;
            const colour = esc(row.winnerColour || MAP_COLOURS.noResult);
            return `<span class="catalogue-detail__leading-party"><span class="catalogue-detail__leading-party-tab" style="background:${colour}"></span>${renderPartyLink(row.winnerParty, row.winnerPartyId, row.date)}</span>`;
        };
        /** @param {EntityRow} row */
        const renderDeaList = (row) => {
            const deas = row?.districtElectoralAreas || [];
            if (!deas.length) return dash;
            const links = deas.map((dea) => renderEntityLink('dea', dea, dea)).join(', ');
            return `<details class="catalogue-detail__inline-list">
                    <summary class="catalogue-detail__inline-list-toggle">Show DEAs (${deas.length})</summary>
                    <div class="catalogue-detail__inline-list-body">${links}</div>
                </details>`;
        };
        /** @param {EntityRow} row */
        const renderElectedNames = (row) => {
            const names = row?.electedNames || [];
            if (!names.length) return dash;
            return names.map((person) => (hasNumber(person.personId)
                ? renderEntityLink('candidate', String(person.personId), person.name)
                : renderEntityLink('candidate', `${person.name}|${person.party || ''}|${row.date || ''}`, person.name))).join(', ');
        };
        return { esc, renderElectionLink, renderEntityLink, renderPartyLink, renderLeadingParty, renderDeaList, renderElectedNames };
    }

    /**
     * The history table of a constituency, DEA or council (on its own page, and on a map
     * feature's page). The leading party is the one with the most votes, summed over its
     * candidates (H3); "Valid poll" is the contest's, not a candidate's (M5).
     */
    /** @param {string} kind @returns {EntityColumn[]} @this {UIControllerThis} */
    _areaHistoryColumns(kind) {
        const { fmt, pct } = this._entityFormatters();
        const r = this._entityRenderers();
        /** @type {EntityColumn} */
        const date = { key: 'date', label: 'Date', kind: 'date', getValue: (row) => row.date, render: (row) => r.esc(formatElectionDate(row.date || '')) };
        /** @type {EntityColumn} */
        const election = { key: 'electionDisplayName', label: 'Election', kind: 'text', getValue: (row) => row.electionDisplayName, render: (row) => r.renderElectionLink(row, row.electionDisplayName, kind !== 'lgd') };
        /** @type {EntityColumn} */
        // The short heading stays; its hover says what it is based on, as the map's Leading party mode does (owner, 13 Dec 2026).
        const leading = { key: 'winnerParty', label: 'Leading', fullLabel: 'Leading party (votes)', hint: MODE_HINTS['leadingParty'] || '', kind: 'text', getValue: (row) => row.winnerParty, render: (row) => r.renderLeadingParty(row) };
        /** @type {EntityColumn} */
        const votes = { key: 'winnerVotes', label: 'Votes', fullLabel: 'Leading party votes', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['winnerVotes'], render: (row) => fmt(row['winnerVotes']) };
        /** @type {EntityColumn} */
        const share = { key: 'winnerPct', label: '%', fullLabel: 'Leading party share (%)', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['winnerPct'], render: (row) => pct(row['winnerPct']) };
        /** @type {EntityColumn} */
        const valid = { key: 'validVotes', label: 'Poll', fullLabel: 'Valid poll', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['validVotes'], render: (row) => fmt(row['validVotes']) };
        /** @type {EntityColumn} */
        const seats = { key: 'seats', label: 'Seats', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['seats'], render: (row) => fmt(row['seats']) };
        /** @type {EntityColumn} */
        const elected = { key: 'electedNames', label: 'Elected', kind: 'text', optional: true, getValue: (row) => (row.electedNames || []).map((person) => person.name).join(', ') || null, render: (row) => r.renderElectedNames(row) };
        if (kind === 'lgd') {
            return [
                date, election,
                { key: 'deaCount', label: 'DEAs', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['deaCount'], render: (row) => fmt(row['deaCount']) },
                { key: 'districtElectoralAreas', label: 'District Electoral Areas', kind: 'text', optional: true, getValue: (row) => (row.districtElectoralAreas || []).join(', ') || null, render: (row) => r.renderDeaList(row) },
                leading, votes, share, valid, seats
            ];
        }
        /** @type {EntityColumn[]} */
        const columns = [date, election];
        if (kind === 'dea') {
            columns.push({ key: 'localGovernmentDistrict', label: 'Council', kind: 'text', optional: true, getValue: (row) => row.localGovernmentDistrict || null, render: (row) => r.renderEntityLink('lgd', row.localGovernmentDistrict, row.localGovernmentDistrict) });
        }
        columns.push(leading, votes, share, elected, valid, seats);
        return columns;
    }

    /** One table section of an entity page: its heading, any notes, and the host its table mounts in. */
    /** @param {string} title @param {string} tableId @param {string} [html] @param {string} [attrs] @this {UIControllerThis} */
    _entityTableSection(title, tableId, html = '', attrs = '') {
        return `<section class="catalogue-detail__section" aria-labelledby="${tableId}-h"${attrs}>
                <h3 class="catalogue-detail__section-title" id="${tableId}-h">${title}</h3>
                ${html || ''}<div data-entity-table-host="${tableId}"></div>
            </section>`;
    }

    /**
     * A party page's candidate list: { html, table }. While it loads (entry.candidatesLoading, 11 Nov
     * 2026: the page no longer waits for it) the section says so and is busy, and
     * refreshElectionEntityPartyCandidates() puts the list in its place.
     */
    /** @param {EntityDetail} entry @returns {{ html: string, table: EntityTableSpec | null }} @this {UIControllerThis} */
    _partyCandidatesSection(entry) {
        const { dash, fmt } = this._entityFormatters();
        const r = this._entityRenderers();
        const esc = r.esc;
        /** @param {string} title @param {string} tableId @param {string} [html] @param {string} [attrs] */
        const tableSection = (title, tableId, html, attrs) => this._entityTableSection(title, tableId, html, attrs);
        if (entry.candidatesLoading) {
            return {
                html: tableSection('Candidates', 'catalogue-party-candidates-table', '<p class="catalogue-detail__note" role="status">Loading the candidates…</p>', ' data-party-candidates-loading="1" aria-busy="true"'),
                table: null
            };
        }
        const candidates = (entry.candidateSummaries || []).map((row, idx) => ({ ...row, candidateRank: idx + 1 }));
        /** @type {EntityColumn[]} */
        const candidateColumns = [
            { key: 'candidateRank', label: '#', kind: 'ordinal', align: 'num', getValue: (row) => row['candidateRank'], render: (row) => fmt(row['candidateRank']) },
            { key: 'name', label: 'Candidate', kind: 'text', getValue: (row) => row.name, render: (row) => r.renderEntityLink('candidate', row.personId, row.name) },
            { key: 'timesStood', label: 'Contests', kind: 'numeric', align: 'num', getValue: (row) => row['timesStood'], render: (row) => fmt(row['timesStood']) },
            { key: 'timesElected', label: 'Won', kind: 'numeric', align: 'num', getValue: (row) => row['timesElected'], render: (row) => fmt(row['timesElected']) },
            { key: 'totalFirstPrefs', label: 'Votes (1st pref.)', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['totalFirstPrefs'], render: (row) => fmt(row['totalFirstPrefs']) },
            { key: 'years', label: 'Years', kind: 'year', getValue: (row) => yearRange(row.firstYear, row.lastYear) || null, render: (row) => esc(yearRange(row.firstYear, row.lastYear) || dash) },
            { key: 'byGroup', label: 'Won / stood by body', kind: 'text', getValue: (row) => (row.byGroup || []).map((g) => `${g.group} ${g.won}/${g.stood}`).join(' · ') || null, render: (row) => esc((row.byGroup || []).map((g) => `${g.group} ${g.won}/${g.stood}`).join(' · ') || dash) },
            {
                key: 'constituencies',
                label: 'Stood in',
                kind: 'text',
                optional: true,
                getValue: (row) => (row.constituencyGroups || []).map((g) => g.label).join(', ') || null,
                render: (row) => esc((row.constituencyGroups || []).map((g) => `${g.label} ${g.years}`).join(' · ') || dash)
            }
        ];
        const capNote = entry.candidatesCapped
            ? `<p class="catalogue-detail__note">The first ${fmt(candidates.length)} people found; the party has more. ${entry.browseUrl ? `<a href="${esc(entry.browseUrl)}">The full record is in Browse</a>.` : ''}</p>`
            : '';
        const leftOut = entry.listEntriesLeftOut === 1
            ? `${fmt(entry.listEntriesLeftOut)} party-list entry (such as the 1996 Forum's regional lists) is not a person and is left out.`
            : `${fmt(entry.listEntriesLeftOut)} party-list entries (such as the 1996 Forum's regional lists) are not a person and are left out.`;
        const listNote = entry.listEntriesLeftOut ? `<p class="catalogue-detail__note">${leftOut}</p>` : '';
        const html = tableSection(entry.candidatesCapped ? `Candidates (first ${fmt(candidates.length)})` : `Candidates (${fmt(candidates.length)})`, 'catalogue-party-candidates-table', capNote + listNote);
        return { html, table: { tableId: 'catalogue-party-candidates-table', columns: candidateColumns, rows: candidates, caption: `${entry.name}: candidates`, pageSize: 50, cards: true } };
    }

    /**
     * Put a party page's candidate list in place of its loading note once the list has arrived,
     * if that page is still the one shown. The rest of the page, its scroll and its other tables'
     * state are left as they are. Returns whether it did.
     */
    /** @param {EntityDetail | null | undefined} entry @this {UIControllerThis} */
    refreshElectionEntityPartyCandidates(entry) {
        const detailView = document.getElementById('catalogueDetailView');
        if (!entry || entry.candidatesLoading || !detailView || this.catalogueView !== 'detail') return false;
        if (!this._currentDetailViewKey || this._electionEntityDetailCache?.get(this._currentDetailViewKey) !== entry) return false;
        const section = detailView.querySelector('[data-party-candidates-loading]');
        if (!section) return false;
        const part = this._partyCandidatesSection(entry);
        const holder = document.createElement('div');
        holder.innerHTML = part.html.trim();
        const fresh = holder.firstElementChild;
        if (!fresh) return false;
        section.replaceWith(fresh);
        if (part.table) {
            const host = /** @type {ViewElement | null} */ (fresh.querySelector(`[data-entity-table-host="${part.table.tableId}"]`));
            const viewState = this._detailViewStates?.get(this._currentDetailViewKey);
            /** @type {EntityTablePersist} */
            let persist = {};
            if (viewState) {
                if (!viewState.tables[part.table.tableId]) viewState.tables[part.table.tableId] = {};
                persist = /** @type {import("../ui-controller-types.js").EntityTablePersist} */ (viewState.tables[part.table.tableId]);
            }
            if (host) this._mountEntityTable(host, { ...part.table, persist });
        }
        return true;
    }

    /** @param {string | Partial<EntityDetail>} detailOrId @param {boolean} [addToHistory] @param {{ restoreState?: boolean, focus?: boolean }} [options] @this {UIControllerThis} */
    showElectionEntityDetailInCatalogue(detailOrId, addToHistory = true, options = {}) {
        const detailId = typeof detailOrId === 'string'
            ? detailOrId
            : this.cacheElectionEntityDetailEntry(detailOrId);
        // A null id (an entity with no kind or key) finds nothing, as the test below expects.
        const entry = this._electionEntityDetailCache?.get(/** @type {string} */ (detailId));
        if (!entry || !detailId) return;
        const activeTabId = this._getActivePaneTabId();

        if (addToHistory) {
            const current = this.catalogueHistory[this.catalogueHistoryIndex];
            if (current?.type === 'election-entity-detail' && current.detailId === detailId) {
                this.updateCatalogueNavButtons();
                this.updateCatalogueHomeButton();
                return;
            }
            this._pushCatalogueTabHistoryIfNeeded(activeTabId);
            this._pushCatalogueHistoryEntry({ type: 'election-entity-detail', detailId });
        }

        if (activeTabId !== 'catalogue') {
            this.showTab('catalogue');
        }
        if (this._currentDetailViewKey !== detailId) this._rememberDetailViewState();
        const detailView = this._revealCatalogueDetailView();
        if (!detailView) return;
        const viewState = this._detailViewStateFor(detailId, Boolean(options.restoreState));

        const { dash, fmt, pct, ord } = this._entityFormatters();
        const r = this._entityRenderers();
        const esc = r.esc;
        const isCandidate = entry.kind === 'candidate';
        const isParty = entry.kind === 'party';
        const isArea = entry.kind === 'constituency' || entry.kind === 'dea' || entry.kind === 'lgd';
        const appearanceOf = (/** @type {string} */ party) => (entry.appearances || []).filter((row) => row.party === party).at(-1);
        const years = yearRange(entry.firstYear ?? entry.metrics?.firstYear, entry.lastYear ?? entry.metrics?.lastYear);

        // ---------------------------------------------------------------- heading
        // As a map's Details page heads it (owner, 28 Nov 2026): the colour, the name, party and
        // years, life dates, and the headline figures on one line beneath, not four big cards.
        // A person's latest party is a link to its page (the summary's Party row went: it said
        // the same, follow-up of 28 Nov 2026), unless they stood for several.
        const subtitleParts = isCandidate
            ? [entry.latestParty
                ? `<a href="#" class="catalogue-detail__entity-link catalogue-detail__entity-link--text" data-election-entity-detail-kind="party" data-election-entity-detail-key="${esc(entry.latestPartyKey || entry.latestParty)}">${esc(partyFullName(entry.latestParty, appearanceOf(entry.latestParty)?.date))}</a>`
                : 'Independent', esc(years)]
            : (isParty
                ? [entry.shortName && entry.shortName !== entry.name ? entry.shortName : '', 'Political party', years]
                : [entry.subtitle || '', years]).map((part) => esc(part));
        // A person's portrait and its credit, floated beside the heading (owner-approved 28 Nov 2026).
        const portraitShown = isCandidate
            ? portraitView(entry.portrait, entry.name, { dataOrigin: SITE.dataOrigin, prefix: PORTRAITS.prefix, width: PORTRAITS.widths.page })
            : null;
        const portraitHtml = portraitShown ? String(portrait(portraitShown, { className: 'catalogue-detail__portrait' })) : '';
        const lifeDates = isCandidate && (entry.born || entry.died)
            ? `<div class="catalogue-detail__life">${entry.born ? `Born ${esc(circaText(formatDisplayDate(entry.born), entry.bornApprox, entry.bornApproxTo))}` : ''}${entry.born && entry.died ? ' · ' : ''}${entry.died ? `Died ${esc(circaText(formatDisplayDate(entry.died), entry.diedApprox, entry.diedApproxTo))}` : ''}</div>`
            : '';

        // ---------------------------------------------------------------- headline figures
        // Only figures the record has; one with nothing to say is left out.
        /** @type {Array<{ label: string, value: unknown, subtext: string }>} */
        const metrics = [];
        /** @param {string} label @param {unknown} value @param {string} [subtext] */
        const card = (label, value, subtext = '') => {
            if (value === null || value === undefined || value === '' || value === dash) return;
            metrics.push({ label, value, subtext });
        };
        if (isCandidate) {
            card('Contests', fmt(entry.stoodCount));
            card('Won', fmt(entry.electedCount));
            card('Votes (1st pref.)', entry.firstPrefs === null ? null : fmt(entry.firstPrefs));
            card('Constituencies', fmt((entry.constituencyGroups || []).length));
        } else if (isParty) {
            for (const headline of entry.headlineCards || []) card(headline.label, headline.value, headline.subtext);
            card('Linked elections', fmt(entry.relatedElectionCount));
            card('Years', years || null);
        } else if (isArea) {
            const m = entry.metrics || {};
            card('Elections', fmt(m.elections), m.byElections ? `incl. ${m.byElections} bye-election${m.byElections === 1 ? '' : 's'}` : '');
            card('Contested', years || null);
            if (entry.kind === 'lgd') card('DEAs', fmt(m.deas), 'at the latest election');
            if (entry.kind === 'dea') card('Councils', fmt(m.districts));
            card('Latest leading party', m.latestLeadingParty || null, m.latestDate ? formatElectionDate(m.latestDate) : '');
        }
        const figuresHtml = metrics.length ? `<dl class="catalogue-detail__figures">${metrics.map((m) => `
            <div class="catalogue-detail__figure"><dt>${esc(m.label)}</dt><dd>${esc(m.value)}${m.subtext ? ` <span class="catalogue-detail__muted">(${esc(m.subtext)})</span>` : ''}</dd></div>`).join('')}</dl>` : '';

        // ---------------------------------------------------------------- summary list
        /** @param {string} label @param {string} valueHtml */
        const fact = (label, valueHtml) => (valueHtml ? `<dt>${esc(label)}</dt><dd>${valueHtml}</dd>` : '');
        let summaryHtml = '';
        // A person's summary sits in the heading's card, under the figures (follow-up of 28 Nov
        // 2026: on a phone it came after every card).
        let cardFactsHtml = '';
        let footerHtml = '';
        if (isCandidate) {
            // Each constituency once, with its years (M3); the record's ids in the footer.
            const constituencies = (entry.constituencyGroups || []).map((group) => {
                const level = group.latest?.electionType === 'Local' ? 'dea' : 'constituency';
                const link = group.name === 'Northern Ireland' || !group.latest?.body
                    ? esc(group.label)
                    : `<a href="#" class="catalogue-detail__entity-link catalogue-detail__entity-link--text" data-election-entity-detail-kind="${level}" data-election-entity-detail-key="${esc(group.name)}">${esc(group.label)}</a>`;
                const text = `${link} <span class="catalogue-detail__muted">${esc(group.years)}</span>`;
                return `<li>${group.elected ? `<strong>${text}</strong>` : text}</li>`;
            }).join('');
            const parties = (entry.parties || []).map((party) => r.renderPartyLink(party, appearanceOf(party)?.partySlug, appearanceOf(party)?.date)).join(', ');
            const profiles = (entry.officialProfiles || []).map((profile) => `<li><a href="${esc(profile.url)}" target="_blank" rel="noopener noreferrer">${esc(profile.source || profile.label || profile.url)}</a></li>`).join('');
            cardFactsHtml = `<dl class="catalogue-detail__facts catalogue-detail__facts--card">
                ${(entry.parties?.length ?? 0) > 1 || !entry.latestParty ? fact((entry.parties?.length ?? 0) > 1 ? 'Parties' : 'Party', parties) : ''}
                ${fact('Constituencies', constituencies ? `<ul class="catalogue-detail__inline-items" aria-label="Constituencies, those won in bold">${constituencies}</ul>` : '')}
                ${fact('Gender', esc(genderLabel(entry.gender)))}
                ${fact('Official records', profiles ? `<ul class="catalogue-detail__inline-items catalogue-detail__inline-items--links">${profiles}</ul>` : '')}
            </dl>`;
            footerHtml = `<footer class="catalogue-detail__footer">
                ${lifeDateNotes(entry).map((note) => `<p class="catalogue-detail__note" data-life-source>${lifeNoteHtml(note)}</p>`).join('')}
                ${entry.gender && entry.genderSource ? `<p class="catalogue-detail__note">Gender: ${esc(entry.genderSource)}.</p>` : ''}
                <details class="catalogue-detail__technical">
                    <summary>Technical details</summary>
                    <dl class="catalogue-detail__facts catalogue-detail__facts--small">
                        ${fact('Person ID', esc(entry.personId || dash))}
                        ${fact('Record', `<span class="catalogue-detail__meta-value--mono">${esc(entry.slug || entry.key || '')}</span>`)}
                    </dl>
                </details>
            </footer>`;
        } else if (!isParty && entry.metrics?.latestElected?.length) {
            const latestRow = { electedNames: entry.metrics.latestElected };
            const electedAt = entry.metrics.latestElection ? `Elected at the ${entry.metrics.latestElection}` : 'Elected at the latest election';
            summaryHtml = `<dl class="catalogue-detail__facts">${fact(electedAt, r.renderElectedNames(latestRow))}</dl>`;
        } else if (isParty && (entry.knownAliases || []).length) {
            const names = [...new Set([...(entry.observedNames || []), ...(entry.knownAliases || [])])].filter((name) => name !== entry.name && name !== entry.shortName);
            if (names.length) {
                footerHtml = `<footer class="catalogue-detail__footer">
                    <details class="catalogue-detail__technical">
                        <summary>Also written as (${names.length})</summary>
                        <p class="catalogue-detail__note">${names.map(esc).join(' · ')}</p>
                    </details>
                </footer>`;
            }
        }

        // ---------------------------------------------------------------- tables
        /** @param {EntityRow} row */
        const byElectionRow = (row) => (row.isByElection ? 'catalogue-detail__entity-row--by-election' : '');
        /** @type {EntityTableSpec[]} */
        const tables = [];
        /** @param {string} title @param {string} tableId @param {string} [html] */
        const tableSection = (title, tableId, html) => this._entityTableSection(title, tableId, html);
        /**
         * Votes and share, each a column of its own that sorts and filters (owner, 28 Nov 2026:
         * "Shouldn't votes and % be two separate columns?").
         * @param {string} key @returns {EntityColumn}
         */
        const votesColumn = (key) => ({ key, label: 'Votes', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row[key], render: (row) => fmt(row[key]) });
        /** @param {string} key @returns {EntityColumn} */
        const shareColumn = (key) => ({ key, label: '%', fullLabel: 'Share (%)', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row[key], render: (row) => pct(row[key]) });
        /**
         * The Election column with shorter names (owner, 28 Nov 2026): the Date column has the
         * year and the Constituency column the place, so "1983 UK general election in Northern
         * Ireland" is "UK general election"; the full name is the link's title, and a name two
         * elections of one day would share stays whole (shortElectionLabels).
         * @param {EntityRow[]} rows @param {boolean} includeConstituency @returns {EntityColumn}
         */
        const shortElectionColumn = (rows, includeConstituency) => {
            const electionLabel = shortElectionLabels(rows);
            return {
                key: 'electionDisplayName',
                label: 'Election',
                kind: 'text',
                getValue: (row) => row.electionDisplayName,
                filterValue: (row) => electionLabel(row),
                render: (row) => {
                    const label = electionLabel(row);
                    const link = r.renderElectionLink(row, label, includeConstituency);
                    return label === row.electionDisplayName ? link : link.replace('<a href="#"', `<a href="#" title="${esc(row.electionDisplayName)}"`);
                }
            };
        };
        let sectionsHtml = '';
        if (isParty) {
            const history = entry.historyRows || [];
            /** @param {EntityRow} row */
            const changeTitle = (row) => (row.comparedWith ? `Change since ${row.comparedWith}` : '');
            /** @param {string} key @param {string} label @param {number} [precision] @param {string} [suffix] @returns {EntityColumn} */
            const delta = (key, label, precision = 0, suffix = '') => ({
                key, label, kind: 'numeric', align: 'num', optional: true, delta: true,
                getValue: (row) => row[key],
                render: (row) => `<span title="${esc(changeTitle(row))}">${this._formatEntityDelta(row[key], precision, suffix)}</span>`
            });
            /** @type {EntityColumn[]} */
            const partyHistoryColumns = [
                { key: 'date', label: 'Date', kind: 'date', getValue: (row) => row.date, render: (row) => esc(formatElectionDate(row.date || '')) },
                shortElectionColumn(history, false),
                { key: 'electionType', label: 'Type', kind: 'text', getValue: (row) => row.electionType || null, render: (row) => esc(row.electionType || dash) },
                { key: 'rank', label: 'Rank', kind: 'ordinal', align: 'num', optional: true, getValue: (row) => row['rank'], render: (row) => ord(row['rank']) },
                { key: 'stood', label: 'Stood', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['stood'], render: (row) => fmt(row['stood']) },
                delta('stoodDelta', '± stood'),
                { key: 'elected', label: 'Seats', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['elected'], render: (row) => fmt(row['elected']) },
                delta('electedDelta', '± seats'),
                { key: 'totalSeats', label: 'Of', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['totalSeats'], render: (row) => fmt(row['totalSeats']) },
                { key: 'seatPct', label: '% seats', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['seatPct'], render: (row) => pct(row['seatPct']) },
                { key: 'constituenciesContested', label: 'Constituencies', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['constituenciesContested'], render: (row) => fmt(row['constituenciesContested']) },
                votesColumn('firstPrefs'),
                shareColumn('validVotePct'),
                delta('firstPrefsDelta', '± votes'),
                delta('validVotePctDelta', '± share', 1, '%')
            ];
            sectionsHtml += tableSection(`Election history (${history.length})`, 'catalogue-party-history-table');
            tables.push({ tableId: 'catalogue-party-history-table', columns: partyHistoryColumns, rows: history, caption: `${entry.name}: elections contested`, rowClassNameFn: byElectionRow, groupBy: (row) => row.bodyGroup, pageSize: 60, cards: true });

            const candidatesPart = this._partyCandidatesSection(entry);
            sectionsHtml += candidatesPart.html;
            if (candidatesPart.table) tables.push(candidatesPart.table);
        } else if (isCandidate) {
            const appearances = entry.appearances || [];
            /**
             * The result. Which contest and which win this was ("7th contest (4th Westminster),
             * 6th win (3rd Westminster)") is the result's title and is read to a screen reader:
             * these were the Contest and Win columns, numbered in date order, so the Date sort
             * orders them too (follow-up of 28 Nov 2026: the table fits a 564px pane).
             * @param {EntityRow} row
             */
            const resultHtml = (row) => {
                const type = row.electionType || '';
                /** @param {unknown} overall @param {unknown} inBody @param {string} noun */
                const nth = (overall, inBody, noun) => (overall ? `${ord(overall)} ${noun}${inBody ? ` (${ord(inBody)}${type ? ` ${type}` : ''})` : ''}` : '');
                const detail = [nth(row['overallStandingNumber'], row['bodyStandingNumber'], 'contest'), nth(row['overallElectedNumber'], row['bodyElectedNumber'], 'win')].filter(Boolean).join(', ');
                const title = [row.statusSource && row.statusSource !== row.status ? `As the source puts it: ${row.statusSource}.` : '', detail].filter(Boolean).join(' ');
                return `<span${title ? ` title="${esc(title)}"` : ''}>${esc(row.status || dash)}</span>${detail ? `<span class="visually-hidden">: ${esc(detail)}</span>` : ''}`;
            };
            /** @type {EntityColumn[]} */
            const candidateHistoryColumns = [
                { key: 'date', label: 'Date', kind: 'date', getValue: (row) => row.date, render: (row) => esc(formatElectionDate(row.date || '')) },
                shortElectionColumn(appearances, true),
                {
                    key: 'constituency',
                    label: 'Constituency',
                    kind: 'text',
                    getValue: (row) => row.constituency,
                    render: (row) => {
                        const label = row.constituency || dash;
                        if (!row.constituency || !row.body || !row.date || row.constituency === 'Northern Ireland') return esc(label);
                        // Whole, on one line where it fits (a narrow column cut "Longford Westmeath" in two).
                        return renderElectionConstituencyFeatureLink(row.body, row.date, row.constituency, row.constituency, 'election-cell-wrap election-cell-wrap--full', row.electionType === 'Local' ? 'dea' : 'constituency');
                    }
                },
                // The party at that contest, its colour a tab down the cell's edge as in the results
                // pane, its short name with the full one as its title (owner, 28 Nov 2026).
                {
                    key: 'party',
                    label: 'Party',
                    kind: 'text',
                    cellClass: 'election-party-cell',
                    cellStyle: (row) => `--party-colour:${row.partyColour || MAP_COLOURS.swatch}`,
                    getValue: (row) => (row.party ? partyFullName(row.party, row.date) : 'Independent'),
                    render: (row) => (row.party ? r.renderPartyLink(row.party, row.partySlug, row.date) : partyLabelHtml('Independent', esc))
                },
                { key: 'status', label: 'Result', kind: 'text', getValue: (row) => row.status || null, render: resultHtml },
                votesColumn('firstPref'),
                shareColumn('firstPrefPct')
            ];
            sectionsHtml += tableSection(`Election history (${appearances.length})`, 'catalogue-candidate-history-table');
            tables.push({ tableId: 'catalogue-candidate-history-table', columns: candidateHistoryColumns, rows: appearances, caption: `${entry.name}: elections stood in`, rowClassNameFn: byElectionRow, groupBy: (row) => row.bodyGroup, cards: true, flow: true });
        } else {
            const rows = entry.historyRows || [];
            const tableId = `catalogue-${entry.kind}-history-table`;
            sectionsHtml += tableSection(`Election history (${rows.length})`, tableId);
            // The same shorter election names as a person's history.
            const columns = this._areaHistoryColumns(entry.kind).map((column) => (column.key === 'electionDisplayName' ? shortElectionColumn(rows, entry.kind !== 'lgd') : column));
            tables.push({ tableId, columns, rows, caption: `${entry.name}: elections`, rowClassNameFn: byElectionRow, groupBy: (row) => (row.isByElection ? 'Bye-elections' : 'General elections'), cards: true });
        }

        // On a phone the history comes straight after the heading, and the summary list after it
        // (M2): the table is what the page is for.
        const browseLink = entry.browseUrl
            ? `<div class="cn cn-detail-actions catalogue-detail__page-actions" role="group" aria-label="${esc(entry.name || '')}: actions"><div class="cn-actions">
                <a class="cn-btn catalogue-detail__browse-link" href="${esc(entry.browseUrl)}">${catalogueIcon('file-text')}<span>${isCandidate || isParty ? 'Open full record in Browse' : 'Find it in Browse'}</span></a>
            </div></div>`
            : '';
        detailView.setAttribute('aria-busy', 'false');
        detailView.innerHTML = `
            <div class="catalogue-detail__card catalogue-detail__card--entity${portraitHtml ? ' catalogue-detail__card--portrait' : ''}">
                <div class="catalogue-detail__color" style="background-color: ${esc(entry.colour || MAP_COLOURS.swatch)}"></div>
                ${portraitHtml}
                <h2 class="catalogue-detail__name" id="catalogueDetailHeading" tabindex="-1">${esc(isCandidate ? (entry.name || entry.personId) : entry.name)}</h2>
                <div class="catalogue-detail__date">${subtitleParts.filter(Boolean).join(' · ')}</div>
                ${lifeDates}
                ${figuresHtml}
                ${cardFactsHtml}
            </div>
            ${browseLink}
            <div class="catalogue-detail__body catalogue-detail__body--entity">
                ${summaryHtml ? `<div class="catalogue-detail__summary">${summaryHtml}</div>` : ''}
                <div class="catalogue-detail__sections">${sectionsHtml}</div>
            </div>
            ${footerHtml}
        `;

        for (const spec of tables) {
            const host = /** @type {ViewElement | null} */ (detailView.querySelector(`[data-entity-table-host="${spec.tableId}"]`));
            if (!viewState.tables[spec.tableId]) viewState.tables[spec.tableId] = {};
            if (host) this._mountEntityTable(host, { ...spec, persist: /** @type {import("../ui-controller-types.js").EntityTablePersist} */ (viewState.tables[spec.tableId]) });
        }
        this._bindEntityDetailClicks(detailView);
        this._settleDetailView(detailView, viewState, options);
    }
}
