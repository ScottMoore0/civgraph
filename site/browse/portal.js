// Browse's home (portal) sections, its hero and the list totals; moved verbatim from browse.js
// (refactor R8c, 5 Dec 2026).
import { escapeHtml } from '../pkg/core/src/html.js';
import { slugify } from '../pkg/core/src/format.js';
import { quotations } from '../pkg/ui/src/templates/components/index.js';
import { listPage } from './browse-api.js';
import { LIST_VIEWS, listApiQuery, parseListAddress } from './list-view.js';
import { els, inSection, pageLifetime, SECTION_COPY, SECTION_LAYER, state } from './context.js';
import {
  BASE_HEAD, documentDescriptionForItem, heroDescriptionForItem, recordCanonicalUrl, recordDocumentTitle,
  resetDocumentHead, sectionName, setDocumentHead,
} from './head.js';
import { readerTitle } from './lists.js';
import { renderGroups } from './router.js';
import { sectionCount } from './sections-view.js';
import { loadSections } from './server-list.js';
import { escapeAttr, formatNumber } from './util.js';
/**
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 */
/** A section of the Browse home (allPortalSections). @typedef {ReturnType<typeof allPortalSections>[number]} PortalSection */

export function setPortalHero() {
  resetDocumentHead();
  const copy = SECTION_COPY[/** @type {'source' | 'data'} null reads undefined: the default copy below */ (SECTION_LAYER)] || {
    title: 'Civgraph data directory',
    description: 'Maps, elections, boundary features, parties, people, offices, register entries, books, tables and source records. Search them all from the box, or open a section below.'
  };
  // No grid of totals here: the directory below gives every section's count (Browse review A2).
  // /browse/ itself has Phelim Birch's line and no visible heading (his text and comments, owner
  // approval 18 Dec 2026); the heading stays for screen readers and the page outline.
  const phelim = !SECTION_LAYER;
  els.hero.innerHTML = `
    <h1 class="browse-title${phelim ? ' visually-hidden' : ''}">${escapeHtml(copy.title)}</h1>
    ${listKicker()}
    <p class="browse-description browse-description--line${phelim ? ' browse-description--phelim' : ''}">${escapeHtml(phelim ? PHELIM_LEAD : copy.description)}</p>
    ${renderSectionSwitch()}
  `;
}

/** The section's name beside a list's title on /records/ and /catalogue/; on /browse/ it would only repeat the header's link. */
const listKicker = () => (SECTION_LAYER ? `<p class="browse-kicker">${escapeHtml(sectionName())}</p>` : '');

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

/** The index page's directory: each section once, with its count and the links that filter it. */
export function renderPortalLanding() {
  els.results.innerHTML = SECTION_LAYER ? `
    <div class="browse-portal">
      ${portalSections().map(renderPortalSection).join('')}
    </div>
  ` : `
    <div class="browse-portal browse-portal--phelim">
      ${PHELIM_SECTIONS.map(renderPhelimSection).join('')}
    </div>
  `;
}

// /browse/ in Phelim Birch's words, verbatim (Google Doc "Civgraph Descriptions & Sources", Page
// descriptions > Browse; owner approval, 18 Dec 2026): his line, then each section with its count
// and his description, and no list of categories under it (his comment). Features is not among
// his sections; /records/ and /catalogue/ keep their own directories (portalSections below).
const PHELIM_LEAD = 'This is our entire collection of data and information. You can search it above or browse by category below.';
/** The Maps page, as his descriptions link it. */
const MAPS_PAGE = '<a href="/maps/">Maps</a> page';
/** @type {{ id: string, title: string, href: string, count: boolean, html: string }[]} */
const PHELIM_SECTIONS = [
  { id: 'maps', title: 'Maps', href: '#/maps', count: true, html: `Our collection of maps. Alternatively, you can view this collection on our ${MAPS_PAGE}.` },
  // His section opens the tables of the sources list's Statistics section, without a count.
  { id: 'tables', title: 'Statistical Tables', href: '#/sources?f.section=statistics&f.kind=tables', count: false, html: `Our collection of statistical tables. Alternatively, you can visualise this collection on our ${MAPS_PAGE}.` },
  { id: 'elections', title: 'Elections', href: '#/elections', count: true, html: `Our collection of election and referendum data. Alternatively, you can visualise this collection on our ${MAPS_PAGE}.` },
  { id: 'parties', title: 'Political parties', href: '#/parties', count: true, html: 'Our profiles of Ireland’s political parties and labels.' },
  { id: 'persons', title: 'Persons', href: '#/persons', count: true, html: 'Our profiles of election candidates and government officials.' },
  { id: 'offices', title: 'Offices', href: '#/offices', count: true, html: 'Our profiles of Irish offices (e.g. Taoiseach, First Minister of Northern Ireland).' },
  { id: 'register-interests', title: 'Register of Interests', href: '#/register-interests', count: true, html: '' },
  { id: 'sources', title: 'Books and Documents', href: '#/sources', count: true, html: 'Our collection of civic books and documents.' },
  { id: 'proni', title: 'PRONI Records', href: '#/proni', count: false, html: 'Information on records held by the Public Record Office of Northern Ireland (PRONI). Alternatively, you can view this collection on our <a href="/proni">Independent PRONI Search app</a>.' }
];

/** @param {typeof PHELIM_SECTIONS[number]} section */
function renderPhelimSection(section) {
  const counts = state.manifest?.counts || {};
  const count = section.count ? state.listTotals?.[section.id] ?? counts[section.id] ?? 0 : null;
  return `
    <section id="portal-${escapeAttr(section.id)}" class="browse-portal-section">
      <h2><a href="${escapeAttr(section.href)}" data-browse-link><span>${escapeHtml(section.title)}</span>${count === null ? '' : ` <span class="browse-count">${formatNumber(count)}</span>`}</a></h2>
      ${section.html ? `<p>${section.html}</p>` : ''}
    </section>
  `;
}

/** The lists' counts in the rail and the directory, from the lists themselves (Browse review A2: the rail said 27,928 elections, the list 26,517). */
export async function loadListTotals() {
  // /catalogue/'s directory links the sources' sections.
  if (state.isHome && inSection('sources') && SECTION_LAYER && await loadSections() && state.isHome) renderPortalLanding();
  try {
    const answers = await Promise.all(Object.keys(LIST_VIEWS).map((type) => listPage(listApiQuery(type, { ...parseListAddress(type, new URLSearchParams(), slugify), size: 50 }), pageLifetime.signal)));
    state.listTotals = Object.fromEntries(answers.map((answer) => [answer.type, answer.total]));
    renderGroups();
    for (const [type, total] of Object.entries(state.listTotals)) {
      const count = els.results.querySelector(`#portal-${type} .browse-count`);
      if (count) count.textContent = formatNumber(total);
    }
  } catch { /* the rail keeps the manifest's counts */ }
}

function portalSections() {
  return allPortalSections().filter((section) => inSection(section.id));
}

// Every link under a section filters or searches it. About a hundred of them used to point at
// the bare section ("Townlands", "2020s", "Seats won" all opened #/maps or #/elections), which
// looked like a filter and was not one; links that could not be made to filter are gone, and so are
// links that only open a section this page already lists ("Parties", "Search persons").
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
        { heading: 'Election data', links: [['General elections', elections({ 'f.kind': 'general', 'f.results': 'elections' })], ['Bye-elections', elections({ 'f.kind': 'by-election', 'f.results': 'elections' })], ['Constituency results', elections({ 'f.results': 'results' })]] },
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
        { heading: 'Party data', links: [['Ballot-paper labels too', portalLink('parties', { labels: '1' })], ['Independents', portalLink('parties', { q: 'independent' })]] }
      ]
    },
    {
      id: 'persons',
      title: 'Persons',
      href: '#/persons',
      count: counts['persons'],
      summary: 'Candidate and elected-person entries observed across the election data.',
      columns: []
    },
    {
      id: 'offices',
      title: 'Offices',
      href: '#/offices',
      count: counts['offices'],
      summary: 'Ministries, mayoralties, party leaderships and other offices, with the holders the loaded sources record.',
      columns: [
        { heading: 'Offices', links: [['Taoiseach', '#/offices/taoiseach'], ['Northern Ireland offices', portalLink('offices', { q: 'northern ireland' })]] }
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
        { heading: 'Source types', links: [['Books', portalLink('sources', { 'f.kind': 'books' })], ['Tables', portalLink('sources', { 'f.kind': 'tables' })], ['Map sources', portalLink('sources', { 'f.category': 'Map sources' })], ['Council minute books', '/browse/sources/council-minute-books']] },
        // The catalogue's sections, once they are loaded (loadListTotals).
        { heading: 'Section', links: (state.sections?.sections || []).filter((s) => sectionCount(s, 'sources')).map((s) => [s.name, portalLink('sources', { 'f.section': s.path })]) },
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
        { heading: 'Browse the hierarchy', links: [['Boards of Guardians (BG)', '#/proni/BG']] }
      ]
    }
  ];
}

/** @param {PortalSection} section */
function renderPortalSection(section) {
  const count = state.listTotals?.[section.id] ?? section.count ?? 0;
  return `
    <section id="portal-${escapeAttr(section.id)}" class="browse-portal-section">
      <h2><a href="${escapeAttr(section.href)}" data-browse-link><span>${escapeHtml(section.title)}</span> <span class="browse-count">${formatNumber(count)}</span></a></h2>
      <p>${escapeHtml(section.summary)}</p>
      ${section.columns.length ? `<div class="browse-portal-links">${section.columns.filter((column) => column.links.length).map((column) => `
        <div>
          <h3>${escapeHtml(column.heading)}</h3>
          <ul>${column.links.map(([label, href]) => `<li><a href="${escapeAttr(href)}"${String(href).startsWith('#') ? ' data-browse-link' : ''}>${escapeHtml(label)}</a></li>`).join('')}</ul>
        </div>`).join('')}</div>` : ''}
    </section>
  `;
}

/**
 * The Context section of an election: its author's words (data/catalogue/election-contexts.json), then
 * quotations (election-context-quotations.json); nothing without either.
 * @param {{ text?: string[], by?: string, quotations?: import('../pkg/ui/src/templates/components/index.js').Quotation[] } | undefined} context
 */
function contextHtml(context) {
  if (!context?.text?.length && !context?.quotations?.length) return '';
  return `<div class="browse-context"><h2>Context</h2>${(context.text || []).map((p) => `<p class="browse-description">${escapeHtml(p)}</p>`).join('')}${context.by ? `<p class="browse-description-by">Context: ${escapeHtml(context.by)}</p>` : ''}${quotations(context.quotations)}</div>`;
}

/** @param {{ label: string, singular: string }} config @param {BrowseItem | null} item */
export function setHero(config, item) {
  const title = item ? readerTitle(state.activeType, item) : config.label;
  const description = item ? heroDescriptionForItem(state.activeType, item) : (state.manifest?.groups || []).find((group) => group.id === state.activeType)?.description || '';
  // After the title on its line: the record's kind on a record ("Person"), the section on a list
  // of one of the two section shells.
  els.hero.innerHTML = `
    <h1 class="browse-title">${escapeHtml(title)}</h1>
    ${item ? `<p class="browse-kicker">${escapeHtml(config.singular)}</p>` : listKicker()}
    ${description ? `<p class="browse-description${item ? '' : ' browse-description--line'}">${escapeHtml(description)}</p>` : ''}
    ${description && item?.['descriptionBy'] ? `<p class="browse-description-by">Description: ${escapeHtml(String(item['descriptionBy']))}</p>` : ''}
    ${description && item?.['descriptionCredit'] ? `<p class="browse-description-by">${escapeHtml(String(item['descriptionCredit']))}</p>` : ''}
    ${contextHtml(item?.['context'])}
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
