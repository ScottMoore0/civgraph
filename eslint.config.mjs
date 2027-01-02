import globals from 'globals';
import { plugin as boundaries } from './scripts/check/eslint-boundaries.mjs';

// Deliberately minimal. This gate exists to catch typos and dead bindings —
// the two classes of bug a bundler will happily ship. Rules are warnings in the editor;
// `npm run lint:strict` (in `npm run check` since 16 Dec 2026, when the last 40 went) fails on any.
//
// SCOPE, WIDENED 2026-08-16.
//
// This used to cover only the first two globs listed below, leaving three live
// hand-written trees with no rules at all — 43,947 lines including src/ui-controller.js,
// at 11,620 lines the largest hand-written file in the repository. src/ was
// excluded on the belief that it was the dead Leaflet stack. It is neither dead
// nor Leaflet: zero Leaflet references, and called throughout packages/map/app/app.js.
// See docs/review/CODE-REVIEW.md, findings 2 and 3.
//
// Widening surfaced 41 warnings and ZERO errors, which is the number that
// mattered: no undefined bindings and no typos were hiding in any of it. All of
// them are unused variables.
//
// functions/ came back completely clean, so it gets a HARDER setting than the
// rest — see `lint:functions-strict` in package.json. It is the highest-risk
// code here (auth, D1, R2, every API route) and it is the one tree that can be
// held at zero today without first paying down a backlog. A ratchet that is
// available and not taken is just a baseline with no expiry, which is a
// criticism this project has already made of itself.
//
// Build output and the genuinely dead trees are excluded on purpose below.
export default [
  {
    ignores: [
      '**/node_modules/**',
      '.claude/**',
      '.github/**',
      'boundary-gazette/**',
      'build/**',
      'site/app/build/**',
      'site/app/js/**',                    // the build's copy of packages/map/src/jquery-shim.js
      'site/assets/css/**',
      'site/assets/fonts/**',
      'site/assets/images/**',
      'site/assets/thumbnails/**',
      'dist/**',                           // the assembled site (scripts/build/site.mjs)
      'archive/**',                        // left the repository (docs/ARCHIVE.md); ignored so a
                                           // temporarily restored copy is never linted.
      // Non-JS data and tile trees (30,000+ JSON/CSV/image files): skipping traversal avoids
      // seconds of directory walking while preserving exact JS/MJS/CJS lint coverage
      // (data/review-inputs/** and render/sw.js stay un-ignored).
      'data/catalogue/**',
      'data/catalogues/**',
      'data/census/**',
      'data/database/**',
      'data/elections/**',
      'data/elections-source/**',
      'data/facts/**',
      'data/i18n/**',
      'data/intake/**',
      'data/offices/**',
      'data/palettes/**',
      'data/polling/**',
      'data/portraits/**',
      'data/posts/**',
      'data/proni/**',
      'data/provider-mirror-audit/**',
      'data/registries/**',
      'data/schemas/**',
      'data/status/**',
      'data/surveys/**',
      'data/tables/**',
      'data/texts/**',
      'data/timeline-changes/**',
      'render/metadata/**',
      'render/pmtiles/**',
      'render/source-cache/**',
      'render/tiles/**',
      'synth-osm/**',
      'tmp/**',
      'test-results/**',
      // Vendored third-party bundles. Minified, not ours to fix, and linting
      // them produces thousands of warnings that bury the ones that matter.
      'src/libs/**',
      'src/sql.js-httpvfs/**',
    ],
  },
  {
    files: [
      'packages/map/app/**/*.js',
      'src/**/*.js',
      'site/browse/**/*.js',
      'functions/**/*.js',
      'packages/**/*.js',
    ],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.worker,
      },
    },
    linterOptions: {
      reportUnusedDisableDirectives: 'warn',
    },
    rules: {
      // `args: 'none'` — unused params are common and harmless in callback-heavy
      // map/event code; unused *variables* are the real signal.
      'no-unused-vars': ['warn', { args: 'none', varsIgnorePattern: '^_' }],
      'no-undef': 'warn',
    },
  },
  // The map app's page globals, each declared with its type and reason in packages/map/src/globals.d.ts
  // (and __VIEWER_ASSET_VERSIONS__, which app-bundle.mjs defines, in election/election-manager.d.ts):
  // the main map's controller, and the libraries a page may load as classic scripts.
  {
    files: ['packages/map/src/**/*.js'],
    languageOptions: {
      globals: { mapController: 'readonly', Fuse: 'readonly', L: 'readonly', flatgeobuf: 'readonly', __VIEWER_ASSET_VERSIONS__: 'readonly', __MAPLIBRE_WORKER_URL__: 'readonly' },
    },
  },
  // The STV viewer's classic scripts (packages/map/stv-viewer/, served at
  // /app/election-viewer-package/js/; w41-r7-stv made them one owned unit, w42-cleanup lints them).
  // They load as classic scripts in sloppy mode (stages2.js relies on it), so they parse as
  // scripts. Their globals: `$` is the map app's jQuery shim (packages/map/src/jquery-shim.js, served at /app/js/,
  // loaded before them); `module` is read only behind the `typeof module === 'object'` export
  // guard of the two UMD wrappers. Their top-level declarations are the page globals the other
  // scripts and the map app call (animateStages, ...), so only local variables are checked.
  {
    files: ['packages/map/stv-viewer/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { $: 'readonly', module: 'readonly' },
    },
    rules: {
      'no-unused-vars': ['warn', { args: 'none', vars: 'local', varsIgnorePattern: '^_' }],
    },
  },
  // The Elections app (site/apps/elections/, 11 Nov 2026 arch audit P0) and the /pkg/ shims it
  // imports through (site/pkg/). Clean when it joined, so it is held at zero: these are ERRORS.
  // Its own rules: a served page cannot import packages/ by a relative path (it is not served;
  // the allowlisted modules are at /pkg/, packages/served.json); navigation goes through the
  // app's router (ctx.navigate), never a page load; and a view's listeners are removed when the
  // view is left (addEventListener with { signal: ctx.signal }, site/apps/elections/lib/lifecycle.js).
  {
    files: ['site/apps/elections/**/*.js', 'site/pkg/**/*.js', 'site/pkg/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser },
    },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'no-unused-vars': ['error', { args: 'none', varsIgnorePattern: '^_' }],
      'no-undef': 'error',
    },
  },
  {
    files: ['site/apps/elections/**/*.js'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ group: ['**/packages/**'], message: 'A served page cannot reach packages/: import the served copy under /pkg/ (site/pkg/, packages/served.json).' }] }],
      'no-restricted-properties': ['error',
        { object: 'location', property: 'assign', message: 'Navigate through the app router (ctx.navigate), not a page load.' },
        { object: 'location', property: 'replace', message: 'Navigate through the app router (ctx.navigate), not a page load.' },
        { object: 'window', property: 'location', message: 'Read location directly; navigate through ctx.navigate.' },
      ],
    },
  },
  {
    files: ['site/apps/elections/views/**/*.js'],
    rules: {
      'no-restricted-syntax': ['error', {
        selector: "CallExpression[callee.property.name='addEventListener'][arguments.length<3]",
        message: "A view's listener must end with the view: pass { signal: ctx.signal } (site/apps/elections/lib/lifecycle.js).",
      }],
    },
  },
  // The package import rules in the editor (20 Nov 2026, stream w20-refactor2): civgraph/boundaries
  // gives check:boundaries' verdict on each import as it is written, read from config/boundaries.json
  // through scripts/check/boundaries.mjs, so it never drifts from the gate. An ERROR, as the gate is;
  // it finds nothing while check:boundaries passes. Files in no unit are not looked at.
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    plugins: { civgraph: boundaries },
    rules: { 'civgraph/boundaries': 'error' },
  },
];
