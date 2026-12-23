import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { combinedReferences, mapSources } from '../../scripts/lib/map-sources.mjs';
import { settleCategory, settleDetails } from '../../scripts/build/catalogue/map-details.mjs';
import { detailLine } from '../../scripts/ingest/idb-phelim/descriptions-docx.mjs';
import { keepDetails, versionOf, withVersions } from '../../scripts/ingest/idb-phelim/map-description-match.mjs';

const item = (/** @type {string} */ n, /** @type {any} */ text) => ({ n, text });
const ROWS = [
  { id: 'towns', members: [{ id: 'all', label: 'All' }, { id: 'small', label: '1:50,000', of: 'all' }], local: [{ id: 'fingal', label: 'Fingal' }] },
  { id: 'counties', members: [{ id: 'c1', label: '1977' }, { id: 'c1v', label: 'Generalised', of: 'c1' }, { id: 'c2', label: '1957' }] },
  { id: 'loose', members: [{ id: 'l1', label: 'a' }, { id: 'l2', label: 'b' }] },
];
const DESCRIPTIONS = {
  rows: {
    towns: { sources: [{ label: 'Ungeneralised', map: 'all', items: [item('1', 'A')] }, { label: '1:50000', map: 'small', items: [item('1', 'B')] }, { label: 'Fingal', map: 'fingal', items: [item('1', 'C')] }] },
    loose: { sources: [{ items: [item('1', 'L')] }] },
  },
  maps: { c1: { text: ['t'], sources: [{ items: [item('1', 'D')] }, { label: 'Generalised 20m', map: 'c1v', items: [item('1', 'E')] }] } },
};
const refs = /** @type {Record<string, any[]>} */ ({ all: [{ label: 'A page', url: 'https://x/a' }, { label: 'A file', url: 'https://x/a.zip' }, { label: 'An act' }], c2: [{ label: 'Only ours' }] });
const VERDICTS = /** @type {import('../../scripts/lib/map-sources.mjs').Verdict[]} */ ([
  { map: 'all', url: 'https://x/a', label: 'A page', verdict: 'repeat', of: '1', reason: 'the same' },
  { map: 'all', url: 'https://x/a.zip', label: 'A file', verdict: 'download', reason: 'a file' },
  { map: 'all', label: 'An act', verdict: 'keep', reason: 'not in theirs' },
]);
const run = (/** @type {any} */ over = {}) => mapSources({ rows: ROWS, descriptions: DESCRIPTIONS, references: (id) => refs[id] || [], verdicts: VERDICTS, ...over });

test('each version of a map has only its own sources, without the label that told them apart', () => {
  const { maps, shared, problems } = run();
  assert.deepEqual(problems, []);
  const words = (/** @type {string} */ id) => maps.get(id)?.sources.map((g) => [g.label, g.items.map((i) => i.text)]);
  assert.deepEqual(words('all'), [[undefined, ['A']]]);
  assert.deepEqual(words('small'), [[undefined, ['B']]]);
  assert.deepEqual(words('fingal'), [[undefined, ['C']]]);
  assert.deepEqual(words('c1'), [[undefined, ['D']]]);
  assert.deepEqual(words('c1v'), [[undefined, ['E']]]);
  assert.equal(maps.get('c1v')?.base, 'c1', 'the heading that covers it');
  assert.equal(maps.get('c2'), undefined, 'a map with none of theirs shows its own references');
  // Not said which map it is for: on each, and listed.
  assert.deepEqual([words('l1'), words('l2')], [[[undefined, ['L']]], [[undefined, ['L']]]]);
  assert.deepEqual(shared, [{ row: 'loose', maps: ['l1', 'l2'], items: 1 }]);
});

test('each of ours goes where its verdict says', () => {
  const all = run().maps.get('all');
  assert.deepEqual(all?.further, [{ label: 'An act' }]);
  assert.deepEqual(all?.downloads, [{ label: 'A file', url: 'https://x/a.zip' }]);
});

test('no reference is dropped unseen: a missing, empty, misplaced or wrong verdict is a problem, and the reference stays', () => {
  const missing = run({ verdicts: VERDICTS.slice(1) });
  assert.match(missing.problems.join('\n'), /all: the reference "A page" has no verdict/);
  assert.ok(missing.maps.get('all')?.further.some((r) => r.label === 'A page'));
  assert.match(run({ verdicts: VERDICTS.map((v, i) => (i ? v : { ...v, of: '9' })) }).problems.join('\n'), /said to repeat source \[9\]/);
  assert.match(run({ verdicts: VERDICTS.map((v, i) => (i ? v : { ...v, reason: '' })) }).problems.join('\n'), /gives no reason/);
  assert.match(run({ verdicts: [...VERDICTS, { map: 'c2', label: 'Only ours', verdict: 'keep', reason: 'x' }] }).problems.join('\n'), /c2: a verdict on "Only ours"/);
});

test('a map with none of theirs: a file of ours goes to the Download menu, and the rest stay its sources (owner, 23 Dec 2026, item 1h)', () => {
  const ours = { c2: [{ label: 'A page', url: 'https://x/p' }, { label: 'A file', url: 'https://x/p.zip' }] };
  const verdicts = [...VERDICTS, { map: 'c2', url: 'https://x/p.zip', label: 'A file', verdict: /** @type {const} */ ('download'), reason: 'a file of the data, not a source' }];
  const { maps, problems } = run({ references: (/** @type {string} */ id) => (/** @type {any} */ (ours))[id] || refs[id] || [], verdicts });
  assert.deepEqual(problems, []);
  assert.deepEqual(maps.get('c2')?.downloads, [{ label: 'A file', url: 'https://x/p.zip' }]);
  assert.deepEqual(maps.get('c2')?.ours, [{ label: 'A page', url: 'https://x/p' }]);
  assert.deepEqual(maps.get('c2')?.sources, []);
  assert.deepEqual(combinedReferences(/** @type {any} */ (maps.get('c2')), ours.c2, () => null), [{ label: 'A page', url: 'https://x/p' }]);
  // A keep or repeat verdict on such a map means nothing, and is a problem.
  assert.match(run({ references: (/** @type {string} */ id) => (/** @type {any} */ (ours))[id] || refs[id] || [], verdicts: [...VERDICTS, { map: 'c2', url: 'https://x/p', label: 'A page', verdict: 'keep', reason: 'x' }] }).problems.join('\n'), /c2: a verdict on "A page"/);
});

test('the committed data: the 23 file links of the 13 maps with none of theirs are in their Download menus, not their sources', () => {
  const about = JSON.parse(readFileSync('data/catalogue/map-about.json', 'utf8')).maps;
  const ids = ['deas-1993', 'nuts-2-all-ireland', 'pc-2008', 'pc-2023', 'peacelines', 'tailte-airports', 'tailte-hvd-water-points', 'tailte-mountains', 'tailte-nuts2-boundaries-ungeneralised', 'tailte-nuts3-boundaries-generalised-20m', 'tailte-rail-network', 'tailte-road-rail-intersections', 'tailte-settlements-generalised-20m'];
  assert.equal(ids.reduce((n, id) => n + (about[id]?.downloads?.length || 0), 0), 23);
  for (const id of ids) {
    assert.ok(!about[id].sources?.length, `${id} has none of theirs`);
    const files = new Set(about[id].downloads.map((/** @type {any} */ d) => d.url));
    assert.ok(!(about[id].ours || []).some((/** @type {any} */ r) => files.has(r.url)), `${id}: no file is left under its sources`);
  }
});

test('the committed verdicts: every reference of ours is shown, in the Download menu, or repeats one of theirs; none is lost', () => {
  const { verdicts } = JSON.parse(readFileSync('data/catalogue/reference-verdicts.json', 'utf8'));
  const about = JSON.parse(readFileSync('data/catalogue/map-about.json', 'utf8')).maps;
  const count = (/** @type {string} */ kind) => verdicts.filter((/** @type {any} */ v) => v.verdict === kind).length;
  const shown = (/** @type {string} */ field) => Object.values(about).reduce((n, a) => n + (/** @type {any} */ (a)[field]?.length || 0), 0);
  assert.equal(shown('further'), count('keep'));
  assert.equal(shown('downloads'), count('download'));
  assert.equal(count('keep') + count('download') + count('repeat'), verdicts.length);
});

test('a flat record has the same list: theirs in their words with their first link, then ours marked further', () => {
  const about = { sources: [{ items: [item('1', [{ text: 'X', url: 'https://x' }, { text: ': used for Y.' }]), item('2', 'Counties, 1957'), item('3', [{ text: 'X again', url: 'https://x' }])] }], further: [{ label: 'An act', note: 'n' }] };
  about.sources[0].items[1].map = 'c2';
  assert.deepEqual(combinedReferences(/** @type {any} */ (about), [{ label: 'not used' }], (id) => `/maps/#layers=${id}`), [
    { label: 'X: used for Y.', url: 'https://x' }, { label: 'Counties, 1957', url: '/maps/#layers=c2' }, { label: 'X again' }, { label: 'An act', note: 'n', further: true },
  ]);
  const own = [{ label: 'ours' }];
  assert.equal(combinedReferences(undefined, own, () => null), own);
});

test('a details list is read word for word, by version, and tied to its map', () => {
  assert.deepEqual(detailLine([{ text: 'Creator: Tailte Éireann (ROI)' }]), { name: 'creator', segments: [{ text: 'Tailte Éireann (ROI)' }] });
  assert.deepEqual(detailLine([{ text: 'Further information: ' }, { text: 'https://x.ie/', url: 'https://x.ie/' }])?.segments, [{ text: 'https://x.ie/', url: 'https://x.ie/' }]);
  assert.equal(detailLine([{ text: 'Wikipedia page: https://en.wikipedia.org/' }]), null);
  assert.equal(detailLine([{ text: 'The creator: a word' }]), null);
  const kept = keepDetails([{ label: 'Fingal', fields: [{ name: 'creator', segments: [{ text: 'Fingal ' }] }, { name: 'licence', segments: [] }] }]);
  assert.deepEqual(kept, [{ label: 'Fingal', fields: { creator: 'Fingal' } }], 'an empty field is left out');
  const groups = [{ in: 'towns', label: 'Fingal', map: 'fingal', how: 'its name' }];
  assert.deepEqual(withVersions({ towns: { details: kept } }, (id, label) => versionOf(groups, id, label)).towns.details, [{ label: 'Fingal', map: 'fingal', fields: { creator: 'Fingal' } }]);
});

const OWN = { id: 'm', name: 'Counties, 1957', date: '1957-11-01', provider: ['CSO'], section: 'Boundaries › Counties', extent: 'Ireland', labels: { english: 'COUNTY', irish: '' }, features: 32, unit: 'Counties', licences: [{ name: 'CC BY 4.0', url: 'https://cc/by' }], links: ['http://w.org/x'] };
const REG = { providerKey: (/** @type {string} */ n) => (/** @type {Record<string, string>} */ ({ CSO: 'cso', 'Central Statistics Office': 'cso' })[n] || n.toLowerCase()), months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] };
const settle = (/** @type {Record<string, string>} */ fields, /** @type {any} */ own = {}) => settleDetails({ fields }, { ...OWN, ...own }, REG);

test('details agree: their words are shown, and what they leave to us is filled from our records', () => {
  const { details, differences } = settle({ name: 'Counties, 1957', date: '01 Nov 1957', creator: 'Central Statistics Office', extent: 'All-island', labelEnglish: 'COUNTY', labelIrish: 'CONTAE', labelUlsterScots: 'N/A', featureCount: 'X Counties', licence: 'CC BY 4.0', further: 'https://w.org/x/, https://w.org/y' });
  assert.deepEqual(differences, []);
  assert.deepEqual(details, { creator: 'Central Statistics Office', extent: 'All-island', labels: { english: 'COUNTY', irish: 'CONTAE' }, count: { n: 32, unit: 'Counties' }, licence: [{ url: 'https://cc/by', name: 'CC BY 4.0' }], further: ['https://w.org/y'] });
});

test('details that contradict our records, or ask, leave ours and are listed', () => {
  const fields = ['Creator', 'Label property (English)', 'Licence', 'Date/month/year', 'ID'];
  const { details, differences } = settle({ creator: '?', labelEnglish: 'NAME', licence: 'CC BY-SA 4.0', date: '1958', id: 'other', featureCount: 'N/A' });
  assert.deepEqual(differences.map((d) => d.field), fields);
  assert.equal(details.creator, undefined);
  assert.equal(details.labels?.english, 'COUNTY');
  assert.deepEqual(details.licence, OWN.licences);
  assert.equal(details.count, undefined, 'their N/A: not things to count');
  assert.equal(settle({ creator: 'Scott Moore' }).details.creator, undefined);
  // Ours has none: theirs fills it, and is listed.
  const bare = settle({ licence: 'CC BY-SA 4.0' }, { licences: [] });
  assert.deepEqual([bare.details.licence, bare.differences[0]?.shown], [[{ name: 'CC BY-SA 4.0' }], 'theirs']);
  assert.equal(settle({ extent: 'ROI' }, { extent: 'Northern Ireland' }).details.extent, undefined);
});

test('a category\'s list is compared with its row', () => {
  const own = { id: 'r', slug: 'counties', years: [1915, 1977], present: true, scope: 'Ireland', by: 'Phelim Birch', links: [] };
  assert.deepEqual(settleCategory({ fields: { dates: '1915-present', extent: 'All-island', id: 'counties', description: 'Phelim Birch' } }, own), []);
  assert.deepEqual(settleCategory({ fields: { dates: '1899-present', extent: 'ROI' } }, own).map((d) => d.field), ['Date/month/year range', 'Geographical extent']);
});
