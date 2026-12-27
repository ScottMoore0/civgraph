// The returns of about 1659 (Pender's edition): the statistics by barony and by parish
// (data/database/data-entries/history-1659.json), and the box a townland, parish, barony or county shows
// (packages/core/src/returns-1659.mjs), against the committed tables.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { filesOf, find1659, FOLDER_1659, QUOTATION_1659, target1659, TEXT_1659 } from '@civgraph/core/returns-1659.mjs';
import { returns1659Html } from '@civgraph/map/views/returns-1659.mjs';
import { statisticNoteFactsHtml } from '@civgraph/map/views/statistic-notes.mjs';
import { parseStringFile } from '../../scripts/i18n/string-files.mjs';
import { REPO_ROOT } from '@civgraph/config/node';

const read = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const table = (file) => parseCsv(read(file));
const index = JSON.parse(read(`${FOLDER_1659}/index.json`));
const county = (file) => JSON.parse(read(`${FOLDER_1659}/${file}.json`));
const all = index.files.map(county);
const entries = JSON.parse(read('data/database/data-entries/history-1659.json')).dataEntries;
/** What the box would show for a map's feature. */
const look = (map, properties) => { const target = target1659(map, properties); return find1659(target, index, filesOf(target, index).map((file) => all[file])); };

test('each statistic reads columns its table has, says what it cannot, and is blank where nothing was returned', () => {
  assert.equal(entries.length, 4);
  for (const entry of entries) {
    const { header, rows } = table(entry.csv);
    for (const column of [entry.valueColumn, entry.csvKeyColumn, ...entry.tableColumns, ...(entry.parts || []).map((part) => part.csvKeyColumn || entry.csvKeyColumn)]) assert.ok(header.includes(column), `${entry.id}: no column ${column}`);
    // The notes are the introduction's own words, and the rest are fields.
    if (entry.unit === 'density') assert.match(entry.legendNote, /^“the Tax .+” \(R\. C\. Simington, p\. iii\) “My own .+” \(S\. Pender, p\. v\)$/, entry.id);
    else assert.equal(entry.legendNote, QUOTATION_1659, entry.id);
    assert.match(entry.noFigureNote, /^Blank: no return/);
    assert.match(statisticNoteFactsHtml(entry, String), entry.areaType === 'Barony' ? /Combined figure<.*122 of 256 baronies.*Not on the map<.*Kinsale/ : /Combined figure<.*54 of 808 parishes/);
    // A return of nobody is not a figure the book has: a missing return is no row, or an empty cell.
    assert.ok(rows.every((row) => row.People === '' || Number(row.People) > 0), entry.id);
  }
});

test('the counties whose returns are lost have no figure on either map', () => {
  for (const file of ['barony', 'parish']) {
    const { rows } = table(entries.find((entry) => entry.csv.includes(`1659-${file}`)).csv);
    for (const lost of ['Cavan', 'Galway', 'Mayo', 'Tyrone', 'Wicklow']) assert.equal(rows.filter((row) => row.County === lost && row.People !== '').length, 0, `${file} ${lost}`);
  }
  assert.deepEqual(all.filter((c) => c.returns === 'none').map((c) => c.county).sort(), ['Cavan', 'Galway', 'Mayo', 'Tyrone', 'Wicklow']);
  assert.ok(all.filter((c) => c.returns === 'none').every((c) => !c.places.length && c.commissioners.length));
});

test('every place of the book is in the full table once, and their people come to 355,940', () => {
  const { rows } = table(`${FOLDER_1659}/places.csv`);
  assert.equal(rows.length, 17810);
  const people = rows.reduce((n, row) => n + Number(row.People || 0), 0);
  assert.equal(people, 355940);
});

test('a townland is found by its id and its name, never by its id alone', () => {
  const at = all.findIndex((c) => Object.keys(c.townlands).length);
  const [id, [name]] = Object.entries(all[at].townlands)[0];
  const map = `${index.files[at]}-townlands`;
  const found = find1659({ kind: 'townland', id, name, county: index.files[at] }, index, [all[at]]);
  assert.ok(found?.entries.length);
  assert.equal(find1659({ kind: 'townland', id, name: 'Somewhere Else', county: index.files[at] }, index, [all[at]]), null, map);
});

test('a barony has its figures, its places’ principal people and its surnames; one returned with others says so', () => {
  const [fid] = Object.entries(index.baronies).find(([, [file, unit]]) => (all[file].units[unit].today || []).length > 1);
  const found = look('baronies-all-ireland-ungeneralised', { civ_fid: Number(fid) });
  assert.match(found.entries.flatMap((entry) => entry.notes).join(' '), /^Combined figure: .+, .+/);
  const html = returns1659Html(found, 'https://data.example/places.csv');
  for (const words of [TEXT_1659.principal, TEXT_1659.surnames, 'the greatest caution', 'Séamus Pender']) assert.ok(html.includes(words), words);
  assert.doesNotMatch(html, /Simington|not Poll Tax Returns/, 'one quotation only');
});

test('every barony and parish on a map opens to the figure the map colours', () => {
  const baronies = table('data/census/derived/ireland-1659-barony.csv').rows.filter((row) => row.People !== '');
  for (const row of baronies) assert.ok(look('baronies-all-ireland', { civ_fid: row.civ_fid })?.entries.length, row.Geography);
  const parishes = table('data/census/derived/ireland-1659-parish-2026-12-26-2.csv').rows;
  for (const row of parishes) {
    for (const province of row.Province.toLowerCase().split(', ')) {
      const found = look(`civil-parishes-${province}`, { id: row.area_id, area_id: row.area_id });
      assert.equal(found?.entries[0]?.figures[0], Number(row.People), `${row.Geography}, ${row.County}, ${province}`);
    }
  }
});

test('a parish drawn on two provinces’ maps has one row, and its ground is counted once', () => {
  const { rows } = table('data/census/derived/ireland-1659-parish-2026-12-26-2.csv');
  assert.equal(new Set(rows.map((row) => row.area_id)).size, rows.length);
  // Finglas in King's County: 18 people on 2.86 km², drawn by both Leinster and Munster.
  const finglas = rows.find((row) => row.area_id === '2120');
  assert.deepEqual([finglas.Province, finglas.People, finglas.People_per_km2], ['Leinster, Munster', '18', '6.3']);
});

test('a return is on the parish its barony and its places say, not on another of the same name', () => {
  const { rows } = table('data/census/derived/ireland-1659-parish-2026-12-26-2.csv');
  const people = (id) => rows.find((row) => row.area_id === id)?.People;
  // Two parishes of one name in a county: Cullen, Kilmeen (Cork), Donaghmore (Meath), St. Margaret's (Wexford).
  assert.deepEqual(['1035', '1108', '2266', '1774'].map(people), ['150', '371', '190', '50']);
  assert.deepEqual(['1034', '1107', '2265', '1773'].map(people), [undefined, undefined, undefined, undefined]);
  // One return in each of two baronies: Dysert (Kerry), Clooney (Clare), Killukin (Roscommon).
  assert.deepEqual(['900', '899', '672', '673', '530', '529'].map(people), ['58', '32', '238', '54', '46', '164']);
  // Killinchy, returned in two baronies, once with Killyleagh; Killaney has no return.
  assert.deepEqual(['44', '45', '43'].map(people), ['888', '888', undefined]);
  // St. Kevin's of Dublin is not St. John's, and the liberties of Kinsale do not reach Killowen; Killea in Ikerrin keeps its own return.
  assert.deepEqual(['1927', '1101', '1377'].map(people), ['904', undefined, '143']);
  // Most of Arboe and Derryloran is in Tyrone, whose returns are lost.
  assert.deepEqual(['150', '163'].map(people), [undefined, undefined]);
});

test('a county has its baronies and its commissioners; one with no return says so and keeps the commissioners', () => {
  const down = look('counties-ireland', { COUNTY: 'DOWN' });
  assert.ok(down.units.length > 5 && down.commissioners.length);
  const mayo = returns1659Html(look('counties-ireland-1915', { COUNTY: 'MAYO' }), 'x.csv');
  assert.match(mayo, /Return: none for Mayo/);
  assert.match(mayo, /Poll-tax commissioners/);
  assert.doesNotMatch(mayo, /<td>0<\/td>/);
});

test('a map the returns are not about has no box; a place without a match says so', () => {
  assert.equal(target1659('lgd-2014', { civ_fid: 1 }), null);
  assert.match(returns1659Html(null, 'x.csv'), /No figure/);
});

test('what the book prints is escaped, and the box’s words are the keyed ones', () => {
  const evil = { kind: 'townland', entries: [{ title: '<b>x', where: '', settlers: 'English', irish: 'Irish', figures: [1, null, 1], names: '<i>', page: '1', notes: [] }], people: null, surnames: [], units: [], commissioners: [], county: 'Down', returns: 'whole' };
  const html = returns1659Html(evil, 'x.csv');
  assert.doesNotMatch(html, /<b>x|<i>/);
  assert.match(html, /<td>No figure<\/td>/);
  const { rows } = parseStringFile(read('data/i18n/strings/app.txt'), { where: 'app.txt', languages: ['en', 'ga', 'sco'], source: 'en' });
  const keyed = new Map(rows.filter((row) => row.key).map((row) => [row.key, row.text.en]));
  for (const [key, words] of Object.entries(TEXT_1659)) assert.equal(keyed.get(`map.returns_1659.${key}`), words);
});
