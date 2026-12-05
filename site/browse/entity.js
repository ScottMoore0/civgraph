// Browse's semantic-graph entity pages: an entity's route, search and related records; moved verbatim
// from browse.js (refactor R8c, 5 Dec 2026).
import { escapeHtml } from '../pkg/core/src/html.js';
import { els, ENTITY_CONFIG, state } from './context.js';
import {
  graphEntityIdForSlug, groupGraphStatements, isLinkableEntityId, loadGraphEntitySearch,
  loadGraphEntitySummary, loadGraphRelatedForEntity, loadGraphStatementsForEntity, pinnedStatementRows,
  renderStatementGroups,
} from './graph.js';
import { setDocumentHead } from './head.js';
import { setHero } from './portal.js';
import { renderSeq } from './router.js';
import { renderCollapsiblePanel, renderDefinitionRows, renderInlineTable } from './tables.js';
import { escapeAttr, formatNumber, joinList, normalizeArray, normalizeSearchQuery, renderMeta } from './util.js';
/**
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').Json} Json
 * @typedef {import('./browse-types.js').GraphRelated} GraphRelated
 */

/**
 * @param {string | null} slug
 */
export async function renderEntityRoute(slug) {
  const token = renderSeq;
  state.currentDetail = null;
  els.results.innerHTML = '<div class="browse-loading">Loading entity...</div>';
  if (!slug) {
    await renderEntitySearchRoute();
    return;
  }
  // An id (cg:...) is its own key; a readable slug is looked up.
  const entityId = await graphEntityIdForSlug(slug);
  const entity = entityId ? await loadGraphEntitySummary(entityId) : null;
  if (token !== renderSeq) return;
  if (!entity) {
    setHero({ label: 'Entities', singular: 'Entity' }, null);
    setDocumentHead({ title: 'Entity not found – Civgraph' });
    els.results.innerHTML = '<div class="browse-empty">Entity not found.</div>';
    return;
  }
  // A person, party, election, map or source has its own Browse record, which is the readable
  // page for it; a link to the entity (from a statement, a register entry, a feature) opens
  // that record. The graph view stays one click away from the record (?graph=1).
  if (entity.browseType && entity.browseSlug && ENTITY_CONFIG[entity.browseType] && state.routeParams?.get('graph') !== '1') {
    location.replace(`#/${entity.browseType}/${encodeURIComponent(entity.browseSlug)}`);
    return;
  }
  const graph = await loadGraphStatementsForEntity(entityId);
  const related = await loadGraphRelatedForEntity(entityId);
  if (token !== renderSeq) return;
  const title = entity.label || entityId;
  const typeText = entity.typeLabels?.join(', ') || entity.typeIds?.join(', ') || entityId;
  els.hero.innerHTML = `
    <p class="browse-kicker">Entity</p>
    <h1 class="browse-title">${escapeHtml(title)}</h1>
    <p class="browse-description">${escapeHtml(typeText)}</p>
  `;
  setDocumentHead({ title: `${title} – Entity – Civgraph`, description: `${title}: ${typeText}, in the Civgraph semantic graph.` });
  els.results.innerHTML = renderEntityPage(entityId, entity, graph.statements, related);
}

async function renderEntitySearchRoute() {
  const token = renderSeq;
  setHero({ label: 'Entities', singular: 'Entity' }, null);
  const query = normalizeSearchQuery(state.query);
  // The server narrows by label and entry; the page keeps its own match on the full text.
  const search = await loadGraphEntitySearch(query);
  // A newer navigation began while the search loaded: it owns the page now.
  if (token !== renderSeq) return;
  const items = query
    ? search.items.filter((item) => entitySearchText(item).includes(query)).slice(0, 200)
    : search.items.slice(0, 200);
  els.hero.innerHTML = `
    <p class="browse-kicker">Entity Search</p>
    <h1 class="browse-title">Graph entities</h1>
    <p class="browse-description">${query ? `${formatNumber(items.length)} visible matches for "${escapeHtml(state.query)}"` : 'Search graph-backed people, parties, bodies, elections, map layers, feature groups, sources, providers, and sampled geography.'}</p>
  `;
  els.results.innerHTML = `
    <div class="browse-grid">
      ${items.map(renderEntitySearchCard).join('')}
    </div>
  `;
}

/**
 * @param {BrowseItem} item
 */
function entitySearchText(item) {
  const typeLabels = item['typeLabels'] || item['types'];
  return normalizeSearchQuery([item['label'], joinList(typeLabels), item['browseType'], item['browseSlug'], joinList(item['searchHints'])].filter(Boolean).join(' '));
}

/**
 * @param {BrowseItem} item
 */
function renderEntitySearchCard(item) {
  const typeLabels = item['typeLabels'] || item['types'];
  return `
    <article class="browse-card">
      <div class="browse-card__main">
        <h2 class="browse-card__title"><a href="#/entities/${encodeURIComponent(item['slug'] || item['browseSlug'])}" data-browse-link>${escapeHtml(item['label'] || item['entityId'])}</a></h2>
        <div class="browse-card__meta">${renderMeta([joinList(typeLabels), item['browseType']])}</div>
        ${item['description'] ? `<p class="browse-card__summary">${escapeHtml(item['description'])}</p>` : ''}
      </div>
    </article>
  `;
}

/**
 * @param {string} entityId
 * @param {BrowseItem} entity
 * @param {Json[]} statements
 * @param {GraphRelated} related
 */
function renderEntityPage(entityId, entity, statements, related) {
  const groups = groupGraphStatements(statements);
  const browseHref = entity['browseType'] && entity['browseSlug'] ? `#/${entity['browseType']}/${encodeURIComponent(entity['browseSlug'])}` : '';
  // Header facts are pinned from the entity's own statements; fall back to the
  // declared types when nothing is pinnable. Browse mapping lives in the
  // identifiers panel below, so it is not repeated up here.
  const pinned = pinnedStatementRows(statements);
  const headerFacts = pinned.length ? pinned : [['Types', joinList(entity['typeLabels'] || entity['typeIds'])]];
  const statementBody = `
    <div class="browse-detail__body browse-graph">
      <div class="browse-graph__summary">
        <span>${escapeHtml(entityId)}</span>
        <span>${formatNumber(statements.length)} statements</span>
      </div>
      ${renderStatementGroups(groups)}
    </div>
  `;
  const identifierBody = `
    <div class="browse-detail__body">
      ${renderDefinitionRows([
        ['ID', entityId],
        ['Browse type', entity['browseType']],
        ['Browse slug', entity['browseSlug']],
        ['Type IDs', joinList(entity['typeIds'])]
      ])}
    </div>
  `;
  return `
    <div class="browse-detail browse-detail--reader browse-entity">
      <div class="browse-actions">
        ${browseHref ? `<a class="browse-btn" href="${escapeAttr(browseHref)}" data-browse-link>Open Browse record</a>` : ''}
      </div>
      <section class="browse-detail__panel browse-reader-summary browse-entity-header">
        <h2>Entity</h2>
        <div class="browse-detail__body">
          ${entity['description'] ? `<p class="browse-reader-summary__lede">${escapeHtml(entity['description'])}</p>` : ''}
          ${renderDefinitionRows(headerFacts, 'browse-reader-facts')}
        </div>
      </section>
      <section class="browse-detail__panel browse-graph-panel">
        <h2>Statements</h2>
        ${statementBody}
      </section>
      ${renderEntityRelatedPanel(related)}
      ${renderCollapsiblePanel('Entity identifiers', identifierBody, 'IDs and generated Browse mapping', { className: 'browse-detail__panel--technical' })}
    </div>
  `;
}

/**
 * @param {string} title
 * @param {number} shown
 * @param {number} total
 */
function relatedTableTitle(title, shown, total) {
  return shown < total ? `${title} (${formatNumber(shown)} of ${formatNumber(total)})` : `${title} (${formatNumber(total)})`;
}

/**
 * @param {BrowseItem} row
 */
function entitySubjectLinkHtml(row) {
  const label = escapeHtml(row['subjectLabel'] || row['subjectId']);
  if (!row['subjectSlug'] || (row['subjectId'] && !isLinkableEntityId(row['subjectId']))) return label;
  return `<a href="#/entities/${encodeURIComponent(row['subjectSlug'])}" data-browse-link>${label}</a>`;
}

// Statements about an entity, each subject and relationship once: the House of Commons listed
// "1801 Irish by-elections" three times in its first forty rows and said nothing of the
// thousands after them.
const ENTITY_RELATED_LIMIT = 200;

/**
 * @param {Json} rows
 */
function dedupeRelatedRows(rows) {
  const seen = new Set();
  return normalizeArray(rows).filter((row) => {
    const key = `${row.subjectId || row.subjectLabel}|${row.propertyId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * @param {GraphRelated} related
 */
function renderEntityRelatedPanel(related) {
  const allReverse = dedupeRelatedRows(related?.reverse);
  const allSource = dedupeRelatedRows(related?.sourceStatements);
  const reverseRows = allReverse.slice(0, ENTITY_RELATED_LIMIT).map((row) => [
    entitySubjectLinkHtml(row),
    escapeHtml(row.propertyLabel || row.propertyId || ''),
    escapeHtml(joinList(row.subjectTypeLabels))
  ]);
  const sourceRows = allSource.slice(0, ENTITY_RELATED_LIMIT).map((row) => [
    entitySubjectLinkHtml(row),
    escapeHtml(row.propertyLabel || row.propertyId || ''),
    escapeHtml([row.sourceKind, row.date].filter(Boolean).join(' / '))
  ]);
  if (!reverseRows.length && !sourceRows.length) return '';
  // Tier 3: reverse statements (where this entity is the object) are part of the
  // statement view, not a separate buried "Related records" copy.
  return `
    <section class="browse-detail__panel browse-entity-related-panel">
      <h2>Statements about this entity</h2>
      <div class="browse-detail__body browse-entity-related">
        ${renderInlineTable(relatedTableTitle('Subject of statements by', reverseRows.length, allReverse.length), ['Entity', 'Relationship', 'Type'], reverseRows)}
        ${renderInlineTable(relatedTableTitle('Source-supported statements', sourceRows.length, allSource.length), ['Entity', 'Statement', 'Reference'], sourceRows)}
        ${allReverse.length >= 1000 || allSource.length >= 1000 ? '<p class="browse-graph__more">The graph keeps at most 1,000 of these per entity.</p>' : ''}
      </div>
    </section>
  `;
}
