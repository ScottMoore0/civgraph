import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { crc32, inflateRawSync } from 'node:zlib';
import { ELECTION_DATA } from '@civgraph/config';
import { mapRights, catalogueLicenceResolver } from '../../scripts/lib/map-licence.mjs';
import { BUCKET, bucketKey, mapDownloads, mapFiles, NARROWER, REPLACED, zipFiles, statisticDownloads, statisticLicence } from '../../scripts/lib/downloads/catalogue.mjs';
import { bundlePackage, dataDictionary, electionPath, folderLicence, folderTotals, licenceFolder, manifestCsv, readmeHead, withBundlePaths, WITHHELD, withoutWithheld } from '../../scripts/lib/downloads/bundle-files.mjs';
import { readBundles, readCatalogue, readFiles, readOpenMaps } from '../../scripts/lib/downloads/inputs.mjs';
import { INTEREST_COLUMNS, interestRows, PEOPLE_COLUMNS, personRow } from '../../scripts/lib/downloads/people.mjs';
import { bucketLinks } from '../../scripts/lib/downloads/page-html.mjs';
import { BUNDLE_PREFIX } from '../../scripts/lib/downloads/other.mjs';
import { createZip } from '../../scripts/lib/downloads/zip.mjs';
import { builtPage } from '../../scripts/build/downloads/page.mjs';
import { openMaps } from '../../scripts/lib/downloads/open-maps.mjs';
import { planBundlesUpload } from '../../scripts/lib/downloads/upload-plan.mjs';

// The Downloads page and the combined files (owner, 27 Dec 2026).

const { now, fresh } = builtPage();
const body = now.slice(now.indexOf('<!-- downloads:body -->'), now.indexOf('<!-- /downloads:body -->'));
const catalogue = readCatalogue();
const files = readFiles();
const allMaps = /** @type {import('../../scripts/lib/downloads/catalogue.mjs').CatalogueMap[]} */ (JSON.parse(readFileSync('data/database/maps.json', 'utf8')).maps);

const url = (/** @type {string} */ name) => `${BUCKET}data/maps/${name}`;
const map = (/** @type {string} */ id, /** @type {object} */ rest) => ({ id, name: id, provider: ['A'], files: { fgb: url(`${id}.fgb`) }, ...rest });

test('maps go under their recorded licence; one without is never offered unless the owner confirmed its rights', () => {
  const maps = [
    map('by', { licence: 'CC BY 4.0' }), map('ogl', { licence: 'Open Government Licence v3.0' }),
    map('none', {}), map('confirmed', {}), map('hidden', { licence: 'CC BY 4.0', hidden: true }),
    map('elsewhere', { licence: 'CC BY 4.0', files: { fgb: 'https://example.org/x.fgb' } }),
  ];
  const out = mapDownloads(maps, catalogueLicenceResolver(maps), openMaps(maps, new Set(), new Set()), new Set(['confirmed']));
  assert.deepEqual(out.groups.map((g) => [g.key, g.maps.map((m) => m.id)]), [['Open Government Licence v3.0', ['ogl']], ['CC BY 4.0', ['by']]]);
  assert.deepEqual(out.confirmed.map((m) => m.id), ['confirmed']);
  assert.deepEqual(out.withheld.map((m) => m.id), ['none']);
  // A publisher's own terms, where they are narrower than the catalogue's licence, keep a map out.
  const [narrower] = NARROWER;
  const one = [map(String(narrower), { licence: 'CC BY 4.0' })];
  const own = mapDownloads(one, catalogueLicenceResolver([]), openMaps(one, new Set(), new Set()), new Set());
  assert.deepEqual([own.groups.length, own.withheld.length], [0, 1]);
  for (const id of NARROWER) assert.ok(allMaps.some((m) => m.id === id), id);
});

test('a statistics table is in one group, by every licence of the figures in it', () => {
  const s = (/** @type {string} */ id, /** @type {string} */ csv, /** @type {string} */ licence, extra = {}) => ({ id, name: id, csv, source: { title: 't', licence: { name: licence } }, ...extra });
  const groups = statisticDownloads([
    s('a', 'x.csv', 'Open Government Licence v3.0'), s('b', 'x.csv', 'Creative Commons Attribution 4.0 International'),
    s('c', 'y.csv', 'Public domain (a parliamentary paper of 1901)'), s('d', 'z.csv', 'CC BY 4.0', { hidden: true }),
  ]);
  assert.deepEqual(groups.map((g) => [g.key, g.tables.map((t) => t.key)]), [['Public domain', ['y.csv']], ['Open Government Licence v3.0 + CC BY 4.0', ['x.csv']]]);
});

test('a table with no map is offered like a statistic, by its areas and years', () => {
  const [group] = statisticDownloads([{ id: 't', name: 'Persons relieved', csv: 'a b.csv', areaType: 'Poor law union', period: '1882 to 1896', provider: 'Local Government Board for Ireland', source: { title: 't', licence: { name: 'Public domain (a parliamentary paper of 1897)' } } }]);
  assert.deepEqual(group?.tables.map((t) => [t.areas, t.years, t.credit, t.url.endsWith('/a%20b.csv')]), [[['Poor law union'], ['1882 to 1896'], ['Local Government Board for Ireland'], true]]);
});

test('the committed page is as its script writes it', () => assert.equal(now, fresh, 'run npm run build:downloads'));

test('no file of a map that may not be downloaded, or is hidden, is on the page or in a list for a bundle', () => {
  const resolve = catalogueLicenceResolver(allMaps);
  const confirmed = new Set(catalogue.maps.confirmed.map((m) => m.id));
  const offered = new Set(catalogue.maps.groups.flatMap((g) => g.maps).map((m) => m.id));
  for (const m of allMaps) {
    if (!offered.has(m.id)) continue;
    const rights = mapRights(m, resolve);
    assert.ok(m.hidden !== true && (rights.licence || rights.licences.length), m.id);
  }
  // A file two maps share is offered only for the map that may offer it, so it is compared by map.
  const pages = new Set([...body.matchAll(/href="(\/browse\/maps\/[^"]+)"/g)].map((x) => x[1]));
  for (const m of catalogue.maps.withheld) assert.ok(!pages.has(m.page) && !confirmed.has(m.id), `${m.id} is offered`);
  assert.ok(pages.size > 700);
});

test('every file the page offers was published when last read, and is on the site\'s own data address', () => {
  const release = new Set(files.elections.files.map((f) => `${ELECTION_DATA.openData}${f.path}`));
  const bundles = new Set(readBundles().map((b) => `${BUNDLE_PREFIX}${b.name}`));
  const known = (/** @type {string} */ key) => key in files.files || release.has(key) || bundles.has(key) || key.startsWith('data/downloads/');
  assert.deepEqual(bucketLinks(body).map(bucketKey).filter((key) => !known(key)), []);
  for (const key of files.missing) assert.ok(!body.includes(encodeURI(key)), `${key} is not published`);
});

test('only the maps, the statistics\' tables, the election release and the downloads folder are offered', () => {
  const folders = ['data/maps/', 'data/census/derived/', ELECTION_DATA.openData, 'data/downloads/'];
  assert.deepEqual(bucketLinks(body).map(bucketKey).filter((key) => !folders.some((f) => key.startsWith(f))), []);
});

test('each combined file holds each licence in folders of its own', () => {
  const bundles = readBundles();
  assert.deepEqual(bundles.map((b) => b.kind), ['elections', 'people', 'interests', 'statistics', 'maps-cc-by-sa', 'map-files']);
  for (const b of bundles) {
    assert.ok(b.bytes < 1e9, `${b.name} is over 1 GB`);
    assert.match(b.sha256, /^[0-9a-f]{64}$/);
    if (b.kind !== 'map-files') assert.ok(body.includes(b.sha256) && body.includes(`${BUNDLE_PREFIX}${b.name}`), `${b.name} is linked with its checksum`);
  }
  const elections = bundles[0]?.licences.map((l) => [l.folder, l.licence]);
  assert.deepEqual(elections, [['CC-BY-4.0', 'CC BY 4.0'], ['CC-BY-SA-4.0', 'CC BY-SA 4.0']], 'the release leaves no contest out');
});

test('an election file goes to its licence\'s folder, and the README and data package name it there', () => {
  const bulk = [{ path: 'bulk/civgraph-elections-contests.csv.gz', licence: 'CC-BY-4.0' }, { path: 'bulk/civgraph-elections-share-alike-contests.csv.gz', licence: 'CC-BY-SA-4.0' }, { path: 'bulk/civgraph-elections-withheld.csv', licence: 'CC-BY-4.0' }];
  assert.equal(electionPath('elections/x.csv', 'CC-BY-4.0'), 'CC-BY-4.0/elections/x.csv');
  assert.equal(electionPath('elections/x-share-alike.csv', 'CC-BY-SA-4.0'), 'CC-BY-SA-4.0/elections/x-share-alike.csv');
  const readme = withBundlePaths(`- ${bulk[0]?.path}: a\n- ${bulk[1]?.path}: b\n- elections/<election_key>.csv: c\n- elections/<election_key>-share-alike.csv: d\n(${bulk[2]?.path})`, bulk);
  assert.equal(readme, '- CC-BY-4.0/civgraph-elections-contests.csv: a\n- CC-BY-SA-4.0/civgraph-elections-share-alike-contests.csv: b\n- CC-BY-4.0/elections/<election_key>.csv: c\n- CC-BY-SA-4.0/elections/<election_key>-share-alike.csv: d\n(withheld/civgraph-elections-withheld.csv)');
  const pkg = bundlePackage({ resources: [{ path: 'bulk/civgraph-elections-contests.csv.gz', compression: 'gz' }] }, bulk);
  assert.deepEqual(pkg.resources, [{ path: 'CC-BY-4.0/civgraph-elections-contests.csv' }]);
  assert.throws(() => bundlePackage({ resources: [{ path: 'bulk/other.csv' }] }, bulk), /does not hold/);
  assert.equal(dataDictionary({ resources: [{ path: 'a.csv', schema: { fields: [{ name: 'n', description: 'x, y' }] } }] }), 'file,column,description\r\na.csv,n,"x, y"\r\n');
});

test('a release that leaves no contest out: its bundle does not name the empty list', () => {
  const readme = `one is share-alike, else left out (${WITHHELD}).\n\nLeft out: 0 contests, listed in ${WITHHELD} with the reason and no figures:\n\nSources`;
  assert.equal(withoutWithheld(readme), 'one is share-alike, else left out.\n\nSources');
  assert.match(withoutWithheld(readme.replace('0 contests', '12 contests')), /Left out: 12 contests/);
});

test('the people as a table: what the person page shows, no relatives, no working notes', () => {
  const row = Object.fromEntries(personRow({
    slug: 'ann-b-1', name: 'Ann B', alsoStoodAs: ['A. B', 'Ann B'], born: '1962', bornApprox: true, bornSource: 'Obituary (research-K2 MG-H, 13 Nov 2026, owner-approved)', gender: 'F',
    parties: [{ name: 'X' }, { name: 'Y' }], offices: [{ office: 'Mayor', start: '1990-01-01', end: '1991-01-01' }], firstYear: 1985, lastYear: 1993, totals: { stood: 3, elected: 2 }, spanImplausible: true,
    .../** @type {object} */ ({ relatives: [{ name: 'Private Person' }], id: 'internal-1' }),
  }).map((v, i) => [PEOPLE_COLUMNS[i], v]));
  assert.deepEqual([row['name'], row['other_names'], row['born'], row['born_source'], row['died'], row['gender'], row['parties'], row['offices'], row['contests'], row['elected']],
    ['Ann B', 'A. B', 'c. 1962', 'Obituary (13 Nov 2026)', '', 'Female', 'X; Y', 'Mayor (1990–1991)', '3', '2']);
  assert.match(String(row['note']), /may combine more than one person/);
  assert.match(String(row['page']), /\/browse\/persons\/ann-b-1$/);
  assert.ok(!Object.values(row).some((v) => String(v).includes('Private Person')));
});

test('the registers of interests as a table: a row an interest, no payer\'s address, no house number of a member\'s property', () => {
  const entry = {
    slug: 'e-1', memberName: 'Ann B', chamber: 'Assembly', dateStart: '2020-01-01', categories: ['Gifts', 'Land and property'],
    interests: [
      { category: 'Land and property', interestText: 'Farmlands, 17 Derry Road, Portadown, BT62 1LY' },
      { category: 'Gifts', interestText: 'Payments from YouGov, 50 Featherstone Street, London EC1Y 8RT, for surveys', sourceRefs: [{ sourceTitle: 'Register', sourceUrl: 'https://example.org/r.pdf' }] },
    ],
  };
  const rows = interestRows(entry).map((r) => Object.fromEntries(r.map((v, i) => [INTEREST_COLUMNS[i], v])));
  assert.deepEqual(rows.map((r) => [r['category'], r['interest'], r['source_url']]), [
    ['Gifts', 'Payments from YouGov, for surveys', 'https://example.org/r.pdf'],
    ['Land and property', 'Farmlands, Derry Road, Portadown', ''],
  ]);
  assert.equal(interestRows({ ...entry, interests: [] }).length, 2, 'an entry with no text held: a row a category');
});

test('the folders, their licence files, the manifest and the README', () => {
  assert.equal(licenceFolder(['Open Government Licence v3.0', 'CC BY 4.0']), 'OGL-3.0-and-CC-BY-4.0');
  assert.equal(licenceFolder(['Public domain']), 'Public-domain');
  const licence = folderLicence([{ name: 'CC BY-SA 4.0' }], { credits: ['A'] });
  assert.match(licence, /^Licence: CC BY-SA 4\.0\nhttps:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\/\n/);
  assert.match(licence, /Credit:\n- A\n/);
  const listed = [{ path: 'index.csv', bytes: 1, sha256: 'a', licence: 'CC BY 4.0' }, { path: 'X/a.csv', bytes: 2e6, sha256: 'b', licence: 'CC BY 4.0' }, { path: 'X/b.csv', bytes: 1e6, sha256: 'c', licence: 'CC BY 4.0' }];
  assert.deepEqual(folderTotals(listed), [{ licence: 'CC BY 4.0', folder: 'X', files: 2, bytes: 3e6 }]);
  assert.equal(manifestCsv(listed.slice(0, 1)), 'path,bytes,sha256,licence\r\nindex.csv,1,a,CC BY 4.0\r\n');
  assert.match(readmeHead({ title: 'T', day: '27 December 2026', note: 'N', folders: folderTotals(listed) }), /X\/ {6}CC BY 4\.0 {2}2 {6}3 MB\n\nN\n/);
});

test('the ZIP writer: the entries read back, and the same files give the same bytes', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'civgraph-zip-'));
  try {
    const write = (/** @type {string} */ name) => {
      const file = path.join(dir, name);
      const zip = createZip(file, '2026-12-27');
      zip.add('a/é.txt', Buffer.from('hello hello hello'));
      zip.add('empty.csv', Buffer.alloc(0));
      assert.throws(() => zip.add('empty.csv', Buffer.alloc(0)), /twice/);
      assert.throws(() => zip.add('../x', Buffer.alloc(0)), /not a path inside/);
      assert.equal(zip.close().entries, 2);
      return readFileSync(file);
    };
    const bytes = write('one.zip');
    assert.equal(createHash('sha256').update(bytes).digest('hex'), createHash('sha256').update(write('two.zip')).digest('hex'));
    const end = bytes.length - 22;
    assert.equal(bytes.readUInt32LE(end), 0x06054b50);
    assert.equal(bytes.readUInt16LE(end + 10), 2);
    const entry = bytes.readUInt32LE(end + 16);
    assert.equal(bytes.readUInt32LE(entry), 0x02014b50);
    const at = bytes.readUInt32LE(entry + 42);
    const nameLength = bytes.readUInt16LE(at + 26);
    assert.equal(bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8'), 'a/é.txt');
    const text = inflateRawSync(bytes.subarray(at + 30 + nameLength, at + 30 + nameLength + bytes.readUInt32LE(at + 18)));
    assert.equal(text.toString(), 'hello hello hello');
    assert.equal(bytes.readUInt32LE(at + 14), crc32(text));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('an upload of the combined files sends only the listed ones, and never over a published one', () => {
  const b = { name: 'civgraph-people-2026-12-28.csv', bytes: 5, sha256: 'a' };
  const file = { bytes: 5, sha256: 'a' };
  const none = () => null;
  assert.deepEqual(planBundlesUpload([b], () => file, none), { upload: [b.name], keep: [], refuse: [] });
  assert.deepEqual(planBundlesUpload([b], () => file, () => file), { upload: [], keep: [b.name], refuse: [] });
  assert.match(planBundlesUpload([b], none, none).refuse[0] || '', /not in the folder/);
  assert.match(planBundlesUpload([b], () => ({ bytes: 5, sha256: 'b' }), none).refuse[0] || '', /not the file the list names/);
  assert.match(planBundlesUpload([b], () => file, () => ({ bytes: 5, sha256: null })).refuse[0] || '', /another date/);
  const other = { ...b, name: 'civgraph-elections-2026-12-28.zip' };
  assert.deepEqual(planBundlesUpload([b, other], (name) => (name === b.name ? file : null), none).upload, [], 'one refused, none sent');
  assert.match(planBundlesUpload([{ ...b, name: 'manifest.json' }], () => file, none).refuse[0] || '', /not a dated bundle/);
});

test("a statistic's licence links to the licence, not to its publisher's copyright page", () => {
  assert.deepEqual(statisticLicence({ name: 'Open Government Licence v3.0', url: 'https://www.nisra.gov.uk/crown-copyright' }), { name: 'Open Government Licence v3.0', url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/' });
  assert.deepEqual(statisticLicence({ name: 'Public domain (a paper of 1901)', url: 'https://example.org' }), { name: 'Public domain' });
});

test('the records database is offered under its lasting name too, and no older snapshot is named', () => {
  const { version, files } = readFiles().records;
  const page = readFileSync('site/pages/downloads.html', 'utf8');
  const named = [...new Set([...page.matchAll(/civgraph-records-([0-9a-z]+)\.sqlite\.gz/g)].map((m) => m[1]))].sort();
  assert.deepEqual(named, [version, 'latest'].sort());
  for (const name of named) assert.ok(page.includes(files.find((f) => f.name === `civgraph-records-${name}.sqlite.gz`)?.sha256 || 'no checksum'), String(name));
});

// Read apart from the rule the page is made with: the site map holds the address of every map page
// Browse has, and the catalogue's source the maps it keeps out.
const openPages = new Set([...readFileSync('site/sitemaps/browse-maps.xml', 'utf8').matchAll(/(\/browse\/maps\/[^<]+)<\/loc>/g)].map((m) => String(m[1])));
const keptOut = new Set(/** @type {{ id: string }[]} */ (JSON.parse(readFileSync('data/catalogue/catalogue.source.json', 'utf8')).hidden).map((h) => h.id));
const pageOf = new Map(allMaps.map((m) => [m.id, `/browse/maps/${encodeURIComponent(String(m.slug || m.id))}`]));

test('every map the page offers has a page a visitor can open, and none is one the catalogue keeps out', () => {
  assert.ok(openPages.size > 2000);
  const offered = [...new Set([...body.matchAll(/href="(\/browse\/maps\/[^"#?]+)"/g)].map((m) => String(m[1])))];
  assert.deepEqual(offered.filter((page) => !openPages.has(page)), []);
  const closed = new Set([...keptOut].map((id) => pageOf.get(id)));
  assert.deepEqual(offered.filter((page) => closed.has(page)), []);
});

test("the maps in the combined files are the page's, each with a page a visitor can open", () => {
  const lists = readBundles().filter((b) => /^map/.test(b.kind));
  assert.deepEqual(lists.map((b) => b.kind), ['maps-cc-by-sa', 'map-files']);
  const { groups, confirmed } = catalogue.maps;
  const now = { 'maps-cc-by-sa': groups.filter((g) => g.key === 'CC BY-SA 4.0').flatMap((g) => g.maps), 'map-files': [...groups.flatMap((g) => g.maps), ...confirmed] };
  for (const { name, kind, maps } of lists) {
    assert.ok(maps?.length, `${name} has no list of its maps`);
    assert.deepEqual(maps.filter((id) => !openPages.has(pageOf.get(id) || '') || keptOut.has(id)), [], name);
    assert.deepEqual(maps, now[/** @type {keyof typeof now} */ (kind)].map((m) => m.id).sort(), `${name}: make it again`);
  }
});

test('a map is open when Browse has a page for it and the catalogue does not keep it out; so is a part of it', () => {
  const maps = [{ id: 'a', files: { fgb: 'x' } }, { id: 'hidden', hidden: true, files: { fgb: 'x' } }, { id: 'to-come', placeholder: true, files: { fgb: 'x' } }, { id: 'copy', files: { fgb: 'x' } }, { id: 'nothing-draws' }];
  const open = openMaps(maps, new Set(), new Set(['copy', 'part-copy']));
  assert.deepEqual(maps.map((m) => m.id).filter(open.map), ['a']);
  const parts = [{ id: 'p' }, { id: 'part-copy' }, { id: 'to-come' }, { id: 'q', hidden: true }];
  assert.deepEqual(open.parts(parts, false).map((v) => v.id), ['p']);
  assert.deepEqual(open.parts([{ id: 'part-copy' }], true), []);
  assert.deepEqual(open.parts([{ id: 'part-copy' }, { id: 'to-come' }], false).map((v) => v.id), ['part-copy'], "the map's only file");
});

test("a map's downloads are read as an address a format and as a list; the whole map is first, and in no ZIP that holds its parts", () => {
  const parts = [{ id: 'p1', label: 'Leinster', files: { fgb: url('leinster.fgb') } }, { id: 'p2', label: 'Munster', files: { fgb: url('munster.fgb') } }, { id: 'copy', label: 'Ulster', files: { fgb: url('copy.fgb') } }];
  const list = [
    { label: 'Leinster file', url: url('leinster.fgb'), type: 'FlatGeobuf' }, { label: 'Order', url: url('order.pdf'), type: 'PDF' }, { label: 'Copy', url: url('copy.fgb'), type: 'FlatGeobuf' },
    { label: 'Points', url: url('points.geojson'), type: 'GeoJSON' }, { label: 'Elsewhere', url: 'https://example.org/x.fgb', type: 'FlatGeobuf' }, { label: 'All of it', url: url('whole.fgb'), type: 'FlatGeobuf', whole: true },
  ];
  const maps = [{ id: 'm', name: 'm', licence: 'CC BY-SA 4.0', variants: parts, downloads: list, files: 3 }, { id: 'o', name: 'o', licence: 'CC BY-SA 4.0', downloads: { fgb: url('o.fgb') } }];
  const open = openMaps(maps, new Set(['m', 'o']), new Set(['copy']));
  const [group] = mapDownloads(maps, catalogueLicenceResolver(maps), open, new Set()).groups;
  const [m, o] = group?.maps || [];
  assert.deepEqual(m?.files.map((f) => [bucketKey(f.url), f.format, f.label, f.whole === true]), [
    ['data/maps/whole.fgb', 'FlatGeobuf', 'All of it', true], ['data/maps/leinster.fgb', 'FlatGeobuf', 'Leinster', false],
    ['data/maps/munster.fgb', 'FlatGeobuf', 'Munster', false], ['data/maps/points.geojson', 'GeoJSON', 'Points', false],
  ]);
  assert.deepEqual(o?.files.map((f) => f.url), [url('o.fgb')]);
  assert.deepEqual(zipFiles(m?.files || []).map((f) => f.label), ['Leinster', 'Munster', 'Points']);
  assert.equal(zipFiles((m?.files || []).slice(0, 1)).length, 1, 'a map with one file only keeps it');
});

test("no map file in an offered map's list of downloads is passed over", () => {
  const open = readOpenMaps();
  const offered = new Set([...catalogue.maps.groups.flatMap((g) => g.maps), ...catalogue.maps.confirmed].map((m) => m.id));
  const lists = allMaps.filter((m) => offered.has(m.id) && Array.isArray(m.downloads));
  assert.ok(lists.length > 50);
  const notMaps = new Set(['PDF', 'CSV']);
  for (const m of lists) {
    const have = new Set(mapFiles(m, open.parts).map((f) => f.url));
    const keptOutParts = new Set(/** @type {{ id: string, files?: { fgb?: string } }[]} */ (m.variants || []).filter((v) => keptOut.has(v.id)).map((v) => v.files?.fgb));
    for (const d of /** @type {{ url: string, type: string }[]} */ (m.downloads)) assert.ok(have.has(d.url) || notMaps.has(d.type) || REPLACED.has(d.url) || keptOutParts.has(d.url), `${m.id}: ${d.url}`);
  }
});
