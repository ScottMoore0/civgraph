import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Bishops of the Catholic Church in five histories of dioceses, 1867 to 1937, and the coadjutors and the bishops of other sees they name (w82-bishops):
// scripts/ingest/facts/import_books_offices.py --set diocesan-histories, from the committed rows.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const TAG = '@w82-diocesan-histories';
const { tenures } = readJson('data/offices/tenures/diocesan-histories.json');
const { dated } = readJson('data/facts/diocesan-histories-offices.json');
const nameOf = new Map(readJson('data/elections/persons/non-candidate-persons.json').persons.map((p) => [p.personId, p.displayName]));
const all = readdirSync(path.join(ROOT, 'data/offices/tenures')).filter((f) => f.endsWith('.json'))
  .flatMap((f) => readJson(`data/offices/tenures/${f}`).tenures || []).filter((t) => t.officeId.startsWith('catholic-'));
const byId = new Map(all.map((t) => [t.id, t]));
const from = (t) => t.start || t.startBy;
const span = (t) => `${t.start || `by ${t.startBy}`} to ${t.end || (t.stillInPostOn ? `still ${t.stillInPostOn}` : 'no end')}`;
const of = (office) => all.filter((t) => t.officeId === `catholic-${office}` && from(t) < '1923').sort((a, b) => from(a).localeCompare(from(b))).map((t) => `${nameOf.get(t.personId)} ${span(t)}`);

test('the bishops of Kilmore and of Ossory, with the years no bishop is known left empty', () => {
  assert.deepEqual(of('bishop-kilmore'), [
    'Richard Brady 1580-03-14 to 1607-09', "Hugh O'Reilly 1625-06-09 to 1628", 'Eoghan MacSweeney 1628-09-18 to 1669-10-18', 'Michael MacDonagh by 1728-12-12 to 1746-11-26',
    'Andrew Campbell 1753-04-03 to 1769-12-01', 'Denis Maguire 1770-03-20 to 1798-12-23', "Charles O'Reilly 1798-12-23 to 1800-03-05", 'James Dillon 1800-08-10 to 1806',
    "Farrell O'Reilly 1806-12-14 to 1829-04-30", 'James Browne 1829-04-30 to 1865-04-11', 'Nicholas Conaty 1865-04-11 to 1886-01-17', 'Bernard Finegan 1886-05-10 to 1887-11-11',
    'Edward MacGennis 1888-02-03 to 1906-05-15', 'Andrew Boylan 1907 to 1910-03', 'Patrick Finegan 1910-06 to still 1922']);
  assert.deepEqual(of('bishop-ossory'), [
    'David Rothe 1618-10 to 1650', 'James Phelan 1669-01 to 1695-01', 'William Daton 1696 to 1712-01-26', 'Malachy Dulany 1713 to 1731', 'Patrick Shee 1731-07-28 to 1736',
    "Colman O'Shaghnussy 1736-10-05 to 1748-09-02", 'James Bernard Dunne 1748-12-17 to 1758-04-30', 'Thomas Burke 1759-01-09 to 1776-09-25', 'John Thomas Troy 1776-12-01 to 1786-12-03',
    'John Dunne 1787-06-24 to 1789-03-15', 'James Lanigan 1789-06 to 1812-02-11', 'Kieran Marum 1814-09-29 to 1827-12-22', 'William Kinsella 1829-05-15 to 1845-12-12',
    'Edward Walsh 1846-04-24 to 1872-08-11', 'Patrick Francis Moran 1872-08-11 to 1884-03-21', 'Abraham Brownrigg by 1884-12-14 to still 1922']);
  assert.deepEqual(of('archbishop-armagh').filter((x) => /Magauran|Lombard|O'Reilly/.test(x)), [
    'Edmund Magauran 1587-06-21 to 1593', 'Peter Lombard 1601-07-09 to 1625', "Hugh O'Reilly 1628 to 1652", "Edmund O'Reilly 1657-04-16 to 1669", "Michael O'Reilly 1749-01-23 to 1758", "Richard O'Reilly by 1795-02-02 to still 1802"]);
  assert.deepEqual(of('coadjutor-bishop-kilmore'), ["Charles O'Reilly 1793-05-17 to 1798-12-23", 'Patrick Maguire 1818-11-23 to 1826-04-25', 'James Browne 1827-03-04 to 1829-04-30', 'Nicholas Conaty 1863-03-11 to 1865-04-11']);
  assert.ok(!tenures.some((t) => /Richardson/.test(nameOf.get(t.personId))), 'Laurence Richardson of Kilmore: two books differ on his appointment');
});

test('every term cites its page, and has an end the book prints or the last year it shows him living', () => {
  assert.equal(tenures.length, 78);
  for (const t of tenures) {
    assert.ok(Boolean(t.end) !== Boolean(t.stillInPostOn), t.id);
    assert.ok((t.end || t.stillInPostOn).slice(0, 4) >= from(t).slice(0, 4), t.id);
    assert.ok(t.citations.length && t.citations.every((c) => /^(\d+(-\d+)?|[xlvi]+)$/.test(c.page) && (c.url ? c.url.startsWith('https://askaboutireland.ie/aai-files/') : c.citation.startsWith('Dictionary of Irish Biography (2009), vol. ')) && c.fact.endsWith(TAG)), t.id);
  }
  assert.deepEqual(tenures.filter((t) => !t.end).map((t) => `${nameOf.get(t.personId)} ${span(t)}`).sort(), [
    'Edmund Byrne 1707-05-15 to still 1723', "Hugh O'Reilly by 1795-02-02 to still 1795", 'James Cusack 1678-10-05 to still 1678', 'John Verdun 1709-09-14 to still 1714', 'Matt. Lennan by 1795-02-02 to still 1795',
    'Myles Murphy 1850 to still 1850', 'Peter Mulligan by 1732-05-09 to still 1739', "Richard O'Reilly 1782 to still 1782", "Richard O'Reilly by 1795-02-02 to still 1802", 'Thomas Dease by 1622-05-14 to still 1651',
    'Thomas Fleming by 1625 to still 1630', 'Thomas Furlong by 1866 to still 1872', 'Thomas MacDermott Roe 1747-05-08 to still 1749']);
});

test('no other bishop of the see begins before the end, nor lasts past the start', () => {
  const year = (d) => Number(d.slice(0, 4));
  for (const t of [...tenures, ...dated.map((r) => byId.get(r.id))]) for (const o of all) {
    if (o.officeId !== t.officeId || o.personId === t.personId || t.officeId.includes('coadjutor')) continue;
    const last = o.end || o.stillInPostOn;
    assert.ok(from(o) < from(t) || year(from(o)) >= year(t.end || t.stillInPostOn), `${t.id} and ${o.id}`);
    if (from(o) < from(t) && last) assert.ok(year(last) <= year(from(t)), `${t.id} and ${o.id}`);
  }
});

test('a man at two sees, or first a coadjutor, is one person only where a book says so', () => {
  const sees = (/** @type {string} */ id) => all.filter((t) => t.personId === id).map((t) => `${t.officeId.replace('catholic-', '')} ${span(t)}`).sort();
  assert.deepEqual(sees('956003'), ['bishop-kildare-and-leighlin 1737-05-18 to 1751-05', 'bishop-raphoe by 1725-11-14 to 1737-05-18']);
  const twice = [...new Set(tenures.filter((t) => sees(t.personId).length > 1).map((t) => nameOf.get(t.personId)))].sort();
  assert.deepEqual(twice, ['Augustine Chevers', "Charles O'Reilly", 'Denis Maguire', "Hugh O'Reilly", 'James Browne', 'James Caulfield', 'James Cusack', 'James Dillon', 'James Gallagher', 'John Thomas Troy', 'Luke Fagan',
    'Nicholas Conaty', 'Patrick Francis Moran', 'Patrick Tyrrell', "Richard O'Reilly", 'Stephen MacEgan']);
  assert.equal(new Set(tenures.filter((t) => nameOf.get(t.personId) === "Hugh O'Reilly").map((t) => t.personId)).size, 2, 'the Primate who died in 1652 and the Bishop of Clogher of 1795');
  assert.equal(new Set(tenures.filter((t) => nameOf.get(t.personId) === 'James Browne').map((t) => t.personId)).size, 2, 'the Bishop of Kilmore who died in 1865 and the Bishop of Ferns who died in 1917');
});

test('nine terms of the directories have the start, the end or the later year a history prints, and keep their addresses', () => {
  assert.deepEqual(dated.map((r) => `${r.id} ${span(byId.get(r.id))}`), [
    'catholic-bishop-kilmore:956016:by-1856 1829-04-30 to 1865-04-11', 'catholic-bishop-kilmore:956031:by-1883 1865-04-11 to 1886-01-17', 'catholic-bishop-ossory:956019:by-1856 1846-04-24 to 1872-08-11',
    'catholic-bishop-ossory:956034:1872 1872-08-11 to 1884-03-21', 'catholic-bishop-raphoe:956014:by-1856 1820 to 1861', 'catholic-bishop-ardagh-and-clonmacnois:956017:by-1856 by 1853-06-29 to 1867-06-21',
    'catholic-bishop-ardagh-and-clonmacnois:956032:by-1883 1879 to still 1883',
    'catholic-bishop-ferns:956035:by-1883 1876 to still 1883', 'catholic-bishop-clogher:956029:1865 1865 to still 1886']);
  for (const r of dated) assert.equal(byId.get(r.id).citations.filter((c) => String(c.fact).endsWith(TAG)).length, r.citations.length, r.id);
});
