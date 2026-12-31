import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { combinedDerivedFromLines, compactRowCreditLine, creditLine, creditMakers, derivedFromLines, derivedFromSources, makersNamed, mapCredit, mapCreditNames, mergedDerivedFromLines, peopleNamed, rowCreditGroups, rowCreditLine, shortRowCredit } from '@civgraph/core/credits.mjs';

// A layer built for Civgraph from other people's maps credits its builder as provider and says what it
// was derived from in sourceCredits; every place that shows the credit shows both (owner, 17 Nov 2026).

const PLU = 'Derived from the 1911 census District Electoral Division maps of Phelim Birch and Paddy Matthews';

test('the derived-from lines are picked out of the source credits, trimmed, each once', () => {
  assert.deepEqual(derivedFromLines(['Scott Moore', `  ${PLU} `, PLU, 'derived from  a map']), [PLU, 'derived from a map']);
  assert.deepEqual(derivedFromLines(['Hill Bagging', 'Copernicus DEM']), []);
  assert.deepEqual(derivedFromLines(undefined), []);
  assert.deepEqual(derivedFromLines('Derived from a string, not a list'), []);
  assert.deepEqual(derivedFromLines(['Derived fromage']), []);
  const EP = 'Assembled from Counties of Ireland by Tailte Éireann and OSNI';
  assert.deepEqual(derivedFromLines(['Tailte Éireann', 'OSNI', EP, 'Assembled']), [EP]);
  assert.deepEqual(mergedDerivedFromLines(['Scott Moore', PLU], undefined, [PLU]), [PLU]);
});

test('the credit line is the providers, then what the layer was derived from', () => {
  assert.equal(creditLine(['Scott Moore'], [PLU]),
    'Scott Moore; derived from the 1911 census District Electoral Division maps of Phelim Birch and Paddy Matthews');
  assert.equal(creditLine(['Scott Moore', 'Scott Moore', '', null], []), 'Scott Moore');
  assert.equal(creditLine(['OSNI', 'Tailte Éireann'], []), 'OSNI, Tailte Éireann');
  assert.equal(creditLine([], [PLU]), PLU);
  assert.equal(creditLine([], [PLU, 'Derived from OSNI townlands']), `${PLU}; derived from OSNI townlands`);
  assert.equal(creditLine(['Moore'], ['Derived from X'], { separator: ' / ' }), 'Moore; derived from X');
  assert.equal(creditLine([], []), '');
  assert.equal(creditLine(['Tailte Éireann'], ['Assembled from Counties of Ireland by Tailte Éireann']),
    'Tailte Éireann; assembled from Counties of Ireland by Tailte Éireann');
});

test('a row says the derived-from lines of its maps once', () => {
  const of = (/** @type {string} */ x) => `Derived from the ${x} District Electoral Division maps of Phelim Birch and Paddy Matthews`;
  assert.deepEqual(combinedDerivedFromLines([of('1 Apr 1921'), of('1911 census'), of('1907-12'), of('1907-12')]),
    ['Derived from the 1 Apr 1921, 1911 census and 1907-12 District Electoral Division maps of Phelim Birch and Paddy Matthews']);
  assert.deepEqual(combinedDerivedFromLines([of('1911 census'), of('1907-12')]),
    ['Derived from the 1911 census and 1907-12 District Electoral Division maps of Phelim Birch and Paddy Matthews']);
  const pm = "Derived from Paddy Matthews's 1926 District Electoral Division map";
  const both = `${pm} and the 3 May 1921 District Electoral Division map of Paddy Matthews and Phelim Birch`;
  assert.deepEqual(combinedDerivedFromLines([pm, both, pm]), [both]);
  assert.deepEqual(combinedDerivedFromLines(['Derived from OSNI townlands', pm]), ['Derived from OSNI townlands', pm]);
  assert.deepEqual(combinedDerivedFromLines([of('1911 census')]), [of('1911 census')]);
  const townlands = 'Derived from the townland boundaries of Tailte Éireann (CC BY 4.0) and OSNI (OGL)';
  assert.deepEqual(combinedDerivedFromLines([of('1 Apr 1921'), of('1911 census'), of('1907-12'), townlands, of('1907-12')]),
    ['Derived from the 1 Apr 1921, 1911 census and 1907-12 District Electoral Division maps of Phelim Birch and Paddy Matthews', townlands]);
  assert.deepEqual(combinedDerivedFromLines([townlands, of('1911 census'), of('1907-12')]),
    [townlands, 'Derived from the 1911 census and 1907-12 District Electoral Division maps of Phelim Birch and Paddy Matthews']);
  assert.deepEqual(combinedDerivedFromLines([]), []);
});

test('every map that credits its builder only and names its sources says what it was derived from', () => {
  const maps = JSON.parse(readFileSync('data/database/maps.json', 'utf8')).maps;
  const catalogue = JSON.parse(readFileSync('data/catalogue/catalogue.json', 'utf8'));
  const agent = JSON.parse(readFileSync('site/agent/maps-index.json', 'utf8'));
  const agentById = new Map(agent.maps.map((/** @type {{ id: string }} */ m) => [m.id, m]));
  const derived = maps.filter((/** @type {{ sourceCredits?: unknown }} */ m) => derivedFromLines(m.sourceCredits).length);
  assert.ok(derived.length >= 36, `maps with a derived-from credit: ${derived.length}`);
  for (const m of derived) {
    const lines = derivedFromLines(m.sourceCredits);
    // the catalogue document carries it for every map it lists
    if (catalogue.maps[m.id]) assert.deepEqual(catalogue.maps[m.id].derivedFrom, lines, `${m.id} catalogue derivedFrom`);
    assert.deepEqual(agentById.get(m.id)?.derivedFrom, lines, `${m.id} agent index derivedFrom`);
  }
  // the Poor Law Union maps credit the line makers by name since 27 Dec 2026, so another derived map stands here
  assert.match(catalogue.maps['admin-areas-1969-04-01'].derivedFrom[0], /^Derived from Paddy Matthews' district electoral division maps; assembled by Scott Moore/);
  assert.deepEqual(catalogue.maps['mep-2024'].derivedFrom, ['Assembled from Counties of Ireland by Tailte Éireann']);
});

test('a row of maps by different makers credits each maker with its own derived-from lines', () => {
  // The Administrative Areas row: Scott Moore's editions from Paddy Matthews's DED maps, and XrysD's own
  // 1966 edition, was "Scott Moore, XrysD; derived from Paddy Matthews' ..." (owner-approved fix, 27 Nov 2026).
  const pm = "Derived from Paddy Matthews' district electoral division maps; assembled by Scott Moore from DEDs";
  const sm = { provider: ['Scott Moore'], derivedFrom: [pm] };
  const groups = rowCreditGroups([{ ...sm, label: '1969 edition' }, { provider: ['XrysD'], label: '1966 edition' }, { ...sm, label: '1965 edition' }]);
  assert.deepEqual(groups, [{ provider: ['Scott Moore'], derivedFrom: [pm] }, { provider: ['XrysD'], derivedFrom: [], label: '1966 edition' }]);
  assert.equal(rowCreditLine({ provider: ['Scott Moore', 'XrysD'], derivedFrom: [pm], credits: groups }),
    "Scott Moore; derived from Paddy Matthews' district electoral division maps; assembled by Scott Moore from DEDs · XrysD (1966 edition)");
  // one maker (or none), or no mix of maps with and without a derived line: no groups, the row line as before
  assert.deepEqual(rowCreditGroups([sm, sm]), []);
  assert.deepEqual(rowCreditGroups([{ provider: ['OSNI'] }, { provider: ['Tailte Éireann'], label: '2019 edition' }]), []);
  assert.deepEqual(rowCreditGroups([sm, { provider: ['OSNI'], derivedFrom: ['Derived from OSNI townlands'] }]), []);
  assert.deepEqual(rowCreditGroups([]), []);
  assert.equal(rowCreditLine({ provider: ['Scott Moore'], derivedFrom: [pm] }), creditLine(['Scott Moore'], [pm]));
  assert.equal(rowCreditLine({}), '');
  // the same providers with and without a derived line are two groups; the providers are shown as the caller names them
  const two = rowCreditGroups([{ provider: ['CSO', 'OSNI'], derivedFrom: ['Derived from council maps'] }, { provider: ['CSO', 'OSNI'] }]);
  assert.equal(two.length, 2);
  assert.equal(rowCreditLine({ credits: two }, { name: (p) => p.toLowerCase() }), 'cso, osni; derived from council maps · cso, osni');
});

test('the catalogue rows whose maps have different makers carry their groups', () => {
  const catalogue = JSON.parse(readFileSync('data/catalogue/catalogue.json', 'utf8'));
  const row = (/** @type {string} */ id) => catalogue.series.find((/** @type {{ id: string }} */ s) => s.id === id);
  const admin = rowCreditLine(row('local-government-administrative-areas'));
  assert.match(admin, /^Scott Moore; derived from Paddy Matthews' .*; derived from XrysD's .* · XrysD \(1966 edition\) · Scott Moore; derived from Paddy Matthews' .* \(01 Apr 1930 edition\)$/);
  assert.doesNotMatch(admin, /XrysD; derived/);
  const nuts = row('census-nuts-2-regions');
  assert.ok(nuts.credits.length >= 3, 'the NUTS row: Tailte Éireann and OSNI, Tailte Éireann, the CSO and OSNI');
  assert.ok(nuts.credits.some((/** @type {{ provider: string[], derivedFrom: string[] }} */ g) => g.provider.join() === 'Tailte Éireann' && !g.derivedFrom.length));
});

// A collapsed catalogue row keeps the people its maps were derived from and drops the derived-from
// sentences that name only bodies; the opened row, the citation and Details keep rowCreditLine
// (owner's report, 28 Nov 2026, on the NUTS Regions row).
const PEOPLE = ['Phelim Birch', 'Paddy Matthews', 'Scott Moore', 'XrysD'];
const SHORT = /** @type {Record<string, string>} */ ({ 'Tailte Éireann': 'TÉ', 'Land & Property Services (OSNI)': 'LPS (OSNI)', 'Scott Moore': 'Moore', 'Paddy Matthews': 'Matthews', 'Phelim Birch': 'Birch' });
const short = (/** @type {string} */ p) => SHORT[p] || p;

test('the people a derived-from line names, each once, in its order, as whole names', () => {
  assert.deepEqual(peopleNamed([PLU], PEOPLE), ['Phelim Birch', 'Paddy Matthews']);
  assert.deepEqual(peopleNamed(["Derived from Paddy Matthews' maps; assembled by Scott Moore, with Scott Moore's research"], PEOPLE), ['Paddy Matthews', 'Scott Moore']);
  assert.deepEqual(peopleNamed(['Derived from the maps of Paddy Matthewson'], PEOPLE), []);
  assert.deepEqual(peopleNamed(['Derived from the council boundaries of Tailte Éireann and OSNI'], PEOPLE), []);
  assert.deepEqual(peopleNamed([PLU], []), []);
});

test('a collapsed row: its providers, and the people its maps were derived from, not the sentences', () => {
  // a derived line that names only bodies: the providers, each once, in the row's order
  const nuts = rowCreditGroups([
    { provider: ['Tailte Éireann', 'OSNI'], derivedFrom: ["Derived from the council boundaries of Tailte Éireann and the district boundaries of OSNI, with Eurostat's NUTS codes and names"] },
    { provider: ['Tailte Éireann'] },
    { provider: ['CSO', 'OSNI'], derivedFrom: ['Derived from the council boundaries of the CSO and the district boundaries of OSNI'] },
  ]);
  assert.equal(nuts.length, 3);
  assert.equal(compactRowCreditLine({ credits: nuts }, { name: short, people: PEOPLE }), 'TÉ, OSNI, CSO');
  assert.equal(compactRowCreditLine({ provider: ['Tailte Éireann', 'OSNI'], derivedFrom: ['Assembled from Counties of Ireland by Tailte Éireann and OSNI'] }, { name: short, people: PEOPLE }), 'TÉ, OSNI');
  // a person's maps: the people named, the group's own provider not said again, a one-map group's label kept
  const pm = "Derived from Paddy Matthews' district electoral division maps; assembled by Scott Moore from DEDs, with boundary changes from Scott Moore's research";
  const admin = rowCreditGroups([{ provider: ['Scott Moore'], derivedFrom: [pm], label: '1969 edition' }, { provider: ['XrysD'], label: '1966 edition' }, { provider: ['Scott Moore'], derivedFrom: [pm], label: '1965 edition' }]);
  assert.equal(compactRowCreditLine({ credits: admin }, { name: short, people: PEOPLE }), 'Moore; derived from Paddy Matthews · XrysD (1966 edition)');
  assert.equal(compactRowCreditLine({ provider: ['Scott Moore'], derivedFrom: [PLU, 'Derived from the townland boundaries of Tailte Éireann (CC BY 4.0) and OSNI (OGL)'] }, { name: short, people: PEOPLE }),
    'Moore; derived from Phelim Birch and Paddy Matthews');
  assert.equal(compactRowCreditLine({ provider: ['Scott Moore'], derivedFrom: ['Assembled from the DED maps of Paddy Matthews'] }, { people: PEOPLE }), 'Scott Moore; assembled from Paddy Matthews');
  // three people are listed with commas
  assert.equal(compactRowCreditLine({ provider: ['OSNI'], derivedFrom: ['Derived from maps of Phelim Birch, Paddy Matthews and Scott Moore'] }, { people: PEOPLE }), 'OSNI; derived from Phelim Birch, Paddy Matthews and Scott Moore');
  // no people known, or none named: the providers alone; a row with no derived line is unchanged
  assert.equal(compactRowCreditLine({ provider: ['Scott Moore'], derivedFrom: [PLU] }, { name: short }), 'Moore');
  assert.equal(compactRowCreditLine({ provider: ['OSNI', 'Tailte Éireann', 'Paddy Matthews'] }, { name: short, people: PEOPLE }), rowCreditLine({ provider: ['OSNI', 'Tailte Éireann', 'Paddy Matthews'] }, { name: short }));
  assert.equal(compactRowCreditLine({}), '');
});

test('every catalogue row and map keeps, collapsed, each person its full credit names as a source', () => {
  const catalogue = JSON.parse(readFileSync('data/catalogue/catalogue.json', 'utf8'));
  const registry = JSON.parse(readFileSync('data/registries/providers.json', 'utf8')).providers;
  const people = registry.filter((/** @type {{ person?: boolean }} */ p) => p.person).flatMap((/** @type {{ name: string, aliases?: string[] }} */ p) => [p.name, ...(p.aliases || [])]);
  assert.ok(people.includes('Paddy Matthews') && people.includes('Phelim Birch'));
  /** @param {{ provider?: string[], derivedFrom?: string[], credits?: import('@civgraph/core/credits.mjs').RowCreditGroup[] }} row @param {string} what */
  const check = (row, what) => {
    const compact = compactRowCreditLine(row, { people });
    const groups = row.credits?.length ? row.credits : [{ provider: row.provider || [], derivedFrom: row.derivedFrom || [] }];
    for (const g of groups) for (const p of peopleNamed(g.derivedFrom, people)) assert.ok(compact.includes(p), `${what}: ${p} is kept in "${compact}"`);
    for (const p of groups.flatMap((g) => g.provider)) assert.ok(compact.includes(p), `${what}: provider ${p}`);
    return compact;
  };
  for (const s of catalogue.series) check(s, s.id);
  for (const [id, m] of Object.entries(catalogue.maps)) check(/** @type {{ provider?: string[], derivedFrom?: string[] }} */ (m), id);
  const row = (/** @type {string} */ id) => catalogue.series.find((/** @type {{ id: string }} */ s) => s.id === id);
  assert.equal(compactRowCreditLine(row('census-nuts-2-regions'), { name: short, people }), 'Birch, TÉ, LPS (OSNI), CSO');
  assert.equal(compactRowCreditLine(row('local-government-administrative-areas'), { name: short, people }), 'Moore; derived from Paddy Matthews and XrysD · XrysD (1966 edition) · Moore; derived from Paddy Matthews (01 Apr 1930 edition)');
});

test("a row's own short credit is its collapsed line; without one the compact credit stands", () => {
  const row = { provider: ['Scott Moore', 'XrysD'], derivedFrom: ["Derived from Paddy Matthews' maps"] };
  assert.equal(shortRowCredit({ ...row, credit: ' Moore, XrysD, Matthews ' }), 'Moore, XrysD, Matthews');
  assert.equal(shortRowCredit({ ...row, credit: '  ' }, { people: ['Paddy Matthews'] }), compactRowCreditLine(row, { people: ['Paddy Matthews'] }));
  assert.equal(shortRowCredit(row, { people: ['Paddy Matthews'] }), compactRowCreditLine(row, { people: ['Paddy Matthews'] }));
  // Rural and Urban Districts carries the owner's credit (21 Dec 2026); its full credit is unchanged.
  const catalogue = JSON.parse(readFileSync('data/catalogue/catalogue.json', 'utf8'));
  const admin = catalogue.series.find((/** @type {{ id: string }} */ s) => s.id === 'local-government-administrative-areas');
  assert.equal(admin.name, 'Rural and Urban Districts');
  assert.equal(shortRowCredit(admin), 'Moore, XrysD, Matthews');
  assert.match(rowCreditLine(admin), /^Scott Moore; derived from Paddy Matthews' /);
});

test('a map has one credit wherever it is shown: names alone, its creator and everyone its lines were derived from', () => {
  // The owner's rule of 26 Dec 2026: names on the map, every source in one list on the Details page.
  const makers = creditMakers([['Scott Moore'], ['Paddy Matthews'], ['Phelim Birch'], ['CSO', 'Central Statistics Office'], ['Land & Property Services'], ['Land & Property Services (OSNI)'], ['Tailte Éireann']]);
  const paddy = "Derived from Paddy Matthews' district electoral division maps; assembled by Scott Moore from DEDs";
  assert.equal(mapCredit({ creator: 'Scott Moore', provider: ['Scott Moore'], derivedFrom: [paddy] }, makers), 'Scott Moore, Paddy Matthews');
  assert.equal(mapCredit({ provider: ['Scott Moore'], derivedFrom: [PLU, 'Derived from the townland boundaries of Tailte Éireann (CC BY 4.0) and OSNI (OGL)'] }, makers),
    'Scott Moore, Phelim Birch, Paddy Matthews, Tailte Éireann, Land & Property Services (OSNI)', 'in the order the lines name them, OSNI by its own name');
  assert.equal(mapCredit({ provider: ['Scott Moore'], derivedFrom: ['Derived from the Wards map of the same date'] }, makers), 'Scott Moore');
  assert.equal(mapCredit({ creator: 'Central Statistics Office', provider: ['CSO'], derivedFrom: ['Derived from the council boundaries of the CSO'] }, makers), 'Central Statistics Office', 'nobody twice, by whichever name');
  assert.equal(mapCredit({ provider: ['CSO', 'Land & Property Services (OSNI)'], derivedFrom: ["Assembled from OSNI's Largescale Boundaries NI Outline"] }, makers), 'CSO, Land & Property Services (OSNI)');
  assert.deepEqual(mapCreditNames({ provider: [' CSO ', '', null, 'CSO'] }, makers), ['CSO']);
  assert.equal(mapCredit({}, makers), '');
  // whole names only, and the longest of two that overlap
  assert.deepEqual(makersNamed(['Derived from maps of Paddy Matthewson and OSNIX'], makers), []);
  assert.deepEqual(makersNamed(['Derived from Land & Property Services (OSNI) boundaries'], makers), ['Land & Property Services (OSNI)']);
  assert.deepEqual(derivedFromSources(['Scott Moore', paddy]), [{ label: paddy }], 'the line itself goes to the sources, word for word');
});
