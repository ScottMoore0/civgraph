import { test } from 'node:test';
import assert from 'node:assert/strict';
import { labelFieldsFromCatalogue } from '../../scripts/lib/catalogue-label-fields.mjs';

test('the render record takes the label property the catalogue names, and drops the old fallbacks', () => {
  assert.deepEqual(
    labelFieldsFromCatalogue({ labelProperty: 'ApplicationNumber' }, { labelProperty: 'PlanningAuthority', labelPropertyFallbacks: ['Development Address'] }),
    { labelProperty: 'ApplicationNumber', labelPropertyFallbacks: [] },
  );
});

test('null in the catalogue means no labels', () => {
  assert.deepEqual(labelFieldsFromCatalogue({ labelProperty: null }, { labelProperty: 'id', labelPropertyFallbacks: [] }), { labelProperty: null, labelPropertyFallbacks: [] });
  assert.equal(labelFieldsFromCatalogue({ labelProperty: null }, { labelProperty: null, labelPropertyFallbacks: [] }), null);
  assert.deepEqual(labelFieldsFromCatalogue({ labelProperty: null }, { labelProperty: null, labelPropertyFallbacks: ['NAME'] }), { labelProperty: null, labelPropertyFallbacks: [] });
});

test('a layer that already agrees keeps its fallbacks', () => {
  assert.equal(labelFieldsFromCatalogue({ labelProperty: 'NAME' }, { labelProperty: 'NAME', labelPropertyFallbacks: ['ENGLISH'] }), null);
});

test('a map the catalogue says nothing about keeps the label property it has', () => {
  assert.equal(labelFieldsFromCatalogue({ id: 'a' }, { labelProperty: 'NAME' }), null);
});
