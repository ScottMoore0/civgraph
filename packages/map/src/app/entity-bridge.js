/**
 * Party, person, constituency and council pages opened from the election pane into the catalogue pane,
 * built from the Browse records (/data/browse/, answered from D1).
 *
 * Methods of the map app (Test2App, packages/map/app/app.js), installed on its prototype by installMethods: `this` is the app.
 */

import {
  canonicalEntityKind,
  electionBodyFromEntityKey,
  electionTypeFromEntityKey,
  ENTITY_TYPE_LABEL,
  entityBrowseSearchUrl,
  entityKeyLabel,
  mapWithConcurrency,
  normalizeEntityName,
  slugifyEntityKey
} from './helpers.mjs';
import uiController from '../ui-controller.js';
import { partyFullName } from '../../../core/src/party-names.mjs';
import { ENTITY_PAGE_LOAD } from '../ui-state-machines.mjs';
import { createState } from '../state-helpers.mjs';
import { loadAllPages } from './paged-fetch.mjs';
import { fetchParties, fetchParty, fetchPartyMembers, fetchPartyPersons, fetchPerson, fetchPersonSearch } from '../api-client.mjs';
import { decodeMembers } from '../../../core/src/party-members.mjs';
import {
  addPartyChanges,
  addStandings,
  BODY_GROUP_ORDER,
  bodyGroupOf,
  groupConstituencies,
  isListPseudoCandidate,
  knownCount,
  leadingPartyOf,
  normaliseStatus,
  partyHeadlineCards
} from '../entity-detail-data.mjs';
import { MAP_COLOURS } from '../views/colours.mjs';
import { recordPagePath } from '../../../ui/src/page-types.mjs';

/** @typedef {import('../ui-controller-types.d.ts').EntityDetail} EntityDetail */
/** @typedef {import('../ui-controller-types.d.ts').EntityRow} EntityRow */
/** @typedef {import('../../../types/index.js').ApiV1.PartiesListAnswer} PartiesListAnswer */
/** @typedef {import('../../../types/index.js').ApiV1.PartiesRecordAnswer} PartiesRecordAnswer */
/** @typedef {import('../../../types/index.js').ApiV1.PartiesMembersAnswer} PartiesMembersAnswer */
/** @typedef {import('../../../types/index.js').ApiV1.PersonsRecordAnswer} PersonsRecordAnswer */
/** @typedef {import('../../../types/index.js').ApiV1.PersonsListAnswer} PersonsListAnswer */
/** @typedef {import('../election/election-manager').ElectionEntry} ElectionEntry */
/** @typedef {import('../election/election-manager').BundleResult} BundleResult */

/**
 * A page the bridge builds: a party's, a person's or an area's, or, for a name more than one
 * person has, a chooser of them (kind 'candidate-choice').
 * @typedef {EntityDetail & { choices?: Array<{ key: string, name: string, subtitle: string }>, candidatesReady?: Promise<EntityPage> }} EntityPage
 */
/**
 * An election of a party's record (relatedElections), the fields read here.
 * @typedef {{ key?: string, body?: string, title?: string, date?: string, seats?: unknown, elected?: unknown, stood?: unknown, candidates?: unknown, votes?: unknown, firstPrefs?: unknown, share?: unknown, validVotePct?: unknown, totalSeats?: unknown, rank?: unknown, constituenciesContested?: unknown, constituencies?: unknown }} PartyElectionRow
 */
/**
 * A party as /_api/parties gives it (an item of ApiV1 PartiesListAnswer or PartiesRecordAnswer),
 * the fields read here.
 * @typedef {{ slug?: string, title?: string, canonicalName?: string, shortName?: string, colour?: string, color?: string, partyColour?: string, observedNames?: string[], knownAliases?: string[], relatedElectionCount?: unknown, relatedElections?: PartyElectionRow[], totals?: Record<string, unknown>, firstYear?: string | number, lastYear?: string | number }} PartyItem
 */
/** The party registry by every spelling (loadPartyIndex). @typedef {{ items: PartyItem[], byAlias: Map<string, PartyItem>, bySlug?: Map<string, PartyItem> }} PartyIndex */
/**
 * A contest of a person's record (a card's elections, or a members row), the fields read here.
 * @typedef {{ key?: string, title?: string, date?: string, constituency?: string, party?: string, partySlug?: string, status?: unknown, elected?: unknown, firstPref?: unknown, firstPrefs?: unknown, votes?: unknown, localBody?: string, bodyLabel?: string, rank?: unknown, firstPrefPct?: unknown, share?: unknown }} PersonElectionRow
 */
/**
 * A person as /_api/persons gives them (ApiV1 PersonsRecordAnswer's person, PersonsListAnswer's
 * persons), or a party's members row (party-members.mjs DecodedMember), the fields read here.
 * @typedef {{ id?: string, slug?: string, name?: string, title?: string, subtitle?: string, names?: Array<{ name?: string }>, elections?: PersonElectionRow[], parties?: Array<{ name?: string } | string>, totals?: { stood?: unknown, elected?: unknown, firstPrefs?: unknown }, firstYear?: string | number, lastYear?: string | number, born?: string, died?: string, bornApprox?: boolean, diedApprox?: boolean, bornApproxTo?: string, diedApproxTo?: string, bornSource?: string, diedSource?: string, bornSourceLink?: import('../../../core/src/life-dates.mjs').LifeSourceLink, diedSourceLink?: import('../../../core/src/life-dates.mjs').LifeSourceLink, bornCitation?: import('../../../core/src/life-dates.mjs').LifeDateCitation, diedCitation?: import('../../../core/src/life-dates.mjs').LifeDateCitation, gender?: string, genderSource?: string, officialProfiles?: Array<{ url: string, source?: string, label?: string }>, ord?: number | null, portrait?: import('../../../core/src/portrait.mjs').RecordPortrait }} PersonCard
 */
/** The people who stood for a party, and whether the list stopped short (loadPartyPersons). @typedef {{ persons: PersonCard[], capped: boolean }} PartyPersons */
/**
 * The pages' own state, set on first use: the page asked for last (ui-wiring.js counts it on too),
 * and the party registry's load.
 * @typedef {{ entityPageToken?: number | undefined, partyIndexPromise?: Promise<PartyIndex> | null | undefined }} EntityPageState
 */
/** @typedef {import('./map-app').MapApp & EntityBridgeMethods & EntityPageState} EntityBridgeApp */
/** An election of a party's page (mapPartyHistoryRow). @typedef {ReturnType<EntityBridgeMethods['mapPartyHistoryRow']>} PartyHistoryRow */
/** A contest of a person's page (mapPersonAppearanceRow). @typedef {ReturnType<EntityBridgeMethods['mapPersonAppearanceRow']>} AppearanceRow */

/**
 * The names a party is known by, as its people are looked up: canonical name, title, short name,
 * observed names and known aliases, each once.
 * @param {PartyItem} [item]
 * @returns {string[]}
 */
const partyAliases = (item = {}) => /** @type {string[]} */ ([...new Set([
  item.canonicalName,
  item.title,
  item.shortName,
  ...(item.observedNames || []),
  ...(item.knownAliases || []),
].filter(Boolean))]);

export class EntityBridgeMethods {
  /**
   * Open a party, person or constituency page in the catalogue pane.
   *
   * UX review 2026-10-31 (H4, H6). The page used to appear only once its data had arrived (a
   * constituency took 6.9 s, with nothing on screen meanwhile), vanished without a word when the
   * lookup missed, and had no address: a reload or a shared link lost it, and browser Back undid
   * the map behind it while the pane stayed put. Now the page shell and its name show at once,
   * the step is a history entry with the page in the address (page=party:dup), a miss or a
   * failure says so with a Retry, and Back returns to the page before.
   *
   * options.fromHistory: reopening from the address (Back, Forward, a reload or a shared link),
   * so no new history entry is made and the page keeps its scroll and table state.
   * @this {EntityBridgeApp}
   * @param {string | undefined} kind
   * @param {string | undefined} key
   * @param {{ label?: string | undefined, fromHistory?: boolean, focus?: boolean }} [options]
   * @returns {Promise<boolean>}
   */
  async openElectionEntityDetailInCatalogue(kind, key, options = {}) {
    const pageKind = canonicalEntityKind(kind);
    const keyText = String(key ?? '').trim();
    if (!pageKind || !keyText) return false;
    const token = (this.entityPageToken = (this.entityPageToken || 0) + 1);
    // This opening's state: loading, then loaded, choice, error or missing (MA-10).
    const load = createState(ENTITY_PAGE_LOAD);
    const label = options.label || entityKeyLabel(pageKind, keyText);
    const typeLabel = ENTITY_TYPE_LABEL[/** @type {keyof typeof ENTITY_TYPE_LABEL} */ (pageKind)] || 'Page';
    const requested = { kind: pageKind, key: keyText, title: label, typeLabel };
    if (!options.fromHistory) this.beginNavigation(`${typeLabel}: ${label}`);
    /** @type {import('./map-app').MapApp['currentPage']} */
    this.currentPage = requested;
    /** @type {string | null} */
    this.currentDetailMapId = null;
    this.revealCatalogueOnPhone();
    uiController.showElectionEntityPlaceholder?.({ kind: pageKind, key: keyText, label, typeLabel, state: load.state() }, { addToHistory: !options.fromHistory });
    this.endNavigation();

    /** @type {EntityPage | null | undefined} */
    let detail = null;
    /** @type {unknown} */
    let failure = null;
    try {
      detail = await this.loadElectionEntityBrowseDetail(pageKind, keyText);
    } catch (error) {
      failure = error;
    }
    // The reader has moved on (another page, the list, Back) while this one loaded: it must not
    // replace what they are now looking at.
    if (token !== this.entityPageToken || this.currentPage !== requested) return true;

    if (!detail || detail.kind === 'candidate-choice') {
      if (failure) console.warn('[Test2] Catalogue page could not be loaded', pageKind, keyText, failure);
      uiController.showElectionEntityPlaceholder?.({
        kind: pageKind,
        key: keyText,
        label,
        typeLabel,
        state: load.to(detail ? 'choice' : (failure ? 'error' : 'missing')),
        choices: detail?.choices || [],
        browseUrl: entityBrowseSearchUrl(pageKind, label),
        retry: () => this.openElectionEntityDetailInCatalogue(pageKind, keyText, { ...options, fromHistory: true })
      }, { addToHistory: false });
      if (detail) this.announce(`More than one person is called ${label}: choose one.`);
      else this.announce(failure ? `${label} could not be loaded.` : `${label} could not be found.`);
      return true;
    }

    // Cached under the key it was asked for as well as its own, so the pane's history and the
    // address can name it either way.
    load.to('loaded');
    uiController._electionEntityDetailCache?.set(uiController.createElectionEntityDetailId(pageKind, keyText), detail);
    uiController.showElectionEntityDetailInCatalogue(detail, false, {
      restoreState: Boolean(options.fromHistory),
      focus: options.focus !== false
    });
    // The address names the page by its canonical key (the party's slug, the person's), so a
    // copied link reads the same whichever spelling opened it.
    this.currentPage = { kind: pageKind, key: detail.key || keyText, title: detail.name || label, typeLabel };
    this.updateURLState();
    return true;
  }

  /** @this {EntityBridgeApp} @param {string} kind @param {string} key @returns {Promise<EntityPage | null | undefined>} */
  async loadElectionEntityBrowseDetail(kind, key) {
    const normalizedKind = canonicalEntityKind(kind);
    const cacheKey = `${normalizedKind}:${key || ''}`;
    if (this.browseEntityDetailCache.has(cacheKey)) return this.browseEntityDetailCache.get(cacheKey);
    /** @type {EntityPage | null} */
    let detail = null;
    if (normalizedKind === 'party') {
      detail = await this.loadPartyBrowseDetail(key);
    } else if (normalizedKind === 'candidate') {
      detail = await this.loadPersonBrowseDetail(key);
    } else if (['constituency', 'dea', 'lgd'].includes(normalizedKind)) {
      detail = await this.loadAreaBrowseDetail(normalizedKind, key);
    }
    // A chooser is not cached: the reader's choice opens the person by id.
    if (detail && detail.kind !== 'candidate-choice') this.browseEntityDetailCache.set(cacheKey, detail);
    return detail;
  }

  /**
   * The party registry as Browse lists it (/_api/parties, from D1; was /data/browse/parties.json): every party with its
   * full name, short name, aliases and colour, keyed by each spelling. A results table names a
   * party as the ballot did ("Ulster Unionist", "Official Unionist"), and only the registry
   * knows that both are the UUP; a spelling two records share goes to the one with more
   * linked elections, the party rather than a ballot-paper label.
   * @this {EntityBridgeApp}
   * @returns {Promise<PartyIndex>}
   */
  async loadPartyIndex() {
    if (!this.partyIndexPromise) {
      /** @type {Promise<PartyIndex> | null} */
      this.partyIndexPromise = fetchParties()
        .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`parties index ${response.status}`))))
        .then((/** @type {PartiesListAnswer | null} */ payload) => {
          const items = /** @type {PartyItem[]} */ (Array.isArray(payload?.items) ? payload.items : []);
          /** @type {Map<string, PartyItem>} */
          const byAlias = new Map();
          const ranked = [...items].sort((a, b) => (Number(b.relatedElectionCount) || 0) - (Number(a.relatedElectionCount) || 0));
          for (const item of ranked) {
            for (const name of [item.slug, item.title, item.shortName, item.canonicalName, ...(item.knownAliases || []), ...(item.observedNames || [])]) {
              const k = normalizeEntityName(name);
              if (k && !byAlias.has(k)) byAlias.set(k, item);
            }
          }
          return { items, byAlias, bySlug: new Map(items.map((item) => [String(item.slug || ''), item])) };
        })
        .catch((error) => {
          this.partyIndexPromise = null;
          console.warn('[Test2] Party index unavailable', error);
          return { items: [], byAlias: new Map() };
        });
    }
    return this.partyIndexPromise;
  }

  /** @this {EntityBridgeApp} @param {PartyIndex | null | undefined} index @param {unknown} name */
  partyFromIndex(index, name) {
    if (!index?.byAlias || !name) return null;
    // A party's own slug first: a link by its record must not open another that shares its wording.
    return index.bySlug?.get(String(name))
      || index.byAlias.get(normalizeEntityName(name))
      || index.byAlias.get(normalizeEntityName(partyFullName(name)))
      || null;
  }

  /** @this {EntityBridgeApp} @param {PartyIndex | null | undefined} index @param {unknown} name */
  partyColourFrom(index, name) {
    const hit = this.partyFromIndex(index, name);
    const colour = hit?.colour;
    return colour && colour !== MAP_COLOURS.partyGrey ? colour : MAP_COLOURS.swatch;
  }

  /** @this {EntityBridgeApp} @param {string} key @returns {Promise<EntityPage | null>} */
  async loadPartyBrowseDetail(key) {
    const index = await this.loadPartyIndex();
    const hit = this.partyFromIndex(index, key);
    const slug = slugifyEntityKey(key);
    const candidates = /** @type {string[]} */ ([...new Set([hit?.slug, slug, String(key || '').trim().toLowerCase()].filter(Boolean))]);
    /** @type {unknown} */
    let failure = null;
    for (const candidateSlug of candidates) {
      /** @type {import('../api-client.mjs').ApiResponse<PartiesRecordAnswer>} */
      let response;
      try {
        response = await fetchParty(candidateSlug);
      } catch (error) {
        failure = error;
        continue;
      }
      if (response.status === 404) continue;
      if (!response.ok) { failure = new Error(`party ${candidateSlug}: ${response.status}`); continue; }
      const detail = /** @type {PartiesRecordAnswer} */ (await response.json());
      const item = /** @type {PartyItem} */ (detail.item || detail);
      // The page shows as soon as the party is here; its candidate list follows (11 Nov 2026:
      // Fianna Fáil's took seventeen requests, and the whole page waited for them).
      const page = this.mapPartyBrowseItem(item, null, index);
      const ready = this.loadPartyPersons(item).then((persons) => {
        this.fillPartyCandidates(page, item, persons, index);
        uiController.refreshElectionEntityPartyCandidates?.(page);
        return page;
      });
      Object.defineProperty(page, 'candidatesReady', { value: ready, enumerable: false });
      return page;
    }
    // Nothing found and something failed on the way: that is "could not load", not "no such party".
    if (failure) throw failure;
    return null;
  }

  /**
   * One person, by key. Served from D1 (/_api/persons?slug=), not from the shards.
   *
   * The key is the person's id or slug wherever the link knows it -- a results table's
   * candidate button carries the source person id (UX review 2026-10-31, H5). A bare name was
   * the old key, and opened whoever held the bare-name slug: the Alliance Ian Paisley of
   * Holywood got the DUP leader's page. A name, with the party and date where known
   * ("Name|Party|date"), is now searched for, narrowed to the people who stood for that party
   * then, and answered with a chooser if more than one remains.
   *
   * The endpoint 404s honestly on a miss, which the shard walk could not do. The static shards
   * remain the fallback when the endpoint itself is unavailable, so a Functions outage degrades
   * rather than breaks.
   * @this {EntityBridgeApp}
   * @param {string} key
   * @returns {Promise<EntityPage | null>}
   */
  async loadPersonBrowseDetail(key) {
    const raw = String(key || '').trim();
    const [namePart = '', partyPart = '', datePart = ''] = raw.split('|').map((part) => part.trim());
    const isNameKey = raw.includes('|');
    const partyIndex = await this.loadPartyIndex();
    let endpointDown = false;

    /** @param {string} slug @returns {Promise<PersonCard | null>} */
    const fetchOne = async (slug) => {
      const response = await fetchPerson(slug);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`persons ${response.status}`);
      const payload = /** @type {PersonsRecordAnswer | null} */ (await response.json());
      return /** @type {PersonCard | null} */ (payload?.person || null);
    };

    if (!isNameKey) {
      const direct = raw.replace(/^(id|person|candidate|name):/i, '');
      try {
        const person = await fetchOne(direct) || (slugifyEntityKey(direct) !== direct ? await fetchOne(slugifyEntityKey(direct)) : null);
        if (person) return this.mapPersonBrowseItem(person, partyIndex);
      } catch {
        endpointDown = true;
      }
    }

    if (!endpointDown && namePart) {
      try {
        const response = await fetchPersonSearch(namePart, 50);
        if (!response.ok) throw new Error(`persons search ${response.status}`);
        const payload = /** @type {PersonsListAnswer | null} */ (await response.json());
        const wanted = normalizeEntityName(namePart);
        const sameName = /** @type {PersonCard[]} */ (payload?.persons || []).filter((person) => [person.name, person.title, ...(person.names || []).map((n) => n.name)]
          .some((name) => normalizeEntityName(name) === wanted));
        /** @param {PersonCard} person */
        const stoodFor = (person) => (person.elections || []).some((row) => (!partyPart || normalizeEntityName(row.party) === normalizeEntityName(partyPart)
          || this.partyFromIndex(partyIndex, row.party)?.slug === this.partyFromIndex(partyIndex, partyPart)?.slug)
          && (!datePart || row.date === datePart));
        // With a party (or date) to go on, a same-named person who never stood for it is a
        // namesake: no page is better than the wrong person's.
        const narrowed = sameName.filter(stoodFor);
        const pool = partyPart || datePart ? narrowed : sameName;
        if (pool.length === 1) return this.mapPersonBrowseItem(/** @type {PersonCard} */ (pool[0]), partyIndex);
        if (pool.length > 1) {
          return {
            kind: 'candidate-choice',
            key: raw,
            name: namePart,
            // A person of the search has an id and a slug, and a name or a title.
            choices: pool.map((person) => ({ key: /** @type {string} */ (person.slug || person.id), name: /** @type {string} */ (person.name || person.title), subtitle: person.subtitle || '' }))
          };
        }
      } catch {
        endpointDown = true;
      }
    }

    // /_api/persons is the only path (data design phase 2): the person shards it replaced are no
    // longer files. Its responses carry a last-good copy for when D1 is unavailable.
    if (endpointDown) console.warn('[persons] /_api/persons is unavailable');
    return null;
  }

  /**
   * The persons who stood for one party, for its candidate summaries: from the party's members
   * view (loadPartyMembers()), or, where that cannot answer, from their cards (loadPartyCards()).
   * @this {EntityBridgeApp}
   * @param {PartyItem} [item]
   * @returns {Promise<PartyPersons>}
   */
  async loadPartyPersons(item = {}) {
    if (!partyAliases(item).length) return { persons: [], capped: false };
    const members = item.slug ? await this.loadPartyMembers(item.slug) : null;
    return members || this.loadPartyCards(item);
  }

  /**
   * The persons who stood for one party, as their whole Browse cards (/_api/persons?party=).
   *
   * buildPartyCandidateSummaries() matches on a party's aliases -- canonical name, title,
   * observed names, known aliases -- so all of them are sent.
   *
   * The endpoint returns at most 200 a request, and the DUP, Sinn Féin and Fianna Fáil each
   * have more: the page said "Candidates (200)" as if that were the party's total (UX review
   * 2026-10-31, H2). It is asked page by page; if it does not page (a second page identical to
   * the first, as the party query did before it took an offset) the result is marked capped and
   * the page says the list is partial. At 20 pages it held 4,000 people, so the UUP's 4,509 were
   * cut short; the members view holds 10,000.
   * @this {EntityBridgeApp}
   * @param {PartyItem} [item]
   * @param {{ maxPages?: number }} [options]
   * @returns {Promise<PartyPersons>}
   */
  async loadPartyCards(item = {}, { maxPages = 20 } = {}) {
    const aliases = partyAliases(item);
    if (!aliases.length) return { persons: [], capped: false };
    const PAGE = 200;
    // The pages after the first are asked a few at a time (paged-fetch.mjs): one after another,
    // Fianna Fáil's 3,372 candidates took seventeen requests in a row.
    const { rows: persons, capped } = await loadAllPages(async (/** @type {number} */ page) => {
      try {
        const response = await fetchPartyPersons(aliases, { limit: PAGE, offset: page * PAGE });
        const payload = /** @type {PersonsListAnswer | null} */ (response.ok ? await response.json() : null);
        return Array.isArray(payload?.persons) ? { rows: /** @type {PersonCard[]} */ (payload.persons), total: payload.total } : null;
      } catch {
        return null;
      }
    }, { pageSize: PAGE, maxPages, idOf: (/** @type {PersonCard} */ person) => String(person.id || person.slug || '') });
    return { persons, capped };
  }

  /**
   * The same people from the party's members view (/_api/parties?slug=&view=members): the fields
   * of each election row the candidate list reads, about a seventh of the cards' size, a page of
   * 500 at a time (packages/core/src/party-members.mjs). The view finds them by the same names
   * loadPartyPersons() sends, through an index rather than every card. Null when the view cannot
   * answer (a deployment whose records load predates it answers 503): the caller then reads the
   * cards as before.
   * @this {EntityBridgeApp}
   * @param {string} slug
   * @returns {Promise<PartyPersons | null>}
   */
  async loadPartyMembers(slug) {
    const PAGE = 500;
    let unavailable = false;
    const result = await loadAllPages(async (/** @type {number} */ page) => {
      try {
        const response = await fetchPartyMembers(slug, { limit: PAGE, offset: page * PAGE });
        const payload = /** @type {PartiesMembersAnswer | null} */ (response.ok ? await response.json() : null);
        if (!Array.isArray(payload?.members)) {
          if (!page) unavailable = true;
          return null;
        }
        return { rows: decodeMembers(payload), total: payload.total };
      } catch {
        if (!page) unavailable = true;
        return null;
      }
    }, { pageSize: PAGE, maxPages: 20, idOf: (/** @type {import('../../../core/src/party-members.mjs').DecodedMember} */ person) => person.slug });
    if (unavailable) return null;
    // In the people list's order, as the cards came: the candidate list keeps it where its own
    // order ties (two Henry Wilsons, each elected once).
    const persons = [...result.rows].sort((a, b) => (a.ord ?? Infinity) - (b.ord ?? Infinity));
    return { persons, capped: result.capped };
  }

  /** @this {EntityBridgeApp} @param {string} kind @param {string} key @returns {Promise<EntityPage | null>} */
  async loadAreaBrowseDetail(kind, key) {
    const name = String(key || '').trim();
    if (!name) return null;
    const elections = await this.ensureElections();
    const catalogueEntries = Array.isArray(elections?.catalogue?.elections) ? elections.catalogue.elections : [];
    const target = normalizeEntityName(name);
    const entries = catalogueEntries.filter((entry) => {
      const candidateNames = kind === 'lgd'
        ? [...(entry.localBodies || []), entry.body]
        : (entry.constituencies || []);
      const mayContainTarget = candidateNames.some((candidate) => normalizeEntityName(candidate) === target);
      return mayContainTarget || (kind === 'constituency' && entry.key === this.elections?.activeEntry?.key);
    });
    // Four bundles at a time rather than one after another: a constituency contested in fifty
    // elections took 6.9 s to open (UX review 2026-10-31, H6).
    const perEntry = await mapWithConcurrency(entries, 4, async (entry) => {
      /** @type {ElectionEntry | null} */
      let bundle = null;
      try {
        bundle = await elections.loadBundle(entry);
      } catch {
        return [];
      }
      const matchingResults = (bundle?.results || []).filter((result) => {
        if (kind === 'lgd') {
          return normalizeEntityName(result.localBody || result['localGovernmentDistrict'] || result['council'] || result['bodyLabel'] || '') === target;
        }
        return normalizeEntityName(result.constituency || result.matchName || result.featureName || '') === target;
      });
      if (!matchingResults.length) return [];
      // A result matched, so the bundle loaded.
      if (kind === 'lgd') return [this.mapCouncilAreaHistoryRow(entry, /** @type {ElectionEntry} */ (bundle), name, matchingResults)];
      return matchingResults.map((result) => this.mapConstituencyAreaHistoryRow(entry, /** @type {ElectionEntry} */ (bundle), result, kind));
    });
    // Oldest first, as Browse lists elections.
    const rows = perEntry.flat()
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.electionDisplayName || '').localeCompare(String(b.electionDisplayName || '')));
    if (!rows.length) return null;
    const general = rows.filter((row) => !row.isByElection);
    const latest = (general.length ? general : rows)[(general.length ? general : rows).length - 1];
    const latestElectedRow = [...rows].reverse().find((row) => row.electedNames?.length) || null;
    const metrics = {
      elections: rows.length,
      byElections: rows.length - general.length,
      districts: [...new Set(rows.map((row) => normalizeEntityName(row.localGovernmentDistrict)).filter(Boolean))].length,
      deas: kind === 'lgd'
        ? Math.max(0, ...rows.map((row) => Number(row['deaCount'] || 0)))
        : rows.length,
      firstYear: Number(String(rows[0]?.date || '').slice(0, 4)) || null,
      lastYear: Number(String(rows[rows.length - 1]?.date || '').slice(0, 4)) || null,
      latestDate: latest?.date || null,
      latestLeadingParty: latest?.winnerParty ? partyFullName(latest.winnerParty, latest.date) : '',
      latestElection: latestElectedRow?.electionDisplayName || '',
      latestElected: latestElectedRow?.electedNames || []
    };
    return {
      kind,
      key: name,
      name,
      colour: latest?.winnerColour || MAP_COLOURS.latestResult,
      subtitle: kind === 'lgd' ? 'Local Government District / Council' : kind === 'dea' ? 'District Electoral Area' : 'Constituency',
      metrics,
      historyRows: rows,
      browseUrl: entityBrowseSearchUrl(kind, name)
    };
  }

  /**
   * A party page. personsResult null: its candidate list is still loading (candidatesLoading),
   * and fillPartyCandidates() completes it.
   * @this {EntityBridgeApp}
   * @param {PartyItem} item
   * @param {Partial<PartyPersons> | PersonCard[] | null} [personsResult]
   * @param {PartyIndex | null} [partyIndex]
   * @returns {EntityPage}
   */
  mapPartyBrowseItem(item, personsResult = {}, partyIndex = null) {
    const related = Array.isArray(item.relatedElections) ? item.relatedElections : [];
    // Oldest first, as Browse lists a party's elections, so the two pages read the same way.
    // addPartyChanges gives back the rows it was given, with their changes added.
    const historyRows = /** @type {PartyHistoryRow[]} */ (addPartyChanges(related.map((row) => this.mapPartyHistoryRow(row))))
      .sort((a, b) => String(a.date || '9999').localeCompare(String(b.date || '9999')));
    const slug = item.slug || slugifyEntityKey(item.canonicalName || item.title);
    const shortName = item.shortName || (item.canonicalName && item.canonicalName !== item.title ? item.canonicalName : '');
    const page = {
      kind: 'party',
      key: slug,
      slug,
      // The full name heads the page and the abbreviation sits beneath it (UX review 2026-10-31,
      // L7: "AO" or "Ind O" in a results table meant nothing on a phone, where <abbr> cannot be read).
      name: item.title || item.canonicalName || slug,
      shortName,
      colour: item.colour || item.color || item.partyColour || MAP_COLOURS.partyGrey,
      headlineCards: partyHeadlineCards(historyRows),
      historyRows,
      partySummaries: historyRows,
      candidateSummaries: [],
      candidatesCapped: false,
      listEntriesLeftOut: 0,
      candidatesLoading: true,
      totals: item.totals || {},
      observedNames: item.observedNames || [],
      knownAliases: item.knownAliases || [],
      firstYear: item.firstYear,
      lastYear: item.lastYear,
      relatedElectionCount: related.length,
      browseUrl: `/browse/parties/${encodeURIComponent(slug)}`
    };
    return personsResult === null ? page : this.fillPartyCandidates(page, item, personsResult, partyIndex);
  }

  /**
   * A party page's candidate list, from the people who stood for it (loadPartyPersons()).
   * @this {EntityBridgeApp}
   * @param {EntityPage} page
   * @param {PartyItem} item
   * @param {Partial<PartyPersons> | PersonCard[]} [personsResult]
   * @param {PartyIndex | null} [partyIndex]
   */
  fillPartyCandidates(page, item, personsResult = {}, partyIndex = null) {
    const persons = Array.isArray(personsResult) ? personsResult : (personsResult?.persons || []);
    const { summaries, listEntries } = this.buildPartyCandidateSummaries(item, persons, partyIndex);
    page.candidateSummaries = summaries;
    // The people are read a page at a time; when a page cannot be had the list is said to be
    // partial rather than presented as the party's total (H2).
    // A bare list of people (not a page of them) has no `capped`: it reads undefined.
    page.candidatesCapped = Boolean(/** @type {Partial<PartyPersons> | null | undefined} */ (personsResult)?.capped);
    page.listEntriesLeftOut = listEntries;
    page.candidatesLoading = false;
    return page;
  }

  /** @this {EntityBridgeApp} @param {PersonCard} item @param {PartyIndex | null} [partyIndex] @returns {EntityPage} */
  mapPersonBrowseItem(item, partyIndex = null) {
    const elections = Array.isArray(item.elections) ? item.elections : [];
    // Oldest first, numbered as they go (the 3rd time standing, the 2nd win), as Browse lists them.
    // addStandings gives back the rows it was given, numbered.
    const appearances = /** @type {AppearanceRow[]} */ (addStandings(elections.map((row) => this.mapPersonAppearanceRow(row, partyIndex))));
    const latest = appearances[appearances.length - 1] || null;
    // A party is listed as an object with its name (a bare name has no .name, and stands for itself).
    const pageOf = (/** @type {unknown} */ name) => appearances.find((row) => row.party === name)?.partySlug || name;
    const latestParty = latest?.party || /** @type {{ name?: string } | undefined} */ (item.parties?.[0])?.name || '';
    const slug = item.slug || String(item.id || '') || slugifyEntityKey(item.name || item.title);
    const stood = knownCount(item.totals?.stood) ?? appearances.length;
    const won = knownCount(item.totals?.elected) ?? appearances.filter((row) => row.elected).length;
    const votesKnown = appearances.some((row) => row.firstPref !== null);
    return {
      kind: 'candidate',
      key: slug,
      slug,
      personId: item.id || '',
      name: item.name || item.title || '',
      latestParty,
      latestPartyKey: latest?.partySlug || latestParty,
      // The person record has no colour; their latest party's, rather than a grey swatch (M3).
      colour: this.partyColourFrom(partyIndex, latest?.partySlug || latestParty),
      // Each party once: "Protestant Unionist" and "Protestant Unionist Party" are one party.
      parties: /** @type {string[]} */ ([...new Map((item.parties || []).map((party) => /** @type {{ name?: string }} */ (party).name || party).filter(Boolean)
        .map((name) => /** @type {[string, unknown]} */ ([this.partyFromIndex(partyIndex, pageOf(name))?.slug || normalizeEntityName(partyFullName(/** @type {string} */ (name))), name]))).values()]),
      constituencyGroups: groupConstituencies(appearances),
      appearances,
      firstPrefs: votesKnown ? knownCount(item.totals?.firstPrefs, true) : null,
      electedCount: won,
      stoodCount: stood,
      firstYear: item.firstYear || null,
      lastYear: item.lastYear || null,
      born: item.born || null,
      died: item.died || null,
      // A date its source gives only roughly, shown "c. 1962" (reference-dates.json approx), or a
      // span of years, shown "c. 1970–73" (approx names the span's last year).
      bornApprox: Boolean(item.bornApprox),
      diedApprox: Boolean(item.diedApprox),
      bornApproxTo: item.bornApproxTo || null,
      diedApproxTo: item.diedApproxTo || null,
      // Where each date comes from, said by the page (packages/core/src/life-dates.mjs).
      bornSource: item.bornSource || null,
      diedSource: item.diedSource || null,
      bornSourceLink: item.bornSourceLink || null,
      diedSourceLink: item.diedSourceLink || null,
      bornCitation: item.bornCitation || null,
      diedCitation: item.diedCitation || null,
      // Only from a source, which the footer names (scripts/lib/person-gender.mjs).
      gender: item.gender || null,
      genderSource: item.genderSource || '',
      officialProfiles: Array.isArray(item.officialProfiles) ? item.officialProfiles : [],
      // The record's portrait (a stored copy of a Wikimedia Commons file and its credit), or none.
      portrait: item.portrait || null,
      browseUrl: recordPagePath('persons', slug)
    };
  }

  /** @this {EntityBridgeApp} @param {PartyElectionRow} [row] */
  mapPartyHistoryRow(row = {}) {
    const body = electionBodyFromEntityKey(row.key) || row.body || '';
    const electionType = electionTypeFromEntityKey(row.key, row.title);
    const label = `${row.title || ''} ${row.key || ''}`;
    const elected = knownCount(row.seats ?? row.elected);
    // Browse's reading of the summary: a 0 beside seats won is a count it did not carry.
    const stood = knownCount(row.stood ?? row.candidates, Number(elected) > 0);
    const votes = knownCount(row.votes ?? row.firstPrefs, Number(elected) > 0 || Number(stood) > 0);
    const share = votes === null ? null : knownCount(row.share ?? row.validVotePct);
    const totalSeats = knownCount(row.totalSeats, true);
    // arch-ok R6: contested and elected are the election row's own fields, not status values
    return {
      electionDisplayName: row.title || row.key || '',
      electionBodyForOpen: body,
      body,
      bodyLabel: body,
      bodyGroup: bodyGroupOf(electionType),
      date: row.date || '',
      electionType,
      rank: knownCount(row.rank, true),
      contested: !/referendum|recall/i.test(label),
      isRecallPetition: /recall petition/i.test(label),
      isByElection: /by-election|bye-election/i.test(label),
      stood,
      elected,
      totalSeats,
      seatPct: totalSeats && elected !== null ? elected / totalSeats * 100 : null,
      constituenciesContested: knownCount(row.constituenciesContested ?? row.constituencies, true),
      firstPrefs: votes,
      validVotePct: share,
      // Filled by addPartyChanges().
      electedDelta: null,
      stoodDelta: null,
      firstPrefsDelta: null,
      validVotePctDelta: null
    };
  }

  /**
   * @this {EntityBridgeApp} @param {PersonElectionRow} [row]
   * @param {PartyIndex | null} [partyIndex] the party index, for the party's colour in the Party column
   */
  mapPersonAppearanceRow(row = {}, partyIndex = null) {
    const body = electionBodyFromEntityKey(row.key);
    const electionType = electionTypeFromEntityKey(row.key, row.title);
    // A candidate with no votes at all does not happen; a 0 here is a vote the source did not
    // record (the 1996 Forum's lists), so it is shown as unknown.
    const firstPref = knownCount(row.firstPref ?? row.firstPrefs ?? row.votes, true);
    const status = normaliseStatus({ ...row, firstPref });
    return {
      electionKey: row.key || '',
      electionDisplayName: row.title || row.key || '',
      electionBodyForOpen: body,
      body,
      bodyLabel: electionType === 'Local' ? (row.localBody || row.bodyLabel || body) : body,
      bodyGroup: bodyGroupOf(electionType),
      date: row.date || '',
      constituency: row.constituency || '',
      party: row.party || '',
      // The page its party opens where the wording would open another's (Browse persons.mjs).
      partySlug: row.partySlug || '',
      // The party's colour at that contest, as the results pane shows it (owner, 28 Nov 2026).
      partyColour: this.partyColourFrom(partyIndex, row.partySlug || row.party || ''),
      status: status.label,
      statusSource: status.raw,
      rank: knownCount(row.rank, true),
      firstPref,
      firstPrefs: firstPref,
      firstPrefPct: knownCount(row.firstPrefPct ?? row.share),
      elected: status.elected,
      electionType,
      isByElection: /by-election|bye-election/i.test(`${row.title || ''} ${row.key || ''}`)
    };
  }

  /**
   * Everyone who stood for the party, with how often they stood and won and where. Labels such as
   * "DUP list" -- the 1996 Forum's regional lists -- are counted separately, not listed as people
   * (UX review 2026-10-31, H8).
   * @this {EntityBridgeApp}
   * @param {PartyItem} [item]
   * @param {PersonCard[]} [persons]
   * @param {PartyIndex | null} [partyIndex]
   */
  buildPartyCandidateSummaries(item = {}, persons = [], partyIndex = null) {
    const aliases = new Set([
      item.canonicalName,
      item.title,
      item.shortName,
      ...(item.observedNames || []),
      ...(item.knownAliases || [])
    ].map(normalizeEntityName).filter(Boolean));
    const ownSlug = item.slug || '';
    /** @param {PersonElectionRow} row */
    const isOwnParty = (row) => {
      // A row counted under another record than its wording's says so.
      if (row.partySlug) return row.partySlug === ownSlug;
      const key = normalizeEntityName(row.party);
      if (aliases.has(key)) return true;
      // A spelling the party record does not list but the registry files under it.
      return Boolean(ownSlug && partyIndex?.byAlias?.get(key)?.slug === ownSlug);
    };
    const summaries = new Map();
    let listEntries = 0;
    for (const person of persons || []) {
      const name = person.name || person.title || '';
      const rows = (person.elections || []).filter(isOwnParty);
      if (!rows.length) continue;
      if (isListPseudoCandidate(name)) { listEntries += 1; continue; }
      const personId = person.slug || person.id || slugifyEntityKey(name);
      const appearances = rows.map((row) => this.mapPersonAppearanceRow(row));
      const byGroup = new Map();
      let votes = 0;
      let votesKnown = false;
      for (const row of appearances) {
        const group = byGroup.get(row.bodyGroup) || { stood: 0, won: 0 };
        group.stood += 1;
        if (row.elected) group.won += 1;
        byGroup.set(row.bodyGroup, group);
        if (row.firstPref !== null) { votes += row.firstPref; votesKnown = true; }
      }
      summaries.set(personId, {
        personId,
        name: name || personId,
        totalFirstPrefs: votesKnown ? votes : null,
        timesStood: appearances.length,
        timesElected: appearances.filter((row) => row.elected).length,
        byGroup: BODY_GROUP_ORDER.filter((group) => byGroup.has(group)).map((group) => ({ group, ...byGroup.get(group) })),
        firstYear: Math.min(...appearances.map((row) => Number(String(row.date).slice(0, 4)) || 9999)),
        lastYear: Math.max(...appearances.map((row) => Number(String(row.date).slice(0, 4)) || 0)),
        constituencyGroups: groupConstituencies(appearances)
      });
    }
    const list = [...summaries.values()].sort((a, b) => (
      b.timesElected - a.timesElected
        || (b.totalFirstPrefs || 0) - (a.totalFirstPrefs || 0)
        || b.timesStood - a.timesStood
        || a.name.localeCompare(b.name)
    ));
    return { summaries: list, listEntries };
  }

  /**
   * An election of a constituency's or DEA's page. The bundle's loose fields (a title, a district,
   * the leading party and its colour, the names of those elected) are text.
   * @this {EntityBridgeApp} @param {ElectionEntry} entry @param {ElectionEntry} bundle @param {BundleResult} result @param {string} kind
   * @returns {EntityRow}
   */
  mapConstituencyAreaHistoryRow(entry, bundle, result, kind) {
    const lead = leadingPartyOf(result, { normalise: normalizeEntityName });
    const seats = knownCount(result.seatsTotal ?? result.seatsWon, true);
    return {
      electionKey: bundle.key || entry.key || '',
      electionDisplayName: /** @type {string} */ (bundle.displayTitle || entry.displayTitle || entry['title'] || entry.key || ''),
      electionBodyForOpen: bundle.body || entry.body || '',
      body: bundle.body || entry.body || '',
      date: bundle.date || entry.date || '',
      constituency: result.constituency || '',
      localGovernmentDistrict: /** @type {string} */ (result.localBody || result['localGovernmentDistrict'] || ''),
      // The party with the most votes, summed over its candidates (H3), not the poll-topper's.
      winnerParty: /** @type {string} */ (lead.party),
      winnerPartyId: /** @type {string | null} */ (lead.partyId),
      winnerColour: /** @type {string} */ (lead.colour || MAP_COLOURS.noResult),
      winnerVotes: lead.votes,
      winnerPct: lead.pct,
      electedNames: /** @type {import('../ui-controller-types.d.ts').EntityPersonRef[]} */ (lead.elected),
      validVotes: knownCount(lead.valid, true),
      seats,
      isByElection: /by-election|bye-election/i.test(`${bundle.displayTitle || entry.displayTitle || ''}`) || entry['kind'] === 'by-election',
      areaKind: kind
    };
  }

  /**
   * An election of a council's page: its DEAs' results summed. The bundle's loose fields (a title,
   * a party and its colour) are text.
   * @this {EntityBridgeApp} @param {ElectionEntry} entry @param {ElectionEntry} bundle @param {string} name @param {BundleResult[]} results
   * @returns {EntityRow}
   */
  mapCouncilAreaHistoryRow(entry, bundle, name, results) {
    /** @type {Map<string, { party: unknown, partyId: unknown, votes: number, colour: unknown }>} */
    const partyTotals = new Map();
    let validVotes = 0;
    let validKnown = false;
    let seats = 0;
    for (const result of results) {
      if (knownCount(result.validPoll, true) !== null) { validVotes += Number(result.validPoll); validKnown = true; }
      seats += Number(result.seatsTotal ?? result.seatsWon ?? 0) || 0;
      for (const candidate of result.candidates || []) {
        // A candidate with no label counts as "No label" (NO_LABEL), not as the leading party.
        const party = candidate.party || 'No label';
        const key = normalizeEntityName(party);
        const current = partyTotals.get(key) || { party, partyId: candidate['partyId'], votes: 0, colour: candidate.colour || result.leadingColour || MAP_COLOURS.noResult };
        current.votes += Number(candidate.firstPrefs ?? candidate.votes ?? 0) || 0;
        partyTotals.set(key, current);
      }
    }
    /** @type {{ party?: unknown, partyId?: unknown, votes?: number, colour?: unknown }} */
    const leading = [...partyTotals.values()].sort((a, b) => b.votes - a.votes)[0] || {};
    return {
      electionKey: bundle.key || entry.key || '',
      electionDisplayName: /** @type {string} */ (bundle.displayTitle || entry.displayTitle || entry['title'] || entry.key || ''),
      electionBodyForOpen: bundle.body || entry.body || '',
      body: bundle.body || entry.body || '',
      date: bundle.date || entry.date || '',
      deaCount: results.length,
      districtElectoralAreas: /** @type {string[]} */ (results.map((result) => result.constituency).filter(Boolean)),
      winnerParty: /** @type {string} */ (leading.party || ''),
      winnerPartyId: /** @type {string | null} */ (leading.partyId || null),
      winnerColour: /** @type {string} */ (leading.colour || MAP_COLOURS.noResult),
      winnerVotes: leading.votes || null,
      winnerPct: validKnown && leading.votes ? leading.votes / validVotes * 100 : null,
      validVotes: validKnown ? validVotes : null,
      seats: seats || null,
      isByElection: /by-election|bye-election/i.test(`${bundle.displayTitle || entry.displayTitle || ''}`) || entry['kind'] === 'by-election',
      localGovernmentDistrict: name
    };
  }
}
