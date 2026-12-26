// What a catalogue row is, as a short table with a sentence or a quotation (packages/core/src/row-facts.mjs,
// data/catalogue/row-facts.json; owner, 26 Dec 2026): on the site only once he has approved it as it stands.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ROW_FACT_TEXT, approvedRowFacts, rowFactsHtml, rowFactsText } from '@civgraph/core/row-facts.mjs';
import { aboutHtml } from '@civgraph/map/catalogue/view-maps.js';

const read = (/** @type {string} */ p) => JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'));
const esc = (/** @type {unknown} */ s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** @type {import('@civgraph/core/row-facts.mjs').RowFactsRecord} */
const table = { facts: [{ field: 'number', value: '3 <b>', source: ['x'] }, { field: 'basedOn', value: 'A map', source: ['x'] }] };
/** @type {import('@civgraph/core/row-facts.mjs').RowFactsRecord} */
const quoted = { ...table, quote: { text: 'As they put it.', source: 'A body', url: 'https://example.org/' } };
/** @type {import('@civgraph/core/row-facts.mjs').RowFactsRecord} */
const said = { ...table, sentence: 'What it is.', by: 'Phelim Birch' };

test("a row's wording is one text for the register, and its quotation and table one block of the row", () => {
  assert.equal(rowFactsText(table), 'Number: 3 <b> · Based on: A map');
  assert.equal(rowFactsText(quoted), '“As they put it.” (A body, https://example.org/) · Number: 3 <b> · Based on: A map');
  assert.equal(rowFactsText(said), 'What it is. (Description: Phelim Birch) · Number: 3 <b> · Based on: A map');
  assert.equal(rowFactsText(undefined), null);
  assert.equal(rowFactsHtml({ facts: [['number', '3 <b>']] }, esc), '<dl class="cn-facts"><dt>Number</dt><dd>3 &lt;b></dd></dl>');
  assert.equal(rowFactsHtml({}, esc), '');
});

test('a row is shown only when approved as it stands: a draft, or one changed since, is not', () => {
  const doc = { rows: { a: table, b: quoted, c: said, d: table } };
  const shown = approvedRowFacts(doc, { items: [
    { id: 'a', status: 'draft', at: ['row-facts:a'] },
    { id: 'b', status: 'approved', at: ['row-facts:b'], approved: { on: '2026-12-26', text: String(rowFactsText(quoted)) } },
    { id: 'c', status: 'approved', at: ['row-facts:c'], approved: { on: '2026-12-26', text: 'What it was.' } },
  ] });
  assert.deepEqual(shown, { b: { text: [], quote: quoted.quote, facts: [['number', '3 <b>'], ['basedOn', 'A map']] } });
  const html = aboutHtml(shown['b'], { heading: 'Row' });
  assert.match(html, /^<div class="cn-about"><span class="cn-label">Row<\/span><blockquote class="cn-about__quote"><p>“As they put it.”<\/p><cite><a href="https:\/\/example.org\/"[^>]*>A body<\/a><\/cite><\/blockquote><dl class="cn-facts">/);
  assert.doesNotMatch(html, /Description:/, 'no credit but its own');
  assert.match(aboutHtml({ text: ['What it is.'], by: 'Phelim Birch', facts: [['number', '3']] }), /<p>What it is\.<\/p><dl class="cn-facts"><dt>Number<\/dt><dd>3<\/dd><\/dl><p class="cn-about__by">Description: Phelim Birch<\/p>/);
});

test('every row and label is in the register, and the catalogue holds exactly the approved rows', () => {
  const { rows } = read('data/catalogue/row-facts.json');
  const register = read('data/owner-wording.json');
  const places = new Set(register.items.flatMap((/** @type {{ at: string[] }} */ i) => i.at));
  for (const id of Object.keys(rows)) assert.ok(places.has(`row-facts:${id}`), `${id} is in data/owner-wording.json`);
  const used = new Set(Object.values(rows).flatMap((/** @type {any} */ r) => r.facts.map((/** @type {any} */ f) => f.field)));
  assert.deepEqual([...used].sort(), Object.keys(ROW_FACT_TEXT).sort(), 'every label is used');
  for (const field of used) assert.ok(places.has(`i18n:catalogue.row_fact.${field.replace(/[A-Z]/g, (/** @type {string} */ c) => `_${c.toLowerCase()}`)}`), `${field}'s label is in data/owner-wording.json`);
  const shown = approvedRowFacts({ rows }, register);
  for (const s of read('data/catalogue/catalogue.json').series) if (rows[s.id]) assert.deepEqual(s.about, shown[s.id], s.id);
});
