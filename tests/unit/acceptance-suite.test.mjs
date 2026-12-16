// The refactor's acceptance suite (scripts/check/acceptance.mjs over config/acceptance.json,
// rf-final): the file is well formed, a gap's measure is a ratchet both ways, and the shim and
// option readers say what they should, and the ratchets of 15 Dec 2026 (w55-rf-t1) read what
// they should. The suite itself runs with npm run test:acceptance; its measures run in npm run check.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ASSERTS, MEASURES, apiAddressCount, apiClientProblems, apiAddressesOutsideClients, codeFiles, crossAppImports, effectiveOptions, isShim, judgeGap, rawTokenUses, shapeProblems } from '../../scripts/check/acceptance.mjs';

const FILE = JSON.parse(readFileSync(new URL('../../config/acceptance.json', import.meta.url), 'utf8'));

test('config/acceptance.json: every criterion is well formed, with existing evidence and known measures', () => {
  assert.deepEqual(shapeProblems(FILE), []);
  const ids = FILE.criteria.map((c) => c.id);
  for (const id of ['A1', 'A2', 'A3', 'A4', 'A5']) assert.ok(ids.includes(id), `the owner's acceptance test ${id} is listed`);
});

test('a gap passes only at its recorded value: growth is a regression, shrinkage must be written down', () => {
  assert.equal(judgeGap({ measure: 'm', value: 3 }, 3).ok, true);
  assert.match(judgeGap({ measure: 'm', value: 3 }, 4).detail, /regression/);
  assert.match(judgeGap({ measure: 'm', value: 3 }, 2).detail, /record 2/);
  assert.match(judgeGap({ measure: 'm', value: 1 }, 0).detail, /mark the criterion met/);
  assert.match(shapeProblems({ criteria: [{ id: 'X', title: 'x', status: 'met', evidence: {}, gaps: [{ measure: 'old-path-shims', value: 1 }] }] })[0] ?? '', /met, but lists gaps/);
  assert.match(shapeProblems({ criteria: [{ id: 'X', title: 'x', status: 'open', evidence: {} }] })[0] ?? '', /lists no gap/);
});

test('a shim is nothing but re-exports, and a Pages route is not one', () => {
  assert.equal(isShim("// Moved.\nexport * from '../views/legend-view.mjs';\n"), true);
  assert.equal(isShim("export { a, b } from '@civgraph/core/html.js';\nexport * from './x.js';\n"), true);
  assert.equal(isShim("export { onRequestGet } from '@civgraph/api/handlers/persons/index.js';\n"), false);
  assert.equal(isShim("import x from './x.js';\nexport default x;\n"), false);
});

test('the measures and assertions answer on this tree', async () => {
  assert.equal(typeof (await MEASURES['old-path-shims']('')), 'number');
  const child = effectiveOptions('tests/fixtures/tsconfig-extends-child.json');
  assert.equal(child['strict'], true, 'extends is followed');
  assert.equal(child['noUnusedLocals'], false, 'the child overrides');
  assert.equal(ASSERTS.file('config/acceptance.json').ok, true);
  assert.equal(ASSERTS.file('config/no-such-file.json').ok, false);
  assert.equal(ASSERTS['measure-zero']('python-literal-council-lists').ok, true);
  assert.equal(ASSERTS['measure-zero']('ingest-parity-blocked').ok, true);
  assert.match(ASSERTS['measure-zero']('no-such-measure').detail, /no measure/);
  // A measure that answers later (it loads the language scan, ESLint or TypeScript) is waited for.
  assert.deepEqual(await ASSERTS['measure-zero']('i18n-code-built-parts'), { ok: true, detail: 'i18n-code-built-parts = 0' });
  MEASURES['test-later'] = async () => 2;
  assert.deepEqual(await ASSERTS['measure-zero']('test-later'), { ok: false, detail: 'test-later = 2' });
  delete MEASURES['test-later'];
});

// The ratchets of 15 Dec 2026 (w55-rf-t1): residue under met criteria, judged as gaps are.
test('a ratchet names a known measure and a recorded count; the lists it reads give a reason for each existing path', () => {
  const ratchet = (measure, value) => ({ criteria: [{ id: 'X', title: 'x', status: 'met', evidence: {}, ratchets: [{ measure, value }] }] });
  assert.deepEqual(shapeProblems(ratchet('cross-app-imports', 2)), [], 'a met criterion may list ratchets');
  assert.match(shapeProblems(ratchet('no-such-measure', 1))[0] ?? '', /unknown measure/);
  assert.match(shapeProblems(ratchet('cross-app-imports', -1))[0] ?? '', /no recorded count/);
  assert.match(shapeProblems({ apiAddresses: { clients: { 'site/no-such-file.js': 'x' }, notReads: {} }, criteria: [] })[0] ?? '', /no such path/);
  assert.match(shapeProblems({ codeFilesExclude: { 'src/libs/': '' }, criteria: [] })[0] ?? '', /no reason/);
  // A measure is recorded as a ratchet, or is at zero and held there by an assertion.
  const listed = FILE.criteria.flatMap((c) => [...(c.ratchets ?? []).map((r) => r.measure), ...(c.evidence.asserts ?? []).filter((a) => a.startsWith('measure-zero:')).map((a) => a.slice('measure-zero:'.length))].map((m) => m.split(':')[0]));
  for (const m of ['code-files-outside-type-projects', 'raw-token-uses-outside-tokens', 'cross-app-imports', 'i18n-code-built-parts', 'lint-warnings']) {
    assert.ok(listed.includes(m), `${m} is recorded as a ratchet or held at zero`);
  }
  // Zero since 16 Dec 2026 (w56-refactor, T3b), so assertions now, not ratchets.
  const p5 = FILE.criteria.find((c) => c.id === 'P5').evidence.asserts;
  assert.ok(p5.includes('measure-zero:api-addresses-outside-clients:packages/map/,packages/ui/,site/'), 'P5 holds API addresses outside the clients at 0');
  assert.ok(p5.includes('one-api-client-per-app'), 'P5 holds one API client per app');
  // Zero since T7 (16 Dec 2026): every sentence the code built from pieces is whole, or one pattern.
  assert.ok(FILE.criteria.some((c) => c.id === 'A5' && c.evidence.asserts.includes('measure-zero:i18n-code-built-parts')), 'A5 holds sentence parts built in code at 0');
  assert.ok(FILE.criteria.some((c) => c.id === 'P9' && c.evidence.asserts.includes('measure-zero:c6-all-unexcused')), 'P9 holds C6 over every line at 0');
});

test('an API address is a string or template that opens with /_api or /api/v1, never a comment or a template continuation', () => {
  assert.equal(apiAddressCount("fetch('/_api/persons?x=1'); const u = \"/api/v1/\"; const t = `/_api/graph?q=${q}`;"), 3);
  assert.equal(apiAddressCount('const t = `/_api${x}`; const v = `/api/v1`;'), 2);
  assert.equal(apiAddressCount("// fetch('/_api/persons')\n/* '/_api/x' */ const a = `${base}/_api/x`; const b = '/_apis'; const c = '/api/v2/x';"), 0);
  assert.equal(apiAddressCount("const glob = '**/*'; const u = '/_api/catalogue'; const z = '*/';"), 1, 'a glob in a string opens no comment');
});

test('the code-file list leaves out tests, docs, data and the vendored bundles; the measures that read the tree answer', () => {
  const files = codeFiles();
  assert.ok(files.length > 1000);
  assert.ok(files.every((f) => !/^(tests|docs|data)\//.test(f) && !f.startsWith('src/libs/') && !f.startsWith('src/sql.js-httpvfs/')));
  assert.ok(files.includes('scripts/check/acceptance.mjs'));
  assert.equal(typeof rawTokenUses(), 'number');
  assert.equal(typeof crossAppImports(), 'number');
  assert.equal(apiAddressesOutsideClients('site/apps/elections/lib/api.js'), 0, 'a listed client module is not counted');
  assert.equal(apiAddressesOutsideClients('site/,!site/'), 0, 'a scope left out entirely counts nothing');
  assert.equal(ASSERTS['measure-zero']('c6-all-unexcused').ok, true, 'C6 over every line: no unexcused finding');
});

test('one API client per app: a second module that asks the API, a missing client and a shared endpoint table are each named', () => {
  const lists = FILE.apiAddresses;
  assert.deepEqual(apiClientProblems(FILE), []);
  const without = (key, name) => ({ ...FILE, apiAddresses: { ...lists, [key]: Object.fromEntries(Object.entries(lists[key]).filter(([k]) => k !== name)) } });
  assert.match(apiClientProblems(without('clients', 'site/apps/proni-search/')).join('; '), /proni-search\/api\.js asks the API, and its app has no client/);
  assert.match(apiClientProblems(without('endpointTables', 'site/apps/lawmakers/config.js')).join('; '), /lawmakers\/config\.js asks the API beside its app's client/);
  const moved = { ...FILE, apiAddresses: { ...lists, clients: { ...lists.clients, 'site/browse/': 'site/apps/proni-search/api.js' } } };
  assert.match(apiClientProblems(moved).join('; '), /is not in site\/browse\//);
  const table = { ...FILE, apiAddresses: { ...lists, endpointTables: { ...lists.endpointTables, 'site/apps/lawmakers/config.js': 'site/browse/browse-api.js' } } };
  assert.match(apiClientProblems(table).join('; '), /is not its app's client/);
});
