/**
 * Portrush on the 1920 Westminster and Parliament maps (owner, 23 Dec 2026, item 1c): the note he
 * approved word for word (research w63-maps, portrush-1915.md) replaces "This map still draws it in
 * Londonderry", which read as a fault. Only these two maps; pc-1918 and pc-1948 are unchanged.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const NOTE = 'For parliamentary elections the area stayed in Londonderry until 1950: the Redistribution of Seats (Ireland) Act 1918 left the North Antrim and North Londonderry divisions unchanged, the Government of Ireland Act 1920 (Fifth Schedule) built its constituencies from those divisions, and the Representation of the People Act 1948 (First Schedule, Part IV) first put the whole urban district of Portrush in North Antrim. This map draws it in Londonderry, as it was for these elections.';

test('the 1920 maps carry the approved Portrush note, and no other map does', () => {
  const text = readFileSync(new URL('../../data/database/maps.json', import.meta.url), 'utf8');
  assert.doesNotMatch(text, /This map still draws it in Londonderry/);
  /** @type {Map<string, string>} */
  const notes = new Map();
  const walk = (/** @type {unknown} */ o) => {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o && typeof o === 'object') {
      const r = /** @type {Record<string, unknown>} */ (o);
      if (typeof r['changeNote'] === 'string' && r['changeNote'].includes(NOTE)) notes.set(String(r['id']), r['changeNote']);
      Object.values(r).forEach(walk);
    }
  };
  walk(JSON.parse(text));
  assert.deepEqual([...notes.keys()].sort(), ['pc-1920', 'stormont-1920']);
  for (const note of notes.values()) assert.ok(note.startsWith('Portrush (1 Apr 1915): about 79 ha') && note.includes(`County Antrim under the Local Government Board (Ireland) Provisional Order Confirmation (No. 3) Act 1914 (c. cx; Census 1926, p. xviii). ${NOTE} Belfast is drawn`));
});
