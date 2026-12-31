// The Poor Law Union editions of 1851 to 1901 are partial (28 Dec 2026): ground whose union line of the date
// is not known is left out of the file, named in the change note, and given with its reason as a download of
// its own. The later editions need no blank. The three Dublin townlands that moved to South Dublin on
// 1 Apr 1902 are drawn in North Dublin before it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const maps = JSON.parse(readFileSync('data/database/maps.json', 'utf8')).maps;
const byId = new Map(maps.map((m) => [m.id, m]));
const nameOf = (url) => String(url || '').split('?')[0].split('/').pop();
const names = (m) => m.downloads.map((d) => nameOf(d.url));
const BLANKS = { 1851: 18, 1871: 17, 1881: 19, '1885-09-30': 19, '1886-09-30': 19, 1891: 18, '1891-09-30': 18, 1901: 12 };
const partial = Object.keys(BLANKS).map((ed) => [ed, byId.get(`plu-${ed}`)]);
const whole = ['plu-1911', 'plu-1921', 'plu-parts-1911', 'plu-parts-1921', 'plu-roi-1921-04-01', 'plu-ni-1921-04-01', 'plu-ni-1924-04-01'].map((id) => byId.get(id));

/** The places the change note names as left out. @param {string} note */
const leftOut = (note) => (/Not in this edition's file: ([^.]+)\./.exec(note)?.[1] || '').split(', ').filter(Boolean);

test('the editions of 1851 to 1901 are marked incomplete and point at the partial files', () => {
  for (const [ed, m] of partial) {
    assert.equal(m.incomplete, true, m.id);
    assert.ok(m.keywords.includes('incomplete'), m.id);
    assert.equal(nameOf(m.files.fgb), `Poor_Law_Unions_${ed}_2026-12-27_partial-traced.fgb`);
    assert.equal(names(m).filter((n) => n.endsWith('_not-drawn-traced.fgb')).length, 1, `${m.id} blank ground download`);
    for (const d of m.downloads.filter((x) => nameOf(x.url).endsWith('_partial-traced.fgb'))) assert.match(d.label, /partial/, m.id);
  }
  const parts = byId.get('plu-parts-1901');
  assert.equal(parts.incomplete, true);
  assert.equal(nameOf(parts.files.fgb), 'Poor_Law_Union_Parts_1901_2026-12-27_partial-traced.fgb');
});

test('each change note names every place left out, the same in our own record', () => {
  for (const [ed, m] of [...partial, ['1901', byId.get('plu-parts-1901')]]) {
    const named = leftOut(m.changeNote);
    assert.equal(named.length, BLANKS[ed], `${m.id}: ${named.join('; ')}`);
    assert.equal(new Set(named).size, named.length, m.id);
    assert.match(m.noteInFull, new RegExp(`Not in this edition's file: ${BLANKS[ed]} places, `), m.id);
    for (const place of named) assert.ok(m.noteInFull.includes(place.replace(/ \(Kildare\)$/, '')), `${m.id} ${place}`);
  }
});

test('a line traced with AI tools is said to be so, with its sheets', () => {
  const early = ['Carnbuck', 'Altnahinch', 'Brackagh', 'Coolnasillagh', 'Glasdrumman'];
  for (const [ed, m] of [...partial, ['1901', byId.get('plu-parts-1901')]]) {
    const said = /Older townland lines are traced with AI tools from the OSNI six-inch sheets: ([^.]+)\./.exec(m.changeNote)?.[1];
    assert.ok(said, m.id);
    for (const place of ['Cleggan', 'Islandderry', ...(ed === '1851' ? early : [])]) assert.match(said, new RegExp(`${place}[^;]*\\(County [^)]*sheets? \\d+[^)]*Edition [12]`), `${m.id} ${place}`);
    if (ed !== '1851') for (const place of early) assert.ok(!said.includes(place), `${m.id} ${place}`);
    assert.equal(names(m).filter((n) => n === 'Poor_Law_Unions_Traced_Lines_2026-12-27.fgb').length, 1, m.id);
    assert.ok(m.references.some((r) => /OSNI Open Data, six-inch map/.test(r.label) && /traced with AI tools/.test(r.note)), m.id);
  }
});

test('no edition is less partial than a later one: a place left out stays out back to 1881', () => {
  const set = (id) => new Set(leftOut(byId.get(id).changeNote));
  const order = ['plu-1881', 'plu-1885-09-30', 'plu-1886-09-30', 'plu-1891', 'plu-1891-09-30', 'plu-1901'];
  for (let i = 1; i < order.length; i += 1) {
    const earlier = set(order[i - 1]);
    for (const place of set(order[i])) assert.ok(earlier.has(place), `${place} in ${order[i]}, not in ${order[i - 1]}`);
  }
});

test('the editions from 1911 are whole', () => {
  for (const m of whole) {
    assert.equal(m.incomplete, undefined, m.id);
    assert.ok(!names(m).some((n) => /_partial|_not-drawn/.test(n)), m.id);
  }
});

test('every edition offers the printed source of each division, and no two editions share a file', () => {
  const seen = new Map();
  for (const m of [...partial.map(([, x]) => x), ...whole]) {
    if (!m.id.includes('parts')) assert.equal(names(m).filter((n) => n.startsWith('Poor_Law_Unions_Evidence_')).length, 1, m.id);
    const f = nameOf(m.files.fgb);
    assert.ok(!seen.has(f), `${f}: ${seen.get(f)} and ${m.id}`);
    seen.set(f, m.id);
  }
});

test('the Dublin transfer of 1902 and its order are cited in every edition before it', () => {
  for (const [, m] of partial) {
    assert.match(m.noteInFull, /Chapelizod, Conyngham Road and Longmeadows \(118 acres\) are in North Dublin Union/, m.id);
    assert.ok(m.references.some((r) => /30th report \(year to 31 Mar 1902\), p\. 72/.test(r.label)), m.id);
  }
});
