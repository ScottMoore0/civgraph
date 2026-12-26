/** A saved page keeps its fadas and dashes, whichever character set it was written in (scripts/lib/decode-page.mjs). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodePage } from '../../scripts/lib/decode-page.mjs';

test('UTF-8 is read as UTF-8, and the Assembly archive\'s Windows-1252 as that', () => {
  assert.equal(decodePage(Buffer.from('Féile an Phobail – director', 'utf8')), 'Féile an Phobail – director');
  assert.equal(decodePage(Uint8Array.from([0x46, 0xe9, 0x69, 0x6c, 0x65, 0x20, 0x96, 0x20, 0x4d, 0x4c, 0x41, 0x92, 0x73])), 'Féile – MLA’s');
});

test('no register of interests entry on the site has lost a letter', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../../data/database/ni-register-browse-records/', import.meta.url);
  const broken = readdirSync(dir).filter((file) => readFileSync(new URL(file, dir), 'utf8').includes('\ufffd'));
  assert.deepEqual(broken, []);
});
