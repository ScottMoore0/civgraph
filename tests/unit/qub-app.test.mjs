// The Independent QUB Library Search's pure modules (27 Nov 2026; rebuilt on the shared search app 28 Nov 2026): the request parsing and FTS match
// text the endpoints share (packages/api/src/handlers/qub/_query.js), the app's URL state, its
// markup and its state machines (site/apps/qub-catalogue/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFilters, buildMatch, isMmsId, qubRecordUrl, readParams, tagList } from '@civgraph/api/handlers/qub/_query.js';
import { qubFormatGroup, QUB_FORMAT_IDS, QUB_NAMED_FORMATS } from '@civgraph/core/qub-formats.mjs';
import { mmsIdFromPath, recordHead } from '@civgraph/api/handlers/qub/page.js';
import { readDetail, sharedSource } from '@civgraph/api/handlers/qub/record.js';
import { readFileSync } from 'node:fs';
import { apiQuery, apiText, hasAdvanced, hasFilters, parseRoute, parseSearch, recordPath, searchPath, searchQuery, yearsInverted } from '../../site/apps/qub-catalogue/url-state.js';
import {
  catalogueLinks, exportBarHtml, formatFilters, qubRecordLink, recordPage, recordMissing, recordSections, resultCard, resultsNav, setTagNames, statusLine, tagFilters,
} from '../../site/apps/qub-catalogue/views.js';
import { COPY_FLASH, RESULTS, VIEW } from '../../site/apps/qub-catalogue/state-machines.js';

test('readParams: scope defaults to in; tags, sort and limits are clamped', () => {
  const p = readParams(new URLSearchParams('tag=g,b,z,B&limit=500&offset=-3&sort=bogus&from=abc&to=1922'));
  assert.equal(p.scope, 'in');
  assert.deepEqual(p.tags, ['B', 'G']);
  assert.equal(p.limit, 60);
  assert.equal(p.offset, 0);
  assert.equal(p.sort, 'relevance');
  assert.equal(p.from, null);
  assert.equal(p.to, 1922);
  assert.equal(readParams(new URLSearchParams('scope=all')).scope, 'all');
  assert.deepEqual(readParams(new URLSearchParams('format=Map,book,zzz,map')).formats, ['book', 'map']);
  assert.deepEqual(p.formats, []);
});

test('buildMatch: phrases, fields, negatives, prefix, scope and tag facets', () => {
  assert.equal(buildMatch({ q: '', scope: 'all', tags: [] }), null);
  assert.equal(buildMatch({ q: '', scope: 'in', tags: [] }), 'facets:scopein');
  assert.equal(buildMatch({ q: 'home rul', scope: 'in', tags: ['A'] }),
    '{title author subjects notes}:"home" AND {title author subjects notes}:"rul"* AND facets:scopein AND facets:taga');
  assert.equal(buildMatch({ q: 'title:"poor law" -dublin', scope: 'all', tags: [] }),
    'title:"poor law" NOT {title author subjects notes}:"dublin"');
  // quotes and FTS operators in the text never reach the match unbalanced
  const odd = String(buildMatch({ q: 'x"); DROP (a OR b) NEAR*', scope: 'all', tags: [] }));
  assert.equal((odd.match(/"/g) || []).length % 2, 0);
  assert.doesNotMatch(odd, /[()]/);
  // an unknown field is searched as text, never passed through as a column
  assert.equal(buildMatch({ q: 'rowid:5', scope: 'all', tags: [] }), '{title author subjects notes}:"rowid 5"');
});

test('buildFilters and helpers', () => {
  assert.deepEqual(buildFilters({ from: 1800, to: null }), { where: ['q.year >= ?'], binds: [1800] });
  const maps = buildFilters({ from: null, to: 1900, formats: ['map'] });
  assert.deepEqual(maps.where, ['q.year <= ?', 'q.format IN (?, ?, ?)']);
  assert.deepEqual(maps.binds, [1900, 'Map', 'Map (online)', 'Manuscript map']);
  const other = buildFilters({ from: null, to: null, formats: ['map', 'other'] });
  assert.match(String(other.where[0]), /^\(q\.format IN \(\?, \?, \?\) OR coalesce\(q\.format, ''\) NOT IN \((\?, )+\?\)\)$/);
  assert.equal(other.binds.length, 3 + QUB_NAMED_FORMATS.length);
  assert.deepEqual(buildFilters({ from: null, to: null, formats: [...QUB_FORMAT_IDS] }).where, [], 'every group is no filter');
  assert.equal(qubFormatGroup('Book (online)'), 'book');
  assert.equal(qubFormatGroup('Manuscript map'), 'map');
  assert.equal(qubFormatGroup('Kit'), 'other');
  assert.equal(qubFormatGroup(null), 'other');
  assert.equal(isMmsId('991003809249708046'), true);
  assert.equal(isMmsId('12345'), false);
  assert.deepEqual(tagList('AGZ'), ['A', 'G']);
  assert.equal(qubRecordUrl('991003809249708046'),
    'https://qub.primo.exlibrisgroup.com/discovery/fulldisplay?docid=alma991003809249708046&context=L&vid=44QSUB_INST%3AQUB&lang=en');
});

test('page helpers: the id from the path, the record head', () => {
  assert.equal(mmsIdFromPath('/qub'), '');
  assert.equal(mmsIdFromPath('/qub/'), '');
  assert.equal(mmsIdFromPath('/qub/991003809249708046'), '991003809249708046');
  assert.equal(mmsIdFromPath('/proni/x'), null);
  const head = recordHead({ title: 'Thom’s directory', author: 'Thom', imprint: 'Dublin, 1850' });
  assert.equal(head.title, 'Thom’s directory – QUB catalogue record – Civgraph');
  assert.match(head.description, /^Thom.s directory\. Thom\. Dublin, 1850\./);
});

test('readDetail drops fields of the wrong shape; sharedSource reads OCLC numbers', () => {
  const d = readDetail('{"extent":"3 v.","series":["S",5],"holdings":[{"library":"L","call":"C"},null],"online":[{"url":"javascript:x"},{"url":"https://a.b/c"}],"oclc":[]}');
  assert.equal(d.extent, '3 v.');
  assert.deepEqual(d.series, ['S']);
  assert.deepEqual(d.holdings, [{ library: 'L', location: '', callNumber: 'C', availability: '' }]);
  assert.deepEqual(d.online, [{ label: '', url: 'https://a.b/c' }]);
  assert.equal(sharedSource(d), false);
  assert.equal(sharedSource(readDetail('{"oclc":["(OCoLC)1"]}')), true);
  assert.equal(readDetail('not json').extent, '');
});

test('URL state round-trips, defaults left out; an old scope= is ignored', () => {
  const r = parseRoute('/qub', '?q=poor+law&scope=all&tag=g,a,x&format=map,BOOK,zzz&from=1838&sort=year&dir=desc&title=Union');
  assert.equal(r.view, 'search');
  assert.deepEqual(r.search, { q: 'poor law', title: 'Union', author: '', subject: '', notes: '', tags: ['A', 'G'], formats: ['map'],
    from: '1838', to: '', sort: 'year', dir: 'desc' });
  assert.equal(searchQuery(r.search), '?q=poor+law&title=Union&tag=A%2CG&format=map&from=1838&sort=year&dir=desc');
  assert.deepEqual(parseRoute('/qub', searchQuery(r.search)).search, r.search, 'the round trip');
  assert.equal(searchQuery(parseRoute('/qub', '').search), '');
  assert.equal(searchPath(parseRoute('/qub', '?scope=out').search), '/qub');
  const rec = parseRoute('/qub/991003809249708046', '');
  assert.equal(rec.view, 'record');
  assert.equal(rec.view === 'record' && rec.id, '991003809249708046');
  assert.equal(recordPath('99123'), '/qub/99123');
});

test('the API query: the advanced fields fold into the free text as field:"words"', () => {
  const s = parseSearch('?q=belfast&title=poor%20"law"&subject=Ireland&tag=B&format=book,map&to=1900&sort=title');
  assert.equal(apiText(s), 'belfast title:"poor law" subject:"Ireland"');
  assert.equal(apiQuery(s), '?q=belfast+title%3A%22poor+law%22+subject%3A%22Ireland%22&tag=B&format=book%2Cmap&to=1900&sort=title');
  assert.equal(apiQuery(parseSearch('')), '');
  assert.equal(hasAdvanced(s), true);
  assert.equal(hasAdvanced(parseSearch('?q=x')), false);
  assert.equal(hasFilters(parseSearch('?format=video')), true);
  assert.equal(hasFilters(parseSearch('?q=x&sort=year')), false);
  assert.equal(yearsInverted(parseSearch('?from=1900&to=1800')), true);
  assert.equal(yearsInverted(parseSearch('?from=1800&to=1900')), false);
  // what the server reads back from it (the same parameters, the same filters)
  const p = readParams(new URLSearchParams(apiQuery(s).slice(1)));
  assert.deepEqual([p.q, p.tags, p.formats, p.to, p.sort], ['belfast title:"poor law" subject:"Ireland"', ['B'], ['book', 'map'], 1900, 'title']);
  assert.match(String(buildMatch(p)), /^\{title author subjects notes\}:"belfast" AND title:"poor law" AND subjects:"Ireland" AND facets:scopein AND facets:tagb$/);
});

/** A record answer with every field empty but the ones given. @param {Record<string, unknown>} item @returns {any} */
const recordAnswer = (item) => ({ qubUrl: 'https://qub.primo.exlibrisgroup.com/x', credit: 'Credit text', sharedSource: true,
  item: { mmsId: '99123', title: 'T', author: '', imprint: '', year: null, dateText: '', format: '', language: '', shelfMark: '', subjects: [],
    inScope: true, tags: [], scopeReason: '', scopeMethod: '', responsibility: '', uniformTitle: '', variantTitles: [],
    edition: '', extent: '', series: [], notes: [], contents: '', summary: '', contributors: [], isbn: [], issn: [], oclc: [], catalogingSource: '',
    lcClass: '', dewey: '', govDocNumber: '', places: [], holdings: [], online: [], ...item } });

test('views: a result card shows format, title, author, publisher, scope, topics, the snapshot line and the QUB link', () => {
  setTagNames([{ tag: 'C', name: 'Elections and representation', count: 1 }]);
  const card = resultCard({ mmsId: '99123', title: '<b>x</b>', author: 'Smith, A.', imprint: 'Dublin : Press, 1900', year: 1900, format: 'Map (online)', inScope: true,
    tags: ['C'], url: '/qub/99123', qubUrl: 'https://qub.primo.exlibrisgroup.com/discovery/fulldisplay?docid=alma99123' });
  assert.match(card, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.match(card, /<p class="qs-format"><svg[^>]*data-icon-name="map"[^>]*>.*<\/svg><span>Map \(online\)<\/span><\/p>/s);
  assert.match(card, /<a href="\/qub\/99123" data-go="\/qub\/99123">/);
  assert.match(card, /Smith, A\./);
  assert.match(card, /Dublin : Press, 1900/);
  assert.match(card, /Within Civgraph scope/);
  assert.match(card, /<span class="qs-chip" data-tag="C">Elections and representation<\/span>/);
  assert.match(card, /Held at QUB \(Nov 2026 snapshot\)/);
  assert.match(card, /href="https:\/\/qub\.primo\.exlibrisgroup\.com/, 'every result links back to QUB (the reuse condition)');
  assert.doesNotMatch(card, /Get It|Request|Sign in|Available/i, 'no library-service labels, no live availability');
  assert.equal(statusLine(0, false), 'No records match. Try fewer words or filters.');
  assert.equal(statusLine(null, false), '');
  assert.equal(statusLine(10000, true), 'More than 10,000 records');
  assert.equal(statusLine(1, false), '1 record');
  assert.match(formatFilters(['map']), /value="map" checked/);
  assert.equal((formatFilters([]).match(/type="checkbox"/g) || []).length, 6);
  assert.match(tagFilters([{ tag: 'A', name: 'Law', count: 5 }], ['A']), /value="A" checked>\s*<span>Law<\/span>/);
  assert.match(exportBarHtml(), /<button type="button" id="exportResults" class="qs-btn qs-btn--quiet" disabled>/);
  assert.match(exportBarHtml(), /at most 50,000/);
});

test('views: the record page has its sections, a jump menu, the pager and the QUB link, and says what the snapshot is', () => {
  const answer = recordAnswer({ title: 'T & co', author: 'A', imprint: 'Belfast : Blackstaff, 1980', subjects: ['S1', 'S2'], isbn: ['978'], scopeReason: 'Irish subject', scopeMethod: 'rules',
    holdings: [{ library: 'McClay Library', location: 'Floor 1', callNumber: 'DA963', availability: 'available' }], online: [] });
  const page = recordPage(answer, { back: '/qub?q=x', nav: resultsNav(['1', '99123', '3'], '99123', 40) });
  assert.match(page, /T &amp; co/);
  assert.match(page, /View this record in QUB Library.s catalogue/);
  assert.match(page, /href="\/qub\?q=x" data-go="\/qub\?q=x">← Back to results/);
  assert.match(page, /<span class="qs-pager__count">2 of 40<\/span>/);
  assert.match(page, /href="\/qub\/1" data-go="\/qub\/1">‹ Previous/);
  assert.match(page, /href="\/qub\/3" data-go="\/qub\/3">Next ›/);
  for (const id of ['qs-names', 'qs-publication', 'qs-content', 'qs-identifiers', 'qs-held', 'qs-scope', 'qs-source']) {
    assert.match(page, new RegExp(`<section class="qs-section[^"]*" id="${id}"`), id);
    assert.match(page, new RegExp(`data-jump="${id}"`), `the jump menu lists ${id}`);
  }
  assert.doesNotMatch(page, /id="qs-online"/, 'a section with no field is left out');
  assert.match(page, /<tr><th scope="row">Subjects<\/th><td><ul><li>S1<\/li><li>S2<\/li><\/ul><\/td><\/tr>/);
  assert.match(page, /McClay Library · Floor 1 · DA963/);
  assert.doesNotMatch(page, /\bavailable\b/, 'the snapshot\'s availability is not shown as if live');
  assert.match(page, /not live availability/);
  assert.match(page, /data-copy="99123"/);
  assert.match(page, /Credit text/);
  assert.match(page, /shared cataloguing source/);
  assert.match(page, /archive\.org\/details\/civgraph-qub-library-catalogue-csv/);
  assert.doesNotMatch(recordPage(answer, { back: '/qub', nav: null }), /qs-pager/, 'no pager for a record not in the results');
  assert.equal(resultsNav(['1', '2'], '9', 2), null);
  assert.deepEqual(resultsNav(['1', '2'], '1', null), { prev: null, next: '2', position: 1, total: 2 });
  assert.ok(recordSections(recordAnswer({})).every((sec) => sec.body), 'no empty section');
  // a record this app does not hold (outside Civgraph scope) points to QUB and to the full catalogue file
  const missing = recordMissing('991003809249708046', '/qub');
  assert.match(missing, /Not in this app/);
  assert.ok(missing.includes(qubRecordLink('991003809249708046').replace(/&/g, '&amp;')));
  assert.match(catalogueLinks(), /Full QUB catalogue records \(all 1\.67 million\) on the Internet Archive/);
  assert.equal(qubRecordLink('991003809249708046'), qubRecordUrl('991003809249708046'));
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
  assert.equal(RESULTS.name, 'qub results');
  assert.equal(RESULTS.can('done', 'loading'), false);
  assert.equal(RESULTS.can('failed', 'loading'), false);
  assert.ok(VIEW.can('record', 'record'), 'a record from the record pager');
  assert.equal(COPY_FLASH.initial, 'idle');
});

test('the QUB palette: links, the snapshot line and text pass WCAG AA on the surfaces they sit on, in both themes', () => {
  const css = readFileSync(new URL('../../packages/ui/assets/tokens.css', import.meta.url), 'utf8');
  const hex = (/** @type {string} */ role) => {
    const raw = new RegExp(`${role}:\\s*var\\(--raw-([0-9a-f]{6})\\)`).exec(css);
    assert.ok(raw, role);
    return /** @type {string} */ (raw[1]);
  };
  const lum = (/** @type {string} */ h) => {
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * Number(r) + 0.7152 * Number(g) + 0.0722 * Number(b);
  };
  const ratio = (/** @type {string} */ a, /** @type {string} */ b) => { const [x, y] = [lum(hex(a)), lum(hex(b))]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const pairs = [
    ['--qub-ink-3', '--qub-bg-3'], ['--qub-ink-3', '--qub-bg-1'], ['--qub-ink-4', '--qub-bg-3'], ['--qub-ink-1', '--qub-bg-1'],
    ['--qub-ink-2', '--qub-bg-3'], ['--qub-ink-2', '--qub-bg-1'], ['--qub-ink-5', '--qub-bg-2'], ['--qub-ink-7', '--qub-bg-2'],
    ['--qub-ink-5', '--qub-bg-5'], ['--qub-ink-6', '--qub-bg-4'],
    ['--qub-ink-dark-3', '--qub-bg-dark-3'], ['--qub-ink-dark-3', '--qub-bg-dark-1'], ['--qub-ink-dark-4', '--qub-bg-dark-3'],
    ['--qub-ink-dark-1', '--qub-bg-dark-1'], ['--qub-ink-dark-2', '--qub-bg-dark-3'], ['--qub-ink-dark-1', '--qub-bg-dark-2'],
    ['--qub-ink-dark-7', '--qub-bg-dark-2'], ['--qub-ink-dark-5', '--qub-bg-dark-5'], ['--qub-ink-dark-6', '--qub-bg-dark-4'],
  ];
  for (const [ink, bg] of pairs) assert.ok(ratio(ink, bg) >= 4.5, `${ink} on ${bg}: ${ratio(ink, bg).toFixed(2)}:1`);
  // control edges and the title rule are non-text: 3:1 (WCAG 1.4.11)
  for (const [line, bg] of [['--qub-line-3', '--qub-bg-3'], ['--qub-line-2', '--qub-bg-1'], ['--qub-line-dark-3', '--qub-bg-dark-3'], ['--qub-line-dark-2', '--qub-bg-dark-1']]) {
    assert.ok(ratio(line, bg) >= 3, `${line} on ${bg}`);
  }
  assert.equal(hex('--qub-line-2'), 'd6000d', 'QUB red, for the rule under the title only');
});
