/**
 * The browser UI's type checking (tsconfig.ui.json, `npm run check:types:ui`) only grows.
 *
 *   - every browser script under browse/, apps/ and assets/ui/ is checked, or named in
 *     UI_TYPES_PENDING below with the reason it is not yet;
 *   - the files checked today stay checked (the allowlist cannot shrink);
 *   - no checked file opts out with @ts-nocheck or @ts-ignore, and @ts-expect-error stays at
 *     its count (none), so an error is fixed or annotated rather than silenced.
 *
 *   node --test tests/unit/ui-types.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { BROWSE_MODULES } from '../../scripts/lib/browse-source.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CONFIG = JSON.parse(readFileSync(path.join(ROOT, 'config', 'tsconfig.ui.json'), 'utf8').replaceAll('"../', '"'));
const UI_DIRS = ['site/browse', 'site/apps', 'packages/ui/assets'];

// Browser scripts in UI_DIRS that tsconfig.ui.json does not check yet, with the reason.
export const UI_TYPES_PENDING = new Map([]);

// Checked since the slice that introduced the config; never removed.
const CHECKED_SINCE_TS_UI_1 = [
  'site/browse/browse.js',
  'site/apps/proni-search/app.js',
  'site/apps/lawmakers/words.js',
  'packages/ui/assets/gallery/gallery.js',
];
const EXPECT_ERROR_BUDGET = 0;

function walk(dir, out = []) {
  for (const name of readdirSync(path.join(ROOT, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(path.join(ROOT, rel)).isDirectory()) walk(rel, out);
    else if (/\.(m?js)$/.test(name)) out.push(rel);
  }
  return out;
}

/** Whether a repository path matches one of tsconfig's include patterns (`*` within one folder). */
function included(rel) {
  return CONFIG.include.some((pattern) => {
    const re = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`);
    return re.test(rel);
  });
}

const uiScripts = UI_DIRS.flatMap((dir) => walk(dir));

test('every browser script of the UI is type-checked or pending with a reason', () => {
  const missing = uiScripts.filter((rel) => !included(rel) && !UI_TYPES_PENDING.has(rel));
  assert.deepEqual(missing, [], 'add these to tsconfig.ui.json include (or UI_TYPES_PENDING, with a reason)');
  for (const [rel, reason] of UI_TYPES_PENDING) {
    assert.ok(uiScripts.includes(rel), `${rel} is pending but no longer exists`);
    assert.ok(String(reason).length > 10, `${rel} needs a reason`);
  }
});

test('the checked files stay checked', () => {
  for (const rel of CHECKED_SINCE_TS_UI_1) assert.ok(included(rel), `${rel} left tsconfig.ui.json include`);
  assert.equal(CONFIG.compilerOptions.checkJs, true);
  assert.equal(CONFIG.compilerOptions.noEmit, true);
});

test('no checked file silences the checker', () => {
  let expectError = 0;
  for (const rel of uiScripts.filter(included)) {
    const text = readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!/@ts-nocheck|@ts-ignore/.test(text), `${rel} uses @ts-nocheck or @ts-ignore`);
    expectError += (text.match(/@ts-expect-error/g) || []).length;
  }
  assert.ok(expectError <= EXPECT_ERROR_BUDGET, `@ts-expect-error count ${expectError} > ${EXPECT_ERROR_BUDGET}`);
});

// The strict-family flags tsconfig.ui.json met on 7 Nov 2026 (r2-ui) and 8 Nov (r3-ui:
// strictNullChecks; the noImplicitAny review: noImplicitAny), and the files that check under full
// `strict` (tsconfig.ui-strict.json until 4 Dec 2026, tsconfig.ui.json since): neither list may shrink.
const FLAGS_SINCE_R2_UI = ['strictFunctionTypes', 'strictBindCallApply', 'noImplicitThis', 'alwaysStrict',
  'useUnknownInCatchVariables', 'noImplicitReturns', 'noImplicitOverride', 'noUnusedLocals', 'noUnusedParameters',
  'strictNullChecks', 'noImplicitAny'];
const STRICT_SINCE_R2_UI = ['packages/ui/assets/state/machine.js', 'packages/ui/assets/state/theme.js', 'site/browse/state-machines.js',
  'site/apps/proni-search/state-machines.js', 'site/apps/lawmakers/state-machines.js', 'packages/ui/assets/gallery/gallery.js'];
// The apps that met noImplicitAny in the 8 Nov 2026 review (S5c) and so check under full strict.
const STRICT_SINCE_NIA_S5C = ['site/apps/proni-search/app.js', 'site/apps/lawmakers/words.js'];
// Browse joined on 12 Nov 2026 (stream rf8-types).
const STRICT_SINCE_RF8 = ['site/browse/browse.js'];
// The modules refactor R8c split out of browse.js (5 Dec 2026), and its JSDoc types module.
const STRICT_SINCE_R8C = [...BROWSE_MODULES, 'site/browse/browse-types.js'];

// Full strict on tsconfig.ui.json itself since 12 Nov 2026 (stream rf8-types).
const FLAGS_SINCE_RF8 = ['strict', 'strictPropertyInitialization', 'strictBuiltinIteratorReturn'];
// noUncheckedIndexedAccess since 19 Nov 2026 (stream w19-refactor-now).
const FLAGS_SINCE_W19 = ['noUncheckedIndexedAccess'];
// noPropertyAccessFromIndexSignature since 20 Nov 2026 (stream w20-refactor2).
const FLAGS_SINCE_W20 = ['noPropertyAccessFromIndexSignature'];

// config/tsconfig.ui-strict.json retired on 4 Dec 2026 (refactor R3): it was tsconfig.ui.json with `strict`
// (which tsconfig.ui.json has itself since 12 Nov 2026) over the same 127 files. Every file it named stays
// in tsconfig.ui.json, which keeps full strict and its own flags.
const RETIRED_UI_STRICT = [
  'site/browse/browse.js', 'packages/ui/assets/state/machine.js', 'packages/ui/assets/state/theme.js',
  'site/browse/state-machines.js', 'site/browse/record-model.js', 'site/browse/browse-api.js',
  'site/browse/list-view.js', 'site/browse/list-render.js', 'site/browse/map-licence.js',
  'site/apps/proni-search/state-machines.js', 'packages/ui/src/templates/proni/record-view.js',
  'packages/ui/search-app/catalogue-views.js', 'packages/ui/search-app/controller.js',
  'packages/ui/search-app/state-machines.js', 'packages/ui/search-app/templates.js',
  'packages/ui/search-app/url-state.js', 'site/apps/lawmakers/words-view.js', 'site/apps/lawmakers/words-url-state.js',
  'packages/ui/assets/gallery/gallery.js', 'site/apps/proni-search/app.js', 'site/apps/qub-catalogue/app.js',
  'site/apps/qub-catalogue/api.js', 'site/apps/qub-catalogue/config.js', 'site/apps/qub-catalogue/state-machines.js',
  'site/apps/qub-catalogue/url-state.js', 'site/apps/qub-catalogue/views.js',
  'site/apps/qub-catalogue/gallery-specimens.js', 'site/apps/library-search/app.js',
  'site/apps/library-search/api.js', 'site/apps/library-search/config.js',
  'site/apps/library-search/state-machines.js', 'site/apps/library-search/url-state.js',
  'site/apps/library-search/views.js', 'site/apps/library-search/gallery-specimens.js', 'site/apps/lawmakers/words.js',
  'site/apps/lawmakers/app.js', 'site/apps/lawmakers/api.js', 'site/apps/lawmakers/config.js',
  'site/apps/lawmakers/lib.js', 'site/apps/lawmakers/route.js', 'site/apps/lawmakers/state-machines.js',
  'site/apps/lawmakers/views.js', 'site/apps/elections/app.js', 'site/apps/elections/gallery-specimens.js',
  'site/apps/elections/config.js', 'site/apps/elections/embed/embed.js', 'site/apps/elections/lib/api.js',
  'site/apps/elections/lib/census-context.js', 'site/apps/elections/lib/charts.js',
  'site/apps/elections/lib/notional.js', 'site/apps/elections/lib/seat-change.js',
  'site/apps/elections/lib/transfers.js', 'site/apps/elections/lib/links-out.js',
  'site/apps/elections/lib/body-story.js', 'site/apps/elections/lib/records.js',
  'site/apps/elections/views/body-story.js', 'site/apps/elections/views/records.js',
  'site/apps/elections/views/seat-change.js', 'site/apps/elections/views/transfers.js',
  'site/apps/elections/lib/count.js', 'site/apps/elections/lib/duck.js', 'site/apps/elections/lib/embed.js',
  'site/apps/elections/lib/format.js', 'site/apps/elections/lib/lifecycle.js', 'site/apps/elections/lib/limits.js',
  'site/apps/elections/lib/maplibre.js', 'site/apps/elections/lib/other-systems.js',
  'site/apps/elections/lib/party.js', 'site/apps/elections/lib/pivot.js', 'site/apps/elections/lib/live.js',
  'site/apps/elections/lib/polls.js', 'site/apps/elections/lib/project.js', 'site/apps/elections/lib/route.js',
  'site/apps/elections/lib/scales.js', 'site/apps/elections/lib/chart-data.js', 'site/apps/elections/lib/checked.js',
  'site/apps/elections/lib/methods.js', 'site/apps/elections/state-machines.js',
  'site/apps/elections/views/area-context.js', 'site/apps/elections/views/compare.js',
  'site/apps/elections/views/contest.js', 'site/apps/elections/views/election.js',
  'site/apps/elections/views/embed-offer.js', 'site/apps/elections/views/home.js',
  'site/apps/elections/views/map.js', 'site/apps/elections/views/notional.js',
  'site/apps/elections/views/other-systems.js', 'site/apps/elections/views/pivot.js',
  'site/apps/elections/views/live.js', 'site/apps/elections/views/polls.js', 'site/apps/elections/views/swing.js',
  'site/apps/elections/views/methods.js', 'site/apps/elections/views/data.js', 'site/apps/elections/views/lookup.js',
  'site/apps/elections/lib/map-modes.js', 'site/apps/elections/lib/map-state.js',
  'site/apps/elections/lib/most-seats.js', 'site/apps/elections/lib/bodies-text.js',
  'site/apps/elections/lib/body-list.js', 'site/apps/elections/lib/byelections.js',
  'site/apps/elections/lib/control.js', 'site/apps/elections/lib/csv.js', 'site/apps/elections/lib/tables.js',
  'site/apps/elections/views/byelections.js', 'site/apps/elections/views/control.js',
  'site/apps/elections/lib/area.js', 'site/apps/elections/lib/career.js', 'site/apps/elections/lib/party-links.js',
  'site/apps/elections/lib/place-urls.js', 'site/apps/elections/lib/places-text.js',
  'site/apps/elections/lib/search.js', 'site/apps/elections/lib/trend.js', 'site/apps/elections/lib/verdict.js',
  'site/apps/elections/views/area.js', 'site/apps/elections/views/contest-nav.js',
  'site/apps/elections/views/person.js', 'site/apps/elections/views/search-box.js', 'site/assets/i18n/i18n.js',
  'site/apps/elections/lib/stv.js', 'site/apps/elections/lib/sankey.js', 'site/apps/elections/views/stv-contest.js',
  'site/apps/elections/views/stv-election.js', 'site/apps/elections/lib/a11y.js',
  'site/apps/elections/lib/referendum.js', 'site/apps/elections/lib/source-words.js',
  'site/apps/elections/lib/winner.js', 'site/apps/elections/views/referendum.js'
];

test('the strictness the UI has reached stays', () => {
  for (const flag of [...FLAGS_SINCE_R2_UI, ...FLAGS_SINCE_RF8, ...FLAGS_SINCE_W19, ...FLAGS_SINCE_W20]) assert.equal(CONFIG.compilerOptions[flag], true, `tsconfig.ui.json ${flag} was turned off`);
  assert.equal(CONFIG.extends, undefined, 'tsconfig.ui.json must not inherit its flags');
  assert.equal(existsSync(path.join(ROOT, 'config', 'tsconfig.ui-strict.json')), false, 'config/tsconfig.ui-strict.json is retired: tsconfig.ui.json is strict');
  for (const rel of [...STRICT_SINCE_R2_UI, ...STRICT_SINCE_NIA_S5C, ...STRICT_SINCE_RF8, ...STRICT_SINCE_R8C, ...RETIRED_UI_STRICT]) {
    assert.ok(included(rel), `${rel} left tsconfig.ui.json include (it checks under strict)`);
    assert.ok(!/@ts-nocheck|@ts-ignore|@ts-expect-error/.test(readFileSync(path.join(ROOT, rel), 'utf8')), `${rel} silences the checker`);
  }
  const scripts = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts;
  assert.equal(scripts['check:types:ui'], 'node scripts/lib/typecheck.mjs config/tsconfig.ui.json && node scripts/lib/typecheck.mjs config/tsconfig.service-workers.json');
});

// Stream w55-rf-t2a (15 Dec 2026): the site's own classic scripts joined tsconfig.ui.json (the Home
// and About pages' scripts, the shared header's script, and the served-path shims under site/pkg/
// and site/assets/ui/), and the root service worker joined tsconfig.service-workers.json, which has
// the WebWorker library instead of the DOM's. Not checked, each for its reason: the vendored files
// (the minified GSAP builds and web-vitals) and the retired apps' kill switch (the
// test2 app's sw.js), whose bytes retired-service-worker.test.mjs pins.
const CLASSIC_SCRIPT_DIRS = ['site/assets/pages/js', 'site/assets/site'];
const SERVICE_WORKERS = JSON.parse(readFileSync(path.join(ROOT, 'config', 'tsconfig.service-workers.json'), 'utf8').replaceAll('"../', '"'));

test('the site classic scripts and the served-path shims are checked', () => {
  const classic = CLASSIC_SCRIPT_DIRS.flatMap((dir) => walk(dir)).filter((rel) => !rel.endsWith('.min.js'));
  assert.ok(classic.length >= 7, `${classic.length} classic scripts found`);
  assert.deepEqual(classic.filter((rel) => !included(rel)), [], 'a site classic script is not in tsconfig.ui.json include');
  for (const pattern of ['site/pkg/**/*.js', 'site/pkg/**/*.mjs', 'site/assets/ui/state/machine.js']) assert.ok(CONFIG.include.includes(pattern), pattern);
  for (const rel of classic) assert.ok(!/@ts-nocheck|@ts-ignore|@ts-expect-error/.test(readFileSync(path.join(ROOT, rel), 'utf8')), `${rel} silences the checker`);
});

test('the root service worker is checked under the UI options, with the WebWorker library', () => {
  assert.ok(SERVICE_WORKERS.include.includes('site/sw.source.js'), 'site/sw.source.js left tsconfig.service-workers.json');
  assert.equal(SERVICE_WORKERS.extends, undefined, 'tsconfig.service-workers.json must not inherit its flags');
  assert.deepEqual(SERVICE_WORKERS.compilerOptions.lib, ['es2023', 'webworker']);
  for (const [flag, value] of Object.entries(CONFIG.compilerOptions)) {
    if (['lib', 'rootDirs', 'paths', 'tsBuildInfoFile'].includes(flag)) continue;
    assert.deepEqual(SERVICE_WORKERS.compilerOptions[flag], value, `tsconfig.service-workers.json ${flag} differs from tsconfig.ui.json`);
  }
  assert.ok(!/@ts-nocheck|@ts-ignore|@ts-expect-error/.test(readFileSync(path.join(ROOT, 'site/sw.source.js'), 'utf8')), 'site/sw.source.js silences the checker');
});
