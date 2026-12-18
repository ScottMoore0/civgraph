// The Cite section of a server-rendered record page (owner approval, 18 Dec 2026): the record
// cited in each style from its own fields, each with a Copy button; none for a publisher's page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toHtmlString } from '@civgraph/core/html.js';
import { citeFields, renderRecordPage } from '@civgraph/ui/templates/records/index.js';
import { citeSection } from '@civgraph/ui/templates/components/cite.js';

test('the fields: a map credits its providers and its year; other records are Civgraph\'s', () => {
  assert.deepEqual(citeFields('maps', { provider: ['Scott Moore'], date: '1984-03-01' }, 'Wards 1984', 'https://civgraph.net/browse/maps/wards-1984', '2026-12-18'),
    { who: 'Scott Moore', title: 'Wards 1984', year: '1984', kind: 'map layer', url: 'https://civgraph.net/browse/maps/wards-1984', accessed: '2026-12-18' });
  assert.equal(citeFields('elections', { date: '2024-11-29' }, '2024 Irish general election', 'u', '2026-12-18')?.year, '2024');
  assert.deepEqual(citeFields('persons', { date: '1950' }, 'A Person', 'u', '2026-12-18'), { who: 'Civgraph', title: 'A Person', year: undefined, kind: 'person', url: 'u', accessed: '2026-12-18' });
  assert.equal(citeFields('publishers', {}, 'OSNI', 'u', '2026-12-18'), null);
});

test('the section: every style, each with its Copy button, folded', () => {
  const out = toHtmlString(citeSection({ who: 'Scott Moore', title: 'Wards 1984', year: '1984', kind: 'map layer', url: 'https://civgraph.net/x', accessed: '2026-12-18' }));
  assert.match(out, /<details class="cg-record-section" id="cite"><summary><h2>Cite<\/h2><\/summary>/);
  for (const id of ['plain', 'apa', 'mla', 'chicago', 'harvard', 'bibtex', 'ris']) {
    assert.match(out, new RegExp(`<pre class="cg-cite__text" id="cite-${id}">`));
    assert.match(out, new RegExp(`data-cite-copy="cite-${id}">Copy</button>`));
  }
  assert.ok(out.includes('Scott Moore. Wards 1984 [map layer]. Civgraph, https://civgraph.net/x (accessed 18 Dec 2026).'));
});

test('a record page carries it, dated the day it is rendered', () => {
  const page = renderRecordPage({ type: 'parties', record: { id: 'p', name: 'A Party' }, meta: { title: 'A Party', description: 'd' }, pageTitle: 'A Party', canonical: 'https://civgraph.net/browse/parties/p', accessed: '2026-12-18' });
  assert.match(page, /id="cite"/);
  assert.ok(page.includes('Civgraph. A Party [party]. Civgraph, https://civgraph.net/browse/parties/p (accessed 18 Dec 2026).'));
  assert.match(page, /data-cite-copy/);
});
