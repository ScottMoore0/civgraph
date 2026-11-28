/**
 * Portraits of persons (owner-approved 28 Nov 2026): who may have one, which Commons files may be
 * copied and how they are credited (scripts/lib/person-portraits.mjs), the view the pages show
 * (packages/core/src/portrait.mjs), the cg-portrait template, and the committed index.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  classifyCommonsFile, hasDied, licenceFamily, officialItemQids, plainText, portraitBasis, portraitFileName,
  recordPortrait, thumbnailExtension, unrepeated,
} from '../../scripts/lib/person-portraits.mjs';
import { portraitView } from '../../packages/core/src/portrait.mjs';
import { portrait } from '../../packages/ui/src/templates/components/index.js';
import { PORTRAITS, SITE } from '../../packages/config/src/config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('living people are shown (owner, 28 Nov 2026), behind a switch', () => {
  assert.equal(PORTRAITS.showLiving, true);
  assert.deepEqual({ ...PORTRAITS.widths }, { page: 330, list: 120 });
  // Commons standard thumbnail widths only (mediawiki.org, Common thumbnail sizes).
  for (const w of Object.values(PORTRAITS.widths)) assert.ok([20, 40, 60, 120, 250, 330, 500, 960, 1280, 1920, 3840].includes(w), String(w));
});

test('officialItemQids: wikidata ids directly, other ids through the crosswalk', () => {
  const qids = officialItemQids(['niassembly:292', 'wikidata:Q6203978', 'oireachtas:x'], { 'niassembly:292': 'Q6203978' });
  assert.deepEqual([...qids], ['Q6203978']);
  assert.equal(officialItemQids(['wikidata:Q1', 'niassembly:2'], { 'niassembly:2': 'Q2' }).size, 2);
});

test('portraitBasis: only a confirmed item, and never on a weak link for a record under review', () => {
  const official = new Set(['Q1']);
  assert.deepEqual(portraitBasis({ qid: 'Q1' }, { needsReview: 'shares a name' }, official, null), { ok: true, basis: 'official-id' });
  assert.deepEqual(portraitBasis({ qid: 'Q1' }, null, new Set(), { qid: 'Q1', confidence: 'official' }), { ok: true, basis: 'crosswalk-official' });
  assert.deepEqual(portraitBasis({ qid: 'Q1' }, null, new Set(), { qid: 'Q1', confidence: 'high' }), { ok: true, basis: 'crosswalk-high' });
  assert.equal(portraitBasis({ qid: 'Q1' }, { needsReview: 'x' }, new Set(), { qid: 'Q1', confidence: 'high' }).ok, false);
  assert.equal(portraitBasis({ qid: 'Q1' }, null, new Set(), { qid: 'Q1', confidence: 'medium' }).ok, false);
  assert.equal(portraitBasis({ qid: 'Q1' }, null, new Set(), { qid: 'Q2', confidence: 'official' }).ok, false);
  assert.equal(portraitBasis({ qid: 'Q1', spanImplausible: true }, null, official, null).ok, false);
  assert.equal(portraitBasis({ qid: 'Q1' }, null, new Set(['Q1', 'Q2']), null).ok, false);
  assert.equal(portraitBasis({ qid: '' }, null, official, null).ok, false);
});

test('plainText and unrepeated make a credit from extmetadata HTML', () => {
  assert.equal(plainText('<a href="//commons.wikimedia.org/wiki/User:X">Roger&nbsp;Harris</a> &amp; <i>co</i>'), 'Roger Harris & co');
  assert.equal(plainText('A&#39;B&#x2019;s<br/>photo'), "A'B’s photo");
  assert.equal(unrepeated('Unknown authorUnknown author'), 'Unknown author');
  assert.equal(unrepeated('Chris McAndrew'), 'Chris McAndrew');
});

test('licenceFamily: the free licences the site copies, and nothing else', () => {
  assert.equal(licenceFamily('cc-by-sa-4.0', 'CC BY-SA 4.0'), 'cc-by-sa');
  assert.equal(licenceFamily('cc-by-3.0', 'CC BY 3.0'), 'cc-by');
  assert.equal(licenceFamily('cc0', 'CC0'), 'cc0');
  assert.equal(licenceFamily('pd', 'Public domain'), 'public-domain');
  assert.equal(licenceFamily('', 'No restrictions'), 'public-domain');
  assert.equal(licenceFamily('ogl', 'OGL 3'), 'ogl');
  assert.equal(licenceFamily('attribution', 'Attribution'), 'attribution');
  assert.equal(licenceFamily('', 'European Parliament'), 'attribution');
  assert.equal(licenceFamily('cc-by-nc-2.0', 'CC BY-NC 2.0'), null);
  assert.equal(licenceFamily('gfdl', 'GFDL'), null);
  assert.equal(licenceFamily('', ''), null);
});

test('thumbnailExtension and portraitFileName', () => {
  assert.equal(thumbnailExtension('https://upload.wikimedia.org/x/330px-A.jpeg'), 'jpg');
  assert.equal(thumbnailExtension('https://upload.wikimedia.org/x/330px-A.tif.jpg'), 'jpg');
  assert.equal(thumbnailExtension('https://x/y.svg'), null);
  assert.equal(thumbnailExtension('https://x/y', 'image/png'), 'png');
  assert.equal(portraitFileName('0123456789abcdef0123', 'jpg'), '0123456789abcdef.jpg');
});

/** @param {Record<string, string>} meta */
const info = (meta, extra = {}) => ({
  url: 'https://upload.wikimedia.org/a/A.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:A.jpg', mime: 'image/jpeg',
  thumburl: 'https://upload.wikimedia.org/a/330px-A.jpg', thumbwidth: 330, thumbheight: 440,
  extmetadata: Object.fromEntries(Object.entries(meta).map(([k, v]) => [k, { value: v }])), ...extra,
});

test('classifyCommonsFile: free, credited files pass; the rest are skipped with a reason', () => {
  const ok = classifyCommonsFile(info({ License: 'cc-by-3.0', LicenseShortName: 'CC BY 3.0', LicenseUrl: 'https://creativecommons.org/licenses/by/3.0', Artist: '<a href="#">Roger Harris</a>', AttributionRequired: 'true', Restrictions: 'personality' }));
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.author, 'Roger Harris');
    assert.equal(ok.family, 'cc-by');
    assert.equal(ok.personalityRights, true);
    assert.equal(ok.ext, 'jpg');
  }
  // The creator's requested attribution wins over the Artist field.
  const asked = classifyCommonsFile(info({ License: 'cc-by-4.0', LicenseShortName: 'CC BY 4.0', LicenseUrl: 'https://creativecommons.org/licenses/by/4.0', Artist: 'X', Attribution: 'Photo by X / Some Archive' }));
  assert.equal(asked.ok && asked.author, 'Photo by X / Some Archive');
  // Public domain with no author is fine; an attribution licence with none is not.
  assert.equal(classifyCommonsFile(info({ License: 'pd', LicenseShortName: 'Public domain' })).ok, true);
  const reason = (/** @type {Record<string, string>} */ meta, extra = {}) => {
    const r = classifyCommonsFile(info(meta, extra));
    return r.ok ? 'ok' : r.reason;
  };
  assert.equal(reason({ License: 'cc-by-2.0', LicenseShortName: 'CC BY 2.0', LicenseUrl: 'https://creativecommons.org/licenses/by/2.0' }), 'no author to credit');
  assert.match(reason({ License: 'gfdl', LicenseShortName: 'GFDL', Artist: 'X' }), /^GFDL only/);
  assert.equal(reason({ License: 'pd', LicenseShortName: 'Public domain', NonFree: 'true' }), 'not freely licensed');
  assert.match(reason({ License: 'pd', LicenseShortName: 'Public domain', Restrictions: 'costume' }), /^restriction not honoured/);
  assert.equal(reason({ License: 'pd', LicenseShortName: 'Public domain' }, { mime: 'application/pdf', thumburl: 'https://x/a.pdf.jpg' }), 'not an image file');
  assert.equal(reason({ License: 'cc-by-4.0', LicenseShortName: 'CC BY 4.0', Artist: 'X' }), 'no licence link');
  assert.equal(reason({ License: 'pd', LicenseShortName: 'Public domain', Artist: 'x'.repeat(301) }), 'credit too long to show');
  assert.equal(classifyCommonsFile(null).ok, false);
});

const ENTRY = {
  qid: 'Q1', name: 'A Person', basis: 'official-id', commonsFile: 'File:A.jpg', source: 'https://commons.wikimedia.org/wiki/File:A.jpg',
  file: '0123456789abcdef.jpg', width: 330, height: 440, listWidth: 120, listHeight: 160, licence: 'CC BY 3.0', family: 'cc-by',
  licenceUrl: 'https://creativecommons.org/licenses/by/3.0', author: 'Roger Harris', attributionRequired: true, living: true,
  stored: [330, 120], fetched: '2026-11-28',
};
const OPTIONS = { showLiving: false, pageWidth: 330, listWidth: 120 };

test('recordPortrait: historical persons by default, the record\'s own item, a stored file', () => {
  assert.equal(hasDied({ died: '1950' }, null), true);
  assert.equal(hasDied({}, { died: '1950-01-01' }), true);
  assert.equal(hasDied({}, {}), false);
  assert.equal(recordPortrait(ENTRY, { wikidata: 'Q1' }, OPTIONS), null, 'living: hidden while showLiving is off');
  assert.ok(recordPortrait(ENTRY, { wikidata: 'Q1' }, { ...OPTIONS, showLiving: true }));
  const shown = recordPortrait(ENTRY, { wikidata: 'Q1', died: '1990-05-01' }, OPTIONS);
  assert.deepEqual(shown, {
    file: ENTRY.file, width: 330, height: 440, listWidth: 120, listHeight: 160, author: 'Roger Harris',
    licence: 'CC BY 3.0', licenceUrl: ENTRY.licenceUrl, source: ENTRY.source,
  });
  assert.equal(recordPortrait({ ...ENTRY, died: '1990' }, { wikidata: 'Q1' }, OPTIONS)?.file, ENTRY.file, 'a Wikidata death date counts');
  assert.equal(recordPortrait(ENTRY, { wikidata: 'Q2', died: '1990' }, OPTIONS), null, 'another item: none');
  assert.equal(recordPortrait({ ...ENTRY, stored: [] }, { wikidata: 'Q1', died: '1990' }, OPTIONS), null, 'not stored: none');
  assert.equal(recordPortrait({ ...ENTRY, stored: [330] }, { wikidata: 'Q1', died: '1990' }, OPTIONS)?.listWidth, undefined);
  assert.equal(recordPortrait(null, { wikidata: 'Q1' }, OPTIONS), null);
});

test('portraitView and the cg-portrait template: own copy, alt text, credit line', () => {
  const record = recordPortrait(ENTRY, { wikidata: 'Q1', died: '1990' }, OPTIONS);
  const view = portraitView(record, 'A Person', { dataOrigin: SITE.dataOrigin, prefix: PORTRAITS.prefix, width: PORTRAITS.widths.page });
  assert.ok(view);
  assert.equal(view.src, `${SITE.dataOrigin}/${PORTRAITS.prefix}/330/0123456789abcdef.jpg`);
  assert.ok(!/wikimedia\.org/.test(view.src), 'never hotlinked');
  assert.equal(view.alt, 'Photo of A Person');
  const list = portraitView(record, 'A Person', { dataOrigin: SITE.dataOrigin, prefix: PORTRAITS.prefix, width: 120, list: true });
  assert.deepEqual([list?.width, list?.height, list?.src.endsWith('/120/0123456789abcdef.jpg')], [120, 160, true]);
  const html = String(portrait(view, { className: 'x' }));
  assert.match(html, /^<figure class="cg-portrait x">/);
  assert.match(html, /<img src="https:\/\/data\.civgraph\.net\/data\/portraits\/330\/0123456789abcdef\.jpg" width="330" height="440" alt="Photo of A Person" loading="lazy" decoding="async">/);
  assert.match(html, /<figcaption class="cg-portrait__credit"><span>Photo:<\/span> Roger Harris, <a href="https:\/\/creativecommons\.org\/licenses\/by\/3\.0" rel="license noopener">CC BY 3\.0<\/a>, <span>via<\/span> <a href="https:\/\/commons\.wikimedia\.org\/wiki\/File:A\.jpg" rel="noopener">Wikimedia Commons<\/a><\/figcaption>/);
  // Escaped: a credit is data.
  const hostile = portraitView({ ...record, author: '<script>x</script>' }, '"><b>', { dataOrigin: SITE.dataOrigin, prefix: PORTRAITS.prefix, width: 330 });
  assert.ok(!/<script>|"><b>/.test(String(portrait(hostile))));
  // Malformed records show nothing.
  for (const bad of [null, {}, { ...record, file: '../x.jpg' }, { ...record, source: 'javascript:x' }, { ...record, width: 0 }]) {
    assert.equal(portraitView(bad, 'A', { dataOrigin: SITE.dataOrigin, prefix: PORTRAITS.prefix, width: 330 }), null);
  }
  assert.equal(String(portrait(null)), '');
  // Public domain with no author: no author part.
  const pd = portraitView({ ...record, author: undefined, licence: 'Public domain', licenceUrl: undefined }, 'A', { dataOrigin: SITE.dataOrigin, prefix: PORTRAITS.prefix, width: 330 });
  assert.match(String(portrait(pd)), /<span>Photo:<\/span> Public domain, <span>via<\/span>/);
});

test('the committed index: every shown entry is complete, free and stored at standard widths', () => {
  const file = path.join(ROOT, 'data', 'portraits', 'person-portraits.json');
  if (!existsSync(file)) return;
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(doc.schemaVersion, 1);
  for (const [id, e] of Object.entries(doc.persons)) {
    assert.match(id, /^[1-9]\d*$/);
    assert.match(e.qid, /^Q[1-9]\d*$/, id);
    assert.match(e.file, /^[0-9a-f]{16}\.(jpg|png|webp|gif)$/, id);
    assert.match(e.source, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/, id);
    assert.ok(e.licence && ['public-domain', 'cc0', 'cc-by', 'cc-by-sa', 'ogl', 'attribution'].includes(e.family), id);
    if (e.attributionRequired) assert.ok(e.author, `${id}: an attribution licence names its author`);
    if (e.family === 'cc-by' || e.family === 'cc-by-sa') assert.match(e.licenceUrl, /^https?:\/\//, id);
    for (const w of e.stored) assert.ok(Object.values(PORTRAITS.widths).includes(w), id);
    if (e.living && !PORTRAITS.showLiving) assert.deepEqual(e.stored, [], `${id}: a living person's file waits for showLiving`);
  }
});
