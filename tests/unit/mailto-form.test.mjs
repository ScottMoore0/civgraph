// The contact forms' message (site/assets/pages/js/mailto-form-model.js): Phelim Birch's Report a
// mistake and Submission forms open a pre-filled email to the site owner (owner approval, 18 Dec 2026).
import assert from 'node:assert/strict';
import test from 'node:test';
import { answerLabel, fieldShown, mailtoHref, messageBody } from '../../site/assets/pages/js/mailto-form-model.js';

test('a label loses its (required) or (optional) marker, nothing else', () => {
  assert.equal(answerLabel('Contact (required)'), 'Contact');
  assert.equal(answerLabel('Corrected file link (optional)'), 'Corrected file link');
  assert.equal(answerLabel('What section/category/series should your submission be in? (required)'), 'What section/category/series should your submission be in?');
  assert.equal(answerLabel('What attribute should be used for labeling? Please give answers for English, Irish and Ulster-Scots if applicable.'),
    'What attribute should be used for labeling? Please give answers for English, Irish and Ulster-Scots if applicable.');
  assert.equal(answerLabel('  Title\n (required) '), 'Title');
});

test('the body lists each answered field, label then answer, and leaves out empty ones', () => {
  const body = messageBody([
    { label: 'Contact (required)', value: ' a reader ' },
    { label: 'Mistake type (required)', value: 'Map' },
    { label: 'Details (required)', value: 'Line one\r\nLine two' },
    { label: 'Sources (optional)', value: '' },
    { label: 'Corrected file link (optional)', value: '   ' },
  ]);
  assert.equal(body, 'Contact\na reader\n\nMistake type\nMap\n\nDetails\nLine one\nLine two');
});

test('the mailto address carries the subject and body, encoded for a mail program', () => {
  const href = mailtoHref('scott@civgraph.net', 'Civgraph correction', [{ label: 'Details (required)', value: 'A & B + C?' }]);
  assert.equal(href, 'mailto:scott@civgraph.net?subject=Civgraph%20correction&body=Details%0AA%20%26%20B%20%2B%20C%3F');
  assert.ok(!href.includes('+'), 'a space is %20, never +');
  const decoded = new URL(href);
  assert.equal(decoded.protocol, 'mailto:');
  assert.equal(decodeURIComponent(decoded.search.split('&body=')[1] || ''), 'Details\nA & B + C?');
});

test('the address must be one email address', () => {
  assert.throws(() => mailtoHref('scott@civgraph.net?cc=x@y.z', 's', []));
  assert.throws(() => mailtoHref('not an address', 's', []));
  assert.throws(() => mailtoHref('', 's', []));
});

test('a conditional field is shown only for its choices, whatever their case', () => {
  assert.equal(fieldShown('Map', 'Map'), true);
  assert.equal(fieldShown('Map', 'Election data'), false);
  assert.equal(fieldShown('Map', ''), false);
  // His form says "Election Data" where the menu says "Election data".
  assert.equal(fieldShown('Demographic data|Election Data', 'Election data'), true);
  assert.equal(fieldShown('Demographic data|Election data', 'Demographic data'), true);
  assert.equal(fieldShown('Demographic data|Election data', 'Other'), false);
  assert.equal(fieldShown('', 'Other'), true);
  assert.equal(fieldShown(undefined, 'Other'), true);
});
