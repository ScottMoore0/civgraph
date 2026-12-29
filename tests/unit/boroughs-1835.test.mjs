// The boroughs of Ireland as the Commissioners of 1835 found them (w69-municipal-1835): the facts about councils
// (data/offices/body-facts.json), their rules, and the page that draws them (/pages/boroughs-1835).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { pageWords } from '../../scripts/build/build-table-pages.mjs';
import { bodyFactErrors } from '../../scripts/lib/facts-model.mjs';
import { bodyFactRows, bodyFactText, boroughs1835Html } from '../../scripts/lib/table-pages-html.mjs';

/** @typedef {import('../../scripts/lib/table-pages-html.mjs').BodyFact} BodyFact */
const json = (/** @type {string} */ f) => JSON.parse(readFileSync(f, 'utf8'));
/** @type {import('../../scripts/lib/table-pages-html.mjs').BodyFacts} */
const doc = json('data/offices/body-facts.json');
/** @type {{ town: string, county: string, body: string, electors1835?: string }[]} */
const boroughs = json('data/tables/boroughs-1835.json').boroughs;
const words = pageWords('pages.boroughs_1835.');
const fact = (/** @type {Partial<BodyFact>} */ f) => /** @type {BodyFact} */ ({ id: 'x-corporation:freemen:1833', body: 'x-corporation', kind: 'freemen', date: '1833', precision: 'year', source: 's', page: '1', ...f });
const text = (/** @type {Partial<BodyFact>} */ f) => bodyFactText(fact(f), words);

test('a figure is shown as the source qualifies it', () => {
  assert.equal(text({ number: 4000, measure: 'about' }), 'about 4,000');
  assert.equal(text({ number: 12, measure: 'limit' }), '12, the most allowed');
  assert.equal(text({ numberPrinted: '33 or 34' }), '33 or 34');
  assert.equal(text({ number: 0, quote: 'There are no Freemen' }), '0. “There are no Freemen”');
  assert.equal(text({ kind: 'electors', number: 239, who: '£10 householders' }), '239 (£10 householders)');
  assert.equal(text({ kind: 'corporators', definite: 0, indefinite: 16, total: 16 }), '0 with a fixed number, 16 with no fixed number, 16 in all');
  assert.equal(text({ kind: 'corporators', indefinite: 227, total: 243 }), '227 with no fixed number, 243 in all', 'a figure the table leaves out stays out');
});

test('money is shown as printed, with what it covers; the currency only where the source gives one', () => {
  assert.equal(text({ kind: 'revenue', period: 'average', measure: 'more-than', money: { printed: '£4,500', pounds: 4500 } }), 'more than £4,500');
  assert.equal(text({ kind: 'revenue', period: 'a year', measure: 'at-most', money: { printed: '£30', pounds: 30 } }), '£30 a year at most');
  assert.equal(text({ kind: 'revenue', period: 'year ended Easter 1833', money: { printed: '£3,344 0s. 5¾d.' } }), '£3,344 0s. 5¾d. (year ended Easter 1833)');
  assert.equal(text({ kind: 'revenue', money: { printed: '£60', pounds: 60, currency: 'irish' } }), '£60 Irish currency');
  assert.equal(text({ kind: 'debt', money: { printed: '£300 Irish', pounds: 300, currency: 'irish' } }), '£300 Irish');
  assert.equal(text({ kind: 'patron', quote: 'Lambart, the “patron”' }), '“Lambart, the ‘patron’”', 'a quotation inside a quotation');
});

test('a sum the First Report repeats is one row with both sources; one that differs in any way keeps its own', () => {
  const report = (/** @type {Partial<BodyFact>} */ f) => fact({ kind: 'debt', source: 'mc1835-report', ...f });
  const local = (/** @type {Partial<BodyFact>} */ f) => fact({ kind: 'debt', source: 'mc1835-appendix-2', date: null, precision: null, when: 'inquiry', ...f });
  const sizes = (/** @type {BodyFact[]} */ facts) => bodyFactRows(facts).map((r) => (r.repeats ? 2 : 1));
  const money = { printed: '£60', pounds: 60 };
  assert.deepEqual(sizes([local({ money }), report({ money })]), [2]);
  assert.deepEqual(sizes([local({ money, measure: 'more-than' }), report({ money })]), [1, 1], 'more than £60 is not £60');
  assert.deepEqual(sizes([local({ money: { ...money, currency: 'irish' } }), report({ money })]), [1, 1], 'nor is £60 Irish');
  assert.deepEqual(sizes([local({ money }), report({ money, kind: 'revenue' })]), [1, 1], 'nor revenue debt');
  assert.deepEqual(sizes([local({ quote: 'some debts' }), report({ money: { printed: 'some debts' } })]), [1, 1], 'words are not a sum');
  const byBody = new Map(boroughs.map((b) => [b.body, doc.facts.filter((f) => f.body === b.body)]));
  const folded = [...byBody.values()].flatMap((facts) => { const rows = bodyFactRows(facts); assert.equal(rows.length + rows.filter((r) => r.repeats).length, facts.length, facts[0].body); return rows.filter((r) => r.repeats).map((r) => `${r.fact.body.replace('-corporation', '')} ${r.fact.kind}`); });
  assert.deepEqual(folded.sort(), ['baltinglass revenue', 'bandon revenue', 'boyle revenue', 'castlemartyr revenue', 'charleville revenue', 'clonakilty debt', 'coleraine debt', 'cork debt', 'cork expenditure', 'donegal revenue', 'drogheda debt',
    'dundalk debt', 'dungannon revenue', 'ennis revenue', 'enniscorthy revenue', 'gorey debt', 'gorey revenue', 'inistioge revenue', 'kinsale debt', 'longford revenue', 'midleton revenue', 'waterford debt', 'youghal expenditure', 'youghal revenue']);
  const page = readFileSync('site/pages/boroughs-1835.html', 'utf8');
  assert.match(page, /Average expenditure<\/th><td>1833<\/td><td>£6,153 13s\. 1d\. \(average of five years\)<\/td><td>First Report, p\. 46; Appendix, Part I, p\. 46<\/td>/);
  assert.match(page, /<td>none\. “They have no income at present”<\/td><td>First Report, p\. 48; Appendix, Part I, p\. 154 \(quotation\)<\/td>/);
});

test('pounds, shillings and pence are those of the printed text', () => {
  for (const f of doc.facts) {
    if (f.money?.pounds === undefined) continue;
    assert.ok(f.money.printed.replace(/,/g, '').includes(`£${f.money.pounds}`), f.id);
    if (f.money.shillings !== undefined) assert.ok(f.money.printed.includes(`${f.money.shillings}s.`), f.id);
    if (f.money.pence !== undefined) assert.ok(f.money.printed.includes(`${f.money.pence}d.`), f.id);
  }
});

test('the rules refuse a fact with no date, a body the site lacks, money of freemen and members that do not add up', () => {
  const check = (/** @type {Partial<BodyFact>} */ f) => bodyFactErrors(/** @type {any} */ ({
    institutions: [{ id: 'x-corporation' }], offices: [{ id: 'irish-commons-newry' }, { id: 'mayor-x' }], bodyFactsDoc: { sources: { s: {} } }, bodyFacts: [fact(f)] })).map((e) => e.replace(/^body fact \S+: /, ''));
  assert.deepEqual(check({ number: 3 }), []);
  assert.deepEqual(check({ number: 3, id: 'x-corporation:freemen:undated', date: null, precision: null, when: 'inquiry' }), []);
  assert.deepEqual(check({ number: 3, id: 'x-corporation:freemen:undated', date: null, precision: null }), ['needs a date, or when it holds, and not both']);
  assert.deepEqual(check({ number: 3, when: 'earlier' }), ['needs a date, or when it holds, and not both']);
  assert.deepEqual(check({ number: 3, body: 'irish-commons-newry', id: 'irish-commons-newry:freemen:1833:2' }), []);
  assert.deepEqual(check({ number: 3, body: 'mayor-x', id: 'mayor-x:freemen:1833' }), ['unknown body mayor-x']);
  assert.deepEqual(check({}), ['says nothing']);
  assert.deepEqual(check({ money: { printed: '£3' } }), ['money of freemen']);
  assert.deepEqual(check({ kind: 'corporators', id: 'x-corporation:corporators:1833', definite: 2, indefinite: 3, total: 6 }), ['2 and 3 are not 6']);
});

test('every borough has facts, every fact is on the page, and a borough is linked to its table', () => {
  const bodies = new Set(boroughs.map((b) => b.body));
  assert.equal(boroughs.length, 106);
  assert.equal(new Set(boroughs.map((b) => `${b.town}|${b.county}`)).size, 106);
  assert.deepEqual([...new Set(doc.facts.map((f) => f.body))].filter((b) => !bodies.has(b)), []);
  const councils = new Set(json('data/tables/town-councils.json').towns.map((/** @type {{ town: string, county: string }} */ t) => `${t.town}|${t.county}`));
  for (const b of boroughs) assert.ok(councils.has(`${b.town}|${b.county}`), b.town);
  const page = readFileSync('site/pages/boroughs-1835.html', 'utf8');
  for (const [, id] of page.matchAll(/<th scope="row"><a href="#([^"]+)">/g)) assert.ok(page.includes(`<h2 id="${id}">`), id);
  assert.equal([...page.matchAll(/<h2 id="/g)].length, 106);
  for (const id of ['st-johnstown-donegal', 'st-johnstown-longford', 'fethard-tipperary', 'fethard-wexford']) assert.equal(page.split(`<h2 id="${id}">`).length, 2, 'two boroughs of one name');
});

test('the electors of January 1835 stand beside the report’s, each with its own source', () => {
  /** @type {import('../../scripts/lib/table-pages-html.mjs').Boroughs1835} */
  const data = { boroughs: [{ town: 'X <town>', county: 'Down', body: 'x-corporation', electors1835: 'X borough' }],
    bodyFacts: { schemaVersion: 1, description: '', sources: {}, facts: [
      fact({ kind: 'debt', money: { printed: 'none' }, source: 'mc1835-report', page: '54' }), fact({ kind: 'electors', number: 91, source: 'mc1835-appendix-2', page: '933', date: '1834-12' })] },
    electors: [{ Geography: 'X borough', Electors: '1134', Page: '2' }] };
  const html = boroughs1835Html(data, words);
  assert.match(html, /<a href="#x-town">X &lt;town&gt;<\/a>/);
  assert.match(html, /Electors<\/th><td>December 1834<\/td><td>91<\/td><td>Appendix, Part II, p\. 933<\/td><\/tr>\n<tr><th scope="row">Electors<\/th><td>January 1835<\/td><td>1,134<\/td><td>Return 227 of 1836, p\. 2<\/td><\/tr>\n<tr><th scope="row">Debt/);
  for (const b of boroughs) if (b.electors1835) assert.match(readFileSync('data/census/derived/ireland-1835-westminster-constituency.csv', 'utf8'), new RegExp(`^${b.electors1835},`, 'm'));
});

test('a sum that ends in d. takes no second full stop before its quotation', () => {
  const page = readFileSync(new URL('../../site/pages/boroughs-1835.html', import.meta.url), 'utf8');
  assert.ok(page.includes('£39 16s. “'));
  assert.ok(!page.includes('.. “'));
});
