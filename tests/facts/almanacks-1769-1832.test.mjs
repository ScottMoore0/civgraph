import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Governors, Clerks of the Crown & Peace, Coroners and 1832 County Officers from 1769–1832 Irish almanacks (w92-pub18):
// scripts/ingest/facts/import_books_offices.py --set almanacks-{governors,clerks,coroners,1832-county-officers}.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));

const SETS = [
  { file: 'almanacks-governors-1769-1832.json', count: 364, withAddr: 0, range: [969001, 969999] },
  { file: 'almanacks-clerks-crown-peace-1769-1832.json', count: 339, withAddr: 25, range: [970001, 970999] },
  { file: 'almanacks-coroners-1769-1832.json', count: 474, withAddr: 379, range: [971001, 971999] },
  { file: 'almanacks-1832-county-officers.json', count: 116, withAddr: 108, range: [972001, 972999] },
];

test('all four 1769–1832 almanack sets load with expected tenure counts and verbatim home addresses preserved in note', () => {
  let totalWithAddr = 0;
  for (const s of SETS) {
    const { tenures } = readJson(`data/offices/tenures/${s.file}`);
    assert.equal(tenures.length, s.count, s.file);
    const addrCount = tenures.filter((t) => typeof t.note === 'string' && t.note.startsWith('Address as printed: ')).length;
    assert.equal(addrCount, s.withAddr, `${s.file} verbatim addresses`);
    totalWithAddr += addrCount;
    for (const t of tenures) {
      assert.ok(!t.start && !t.end && /^\d{4}$/.test(t.startBy), `${s.file}:${t.id}`);
      assert.ok(t.citations.some((c) => /Almanac|Merlin/.test(c.title) && c.page), `${s.file}:${t.id}`);
    }
  }
  assert.equal(totalWithAddr, 512);
});

test('peerage successions are split by holder and linked to existing Civgraph peers without duplicate persons', () => {
  const { tenures } = readJson('data/offices/tenures/almanacks-governors-1769-1832.json');
  const at = (office, year) => tenures.filter((t) => t.officeId === office && +t.startBy <= year && +(t.stillInPostOn ?? t.startBy) >= year).map((t) => t.personId);
  // Donegall 1st vs 2nd (1799)
  assert.ok(!at('governor-county-antrim', 1798).includes('968055'));
  assert.ok(at('governor-county-antrim', 1800).includes('968055'));
  // Downshire 2nd vs 3rd (1801)
  assert.ok(!at('hereditary-constable-hillsborough-fort', 1800).includes('968056'));
  assert.ok(at('hereditary-constable-hillsborough-fort', 1807).includes('968056'));
  assert.ok(at('hereditary-constable-hillsborough-fort', 1832).includes('968056'));
  // Ely 1st Earl (d. 1783) vs 1st Marquess (d. 1806) vs 2nd Marquess (1807)
  assert.ok(at('governor-county-fermanagh', 1781).includes('967006'));
  assert.ok(at('governor-county-fermanagh', 1795).includes('967281'));
  assert.ok(at('governor-county-fermanagh', 1807).includes('126034'));
  // Enniskillen 1st vs 2nd (1803)
  assert.ok(!at('governor-county-fermanagh', 1800).includes('126029'));
  assert.ok(at('governor-county-fermanagh', 1807).includes('126029'));
  // Ormonde 17th (1795) vs 18th (1796–1807)
  assert.ok(!at('governor-county-kilkenny', 1795).includes('967398'));
  assert.ok(at('governor-county-kilkenny', 1796).includes('967398'));
  // Leitrim 1st (d. 1804) vs 2nd (1807)
  assert.ok(at('governor-county-donegal', 1800).includes('900840'));
  assert.ok(at('governor-county-donegal', 1807).includes('126045'));
  // Aldborough 2nd (d. 1801) vs 3rd (1807)
  assert.ok(at('governor-county-wicklow', 1800).includes('967239'));
  assert.ok(!at('governor-county-wicklow', 1807).includes('967239'));
  // 1832 Assistant Barristers linked to existing Civgraph judges
  const co = readJson('data/offices/tenures/almanacks-1832-county-officers.json').tenures;
  assert.equal(co.find((t) => t.officeId === 'assistant-barrister-city-and-county-of-londonderry').personId, '123942');
  assert.equal(co.find((t) => t.officeId === 'assistant-barrister-county-wexford').personId, '968007');
});
