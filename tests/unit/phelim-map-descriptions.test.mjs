/**
 * Phelim Birch's per-map descriptions and source lists (owner, 10 Dec 2026): the reader of his
 * document (scripts/ingest/idb-phelim/descriptions-docx.mjs), the matcher to the catalogue
 * (map-description-match.mjs), the imported data, and how a map's Details page shows them
 * (packages/map/src/catalogue/view-maps.js).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { catalogueRows, docxParagraphs, hasContent, isLinkLine, isNote, isPlaceholder, isRed, isRedundantNote, plain } from '../../scripts/ingest/idb-phelim/descriptions-docx.mjs';
import { byAnother, dateOnly, headingNames, keepSources, mapNamedBy, matchByHand, matchMap, matchRows, rowNameIndex, withoutCurrent } from '../../scripts/ingest/idb-phelim/map-description-match.mjs';
import { withCredits } from '../../scripts/ingest/idb-phelim/source-credits.mjs';
import { withLinks } from '../../scripts/ingest/idb-phelim/source-links.mjs';
import { aboutHtml, detailRowsHtml, mapAboutHtml, mapSourcesHtml, sourcesHtml, wordsHtml } from '@civgraph/map/catalogue/view-maps.js';

const rels = '<Relationships><Relationship Id="rId9" Type="hyperlink" Target="https://example.org/a?x=1&amp;y=2" TargetMode="External"/></Relationships>';
const p = (/** @type {string} */ inner, style = '') => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${inner}</w:p>`;
const r = (/** @type {string} */ text, colour = '') => `<w:r>${colour ? `<w:rPr><w:color w:val="${colour}"/></w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const link = (/** @type {string} */ text) => `<w:hyperlink r:id="rId9">${r(text, '1155cc')}</w:hyperlink>`;

const doc = `<w:document><w:body>
${p(r('Site text', 'ff0000'))}
${p(r('Townlands'), 'Heading3')}
${p(r('Row text.'))}
${p(r('Sources:'))}
${p(r('[1] ') + link('A portal') + r(': used for &amp; licensed.'))}
${p(r('[2]'))}
${p(r('Counties'), 'Heading3')}
${p(r('Counties row text.'))}
${p(r('1977 (current)'), 'Heading4')}
${p(r('The current boundaries.'))}
${p('')}
${p(r('Second paragraph with '), '') }
${p(r('Sources (Ungeneralised):'))}
${p(r('[1] Counties, 1957'))}
${p(r('1957'), 'Heading4')}
${p(r('Partly '), '')}
${p(r('An AI line.', 'FF0000'))}
${p(r('Polities'), 'Heading3')}
${p(r('(To be written by Scott)'))}
${p(r('Northern Ireland'), 'Heading4')}
${p(r('(To be written by Scott)'))}
${p(r('Handy references'))}
${p(r('After the end'), 'Heading3')}
</w:body></w:document>`;

const paragraphs = docxParagraphs(doc, rels);
const rows = catalogueRows(paragraphs, { first: 'Townlands', stop: (x) => plain(x.runs).trim() === 'Handy references' });

test('a section heading of the document ends the row above it: what stands under it is no row\'s text (27 Dec 2026)', () => {
  const parts = docxParagraphs(`<w:document><w:body>${p(r('Townlands'), 'Heading3')}${p(r('Row text.'))}${p(r('Statistics'), 'Heading1')}${p(r('A note to us.'))}${p(r('Counties'), 'Heading3')}${p(r('Counties text.'))}</w:body></w:document>`, rels);
  const read = catalogueRows(parts, { first: 'Townlands', stop: () => false });
  assert.deepEqual(read.map((x) => [x.heading, x.paragraphs.map(plain)]), [['Townlands', ['Row text.']], ['Counties', ['Counties text.']]]);
});

test('red is any strong red shade, not black, grey or the link blue', () => {
  for (const red of ['ff0000', 'FF0000', 'cc0000', 'e06666', '980000']) assert.ok(isRed(red), red);
  for (const not of ['000000', '1155cc', '434343', '666666', '', 'auto', 'ff9900']) assert.ok(!isRed(not), not);
});

test('the reader keeps the words, links, numbering and the red marks as written', () => {
  assert.deepEqual(rows.map((x) => x.heading), ['Townlands', 'Counties', 'Polities'], 'from Townlands to Handy references; site texts before are not rows');
  const [townlands, counties, polities] = /** @type {import('../../scripts/ingest/idb-phelim/descriptions-docx.mjs').DocRow[]} */ (rows);
  assert.equal(plain(townlands.paragraphs[0] || []), 'Row text.');
  assert.deepEqual(townlands.sources[0]?.items[0], { n: '1', segments: [{ text: 'A portal', url: 'https://example.org/a?x=1&y=2' }, { text: ': used for & licensed.' }] });
  assert.deepEqual(townlands.sources[0]?.empty, ['2'], 'a number with nothing after it is counted, not kept');
  const [now, older] = counties.maps;
  assert.equal(now?.heading, '1977 (current)');
  assert.deepEqual(now?.paragraphs.map(plain), ['The current boundaries.', 'Second paragraph with '], 'blank paragraphs are spacing; words are not trimmed or mended');
  assert.equal(now?.sources[0]?.label, 'Ungeneralised');
  assert.deepEqual(now?.red, []);
  assert.deepEqual(older?.red, ['ff0000'], 'a map with any red run is marked');
  assert.ok(isPlaceholder(/** @type {any} */ (polities.maps[0])));
  assert.ok(hasContent(/** @type {any} */ (now)));
});

const catalogue = {
  series: [
    { id: 'counties', name: 'Counties', members: [{ id: 'c1977', label: '1977' }, { id: 'c1957', label: '1957' }, { id: 'c1957-gen', label: 'Generalised', of: 'c1957' }] },
    { id: 'eds', name: 'Electoral Divisions', members: [{ id: 'eds-1997', label: '15 Feb 1997' }, { id: 'eds-1920a', label: '25 Jun 1920' }, { id: 'eds-1920b', label: '19 Jun 1920' }] },
    { id: 'harbours', name: 'Harbours, Ferries & Piers', members: [{ id: 'piers', label: 'Piers – DLR' }, { id: 'ferries', label: 'Ferries' }] },
    { id: 'admin-a', name: 'Administrative Counties', members: [{ id: 'a1', label: '1994' }] },
    { id: 'admin-b', name: 'Administrative Counties', members: [{ id: 'b1', label: '1994' }] },
  ],
  maps: { c1977: { name: 'Counties 1977' }, 'eds-1997': { name: 'EDs 1997', date: '1997-02-15' }, 'eds-1920a': { date: '1920-06-25' }, 'eds-1920b': { date: '1920-06-19' }, piers: {}, ferries: {}, a1: {}, b1: {}, c1957: {}, 'c1957-gen': {} },
};

test('map headings: exact labels first, then status marks, case and dashes, dates, a year\'s one edition', () => {
  const [counties, eds, harbours] = /** @type {any[]} */ (catalogue.series);
  assert.equal(withoutCurrent('1977 (current)'), '1977');
  assert.equal(withoutCurrent('1959 (unused)'), '1959');
  assert.equal(matchMap('1977 (current)', counties, catalogue.maps).id, 'c1977');
  assert.equal(matchMap('Counties 1977', counties, catalogue.maps).how, 'name');
  assert.equal(matchMap('piers - dlr', harbours, catalogue.maps).id, 'piers');
  assert.equal(matchMap('25 June 1920', eds, catalogue.maps).id, 'eds-1920a');
  assert.equal(matchMap('1997', eds, catalogue.maps).id, 'eds-1997');
  assert.equal(matchMap('1920', eds, catalogue.maps).id, null, 'two editions of 1920: not guessed');
  assert.equal(matchMap('2003', counties, catalogue.maps).id, null);
  assert.equal(dateOnly('Census 2021'), null);
  assert.equal(dateOnly('Apr 2023'), dateOnly('01 Apr 2023'));
});

test('rows: by the text already on the site, else by name; a name two rows share is not guessed', () => {
  const docRows = /** @type {any[]} */ ([
    { heading: 'Counties (renamed)', paragraphs: [[{ text: 'Counties row text.' }]], maps: [], sources: [] },
    { heading: 'Electoral Divisions (Republic of Ireland) [2019] / District Electoral Divisions/Wards [other maps]', paragraphs: [], maps: [], sources: [] },
    { heading: 'Administrative Counties', paragraphs: [], maps: [], sources: [] },
  ]);
  const m = matchRows(docRows, /** @type {any} */ (catalogue), { rows: { counties: { text: ['Counties row text.'] } } });
  assert.equal(m.get(docRows[0])?.id, 'counties');
  assert.equal(m.get(docRows[0])?.how, 'row text');
  assert.equal(m.get(docRows[1])?.id, null, 'no row is called by either of its names here');
  assert.deepEqual(headingNames(docRows[1].heading).slice(1), ['Electoral Divisions (Republic of Ireland)', 'District Electoral Divisions/Wards']);
  assert.equal(m.get(docRows[2])?.id, null);
  assert.equal(m.get(docRows[2])?.candidates.length, 2);
});

test('a source that is wholly another map\'s name links to it; anything else stays text', () => {
  const names = rowNameIndex(new Map(), /** @type {any} */ (catalogue));
  const named = (/** @type {string} */ t) => mapNamedBy(t, names, /** @type {any} */ (catalogue));
  assert.equal(named('Counties, 1977 (current)'), 'c1977');
  assert.equal(named('Harbours, Ferries & Piers, Ferries'), 'ferries', 'a row name with a comma');
  assert.equal(named('Administrative Counties, 1994'), null, 'two rows share the name');
  assert.equal(named('Counties, 1977, page 4'), null);
  const his = rowNameIndex(new Map([[/** @type {any} */ ({ heading: 'Electoral Divisions [2019] / Administrative Counties [other maps]' }), /** @type {any} */ ({ id: 'counties' })]]), /** @type {any} */ (catalogue));
  assert.equal(his.get('Administrative Counties'), 'counties', 'a name in his own heading is his row, whatever other row has it');
  const kept = keepSources([{ label: '', empty: ['3'], items: [{ n: '1', segments: [{ text: 'Counties, 1957' }] }, { n: '2', segments: [{ text: 'Act', url: 'https://x.ie' }, { text: ', page 9' }] }] }], named);
  assert.deepEqual(kept.groups, [{ items: [{ n: '1', text: 'Counties, 1957', map: 'c1957' }, { n: '2', text: [{ text: 'Act', url: 'https://x.ie' }, { text: ', page 9' }] }] }]);
});

test('the Details page shows the words, links, numbers and credit, escaped', () => {
  assert.equal(wordsHtml([{ text: 'A <b>', url: 'https://x.ie/?a=1&b=2' }, { text: ' & more' }]), '<a href="https://x.ie/?a=1&amp;b=2" target="_blank" rel="noopener">A &lt;b&gt;</a> &amp; more');
  const about = { text: ['First.', [{ text: 'Wiki', url: 'https://en.wikipedia.org/' }]], sources: [{ label: 'Ungeneralised', items: [{ n: '2', text: 'Counties, 1957', map: 'c1957' }] }], by: 'Phelim Birch' };
  const html = mapAboutHtml(about, { heading: '1977' });
  assert.match(html, /<span class="cn-label">1977<\/span><p>First\.<\/p><p><a href="https:\/\/en\.wikipedia\.org\/"/);
  assert.doesNotMatch(html, /Counties, 1957/, 'its sources are a section of their own');
  const sources = sourcesHtml(about.sources);
  assert.match(sources, /Sources \(Ungeneralised\)/);
  assert.match(sources, /<li value="2"><span class="cn-about__num">\[2\]<\/span> <a href="#detail=c1957" data-detail-map="c1957">Counties, 1957<\/a><\/li>/);
  assert.match(html, /<p class="cn-about__by">Description: Phelim Birch<\/p><\/div>$/);
  assert.equal(mapAboutHtml({ text: [] }), '', 'nothing to show, nothing drawn');
  assert.equal(mapAboutHtml({ text: [], sources: [{ items: [{ n: '1', text: 'Only a source' }] }] }), '');
  const row = { text: ['Row.'], sources: [{ items: [{ n: '1', text: 'S' }] }], by: 'Phelim Birch' };
  assert.doesNotMatch(aboutHtml(row), /cn-about__sources/, 'the opened row does not list its sources');
  assert.match(aboutHtml(row, { sources: true }), /cn-about__sources/);
  assert.equal(sourcesHtml(undefined), '');
});

test('one list of sources: theirs, then ours that add something, numbered on; ours alone where there are none of theirs', () => {
  const ours = [{ label: 'Ours & more', url: 'https://x.ie/a', note: 'p. 3' }, { label: 'A book' }];
  const alone = mapSourcesHtml(undefined, ours);
  assert.match(alone, /^<h3 class="catalogue-detail__section-title">Sources<\/h3>/);
  assert.match(alone, /\[1\]<\/span> <a href="https:\/\/x\.ie\/a" target="_blank" rel="noopener">Ours &amp; more<\/a> <span class="catalogue-detail__ref-note">p\. 3/);
  assert.match(alone, /\[2\]<\/span> A book/);
  const both = mapSourcesHtml({ sources: [{ items: [{ n: '1', text: 'Theirs' }, { n: '2', text: 'Theirs too' }] }], further: [{ label: 'A book' }] }, ours);
  assert.equal(both.match(/<h3/g)?.length, 1, 'one list under one heading');
  assert.match(both, /\[1\]<\/span> Theirs<.*\[2\]<\/span> Theirs too<.*\[3\]<\/span> A book/s);
  assert.doesNotMatch(both, /Ours &amp; more/, 'only what the verdicts keep');
  assert.doesNotMatch(mapSourcesHtml({ sources: [{ items: [{ n: '1', text: 'Theirs' }] }] }, ours), /\[2\]/);
  assert.equal(mapSourcesHtml(undefined, []), '');
  // A map with none of theirs whose files went to the Download menu lists the rest (owner, 23 Dec 2026, item 1h).
  const moved = mapSourcesHtml({ downloads: [{ label: 'A file', url: 'https://x.ie/a.zip' }], ours: [{ label: 'A book' }] }, [...ours, { label: 'A file', url: 'https://x.ie/a.zip' }]);
  assert.match(moved, /\[1\]<\/span> A book/);
  assert.doesNotMatch(moved, /a\.zip|Ours &amp; more/);
});

test('the details list\'s facts: only those it settles, each escaped, the licence linked', () => {
  const rows = detailRowsHtml({ extent: 'NI & ROI', count: { n: 1234, unit: 'Townlands' }, licence: [{ name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' }] }, 'a-map');
  assert.match(rows, /Geographical extent<\/span>\s*<span class="catalogue-detail__meta-value">NI &amp; ROI</);
  assert.match(rows, />1,234 Townlands</);
  assert.match(rows, /catalogue-detail__meta-value--mono">a-map</);
  assert.match(rows, /<a href="https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/" target="_blank" rel="noopener">CC BY 4\.0<\/a>/);
  assert.doesNotMatch(rows, /Further information/);
});

test('the imported descriptions: maps of the catalogue, built with the credit into map-about.json and not into the first load; the nine NUTS maps among them', () => {
  const desc = JSON.parse(readFileSync('data/catalogue/descriptions.json', 'utf8'));
  const built = JSON.parse(readFileSync('data/catalogue/catalogue.json', 'utf8'));
  const aboutDoc = JSON.parse(readFileSync('data/catalogue/map-about.json', 'utf8'));
  // The pane's first load carries none of it: no map description, no row source list.
  assert.ok(Object.values(built.maps).every((/** @type {any} */ m) => !m.about), 'no map description in catalogue.json');
  assert.ok(built.series.every((/** @type {any} */ s) => !s.about?.sources), 'no row source list in catalogue.json');
  for (const [id, d] of Object.entries(desc.rows)) if (/** @type {any} */ (d).sources && built.series.some((/** @type {any} */ s) => s.id === id)) {
    // A row's one list is its maps': each version its own, on its Details page (owner, 26 Dec 2026).
    const row = built.series.find((/** @type {any} */ s) => s.id === id);
    const maps = [...row.members, ...(row.local || [])];
    if (maps.length > 1) {
      const shown = new Set(maps.flatMap((/** @type {any} */ m) => (aboutDoc.maps[m.id]?.sources || []).flatMap((/** @type {any} */ g) => g.items.map((/** @type {any} */ it) => JSON.stringify(it.text)))));
      for (const g of /** @type {any} */ (d).sources) for (const it of g.items) assert.ok(shown.has(JSON.stringify(it.text)), `row ${id}: source ${it.n} is on one of its maps' pages`);
    } else assert.deepEqual(aboutDoc.maps[maps[0].id].sources.flatMap((/** @type {any} */ g) => g.items), /** @type {any} */ (d).sources.flatMap((/** @type {any} */ g) => g.items), `row ${id}'s sources are its map's`);
  }
  const ids = Object.keys(desc.maps || {});
  assert.ok(ids.length > 200, `${ids.length} map descriptions`);
  for (const id of ids) {
    assert.ok(built.maps[id], `${id} is a map of the catalogue`);
    const about = aboutDoc.maps[id];
    assert.ok(about, `${id} is built into map-about.json`);
    assert.equal(about.by, 'Phelim Birch', `${id} is credited`);
    assert.deepEqual(about.text, desc.maps[id].text, `${id}: the words as imported`);
    // In its opened row it takes the place of the map's date, and of our own note (owner, 26 Dec 2026).
    if (about.text.length && built.maps[id].kind !== 'statistic') assert.deepEqual([built.maps[id].described, built.maps[id].note], [true, undefined], `${id}: its description takes its note's place`);
    for (const g of about.sources || []) for (const it of g.items) if (it.map) assert.ok(built.maps[it.map], `${id}: source map ${it.map} exists`);
  }
  for (const id of ['nuts-1-2024-2027', 'nuts-1-2003-2021', 'nuts-1-1999', 'nuts-1-1995', 'nuts-2-1995', 'nuts-3-1995', 'nuts-1-1981-1992', 'nuts-2-1981-1992', 'nuts-3-1981-1992']) assert.ok(desc.maps[id], `${id} has its description`);
  // The rows credited to Scott Moore: a map's text or a row's sources are imported only where the details
  // list with them says whose the description is (Phelim Birch's document of 22 Dec 2026), or the hand list
  // names the row as one whose maps' texts are his (mapTextsTheirs; owner, 26 Dec 2026).
  const theirs = JSON.parse(readFileSync('data/intake/phelim-description-heading-matches.json', 'utf8')).mapTextsTheirs.rows;
  for (const id of theirs) assert.equal(desc.rows[id]?.by, 'Scott Moore', `${id}: the row's own text is Scott Moore's`);
  const scottRows = Object.entries(desc.rows).filter(([id, d]) => /** @type {any} */ (d).by === 'Scott Moore' && !theirs.includes(id)).map(([id]) => id);
  for (const s of built.series.filter((/** @type {any} */ x) => scottRows.includes(x.id))) {
    for (const m of [...s.members, ...(s.local || []), ...(s.todo || [])]) if (desc.maps[m.id]) assert.ok(desc.maps[m.id].details?.some((/** @type {any} */ l) => l.fields.description === (desc.maps[m.id].text.length ? 'Phelim Birch' : 'N/A')), `${m.id} (row ${s.id}) says whose its description is`);
    if (desc.rows[s.id].sources) assert.ok(desc.rows[s.id].details?.some((/** @type {any} */ l) => l.fields.description === 'Scott Moore'), `row ${s.id}'s sources: the list says whose its description is`);
  }
});

test('a row\'s own text leaves out the lines that only give a link, and his notes are not texts', () => {
  const u = (/** @type {string} */ url) => ({ text: url, url });
  assert.ok(isLinkLine([{ text: 'Wikipedia page: ' }, u('https://en.wikipedia.org/wiki/Townland')]));
  assert.ok(isLinkLine([{ text: 'garda.ie page: ' }, u('https://www.garda.ie/en/')]), 'a label with a dot in it');
  assert.ok(isLinkLine([{ text: 'Wikipedia pages:' }]), 'the label alone, the addresses on the lines after it');
  assert.ok(isLinkLine([{ text: 'https://townlands.ie/' }]), 'an address alone');
  assert.ok(isLinkLine([u('List of Catholic dioceses in Ireland - Wikipedia')]), 'a line that is all link');
  assert.ok(!isLinkLine([{ text: 'For an online index, see the ' }, u('Townlands.ie'), { text: ' project.' }]), 'a sentence with a link in it is text');
  assert.ok(!isLinkLine([{ text: 'In 2021 this was covered under various individual questions:' }]), 'a sentence ending in a colon is text');
  assert.ok(!isLinkLine([{ text: 'Question 5: “Are you a student?”' }]));
  assert.ok(isNote('(Redundant category, no description needed)'));
  assert.ok(isNote(' (To be written by Scott) '));
  assert.ok(!isNote('Townlands are the smallest divisions (of land).'));
});

test('a heading resolved by hand: only as listed, row and heading as written, and only to a map of the catalogue', () => {
  const matches = [
    { row: 'Harbours', heading: 'Piers (Dún Laoghaire-Rathdown)', id: 'piers', how: 'the label "Piers – DLR"' },
    { row: 'Harbours', heading: 'Gone', id: 'no-such-map', how: 'x' },
  ];
  const hit = matchByHand('Harbours', ' Piers (Dún Laoghaire-Rathdown)', matches, /** @type {any} */ (catalogue));
  assert.equal(hit.id, 'piers');
  assert.equal(hit.rowId, 'harbours', 'the row the map is in');
  assert.match(hit.how, /^by hand: /);
  assert.equal(matchByHand('Other row', 'Piers (Dún Laoghaire-Rathdown)', matches, /** @type {any} */ (catalogue)).id, null, 'another row\'s heading is not taken');
  assert.equal(matchByHand('Harbours', 'Gone', matches, /** @type {any} */ (catalogue)).id, null, 'a map no longer in the catalogue is not taken');
});

test('the hand list tells two headings of the same words apart by their place in his row', () => {
  const same = [{ row: 'Harbours', heading: 'Views', nth: 1, id: 'ferries', how: 'the first' }, { row: 'Harbours', heading: 'Views', nth: 2, id: 'c1977', how: 'the second' }];
  assert.equal(matchByHand('Harbours', 'Views', same, /** @type {any} */ (catalogue)).id, 'ferries');
  assert.equal(matchByHand('Harbours', 'Views', same, /** @type {any} */ (catalogue), 2).id, 'c1977');
  assert.equal(matchByHand('Harbours', 'Views', same, /** @type {any} */ (catalogue), 3).id, null);
});

test('the hand list: each heading once, each map in the catalogue, each with how; no map taken by a heading of a row described by another author', () => {
  const hand = JSON.parse(readFileSync('data/intake/phelim-description-heading-matches.json', 'utf8'));
  const built = JSON.parse(readFileSync('data/catalogue/catalogue.json', 'utf8'));
  const desc = JSON.parse(readFileSync('data/catalogue/descriptions.json', 'utf8'));
  const keys = new Set();
  for (const m of hand.matches) {
    const key = `${m.row}|${m.heading}${m.nth ? `|${m.nth}` : ''}`;
    assert.ok(!keys.has(key), `${key} listed once`);
    keys.add(key);
    assert.ok(built.maps[m.id], `${key}: ${m.id} is a map of the catalogue`);
    assert.ok(String(m.how || '').trim().length > 10, `${key} says how`);
    const row = built.series.find((/** @type {any} */ s) => [...s.members, ...(s.local || []), ...(s.todo || [])].some((x) => x.id === m.id));
    if (row) assert.ok(!desc.rows[row.id]?.by || desc.rows[row.id].by === desc.author || hand.mapTextsTheirs.rows.includes(row.id) || desc.maps[m.id]?.details?.length, `${key}: row ${row.id} is not another author's, or their details list says whose the text is`);
  }
});

test('while the hand list waits for Phelim\'s confirmation (apply not true), none of its headings has a map text', () => {
  const hand = JSON.parse(readFileSync('data/intake/phelim-description-heading-matches.json', 'utf8'));
  const desc = JSON.parse(readFileSync('data/catalogue/descriptions.json', 'utf8'));
  const squash = (/** @type {string} */ t) => t.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
  assert.equal(typeof hand.apply, 'boolean', 'the list says whether it is applied');
  if (hand.apply === true) return;
  assert.match(hand.status, /awaiting/i, 'the list says it is awaiting confirmation');
  const listed = new Set(hand.matches.map((/** @type {{ row: string, heading: string }} */ m) => `${squash(m.row)}|${squash(m.heading)}`));
  for (const [id, d] of Object.entries(desc.maps || {})) {
    const key = `${squash(/** @type {any} */ (d).row)}|${squash(/** @type {any} */ (d).heading)}`;
    assert.ok(!listed.has(key), `${id}: its text comes from a heading matched by hand (${key})`);
  }
});

test('his note that a row needs no description is told from his other notes', () => {
  assert.ok(isRedundantNote('(Redundant category, no description needed)'));
  assert.ok(isRedundantNote(' (Redundant category) '));
  assert.ok(!isRedundantNote('(To be written by Scott)'));
  assert.ok(!isRedundantNote('A redundant category of maps (see below).'));
});

test('a source number his document leaves empty takes the credit of his comment; one he has filled keeps his words', () => {
  const credits = [{ map: 'a', n: '2', text: 'Paddy Matthews: Waterford wards', to: 'b' }, { map: 'gone', n: '1', text: 'x' }];
  const maps = { a: { text: ['t'], sources: [{ items: [{ n: '1', text: 'one' }, { n: '3', text: 'three' }] }] } };
  const out = withCredits(maps, credits);
  assert.deepEqual(out.a.sources[0]?.items.map((i) => i.n), ['1', '2', '3']);
  assert.deepEqual(out.a.sources[0]?.items[1], { n: '2', text: 'Paddy Matthews: Waterford wards', map: 'b' });
  assert.equal(maps.a.sources[0]?.items.length, 2, 'the input is not changed');
  assert.deepEqual(withCredits(out, [{ map: 'a', n: '2', text: 'other' }]), out);
  assert.deepEqual(Object.keys(out), ['a']);
});

test('the words of a description that name another row link to it, and the text stays as written', () => {
  const refs = [{ text: 'Places -> A & B', row: 'a-b', map: 'm1' }];
  assert.equal(wordsHtml('See Places -> A & B.', refs), 'See <a href="#cat=series/a-b/m1" data-cn-goto="a-b" data-map="m1">Places -&gt; A &amp; B</a>.');
  assert.equal(wordsHtml('See elsewhere.', refs), 'See elsewhere.');
  assert.match(aboutHtml({ text: ['See Places -> A & B.'], refs }), /data-cn-goto="a-b"/);
  assert.match(mapAboutHtml({ text: ['See Places -> A & B.'], refs }), /data-cn-goto="a-b"/);
});

test('every "(Transcript)" of a Local Government Board Order links to the order, and a source that is a Civgraph map to its page', () => {
  const { maps } = JSON.parse(readFileSync('data/catalogue/descriptions.json', 'utf8'));
  /** @type {{ text: string | { text: string, url?: string }[], map?: string }[]} */
  const items = Object.values(maps).flatMap((m) => /** @type {{ sources?: { items: [] }[] }} */ (m).sources || []).flatMap((g) => g.items);
  const orders = items.filter((i) => /Local Government Board Order/.test(typeof i.text === 'string' ? i.text : i.text.map((s) => s.text).join('')));
  assert.equal(orders.length, 9);
  for (const o of orders) assert.ok(Array.isArray(o.text) && o.text.some((s) => s.text === '(Transcript)' && /\/(local-government-board-order-[\d-]+|enniskillen-electoral-divisions-order)\.pdf$/.test(s.url || '')), JSON.stringify(o));
  for (const i of items) if (i.text === 'Townlands') assert.equal(i.map, 'all-ireland-townlands');
});

test('a re-import puts the links back, and they change nothing a second time', () => {
  const doc = JSON.parse(readFileSync('data/catalogue/descriptions.json', 'utf8'));
  const links = JSON.parse(readFileSync('data/intake/phelim-description-links.json', 'utf8'));
  assert.deepEqual(withLinks(doc.rows, links.rows, links), doc.rows);
  assert.deepEqual(withLinks(doc.maps, links.maps, links), doc.maps);
  const bare = { m: { text: ['See Row.'], sources: [{ items: [{ n: '1', text: 'Townlands' }] }] } };
  const linked = withLinks(bare, { m: [{ text: 'Row', row: 'r' }] }, { rows: {}, maps: {}, sources: { Townlands: 't' }, transcripts: {} });
  assert.deepEqual(linked, { m: { text: ['See Row.'], refs: [{ text: 'Row', row: 'r' }], sources: [{ items: [{ n: '1', text: 'Townlands', map: 't' }] }] } });
});

test("the owner's own row text is marked as his, so an import of Phelim's document leaves it alone", () => {
  const { author, rows: described } = JSON.parse(readFileSync(new URL('../../data/catalogue/descriptions.json', import.meta.url), 'utf8'));
  const row = described['local-government-local-government-districts'];
  assert.deepEqual(row.text, ['Local Government Districts are the areas covered by Northern Ireland’s district councils. There were 26 from 1973, and there have been 11 since 2015.']);
  assert.equal(row.by, 'Scott Moore');
  assert.ok(byAnother(row, author));
  assert.ok(!byAnother(described['counties-counties'], author), 'his own rows are re-imported');
  assert.ok(!byAnother({ by: author }, author) && !byAnother({}, author) && !byAnother(undefined, author));
});
