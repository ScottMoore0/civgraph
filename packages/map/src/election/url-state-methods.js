/**
 * The open election in the address and on the timeline (seam E11): the URL state written and
 * restored, the timeline's stops, and the catalogue entries found by key or canonical layer id.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { electionURLState, LOCAL_MODE, offeredModes, OVERLAY_MODE, restoredPanelView } from './panel-model.mjs';
import { findGroupedYear, groupedYearForLayerId, groupedYearOptionsFromParams, inTimelineSeries } from './grouped-years.mjs';
import { withMethods } from './manager-this.mjs';
import { groupsByMember, inGroupTimelineSeries } from '../election-groups.mjs';
import { formatDisplayDate } from '../../../core/src/date-format.mjs';
import { electionLayerId, isElectionLayerId } from './layer-id.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').ElectionEntry} ElectionEntry */

/** The timeline's second line: "General election", or the contest's title without its
 * leading year ("1968 South Antrim by-election" reads "South Antrim by-election").
 * @param {Partial<ElectionEntry>} [entry]
 */
function timelineStopName(entry = {}) {
  if (entry.niLocalGroup) return `${entry['councilCount'] || ''} councils`.trim();
  if (entry.electionGroup) return String(entry.displaySubtitle || '');
  if (entry['kind'] === 'general') return 'General election';
  return String(entry.displayTitle || '').replace(/^\d{4}\s+/, '').trim();
}

export class UrlStateMethods {
  /** @this {ElectionManager} */
  getURLState() {
    if (!this.activeEntry) return null;
    if (this.niLocal?.active && this.activeEntry.niLocalGroup) {
      return {
        layerId: this.getCanonicalLayerId(this.activeEntry),
        body: this.activeEntry.body,
        date: this.activeEntry.date,
        niLocal: this.niLocal.urlState()
      };
    }
    if (this.activeGroup) {
      // A grouped entry's address names the entry, and the member shown with its own view of it.
      const group = this.activeGroup.entry;
      return {
        ...electionURLState(/** @type {Parameters<typeof electionURLState>[0]} */ (this), this.getCanonicalLayerId(group)),
        body: group.body,
        date: group.date,
        member: this.activeEntry.key
      };
    }
    // activeEntry is set (tested above).
    return electionURLState(/** @type {Parameters<typeof electionURLState>[0]} */ (this), this.getCanonicalLayerId(this.activeEntry));
  }

  /**
   * @param {URLSearchParams} params
   * @this {ElectionManager}
   */
  async restoreURLState(params) {
    let body = params.get('electionBody');
    let date = params.get('electionDate');
    const mainElectionParam = params.get('election');
    let mainElectionSelected = null;
    if (mainElectionParam && !body && !date) {
      const parts = mainElectionParam.split(':');
      if (parts.length >= 2) {
        const bodySlug = parts[0];
        date = /** @type {string} */ (parts[1]);
        mainElectionSelected = parts.length > 2 ? parts[2] : null;
        /** @param {unknown} value */
        const slugify = (value) => String(value || '').toLowerCase().trim().replace(/[^\w\s-]/g, '').replace(/[\s]+/g, '-').replace(/-+/g, '-');
        const mainEntry = (this.catalogue?.elections || []).find((entry) => slugify(entry.body) === bodySlug && entry.date === date);
        if (mainEntry) body = mainEntry.body;
      }
    }
    if (!body || !date) {
      const layerIds = (params.get('layers') || '').split(',').map((id) => id.trim()).filter(Boolean);
      const canonicalEntry = layerIds.map((id) => this.findEntryByCanonicalLayerId(id)).find(Boolean);
      if (canonicalEntry) {
        body = canonicalEntry.body;
        date = canonicalEntry.date;
      }
    }
    if (!body || !date) return;
    const group = this.findEntry(body, date);
    if (group?.niLocalGroup) {
      // loadNiLocalGroup is GroupedYearMethods' (installMethods put it on the prototype).
      await /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).loadNiLocalGroup(group, groupedYearOptionsFromParams(params));
      return;
    }
    await this.loadElection(body, date);
    // A grouped entry: the member the address shows (else its first).
    const member = params.get('electionMember');
    if (this.activeGroup && member) withMethods(this).activateGroupMember(member, { render: false });
    const geographyMode = params.get('electionGeographyMode');
    if (geographyMode && this.geographyModes().some((item) => item.id === geographyMode)) {
      await this.switchGeographyMode(geographyMode);
    }
    const mode = params.get('electionMode');
    if (mode && offeredModes(this.activeEntry).includes(mode)) {
      this.activeMode = mode;
      this.applyActiveStyle();
    }
    this.overlayMode = OVERLAY_MODE.check(params.get('electionOverlay') === 'bars' ? 'bars' : this.overlayMode);
    this.activeLocalMode = LOCAL_MODE.check(params.get('electionLocalMode') === 'district' ? 'district' : this.activeLocalMode);
    await this.syncLocalGovernmentBackingLayers();
    this.applyActiveStyle();
    const explicitSelected = params.has('electionSelected') || Boolean(mainElectionSelected);
    const selected = params.get('electionSelected') || mainElectionSelected || '';
    const selectedResult = explicitSelected ? this.findResultByKey(selected) : null;
    const validSelected = Boolean(selectedResult);
    const explicitView = params.has('electionView');
    const requestedView = explicitView ? params.get('electionView') : null;
    const view = restoredPanelView(validSelected, requestedView);
    this.countDetailedView = validSelected && params.get('electionCountDetail') === '1';
    if (!validSelected) {
      /** The manager's field, as its constructor types it. @type {string | null} */
      this.activeSelectedResultKey = null;
      this.setEntityPage(null, null);
    }
    await this.renderElectionOverlay();
    this.renderPanel(validSelected ? selectedResult : null, view);
    const entityKind = params.get('electionEntityKind');
    const entityKey = params.get('electionEntityKey');
    // An entity page clears the selection (renderEntityPanel), so its address names none: it is
    // restored without one (review E9: it was restored only with a selected constituency).
    if (entityKind && entityKey) {
      this.activeEntityReturnView = params.get('electionEntityReturnView') || view || 'party';
      this.renderEntityPanel(entityKind, entityKey, { updateURL: false });
    }
    this.app.focusActiveElectionCatalogueEntry?.(this.activeEntry, { scroll: false });
  }

  /** @this {ElectionManager} */
  updateElectionTimeline() {
    // What is open: a grouped entry steps through the entries and elections of its members' bodies.
    const active = this.openElectionEntry();
    if (!active || !this.catalogue?.elections) return;
    const members = groupsByMember();
    /** @param {ElectionEntry} entry */
    const inSeries = (entry) => (entry.niLocalGroup || active.niLocalGroup
      ? inTimelineSeries(entry, active)
      // The grouped entries stand for their members, except the election open alone.
      : inGroupTimelineSeries(entry, active, members));
    /** @param {ElectionEntry} entry */
    const sortKey = (entry) => String(entry.sortDate || entry.date);
    const all = this.catalogue.elections
      // The council years run as one series, the island's (before 1921) into Northern Ireland's.
      .filter((entry) => (entry.loadable || entry.resultsOnly) && inSeries(entry))
      .sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    // By-elections far outnumber general elections (879 to 206 across the catalogue), so a
    // body's slider is mostly by-election stops. The filter steps through the rest; the open
    // election always stays on it, even when it is itself a by-election.
    const available = all.some((entry) => entry['kind'] === 'by-election') && all.some((entry) => entry['kind'] !== 'by-election');
    // Where by-elections dominate (Westminster: 709 of 768 stops, most before 1922), the full
    // axis gave the century since 1922 a sliver at its right end, its years packed or hidden.
    // Such a slider starts on general elections only, until the reader chooses otherwise.
    const byElections = all.filter((entry) => entry['kind'] === 'by-election').length;
    const crowded = byElections > 2 * (all.length - byElections);
    const generalsOnly = available && Boolean(this.app.getTimelineGeneralsOnly?.(crowded));
    const entries = generalsOnly
      ? all.filter((entry) => entry['kind'] !== 'by-election' || entry.date === active.date)
      : all;
    const activeIndex = entries.findIndex((entry) => entry.body === active.body && entry.date === active.date);
    this.app.setTimelineItems(entries.map((entry) => ({
      label: sortKey(entry),
      // A year of council elections is a year, not 1 January of it; a grouped entry is its first day.
      ...(entry.niLocalGroup ? { displayLabel: String(entry['year'] || entry.date) } : {}),
      ...(entry.electionGroup && entry.sortDate ? { displayLabel: formatDisplayDate(entry.sortDate) } : {}),
      body: entry.body,
      date: entry.date,
      minor: entry['kind'] === 'by-election',
      sublabel: timelineStopName(entry)
    })), activeIndex >= 0 ? activeIndex : entries.length - 1, async (item) => {
      await this.loadElection(item.body, item.date, { keepView: true });
    }, { generalsFilter: { available, active: generalsOnly } });
  }

  /**
   * @param {string} body
   * @param {unknown} date
   * @this {ElectionManager}
   */
  findEntry(body, date) {
    const elections = this.catalogue?.elections || [];
    const found = elections.find((entry) => entry.body === body && entry.date === date);
    if (found) return found;
    // A council year's earlier name: before 1921 the year is "Irish local elections", which an
    // address may still call "Northern Ireland local elections".
    return findGroupedYear(elections, body, date);
  }

  /**
   * @param {{ body?: unknown, date?: unknown } | null} [entry]
   * @this {ElectionManager}
   */
  getCanonicalLayerId(entry = /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).activeEntry) {
    return electionLayerId(entry);
  }

  /**
   * @param {unknown} layerId
   * @this {ElectionManager}
   */
  findEntryByCanonicalLayerId(layerId) {
    if (!layerId) return null;
    // The map's own form (election-dil-ireann-...) or the accent-folded one Browse, the records
    // and the Elections app link with (election-dail-eireann-...): election/layer-id.mjs.
    const found = (this.catalogue?.elections || []).find((entry) => isElectionLayerId(entry, layerId));
    if (found) return found;
    // election-northern-ireland-local-elections-1911: a pre-1921 year by its earlier name.
    const year = groupedYearForLayerId(layerId);
    return year ? this.findEntry(/** @type {string} */ (year.body), year.date) : null;
  }

  /**
   * @param {unknown} layerId
   * @this {ElectionManager}
   */
  isCanonicalElectionLayerId(layerId) {
    return Boolean(this.findEntryByCanonicalLayerId(layerId));
  }
}
