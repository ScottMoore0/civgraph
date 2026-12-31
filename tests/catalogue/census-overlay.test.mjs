// node --test tests/catalogue/census-overlay.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  classCounts, classIndexFor, fillCellText, fillColorExpression, joinRows, LICENCES, licenceFor, NO_DATA_FILL,
  overlayClasses, overlayFigures, overlayPartId, overlayParts, overlayRows, parseCsv, parseOverlayPartId, statisticFor, statisticNotes, statisticUnit
} from '@civgraph/map/census-overlay.mjs';

const entries = JSON.parse(readFileSync(new URL('../../data/database/data-entries.json', import.meta.url), 'utf8')).dataEntries;
const byId = (id) => entries.find((e) => e.id === id);

test('parseCsv reads quoted cells, doubled quotes and CRLF', () => {
  const { header, rows } = parseCsv('Geography,GeographyCode,Total\r\n"Abbey (Antrim, LGD)",N08000101,3354\r\n"Say ""hi""",N2,1\r\n');
  assert.deepEqual(header, ['Geography', 'GeographyCode', 'Total']);
  assert.equal(rows[0].Geography, 'Abbey (Antrim, LGD)');
  assert.equal(rows[1].Geography, 'Say "hi"');
  assert.equal(rows.length, 2);
});

test('every statistic has classes that cover its domain, each a distinct colour', () => {
  assert.ok(entries.length >= 87);
  for (const e of entries) {
    const classes = overlayClasses(e);
    assert.ok(classes.length >= 2, e.id);
    assert.equal(new Set(classes.map((c) => c.colour)).size, classes.length, `${e.id}: repeated colour`);
    assert.equal(classIndexFor(classes, e.domain[0] - 1e9), 0, e.id);
    assert.equal(classIndexFor(classes, e.domain[1] + 1e9), classes.length - 1, e.id);
  }
});

test('a decile is one class a value, labelled 1 to 10', () => {
  const classes = overlayClasses(byId('nimdm-2017-mdm-decile-sa'));
  assert.deepEqual(classes.map((c) => c.label), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
  assert.equal(classIndexFor(classes, 7), 6);
  // An average is not a scale of whole values, whatever its column is called.
  const size = overlayClasses({ id: 'x', geography: 'x', joinKey: 'x', valueColumn: 'ClassSize', domain: [20, 27], breaks: [22, 24] }, [21.5, 23.1, 26]);
  assert.deepEqual(size.map((c) => c.label), ['<22', '22–23.9', '24+']);
});

test('a percentage of 0 to 100 is ten classes of ten points', () => {
  const classes = overlayClasses(byId('data-2021-religion-catholic-ward'));
  assert.equal(classes.length, 10);
  assert.equal(classes[0].label, '<10%');
  assert.equal(classes[9].label, '90%+');
  assert.equal(classIndexFor(classes, 27.07), 2);
});

test('the fill expression matches tile codes to class colours, and leaves the rest unfilled', () => {
  const entry = byId('data-2021-religion-catholic-ward');
  const { rows } = parseCsv('Geography,GeographyCode,Total,Catholic,Catholic_pct\nAbbey,N08000101,3354,908,27.07\nB,N08000102,10,9,95\n');
  const joined = joinRows(entry, rows);
  assert.equal(joined.tileKey, 'WardCode');
  const expr = fillColorExpression(entry, joined, overlayClasses(entry, overlayFigures(entry, [joined])));
  assert.deepEqual(expr.slice(0, 2), ['match', ['to-string', ['get', 'WardCode']]]);
  assert.equal(expr.at(-1), NO_DATA_FILL);
  assert.deepEqual(expr[2], ['N08000101']);
  assert.deepEqual(expr[4], ['N08000102']);
});

test('a crosswalk joins a CSV key the tiles do not carry', () => {
  const entry = byId('data-population-change-1971-1981-ward1972');
  const { rows } = parseCsv('W72_ID,Geography,pop_1971_persons,pop_1981_persons,pop_change_pct\nfermanagh--garrison,GARRISON,1000,1100,10\nnowhere--x,X,1,1,0\n');
  const joined = joinRows(entry, rows, { tileKey: 'civ_fid', map: { 'fermanagh--garrison': 477 } });
  assert.equal(joined.tileKey, 'civ_fid');
  assert.ok(joined.byTileValue.has('477'));
  assert.deepEqual(joined.unmatched, ['nowhere--x']);
});

test('the details give the value, the count and the total it is a share of', () => {
  const s = statisticFor(byId('data-2021-religion-catholic-ward'), { Geography: 'Abbey', GeographyCode: 'N08000101', Total: '3354', Catholic: '908', Catholic_pct: '27.07' });
  assert.equal(s.valueText, '27.07%');
  assert.equal(s.summary, '908 of 3,354 usual residents');
  assert.equal(s.areaName, 'Abbey');
  const households = statisticFor(byId('data-2021-no-car-lgd'), { Geography: 'X', GeographyCode: 'N1', Total: '59460', NoCar: '9966', NoCar_pct: '16.76' });
  assert.equal(households.summary, '9,966 of 59,460 households');
});

test('a coded cell reads as its entry says, its column under the entry\'s label (the 1901 return, w62-1901-cork)', () => {
  const entry = byId('ireland-1901-electors-per-100-people-ded');
  const s = statisticFor(entry, { Geography: 'Rathfarnham', civ_fid: '338', Divisions_1901: 'Rathfarnham', Join: 'union-probable', Joined_with: 'Terenure', Valuation_pounds: '24398', Electors_per_100: '18.3', Flag: '' });
  assert.deepEqual(s.other.map((o) => [o.label, o.text]), [['Division in 1901', 'Rathfarnham'], ['1901 area', 'This division and Terenure, joined (probable)'], ['Valuation (£)', '24,398']]);
  const alone = statisticFor(entry, { Geography: 'Dungannon', civ_fid: '1', Join: 'together', Joined_with: '', Flag: 'as printed' });
  assert.deepEqual(alone.other.map((o) => o.text), ['Several 1901 divisions, joined', 'Figure as printed; unusually low']);
  assert.equal(fillCellText('A[ and {B}]', { B: 'x' }), 'A and x');
});

test('licences: the Northern Ireland bodies are OGL v3; Pobal, the CSO, figures joined with CSO figures and Phelim Birch’s are CC BY 4.0; the 1901 return is public domain', () => {
  // The National Archives' census returns of 1901 and 1911 are published by it under CC BY 4.0 (w64-returns; for the owner to confirm).
  const ccby = new Set(['Pobal', 'CSO', 'Phelim Birch', 'The National Archives, Ireland']);
  // The Local Government Board's return of 1901, a parliamentary paper (w62-1901-cork; the licence is for the owner to confirm),
  // and Harrison's report of 1972, printed by HMSO, whose Crown copyright ran out after 50 years (w64-harrison; the same).
  // And the printed censuses: the towns' figures of 1851-91, and the townlands' and parishes' of 1841-1911 read from the
  // CSO's scans, facts only (w64-townlands and w64-combined; the same). And the returns of about 1659, facts only from the
  // Commission's edition of 1939 (w68-census-1659; the same). And the return of electors and houses by constituency,
  // a parliamentary paper of 1894 (w67-census-seats; the same).
  // And the returns of families by religion of 1766, facts only from the articles that print them (w80-gaps).
  const publicDomain = new Set(['Local Government Board for Ireland', 'Local Government Boundaries Commissioner for Northern Ireland', 'Census of Ireland', 'Irish Manuscripts Commission', 'House of Commons', 'Irish House of Lords']);
  for (const e of entries) {
    const providers = [e.provider].flat();
    assert.equal(licenceFor(e).short, providers.some((p) => publicDomain.has(p)) ? 'Public domain' : providers.some((p) => ccby.has(p)) ? 'CC BY 4.0' : 'OGL v3.0', e.id);
  }
  assert.equal(licenceFor({ source: { title: 'CSO Census 2022, table F1001' } }), LICENCES.ccby);
  assert.equal(licenceFor({ source: { title: 'NISRA Census 2021' } }), LICENCES.ogl);
});

test('an area whose figure is blank in the table has no figure, not nought', () => {
  const entry = byId('data-2021-population-settlement');
  const withheld = statisticFor(entry, { Geography: 'MAGHERAVEELY', GeographyCode: 'N11000359', Population: '' });
  assert.deepEqual([withheld.missing, withheld.value, withheld.valueText], [true, null, '']);
  assert.match(entry.noFigureNote, /NISRA withholds the counts/);
  const given = statisticFor(entry, { Geography: 'CRAWFORDSBURN', GeographyCode: 'N11000566', Population: '632' });
  assert.deepEqual([given.missing, given.valueText], [false, '632']);
});

test('a categorical scale (Pobal) is one named class a value', () => {
  const classes = overlayClasses(byId('pobal-hp-2016-ed'));
  assert.equal(classes.length, 8);
  assert.equal(classes[0].label, '1 Extremely disadvantaged (below -30)');
  assert.equal(classIndexFor(classes, 4), 3);
  const s = statisticFor(byId('pobal-hp-2016-ed'), { CSOED: '14119', ED_NAME: "St. Helen's", HP_cat: '4', HP_rel: '-6.23' });
  assert.equal(s.areaName, "St. Helen's");
});

test('a statistic on several boundary maps: one set of classes, each area counted once', () => {
  const entry = {
    id: 'roi-2022-x-ed', geography: 'eds-2022', csv: 'data/census/derived/x.csv', joinKey: 'ED', csvKeyColumn: 'Code', valueColumn: 'X', unit: 'count', domain: [0, 100],
    parts: [{ geography: 'eds-connacht-2022' }, { geography: 'eds-munster-2022', joinKey: 'ED_ID' }, { geography: 'eds-ulster-2022', csv: 'data/census/derived/y.csv', csvKeyColumn: 'Key' }]
  };
  const parts = overlayParts(entry);
  assert.deepEqual(parts.map((p) => [p.csv.slice(-5), p.joinKey, p.csvKeyColumn]), [['x.csv', 'ED', 'Code'], ['x.csv', 'ED_ID', 'Code'], ['y.csv', 'ED', 'Key']]);
  const shared = parseCsv('Code,X\nA,1\nB,50\nC,\n').rows;
  const own = parseCsv('Key,X\nD,99\n').rows;
  const joins = parts.map((part, i) => joinRows(part, i < 2 ? shared : own));
  const figures = overlayFigures(entry, joins);
  assert.deepEqual(figures, [1, 50, 99]);
  const classes = overlayClasses(entry, figures);
  assert.equal(classCounts(figures, classes).reduce((a, b) => a + b, 0), 3);
  assert.equal(overlayParts(byId('data-2021-no-car-lgd')).length, 1);
  assert.deepEqual(parseOverlayPartId(overlayPartId(entry.id, 'eds-munster-2022')), { entryId: entry.id, geography: 'eds-munster-2022' });
  assert.equal(parseOverlayPartId(entry.id), null);
});

test('a place the map draws twice: counted and coloured once, and its second shape still answers a click', () => {
  const entry = { id: 'x', valueColumn: 'X', csvKeyColumn: 'Id', joinKey: 'OBJECTID', unit: 'count', domain: [0, 100], breaks: [10] };
  const joined = joinRows(entry, parseCsv('Id,X,Same_ground_as\n1,5,\n2,50,\n9,50,tl-offaly-2\n').rows);
  const figures = overlayFigures(entry, [joined]);
  assert.deepEqual(figures, [5, 50]);
  assert.equal(overlayRows([joined]).length, 2);
  const fill = JSON.stringify(fillColorExpression(entry, joined, overlayClasses(entry, figures)));
  assert.ok(fill.includes('["2"]') && !fill.includes('"9"'), fill);
  assert.equal(joined.byTileValue.get('9').X, '50');
});

test('a townland the map draws in pieces: each piece coloured with the figure of its one line, counted once', () => {
  const entry = { id: 'x', valueColumn: 'X', csvKeyColumn: 'Id', joinKey: 'OBJECTID', unit: 'count', domain: [0, 100], breaks: [10], tableColumns: ['Shared_with', 'X'] };
  const joined = joinRows(entry, parseCsv('Id,Geography,X,Same_ground_as,Part_of,Shared_with\n2,Beggarsbush,50,,,Part of Beggarsbush\n9,Part of Beggarsbush,,,tl-dublin-2,Beggarsbush\n8,Part of Elsewhere,,,tl-dublin-7,Elsewhere\n').rows);
  assert.deepEqual(overlayFigures(entry, [joined]), [50]);
  assert.equal(overlayRows([joined]).length, 1);
  assert.ok(JSON.stringify(fillColorExpression(entry, joined, overlayClasses(entry, [50]))).includes('["2","9"]'));
  const piece = statisticFor(entry, joined.byTileValue.get('9'));
  assert.deepEqual([piece.areaName, piece.value, piece.other], ['Part of Beggarsbush', 50, [{ column: 'Shared_with', label: 'Shared with', text: 'Beggarsbush' }]]);
  assert.equal(statisticFor(entry, joined.byTileValue.get('2')).other[0].text, 'Part of Beggarsbush');
});

test('a class that holds zero is grey, not the near-white of an area with no figure', () => {
  const classes = overlayClasses({ ...byId('data-population-change-1971-1981-ward1972'), breaks: [-7, -5, -3] }, [-8, -6, -4, -2, 1]);
  assert.equal(classes.at(-1).colour.toUpperCase(), '#BDBDBD');
});

test('a unit that opens the note goes on the legend, not in the notes', () => {
  const entry = { ...byId('data-2021-no-car-lgd'), legendNote: 'Percentage points. Shared ownership is not included.', noFigureNote: undefined };
  assert.equal(statisticUnit(entry), 'percentage points');
  assert.deepEqual(statisticNotes(entry), ['Shared ownership is not included.']);
  assert.deepEqual(statisticNotes({ legendNote: 'Percentage points.' }), []);
  assert.deepEqual(statisticNotes({ legendNote: 'Per cent.' }), []);
});

test('figures either side of zero take the change ramp, neutral at zero', () => {
  const classes = overlayClasses(byId('data-population-change-1971-1981-ward1972'), [-45, -25, -12, -3, 0, 4, 15, 31, 60]);
  const below = classes.filter((c) => c.max <= 0).length;
  assert.ok(below > 0 && below < classes.length);
  const red = (c) => parseInt(c.colour.slice(1, 3), 16) - parseInt(c.colour.slice(5, 7), 16);
  classes.forEach((c, i) => assert.ok(i < below ? red(c) > 0 : red(c) < 0, `${c.label} ${c.colour}`));
});
