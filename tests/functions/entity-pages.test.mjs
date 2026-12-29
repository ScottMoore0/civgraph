/**
 * The entity pages of Browse phases 2 and 3 (packages/api/src/pages/browse-page.js with the templates
 * constituency.js, body.js, publisher.js, place.js and entity-list.js): constituencies, bodies,
 * publishers and places, server-rendered from browse_entities with what links to them from
 * browse_links, and their list pages at /browse/<type>/.
 *
 * D1 is node:sqlite built from the records migrations and filled through the loader's own
 * writer, so the pages' SQL really runs against the tables production will have.
 *
 *   node --test entity-pages.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browsePageHandler } from '@civgraph/api/pages/browse-page.js';
import { ENTITY_SLUG_ALIASES, resolveEntitySlugAlias } from '@civgraph/core/entity-slug-aliases.js';
import { statisticOfSourceSlug } from '@civgraph/core/statistic-source-slug.mjs';
import { movedPath } from '@civgraph/api/handlers/data-browse.js';
import { retiredSourceRedirect } from '@civgraph/api/handlers/sources/index.js';
import { resetDatasetVersionCache } from '@civgraph/api/respond.js';
import { loadEntity, loadEntityList } from '@civgraph/api/pages/entity.js';
import { migrationFiles, TableWriter, transaction } from '@civgraph/loader/db.mjs';
import { toD1 } from '@civgraph/storage/store.js';
import { openSqlite } from '@civgraph/storage/node';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHELL = readFileSync(path.join(ROOT, 'site', 'browse', 'index.html'), 'utf8');

export const CONSTITUENCY = {
  slug: 'house-of-commons-of-the-united-kingdom-belfast-west',
  title: 'Belfast West',
  names: ['West Belfast'],
  body: { slug: 'house-of-commons-of-the-united-kingdom', name: 'House of Commons of the United Kingdom' },
  seats: { min: 1, max: 1 },
  firstYear: 1922,
  lastYear: 2024,
  contestCount: 3,
  // Not in date order: the page lists them by date.
  versions: [
    { mapId: 'westminster-1997', layerId: 'westminster-1997', mapSlug: 'westminster-1997', mapTitle: 'Westminster constituencies 1997', featureId: '11', featureName: 'BELFAST WEST', from: '1997-05-01', to: '2005-05-05', contestCount: 3 },
    { mapId: 'westminster-1983', layerId: null, featureId: null, featureName: null, from: '1983-06-09', to: '1992-04-09', contestCount: 3 },
    { mapId: 'westminster-2008', layerId: 'westminster-2008', mapSlug: 'westminster-2008', mapTitle: 'Westminster constituencies 2008', featureId: '4', featureName: 'Belfast West', from: '2010-05-06', to: '2024-07-04', contestCount: 5 },
  ],
  contests: [
    { electionKey: 'house-of-commons-of-the-united-kingdom__2024-07-04', electionSlug: 'house-of-commons-of-the-united-kingdom-2024-07-04', slug: 'house-of-commons-of-the-united-kingdom-2024-07-04-belfast-west', title: '2024 UK general election in Northern Ireland', date: '2024-07-04', kind: 'general', seats: 1, electorate: 72315, turnoutPct: 53.2, winners: [{ name: 'Paul Maskey', personSlug: 'paul-maskey-11', party: 'Sinn Féin' }] },
    { electionKey: 'house-of-commons-of-the-united-kingdom__1983-06-09', electionSlug: 'house-of-commons-of-the-united-kingdom-1983-06-09', slug: 'house-of-commons-of-the-united-kingdom-1983-06-09-belfast-west', title: '1983 UK general election in Northern Ireland', date: '1983-06-09', kind: 'general', seats: 1, electorate: 59750, turnoutPct: 73.3, winners: [{ name: 'Gerry Adams', personSlug: 'gerry-adams-27771', party: 'Sinn Féin' }] },
  ],
  representativeCount: 2,
  representatives: [
    { name: 'Paul Maskey', personSlug: 'paul-maskey-11', party: 'Sinn Féin', from: '2011-06-09', to: '2024-07-04', times: 5 },
    { name: 'Gerry Adams', personSlug: 'gerry-adams-27771', party: 'Sinn Féin', from: '1983-06-09', to: '2010-05-06', times: 6 },
  ],
  sameName: [{ slug: 'northern-ireland-assembly-belfast-west', title: 'Belfast West', body: 'Northern Ireland Assembly' }],
};

export const BODY = {
  slug: 'dail-eireann',
  title: 'Dáil Éireann',
  officialName: 'Dáil Éireann',
  jurisdiction: 'Republic of Ireland',
  typeLabel: 'Lower house',
  votingSystem: 'stv-hare',
  firstYear: 1918,
  lastYear: 2024,
  electionCount: 40,
  generalCount: 34,
  byElectionCount: 6,
  constituencyCount: 3,
  terms: [
    {
      electionKey: 'dail-eireann__2020-02-08', electionSlug: 'dail-eireann-2020-02-08', title: '2020 Irish general election', from: '2020-02-08', to: '2024-11-29', contests: 39, seats: 160, elected: 160,
      byElections: [{ electionSlug: 'dail-eireann-2021-07-08-dublin-bay-south', title: '2021 Dublin Bay South by-election', date: '2021-07-08' }],
      parties: [{ name: 'Fianna Fáil', seats: 38 }, { name: 'Sinn Féin', seats: 37 }, { name: 'Fine Gael', seats: 35 }, { name: 'Green Party', seats: 12 }, { name: 'Labour Party', seats: 6 }, { name: 'Social Democrats', seats: 6 }],
    },
  ],
  constituencies: [{ slug: 'dail-eireann-cork-north-central', title: 'Cork North Central', firstYear: 1981, lastYear: 2024 }],
  sources: ['Electoral Act 1923 (No. 12 of 1923), https://www.irishstatutebook.ie/eli/1923/act/12', 'Houses of the Oireachtas'],
};

export const PUBLISHER = {
  slug: 'cso',
  title: 'Central Statistics Office',
  short: 'CSO',
  jurisdiction: 'IE',
  registryId: 'cso',
  aliases: ['CSO', 'Central Statistics Office'],
  sourceCount: 2,
  mapCount: 1,
  categories: [{ name: 'Census', count: 2 }],
  sources: [
    { slug: 'census-2022-small-areas', title: 'Census 2022 small areas', date: '2023-05-30', category: 'Census' },
    { slug: 'census-2016-small-areas', title: 'Census 2016 small areas', date: '2017-04-06', category: 'Census' },
  ],
  maps: [{ slug: 'small-areas-2022', title: 'Small Areas 2022' }],
};

export const PLACE = {
  slug: 'ballymacarrett-123',
  title: 'Ballymacarrett',
  kind: 'Townlands',
  aliases: ['Baile Mhic Gearóid'],
  mapSlug: 'townlands-osni',
  mapTitle: 'Townlands (OSNI)',
  layerId: 'townlands-osni',
  featureId: '123',
  center: [-5.90123, 54.59876],
  sameName: [{ slug: 'ballymacarrett-civil-parish-9', title: 'Ballymacarrett', kind: 'Civil parishes' }],
};

/** A fresh in-memory records database, with or without the entity rows. */
function database({ entities = true, dropTable = false } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of migrationFiles()) sqlite.exec(readFileSync(file, 'utf8'));
  if (dropTable) sqlite.exec('DROP TABLE browse_entities');
  if (!entities || dropTable) return sqlite;
  transaction(sqlite, () => {
    const rows = new TableWriter(sqlite, 'browse_entities');
    /** @param {string} type @param {number} ord @param {{ slug: string, title: string }} detail @param {object} card @param {[number | null, number | null]} [years] */
    const add = (type, ord, detail, card, [from, to] = [null, null]) => rows.add({ type, slug: detail.slug, title: detail.title, ord, year_from: from, year_to: to, card: JSON.stringify(card), detail: JSON.stringify(detail) });
    add('constituencies', 0, CONSTITUENCY, { slug: CONSTITUENCY.slug, title: CONSTITUENCY.title, body: CONSTITUENCY.body.name, bodySlug: CONSTITUENCY.body.slug, contestCount: 3 }, [1922, 2024]);
    // 60 more, for the list's two pages.
    for (let i = 1; i <= 60; i += 1) {
      const slug = `dail-eireann-place-${String(i).padStart(2, '0')}`;
      add('constituencies', i, { slug, title: `Place ${String(i).padStart(2, '0')}` }, { slug, title: `Place ${i}`, body: 'Dáil Éireann', bodySlug: 'dail-eireann', contestCount: i }, [1923, 1937]);
    }
    add('bodies', 0, BODY, { slug: BODY.slug, title: BODY.title, jurisdiction: BODY.jurisdiction, electionCount: 40, constituencyCount: 3 }, [1918, 2024]);
    add('publishers', 0, PUBLISHER, { slug: PUBLISHER.slug, title: PUBLISHER.title, short: 'CSO', jurisdiction: 'IE', sourceCount: 2, mapCount: 1 }, [2017, 2023]);
    add('places', 0, PLACE, { slug: PLACE.slug, title: PLACE.title, kind: PLACE.kind, mapSlug: PLACE.mapSlug, center: PLACE.center });

    const links = new TableWriter(sqlite, 'browse_links');
    let ord = 0;
    /** @param {string} targetType @param {string} targetSlug @param {string} relation @param {string} fromType @param {string} fromSlug @param {string} fromLabel @param {number | null} year */
    const link = (targetType, targetSlug, relation, fromType, fromSlug, fromLabel, year) => links.add({ target_type: targetType, target_slug: targetSlug, ord: ord++, from_type: fromType, from_slug: fromSlug, from_label: fromLabel, relation, year });
    link('constituencies', CONSTITUENCY.slug, 'elected', 'persons', 'gerry-adams-27771', 'Gerry Adams', 1983);
    // More candidates than a group lists (20): the group says how many in all.
    for (let i = 0; i < 25; i += 1) link('constituencies', CONSTITUENCY.slug, 'candidate', 'persons', `candidate-${i}`, `Candidate ${i}`, 2000 + i);
    link('constituencies', CONSTITUENCY.slug, 'election', 'elections', CONSTITUENCY.contests[0].slug, CONSTITUENCY.contests[0].title, 2024);
    link('bodies', BODY.slug, 'election', 'elections', 'dail-eireann-2020-02-08', '2020 Irish general election', 2020);
    link('publishers', PUBLISHER.slug, 'source', 'sources', 'census-2022-small-areas', 'Census 2022 small areas', 2023);
    link('maps', 'westminster-1997', 'constituency', 'constituencies', CONSTITUENCY.slug, 'Belfast West', 2005);
  });
  return sqlite;
}

const DB = database();
const ASSETS = {
  /** @param {Request} request */
  async fetch(request) {
    return new URL(request.url).pathname === '/browse/' ? new Response(SHELL, { status: 200 }) : new Response('nf', { status: 404 });
  },
};

const ON = { CIVGRAPH_SSR_RECORDS: 'all' };
const OFF = { CIVGRAPH_SSR_RECORDS: 'none' };

/**
 * @param {string} type
 * @param {string} rest  the path after /browse/<type>/, with any query
 * @param {Record<string, unknown>} [env]
 * @param {DatabaseSync | null} [sqlite]
 */
async function get(type, rest, env = ON, sqlite = DB) {
  resetDatasetVersionCache();
  const request = new Request(`https://civgraph.net/browse/${type}/${rest}`);
  return browsePageHandler(type)({ request, env: { ...(sqlite ? { ELECTIONS_DB: toD1(openSqlite(sqlite)) } : {}), ASSETS, ...env } });
}

/** @param {string} html */
const jsonLdOf = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
/** @param {string} html */
const titleOf = (html) => /<title>([^<]*)<\/title>/.exec(html)?.[1];
/** @param {string} html */
const descriptionOf = (html) => /<meta name="description" content="([^"]*)">/.exec(html)?.[1];
/** @param {string} html */
const canonicalOf = (html) => /<link rel="canonical" href="([^"]*)">/.exec(html)?.[1];

/** The JSON-LD of a page: the record's own and the breadcrumbs', which must both parse. */
function assertJsonLd(html, type, listPath) {
  const blocks = jsonLdOf(html);
  assert.equal(blocks.length, 1, 'one JSON-LD script');
  const [record, crumbs] = blocks[0];
  assert.equal(record['@type'], type);
  assert.equal(crumbs['@type'], 'BreadcrumbList');
  assert.deepEqual(crumbs.itemListElement.map((/** @type {{ item?: string }} */ i) => i.item), ['https://civgraph.net/browse/', `https://civgraph.net${listPath}`, undefined]);
  return record;
}

test('a constituency page: header, infobox, versions by date, contests, representatives, links', async () => {
  const res = await get('constituencies', CONSTITUENCY.slug);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.equal(titleOf(html), 'Belfast West – Constituency – Civgraph');
  assert.equal(descriptionOf(html), 'Constituency · House of Commons of the United Kingdom · 1922–2024 · 1 seat · 3 contests');
  assert.equal(canonicalOf(html), `https://civgraph.net/browse/constituencies/${CONSTITUENCY.slug}`);
  assert.ok(html.includes('<h1>Belfast West</h1>'));
  assert.ok(html.includes('<p class="cg-kicker">Constituency</p>'));
  assert.ok(html.includes('West Belfast'), 'its other spellings');
  // The infobox.
  assert.ok(html.includes('<dt>Body</dt><dd><a href="/browse/bodies/house-of-commons-of-the-united-kingdom">House of Commons of the United Kingdom</a></dd>'));
  assert.ok(html.includes('<dt>Seats</dt><dd>1</dd>'));
  assert.ok(html.includes('<dt>In use</dt><dd>1922–2024</dd>'));
  assert.ok(html.includes('<dt>Contests</dt><dd>3</dd>'));
  assert.ok(html.includes('<dt>Boundary versions</dt><dd>3</dd>'));
  // The versions, by date: the map link where the map has a page, else its id as text.
  const at = (/** @type {string} */ s) => html.indexOf(s);
  assert.ok(at('westminster-1983') > 0 && at('westminster-1983') < at('Westminster constituencies 1997') && at('Westminster constituencies 1997') < at('Westminster constituencies 2008'), 'versions in date order');
  assert.ok(html.includes('<a href="/browse/maps/westminster-1997">Westminster constituencies 1997</a>'));
  assert.ok(!html.includes('href="/browse/maps/westminster-1983"'), 'a map with no page is not linked');
  // Elections held here, linked to the contest pages, the elected linked to their persons.
  assert.ok(html.includes('<a href="/browse/elections/house-of-commons-of-the-united-kingdom-2024-07-04-belfast-west">2024 UK general election in Northern Ireland</a>'));
  assert.ok(html.includes('<a href="/browse/persons/paul-maskey-11">Paul Maskey</a>'));
  assert.ok(html.includes('53.2%'));
  assert.ok(html.includes('72,315'));
  // Every table becomes cards on a phone.
  assert.equal((html.match(/<table class="cg-table cg-table--cards/g) || []).length, 3);
  // The timeline of contests.
  assert.ok(html.includes('class="cg-timeline"'));
  // Same name elsewhere: linked, never merged.
  assert.ok(html.includes('<a href="/browse/constituencies/northern-ireland-assembly-belfast-west">Belfast West</a> <span class="cg-muted">Northern Ireland Assembly</span>'));
  // What links here, with true totals.
  assert.ok(html.includes('What links here'));
  assert.ok(html.includes('Elected here <span class="cg-count">1</span>'));
  assert.ok(html.includes('Candidates <span class="cg-count">25</span>'));
  assert.ok(html.includes('25 in all'));
  // Breadcrumb to the type's list page.
  assert.ok(html.includes('href="/browse/constituencies/"'));
  const ld = assertJsonLd(html, 'AdministrativeArea', '/browse/constituencies/');
  assert.equal(ld.name, 'Belfast West');
  assert.equal(ld.url, `https://civgraph.net/browse/constituencies/${CONSTITUENCY.slug}`);
  assert.ok(!html.includes('browse.js'), 'needs no client app');
});

test('a body page: infobox from the registries, terms, constituencies, sources', async () => {
  const html = await (await get('bodies', 'dail-eireann')).text();
  assert.equal(titleOf(html), 'Dáil Éireann – Body – Civgraph');
  assert.equal(descriptionOf(html), 'Body · Republic of Ireland · 1918–2024 · 40 elections · 3 constituencies');
  assert.ok(html.includes('<h1>Dáil Éireann</h1>'));
  assert.ok(html.includes('<dt>Voting system</dt><dd>single transferable vote</dd>'), 'the election-types registry names it');
  assert.ok(html.includes('<dt>Jurisdiction</dt><dd>Republic of Ireland</dd>'));
  assert.ok(html.includes('<dt>Elections</dt><dd>40</dd>'));
  assert.ok(html.includes('<a href="/browse/elections/dail-eireann-2020-02-08">2020 Irish general election</a>'));
  assert.ok(html.includes('1: <a href="/browse/elections/dail-eireann-2021-07-08-dublin-bay-south">8 July 2021</a>'), 'by-elections counted and linked');
  assert.ok(html.includes('Fianna Fáil: 38, Sinn Féin: 37, Fine Gael: 35, Green Party: 12, Labour Party: 6<'), 'the five largest parties');
  assert.ok(!html.includes('Social Democrats: 6'));
  assert.ok(html.includes('<a href="/browse/constituencies/dail-eireann-cork-north-central">Cork North Central</a>'));
  assert.ok(html.includes('1 of 3'), 'a capped list says so');
  // The registry's sources as numbered references, the URL linked.
  assert.ok(html.includes('<li id="ref-1"><a href="https://www.irishstatutebook.ie/eli/1923/act/12" rel="noopener">Electoral Act 1923 (No. 12 of 1923)</a></li>'));
  assert.ok(html.includes('<li id="ref-2">Houses of the Oireachtas</li>'));
  assert.ok(html.includes('<a href="#ref-1">[1]</a>'));
  assertJsonLd(html, 'GovernmentOrganization', '/browse/bodies/');
});

test('a publisher page: names, jurisdiction, sources, maps, categories', async () => {
  const html = await (await get('publishers', 'cso')).text();
  assert.equal(titleOf(html), 'Central Statistics Office – Publisher – Civgraph');
  assert.equal(descriptionOf(html), 'Publisher · CSO · Republic of Ireland · 2 sources · 1 map');
  assert.ok(html.includes('<dt>Short name</dt><dd>CSO</dd>'));
  assert.ok(html.includes('<dt>Jurisdiction</dt><dd>Republic of Ireland</dd>'));
  assert.ok(html.includes('<span class="cg-aliases__label">Also known as</span> CSO</div>'), 'the spellings other than its name');
  assert.ok(html.includes('<a href="/browse/sources/census-2022-small-areas">Census 2022 small areas</a>'));
  assert.ok(html.indexOf('census-2022-small-areas') < html.indexOf('census-2016-small-areas'), 'newest first, as built');
  assert.ok(html.includes('<a href="/browse/maps/small-areas-2022">Small Areas 2022</a>'));
  assert.ok(html.includes('>Census</th><td class="cg-num" data-label="Sources">2</td>'));
  const ld = assertJsonLd(html, 'Organization', '/browse/publishers/');
  assert.equal(ld.alternateName, 'CSO');
});

test('a place page: kind, map, feature, centre, the map link and same name elsewhere', async () => {
  const html = await (await get('places', PLACE.slug)).text();
  assert.equal(titleOf(html), 'Ballymacarrett – Place – Civgraph');
  assert.equal(descriptionOf(html), 'Place · Townlands · Townlands (OSNI)');
  assert.ok(html.includes('<dt>Kind</dt><dd>Townlands</dd>'));
  assert.ok(html.includes('<dt>Map</dt><dd><a href="/browse/maps/townlands-osni">Townlands (OSNI)</a></dd>'));
  assert.ok(html.includes('<dt>Feature id</dt><dd>123</dd>'));
  assert.ok(html.includes('<dt>Centre</dt><dd>54.5988, -5.9012</dd>'));
  assert.ok(html.includes('href="/maps/#layers=townlands-osni&amp;featureMap=townlands-osni&amp;featureId=123&amp;featureName=Ballymacarrett"'));
  assert.ok(html.includes('Baile Mhic Gearóid'));
  assert.ok(html.includes('<a href="/browse/places/ballymacarrett-civil-parish-9">Ballymacarrett</a> <span class="cg-muted">Civil parishes</span>'));
  const ld = assertJsonLd(html, 'Place', '/browse/places/');
  assert.deepEqual(ld.geo, { '@type': 'GeoCoordinates', latitude: 54.59876, longitude: -5.90123 });
});

test('a missing slug is a 404; a slug in capitals finds its record', async () => {
  for (const type of ['constituencies', 'bodies', 'publishers', 'places']) {
    const res = await get(type, 'no-such-record');
    assert.equal(res.status, 404, type);
    assert.ok((await res.text()).includes('id="browseHero"'), `${type}: the Browse shell says not found`);
  }
  assert.equal((await get('bodies', 'DAIL-EIREANN')).status, 200);
});

test('a retired entity slug answers 301 to the page it became, with or without server-rendered pages', async () => {
  for (const env of [ON, OFF]) {
    for (const slug of ['opendatani', 'OpenDataNI', 'opendatani/']) {
      const res = await get('publishers', `${slug}?x=1`, env);
      assert.equal(res.status, 301, slug);
      assert.equal(res.headers.get('Location'), 'https://civgraph.net/browse/publishers/open-data-ni?x=1');
    }
  }
  // The same slug under another type is not an alias.
  assert.equal((await get('places', 'opendatani')).status, 404);
  // A retired map's page, its source page and its page record.
  for (const [type, from, to] of [['maps', 'deds-ni-1926', 'ded-1925-06-24'], ['sources', 'map-source-deds-ni-1926', 'map-source-ded-1925-06-24'],
    // an office of a body that changed its name
    ['offices', 'chair-portlaoise-town-commissioners', 'chair-maryborough-town-commissioners']]) {
    const res = await browsePageHandler(type)(/** @type {any} */ ({ request: new Request(`https://civgraph.net/browse/${type}/${from}`), env: {} }));
    assert.deepEqual([res.status, res.headers.get('Location')], [301, `https://civgraph.net/browse/${type}/${to}`]);
  }
  assert.equal(movedPath(['details', 'maps', 'deds-ni-1926.json']), '/data/browse/details/maps/ded-1925-06-24.json');
  assert.equal(movedPath(['details', 'maps', 'ded-1925-06-24.json']), null);
  assert.equal(movedPath(['details', 'offices', 'chair-muine-bheag-town-commissioners.json']), '/data/browse/details/offices/chair-bagnalstown-town-commissioners.json');
  assert.equal(movedPath(['details', 'offices', 'chair-bagnalstown-town-commissioners.json']), null);
  const api = retiredSourceRedirect(new URL('https://civgraph.net/_api/sources?slug=map-source-deds-ni-1926'));
  assert.equal(api?.headers.get('Location'), 'https://civgraph.net/_api/sources?slug=map-source-ded-1925-06-24');
  assert.equal(resolveEntitySlugAlias('publishers', 'open-data-ni'), 'open-data-ni');
  for (const [type, from, to] of ENTITY_SLUG_ALIASES) {
    assert.equal(resolveEntitySlugAlias(type, from), to);
    assert.notEqual(from, to);
  }
});

test('a census statistic\'s old source page answers 301 with its one page', async () => {
  // Statistics had a second page among the sources until 8 Dec 2026 (owner).
  assert.equal(statisticOfSourceSlug('table-data-2021-unemployed-ward'), 'data-2021-unemployed-ward');
  assert.equal(statisticOfSourceSlug('map-source-ward-1984'), null);
  const res = await get('sources', 'table-data-2021-unemployed-ward?x=1');
  assert.deepEqual([res.status, res.headers.get('Location')], [301, 'https://civgraph.net/browse/maps/data-2021-unemployed-ward?x=1']);
});

test('a place slug published with its layer id’s old "-test" spelling answers 301 to its new slug (launch decision D6)', async () => {
  const sqlite = database();
  const slug = 'abbey-tailte-centres-of-population-vector-1557';
  const place = { ...PLACE, slug, title: 'Abbey', layerId: 'tailte-centres-of-population-vector', featureId: 'tailte-centres-of-population-vector-test-1557', sameName: [] };
  transaction(sqlite, () => {
    const rows = new TableWriter(sqlite, 'browse_entities');
    rows.add({ type: 'places', slug, title: 'Abbey', ord: 1, year_from: null, year_to: null, card: JSON.stringify({ slug, title: 'Abbey' }), detail: JSON.stringify(place) });
  });
  const old = await get('places', 'abbey-tailte-centres-of-population-vector-test-1557?from=search', ON, sqlite);
  assert.equal(old.status, 301);
  assert.equal(old.headers.get('location'), `https://civgraph.net/browse/places/${slug}?from=search`);
  const fresh = await get('places', slug, ON, sqlite);
  assert.equal(fresh.status, 200);
  assert.ok((await fresh.text()).includes('tailte-centres-of-population-vector-test-1557'), 'the feature id itself is unchanged');
  // In any case, and with server-rendered pages off too (the alias is answered before any lookup).
  const caps = await get('places', 'ABBEY-tailte-centres-of-population-vector-test-1557', OFF, sqlite);
  assert.equal(caps.status, 301);
  assert.equal(caps.headers.get('location'), `https://civgraph.net/browse/places/${slug}`);
  assert.equal(resolveEntitySlugAlias('places', 'abbey-tailte-centres-of-population-vector-test-1557'), slug);
  // Only places, and only that spelling: a real "test" in a slug is left alone.
  assert.equal(resolveEntitySlugAlias('publishers', 'abbey-tailte-centres-of-population-vector-test-1557'), 'abbey-tailte-centres-of-population-vector-test-1557');
  assert.equal(resolveEntitySlugAlias('places', 'kiltest-1011'), 'kiltest-1011');
  assert.equal((await get('places', 'kiltest-1011', ON, sqlite)).status, 404);
  assert.equal(await loadEntity(toD1(openSqlite(sqlite)), 'places', slug).then((r) => r?.slug), slug);
});

test('a database without browse_entities, or with it empty, serves the generic head, never a 404', async () => {
  for (const sqlite of [database({ dropTable: true }), database({ entities: false })]) {
    const res = await get('constituencies', CONSTITUENCY.slug, ON, sqlite);
    assert.equal(res.status, 200);
    assert.equal(titleOf(await res.text()), 'Browse – Civgraph');
    const list = await get('constituencies', '', ON, sqlite);
    assert.equal(list.status, 302, 'no list to show: Browse');
    assert.equal(list.headers.get('Location'), 'https://civgraph.net/browse/#/constituencies');
  }
  assert.equal(await loadEntity(toD1(openSqlite(database({ dropTable: true }))), 'bodies', 'dail-eireann'), undefined);
  assert.equal(await loadEntity(toD1(openSqlite(DB)), 'bodies', 'nothing'), null);
  assert.equal(await loadEntityList(toD1(openSqlite(database({ entities: false }))), 'bodies', 1), undefined);
});

test('with server rendering off, an entity record gets the Browse shell with its head', async () => {
  const res = await get('constituencies', CONSTITUENCY.slug, OFF);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes('id="browseHero"'));
  assert.equal(titleOf(html), 'Belfast West – Constituency – Civgraph');
  assert.ok(html.includes('<h1 class="browse-title">Belfast West</h1>'));
  assert.ok(!html.includes('cg-record-header'));
  assert.equal((await get('constituencies', 'no-such-record', OFF)).status, 404);
});

test('the list page: a table of 50, the pager, canonical, search link', async () => {
  const res = await get('constituencies', '');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.equal(titleOf(html), 'Constituencies – Civgraph');
  assert.equal(descriptionOf(html), 'Constituencies · 61 records');
  assert.equal(canonicalOf(html), 'https://civgraph.net/browse/constituencies/');
  assert.ok(html.includes('<h1>Constituencies</h1>'));
  assert.equal((html.match(/<tr>/g) || []).length, 51, 'a header row and 50 rows');
  assert.ok(html.includes(`<a href="/browse/constituencies/${CONSTITUENCY.slug}">Belfast West</a>`));
  assert.ok(html.includes('<a href="/browse/bodies/house-of-commons-of-the-united-kingdom">House of Commons of the United Kingdom</a>'));
  assert.ok(html.includes('1–50 of 61'));
  assert.ok(html.includes('<a href="/browse/constituencies/?page=2" rel="next">Next</a>'));
  assert.ok(!html.includes('rel="prev"'));
  assert.ok(html.includes('href="/browse/#/search?type=constituencies"'));
  assert.ok(html.includes('class="cg-table cg-table--cards'));
  const [blocks] = jsonLdOf(html);
  assert.deepEqual(blocks.map((/** @type {{ '@type': string }} */ b) => b['@type']), ['CollectionPage', 'BreadcrumbList']);

  const second = await (await get('constituencies', '?page=2')).text();
  assert.equal(canonicalOf(second), 'https://civgraph.net/browse/constituencies/?page=2');
  assert.equal(titleOf(second), 'Constituencies – 2 – Civgraph');
  assert.equal((second.match(/<tr>/g) || []).length, 12);
  assert.ok(second.includes('51–61 of 61'));
  assert.ok(second.includes('<a href="/browse/constituencies/" rel="prev">Previous</a>'));
  assert.ok(!second.includes('rel="next"'));

  assert.equal((await get('constituencies', '?page=3')).status, 404, 'past the end');
  assert.equal((await get('constituencies', '?page=0')).status, 404);
  assert.equal((await get('constituencies', '?page=abc')).status, 404);
  // With server rendering off the list is still served: there is no other list of these types.
  assert.equal((await get('bodies', '', OFF)).status, 200);
  // No binding: Browse.
  const unbound = await get('places', '', ON, null);
  assert.equal(unbound.status, 302);
});

test('the older types keep their empty-path redirect to Browse', async () => {
  const res = await get('persons', '');
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('Location'), 'https://civgraph.net/browse/#/persons');
});

test('each list type renders its own columns', async () => {
  for (const [type, needle] of [['bodies', '<td data-label="Jurisdiction">Republic of Ireland</td>'], ['publishers', '<td data-label="Short name">CSO</td>'], ['places', '<a href="/browse/maps/townlands-osni">townlands-osni</a>']]) {
    const html = await (await get(type, '')).text();
    assert.ok(html.includes(needle), type);
  }
});
