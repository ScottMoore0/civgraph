// A person's other names (scripts/lib/person-reference-names.mjs): formal names are cited as such,
// a familiar name a newspaper prints is another name only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { personReferenceNames } from '../../scripts/lib/person-reference-names.mjs';

test('formal names keep their citation; every name is a known alias', () => {
  assert.deepEqual(personReferenceNames(undefined), {});
  assert.deepEqual(personReferenceNames([{ name: 'John Beattie', citations: [{ citation: 'A', url: 'u' }, { citation: 'B' }] }, { name: 'Jack', familiar: true }]), {
    formalNames: [{ name: 'John Beattie', source: 'A; B', url: 'u' }],
    knownAliases: ['John Beattie', 'Jack'],
  });
});

test('William McKnight of Larne is also found as Harry, not as a formal name (owner approval of 8 Dec 2026)', () => {
  const doc = JSON.parse(readFileSync(new URL('../../data/elections/persons/reference-names.json', import.meta.url), 'utf8'));
  assert.deepEqual(personReferenceNames(doc.people['149184']), { knownAliases: ['Harry McKnight'] });
});
