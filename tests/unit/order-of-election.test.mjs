// The printed order of election (data/elections/order-of-election.json), laid over the count rows by
// applyOrderOfElection in the election manifest and shown in place of the order worked out from the count.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { summarizeResult } from '../../packages/core/src/election-domain.mjs';
import { applyOrderOfElection, applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (/** @type {string} */ rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));
/** @type {{ sources: Record<string, { title: string, publisher: string, url: string, kind?: string }>, contests: Record<string, { source: string | { id: string, page: string }, order: string[] }> }} */
const FILE = read('data/elections/order-of-election.json');
const ASSEMBLY = 'data/elections-source/data/elections/northern-ireland-assembly/';

/** @param {string} file */
function contest(file) {
  const raw = applySourceCheckedFixes(path.join(ROOT, file), read(file));
  const before = summarizeResult(structuredClone(raw), 'x');
  const after = summarizeResult(applyOrderOfElection(path.join(ROOT, file), structuredClone(raw)), 'x');
  return { before, after };
}
/** @param {unknown} result */
const withoutOrder = (result) => JSON.stringify(result, (k, v) => (['electedOrder', 'electedOrderBasis', 'Order_Of_Election'].includes(k) ? undefined : v));

test('each printed order names exactly the members elected, in an order that follows the stages', () => {
  assert.equal(Object.keys(FILE.contests).length, 69);
  for (const [file, { order }] of Object.entries(FILE.contests)) {
    const { before, after } = contest(file);
    const elected = after.candidates.filter((c) => c.elected);
    assert.deepEqual(elected.map((c) => c.name).sort(), [...order].sort(), file);
    const inOrder = order.map((name) => elected.find((c) => c.name === name));
    inOrder.forEach((c, i) => assert.deepEqual([c?.electedOrder, c?.electedOrderBasis], [i + 1, 'source'], `${file}: ${c?.name}`));
    inOrder.forEach((c, i) => assert.ok(!i || Number(c?.electedAt) >= Number(inOrder[i - 1]?.electedAt), `${file}: ${c?.name} is placed after a later stage`));
    assert.equal(withoutOrder(after), withoutOrder(before), `${file}: something other than the order changed`);
  }
});

test('where the sheet prints no order, the order is still worked out from the count', () => {
  for (const area of ['2011-05-05/mid-ulster', '2011-05-05/upper-bann', '2017-03-02/lagan-valley']) {
    const file = `${ASSEMBLY}${area}.json`;
    assert.equal(FILE.contests[file], undefined);
    assert.deepEqual([...new Set(contest(file).after.candidates.filter((c) => c.elected).map((c) => c.electedOrderBasis))], ['derived'], area);
  }
});

test('members elected at one stage stand in the sheet\'s order', () => {
  const orders = /** @type {[string, string[]][]} */ ([
    ['2011-05-05/belfast-north', ['Gerry Kelly', 'Nelson McCausland', 'Carál Ní Chuilín', 'Alban Maginness', 'William Humphrey', 'Paula Bradley']],
    ['2011-05-05/north-down', ['Alex Easton', 'Gordon Dunne', 'Peter Weir', 'Stephen Farry', 'Leslie Cree', 'Steven Agnew']],
    ['2022-05-05/east-londonderry', ['Maurice Bradley', 'Alan Robinson', 'Caoimhe Archibald', 'Claire Sugden', 'Cara Hunter']],
    ['2022-05-05/newry-and-armagh', ['Conor Murphy', 'Cathal Boylan', 'Liz Kimmins', 'Justin McNulty', 'William Irwin']],
  ]);
  for (const [area, order] of orders) assert.deepEqual(FILE.contests[`${ASSEMBLY}${area}.json`]?.order, order, area);
});

test('a name with no row in its contest stops the build; every source is cited', () => {
  const [file = ''] = Object.keys(FILE.contests);
  assert.throws(() => applyOrderOfElection(path.join(ROOT, file), { Constituency: { countGroup: [{ candidateName: 'Nobody' }] } }), /has no candidate/);
  const cited = new Set(Object.values(FILE.contests).map((c) => (typeof c.source === 'string' ? c.source : c.source.id)));
  assert.deepEqual([...cited].sort(), Object.keys(FILE.sources).sort());
});
