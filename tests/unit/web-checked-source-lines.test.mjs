// What the site says beside a source it compared with a contest (data/elections/web-checked-sources.json)
// is about the contest as it stands: a difference that a later correction removed is no longer named
// (tests/records/web-checked-source-lines.test.mjs compares the figures with the records build).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** @typedef {{ file: string, title?: string, url?: string, checked: boolean, check?: string, disagreements?: (string | Record<string, any>)[] }} Line */
/** @type {Line[]} */
const lines = JSON.parse(readFileSync(path.join(ROOT, 'data/elections/web-checked-sources.json'), 'utf8')).records;

test('no line prints a difference as [object Object], and "checked" says what the comparison says', () => {
  assert.ok(lines.length > 16000);
  assert.deepEqual(lines.filter((l) => /\[object Object\]/.test(l.check ?? '')).map((l) => l.file), []);
  assert.deepEqual(lines.filter((l) => !l.checked && !l.disagreements?.length && /All agree\.$/.test((l.check ?? '').trim())).map((l) => l.file), []);
  assert.deepEqual(lines.filter((l) => /\bours omits\b|\babsent from ours\b|\bour quota \d+ is (?:wrong|a typo)/i.test(l.check ?? '')).map((l) => l.file), []);
});

test('the first areas of 1973 that lacked their Loyalist candidates: ARK is said to agree', () => {
  for (const area of ['derry-area-a', 'derry-area-b', 'derry-area-d', 'derry-area-e', 'lg73-nod-area-a', 'lg73-nod-area-b', 'lg73-nod-area-c', 'lg73-nod-area-d']) {
    const [line] = lines.filter((l) => l.file === `local-government/1973-05-30/${area}.json` && /ARK council page/.test(l.check ?? ''));
    assert.ok(line.checked, area);
    assert.match(line.check ?? '', /All agree after .+ (?:was|were) added\./, area);
  }
});

test('a page about Sligo Corporation is not set beside the county council\'s Sligo area', () => {
  assert.deepEqual(lines.filter((l) => l.file === 'ireland-local/1974-06-18/sligo.json' && /Corporation/.test(l.title ?? '')), []);
});
