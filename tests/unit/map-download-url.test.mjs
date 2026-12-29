// Which file a map's Download button gives (Phelim Birch's comments of 27-29 Nov 2026).
import test from 'node:test';
import assert from 'node:assert/strict';

const { resolveMapDownloadUrl, wholeMapFile } = await import('@civgraph/map/data-service.js');

const URL_2023 = 'https://data.civgraph.net/data/maps/parliamentary/PC2023.fgb';
const maps = {
  'pc-2023': { id: 'pc-2023', files: { fgb: URL_2023 } },
  'assembly-areas-2023': { id: 'assembly-areas-2023', cloneOf: 'pc-2023' },
  loop: { id: 'loop', cloneOf: 'loop' },
};
const byId = (/** @type {string} */ id) => /** @type {Record<string, Record<string, unknown>>} */ (maps)[id];

test('a map that draws another map\'s boundaries downloads that map\'s file', () => {
  assert.equal(resolveMapDownloadUrl(maps['assembly-areas-2023'], byId), URL_2023);
  assert.equal(resolveMapDownloadUrl(maps['pc-2023'], byId), URL_2023);
});

test('a clone of nothing, of itself or of a missing map has no file', () => {
  assert.equal(resolveMapDownloadUrl(maps.loop, byId), null);
  assert.equal(resolveMapDownloadUrl({ cloneOf: 'gone' }, byId), null);
  assert.equal(resolveMapDownloadUrl(maps['assembly-areas-2023']), null);
});

test('a build-time path or a tile count is never offered as a file', () => {
  assert.equal(resolveMapDownloadUrl({ sourceFile: 'render/source-cache/x.fgb', files: 12 }), null);
});

test('a map drawn from a file per province downloads the file of the whole map, and a province its own', () => {
  const province = { id: 'eds-leinster-1997', files: { fgb: 'https://data.civgraph.net/a/Leinster.fgb' } };
  const map = { id: 'eds-1997', isGroup: true, downloads: [{ label: 'Electoral Divisions, 1997', url: 'https://data.civgraph.net/a/whole.fgb', type: 'FlatGeobuf', whole: true }, { label: 'Leinster', url: province.files.fgb, type: 'FlatGeobuf' }] };
  assert.equal(resolveMapDownloadUrl(map, byId), 'https://data.civgraph.net/a/whole.fgb');
  assert.equal(resolveMapDownloadUrl(province, byId), province.files.fgb);
  assert.equal(wholeMapFile(province), null);
  // A list with no whole file offers none, as before: the provinces are offered one by one.
  assert.equal(resolveMapDownloadUrl({ ...map, downloads: map.downloads.slice(1) }, byId), null);
});
