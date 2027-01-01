/**
 * Home (/elections/) and one body's elections (/elections/body/<slug>/), from the elections index.
 */
import { bodyElections, electionIndex } from '../lib/api.js';
import { appUrl, esc, fmtDate } from '../lib/format.js';
import { siteNumber } from '../../../pkg/core/src/format.js';
import { countedElections } from '../../../pkg/map/src/ni-local-groups.mjs';
import { mountSearch, searchFormHtml } from './search-box.js';
import { icon } from '../lib/icons.js';
import { chamberColour } from '../lib/chambers.js';
import { ELECTIONS_HOME_ORDER, alsoListedUnderBody, electionsHomeGroup } from '../../../pkg/registries/src/browser/election-group-lists.mjs';
import { alsoListedSources, bodyListing, bodySummaries, latestPerBody } from '../lib/body-list.js';
import { bodyStoryFrame, mountBodyStory } from './body-story.js';
import { mountPartyStrength, partyStrengthFrame } from './party-strength.js';

/**
 * The group a body belongs to on the home page: the election-bodies registry's electionsHome groups
 * (data/registries/election-bodies.json), in their display order.
 * @param {string} slug
 */
export function bodyGroup(slug) {
  return electionsHomeGroup(slug);
}
const GROUP_ORDER = ELECTIONS_HOME_ORDER;

/** The home page's words (keys of data/i18n/strings/elections.txt). */
export const HOME_TEXT = Object.freeze({ recent: 'The latest election of each body' });

/** @param {HTMLElement} root @param {import('../lib/route.js').Route} route @param {import('../app.js').ViewContext} ctx */
export async function render(root, route, ctx) {
  if (route.view === 'body') {
    const slug = String(route.body);
    // The elections filed under another body that this body's page lists too (the registry's alsoListed).
    const keys = alsoListedUnderBody(slug);
    const [own, ...others] = await Promise.all([bodyElections(slug), ...[...alsoListedSources(keys, slug).keys()].map((body) => bodyElections(body))]);
    const title = renderBody(root, bodyListing(own.filter((e) => e.bodySlug === slug), others.flat(), keys), slug);
    // Benchmark improvement 5: seats and turnout over time, governments formed (views/body-story.js).
    void mountBodyStory(root, slug, ctx);
    // The party strength between elections the cited tables print (w59-seats, owner 18 Dec 2026).
    void mountPartyStrength(root, { body: slug }, ctx);
    return title;
  }
  // Loaded when the view runs, not when the module is read: duck.js reads the page's location at load.
  const [all, extracts] = await Promise.all([electionIndex(), import('../lib/duck.js').then((m) => m.extractsIndex())]);
  // The by-election counts of the tracker (review D3), so the two pages agree.
  const counts = /** @type {Record<string, import('../lib/body-list.js').ByElectionCount> | null} */ (extracts?.['byElections'] || null);
  const bodies = bodySummaries(all, alsoListedUnderBody, counts);
  /** @type {Map<string, Array<import('../lib/body-list.js').BodySummary>>} */
  const groups = new Map(GROUP_ORDER.map((g) => [g, []]));
  for (const b of bodies.values()) groups.get(bodyGroup(b.slug))?.push(b);
  // The lead counts a calendar year's pre-1973 council polls once, as their round (owner, 13 Dec
  // 2026), as the site's headline figure does (scripts/build/build-site-stats.mjs).
  // The newest general election of each parliament, assembly, office and local government body.
  const recent = latestPerBody(all, bodyGroup, GROUP_ORDER.filter((g) => g === electionsHomeGroup('') || g === electionsHomeGroup('local-government')));
  root.innerHTML = `
    <header class="el-head el-head--home">
      <h1>Civgraph Elections</h1>
      <p class="el-lead">${siteNumber(countedElections(/** @type {Parameters<typeof countedElections>[0]} */ (/** @type {unknown} */ (all))).length)} elections and referendums in Ireland and Northern Ireland, 1801 to today: seats and votes, full count sheets with transfers where the sources give them, and the source behind every figure.</p>
    </header>
    ${searchFormHtml()}
    <p class="el-home-links"><a href="/elections/lookup/">Look up a place: postcode, townland or electoral division</a> · <a href="/elections/data/">Data and API</a></p>
    <section aria-labelledby="el-recent"><h2 id="el-recent">${esc(HOME_TEXT.recent)}</h2>
      <ul class="el-cards">${recent.map((e) => `<li><a class="cg-card" href="${appUrl.election(e.key)}" style="--chamber:${chamberColour(e.bodySlug)}"><span class="cg-card__title">${esc(e.displayTitle)}</span><span class="cg-card__meta">${esc(fmtDate(e.date))} · ${esc(e.body)}</span></a></li>`).join('')}</ul>
    </section>
    ${[...groups].filter(([, bs]) => bs.length).map(([g, bs]) => `
      <section aria-label="${esc(g)}"><h2>${esc(g)}</h2>
        <div class="cg-table-wrap"><table class="cg-table cg-table--compact cg-table--cards el-bodies"><thead><tr><th scope="col">Body</th><th scope="col">Years</th><th scope="col" class="num">Elections</th><th scope="col" class="num">Bye-elections</th></tr></thead>
        <tbody>${bs.sort((a, b) => b.n - a.n).map((b) => `<tr><th scope="row"><a class="el-body-link" href="${appUrl.body(b.slug)}" style="--chamber:${chamberColour(b.slug)}">${icon('hemicycle', { size: 14 })}<span>${esc(b.name)}</span></a></th><td data-label="Years">${b.from.slice(0, 4)}–${b.to.slice(0, 4)}</td><td class="num" data-label="Elections">${b.general}</td><td class="num" data-label="Bye-elections">${b.by || ''}</td></tr>`).join('')}</tbody></table></div>
      </section>`).join('')}`;
  // The search: places, people, parties and elections (views/search-box.js, el-places).
  mountSearch(root, { elections: all, query: route.query }, ctx);
  return '';
}

/**
 * One body's elections, newest first by decade; an election filed under another body (listed here
 * too) names that body after its date.
 * @param {HTMLElement} root @param {import('../lib/api.js').ElectionRow[]} list @param {string} slug
 */
function renderBody(root, list, slug) {
  const own = list.find((e) => e.bodySlug === slug);
  if (!own) { throw Object.assign(new Error('body not found'), { status: 404 }); }
  const name = own.body || slug;
  /** @type {Map<string, import('../lib/api.js').ElectionRow[]>} */
  const decades = new Map();
  for (const e of list) {
    const d = `${Math.floor(Number(e.year || e.date.slice(0, 4)) / 10) * 10}s`;
    if (!decades.has(d)) decades.set(d, []);
    /** @type {import('../lib/api.js').ElectionRow[]} */ (decades.get(d)).push(e);
  }
  root.innerHTML = `
    <nav class="el-crumbs" aria-label="Breadcrumb"><a href="/elections/">Elections</a> › ${esc(name)}</nav>
    <header class="el-head el-head--chamber" style="--chamber:${chamberColour(slug)}">
      <div class="el-head__main"><h1>${esc(name)}</h1>
      <p class="el-lead">${siteNumber(list.length)} elections, ${String(list.at(-1)?.date).slice(0, 4)}–${/** @type {(typeof list)[number]} */ (list[0]).date.slice(0, 4)}.</p></div>
      <span class="el-head__glyph" aria-hidden="true">${icon('hemicycle', { size: 34 })}</span>
    </header>
    ${bodyStoryFrame()}
    ${partyStrengthFrame()}
    ${[...decades].map(([d, es]) => `<section><h2>${esc(d)}</h2><ul class="el-list">${es.map((e) => `<li><a href="${appUrl.election(e.key)}">${esc(e.displayTitle)}</a> <span class="el-muted">${esc(fmtDate(e.date))}${e.bodySlug !== slug ? ` · ${esc(e.body || e.bodySlug)}` : ''}${e.contestStatus === 'uncontested' ? ' · unopposed' : ''}</span></li>`).join('')}</ul></section>`).join('')}`;
  return name;
}
