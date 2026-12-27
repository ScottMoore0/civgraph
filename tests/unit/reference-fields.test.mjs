// A map reference's facts as fields (packages/core/src/reference-fields.mjs; owner, 24 Dec 2026, the structured-labels table, 45-49).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { referenceFieldsHtml, referenceFieldsText } from '@civgraph/core/reference-fields.mjs';

const esc = (/** @type {unknown} */ s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

test('fields are a list beside the reference, and one text for the register', () => {
  const fields = /** @type {import('@civgraph/core/reference-fields.mjs').ReferenceFields} */ ([['submitted', '25 Apr 1972'], ['pages', '3-307 <b>']]);
  assert.equal(referenceFieldsText(fields), 'Submitted: 25 Apr 1972 · Pages: 3-307 <b>');
  assert.equal(referenceFieldsHtml(fields, esc), ' <dl class="catalogue-detail__ref-fields"><div><dt>Submitted</dt><dd>25 Apr 1972</dd></div><div><dt>Pages</dt><dd>3-307 &lt;b></dd></div></dl>');
  assert.equal(referenceFieldsHtml(undefined, esc), '');
});

test("the 1972 maps' references carry their facts as fields, none dropped", () => {
  const maps = JSON.parse(readFileSync(new URL('../../data/database/maps.json', import.meta.url), 'utf8'));
  const all = (Array.isArray(maps) ? maps : maps.maps || Object.values(maps).flat()).filter((/** @type {any} */ m) => m && m.id === 'wards-1972');
  const refs = all[0].references;
  const report = refs.find((/** @type {any} */ r) => r.label.startsWith('Local Government Boundaries: Final Recommendations'));
  assert.equal(report.note, undefined);
  assert.deepEqual(Object.fromEntries(report.fields).submitted, '25 Apr 1972');
  // The words put to the owner (drafts, 24 Dec 2026): no "Format"; the pages say what each range holds.
  assert.equal(Object.fromEntries(report.fields).format, undefined);
  assert.equal(Object.fromEntries(report.fields).pages, '3-307 (boundaries), xvi-xxvi (electors)');
  assert.equal(Object.fromEntries(report.fields).inForce, 'Local Government (Boundaries) Order (Northern Ireland) 1972');
});
