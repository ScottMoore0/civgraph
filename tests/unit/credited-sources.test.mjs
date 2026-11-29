// The compilations used with credit (owner, 29 Nov 2026): scripts/lib/credited-sources.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creditOf, creditsFromLedger, withCredit } from '../../scripts/lib/credited-sources.mjs';

const ledger = { sources: [
  { id: 'open-one', name: 'Open', publisher: 'Open body', rights: 'OGL-3.0', match: { hosts: ['open.example'] } },
  { id: 'ark-northern-ireland-elections', name: 'ARK Northern Ireland Elections', publisher: 'ARK Northern Ireland Elections (Nicholas Whyte)', rights: 'used-with-credit', match: { hosts: ['ark.ac.uk'] } },
] };
const credits = creditsFromLedger(ledger);

test('only used-with-credit entries are credits', () => {
  assert.deepEqual(credits.map((c) => c.id), ['ark-northern-ireland-elections']);
});

test('a bare import citation gets the compiler, a title and a kind', () => {
  const out = withCredit({ title: null, publisher: null, url: 'https://www.ark.ac.uk/elections/xls/a.xls', host: 'www.ark.ac.uk', kind: null }, credits);
  assert.equal(out.publisher, 'ARK Northern Ireland Elections (Nicholas Whyte)');
  assert.equal(out.title, 'ARK Northern Ireland Elections');
  assert.equal(out.kind, 'results-compilation');
});

test('a host given as the publisher is replaced; a named publisher and title are kept', () => {
  assert.equal(withCredit({ title: 'x', publisher: 'www.ark.ac.uk', host: 'ark.ac.uk' }, credits).publisher, 'ARK Northern Ireland Elections (Nicholas Whyte)');
  const kept = withCredit({ title: 'The 1998 Assembly election', publisher: 'Northern Ireland Social and Political Archive', host: 'ark.ac.uk', kind: 'web' }, credits);
  assert.equal(kept.publisher, 'Northern Ireland Social and Political Archive');
  assert.equal(kept.title, 'The 1998 Assembly election');
  assert.equal(kept.kind, 'web');
});

test('other hosts are untouched', () => {
  const src = { title: null, publisher: null, url: 'https://open.example/a', host: 'open.example' };
  assert.equal(withCredit(src, credits), src);
  assert.equal(creditOf({ url: 'not a url' }, credits), null);
});

test('the committed ledger credits ARK and ElectionsIreland.org', () => {
  const real = creditsFromLedger(JSON.parse(readFileSync('data/database/source-ledger.json', 'utf8')));
  assert.deepEqual(real.map((c) => c.id).sort(), ['ark-northern-ireland-elections', 'electionsireland-org']);
});
