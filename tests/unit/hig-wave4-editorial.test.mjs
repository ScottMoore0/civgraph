/**
 * Unit tests for HIG Wave 4:
 * - Plain-language civic/GIS glossary model, HTML helper & viewport clamping (R7, R12)
 * - Non-blocking `/maps/` contextual tip model & dismissal persistence (R7, R12)
 * - Editorial microcopy, i18n keys, zero all-caps CIVGRAPH, CSS logical properties & accessibility sync
 *
 *   node --test tests/unit/hig-wave4-editorial.test.mjs
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  GLOSSARY_ENTRIES,
  GLOSSARY_POPOVER,
  computeGlossaryPosition,
  getGlossaryEntry,
  glossaryTermHtml,
  listGlossaryEntries,
  normalizeGlossaryKey,
} from '../../packages/ui/assets/glossary-model.js';

import {
  MAPS_CONTEXTUAL_TIP,
  MAPS_TIP_STORAGE_KEY,
  createContextualTipState,
  getContextualTipSpec,
  isApplePlatformHint,
  isTipDismissed,
  persistTipDismissed,
} from '../../packages/map/src/ui/contextual-tip-model.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

test('GLOSSARY_POPOVER defineToggle enforces valid transitions only (R7)', () => {
  assert.deepEqual(GLOSSARY_POPOVER.states, ['closed', 'open']);
  GLOSSARY_POPOVER.assertPath(['open', 'closed', 'open']);
  assert.equal(GLOSSARY_POPOVER.can('closed', 'closed'), false);
  assert.equal(GLOSSARY_POPOVER.can('open', 'open'), false);
  assert.throws(() => GLOSSARY_POPOVER.start().to('closed'), /is not a transition/);
});

test('glossary registry covers all 13 required civic, historical & GIS terms with aliases', () => {
  const required = [
    'dea',
    'stv',
    'droop-quota',
    'transferable-surplus',
    'townland',
    'barony',
    'civil-parish',
    'poor-law-union',
    'ded',
    'lgd',
    'proni-d-series',
    'pmtiles',
    'flatgeobuf',
  ];
  assert.equal(listGlossaryEntries().length, GLOSSARY_ENTRIES.length);
  for (const key of required) {
    const entry = getGlossaryEntry(key);
    assert.ok(entry, `missing glossary term: ${key}`);
    assert.equal(entry.key, key);
    assert.ok(entry.term.length > 0);
    assert.ok(entry.summary.length > 25, `${key} summary should be informative`);
  }

  assert.equal(normalizeGlossaryKey('  PRONI D-Series! '), 'proni-d-series');
  assert.equal(getGlossaryEntry('DEA')?.key, 'dea');
  assert.equal(getGlossaryEntry('District Electoral Area')?.key, 'dea');
  assert.equal(getGlossaryEntry('droop_quota')?.key, 'droop-quota');
  assert.equal(getGlossaryEntry('fgb')?.key, 'flatgeobuf');
  assert.equal(getGlossaryEntry('PRONI D-series')?.key, 'proni-d-series');
  assert.equal(getGlossaryEntry('unknown-jargon'), null);
});

test('glossaryTermHtml renders accessible dotted-underline button and escapes HTML safely', () => {
  const btn = glossaryTermHtml('droop-quota', 'Quota');
  assert.match(btn, /^<button type="button" class="cg-glossary-term"/);
  assert.match(btn, /data-glossary-term="droop-quota"/);
  assert.match(btn, /aria-haspopup="dialog"/);
  assert.match(btn, /aria-expanded="false"/);
  assert.match(btn, /aria-controls="cgGlossaryPopover"/);
  assert.ok(btn.endsWith('>Quota</button>'));

  const escaped = glossaryTermHtml('dea', 'DEA <1973>');
  assert.ok(escaped.includes('DEA &lt;1973&gt;'));
  assert.ok(!escaped.includes('<1973>'));

  const fallback = glossaryTermHtml('not-a-term', 'Plain & <safe>');
  assert.equal(fallback, 'Plain &amp; &lt;safe&gt;');
});

test('computeGlossaryPosition clamps popover inside desktop and 375px mobile viewports', () => {
  // Desktop centered trigger -> opens below
  const desktop = computeGlossaryPosition(
    { top: 120, bottom: 140, left: 600, right: 650, width: 50, height: 20 },
    { width: 320, height: 110 },
    { width: 1440, height: 900 },
  );
  assert.equal(desktop.placement, 'bottom');
  assert.equal(desktop.top, 148);
  assert.ok(desktop.left >= 12 && desktop.left + 320 <= 1440 - 12);

  // Trigger near bottom -> flips above
  const nearBottom = computeGlossaryPosition(
    { top: 820, bottom: 840, left: 700, right: 760, width: 60, height: 20 },
    { width: 320, height: 110 },
    { width: 1440, height: 900 },
  );
  assert.equal(nearBottom.placement, 'top');
  assert.equal(nearBottom.top, 820 - 110 - 8);

  // Mobile 375px trigger at extreme right edge -> clamps horizontally inside viewport
  const mobileRight = computeGlossaryPosition(
    { top: 100, bottom: 120, left: 330, right: 368, width: 38, height: 20 },
    { width: 320, height: 120 },
    { width: 375, height: 667 },
  );
  assert.ok(mobileRight.left >= 12);
  assert.ok(mobileRight.left + 320 <= 375 - 12);

  // Mobile 375px trigger at extreme left edge -> clamps left margin >= 12
  const mobileLeft = computeGlossaryPosition(
    { top: 100, bottom: 120, left: 4, right: 30, width: 26, height: 20 },
    { width: 320, height: 120 },
    { width: 375, height: 667 },
  );
  assert.equal(mobileLeft.left, 12);
});

test('MAPS_CONTEXTUAL_TIP model enforces R7 toggle and persists dismissal cleanly', () => {
  assert.deepEqual(MAPS_CONTEXTUAL_TIP.states, ['visible', 'dismissed']);
  assert.equal(MAPS_TIP_STORAGE_KEY, 'civgraph.maps.tipDismissed');
  MAPS_CONTEXTUAL_TIP.assertPath(['dismissed', 'visible']);
  assert.equal(MAPS_CONTEXTUAL_TIP.can('visible', 'visible'), false);
  assert.equal(MAPS_CONTEXTUAL_TIP.can('dismissed', 'dismissed'), false);

  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { mem.set(k, String(v)); },
  };

  assert.equal(isTipDismissed(storage), false);
  const firstVisit = createContextualTipState({ storage });
  assert.equal(firstVisit.isVisible(), true);
  assert.equal(firstVisit.state(), 'visible');

  firstVisit.dismiss();
  assert.equal(firstVisit.isVisible(), false);
  assert.equal(firstVisit.state(), 'dismissed');
  assert.equal(mem.get('civgraph.maps.tipDismissed'), '1');
  assert.equal(isTipDismissed(storage), true);

  // Second visit starts dismissed
  const returningVisit = createContextualTipState({ storage });
  assert.equal(returningVisit.isVisible(), false);
  assert.equal(returningVisit.state(), 'dismissed');

  // Safe against restricted / throwing storage
  const brokenStorage = {
    getItem: () => { throw new Error('SecurityError'); },
    setItem: () => { throw new Error('QuotaExceededError'); },
  };
  assert.equal(isTipDismissed(brokenStorage), false);
  assert.equal(persistTipDismissed(brokenStorage), false);

  // Platform-aware tip spec: default omits global search (gated off), preview includes it
  assert.equal(isApplePlatformHint('MacIntel', ''), true);
  assert.equal(isApplePlatformHint('Win32', 'Mozilla/5.0 (Windows NT 10.0)'), false);
  const defaultTip = getContextualTipSpec({ isApple: false });
  assert.equal(defaultTip.items.length, 2);
  assert.equal(defaultTip.items[0]?.keys[0], 'F');
  assert.equal(defaultTip.items[1]?.keys[0], '?');
  assert.match(defaultTip.actionHint, /boundary/i);

  const macTip = getContextualTipSpec({ isApple: true, includeGlobalSearch: true });
  const winTip = getContextualTipSpec({ isApple: false, includeGlobalSearch: true });
  assert.deepEqual(macTip.items[0]?.keys, ['⌘K']);
  assert.deepEqual(winTip.items[0]?.keys, ['Ctrl', 'K']);
  assert.equal(winTip.items[1]?.keys[0], 'F');
  assert.equal(winTip.items[2]?.keys[0], '?');
});

test('i18n strings have zero all-caps CIVGRAPH and include Wave 4 glossary & map tip keys', () => {
  const dir = path.join(ROOT, 'data', 'i18n', 'strings');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.txt'))) {
    const content = readFileSync(path.join(dir, file), 'utf8');
    assert.equal(/\bCIVGRAPH\b/.test(content), false, `Found all-caps CIVGRAPH in ${file}`);
  }

  const en = JSON.parse(read('site/assets/i18n/en.json'));
  const strings = en.strings || {};
  for (const entry of GLOSSARY_ENTRIES) {
    assert.ok(strings[entry.i18nTermKey], `en.json missing ${entry.i18nTermKey}`);
    assert.ok(strings[entry.i18nSummaryKey], `en.json missing ${entry.i18nSummaryKey}`);
  }
  for (const key of ['glossary.close', 'maps.tip.region', 'maps.tip.search', 'maps.tip.fullscreen', 'maps.tip.shortcuts', 'maps.tip.inspect', 'maps.tip.dismiss']) {
    assert.ok(strings[key], `en.json missing ${key}`);
  }

  // Sentence-case standardisation on /maps/ template
  const mapsTpl = read('site/maps/index.template.html');
  for (const expected of ['Map settings', 'Base map', 'Outline transparency', 'Fill transparency', 'Text size', 'Active layers', 'Feature details']) {
    assert.ok(mapsTpl.includes(expected), `site/maps/index.template.html should use sentence case "${expected}"`);
  }
});

test('packages/ui/assets/components/*.css and base.css use CSS logical properties (zero physical inline-flow properties)', () => {
  const dir = path.join(ROOT, 'packages', 'ui', 'assets', 'components');
  const files = [
    ...readdirSync(dir).filter((f) => f.endsWith('.css')).map((f) => `packages/ui/assets/components/${f}`),
    'packages/ui/assets/base.css',
  ];
  const physicalRe = /\b(margin-left|margin-right|padding-left|padding-right|border-left|border-right|text-align\s*:\s*(?:left|right))\b/;
  for (const rel of files) {
    const css = read(rel).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.equal(physicalRe.test(css), false, `${rel} still contains physical directional CSS: ${css.match(physicalRe)?.[0]}`);
  }

  // glossary.css obeys R9 (zero raw hex colour literals)
  const glossaryCss = read('packages/ui/assets/components/glossary.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(/#[0-9a-f]{3,8}\b/i.test(glossaryCss), false, 'glossary.css must use tokens only, zero raw hex');
});

test('accessibility.html reflects Waves 1-3 completed accessibility improvements accurately', () => {
  const html = read('site/pages/accessibility.html');
  assert.doesNotMatch(html, /scheduled for Wave 3/i);
  assert.doesNotMatch(html, /scheduled in Wave 3/i);
  assert.doesNotMatch(html, /handled in Wave 1/i);
  assert.match(html, /#themeToggle/);
  assert.match(html, /Features in view/);
  assert.match(html, /44×44px/);
  assert.match(html, /Scans of historical documents/i);
  assert.match(html, /Third-party content/i);
  assert.match(html, /Downloadable data files/i);
});
