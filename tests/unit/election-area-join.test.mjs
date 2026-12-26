// Joining election results to map areas (packages/map/src/election/area-join.mjs). Owner, 29 Nov
// 2026: with Belfast's Victoria ward open in the pre-1973 Northern Ireland local elections, the
// Victoria ward of Newtownards was coloured the same, though it had no election. Same-named areas of
// different councils must never share a result: the map joins by the tiles' feature id.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  areaMatchInput,
  areaStyleExpressions,
  featureIdText,
  itemByAddressKey,
  itemForFeature,
  markSharedFeatureNames,
  qualifiedAreaKeys,
  resultAreaKeys,
  resultForFeature,
  resultMatchExpression,
  sharedAreaKeys
} from '@civgraph/map/election/area-join.mjs';
import { mergeMatchExpressions } from '@civgraph/map/election-groups.mjs';

/**
 * Evaluate the match expressions these functions build (the subset they use: match, to-string,
 * get, coalesce, concat) against a feature's properties, as MapLibre would.
 * @param {unknown} expression
 * @param {Record<string, unknown>} props
 * @returns {unknown}
 */
function evaluate(expression, props) {
  if (!Array.isArray(expression)) return expression;
  const [op, ...args] = expression;
  if (op === 'get') return props[/** @type {string} */ (args[0])] ?? null;
  if (op === 'to-string') {
    const value = evaluate(args[0], props);
    return value === null || value === undefined ? '' : String(value);
  }
  if (op === 'coalesce') {
    for (const arg of args) {
      const value = evaluate(arg, props);
      if (value !== null && value !== undefined) return value;
    }
    return null;
  }
  if (op === 'concat') return args.map((arg) => evaluate(arg, props)).join('');
  if (op === 'match') {
    const input = evaluate(args[0], props);
    for (let i = 1; i < args.length - 1; i += 2) {
      const labels = Array.isArray(args[i]) ? args[i] : [args[i]];
      if (labels.includes(input)) return evaluate(args[i + 1], props);
    }
    return evaluate(args[args.length - 1], props);
  }
  throw new Error(`unexpected operator ${op}`);
}

// Two Victoria wards, both in County Down, as the 1930 DED tiles carry them (civ_fid is the id).
const BELFAST_VICTORIA = { civ_fid: 213, ED_NAME: 'VICTORIA', COUNTY: 'DOWN', AdministrativeArea: 'Belfast County Borough' };
const NEWTOWNARDS_VICTORIA = { civ_fid: 280, ED_NAME: 'VICTORIA', COUNTY: 'DOWN', AdministrativeArea: 'Newtownards Urban District' };
const LEVEL = { labelProperty: 'ED_NAME', keyProps: ['ED_NAME', 'COUNTY'], idProperty: 'civ_fid' };

test('two same-named areas of different councils get keys of their own; a unique key is left alone', () => {
  const keys = qualifiedAreaKeys([
    { label: 'VICTORIA', key: 'VICTORIA|DOWN', id: '213', district: 'Belfast County Borough' },
    { label: 'VICTORIA', key: 'VICTORIA|DOWN', id: '280', district: 'Newtownards Urban District' },
    { label: 'CLIFTON', key: 'CLIFTON|ANTRIM', id: '5', district: 'Belfast County Borough' },
    // Same district, different county: the county tells them apart.
    { label: 'Dromore', county: 'Down', id: 'a' },
    { label: 'Dromore', county: 'Tyrone', id: 'b' }
  ]);
  assert.deepEqual(keys, [
    'VICTORIA|DOWN|Belfast County Borough',
    'VICTORIA|DOWN|Newtownards Urban District',
    'CLIFTON|ANTRIM',
    'Dromore|Down',
    'Dromore|Tyrone'
  ]);
});

test('the grouped year paints Belfast\'s Victoria only: Newtownards\' Victoria, with no contest, is not coloured', () => {
  // The year has a result for Belfast's Victoria only (as 1924, when Newtownards did not poll).
  const items = [{ k: 'VICTORIA|DOWN|Belfast County Borough', l: 'VICTORIA', id: '213', n: 1, colour: 'party' }];
  const paint = areaStyleExpressions(LEVEL, items, (item) => ({ colour: item.colour, opacity: 0.7 }), {
    fill: 'unmatched', opacity: 0.12, stroke: 'unmatched-stroke', matchedStroke: 'matched-stroke'
  });
  assert.deepEqual(paint.input, ['to-string', ['get', 'civ_fid']]);
  assert.equal(evaluate(paint.fill, BELFAST_VICTORIA), 'party');
  assert.equal(evaluate(paint.fill, NEWTOWNARDS_VICTORIA), 'unmatched');
  assert.equal(evaluate(paint.opacity, NEWTOWNARDS_VICTORIA), 0.12);
  assert.equal(evaluate(paint.stroke, NEWTOWNARDS_VICTORIA), 'unmatched-stroke');
});

test('both councils polled: each Victoria takes its own colour, hatching and click', () => {
  const items = [
    { k: 'VICTORIA|DOWN|Belfast County Borough', l: 'VICTORIA', id: '213', n: 1, colour: 'unionist' },
    { k: 'VICTORIA|DOWN|Newtownards Urban District', l: 'VICTORIA', id: '280', n: 1, colour: 'labour', hatch: 1 }
  ];
  const paint = areaStyleExpressions(LEVEL, items, (item) => ({ colour: item.colour, opacity: 0.7 }), {
    fill: 'unmatched', opacity: 0.12, stroke: 'none', matchedStroke: 'matched', hatched: (item) => Boolean(item.hatch)
  });
  assert.equal(evaluate(paint.fill, BELFAST_VICTORIA), 'unionist');
  assert.equal(evaluate(paint.fill, NEWTOWNARDS_VICTORIA), 'labour');
  assert.deepEqual(paint.hatched, ['280']);
  assert.equal(itemForFeature(LEVEL, items, NEWTOWNARDS_VICTORIA)?.k, 'VICTORIA|DOWN|Newtownards Urban District');
  assert.equal(itemForFeature(LEVEL, items, BELFAST_VICTORIA)?.k, 'VICTORIA|DOWN|Belfast County Borough');
  // An address from before the keys were told apart opens the first of them; a new one its own.
  assert.equal(itemByAddressKey(items, 'VICTORIA|DOWN')?.id, '213');
  assert.equal(itemByAddressKey(items, 'VICTORIA|DOWN|Newtownards Urban District')?.id, '280');
});

test('a level without ids is joined by its key properties, as before', () => {
  const level = { labelProperty: 'ED_NAME', keyProps: ['ED_NAME', 'COUNTY'] };
  const items = [{ k: 'CLIFTON|ANTRIM', l: 'CLIFTON', n: 1 }];
  assert.deepEqual(areaMatchInput(level, items)[0], 'concat');
  assert.equal(itemForFeature(level, items, { ED_NAME: 'CLIFTON', COUNTY: 'ANTRIM' })?.k, 'CLIFTON|ANTRIM');
  // An item without an id keeps a level with an idProperty on its keys (none is drawn by a guess).
  assert.deepEqual(areaMatchInput({ ...level, idProperty: 'civ_fid' }, items)[0], 'concat');
});

test('ids read the same however the tiles type them', () => {
  assert.equal(featureIdText(182), '182');
  assert.equal(featureIdText('182.0'), '182');
  assert.equal(featureIdText(null), '');
});

test('one election: a result paints its own feature, never an alias (another property: its county)', () => {
  // A Larne by-election on the 1929 Stormont map, whose index aliases carry the county.
  const results = [{ constituency: 'Larne', matched: true, featureId: '7', matchName: 'LARNE', featureName: 'LARNE', featureAliases: ['LARNE', 'ANTRIM'] }];
  const expression = resultMatchExpression(results, () => 'colour', 'none', { labelInput: ['get', 'NAME'], idProperty: 'OBJECTID' });
  assert.equal(evaluate(expression, { NAME: 'LARNE', OBJECTID: 7 }), 'colour');
  assert.equal(evaluate(expression, { NAME: 'ANTRIM', OBJECTID: 1 }), 'none');
  assert.equal(resultForFeature(results, { properties: { NAME: 'ANTRIM' }, names: ['ANTRIM'], normalize: (v) => String(v ?? '').toLowerCase() }), null);
});

test('one election: a result whose label another area shares is joined by its feature id', () => {
  const index = [{ id: '213', name: 'VICTORIA' }, { id: '280', name: 'VICTORIA' }, { id: '5', name: 'CLIFTON' }];
  const results = [
    { constituency: 'Victoria', matched: true, featureId: '213', matchName: 'VICTORIA', featureName: 'VICTORIA' },
    { constituency: 'Clifton', matched: true, featureId: '5', matchName: 'CLIFTON', featureName: 'CLIFTON' }
  ];
  assert.equal(markSharedFeatureNames(results, index), 1);
  assert.equal(results[0]?.featureNameShared, true);
  assert.equal(results[1]?.featureNameShared, undefined);
  const expression = resultMatchExpression(results, (result) => result.constituency, 'none', { labelInput: ['get', 'ED_NAME'], idProperty: 'civ_fid' });
  assert.equal(evaluate(expression, BELFAST_VICTORIA), 'Victoria');
  assert.equal(evaluate(expression, NEWTOWNARDS_VICTORIA), 'none');
  assert.equal(evaluate(expression, { civ_fid: 5, ED_NAME: 'CLIFTON' }), 'Clifton');
  const normalize = (/** @type {unknown} */ value) => String(value ?? '').toLowerCase();
  assert.equal(resultForFeature(results, { idProperty: 'civ_fid', properties: BELFAST_VICTORIA, names: ['VICTORIA'], normalize })?.constituency, 'Victoria');
  assert.equal(resultForFeature(results, { idProperty: 'civ_fid', properties: NEWTOWNARDS_VICTORIA, names: ['VICTORIA'], normalize }), null);
  // Without the map's id property a shared label paints nothing rather than both areas.
  const unknownIds = resultMatchExpression(results, () => 'x', 'none', { labelInput: ['get', 'ED_NAME'] });
  assert.equal(evaluate(unknownIds, NEWTOWNARDS_VICTORIA), 'none');
  assert.equal(evaluate(unknownIds, BELFAST_VICTORIA), 'none');
});

test('the trend chart follows an area by its own name within its council, never by its county', () => {
  const normalize = (/** @type {unknown} */ value) => String(value ?? '').trim().toLowerCase();
  const belfast = { constituency: 'Victoria', localBody: 'Belfast City Council', matchName: 'VICTORIA', featureAliases: ['VICTORIA', 'DOWN'] };
  const newtownards = { constituency: 'Victoria', localBody: 'Ards Borough Council', matchName: 'VICTORIA' };
  assert.deepEqual(resultAreaKeys(belfast, normalize), ['belfast city council::victoria']);
  assert.notDeepEqual(resultAreaKeys(belfast, normalize), resultAreaKeys(newtownards, normalize));
  // A body with no councils (a Westminster seat) keeps the bare name.
  assert.deepEqual(resultAreaKeys({ constituency: 'North Down', matchName: 'North Down', featureAliases: ['DOWN'] }, normalize), ['north down']);
});

test('two members drawn on one map merge by what they match on', () => {
  const a = ['match', ['to-string', ['get', 'civ_fid']], '213', 'A', ['match', ['to-string', ['get', 'ED_NAME']], 'CLIFTON', 'A', 'none']];
  const b = ['match', ['to-string', ['get', 'ED_NAME']], 'CLIFTON', 'B', 'DOCK', 'B', 'none'];
  const merged = mergeMatchExpressions([a, b]);
  assert.equal(evaluate(merged, BELFAST_VICTORIA), 'A');
  assert.equal(evaluate(merged, NEWTOWNARDS_VICTORIA), 'none');
  assert.equal(evaluate(merged, { ED_NAME: 'CLIFTON' }), 'A');
  assert.equal(evaluate(merged, { ED_NAME: 'DOCK' }), 'B');
});

test('the year files: no two areas of a level share a key, and every area of an id layer has its id', () => {
  const dir = 'render/metadata/ni-local';
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.json'))) {
    const year = JSON.parse(fs.readFileSync(`${dir}/${file}`, 'utf8'));
    for (const [levelId, level] of Object.entries(year.levels || {})) {
      for (const [members, items] of Object.entries(level.features || {})) {
        const keys = items.map((/** @type {{ k: string }} */ item) => item.k);
        assert.equal(new Set(keys).size, keys.length, `${file} ${levelId} ${members}: two areas share a key`);
        if (level.idProperty) {
          const ids = items.map((/** @type {{ id?: string }} */ item) => item.id);
          assert.ok(ids.every(Boolean), `${file} ${levelId} ${members}: an area without its id`);
          assert.equal(new Set(ids).size, ids.length, `${file} ${levelId} ${members}: two areas share an id`);
        }
      }
    }
  }
});

test('areas whose labels differ only in their brackets: a click opens its own, and a trend follows its own', () => {
  // The Dail map of 1947: "Dublin North (East)" opened Dublin North Central (found 26 Dec 2026).
  const normalize = (/** @type {unknown} */ value) => String(value ?? '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const area = (/** @type {string} */ constituency, /** @type {string} */ matchName, /** @type {string} */ featureId) => ({ constituency, matchName, featureName: matchName, featureId });
  const dublin = [area('Dublin North Central', 'Dublin North (Central)', '3'), area('Dublin North East', 'Dublin North (East)', '2'), area('Cork', 'Cork (Borough)', '9')];
  const clicked = (/** @type {string} */ name) => resultForFeature(dublin, { names: [name], normalize })?.constituency;
  assert.equal(clicked('Dublin North (East)'), 'Dublin North East');
  assert.equal(clicked('Dublin North (Central)'), 'Dublin North Central');
  assert.equal(clicked('Dublin North'), undefined, 'neither is guessed');
  assert.equal(clicked('CORK'), 'Cork', 'a label only one has, whatever its brackets');
  // Waterford County's label is the city's name.
  const waterford = [area('Waterford', 'Waterford City', 'Waterford City'), area('Waterford County', 'Waterford', 'Waterford')];
  assert.equal(resultForFeature(waterford, { names: ['Waterford'], normalize })?.constituency, 'Waterford County');
  const shared = sharedAreaKeys(dublin, normalize);
  const keys = dublin.map((result) => resultAreaKeys(result, normalize, shared));
  assert.deepEqual(keys, [['dublin north central'], ['dublin north east'], ['cork borough', 'cork']]);
});
