// The Irish University Libraries Search (28 Nov 2026): the request logic its endpoints share
// (packages/api/src/handlers/libraries/_query.js, over QUB's), the app's URL state, its markup and its
// state machines (site/apps/library-search/), and its palette. The endpoints themselves are
// the functions test library-api.test.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildLibraryMatch, groupWorks, isLibraryId, pageFromPath, readParams, recordPath as serverRecordPath, sortKey } from '@civgraph/api/handlers/libraries/_query.js';
import { recordHead } from '@civgraph/api/handlers/libraries/page.js';
import { apiQuery, keyPath, libraryIds, parseRoute, recordKey, recordPath, searchPath, searchQuery, yearsInverted, hasFilters } from '../../site/apps/library-search/url-state.js';
import {
  heldByList, libraryFilters, libraryName, libraryShort, recordMissing, recordPage, resultCard, setLibraries, setTagNames, sourcesPage, statsLine, statusLine,
} from '../../site/apps/library-search/views.js';
import { COPY_FLASH, RESULTS, VIEW } from '../../site/apps/library-search/state-machines.js';
import { exportBar } from '../../site/pkg/ui/search-app/templates.js';

/** @typedef {import('../../site/apps/library-search/api.js').Library} Library */

/** @type {Library[]} */
const LIBS = [
  { id: 'qub', name: 'Queen’s University Belfast', short: 'QUB', library: 'Queen’s University Belfast Library', catalogueUrl: 'https://qub.example/', snapshot: 'Nov 2026', credit: 'QUB credit.', records: 10, catalogueTotal: 1000, works: 9 },
  { id: 'ul', name: 'University of Limerick', short: 'UL', library: 'Glucksman Library, University of Limerick', catalogueUrl: '', snapshot: 'Nov 2026', credit: 'UL credit.', records: 4, catalogueTotal: null, works: 4 },
];
setLibraries(LIBS);
setTagNames([{ tag: 'C', name: 'Elections and representation' }]);

test('request: QUB\'s parameters plus the libraries; no scope; the match takes any library', () => {
  const p = readParams(new URLSearchParams('q=poor law&lib=UL,qub,ul,../x,&scope=out&tag=c&sort=title&dir=desc'));
  assert.deepEqual(p.libs, ['qub', 'ul']);
  assert.equal(p.scope, 'in', 'the combined catalogue holds only records within scope');
  assert.deepEqual(p.tags, ['C']);
  assert.equal(buildLibraryMatch(p), '{title author subjects notes}:"poor" AND {title author subjects notes}:"law"* AND facets:scopein AND facets:tagc AND (facets:srcqub OR facets:srcul)');
  assert.equal(buildLibraryMatch({ q: '', tags: [], libs: [] }), 'facets:scopein');
  assert.equal(buildLibraryMatch({ q: 'x -y', tags: [], libs: ['ul'] }), '{title author subjects notes}:"x" AND facets:scopein NOT {title author subjects notes}:"y" AND (facets:srcul)');
  assert.equal(sortKey('relevance'), 'bm25(lib_work_fts, 10.0, 4.0, 3.0, 1.0, 0.0)');
  assert.equal(sortKey('title'), 'q.sort_title');
  assert.equal(sortKey('year', 'DESC'), 'coalesce(q.year, -1)');
  assert.ok(isLibraryId('galway') && !isLibraryId('Galway') && !isLibraryId('a') && !isLibraryId('../x'));
});

test('request: the addresses the page handler serves', () => {
  assert.deepEqual(pageFromPath('/libraries'), { view: 'search' });
  assert.deepEqual(pageFromPath('/libraries/'), { view: 'search' });
  assert.deepEqual(pageFromPath('/libraries/sources'), { view: 'sources' });
  assert.deepEqual(pageFromPath('/libraries/ul/991003139699703496'), { view: 'record', source: 'ul', mmsId: '991003139699703496' });
  assert.equal(pageFromPath('/libraries/a/b/c'), null);
  assert.equal(pageFromPath('/qub'), null);
  assert.equal(serverRecordPath('ul', '99'), recordPath('ul', '99'), 'the server and the app write one address');
  const head = recordHead({ source: 'ul', mmsId: '99', title: 'A title', author: 'An author' }, 'Glucksman Library, University of Limerick');
  assert.equal(head.title, 'A title – Glucksman Library, University of Limerick catalogue record – Civgraph');
  assert.equal(head.url, 'https://civgraph.net/libraries/ul/99');
});

test('request: a page of holdings becomes works, each showing one library\'s own record', () => {
  const h = (/** @type {number} */ work, /** @type {string} */ source, /** @type {string} */ title) => ({ work, workKey: `w${work}`, workTags: 'CG', source, mmsId: `99${work}${source.length}`,
    title, author: '', imprint: '', year: 1900, format: 'Book', holdingUrl: `https://${source}/${work}` });
  const rows = [h(1, 'qub', 'Q title'), h(1, 'ul', 'U title'), h(2, 'ul', 'U only')];
  const works = groupWorks(rows);
  assert.equal(works.length, 2);
  assert.equal(works[0]?.library, 'qub');
  assert.equal(works[0]?.title, 'Q title');
  assert.deepEqual(works[0]?.heldBy.map((x) => x.library), ['qub', 'ul']);
  assert.deepEqual(works[0]?.tags, ['C', 'G']);
  const preferUl = groupWorks(rows, ['ul']);
  assert.equal(preferUl[0]?.library, 'ul');
  assert.equal(preferUl[0]?.title, 'U title', 'UL\'s own title, never QUB\'s under UL\'s name');
  assert.equal(preferUl[0]?.holdingUrl, 'https://ul/1');
});

test('URL state: the libraries in the address, the record and sources views', () => {
  const r = parseRoute('/libraries', '?q=poor+law&lib=ul,QUB,zz9,ul&tag=c&format=map&from=1838&sort=year&dir=desc');
  assert.equal(r.view, 'search');
  assert.deepEqual(r.search.libs, ['qub', 'ul']);
  assert.equal(searchQuery(r.search), '?q=poor+law&tag=C&format=map&lib=qub%2Cul&from=1838&sort=year&dir=desc');
  assert.equal(apiQuery({ ...r.search, title: 'Union' }), '?q=poor+law+title%3A%22Union%22&tag=C&format=map&lib=qub%2Cul&from=1838&sort=year&dir=desc');
  assert.deepEqual(parseRoute('/libraries/ul/991003139699703496', '').view, 'record');
  const rec = parseRoute('/libraries/ul/991003139699703496', '');
  assert.ok(rec.view === 'record' && rec.library === 'ul' && rec.id === '991003139699703496');
  assert.equal(parseRoute('/libraries/sources', '?lib=ul').view, 'sources');
  assert.equal(parseRoute('/libraries/UL/12', '').view, 'search', 'a library id is lower case');
  assert.equal(searchPath(parseRoute('/libraries', '').search), '/libraries');
  assert.deepEqual(libraryIds(' DCU, galway,,x '), ['dcu', 'galway']);
  assert.equal(keyPath(recordKey('ul', '99')), '/libraries/ul/99');
  assert.ok(hasFilters(parseRoute('/libraries', '?lib=ul').search));
  assert.ok(yearsInverted(parseRoute('/libraries', '?from=1900&to=1800').search));
});

test('markup: a card shows whose record it is and every holder, each linked to its own library', () => {
  const card = resultCard({ workKey: 'w1', library: 'ul', mmsId: '993', title: 'A <title>', author: 'An author', imprint: 'Limerick, 1900', year: 1900, format: 'Map',
    tags: ['C'], url: '/libraries/ul/993', holdingUrl: 'https://ul/993',
    heldBy: [{ library: 'qub', mmsId: '991', url: '/libraries/qub/991', holdingUrl: 'https://qub/991' }, { library: 'ul', mmsId: '993', url: '/libraries/ul/993', holdingUrl: 'https://ul/993' }] });
  assert.match(card, /<a href="\/libraries\/ul\/993" data-go="\/libraries\/ul\/993">A &lt;title&gt;<\/a>/);
  assert.match(card, /Record from UL/);
  assert.match(card, /<a href="https:\/\/qub\/991" target="_blank" rel="noopener" title="The record in Queen’s University Belfast Library’s catalogue">QUB ↗<\/a>/);
  assert.match(card, /<a href="https:\/\/ul\/993"[^>]*>UL ↗<\/a>/);
  assert.match(card, /Elections and representation/);
  assert.match(heldByList([]), /Held by/);
  assert.equal(libraryShort('dcu'), 'DCU', 'before the figures arrive, the id');
  assert.equal(libraryName('ul'), 'Glucksman Library, University of Limerick');
});

test('markup: the library filters carry the search\'s counts, else the titles each holds', () => {
  const plain = libraryFilters(LIBS, ['ul']);
  assert.match(plain, /value="ul" checked/);
  assert.match(plain, /Queen’s University Belfast <span class="qs-count" data-lib-count="qub">\(9\)<\/span>/);
  const counted = libraryFilters(LIBS, [], [{ library: 'qub', n: 10000, capped: true }, { library: 'ul', n: 3, capped: false }]);
  assert.match(counted, /\(more than 10,000\)/);
  assert.match(counted, /data-lib-count="ul">\(3\)/);
  assert.equal(statusLine(1, false), '1 title');
  assert.equal(statusLine(0, false), 'No titles match. Try fewer words or filters.');
  assert.equal(statusLine(null, false), '');
  assert.match(statsLine({ records: 14, works: 13, multiHeld: 1, libraries: LIBS, tags: [] }), /^13 titles within Civgraph scope from 2 university library catalogues \(14 records; 1 titles held by more than one library\)\.$/);
  assert.doesNotMatch(exportBar({ cls: 'x', buttonCls: 'b', resultsId: 'r', resultsLabel: 'R', note: 'n' }), /<a /, 'no "Export all" link without a file');
});

test('markup: a record page is one library\'s record, with its credit, its link and every holder', () => {
  /** @type {import('../../site/apps/library-search/api.js').RecordAnswer} */
  const answer = {
    holdingUrl: 'https://ul/993', credit: 'UL credit.', sharedSource: false,
    library: { id: 'ul', name: 'University of Limerick', short: 'UL', library: 'Glucksman Library, University of Limerick', snapshot: 'Nov 2026', catalogueUrl: '' },
    heldBy: [
      { library: 'qub', short: 'QUB', name: 'Queen’s University Belfast Library', mmsId: '991', title: 'Q', imprint: '', url: '/libraries/qub/991', holdingUrl: 'https://qub/991' },
      { library: 'ul', short: 'UL', name: 'Glucksman Library, University of Limerick', mmsId: '993', title: 'U', imprint: '', url: '/libraries/ul/993', holdingUrl: 'https://ul/993' },
    ],
    item: { mmsId: '993', title: 'U title', author: '', imprint: '', year: 1900, dateText: '', format: 'Book', language: '', shelfMark: '', subjects: [], inScope: true, tags: ['C'],
      scopeReason: '', scopeMethod: 'rules', responsibility: '', uniformTitle: '', variantTitles: [], edition: '', extent: '', series: [], notes: [], contents: '', summary: '',
      contributors: [], isbn: [], issn: [], oclc: [], catalogingSource: '', lcClass: '', dewey: '', govDocNumber: '', places: [],
      holdings: [{ library: 'Glucksman', location: 'Floor 2', callNumber: 'JN 1', availability: '' }], online: [] },
  };
  const page = recordPage(answer, { back: '/libraries?q=x', nav: { prev: 'qub/991', next: null, position: 2, total: 2 } });
  assert.match(page, /<h2 class="qs-rec__title" tabindex="-1">U title<\/h2>/);
  assert.match(page, /Held at UL \(Nov 2026\)/);
  assert.match(page, /View this record in Glucksman Library, University of Limerick’s catalogue ↗/);
  assert.match(page, /<a href="\/libraries\/qub\/991" data-go="\/libraries\/qub\/991">QUB’s record<\/a> · <a href="https:\/\/qub\/991"/);
  assert.match(page, /<span class="qs-muted">This record<\/span> · <a href="https:\/\/ul\/993"/);
  assert.match(page, /<p>UL credit\.<\/p>/);
  assert.match(page, /href="\/libraries\/qub\/991" data-go="\/libraries\/qub\/991">‹ Previous/, 'the pager walks the loaded results by record key');
  assert.match(page, /<li><a href="#qs-heldby" data-jump="qs-heldby">Held by<\/a><\/li>/);
  assert.match(page, /not UL’s\./);
  assert.match(recordMissing('ul', '42', '/libraries'), /Record 42 of Glucksman Library, University of Limerick is not among the records within Civgraph scope\./);
  const sources = sourcesPage({ records: 14, works: 13, multiHeld: 1, libraries: LIBS, tags: [] }, '/libraries');
  assert.match(sources, /10 within Civgraph scope, of 1,000 in its catalogue/);
  assert.match(sources, /4 within Civgraph scope<\/td>/);
  assert.match(sources, /QUB credit\./);
  assert.match(sources, /<a href="https:\/\/qub\.example\/" target="_blank" rel="noopener">Queen’s University Belfast Library’s own catalogue ↗<\/a>/);
});

test('state machines: every forbidden move throws', () => {
  for (const machine of [RESULTS, VIEW, COPY_FLASH]) {
    for (const from of machine.states) {
      for (const to of machine.states) {
        if (machine.can(from, to)) machine.assertTransition(from, to);
        else assert.throws(() => machine.assertTransition(from, to), /is not a transition/);
      }
    }
  }
  assert.equal(RESULTS.name, 'libraries results');
  assert.deepEqual([...VIEW.states].sort(), ['record', 'search', 'sources']);
  assert.ok(VIEW.can('sources', 'record') && VIEW.can('record', 'record'));
  assert.equal(RESULTS.can('done', 'loading'), false);
});

test('the palette: Civgraph\'s own tokens, and text passes WCAG AA on the surfaces it sits on', () => {
  const tokens = readFileSync(new URL('../../packages/ui/assets/tokens.css', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../../site/apps/library-search/app.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /--qub-|font-qub/, 'not QUB\'s look');
  const role = (/** @type {string} */ name) => {
    const m = new RegExp(`${name}:\\s*var\\((--[a-z0-9-]+)\\)`).exec(css);
    assert.ok(m, name);
    return /** @type {string} */ (m[1]);
  };
  // the light values: the first definition of each token in tokens.css (the :root block)
  const hex = (/** @type {string} */ token) => {
    const m = new RegExp(`\\n\\s*${token}:\\s*#([0-9a-f]{6});`).exec(tokens);
    assert.ok(m, token);
    return /** @type {string} */ (m[1]);
  };
  const lum = (/** @type {string} */ h) => {
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * Number(r) + 0.7152 * Number(g) + 0.0722 * Number(b);
  };
  const ratio = (/** @type {string} */ a, /** @type {string} */ b) => { const [x, y] = [lum(hex(role(a))), lum(hex(role(b)))]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const text = [['--qs-ink', '--qs-page'], ['--qs-muted', '--qs-page'], ['--qs-muted', '--qs-panel'], ['--qs-link', '--qs-panel'], ['--qs-link', '--qs-page'],
    ['--qs-held', '--qs-panel'], ['--qs-on-band', '--qs-band'], ['--qs-band-muted', '--qs-band'], ['--qs-on-button', '--qs-button'], ['--qs-chip-ink', '--qs-chip']];
  for (const [ink, bg] of text) assert.ok(ratio(ink, bg) >= 4.5, `${ink} on ${bg}: ${ratio(ink, bg).toFixed(2)}:1`);
  for (const [line, bg] of [['--qs-input', '--qs-panel'], ['--qs-rule', '--qs-page']]) assert.ok(ratio(line, bg) >= 3, `${line} on ${bg}`);

  // The dark theme (the gallery draws the components in it): a role the app's dark block sets,
  // else its light one; a token's value in tokens.css's explicit dark block, else its only one.
  const block = (/** @type {string} */ source) => {
    const m = /:root\[data-theme="dark"\]\s*\{([^}]*)\}/.exec(source);
    assert.ok(m, 'a dark block');
    return /** @type {string} */ (m[1]);
  };
  const [darkCss, darkTokens] = [block(css), block(tokens)];
  const darkRole = (/** @type {string} */ name) => new RegExp(`${name}:\\s*var\\((--[a-z0-9-]+)\\)`).exec(darkCss)?.[1] ?? role(name);
  const darkHex = (/** @type {string} */ token) => new RegExp(`${token}:\\s*#([0-9a-f]{6});`).exec(darkTokens)?.[1] ?? hex(token);
  const darkRatio = (/** @type {string} */ a, /** @type {string} */ b) => {
    const [x, y] = [lum(darkHex(darkRole(a))), lum(darkHex(darkRole(b)))];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  for (const [ink, bg] of text) assert.ok(darkRatio(ink, bg) >= 4.5, `dark: ${ink} on ${bg}: ${darkRatio(ink, bg).toFixed(2)}:1`);
  for (const [line, bg] of [['--qs-input', '--qs-panel'], ['--qs-rule', '--qs-page']]) assert.ok(darkRatio(line, bg) >= 3, `dark: ${line} on ${bg}`);
});

// The search language both library apps speak is one shared module (packages/ui/search-app/catalogue-search.js,
// 15 Dec 2026, w55-rf-t5), so the Libraries Search no longer imports the QUB app; both re-export the same objects.
test('the library apps share one search language, from /pkg/ui/search-app/catalogue-search.js', async () => {
  const shared = await import('../../site/pkg/ui/search-app/catalogue-search.js');
  const libConfig = await import('../../site/apps/library-search/config.js');
  const qubConfig = await import('../../site/apps/qub-catalogue/config.js');
  const libUrl = await import('../../site/apps/library-search/url-state.js');
  const qubUrl = await import('../../site/apps/qub-catalogue/url-state.js');
  for (const name of /** @type {const} */ (['ADVANCED', 'SORTS', 'TAG_LETTERS'])) {
    assert.equal(libConfig[name], shared[name], `library-search config ${name}`);
    assert.equal(qubConfig[name], shared[name], `qub-catalogue config ${name}`);
  }
  for (const name of /** @type {const} */ (['apiText', 'hasAdvanced'])) {
    assert.equal(libUrl[name], shared[name], `library-search url-state ${name}`);
    assert.equal(qubUrl[name], shared[name], `qub-catalogue url-state ${name}`);
  }
  assert.deepEqual([...shared.SORTS], ['relevance', 'year', 'title']);
  assert.deepEqual([...shared.TAG_LETTERS], ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
  assert.deepEqual(shared.ADVANCED.map((a) => a.key), ['title', 'author', 'subject', 'notes']);
});
