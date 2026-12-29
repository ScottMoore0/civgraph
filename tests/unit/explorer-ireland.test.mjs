import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { baronyTable, countyTable, differenceRows, figure, placeTable } from '../../scripts/ingest/census/explorer-ireland.mjs';
import { baronyLabel, baronyLines, corrected, parishLines } from '../../scripts/ingest/census/density-1821-1831.mjs';

const file = (name) => parseCsv(readFileSync(`scripts/ingest/census/explorer/ireland-1821-1831-${name}.csv`, 'utf8')).rows;
const readings = file('counties');
const baronies = file('baronies');
const rows = file('rows');
const printed = file('printed-differences');
const areas = { barony: file('barony-areas'), parish: file('parish-areas') };
const entries = JSON.parse(readFileSync('data/database/data-entries/history-1821-1831.json', 'utf8')).dataEntries;

test('1821 and 1831: 40 counties, 4 provinces and Ireland, adding up as printed', () => {
  for (const [year, measures, ireland] of [[1821, 7, '6801827'], [1831, 10, '7767401']]) {
    const t = countyTable(readings, year);
    assert.equal(t.areas.length, 45);
    assert.equal(t.measures.length, measures);
    assert.equal(t.csv.trim().split('\n').find((l) => l.startsWith('Ireland,')).split(',')[1], ireland);
  }
});

test('the five figures a county page prints differently are listed, not changed', () => {
  assert.deepEqual([1821, 1831].flatMap((y) => countyTable(readings, y).differences.map((d) => [d.year, d.area, d.used, d.countyPage])), [
    [1821, 'Antrim', 1625, 1515], [1821, 'Antrim', 43, 153],
    [1821, 'Down', 63621, 63631], [1821, 'Down', 24, 23], [1831, "Queen's County", 23783, 23873]]);
});

test('the errata page of the 1821 abstract is followed: with it the provinces make Ireland exactly', () => {
  const at = (area, measure) => readings.find((r) => r.census === '1821' && r.area === area && r.measure === measure).reading_a;
  assert.deepEqual([at('Dublin City', 'houses_uninhabited'), at('Leinster', 'houses_uninhabited'), at('Cork', 'houses_inhabited'), at('Munster', 'houses_inhabited')], ['796', '9080', '103279', '306995']);
});

test('a reading that differs, a missing figure or a missed total stops the build', () => {
  const change = (patch) => readings.map((r) => (r.census === '1831' && r.area === 'Donegal' && r.measure === 'persons' ? { ...r, ...patch } : r));
  assert.throws(() => countyTable(change({ reading_b: '289148' }), 1831), /two readings differ/);
  assert.throws(() => countyTable(change({ reading_a: '289148', reading_b: '289148' }), 1831), /add up to/);
  assert.throws(() => countyTable(readings.filter((r) => !(r.area === 'Donegal' && r.measure === 'persons')), 1831), /missing/);
});

test('the baronies: 303 and 302, each the sum of its rows and all of them the sum of its county, but for the listed figures', () => {
  assert.deepEqual([1821, 1831].map((y) => baronyTable(baronies, rows, readings, printed, y).areas.length), [303, 302]);
  assert.throws(() => baronyTable(baronies, rows, readings, [], 1831), /the parts add up to/);
  const wrong = baronies.map((b) => (b.census === '1831' && b.barony === 'Kilmacrenan' ? { ...b, persons: '66673' } : b));
  assert.throws(() => baronyTable(wrong, rows, readings, printed, 1831), /Kilmacrenan persons/);
  // Every other figure listed is one the book has and the table has not.
  assert.ok(printed.every((d) => d.used !== d.printed));
  assert.ok(differenceRows(printed, 1831, 'barony').some((r) => r[0] === 'Athlone, Roscommon' && r[3] === 52865));
});

test('no two baronies of a county share their people, males and females, as 36 pairs did in the first reading', () => {
  const seen = new Map();
  for (const b of baronies) {
    const key = [b.census, b.county, b.persons, b.males, b.females].join('|');
    assert.ok(!seen.has(key), `${b.census} ${b.county}: ${seen.get(key)} and ${b.barony}`);
    seen.set(key, b.barony);
  }
  const people = (y, name) => baronies.find((b) => b.census === y && b.barony === name).persons;
  assert.deepEqual([people('1831', 'Kilmacrenan'), people('1831', 'Raphoe')], ['71598', '66673']);
});

test('the right-hand pages: the occupations of each barony add up as printed', () => {
  const off = [];
  for (const b of baronies) {
    const n = (m) => Number(b[m]);
    if (b.census === '1821') {
      assert.equal(n('persons_agriculture') + n('persons_trade_manufactures_handicraft') + n('persons_other'), n('persons_occupied'), b.barony);
      assert.equal(n('pupils_male') + n('pupils_female'), n('pupils'), b.barony);
    } else {
      const sum = ['occupiers_employing', 'occupiers_not_employing', 'agricultural_labourers', 'manufacture', 'retail_trade_handicraft', 'capitalists_professional', 'other_labourers', 'other'].reduce((t, m) => t + n(`men_20_${m}`), 0) + n('servants_male_20');
      if (sum !== n('men_20')) off.push([b.barony, n('men_20'), sum]);
    }
  }
  assert.deepEqual(off, [['Kells Upper', 4280, 5280], ['Slane Lower', 2406, 1406]]); // misprints of the book, printed twice
});

test('the parishes and towns: every row of the book once, and a figure that could not be read is blank', () => {
  for (const [year, count] of [[1821, 3233], [1831, 3793]]) {
    const t = placeTable(rows, year);
    assert.equal(t.areas.length, count);
    assert.equal(new Set(t.areas).size, count);
  }
  const blank = rows.flatMap((r) => ['persons', 'males', 'females', 'families', 'houses_inhabited', 'houses_uninhabited', 'houses_building'].filter((m) => figure(r[m]) === null).map((m) => [r.census, r.name, m]));
  assert.deepEqual(blank, [['1831', 'Myross', 'houses_building'], ['1831', 'Trory', 'houses_uninhabited'], ['1831', 'Abbey', 'males']]);
});

test('the density tables: each area once, its people those of the printed rows, and no row in two areas', () => {
  for (const entry of entries) {
    const [level, year] = [entry.areaType === 'Barony' ? 'barony' : 'parish', entry.year];
    const { header, rows: lines } = parseCsv(readFileSync(entry.csv, 'utf8'));
    for (const column of [entry.valueColumn, entry.csvKeyColumn, ...entry.tableColumns]) assert.ok(header.includes(column), `${entry.id}: no column ${column}`);
    assert.equal(new Set(lines.map((r) => r[entry.csvKeyColumn])).size, lines.length, entry.id);
    const made = level === 'barony' ? baronyLines(areas.barony, baronies, rows, year) : parishLines(areas.parish, corrected(rows, file('corrections')), year);
    assert.deepEqual(lines.map((r) => header.map((h) => r[h])), made.slice(1).map((l) => l.map(String)));
    const used = areas[level].filter((a) => a.census === String(year)).flatMap((a) => (level === 'barony' ? a.baronies.split(';').filter(Boolean) : a.rows.split(' ')));
    assert.equal(new Set(used).size, used.length, entry.id);
    assert.ok(lines.every((r) => Number(r[entry.valueColumn]) > 0), entry.id);
  }
  // Conwall is in Kilmacrenan and Raphoe: both parts, and Letterkenny town.
  const conwall = parseCsv(readFileSync('data/census/derived/ireland-1831-parish-2026-12-29-2.csv', 'utf8')).rows.find((r) => r.Geography === 'Conwal');
  assert.equal(conwall.Population_1831, String(8713 + 2098 + 2168));
});

test('a slip of the press is corrected only where the males and females, and the total of the barony, prove the figure used', () => {
  for (const c of file('corrections')) {
    const row = rows.find((r) => r.census === c.census && r.row === c.row);
    assert.equal(row.persons, c.printed);
    assert.equal(Number(row.males) + Number(row.females), Number(c.used));
    const same = (r) => r.census === row.census && r.county === row.county && r.barony === row.barony;
    const others = rows.filter((r) => same(r) && r.row !== row.row).reduce((sum, r) => sum + Number(r.persons), 0);
    assert.equal(Number(baronies.find(same).persons) - others, Number(c.used));
    assert.deepEqual([c.males_and_females, c.barony_total_less_other_rows], [c.used, c.used]);
  }
  assert.throws(() => corrected(rows, [{ census: '1831', row: '4.32', measure: 'persons', printed: '1', used: '2' }]), /the reading is not 1/);
});

test('no parish is shown on its name alone, each printed row is used once, and parishes counted together share a figure', () => {
  for (const year of ['1821', '1831']) {
    const lines = areas.parish.filter((a) => a.census === year);
    for (const key of ['rows', 'area_id']) {
      const ids = lines.flatMap((a) => a[key].split(key === 'rows' ? ' ' : ';'));
      assert.equal(new Set(ids).size, ids.length, `${year} ${key}`);
    }
    assert.deepEqual(lines.filter((a) => a.shown === 'yes' && /name/.test(a.matched_by)), []);
    assert.ok(lines.filter((a) => a.shown === 'yes').flatMap((a) => a.area_id.split(';')).length > (year === '1821' ? 2100 : 2200));
  }
  // The census counted Barnane, Killoskehan and Burrisnafarney (775, 601 and 501 people in the books after it) as Barnane.
  const barnane = areas.parish.find((a) => a.census === '1831' && a.map_names.startsWith('Barnane'));
  assert.equal(barnane.map_names, 'Barnane-Ely;Killoskehan;Borrisnafarney');
});

test('1821 and 1831: a printed row is with the parish whose ground it is, not the one its place in the list or its name suggests', () => {
  const at = (census, names) => areas.parish.filter((a) => a.census === census && a.map_names === names);
  const people = (census, names) => at(census, names).map((a) => a.rows.split(' ').reduce((sum, row) => sum + Number(rows.find((r) => r.census === census && r.row === row).persons), 0));
  for (const [census, names, figure] of [
    // Carrick-on-Bannow is in Bannow; Kilcommon in Erris had been given Kilcummin's row; Dungarvan lacked a part.
    ['1831', 'Bannow', 2188], ['1831', 'Carrick', 1054], ['1831', 'Kilcommon', 13667], ['1831', 'Kilcummin', 2653], ['1831', 'Dungarvan', 12450],
    ['1821', 'Bannow', 2047], ['1821', 'Carrick', 956], ['1821', 'Kilcommon', 10320], ['1821', 'Kilcummin', 2315], ['1821', 'Dungarvan', 10142],
    // The Grange of Doagh is with Ballyeaston in both years; St Doulagh's is in the Balgriffin of the map (the Gazetteer's 604).
    ['1831', 'Ballycor;Grange of Doagh;Rashee', 5892], ['1821', 'Ballycor;Grange of Doagh;Rashee', 5290], ['1831', 'Balgriffin', 604],
    // The census prints a row of Whitechurch twice, and Tara Hill apart from Kilkevin: its own notes give the whole parishes.
    ['1831', 'Whitechurch', 2856], ['1831', 'Kilcavan;Kiltennell', 2593 + 471 + 1137],
    // A place counted apart is with the parish its ground is in: Rossnowlough, Desart (Desertserges by another name), East Passage, Old Abbey.
    ['1831', 'Drumhome', 8501 + 1006], ['1821', 'Desertserges', 4932 + 1779], ['1821', 'Kill St. Nicholas', 1459 + 288], ['1821', 'Inishkenny', 1074 + 228], ['1821', 'Killeely', 1008 + 278 + 26],
    // Portlaw is counted in Guilcagh in one census and drawn in Clonagam: together.
    ['1821', 'Clonagam;Guilcagh', 2407], ['1831', 'Clonagam;Guilcagh', 3700], ['1821', 'Forgney;Noughaval', 2374 + 2326 + 1440],
    // Notes in the 1821 census: Clones takes in Ballytraboyne, Kilgeever Inishbofin, and part of Myshall is counted in Fennagh.
    ['1821', 'Clones', 20167], ['1821', 'Inishbofin;Kilgeever', 10243], ['1821', 'Ardoyne;Fennagh;Myshall', 6911],
    // The Commissioners of 1834 divide the same total in another way: 5,218 and 1,491.
    ['1831', 'Killea;Templemore', 5218 + 1491], ['1831', 'Killowen', 928 + 1978],
    // Aghiart is Ballynakill by another name (note in the 1821 census), and Moony is Mowney alone; Tullow in Rathdown is Tully.
    ['1821', 'Ballynakill', 1239], ['1831', 'Ballynakill', 1630], ['1831', 'Mowney', 390], ['1831', 'Tully', 1385], ['1821', 'Dunsany', 233], ['1831', 'Dunsany', 291],
    // Two parishes of Kilcoleman in Mayo: one in Clanmorris (the census's note: 8,391), one in Costello and in Coolavin, Sligo (5,427).
    ['1831', 'Kilcolman', 8391], ['1831', 'Kilcolman', 5427], ['1821', 'Kilcolman', 5128 + 1297], ['1821', 'Kilcolman', 2207 + 827 + 1106],
    // The "Clone" of Galmoy is Rathbeagh (Lewis: 736); Sheffin was returned with Balleen (Lewis, the Parliamentary Gazetteer).
    ['1831', 'Rathbeagh', 736], ['1821', 'Rathbeagh', 929], ['1831', 'Balleen;Coolcashin;Sheffin', 1629], ['1821', 'Balleen;Coolcashin;Sheffin', 1473],
    // Counted with a neighbour: Lewis and the First Report on Public Instruction (1835) print the parts, and they add up to the census figure.
    ['1831', 'Athnid;Rahelty;Shyane', 1174 + 253 + 313], ['1831', 'Cloneen;Isertkieran', 1680 + 416], ['1831', 'Baptistgrange;Donaghmore', 771 + 456], ['1831', 'Kiltegan;Lisronagh', 190 + 981], ['1831', 'Oola;Tuoghcluggin', 2735 + 217],
    ['1831', 'Askeaton;Morgans;Tomdeely', 3799 + 470 + 430], ['1831', 'Bruree;Colmanswell', 3533 + 831], ['1831', 'Famma;Thomastown', 128 + 3054], ['1831', 'Owning;Tibberaghny;Whitechurch', 1281 + 283 + 778],
    ['1831', 'Grange of Inispollan;Grange of Layd;Layd', 155 + 444 + 4056], ['1831', 'Glenbane;Lattin', 1430], ['1831', 'Kilcredane', 782],
    // Part of the borough of Athlone is bracketed with Kiltoom, not St. Peter's (the census's notes: 4,948 and 7,317).
    ['1831', 'Kiltoom', 4948], ['1831', 'St. Peter\'s', 7317],
    // The St. John's of Bantry barony is St. John's, Enniscorthy; the Wexford one is 260 and 2,758 in the town (the census's note: 3,018 in all).
    ['1831', 'St. John\'s, Enniscorthy', 636], ['1831', 'St. John\'s', 3018], ['1821', 'St. John\'s, Enniscorthy', 572],
  ]) assert.ok(people(census, names).includes(figure), `${census} ${names}`);
  // Parishes joined in one year for a boundary that moved are joined in the other.
  for (const names of ['Ardstraw;Urney', 'Currin;Drummully;Galloon', 'Clogher;Errigal Trough']) for (const census of ['1821', '1831']) assert.deepEqual(at(census, names).map((a) => a.shown), ['yes']);
  // Rows that hold more, or less, than the parish on the map show nothing in either year.
  for (const names of ['Killahan', 'Derrybrusk', 'Bailieborough']) for (const census of ['1821', '1831']) assert.ok(at(census, names).every((a) => a.shown === 'no'), `${census} ${names}`);
});

test('a parish that changed barony is counted with its ground: out of one barony, into one other at most', () => {
  for (const census of ['1821', '1831']) {
    const of = areas.barony.filter((a) => a.census === census);
    const home = new Map(rows.filter((r) => r.census === census).map((r) => [r.row, of.find((a) => a.baronies.split(';').includes(`${r.county}|${r.barony}`))]));
    const [added, less] = ['rows_added', 'rows_left_out'].map((k) => of.flatMap((a) => a[k].split(' ').filter(Boolean)));
    for (const list of [added, less]) assert.equal(new Set(list).size, list.length);
    for (const row of added) assert.ok(less.includes(row) || home.get(row).shown === 'no', `${census} ${row}: counted twice`);
    // Every printed barony is in the file once, so together they make the country.
    const total = of.flatMap((a) => a.baronies.split(';').filter(Boolean)).reduce((sum, key) => sum + Number(baronies.find((b) => b.census === census && `${b.county}|${b.barony}` === key).persons), 0);
    assert.equal(total, census === '1821' ? 6801827 : 7767401);
    const shown = baronyLines(areas.barony, baronies, rows, Number(census)).slice(1);
    assert.equal(shown.length, 334);
    // Kilculliheen is one parish, printed under Waterford city: the whole of it is the barony our map draws.
    assert.deepEqual(shown.find((l) => l[1] === 'Kilculliheen').slice(2, 5), ['Waterford City', 'Kilculliheen', census === '1821' ? '1085' : '1353']);
  }
  const idrone = baronyLines(areas.barony, baronies, rows, 1831).find((l) => l[1] === 'Idrone East');
  assert.deepEqual([idrone[3], idrone[4]], ['Idrone East − Clonegoose − Borris', String(19694 - 671 - 1723)]);
  assert.throws(() => baronyLines(areas.barony.map((a) => (a.map_names === 'IDRONE EAST' ? { ...a, rows_left_out: '40.31' } : a)), baronies, rows, 1831), /is not in Carlow/);
});

test('a barony named in capitals on the map reads as a name', () => {
  assert.deepEqual(['DECIES without DRUM', 'Belfast Upper', 'NORTH LIBERTIES'].map(baronyLabel), ['Decies without Drum', 'Belfast Upper', 'North Liberties']);
});
