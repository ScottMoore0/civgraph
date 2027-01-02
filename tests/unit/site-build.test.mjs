// scripts/build/site.mjs: dist/, the Pages output, holds the site's files and nothing else
// (data phase 4). Every local file a page, the service worker or llms.txt names must be in it
// or be answered by a Function; repository files, tooling and the record trees must not be.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_FILES, isSiteFile, siteFiles, sourceOf } from '../../scripts/build/site.mjs';
import { BUILD_STEPS } from '../../scripts/build/run-build.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// Served paths; sourceOf() gives the repository file (site/ since 8 Nov 2026).
const read = (rel) => readFileSync(path.join(ROOT, sourceOf(rel)), 'utf8');
const routes = JSON.parse(read('_routes.json')).include;
const byFunction = (p) => routes.some((r) => (r.endsWith('/*') ? p.startsWith(r.slice(0, -1)) : p === r));

test('the allow-list publishes the site and leaves out the repository', () => {
  for (const rel of ['index.html', '404.html', '_routes.json', '_headers', '_redirects', 'sw.js', 'robots.txt',
    'sitemap.xml', 'sitemaps/pages.xml', 'llms.txt', 'agent/guide.md', 'app/build/app.bundle.js', 'build/main.css',
    'app/src/overlay-worker.js', 'assets/ui/tokens.css', 'assets/thumbnails/manifest.json', 'browse/browse.js',
    'render/sw.js', 'render/metadata/feature-indexes/x.json', 'render/metadata/ni-local/1973.json',
    'data/database/spatial-index.json', 'data/timeline-changes/x.json', 'data/census/explorer-bundle-2026-12-26-2.json', 'test2/sw.js']) {
    assert.equal(isSiteFile(rel), true, rel);
  }
  for (const rel of ['package.json', 'package-lock.json', 'wrangler.toml', 'README.md', 'CLAUDE.md', '.gitignore',
    'packages/api/src/handlers/_records.js', 'tools/dev-site/server.mjs', 'packages/schema/migrations/0001_records.sql', 'scripts/build/site.mjs',
    'tests/unit/site-build.test.mjs', 'docs/x.md', 'partials/browse-shell.html', 'tmp/records/x.json',
    'data/browse/index.json', 'data/graph/manifest.json', 'data/elections/persons/x.json',
    'data/elections-source/data/elections/x.json', 'data/database/maps.json', 'data/database/r2-publication-allowlist.json',
    'data/census/other.csv', 'render/metadata/elections-test2/x.json', 'render/metadata/layer-details-test2/x.json',
    'render/tiles/generated/x.pbf', 'agent/maps-index.json', 'node_modules/x/index.js', 'dist/index.html',
    'data/registries/councils.json', 'data/registries/statuses.json', 'packages/storage/package.json',
    'packages/storage/src/store.js', 'node_modules/@civgraph/storage/package.json']) {
    assert.equal(isSiteFile(rel), false, rel);
  }
});

test('the tracked site fits the 18,500-file guardrail and has no file over 25 MiB', () => {
  const { files, oversized } = siteFiles(ROOT);
  assert.ok(files.length > 1000 && files.length <= MAX_FILES, `${files.length} files`);
  assert.deepEqual(oversized, []);
  assert.ok(files.includes('index.html') && files.includes('_routes.json'));
});

test('every local file the pages, the service worker and llms.txt name is published or a Function route', () => {
  const pages = ['index.html', '404.html', 'offline.html', 'maps/index.html', 'browse/index.html', 'catalogue/index.html',
    'records/index.html', 'apps/proni-search/index.html'].filter((f) => existsSync(path.join(ROOT, sourceOf(f))));
  const refs = new Set();
  for (const page of pages) {
    for (const m of read(page).matchAll(/(?:src|href)="(\/[^"?#]+\.[a-z0-9]+)(?:[?#][^"]*)?"/gi)) refs.add(m[1]);
  }
  for (const m of read('sw.source.js').matchAll(/'(\/[^'?#]*\.(?:html|js|css|json))'/g)) refs.add(m[1]);
  for (const m of read('llms.txt').matchAll(/https:\/\/civgraph\.net(\/[^\s)"'>]+\.[a-z0-9]+)/gi)) refs.add(m[1]);
  assert.ok(refs.size > 20, `${refs.size} references`);
  const missing = [...refs].filter((url) => !byFunction(url) && !isSiteFile(decodeURIComponent(url.slice(1))));
  assert.deepEqual(missing, []);
});

// Site QA 12 Nov 2026: the agent index named its census tables on civgraph.net, which answers
// 404 for them; they are on the data host, as the map app reads them.
test('the agent index links its tables and geometries on the data host', () => {
  const index = JSON.parse(readFileSync(path.join(ROOT, 'site', 'agent', 'maps-index.json'), 'utf8'));
  const offHost = [
    ...index.dataOverlays.map((o) => o.csv),
    ...index.maps.map((m) => m.geometry?.url),
  ].filter((url) => url && !url.startsWith('https://data.civgraph.net/'));
  assert.deepEqual(offHost, []);
});

test('the built, uncommitted files are in dist/: the worker, the template pages, the language files', () => {
  const { files } = siteFiles(ROOT);
  for (const f of ['sw.js', 'maps/index.html', 'maps/classic/index.html', 'apps/elections/index.html', 'assets/i18n/en.json',
    'assets/i18n/ga.json', 'assets/i18n/names.ga.json', 'data/i18n/review/strings-ga.tsv', 'data/i18n/review/coverage.json']) {
    assert.ok(files.includes(f), `${f} is missing from dist/`);
  }
  assert.ok(!files.some((f) => f.endsWith('.template.html') || f === 'sw.source.js'), 'a template or the worker source would be published');
});

test('the parallel build DAG (run-build.mjs) has valid scripts, known dependencies and no cycles', () => {
  const byId = new Map();
  for (const step of BUILD_STEPS) {
    assert.ok(!byId.has(step.id), `duplicate step id: ${step.id}`);
    byId.set(step.id, step);
    assert.ok(existsSync(path.join(ROOT, step.script)), `missing build script: ${step.script}`);
  }
  const visiting = new Set();
  const visited = new Set();
  const visit = (id) => {
    if (visited.has(id)) return;
    assert.ok(!visiting.has(id), `cycle in BUILD_STEPS at ${id}`);
    visiting.add(id);
    const step = byId.get(id);
    assert.ok(step, `unknown dependency: ${id}`);
    for (const dep of step.after || []) visit(dep);
    visiting.delete(id);
    visited.add(id);
  };
  for (const step of BUILD_STEPS) visit(step.id);
  assert.equal(visited.size, BUILD_STEPS.length);
});
