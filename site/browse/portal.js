// Browse's home (portal) sections, its hero and the list totals; moved verbatim from browse.js
// (refactor R8c, 5 Dec 2026).
import { escapeHtml } from '../pkg/core/src/html.js';
import { slugify } from '../pkg/core/src/format.js';
import { listPage } from './browse-api.js';
import { LIST_VIEWS, listApiQuery, parseListAddress } from './list-view.js';
import { els, inSection, pageLifetime, SECTION_COPY, SECTION_LAYER, state } from './context.js';
import {
  BASE_HEAD, documentDescriptionForItem, heroDescriptionForItem, recordCanonicalUrl, recordDocumentTitle,
  resetDocumentHead, sectionName, setDocumentHead,
} from './head.js';
import { readerTitle } from './lists.js';
import { renderGroups } from './router.js';
import { escapeAttr, formatNumber } from './util.js';
/**
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 */
/** A section of the Browse home (allPortalSections). @typedef {ReturnType<typeof allPortalSections>[number]} PortalSection */

export function setPortalHero() {
  resetDocumentHead();
  const copy = SECTION_COPY[/** @type {'source' | 'data'} null reads undefined: the default copy below */ (SECTION_LAYER)] || {
    kicker: 'Browse',
    title: 'Civgraph data directory',
    description: 'Maps, elections, boundary features, parties, people, offices, register entries, books, tables and source records. Search them all from the box, or open a section below.'
  };
  // No grid of totals here: the section rail beside it and the directory below it each give
  // every section's count, and the grid was a third copy that left Offices out and summed to a
  // "total" that meant nothing (Browse review A2).
  els.hero.innerHTML = `
    <p class="browse-kicker">${escapeHtml(copy.kicker)}</p>
    <h1 class="browse-title">${escapeHtml(copy.title)}</h1>
    <p class="browse-description">${escapeHtml(copy.description)}</p>
    ${renderSectionSwitch()}
  `;
}

// A reader who lands in one layer needs a way across to the other.
function renderSectionSwitch() {
  if (!SECTION_LAYER) return '';
  const to = SECTION_LAYER === 'source'
    ? { href: '/records/', label: 'Records', note: 'maps, elections, people and parties derived from these sources' }
    : { href: '/catalogue/', label: 'Catalogue', note: 'the original sources these records were derived from' };
  return `
    <p class="browse-section-switch">
      Looking for <a href="${to.href}">${escapeHtml(to.label)}</a>? &mdash; ${escapeHtml(to.note)}.
    </p>
  `;
}

export function renderPortalLanding() {
  els.results.innerHTML = `
    <nav class="browse-portal-jump" aria-label="Browse directory sections">
      ${portalSections().map((section) => `<a href="#portal-${escapeAttr(section.id)}" data-portal-jump>${escapeHtml(section.title)}</a>`).join('')}
    </nav>
    ${renderPortalSections()}
  `;
}

/** The lists' counts in the rail, from the lists themselves (Browse review A2: the rail said 27,928 elections, the list 26,517). */
export async function loadListTotals() {
  try {
    const answers = await Promise.all(Object.keys(LIST_VIEWS).map((type) => listPage(listApiQuery(type, { ...parseListAddress(type, new URLSearchParams(), slugify), size: 50 }), pageLifetime.signal)));
    state.listTotals = Object.fromEntries(answers.map((answer) => [answer.type, answer.total]));
    renderGroups();
  } catch { /* the rail keeps the manifest's counts */ }
}

function renderPortalSections() {
  return `
    <div class="browse-portal">
      ${portalSections().map(renderPortalSection).join('')}
    </div>
  `;
}

function portalSections() {
  return allPortalSections().filter((section) => inSection(section.id));
}

// Every link under a section filters or searches it. About a hundred of them used to point at
// the bare section ("Townlands", "2020s", "Seats won" all opened #/maps or #/elections), which
// looked like a filter and was not one; links that could not be made to filter are gone.
/** @param {string} type @param {Record<string, string>} params */
const portalLink = (type, params) => `#/${type}?${new URLSearchParams(params)}`;

function allPortalSections() {
  const counts = state.manifest?.counts || {};
  const elections = (/** @type {Record<string, string>} */ params) => portalLink('elections', params);
  const maps = (/** @type {Record<string, string>} */ params) => portalLink('maps', params);
  return [
    {
      id: 'maps',
      title: 'Maps',
      href: '#/maps',
      count: counts['maps'],
      summary: 'Catalogue entries, map metadata, downloads, source credits, and interactive-map links.',
      columns: [
        { heading: 'Historic geographies', links: [['Townlands', maps({ 'f.category': 'Townlands' })], ['Civil parishes', maps({ q: 'civil parishes' })], ['Baronies', maps({ q: 'baronies' })], ['Counties', maps({ 'f.category': 'Counties' })], ['Historic boundaries', maps({ 'f.category': 'Historic Boundaries' })]] },
        { heading: 'Electoral boundaries', links: [['Dáil constituencies', maps({ 'f.category': 'Dáil Éireann Constituencies' })], ['Westminster constituencies', maps({ 'f.category': 'Parliamentary Constituencies' })], ['Stormont and Assembly', maps({ 'f.category': 'Devolved Constituencies' })], ['District electoral areas', maps({ 'f.category': 'District Electoral Areas' })]] },
        { heading: 'Reference and open data', links: [['Local government districts', maps({ 'f.category': 'Local Government Districts' })], ['Settlements', maps({ 'f.category': 'Settlements' })], ['Transport', maps({ 'f.category': 'Transport' })], ['Environment', maps({ 'f.category': 'Environment' })]] }
      ]
    },
    {
      id: 'elections',
      title: 'Elections',
      href: '#/elections',
      count: counts['elections'],
      summary: 'Election entries by date, body, geography, result data, and links to open election layers.',
      columns: [
        { heading: 'By body', links: [['Dáil Éireann', elections({ 'f.body': 'Dáil Éireann' })], ['Westminster', elections({ 'f.body': 'House of Commons of the United Kingdom' })], ['Stormont', elections({ 'f.body': 'Parliament of Northern Ireland' })], ['NI Assembly', elections({ 'f.body': 'Northern Ireland Assembly' })], ['Referendums', elections({ 'f.kind': 'referendum' })]] },
        { heading: 'By decade', links: [['2020s', elections({ 'f.decade': '2020s' })], ['2010s', elections({ 'f.decade': '2010s' })], ['2000s', elections({ 'f.decade': '2000s' })], ['1990s', elections({ 'f.decade': '1990s' })], ['1920s', elections({ 'f.decade': '1920s' })]] },
        { heading: 'Election data', links: [['General elections', elections({ 'f.kind': 'general', 'f.results': 'elections' })], ['By-elections', elections({ 'f.kind': 'by-election', 'f.results': 'elections' })], ['Constituency results', elections({ 'f.results': 'results' })], ['Parties and labels', '#/parties'], ['Candidates and representatives', '#/persons']] },
        // Server-rendered lists (Browse review phase 2): pages of their own, not app routes.
        { heading: 'Places and institutions', links: [['Constituencies', '/browse/constituencies/'], ['Bodies', '/browse/bodies/']] }
      ]
    },
    {
      id: 'features',
      title: 'Features',
      href: '#/features',
      count: counts['featureGroups'],
      summary: 'Boundary and geography feature groups, with feature records loaded lazily by source map.',
      columns: [
        { heading: 'Feature groups', links: [['Constituencies', portalLink('features', { q: 'constituencies' })], ['Wards', portalLink('features', { q: 'wards' })], ['Electoral divisions', portalLink('features', { q: 'electoral divisions' })], ['Civil parishes', portalLink('features', { q: 'civil parishes' })]] },
        { heading: 'Places', links: [['Townlands, baronies and settlements', '/browse/places/']] }
      ]
    },
    {
      id: 'parties',
      title: 'Parties / labels',
      href: '#/parties',
      count: counts['parties'],
      summary: 'Political parties, tickets, labels, aliases, colours, and observed election appearances.',
      columns: [
        { heading: 'Party data', links: [['Parties', '#/parties'], ['Ballot-paper labels too', portalLink('parties', { labels: '1' })], ['Independents', portalLink('parties', { q: 'independent' })]] }
      ]
    },
    {
      id: 'persons',
      title: 'Persons',
      href: '#/persons',
      count: counts['persons'],
      summary: 'Candidate and elected-person entries observed across the election data.',
      columns: [
        { heading: 'People', links: [['Search persons', '#/persons'], ['Party histories', '#/parties'], ['Register interests', '#/register-interests']] }
      ]
    },
    {
      id: 'offices',
      title: 'Offices',
      href: '#/offices',
      count: counts['offices'],
      summary: 'Ministries, mayoralties, party leaderships and other offices, with the holders the loaded sources record.',
      columns: [
        { heading: 'Offices', links: [['All offices', '#/offices'], ['Taoiseach', '#/offices/taoiseach'], ['Northern Ireland offices', portalLink('offices', { q: 'northern ireland' })]] }
      ]
    },
    {
      id: 'register-interests',
      title: 'Register interests',
      href: '#/register-interests',
      count: counts['register-interests'],
      summary: 'MLA and Northern Ireland MP register of interests rows, linked to source editions, provider APIs, and filtered CSV extracts.',
      columns: [
        { heading: 'Bodies', links: [['NI Assembly MLAs', portalLink('register-interests', { 'f.electedBody': 'Assembly' })], ['NI Westminster MPs', portalLink('register-interests', { 'f.electedBody': 'House of Commons' })]] },
        { heading: 'Interest data', links: [['Employment and earnings', portalLink('register-interests', { q: 'employment' })], ['Donations and support', portalLink('register-interests', { q: 'donations' })], ['Gifts, visits and hospitality', portalLink('register-interests', { q: 'gifts' })]] }
      ]
    },
    {
      id: 'sources',
      title: 'Books / tables / sources',
      href: '#/sources',
      count: counts['sources'],
      summary: 'Books, tables, datasets, map source files, downloads, references, and provider records.',
      columns: [
        { heading: 'Source types', links: [['Books', portalLink('sources', { 'f.category': 'Books' })], ['Tables', portalLink('sources', { 'f.category': 'Tables' })], ['Map sources', portalLink('sources', { 'f.category': 'Map sources' })], ['Election sources', portalLink('sources', { 'f.category': 'Election sources' })]] },
        { heading: 'Providers', links: [['OSNI', portalLink('sources', { q: 'osni' })], ['CSO', portalLink('sources', { q: 'cso' })], ['NISRA', portalLink('sources', { q: 'nisra' })], ['Open Data NI', portalLink('sources', { q: 'open data ni' })], ['All publishers', '/browse/publishers/']] }
      ]
    },
    {
      id: 'proni',
      title: 'PRONI Records',
      href: '#/proni',
      count: counts['proni'] || 1538177,
      summary: 'Archival catalogue records from the PRONI eCatalogue (Public Record Office of Northern Ireland), browsable by their original hierarchy. Open Government Licence.',
      columns: [
        { heading: 'Browse the hierarchy', links: [['All fonds', '#/proni'], ['Boards of Guardians (BG)', '#/proni/BG']] }
      ]
    }
  ];
}

/** @param {PortalSection} section */
function renderPortalSection(section) {
  return `
    <section id="portal-${escapeAttr(section.id)}" class="browse-portal-section">
      <div class="browse-portal-section__header">
        <div>
          <h2><a href="${escapeAttr(section.href)}" data-browse-link>${escapeHtml(section.title)}</a></h2>
          <p>${escapeHtml(section.summary)}</p>
        </div>
        <a href="${escapeAttr(section.href)}" class="browse-portal-section__count" data-browse-link>${formatNumber(section.count || 0)}</a>
      </div>
      <div class="browse-portal-columns">
        ${section.columns.map((column) => `
          <div class="browse-portal-column">
            <h3>${escapeHtml(column.heading)}</h3>
            <ul>
              ${column.links.map(([label, href]) => `<li><a href="${escapeAttr(href)}"${String(href).startsWith('#') ? ' data-browse-link' : ''}>${escapeHtml(label)}</a></li>`).join('')}
            </ul>
          </div>
        `).join('')}
      </div>
    </section>
  `;
}


/** @param {{ label: string, singular: string }} config @param {BrowseItem | null} item */
export function setHero(config, item) {
  const title = item ? readerTitle(state.activeType, item) : config.label;
  const description = item ? heroDescriptionForItem(state.activeType, item) : (state.manifest?.groups || []).find((group) => group.id === state.activeType)?.description || '';
  // The kicker names the record's kind on a record ("Person"), the section on a list
  // ("Records", "Catalogue"); it said "Browse" on every page of all three shells.
  els.hero.innerHTML = `
    <p class="browse-kicker">${escapeHtml(item ? config.singular : sectionName())}</p>
    <h1 class="browse-title">${escapeHtml(title)}</h1>
    ${description ? `<p class="browse-description">${escapeHtml(description)}</p>` : ''}
    ${description && item?.['descriptionBy'] ? `<p class="browse-description-by">Description: ${escapeHtml(String(item['descriptionBy']))}</p>` : ''}
  `;
  if (item) {
    setDocumentHead({
      title: recordDocumentTitle(state.activeType, config, title),
      description: documentDescriptionForItem(state.activeType, item) || description,
      canonical: recordCanonicalUrl(state.activeType, item)
    });
  } else {
    setDocumentHead({
      title: `${config.label} – ${sectionName()} – Civgraph`,
      description: description || BASE_HEAD.description
    });
  }
}
