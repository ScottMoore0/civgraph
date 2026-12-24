// Irish speakers in the 1991 small-area tables: everyone who speaks Irish, whether or not they
// also read or write it, out of people aged 3 and over (scripts/ingest/census/build_1991_sas_dz_frame.py).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const SCRIPT = fileURLToPath(new URL('../../scripts/ingest/census/build_1991_sas_dz_frame.py', import.meta.url));

test('the 1991 Irish figure sums all three groups who speak it, over people aged 3 and over', (t) => {
  // COVARS is read from the source: importing the script needs geopandas.
  const code = `import ast, json, sys
tree = ast.parse(open(sys.argv[1], encoding='utf8').read())
print(json.dumps(next(ast.literal_eval(n.value) for n in tree.body if isinstance(n, ast.Assign) and n.targets[0].id == 'COVARS')))`;
  const res = spawnSync(process.env['CIVGRAPH_PYTHON'] || 'python', ['-c', code, SCRIPT], { encoding: 'utf8' });
  if (res.error) return t.skip(`no python (${res.error.message})`);
  assert.equal(res.status, 0, res.stderr);
  const [speakers, base] = JSON.parse(res.stdout).irish_speak_pct;
  // Northern Ireland's totals of table S67's cells, summed over the 566 wards of the Nomis file.
  /** @type {Record<string, number>} */
  const cells = {
    'S67:1': 769020, 'S67:2': 808693, 'S67:3': 21820, 'S67:4': 23850, 'S67:5': 2713, 'S67:6': 3088, 'S67:7': 668, 'S67:8': 651,
    'S67:9': 3174, 'S67:10': 3461, 'S67:11': 37453, 'S67:12': 41349, 'S67:13': 67583, 'S67:14': 74491, 'S67:15': 38845, 'S67:16': 36695,
  };
  const sum = (/** @type {string[]} */ ids) => ids.reduce((n, id) => n + (id.startsWith('-') ? -(cells[id.slice(1)] ?? NaN) : cells[id] ?? NaN), 0);
  assert.equal(sum(speakers), 131107);
  assert.equal(sum(base), 1502173);
  // The printed Irish Language Report, Table 1: 45,338 speak only, 6,593 also read, 79,012 also read and write, of 1,502,385.
  assert.ok(Math.abs((100 * sum(speakers)) / sum(base) - (100 * (45338 + 6593 + 79012)) / 1502385) < 0.05);
});
