// Browse's semantic-graph statements and citations panels, and the /_api/graph readers; moved verbatim
// from browse.js (refactor R8c, 5 Dec 2026).
import { escapeHtml } from '../pkg/core/src/html.js';
import { slugify } from '../pkg/core/src/format.js';
import { citationLinkOrder } from '../pkg/core/src/link-health.mjs';
import { sourceKindLabels } from '../pkg/registries/src/browser/source-kind-labels.mjs';
import {
  groupElectionSources, isCompiledInReference, orderStatements, publicReferences, qualifierText, repairText,
} from './record-model.js';
import { contestCitationsUrl, electionCitationsUrl, graphByBrowseKeysUrl, graphEntityUrl, graphRelatedUrl, graphSearchUrl, graphSlugUrl, personCitationsUrl } from './browse-api.js';
import { state } from './context.js';
import { loadJson } from './data.js';
import { contestSlug, fetchJsonOrNull, isContestItem } from './elections.js';
import { renderDownloadStatementGroup } from './maps.js';
import { renderCollapsiblePanel, renderInlineTable, renderTablePanel } from './tables.js';
import { countText, escapeAttr, formatDate, formatNumber, normalizeArray } from './util.js';
import { isSearchPreviewEnabled } from '../assets/ui/search-preview-flag.js';
/**
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').Json} Json
 * @typedef {import('./browse-types.js').GraphStatementGroup} GraphStatementGroup
 * @typedef {import('./browse-types.js').GraphRelated} GraphRelated
 * @typedef {import('./browse-types.js').ApiV1GraphEntity} ApiV1GraphEntity
 */

const GRAPH_STATEMENT_PROPERTY_ORDER = [
  'cg:property:name',
  'cg:property:date',
  'cg:property:year',
  'cg:property:instance-of',
  'cg:property:register-record',
  'cg:property:declared-interest',
  'cg:property:has-candidature',
  'cg:property:stood-in-election',
  'cg:property:has-contest',
  'cg:property:contest-in-election',
  'cg:property:contest',
  'cg:property:candidate',
  'cg:property:member-of-political-party',
  'cg:property:subsidiary-of',
  'cg:property:has-subsidiary',
  'cg:property:appeared-in-election',
  'cg:property:elected-body',
  'cg:property:political-office',
  'cg:property:constituency',
  'cg:property:source'
];

// Properties pinned into the header as "at a glance" facts, in display order.
// Deliberately the concise, identifying statements — not the bulky relational
// lists (candidatures, register records) that belong in the statement body.
// Not "instance of": the kicker above the title already says what the record is, and as the
// first header row ("Instance of: Person") it pushed the useful facts down.
const GRAPH_HEADER_PINNED_PROPERTIES = [
  'cg:property:political-office',
  'cg:property:member-of-political-party',
  'cg:property:elected-body',
  'cg:property:constituency',
  'cg:property:date'
];

// Statement properties that are maintenance/system wiring rather than facts a
// lay reader needs up front (URLs, file-format records). They render inside a
// collapsed sub-section of the Semantic statements panel.
const GRAPH_TECHNICAL_PROPERTIES = new Set([
  'cg:property:interactive-url',
  'cg:property:browse-url',
  'cg:property:source-file',
  'cg:property:download'
]);

/**
 * @param {string} type
 * @param {BrowseItem} item
 * @param {{ graph?: Json, fileLinks?: Json[], collapsed?: boolean }} [options]
 */
export async function renderGraphStatementsPanel(type, item, options = {}) {
  let graph = options.graph;
  if (graph === undefined) {
    try {
      graph = await loadGraphStatementsForBrowseItem(type, item);
    } catch (error) {
      console.warn('Graph statements could not be loaded for Browse detail page.', error);
      return '';
    }
  }
  const fileLinks = options.fileLinks || [];
  const statements = graph?.statements || [];
  if (!statements.length && !fileLinks.length) return '';
  // The browse= answer carries the entity's summary: asking entity= for it again fetched the same
  // 117 KB a second time (Browse review G2).
  const entitySummary = graph?.summary || (graph?.entityId ? await loadGraphEntitySummary(graph.entityId) : null);
  const groups = groupGraphStatements(statements);
  // ?graph=1: the entity route otherwise opens the Browse record, which is this page.
  const entityHref = entitySummary?.slug ? `#/entities/${encodeURIComponent(graph.entityId)}?graph=1` : '';
  const body = `
    <div class="browse-detail__body browse-graph">
      <div class="browse-graph__summary">
        <span>${formatNumber(statements.length)} ${statements.length === 1 ? 'fact' : 'facts'}</span>
        ${entityHref ? `<a href="${escapeAttr(entityHref)}" data-browse-link>What else refers to this</a>` : ''}
      </div>
      ${renderStatementGroups(groups, fileLinks)}
    </div>
  `;
  // "All facts and sources", not "Semantic statements": the panel is every fact the graph holds
  // about the record with the source of each, and readers do not know the data-model term.
  if (options.collapsed) {
    return renderCollapsiblePanel('All facts and sources', body, `${formatNumber(statements.length)} ${statements.length === 1 ? 'fact' : 'facts'}, each with its source`, {
      className: 'browse-graph-panel browse-detail__panel--supporting'
    });
  }
  return `
    <section class="browse-detail__panel browse-graph-panel">
      <h2>All facts and sources</h2>
      ${body}
    </section>
  `;
}

// Render statement groups with maintenance/system properties (URLs, file-format
// records) tucked into a collapsed sub-section, so the lay-relevant statements
// lead and the technical wiring stays available but out of the way. Downloadable
// files are folded in as their own "Downloads & files" statement group.
/**
 * @param {GraphStatementGroup[]} groups
 * @param {Json[]} [fileLinks]
 */
export function renderStatementGroups(groups, fileLinks = []) {
  const primary = groups.filter((group) => !GRAPH_TECHNICAL_PROPERTIES.has(group.propertyId));
  const technical = groups.filter((group) => GRAPH_TECHNICAL_PROPERTIES.has(group.propertyId));
  const visiblePrimary = primary.slice(0, 10);
  const hiddenPrimary = Math.max(0, primary.length - visiblePrimary.length);
  return `
    <div class="browse-graph__groups">
      ${visiblePrimary.map(renderGraphStatementGroup).join('')}
      ${fileLinks.length ? renderDownloadStatementGroup(fileLinks) : ''}
    </div>
    ${hiddenPrimary ? `<p class="browse-graph__more">${formatNumber(hiddenPrimary)} further statement groups are available in the generated graph data.</p>` : ''}
    ${technical.length ? `
      <details class="browse-more-fields browse-graph-technical">
        <summary>Addresses and files</summary>
        <div class="browse-graph__groups">
          ${technical.map(renderGraphStatementGroup).join('')}
        </div>
      </details>
    ` : ''}
  `;
}

/**
 * @param {GraphStatementGroup} group
 */
function renderGraphStatementGroup(group) {
  // In time order, as the tables above them (Browse review D1).
  const ordered = orderStatements(group.statements);
  const visibleStatements = ordered.slice(0, 12);
  const hiddenCount = Math.max(0, ordered.length - visibleStatements.length);
  return `
    <div class="browse-graph-group">
      <h3 class="browse-graph-group__property">${escapeHtml(group.label)}</h3>
      <div class="browse-graph-group__values">
        ${visibleStatements.map(renderGraphStatement).join('')}
        ${hiddenCount ? `<div class="browse-graph-statement browse-graph-statement--more">+ ${formatNumber(hiddenCount)} more</div>` : ''}
      </div>
    </div>
  `;
}

/**
 * One fact: its value, its qualifiers formatted (numbers with separators, dates as the site writes
 * them, results worded as the Contests table words them), and its sources, each once, without
 * Civgraph's own indexes (Browse review D1).
 * @param {BrowseItem} statement
 */
function renderGraphStatement(statement) {
  const qualifiers = normalizeArray(statement['qualifiers'])
    .map((qualifier) => qualifierText(qualifier, { formatNumber, formatDate, statement }))
    .filter((entry) => entry !== null)
    .slice(0, 8);
  const all = normalizeArray(statement['references']);
  const references = publicReferences(all).slice(0, 4);
  const shownOf = publicReferences(all).length;
  const omittedReferences = Math.max(0, shownOf - references.length);
  const onlyCompiled = !references.length && all.some(isCompiledInReference);
  return `
    <div class="browse-graph-statement">
      <div class="browse-graph-statement__value">${graphStatementValueHtml(statement)}</div>
      ${qualifiers.length ? `
        <div class="browse-graph-statement__qualifiers">
          ${qualifiers.map((entry) => `<span><b>${escapeHtml(entry.label)}</b> ${escapeHtml(entry.value)}</span>`).join('')}
        </div>
      ` : ''}
      ${(references.length || omittedReferences || onlyCompiled) ? `
        <div class="browse-graph-statement__references">
          ${references.map(graphReferenceHtml).join('')}
          ${omittedReferences ? `<span>+ ${formatNumber(omittedReferences)} more</span>` : ''}
          ${onlyCompiled ? '<span class="browse-muted">Sources: see the Sources panel</span>' : ''}
        </div>
      ` : ''}
    </div>
  `;
}

/**
 * @param {BrowseItem} statement
 */
export function graphStatementValueText(statement) {
  const text = repairText(statement['valueLabel'] || statement['valueText'] || statement['valueId'] || '');
  // Dates as everywhere else on the site ("29 Nov 2024", not "2024-11-29").
  if (/^\d{4}-\d{2}(-\d{2})?$/.test(text)) return formatDate(text);
  // A register record's label ends in its ISO date ("Gerry Adams - Assembly - 2010-03-09").
  return text.replace(/ - (\d{4}-\d{2}-\d{2})$/, (_m, date) => ` – ${formatDate(date)}`).replace(/ - /g, ' – ');
}

// Render a statement value as a link to the value's own entity page when the
// value is itself an entity (provider, elected body, instance-of, source file,
// …). That page lists every other entity sharing the value via its reverse
// statements — i.e. "show me everything else with this value". Literal values
// (free-text dates, categories) have no entity page yet, so they stay plain.
// Entity kinds that have a page: the id namespaces the graph's entity index covers
// (build-semantic-graph.mjs). Candidatures, entity types, source files and register
// interests are values in statements but have no index entry, so a link to them always
// landed on "Entity not found"; they are shown as text instead.
const LINKABLE_ENTITY_KINDS = new Set([
  'body', 'contest', 'date-month', 'date-year', 'election', 'feature-group', 'geographic-feature',
  'map-category', 'map-layer', 'office', 'party', 'person', 'provider', 'register-record', 'source'
]);

/**
 * @param {unknown} id
 */
export function isLinkableEntityId(id) {
  const match = /^cg:([a-z-]+):/.exec(String(id || ''));
  return Boolean(match && LINKABLE_ENTITY_KINDS.has(/** @type {string} */ (match[1])));
}

/**
 * @param {BrowseItem} statement
 */
function graphStatementValueHtml(statement) {
  const value = graphStatementValueText(statement);
  if (!value) return '';
  if (statement['valueType'] === 'entity' && statement['valueId'] && isLinkableEntityId(statement['valueId'])) {
    return `<a href="#/entities/${encodeURIComponent(statement['valueId'])}" data-browse-link>${escapeHtml(value)}</a>`;
  }
  return escapeHtml(value);
}

/**
 * @param {BrowseItem} reference
 */
function graphReferenceLabel(reference) {
  return [reference['sourceTitle'] || reference['sourceRecordId'] || reference['sourceKind'] || 'Source', formatDate(reference['date'])].filter(Boolean).join(', ');
}


/**
 * One reference of a fact: the source, linked where it has a URL.
 * @param {BrowseItem} reference
 */
function graphReferenceHtml(reference) {
  const label = escapeHtml(repairText(graphReferenceLabel(reference)));
  const url = safeExternalUrl(reference['sourceUrl']);
  return url ? `<span><a href="${escapeAttr(url)}" target="_blank" rel="noopener noreferrer">${label}</a></span>` : `<span>${label}</span>`;
}

/**
 * An http(s) URL, or '' for anything else (a citation URL is data, never a javascript: link).
 * @param {unknown} value
 */
export function safeExternalUrl(value) {
  const text = String(value || '').trim();
  return /^https?:\/\//i.test(text) ? text : '';
}

/** What a citation's `kind` is called on the page: the source-kinds registry (data/registries/source-kinds.json). */
const CITATION_KIND_LABELS = sourceKindLabels;

/**
 * One original source of a result: its title (or its site, when the provenance names only a URL),
 * linked where it has one, then its publisher and the kind of source.
 * @param {BrowseItem} citation
 */
function citationHtml(citation) {
  // A link the link review found dead (urlDead) shows its archived copy first and the original
  // struck through; a working one keeps its archived copy after it (link-health.mjs citationLinkOrder).
  const at = citationLinkOrder({ url: safeExternalUrl(citation['url']), archiveUrl: safeExternalUrl(citation['archiveUrl']), urlDead: citation['urlDead'] });
  const url = at.main || at.deadOriginal || '';
  const host = citation['host'] || (url ? url.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0] : '');
  const title = String(citation['title'] || '').trim() || host || 'Source';
  const link = (/** @type {string} */ href, /** @type {string} */ text) => `<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)}</a>`;
  const label = (at.main ? link(at.main, title) : escapeHtml(title)) + (at.mainIsArchive ? ` <small class="browse-muted">(${escapeHtml(CITATION_LINK_WORDS.archivedCopy)})</small>` : '');
  const after = (at.archive ? ` <small class="browse-muted">(${link(at.archive, CITATION_LINK_WORDS.archivedCopy)})</small>` : '')
    + (at.deadOriginal ? ` <small class="browse-muted" data-link="dead"><s>${link(at.deadOriginal, CITATION_LINK_WORDS.deadOriginal)}</s></small>` : '');
  const publisher = citation['publisher'] && !title.includes(String(citation['publisher'])) ? ` &ndash; ${escapeHtml(citation['publisher'])}` : '';
  const kind = Object.hasOwn(CITATION_KIND_LABELS, String(citation['kind'])) ? CITATION_KIND_LABELS[String(citation['kind'])] : '';
  const drawerBtn = isSearchPreviewEnabled()
    ? `<button type="button" class="cg-source-trigger" data-source-drawer data-source-title="${escapeAttr(title)}" data-source-publisher="${escapeAttr(String(citation['publisher'] || ''))}" data-source-url="${escapeAttr(at.main || url)}" data-source-archive-url="${escapeAttr(at.archive || safeExternalUrl(citation['archiveUrl']))}" data-source-kind="${escapeAttr(String(kind || ''))}">Details</button>`
    : '';
  return `${label}${after}${publisher}${kind ? ` <small class="browse-muted">(${escapeHtml(kind)})</small>` : ''}${drawerBtn}`;
}

/** The words around a citation's archived copy and dead original (data/i18n/strings/browse.txt). */
export const CITATION_LINK_WORDS = Object.freeze({ archivedCopy: 'archived copy', deadOriginal: 'original link, no longer available' });

/** The line under every Sources panel: Civgraph compiled the record, the sources above hold it. */
const COMPILED_IN_NOTE = '<p class="browse-note">Compiled in Civgraph&rsquo;s election records from the sources above. Each contest page lists the sources for that contest.</p>';

/**
 * The original sources of a record's results (QA H5): a contest's citations, an election's
 * sources with how many of its contests each covers, or the sources of each contest a person
 * stood in. From /_api/elections?view=citations (the records database's citations table,
 * built from data/database/election-provenance.json). Nothing renders when none are found.
 * @param {string} type
 * @param {BrowseItem} item
 */
export async function renderOriginalSourcesPanel(type, item) {
  if (type === 'elections' && isContestItem(type, item)) {
    const name = item['constituency'] || item['sourceResultName'] || item['resultName'];
    if (!name) return '';
    const data = await fetchJsonOrNull(contestCitationsUrl(item['parentElectionKey'], name));
    const citations = normalizeArray(data?.citations);
    if (!citations.length) return '';
    return `
      <section class="browse-detail__panel browse-sources-panel">
        <h2>Sources</h2>
        <ol class="browse-citation-list">${citations.map((citation) => `<li>${citationHtml(citation)}</li>`).join('')}</ol>
        ${COMPILED_IN_NOTE.replace(' Each contest page lists the sources for that contest.', '')}
      </section>
    `;
  }
  // An election (not a grouped year of council rounds, whose councils each have their page).
  if (type === 'elections' && (item['entryKind'] || 'election') === 'election' && item['key'] && !normalizeArray(item['councils']).length) {
    const data = await fetchJsonOrNull(electionCitationsUrl(item['key']));
    // One row a source: the pages of one site, one a contest, are one row (Browse review C5).
    const sources = groupElectionSources(normalizeArray(data?.sources));
    if (!sources.length) return '';
    const total = Number(data?.contests) || 0;
    const many = total > 1;
    const rows = sources.map((source) => [citationHtml(source), ...(many ? [`${formatNumber(Math.min(total, source.contests))} of ${formatNumber(total)}`] : [])]);
    // An explanation, in the plain note style, not the warning one (Browse review I3).
    const intro = many ? '<p class="browse-supporting-note">The sources the results of this election are taken from, and how many of its contests each covers.</p>' : '';
    return renderTablePanel('Sources', ['Source', ...(many ? ['Contests'] : [])], rows, { before: intro })
      .replace(/<\/section>\s*$/, `${COMPILED_IN_NOTE}</section>`);
  }
  if (type === 'persons' && item['id']) {
    const data = await fetchJsonOrNull(personCitationsUrl(String(item['id'])));
    const candidacies = normalizeArray(data?.candidacies);
    if (!candidacies.length) return '';
    const titles = new Map(normalizeArray(item['elections']).map((row) => [row.key, row]));
    const rows = [...candidacies]
      .sort((a, b) => String(titles.get(b.electionKey)?.date || b.electionKey).localeCompare(String(titles.get(a.electionKey)?.date || a.electionKey)))
      .map((row) => {
        const election = titles.get(row.electionKey);
        const label = `${election?.title || row.electionKey}${row.constituency ? `: ${row.constituency}` : ''}`;
        return [
          `<a href="#/elections/${encodeURIComponent(contestSlug(row.electionKey, row.constituency))}" data-browse-link>${escapeHtml(label)}</a>`,
          normalizeArray(row.citations).map(citationHtml).join('; '),
        ];
      });
    return renderCollapsiblePanel('Sources', `
      <div class="browse-detail__body">
        ${renderInlineTable('Sources of each contest', ['Contest', 'Source'], rows)}
        ${COMPILED_IN_NOTE.replace('Each contest page lists the sources for that contest.', 'Each contest links to its page.')}
      </div>`, `${formatNumber(rows.length)} of ${countText(normalizeArray(item['elections']).length || rows.length, 'contest')} cite a source`, { open: false, className: 'browse-sources-panel' });
  }
  return '';
}

/**
 * @param {Json[]} statements
 * @returns {GraphStatementGroup[]}
 */
export function groupGraphStatements(statements) {
  const byProperty = new Map();
  for (const statement of statements) {
    const key = statement.propertyId || 'unknown';
    if (!byProperty.has(key)) {
      byProperty.set(key, {
        propertyId: key,
        label: statement.propertyLabel || key,
        statements: []
      });
    }
    byProperty.get(key).statements.push(statement);
  }
  return [...byProperty.values()]
    .sort((a, b) => graphPropertyRank(a.propertyId) - graphPropertyRank(b.propertyId) || a.label.localeCompare(b.label));
}

/**
 * @param {string} propertyId
 */
function graphPropertyRank(propertyId) {
  const index = GRAPH_STATEMENT_PROPERTY_ORDER.indexOf(propertyId);
  return index === -1 ? 999 : index;
}

// Project an entity's statements into a short list of header facts. Each pinned
// property contributes one row (its label and a compact summary of its values),
// so the header is a view over the statement store rather than a separate
// authored field list.
/**
 * @param {Json} statements
 * @param {number} [limit]
 */
export function pinnedStatementRows(statements, limit = 6) {
  if (!Array.isArray(statements) || !statements.length) return [];
  const byProperty = new Map();
  for (const group of groupGraphStatements(statements)) byProperty.set(group.propertyId, group);
  const rows = [];
  for (const propertyId of GRAPH_HEADER_PINNED_PROPERTIES) {
    const group = byProperty.get(propertyId);
    if (!group) continue;
    const value = summarizeStatementValues(group.statements);
    if (!value) continue;
    rows.push([group.label, value]);
    if (rows.length >= limit) break;
  }
  return rows;
}

/**
 * @param {Json[]} statements
 * @param {number} [max]
 */
function summarizeStatementValues(statements, max = 3) {
  /** @type {string[]} */
  const values = [];
  for (const statement of statements) {
    const text = graphStatementValueText(statement);
    if (text && !values.includes(text)) values.push(text);
  }
  if (!values.length) return '';
  const shown = values.slice(0, max);
  const extra = values.length - shown.length;
  return extra > 0 ? `${shown.join(', ')} +${formatNumber(extra)} more` : shown.join(', ');
}

/**
 * @param {Json[][]} rows
 */
export function dedupeRows(rows) {
  const seen = new Set();
  const out = [];
  for (const [label, value] of rows) {
    const key = String(label).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([label, value]);
  }
  return out;
}

/**
 * @param {string} type
 * @param {BrowseItem} item
 */
export async function loadGraphStatementsForBrowseItem(type, item) {
  const payload = await loadGraphForBrowseItem(type, item);
  return payload?.entityId ? { entityId: payload.entityId, statements: normalizeArray(payload.statements), summary: payload.summary || null } : null;
}

/**
 * THE GRAPH, FROM D1. A record page used to compute which of ~8,300 hash-bucketed lookup and
 * shard files held its keys (the browse and graph builds had to agree on the hash). Now one
 * request names the record's keys, and /_api/graph answers the entity and its statements.
 * @param {string} type
 * @param {BrowseItem} item
 */
async function loadGraphForBrowseItem(type, item) {
  const keys = graphBrowseKeys(type, item);
  if (!keys.length) return null;
  const params = new URLSearchParams();
  for (const key of keys.slice(0, 20)) params.append('browse', key);
  return loadGraphJson(graphByBrowseKeysUrl(params));
}

/**
 * @param {string} url
 * @returns {Promise<Json>}
 */
async function loadGraphJson(url) {
  state.graph.responses ||= new Map();
  if (!state.graph.responses.has(url)) {
    state.graph.responses.set(url, loadJson(url).catch((error) => {
      if (error.status !== 404) console.warn('Graph data could not be loaded.', error);
      return null;
    }));
  }
  return state.graph.responses.get(url);
}

/**
 * @param {string} entityId
 */
export async function loadGraphStatementsForEntity(entityId) {
  const payload = entityId ? await loadGraphJson(graphEntityUrl(entityId)) : null;
  return { entityId, statements: normalizeArray(payload?.statements) };
}

/**
 * @param {string} type
 * @param {BrowseItem} item
 */
function graphBrowseKeys(type, item) {
  const keys = [];
  for (const value of [item['slug'], item['id'], item['key'], item['title'], item['name']]) {
    if (!value) continue;
    keys.push(`${type}:${value}`);
    keys.push(`${type}:${slugify(value)}`);
  }
  return [...new Set(keys)];
}

/**
 * An entity id from a readable slug (or an id, which is its own key).
 * @param {string} slug
 */
export async function graphEntityIdForSlug(slug) {
  if (/^cg:/.test(slug)) return slug;
  const payload = await loadGraphJson(graphSlugUrl(slug));
  return payload?.entityId || '';
}

/**
 * @param {string} query
 */
export async function loadGraphEntitySearch(query) {
  const payload = await loadGraphJson(graphSearchUrl(query || ''));
  return { items: normalizeArray(payload?.items) };
}

/**
 * @param {string} entityId
 */
export async function loadGraphEntitySummary(entityId) {
  if (!entityId) return null;
  const payload = await loadGraphJson(graphEntityUrl(entityId));
  return payload?.summary || null;
}

/**
 * @param {string} entityId
 * @returns {Promise<GraphRelated>}
 */
export async function loadGraphRelatedForEntity(entityId) {
  /** @type {(ApiV1GraphEntity & { reverse?: Json[], sourceStatements?: Json[] }) | null} */
  const payload = entityId ? await loadGraphJson(graphRelatedUrl(entityId)) : null;
  return { reverse: normalizeArray(payload?.reverse), sourceStatements: normalizeArray(payload?.sourceStatements) };
}
