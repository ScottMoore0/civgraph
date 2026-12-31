// National Archives of Ireland links on Browse record pages (owner-approved #17, 31 Dec 2026):
// data schema, exact verified counts (1,040 individual links across 468 pages + 27 county-level
// ENV/1 sub-series across 28 county/city council pages), live target resolution, URL construction
// in one place, HTML escaping, and SSR rendering across election, contest, office, place and body templates.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { slugify } from '@civgraph/core/format.js';
import { toHtmlString } from '@civgraph/core/html.js';
import {
  NAI_ENTRY_URL_PREFIX,
  NAI_SECTION_HEADING,
  NAI_SECTION_NOTES,
  allNaiPageKeys,
  naiEntryUrl,
  naiLinksFor,
  naiPageKey,
} from '@civgraph/core/nai-links.mjs';
import { bodyBody } from '@civgraph/ui/templates/records/body.js';
import { electionBody } from '@civgraph/ui/templates/records/election.js';
import { naiLinksSection, renderNaiLinksSection } from '@civgraph/ui/templates/records/nai-links.js';
import { officeBody } from '@civgraph/ui/templates/records/office.js';
import { placeBody } from '@civgraph/ui/templates/records/place.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DOC = JSON.parse(readFileSync(path.join(ROOT, 'data/database/nai-links.json'), 'utf8'));

test('nai-links: schema, URL prefix, valid prirefs, no duplicates per page, deterministic order', () => {
  assert.equal(DOC.schemaVersion, 1);
  assert.equal(DOC.entryUrlPrefix, 'https://nationalarchives.ie/advanced-search/#!/details/');
  assert.equal(NAI_ENTRY_URL_PREFIX, DOC.entryUrlPrefix);
  const pageKeys = Object.keys(DOC.pages);
  assert.deepEqual(pageKeys, allNaiPageKeys());
  assert.deepEqual(pageKeys, [...pageKeys].sort());

  const validTypes = new Set(['elections', 'places', 'bodies', 'offices']);
  const validKinds = new Set(Object.keys(NAI_SECTION_NOTES));

  for (const [pageKey, page] of Object.entries(DOC.pages)) {
    const slash = pageKey.indexOf('/');
    assert.ok(slash > 0, `page key has type/slug: ${pageKey}`);
    const type = pageKey.slice(0, slash);
    const slug = pageKey.slice(slash + 1);
    assert.ok(validTypes.has(type), `valid record type for ${pageKey}`);
    assert.ok(slug.length > 0 && !slug.includes('/'), `valid slug for ${pageKey}`);
    assert.ok(validKinds.has(page.kind), `valid kind ${page.kind} on ${pageKey}`);
    assert.ok(Array.isArray(page.groups) && page.groups.length > 0, `non-empty groups on ${pageKey}`);

    const seenPrirefs = new Set();
    for (const group of page.groups) {
      assert.equal(typeof group.head, 'string');
      assert.ok(group.head.trim().length > 0, `non-empty head on ${pageKey}`);
      assert.ok(Array.isArray(group.items) && group.items.length > 0, `non-empty items on ${pageKey}`);
      for (const item of group.items) {
        assert.match(item.priref, /^\d+$/, `numeric priref on ${pageKey}: ${item.priref}`);
        assert.ok(!seenPrirefs.has(item.priref), `duplicate priref ${item.priref} on ${pageKey}`);
        seenPrirefs.add(item.priref);
        assert.equal(typeof item.ref, 'string');
        assert.ok(item.ref.trim().length > 0, `non-empty ref on ${pageKey}`);
        const url = naiEntryUrl(item.priref);
        assert.match(url, /^https:\/\/nationalarchives\.ie\/advanced-search\/#!\/details\/\d+$/);
        if (item.years !== undefined) {
          assert.match(item.years, /^\d{4}(?:\u2013\d{4})?$/, `plain year or span on ${pageKey}: ${item.years}`);
        }
        if (item.place !== undefined) {
          assert.equal(typeof item.place, 'string');
          assert.ok(item.place.trim().length > 0, `non-empty place on ${pageKey}`);
        }
      }
    }
  }
});

test('nai-links: exact verified counts match owner-approved #17 specification', () => {
  const indivByKind = { election: 0, referendum: 0, parish: 0, body: 0, council: 0, office: 0 };
  const indivPages = new Set();
  const countyPrirefs = new Set();
  const countyRefs = new Set();
  let countyPlacements = 0;

  for (const [pageKey, page] of Object.entries(DOC.pages)) {
    for (const group of page.groups) {
      for (const item of group.items) {
        if (item.countySeries) {
          countyPlacements += 1;
          countyPrirefs.add(item.priref);
          countyRefs.add(item.ref);
          assert.match(item.ref, /^ENV\/1\/\d+$/);
          assert.match(group.head, /^All files on councils in /);
          assert.equal(page.kind, 'council');
          assert.ok(pageKey.startsWith('offices/'));
        } else {
          indivByKind[page.kind] += 1;
          indivPages.add(pageKey);
        }
      }
    }
  }

  const indivTotal = Object.values(indivByKind).reduce((a, b) => a + b, 0);
  assert.equal(indivTotal, 1040);
  assert.equal(indivPages.size, 468);
  assert.deepEqual(indivByKind, {
    election: 473,
    parish: 221,
    body: 131,
    council: 110,
    referendum: 96,
    office: 9,
  });
  assert.equal(countyPrirefs.size, 27);
  assert.equal(countyRefs.size, 27);
  assert.equal(countyPlacements, 28);
  assert.equal(Object.keys(DOC.pages).length, 488);
});

test('nai-links: every target page resolves cleanly against Civgraph records', () => {
  const pageKeys = allNaiPageKeys();

  // 1. Offices (councils, county ENV/1 offices, parliamentary offices) -> data/offices/offices.json
  const officesDoc = JSON.parse(readFileSync(path.join(ROOT, 'data/offices/offices.json'), 'utf8'));
  const officeSlugs = new Set(officesDoc.offices.map((o) => o.slug || o.id));
  const missingOffices = pageKeys
    .filter((k) => k.startsWith('offices/'))
    .map((k) => k.slice('offices/'.length))
    .filter((slug) => !officeSlugs.has(slug));
  assert.deepEqual(missingOffices, [], 'every NAI office/council target exists in data/offices/offices.json');

  // 2. Parishes -> render/metadata/feature-indexes/civil-parishes-all-island-vector.json
  const parishesPath = path.join(ROOT, 'render/metadata/feature-indexes/civil-parishes-all-island-vector.json');
  const parishesDoc = JSON.parse(readFileSync(parishesPath, 'utf8'));
  const parishSlugs = new Set();
  for (const item of parishesDoc.items || []) {
    const id = String(item.id ?? '').replace(/^-/, '');
    parishSlugs.add(`${slugify(item.name || '')}-${slugify(id)}`);
  }
  const missingParishes = pageKeys
    .filter((k) => k.startsWith('places/'))
    .map((k) => k.slice('places/'.length))
    .filter((slug) => !parishSlugs.has(slug));
  assert.deepEqual(missingParishes, [], 'every NAI parish target exists in civil-parishes-all-island-vector.json');

  // 3. Bodies -> data/elections-source/data/elections/<slug> (each body with elections gets a Browse body page)
  const missingBodies = pageKeys
    .filter((k) => k.startsWith('bodies/'))
    .map((k) => k.slice('bodies/'.length))
    .filter((slug) => !existsSync(path.join(ROOT, 'data/elections-source/data/elections', slug)));
  assert.deepEqual(missingBodies, [], 'every NAI body target exists under data/elections-source/data/elections/');

  // 4. Elections & contests -> tmp/records/browse/elections-list.json (when generated records are present)
  const electionsListPath = path.join(ROOT, 'tmp/records/browse/elections-list.json');
  if (existsSync(electionsListPath)) {
    const elDoc = JSON.parse(readFileSync(electionsListPath, 'utf8'));
    const elSlugs = new Set((elDoc.items || []).map((item) => item.slug).filter(Boolean));
    const missingElections = pageKeys
      .filter((k) => k.startsWith('elections/'))
      .map((k) => k.slice('elections/'.length))
      .filter((slug) => !elSlugs.has(slug));
    assert.deepEqual(missingElections, [], 'every NAI election/contest target exists in tmp/records/browse/elections-list.json');
  }
});

test('nai-links: URL helper builds valid links in one place and rejects invalid prirefs', () => {
  assert.equal(naiEntryUrl('110067854'), 'https://nationalarchives.ie/advanced-search/#!/details/110067854');
  assert.equal(naiEntryUrl(111115772), 'https://nationalarchives.ie/advanced-search/#!/details/111115772');
  assert.equal(naiEntryUrl(''), '');
  assert.equal(naiEntryUrl(null), '');
  assert.equal(naiEntryUrl('javascript:alert(1)'), '');
  assert.equal(naiEntryUrl('110067854/../../etc'), '');
  assert.equal(naiPageKey('elections', 'dail-eireann-1973-02-28'), 'elections/dail-eireann-1973-02-28');
  assert.equal(naiPageKey('elections', ''), '');
  assert.equal(naiLinksFor('elections/does-not-exist'), null);
});

test('nai-links: SSR templates render approved layout, wording, constituency labels, and ENV/1 links', () => {
  // 1. 1973 Irish general election: 20 links, constituency labels, placed between Election literature and Data
  const electionHtml = toHtmlString(electionBody({
    kind: 'election',
    election: {
      key: 'dail-eireann__1973-02-28',
      slug: 'dail-eireann-1973-02-28',
      title: '1973 Irish general election',
      body: 'Dáil Éireann',
      date: '1973-02-28',
      kind: 'general',
      votingSystem: 'stv',
      meta: { bodySlug: 'dail-eireann' },
    },
    contests: [],
    sources: [],
    elected: [],
    literature: [{ title: 'Manifesto', url: 'https://irishelectionliterature.com/1', published: '1973-02-01', candidates: [] }],
  }).body);
  assert.ok(electionHtml.includes('<details class="cg-record-section" id="nai" open>'));
  assert.ok(electionHtml.includes(`<h2>${NAI_SECTION_HEADING} <span class="cg-count">20</span></h2>`));
  assert.ok(electionHtml.includes('Files about this election. Each link opens the Archives’ own entry.'));
  assert.ok(electionHtml.includes('Calling the election: <a href="https://nationalarchives.ie/advanced-search/#!/details/110067854" rel="noopener">2003/16/592</a><span class="cg-muted"> (1972)</span>'));
  assert.ok(electionHtml.includes('Clare: <a href="https://nationalarchives.ie/advanced-search/#!/details/110190911" rel="noopener">2004/4/355</a><span class="cg-muted"> (1973)</span>'));
  assert.ok(electionHtml.includes('<a href="https://nationalarchives.ie/advanced-search/#!/details/110190923" rel="noopener">2004/4/367</a><span class="cg-muted"> (1973–1975)</span>'));
  assert.ok(electionHtml.indexOf('id="literature"') < electionHtml.indexOf('id="nai"'));
  assert.ok(electionHtml.indexOf('id="nai"') < electionHtml.indexOf('id="data"'));

  // 2. Contest page with NAI link (1997 UK general election - Belfast East)
  const contestHtml = toHtmlString(electionBody({
    kind: 'contest',
    election: {
      key: 'house-of-commons-of-the-united-kingdom__1997-05-01',
      slug: 'house-of-commons-of-the-united-kingdom-1997-05-01',
      title: '1997 UK general election in Northern Ireland',
      body: 'House of Commons of the United Kingdom',
      date: '1997-05-01',
      kind: 'general',
      votingSystem: 'fptp',
      meta: { bodySlug: 'house-of-commons-of-the-united-kingdom' },
    },
    contest: { seq: 1, name: 'Belfast East', slug: 'belfast-east', seatsTotal: 1, electorate: 60000, quota: null, turnoutPct: 62, sourceFile: null, meta: null },
    candidates: [],
    citations: [],
  }).body);
  assert.ok(contestHtml.includes('id="nai"'));
  assert.ok(contestHtml.includes('Files about this election. Each link opens the Archives’ own entry.'));

  // 3. Council office page with individual links + county ENV/1 link (Donegal County Council)
  const donegalHtml = toHtmlString(officeBody({
    slug: 'councillor-donegal',
    title: 'Member of Donegal County Council',
    institution: 'Donegal County Council',
    holders: [],
  }).body);
  assert.ok(donegalHtml.includes('<details class="cg-record-section" id="nai" open>'));
  assert.ok(donegalHtml.includes('<h2>National Archives of Ireland <span class="cg-count">4</span></h2>'));
  assert.ok(donegalHtml.includes('Files about this council. Each link opens the Archives’ own entry.'));
  assert.ok(donegalHtml.includes('Minutes and meetings: <a href="https://nationalarchives.ie/advanced-search/#!/details/111128196" rel="noopener">2015/49/28</a><span class="cg-muted"> (1922)</span>'));
  assert.ok(donegalHtml.includes('All files on councils in County Donegal: <a href="https://nationalarchives.ie/advanced-search/#!/details/111115772" rel="noopener">ENV/1/6</a>'));

  // 4. Parish place page (Farahy, County Cork)
  const parishHtml = toHtmlString(placeBody({
    slug: 'farahy-6483164',
    title: 'Farahy',
    county: 'Cork',
  }).body);
  assert.ok(parishHtml.includes('<h2>National Archives of Ireland <span class="cg-count">1</span></h2>'));
  assert.ok(parishHtml.includes('About this parish. Each link opens the Archives’ own entry.'));
  assert.ok(parishHtml.includes('Ordnance Survey field name book: <a href="https://nationalarchives.ie/advanced-search/#!/details/110432184" rel="noopener">OS/88/Cork/156</a><span class="cg-muted"> (1840)</span>'));

  // 5. Assembly / body page (Seanad Éireann)
  const bodyHtml = toHtmlString(bodyBody({
    slug: 'seanad-eireann',
    title: 'Seanad Éireann',
    firstYear: 1922,
    lastYear: 2025,
  }).body);
  assert.ok(bodyHtml.includes('id="nai"'));
  assert.ok(bodyHtml.includes('Files about this body. Each link opens the Archives’ own entry.'));
  assert.ok(bodyHtml.includes('Seanad Éireann: how it is elected:'));

  // 6. Unmatched pages render no NAI section
  assert.equal(naiLinksSection('elections', 'no-such-election'), '');
  assert.equal(toHtmlString(placeBody({ slug: 'no-such-place-1', title: 'Nowhere' }).body).includes('id="nai"'), false);
});

test('nai-links: HTML escaping prevents raw markup injection in headings, labels, refs and years', () => {
  const rendered = toHtmlString(renderNaiLinksSection({
    kind: 'election',
    note: 'Note <script>alert(1)</script>',
    total: 1,
    groups: [{
      head: 'Heading <b>x</b>',
      items: [{ priref: '110067854', ref: 'REF<1>&"2"', years: '1973<x>', place: 'Clare & <script>' }],
    }],
  }));
  assert.doesNotMatch(rendered, /<script>/);
  assert.doesNotMatch(rendered, /<b>x<\/b>/);
  assert.ok(rendered.includes('Heading &lt;b&gt;x&lt;/b&gt;: Clare &amp; &lt;script&gt;: '));
  assert.ok(rendered.includes('>REF&lt;1&gt;&amp;&quot;2&quot;</a>'));
  assert.ok(rendered.includes('(1973&lt;x&gt;)'));
});
