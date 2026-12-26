// Browse's record page: the header, the reader summary, the related records and links panels; moved
// verbatim from browse.js (refactor R8c, 5 Dec 2026).
import { escapeHtml } from '../pkg/core/src/html.js';
import { circaText, genderLabel, megabytesText, slugify, yearSpan } from '../pkg/core/src/format.js';
import { candidateReturnWithoutPoll } from '../pkg/core/src/unopposed.mjs';
import { lifeDateNotes, lifeNoteHtml } from '../pkg/core/src/life-dates.mjs';
import { PORTRAITS, SITE } from '../pkg/config/src/config.js';
import { electionUnderReview, UNDER_REVIEW_TEXT } from '../pkg/registries/src/browser/election-group-lists.mjs';
import { portraitView } from '../pkg/core/src/portrait.mjs';
import { portrait } from '../pkg/ui/src/templates/components/index.js';
import { renderMapLicenceBlock } from './map-licence.js';
import { contestOutcome, headerRows, personElectedBodies, registerSources } from './record-model.js';
import { announce, els, ENTITY_CONFIG, state } from './context.js';
import { entityTypeForBrowseType } from './contributor.js';
import { loadDetail } from './data.js';
import {
  contestSlug, electionSlug, isContestItem, printedNameHtml, renderAreaResultsPanel, renderContestResultPanel,
  renderElectionRelated, renderGazetteElectionPanels, resultKindLabel,
} from './elections.js';
import {
  CITATION_LINK_WORDS, dedupeRows, loadGraphStatementsForBrowseItem, pinnedStatementRows,
  renderGraphStatementsPanel, renderOriginalSourcesPanel, safeExternalUrl,
} from './graph.js';
import { heroDescriptionForItem } from './head.js';
import { readerTitle } from './lists.js';
import { renderMapFeaturesTable, renderMapHeaderPanel, renderMapVariants } from './maps.js';
import { loadPartyProfile, renderPartyProfilePanels } from './party.js';
import {
  renderAffiliationTimelinePanel, renderOfficeHoldersPanel, renderPersonHonoursPanel, renderPersonNotes,
  renderPersonOfficesPanel,
} from './person.js';
import { setHero } from './portal.js';
import {
  NO_LABEL, noLabelHtml, partyInferredHtml, partyLinkHtml, printedLabelsToggleHtml, printedLabelText,
} from './printed-labels.js';
import { renderRegisterInterestDetailPage, renderRegisterInterestRelated } from './register-interests.js';
import { renderSeq } from './router.js';
import { loadPartyNames } from './server-list.js';
import {
  formatHeldYears, renderBadges, renderCollapsiblePanel, renderDefinitionRows, renderSimpleTable,
  renderTablePanel, summaryLabelSet,
} from './tables.js';
import { isEmptyValue, renderTechnicalPanel } from './technical.js';
import {
  byDate, escapeAttr, formatDate, formatNumber, joinList, knownCount, licenceText, normalizeArray,
  normalizeSearchQuery, publicationStatusLabel, sourceTypeLabel, statusLabel, yearRange,
} from './util.js';
import { renderPartyVotesPanel, renderPersonVotesPanel } from './votes.js';
/**
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').EntityConfig} EntityConfig
 * @typedef {import('./browse-types.js').Json} Json
 */

/** @param {string} type @param {BrowseItem} indexItem */
export async function renderDetail(type, indexItem) {
  const token = renderSeq;
  const config = /** @type {EntityConfig} */ (ENTITY_CONFIG[type]);
  const detail = await loadDetail(type, indexItem);
  if (token !== renderSeq) return;
  const item = detail?.item || indexItem;
  state.currentDetail = { type, item };
  setHero(config, item);
  const isMap = type === 'maps';
  // Everything the page needs is asked for at once (Browse review G2: the person page loaded its
  // graph, party names, votes and sources one after another, about 850 ms in series). The entity's
  // statements are loaded once and serve both the header's pinned facts and the facts panel.
  const graphRequest = loadGraphStatementsForBrowseItem(type, item).catch((error) => {
    console.warn('Graph statements could not be loaded for Browse detail page.', error);
    return null;
  });
  const [graph, , contestPanel, areaResultsPanel, partyProfile, votesPanel, sourcesPanel] = await Promise.all([
    graphRequest,
    // Party names in a person's elections and a contest's candidates link to the party.
    type === 'persons' || type === 'elections' || type === 'register-interests' ? loadPartyNames() : null,
    // A contest (one constituency's result) shows its candidates and count summary.
    isContestItem(type, item) ? renderContestResultPanel(item) : '',
    // A national contest broken down by area (a presidential election by Dáil constituency).
    type === 'elections' && item.areaResults ? renderAreaResultsPanel(item) : '',
    // A party's profile: history, leaders, seats and votes by body, its members.
    type === 'parties' ? loadPartyProfile(item) : null,
    // Votes in divisions: a person's record of votes, a party's cohesion.
    type === 'persons' ? renderPersonVotesPanel(item) : type === 'parties' ? renderPartyVotesPanel(item) : '',
    // Where the results came from: the newspapers, returns and books each contest cites (QA H5).
    type === 'register-interests' ? '' : renderOriginalSourcesPanel(type, item),
  ]);
  if (token !== renderSeq) return;
  const pinnedRows = pinnedStatementRows(graph?.statements || []);
  // The facts panel is folded below the readable tables on every record but a source's. A map's
  // files are listed in their own open panel instead of inside the statements.
  const statementsFolded = type !== 'sources';
  const [graphPanel, featuresPanel] = await Promise.all([
    renderGraphStatementsPanel(type, item, { collapsed: statementsFolded, graph }),
    // Map layers get a table of the features that comprise them.
    isMap ? renderMapFeaturesTable(item, graph?.entityId) : '',
  ]);
  if (token !== renderSeq) return;
  if (type === 'register-interests') {
    els.results.innerHTML = renderRegisterInterestDetailPage(config, item, graphPanel);
    announce(`Loaded ${item.title || config.singular}.`);
    return;
  }
  // Maps render their own header (thumbnail beside the title), so the generic
  // hero would just duplicate the title — blank it for map detail pages.
  if (isMap) els.hero.innerHTML = '';
  // A person's page leads with their electoral career, then offices and the other facts held on
  // them, then the votes (folded, with a summary line), the sources and every fact (Browse review
  // C1: the 1,048-row votes table came first and the career started 7,787 px down on a phone).
  if (type === 'persons') {
    els.results.innerHTML = `
      <div class="browse-detail browse-detail--reader">
        ${renderDetailActions(config, item)}
        ${renderContributorDetailActions(type, item)}
        ${renderHeaderPanel(type, item, pinnedRows)}
        ${renderRelatedPanel(type, item)}
        ${votesPanel}
        ${sourcesPanel}
        ${graphPanel}
        ${renderLinksPanel(item, { collapsed: true })}
        ${renderTechnicalPanel(type, item)}
      </div>
    `;
    announce(`Loaded ${item.title || config.singular}.`);
    return;
  }
  els.results.innerHTML = `
    <div class="browse-detail browse-detail--reader${isMap ? ' browse-detail--map' : ''}">
      ${isMap ? renderMapHeaderPanel(item) : ''}
      ${renderDetailActions(config, item)}
      ${renderContributorDetailActions(type, item)}
      ${isMap && item['type'] === 'map' ? renderMapLicenceBlock(item) : ''}
      ${isMap ? '' : renderHeaderPanel(type, item, pinnedRows)}
      ${partyProfile ? renderPartyProfilePanels(item, partyProfile) : ''}
      ${contestPanel}
      ${areaResultsPanel}
      ${votesPanel}
      ${sourcesPanel}
      ${type === 'elections' ? renderGazetteElectionPanels(item) : ''}
      ${isMap ? renderLinksPanel(item) : ''}
      ${featuresPanel}
      ${statementsFolded && !partyProfile?.bodies?.length ? renderRelatedPanel(type, item) : ''}
      ${graphPanel}
      ${isMap ? '' : renderLinksPanel(item, { collapsed: true })}
      ${statementsFolded ? '' : renderRelatedPanel(type, item)}
      ${renderTechnicalPanel(type, item)}
    </div>
  `;
  announce(`Loaded ${item.title || config.singular}.`);
}

/** @param {EntityConfig} config @param {BrowseItem} item */
export function renderDetailActions(config, item) {
  const actions = [];
  if (item['interactiveUrl']) actions.push(`<a class="browse-btn browse-btn--primary" href="${escapeAttr(item['interactiveUrl'])}">${escapeHtml(config.action || 'Open in interactive map')}</a>`);
  if (!actions.length) return '';
  return `<div class="browse-actions">${actions.join('')}</div>`;
}

/** @param {string} type @param {BrowseItem} item */
export function renderContributorDetailActions(type, item) {
  if (!state.auth?.allowed) return '';
  const entityType = entityTypeForBrowseType(type);
  const entityId = item['id'] || item['key'] || item['slug'] || item['title'];
  if (!entityType || !entityId) return '';
  return `
    <div class="browse-actions browse-actions--contributor">
      <button type="button" class="contributor-btn contributor-btn--primary" data-contributor-action="edit-current">Propose edit</button>
      <button type="button" class="contributor-btn" data-contributor-action="submit-map">Submit map</button>
    </div>
  `;
}

// Tier 2 + 3: one header panel whose pinned facts are a projection of the
// entity's semantic statements when the record is graph-backed. Statement facts
// become the headline; the curated catalogue fields (and any other secondary
// metadata) move into a single "More fields" disclosure. When the record has no
// statements, the curated reader summary is the pinned fallback so non-graph
// items still get a header.
/** @param {string} type @param {BrowseItem} item @param {Json[][]} [pinnedRows] */
function renderHeaderPanel(type, item, pinnedRows = []) {
  // The curated facts lead (a person's dates and contests, an election's body, date and
  // constituencies) and the graph's pinned statements follow, where they add something. The
  // header used to switch wholesale to the statements once there were two, which hid the
  // curated facts in a closed "More fields" behind "Instance of: Person".
  // A row repeating the heading, or a statement a curated row already says, is left out
  // (headerRows: "Name: Gerry Adams" under "Gerry Adams"; "Member of political party" beside
  // "Parties", Browse review C2). A person's elected bodies come from their contests.
  const pinned = type === 'persons' ? pinnedRows.filter(([label]) => String(label).toLowerCase() !== 'elected body') : pinnedRows;
  const primary = dedupeRows(headerRows(readerSummaryRows(type, item), pinned, { title: readerTitle(type, item) }));
  const primaryLabels = summaryLabelSet(primary);
  const secondary = dedupeRows(metadataRows(type, item))
    .filter(([label, value]) => !isEmptyValue(value) && !primaryLabels.has(String(label).toLowerCase()));
  const summary = readerSummaryText(type, item);
  // The hero already shows the description; the same paragraph again under it was noise.
  const heroText = heroDescriptionForItem(type, item);
  const lede = summary && normalizeSearchQuery(summary) !== normalizeSearchQuery(heroText) ? summary : '';
  // An NI council round that holds only some of its divisions or wards says so before anything
  // else, on the election and on each of its results (data/elections/round-completeness.json).
  const completeness = type === 'elections' && item['completenessNote']
    ? `<p class="browse-note browse-completeness-note" role="note">${escapeHtml(item['completenessNote'])}</p>`
    : '';
  // O10 (owner, 29 Nov 2026): Northern Ireland's council results 1921-67 are under review, on the
  // election and on each of its results (the election-bodies registry's underReview).
  const electionKey = String(item['parentElectionKey'] || item['key'] || item['id'] || '');
  const review = type === 'elections' && electionUnderReview(item['bodySlug'] || electionKey.split('__')[0], item['date'] || electionKey.split('__')[1])
    ? `<p class="browse-note browse-review-note" role="note" data-limit="review">${escapeHtml(UNDER_REVIEW_TEXT.note)}</p>`
    : '';
  // A person's portrait, Civgraph's copy of a Wikimedia Commons file with its credit, beside the
  // facts (scripts/lib/person-portraits.mjs says who has one).
  const portraitShown = type === 'persons'
    ? portraitView(item['portrait'], item['name'] || item['title'], { dataOrigin: SITE.dataOrigin, prefix: PORTRAITS.prefix, width: PORTRAITS.widths.page })
    : null;
  return `
    <section class="browse-detail__panel browse-reader-summary${portraitShown ? ' browse-reader-summary--portrait' : ''}">
      <div class="browse-detail__body">
        ${portraitShown ? String(portrait(portraitShown, { className: 'browse-reader-summary__portrait' })) : ''}
        ${review}${completeness}
        ${lede ? `<p class="browse-reader-summary__lede">${escapeHtml(lede)}</p>` : ''}
        ${renderDefinitionRows(primary, 'browse-reader-facts')}
        ${renderBadges(item)}
        ${secondary.length ? renderMoreFields(secondary) : ''}
      </div>
    </section>
  `;
}

/** @param {Json[][]} rows @param {string} [label] */
function renderMoreFields(rows, label = 'More fields') {
  return `
    <details class="browse-more-fields">
      <summary>${escapeHtml(label)}</summary>
      ${renderDefinitionRows(rows)}
    </details>
  `;
}

/** @param {string} type @param {BrowseItem} item */
export function readerSummaryText(type, item) {
  // Facts, not sentences made from them (owner: no generated text on the site): the person's
  // parties and the party's "appears in 160 election summaries" repeated, in other words and
  // with other counts, the rows beside them (Browse review C2).
  if (type === 'elections') return item['description'] || '';
  if (type === 'persons' || type === 'parties') return '';
  if (type === 'sources') return item['description'] || joinList(item['downloads']?.slice(0, 2).map((/** @type {BrowseItem} */ link) => link['label'])) || '';
  return item['description'] || item['subtitle'] || '';
}

/** @param {string} type @param {BrowseItem} item */
function readerSummaryRows(type, item) {
  if (type === 'elections') {
    if (item['entryKind'] && item['entryKind'] !== 'election') {
      return [
        ['Entry type', resultKindLabel(item['resultKind'] || item['entryKind'])],
        ['Election', item['parentTitle']],
        ['Date', formatDate(item['date'])],
        ['Geography', item['geography']],
        ['Result', item['resultName']]
      ];
    }
    return [
      ['Body', item['body']],
      ['Date', formatDate(item['date'])],
      ['Geography', item['geography']],
      ['Constituencies', item['totalConstituencies']]
    ];
  }
  if (type === 'parties') {
    return [
      ['Name', item['title'] || item['canonicalName']],
      ['Short name', item['shortName']],
      // The years alone: the subtitle also repeats the short name and the count of elections.
      ['Years', yearSpan(item['firstYear'], item['lastYear'])],
      ['Spellings on ballot papers', normalizeArray(item['observedNames']).length || null],
      ['Candidacies', item['occurrenceCount']]
    ];
  }
  if (type === 'persons') {
    return [
      ['Name', item['name'] || item['title']],
      ['Formal name', joinList(item['formalNames']?.map((/** @type {BrowseItem} */ entry) => entry['name']))],
      ['Born', circaText(formatDate(item['born']), item['bornApprox'], item['bornApproxTo'])],
      ['Died', circaText(formatDate(item['died']), item['diedApprox'], item['diedApproxTo'])],
      // A reference work's short phrase (How Ireland Voted 2020), cited in the Occupation table below.
      ['Occupation', joinList(item['occupations']?.map((/** @type {BrowseItem} */ entry) => entry['occupation']))],
      // Only from a source, each cited below the record's tables (scripts/lib/person-gender.mjs).
      ['Gender', genderLabel(item['gender']) || null],
      ['Years', yearSpan(item['firstYear'], item['lastYear'])],
      ['Parties', joinList(item['parties']?.slice(0, 5).map((/** @type {BrowseItem} */ party) => party['name']))],
      ['Elected to', joinList(personElectedBodies(item, slugify))],
      // The rows of the Contests table below, so the two counts agree (Browse review C2).
      ['Contests', normalizeArray(item['elections']).length || item['totals']?.stood],
      ['Elected', normalizeArray(item['elections']).length ? normalizeArray(item['elections']).filter((row) => row && row.elected === true).length : item['totals']?.elected]
    ];
  }
  if (type === 'offices') {
    return [
      ['Office', item['title']],
      ['Institution', item['institution']],
      ['Jurisdiction', item['jurisdiction']],
      ['Kind', item['kind']],
      ['Party', item['party']],
      ['Existed', item['existed']],
      ['Holders recorded', item['holderCount']],
      ['Years', yearRange(item['firstYear'], item['lastYear'])]
    ];
  }
  if (type === 'sources') {
    return [
      ['Type', sourceTypeLabel(item['type'])],
      ['Category', item['category']],
      ['Provider', joinList(item['provider'])],
      // Facts of its own kind of source: a minute book's council and archive reference.
      ...normalizeArray(item['facts']).map((fact) => [fact.label, fact.value]),
      [item['dateDisplay'] ? 'Dates' : 'Date', item['dateDisplay'] || formatDate(item['date'])],
      ['Licence', licenceText(item['license'])],
      ['Permission', item['permission']],
      ['Publication status', publicationStatusLabel(item['publicationStatus'])]
    ];
  }
  return [
    ['Category', item['category']],
    ['Group', item['group']],
    ['Status', statusLabel(item['status'])]
  ];
}


/**
 * The entry's sources, each once, at the foot of the page (Browse review C8): the edition's
 * documents and pages, linked, with their dates.
 * @param {BrowseItem} item
 */
export function renderRegisterSourcePanel(item) {
  const sources = registerSources(item);
  if (!sources.length) return '';
  return `
    <section class="browse-detail__panel browse-sources-panel">
      <h2>Sources</h2>
      <ol class="browse-citation-list">${sources.map((source) => `<li>${source.url
        ? `<a href="${escapeAttr(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.title)}</a>`
        : escapeHtml(source.title)}${source.format || source.date ? ` <small class="browse-muted">(${escapeHtml([source.format, formatDate(source.date)].filter(Boolean).join(', '))})</small>` : ''}</li>`).join('')}</ol>
    </section>
  `;
}

// Curated secondary fields for a record, as data. The header panel pins the
// headline subset and tucks the rest behind its "More fields" disclosure.
/** @param {string} type @param {BrowseItem} item */
function metadataRows(type, item) {
  // Only facts a reader asks about: the pipeline's own state (matched and unmatched counts, parent
  // keys, record kinds, extraction methods, duplicate rows merged) is not shown (Browse review C3).
  const rows = [
    ['Keywords', joinList(item['keywords'])]
  ];
  if (type === 'elections') {
    if (item['entryKind'] && item['entryKind'] !== 'election') {
      rows.push(['Local body', item['localBody']]);
    }
  } else if (type === 'parties') {
    rows.push(
      ['Spellings on ballot papers', joinList(item['observedNames']?.slice(0, 30))]
    );
  } else if (type === 'register-interests') {
    rows.push(
      ['Earliest declaration', formatDate(item['earliestDeclaration'])],
      ['Latest declaration', formatDate(item['latestDeclaration'])],
      ['Parties', joinList(item['parties'])]
    );
  }
  return rows;
}

/**
 * @param {string} type
 * @param {BrowseItem} item
 */
function renderRelatedPanel(type, item) {
  if (type === 'elections') return renderElectionRelated(item);
  if (type === 'parties') return renderSimpleTable('Linked Elections', ['Date', 'Election', 'Stood', 'Seats', 'Votes'], byDate(item['relatedElections']), (row) => [
    formatDate(row['date']),
    row['key']
      ? `<a href="#/elections/${encodeURIComponent(electionSlug(row['key']))}" data-browse-link>${escapeHtml(row['title'])}</a>`
      : row['interactiveUrl'] ? `<a href="${escapeAttr(row['interactiveUrl'])}">${escapeHtml(row['title'])}</a>` : escapeHtml(row['title']),
    // A 0 beside seats won is a figure the summary did not carry (unopposed returns, older
    // files with no candidate counts), not a real zero: "Stood 0, Seats 1" read as nonsense.
    knownCount(row['stood'], Number(row['seats']) > 0),
    knownCount(row['seats'], false),
    knownCount(row['votes'], Number(row['seats']) > 0 || Number(row['stood']) > 0)
  ]);
  // The election and the constituency open their Browse pages (the constituency is that
  // contest's result); the map link sits beside them rather than being the only way on.
  if (type === 'persons') {
    // Votes and share only where the record has some: most pre-1832 contests have neither.
    const withVotes = normalizeArray(item['elections']).some((row) => Number(row.firstPrefs) > 0);
    const withShare = normalizeArray(item['elections']).some((row) => Number.isFinite(Number(row.share)) && row.share !== null && row.share !== undefined);
    const headers = ['Date', 'Election', 'Party', { label: 'As printed', className: 'browse-col-printed' }, 'Constituency', 'Result', ...(withVotes ? ['Votes'] : []), ...(withShare ? ['Share'] : []), 'Map'];
    return renderPersonNotes(item) + renderSimpleTable('Contests', headers, byDate(item['elections']), (row) => [
      formatDate(row['date']),
      row['key'] ? `<a href="#/elections/${encodeURIComponent(electionSlug(row['key']))}" data-browse-link>${escapeHtml(row['title'])}</a>` : escapeHtml(row['title']),
      (row['party'] && row['party'] !== NO_LABEL ? partyLinkHtml(row['party'], undefined, row) : noLabelHtml()) + partyInferredHtml(row),
      escapeHtml(printedLabelText(row)),
      (row['key'] && row['constituency']
        ? `<a href="#/elections/${encodeURIComponent(contestSlug(row['key'], row['constituency']))}" data-browse-link>${escapeHtml(row['constituency'])}</a>`
        : escapeHtml(row['constituency'] || '')) + printedNameHtml(row['nameAsPrinted'], item['name']),
      escapeHtml(contestOutcome(row)),
      ...(withVotes ? [Number(row['firstPrefs']) > 0 ? formatNumber(row['firstPrefs']) : candidateReturnWithoutPoll(row) === 'unopposed' ? 'Unopposed' : '&ndash;'] : []),
      ...(withShare ? [row['share'] !== null && row['share'] !== undefined && row['share'] !== '' ? `${Number(row['share']).toFixed(1)}%` : '&ndash;'] : []),
      row['interactiveUrl'] ? `<a href="${escapeAttr(row['interactiveUrl'])}" aria-label="${escapeAttr(`Open ${row['title'] || 'election'} on the map`)}">Open map</a>` : ''
    ], { before: printedLabelsToggleHtml() })
    // Offices held and party affiliation over time (the facts model, each fact cited).
    + renderPersonOfficesPanel(item)
    + renderPersonHonoursPanel(item)
    + renderAffiliationTimelinePanel(item)
    + renderSimpleTable('Seats in the Commons (History of Parliament)', ['Constituency', 'Held'], item['seatsHeld'] || [], (row) => [
    escapeHtml(row['constituency'] || ''),
    row['source'] ? `<a href="${escapeAttr(row['source'])}" rel="noopener">${escapeHtml(row['dates'] || '')}</a>` : escapeHtml(row['dates'] || '')
  ])
    // Offices and family from a published reference work (Boylan's Dictionary of Irish
    // Biography): facts only, each with its citation. Seats the election results above
    // already show are not repeated here.
    + renderSimpleTable('Offices held', ['Office', 'Held', 'Source'], item['officesHeld'] || [], (row) => [
      escapeHtml([row['office'], row['constituency']].filter(Boolean).join(', ')),
      escapeHtml(formatHeldYears(row)),
      escapeHtml(row['source'] || '')
    ])
    // The occupation a reference work gives (How Ireland Voted 2020, Appendix B): its own short phrase, cited.
    + renderSimpleTable('Occupation', ['Occupation', 'Source'], item['occupations'] || [], (row) => [
      escapeHtml(row['occupation'] || ''),
      escapeHtml(row['source'] || '')
    ])
    // The formal name an official notice printed where the person is shown by a familiar one.
    + renderSimpleTable('Names in official notices', ['Name', 'Source'], item['formalNames'] || [], (row) => [
      escapeHtml(row['name'] || ''),
      row['url'] ? `<a href="${escapeAttr(row['url'])}" rel="noopener">${escapeHtml(row['source'] || '')}</a>` : escapeHtml(row['source'] || '')
    ])
    + renderSimpleTable('Family', ['Relation', 'Person', 'Source'], item['relatives'] || [], (row) => [
      escapeHtml(row['relation'] ? row['relation'].charAt(0).toUpperCase() + row['relation'].slice(1) : ''),
      row['slug'] ? `<a href="#/persons/${encodeURIComponent(row['slug'])}" data-browse-link>${escapeHtml(row['name'] || row['slug'])}</a>` : escapeHtml(row['name'] || ''),
      escapeHtml(row['source'] || '')
    ]) + (item['historyOfParliament']?.length
    // The member's biography in the History of Parliament, cited and linked; the Trust's
    // text is not reproduced. Born and died in the overview come from these pages.
    ? renderSimpleTable('History of Parliament', ['Volume', 'Biography'], item['historyOfParliament'], (row) => [
      escapeHtml([row['title'], row['edition']].filter(Boolean).join(', ')),
      `<a href="${escapeAttr(row['url'])}" rel="noopener">${escapeHtml(row['heading'] || row['url'])}</a>`
    ])
    : '') + (item['officialProfiles']?.length
    // The person's own record with the Houses of the Oireachtas, the NI Assembly, the UK
    // Parliament, Democracy Club and Wikidata: the ids that identify them across elections.
    ? renderSimpleTable('Official records', ['Source', 'Record', 'Licence'], item['officialProfiles'], (row) => [
      escapeHtml(row['source'] || ''),
      `<a href="${escapeAttr(row['url'])}" target="_blank" rel="noopener noreferrer">${escapeHtml(row['label'] || row['url'])}</a>`,
      escapeHtml(row['licence'] || '')
    ])
    : '')
    // Where the dates of birth and death come from, whether or not the person has an official
    // record: a reference work's date (Boylan, Elliott & Flackes) is cited with its second sources.
    // "Date of birth: Dictionary of Irish Biography (via Wikidata)." (core's life-dates module).
    + lifeDateNotes(item).map((note) => `<p class="browse-supporting-note">${lifeNoteHtml(note)}</p>`).join('')
    // Where the gender comes from: each source, linked where it has a page.
    + (normalizeArray(item['genderCitations']).length
      ? `<p class="browse-supporting-note">Gender: ${normalizeArray(item['genderCitations']).map((/** @type {BrowseItem} */ c) => (c['url']
        ? `<a href="${escapeAttr(c['url'])}" rel="noopener">${escapeHtml(c['label'] || c['url'])}</a>`
        : escapeHtml(c['label'] || ''))).join('; ')}.</p>`
      : '');
  }
  if (type === 'register-interests') return renderRegisterInterestRelated(item);
  if (type === 'maps') return renderMapVariants(item);
  if (type === 'offices') return renderOfficeHoldersPanel(item);
  return '';
}

/**
 * @param {BrowseItem} item
 * @param {{ collapsed?: boolean }} [options]
 */
function renderLinksPanel(item, options = {}) {
  // Tier 3: references are citations and now live on the statements that use
  // them, so this panel lists only the actual downloadable artifacts.
  // De-duplicate by URL so a file listed as both a download and a source file
  // (the common case) appears once; the first occurrence keeps its type label.
  /** Type, label and URL of each file. @type {Array<[string, Json, Json]>} */
  const rows = [];
  const seenUrls = new Set();
  const pushRow = (/** @type {string} */ type, /** @type {Json} */ label, /** @type {Json} */ url) => {
    if (url && seenUrls.has(url)) return;
    if (url) seenUrls.add(url);
    rows.push([type, label, url]);
  };
  // A source gone from its publisher links its archived copy, then its original address, no
  // longer available (scripts/lib/source-availability.mjs sourceAvailabilityLinks).
  const original = safeExternalUrl(item['originalUrl']);
  if (item['url']) pushRow('Source link', `${item['title'] || item['name'] || item['url']}${original ? ` (${CITATION_LINK_WORDS.archivedCopy})` : ''}`, item['url']);
  if (original) pushRow('Source link', CITATION_LINK_WORDS.deadOriginal, original);
  if (item['sourceUrl']) pushRow('Source link', item['sourceTitle'] || item['sourceUrl'], item['sourceUrl']);
  if (item['archiveItemUrl']) pushRow('Source link', 'Internet Archive', item['archiveItemUrl']);
  for (const link of item['downloads'] || []) pushRow('Download', [link.label, megabytesText(link.size)].filter(Boolean).join(', '), link.url);
  for (const link of item['sourceFiles'] || []) pushRow('Source file', link.label, link.url);
  if (!rows.length) return '';
  const body = `
    <div class="browse-table-wrap" tabindex="0" role="region" aria-label="${escapeAttr('Downloads and files')}">
      <table class="browse-table browse-table--compact">
        <caption class="visually-hidden">Related links</caption>
        <thead><tr><th scope="col">Type</th><th scope="col">Label</th><th scope="col">Link</th></tr></thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td>${escapeHtml(row[0])}</td>
              <td>${escapeHtml(row[1] || '')}</td>
              <td>${row[2] ? `<a href="${escapeAttr(row[2])}" target="_blank" rel="noopener noreferrer">${escapeHtml(row[2])}</a>` : ''}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
  if (options.collapsed) {
    return renderCollapsiblePanel('Downloads & files', body, `${formatNumber(rows.length)} ${rows.length === 1 ? 'file' : 'files'}`, {
      className: 'browse-detail__panel--supporting'
    });
  }
  return renderTablePanel('Downloads & files', ['Type', 'Label', 'Link'], rows.map((row) => [
    escapeHtml(row[0]),
    escapeHtml(row[1] || ''),
    row[2] ? `<a href="${escapeAttr(row[2])}" target="_blank" rel="noopener noreferrer">${escapeHtml(row[2])}</a>` : ''
  ]));
}
