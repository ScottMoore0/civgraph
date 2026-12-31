import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The ends of bishops' terms in the Dictionary of Irish Biography, 2009 (w82-bishops):
// scripts/ingest/facts/import_books_offices.py --set dib-bishops-ends, from the committed rows.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const { dated } = readJson('data/facts/dib-bishops-ends.json');
const all = readdirSync(path.join(ROOT, 'data/offices/tenures')).filter((f) => f.endsWith('.json'))
  .flatMap((f) => readJson(`data/offices/tenures/${f}`).tenures || []).filter((t) => t.officeId.includes('bishop'));
const byId = new Map(all.map((t) => [t.id, t]));
const year = (d) => Number(String(d).slice(0, 4));

test('117 terms have the end their row gives, cited to its page, and no last year in post beside it', () => {
  assert.equal(dated.length, 117);
  for (const r of dated) {
    const t = byId.get(r.id);
    assert.deepEqual([t.end, t.endPrecision, t.ended, t.stillInPostOn], [r.end, r.endPrecision, r.ended, undefined], r.id);
    assert.equal({ year: 4, month: 7, day: 10 }[r.endPrecision], r.end.length, r.id);
    assert.ok(r.end >= (t.start || t.startBy).slice(0, r.end.length), r.id);
    const cited = t.citations.filter((c) => String(c.fact).endsWith('@w82-dib-bishops-ends'));
    assert.deepEqual(cited.map((c) => c.page), [r.citations[0].page], r.id);
    assert.match(cited[0].title, /^Dictionary of Irish Biography \(2009\), vol\. [12568], p\. \d+, “/, r.id);
  }
});

test('an end is a death, a resignation, or no word where the man moved on or was deprived', () => {
  const kinds = {};
  for (const r of dated) kinds[r.ended] = (kinds[r.ended] || 0) + 1;
  assert.deepEqual(kinds, { died: 108, resigned: 2, null: 7 });
  assert.deepEqual(dated.filter((r) => !r.ended).map((r) => `${r.officeId} ${r.end}`).sort(), [
    'catholic-auxiliary-or-coadjutor-bishop-cloyne-and-ross 1791-06-04', 'catholic-auxiliary-or-coadjutor-bishop-ferns 1786', 'catholic-auxiliary-or-coadjutor-bishop-kerry 1856-07-22',
    'catholic-bishop-ardagh-and-clonmacnois 1758-04-21', 'catholic-bishop-killala 1834-08', 'church-of-ireland-bishop-kildare 1554', 'church-of-ireland-bishop-raphoe 1671']);
});

test('no other bishop of the see begins before the end, nor lasts past the start', () => {
  for (const r of dated) {
    const t = byId.get(r.id);
    for (const o of all) {
      if (o.officeId !== t.officeId || o.personId === t.personId) continue;
      const [from, begins] = [t.start || t.startBy, o.start || o.startBy];
      assert.ok(begins < from || year(begins) >= year(t.end), `${t.id} and ${o.id}`);
      const last = o.end || o.stillInPostOn;
      if (begins < from && last) assert.ok(year(last) <= year(from), `${t.id} and ${o.id}`);
    }
  }
});

test('terms stay open where the book is unsure, or another held source differs', () => {
  for (const id of ['catholic-bishop-meath:920091:1657-04-16', 'catholic-bishop-cork:920042:1916-08-29', 'catholic-bishop-clogher:920097:1643', 'catholic-bishop-kilmacduagh:920028:1647-03',
    'catholic-archbishop-armagh:920049:1564-03-22', 'church-of-ireland-archbishop-armagh:920079:1584-07-07', 'church-of-ireland-bishop-clonfert:920067:1582-05-24', 'church-of-ireland-bishop-kilmore-and-ardagh:920141:1682']) assert.equal(byId.get(id).end, null, id);
  const plunkett = byId.get('catholic-archbishop-armagh:920131:by-1669-12-01');
  assert.deepEqual([plunkett.end, plunkett.citations.at(-1).page], ['1681-07-11', '193'], 'the day as the page prints it; the text made by machine has 1 July');
});
