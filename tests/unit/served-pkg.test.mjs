/**
 * The served package modules at /pkg/ (packages/served.json; owner-approved 11 Nov 2026, Elections
 * arch audit P3): a served, unbundled page imports these instead of copying package code.
 *
 * Held here:
 *   - exactly these files are served under /pkg/, each at /pkg/<its path under packages/>;
 *   - each is pure browser code: no node: built-in, no npm package, no Node-only package
 *     (storage, loader, schema, intake, api, the build half of config), no JSON;
 *   - the set is closed: every relative import of a served module is served too;
 *   - dist/ (scripts/build/site.mjs) gets exactly these under pkg/, and nothing else of packages/;
 *   - the dev servers answer the same paths, and only those;
 *   - site/pkg/ holds one re-export per module a page imports, so Node and tsc resolve the page's
 *     import to the package (and nothing else);
 *   - _headers serves them as JavaScript, revalidated, not indexed.
 *
 *   node --test tests/unit/served-pkg.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { specifiers } from '../../scripts/check/boundaries.mjs';
import { SERVED_FROM, SERVED_PKG, isSiteFile, siteFiles, sourceOf } from '../../scripts/build/site.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// THE LIST. Adding a module here and in packages/served.json is a decision: say why in the
// commit, and check it against the rules below (pure, closed, nothing private).
const SERVED = [
  'pkg/config/src/config.js',
  'pkg/core/src/also-given.mjs', // other sources' figures as a table, on the Elections app's contest page (owner, 28 Dec 2026)
  'pkg/core/src/apportionment.mjs',
  'pkg/core/src/browse-groups.mjs', // the kinds of source, in Browse's search (owner, 23 Dec 2026)
  'pkg/core/src/bye-election.mjs', // the two spellings by body, in the Elections app and Browse (Phelim Birch, 21 Dec 2026)
  'pkg/core/src/census-returns.mjs', // the 1901 and 1911 census returns, shared by the Townlands page and the map app (w64-returns)
  'pkg/core/src/contest-outcomes.mjs',
  'pkg/core/src/csv.mjs', // the county tables of the Townlands page (owner, 23 Dec 2026)
  'pkg/core/src/date-format.mjs',
  'pkg/core/src/election-date-renames.mjs',
  'pkg/core/src/election-domain.mjs',
  'pkg/core/src/election-seat-sums.mjs',
  'pkg/core/src/election-slug-aliases.js', // retired council rounds' targets, read by the Elections app's routes (13 Dec 2026)
  'pkg/core/src/elections-app-routes.mjs',
  'pkg/core/src/format.js',
  'pkg/core/src/html.js',
  'pkg/core/src/life-dates.mjs',
  'pkg/core/src/link-health.mjs',
  'pkg/core/src/live-count-machines.mjs',
  'pkg/core/src/live-count.mjs',
  'pkg/core/src/official-check.mjs', // the 1974 council table, on the Elections app's contest page (owner, 24 Dec 2026)
  'pkg/core/src/party-browse-slugs.mjs', // a party registry id's Browse page, for the Elections app's party-strength tables (w59-seats, owner 18 Dec 2026)
  'pkg/core/src/party-events.mjs',
  'pkg/core/src/party-names.mjs', // party abbreviations with the full name, for the Elections app and the place lookup (w53-display-fixes, owner 13 Dec 2026)
  'pkg/core/src/party-totals.mjs', // which election keys are held as party totals only, for the Elections app (w62-1901-cork, owner 22 Dec 2026)
  'pkg/core/src/place-lookup.mjs', // the place lookup's matching and page, shared with the server (owner O-B, 29 Nov 2026)
  'pkg/core/src/poll-average.mjs',
  'pkg/core/src/portrait.mjs',
  'pkg/core/src/qub-formats.mjs',
  'pkg/core/src/raw-copy-parties.mjs', // the raw copy takes the shown party (owner, 26 Dec 2026)
  'pkg/core/src/register-addresses.mjs',
  'pkg/core/src/repeated-ballots.mjs',
  'pkg/core/src/returns-1659.mjs', // the returns of about 1659, shared by the Townlands page and the map app (w68-census-1659)
  'pkg/core/src/roi-local-years.mjs',
  'pkg/core/src/seat-projection.mjs',
  'pkg/core/src/seat-ties.mjs', // ties for most seats and their stripes, shared by the Elections app's map and the map app's (w53-display-fixes, owner 13 Dec 2026)
  'pkg/core/src/state-machine.mjs',
  'pkg/core/src/statistic-source-slug.mjs',
  'pkg/core/src/stv-model.mjs',
  'pkg/core/src/stv-stages.mjs',
  'pkg/core/src/turnout.mjs',
  'pkg/core/src/unopposed.mjs',
  'pkg/map/src/ni-local-groups.mjs', // the council rounds: the Elections app counts and finds them as the site does (w53-council-rounds)
  'pkg/map/src/renderer/basemap.mjs',
  'pkg/map/src/views/census-returns.mjs',
  'pkg/map/src/views/election-trend-chart.mjs',
  'pkg/map/src/views/returns-1659.mjs',
  'pkg/registries/src/browser/body-groups.mjs',
  'pkg/registries/src/browser/colour-palettes.mjs',
  'pkg/registries/src/browser/colours.data.mjs',
  'pkg/registries/src/browser/colours.mjs',
  'pkg/registries/src/browser/council-offices-facts.mjs', // a council's offices in Browse, on its control page (w64-yearbooks, owner 23 Dec 2026)
  'pkg/registries/src/browser/council-offices.data.mjs',
  'pkg/registries/src/browser/council-offices.mjs',
  'pkg/registries/src/browser/councils.data.mjs',
  'pkg/registries/src/browser/councils.mjs',
  'pkg/registries/src/browser/count-rules.mjs',
  'pkg/registries/src/browser/election-context-facts.mjs',
  'pkg/registries/src/browser/election-context.data.mjs',
  'pkg/registries/src/browser/election-context.mjs',
  'pkg/registries/src/browser/election-group-lists.mjs',
  'pkg/registries/src/browser/election-groups.data.mjs',
  'pkg/registries/src/browser/election-groups.mjs',
  'pkg/registries/src/browser/election-type-names.mjs',
  'pkg/registries/src/browser/election-types.data.mjs',
  'pkg/registries/src/browser/election-types.mjs',
  'pkg/registries/src/browser/jurisdiction-names.mjs',
  'pkg/registries/src/browser/jurisdictions.data.mjs',
  'pkg/registries/src/browser/jurisdictions.mjs',
  'pkg/registries/src/browser/parties.data.mjs',
  'pkg/registries/src/browser/parties.mjs',
  'pkg/registries/src/browser/party-palettes.data.mjs',
  'pkg/registries/src/browser/party-palettes.mjs',
  'pkg/registries/src/browser/party-strength-facts.mjs', // the checked states of the parties on the Elections app's body and council pages (w59-seats, owner 18 Dec 2026)
  'pkg/registries/src/browser/party-strength.data.mjs',
  'pkg/registries/src/browser/party-strength.mjs',
  'pkg/registries/src/browser/source-kind-labels.mjs',
  'pkg/registries/src/browser/source-kinds.data.mjs',
  'pkg/registries/src/browser/source-kinds.mjs',
  'pkg/registries/src/browser/statuses.data.mjs',
  'pkg/registries/src/browser/statuses.mjs',
  'pkg/ui/search-app/catalogue-search.js', // the library search apps' shared search language, so no app imports another (15 Dec 2026, w55-rf-t5)
  'pkg/ui/search-app/catalogue-views.js',
  'pkg/ui/search-app/controller.js',
  'pkg/ui/search-app/state-machines.js',
  'pkg/ui/search-app/templates.js',
  'pkg/ui/search-app/url-state.js',
  'pkg/ui/src/page-types.mjs',
  'pkg/ui/src/templates/components/index.js',
  'pkg/ui/src/templates/components/parts.js',
  'pkg/ui/src/templates/components/record.js',
  'pkg/ui/src/templates/proni/record-view.js',
];

// Packages that are never served: they run in Node or in Functions only, or hold private paths.
const NEVER = /^packages\/(storage|loader|schema|intake|api|maps-pipeline|types)\/|^packages\/config\/src\/node\.mjs$|\.json$/;

test('exactly the listed modules are served under /pkg/, each at its path under packages/', () => {
  assert.deepEqual(SERVED_PKG, SERVED);
  for (const served of SERVED) {
    assert.ok(!served.endsWith('/'), `${served}: /pkg/ entries are single files, never a directory`);
    const source = SERVED_FROM[served];
    assert.equal(source, `packages/${served.slice('pkg/'.length)}`, `${served} mirrors the package layout`);
    assert.ok(existsSync(path.join(ROOT, source)), `${source} exists`);
    assert.match(served, /\.m?js$/, `${served} is a JavaScript module`);
    assert.doesNotMatch(source, NEVER, `${source} must not be served`);
  }
});

test('every served module is pure browser code, and the set is closed under its imports', () => {
  for (const served of SERVED) {
    const source = SERVED_FROM[served];
    const text = readFileSync(path.join(ROOT, source), 'utf8');
    for (const spec of specifiers(text)) {
      assert.ok(spec.startsWith('.'), `${source} imports ${spec}: a served module may import only other served modules, by relative path`);
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(served), spec));
      assert.ok(SERVED.includes(target), `${source} imports ${spec} (/${target}), which is not served: add it to the list or drop the import`);
    }
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
    assert.ok(!/\bprocess\.env\b|\brequire\(|\bimport\.meta\.(url|dirname|filename)\b|\bBuffer\./.test(code), `${source} uses a Node-only API`);
  }
});

test('dist/ gets exactly these under pkg/, from the packages, and nothing else of packages/', () => {
  const { files } = siteFiles(ROOT);
  assert.deepEqual(files.filter((f) => f.startsWith('pkg/')), SERVED);
  assert.deepEqual(files.filter((f) => f.startsWith('packages/')), []);
  for (const served of SERVED) assert.equal(sourceOf(served), SERVED_FROM[served]);
  // Neighbours of a served module, and look-alike paths, are not served.
  for (const rel of ['pkg/core/src/layer-index.js', 'pkg/config/src/node.mjs', 'pkg/core/src/html.json', 'pkg/core/src/', 'pkg/core/', 'pkg/storage/src/sqlite.mjs', 'pkg/api/src/v1/v1.js']) {
    assert.equal(isSiteFile(rel), false, rel);
    assert.notEqual(sourceOf(rel), SERVED_FROM[rel.replace(/\.json$/, '.js')] || 'never', rel);
  }
});

test('the dev and test servers answer the same /pkg/ paths from the packages', () => {
  // tools/dev-site/server.mjs and scripts/dev/dev-server.mjs map paths with sourceOf() (above);
  // scripts/dev/test-server.py with its own reading of served.json: a file key matches exactly.
  const py = readFileSync(path.join(ROOT, 'scripts/dev/test-server.py'), 'utf8');
  assert.match(py, /startswith\('\/' \+ served\) if served\.endswith\('\/'\) else unquote\(bare\) == '\/' \+ served/);
  for (const file of ['tools/dev-site/server.mjs', 'scripts/dev/dev-server.mjs']) {
    assert.match(readFileSync(path.join(ROOT, file), 'utf8'), /sourceOf\(/, `${file} maps served paths through sourceOf`);
  }
});

test('site/pkg/ holds a re-export of each module a page imports, and nothing else', () => {
  const shims = [];
  const walk = (dir) => {
    for (const name of readdirSync(path.join(ROOT, dir))) {
      const rel = `${dir}/${name}`;
      if (statSync(path.join(ROOT, rel)).isDirectory()) walk(rel);
      else shims.push(rel);
    }
  };
  walk('site/pkg');
  assert.ok(shims.length > 0);
  for (const rel of shims) {
    const served = rel.slice('site/'.length);
    assert.ok(SERVED.includes(served), `${rel} re-exports a module that is not served`);
    const up = '../'.repeat(rel.split('/').length - 1);
    const text = readFileSync(path.join(ROOT, rel), 'utf8');
    const code = text.split('\n').filter((line) => line && !line.startsWith('//'));
    assert.deepEqual(code, [`export * from '${up}${SERVED_FROM[served]}';`], `${rel} is exactly one re-export of ${SERVED_FROM[served]}`);
    assert.doesNotMatch(readFileSync(path.join(ROOT, SERVED_FROM[served]), 'utf8'), /export default/, `${rel}: export * drops a default export`);
  }
});

test('_headers serves /pkg/ as JavaScript, revalidated and not indexed', () => {
  const headers = readFileSync(path.join(ROOT, sourceOf('_headers')), 'utf8');
  const block = headers.split(/\n(?=\S)/).find((b) => b.startsWith('/pkg/*\n'));
  assert.ok(block, 'a /pkg/* block');
  assert.match(block, /^ {2}Content-Type: text\/javascript; charset=utf-8$/m);
  assert.match(block, /^ {2}Cache-Control: no-cache, must-revalidate$/m);
  assert.match(block, /^ {2}X-Robots-Tag: noindex, nofollow$/m);
  const routes = JSON.parse(readFileSync(path.join(ROOT, sourceOf('_routes.json')), 'utf8')).include;
  assert.ok(!routes.some((r) => r.startsWith('/pkg')), '/pkg/ is static, never a Function');
});
