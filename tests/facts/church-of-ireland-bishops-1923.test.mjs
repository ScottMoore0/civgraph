import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Bishops of the Church of Ireland in Thom's Irish Who's Who, 1923 (w81-bishops):
// scripts/ingest/facts/import_books_offices.py --set church-of-ireland-bishops-1923, from the committed rows.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const FILE = 'church-of-ireland-bishops-1923.json';
const { tenures } = readJson(`data/offices/tenures/${FILE}`);
const { persons } = readJson('data/elections/persons/non-candidate-persons.json');
const others = readdirSync(path.join(ROOT, 'data/offices/tenures')).filter((f) => f.endsWith('.json') && f !== FILE)
  .flatMap((f) => readJson(`data/offices/tenures/${f}`).tenures || []).filter((t) => t.officeId.startsWith('church-of-ireland-'));
const nameOf = new Map(persons.map((p) => [p.personId, p.displayName]));
const year = (d) => Number(String(d).slice(0, 4));
const line = (t) => `${nameOf.get(t.personId)}, ${t.officeId.slice(18)}: ${t.start || `by ${t.startBy}`} to ${t.end || `still ${t.stillInPostOn}`}`;

test('seventeen terms of fourteen bishops, as the book prints them', () => {
  assert.deepEqual(tenures.map(line).sort(), [
    'Arthur Edwin Ross, bishop-tuam-killala-and-achonry: 1920 to still 1922',
    'Charles Dowse, bishop-cork-cloyne-and-ross: 1912 to still 1922',
    'Charles Dowse, bishop-killaloe-kilfenora-clonfert-and-kilmacduagh: 1912-05-17 to 1912',
    'Charles Thornton Primrose Grierson, bishop-down-connor-and-dromore: 1919-10 to still 1922',
    'George Alexander Chadwick, bishop-derry-and-raphoe: 1896 to 1915',
    'Harry Vere White, bishop-limerick-ardfert-and-aghadoe: 1921 to still 1922',
    "Henry Stewart O'Hara, bishop-cashel-and-emly-waterford-and-lismore: 1900 to 1919",
    'John Allen Fitzgerald Gregg, archbishop-dublin-and-glendalough: 1920 to still 1922',
    'John Allen Fitzgerald Gregg, bishop-ossory-ferns-and-leighlin: 1915 to 1920',
    'John Baptist Crozier, bishop-down-connor-and-dromore: 1907 to 1911',
    'John Baptist Crozier, bishop-ossory-ferns-and-leighlin: 1897 to 1907',
    'John Godfrey FitzMaurice Day, bishop-ossory-ferns-and-leighlin: 1921 to still 1922',
    'Joseph Irvine Peacocke, bishop-derry-and-raphoe: 1916 to still 1922',
    'Maurice Day, bishop-clogher: 1907-12 to still 1922',
    'Robert Miller, bishop-cashel-and-emly-waterford-and-lismore: by 1922 to still 1922',
    'Thomas Sterling Berry, bishop-killaloe-kilfenora-clonfert-and-kilmacduagh: by 1922 to still 1922',
    'William Richard Moore, bishop-kilmore-elphin-and-ardagh: 1915-11-10 to still 1922',
  ]);
  assert.ok(tenures.every((t) => t.citations.every((c) => c.page && c.url === 'https://archive.org/details/thomsirishwhoswh00dubl')));
});

test('the book has a dead archbishop: Crozier has the end the Dictionary of Irish Biography prints, not a term in 1922', () => {
  const crozier = [...tenures, ...others].filter((t) => t.personId === '920053');
  assert.deepEqual(crozier.filter((t) => t.officeId === 'church-of-ireland-archbishop-armagh').map((t) => [t.start, t.end, t.ended, t.citations.at(-1).page]), [['1911', '1920-04-11', 'died', '1055']]);
  assert.ok(crozier.every((t) => !t.stillInPostOn));
  assert.deepEqual(others.filter((t) => t.personId === '920016').map((t) => t.end).sort(), ['1915', '1919-07'], 'John Henry Bernard, Ossory and Dublin');
});

test('no term lies across the term of another bishop of the same see', () => {
  for (const t of tenures) {
    const [from, to] = [year(t.start || t.startBy), year(t.end || t.stillInPostOn)];
    for (const o of [...tenures, ...others]) {
      if (o.officeId !== t.officeId || o.personId === t.personId) continue;
      const begins = year(o.start || o.startBy);
      assert.ok(begins <= from || begins >= to, `${t.id} and ${o.id}`);
      const last = o.end || o.stillInPostOn;
      if (begins < from && last) assert.ok(year(last) <= from, `${t.id} and ${o.id}`);
    }
  }
});
