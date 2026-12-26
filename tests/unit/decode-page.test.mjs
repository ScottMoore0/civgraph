/** A saved page keeps its fadas and dashes, whichever character set it was written in (scripts/lib/decode-page.mjs). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodePage } from '../../scripts/lib/decode-page.mjs';
import { titleCaseName } from '../../scripts/lib/title-case-name.mjs';

test('UTF-8 is read as UTF-8, and the Assembly archive\'s Windows-1252 as that', () => {
  assert.equal(decodePage(Buffer.from('Féile an Phobail – director', 'utf8')), 'Féile an Phobail – director');
  assert.equal(decodePage(Uint8Array.from([0x46, 0xe9, 0x69, 0x6c, 0x65, 0x20, 0x96, 0x20, 0x4d, 0x4c, 0x41, 0x92, 0x73])), 'Féile – MLA’s');
});

test('a name in capitals keeps small letters after a fada', () => {
  assert.deepEqual(['PÁDRAIG DELARGY', 'EÓIN TENNYSON', 'ÓRLAITHÍ FLYNN', "MICHELLE O'NEILL", 'PATSY McGLONE', 'SIR REG EMPEY MLA'].map(titleCaseName),
    ['Pádraig Delargy', 'Eóin Tennyson', 'Órlaithí Flynn', "Michelle O'Neill", 'Patsy McGlone', 'Sir Reg Empey MLA']);
});

test('no register of interests entry on the site has lost a letter', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../../data/database/ni-register-browse-records/', import.meta.url);
  const broken = readdirSync(dir).filter((file) => readFileSync(new URL(file, dir), 'utf8').includes('\ufffd'));
  assert.deepEqual(broken, []);
  const names = readdirSync(dir).flatMap((file) => [...readFileSync(new URL(file, dir), 'utf8').matchAll(/"memberName": "([^"]+)"/g)].map((m) => String(m[1])));
  assert.deepEqual([...new Set(names.filter((name) => /[áéíóú]\p{Lu}/u.test(name)))], []);
});

test('no approved source is named with an HTML entity, and no election file with a wiki template', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../../data/database/approved-publication-sources-shards/', import.meta.url);
  const records = readdirSync(dir).flatMap((file) => JSON.parse(readFileSync(new URL(file, dir), 'utf8')).items);
  assert.ok(records.length > 1000);
  assert.deepEqual(records.filter((r) => /&(?:[a-z]+|#\d+);/i.test(r.title)).map((r) => r.id), []);
  const folds = readFileSync(new URL('../../data/registries/parties/label-folds.json', import.meta.url), 'utf8');
  assert.ok(!folds.includes('{{'), 'a party label is a label, not a template');
});
