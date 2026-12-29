import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { INTERNAL_FIELDS, INTERNAL_NOTE, MAY_HOLD_NOTE, publicNote, publicText, publicValue } from '@civgraph/core/internal-notes.mjs';
import { createDatabase, TableWriter } from '@civgraph/loader/db.mjs';
import { internalNotesIn } from '@civgraph/loader/internal-notes-scan.mjs';

// No working note of Civgraph's in what the site and the records download make public (27 Dec 2026).

test('the job, who agreed and the path go; the facts, dates and sources of the note stay', () => {
  for (const [note, shown] of [
    ["Renamed from 'Tierkelly' to Tirkelly (19 Nov 2026, w19-tidy, the owner's decision 4 of 19 Nov 2026: a division filed under two spellings takes its official name)", "Renamed from 'Tierkelly' to Tirkelly (19 Nov 2026: a division filed under two spellings takes its official name)"],
    ["Party labels added from the newspaper reports cited (w41-council-parties, 4 Dec 2026): James Downing", 'Party labels added from the newspaper reports cited (4 Dec 2026): James Downing'],
    ['12,791 and 4 seats. (w48-roi-1974-99, Dec 2026).', '12,791 and 4 seats. (Dec 2026).'],
    ['p. 9 (page image, w19-bna-fix) does not print', 'p. 9 (page image) does not print'],
    ['the figure shown is kept (owner, 13 Dec 2026)', 'the figure shown is kept (13 Dec 2026)'],
    ['party table (PDF p. 56) gives. Owner approval of 12 Dec 2026 ("Proved ones"). (Houses of the Oireachtas)', 'party table (PDF p. 56) gives. (Houses of the Oireachtas)'],
    ['printed "F." (file note); new party added by apply.py (owner decision 2026-11-01) | CONFLICT: Civgraph-internal evidence gives UUP (x: UUP (T. J. Woods))', 'printed "F." (file note)'],
    ['Chief Electoral Officer (via the Internet Archive; copy in D:/civgraph-intake/x/y.pdf)', 'Chief Electoral Officer (via the Internet Archive)'],
    ['Civgraph party registry (supplied by repository owner, 2026-07-26)', 'Civgraph party registry'],
  ]) {
    assert.equal(publicNote(note), shown);
    assert.ok(!INTERNAL_NOTE.test(shown), shown);
  }
});

test('a text that is not a working note is left as it is', () => {
  for (const text of [
    "read from the register (the owner's PRONI photographs, 10 Nov 2026)", 'Farm owner', 'Owner-occupied households (Census 2021)',
    'a pub at 64 Main Street (Interest ended)', 'W19 bus stop', 'https://example.org/w3-a', 'approved by the Council (4 Dec 2026)',
  ]) assert.equal(publicNote(text), text);
});

test('fields for the owner only go, at any depth; what has none is the same value', () => {
  const map = { id: 'a', hiddenReason: 'x', parts: [{ licenceReview: 'y', name: 'b' }], generatedFrom: { intake: 'D:/civgraph-intake/x', year: 1 } };
  assert.deepEqual(publicValue(map), { id: 'a', parts: [{ name: 'b' }], generatedFrom: { year: 1 } });
  const clean = { id: 'a', list: [1, 'b'] };
  assert.equal(publicValue(clean), clean);
  assert.equal(publicText('{"id": "a"}'), '{"id": "a"}', 'its text is not written again');
});

/** A folder on somebody's computer: any drive letter, /home or /Users. Not the rule's own pattern. */
const FOLDER = /(?<![A-Za-z0-9%])[A-Za-z]:(?:\\|\/(?!\/))|(?<![\w./:-])\/(?:home|Users)\//;
/** @param {unknown} value @returns {string[]} every text in a record that names one */
const folders = (value) => (typeof value === 'string' ? [value].filter((v) => FOLDER.test(v))
  : value && typeof value === 'object' ? Object.values(value).flatMap(folders) : []);

test("a path on a computer goes, whatever the drive and whoever's it is; a web address stays", () => {
  assert.deepEqual(publicValue({ a: ['Z:/WIP_Staff/x.shp', 'b'], b: 'I:\\lca\\1.doc', c: '/home/me/x', d: '/Users/me/x', e: 'https://civgraph.net/home/x', f: 'data/maps/x.fgb', g: '/browse/maps/x' }),
    { a: ['b'], e: 'https://civgraph.net/home/x', f: 'data/maps/x.fgb', g: '/browse/maps/x' });
});

test('a citation gives the volume, its reference and the page or date, not the number of our photograph', () => {
  for (const [cited, shown] of [
    ['Register of Members, 1912-1973, "Bye-Elections" (PRONI LA/7/1/CA/1/3; Keep note "LA/7/1/CA/1/3 Part 2", photo 7); Irish News, 18 May 1928, p. 6', 'Register of Members, 1912-1973, "Bye-Elections" (PRONI LA/7/1/CA/1/3); Irish News, 18 May 1928, p. 6'],
    ["dated 26 May 1911 (PRONI LA/24/3/AD/1; the owner's photographs of 10 November 2026, frames 387 and 389)", 'dated 26 May 1911 (PRONI LA/24/3/AD/1)'],
  ]) assert.equal(publicNote(cited), shown);
  // An archive's own image numbers are how its scans are cited.
  const archive = 'Minutes of Limerick Corporation, 1 July 1961 (Limerick Archives, L/MIN/26, p. 75, image 461)';
  assert.equal(publicNote(archive), archive);
  // None in the data, whatever takes them out later (398 citations had one until 29 Dec 2026; check:internal-notes reads the built records).
  const { status, stdout } = spawnSync('git', ['grep', '-lIE', String.raw`Keep notes? |[Pp]hotos? #?[0-9]|[Pp]hoto numbers|photographs of [0-9]+ [A-Z][a-z]+ [0-9]+, frames? [0-9]`, '--', 'data/elections', 'data/elections-source', 'data/facts', 'data/offices'], { encoding: 'utf8' });
  assert.deepEqual([status, stdout], [1, '']);
});

test("three wordings of the last week of 2026 go too: an approval after a colon, a clause that only records one, and a job's name as a value", () => {
  assert.equal(publicNote('A label on the ballot (Court 1989). A page of its own, separate from that party: owner approval, 26 Dec 2026'),
    'A label on the ballot (Court 1989). A page of its own, separate from that party');
  assert.equal(publicNote("UK Parliamentary election, 1987: results (PDF p. 20); George Seawright's label of 1987 approved by the owner, 26 Dec 2026"),
    'UK Parliamentary election, 1987: results (PDF p. 20)');
  assert.equal(publicText('{"born":"1951-06-27","batch":"w64-papers"}'), '{"born":"1951-06-27"}');
  assert.deepEqual(publicValue({ jobs: ['w64-papers', 'W64 bus', 'w6-east'] }), { jobs: ['W64 bus', 'w6-east'] });
});

test("a cleaned document keeps its file's indentation and last line break", () => {
  assert.equal(publicText('{"hiddenReason":"x","id":"a"}\n'), '{"id":"a"}\n');
  assert.equal(publicText('{\n  "hiddenReason": "x",\n  "id": "a",\n  "list": [\n    1\n  ]\n}\n'), '{\n  "id": "a",\n  "list": [\n    1\n  ]\n}\n');
});

test('no public layer or map record names a folder on a computer', () => {
  const read = (/** @type {string} */ file) => JSON.parse(readFileSync(file, 'utf8'));
  const { layers, ...renderRest } = read('render/metadata/maps-test.json');
  const { maps, ...catalogueRest } = read('data/database/maps.json');
  assert.ok(layers.length > 1000 && maps.length > 1000);
  // As the loader writes each record (TableWriter), and so as /_api/layers and /_api/catalogue answer.
  for (const record of [...layers, ...maps, renderRest, catalogueRest]) {
    assert.deepEqual(folders(JSON.parse(publicText(JSON.stringify(record)))), [], record.id);
  }
  // Nor do the files themselves, two publishers' own attribute values included (28 Dec 2026).
  assert.deepEqual([...layers, ...maps].filter((r) => folders(r).length).map((r) => r.id), []);
});

test('the loader writes no working note, and the scan finds one that got in another way', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'civgraph-notes-'));
  const db = createDatabase(path.join(dir, 'records.sqlite'));
  const maps = new TableWriter(db, 'maps');
  const catalogue = JSON.parse(readFileSync('data/database/maps.json', 'utf8')).maps;
  const noted = catalogue.filter((/** @type {Record<string, unknown>} */ m) => INTERNAL_FIELDS.some((f) => f in m));
  assert.ok(noted.length > 0, 'maps.json holds notes for the owner to test with');
  noted.forEach((/** @type {{ id: string, name: string }} */ m, /** @type {number} */ ord) => maps.add({ map_id: m.id, name: m.name, hidden: 0, featured: 0, is_group: 0, ord, record: JSON.stringify(m) }));
  assert.deepEqual(internalNotesIn(db), []);
  assert.equal(db.prepare('SELECT count(*) AS n FROM maps').get()?.['n'], noted.length);
  db.prepare('UPDATE maps SET record = ? WHERE map_id = ?').run('{"hiddenReason":"x"}', noted[0].id);
  db.prepare('UPDATE maps SET name = ? WHERE map_id = ?').run('Counties (owner decision, 3 Dec 2026)', noted[0].id);
  assert.deepEqual(internalNotesIn(db).map((f) => [f.table, f.column, f.rows]), [['maps', 'name', 1], ['maps', 'record', 1]]);
  assert.ok(MAY_HOLD_NOTE.test('{"licenceReview":"x"}'));
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
