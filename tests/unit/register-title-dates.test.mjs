/**
 * Two editions of the Assembly's Register of Members' Interests take the date their title page
 * prints (scripts/ingest/ni-assembly-opendata/register-title-dates.mjs): July 2007, a month alone,
 * and 25 November 2009. Their records keep the addresses they had under the old dates.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { formerRegisterDate, formerRegisterRecords, titlePageDate } from '../../scripts/ingest/ni-assembly-opendata/register-title-dates.mjs';

const DIR = 'data/database/ni-register-browse-records';
/** @type {{ id: string, date: string, electedBody: string, memberName: string, previousSlugs?: string[], sourceTitles: string[] }[]} */
const records = readdirSync(DIR).flatMap((file) => JSON.parse(readFileSync(`${DIR}/${file}`, 'utf8')).interests);

test('the two editions are dated from their title pages', () => {
  assert.equal(titlePageDate('https://archive.niassembly.gov.uk/members/expenses/register_07.pdf'), '2007-07');
  assert.equal(titlePageDate('https://archive.niassembly.gov.uk/members/expenses/register_251107.pdf'), '2009-11-25');
  assert.equal(titlePageDate('https://archive.niassembly.gov.uk/members/expenses/register_130910.pdf'), null);
  assert.equal(formerRegisterDate('2009-11-25'), '2007-11-25');
  assert.equal(formerRegisterDate('2010-09-13'), null);
  assert.equal(titlePageDate('https://archive.niassembly.gov.uk/members/expenses/register.htm'), '2001-11-26');
  assert.deepEqual(formerRegisterRecords('Seán Neeson', '2010-06-18'), [{ memberName: 'Se&Aacute;N Neeson', date: '2010-06-18' }]);
  assert.deepEqual(formerRegisterRecords('William Hay', '2001-11-26'), [{ memberName: 'William Hay', date: 'undated' }]);
  assert.deepEqual(formerRegisterRecords('Seán Neeson', '2014-07-04'), []);
});

test('no Assembly record has an old date, and each old address leads to one record', () => {
  const assembly = records.filter((r) => r.electedBody === 'Assembly');
  assert.deepEqual(assembly.filter((r) => ['2001-10-15', '2007-11-25', 'undated'].includes(r.date)).map((r) => r.id), []);
  const july = assembly.filter((r) => r.date === '2007-07');
  assert.ok(july.length > 0);
  for (const r of july) assert.deepEqual(r.sourceTitles, ['NI Assembly Register of Members Interests (July 2007)']);
  const moved = assembly.filter((r) => ['2007-07', '2009-11-25'].includes(r.date));
  const old = moved.flatMap((r) => r.previousSlugs || []);
  assert.ok(old.length >= moved.length);
  assert.deepEqual(assembly.filter((r) => /&\w+;/.test(r.memberName)).map((r) => r.memberName), []);
  assert.equal(new Set(old).size, old.length);
  const live = new Set(records.map((r) => r.id.replace(':', '-')));
  assert.deepEqual(old.filter((slug) => live.has(slug)), []);
});
