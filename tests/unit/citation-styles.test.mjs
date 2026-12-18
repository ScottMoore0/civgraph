// The Cite button's styles (packages/core/src/citation-styles.mjs; owner approval, 18 Dec 2026):
// each built from the record's own fields, nothing written for it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITATION_STYLES, accessedOn, citationKey, citations, creditNames } from '@civgraph/core/citation-styles.mjs';

const wards = { who: 'Scott Moore', title: 'Wards 1984', year: 1984, kind: 'map layer', url: 'https://civgraph.net/maps/#map=wards-1984', accessed: '2026-12-18' };
const byId = (/** @type {import('@civgraph/core/citation-styles.mjs').Citation[]} */ list) => Object.fromEntries(list.map((c) => [c.id, c.text]));

test('every style, in the menu\'s order', () => {
  assert.deepEqual(citations(wards).map((c) => c.label), ['Plain', 'APA', 'MLA', 'Chicago', 'Harvard', 'BibTeX', 'RIS']);
  assert.deepEqual(CITATION_STYLES.map((s) => s.id), ['plain', 'apa', 'mla', 'chicago', 'harvard', 'bibtex', 'ris']);
});

test('a map layer in each style', () => {
  const c = byId(citations(wards));
  // Plain is the line the Cite button copied before (the site's date, formatDisplayDate); a title
  // naming its year is not given it twice.
  assert.equal(c.plain, 'Scott Moore. Wards 1984 [map layer]. Civgraph, https://civgraph.net/maps/#map=wards-1984 (accessed 18 Dec 2026).');
  assert.equal(c.apa, 'Scott Moore. (1984). Wards 1984 [Map layer]. Civgraph. https://civgraph.net/maps/#map=wards-1984');
  assert.equal(c.mla, 'Scott Moore. “Wards 1984.” Civgraph, 1984, https://civgraph.net/maps/#map=wards-1984. Accessed 18 Dec. 2026.');
  assert.equal(c.chicago, 'Scott Moore. “Wards 1984.” Civgraph, 1984. Accessed December 18, 2026. https://civgraph.net/maps/#map=wards-1984.');
  assert.equal(c.harvard, 'Scott Moore (1984) Wards 1984 [Map layer]. Civgraph. Available at: https://civgraph.net/maps/#map=wards-1984 (Accessed: 18 December 2026).');
  assert.equal(c.bibtex, [
    '@misc{Moore1984Wards,',
    '  author = {{Scott Moore}},',
    '  title = {Wards 1984},',
    '  year = {1984},',
    '  publisher = {Civgraph},',
    '  howpublished = {\\url{https://civgraph.net/maps/#map=wards-1984}},',
    '  note = {Map layer. Accessed 2026-12-18},',
    '}',
  ].join('\n'));
  assert.equal(c.ris, ['TY  - MAP', 'AU  - Scott Moore', 'TI  - Wards 1984', 'PY  - 1984', 'PB  - Civgraph', 'UR  - https://civgraph.net/maps/#map=wards-1984', 'Y2  - 2026/12/18', 'ER  - '].join('\n'));
});

test('several creators, no year, a record that is not a map', () => {
  const c = byId(citations({ who: 'Phelim Birch, Paddy Matthews', title: 'Electoral Divisions', kind: 'election', url: 'https://civgraph.net/x', accessed: '2026-01-05' }));
  assert.equal(c.plain, 'Phelim Birch, Paddy Matthews. Electoral Divisions [election]. Civgraph, https://civgraph.net/x (accessed 05 Jan 2026).');
  assert.match(c.apa, /^Phelim Birch, Paddy Matthews\. \(n\.d\.\)\. Electoral Divisions \[Election\]/);
  assert.equal(c.mla, 'Phelim Birch, Paddy Matthews. “Electoral Divisions.” Civgraph, https://civgraph.net/x. Accessed 5 Jan. 2026.');
  assert.match(c.bibtex, /author = \{\{Phelim Birch\} and \{Paddy Matthews\}\}/);
  assert.doesNotMatch(c.bibtex, /year =/);
  assert.match(c.ris, /^TY {2}- DATA\nAU {2}- Phelim Birch\nAU {2}- Paddy Matthews\n/);
});

test('no credit names Civgraph; specials are escaped in BibTeX', () => {
  const c = byId(citations({ title: 'Roads & Rail_2020 {x}', year: '2020', url: 'u', accessed: '2026-12-18' }));
  assert.match(c.plain, /^Civgraph\. Roads & Rail_2020 \{x\} \[map layer\]/);
  assert.match(c.bibtex, /title = \{Roads \\& Rail\\_2020 x\}/);
});

test('the fields it needs, and the helpers', () => {
  assert.throws(() => citations({ title: '', url: 'u', accessed: '2026-12-18' }));
  assert.throws(() => citations({ title: 't', url: 'u', accessed: '18/12/2026' }));
  assert.deepEqual(creditNames('A, B and C'), ['A', 'B', 'C']);
  assert.equal(citationKey('Tailte Éireann', '1984–1993', 'Ériú maps'), 'Eireann1984Eriu');
  assert.equal(accessedOn(new Date('2026-12-18T12:00:00Z')).length, 10);
});
