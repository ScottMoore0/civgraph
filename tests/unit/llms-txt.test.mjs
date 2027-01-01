/**
 * Guardrail: site/llms.txt must stay in sync with site/agent/maps-index.json (exact counts of
 * catalogued maps, fetchable geometries, single-file .fgb layers, and statistical overlays),
 * document Civgraph's multi-page sections/apps accurately, and name only live routes.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { REPO_ROOT } from '@civgraph/config/node';
import { LIVE_SITE_ROUTES, llmsTxtCountsFromIndex, syncLlmsTxt } from '../../scripts/lib/llms-txt.mjs';

const read = (/** @type {string} */ rel) => readFileSync(path.join(REPO_ROOT, rel), 'utf8');

test('site/llms.txt counts match site/agent/maps-index.json exactly', () => {
  const llms = read('site/llms.txt');
  const index = JSON.parse(read('site/agent/maps-index.json'));
  const expected = syncLlmsTxt(llms, llmsTxtCountsFromIndex(index));
  assert.equal(
    llms,
    expected,
    'site/llms.txt counts have drifted from site/agent/maps-index.json — run `node scripts/build/agent-index.mjs`',
  );
});

test('site/llms.txt frames Civgraph as a multi-page platform and documents all live public routes', () => {
  const llms = read('site/llms.txt');
  assert.doesNotMatch(llms, /The website is a MapLibre GL \(WebGL\) single-page app/i);
  for (const route of LIVE_SITE_ROUTES) {
    assert.ok(
      llms.includes(`https://civgraph.net${route}`) || llms.includes(`\`${route}\``),
      `site/llms.txt is missing live route ${route}`,
    );
  }
  assert.match(llms, /Open Government Licence v3\.0/);
  assert.match(llms, /CC BY 4\.0/);
  assert.match(llms, /CC BY-SA 4\.0/);
});

test('every live route promised by LIVE_SITE_ROUTES exists in site/ or functions/', () => {
  const checks = /** @type {Record<string, string[]>} */ ({
    '/maps/': ['site/maps/index.html', 'site/maps/index.template.html'],
    '/browse/': ['site/browse/index.html'],
    '/catalogue/': ['site/catalogue/index.html'],
    '/records/': ['site/records/index.html'],
    '/apps/': ['site/apps/index.html'],
    '/elections/': ['functions/elections.js', 'site/apps/elections/index.html'],
    '/lawmakers/': ['site/apps/lawmakers/index.html'],
    '/proni': ['functions/proni.js', 'site/apps/proni-search/index.html'],
    '/qub': ['functions/qub.js', 'site/apps/qub-catalogue/index.html'],
    '/pages/downloads': ['site/pages/downloads.html'],
    '/pages/api': ['site/pages/api.html'],
    '/pages/census-explorer': ['site/pages/census-explorer.html'],
    '/pages/townlands': ['site/pages/townlands.html'],
    '/pages/about': ['site/pages/about.html'],
    '/pages/status': ['site/pages/status.html'],
  });
  for (const route of LIVE_SITE_ROUTES) {
    const candidates = checks[route];
    assert.ok(candidates?.length, `no backing file check configured for ${route}`);
    assert.ok(
      candidates.some((rel) => existsSync(path.join(REPO_ROOT, rel))),
      `route ${route} has no backing file among: ${candidates.join(', ')}`,
    );
  }
});
