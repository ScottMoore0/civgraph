// The LGOV/Wikipedia comparison scraper (scripts/ingest/wikipedia/scrape_and_compare_lgov_wikipedia.py)
// sorts party labels that come out of sets. Sorting them by casefold alone left labels that differ
// only in case (AP/Ap/ap) in set order, which follows PYTHONHASHSEED, so the comparison CSV changed
// run to run. Its sort key now breaks such ties case-sensitively (w38-rf-early, 3 Dec 2026). The
// script needs openpyxl to load, so this test runs only its two sort helpers, lifted out by the
// syntax tree, under several hash seeds.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const SCRIPT = path.resolve('scripts/ingest/wikipedia/scrape_and_compare_lgov_wikipedia.py');
const hasPython = spawnSync('python', ['--version']).status === 0;

const RUN = `
import ast, json, sys
src = open(sys.argv[1], encoding='utf-8').read()
keep = [n for n in ast.parse(src).body if isinstance(n, ast.FunctionDef) and n.name in ('label_sort_key', 'sorted_labels')]
ns = {}
exec(compile(ast.Module(body=keep, type_ignores=[]), 'helpers', 'exec'), ns)
labels = {'ap', 'AP', 'Ap', 'A.p', 'A.P', 'Alliance', 'INDP', 'Indp', 'Ulster unionist', 'Ulster Unionist', 'SDLP'}
print(json.dumps(ns['sorted_labels'](set(labels))))
`;

test('the comparison scraper sorts its labels the same way under any hash seed', { skip: !hasPython && 'python is not installed' }, () => {
  const outputs = ['0', '1', '2', '42', '12345'].map((seed) => {
    const r = spawnSync('python', ['-c', RUN, SCRIPT], { encoding: 'utf8', env: { ...process.env, PYTHONHASHSEED: seed } });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  });
  for (const out of outputs.slice(1)) assert.deepEqual(out, outputs[0]);
  assert.deepEqual(outputs[0], ['A.P', 'A.p', 'Alliance', 'AP', 'Ap', 'ap', 'INDP', 'Indp', 'SDLP', 'Ulster Unionist', 'Ulster unionist']);
});

test('the comparison scraper has no casefold-only sort left', () => {
  assert.doesNotMatch(readFileSync(SCRIPT, 'utf8'), /key=str\.casefold/);
});
