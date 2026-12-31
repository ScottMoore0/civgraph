/**
 * The record-page components (packages/ui/src/templates/components/record.js) and the cards
 * option of dataTable:
 * - each renders '' when it has nothing to show, and escapes what it is given;
 * - createRefs numbers citations from 1, once each (by URL, else label and note), and never
 *   numbers Civgraph's own index; refMarks and refList link to each other by id="ref-N";
 * - statements fold the groups past the limit, counting every value; ranks read out and styled;
 * - the timeline sorts by year, names each link "year: label", and fills won and held dots;
 * - backlinks list the first `limit`, fold the rest, and say "N in all" past what they list;
 * - prevNext writes rel="prev" / rel="next"; recordSection, recordLayout and recordHeader keep
 *   their structure; breadcrumbJsonLd makes absolute URLs;
 * - dataTable without cards is byte-identical to its markup before the option existed.
 *
 *   node --test record-components.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { html, toHtmlString } from '@civgraph/core/html.js';
import {
  backlinks, breadcrumbJsonLd, citations, createRefs, dataTable, foldedList, infobox, prevNext, recordHeader, recordLayout,
  recordSection, refList, refMarks, statements, timeline,
} from '@civgraph/ui/templates/components/index.js';

const s = (/** @type {unknown} */ v) => toHtmlString(/** @type {any} */ (v));
const count = (text, needle) => text.split(needle).length - 1;

test('every component renders nothing when it has nothing to show', () => {
  assert.equal(refMarks([]), '');
  assert.equal(refMarks(null), '');
  assert.equal(refMarks([null, undefined]), '');
  assert.equal(refList(createRefs()), '');
  assert.equal(refList([]), '');
  assert.equal(refList(null), '');
  assert.equal(infobox({ rows: [] }), '');
  assert.equal(infobox({ title: 'T', rows: [{ label: 'A', value: '' }, { label: 'B', value: null }] }), '');
  assert.equal(statements({ groups: [] }), '');
  assert.equal(statements({ groups: [{ property: 'P', values: [{ value: '' }] }] }), '');
  assert.equal(timeline({ label: 'L', points: [] }), '');
  assert.equal(timeline({ label: 'L', points: [{ year: '', label: 'x' }] }), '');
  assert.equal(backlinks({ groups: [] }), '');
  assert.equal(backlinks({ groups: [{ label: 'G', total: 4, items: [] }] }), '');
  assert.equal(prevNext({ label: 'L' }), '');
  assert.equal(prevNext({ label: 'L', previous: { href: 'javascript:alert(1)', label: 'x' } }), '');
  assert.equal(recordSection({ id: 'x', title: 'X', body: '' }), '');
  assert.equal(recordSection({ id: 'x', title: 'X', body: html`` }), '');
  assert.equal(recordSection({ id: 'x', title: 'X', body: [] }), '');
});

test('createRefs numbers from 1, dedupes by URL and by label + note, and skips its own index', () => {
  const refs = createRefs();
  assert.equal(refs.cite({ label: 'A', url: 'https://example.org/a' }), 1);
  assert.equal(refs.cite({ label: 'A again', url: 'https://example.org/a' }), 1, 'same URL, same number');
  assert.equal(refs.cite({ label: 'Book', note: 'p. 3' }), 2);
  assert.equal(refs.cite({ label: 'Book', note: 'p. 3' }), 2, 'same label and note');
  assert.equal(refs.cite({ label: 'Book', note: 'p. 4' }), 3, 'another note is another reference');
  assert.equal(refs.cite({ label: 'Book' }), 4);
  assert.equal(refs.cite({ label: '', url: '' }), null);
  assert.equal(refs.cite({ note: 'only a note' }), null);
  assert.equal(refs.cite(null), null);
  assert.equal(refs.cite({ label: 'Compiled in Civgraph’s election records from the sources above.' }), null);
  assert.equal(refs.cite({ label: 'Results', url: '/browse/elections/x' }), null);
  assert.equal(refs.cite({ label: 'Results', url: '/data/browse/persons.json' }), null);
  assert.equal(refs.cite({ label: 'An external page', url: 'https://example.org/browse/x' }), 5, 'only a site path is the own index');
  assert.deepEqual(refs.items().map((c) => c.label), ['A', 'Book', 'Book', 'Book', 'An external page']);
  refs.items().pop();
  assert.equal(refs.items().length, 5, 'items() is a copy');
});

test('a source beside the linked one is text after the link, and tells one reference from another at the same address', () => {
  const refs = createRefs();
  const url = 'https://example.org/a';
  const cited = ['Work, A; a statement', 'Work, A', 'Work, A; a statement'].map((label) => refs.cite({ label, linked: 'Work, A', url }));
  assert.deepEqual(cited, [1, 2, 1]);
  assert.equal(refs.cite({ label: 'Another name', url }), 2, 'the address alone is the reference it was');
  const list = s(refList(refs));
  assert.ok(list.includes('<li id="ref-1"><a href="https://example.org/a" rel="noopener">Work, A</a>; a statement</li>'), list);
  assert.ok(list.includes('<li id="ref-2"><a href="https://example.org/a" rel="noopener">Work, A</a></li>'), list);
  // a linked part the text does not hold: the whole text is the link
  assert.ok(s(citations([{ label: 'Work', linked: 'Other', url }])).includes('<a href="https://example.org/a" rel="noopener">Work</a>'));
});

test('a quotation from a book is on the first reference to it only; a note about its own page stays', () => {
  const refs = createRefs();
  const quote = '“the list is sometimes unreliable” (p. 250)';
  const cited = [['Book (2007), p. 251', quote], ['Book (2007), p. 252', quote], ['Book (2007), p. 251', quote], ['Book (2007), p. 252'], ['Another (2007), p. 252', quote], ['Lives, p. 1', 'Consecrated: 1809'], ['Lives, p. 2', 'Consecrated: 1809']]
    .map(([label, note]) => refs.cite({ label, note }));
  assert.deepEqual(cited, [1, 2, 1, 2, 3, 4, 5]);
  assert.deepEqual(refs.items().map((c) => c.note), [quote, undefined, quote, 'Consecrated: 1809', 'Consecrated: 1809']);
});

test('refMarks links each number once to its reference; refList gives each its id', () => {
  const marks = s(refMarks([2, 1, 2, null]));
  assert.equal(marks, '<sup class="cg-ref"><a href="#ref-2">[2]</a><a href="#ref-1">[1]</a></sup>');
  // a cap for a narrow column: the rest behind a link to the list, but never a link for one mark
  assert.equal(s(refMarks([1, 2, 3, 4], { max: 2 })), '<sup class="cg-ref"><a href="#ref-1">[1]</a><a href="#ref-2">[2]</a> <a href="#references">2 more</a></sup>');
  assert.equal(s(refMarks([1, 2, 3], { max: 2 })), s(refMarks([1, 2, 3])));
  const refs = createRefs();
  refs.cite({ label: 'A <b>source</b>', url: 'https://example.org/a?x=1&y=2', licence: 'OGL v3.0' });
  refs.cite({ label: 'Printed', note: 'p. 12' });
  const list = s(refList(refs));
  assert.match(list, /^<section class="cg-reflist" aria-labelledby="references"><h2 id="references">References<\/h2><ol class="cg-citations">/);
  assert.match(list, /<li id="ref-1"><a href="https:\/\/example.org\/a\?x=1&amp;y=2" rel="noopener">A &lt;b&gt;source&lt;\/b&gt;<\/a> <span class="cg-citations__licence">\(OGL v3.0\)<\/span><\/li>/);
  assert.match(list, /<li id="ref-2">Printed – p. 12<\/li>/);
  assert.match(s(refList(refs.items(), { title: 'Sources' })), /<h2 id="references">Sources<\/h2>/);
  // the citation markup is the citations() one
  assert.ok(s(citations([{ label: 'Printed', note: 'p. 12' }])).includes('<li>Printed – p. 12</li>'));
});

test('infobox: rows with a value, their reference marks, an accessible name, escaped', () => {
  const out = s(infobox({ title: 'Sample <person>', rows: [{ label: 'Born', value: '1921', refs: [1] }, { label: 'Died', value: '' }, { label: 'Party', value: '<i>x</i>' }] }));
  assert.match(out, /^<aside class="cg-infobox" aria-label="Sample &lt;person&gt;"><p class="cg-infobox__title">Sample &lt;person&gt;<\/p><dl>/);
  assert.ok(out.includes('<dt>Born</dt><dd>1921<sup class="cg-ref"><a href="#ref-1">[1]</a></sup></dd>'));
  assert.ok(!out.includes('Died'));
  assert.ok(out.includes('<dd>&lt;i&gt;x&lt;/i&gt;</dd>'));
  assert.match(s(infobox({ rows: [{ label: 'A', value: 1 }] })), /aria-label="Summary"/);
  assert.match(s(infobox({ title: html`<b>T</b>`, label: 'Key facts', rows: [{ label: 'A', value: 0 }] })), /aria-label="Key facts"><p class="cg-infobox__title"><b>T<\/b><\/p>/);
  assert.ok(s(infobox({ rows: [{ label: 'Born', value: '1921', key: true }, { label: 'Party', value: 'x' }] })).includes('<dl><dt data-key>Born</dt><dd data-key>1921</dd><dt>Party</dt><dd>x</dd></dl>'));
  assert.match(s(infobox({ rows: [{ label: 'A', value: 'v' }], media: html`<img src="/x.png" alt="">` })), /<div class="cg-infobox__media"><img src="\/x.png" alt=""><\/div><dl>/);
});

test('statements: groups, qualifiers, refs, ranks, and the fold past the limit', () => {
  const groups = Array.from({ length: 10 }, (_, i) => ({ property: `P${i}`, values: [{ value: `v${i}` }, { value: `w${i}` }] }));
  const out = s(statements({ groups }));
  assert.match(out, /^<section class="cg-statements" aria-labelledby="statements"><h2 id="statements">Statements<\/h2>/);
  assert.equal(count(out, '<div class="cg-statement">'), 10);
  const [shown, folded] = out.split('<details class="cg-statements__more">');
  assert.equal(count(shown, '<h3 class="cg-statement__property">'), 8, 'the default limit is 8 groups');
  assert.match(folded, /^<summary>Show all 20 statements<\/summary>/, 'N counts every value');
  assert.equal(count(folded, '<h3 class="cg-statement__property">'), 2);
  assert.ok(!s(statements({ groups: groups.slice(0, 3) })).includes('<details'));
  assert.equal(count(s(statements({ groups, limit: 2 })).split('<details')[0], '<h3'), 2);

  const one = s(statements({ groups: [{ property: 'Member <of>', id: 'p-member', values: [
    { value: 'Party one', rank: 'preferred', refs: [3], qualifiers: [{ label: 'From', value: '1998' }, { label: 'To', value: '' }] },
    { value: 'Party two', rank: 'deprecated' },
    { value: 'Party three', rank: 'normal' },
  ] }] }));
  assert.ok(one.includes('<div class="cg-statement" id="p-member"><h3 class="cg-statement__property">Member &lt;of&gt;</h3><ul>'));
  assert.ok(one.includes('<li class="cg-statement__value cg-statement__value--preferred"><span class="visually-hidden">preferred </span><span class="cg-statement__text">Party one</span><sup class="cg-ref"><a href="#ref-3">[3]</a></sup><dl class="cg-statement__qualifiers"><div><dt>From</dt><dd>1998</dd></div></dl></li>'));
  assert.ok(one.includes('<li class="cg-statement__value cg-statement__value--deprecated"><span class="visually-hidden">deprecated </span><span class="cg-statement__text">Party two</span></li>'));
  assert.ok(one.includes('<li class="cg-statement__value"><span class="cg-statement__text">Party three</span></li>'));
});

test('timeline: sorted by year, a link per point with an href named "year: label", states as classes', () => {
  const out = s(timeline({ label: 'Sample <career>', points: [
    { year: 1992, label: 'Held', state: 'held', href: '/browse/elections/b' },
    { year: 1982, label: 'Lost & gone', state: 'lost', href: '/browse/elections/a' },
    { year: 1987, label: 'Won', state: 'won' },
    { year: 1990, label: 'Boundary change', state: 'event' },
    { year: 1991, label: 'Odd', state: /** @type {any} */ ('bogus'), href: 'javascript:x' },
  ] }));
  assert.match(out, /^<figure class="cg-timeline" aria-label="Sample &lt;career&gt;"><div class="cg-timeline__scroll" role="region" tabindex="0" aria-label="Sample &lt;career&gt;"><ol class="cg-timeline__points">/);
  const years = [...out.matchAll(/<span class="cg-timeline__year">(\d+)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(years, ['1982', '1987', '1990', '1991', '1992']);
  assert.ok(out.includes('<li class="cg-timeline__point cg-timeline__point--lost"><a href="/browse/elections/a"><span class="cg-timeline__dot" aria-hidden="true"></span><span class="cg-timeline__year">1982</span><span class="visually-hidden">: </span><span class="cg-timeline__label">Lost &amp; gone</span></a></li>'));
  assert.ok(out.includes('<li class="cg-timeline__point cg-timeline__point--won"><span class="cg-timeline__dot"'), 'no href: no link');
  assert.ok(out.includes('cg-timeline__point--held"><a href="/browse/elections/b">'));
  assert.ok(out.includes('<li class="cg-timeline__point cg-timeline__point--event"><span class="cg-timeline__dot" aria-hidden="true"></span><span class="cg-timeline__year">1991</span>'), 'an unknown state is an event; an unsafe href no link');
  assert.equal(count(out, '<a '), 2);
  assert.match(out, /<p class="cg-timeline__axis" aria-hidden="true"><span>1982<\/span><span>1992<\/span><\/p><\/figure>$/);
  assert.match(s(timeline({ label: 'L', points: [{ year: 2001, label: 'x' }] })), /<p class="cg-timeline__axis" aria-hidden="true"><span>2001<\/span><\/p>/);
});

test('backlinks: counts, the first `limit`, the rest folded, and "N in all" past what is listed', () => {
  const items = Array.from({ length: 25 }, (_, i) => ({ href: `/browse/persons/p${i}`, label: `Person ${i}`, detail: i === 0 ? '1998' : undefined }));
  const out = s(backlinks({ groups: [{ label: 'People', total: 1200, items }, { label: 'Maps <x>', items: [{ href: '/browse/maps/m', label: 'M' }] }, { label: 'Empty', items: [] }] }));
  assert.match(out, /^<section class="cg-backlinks" aria-labelledby="what-links-here"><h2 id="what-links-here">What links here<\/h2>/);
  assert.ok(out.includes('<h3>People <span class="cg-count">1,200</span></h3>'));
  assert.ok(out.includes('<li><a href="/browse/persons/p0">Person 0</a> <span class="cg-muted">1998</span></li>'));
  const people = out.split('<div class="cg-backlinks__group">')[1] || '';
  const [head, rest] = people.split('<details class="cg-backlinks__more"><summary>Show all</summary>');
  assert.equal(count(head || '', '<li>'), 20, 'the default limit is 20');
  assert.equal(count(rest || '', '<li>'), 5);
  assert.ok(people.includes('<p class="cg-backlinks__total">1,200 in all</p>'));
  assert.ok(out.includes('<h3>Maps &lt;x&gt; <span class="cg-count">1</span></h3>'), 'total defaults to the items');
  assert.equal(count(out, 'in all</p>'), 1, 'no "in all" when every item is listed');
  assert.ok(!out.includes('Empty'));
  assert.equal(count(s(backlinks({ limit: 2, groups: [{ label: 'G', items: items.slice(0, 3) }] })).split('<details')[0] || '', '<li>'), 2);
});

test('prevNext: rel="prev" and rel="next", visible direction words, either alone', () => {
  const both = s(prevNext({ label: 'Elections <series>', previous: { href: '/browse/elections/a', label: 'A & B' }, next: { href: '/browse/elections/c', label: 'C' } }));
  assert.equal(both, '<nav class="cg-prev-next" aria-label="Elections &lt;series&gt;"><a class="cg-prev-next__link cg-prev-next__link--prev" href="/browse/elections/a" rel="prev"><span class="cg-prev-next__dir">Previous</span> <span class="cg-prev-next__label">A &amp; B</span></a><a class="cg-prev-next__link cg-prev-next__link--next" href="/browse/elections/c" rel="next"><span class="cg-prev-next__dir">Next</span> <span class="cg-prev-next__label">C</span></a></nav>');
  const next = s(prevNext({ label: 'L', next: { href: '/x', label: 'X' } }));
  assert.ok(next.includes('rel="next"') && !next.includes('rel="prev"'));
});

test('recordHeader: kicker, h1, aliases, identifiers, badges and actions', () => {
  const out = s(recordHeader({
    kicker: 'Person', title: 'Sample <person>', note: '3 contests', aliases: ['A', '', 'B & C'],
    ids: [{ label: 'Wikidata', value: 'Q1', href: 'https://www.wikidata.org/wiki/Q1' }, { label: 'Id', value: 'p-1' }, { label: 'None', value: '' }],
    actions: [{ href: '/maps/?x=1', label: 'Open on map', primary: true }, { href: '/data/x.json', label: 'Download JSON' }, { href: 'javascript:x', label: 'Bad' }],
    badges: html`<ul class="cg-badge-list"></ul>`,
  }));
  assert.ok(out.startsWith('<header class="cg-record-header"><div class="cg-record-header__line"><p class="cg-kicker">Person</p><h1>Sample &lt;person&gt;</h1><p class="cg-record-header__note">3 contests</p>'));
  assert.ok(out.includes('<div class="cg-aliases"><span class="cg-aliases__label">Also known as</span> A · B &amp; C</div>'));
  assert.ok(out.includes('<p class="cg-ids"><span class="cg-ids__label">Identifiers</span> <span class="cg-ids__item">Wikidata: <a href="https://www.wikidata.org/wiki/Q1" rel="noopener">Q1</a></span> · <span class="cg-ids__item">Id: p-1</span></p>'));
  assert.ok(out.includes('<ul class="cg-badge-list"></ul>'));
  assert.ok(out.includes('<p class="cg-record-header__actions"><a class="cg-button cg-button--primary" href="/maps/?x=1">Open on map</a><a class="cg-button" href="/data/x.json">Download JSON</a></p></div>'));
  assert.ok(!out.includes('Bad'));
  assert.equal(s(recordHeader({ title: 'T', titleHtml: html`<span lang="ga">T</span>` })), '<header class="cg-record-header"><div class="cg-record-header__line"><h1><span lang="ga">T</span></h1></div></header>');
  const many = s(recordHeader({ title: 'T', aliases: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] }));
  assert.ok(many.includes('A · B · C · D · E · F<details class="cg-fold"><summary>Show all 8</summary><p>G · H</p></details>'), 'a long list of names folds');
});

test('foldedList: a short list whole, one over the limit still whole, a longer one folded, nothing dropped', () => {
  assert.equal(s(foldedList([])), '');
  assert.equal(s(foldedList(['A', '', 'B <b>', 'C', 'D'])), 'A<br>B &lt;b&gt;<br>C<br>D');
  assert.equal(s(foldedList(['A', 'B', 'C', 'D', 'E'])), 'A<br>B<br>C<details class="cg-fold"><summary>Show all 5</summary><p>D<br>E</p></details>');
  assert.equal(s(foldedList(['A', 'B', 'C'], { shown: 1, separator: ' · ' })), 'A<details class="cg-fold"><summary>Show all 3</summary><p>B · C</p></details>');
});

test('recordSection: details open by default, h2 in the summary with its count, the note, the body', () => {
  const out = s(recordSection({ id: 'candidacies', title: 'Candidacies', count: 1234, body: html`<p>x</p>`, note: 'A note' }));
  assert.equal(out, '<details class="cg-record-section" id="candidacies" open><summary><h2>Candidacies <span class="cg-count">1,234</span></h2></summary><div class="cg-record-section__body"><p class="cg-record-section__note">A note</p><p>x</p></div></details>');
  assert.equal(s(recordSection({ id: 's', title: 'S <x>', open: false, body: 'text <b>' })), '<details class="cg-record-section" id="s"><summary><h2>S &lt;x&gt;</h2></summary><div class="cg-record-section__body">text &lt;b&gt;</div></details>');
});

test('recordLayout: header, the grid (infobox, then main), then what comes after', () => {
  const out = s(recordLayout({ header: html`<header>H</header>`, main: html`<p>M</p>`, infobox: html`<aside class="cg-infobox">I</aside>`, after: html`<section>A</section>` }));
  assert.equal(out, '<article class="cg-record"><header>H</header><div class="cg-record__grid"><aside class="cg-infobox">I</aside><div class="cg-record__main"><p>M</p></div></div><section>A</section></article>');
  assert.equal(s(recordLayout({ header: '', main: html`<p>M</p>`, infobox: '' })), '<article class="cg-record"><div class="cg-record__grid cg-record__grid--single"><div class="cg-record__main"><p>M</p></div></div></article>');
});

test('recordLayout: a leading section for phones has its places, hidden, and the script; none without an infobox', () => {
  const box = html`<aside class="cg-infobox">I</aside>`;
  const out = s(recordLayout({ header: '', main: html`<p>M</p>`, infobox: box, after: html`<section>A</section>`, narrowLead: 'career' }));
  assert.ok(out.includes('</aside><p class="cg-record__more" hidden><a href="#more-facts">More facts</a></p><div class="cg-record__main" data-narrow-lead="career"><aside class="cg-infobox" id="more-facts" aria-label="More facts" hidden><dl></dl></aside><p>M</p></div></div><script>'));
  assert.ok(out.endsWith('</script><section>A</section></article>'));
  const plain = s(recordLayout({ header: '', main: html`<p>M</p>`, infobox: '', narrowLead: 'career' }));
  assert.ok(!/more-facts|data-narrow-lead|<script/.test(plain));
});

test('breadcrumbJsonLd: positions, absolute URLs, no item for the page itself', () => {
  assert.deepEqual(breadcrumbJsonLd([{ href: '/browse/', label: 'Browse' }, { href: '/browse/persons/', label: 'People' }, { label: 'A person' }], 'https://example.org'), {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Browse', item: 'https://example.org/browse/' },
      { '@type': 'ListItem', position: 2, name: 'People', item: 'https://example.org/browse/persons/' },
      { '@type': 'ListItem', position: 3, name: 'A person' },
    ],
  });
  assert.deepEqual(breadcrumbJsonLd([], 'https://example.org').itemListElement, []);
});

test('dataTable cards: a class and a data-label on every body cell; without it, the markup is unchanged', () => {
  const columns = [{ label: 'Date', rowHeader: true }, { label: 'Votes', num: true }, { label: 'Party "x"' }];
  const rows = [['1999', '1,204', 'P'], { cells: ['2003', '987', 'Q'], className: 'cg-elected' }];
  // The markup dataTable wrote before the cards option, kept here as the byte-identity reference.
  const before = '<div class="cg-table-wrap" role="region" aria-label="Results" tabindex="0"><table class="cg-table cg-table--compact"><caption>C</caption><thead><tr><th scope="col">Date</th><th scope="col" class="cg-num">Votes</th><th scope="col">Party &quot;x&quot;</th></tr></thead><tbody><tr><th scope="row">1999</th><td class="cg-num">1,204</td><td>P</td></tr><tr class="cg-elected"><th scope="row">2003</th><td class="cg-num">987</td><td>Q</td></tr></tbody></table></div>';
  assert.equal(s(dataTable({ caption: 'C', label: 'Results', className: 'cg-table--compact', columns, rows })), before);
  assert.equal(s(dataTable({ caption: 'C', label: 'Results', className: 'cg-table--compact', columns, rows, cards: false })), before);
  const cards = s(dataTable({ label: 'Results', columns, rows, cards: true }));
  assert.match(cards, /<table class="cg-table cg-table--cards">/);
  assert.ok(cards.includes('<tr><th scope="row" data-label="Date">1999</th><td class="cg-num" data-label="Votes">1,204</td><td data-label="Party &quot;x&quot;">P</td></tr>'));
  assert.equal(count(cards, 'data-label='), 6, 'every body cell, none in the head');
  assert.match(s(dataTable({ columns, rows, cards: true, className: 'cg-table--sticky-first' })), /class="cg-table cg-table--cards cg-table--sticky-first"/);
});
