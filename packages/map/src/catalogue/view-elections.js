/**
 * The Elections section: filter by kind, place and years; every election as a row that opens it
 * on the map in one click, on one collapsible shelf per body (Dáil, Westminster, ...), as the map
 * sections are laid out (Phelim Birch's review, 2026-10-11). Rendering only; `c` is the controller.
 */
import { icon } from './icons.js';
import { ELECTION_SHELF_COLOURS } from '../views/colours.mjs';
import { esc, plural, shortDate, whereChips } from './util.js';
import { sliderHtml } from './slider.js';
import { scopeIcon } from './scope-icons.js';
import { extrasHtml, aboutHtml, sectionNotesHtml } from './view-maps.js';
import { siteNumber } from '../../../core/src/format.js';
import { PeopleSearch } from './search.js';
import bodyShortLabels from '../../../registries/src/browser/body-short-labels.mjs';
import electionGroups from '../../../registries/src/browser/election-groups.mjs';
import { alsoListedTitles, alsoListedUnder } from '../../../registries/src/browser/body-groups.mjs';
/** @typedef {import('./index.js').CatalogueNext} CatalogueNext */
/** @typedef {import('./catalogue-types.d.ts').CatalogueRowElection} CatalogueRowElection */
/**
 * A shelf of elections (BODY_GROUPS): its bodies, and the elections filed under another body that
 * are listed on it too (`also`, keys).
 * @typedef {{ id: string, label: string, bodies: string[], also: string[], alsoTitles: Record<string, string>, icon: string, colour: string }} BodyGroup
 */

// Browse's slug for an election: its key lower-cased, runs of other characters as '-'
// (dail-eireann__2024-11-29 -> dail-eireann-2024-11-29). Browse routes live in the hash.
/** @param {string} key */
const browseSlug = (key) => String(key).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** An election's results page on Browse. @param {string} key */
const resultsHref = (key) => `/browse/elections/${encodeURIComponent(browseSlug(key))}`;

/**
 * What a row calls each body: short, and the same everywhere (the person pages' career tables say
 * it too). The election-bodies registry's table (data/registries/election-bodies.json: the
 * described bodies' shortLabel and its shortLabels), one source since w53-display-fixes.
 * @type {Readonly<Record<string, string>>}
 */
export const BODY_SHORT = bodyShortLabels;
/** A row's badge: a grouped entry's own, else its (first) body's short name. @param {CatalogueRowElection} e */
export const bodyShort = (e) => e.shortLabel || BODY_SHORT[e.bodySlug] || e.body;

/** The shelves: the four Northern Ireland devolved bodies share one, as do the two European
 * Parliament constituencies and the two referendum series. They are the election-bodies registry's
 * catalogueShelves (data/registries/election-bodies.json groups), each with every body on it: the
 * NI local shelf takes the pre-1973 councils (the councils registry's pre1973Council flag), and a
 * body the registry puts on a shelf joins it (the Mayor of Limerick, beside the Irish local
 * elections of the same day). An election the registry also lists under a body is on that body's
 * shelf as well as its own (alsoListed: the 1918 election, filed under the Dáil, on Westminster's). */
export const BODY_GROUPS = electionGroups.shelves.map((/** @type {{ id: string, label: string, bodies: string[], icon: string }} */ { id, label, bodies, icon }) => ({
  id, label, bodies: [...bodies], also: alsoListedUnder(electionGroups.alsoListed, bodies), alsoTitles: alsoListedTitles(electionGroups.alsoListed, bodies), icon, colour: ELECTION_SHELF_COLOURS[/** @type {keyof typeof ELECTION_SHELF_COLOURS} */ (id)],
}));
/** @param {string} slug */
export const groupOfBody = (slug) => BODY_GROUPS.find((g) => g.bodies.includes(slug))?.id || '';

/**
 * The Elections filter box: kind, where (each with its small map, as the maps' box has) and years.
 * Hidden until the filter button beside the tabs opens it, as the maps' box is (owner, 28 Nov 2026).
 * @param {CatalogueNext} c
 */
export function toolbarHtml(c) {
  const f = c.efilters;
  /** @param {'ekind' | 'escope'} group @param {string} value @param {string} label @param {string} [pic] */
  const chip = (group, value, label, pic = '') => `<button type="button" class="cn-fchip${pic ? ' cn-fchip--scope' : ''}" data-cn-filter="${group}" data-value="${esc(value)}" aria-pressed="${String(f[group] === value)}">${scopeIcon(pic)}${esc(label)}</button>`;
  const { i, j } = c.yearRange('elections');
  return `<div class="cn-toolbar" id="cn-filterbox" data-cn-toolbar="elections" role="region" aria-label="Filters"${c.filtersOpen ? '' : ' hidden'}>
    <div class="cn-filters">
      <div class="cn-frow">
        <span class="cn-fgroup" role="group" aria-label="Kind"><span class="cn-label">Kind</span>${chip('ekind', 'general', 'General elections')}${chip('ekind', 'by-election', 'By-elections')}${chip('ekind', '', 'All')}</span>
        <span class="cn-fgroup" role="group" aria-label="Where">${whereChips('escope', 'electionFilter', chip)}</span>
      </div>
      ${sliderHtml('elections', c.electionBins, i, j, c.yearState('elections'))}
    </div>
  </div>`;
}

/** @param {CatalogueNext} c */
export function resultsHtml(c) {
  const list = c.visibleElections();
  const extras = `<div data-cn-extras>${c.query ? extrasHtml(c, { places: false }) : ''}</div>`;
  const banner = c.person ? personBannerHtml(c) : '';
  // General elections are the default; say how many by-elections that leaves out, and offer them.
  const byHidden = c.efilters.ekind === 'general' && !c.person ? c.byElectionsHidden() : 0;
  // Phelim Birch's words and spelling, "bye-elections" (owner approval, 18 Dec 2026).
  const showBy = byHidden ? ` <button type="button" class="cn-link" data-cn-filter="ekind" data-value="">Click here to show ${siteNumber(byHidden)} bye-elections too</button>` : '';
  if (!list.length) {
    const none = c.query ? `No general elections match “${esc(c.query)}”.` : 'No elections match these filters.';
    return `${extras}${banner}<p class="cn-empty" role="status">${none}${showBy}
      ${c.activeFilterCount('elections') ? ' <button type="button" class="cn-link" data-cn-act="clear-filters">Clear the filters</button>' : ''}${c.otherTabHint()}</p>`;
  }
  // The default list (general elections, no search or filter) has Phelim Birch's line, "(no.)
  // elections (including referendums)", and his notes under it; any other keeps its own count.
  const plain = c.efilters.ekind === 'general' && !c.query && !c.activeFilterCount('elections');
  const summary = c.person ? '' : plain ? `<p class="cn-summary" role="status">${siteNumber(list.length)} elections (including referendums)${showBy}</p>${sectionNotesHtml('elections')}` : `<p class="cn-summary" role="status">${plural(list.length, c.efilters.ekind === 'general' ? 'general election' : c.efilters.ekind === 'by-election' ? 'by-election' : 'election')}${c.query ? ` match “${esc(c.query)}”` : ''}${c.activeFilterCount('elections') ? ', filtered' : ''}. Open one to draw it on the map with its results.${showBy}</p>`;
  const shelves = shelvesOf(list);
  const body = shelves.map(({ g, es }) => shelfHtml(c, g, es, shelves.length === 1)).join('');
  // A search that names a body or a year ("Dáil 2020") wants the election: parties and people
  // that share a word follow it instead of pushing it down.
  return c.electionsFirst ? `${banner}${summary}${body}${extras}` : `${extras}${banner}${summary}${body}`;
}

/** Elections on their body's shelf, and on any other shelf that also lists them, in BODY_GROUPS'
 * order, newest first, as the list and the contents menu both show them. A grouped entry is on the
 * shelf of each of its members' bodies (bodySlugs). */
/** @param {CatalogueRowElection[]} list @param {readonly BodyGroup[]} [groups] */
export function shelvesOf(list, groups = BODY_GROUPS) {
  return groups.map((g) => ({ g, es: list.filter((e) => g.bodies.includes(e.bodySlug) || g.also.includes(e.key) || Boolean(e.bodySlugs?.some((slug) => g.bodies.includes(slug)))) })).filter((x) => x.es.length);
}

/**
 * A shelf's elections as it shows them: one listed there from another body takes the title the
 * registry gives it on this shelf, if any (alsoListed `title`: the 1918 election on Westminster's).
 * @param {Pick<BodyGroup, 'bodies' | 'alsoTitles'>} g @param {CatalogueRowElection[]} es
 * @returns {CatalogueRowElection[]}
 */
export function onShelf(g, es) {
  return es.map((e) => (!g.bodies.includes(e.bodySlug) && g.alsoTitles?.[e.key] ? { ...e, title: /** @type {string} */ (g.alsoTitles[e.key]) } : e));
}

/** @param {CatalogueNext} c @param {BodyGroup} g @param {CatalogueRowElection[]} es @param {boolean} alone */
function shelfHtml(c, g, es, alone) {
  const id = `e-${g.id}`;
  const open = c.opened.has(id) || Boolean(c.query) || Boolean(c.person) || alone;
  return `<section class="cn-shelf" id="cn-shelf-${id}" data-cn-section="${id}" style="--shelf:${g.colour}" aria-labelledby="cn-shelf-h-${id}">
    <h3 class="cn-shelf__head" id="cn-shelf-h-${id}"><button type="button" class="cn-shelf__toggle" data-cn-shelf="${id}" aria-expanded="${open}">
      <span class="cn-shelf__icon">${icon(g.icon)}</span><span class="cn-shelf__name">${esc(g.label)}</span><span class="cn-count">${plural(es.length, 'election')}</span>${icon('chevron-down', 'cn-icon cn-shelf__chev')}</button></h3>
    <div class="cn-shelf__body"${open ? '' : ' hidden'}>
      <ul class="cn-list" role="list">${onShelf(g, es).map((e) => rowHtml(c, e)).join('')}</ul>
    </div>
  </section>`;
}

/** Above a person's elections: who, how many, how many won, their page, and the way back. The
 * counts are of the elections listed, and say how many the filters hide (UX review 2026-10-31, M6:
 * the banner said 25 where search said 26, with nothing to say the by-election was filtered out). */
/** @param {CatalogueNext} c */
function personBannerHtml(c) {
  // The banner is drawn only for a person.
  const p = /** @type {import('./index.js').CataloguePerson} */ (c.person);
  const shown = c.visibleElections().filter((e) => p.contests.has(e.key));
  const won = shown.filter((e) => p.contests.get(e.key)?.won).length;
  const hidden = p.contests.size - shown.length;
  const hiddenBy = [...p.contests.keys()].filter((key) => !shown.some((e) => e.key === key) && c.electionByKey?.get(key)?.kind === 'by-election').length;
  const who = `<strong>${esc(p.name)}</strong>`;
  const page = `<a href="${esc(PeopleSearch.url(p.row))}" data-cn-open-page="candidate:${esc(PeopleSearch.slug(p.row))}">Their page</a>`;
  const stood = plural(shown.length, c.efilters.ekind === 'general' ? 'general election' : 'election');
  const hiddenCount = plural(hidden, hiddenBy === hidden ? 'by-election' : 'election');
  const summary = hidden
    ? `<span data-i18n-phrase>${who} stood in ${stood} here and won ${won} (${hiddenCount} hidden by the filters).
    ${page}</span>`
    : `<span data-i18n-phrase>${who} stood in ${stood} here and won ${won}.
    ${page}</span>`;
  return `<div class="cn-person-banner" role="status">${icon('user')}
    ${summary}
    <button type="button" class="cn-btn cn-btn--small" data-cn-act="clear-person">${icon('x')}<span>All elections</span></button>
  </div>`;
}

/** @param {CatalogueRowElection} e */
function seatsText(e) {
  if (e.subtitle) return e.subtitle;
  if (!e.seats) return '';
  return plural(e.seats, e.contestType === 'referendum' ? 'count area' : 'constituency', e.contestType === 'referendum' ? 'count areas' : 'constituencies');
}

// What the description is about, in the title's own terms: "About these elections" for the
// Republic's local elections (one title for every council), "About this referendum", and so on.
/** @param {CatalogueRowElection} e */
function aboutLabel(e) {
  const title = String(e.title || '');
  // A grouped entry: several elections (or plebiscites) opened together.
  if (e.members?.length) return /\bplebiscites?\b/i.test(title) ? 'About these plebiscites' : 'About these elections';
  if (/\bplebiscite\b/i.test(title)) return 'About this plebiscite';
  if (/\breferendum\b/i.test(title) || e.contestType === 'referendum') return 'About this referendum';
  if (/\brecall petition\b/i.test(title)) return 'About this recall petition';
  if (/\belections\b/i.test(title)) return 'About these elections';
  return 'About this election';
}

/**
 * What the election is, folded under its title. A results text is not in the first load: until it is
 * read (CatalogueNext.openElectionText) the fold says that it is loading.
 * @param {CatalogueNext} c @param {CatalogueRowElection} e
 */
function aboutDetailsHtml(c, e) {
  const about = e.about || c.data.electionTexts?.[e.key];
  if (!about && !e.described) return '';
  return `<details class="cn-erow__about"${about ? '' : ` data-cn-election-text="${esc(e.key)}"`}><summary>${esc(aboutLabel(e))}</summary>${about ? aboutHtml(about) : '<p>Loading...</p>'}</details>`;
}

/** @param {CatalogueNext} c @param {CatalogueRowElection} e */
export function rowHtml(c, e) {
  const note = c.electionHits?.get(e.key);
  const stood = c.person?.contests.get(e.key);
  const meta = [
    `<span class="cn-badge">${esc(bodyShort(e))}</span>`,
    seatsText(e) && `<span>${esc(seatsText(e))}</span>`,
    // A recall petition is listed with the by-elections (its kind) but is not one: its title says what it is.
    e.kind === 'by-election' && !e.contestType && '<span class="cn-badge">By-election</span>',
    e.mapless && '<span class="cn-badge" title="No map of these constituencies yet: opens the results">Results only</span>',
    note && `<span>${esc(note)}</span>`,
    stood && `<span class="cn-person-note">${esc([stood.place, stood.party].filter(Boolean).join(' · '))}${stood.place || stood.party ? ' · ' : ''}<strong>${stood.won ? 'Elected' : 'Not elected'}</strong></span>`,
  ].filter(Boolean);
  // A grouped entry opens all its elections together; each keeps its own results page.
  const members = e.members?.length
    ? `<span class="cn-erow__members"><span>Results pages:</span>${e.members.map((m) => `<a href="${esc(resultsHref(m.key))}" aria-label="${esc(m.title)}: results page" title="Results page: candidates, votes and sources">${esc(m.label)}</a>`).join('')}</span>`
    : '';
  const resultsLink = e.members?.length ? '' : `<a class="cn-iconbtn" href="${esc(resultsHref(e.key))}" aria-label="${esc(e.title)}: results page" title="Results page: candidates, votes and sources">${icon('file-text')}</a>`;
  return `<li class="cn-erow${e.members?.length ? ' cn-erow--group' : ''}" data-cn-election="${esc(e.key)}">
    <span class="cn-erow__thumb">${c.thumb(e.thumb)}</span>
    <span class="cn-erow__date">${esc(shortDate(e.date))}</span>
    <span class="cn-erow__main"><span class="cn-erow__title">${esc(e.title)}</span><span class="cn-erow__meta">${meta.join('')}</span>${members}</span>
    <span class="cn-erow__end">
      ${resultsLink}
      <button type="button" class="cn-add" data-cn-election-toggle="${esc(e.key)}" aria-pressed="false" aria-label="${esc(e.title)}: open on the map">${icon('plus', 'cn-icon cn-when-off')}${icon('check', 'cn-icon cn-when-on')}<span class="cn-when-off">Open</span><span class="cn-when-on">On map</span></button>
    </span>
    ${aboutDetailsHtml(c, e)}
  </li>`;
}
